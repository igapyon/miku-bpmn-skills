import { scriptAnchors } from "./script-anchors.mjs";
import { adjacentLocations, anchorAt, markdownLocations, xmlLocations } from "./anchor-locations.mjs";
import { readSplitContracts } from "./split-contract.mjs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import { readBpmn } from "./bpmn.mjs";

const marker = "<!-- miku-bpmn: split-v1 -->";
const optional = async path => readFile(path, "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null;
});

function index(source, pattern, file) {
  const positions = new Map();
  for (const match of source.matchAll(pattern)) {
    const id = match[1] ?? match[2];
    if (positions.has(id)) throw new Error(file + ": duplicate anchor " + id);
    positions.set(id, source.slice(0, match.index).split("\n").length);
  }
  return positions;
}

export async function splitCommand(command, file, options) {
  const entry = resolve(file);
  const extension = extname(entry);
  if (![".md", ".bpmn", ".mmd", ".mjs"].includes(extension)) throw new Error("Expected a split definition file");
  const base = entry.slice(0, -extension.length);
  const key = basename(base);
  const md = await readFile(base + ".md", "utf8");
  if (!md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "").trimStart().startsWith(marker)) throw new Error(base + ".md: missing split-v1 marker");
  const xml = await readFile(base + ".bpmn", "utf8");
  const siblingIds = (await readdir(dirname(entry), { withFileTypes: true }))
    .filter(item => item.isFile() && item.name.endsWith(".bpmn"))
    .map(item => item.name.slice(0, -5));
  const root = await readBpmn(xml, [...siblingIds, ...(options["call-target"] ?? [])]);
  const [process] = root.rootElements.filter(node => node.$type === "bpmn:Process");
  const elements = [process, ...walk(process)];
  if (process.id !== key) throw new Error("Expected process ID " + key);
  const ids = new Set();
  for (const element of elements) {
    if (!/^[A-Za-z_][A-Za-z_0-9-]*$/.test(element.id ?? "") || ids.has(element.id)) {
      throw new Error("Missing, invalid or duplicate BPMN ID: " + element.id);
    }
    ids.add(element.id);
  }
  const markdownWithoutExamples = md.replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*/gm,
    block => block.replace(/[^\n]/g, " "));
  const docs = index(markdownWithoutExamples,
    /^(?:#+ .*\[miku:bpmn:[\w]+:([\w-]+)\]|<!-- miku:anchor ([\w-]+) -->)\s*$/gm, base + ".md");
  const types = new Map(elements.map(element => [element.id, element.$type]));
  for (const [, type, id] of markdownWithoutExamples.matchAll(/^#+ .*\[miku:bpmn:(\w+):([\w-]+)\]\s*$/gm)) {
    const expected = "bpmn:" + type[0].toUpperCase() + type.slice(1);
    if (types.get(id) !== expected) {
      throw new Error(base + ".md: anchor " + id + " declares " + expected + ", BPMN has " + (types.get(id) ?? "no matching element"));
    }
  }
  const scripts = await optional(base + ".mjs");
  const handlers = scriptAnchors(scripts ?? "", base + ".mjs");
  const serviceIds = elements.filter(node => node.$type === "bpmn:ServiceTask").map(node => node.id);
  for (const [actual, expected, suffix] of [[docs, ids, ".md"], [handlers, new Set(serviceIds), ".mjs"]]) {
    for (const id of expected) if (!actual.has(id)) throw new Error(base + suffix + ": missing anchor " + id);
    for (const id of actual.keys()) if (!expected.has(id)) throw new Error(base + suffix + ": unknown anchor " + id);
  }
  const contracts = readSplitContracts(md, ids);
  for (const [id, contract] of Object.entries(contracts)) {
    if (contract.enums && types.get(id) !== "bpmn:UserTask") {
      throw new Error(base + ".md: enums requires a User Task: " + id);
    }
  }
  if (command === "trace") return render(process, elements.slice(1), options.overlay);
  const diagram = render(process, elements.slice(1));
  if (command === "mermaid") {
    if (options.check) {
      if (await optional(base + ".mmd") !== diagram) throw new Error(base + ".mmd: regenerate diagram");
    } else await writeFile(base + ".mmd", diagram);
    return;
  }
  if (command === "locate") {
    const mmd = await optional(base + ".mmd");
    if (mmd !== null && mmd !== diagram) throw new Error(base + ".mmd: regenerate diagram");
    const locations = {
      ".bpmn": xmlLocations(xml, ids),
      ".md": markdownLocations(markdownWithoutExamples, docs, md),
      ".mjs": new Map([...handlers].map(([id, { name, ...range }]) => [id, range])),
      ".mmd": adjacentLocations(mmd ?? "", index(mmd ?? "", /^%% miku:anchor ([\w-]+)$/gm, base + ".mmd"), () => true)
    };
    let id = options.id;
    if (options.column !== undefined && options.line === undefined) throw new Error("--column requires --line");
    if (options.line !== undefined) {
      const line = Number(options.line);
      const column = options.column === undefined ? undefined : Number(options.column);
      if (id || !Number.isSafeInteger(line) || line < 1 ||
          (column !== undefined && (!Number.isSafeInteger(column) || column < 1))) {
        throw new Error("Specify either --id or a positive --line with optional --column");
      }
      const sources = { ".bpmn": xml, ".md": md, ".mjs": scripts, ".mmd": mmd };
      const text = sources[extension]?.split(/\r?\n/)[line - 1];
      if (text === undefined || (column !== undefined && column > text.length)) {
        throw new Error("Position is outside the source file");
      }
      id = anchorAt(locations[extension], line, column);
    }
    if (!ids.has(id)) throw new Error("Specify an unambiguous BPMN element with --id or --line");
    return { key: key + "#" + id, locations: Object.fromEntries(Object.entries(locations).map(([suffix, map]) => [
      suffix, map.has(id) ? { file: base + suffix, ...map.get(id) }
        : suffix === ".mmd" && mmd === null ? "not-generated" : "not-applicable"
    ])) };
  }
  const markdownLines = md.split(/\r?\n/);
  const instructions = Object.fromEntries([...markdownLocations(markdownWithoutExamples, docs, md)].map(([id, range]) => {
    const body = markdownLines.slice(range.line, range.endLine).join("\n")
      .replace(/^\x60\x60\x60miku[ \t]*\n[\s\S]*?^\x60\x60\x60[ \t]*(?:\n|$)/gm, "").trim();
    return [id, { body, line: range.line }];
  }));
  return { id: key, namespace: root.targetNamespace, imports: (root.imports ?? []).map(item => ({
    location: item.location, namespace: item.namespace
  })), contracts, instructions, elements: elements.map(node => ({
    id: node.id, type: node.$type, name: node.name,
    called: node.calledElement?.split(":").at(-1), defaultFlow: node.default?.id, from: node.sourceRef?.id, to: node.targetRef?.id, condition: node.conditionExpression?.body
  })) };
}

function* walk(owner) {
  for (const node of owner.flowElements ?? []) {
    yield node;
    yield* walk(node);
  }
}

function render(process, elements, overlay) {
  const lines = [overlay ? "%% Run history overlay" : "%% Generated from BPMN", "%% miku:anchor " + process.id, "flowchart TD"];
  const names = new Map(elements.map((element, i) => [element.id, "n" + i]));
  const label = value => String(value).replace(/[&#"<>\[\]{}|\r\n]/g, char => "#" + char.codePointAt(0) + ";");
  const highlightedEdges = [];
  const highlightedNodes = [];
  let edgeIndex = 0;
  for (const element of elements) {
    lines.push("%% miku:anchor " + element.id);
    if (element.$type === "bpmn:SequenceFlow") {
      if (overlay?.visited.has(element.id)) highlightedEdges.push(edgeIndex);
      edgeIndex++;
      const text = element.name ?? element.conditionExpression?.body;
      lines.push("    " + names.get(element.sourceRef.id) + " -->" +
        (text ? '|"' + label(text) + '"|' : "") + " " + names.get(element.targetRef.id));
    } else {
      if (overlay?.visited.has(element.id)) highlightedNodes.push(names.get(element.id));
      const visits = overlay?.visits.get(element.id) ?? 0;
      const description = (element.name ?? element.id) + (visits > 1 ? " ×" + visits : "");
      const text = '"' + label(description) + '"';
      const shape = element.$type.endsWith("Event") ? "((" + text + "))"
        : element.$type.endsWith("Gateway") ? "{" + text + "}"
        : element.$type === "bpmn:CallActivity" ? "[[" + text + "]]" : "[" + text + "]";
      lines.push("    " + names.get(element.id) + shape);
    }
  }
  if (overlay) {
    lines.push("    classDef visited fill:#dbeafe,stroke:#2563eb,color:#172554");
    lines.push("    classDef current fill:#fef3c7,stroke:#b45309,stroke-width:3px,color:#451a03");
    const active = names.get(overlay.current);
    const completed = highlightedNodes.filter(name => name !== active);
    if (completed.length) lines.push("    class " + completed.join(",") + " visited");
    if (active) lines.push("    class " + active + " current");
    if (highlightedEdges.length) lines.push("    linkStyle " + highlightedEdges.join(",") + " stroke:#2563eb,stroke-width:3px");
  }
  return lines.join("\n") + "\n";
}
