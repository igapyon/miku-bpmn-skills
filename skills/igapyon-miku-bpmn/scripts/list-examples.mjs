import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const examplesRoot = fileURLToPath(new URL("../examples/", import.meta.url));
const bpmnRoot = path.join(examplesRoot, "bpmn");
const miningRoot = path.join(examplesRoot, "process-mining");
const processFields = ["id", "name", "summary", "scope", "process_mining"];
const miningFields = ["topic", "summary"];

function readMetadata(filePath, fields) {
  const content = readFileSync(filePath, "utf8");
  const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
  if (!frontMatter) throw new Error(`${filePath}: missing front matter`);

  // The catalog uses a flat YAML mapping with JSON-quoted strings.
  const values = new Map();
  for (const line of frontMatter[1].split(/\r?\n/)) {
    const match = /^([a-z_]+):[ \t]+("(?:[^"\\]|\\.)*")[ \t]*$/.exec(line);
    if (!match || !fields.includes(match[1]) || values.has(match[1])) {
      throw new Error(`${filePath}: invalid front matter line: ${line}`);
    }
    const [, key, quoted] = match;
    const value = JSON.parse(quoted);
    if (!value.trim() || /[\r\n]/.test(value)) {
      throw new Error(`${filePath}: ${key} must be a nonempty single-line string`);
    }
    values.set(key, value);
  }
  for (const field of fields) {
    if (!values.has(field)) throw new Error(`${filePath}: missing ${field}`);
  }
  return Object.fromEntries(values);
}

export function listExamples() {
  const ids = readdirSync(bpmnRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^P\d{5}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  if (ids.length === 0) throw new Error(`${bpmnRoot}: no example directories found`);

  return ids.map((id) => {
    const definitionPath = path.join(bpmnRoot, id, `${id}-00000.md`);
    const metadata = readMetadata(definitionPath, processFields);
    if (metadata.id !== id) throw new Error(`${definitionPath}: expected id ${id}`);

    const processMiningPath = path.resolve(path.dirname(definitionPath), metadata.process_mining);
    const fromMiningRoot = path.relative(miningRoot, processMiningPath);
    if (path.isAbsolute(metadata.process_mining) || path.isAbsolute(fromMiningRoot)
      || fromMiningRoot.startsWith(`..${path.sep}`) || !fromMiningRoot.endsWith(".md")
      || !statSync(processMiningPath, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`${definitionPath}: invalid process_mining reference ${metadata.process_mining}`);
    }
    return {
      ...metadata,
      definition_path: definitionPath,
      process_mining_path: processMiningPath,
      process_mining_metadata: readMetadata(processMiningPath, miningFields),
    };
  });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.stdout.write(`${JSON.stringify(listExamples(), null, 2)}\n`);
}
