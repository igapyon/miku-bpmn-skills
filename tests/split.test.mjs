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

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "miku-split-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const definitions = join(dir, "definitions");
  cpSync(sample, definitions, { recursive: true });
  writeFileSync(join(dir, "version.json"), '{"version":"1.2.3"}');
  const runs = join(dir, "runs");
  return { dir, definitions, runs, run: (...args) => cli("split-run", ...args, "--run-dir", runs) };
}

test("catalog definitions pass static checks and JavaScript ranges point to the handler body", () => {
  const catalog = JSON.parse(cli("split-check", examples));
  assert.equal(catalog.definitions, 22);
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

test("split parent resumes from handoff and records a revision across child calls", t => {
  const { dir, definitions, runs, run } = workspace(t);
  let state = JSON.parse(run("start", "P90013-00001", "--definition-root", definitions, "--work-dir", dir));
  const runId = state.runId;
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
  assert.equal(statSync(handoff).mode & 0o777, 0o600);
  const resume = () => JSON.parse(cli("split-run", "resume", handoff));
  assert.equal(resume().handoff.stale, false);
  respond("--allow-handlers");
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
  assert.ok(proposals[0].sequence < revise.sequence && revise.sequence < proposals[1].sequence);
  assert.ok(history.events.some(event => event.kind === "return"));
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
  assert.equal(events.find(event => event.kind === "reconciled").outcome, "not-applied");
  assert.equal(events.filter(event => event.kind === "completed" && event.key === "P90013-00000#Write").length, 1);
  assert.notEqual(retryResponseId, failedResponseId);
});
