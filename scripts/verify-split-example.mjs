import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// The caller owns the temporary directory and removes it on exit.
const cli = resolve(process.argv[2]);
const scratch = resolve(process.argv[3]);

function scenario(processId) {
  const work = mkdtempSync(join(scratch, "version-"));
  const file = join(work, "version.json");
  const current = () => JSON.parse(readFileSync(file, "utf8")).version;
  writeFileSync(file, '{"version":"1.2.3"}');

  function invoke(...args) {
    return JSON.parse(execFileSync(process.execPath, [
      cli, "split-run", ...args
    ], { cwd: work, encoding: "utf8", stdio: "pipe" }));
  }

  const run = (...args) => invoke(...args, "--run-dir", join(work, "runs"));
  let state = run("start", processId, "--work-dir", work);
  const runId = state.runId;
  function respond(step, ...args) {
    assert.equal(state.next?.key, step);
    if (step !== "P90013-00001#Summarize") assert.equal(current(), "1.2.3", "Mock version changed before Write");
    state = run("respond", runId, state.next.responseId, ...args);
  }

  function resume(file) {
    state = invoke("resume", file);
    assert.equal(state.runId, runId);
    return state;
  }

  return { work, current, run, respond, resume, get state() { return state; } };
}

function verifyVersionUpdate(decisions, expectedVersion) {
  const flow = scenario("P90013-00000");
  const { run, respond, current } = flow;
  const { runId } = flow.state;
  respond("P90013-00000#Read", "--allow-handlers");
  for (const [index, decision] of decisions.entries()) {
    const proposed = index === 0 ? "1.2.4" : "1.2.5";
    respond("P90013-00000#Propose", "--value", JSON.stringify({ proposed, reason: "模擬修正" }));
    const state = run("next", runId);
    assert.equal(state.next.inputs.current, "1.2.3");
    assert.equal(state.next.inputs.proposed, proposed);
    respond("P90013-00000#Review", "--value", decision);
  }
  const cancelled = decisions.at(-1) === "中止";
  if (!cancelled) respond("P90013-00000#Write", "--allow-handlers");
  const { state } = flow;
  assert.equal(state.status, "finished");
  assert.equal(state.key, cancelled ? "P90013-00000#Cancelled" : "P90013-00000#Done");
  assert.equal(current(), expectedVersion);
  const { events } = run("history", runId);
  const writes = events.filter(e => e.kind === "completed" && e.key === "P90013-00000#Write");
  assert.equal(writes.length, cancelled ? 0 : 1);
  console.log(`P90013 ${decisions.join(" → ")}: ${current()}`);
}

function verifyHandoff(decision) {
  const flow = scenario("P90013-00001");
  const { run, respond, current, work, resume } = flow;
  const { runId } = flow.state;
  respond("P90013-00001#Prepare", "--value", JSON.stringify({ purpose: "fixture only" }));
  respond("P90013-00000#Read", "--allow-handlers");
  const propose = proposed => respond("P90013-00000#Propose", "--value",
    JSON.stringify({ proposed, reason: "模擬修正" }));
  propose("1.2.4");
  const file = join(work, "handoff.json");
  run("next", runId, "--handoff", file);
  const originalId = flow.state.next.responseId;
  const first = resume(file);
  assert.equal(first.handoff.stale, false);
  assert.deepEqual(first.calls, ["P90013-00001#UpdateVersion"]);
  assert.equal(first.next.responseId, originalId);
  respond("P90013-00000#Review", "--value", "再検討");
  propose("1.2.5");
  const revised = resume(file);
  assert.equal(revised.handoff.stale, true);
  assert.deepEqual(revised.handoff.changedInputs, ["proposed"]);
  assert.equal(revised.next.key, first.next.key);
  assert.notEqual(revised.next.responseId, first.next.responseId);
  assert.equal(revised.next.inputs.proposed, "1.2.5");
  assert.throws(() => run("respond", runId, first.next.responseId, "--value", "承認"), /Stale response ID/);
  assert.equal(run("next", runId).next.responseId, revised.next.responseId);
  const stateFile = join(work, "runs", runId + ".json");
  const before = readFileSync(stateFile, "utf8");
  for (const reply of ["1.2.5", "つづけて。すすめて。"]) {
    assert.throws(() => run("respond", runId, revised.next.responseId, "--value", reply),
      /承認・再検討・中止/);
    assert.equal(readFileSync(stateFile, "utf8"), before);
    assert.deepEqual(run("next", runId).next, revised.next);
    assert.equal(current(), "1.2.3");
  }
  respond("P90013-00000#Review", "--value", decision);
  const approved = decision === "承認";
  if (approved) respond("P90013-00000#Write", "--allow-handlers");
  assert.equal(flow.state.next.key, "P90013-00001#Summarize");
  assert.deepEqual(flow.state.calls, []);
  const { end, results } = flow.state.next.inputs;
  assert.equal(end, approved ? "P90013-00000#Done" : "P90013-00000#Cancelled");
  assert.equal(results.Write?.version, approved ? "1.2.5" : undefined);
  const expected = approved ? "1.2.5" : "1.2.3";
  assert.equal(current(), expected);
  const report = JSON.stringify({ outcome: end });
  respond("P90013-00001#Summarize", "--value", report);
  const final = run("next", runId);
  assert.equal(current(), expected);
  assert.equal(final.status, "finished");
  assert.equal(final.key, "P90013-00001#Done");
  const { events } = run("history", runId);
  assert.equal(events.filter(e => e.kind === "return").length, 1);
  assert.equal(events.filter(e => e.kind === "completed" && e.key === "P90013-00000#Write").length, approved ? 1 : 0);
  console.log(`P90013 引き継ぎ → 再検討 → 旧回答拒否 → ${decision} → 親へ復帰: ${current()}`);
}

verifyVersionUpdate(["承認"], "1.2.4");
verifyVersionUpdate(["再検討", "承認"], "1.2.5");
verifyVersionUpdate(["中止"], "1.2.3");
verifyHandoff("承認");
verifyHandoff("中止");
