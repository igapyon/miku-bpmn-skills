import { inspectZip } from "./zip.mjs";
import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, rename, unlink, link } from "node:fs/promises";
import { validateValues, renderSummary, bindingReference } from "./contract.mjs";

function requireState(ok, reason) {
  if (!ok) throw new Error(reason);
}

function expand(owner, definitions, inputs, path = [], ancestors = [], context = null) {
  requireState(!ancestors.includes(owner), "recursive call");
  if (!context) {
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
      const childContext = node.called ? { bindings: node.contract.bindings, types: {...child.contract?.inputs, ...Object.fromEntries(Object.entries(child.contract?.optional_inputs ?? {}).filter(([key]) => Object.hasOwn(node.contract.bindings ?? {}, key)))}, parent: context, inputs, path } : context;
      const nested = expand(child, definitions, inputs, key, [...ancestors, owner], childContext);
      if (node.called) {
        const last = nested.at(-1);
        last.returnMappings = [...(last.returnMappings ?? []), { call: node, key: key.join("/"), outputs: child.contract?.outputs ?? {} }];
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
  validateValues(context.types, mapped);
  return mapped;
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
    if (event.outcome === "not-applied") state.effect = null;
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
    validateValues(current.contract?.outputs, event.outputs);
    state.results[current.key] = event.outputs;
    let returned = event.outputs;
    for (const {call, key, outputs} of current.returnMappings ?? []) {
      validateValues(outputs, returned);
      const mapped = Object.fromEntries(Object.entries(call.contract.returns ?? {}).map(([name, remote]) => [name, returned[remote]]));
      validateValues(call.contract.outputs, mapped);
      state.results[key] = mapped;
      returned = mapped;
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
  await writeFile(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  try {
    const start = command === "start";
    const record = start ? { version: 1, run: randomUUID(), signature, endpoint: options.endpoint ?? model.contract?.endpoint, inputs: JSON.parse(options.inputs ?? "{}"), events: [] }
      : JSON.parse(await readFile(file, "utf8"));
    requireState(record.version === 1 && record.signature === signature, "definition or state version changed");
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
    const state = { index: 0, events: [], results: Object.create(null), question: null };
    requireState(steps[0]?.kind !== "gateway", "initial gateway requires a decision");
    for (const event of record.events) apply(state, steps, event);
    if (!start && !["resume", "next"].includes(command)) {
      requireState(options.revision === record.run + "/" + record.events.length, "stale revision");
      const event = { action: command, key: options.step };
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
    const raw = state.cancelled ? null : steps[state.index];
    const current = raw ? {...raw, inputs: resolveInputs(raw.context, raw.inputs, state.results)} : null;
    let outputs = null;
    if (!current && !state.cancelled && record.endpoint !== undefined) {
      outputs = state.results[record.endpoint] ?? state.results[steps.at(-1)?.key] ?? {};
    } else if (!current && !state.cancelled) {
      const lastStep = steps.at(-1);
      const finalMapping = lastStep?.returnMappings?.at(-1);
      outputs = state.results[finalMapping?.key ?? lastStep?.key] ?? {};
      validateValues(model.contract?.outputs, outputs);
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
    }
    return { guidance: record.guidance ?? "step", operations, revision: record.run + "/" + record.events.length, status: state.cancelled ? "cancelled" : !current ? "complete" : state.effect && !state.effect.evidence ? "reconcile" : state.question ? "waiting" : "ready",
      effect: state.effect ?? null,
      outputs, next: current ?? null, question: state.question, results: state.results, summary: summary ?? null };
  } finally {
    await unlink(lock);
  }
}
