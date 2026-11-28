# Process execution

Use this guide to record checkpoints during a Process run and to guide and resume work assigned to a person. Read the task instructions and use the modeled order, handoffs, and completion conditions.

## Guide human operations

- For a User Task, tell the person what to do or decide, give the relevant context or evidence, and say what result to report. Use their requested level of detail. When their preference is unknown, start with the next operation and mention that the remaining operations can be shown together.
- When the person prefers incremental guidance, give one operation and wait for the result before guiding the next. A single User Task can include several operations, each of which can be guided in turn.
- Present the remaining operations in order when the person wants them together and the same assignee has what they need to proceed without intervening agent work. End the group at any point that requires an agent check, input, or decision before the person can continue. Ask for one report when the group is complete, or the last completed operation and the reason if work stops.
- Apply a change of guidance mode from the first incomplete operation. Both modes use the same User Tasks, task order, and completion conditions.

## Resume from the result

- Pause work that depends on unfinished human operations. A person may complete several operations before replying, even when the guidance started one at a time. Identify which operations the report covers and check the completion conditions using the evidence available. Ask about an unresolved operation only if its outcome is needed to continue.
- Record what the person reported and what the agent independently verified. Check the resulting state when a later task depends on it. A result check can establish that a handoff is ready while leaving the exact UI actions unknown.
- Continue from the first incomplete operation or task. When the user has already requested a later action upon completion, carry it out after checking the required conditions for that action.

## Record checkpoints

Use the miku-daybook activity workflow at Process handoffs and when waiting for a person. Record the Process and Task IDs, completed operations and outputs, current guidance mode, and the next operation or decision needed. In Detailed Activity Mode, also record each meaningful group of actions. For Agent Skill calls, include the full skill name, workflow, inputs, outcome, and any run or operation ID returned. The saved record should allow another session to resume at the next incomplete operation.
