# Delegation ownership and lifecycle

Use a native pi-subagents child for ordinary Pi specialist work, the optional Poly CLI profile for bounded cross-runtime advice, and `poly delegate` for a visible interactive Poly child.
Each execution has one owner. Installing the optional package does not import existing Poly delegate records into its scheduler.

| Execution              | Identity and metadata owner                                                              | Process owner                                                                                        | Terminal and worktree owner                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Native Pi specialist   | pi-subagents run ID, session, status, receipt, and artifacts.                            | pi-subagents foreground host or background runner.                                                   | Its configured placement and worktree provider. Use its cleanup controls.                           |
| `poly exec` specialist | pi-subagents external CLI run ID and artifacts when orchestrated. No Poly task database. | pi-subagents owns the CLI process. Poly owns its ACP subprocess and connection.                      | No pane or implicit worktree. Caller supplies cwd or lets the orchestration extension allocate one. |
| `poly delegate` child  | Poly UUID, profile delegate record, and result text.                                     | Herdr owns the terminal process. Poly explicitly submits the initial task and requests cancellation. | Herdr owns the created pane and optional worktree workspace. Cancellation preserves the worktree.   |

## Standalone Poly delegates

`poly delegate` creates a validated record before launching its new pane.
It verifies the child's active model and Pi session before submitting one unchanged task argument.
New assignments store a task fingerprint in the private record. Only a matching user prompt in that session and model can publish an answer or failure.
An unrelated turn cannot clear a failure. To retry the original request in place, submit the same text. A different request needs its own assignment.
A blocked startup or failed pane command submits no task. Retained records and the pane permit inspection.
Use `poly delegate list --json` to inspect a profile after a restart. The version 1 response contains a `delegates` array.
Each new record identifies the original project, checkout, requested branch, model, parent pane, start time and startup ceiling.
The `session` field uses the child Pi session path when available, including when Herdr has yet to report it.
Once the original process has stopped, use the retained `checkout` and `session` for [manual restoration](herdr.md#restore-a-pane).
Check that Pi wrote the session file first. A restored pane does not resume result capture or resubmit the task.
An optional `--role journeyman` labels the record. It grants no tools and loads no specialist instructions.
The listing excludes prompts, answers, socket paths and arbitrary extra record fields. Local paths can identify private projects.

The `submission` field describes delivery to Herdr. A child can still fail after submission.

- `not-sent` means Poly has not called Herdr to deliver the task.
- `uncertain` means dispatch began without a recorded acknowledgement. Check the pane before retrying to avoid duplicate work.
- `submitted` means Herdr acknowledged the request.
- `unknown` covers older records.

The separate `result` field holds `yes`, `no`, or a settled failure status with a separate `reason`.
Both `list` and `wait` can read local records outside Herdr. The live pane state then reads `offline`.
Starting and canceling still require Herdr.
`wait` treats the atomically written `result.txt` as completion, rather than an idle pane.
A settled turn without an answer writes `outcome.json`, and `wait` reports it with exit code 3 instead of waiting for the timeout.
These behaviors are covered by [CLI tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/poly-bin.test.ts).

Result capture now requires the latest conversation message to be an assistant response with `stopReason: "stop"` and nonempty text.
Errors, aborts, tool-use intermediates, truncated responses, empty output, and an earlier answer followed by a pending user request do not publish a new answer.
ACP refusals and turn request limits end the Pi turn as errors rather than normal stops.
The first answer is kept; later turns typed into the child pane do not replace it.
[Completion regression tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/delegate-completion.test.ts) failed on the old implementation and pass with this rule.
The file contains assistant text only, not thinking or tool-output bodies. A successful turn does not prove task acceptance or review approval.

Cancellation requires a record from the current Herdr server, then validates that the recorded pane still runs Pi or Poly before closing it.
Records without a server binding stay listed but are never closed by Poly.
It leaves finished panes open, preserves records and worktrees, and refuses a pane now owned by another agent.
Parent `/quit` attempts bounded cancellation of that parent's recent unfinished children.
Reloads, session switches, and turn aborts preserve interactive children.
Forced termination may skip cleanup. See [Herdr guidance](herdr.md).

Legacy records remain readable. There is no resumable submission queue for standalone delegates.
If a child's turn settles without an answer, it writes `outcome.json`, and `wait` reports the status and reason and exits with code 3.
If the child never settles, for example because its Pi process was killed, `wait` reaches its retryable timeout, reports the observed pane state and exits with code 2.
A missing pane is not successful completion. Inspect the pane or record and explicitly retry or start a new child.
There is no standalone concurrency cap. Use pi-subagents' configured concurrency and spawn budgets for workflow fanout.

## Optional orchestration

Pi-subagents owns sequential dependencies, concurrency limits, background completion, run supervision, and its artifacts.
Its CLI runner exposes terminal observation, stdout and stderr artifacts, timeout, and stop.
The [bounded Poly command](optional-orchestration.md) returns nonzero on failed, denied, or cancelled execution and closes its ACP connection.
It starts a fresh native session and cannot resume or steer.
Native Pi child continuation remains package-owned. Poly's persistent interactive ACP binding is a separate conversation.

Do not register an execution with both engines as though each can stop or clean it up.
Public `external-runs` registration can make an execution visible without transferring control, but Poly has no polling registry for standalone delegates.
Herdr project panes retain their own ownership checks. Do not close a Poly delegate through an unrelated project-pane binding.

## Coordinate writing work

Use one writer per worktree unless the coordinating task explicitly assigns nonoverlapping files.
Keep read-only parallel review in the same checkout only while its source state is stable.
Use either the orchestration package's worktree allocation or Poly's Herdr worktree delegation for one task, not both.
Review the diff and integrate through Git explicitly. Neither engine receives automatic merge or deletion authority.
Worktrees separate changes. Native runtime permissions control execution.
Use a reviewed handoff and an interactive child when the developer needs to continue directly with a specialist.

## Find an interrupted assignment

On the original Herdr server, check `poly delegate list --json` or open `/poly-agents`.
For records with a Pi session, `recovery` identifies the original launcher, a restored conversation or an ambiguous match.
Use **Focus restored conversation** or `poly delegate recover <id>` to open a unique live match.
Poly checks the terminal and Pi session again before focusing. It never replays input or grants the restored process access to the original result.

If no launcher matches, `session-saved` means the path still exists. Check for running agents before [restoring manually](herdr.md#restore-a-pane).
A disconnected session may have no saved file. Inspect the checkout and verify delivery before starting a new assignment.

## Link assignments and request a review

Add `--parent <id>` to a new delegate to link related work in the same project.
Use `--review-of <id>` for a new conversation in an answered assignment's checkout.
The CLI sends only the task you supply. It does not copy the previous answer.
Both options record the source ID and relationship in `assignment` in the JSON listing.
The original parent pane remains responsible for the delegate it launched.

In a managed Herdr parent, choose **Delegate a review** on an answer in `/poly-agents`.
Select a specialist or general agent, choose the model and edit the proposed review request.
The draft includes the starting revision when available and marks the answer as unverified evidence.
Remove sensitive content before confirming. The review uses the live checkout, so pause other writers.
A request to avoid edits cannot enforce read-only access. Check the selected runtime's tools and permissions.
