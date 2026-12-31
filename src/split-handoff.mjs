import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { runSplit, splitRunDirectory } from "./split-run.mjs";

const format = "miku-bpmn-handoff-v1";

export async function writeSplitHandoff(path, result, options) {
  const file = resolve(path);
  const handoff = { format, runDirectory: splitRunDirectory(options), ...result };
  await writeFile(file, JSON.stringify(handoff, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return { file, runId: result.runId, status: result.status };
}

export async function resumeSplitHandoff(path) {
  let saved;
  try {
    saved = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(path + ": could not read handoff: " + error.message, { cause: error });
  }
  if (saved?.format !== format || typeof saved.runId !== "string" ||
      typeof saved.runDirectory !== "string" || !isAbsolute(saved.runDirectory)) {
    throw new Error(path + ": invalid split-run handoff");
  }
  const current = await runSplit(["next", saved.runId], { "run-dir": saved.runDirectory });
  const stale = saved.status !== current.status ||
    (saved.next?.key ?? saved.key) !== (current.next?.key ?? current.key) ||
    saved.next?.responseId !== current.next?.responseId;
  const handoff = { file: resolve(path), stale };
  if (stale && current.next && saved.next?.key === current.next.key) {
    const before = saved.next.inputs ?? {};
    const after = current.next.inputs ?? {};
    const names = new Set([...Object.keys(before), ...Object.keys(after)]);
    handoff.changedInputs = [...names].filter(name =>
      Object.hasOwn(before, name) !== Object.hasOwn(after, name) ||
      !isDeepStrictEqual(before[name], after[name])
    ).sort();
  }
  return { ...current, runDirectory: saved.runDirectory, handoff };
}
