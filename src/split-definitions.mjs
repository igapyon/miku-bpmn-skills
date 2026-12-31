import { realpath, lstat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

async function optionalRoot(folder) {
  try {
    return await realpath(folder);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function resolveSplitDefinition(target, definitionRoot) {
  if (target.endsWith(".bpmn")) {
    const path = resolve(target);
    const directory = await realpath(dirname(path));
    return { file: join(directory, basename(path)), root: definitionRoot };
  }

  const match = /^(P\d{5})(?:-(\d{5}))?$/.exec(target);
  if (!match) throw new Error("Expected a Process ID or .bpmn file");
  const [, group, step = "00000"] = match;
  const name = group + "-" + step + ".bpmn";
  const location = dirname(fileURLToPath(import.meta.url));
  const candidateRoots = definitionRoot === undefined
    ? [
        resolve(location, "../examples/bpmn"),
        resolve(location, "../examples/split"),
        resolve(location, "../skills/igapyon-miku-bpmn/examples/bpmn"),
        resolve(location, "../tests/processes")
      ]
    : [resolve(definitionRoot)];
  const roots = new Set();
  for (const candidate of candidateRoots) {
    const root = await optionalRoot(candidate);
    if (root) roots.add(root);
  }
  if (definitionRoot !== undefined && !roots.size) throw new Error("Definition root not found: " + definitionRoot);

  const found = new Map();
  for (const root of roots) {
    for (const file of [join(root, name), join(root, group, name)]) {
      const entry = await lstat(file).catch(error => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
        throw error;
      });
      if (entry && (entry.isFile() || entry.isSymbolicLink())) found.set(file, root);
    }
  }
  if (!found.size) throw new Error("Process " + target + " not found; use --definition-root or a .bpmn path");
  if (found.size > 1) throw new Error("Ambiguous Process " + target + "; choose a .bpmn path: " + [...found.keys()].join(", "));
  const [[file, root]] = found;
  return { file, root };
}
