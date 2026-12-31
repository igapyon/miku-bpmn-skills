import { resumeSplitHandoff, writeSplitHandoff } from "./split-handoff.mjs";
import { checkSplitDirectory, runSplit } from "./split-run.mjs";
import { splitCommand } from "./process-files.mjs";
import { acquireStateLock } from "./state-lock.mjs";
import { runManaged } from "./run.mjs";
import { inspectZip } from "./zip.mjs";
import { runSteps } from "./runtime.mjs";
import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { checkBpmnAnchors, compileBpmn, readBpmn } from "./bpmn.mjs";
import { startCalls, verifyCalls, nextCall, completeCall, waitForDecision, answerDecision } from "./invocations.mjs";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { parseMarkdown, validateModel } from "./markdown.mjs";

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { mermaid: {type:"boolean"}, process: {type:"string"}, handoff: {type:"string"}, partial: {type:"boolean"}, "stop-after": {type:"string"}, "work-dir": {type:"string"}, "allow-handlers": {type:"boolean"}, check: {type:"boolean"}, id: {type:"string"}, line: {type:"string"}, column: {type:"string"}, help: {type:"boolean", short:"h"}, bpmn: {type:"string"}, "run-dir": {type:"string"}, "definition-root": {type:"string"}, value: {type:"string"}, effect: {type:"string"}, outcome: {type:"string"}, evidence: {type:"string"}, "archive-id": { type: "string" }, guidance: { type: "string" }, endpoint: { type: "string" }, steps: { type: "boolean" }, step: { type: "string" }, inputs: { type: "string" }, reports: { type: "string" }, revision: { type: "string" }, "call-target": { type: "string", multiple: true }, "definition": { type: "string", multiple: true }, json: { type: "boolean" }, "human-review": {type:"boolean"}, state: { type: "string" }, invocation: { type: "string" }, question: { type: "string" }, answer: { type: "string" }, outputs: { type: "string" } }
  });
  const [command, file] = positionals;
  if (values.help || command === "help") {
    console.log(`miku-bpmn CLI\n\nCommands:\n  check|inspect|compile|validate <FILE>\n  split-check <DIR>\n  mermaid <FILE> [--check]\n  locate <FILE> [--id ID | --line N [--column N]]\n  zip-inspect <FILE> [--archive-id SHA256]\n  split-run start <PROCESS_ID|FILE> [--definition-root DIR] [--inputs JSON] [--run-dir DIR] [--work-dir DIR] [--stop-after STEP_ID]\n  split-run next <RUN_ID> [--run-dir DIR] [--handoff FILE]\n  split-run resume <HANDOFF_FILE>\n  split-run history <RUN_ID> [--run-dir DIR] [--mermaid [--process ID]]\n  split-run respond <RUN_ID> <RESPONSE_ID> [--value VALUE | --allow-handlers] [--partial]\n  split-run reconcile <RUN_ID> <RESPONSE_ID> --allow-handlers [--run-dir DIR]\n  run start <PROCESS> --definition-root DIR --inputs JSON [--guidance step|batch] [--run-dir DIR]\n  run next <RUN_ID> [--run-dir DIR]\n  run respond <RUN_ID> <RESPONSE_ID> --value VALUE [--run-dir DIR]\n\nRepeat --run-dir on every command when start used it. After an error, run next with the same state location before retrying.`);
    process.exit(0);
  }
  if ((values.mermaid || values.process !== undefined) &&
      (command !== "split-run" || file !== "history" || !values.mermaid)) {
    throw new Error("--mermaid and --process are for split-run history --mermaid");
  }
  if (values.handoff !== undefined && (command !== "split-run" || file !== "next")) {
    throw new Error("--handoff requires split-run next");
  }
  if (values.bpmn !== undefined && command !== "check") throw new Error("--bpmn requires check");
  if (["mermaid", "locate"].includes(command) ||
      (["check", "inspect"].includes(command) && file?.endsWith(".bpmn") && !values.bpmn)) {
    if (positionals.length !== 2) throw new Error("Expected a single definition file");
    const result = await splitCommand(command, file, values);
    if (result) console.log(JSON.stringify(result));
  } else if (command === "split-check") {
    if (positionals.length !== 2) throw new Error("Usage: split-check DIR");
    console.log(JSON.stringify(await checkSplitDirectory(file)));
  } else if (command === "split-run") {
    if (file === "resume") {
      if (positionals.length !== 3 || Object.keys(values).length) throw new Error("Usage: split-run resume HANDOFF_FILE");
      console.log(JSON.stringify(await resumeSplitHandoff(positionals[2])));
    } else {
      const result = await runSplit(positionals.slice(1), values);
      if (typeof result === "string") process.stdout.write(result);
      else console.log(JSON.stringify(values.handoff === undefined ? result
        : await writeSplitHandoff(values.handoff, result, values)));
    }
  } else if (command === "run") {
    console.log(JSON.stringify(await runManaged(positionals.slice(1), values)));
  } else {
  if (positionals.length !== 2 || !["check", "inspect", "compile", "validate", "zip-inspect", "start", "resume", "next", "report", "begin", "reconcile", "wait", "answer", "complete"].includes(command)) {
    throw new Error("usage: miku-bpmn.mjs check|inspect|compile|validate|zip-inspect <file> [--definition FILE] [--json]\nFor execution: start|next|resume|wait|answer|report|complete|begin|reconcile <file> --steps --state FILE");
  }
  if (command === "zip-inspect") {
    console.log(JSON.stringify(await inspectZip(file, values["archive-id"])));
  } else {
  const source = await readFile(file, "utf8");
  if (command === "validate") {
    const xml = source.includes("```xml\n") ? source.split("```xml\n")[1].split("```")[0] : source;
    await readBpmn(xml, values["call-target"]);
    console.log("[miku-bpmn] BPMN XML の検証に成功しました。");
  } else {
    const definitions = new Map();
    for (const filename of values.definition ?? []) {
      const child = parseMarkdown(await readFile(filename, "utf8"));
      if (definitions.has(child.ident)) throw new Error(`duplicate definition ${child.ident}`);
      definitions.set(child.ident, child);
    }
    for (const child of definitions.values()) validateModel(child, values["call-target"], definitions);
    const model = validateModel(parseMarkdown(source), values["call-target"], definitions);
    if (values.bpmn !== undefined) {
      const xml = await readFile(values.bpmn, "utf8");
      await checkBpmnAnchors(model, xml, [...(values["call-target"] ?? []), ...definitions.keys()]);
    }
    if (["start", "resume", "next", "report", "begin", "reconcile", "wait", "answer", "complete"].includes(command)) {
      if (!values.state) throw new Error("--state is required");
      if (values.steps) {
        console.log(JSON.stringify(await runSteps(command, model, definitions, values)));
      } else if (["next", "report", "begin", "reconcile"].includes(command)) {
        throw new Error("--steps required");
      } else if (command === "start") {
        const state = startCalls(model, definitions);
        await writeFile(values.state, JSON.stringify(state, null, 2), { flag: "wx", mode: 0o600 });
        console.log(JSON.stringify(nextCall(state)));
      } else {
        const lock = values.state + ".lock";
        await acquireStateLock(lock, "");
        try {
          const state = JSON.parse(await readFile(values.state, "utf8"));
          verifyCalls(state, model, definitions);
          let result;
          if (command === "wait") result = waitForDecision(state, model, definitions, values.invocation, values.question);
          if (command === "answer") answerDecision(state, model, definitions, values.invocation, values.question, values.answer);
          if (command === "complete") result = completeCall(state, model, definitions, values.invocation, JSON.parse(values.outputs));
          if (command !== "resume") {
            const temporary = values.state + "." + randomUUID();
            await writeFile(temporary, JSON.stringify(state, null, 2), { flag: "wx", mode: 0o600 });
            try { await rename(temporary, values.state); } finally { await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); }
          }
          console.log(JSON.stringify({ result: result ?? null, next: nextCall(state), calls: state.children }));
        } finally {
          await unlink(lock);
        }
      }
    } else if (command === "compile") process.stdout.write(await compileBpmn(model, values["call-target"], definitions));
    else if (command === "inspect") console.log(JSON.stringify(model, null, 2));
    else if (values.json) console.log(JSON.stringify({ valid: true, processId: model.ident }));
    else console.log(`[miku-bpmn] ${model.ident} の検証に成功しました。`);
  }
  }
  }
} catch (error) {
  if (process.argv.includes("--json") && ["output_validation", "validation_retry_limit"].includes(error.code)) {
    console.error(JSON.stringify({code:error.code, step:error.step, retryable:error.retryable, attempts:error.attempts, retryLimit:error.retryLimit, message:error.message}));
  } else {
    console.error(`[miku-bpmn] ${error.message}`);
  }
  process.exitCode = 1;
}
