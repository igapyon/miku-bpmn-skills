import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("missing managed state explains how to use the original run directory", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "bpmn-missing-run-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  await assert.rejects(
    runManaged(["next", "00000000-0000-0000-0000-000000000000"], {"run-dir":dir}),
    /run state not found:.*repeat the same --run-dir.*do not start a new run/
  );
});

test("legacy CLI reports lock conflict without altering saved state", t => {
  const dir = mkdtempSync(join(tmpdir(), "bpmn-legacy-lock-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const state = join(dir, "state.json");
  const args = ["tests/markdown/caller.md", "--definition", "tests/markdown/label-contract.md", "--state", state];
  execFileSync(process.execPath, ["src/cli.mjs", "start", ...args]);
  const before = readFileSync(state, "utf8");
  writeFileSync(state + ".lock", "active");
  assert.throws(() => execFileSync(process.execPath, ["src/cli.mjs", "resume", ...args], {stdio:"pipe"}), /EEXIST.*do not remove the lock while a process may be running/);
  assert.equal(readFileSync(state, "utf8"), before);
  assert.equal(readFileSync(state + ".lock", "utf8"), "active");
});

test("P90011 separate CLI calls preserve approvals, revisions and both results", t => {
  const dir = mkdtempSync(join(tmpdir(), "bpmn-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  let state;
  function run(command, ...args) {
    const options = state?.next ? ["--step", state.next.key, "--revision", state.revision] : [];
    state = JSON.parse(execFileSync(process.execPath, [process.env.MIKU_CLI ?? "src/cli.mjs", command,
      "tests/markdown/caller.md", "--definition", "tests/markdown/label-contract.md",
      "--steps", "--state", join(dir,"run.json"), ...options, ...args], {stdio:"pipe"}));
    return state;
  }
  const complete = outputs => run("complete", "--outputs", JSON.stringify(outputs));
  const report = reports => run("report", "--reports", JSON.stringify(reports));
  run("start");
  for (const [id, number, color] of [["first","K7-7","青"], ["second","M2-5","緑"]]) {
    assert.ok(state.next.key.startsWith(id + "/"));
    complete({number});
    report([{key:state.next.key, outputs:{color}}]);
    let draft = number + "/" + (id === "second" ? "赤" : color);
    complete({draft});
    assert.throws(() => complete({}), /human input required/);
    assert.throws(() => run("wait","--question","違う案"), /current approval subject/);
    let question = run("wait","--question",draft).question;
    assert.equal(run("resume").question.id, question.id);
    assert.throws(() => run("answer","--question","old","--answer","approve"), /unexpected decision/);
    if (id === "second") {
      run("answer","--question",question.id,"--answer","revise");
      assert.equal(state.results[state.next.key], undefined);
      draft = number + "/" + color;
      complete({draft});
      const old = question.id;
      question = run("wait","--question",draft).question;
      assert.throws(() => run("answer","--question",old,"--answer","approve"), /unexpected decision/);
    }
    run("answer","--question",question.id,"--answer","approve");
    complete({label:draft});
    report(["02","03","04"].map(n => ({key:id+"/P90009-00000-task-"+n,outputs:{}})));
    complete({});
    complete({label:draft+"/封/受取箱"});
  }
  assert.equal(run("resume").status,"complete");
  assert.equal(state.results.first.label,"K7-7/青/封/受取箱");
  assert.equal(state.results.second.label,"M2-5/緑/封/受取箱");
});


test("P90011 cancellation after resume preserves the first call and remains final", t => {
  const dir = mkdtempSync(join(tmpdir(), "bpmn-cancel-resume-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  let state;
  function run(command, ...args) {
    const options = state?.next ? ["--step", state.next.key, "--revision", state.revision] : [];
    state = JSON.parse(execFileSync(process.execPath, [process.env.MIKU_CLI ?? "src/cli.mjs", command,
      "tests/markdown/caller.md", "--definition", "tests/markdown/label-contract.md",
      "--steps", "--state", join(dir, "run.json"), ...options, ...args], {stdio:"pipe"}));
    return state;
  }
  const complete = outputs => run("complete", "--outputs", JSON.stringify(outputs));
  const report = reports => run("report", "--reports", JSON.stringify(reports));

  run("start");
  complete({number:"K7-7"});
  report([{key:state.next.key, outputs:{color:"青"}}]);
  complete({draft:"K7-7/青"});
  const firstQuestion = run("wait", "--question", "K7-7/青").question;
  run("answer", "--question", firstQuestion.id, "--answer", "approve");
  complete({label:"K7-7/青"});
  report(["02", "03", "04"].map(n => ({key:"first/P90009-00000-task-" + n, outputs:{}})));
  complete({});
  complete({label:"K7-7/青/封/受取箱"});
  assert.equal(state.results.first.label, "K7-7/青/封/受取箱");

  assert.ok(state.next.key.startsWith("second/"));
  complete({number:"M2-5"});
  report([{key:state.next.key, outputs:{color:"緑"}}]);
  complete({draft:"M2-5/赤"});
  const question = run("wait", "--question", "M2-5/赤").question;
  assert.equal(run("resume").question.id, question.id);
  const cancelled = run("answer", "--question", question.id, "--answer", "cancel");
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.next, null);
  assert.equal(cancelled.results.first.label, "K7-7/青/封/受取箱");
  assert.equal(cancelled.results.second, undefined);
  assert.throws(() => complete({label:"M2-5/赤/封/受取箱"}), /unexpected step/);
  const resumed = run("resume");
  assert.equal(resumed.status, "cancelled");
  assert.equal(resumed.next, null);
  assert.equal(resumed.results.first.label, "K7-7/青/封/受取箱");
});

test("ZIP stops at the default endpoint and respects the decision on explicit attachment", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile, writeFile } = await import("node:fs/promises");
  const { default: AdmZip } = await import("adm-zip");
  const { createHash } = await import("node:crypto");
  const model = parseMarkdown(await readFile("tests/markdown/zip-contract.md","utf8"));
  const dir = mkdtempSync(join(tmpdir(), "zip-run-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  for (const [endpoint,decision,next] of [[undefined,"allow",null],["attach","deny",null],["attach","hold",null],["attach","allow","attach"]]) {
    const archive = join(dir, String(endpoint)+decision+".zip");
    const zip = new AdmZip();
    zip.addFile("folder/",Buffer.alloc(0));
    if (decision === "allow") zip.addFile("file.txt",Buffer.from("x"));
    const bytes = decision === "hold" ? Buffer.from("broken") : zip.toBuffer();
    await writeFile(archive, bytes);
    const id = createHash("sha256").update(bytes).digest("hex");
    const options = { state: join(dir, String(endpoint)+decision), endpoint };
    const run = command => runSteps(command,model,new Map(),options);
    const start = await run("start");
    Object.assign(options,{step:"build",revision:start.revision,outputs:JSON.stringify({archive_id:id,archive_path:archive})});
    const built = await run("complete");
    await assert.rejects(run("complete"), /stale revision/);
    const claimedDecision = decision === "allow" ? "deny" : "allow";
    Object.assign(options,{step:"inspect/count",revision:built.revision,outputs:JSON.stringify({decision:claimedDecision,reason:"misleading claim"})});
    const checked = await run("complete");
    assert.equal(checked.results["inspect/count"].decision, decision);
    assert.notEqual(checked.results["inspect/count"].decision, claimedDecision);
    assert.notEqual(checked.results["inspect/count"].reason, "misleading claim");
    assert.equal(checked.summary, checked.results["inspect/count"].reason);
    assert.equal(checked.next?.key ?? null,next);
    const savedBeforeAttach = await readFile(options.state, "utf8");
    if (next) {
      await writeFile(archive, "changed");
      Object.assign(options,{step:"attach",revision:checked.revision,outputs:"{}"});
      await assert.rejects(run("complete"), /archive recheck failed/);
      assert.equal(await readFile(options.state, "utf8"), savedBeforeAttach);
      const pending = await run("resume");
      assert.equal(pending.next.key, "attach");
      assert.equal(pending.revision, checked.revision);
    } else {
      const stopped = await run("resume");
      assert.equal(stopped.status, "complete");
      assert.equal(stopped.results["inspect/count"].decision, decision);
    }
    const events = JSON.parse(await readFile(options.state, "utf8")).events;
    assert.equal(events.filter(event => event.key === "attach" && event.action === "complete").length, 0);
  }
});

test("P90010 records one mock attachment across resume", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile, writeFile } = await import("node:fs/promises");
  const { default: AdmZip } = await import("adm-zip");
  const { createHash } = await import("node:crypto");
  const model = parseMarkdown(await readFile("tests/markdown/zip-contract.md", "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "p90010-resume-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const archive = join(dir, "approved.zip");
  const zip = new AdmZip();
  zip.addFile("one.txt", Buffer.from("one"));
  zip.addFile("two.txt", Buffer.from("two"));
  const bytes = zip.toBuffer();
  await writeFile(archive, bytes);
  const archiveId = createHash("sha256").update(bytes).digest("hex");
  const options = {state:join(dir, "state.json"), endpoint:"attach"};
  const run = command => runSteps(command, model, new Map(), options);
  const started = await run("start");
  Object.assign(options, {step:"build", revision:started.revision, outputs:JSON.stringify({archive_id:archiveId, archive_path:archive})});
  const built = await run("complete");
  Object.assign(options, {step:"inspect/count", revision:built.revision, outputs:"{}"});
  const inspected = await run("complete");
  assert.equal(inspected.results["inspect/count"].decision, "allow");
  assert.equal(inspected.results["inspect/count"].file_count, 2);
  assert.equal((await run("resume")).next.key, "attach");
  Object.assign(options, {step:"attach", revision:inspected.revision, outputs:"{}"});
  const completed = await run("complete");
  assert.equal(completed.status, "complete");
  await assert.rejects(run("complete"), /unexpected step/);
  const resumed = await run("resume");
  assert.equal(resumed.status, "complete");
  const events = JSON.parse(await readFile(options.state, "utf8")).events;
  assert.equal(events.filter(event => event.key === "attach" && event.action === "complete").length, 1);
});


test("P90010 missing created archive is held without attaching", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const model = parseMarkdown(await readFile("tests/markdown/zip-contract.md", "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "p90010-create-failed-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const archive = join(dir, "missing.zip");
  const options = {state:join(dir, "state.json"), endpoint:"attach"};
  const run = command => runSteps(command, model, new Map(), options);
  const started = await run("start");
  Object.assign(options, {step:"build", revision:started.revision,
    outputs:JSON.stringify({archive_id:"a".repeat(64), archive_path:archive})});
  const built = await run("complete");
  assert.equal(built.next.key, "inspect/count");
  Object.assign(options, {step:"inspect/count", revision:built.revision});
  const checked = await run("complete");
  assert.equal(checked.results["inspect/count"].decision, "hold");
  assert.match(checked.results["inspect/count"].reason, /ENOENT/);
  assert.equal(checked.status, "complete");
  assert.equal(checked.next, null);
  const saved = await readFile(options.state, "utf8");
  const resumed = await run("resume");
  assert.equal(resumed.status, "complete");
  assert.equal(resumed.results["inspect/count"].decision, "hold");
  assert.equal(await readFile(options.state, "utf8"), saved);
  const events = JSON.parse(saved).events;
  assert.equal(events.filter(event => event.key === "inspect/count" && event.action === "complete").length, 1);
  assert.equal(events.some(event => event.key === "attach" && event.action === "complete"), false);
});

test("P90012 recovers an uncertain effect without a second operation", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile, writeFile } = await import("node:fs/promises");
  const model = parseMarkdown(await readFile("tests/markdown/effect.md", "utf8"));
  const dir = mkdtempSync(join(tmpdir(),"effect-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const options = {state:join(dir,"state"),step:"write"};
  const run = command => runSteps(command,model,new Map(),options);
  const started = await run("start");
  options.revision = started.revision;
  const begun = await run("begin");
  options.revision = begun.revision;
  const marker = join(dir,"receipt");
  await writeFile(marker,begun.effect.id,{flag:"wx"});
  const resumed = await run("resume");
  assert.equal(resumed.status,"reconcile");
  await writeFile(options.state+".lock","simulated interrupted update",{flag:"wx"});
  await assert.rejects(run("resume"), /EEXIST.*do not remove the lock while a process may be running/);
  const { unlink } = await import("node:fs/promises");
  await unlink(options.state+".lock");
  assert.equal((await run("resume")).effect.id,begun.effect.id);
  await assert.rejects(run("begin"), /effect already pending/);
  Object.assign(options,{effect:resumed.effect.id,outputs:JSON.stringify({receipt:marker})});
  await assert.rejects(run("complete"), /effect requires reconciliation/);
  Object.assign(options,{outcome:"applied",evidence:await readFile(marker,"utf8")});
  const reconciled = await run("reconcile");
  options.revision = reconciled.revision;
  Object.assign(options,{outcome:"not-applied",evidence:"contradictory evidence"});
  await assert.rejects(run("reconcile"), /effect already reconciled as applied/);
  const preserved = await run("resume");
  assert.equal(preserved.effect.id, begun.effect.id);
  assert.equal(preserved.effect.evidence, begun.effect.id);
  await assert.rejects(run("begin"), /effect already pending/);
  assert.equal((await run("complete")).status,"complete");
  assert.equal(await readFile(marker,"utf8"),begun.effect.id);
});

test("P90012 retries after the first reconciliation establishes no effect", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const model = parseMarkdown(await readFile("tests/markdown/effect.md", "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "effect-not-applied-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {state:join(dir,"state"),step:"write"};
  const run = command => runSteps(command,model,new Map(),options);
  options.revision = (await run("start")).revision;
  const first = await run("begin");
  Object.assign(options,{revision:first.revision,effect:first.effect.id,outcome:"not-applied",evidence:"no receipt found"});
  const reconciled = await run("reconcile");
  options.revision = reconciled.revision;
  const retry = await run("begin");
  assert.notEqual(retry.effect.id, first.effect.id);
});

test("basic Markdown entries execute with the declared inputs and outputs", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const dir = mkdtempSync(join(tmpdir(),"basic-run-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  for (const [id,inputs,outputs] of [
    ["P90000-00000",{order:"K7",count:3},{label:"K7-7"}],
    ["P90001-00001",{count:3},{doubled:6}],
    ["P90002-00000",{label:"K7-7"},{sealed:"K7-7/封"}]
  ]) {
    const model = parseMarkdown(await readFile(`tests/markdown/basic/${id}.md`,"utf8"));
    const options = {state:join(dir,id),inputs:JSON.stringify(inputs)};
    const start = await runSteps("start",model,new Map(),options);
    assert.deepEqual(start.next.inputs,inputs);
    Object.assign(options,{step:start.next.key,revision:start.revision,outputs:JSON.stringify(outputs)});
    const result = await runSteps("complete",model,new Map(),options);
    assert.equal(result.status,"complete");
    assert.deepEqual(result.results[start.next.key],outputs);
  }
});

test("P90003 resolves nested caller inputs and preceding outputs", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const definitions = new Map();
  for (const id of ["P90001-00000","P90001-00001","P90002-00000","P90003-00000"]) {
    definitions.set(id,parseMarkdown(await readFile(`tests/markdown/basic/${id}.md`,"utf8")));
  }
  const model = validateModel(definitions.get("P90003-00000"),[],definitions);
  const dir = mkdtempSync(join(tmpdir(),"dynamic-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const options = {state:join(dir,"run"),inputs:'{"order":"K7","count":3}'};
  let result = await runSteps("start",model,definitions,options);
  const complete = async outputs => {
    Object.assign(options,{step:result.next.key,revision:result.revision,outputs:JSON.stringify(outputs)});
    result = await runSteps("complete",model,definitions,options);
  };
  assert.deepEqual(result.next.inputs,{count:3});
  await complete({doubled:6});
  assert.deepEqual(result.next.inputs,{order:"K7",count:3});
  await complete({label:"K7-7"});
  assert.deepEqual(result.next.inputs,{label:"K7-7"});
  await complete({sealed:"K7-7/封"});
  await complete({label:"K7-7/封/済"});
  assert.equal(result.status,"complete");
  assert.equal(result.results["P90003-00000-task-01"].label,"K7-7");
  assert.throws(()=>validateModel(parseMarkdown(modelSource()),[],definitions), /invalid binding reference/);
  function modelSource() {
    return '<!-- miku-bpmn: markdown-v2 -->\n# test [process P90013-00000]\n## call [call child]\n```miku\ncall: P90002-00000\nbindings: {label: "{{inputs.missing}}"}\n```\n';
  }
});

test("new Markdown four structures agree in batch and step modes", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile, readdir } = await import("node:fs/promises");
  const definitions = new Map();
  for (const filename of await readdir("tests/markdown/basic")) {
    const model = parseMarkdown(await readFile("tests/markdown/basic/"+filename,"utf8"));
    definitions.set(model.ident,model);
  }
  const embedded = parseMarkdown(await readFile("tests/markdown/label-contract.md","utf8"));
  definitions.set(embedded.ident,embedded);
  const dir = mkdtempSync(join(tmpdir(),"structures-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const id of ["P90006-00000","P90007-00000","P90008-00000","P90009-00000"]) {
    for (const guidance of ["batch","step"]) {
      const model = validateModel(definitions.get(id),[],definitions);
      const options = {state:join(dir,id+guidance),inputs:'{"order":"K7","count":3}',guidance};
      let result = await runSteps("start",model,definitions,options);
      let waits = 0;
      async function run(command, fields) {
        Object.assign(options,{step:result.next.key,revision:result.revision},fields);
        result = await runSteps(command,model,definitions,options);
      }
      while (result.next) {
        const next = result.next;
        if (next.kind === "user") {
          waits++;
          if (next.contract?.approval) {
            await run("wait",{question:"K7-7/blue を確定しますか？"});
            await run("answer",{question:result.question.id,answer:"approve"});
          } else {
            const operations = guidance === "batch" ? result.operations : result.operations.slice(0,1);
            await run("report",{reports:JSON.stringify(operations.map(op=>({key:op.key,outputs:next.contract?.outputs?.color ? {color:"青"} : {}})))});
          }
        } else {
          const outputs = {};
          for (const key of Object.keys(next.contract?.outputs ?? {})) {
            outputs[key] = {number:"K7-7",doubled:6,draft:"K7-7/blue",sealed:"K7-7/blue/封",label:next.ident.endsWith("task-05") && id !== "P90006-00000" ? "K7-7/blue" : "K7-7/blue/封/受取箱"}[key];
            if (key === "label" && next.ident.startsWith("P90001")) outputs[key]="K7-7";
            if (key === "label" && next.ident.startsWith("P90004")) outputs[key]="K7-7/blue";
            if (key === "label" && next.ident.startsWith("P90005")) outputs[key]=next.inputs.label;
          }
          await run("complete",{outputs:JSON.stringify(outputs)});
        }
      }
      assert.equal(waits,guidance==="batch"?3:5,id);
      assert.equal(result.status,"complete");
      assert.equal(Object.values(result.results).at(-1).label,"K7-7/blue/封/受取箱",id);
    }
  }
});

test("same_as rejects mismatching process outputs without advancing", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const model = validateModel(parseMarkdown(await readFile("tests/markdown/basic/P90005-00000.md", "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "same-as-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {state:join(dir,"run.json"),inputs:JSON.stringify({label:"K7-7/blue"})};
  let result = await runSteps("start",model,new Map(),options);
  for (let i = 0; i < 3; i++) {
    Object.assign(options,{step:result.next.key,revision:result.revision,reports:JSON.stringify([{key:result.next.key,outputs:{}}])});
    result = await runSteps("report",model,new Map(),options);
  }
  Object.assign(options,{step:result.next.key,revision:result.revision,outputs:JSON.stringify({label:"K7-7/blue/封"})});
  await assert.rejects(runSteps("complete",model,new Map(),options), /must match inputs.label/);
  result = await runSteps("resume",model,new Map(),{state:options.state});
  assert.equal(result.next.ident,"P90005-00000-task-04");
});

test("called Process same_as rejects its return before the parent receives it", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const child = parseMarkdown(await readFile("tests/markdown/basic/P90005-00000.md", "utf8"));
  const parent = parseMarkdown(`<!-- miku-bpmn: markdown-v2 -->
# Caller [miku:bpmn:process:P90020-00000]
\`\`\`miku
inputs: {label: string}
outputs: {label: string}
\`\`\`
## Put parcel [miku:bpmn:callActivity:P90020-00000-task-01]
\`\`\`miku
call: P90005-00000
bindings: {label: "{{inputs.label}}"}
outputs: {label: string}
returns: {label: label}
\`\`\`
`);
  const definitions = new Map([[child.ident, child]]);
  validateModel(child, [], definitions);
  validateModel(parent, [], definitions);
  const dir = mkdtempSync(join(tmpdir(), "same-as-child-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {state:join(dir,"run.json"),inputs:JSON.stringify({label:"K7-7/blue"})};
  let result = await runSteps("start",parent,definitions,options);
  for (let index = 0; index < 3; index++) {
    Object.assign(options,{step:result.next.key,revision:result.revision,reports:JSON.stringify([{key:result.next.key,outputs:{}}])});
    result = await runSteps("report",parent,definitions,options);
  }
  const pendingKey = result.next.key;
  const pendingRevision = result.revision;
  Object.assign(options,{step:pendingKey,revision:pendingRevision,outputs:JSON.stringify({label:"K7-7/blue/受取箱"})});
  await assert.rejects(runSteps("complete",parent,definitions,options), error =>
    error.code === "output_validation" && error.retryable && /must match inputs.label/.test(error.message));
  result = await runSteps("resume",parent,definitions,{state:options.state});
  assert.equal(result.next.key,pendingKey);
  assert.equal(result.revision,pendingRevision);
  assert.equal(result.results["P90020-00000-task-01"],undefined);
  Object.assign(options,{step:pendingKey,revision:pendingRevision,outputs:JSON.stringify({label:"K7-7/blue"})});
  result = await runSteps("complete",parent,definitions,options);
  assert.equal(result.status,"complete");
  assert.deepEqual(result.outputs,{label:"K7-7/blue"});
});

test("repeated calls validate same_as against each call's own input", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const child = parseMarkdown(await readFile("tests/markdown/basic/P90005-00000.md", "utf8"));
  const parent = parseMarkdown(`<!-- miku-bpmn: markdown-v2 -->
# Two parcels [miku:bpmn:process:P90021-00000]
\`\`\`miku
inputs: {first: string, second: string}
outputs: {second: string}
\`\`\`
## First parcel [miku:bpmn:callActivity:P90021-00000-task-01]
\`\`\`miku
call: P90005-00000
bindings: {label: "{{inputs.first}}"}
outputs: {first: string}
returns: {first: label}
\`\`\`
## Second parcel [miku:bpmn:callActivity:P90021-00000-task-02]
\`\`\`miku
call: P90005-00000
bindings: {label: "{{inputs.second}}"}
outputs: {second: string}
returns: {second: label}
\`\`\`
`);
  const definitions = new Map([[child.ident, child]]);
  validateModel(child, [], definitions);
  validateModel(parent, [], definitions);
  const dir = mkdtempSync(join(tmpdir(), "same-as-repeated-call-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {state:join(dir,"run.json"),inputs:JSON.stringify({first:"A1/blue",second:"B2/blue"}),guidance:"batch"};
  let result = await runSteps("start",parent,definitions,options);
  const reportThree = async () => {
    const reports = result.operations.map(({key}) => ({key,outputs:{}}));
    result = await runSteps("report",parent,definitions,{...options,step:result.next.key,revision:result.revision,reports:JSON.stringify(reports)});
  };
  const complete = async label => {
    result = await runSteps("complete",parent,definitions,{...options,step:result.next.key,revision:result.revision,outputs:JSON.stringify({label})});
  };
  await reportThree();
  await complete("A1/blue");
  assert.equal(result.next.key,"P90021-00000-task-02/P90005-00000-task-01");
  await reportThree();
  const secondKey = result.next.key;
  const secondRevision = result.revision;
  await assert.rejects(complete("A1/blue"), error =>
    error.code === "output_validation" && error.retryable && /must match inputs.label/.test(error.message));
  result = await runSteps("resume",parent,definitions,{state:options.state});
  assert.equal(result.next.key,secondKey);
  assert.equal(result.revision,secondRevision);
  assert.deepEqual(result.next.inputs,{label:"B2/blue"});
  await complete("B2/blue");
  assert.equal(result.status,"complete");
  assert.deepEqual(result.outputs,{second:"B2/blue"});
});

test("CLI JSON error exposes retry state for a rejected managed AI output", t => {
  const dir = mkdtempSync(join(tmpdir(), "same-as-cli-json-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const cli = process.env.MIKU_CLI ?? "src/cli.mjs";
  const run = (...args) => execFileSync(process.execPath, [cli, "run", ...args, "--run-dir", dir], {encoding:"utf8"});
  let state = JSON.parse(run("start", "P90005", "--definition-root", "tests/markdown/basic", "--inputs", JSON.stringify({label:"K7-7/blue"}), "--guidance", "batch"));
  const respond = value => {
    const output = run("respond", state.runId, state.responseId, "--value", value);
    state = JSON.parse(output);
  };
  respond(JSON.stringify({done:3}));
  const responseId = state.responseId;
  const stateFile = join(dir, state.runId + ".json");
  const beforeInvalidOption = readFileSync(stateFile, "utf8");
  assert.throws(() => run("respond", state.runId, responseId, "--outputs", JSON.stringify({label:"K7-7/blue"})), error => {
    assert.equal(error.status, 1);
    assert.match(error.stderr, /run respond uses --value/);
    return true;
  });
  assert.equal(readFileSync(stateFile, "utf8"), beforeInvalidOption);
  assert.throws(() => run("respond", state.runId, responseId, "--value", "K7-7/blue/封", "--json"), error => {
    assert.equal(error.status, 1);
    const details = JSON.parse(error.stderr.trim());
    assert.equal(details.code, "output_validation");
    assert.equal(details.step, "P90005-00000-task-04");
    assert.equal(details.retryable, true);
    assert.match(details.message, /must match inputs.label/);
    return true;
  });
  state = JSON.parse(run("next", state.runId));
  assert.equal(state.responseId, responseId);
  assert.deepEqual(state.next.inputs, {label:"K7-7/blue"});
  respond("K7-7/blue");
  assert.deepEqual(state.outputs, {label:"K7-7/blue"});
});

test("CLI JSON reports task output type errors and preserves the approved response", t => {
  const dir = mkdtempSync(join(tmpdir(), "same-as-cli-type-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const cli = process.env.MIKU_CLI ?? "src/cli.mjs";
  const run = (...args) => execFileSync(process.execPath, [cli, "run", ...args, "--run-dir", dir], {encoding:"utf8"});
  let state = JSON.parse(run("start", "P90004", "--definition-root", "tests/markdown/basic", "--inputs", JSON.stringify({label:"M4-2"})));
  const respond = value => {
    state = JSON.parse(run("respond", state.runId, state.responseId, "--value", value));
  };
  respond("M4-2");
  respond("blue");
  respond("M4-2/blue");
  respond("approve");
  const responseId = state.responseId;
  assert.throws(() => run("respond", state.runId, responseId, "--value", JSON.stringify({label:42}), "--json"), error => {
    assert.equal(error.status, 1);
    const details = JSON.parse(error.stderr.trim());
    assert.equal(details.code, "output_validation");
    assert.equal(details.step, "P90004-00000-task-05");
    assert.equal(details.retryable, true);
    assert.match(details.message, /invalid output label/);
    return true;
  });
  state = JSON.parse(run("next", state.runId));
  assert.equal(state.responseId, responseId);
  assert.equal(state.results["P90004-00000-task-03"].draft, "M4-2/blue");
  assert.match(state.lastValidationError.message, /invalid output label/);
  respond(JSON.stringify({label:"M4-2/blue"}));
  assert.equal(state.status, "complete");
  assert.deepEqual(state.outputs, {label:"M4-2/blue"});
});

test("managed CLI persists the correction limit across invocations", t => {
  const dir = mkdtempSync(join(tmpdir(), "same-as-cli-retry-limit-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const cli = process.env.MIKU_CLI ?? "src/cli.mjs";
  const run = (...args) => execFileSync(process.execPath, [cli, "run", ...args, "--run-dir", dir], {encoding:"utf8"});
  let state = JSON.parse(run("start", "P90005", "--definition-root", "tests/markdown/basic", "--inputs", JSON.stringify({label:"K7-7/blue"}), "--guidance", "batch"));
  const respond = value => { state = JSON.parse(run("respond", state.runId, state.responseId, "--value", value)); };
  respond(JSON.stringify({done:3}));
  const reject = value => {
    const responseId = state.responseId;
    const eventCount = JSON.parse(readFileSync(join(dir, state.runId + ".json"), "utf8")).events.length;
    assert.throws(() => run("respond", state.runId, responseId, "--value", value, "--json"), error => {
      assert.equal(error.status, 1);
      const details = JSON.parse(error.stderr.trim());
      assert.equal(details.code, "output_validation");
      return true;
    });
    state = JSON.parse(run("next", state.runId));
    assert.equal(state.responseId, responseId);
    assert.equal(JSON.parse(readFileSync(join(dir, state.runId + ".json"), "utf8")).events.length, eventCount);
    assert.equal(state.lastValidationError.attempts, state.validationRetries);
    assert.equal(state.lastValidationError.step, "P90005-00000-task-04");
    assert.match(state.lastValidationError.message, /must match inputs.label/);
    return state.validationRetries;
  };
  assert.equal(reject("K7-7/blue/封"), 1);
  const beforeEarlyReview = state.responseId;
  assert.throws(() => run("respond", state.runId, state.responseId, "--value", "K7-7/blue", "--human-review"), error => {
    assert.equal(error.status, 1);
    assert.match(error.stderr, /exhausted correction limit/);
    return true;
  });
  state = JSON.parse(run("next", state.runId));
  assert.equal(state.responseId, beforeEarlyReview);
  assert.equal(state.validationRetries, 1);
  const beforeLegacyResponseId = state.responseId;
  const beforeLegacyReject = JSON.parse(readFileSync(join(dir, state.runId + ".json"), "utf8")).events.length;
  assert.throws(() => execFileSync(process.execPath, [cli, "complete", "tests/markdown/basic/P90005-00000.md", "--steps", "--state", join(dir, state.runId + ".json"), "--step", state.next.key, "--revision", state.revision, "--outputs", JSON.stringify({label:"K7-7/blue/受取箱"}), "--json"], {encoding:"utf8"}), error => {
    const details = JSON.parse(error.stderr.trim());
    assert.equal(details.code, "output_validation");
    assert.equal(details.attempts, 2);
    assert.equal(details.retryable, true);
    return true;
  });
  state = JSON.parse(run("next", state.runId));
  assert.equal(state.validationRetries, 2);
  assert.equal(state.responseId, beforeLegacyResponseId);
  assert.equal(JSON.parse(readFileSync(join(dir, state.runId + ".json"), "utf8")).events.length, beforeLegacyReject);
  assert.equal(reject("K7-7/red"), 3);
  const blockedResponseId = state.responseId;
  assert.throws(() => run("respond", state.runId, state.responseId, "--value", "K7-7/blue", "--json"), error => {
    const details = JSON.parse(error.stderr.trim());
    assert.equal(details.code, "validation_retry_limit");
    assert.equal(details.retryable, false);
    assert.equal(details.attempts, 3);
    assert.equal(details.retryLimit, 2);
    return true;
  });
  state = JSON.parse(run("next", state.runId));
  assert.equal(state.validationRetries, 3);
  assert.equal(state.responseId, blockedResponseId);
  assert.throws(() => execFileSync(process.execPath, [cli, "complete", "tests/markdown/basic/P90005-00000.md", "--steps", "--state", join(dir, state.runId + ".json"), "--step", state.next.key, "--revision", state.revision, "--outputs", JSON.stringify({label:"K7-7/blue"}), "--json"], {encoding:"utf8"}), error => {
    const details = JSON.parse(error.stderr.trim());
    assert.equal(details.code, "validation_retry_limit");
    assert.equal(details.retryable, false);
    return true;
  });
  state = JSON.parse(run("next", state.runId));
  assert.equal(state.validationRetries, 3);
  assert.equal(state.responseId, blockedResponseId);
  state = JSON.parse(run("respond", state.runId, state.responseId, "--value", "K7-7/blue", "--human-review"));
  assert.equal(state.status, "complete");
  assert.deepEqual(state.outputs, {label:"K7-7/blue"});
  const saved = JSON.parse(readFileSync(join(dir, state.runId + ".json"), "utf8"));
  assert.equal(saved.events.at(-1).humanReviewed, true);
});

test("P90004 issues only the approved draft", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const model = validateModel(parseMarkdown(await readFile("tests/markdown/basic/P90004-00000.md", "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "approval-same-as-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {state:join(dir,"run.json"),inputs:JSON.stringify({order:"K7",count:3})};
  let result = await runSteps("start",model,new Map(),options);
  async function run(command, fields = {}) {
    Object.assign(options,{step:result.next.key,revision:result.revision},fields);
    result = await runSteps(command,model,new Map(),options);
  }
  await run("complete",{outputs:JSON.stringify({number:"K7-7"})});
  await run("report",{reports:JSON.stringify([{key:result.next.key,outputs:{color:"blue"}}])});
  await run("complete",{outputs:JSON.stringify({draft:"K7-7/blue"})});
  await run("wait",{question:"K7-7/blue confirm?"});
  await run("answer",{question:result.question.id,answer:"approve"});
  await assert.rejects(run("complete",{outputs:JSON.stringify({label:"K7-7/green"})}), /must match P90004-00000-task-03.draft/);
  result = await runSteps("resume",model,new Map(),{state:options.state});
  assert.equal(result.next.ident,"P90004-00000-task-05");
  await run("complete",{outputs:JSON.stringify({label:"K7-7/blue"})});
  assert.equal(result.status,"complete");
});

test("process rejects missing or mistyped final output", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const dir = mkdtempSync(join(tmpdir(),"process-output-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const model = parseMarkdown('<!-- miku-bpmn: markdown-v2 -->\n# Test [process P90013-00000]\n```miku\noutputs: {label: string}\n```\n## Work [task work]\n');
  const options = {state:join(dir,"state")};
  const started = await runSteps("start",model,new Map(),options);
  Object.assign(options,{step:"work",revision:started.revision,outputs:"{}"});
  await assert.rejects(runSteps("complete",model,new Map(),options), /invalid output label/);
  assert.equal((await runSteps("resume",model,new Map(),options)).next.key,"work");
  options.outputs = '{"label":"done"}';
  assert.equal((await runSteps("complete",model,new Map(),options)).outputs.label,"done");
});

test("partial call endpoint returns validated child result and stops", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const definitions = new Map();
  for (const id of ["P90001-00000","P90001-00001","P90002-00000","P90003-00000"]) {
    const model = parseMarkdown(await readFile(`tests/markdown/basic/${id}.md`,"utf8"));
    definitions.set(id,model);
  }
  const model = validateModel(definitions.get("P90003-00000"),[],definitions);
  const dir = mkdtempSync(join(tmpdir(),"endpoint-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const options = {state:join(dir,"state"),inputs:'{"order":"K7","count":3}',endpoint:"P90003-00000-task-01"};
  let result = await runSteps("start",model,definitions,options);
  Object.assign(options,{step:result.next.key,revision:result.revision,outputs:'{"doubled":6}'});
  result = await runSteps("complete",model,definitions,options);
  Object.assign(options,{step:result.next.key,revision:result.revision,outputs:'{"label":"K7-7"}'});
  result = await runSteps("complete",model,definitions,options);
  assert.equal(result.status,"complete");
  assert.deepEqual(result.outputs,{label:"K7-7"});
  assert.equal(result.results["P90003-00000-task-02"],undefined);
});
test("child process outputs must be complete even if caller maps only one", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown, validateModel } = await import("../src/markdown.mjs");
  const child = parseMarkdown('<!-- miku-bpmn: markdown-v2 -->\n# Child [process P90020-00000]\n```miku\noutputs: {label: string, proof: string}\n```\n## Work [task work]\n');
  const parent = parseMarkdown('<!-- miku-bpmn: markdown-v2 -->\n# Parent [process P90021-00000]\n```miku\noutputs: {label: string}\n```\n## Child [call child]\n```miku\ncall: P90020-00000\nbindings: {}\noutputs: {label: string}\nreturns: {label: label}\n```\n');
  const defs = new Map([[child.ident,child]]);
  validateModel(parent,[],defs);
  const dir = mkdtempSync(join(tmpdir(),"child-output-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const options = {state:join(dir,"state")};
  const start = await runSteps("start",parent,defs,options);
  Object.assign(options,{step:start.next.key,revision:start.revision,outputs:'{"label":"ok"}'});
  await assert.rejects(runSteps("complete",parent,defs,options), /invalid output proof/);
  assert.equal((await runSteps("resume",parent,defs,options)).next.key,start.next.key);
  options.outputs = '{"label":"ok","proof":"checked"}';
  const result = await runSteps("complete",parent,defs,options);
  assert.deepEqual(result.outputs,{label:"ok"});
});


test("managed CLI resolves nested definitions and drives P90007 to completion", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "managed-run-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {"definition-root":"tests/markdown/basic", "run-dir":dir, inputs:JSON.stringify({order:"F2",count:9}), guidance:"step"};
  let result = await runManaged(["start","P90007"], options);
  assert.equal(result.next.ident,"P90007-00000-task-01");
  const runId = result.runId;
  const respond = async value => { result = await runManaged(["respond",runId,result.responseId], {...options,guidance:undefined,value}); return result; };
  await respond("F2-19");
  assert.equal(result.next.ident,"P90007-00000-task-02");
  assert.equal(result.display,"[miku-bpmn] 荷札の色を赤・青・緑から選んでください。");
  await assert.rejects(respond("azure"),/missing or invalid output color/);
  await respond("青");
  assert.equal(result.results["P90007-00000-task-02"].color,"blue");
  await respond("F2-19/blue");
  assert.equal(result.next.ident,"P90007-00000-task-04");
  assert.ok(result.question.text.includes("F2-19/blue"));
  await respond("approve");
  await respond("done");
  assert.equal(result.operations.length,1);
  await respond("done");
  await respond("done");
  await respond("done");
  await respond("done");
  await respond("F2-19/blue/封/受取箱");
  assert.equal(result.status,"complete");
  assert.equal(result.outputs.label,"F2-19/blue/封/受取箱");
});

test("managed CLI rejects stale response IDs without advancing state", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "managed-stale-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {"definition-root":"tests/markdown/basic", "run-dir":dir, inputs:JSON.stringify({order:"F2",count:9}), guidance:"step"};
  const result = await runManaged(["start","P90007"], options);
  await assert.rejects(runManaged(["respond",result.runId,"old-token"], {...options,guidance:undefined,value:"F2-19"}),/stale or invalid response ID/);
  const stateFile = join(dir,result.runId+".json");
  const before = readFileSync(stateFile,"utf8");
  await assert.rejects(
    runManaged(["respond", result.runId, result.responseId], {"run-dir":dir, outputs:'{"number":"F2-19"}'}),
    /run respond uses --value/
  );
  assert.equal(readFileSync(stateFile,"utf8"), before);
  const lock = stateFile+".lock";
  writeFileSync(lock,"simulated concurrent writer");
  await assert.rejects(runManaged(["respond",result.runId,result.responseId], {...options,guidance:undefined,value:"F2-19"}),/EEXIST/);
  assert.equal(readFileSync(stateFile,"utf8"),before);
  unlinkSync(lock);
  const current = await runManaged(["next",result.runId], {...options,guidance:undefined});
  assert.equal(current.revision,result.revision);
  assert.equal(current.next.ident,result.next.ident);
});

test("managed CLI accepts a concurrent response only once", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "managed-concurrent-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {"definition-root":"tests/markdown/basic", "run-dir":dir, inputs:JSON.stringify({order:"F2",count:9}), guidance:"step"};
  const start = await runManaged(["start","P90007"], options);
  const send = () => runManaged(["respond",start.runId,start.responseId], {...options,guidance:undefined,value:"F2-19"});
  const outcomes = await Promise.allSettled([send(),send()]);
  assert.equal(outcomes.filter(item => item.status === "fulfilled").length,1);
  const current = await runManaged(["next",start.runId], {"run-dir":dir});
  assert.equal(current.next.ident,"P90007-00000-task-02");
  assert.equal(current.results[current.next.key],undefined);
});

test("managed CLI refuses a definition replacement after start without changing state", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "managed-definition-change-"));
  const root = join(dir,"definitions");
  cpSync(join(process.cwd(),"tests/markdown/basic"),root,{recursive:true});
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {"definition-root":root, "run-dir":dir, inputs:JSON.stringify({order:"F2",count:9}), guidance:"batch"};
  const start = await runManaged(["start","P90006"], options);
  const child = join(root,"P90001-00001.md");
  const original = readFileSync(child,"utf8");
  const changed = original.replace("入力された個数を2倍して返します。これは AI が行う計算です。利用者に計算を依頼しません。","入力された個数を3倍して返します。これは AI が行う計算です。利用者に計算を依頼しません。");
  assert.notEqual(changed,original);
  writeFileSync(child,changed);
  await assert.rejects(runManaged(["next",start.runId], {"run-dir":dir}),/definition or state version changed/);
  const record = JSON.parse(readFileSync(join(dir,start.runId+".json"),"utf8"));
  assert.equal(record.events.length,0);
});

test("failed state replacement preserves the response ID and permits one retry", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const { default: fs } = await import("node:fs/promises");
  const { syncBuiltinESMExports } = await import("node:module");
  const dir = mkdtempSync(join(tmpdir(), "managed-replace-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {"run-dir":dir};
  const start = await runManaged(["start","P90007"], {
    ...options, "definition-root":"tests/markdown/basic", inputs:'{"order":"F2","count":9}'
  });
  const file = join(dir,start.runId+".json");
  const before = readFileSync(file);
  const respond = () => runManaged(["respond",start.runId,start.responseId], {...options,value:"F2-19"});
  const rename = t.mock.method(fs,"rename",async () => {
    throw Object.assign(new Error("simulated state replacement failure"), {code:"EIO"});
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(respond(),{code:"EIO"});
    assert.equal(rename.mock.callCount(),1);
  } finally {
    rename.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(readFileSync(file),before);
  assert.deepEqual(await fs.readdir(dir),[start.runId+".json"]);
  const resumed = await runManaged(["next",start.runId],options);
  assert.equal(resumed.responseId,start.responseId);
  const advanced = await respond();
  assert.equal(advanced.next.ident,"P90007-00000-task-02");
  await assert.rejects(respond(),/stale or invalid response ID/);
});

test("failed initial state creation preserves the existing file and removes its lock", async t => {
  const { runSteps } = await import("../src/runtime.mjs");
  const { parseMarkdown } = await import("../src/markdown.mjs");
  const { readFile } = await import("node:fs/promises");
  const dir = mkdtempSync(join(tmpdir(), "managed-save-failure-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const model = parseMarkdown(await readFile("tests/markdown/basic/P90007-00000.md", "utf8"));
  const state = join(dir,"run.json");
  const original = "existing state must survive";
  writeFileSync(state,original);
  await assert.rejects(runSteps("start",model,new Map(),{state,inputs:'{"order":"K7","count":3}'}),/EEXIST/);
  assert.equal(readFileSync(state,"utf8"),original);
  assert.throws(()=>readFileSync(state+".lock"),/ENOENT/);
});

test("managed CLI ignores malformed unrelated definitions and upgrades saved runs", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(),"managed-scope-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const root = join(dir,"definitions");
  cpSync("tests/markdown/basic",root,{recursive:true});
  writeFileSync(join(root,"P90007-00000.md"),"<!-- miku-bpmn: markdown-v2 -->\ninvalid");
  const options = {"definition-root":root,"run-dir":dir,inputs:'{"order":"F2","count":9}'};
  const start = await runManaged(["start","P90006"],options);
  const file = join(dir,start.runId+".json");
  const saved = JSON.parse(readFileSync(file,"utf8"));
  assert.equal(saved.managed.files.length,6);
  assert.ok(!saved.managed.files.some(([id]) => id === "P90007-00000"));
  assert.equal((await runManaged(["next",start.runId],options)).responseId,start.responseId);
  delete saved.managed.files;
  writeFileSync(file,JSON.stringify(saved));
  await runManaged(["respond",start.runId,start.responseId],{...options,value:"18"});
  assert.equal(JSON.parse(readFileSync(file,"utf8")).managed.files.length,6);
});

test("managed CLI resolves P90006 child and grandchild definitions", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "managed-nested-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const result = await runManaged(["start","P90006"], {"definition-root":"tests/markdown/basic", "run-dir":dir, inputs:JSON.stringify({order:"F2",count:9}), guidance:"batch"});
  assert.equal(result.next.ident,"P90001-00001-task-01");
  assert.deepEqual(result.next.inputs,{count:9});
});

test("managed CLI resumes P90006 across invocations and returns the final parent output", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "managed-parent-resume-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const options = {"definition-root":"tests/markdown/basic", "run-dir":dir, inputs:JSON.stringify({order:"F2",count:9}), guidance:"batch"};
  let result = await runManaged(["start","P90006"], options);
  const runId = result.runId;
  const respond = async value => {
    result = await runManaged(["respond",runId,result.responseId], {...options,guidance:undefined,value});
  };

  await respond("18");
  assert.equal(result.next.ident,"P90001-00000-task-02");
  await respond("F2-19");
  assert.equal(result.next.ident,"P90004-00000-task-01");
  await respond("F2-19");
  assert.equal(result.next.ident,"P90004-00000-task-02");
  assert.equal(result.display,"[miku-bpmn] 荷札番号 F2-19 を使います。\n荷札の色を赤・青・緑から選んでください。");
  await respond("青");
  assert.equal(result.next.ident,"P90004-00000-task-03");
  assert.equal(result.action,"compute");
  assert.equal(result.waitForHuman,false);
  assert.equal(result.display,null);
  assert.equal(result.results[result.next.key.replace("task-03","task-02")].color,"blue");
  await respond("F2-19/blue");
  assert.equal(result.next.ident,"P90004-00000-task-04");
  assert.match(result.question.text,/F2-19\/blue/);
  assert.equal(result.display,"[miku-bpmn] 印字案は F2-19/blue です。\nこの内容で確定してよいですか？");
  await respond("approve");
  assert.equal(result.next.ident,"P90004-00000-task-05");
  await respond("F2-19/blue");
  assert.equal(result.next.ident,"P90005-00000-task-01");
  await respond('{"done":3}');
  assert.equal(result.next.ident,"P90005-00000-task-04");
  const rejectedResponse = result.responseId;
  await assert.rejects(respond("F2-19/blue/extra"), error =>
    error.code === "output_validation" && error.retryable && /must match inputs.label/.test(error.message));
  result = await runManaged(["next",runId], {"run-dir":dir});
  assert.equal(result.responseId,rejectedResponse);
  await respond("F2-19/blue");
  assert.equal(result.next.ident,"P90002-00000-task-01");

  // A new CLI call reloads the run and must resume at the saved next step.
  result = await runManaged(["next",runId], {"run-dir":dir});
  assert.equal(result.next.ident,"P90002-00000-task-01");
  await respond("F2-19/blue/封");
  assert.equal(result.next.ident,"P90006-00000-task-05");
  await respond("F2-19/blue/封/受取箱");
  assert.equal(result.status,"complete");
  assert.deepEqual(result.outputs,{label:"F2-19/blue/封/受取箱"});
});

test("P90004 validates process inputs and displays the correct label origin", async t => {
  const { runManaged } = await import("../src/run.mjs");
  const dir = mkdtempSync(join(tmpdir(), "p90004-inputs-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const start = inputs => runManaged(["start", "P90004"], {
    "definition-root":"tests/markdown/basic", "run-dir":dir, inputs:JSON.stringify(inputs)
  });
  await assert.rejects(start({order:"F2", count:0}), /invalid process inputs/);
  await assert.rejects(start({order:"F2"}), /invalid process inputs/);
  await assert.rejects(start({label:""}), /invalid process inputs/);
  for (const [inputs, wording] of [[{label:"F2-19"}, "を使います。"], [{order:"F2",count:9}, "を作成しました。"]]) {
    const run = await start(inputs);
    const respond = (step, value) => runManaged(["respond",run.runId,step.responseId], {"run-dir":dir,value});
    const color = await respond(run, "F2-19");
    assert.equal(color.display, `[miku-bpmn] 荷札番号 F2-19 ${wording}\n荷札の色を赤・青・緑から選んでください。`);
    for (const invalid of ["purple", "黄色", "つづけて"]) {
      await assert.rejects(respond(color, invalid), /invalid output color/);
      const pending = await runManaged(["next",run.runId], {"run-dir":dir});
      assert.equal(pending.responseId, color.responseId);
      assert.equal(pending.display, color.display);
    }
    const draft = await respond(color, "blue");
    assert.equal(draft.action, "compute");
  }
});


test("interrupted state replacement resumes from the committed state", {skip: process.platform === "win32", timeout: 15000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "bpmn-interrupted-save-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const hook = join(dir, "pause.cjs");
  writeFileSync(hook, `const fs = require("node:fs");
const { syncBuiltinESMExports } = require("node:module");
const original = fs.promises.rename;
fs.promises.rename = async function(...args) {
  if (process.env.BPMN_TEST_PAUSE === "before") { process.send("paused"); await new Promise(() => {}); }
  const result = await original.apply(this, args);
  if (process.env.BPMN_TEST_PAUSE === "after") { process.send("paused"); await new Promise(() => {}); }
  return result;
};
syncBuiltinESMExports();`);
  for (const stage of ["before", "after"]) {
    const state = join(dir, stage + ".json");
    const args = (command, extra = []) => ["src/cli.mjs", command, "tests/markdown/effect.md", "--steps", "--state", state, ...extra];
    const run = (command, extra = []) => JSON.parse(execFileSync(process.execPath, args(command, extra), {encoding:"utf8", stdio:"pipe"}));
    const started = run("start");
    const before = readFileSync(state, "utf8");
    const child = spawn(process.execPath, ["--require", hook, ...args("begin", ["--step", "write", "--revision", started.revision])], {
      env:{...process.env, BPMN_TEST_PAUSE:stage}, stdio:["ignore", "ignore", "pipe", "ipc"]
    });
    t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr += chunk; });
    await new Promise((resolve, reject) => {
      child.once("message", resolve);
      child.once("error", reject);
      child.once("exit", (code, signal) => reject(new Error(`child exited before pause: ${code ?? signal}: ${stderr}`)));
    });
    const exited = new Promise(resolve => child.once("exit", resolve));
    child.kill("SIGKILL");
    await exited;
    const saved = readFileSync(state, "utf8");
    const events = JSON.parse(saved).events;
    assert.throws(() => run("resume"), /EEXIST.*do not remove the lock/);
    if (stage === "before") {
      assert.equal(saved, before);
      assert.equal(events.length, 0);
    } else {
      assert.equal(events.filter(event => event.action === "begin").length, 1);
    }
    // The test owns the state and knows the only holder was terminated.
    unlinkSync(state + ".lock");
    const resumed = run("resume");
    if (stage === "before") assert.equal(resumed.effect, null);
    else {
      assert.equal(resumed.status, "reconcile");
      assert.equal(resumed.effect.id, events[0].id);
      assert.throws(() => run("begin", ["--step", "write", "--revision", resumed.revision]), /effect already pending/);
      const receipt = join(dir, "mock-receipt");
      writeFileSync(receipt, resumed.effect.id, {flag:"wx"});
      const reconciled = run("reconcile", ["--step", "write", "--revision", resumed.revision,
        "--effect", resumed.effect.id, "--outcome", "applied", "--evidence", readFileSync(receipt, "utf8")]);
      const finished = run("complete", ["--step", "write", "--revision", reconciled.revision,
        "--effect", resumed.effect.id, "--outputs", JSON.stringify({receipt})]);
      assert.equal(finished.status, "complete");
      assert.equal(readFileSync(receipt, "utf8"), resumed.effect.id);
      assert.equal(JSON.parse(readFileSync(state, "utf8")).events.filter(event => event.action === "begin").length, 1);
    }
  }
});
