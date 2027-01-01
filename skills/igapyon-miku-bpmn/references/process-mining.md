# Process discovery from daybook activity

Use this guide when turning one or more daybook activities into reusable Process candidates. Activities are the primary evidence for work actually performed; related tasks add purpose, completion conditions, and reported progress. Do not treat a planned step as completed merely because it appears in an activity.

When collecting evidence for future discovery, record the original work in Detailed Activity Mode as it happens. For example, when the work uses miku-scm, have miku-daybook capture the SCM operations and their results. Leave that evidence collection out of the reusable Process tasks unless recording is itself a required work outcome specified by the user.

## Set the scope

- Identify the job by its input, requested outcome, and completion condition. A calendar date alone is not a process boundary.
- Read the selected activity or activities and relevant task records. Preserve where one activity continues into another.
- State which work is in scope and which nearby work is excluded, with the reason. Work that was already in progress at the start can be an input rather than part of the process.
- If no related task exists, proceed and record that fact.

## Build an evidence trail

Create stable evidence IDs such as `E01`. For every consequential action, decision, handoff, and result, record:

- what the activity says happened, and where in the selected record it appears;
- who performed it or whether the actor is unknown;
- its evidence type: `実績`, `利用者報告`, `計画`, `推定`, or `追加案`;
- the inputs, decision reason, result, and artifact passed to the next step when recorded;
- for an Agent Skill call, the full skill name, workflow, inputs passed, result, and any recorded run or operation ID.

Identify the user's account as `利用者報告` and record the result of any independent check separately as `実績`. Mark an inference `推定` and name its evidence IDs and reason. Mark a useful but unobserved step `追加案` and keep it separate from the observed history.

## Find Process boundaries

Group small operations when they share a purpose and produce one handoff. Split candidates when an input, responsible party, output, decision owner, or completion condition changes in a way that lets each part start and finish independently. Give each candidate:

- purpose and boundary;
- start condition and required inputs, with their providers;
- ordered task IDs, responsible party, decision points, and evidence IDs;
- output and recipient;
- completion condition and unresolved questions.

Use concrete values from the case to explain the evidence, then turn case-specific repository names, versions, paths, or URLs into inputs where a reusable process needs them. Keep stable instructions as instructions instead of making them variables.

## Review the structure before saving

- Prefer a local retry loop and a clear merge when alternative branches actually rejoin. Keep distinct outcomes such as cancellation and completion separate. Preserve the original retry target, approval points, and work already completed.
- For split-v1, use a Call Activity for an independently defined child. Keep the inputs, outputs, and return decision visible in the parent. Use Task for agent work, User Task for human work, and Service Task for a handler.
- If the evidence requires parallel execution, flag the split-run limitation. Do not replace concurrent work with a sequence or an exclusive choice without a separate decision.
- When a diagram is available, trace each branch back to its evidence. Treat layout recommendations as authoring guidance. They do not override the recorded workflow.

## Preserve decisions and exception paths

- Model a decision made by a person as a BPMN User Task. State the question, evidence to show, expected response, and the next step that waits for the response.
- Keep authorization and technical verification separate. A user's report can authorize a subsequent operation; it does not itself prove what an API or Git ref contains.
- Record guard failures, no-ops, and blocked duplicate requests. Keep them out of the normal path unless they represent a reusable branch in the process.
- Model a confirmed alternative path with a BPMN gateway and explicit conditions. If an alternative is only proposed, label it as an additional proposal and do not present it as observed behavior.
- Do not infer that a missing local tag or artifact is missing remotely; check the relevant remote when that distinction matters.

## Review before saving

Trace each proposed task back to its evidence and trace each in-scope evidence item forward to a task or an explicit exclusion. Confirm that the task order follows the recorded handoffs. Keep activity facts, user-reported actions, and reusable instructions visibly distinct. For a single case, explain why each candidate may transfer to another job and state that the result has not been validated against multiple cases.

Save definitions only when the user requests them or adopts the candidates. Keep project-facing examples free of private daybook paths; refer to the source by a non-sensitive case description and date instead. When BPMN XML is included, keep its task order, gateways, and User Tasks aligned with the written instructions.

## Validate and refine through use

1. For a planned validation run, identify the definition and the path or behavior to check. Run it with the user's agreed scope and follow the [execution guide](process-execution.md). If the user requests activity recording for the validation, use Detailed Activity Mode.
2. Compare the observed results with the definition. Trace the start conditions, task order, decisions, inputs and outputs at each handoff, and completion conditions. Identify where the definition worked as written, where the operator or agent had to adapt, and what remained unverified. Separate actual process differences from differences in how the same steps were presented.
3. Record the result against the evidence. If the run supports the existing definition, record which path was verified. If it exposes a gap, propose a focused change linked to the task and its evidence. When applying an accepted change, retain existing task IDs where the tasks still represent the same work and keep the written instructions and BPMN XML in sync.
4. When the Process is run again, check the changed behavior and append its evidence alongside the earlier runs. Mark paths and guidance modes that were not exercised so a successful run can be interpreted at the right scope.
