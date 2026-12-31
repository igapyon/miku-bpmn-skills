import { resolveSplitDefinition } from "./split-definitions.mjs";
import { normalizeSplitEnums, resolveSplitInputs, verifySplitOutput, verifySplitValue } from "./split-contract.mjs";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, realpath, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { splitCommand } from "./process-files.mjs";
import { acquireStateLock } from "./state-lock.mjs";

async function load(file) {
  const model = await splitCommand("inspect", file, {});
  const base = file.slice(0, -5);
  const hash = createHash("sha256");
  for (const extension of [".md", ".bpmn", ".mjs"]) {
    const bytes = await readFile(base + extension).catch(error => {
      if (extension === ".mjs" && error.code === "ENOENT") return Buffer.alloc(0);
      throw error;
    });
    hash.update(extension).update(String(bytes.length)).update(":").update(bytes);
  }
  const elements = model.elements.slice(1).map(node => ({ ...node, contract: model.contracts[node.id], instruction: model.instructions[node.id] }));
  const nodes = new Map(elements.filter(node => node.type !== "bpmn:SequenceFlow").map(node => [node.id, node]));
  const edges = elements.filter(node => node.type === "bpmn:SequenceFlow");
  const starts = [...nodes.values()].filter(node => node.type === "bpmn:StartEvent");
  if (starts.length !== 1) throw new Error("Expected one start event");
  for (const node of nodes.values()) {
    if (node.contract?.effect && node.type !== "bpmn:ServiceTask") throw new Error("External effect requires a Service Task at " + node.id);
    const outgoing = edges.filter(edge => edge.from === node.id);
    if (node.type === "bpmn:ExclusiveGateway" && outgoing.length === 1 && !outgoing[0].condition && !node.defaultFlow) {
      continue;
    }
    if (node.type === "bpmn:ExclusiveGateway" && (node.defaultFlow || outgoing.every(edge => edge.condition))) {
      const choices = new Set();
      for (const edge of outgoing) {
        if (edge.id === node.defaultFlow && !edge.condition) {
          edge.fallback = true;
          continue;
        }
        edge.conditions = (edge.condition ?? "").split(" and ").map(clause => {
          const match = /^([\w-]+)\.([\w-]+) == (true|false|"[\w.-]+")$/.exec(clause);
          if (!match || (!nodes.has(match[1]) && match[1] !== "input")) throw new Error("Invalid condition at " + edge.id);
          const [, from, property, literal] = match;
          return { from, property, value: JSON.parse(literal) };
        });
        const signature = JSON.stringify(edge.conditions.map(item => JSON.stringify(item)).sort());
        if (choices.has(signature)) throw new Error("Duplicate conditions at " + edge.id);
        choices.add(signature);
      }
      if (!choices.size || (node.defaultFlow && !outgoing.some(edge => edge.fallback))) {
        throw new Error("Missing condition or default flow at " + node.id);
      }
    } else if (node.type === "bpmn:ExclusiveGateway") {
      const decisions = new Set();
      for (const edge of outgoing) {
        const condition = /^([\w-]+)\.decision == "(approve|revise|cancel)"$/.exec(edge.condition ?? "");
        if (!condition || nodes.get(condition[1])?.type !== "bpmn:UserTask" || decisions.has(condition[2])) {
          throw new Error("Unsupported or duplicate condition at " + edge.id);
        }
        decisions.add(condition[2]);
        edge.answer = condition.slice(1);
      }
      if (decisions.size !== 3 || new Set(outgoing.map(edge => edge.answer[0])).size !== 1) {
        throw new Error("Expected three answers from one User Task at " + node.id);
      }
    } else {
      const allowed = ["StartEvent", "EndEvent", "Task", "UserTask", "ServiceTask", "CallActivity"];
      if (!allowed.some(type => node.type === "bpmn:" + type)) throw new Error("Unsupported type at " + node.id);
      if (outgoing.length !== (node.type === "bpmn:EndEvent" ? 0 : 1)) throw new Error("Invalid outgoing flow count at " + node.id);
    }
  }
  const ends = [...nodes.values()].filter(node => node.type === "bpmn:EndEvent");
  const fromStart = reachable([starts[0].id], edges, "from", "to");
  const toEnd = reachable(ends.map(node => node.id), edges, "to", "from");
  for (const id of nodes.keys()) {
    if (!fromStart.has(id)) throw new Error("Unreachable step " + id);
    if (!toEnd.has(id)) throw new Error("No route to an end event from " + id);
  }
  return { id: model.id, namespace: model.namespace, imports: model.imports, file, contract: model.contracts[model.id], nodes, edges, start: starts[0].id, signature: hash.digest("hex"), base };
}

function reachable(start, edges, source, target) {
  const seen = new Set(start);
  const pending = [...start];
  while (pending.length) {
    const id = pending.pop();
    for (const edge of edges) {
      if (edge[source] === id && !seen.has(edge[target])) {
        seen.add(edge[target]);
        pending.push(edge[target]);
      }
    }
  }
  return seen;
}

async function loadTree(file, definitionRoot) {
  const root = await realpath(definitionRoot ?? dirname(file));
  const models = new Map();
  async function visit(filename, stack) {
    const actual = await realpath(filename);
    const location = relative(root, actual);
    if (location === ".." || location.startsWith(".." + sep) || isAbsolute(location) || actual !== filename) {
      throw new Error("Definition is outside its physical definition root: " + filename);
    }
    for (const extension of [".md", ".mjs"]) {
      const companion = actual.slice(0, -5) + extension;
      const target = await realpath(companion).catch(error => {
        if (extension === ".mjs" && error.code === "ENOENT") return null;
        throw error;
      });
      if (target !== null && target !== companion) throw new Error("Use a physical definition file: " + companion);
    }
    const model = await load(actual);
    if (stack.includes(model.id)) throw new Error("Recursive call: " + [...stack, model.id].join(" -> "));
    if (models.has(model.id)) {
      const existing = models.get(model.id);
      if (existing.file !== actual) throw new Error("Conflicting process ID " + model.id);
      return existing;
    }
    for (const node of model.nodes.values()) {
      if (node.type !== "bpmn:CallActivity") continue;
      if (!/^[A-Za-z_][A-Za-z_0-9-]*$/.test(node.called ?? "")) throw new Error("Invalid call target at " + node.id);
      const expected = node.called + ".bpmn";
      const imports = model.imports.filter(item => basename(item.location ?? "") === expected);
      if (imports.length > 1) throw new Error("Ambiguous BPMN import at " + node.id);
      const item = imports[0];
      if (item && (!item.location || isAbsolute(item.location) || /[:\\]/.test(item.location))) {
        throw new Error("Expected a relative BPMN import at " + node.id);
      }
      const child = await visit(resolve(dirname(actual), item?.location ?? expected), [...stack, model.id]);
      if (child.id !== node.called || (item && item.namespace !== child.namespace)) {
        throw new Error("BPMN import does not match " + node.called + " at " + node.id);
      }
    }
    models.set(model.id, model);
    return model;
  }
  const rootModel = await visit(file, []);
  const signature = createHash("sha256").update(JSON.stringify([...models].map(([id, model]) =>
    [id, relative(root, model.file), model.signature]))).digest("hex");
  return { root, rootModel, models, signature };
}

export async function checkSplitDirectory(directory) {
  const root = await realpath(resolve(directory));
  const definitions = [];
  const issues = [];
  async function scan(folder) {
    const entries = await readdir(folder, { withFileTypes: true });
    const names = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const file = join(folder, entry.name);
      if (entry.isDirectory()) {
        await scan(file);
        continue;
      }
      const extension = /\.(?:md|bpmn|mmd|mjs)$/.exec(entry.name)?.[0];
      if (!extension) continue;
      if (entry.isSymbolicLink()) {
        issues.push(relative(root, file) + ": expected a physical file");
        continue;
      }
      if (!entry.isFile()) continue;
      const stem = entry.name.slice(0, -extension.length);
      if (extension === ".bpmn") definitions.push(file);
      else if (extension === ".mmd" || (extension === ".mjs" && /^P[0-9]{5}-[0-9]{5}$/.test(stem)) ||
          (extension === ".md" &&
          /^<!-- miku-bpmn: split-v1 -->\s*$/m.test(await readFile(file, "utf8")))) {
        if (!names.has(stem + ".bpmn")) issues.push(relative(root, file) + ": missing companion BPMN");
      }
    }
  }
  await scan(root);
  if (!definitions.length) issues.push("No BPMN definitions found");
  const files = [];
  const ids = new Map();
  for (const file of definitions) {
    try {
      const tree = await loadTree(file, root);
      await splitCommand("mermaid", file, { check: true });
      const id = tree.rootModel.id;
      const location = relative(root, file);
      if (ids.has(id)) throw new Error("Duplicate process ID " + id + " also found at " + ids.get(id));
      ids.set(id, location);
      files.push({ id, file: location });
    } catch (error) {
      issues.push(relative(root, file) + ": " + error.message);
    }
  }
  if (issues.length) throw new Error(issues.join("\n"));
  return { definitions: files.length, files };
}

function report(state, model) {
  const node = model.nodes.get(state.current);
  const key = model.id + "#" + node.id;
  const calls = state.frames.map(frame => frame.process + "#" + frame.call);
  const run = { runId: state.runId, version: state.version, revision: state.revision, calls };
  if (state.stopped || node.type === "bpmn:EndEvent") {
    const status = state.stopped ? "scope_complete" : "finished";
    return { ...run, status, key, results: state.results, history: state.history };
  }
  const details = {
    key, name: node.name, responseId: state.responseId,
    source: node.instruction && { file: model.base + ".md", line: node.instruction.line },
    instruction: node.instruction?.body,
    inputs: resolveSplitInputs(node.contract, state.results, key),
    outputSchema: node.contract?.output_schema,
    enums: node.contract?.enums,
    equalsInputs: node.contract?.equals_inputs,
    partial: state.partial
  };
  if (state.pending) {
    return { ...run, status: "reconcile_required", next: {
      ...details, kind: "reconcile", executionId: state.pending.executionId
    } };
  }
  const kind = { "bpmn:Task": "task", "bpmn:UserTask": "user", "bpmn:ServiceTask": "service" }[node.type];
  const answers = kind === "user" && !details.outputSchema ? ["approve", "revise", "cancel"] : undefined;
  return { ...run, status: "waiting", next: { ...details, kind, answers } };
}

function recordEvent(state, kind, key, details = {}) {
  const events = state.events ??= state.history.map((item, index) => ({
    sequence: index + 1, kind: "legacy", key: item
  }));
  const prior = events.filter(event => event.key === key);
  const latest = prior.at(-1);
  const visit = Math.max(0, ...prior.map(event => event.visit ?? 0));
  const startsVisit = ["legacy", "start", "flow", "call", "effect-started", "end"].includes(kind) ||
    kind === "completed" && !["effect-started", "reconciled", "partial-response"].includes(latest?.kind);
  events.push({
    sequence: events.length + 1, kind, key, visit: startsVisit ? visit + 1 : visit || 1,
    calls: state.frames.map(frame => frame.process + "#" + frame.call),
    ...details
  });
}

function prepareState(state, runId) {
  if (state.runId !== runId) throw new Error("Run ID does not match saved state");
  if (state.version === undefined) state.version = 1;
  if (state.version !== 1) throw new Error("Unsupported run state version " + state.version);
  if (state.events === undefined) {
    state.events = (state.history ?? []).map((key, index) => ({ sequence: index + 1, kind: "legacy", key }));
  }
  if (!Array.isArray(state.events)) throw new Error("Invalid run state events");
  let visits = new Map();
  let latestKinds = new Map();
  for (const event of state.events) {
    if (!event || typeof event.key !== "string") throw new Error("Invalid run state event");
    const visit = visits.get(event.key) ?? 0;
    if (!Number.isSafeInteger(event.visit) || event.visit < 1) {
      const startsVisit = ["legacy", "start", "flow", "call", "effect-started", "end"].includes(event.kind) ||
        event.kind === "completed" && !["effect-started", "reconciled", "partial-response"].includes(latestKinds.get(event.key));
      event.visit = startsVisit ? visit + 1 : visit || 1;
    }
    visits.set(event.key, Math.max(visit, event.visit));
    latestKinds.set(event.key, event.kind);
  }
  if (state.revision === undefined) state.revision = state.events?.length ?? state.history?.length ?? 0;
  if (!Number.isSafeInteger(state.revision) || state.revision < 0) throw new Error("Invalid run state revision");
  return state;
}

function historyReport(state) {
  return {
    runId: state.runId, version: state.version, revision: state.revision,
    current: state.process + "#" + state.current,
    events: state.events ?? state.history.map((key, index) => ({ sequence: index + 1, kind: "legacy", key }))
  };
}

async function historyDiagram(state, process) {
  const tree = await loadTree(state.file, state.definitionRoot);
  if (state.signature !== tree.signature) throw new Error("Definition changed since start; use JSON history to see recorded keys");
  const selected = process ?? state.process;
  const model = tree.models.get(selected);
  if (!model) throw new Error("Process is not part of this run: " + selected);
  const visited = new Set();
  const visits = new Map();
  const prefix = selected + "#";
  for (const event of historyReport(state).events) {
    if (!event.key.startsWith(prefix)) continue;
    const id = event.key.slice(prefix.length);
    if (["start", "flow", "call", "completed", "end", "legacy"].includes(event.kind)) {
      visited.add(id);
      visits.set(id, (visits.get(id) ?? 0) + 1);
    }
    if (event.kind === "flow" && event.to?.startsWith(prefix)) visited.add(event.to.slice(prefix.length));
  }
  const current = selected === state.process ? state.current : state.frames.find(frame => frame.process === selected)?.call;
  return splitCommand("trace", model.file, { overlay: { visited, visits, current } });
}

function advance(state, tree, completed) {
  const seen = new Set();
  while (true) {
    const model = tree.models.get(state.process);
    const node = model.nodes.get(state.current);
    const key = model.id + "#" + node.id;
    const visitKey = JSON.stringify([state.frames.map(frame => frame.call), key, completed]);
    if (seen.has(visitKey)) throw new Error("Automatic route repeats at " + key);
    seen.add(visitKey);
    const edges = model.edges.filter(edge => edge.from === node.id);
    let edge;
    if (completed || node.type === "bpmn:StartEvent") edge = edges[0];
    else if (node.type === "bpmn:CallActivity") {
      const inputs = resolveSplitInputs(node.contract, state.results, key);
      recordEvent(state, "call", key, { target: node.called, inputs: structuredClone(inputs) });
      state.frames.push({ process: state.process, call: node.id, results: state.results });
      state.history.push(key);
      const child = tree.models.get(node.called);
      state.process = child.id;
      state.current = child.start;
      const childInputs = { ...child.contract?.input_defaults, ...structuredClone(inputs) };
      verifySplitValue(child.contract?.input_schema, childInputs, child.id + " inputs");
      state.results = { input: childInputs };
      continue;
    } else if (node.type === "bpmn:EndEvent" && state.frames.length) {
      recordEvent(state, "end", key);
      const parent = state.frames.pop();
      const returned = { end: key, results: state.results };
      const call = tree.models.get(parent.process).nodes.get(parent.call);
      verifySplitOutput(call.contract, returned, resolveSplitInputs(call.contract, parent.results, parent.process + "#" + parent.call), parent.process + "#" + parent.call);
      parent.results[parent.call] = returned;
      state.process = parent.process;
      state.current = parent.call;
      state.results = parent.results;
      recordEvent(state, "return", parent.process + "#" + parent.call, { target: key, outputs: structuredClone(returned.results) });
      if ((!state.frames.length && state.stopAfter === parent.call) || state.stopAfter === parent.process + "#" + parent.call) {
        state.stopped = true;
        recordEvent(state, "scope-complete", parent.process + "#" + parent.call);
        break;
      }
      completed = true;
      continue;
    } else if (node.type === "bpmn:ExclusiveGateway") {
      if (edges.some(item => item.conditions)) {
        const matches = edges.filter(item => item.conditions?.every(({ from, property, value }) => {
          const actual = state.results[from]?.[property];
          if (typeof actual !== typeof value) throw new Error("Missing or invalid " + from + "." + property);
          return actual === value;
        }));
        if (matches.length > 1) throw new Error("Ambiguous routes at " + node.id);
        edge = matches[0] ?? edges.find(item => item.fallback);
      } else if (edges.length === 1) [edge] = edges;
      else edge = edges.find(item => state.results[item.answer[0]]?.decision === item.answer[1]);
      if (!edge) throw new Error("No matching decision at " + node.id);
    } else {
      if (node.type === "bpmn:EndEvent") recordEvent(state, "end", key);
      break;
    }
    recordEvent(state, "flow", model.id + "#" + edge.id, {
      from: model.id + "#" + edge.from, to: model.id + "#" + edge.to
    });
    state.history.push(model.id + "#" + edge.id);
    state.current = edge.to;
    completed = false;
  }
  state.responseId = randomUUID();
}

async function saveState(filename, state) {
  const temporary = filename + "." + randomUUID();
  try {
    state.version = 1;
    state.revision = (state.revision ?? 0) + 1;
    await writeFile(temporary, JSON.stringify(state), { mode: 0o600, flag: "wx" });
    await rename(temporary, filename);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
}

export function splitRunDirectory(options) {
  return resolve(options["run-dir"] ?? ".miku-bpmn-runs");
}

export async function runSplit(args, options) {
  const [operation, target, token] = args;
  if (!["start", "next", "history", "respond", "reconcile"].includes(operation) ||
      args.length !== (["respond", "reconcile"].includes(operation) ? 3 : 2)) throw new Error("Usage: split-run start|next|history|respond|reconcile TARGET");
  if (options.outputs !== undefined) throw new Error("split-run respond uses --value");
  const directory = splitRunDirectory(options);
  if (operation === "start") await mkdir(directory, { recursive: true });
  const runId = operation === "start" ? randomUUID() : target;
  if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error("Invalid run ID");
  const filename = join(directory, runId + ".json");
  const lock = filename + ".lock";
  const missingState = error => {
    if (error.code !== "ENOENT") throw error;
    throw new Error("Run state not found for " + runId + " in " + directory, { cause: error });
  };
  if (operation === "history") {
    const state = prepareState(JSON.parse(await readFile(filename, "utf8").catch(missingState)), runId);
    return options.mermaid ? historyDiagram(state, options.process) : historyReport(state);
  }
  await acquireStateLock(lock, "").catch(missingState);
  try {
    let state;
    let tree;
    if (operation === "start") {
      const { file, root } = await resolveSplitDefinition(target, options["definition-root"]);
      tree = await loadTree(file, root);
      const stopAfter = options["stop-after"];
      if (stopAfter) {
        const [process, step, extra] = stopAfter.includes("#") ? stopAfter.split("#") : [tree.rootModel.id, stopAfter];
        const node = tree.models.get(process)?.nodes.get(step);
        if (extra !== undefined || !["Task", "UserTask", "ServiceTask", "CallActivity"].some(type => node?.type === "bpmn:" + type)) {
          throw new Error("--stop-after must identify a task or Call Activity");
        }
      }
      const given = JSON.parse(options.inputs ?? "{}");
      if (!given || typeof given !== "object" || Array.isArray(given)) throw new Error("--inputs requires a JSON object");
      const contract = tree.rootModel.contract;
      const inputs = { ...contract?.input_defaults, ...given };
      verifySplitValue(contract?.input_schema, inputs, tree.rootModel.id + " inputs");
      state = { version: 1, revision: 0, runId, file, definitionRoot: tree.root, signature: tree.signature, current: tree.rootModel.start,
        process: tree.rootModel.id, frames: [], stopAfter,
        workDir: resolve(options["work-dir"] ?? directory), results: { input: inputs }, history: [], events: [] };
      recordEvent(state, "start", tree.rootModel.id + "#" + state.current);
      advance(state, tree, false);
    } else {
      state = prepareState(JSON.parse(await readFile(filename, "utf8").catch(missingState)), runId);
      tree = await loadTree(state.file, state.definitionRoot);
      const model = tree.models.get(state.process);
      if (state.signature !== tree.signature) throw new Error("Definition changed since start");
      if (operation === "next") return report(state, model);
      if (token !== state.responseId) throw new Error("Stale response ID");
      if (state.pending && operation !== "reconcile") throw new Error("Run split-run reconcile before retrying this operation");
      if (!state.pending && operation === "reconcile") throw new Error("No pending external operation");
      const node = model.nodes.get(state.current);
      if (state.stopped || node.type === "bpmn:EndEvent") throw new Error("Run is finished");
      const key = model.id + "#" + node.id;
      const inputs = resolveSplitInputs(node.contract, state.results, key);
      const structuredAnswer = node.type === "bpmn:UserTask" && node.contract?.output_schema;
      if (options.partial && (!structuredAnswer || operation !== "respond")) throw new Error("--partial requires a structured User Task response");
      let value;
      let rawResponse;
      if (node.type === "bpmn:ServiceTask") {
        if (!options["allow-handlers"]) throw new Error("Use --allow-handlers for trusted local code");
        const external = node.contract?.effect === "external";
        const executionId = state.pending?.executionId ?? randomUUID();
        const module = await import(pathToFileURL(model.base + ".mjs"));
        const handler = module.handlers && Object.hasOwn(module.handlers, node.id) ? module.handlers[node.id] : undefined;
        const reconcile = module.reconcilers && Object.hasOwn(module.reconcilers, node.id) ? module.reconcilers[node.id] : undefined;
        if (typeof handler !== "function" || (external && typeof reconcile !== "function")) {
          throw new Error("Missing handler or reconciler for " + node.id);
        }
        const context = { workDir: state.workDir, inputs, results: state.results, runId, executionId };
        if (operation === "reconcile") {
          const outcome = await reconcile(context);
          if (outcome?.status === "not-applied") {
            recordEvent(state, "reconciled", key, { executionId, outcome: "not-applied", inputs: structuredClone(inputs) });
            delete state.pending;
            state.responseId = randomUUID();
            await saveState(filename, state);
            return report(state, model);
          }
          if (outcome?.status !== "applied") throw new Error("External result is unknown at " + key);
          recordEvent(state, "reconciled", key, { executionId, outcome: "applied", inputs: structuredClone(inputs), outputs: structuredClone(outcome.outputs) });
          value = outcome.outputs;
        } else {
          if (external) {
            recordEvent(state, "effect-started", key, { executionId, inputs: structuredClone(inputs) });
            state.pending = { key, executionId };
            await saveState(filename, state);
          }
          value = await handler(context);
        }
      } else if (node.type === "bpmn:UserTask" && !structuredAnswer) {
        rawResponse = options.value;
        const decision = { "承認": "approve", "再検討": "revise", "中止": "cancel" }[options.value] ?? options.value;
        if (!["approve", "revise", "cancel"].includes(decision)) {
          throw new Error("Expected approve, revise or cancel. 回答を受け付けられませんでした。next で応答 ID を確認し、承認・再検討・中止のいずれかを指定してください。");
        }
        value = { decision };
      } else {
        value = JSON.parse(options.value ?? "null");
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object");
        if (node.type === "bpmn:UserTask") rawResponse = options.value;
      }
      if (structuredAnswer) value = { ...state.partial, ...value };
      if (node.type === "bpmn:UserTask") value = normalizeSplitEnums(node.contract, value, key);
      if (options.partial) {
        const { required, ...partialSchema } = node.contract.output_schema;
        verifySplitValue(partialSchema, value, key + " partial outputs");
        recordEvent(state, "partial-response", key, { fields: Object.keys(value), inputs: structuredClone(inputs), rawResponse, outputs: structuredClone(value) });
        state.partial = value;
        state.responseId = randomUUID();
        await saveState(filename, state);
        return report(state, model);
      }
      verifySplitOutput(node.contract, value, inputs, key);
      const actor = node.type === "bpmn:UserTask" ? "user" : node.type === "bpmn:ServiceTask" ? "service" : "agent";
      recordEvent(state, "completed", key, { actor, inputs: structuredClone(inputs), outputs: structuredClone(value),
        ...(node.type === "bpmn:UserTask" && { rawResponse }),
        ...(state.pending && { executionId: state.pending.executionId })
      });
      delete state.partial;
      delete state.pending;
      state.results[node.id] = value;
      state.history.push(model.id + "#" + node.id);
      if ((!state.frames.length && state.stopAfter === node.id) || state.stopAfter === key) {
        state.stopped = true;
        recordEvent(state, "scope-complete", key);
      } else advance(state, tree, true);
    }
    await saveState(filename, state);
    return report(state, tree.models.get(state.process));
  } finally {
    await unlink(lock);
  }
}
