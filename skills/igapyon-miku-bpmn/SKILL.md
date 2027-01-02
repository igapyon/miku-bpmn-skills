---
name: igapyon-miku-bpmn
description: Integrate BPMN into existing Agent Skill operations (既存機能のBPMN化), discover reusable processes from miku-daybook activities and related tasks, define them with BPMN, run saved processes, and assemble parent processes. Use when the user asks to discover, define, assemble, run, or refine a miku-bpmn process, or explicitly invokes this skill.
---

# miku-bpmn

## Startup

On a standalone invocation (the skill name alone, with or without `$`), reply immediately in the user's language. In one or two sentences, acknowledge activation and say that the skill can discover reusable processes from work records, define them with BPMN, assemble parent processes, integrate BPMN into existing skills, and run saved processes. Then wait for a concrete request. Use only this summary for the reply, without calling tools, reading references or examples, loading daybook context, or inferring a Process from earlier conversation.

When the user requests an operation, follow the relevant section below and read only the material it needs.

## BPMN and daybook

Use BPMN as the reference for process terminology and structure. A reusable Process defines a unit of work. A larger Process can invoke reusable processes through Call Activities. An embedded Sub-Process contains local steps within the same definition. A User Task represents an operation or decision assigned to a person.

Use `igapyon-miku-daybook` for process discovery and for activity recording requested by the user. Activities provide work history, and related tasks provide job context. Saved Process runs can proceed without daybook.

## List bundled examples

Run `node scripts/list-examples.mjs` from this skill directory to read the example catalog. Each result includes the Process name, summary, and scope, plus the source case's topic and summary in `process_mining_metadata`. Use `process_mining_path` to link to the source case and read the selected material when explaining how the Process was discovered or defined.

## Record work for later process discovery

When the user plans to use upcoming work for process discovery, enable Detailed Activity Mode through `igapyon-miku-daybook` before the work begins. For each meaningful group of actions, record the inputs used, actions taken, decisions and their reasons, results, and artifacts passed to the next step in an activity.

## Integrate an existing skill operation

For requests such as 「既存の保存処理を BPMN 化して」, follow [existing skill integration](references/skill-integration.md). Start from the target skill's current entry point, instructions and implementation. An explicit request to apply the integration includes wiring the selected operation into its existing entry point. For a feasibility question, present the proposed boundary and compatibility checks.

If a Process updates the CLI that runs it, follow [runtime update and resumption](references/skill-integration.md#update-the-runtime-from-a-process) before starting the run.

## Discover and define a process

1. Follow the [process discovery guidance](references/process-mining.md). Read the miku-daybook activities selected by the user and any related tasks. Use activities to identify the work actually done, its order, decision points, and results. Distinguish work observed in an activity from proposals recorded there. Use task records for the job's purpose, completion conditions, and reported progress or remaining work. Identify plans and status from task records as such, and label any inferences made during discovery.
2. Present a reusable process candidate in the conversation with its purpose, required inputs, tasks, decision criteria, outputs, and completion conditions. Link to the supporting activities and any related tasks used, and identify the evidence for any inferred step. If several activities describe the same work, show shared steps and meaningful differences.
3. Save a definition when the user asks to save it or adopts the candidate as a definition. When the project and daybook roots are separate, omit links and paths to daybook records from the saved definition and other project-facing text. Record the link to the saved definition in the daybook activity using the daybook workflow. Preserve existing task IDs when editing. For a new definition, default to the split-v1 format used in the bundled examples unless the user specifies another format. Read the [split-v1 format reference](references/process-file-format.md) before writing or editing one, and run `node scripts/miku-bpmn.mjs split-check DIR` on the result. Keep the BPMN and Markdown files next to each other with the same base name, refer to the BPMN element IDs from the Markdown, and generate the Mermaid diagram from the BPMN. Use the BPMN model for ordering and branching and the instructions for task behavior. Ask for clarification if they conflict.

## Assemble and present a parent Process

1. Read the process definitions selected by the user. Ask if a definition cannot be identified or the intended order is unclear.
2. Give the parent Process a name that describes the current job. Create one Call Activity per invocation, referencing the selected Process definition. Connect the Call Activities with Sequence Flows in the user's order, from start to end. Identify each required input's source, such as a job input or an earlier Process output, and identify the outputs the parent Process returns.
3. Present the parent Process before execution. Show its purpose, the ordered Call Activities and their referenced definitions, the input and output mappings, and any unresolved inputs. A readable Markdown outline is sufficient for the preview. A request to assemble or revise the parent Process ends with the preview.

## Run a Process

For a split-v1 definition, use the adjacent BPMN and Markdown files. The runtime follows BPMN sequence flows and evaluates gateway conditions using step results. It finds each step’s instructions and response contract in Markdown by BPMN element ID.
Use Call Activities for child processes. The split-run CLI supports exclusive gateways but does not execute embedded Sub-Processes or parallel gateways. Report unsupported elements with their IDs. Never silently serialize parallel branches. Start with
`node scripts/miku-bpmn.mjs split-run start PROCESS_ID --run-dir DIR --work-dir DIR`.
Use a .bpmn path for custom files. When a custom BPMN import refers to a sibling
directory, pass --definition-root with the shared definition directory at start. Use the same run directory with `split-run next RUN_ID` and
`split-run respond RUN_ID RESPONSE_ID --value VALUE`. Repeat `--run-dir DIR` on both commands. Use the current instruction, source, inputs, and output schema returned by `next`.

The CLI saves state and exits when it returns a waiting step. Keep the `runId` and run directory across sessions, and read the current step with `split-run next` before using its `next.responseId`.

On handoff, use `calls` to recover the chain of parent steps and check the
Markdown source when more context is needed. Use next --handoff FILE to save
a handoff snapshot when passing the run through a temporary file. Open it with
split-run resume FILE and use the current response ID returned by the command. If `handoff.stale` is true, check the current waiting step. When it is the same
User Task, compare the saved and current `next.inputs` using `handoff.changedInputs`
when available. Label the previous and current proposals, explain any change in the reason,
and ask for a fresh answer to the current proposal even if the inputs are identical.
Follow the [resumption guide](references/process-execution.md#resume-from-the-result)
to distinguish a repeated read from a new decision.
Collect a person's actual answer at a User Task. For structured
answers, follow the step output contract and use --partial for confirmed fields
when the person has answered only part of the question. Set --stop-after at start when the requested scope ends at a specific step.
Use the full process ID and step ID joined by # for a step inside a child Process. Execute Service Tasks
with `--allow-handlers` only for trusted local code. If the run reports
`reconcile_required`, use `split-run reconcile RUN_ID RESPONSE_ID --allow-handlers`
to check the recorded operation before another attempt. If the run reports
`route_failed`, follow [recovery from a result with no route](references/process-execution.md#recover-from-a-result-with-no-route). Use `locate FILE --id ID`
to find corresponding source anchors and `mermaid FILE.bpmn --check` to check the figure.
The P90013 split example uses a disposable working directory and a mock version.json.


For a saved definition marked markdown-v2, use the [Markdown CLI guide](references/markdown-format.md) and drive supported sequential steps with the bundled CLI. Use the returned step and actual evidence to decide what to execute, ask or report. Keep internal JSON out of user messages.

Run a release Process such as [P00002 — miku-soft の GitHub Release](examples/bpmn/P00002/P00002-00000.md) when the user names it or asks for a release. A request only to commit and push, such as 「miku-bpmn コミットして push して」, does not authorize a version change, PR or release. Commit and push within that scope, or ask when the user may want the release Process.

When the user invokes miku-bpmn to perform a job and the requested Process is unclear, use the [candidate selection guide](references/process-execution.md#select-a-matching-process) and proceed with a clearly matching Process within the authorized scope. Ask only when the choice or scope needs a decision.

When a Process needs temporary files, use the target project root and follow [Temporary work files](references/process-execution.md#temporary-work-files) before writing.

1. When the user identifies a saved Process to run, load that definition directly. Reuse a parent already presented for the same selection and order. For a new composition, assemble and present the parent as described above. Identify the target, available inputs, and [execution scope](references/process-execution.md#apply-the-requested-scope) from the request and the definition. Resolve missing inputs before the task or call that needs them.
2. Follow the definition's Sequence Flows. At an exclusive gateway, use the documented conditions and available evidence. If the route is unclear, follow any applicable hold path or report what is needed to resolve the decision. At a Call Activity, load the referenced Process and pass the mapped inputs. Check its completion conditions, pass its outputs to the calling Process, and resume at the next Sequence Flow. Preserve the caller, scope, inputs and guidance preference across pauses. A child end event is not the end of the requested run. For markdown-v2 embedded steps, apply the [embedded Sub-Process rules](references/process-execution.md#embedded-sub-processes).
3. Carry out each task within the requested scope using the written instructions and available tools. For managed CLI runs, `next.kind: task` is work assigned to the agent: use its inputs and body, complete it, and do not ask the person to perform or calculate it. `next.kind: user` is a human operation or decision: show the relevant instruction and wait for the person's report. Check each task's completion condition before advancing. Follow the applicable workflow and approval requirements when a task invokes another Agent Skill. If a task cannot finish or an element cannot be interpreted, identify the affected task or element and what is needed to proceed.
4. At a User Task, follow the [execution guide](references/process-execution.md) to present the operations, check completion reports, and resume from the first incomplete operation.
5. Use the [result reporting guidance](references/process-execution.md#report-the-result) to report the tasks actually completed, any remaining decision, and the resulting artifacts. Preserve the difference between what was intended and what actually happened. Use the [checkpoint guidance](references/process-execution.md#record-checkpoints) to save an activity only when the user requests recording for the run.

## Review a run and refine the definition

When the user asks to validate or improve a saved Process through use, follow [Validate and refine through use](references/process-mining.md#validate-and-refine-through-use). Compare the observed outcome with the definition, and use the findings to decide whether to update the definition or report which path was verified.
