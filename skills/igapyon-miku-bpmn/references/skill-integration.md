# Integrate BPMN into an existing Agent Skill

## Establish the current behavior

Identify the target checkout, operation and ordinary user request. Follow the request from SKILL.md through its references to the actual commands, outputs and recovery rules. Read relevant tests as examples of expected behavior. Use supplied activity records as additional evidence when available. Source-based integration can proceed without a work history.

For each relevant path, note the original input, actor, decision, observable result, side effects and retry point. Distinguish documented behavior, observed runs and proposed changes. Include no-op, interruption, conflict and uncertain write outcomes where applicable. Preserve user permissions, prompts, existing data and completion criteria.

## Choose and connect the boundary

1. Identify where the existing skill has enough information to start a Process. Keep domain decisions and content generation in the existing instructions where possible. Record the exact inputs passed into the Process and what the caller expects on return.
2. For an implementation request, create or adapt the adjacent split-v1 BPMN and Markdown files in the target skill, following the [split-v1 format reference](process-file-format.md). Keep stable element IDs and generate Mermaid from the BPMN. Model ordering, branches and recovery in BPMN. Reference existing rules and reuse the original CLI for effects. Use a User Task for a human decision and an agent task for agent work. Use Service Tasks only with supported trusted handlers.
3. Connect the ordinary request path at the chosen boundary. Pass the selected route with split-run start --inputs, use a separate run directory and the actual work directory, then follow the Run a Process instructions in SKILL.md. Carry the resolved target and draft through handoff. Return the actual result to the caller. Ensure each effect has one owner and runs once. Respect any requested opt-in or default mode.
4. Resolve the definition and runtime from the intended installation. Include required files in the target's distribution or document the dependency and how to locate it. Preserve existing availability requirements. State how to handle a missing runtime before starting. After a possible write, reconcile the destination and run state before retrying. Keep the prior entry point recoverable until compatibility is established.

Choose task boundaries where the next step consumes a distinct result.
For example, a publishing runner may produce a plan, validate a draft against
that plan, and then return the exact arguments for applying it. Pass those
results to the next task and reuse the existing runner for each operation.
Keep the original plan, draft, and operation identity available for resumption.
If publication succeeded and only a follow-up write is uncertain, reconcile
that write using its saved receipt before retrying any operation.

## Lay out the skill and its distribution

Keep definitions under the skill that invokes them. A self-contained skill can
use this layout:

```text
skills/<skill>/
  SKILL.md
  references/bpmn/
    Operation.bpmn
    Operation.md
    Operation.mmd
  scripts/
    miku-bpmn.mjs
    <existing runner>
tests/
development/bpmn/
```

Keep each split-v1 definition beside its companion Markdown with the same base
name. Generate the Mermaid diagram from the BPMN and include it when the skill
links to it. Resolve definitions and any bundled CLI relative to the installed
skill directory. Put repository tests in the repository's test directory and
development-only processes, such as updating a bundled runtime, outside the
distributed skill. Keep execution state and recovery files in the project's
ignored work area or temporary storage as described in the execution guide.

A single definition directory is sufficient while each operation is easy to
find. Use subdirectories when groups such as startup and record operations
have distinct responsibilities or several reusable child processes. For
imports across these directories, start the CLI with their shared definition
root. Document how to locate any runtime or definitions intentionally
distributed separately.

## Connect startup and operation entry points

- Resolve the definition and CLI before starting a Process. For startup, use a location the caller already knows, such as an installed skill directory or an explicitly located checkout. Do not depend on project information the startup Process is responsible for resolving.
- An invocation without an operation should finish startup in a waiting state. Return the resolved context to the caller when there is an operation, and continue at its existing entry point. Reuse the context on follow-up requests. Keep the definition of startup work separate from the rules that activate record changes.
- Register each operation at one entry point. A parent operation can invoke a reusable save Process when it owns that save. An internal step should not trigger the same top-level route again. Keep specific routes explicit so that reading a URL cannot also start a task lookup, and reading an Issue cannot start an import.

## Preserve checkpoints and approvals

- Before the first effect, use the operation's existing fallback if the required runtime cannot be loaded and the existing policy permits direct execution. Report the missing component. If a write may have started, check the recorded run and actual destination before considering a fallback or retry.
- For a multi-record handoff, verify the destination before marking the source transferred. Save enough evidence to find that destination after an interruption. Reconcile it on retry before allocating another ID or creating another record.
- When an existing runner owns an approval, keep that runner's approval and verification protocol. Leave the current step pending until the required decision is received. Preserve the exact reviewed artifact, run or handoff identity, and verified outcome on resume. A verified Issue receipt and approval to close the Issue are distinct checkpoints.

For a parent Process that calls a release workflow, check the child outcome
before advancing. A child can reach its end after reporting that no work was
done or that an operation stopped. Where the child does not expose a typed
success result, add a parent verification task that reads the actual runner
receipt and selects the continuation explicitly.

For a bundled-skill update, build and inspect the archive after applying the
new pins and version. Verify the lock against the adopted upstream commits and
the archive against the version being published. Pass the published PR URL and
head to the human tasks. After the person reports a merge, verify that exact
PR and use its merge commit for tag verification. Resolve annotated tags to
their target commit before comparison. A deleted PR branch can still be
verified through the saved PR identity and merge result.

## Verify source, installation and compatibility

Definition validation and simulated task responses establish that the Process can traverse the expected steps. A run using the real CLI and isolated output establishes that the command handoff works. Invoke the installed skill through its normal request in a new conversation to check that the agent selects the right Process and returns or hands off as intended. Record which checks actually ran.

When distributing an archive, extract it into a clean directory and resolve
the definition, adjacent Markdown, bundled runtime, and any child imports
from that extracted copy. Check that linked diagrams are included. Record
separately whether a simulated run passed, the real runner completed the
intended effect, and the ordinary request selected BPMN from the installed
skill. A successful direct runner invocation verifies the operation itself.

Check the installed instructions and runtime separately. A synchronized skill directory can still depend on a definition outside that directory. Verify that the distribution contains what the instructions promise, or document the external checkout and how it is located. Treat CLI options, task output shapes, branch conditions and completion behavior as contracts for downstream skills. For an incompatible change, coordinate the consumer update and rollout order.

## Update the runtime from a Process

If a Process replaces the CLI that runs it, copy the current CLI to a run-specific location before starting. Use that copy for every command against the run, including after an interruption. Keep the copy and run directory together until the Process finishes. Use the replacement CLI to verify the installation and to start subsequent runs.

Separate preparation, application and verification when each has different inputs or failure conditions. Before writing, verify the release artifact and record its version and digest. When resuming after a possible partial update, compare the installed files and version metadata with the verified artifact before applying the remaining changes.

Record which branches used simulated responses and which ran against real files. A real run that finds the requested version already installed verifies the no-change path. To verify a version change, start with a different version in an isolated checkout, run the actual update, and check that the installed CLI, version metadata and package agree.

## Compare outcomes

Compare the original and integrated paths using equivalent initial state and the same ordinary request. When execution is in scope, use isolated copies for writes and simulated external effects. Check the route actually taken, resulting content, user-visible response, error behavior and number of writes. A manually supplied route covers only the downstream steps. Check the ordinary request separately to establish end-to-end behavior.

Report changed files, how the operation starts, verified paths, remaining differences and deployment status. Distinguish a source change from an installed or released change.

## Example: activity saving

The existing skill decides whether a save is due and selects the record. A duplicate ends before starting the Process. A new record passes route=create. An existing record passes route=update and retains the distinction between appending and editing the full text. Reuse the create and update CLIs. On a stale version, reread the record and re-evaluate the unsaved content. Finish if another writer already saved it. Otherwise prepare a fresh update that preserves their work. Verify the returned path and content before reporting success.
