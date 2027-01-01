import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const examples = "skills/igapyon-miku-bpmn/examples/bpmn";
const sample = "tests/processes/P90013";

function cli(...args) {
  return execFileSync(process.execPath, ["src/cli.mjs", ...args], { stdio: "pipe", encoding: "utf8" });
}

function workspace(t, source = sample) {
  const dir = mkdtempSync(join(tmpdir(), "miku-split-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const definitions = join(dir, "definitions");
  cpSync(source, definitions, { recursive: true });
  writeFileSync(join(dir, "version.json"), '{"version":"1.2.3"}');
  const runs = join(dir, "runs");
  return { dir, definitions, runs, run: (...args) => cli("split-run", ...args, "--run-dir", runs) };
}

test("catalog definitions pass static checks and JavaScript ranges point to the handler body", () => {
  const catalog = JSON.parse(cli("split-check", examples));
  assert.equal(catalog.definitions, 22);
  assert.equal(JSON.parse(cli("split-check", sample)).definitions, 2);
  assert.equal(JSON.parse(cli("split-check", "tests/processes/s5a/P90006")).definitions, 2);
  assert.equal(JSON.parse(cli("split-check", "tests/processes/s5a/P90007")).definitions, 1);
  const file = join(sample, "P90013-00000.mjs");
  const result = JSON.parse(cli("locate", file, "--id", "Read"));
  assert.equal(result.key, "P90013-00000#Read");
  const range = result.locations[".mjs"];
  assert.ok(range.endLine > range.line + 1);
  assert.equal(JSON.parse(cli("locate", file, "--line", String(range.endLine - 1))).key, result.key);
  for (const extension of [".md", ".bpmn", ".mmd"]) {
    assert.ok(result.locations[extension].line > 0);
  }
});

test("split run exposes a versioned revision and upgrades a legacy state on its next write", t => {
  const { dir, definitions, runs, run } = workspace(t);
  let state = JSON.parse(run("start", "P90013-00000", "--definition-root", definitions, "--work-dir", dir));
  assert.equal(state.version, 1);
  assert.equal(state.revision, 1);
  assert.ok(state.runId);
  const stateFile = join(runs, state.runId + ".json");
  const saved = JSON.parse(readFileSync(stateFile, "utf8"));
  delete saved.version;
  delete saved.revision;
  delete saved.events;
  writeFileSync(stateFile, JSON.stringify(saved));
  const legacyBytes = readFileSync(stateFile);

  const readOnly = JSON.parse(run("next", state.runId));
  assert.equal(readOnly.version, 1);
  assert.equal(readOnly.revision, saved.history.length);
  assert.deepEqual(readFileSync(stateFile), legacyBytes);
  const legacyHistory = JSON.parse(run("history", state.runId));
  assert.equal(legacyHistory.version, 1);
  assert.equal(legacyHistory.revision, saved.history.length);
  assert.deepEqual(readFileSync(stateFile), legacyBytes);

  state = JSON.parse(run("respond", state.runId, readOnly.next.responseId, "--allow-handlers"));
  assert.equal(state.version, 1);
  assert.equal(state.revision, readOnly.revision + 1);
  const upgraded = JSON.parse(readFileSync(stateFile, "utf8"));
  assert.equal(upgraded.version, 1);
  assert.equal(upgraded.revision, state.revision);
  assert.ok(upgraded.events.every((event, index) => event.sequence === index + 1 && event.visit >= 1));
});

test("split run rejects an unsupported state version without changing it", t => {
  const { dir, definitions, runs, run } = workspace(t);
  const state = JSON.parse(run("start", "P90013-00000", "--definition-root", definitions, "--work-dir", dir));
  const stateFile = join(runs, state.runId + ".json");
  const saved = JSON.parse(readFileSync(stateFile, "utf8"));
  saved.version = 2;
  writeFileSync(stateFile, JSON.stringify(saved));
  const before = readFileSync(stateFile);
  assert.throws(() => run("next", state.runId), /Unsupported run state version 2/);
  assert.throws(() => run("history", state.runId), /Unsupported run state version 2/);
  assert.deepEqual(readFileSync(stateFile), before);
});

test("P90013 retries an invalid proposal at the same response ID", t => {
  const { dir, definitions, runs, run } = workspace(t);
  let state = JSON.parse(run("start", "P90013-00000", "--definition-root", definitions, "--work-dir", dir));
  const runId = state.runId;
  state = JSON.parse(run("respond", runId, state.next.responseId, "--allow-handlers"));
  assert.equal(state.next.key, "P90013-00000#Propose");
  const responseId = state.next.responseId;
  const revision = state.revision;
  const stateFile = join(runs, runId + ".json");
  const before = readFileSync(stateFile);

  assert.throws(() => run("respond", runId, responseId, "--outputs", '{"proposed":"1.2.4","reason":"fixture"}'), /split-run respond uses --value/);
  assert.deepEqual(readFileSync(stateFile), before);
  assert.throws(() => run("respond", runId, responseId, "--value", '{"proposed":"1.2.3","reason":""}'), /Propose outputs/);
  state = JSON.parse(run("next", runId));
  assert.equal(state.next.responseId, responseId);
  assert.equal(state.revision, revision);
  assert.deepEqual(readFileSync(stateFile), before);

  state = JSON.parse(run("respond", runId, responseId, "--value", '{"proposed":"1.2.4","reason":"fixture"}'));
  assert.equal(state.next.key, "P90013-00000#Review");
  assert.ok(state.revision > revision);
  assert.throws(() => run("respond", runId, responseId, "--value", '{"proposed":"1.2.5","reason":"stale"}'), /Stale response ID/);
  const { events } = JSON.parse(run("history", runId));
  assert.equal(events.filter(event => event.kind === "completed" && event.key === "P90013-00000#Propose").length, 1);
});

test("P90013 comparison keeps the same fixed decision paths in legacy and split formats", async t => {
  const { run, dir } = workspace(t);
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const legacy = validateModel(parseMarkdown(readFileSync("tests/markdown/P90013-legacy.md", "utf8")));
  const scenarios = [
    {decisions:["approve"], proposals:["1.2.4"], final:"1.2.4", writes:1},
    {decisions:["revise", "approve"], proposals:["1.2.4", "1.2.5"], final:"1.2.5", writes:1},
    {decisions:["cancel"], proposals:["1.2.4"], final:null, writes:0}
  ];

  for (const [index, scenario] of scenarios.entries()) {
    const oldFile = join(dir, `legacy-${index}.json`);
    const oldOptions = {state:oldFile, inputs:'{"current":"1.2.3"}'};
    let old = await runSteps("start", legacy, new Map(), oldOptions);
    const completeOld = async outputs => {
      old = await runSteps("complete", legacy, new Map(), {
        ...oldOptions, step:old.next.key, revision:old.revision, outputs:JSON.stringify(outputs)
      });
    };
    const reportOld = async decision => {
      old = await runSteps("report", legacy, new Map(), {
        ...oldOptions, step:old.next.key, revision:old.revision,
        reports:JSON.stringify([{key:old.next.key, outputs:{decision}}])
      });
    };
    await completeOld({proposed:scenario.proposals[0], reason:"fixed fixture"});
    await reportOld(scenario.decisions[0]);
    await completeOld({decision:scenario.decisions[0]});
    if (scenario.decisions[0] === "revise") {
      await completeOld({proposed:scenario.proposals[1], reason:"fixed revised fixture"});
      await reportOld(scenario.decisions[1]);
      await completeOld({decision:scenario.decisions[1]});
      await completeOld({version:scenario.final});
    } else if (scenario.decisions[0] === "approve") {
      await completeOld({version:scenario.final, decision:"done"});
    }
    const oldEvents = JSON.parse(readFileSync(oldFile, "utf8")).events;
    const oldProposals = oldEvents.filter(event => event.action === "complete" && /^Propose(?:Again)?$/.test(event.key));
    const oldWrites = oldEvents.filter(event => event.action === "complete" && /^Write(?:First|Again)$/.test(event.key));

    writeFileSync(join(dir, "version.json"), '{"version":"1.2.3"}');
    let current = JSON.parse(run("start", "P90013-00000", "--definition-root", dir + "/definitions", "--work-dir", dir));
    const runId = current.runId;
    const respond = (...args) => {
      current = JSON.parse(run("respond", runId, current.next.responseId, ...args));
    };
    respond("--allow-handlers");
    respond("--value", JSON.stringify({proposed:scenario.proposals[0], reason:"fixed fixture"}));
    respond("--value", scenario.decisions[0] === "cancel" ? "中止" : scenario.decisions[0] === "revise" ? "再検討" : "承認");
    if (scenario.decisions[0] === "revise") {
      respond("--value", JSON.stringify({proposed:scenario.proposals[1], reason:"fixed revised fixture"}));
      respond("--value", "承認");
      respond("--allow-handlers");
    } else if (scenario.decisions[0] === "approve") {
      respond("--allow-handlers");
    }
    const splitEvents = JSON.parse(run("history", runId)).events;
    const splitProposals = splitEvents.filter(event => event.kind === "completed" && event.key.endsWith("#Propose"));
    const splitReviews = splitEvents.filter(event => event.kind === "completed" && event.key.endsWith("#Review"));
    const splitWrites = splitEvents.filter(event => event.kind === "completed" && event.key.endsWith("#Write"));
    const splitFinal = current.results.Write?.version ?? null;

    assert.deepEqual(oldProposals.map(event => event.outputs.proposed), scenario.proposals);
    assert.deepEqual(splitProposals.map(event => event.outputs.proposed), scenario.proposals);
    assert.deepEqual(splitReviews.map(event => event.rawResponse), scenario.decisions.map(decision => ({approve:"承認", revise:"再検討", cancel:"中止"})[decision]));
    assert.equal(oldWrites.length, scenario.writes);
    assert.equal(splitWrites.length, scenario.writes);
    assert.equal(oldWrites.at(-1)?.outputs.version ?? null, scenario.final);
    assert.equal(splitFinal, scenario.final);
  }
});

test("split P90006 normalizes a child color report and returns it to the parent", t => {
  const { dir, definitions, runs, run } = workspace(t, "tests/processes/s5a/P90006");
  let state = JSON.parse(run("start", "P90006-00000", "--definition-root", definitions, "--inputs", '{"label":"F2-19"}', "--work-dir", dir));
  const runId = state.runId;
  const stateFile = join(runs, runId + ".json");
  assert.equal(state.next.key, "P90006-00001#Choose");
  assert.deepEqual(state.next.inputs, {label:"F2-19"});
  assert.match(state.next.instruction, /赤・青・緑/);
  assert.match(state.next.instruction, /理由/);
  assert.doesNotMatch(state.next.instruction, /\b(?:red|blue|green)\b/);
  assert.deepEqual(state.next.enums.color, {red:"赤", blue:"青", green:"緑"});
  assert.deepEqual(state.next.outputSchema.properties.color.enum, ["red", "blue", "green"]);
  const responseId = state.next.responseId;
  const before = readFileSync(stateFile);
  assert.throws(() => run("respond", runId, responseId, "--value", '{"color":"azure"}'), /invalid output color/);
  assert.deepEqual(readFileSync(stateFile), before);
  state = JSON.parse(run("next", runId));
  assert.equal(state.next.responseId, responseId);
  state = JSON.parse(run("respond", runId, responseId, "--value", '{"color":"青","note":"fixture"}'));
  assert.equal(state.status, "finished");
  const {events} = JSON.parse(run("history", runId));
  const color = events.find(event => event.kind === "completed" && event.key === "P90006-00001#Choose");
  assert.deepEqual(color.outputs, {color:"blue", note:"fixture"});
  assert.equal(color.rawResponse, '{"color":"青","note":"fixture"}');
  const returned = events.find(event => event.kind === "return" && event.key === "P90006-00000#ChooseColor");
  assert.deepEqual(returned.outputs.Choose, {color:"blue", note:"fixture"});
});

test("split partial enum responses normalize labels and preserve the retry token on invalid values", t => {
  const { dir, definitions, runs, run } = workspace(t, "tests/processes/s5a/P90006");
  let state = JSON.parse(run("start", "P90006-00000", "--definition-root", definitions,
    "--inputs", '{"label":"F2-19"}', "--work-dir", dir));
  const runId = state.runId;
  const responseId = state.next.responseId;
  const stateFile = join(runs, runId + ".json");
  const before = readFileSync(stateFile);
  assert.throws(() => run("respond", runId, responseId, "--partial", "--value", '{"color":"azure"}'), /invalid output color/);
  assert.deepEqual(readFileSync(stateFile), before);
  state = JSON.parse(run("respond", runId, responseId, "--partial", "--value", '{"color":"青"}'));
  assert.equal(state.next.key, "P90006-00001#Choose");
  assert.notEqual(state.next.responseId, responseId);
  const partial = JSON.parse(readFileSync(stateFile, "utf8"));
  assert.deepEqual(partial.partial, {color:"blue"});
  assert.equal(partial.events.at(-1).kind, "partial-response");
  assert.equal(partial.events.at(-1).rawResponse, '{"color":"青"}');
  assert.deepEqual(partial.events.at(-1).outputs, {color:"blue"});
  const currentResponseId = state.next.responseId;
  state = JSON.parse(run("respond", runId, currentResponseId, "--value", '{"note":"fixture"}'));
  assert.equal(state.status, "finished");
  const events = JSON.parse(run("history", runId)).events;
  const completed = events.find(event => event.kind === "completed" && event.key === "P90006-00001#Choose");
  assert.deepEqual(completed.outputs, {color:"blue", note:"fixture"});
  assert.equal(completed.rawResponse, '{"note":"fixture"}');
  assert.equal(completed.visit, partial.events.at(-1).visit);
});

test("split enum mappings are rejected on non-User Tasks during static inspection", t => {
  const { definitions, run } = workspace(t, "tests/processes/s5a/P90007");
  const file = join(definitions, "P90007-00000.md");
  let markdown = readFileSync(file, "utf8");
  const heading = markdown.indexOf("## 受取箱を記録する");
  const open = markdown.indexOf("\n```miku", heading);
  const close = markdown.indexOf("\n```", open + 2);
  assert.ok(heading >= 0 && open > heading && close > open);
  const prefix = markdown.slice(0, heading);
  const record = markdown.slice(heading, close);
  assert.match(record, /label: \{type: string, minLength: 1\}/);
  markdown = prefix + record.replace("label: {type: string, minLength: 1}", "label: {type: string, enum: [done]}") + markdown.slice(close);
  const updatedClose = markdown.indexOf("\n```", markdown.indexOf("\n```miku", heading) + 2);
  writeFileSync(file, markdown.slice(0, updatedClose) + "\nenums: {label: {done: 完了}}" + markdown.slice(updatedClose));
  assert.throws(() => cli("split-check", definitions), /enums requires a User Task: Record/);
});

test("split enum mappings require matching output schema enums during static inspection", t => {
  const { definitions } = workspace(t, "tests/processes/s5a/P90006");
  const file = join(definitions, "P90006-00001.md");
  const markdown = readFileSync(file, "utf8");
  assert.match(markdown, /color: \{type: string, enum: \[red, blue, green\]\}/);
  writeFileSync(file, markdown.replace("color: {type: string, enum: [red, blue, green]}", "color: {type: string}"));
  assert.throws(() => cli("split-check", definitions), /Invalid enum field color/);
});

test("split enum mappings reject duplicate, ambiguous and empty display labels", t => {
  const { definitions } = workspace(t, "tests/processes/s5a/P90006");
  const file = join(definitions, "P90006-00001.md");
  const original = readFileSync(file, "utf8");
  const valid = "color: {red: 赤, blue: 青, green: 緑}";
  assert.ok(original.includes(valid));
  for (const invalid of [
    "color: {red: 赤, blue: 赤, green: 緑}",
    "color: {red: 赤, blue: red, green: 緑}",
    "color: {red: '', blue: 青, green: 緑}"
  ]) {
    writeFileSync(file, original.replace(valid, invalid));
    assert.throws(() => cli("split-check", definitions), /Invalid enum field color/);
  }
});

test("split enum mappings reject an empty top-level mapping", t => {
  const { definitions } = workspace(t, "tests/processes/s5a/P90006");
  const file = join(definitions, "P90006-00001.md");
  const markdown = readFileSync(file, "utf8");
  const valid = "enums:\n  color: {red: 赤, blue: 青, green: 緑}";
  assert.ok(markdown.includes(valid));
  writeFileSync(file, markdown.replace(valid, "enums: {}"));
  assert.throws(() => cli("split-check", definitions), /Invalid enums at Choose/);
});

test("split P90007 records consecutive user reports as separate completed steps across resume", t => {
  const { dir, definitions, runs, run } = workspace(t, "tests/processes/s5a/P90007");
  let state = JSON.parse(run("start", "P90007-00000", "--definition-root", definitions,
    "--inputs", '{"label":"F2-19/blue"}', "--work-dir", dir));
  const runId = state.runId;
  assert.equal(state.next.key, "P90007-00000#Seal");
  assert.match(state.next.instruction, /封して報告/);
  state = JSON.parse(run("respond", runId, state.next.responseId, "--value", '{"sealed":"F2-19/blue/封"}'));
  assert.equal(state.next.key, "P90007-00000#Place");
  assert.match(state.next.instruction, /受取箱へ置き/);
  assert.deepEqual(state.next.inputs, {label:"F2-19/blue", sealed:"F2-19/blue/封"});
  const placeResponseId = state.next.responseId;
  const saved = readFileSync(join(runs, runId + ".json"));
  state = JSON.parse(run("next", runId));
  assert.equal(state.next.key, "P90007-00000#Place");
  assert.equal(state.next.responseId, placeResponseId);
  assert.deepEqual(readFileSync(join(runs, runId + ".json")), saved);
  state = JSON.parse(run("respond", runId, placeResponseId, "--value", '{"placed":"F2-19/blue/封/受取箱"}'));
  assert.equal(state.next.key, "P90007-00000#Record");
  state = JSON.parse(run("respond", runId, state.next.responseId, "--value", '{"label":"F2-19/blue/封/受取箱"}'));
  assert.equal(state.status, "finished");
  const {events} = JSON.parse(run("history", runId));
  const seal = events.filter(event => event.kind === "completed" && event.key === "P90007-00000#Seal");
  const place = events.filter(event => event.kind === "completed" && event.key === "P90007-00000#Place");
  assert.equal(seal.length, 1);
  assert.equal(place.length, 1);
  assert.ok(seal[0].sequence < place[0].sequence);
  assert.equal(seal[0].visit, 1);
  assert.equal(place[0].visit, 1);
  assert.equal(seal[0].rawResponse, '{"sealed":"F2-19/blue/封"}');
  assert.equal(place[0].rawResponse, '{"placed":"F2-19/blue/封/受取箱"}');
  assert.deepEqual(seal[0].outputs, {sealed:"F2-19/blue/封"});
  assert.deepEqual(place[0].outputs, {placed:"F2-19/blue/封/受取箱"});
  assert.deepEqual(state.results.Record, {label:"F2-19/blue/封/受取箱"});
});

test("split parent resumes from handoff and records a revision across child calls", t => {
  const { dir, definitions, runs, run } = workspace(t);
  let state = JSON.parse(run("start", "P90013-00001", "--definition-root", definitions, "--work-dir", dir));
  const runId = state.runId;
  assert.equal(state.version, 1);
  const startRevision = state.revision;
  assert.ok(startRevision > 0);
  const respond = (...args) => {
    state = JSON.parse(run("respond", runId, state.next.responseId, ...args));
    return state;
  };
  const answer = value => respond("--value", JSON.stringify(value));
  answer({ purpose: "fixture only" });
  assert.equal(state.next.key, "P90013-00000#Read");
  assert.deepEqual(state.calls, ["P90013-00001#UpdateVersion"]);

  const handoff = join(dir, "handoff.json");
  run("next", runId, "--handoff", handoff);
  assert.equal(JSON.parse(run("next", runId)).revision, state.revision);
  assert.equal(statSync(handoff).mode & 0o777, 0o600);
  const resume = () => JSON.parse(cli("split-run", "resume", handoff));
  assert.equal(resume().handoff.stale, false);
  respond("--allow-handlers");
  assert.ok(state.revision > startRevision);
  const resumed = resume();
  assert.equal(resumed.handoff.stale, true);
  assert.equal(resumed.next.key, "P90013-00000#Propose");
  assert.equal(resumed.next.responseId, state.next.responseId);

  const token = state.next.responseId;
  assert.throws(() => answer({ proposed: "wrong", reason: "" }), /outputs/);
  assert.equal(JSON.parse(run("next", runId)).next.responseId, token);
  answer({ proposed: "1.2.4", reason: "first proposal" });
  respond("--value", "再検討");
  answer({ proposed: "1.2.5", reason: "revised proposal" });
  respond("--value", "承認");
  respond("--allow-handlers");
  assert.equal(state.next.inputs.results.Write.version, "1.2.5");
  answer({ outcome: "reported" });
  assert.equal(state.status, "finished");

  const stateFile = join(runs, runId + ".json");
  const bytes = readFileSync(stateFile, "utf8");
  const history = JSON.parse(run("history", runId));
  const proposals = history.events.filter(event => event.kind === "completed" && event.key.endsWith("#Propose"));
  const revise = history.events.find(event => event.key.endsWith("#FlowRevise"));
  assert.equal(proposals.length, 2);
  assert.deepEqual(proposals.map(event => event.visit), [1, 2]);
  assert.deepEqual(proposals.map(event => event.inputs), [{current:"1.2.3"}, {current:"1.2.3"}]);
  assert.deepEqual(proposals.map(event => event.outputs), [
    {proposed:"1.2.4", reason:"first proposal"},
    {proposed:"1.2.5", reason:"revised proposal"}
  ]);
  assert.ok(proposals[0].sequence < revise.sequence && revise.sequence < proposals[1].sequence);
  assert.equal(revise.visit, 1);
  assert.equal(history.events.find(event => event.kind === "return").outputs.Write.version, "1.2.5");
  assert.match(run("history", runId, "--mermaid", "--process", "P90013-00000"), /×2/);
  assert.equal(readFileSync(stateFile, "utf8"), bytes);
});

test("failed external write is reconciled without executing it again", t => {
  const { dir, definitions, run } = workspace(t);
  const file = join(definitions, "P90013-00000.mjs");
  const original = readFileSync(file, "utf8");
  const write = '  await rename(temporary, join(workDir, "version.json"));';
  assert.ok(original.includes(write));
  writeFileSync(file, original.replace(write, write + '\n  throw new Error("fixture interruption after write");'));
  let state = JSON.parse(run("start", "P90013", "--definition-root", definitions, "--work-dir", dir));
  const runId = state.runId;
  const respond = (...args) => {
    state = JSON.parse(run("respond", runId, state.next.responseId, ...args));
  };
  respond("--allow-handlers");
  respond("--value", '{"proposed":"1.2.4","reason":"fixture"}');
  respond("--value", "approve");
  const token = state.next.responseId;
  assert.throws(() => respond("--allow-handlers"), /fixture interruption after write/);
  state = JSON.parse(run("next", runId));
  assert.equal(state.status, "reconcile_required");
  assert.equal(state.next.responseId, token);
  assert.throws(() => respond("--allow-handlers"), /reconcile before retrying/);
  const recovered = JSON.parse(run("reconcile", runId, token, "--allow-handlers"));
  assert.equal(recovered.status, "finished");
  assert.equal(recovered.results.Write.version, "1.2.4");
  const { events } = JSON.parse(run("history", runId));
  assert.equal(events.filter(event => event.kind === "effect-started").length, 1);
  assert.equal(events.find(event => event.kind === "reconciled").outcome, "applied");
  const effectVisit = events.find(event => event.kind === "effect-started").visit;
  assert.equal(events.find(event => event.kind === "reconciled").visit, effectVisit);
  assert.deepEqual(events.find(event => event.kind === "effect-started").inputs, {
    current:"1.2.3", proposed:"1.2.4", decision:"approve"
  });
  assert.deepEqual(events.find(event => event.kind === "reconciled").outputs, {version:"1.2.4"});
  assert.equal(events.find(event => event.kind === "completed" && event.key.endsWith("#Write")).visit, effectVisit);
});


test("confirmed unapplied external write can be retried with a new execution ID", t => {
  const { dir, definitions, run } = workspace(t);
  const file = join(definitions, "P90013-00000.mjs");
  const original = readFileSync(file, "utf8");
  const write = '  await rename(temporary, join(workDir, "version.json"));';
  assert.ok(original.includes(write));
  writeFileSync(file, original.replace(write,
    '  const marker = join(workDir, "before-write-failure");\n' +
    '  try { await readFile(marker); } catch { await writeFile(marker, "failed"); throw new Error("fixture interruption before write"); }\n' +
    write));
  let state = JSON.parse(run("start", "P90013", "--definition-root", definitions, "--work-dir", dir));
  const runId = state.runId;
  const respond = (...args) => {
    state = JSON.parse(run("respond", runId, state.next.responseId, ...args));
    return state;
  };
  respond("--allow-handlers");
  respond("--value", '{"proposed":"1.2.4","reason":"fixture"}');
  respond("--value", "approve");
  const failedResponseId = state.next.responseId;
  assert.throws(() => respond("--allow-handlers"), /fixture interruption before write/);
  state = JSON.parse(run("next", runId));
  assert.equal(state.status, "reconcile_required");
  assert.equal(state.next.responseId, failedResponseId);
  assert.equal(JSON.parse(readFileSync(join(dir, "version.json"), "utf8")).version, "1.2.3");

  state = JSON.parse(run("reconcile", runId, failedResponseId, "--allow-handlers"));
  assert.equal(state.status, "waiting");
  assert.equal(state.next.key, "P90013-00000#Write");
  assert.notEqual(state.next.responseId, failedResponseId);
  assert.equal(JSON.parse(readFileSync(join(dir, "version.json"), "utf8")).version, "1.2.3");
  const retryResponseId = state.next.responseId;
  respond("--allow-handlers");
  assert.equal(state.status, "finished");
  assert.equal(state.results.Write.version, "1.2.4");

  const { events } = JSON.parse(run("history", runId));
  const starts = events.filter(event => event.kind === "effect-started");
  assert.equal(starts.length, 2);
  assert.notEqual(starts[0].executionId, starts[1].executionId);
  assert.deepEqual(starts.map(event => event.visit), [1, 2]);
  assert.equal(events.find(event => event.kind === "reconciled").outcome, "not-applied");
  const completed = events.filter(event => event.kind === "completed" && event.key === "P90013-00000#Write");
  assert.equal(completed.length, 1);
  assert.equal(completed[0].visit, starts[1].visit);
  assert.match(run("history", runId, "--mermaid"), /版数更新 ×2/);
  assert.notEqual(retryResponseId, failedResponseId);
});

test("unknown external write result stays pending without rerunning", t => {
  const { dir, definitions, run } = workspace(t);
  const file = join(definitions, "P90013-00000.mjs");
  const original = readFileSync(file, "utf8");
  const write = '  await rename(temporary, join(workDir, "version.json"));';
  assert.ok(original.includes(write));
  writeFileSync(file, original.replace(write,
    '  throw new Error("fixture interruption before write");\n' + write));
  let state = JSON.parse(run("start", "P90013", "--definition-root", definitions, "--work-dir", dir));
  const runId = state.runId;
  const respond = (...args) => {
    state = JSON.parse(run("respond", runId, state.next.responseId, ...args));
    return state;
  };
  respond("--allow-handlers");
  respond("--value", '{"proposed":"1.2.4","reason":"fixture"}');
  respond("--value", "approve");
  const token = state.next.responseId;
  assert.throws(() => respond("--allow-handlers"), /fixture interruption before write/);
  state = JSON.parse(run("next", runId));
  assert.equal(state.status, "reconcile_required");
  assert.equal(state.next.responseId, token);

  writeFileSync(join(dir, "version.json"), '{"version":"1.2.9"}\n');
  assert.throws(() => run("reconcile", runId, token, "--allow-handlers"), /External result is unknown/);
  state = JSON.parse(run("next", runId));
  assert.equal(state.status, "reconcile_required");
  assert.equal(state.next.responseId, token);
  assert.throws(() => run("respond", runId, token, "--allow-handlers"), /reconcile before retrying/);
  assert.equal(JSON.parse(readFileSync(join(dir, "version.json"), "utf8")).version, "1.2.9");
  const { events } = JSON.parse(run("history", runId));
  assert.equal(events.filter(event => event.kind === "effect-started").length, 1);
  assert.equal(events.some(event => event.kind === "reconciled"), false);
  assert.equal(events.some(event => event.kind === "completed" && event.key === "P90013-00000#Write"), false);
});

test("partial answers on a second child invocation share visit 2 across reloads", t => {
  const { definitions, runs, run } = workspace(t, "tests/processes/s5a/P90006");
  const base = join(definitions, "P90006-00000");
  const xml = readFileSync(base + ".bpmn", "utf8");
  const md = readFileSync(base + ".md", "utf8");
  writeFileSync(base + ".bpmn", xml.replace('targetRef="End"/>',
    'targetRef="Again"/>\n<bpmn:callActivity id="Again" calledElement="color:P90006-00001"/>\n' +
    '<bpmn:sequenceFlow id="Finish" sourceRef="Again" targetRef="End"/>'));
  const call = md.slice(md.indexOf("## 色"), md.indexOf("## 完了"));
  writeFileSync(base + ".md", md + "\n" + call.replace("ChooseColor", "Again") + "<!-- miku:anchor Finish -->\n");
  let state = JSON.parse(run("start", base + ".bpmn", "--inputs", '{"label":"F2-19"}'));
  const { runId } = state;
  function answer(value, ...flags) {
    state = JSON.parse(run("respond", runId, state.next.responseId, "--value", JSON.stringify(value), ...flags));
  }
  answer({color:"blue", note:"first"});
  answer({color:"青"}, "--partial");
  answer({color:"青"}, "--partial");
  const visits = () => JSON.parse(run("history", runId)).events
    .filter(e => e.key.endsWith("#Choose")).map(e => e.visit);
  assert.deepEqual(visits(), [1, 2, 2]);
  const diagram = () => run("history", runId, "--mermaid", "--process", "P90006-00001");
  assert.match(diagram(), /×2/);
  answer({note:"second"});
  assert.equal(state.status, "finished");
  assert.equal(state.results.ChooseColor.results.Choose.note, "first");
  assert.equal(state.results.Again.results.Choose.note, "second");
  assert.deepEqual(visits(), [1, 2, 2, 2]);
  const file = join(runs, runId + ".json");
  const old = JSON.parse(readFileSync(file, "utf8"));
  for (const e of old.events) if (e.key.endsWith("#Choose")) e.visit = 1;
  writeFileSync(file, JSON.stringify(old));
  assert.deepEqual(visits(), [1, 2, 2, 2]);
  assert.match(diagram(), /×2/);
  assert.equal(readFileSync(file, "utf8"), JSON.stringify(old));
});

test("split-check and start both reject an unreachable child step", t => {
  const { definitions, run } = workspace(t, "tests/processes/s5a/P90006");
  const child = join(definitions, "P90006-00001");
  const xml = readFileSync(child + ".bpmn", "utf8");
  writeFileSync(child + ".bpmn", xml.replace("</bpmn:process>",
    '<bpmn:endEvent id="Unused"/></bpmn:process>'));
  writeFileSync(child + ".md", readFileSync(child + ".md", "utf8") + "\n<!-- miku:anchor Unused -->\n");
  cli("check", child + ".bpmn");
  assert.throws(() => cli("split-check", definitions), /Unreachable step Unused/);
  assert.throws(() => run("start", join(definitions, "P90006-00000.bpmn")), /Unreachable step Unused/);
});
