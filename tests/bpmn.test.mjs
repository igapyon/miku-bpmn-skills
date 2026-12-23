import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { checkBpmnAnchors, compileBpmn, readBpmn } from "../src/bpmn.mjs";
import { parseMarkdown } from "../src/markdown.mjs";

const fixture = name => readFileSync(new URL(`markdown/${name}.md`, import.meta.url), "utf8");
const catalog = new URL("bpmn/", import.meta.url);
const files = readdirSync(catalog, { recursive: true }).filter(file => file.endsWith(".md"));
const ids = files.map(file => file.split("/").at(-1).replace(/\.md$/, ""));
function shape(owner) {
  const elements = owner.flowElements ?? [];
  const nodes = elements.filter(node => node.$type !== "bpmn:SequenceFlow");
  return {
    nodes: nodes.map(node => [node.$type, node.$type === "bpmn:SubProcess" ? shape(node) : null]),
    flows: elements.filter(node => node.$type === "bpmn:SequenceFlow").map(edge => [
      nodes.indexOf(edge.sourceRef), nodes.indexOf(edge.targetRef), edge.sourceRef.default === edge
    ]).sort((a,b) => a[0]-b[0] || a[1]-b[1])
  };
}
test("all existing P9 definitions", async () => {
  for (let number = 90000; number <= 90010; number++) {
    assert.ok(files.includes(`P${number}/P${number}-00000.md`));
  }
  for (const file of files) {
    const source = readFileSync(new URL(file,catalog), "utf8");
    for (const match of source.matchAll(/\]\(([^)]+\.md)\)/g)) assert.ok(existsSync(new URL(match[1], new URL(file,catalog))), match[1]);
    const root = await readBpmn(source.split("```xml\n")[1].split("```")[0], ids);
    assert.equal(root.rootElements[0].id, file.split("/").at(-1).replace(".md",""));
  }
});
test("P90009 and P90010 retain structure and default route", async () => {
  for (const [name,id] of [["label","P90009"],["zip","P90010"]]) {
    const old = readFileSync(new URL(`${id}/${id}-00000.md`,catalog),"utf8").split("```xml\n")[1].split("```")[0];
    const actual = await readBpmn(await compileBpmn(parseMarkdown(fixture(name))));
    assert.deepEqual(shape(actual.rootElements[0]),shape((await readBpmn(old, ids)).rootElements[0]));
  }
});
test("malformed and cross-scope flows are rejected", async () => {
  const wrap = body => '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><bpmn:process id="p">'+body+'</bpmn:process></bpmn:definitions>';
  await assert.rejects(readBpmn(wrap('<bpmn:task id="a"/><bpmn:task id="a"/>')), /duplicate ID/);
  await assert.rejects(readBpmn(wrap('<bpmn:sequenceFlow id="f"/>')), /invalid sourceRef/);
  await assert.rejects(readBpmn(wrap('<bpmn:task id="a"/><bpmn:subProcess id="s"><bpmn:task id="b"/></bpmn:subProcess><bpmn:sequenceFlow id="f" sourceRef="a" targetRef="b"/>')), /invalid targetRef/);
  await assert.rejects(readBpmn(wrap('<bpmn:callActivity id="c" calledElement="missing"/>')), /missing call target/);
  await assert.rejects(readBpmn('<!DOCTYPE test>'+wrap('')), /DTD/);
});

test("basic Markdown definitions preserve legacy topology", async () => {
  const directory = new URL("markdown/basic/",import.meta.url);
  const definitions = new Map(readdirSync(directory).map(filename => { const model = parseMarkdown(readFileSync(new URL(filename,directory),"utf8")); return [model.ident, model]; }));
  for (const filename of readdirSync(directory)) {
    const id = filename.replace(".md","");
    const old = readFileSync(new URL(`${id.split("-")[0]}/${filename}`,catalog),"utf8").split("```xml\n")[1].split("```")[0];
    const model = parseMarkdown(readFileSync(new URL(filename,directory),"utf8"));
    const generated = await readBpmn(await compileBpmn(model, [], definitions), [...definitions.keys()]);
    assert.equal(generated.rootElements[0].id,id);
    assert.deepEqual(shape(generated.rootElements[0]),shape((await readBpmn(old, ids)).rootElements[0]));
  }
});

test("P90004 anchors match existing BPMN IDs and types and survive XML compilation", async () => {
  const model = parseMarkdown(fixture("basic/P90004-00000"));
  const source = readFileSync(new URL("P90004/P90004-00000.md", catalog), "utf8");
  const xml = source.split("```xml\n")[1].split("```")[0];
  await checkBpmnAnchors(model, xml);
  const changedType = xml.replace('<bpmn:userTask id="P90004-00000-task-02"', '<bpmn:task id="P90004-00000-task-02"');
  await assert.rejects(checkBpmnAnchors(model, changedType), /expected bpmn:UserTask/);
  assert.throws(() => parseMarkdown(fixture("basic/P90004-00000").replace("[miku:bpmn:task:", "[miku:bpmn:scriptTask:")), /unsupported BPMN element/);
  const changedId = fixture("basic/P90004-00000")
    .replace("[miku:bpmn:userTask:P90004-00000-task-02]", "[miku:bpmn:userTask:missing]");
  await assert.rejects(checkBpmnAnchors(parseMarkdown(changedId), xml), /element missing is missing/);

  const generated = await readBpmn(await compileBpmn(model));
  const approval = generated.rootElements[0].flowElements.find(element => element.id === "P90004-00000-task-04");
  assert.ok(approval.documentation[0].text.startsWith("[miku:bpmn:userTask:P90004-00000-task-04]"));
});
