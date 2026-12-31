import { acquireStateLock } from "./state-lock.mjs";
import { inspectZip } from "./zip.mjs";
import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, rename, unlink, link } from "node:fs/promises";
import { validateValues, normalizeValues, renderSummary, bindingReference, validateInputSchema } from "./contract.mjs";

function requireState(ok, reason) {
  if (!ok) throw new Error(reason);
}

function outputValidationError(error, step) {
  error.step = step?.key;
  error.code = "output_validation";
  error.retryable = step?.kind === "task" && !step.contract?.effect && !step.contract?.verify;
  return error;
}

const MAX_OUTPUT_CORRECTIONS = 2;

function requireRetryAllowed(record, responseId, step, humanReview) {
  const priorRejections = record.outputRejections?.[responseId] ?? 0;
  requireState(!humanReview || priorRejections >= MAX_OUTPUT_CORRECTIONS + 1, "human review override requires an exhausted correction limit");
  if (priorRejections >= MAX_OUTPUT_CORRECTIONS + 1 && !humanReview) {
    const error = new Error("output correction limit reached; human review is required");
    error.code = "validation_retry_limit";
    error.step = step.key;
    error.retryable = false;
    error.attempts = priorRejections;
    error.retryLimit = MAX_OUTPUT_CORRECTIONS;
    throw error;
  }
}

function expand(owner, definitions, inputs, path = [], ancestors = [], context = null) {
  requireState(!ancestors.includes(owner), "recursive call");
  if (!context) {
    validateInputSchema(owner.contract?.input_schema, inputs);
    validateValues(owner.contract?.inputs, inputs);
    const optional = Object.fromEntries(Object.entries(owner.contract?.optional_inputs ?? {}).filter(([key]) => Object.hasOwn(inputs, key)));
    validateValues(optional, inputs);
  }
  const steps = [];
  for (const node of owner.children) {
    const key = [...path, node.ident];
    if (node.kind === "subprocess" || node.kind === "call") {
      const child = node.called ? definitions.get(node.called) : node;
      requireState(child && !child.children.some(item => item.kind === "gateway"), "nested branch or missing child");
      const childContext = node.called ? { bindings: node.contract.bindings, types: {...child.contract?.inputs, ...Object.fromEntries(Object.entries(child.contract?.optional_inputs ?? {}).filter(([key]) => Object.hasOwn(node.contract.bindings ?? {}, key)))}, schema: child.contract?.input_schema, parent: context, inputs, path } : context;
      const nested = expand(child, definitions, inputs, key, [...ancestors, owner], childContext);
      if (node.called) {
        const last = nested.at(-1);
        last.returnMappings = [...(last.returnMappings ?? []), { call: node, key: key.join("/"), contract: child.contract, context: childContext }];
        if (last.returnMappings.length === 1) last.returnTo = node;
      }
      steps.push(...nested);
    } else {
      steps.push({ ...node, key: key.join("/"), inputs, context });
    }
  }
  return steps;
}

function resolveInputs(context, inputs, results) {
  if (!context) return inputs;
  const parent = resolveInputs(context.parent, context.inputs, results);
  const mapped = Object.fromEntries(Object.entries(context.bindings).map(([name, value]) => {
    const reference = bindingReference(value);
    if (!reference) return [name, value];
    const [, source, field] = reference;
    const values = source === "inputs" ? parent : results[[...context.path, source].join("/")];
    requireState(values && Object.hasOwn(values, field), `missing binding value ${value}`);
    return [name, values[field]];
  }));
  validateInputSchema(context.schema, mapped);
  validateValues(context.types, mapped);
  return mapped;
}

function validateResult(contract, values, inputs, scope, results) {
  validateValues(contract?.outputs, values);
  for (const [output, reference] of Object.entries(contract?.same_as ?? {})) {
    const [source, field] = reference.split(".");
    const expected = source === "inputs" ? inputs[field] : results[[...scope, source].join("/")]?.[field];
    requireState(expected !== undefined && values[output] === expected, `output ${output} must match ${reference}`);
  }
}

function advance(state, steps) {
  while (steps[state.index]?.kind === "gateway") {
    const gateway = steps[state.index];
    const decision = state.events.at(-1)?.outputs?.decision;
    requireState(typeof decision === "string", "missing decision");
    const routes = new Map(gateway.routes);
    const target = routes.get(decision) ?? routes.get("default");
    const index = target === "end" ? steps.length : steps.findIndex(step => step.ident === target);
    requireState(index > state.index, "unsupported route");
    state.index = index;
  }
}

function apply(state, steps, event) {
  const current = steps[state.index];
  requireState(current && !state.cancelled && event.key === current.key, "unexpected step");
  const user = current.kind === "user";
  if (event.action === "begin") {
    requireState(!user && current.contract?.effect === "external" && !state.effect, "effect already pending or unsupported");
    state.effect = { id: event.id, key: current.key };
  } else if (event.action === "reconcile") {
    requireState(state.effect?.id === event.id && event.evidence?.trim(), "missing effect evidence");
    requireState(["applied", "not-applied"].includes(event.outcome), "unknown effect outcome");
    if (event.outcome === "not-applied") {
      requireState(!state.effect.evidence, "effect already reconciled as applied");
      state.effect = null;
    }
    else state.effect = { ...state.effect, evidence: event.evidence };
  } else if (event.action === "wait") {
    requireState(user && !state.question && event.text?.trim(), "invalid question");
    const subject = state.events.at(-1)?.outputs;
    const field = current.contract?.subject;
    if (field !== undefined) {
      requireState(subject && Object.hasOwn(subject, field) && event.text.includes(String(subject[field])), "question must include the current approval subject");
    }
    state.question = { id: event.id, text: event.text, key: current.key, subject };
  } else if (event.action === "answer") {
    requireState(state.question && event.id === state.question.id, "unexpected decision");
    requireState(["approve", "cancel", "revise"].includes(event.answer), "invalid decision");
    if (event.answer === "cancel") state.cancelled = true;
    if (event.answer === "approve") {
      requireState(current.contract?.approval === "required", "expected report");
      state.index++;
    }
    if (event.answer === "revise") {
      const previous = steps[state.index - 1];
      requireState(previous?.kind === "task" && current.contract?.approval === "required", "cannot revise");
      delete state.results[previous.key];
      state.index--;
    }
    state.question = null;
  } else if (event.action === "report") {
    requireState(Array.isArray(event.reports) && event.reports.length, "missing reports");
    for (const report of event.reports) {
      const step = steps[state.index];
      requireState(report.outputs && typeof report.outputs === "object" && !Array.isArray(report.outputs), "missing report outputs");
      requireState(step?.kind === "user" && !step.contract?.approval && report.key === step.key, "report crosses decision or task");
      report.outputs = normalizeValues(step.contract, report.outputs);
      validateValues(step.contract?.outputs, report.outputs);
      state.results[step.key] = report.outputs;
      state.index++;
    }
    state.question = null;
  } else {
    requireState(event.action === "complete" && !user && !state.question, "human input required");
    requireState(event.outputs && typeof event.outputs === "object" && !Array.isArray(event.outputs), "missing outputs");
    if (current.contract?.effect === "external") {
      requireState(state.effect?.id === event.id && state.effect.evidence, "effect requires reconciliation");
      state.effect = null;
    }
    const scope = current.key.split("/").slice(0, -1);
    try {
      event.outputs = normalizeValues(current.contract, event.outputs);
      validateResult(current.contract, event.outputs, resolveInputs(current.context, current.inputs, state.results), scope, state.results);
      state.results[current.key] = event.outputs;
      let returned = event.outputs;
      for (const {call, key, contract, context} of current.returnMappings ?? []) {
        validateResult(contract, returned, resolveInputs(context, current.inputs, state.results), key.split("/"), state.results);
        const mapped = Object.fromEntries(Object.entries(call.contract.returns ?? {}).map(([name, remote]) => [name, returned[remote]]));
        validateValues(call.contract.outputs, mapped);
        state.results[key] = mapped;
        returned = mapped;
      }
    } catch (error) {
      throw outputValidationError(error, current);
    }
    state.index++;
  }
  state.events.push(event);
  advance(state, steps);
}

export async function runSteps(command, model, definitions, options) {
  const file = options.state;
  const signature = createHash("sha256").update(JSON.stringify([model, ...definitions])).digest("hex");
  const lock = file + ".lock";
  let record;
  let initialEventCount;
  await acquireStateLock(lock, String(process.pid));
  try {
    const start = command === "start";
    record = start ? { version: 1, run: options.runId ?? randomUUID(), managed: options.managed, signature, endpoint: options.endpoint ?? model.contract?.endpoint, inputs: JSON.parse(options.inputs ?? "{}"), events: [] }
      : JSON.parse(await readFile(file, "utf8"));
    initialEventCount = record.events.length;
    requireState(record.version === 1 && record.signature === signature, "definition or state version changed");
    if (!start && options.managed) {
      requireState(!record.managed?.files ||
        JSON.stringify(record.managed.files) === JSON.stringify(options.managed.files), "saved definition list changed");
      record.managed = options.managed;
    }
    if (options.guidance !== undefined) {
      requireState(["batch", "step"].includes(options.guidance), "invalid guidance");
      requireState(start || !["next","resume"].includes(command), "change guidance with a progress update");
      record.guidance = options.guidance;
    }
    const steps = expand(model, definitions, record.inputs);
    const endpoint = record.endpoint;
    if (endpoint !== undefined) {
      const end = steps.findLastIndex(step => step.key === endpoint || step.key.startsWith(endpoint + "/"));
      requireState(end >= 0 && steps[end].kind !== "gateway", "unknown endpoint");
      steps.length = end + 1;
    }
    const state = { index: 0, events: [], results: Object.create(null), question: null, inputs: record.inputs };
    requireState(steps[0]?.kind !== "gateway", "initial gateway requires a decision");
    for (const event of record.events) apply(state, steps, event);
    const managed = Boolean(record.managed);
    const tokenFor = step => createHash("sha256").update(JSON.stringify([record.run + "/" + record.events.length, step.key])).digest("hex");
    if (command === "respond") {
      const step = steps[state.index];
      requireState(step && !state.cancelled && options.response === tokenFor(step), "stale or invalid response ID");
      requireRetryAllowed(record, options.response, step, options["human-review"]);
      requireState(step.contract?.effect !== "external", "external effect requires explicit begin and reconciliation");
      options.revision = record.run + "/" + record.events.length;
      options.step = step.key;
      if (step.contract?.approval === "required") {
        requireState(state.question, "missing approval question");
        command = "answer";
        options.question = state.question.id;
        options.answer = options.value;
      } else {
        const types = step.contract?.outputs ?? {};
        const keys = Object.keys(types);
        let value = options.value;
        try { value = JSON.parse(value); } catch { /* plain text */ }
        const outputs = keys.length === 0 && value === "done" ? {}
          : keys.length === 1 && (value === null || typeof value !== "object")
            ? { [keys[0]]: value } : value;
        if (step.kind === "user") {
          command = "report";
          const group = [];
          for (const item of steps.slice(state.index)) {
            if (item.kind !== "user" || item.contract?.approval) break;
            group.push(item);
            if (record.guidance !== "batch") break;
          }
          if (value === "done" || value?.done !== undefined) {
            const count = value === "done" ? 1 : value.done;
            requireState(Number.isInteger(count) && count > 0 && count <= group.length, "invalid report count");
            group.splice(count);
            requireState(group.every(item => !Object.keys(item.contract?.outputs ?? {}).length), "report requires outputs");
            options.reports = JSON.stringify(group.map(item => ({key: item.key, outputs: {}})));
          } else {
            options.reports = JSON.stringify([{key: step.key, outputs}]);
          }
        } else {
          command = "complete";
          options.outputs = JSON.stringify(outputs);
        }
      }
    }
    if (command === "complete") {
      const step = steps[state.index];
      requireState(step && !state.cancelled, "unexpected step");
      requireState(options.revision === record.run + "/" + record.events.length, "stale revision");
      requireState(options.step === step.key, "unexpected step");
      requireRetryAllowed(record, tokenFor(step), step, options["human-review"]);
    }
    if (!start && !["resume", "next"].includes(command)) {
      requireState(options.revision === record.run + "/" + record.events.length, "stale revision");
      const event = { action: command, key: options.step };
      if (options["human-review"]) event.humanReviewed = true;
      if (command === "wait") Object.assign(event, { text: options.question, id: randomUUID() });
      if (command === "answer") Object.assign(event, { id: options.question, answer: options.answer });
      if (command === "complete") Object.assign(event, { outputs: JSON.parse(options.outputs), id: options.effect });
      if (command === "begin") event.id = randomUUID();
      if (command === "reconcile") Object.assign(event, { id: options.effect, outcome: options.outcome, evidence: options.evidence });
      if (command === "report") event.reports = JSON.parse(options.reports);
      const current = steps[state.index];
      const verification = current?.contract?.verify;
      if (command === "complete" && verification) {
        requireState(event.key === current.key, "unexpected step");
        const artifact = state.results.build;
        requireState(artifact?.archive_id && artifact?.archive_path, "missing archive evidence");
        const actual = await inspectZip(artifact.archive_path, artifact.archive_id);
        if (verification === "zip-inspect") {
          event.outputs = { ...actual };
        } else {
          requireState(actual.decision === "allow" && state.results["inspect/count"]?.archive_id === actual.archive_id, "archive recheck failed");
        }
      }
      apply(state, steps, event);
      record.events.push(event);
    }
    const pending = steps[state.index];
    if (managed && (start || !["next", "resume"].includes(command)) && !state.cancelled && pending?.contract?.approval === "required" && !state.question) {
      const field = pending.contract.subject;
      const subject = field === undefined ? "" : String(state.events.at(-1)?.outputs?.[field]);
      const event = {action: "wait", key: pending.key, id: randomUUID(), text: subject + " この内容で確定してよいですか？"};
      apply(state, steps, event);
      record.events.push(event);
    }
    const raw = state.cancelled ? null : steps[state.index];
    const current = raw ? {...raw, inputs: resolveInputs(raw.context, raw.inputs, state.results)} : null;
    let outputs = null;
    if (!current && !state.cancelled && record.endpoint !== undefined) {
      outputs = state.results[record.endpoint] ?? state.results[steps.at(-1)?.key] ?? {};
    } else if (!current && !state.cancelled) {
      const lastStep = steps.at(-1);
      const finalMapping = lastStep?.returnMappings?.at(-1);
      outputs = state.results[finalMapping?.key ?? lastStep?.key] ?? {};
      try {
        validateResult(model.contract, outputs, record.inputs, [], state.results);
      } catch (error) {
        throw outputValidationError(error, lastStep);
      }
    }
    const last = state.events.at(-1);
    const previous = steps.find(step => step.key === last?.key);
    const summary = previous?.contract?.summary && last.action === "complete" ? renderSummary(previous.contract, last.outputs) : null;
    if (start || !["resume", "next"].includes(command)) {
      const temp = file + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(record), { flag: "wx", mode: 0o600 });
        if (start) await link(temp, file);
        else await rename(temp, file);
      } finally {
        await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; });
      }
    }
    const operations = [];
    for (const step of steps.slice(state.index)) {
      if (!current || step.kind !== "user" || step.contract?.approval) break;
      operations.push({key: step.key, name: step.name});
      if (record.guidance !== "batch") break;
    }
    const actor = current?.kind === "user" ? "human" : current ? "ai" : null;
    const action = current?.presentation?.action ?? (state.question ? "approval" : actor === "human" ? "input" : actor === "ai" ? "execute" : null);
    const conditional = current?.contract?.display_by_input;
    const conditionalText = conditional
      ? (Object.hasOwn(current.inputs, conditional.field) ? conditional.present : conditional.absent)
        .replace(/\{\{([^{}]+)\}\}/g, (_, field) => {
          const outputs = state.results[steps[state.index - 1]?.key];
          requireState(outputs && Object.hasOwn(outputs, field), `missing preceding display output ${field}`);
          return String(outputs[field]);
        })
      : undefined;
    const displayText = actor === "human"
      ? conditionalText ?? current.presentation?.display?.replace(/\{\{(.*?)\}\}/g, (_, key) => String(state.question?.subject?.[key])) ?? state.question?.text ?? current.name
      : null;
    const display = displayText ? "[miku-bpmn] " + displayText.replace(/^(?:\[miku-bpmn\]\s*)+/, "") : null;
    const validationRetries = managed && current ? record.outputRejections?.[tokenFor(current)] ?? 0 : undefined;
    return { ...(managed ? {actor, action, waitForHuman: actor === "human", instruction: actor === "ai" ? current.body.join("\n").trim() : null, display,
        ...(actor === "ai" ? {validationRetries, validationRetryLimit:MAX_OUTPUT_CORRECTIONS,
          lastValidationError: record.outputRejectionDetails?.[tokenFor(current)] ?? null} : {})} : {}),
      ...(managed && current ? {responseId: tokenFor(current), expected: current.contract?.outputs ?? {}} : {}), guidance: record.guidance ?? "step", operations, revision: record.run + "/" + record.events.length, status: state.cancelled ? "cancelled" : !current ? "complete" : state.effect && !state.effect.evidence ? "reconcile" : state.question ? "waiting" : "ready",
      effect: state.effect ?? null,
      outputs, next: current ?? null, question: state.question, results: state.results, summary: summary ?? null };
  } catch (error) {
    if (error.code === "output_validation" && error.retryable && record?.managed && initialEventCount !== undefined) {
      record.events.length = initialEventCount;
      const rejectedResponse = createHash("sha256").update(JSON.stringify([record.run + "/" + initialEventCount, error.step])).digest("hex");
      record.outputRejections ??= {};
      const attempts = (record.outputRejections[rejectedResponse] ?? 0) + 1;
      record.outputRejections[rejectedResponse] = attempts;
      error.attempts = attempts;
      error.retryLimit = MAX_OUTPUT_CORRECTIONS;
      error.retryable = attempts <= MAX_OUTPUT_CORRECTIONS;
      record.outputRejectionDetails ??= {};
      record.outputRejectionDetails[rejectedResponse] = {
        code: error.code, step: error.step, message: error.message, attempts,
        retryLimit: MAX_OUTPUT_CORRECTIONS, retryable: error.retryable
      };
      const temp = file + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(record), { flag: "wx", mode: 0o600 });
        await rename(temp, file);
      } finally {
        await unlink(temp).catch(tempError => { if (tempError.code !== "ENOENT") throw tempError; });
      }
    }
    throw error;
  } finally {
    await unlink(lock);
  }
}
