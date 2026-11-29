import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listExamples } from "../skills/igapyon-miku-bpmn/scripts/list-examples.mjs";

const args = process.argv.slice(2);
const check = args[0] === "--check";
if (args.length > (check ? 1 : 0)) {
  throw new Error("Usage: node scripts/update-example-list.mjs [--check]");
}

const root = fileURLToPath(new URL("../", import.meta.url));
const readmePath = path.join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const start = "<!-- BEGIN GENERATED EXAMPLE LIST -->";
const end = "<!-- END GENERATED EXAMPLE LIST -->";
const startAt = readme.indexOf(start);
const endAt = readme.indexOf(end);
if (startAt === -1 || endAt <= startAt
  || startAt !== readme.lastIndexOf(start) || endAt !== readme.lastIndexOf(end)) {
  throw new Error("README.md must contain one pair of example list markers");
}

const linkPath = (target) => path.relative(root, target).split(path.sep).map(encodeURIComponent).join("/");
const escapeCell = (value) => value.replace(/[\\[\]|]/g, "\\$&");
const rows = listExamples().map((example) => [
  example.id,
  `[${escapeCell(example.name)}](${linkPath(example.definition_path)})`,
  escapeCell(example.summary),
  escapeCell(example.scope),
  `[${escapeCell(example.process_mining_metadata.topic)}](${linkPath(example.process_mining_path)})`,
]);
const eol = readme.includes("\r\n") ? "\r\n" : "\n";
const table = [
  "| 例 | Process 名 | 概要 | 適用範囲 | Process Mining の題材 |",
  "| --- | --- | --- | --- | --- |",
  ...rows.map((row) => `| ${row.join(" | ")} |`),
].join(eol);
const updated = [
  readme.slice(0, startAt + start.length),
  "",
  table,
  "",
  readme.slice(endAt),
].join(eol);
if (updated !== readme) {
  if (check) {
    throw new Error("README.md example list is out of date. Run npm run update:example-list.");
  }
  writeFileSync(readmePath, updated, "utf8");
}
