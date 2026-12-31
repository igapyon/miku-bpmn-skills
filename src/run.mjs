import { randomUUID } from "node:crypto";
import { mkdir, realpath, readFile } from "node:fs/promises";
import { resolve, join, relative, isAbsolute, sep } from "node:path";
import { homedir } from "node:os";
import { parseMarkdown, validateModel } from "./markdown.mjs";
import { runSteps } from "./runtime.mjs";

const processId = /^P[0-9]{5}-[0-9]{5}$/;

function explicitPaths(entries = []) {
  const paths = new Map();
  for (const entry of entries) {
    const split = entry.indexOf("=");
    const id = entry.slice(0, split);
    const path = entry.slice(split + 1);
    if (split < 0 || !processId.test(id) || !path || paths.has(id)) {
      throw new Error("expected unique --definition PROCESS_ID=relative/path.md");
    }
    paths.set(id, path);
  }
  return paths;
}

function outside(path) {
  return isAbsolute(path) || path === ".." || path.startsWith(".." + sep);
}

async function loadDefinitions(root, id, paths, pinned) {
  const actualRoot = await realpath(root);
  const files = new Map();
  const definitions = new Map();
  async function visit(key, ancestors = []) {
    if (ancestors.includes(key)) throw new Error("recursive call: " + [...ancestors, key].join(" -> "));
    if (definitions.has(key)) return definitions.get(key);
    const chain = [...ancestors, key];
    const path = paths.get(key) ?? (pinned ? null : key + ".md");
    let model;
    try {
      if (!processId.test(key) || !path || isAbsolute(path)) throw new Error("invalid definition path or ID");
      const filename = resolve(actualRoot, path);
      if (outside(relative(actualRoot, filename))) throw new Error("definition is outside the root");
      const actual = await realpath(filename);
      if (outside(relative(actualRoot, actual))) throw new Error("definition is outside the root");
      const standard = join(actualRoot, key + ".md");
      if (!pinned && paths.has(key) && filename !== standard) {
        const existing = await realpath(standard).catch(error => {
          if (error.code !== "ENOENT") throw error;
          return null;
        });
        if (existing !== null) throw new Error("both standard and explicit definitions exist");
      }
      model = parseMarkdown(await readFile(actual, "utf8"));
      if (model.ident !== key) throw new Error("definition declares " + model.ident + ", expected " + key);
      files.set(key, relative(actualRoot, filename));
    } catch (error) {
      throw new Error(chain.join(" -> ") + ": " + error.message, {cause:error});
    }
    async function walk(node) {
      if (node.called) await visit(node.called, chain);
      for (const child of node.children) await walk(child);
    }
    await walk(model);
    definitions.set(key, model);
    return model;
  }
  const model = await visit(id);
  if (pinned && files.size !== paths.size) throw new Error("saved definition list changed");
  definitions.delete(id);
  for (const child of definitions.values()) validateModel(child, undefined, definitions);
  validateModel(model, undefined, definitions);
  return { model, definitions, files: [...files] };
}

export async function runManaged(args, options) {
  const [operation, target, token] = args;
  const defaultStateRoot = process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state");
  const directory = resolve(options["run-dir"] ?? join(defaultStateRoot, "miku-bpmn", "runs"));
  const start = operation === "start";
  if (!["start", "next", "respond"].includes(operation) || !target ||
      args.length !== (operation === "respond" ? 3 : 2)) throw new Error("usage: run start PROCESS | run next RUN_ID | run respond RUN_ID RESPONSE_ID");
  if (operation === "respond" && options.outputs !== undefined) {
    throw new Error("run respond uses --value, not --outputs");
  }
  await mkdir(directory, { recursive: true });
  const run = start ? randomUUID() : target;
  if (!/^[0-9a-f-]{36}$/.test(run)) throw new Error("invalid run ID");
  const state = join(directory, run + ".json");
  let metadata;
  if (start) {
    metadata = { root: resolve(options["definition-root"] ?? "."), id: /^P[0-9]{5}$/.test(target) ? target + "-00000" : target };
  } else {
    let saved;
    try { saved = await readFile(state, "utf8"); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      throw new Error(`run state not found: ${state}. If start used --run-dir, repeat the same --run-dir; do not start a new run to recover.`, {cause:error});
    }
    metadata = JSON.parse(saved).managed;
  }
  if (!metadata) throw new Error("not a managed run");
  if (metadata.files && options.definition?.length) throw new Error("run already has a saved definition list");
  const paths = metadata.files ? new Map(metadata.files) : explicitPaths(options.definition);
  const { model, definitions, files } = await loadDefinitions(metadata.root, metadata.id, paths, Boolean(metadata.files));
  const result = await runSteps(start ? "start" : operation, model, definitions, {
    ...options, state, managed: {...metadata, files}, runId: run, response: token
  });
  return { runId: run, ...result };
}
