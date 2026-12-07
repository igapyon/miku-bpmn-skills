# Process execution

Use this guide to run a Process and guide and resume work assigned to a person. Read the task instructions and use the modeled order, handoffs, and completion conditions.

## Select a matching Process

When an execution request leaves the Process unclear, use `node scripts/list-examples.mjs` from the skill directory. Compare the requested outcome, target, and limits with each Process's name, summary, and scope. Read the relevant definitions to check the fit before presenting candidates.

- If one Process is clearly the closest fit, present it and ask whether to run it. Show its ID and name, why it fits, the target and proposed execution scope, and any consequential steps beyond what the user mentioned, such as a version bump or Draft PR creation.
- If more than one Process is a plausible fit and the request does not distinguish them, present the viable candidates with the same details. Explain the difference that matters for this job and ask which one to run.
- If no Process fits, ask for the missing outcome or target that would help identify a match. If the request is clear and the catalog has no match, say so.

Wait for the user's confirmation or choice before running a proposed Process. Use the scope they agreed to and follow any separate approval or User Task in that Process.

## Apply the requested scope

- Use the Process definition's default execution scope when the user asks to run it. Apply any limits the user gives, and pass that scope to called Processes.
- Continue through tasks assigned to the agent as their inputs and completion conditions are met. Pause at a User Task or when an invoked workflow requires specific approval. When an input or a result needed to continue is missing, identify the affected task and what it needs.

## Temporary work files

Store temporary files such as verification downloads, previews, and working copies under `workplace/YYYYMMDD/miku-bpmn/` in the target project root. Use the Process start date in Asia/Tokyo. Put temporary scripts in `workplace/YYYYMMDD/miku-bpmn/scripts/`. Use a unique filename or a run directory such as `workplace/YYYYMMDD/miku-bpmn/<process-id>/<run-id>/` when runs may overlap. Reuse the original run directory for retries and recovery, even on a later date.

In a Git repository, confirm that the intended path is ignored before writing, for example with `git check-ignore -v -- <path>` from the project root. If you cannot confirm that Git ignores it, use a temporary directory outside the repository. Follow any destination specified by the user or required by the called workflow or CLI.

Keep files needed for resumption or recovery until the work is complete. Save deliverables at their designated destinations.

## Guide human operations

- For a User Task, tell the person what to do or decide, give the relevant context or evidence, and say what result to report. Use their requested level of detail. When their preference is unknown, start with the next operation and mention that the remaining operations can be shown together.
- When the person prefers incremental guidance, give one operation and wait for the result before guiding the next. A single User Task can include several operations, each of which can be guided in turn.
- Present the remaining operations in order when the person wants them together and the same assignee has what they need to proceed without intervening agent work. End the group at any point that requires an agent check, input, or decision before the person can continue. Ask for one report when the group is complete, or the last completed operation and the reason if work stops.
- Apply a change of guidance mode from the first incomplete operation. Both modes use the same User Tasks, task order, and completion conditions.

## Resume from the result

- Pause work that depends on unfinished human operations. A person may complete several operations before replying, even when the guidance started one at a time. Identify which operations the report covers and check the completion conditions using the evidence available. Ask about an unresolved operation only if its outcome is needed to continue.
- Keep track of what the person reported and what the agent independently verified. When pausing, report the outputs needed to resume and the next incomplete operation. Check the resulting state when a later task depends on it. A result check can establish that a handoff is ready while leaving the exact UI actions unknown.
- When the Process definition permits a report from the person responsible for an operation as evidence of completion, accept an explicit report that identifies the relevant operation and outcome. Carry forward the source of that confirmation and the results of any independent checks still required by the definition. Ask only for evidence that is still needed.
- Continue from the first incomplete operation or task. If an operation ran separately, match its verified result to the current Process inputs before using it. Proceed with the next agent task in scope when its required conditions are met.

## Report the result

Open with miku-bpmn, the execution status, and the requested Process ID and name. State the target and the main outcome immediately after that line. Put supporting details such as links, commit SHAs, and artifacts after the outcome.

> **miku-bpmn プロセス実行完了 — P00002（miku-soft の GitHub Release）**
>
> `miku-bpmn-skills` の Release v0.5.5 の公開と配布 ZIP の添付を確認し、次の作業ブランチを作成しました。

- Use process completion wording when the requested Process meets the completion conditions for the route it took. If the run only verified already-completed work, use wording such as 「状態確認完了」 and state in the opening what was complete before this run and what the run verified. If the run also performed operations, state which outcomes already existed and which operations were performed during the run. Attribute timing only where the evidence establishes it.
- If a completed check found no updates, state that outcome.
- For a limited scope, say which part is complete and name the next step outside the requested scope if relevant.
- For waiting, a blocked task, or an inconclusive result, state the reason and what is needed to continue, if known. When a called Process finishes, report the status of the requested parent Process separately.
- Preserve the distinction between a person's report and an independently verified result.

## Record checkpoints

Daybook activity recording is optional for saved Process runs, including called Processes. Save an activity only when the user requests recording, and within the scope they requested. Use the conversation, verified results, and available runner receipts for ordinary handoffs and resumption.

When recording is requested, use the miku-daybook activity workflow at relevant handoffs, pauses, and completion within that scope. Include the Process and Task IDs, execution scope, completed operations and outputs, current guidance mode, and the next operation or decision needed. In Detailed Activity Mode, also record each meaningful group of actions. For Agent Skill calls, include the full skill name, workflow, inputs, outcome, and any run or operation ID returned.
