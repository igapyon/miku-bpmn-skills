# Process execution

Use this guide to run a Process and guide and resume work assigned to a person. Read the task instructions and use the modeled order, handoffs, and completion conditions.

## Select a matching Process

When an execution request leaves the Process unclear, use `node scripts/list-examples.mjs` from the skill directory. Compare the requested outcome, target, and limits with each Process's name, summary, and scope. Read the relevant definitions to check the fit before presenting candidates.

- If one Process clearly matches the requested outcome, target and scope, run it within that scope. Ask about consequential additional steps that are not authorized, such as a version bump or Draft PR creation.
- If more than one Process is a plausible fit and the request does not distinguish them, present the viable candidates with the same details. Explain the difference that matters for this job and ask which one to run.
- If no Process fits, ask for the missing outcome or target that would help identify a match. If the request is clear and the catalog has no match, say so.

When a choice or additional authorization is needed, wait for the decision before the dependent operation. Follow separate approvals and User Tasks in the Process.

## Apply the requested scope

- Use the Process definition's default execution scope when the user asks to run it. Apply any limits the user gives, and pass that scope to called Processes.
- Before starting a managed run, compare the known inputs with the selected Process input contract. Preserve values already supplied and ask only for the missing or invalid values needed to proceed. Once the person supplies them, start with the combined inputs. If start rejects inputs, retain the supplied values and inspect the definition before asking for a correction; do not infer an unprovided value.
- Continue through tasks assigned to the agent as their inputs and completion conditions are met. Perform those tasks from the available inputs and instructions; do not turn an agent task into a question asking the person to do the agent's work. Pause only when a User Task requires human input or an invoked workflow requires specific approval. Consecutive human operations may be guided together under the rules below. When an input or a result needed to continue is missing, identify the affected task and what it needs.

## Temporary work files

Store temporary files such as verification downloads, previews, and working copies under `workplace/YYYYMMDD/miku-bpmn/` in the target project root. Use the Process start date in Asia/Tokyo. Put temporary scripts in `workplace/YYYYMMDD/miku-bpmn/scripts/`. Use a unique filename or a run directory such as `workplace/YYYYMMDD/miku-bpmn/<process-id>/<run-id>/` when runs may overlap. Reuse the original run directory for retries and recovery, even on a later date.

In a Git repository, confirm that the intended path is ignored before writing, for example with `git check-ignore -v -- <path>` from the project root. If you cannot confirm that Git ignores it, use a temporary directory outside the repository. Follow any destination specified by the user or required by the called workflow or CLI.

Keep files needed for resumption or recovery until the work is complete. Save deliverables at their designated destinations.

Before starting a run that invokes another tool, check where that tool writes
its logs, staging files, and results. A writable BPMN run directory alone does
not ensure the tool can write to the project. Check these locations in the
actual executor's environment, including when an authorized sub-agent runs
the Process. If a run has already ended at a failure, resolve the cause and
reconcile any effects before starting a fresh run.

## Execution formats and routing

The [markdown-v2 step profile](markdown-format.md) supports embedded steps. In split-v1, use Call Activities for child processes. The split-run CLI rejects embedded Sub-Processes and parallel gateways. An XML parser or diagram may still recognize these elements.

For split-v1, follow the route selected by the CLI. If conditions overlap, a required value is missing or invalid, or no condition matches and there is no default, report the problem. Do not select a branch by its visual position.

## Embedded Sub-Processes

For markdown-v2 embedded steps, enter an embedded Sub-Process at its own start event and follow its local Sequence Flows. Keep a frame for each invocation containing the parent task ID, invocation number, mapped inputs, current child position, and expected outputs. A pause retains that frame and the pending question. On completion, check the child completion conditions, map the returned values, mark that invocation complete, and resume the parent at its outgoing Sequence Flow. A completed invocation is reused only for the same inputs and evidence. Keep the guidance preference across the boundary. Apply the same rules to Call Activities; do not pause merely because a child returned.

## Guide human operations

- For a User Task, tell the person what to do or decide, give the relevant context or evidence, and say what result to report. Use their requested level of detail. When their preference is unknown, start with the next operation and mention that the remaining operations can be shown together.
- When the person prefers incremental guidance, give one operation and wait for the result before guiding the next. A single User Task can include several operations, each of which can be guided in turn.
- Present the remaining operations in order when the person wants them together and the same assignee has what they need to proceed without intervening agent work. End the group at any point that requires an agent check, input, or decision before the person can continue. Ask for one report when the group is complete, or the last completed operation and the reason if work stops.
- Apply a change of guidance mode from the first incomplete operation. Both modes use the same User Tasks, task order, and completion conditions.

For a GitHub User Task, name the action the person is waiting to take and
link to the specific PR. For example, say “Waiting for you to click Ready for
review on PR #501.” Request the result of that action. Give tag creation its
own task when its target commit only becomes known after the merge. Show the
verified tag name and exact target commit together.

## Resume from the result

- Pause work that depends on unfinished human operations. A person may complete several operations before replying, even when the guidance started one at a time. Identify which operations the report covers and check the completion conditions using the evidence available. Ask about an unresolved operation only if its outcome is needed to continue.
- Keep the active caller chain, completed task outputs, current execution scope and guidance preference available across pauses. Keep track of what the person reported and what the agent independently verified. When pausing, report the outputs needed to resume and the next incomplete operation. Check the resulting state when a later task depends on it. A result check can establish that a handoff is ready while leaving the exact UI actions unknown.
- When the Process definition permits a report from the person responsible for an operation as evidence of completion, accept an explicit report that identifies the relevant operation and outcome. Carry forward the source of that confirmation and the results of any independent checks still required by the definition. Ask only for evidence that is still needed.
- Continue from the first incomplete operation or task. If an operation ran separately, match its verified result to the current Process inputs before using it. Proceed with the next agent task in scope when its required conditions are met.
- If a response is rejected as stale, read the current state with `next`. Check the run, parent calls, step, and response ID before submitting a reply. A repeated read of the same pending response ID needs no new prompt. Retry an unrecorded reply only when you can match it to that pending request. If the reply was recorded, continue from the current step.
- A new response ID at the same User Task can mean the person requested reconsideration. When resuming a stale handoff, compare the saved and current inputs. Use `handoff.changedInputs` as a hint. Identify the current value, label the earlier proposal and the new proposal, and explain any change in the reason. Present the choices for the current proposal and wait for a fresh answer. If the proposal and reason are identical, say that the same proposal has returned for a new decision. A reply to the earlier request cannot authorize the new one.
- If a handoff points to a different step or the run has ended, use the current status and instructions to decide what to present. Avoid repeating a prompt already shown for the current response ID.
- If a human input is rejected, preserve the actual reply and inspect the same pending step and its declared choices. Normalize a reply only when its meaning uniquely matches a choice (for example, `Blue` to the declared code `blue`); then submit it once using the current response ID. If no choice matches, explain the available choices and ask the person to select again without suggesting a particular choice. A request to continue is not a choice or a report that an operation is complete.

When handing a waiting run to another executor, pass the CLI path, run
directory, run ID, current task, and reference to the verified result that
supports the next action. Include the observed response ID and re-read the
current task with `split-run next` before responding. An executor finishing
its turn can leave a Process waiting for the person's report. Record the
Process as complete after its own end event.

### Recover after an interrupted state update

If a CLI process stops or its response is lost, do not assume the update failed or repeat it immediately. Use the same run directory and inspect the saved state with `next` or `resume` before deciding what to do. An update may have been saved even when no response was received. If the state reports an external effect awaiting reconciliation, inspect the operation target before any retry.

If a lock blocks that read, stop and establish that every process using this state has stopped and that no new process can start during recovery. If that cannot be established, leave the lock and state untouched and report the blocker. Follow the local recovery procedure only after exclusive access is established; a PID or elapsed time alone does not establish that it is safe to remove a lock. After recovery, read the canonical state again. Temporary state files may be incomplete or may not represent the committed state; do not promote them as the saved state based on their presence alone.

### Recover from rejected split-run responses

When `split-run respond` rejects a value, the run stays at the same step with the same response ID. The error message names the fields that failed. With `--json` the error contains `code: "split_invalid_response"`, the run ID, step and revision, but not the reason; omit `--json` when you need it.

- For an agent task, read the step with `next`, then correct the value using only the instruction, current inputs and available evidence. The CLI does not count or limit rejections, so stop after two corrected submissions and report the unresolved condition.
- For a User Task, follow the rules for rejected human input above.
- If an `equals_inputs` check fails, compare the actual target with the expected input and report the difference. Never copy the expected value into the output to pass the check.
- For a Service Task that may have started, follow `reconcile_required` instead of resubmitting.

### Recover from a result with no route

`split_route_failed` means the result was accepted and saved, but no route can follow it. Read the step with `next`: status `route_failed` returns the saved result in `next.outputs` and the cause in `next.reason`. Do not repeat the work that produced the result.

- For an agent task or User Task, correct the result with the same response ID only when the instruction and evidence support it. A User Task correction needs the person's answer.
- A Service Task is not run again. Report the saved result and the cause, then fix the definition or handler and start a new run after checking any effect already applied.
- Do not continue such a run with miku-bpmn 0.8.6 or earlier, which can run the Service Task again.

When `start` itself returns this code, no run was created.

### Recover from rejected markdown-v2 outputs

These rules apply to the managed `run` commands for markdown-v2 definitions.

- Include `--json` when submitting an AI output with managed CLI so a rejection includes `code: "output_validation"`, the step ID, retryability and reason. Then read the current run with `next` before preparing another response. Confirm that the reported step is still current and use the state’s current inputs, expected output types, task body and saved `lastValidationError`. A rejected response is not saved; reuse the current response ID if the same step is pending.
- When `retryable` is `true`, the task has no declared external effect or independent verification. Correct the output using only the task instructions, current inputs and available evidence. The CLI persists the rejection count for the response ID and allows at most two corrected submissions across run resumptions. After each accepted response, follow the returned state before deciding the next action.
- When the correction is not supported by available evidence, stop and report the unresolved condition instead of guessing. When the saved count reaches three rejected outputs, stop automatic retries and ask the person to review the unresolved result. Submit a correction after that limit only when the person supplies or approves the exact value, using `--human-review`; normal output validation still applies, and the accepted event records that it was human reviewed. This flag is an operator attestation: the local CLI cannot authenticate who supplied the value. When `retryable` is `false`, do not automatically repeat the task; reconcile any possible external effect first, or ask the person to correct a human response when the same User Task remains pending.

## Report the result

Start every miku-bpmn user-facing message, including errors, questions, waiting and completion, with `[miku-bpmn]` once. Keep the target and main outcome immediately visible. For a human operation, state the relevant result followed by the next operation. Use an ordered list when guiding several operations together. At completion, state the actual outcome. At a pause, state the reason and the information or action needed to continue. Use concise plain text; omit routine headings, bold, emoji, Process IDs and internal call/return narration. Provide identifiers and details when requested or needed to resolve a problem.

Use any task-specific display template with actual values, preserving required information and order. For a split-v1 User Task, use `next.instruction`, `next.inputs`, `next.outputSchema`, and `next.enums`: fill input placeholders from `next.inputs`, present labels from `next.enums` as human choices, and ask for each required output field in plain language. Small wording variations are acceptable. Preserve the distinction between new work and reuse of an existing result.

```text
[miku-bpmn] 荷札番号 K7-7 を作成しました。
荷札の色を選んでください。
```

- Use process completion wording when the requested Process meets the completion conditions for the route it took. If the run only verified already-completed work, use wording such as 「状態確認完了」 and state in the opening what was complete before this run and what the run verified. If the run also performed operations, state which outcomes already existed and which operations were performed during the run. Attribute timing only where the evidence establishes it.
- If a completed check found no updates, state that outcome.
- For a limited scope, say which part is complete and name the next step outside the requested scope if relevant.
- For waiting, a blocked task, or an inconclusive result, state the reason and what is needed to continue, if known. When a called Process finishes, update the caller with its outputs and continue within the requested scope. Report to the person at the next human operation, genuine blocker, or requested completion boundary.
- Preserve the distinction between a person's report and an independently verified result.

## Record checkpoints

Daybook activity recording is optional for saved Process runs, including called Processes. Save an activity only when the user requests recording, and within the scope they requested. Use the conversation, verified results, and available runner receipts for ordinary handoffs and resumption.

When recording is requested, use the miku-daybook activity workflow at relevant handoffs, pauses, and completion within that scope. Include the Process and Task IDs, execution scope, completed operations and outputs, current guidance mode, and the next operation or decision needed. In Detailed Activity Mode, also record each meaningful group of actions. For Agent Skill calls, include the full skill name, workflow, inputs, outcome, and any run or operation ID returned.

## Task results and presentation

Keep caller-facing results separate from user-facing summaries. Define named outputs, their types, completion conditions and evidence in the task or subprocess. A completed inspection may return a negative or inconclusive decision; branch on that value, not on the fact that the inspection ended. Distinguish zero from unknown. Tie evidence to the exact artifact identity, and recheck before dependent effects when it may have changed. Capture command output as evidence, summarize verified results using the task template, and expose diagnostic details when needed.

For an explicit cross-conversation resume, save a checkpoint in the run directory containing the definition identity and digest, requested endpoint, target identity, invocation frames and completed results, evidence sources, approvals bound to their subjects, pending question and guidance mode. On reload verify the definition and target identities; revalidate affected evidence and reconcile uncertain effects before repeating them. A human report is evidence of a reported event and is not an authorization for another operation.
