# Experimental Markdown format

Use the explicit markdown-v1 or markdown-v2 marker and declared headings. A fenced miku block belongs to the current declared step. Contract keys include inputs, outputs, enums and summary. Types are path, string and integer. Declare an enum as a mapping from canonical lowercase codes to accepted labels, for example `enums: {color: {red: 赤, blue: 青, green: 緑}}` alongside `outputs: {color: string}`. The runtime accepts either a code or its declared label and stores the canonical code. Summary variables refer to local outputs. During development, run `node skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs check <file>` before using a contract. The bundled CLI requires only Node.js. Use `inspect` for the parsed model, `compile` for XML on stdout, and `validate` for BPMN XML. XML generation uses the same validation. Validate real outputs before rendering a success summary. Version 2 provides contract-based mappings and the step runtime.

## Experimental markdown-v2

Use a BPMN element name and ID in a heading, for example
`## Confirm label [miku:bpmn:userTask:confirm-label]`. The accepted element
names are `process`, `task`, `userTask`, `subProcess`, `callActivity`, and
`exclusiveGateway`. The heading declares the element and its ID. Compilation
uses that type and ID in BPMN XML and copies the anchor into its documentation.
Existing headings such as `[user confirm-label]` remain supported.

To check a definition against an independently authored BPMN XML file, run
`node skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs check FILE --bpmn MODEL.bpmn` in the source tree. The check
matches each declared element by ID, BPMN type, and enclosing process or
subprocess. Include the usual `--definition` or `--call-target` options for
referenced processes as needed.

Use the markdown-v2 marker for call and route declarations in miku blocks. For a typed call, supply the target with call, literal input values with bindings, local output types with outputs, and local-to-child output names with returns. Supply the actual child Markdown via --definition when checking or compiling. A gateway routes mapping names each condition and its local destination; use default for the fallback. Version 1 examples remain readable. The sequential typed caller supports experimental checkpoint commands start, resume, wait, answer and complete with --state FILE and --definition FILE. The agent supplies --invocation ID, --question TEXT for wait, --question ID and --answer approve|revise|cancel for answer, and --outputs JSON for complete. Each question is specific to the active invocation. Only pass an answer actually obtained from the person; these commands record evidence. The agent still executes child tasks and checks their completion conditions. Use an ignored run directory for the state file. A stale lock requires reconciliation before further writes.

## Step execution

During development, run `node skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs start FILE --steps --state STATE --inputs JSON`. In a bundled installation, use `node scripts/miku-bpmn.mjs` instead. Repeat FILE, --steps, --state and every --definition FILE on each command. For a limited request pass --endpoint KEY at start. For the ZIP example use build, inspect/count (default inspection scope), or attach only on explicit request. Inspect the definition to resolve the endpoint before starting.

Use next or resume to read the current step. For changes supply --revision REVISION and --step KEY from the latest result. Execute an agent task from its body and inputs and return complete --outputs JSON. Use wait --question TEXT for a human decision, then answer --question ID --answer approve|revise|cancel only from the actual reply. A required approval must be obtained before advancing. After revision regenerate the draft from the correction and present it again. Use report --reports JSON for consecutive human operations, an array of objects with key and outputs, in order. Supply {} for an operation without outputs. Check the target and human report before submitting it. Stop the group at any approval or agent step.

For user-facing messages start with [miku-bpmn] exactly once. Use summary when present, followed by the required next question or action. Continue automatically while ready. On waiting show the saved question. Check completed work against the same target and version before reusing results. Recover uncertain external effects by inspecting the target before retrying. The step profile supports serial tasks, embedded steps, typed calls and top-level forward gateways keyed by the preceding decision output. Use a dedicated state file for each run. Earlier invocation-only records use the original commands without --steps.

Set --guidance step or batch at start or on a progress update. The operations array identifies the consecutive operations available for a report. Show only the next operation in step mode and accept explicit early completion of later operations in the same group.

Use `zip-inspect FILE --archive-id SHA256` to inspect the archive bytes, compare the expected identity, and return JSON. The inspection limit is 128 MiB for the archive and its declared expanded contents. No files are extracted.

For approval: required, optionally declare subject as the preceding task output name, e.g. subject: draft. Include its actual value in the question. A revision clears the previous task result and returns to that task.

Declare effect: external on an agent task that can create an external effect. Before acting, call begin with the current revision and step. Keep the returned effect ID with the actual operation. On resume a reconcile status requires checking the external target. Record reconcile --effect ID --outcome applied|not-applied --evidence TEXT from the observed target. Complete with the effect ID and verified outputs after applied. After not-applied, begin again only when the absence of the effect is established. Leave uncertain outcomes pending. A search returning no result does not establish non-application if an earlier request may still be pending or arrive later. Keep the effect pending until the service confirms a terminal non-applied outcome, or use a service-supported stable idempotency key under its documented retry contract. A new effect ID is not a stable idempotency key across retries. Match any remote receipt to the intended operation, destination and artifact before recording applied. The CLI records evidence supplied by the agent; it does not verify these claims or independently prevent duplicate external effects.

In step execution, bindings can be literal values or quoted references such as "{{inputs.count}}" and "{{previous.label}}". The second form names a preceding sibling step ID and its output. The checker validates source and destination types, and the engine resolves references in the appropriate invocation scope. Use optional_inputs for optional typed arguments. For dynamic binding use --steps; the older invocation-only profile handles literal bindings. A call ID can be used as an endpoint to stop after the complete child returns.

A markdown-v2 process may add `input_schema`, a JSON Schema draft-07
object written in YAML. The step runtime checks both direct process inputs
and bound inputs to called processes. Keep `inputs` and `optional_inputs`
for typed call mappings. For example, a schema can require order and count
only when no existing label is supplied.

For an ordinary user step, `display_by_input` can select a display template
based on whether a declared process input is supplied. Set `field`, `present`
and `absent`. Template variables such as `{{number}}` name outputs of the
immediately preceding step in the same scope. Use either this contract or a
display anchor for a given step.

## Managed runs

In markdown-v2, put one role anchor on its own line inside the declared step:
`[miku:ai:compute]`, `[miku:human:input]`, `[miku:human:action]`, or
`[miku:human:approval]`. An approval anchor requires an approval contract.
Inside a user step, `[miku:bpmn:display]` (or the existing `[miku:display]`) followed by a text fence supplies the
display message. An approval template must include its declared subject,
for example `{{draft}}`. Add these anchors to each applicable step so the
responsible actor and user-facing text are explicit. The CLI returns the actor,
action, waiting state and rendered display to the caller.

Use `same_as` in a task contract to require an output to equal a process input
or an earlier sibling output, for example `same_as: {label: inputs.label}` or
`same_as: {label: make-draft.draft}`. The checker validates the
reference and its type. The runtime rejects a mismatching output before it
advances the process.

Managed responses include `actor`, `action`, `waitForHuman`, `instruction`
and `display`. Execute AI instructions internally. For human steps, use
the rendered display and the current response ID. In batch mode use
`operations` to include the remaining operations in the same prompt.

Place each definition at `<process-id>.md` directly under the definition root. For a different filename or a subdirectory, specify `--definition PROCESS_ID=relative/path.md` at start. Repeat this option for each explicit mapping. The runtime loads the entry and its transitive calls, and saves the path list for subsequent commands. The declared process ID must match the requested ID. If an older run has no saved path list, supply any needed explicit mappings to resume it. The next successful response saves the resolved list after checking the original definition signature.

For Markdown processes, use the managed CLI to resolve nested definitions automatically:

- `node scripts/miku-bpmn.mjs run start PROCESS_ID --definition-root DIR --inputs '{"order":"F2","count":9}' --guidance batch`
- `node scripts/miku-bpmn.mjs run next RUN_ID`
- `node scripts/miku-bpmn.mjs run respond RUN_ID RESPONSE_ID --value VALUE`

Use the same explicit --run-dir on each invocation when start used it. Without --run-dir, the state is under $XDG_STATE_HOME/miku-bpmn/runs, or ~/.local/state/miku-bpmn/runs when XDG_STATE_HOME is unset; keep that environment setting consistent. The engine returns runId and responseId. Use the latest responseId for the actual response; do not retry an outdated ID against another step. Read next after an error. For task outputs use a scalar for one output or a JSON object for multiple outputs ({} for none). For ordinary human reports use the actual value or done for one completed operation; use '{"done":3}' only after the person confirms three consecutive listed operations in batch mode. For approval display the saved question and use approve, revise or cancel from the person's actual reply. Continue ready agent steps automatically. External effect steps require the original explicit begin and reconcile commands; managed respond refuses them.

At each step, repeat `--run-dir` if start used it; it is not remembered by run ID. Before retrying after an error, run `run next RUN_ID` with the same state location and confirm the response ID is still pending. Do not create a second run to recover a missing state file.

The bundled examples use split-v1, so start them with `split-run`. For your own markdown-v2 definitions, point `--definition-root` at the directory containing the process files named by their full process IDs. Do not copy or rename definitions to guessed names. The runtime follows declared calls and loads only reachable definitions. If a definition is in a different location, use an explicit `--definition PROCESS_ID=relative/path.md` mapping.


### Retry a rejected AI output

Use `run respond ... --json` to receive a JSON error on stderr when task
output validation fails. The error contains `code: output_validation`,
`step`, `retryable`, `attempts`, `retryLimit` and `message`. Read `run next`
to confirm that the same response ID is still pending. Its
`validationRetries`, `validationRetryLimit` and `lastValidationError` fields
preserve the retry state and latest reason across invocations. An initial
rejection counts as one; the same AI step may receive at most two corrected
submissions across resumptions. Keep earlier accepted work and decisions.
If correction is unclear, report the unresolved condition instead of
guessing. After three rejected outputs, the `respond` and legacy `complete`
paths are blocked. Ask the person to review and supply or approve the exact
value, then use `--human-review`; output validation still applies, and the
accepted event records the review attestation. The flag does not authenticate
the caller. Reconcile external effects before attempting further operations.
