import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMarkdown, validateModel } from "../src/markdown.mjs";

const fixture = name => readFileSync(new URL(`markdown/${name}.md`, import.meta.url), "utf8");
test("P90009 embedded scope", () => {
  const model = validateModel(parseMarkdown(fixture("label")));
  assert.equal(model.children[0].kind, "subprocess");
  assert.equal(model.children[0].children.length, 5);
  assert.equal(model.children.length, 6);
});
test("P90010 contract and routes", () => {
  const model = validateModel(parseMarkdown(fixture("zip")));
  assert.deepEqual(model.children[1].children[0].contract.outputs, {file_count: "integer"});
  assert.deepEqual(model.children[2].routes.map(route => route[1]), ["attach", "end"]);
  assert.throws(() => validateModel(parseMarkdown(fixture("zip").replace("-> attach", "-> missing"))), /unknown route target/);
  assert.throws(() => parseMarkdown(fixture("zip").replace("{{file_count}}", "{{file_total}}")), /undeclared/);
});
test("code example is retained as context", () => {
  const example = "\n~~~~markdown\n## Fake [task fake]\n```miku\ninvalid\n```\n~~~~\n";
  const model = validateModel(parseMarkdown(fixture("label") + example));
  assert.equal(model.children.length, 6);
  assert.ok(model.children.at(-1).body.includes("## Fake [task fake]"));
});
test("call references and IDs", () => {
  const source = "<!-- miku-bpmn: markdown-v1 -->\n# Test [process P90011-00000]\n## Child [call child]\n呼出: P90009-00000\n";
  assert.throws(() => validateModel(parseMarkdown(source)), /missing call target/);
  assert.equal(validateModel(parseMarkdown(source), ["P90009-00000"]).children[0].called, "P90009-00000");
  assert.throws(() => parseMarkdown(source + "## Other [task child]\n"), /duplicate ID/);
});

test("P90004 and P90005 annotate actors and enforce same-value contracts", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const id of ["P90004-00000", "P90005-00000"]) {
    const model = validateModel(parseMarkdown(await readFile(`tests/markdown/basic/${id}.md`, "utf8")));
    assert.ok(model.children.every(step => step.presentation?.actor));
  }
  const source = await readFile("tests/markdown/basic/P90004-00000.md", "utf8");
  assert.throws(() => validateModel(parseMarkdown(source.replace("P90004-00000-task-03.draft", "missing.draft"))), /invalid same_as reference/);
});

test("P90011 validates two invocations against the actual definition", () => {
  const child = parseMarkdown(fixture("label-contract"));
  const definitions = new Map([[child.ident, child]]);
  const source = fixture("caller");
  const model = validateModel(parseMarkdown(source), [], definitions);
  assert.deepEqual(model.children.map(step => step.contract.bindings.order), ["K7", "M2"]);
  assert.throws(() => validateModel(parseMarkdown(source), [child.ident]), /typed call requires/);
  assert.throws(() => validateModel(parseMarkdown(source.replace("count: 2", 'count: "2"')), [], definitions), /invalid output count/);
  assert.throws(() => validateModel(parseMarkdown(source.replace("label: label", "label: missing")), [], definitions), /invalid child output/);
});

test("P90011 checkpoint keeps completed call distinct across resume", async () => {
  const { startCalls, verifyCalls, nextCall, completeCall, waitForDecision, answerDecision } = await import("../src/invocations.mjs");
  const child = parseMarkdown(fixture("label-contract"));
  const definitions = new Map([[child.ident, child]]);
  const model = validateModel(parseMarkdown(fixture("caller")), [], definitions);
  const state = startCalls(model, definitions);
  completeCall(state, model, definitions, "first", {label: "K7-7/青/封/受取箱"});
  const question = waitForDecision(state, model, definitions, "second", "M2-5/赤 を確定しますか？");
  const resumed = JSON.parse(JSON.stringify(state));
  verifyCalls(resumed, model, definitions);
  assert.equal(nextCall(resumed).id, "second");
  assert.throws(() => completeCall(resumed, model, definitions, "first", {label: "K7-7/青/封/受取箱"}), /unexpected invocation/);
  assert.throws(() => completeCall(resumed, model, definitions, "second", {label: "M2-5/赤/封/受取箱"}), /pending decision/);
  answerDecision(resumed, model, definitions, "second", question.id, "revise");
  const corrected = waitForDecision(resumed, model, definitions, "second", "M2-5/緑 を確定しますか？");
  assert.throws(() => answerDecision(resumed, model, definitions, "second", question.id, "approve"), /unexpected decision/);
  answerDecision(resumed, model, definitions, "second", corrected.id, "approve");
  completeCall(resumed, model, definitions, "second", {label: "M2-5/緑/封/受取箱"});
  assert.equal(resumed.children[0].result.label, "K7-7/青/封/受取箱");
  assert.equal(resumed.children[1].result.label, "M2-5/緑/封/受取箱");
  assert.equal(nextCall(resumed), null);
  const changed = parseMarkdown(fixture("caller").replace("count: 2", "count: 4"));
  assert.throws(() => verifyCalls(resumed, changed, definitions), /definition changed/);
});
