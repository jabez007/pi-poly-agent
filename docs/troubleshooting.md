# Troubleshoot runtime orchestration

Start with `poly doctor`, `poly runtimes`, and the owning engine's run status.
Use the same profile and project paths as the original launch.
Inspect the actual task's result artifact rather than treating an idle pane as proof of completion.
Use Node >=22.19.0. Qualification used Node 22.21.1 without changing the shell's older default installation.

| Symptom                                                             | Action                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Read-only execution is off`                                        | Enable `execution.codexReadOnly` only when you intend to authorize unattended read-only Codex tasks. Enable `codex.enabled` separately. Existing profiles remain off.                                                                  |
| Runtime is disabled                                                 | Inspect `poly runtimes` and the selected profile's `poly.json`. Model support and profile activation are separate from authentication.                                                                                                 |
| Billing environment override refused                                | Use `poly validate` and the [documented guard names](providers.md#billing-environment-guards). Resolve the conflicting authentication configuration deliberately. Do not retry through another provider or API-key path automatically. |
| Runtime execution failed                                            | Verify native `codex login status`, the configured executable, and `/poly-codex-discover`. Use an exact discovered model. Poly withholds native diagnostic values and attempts no fallback.                                            |
| Read-only mode was not retained                                     | The native runtime reported a wider mode after setup. Stop and inspect native configuration or adapter compatibility. The task was not submitted.                                                                                      |
| Execution did not complete without approval                         | The native turn requested approval, returned an incomplete stop reason, produced no answer, or reported a wider final mode. Inspect the run's artifacts. Use an interactive session if the task needs a decision.                      |
| Status says complete but contains no final answer                   | Read the stdout or output artifact identified by the CLI runner. The status summary need not inline the answer.                                                                                                                        |
| `poly delegate wait` times out                                      | Inspect the retained record and pane. A failed or aborted native turn publishes no new success result. The timeout is retryable; standalone delegates have no durable failure-state queue.                                             |
| An ACP parent cannot find `subagent`                                | Pi tools are not forwarded into ACP. Use a native Pi parent or a reviewed handoff. See [ACP interoperability](acp-extension-interoperability.md).                                                                                      |
| An ACP child model borrows the wrong session or refuses fresh input | Do not select interactive ACP provider registrations as in-process children. Use the supported one-shot CLI profile or a visible standalone delegate.                                                                                  |
| Native background children cannot authenticate                      | Their runner discovers providers and resources in a separate process. Verify the selected profile there. Do not copy credentials between profiles as a workaround.                                                                     |
| A planning role can write or run Bash                               | Inspect its actual tool list. Built-in role names do not establish permissions. Use explicit restricted definitions and [execution policies](execution-policies.md).                                                                   |
| An implementation worktree disappears after completion              | Inspect retained patch and handoff artifacts. The package may clean up a captured temporary worktree. Do not assume a result's old directory survives.                                                                                 |
| File undo misses an ACP edit                                        | Inspect Git's diff in the actual worktree. Use a known Git checkpoint for selected-file recovery. Conversation navigation does not undo arbitrary external writes.                                                                     |
| Package upgrade leaves stale tools                                  | The evaluated pi-subagents version is 0.90.0. Inspect its installed-version guide. A full Pi restart may be required when bundled modules remain cached; do not assume `/reload` replaces an upgraded bundle.                          |

## Upgrade an existing Poly profile

Keep your existing `poly.json`, native Pi settings, login stores, and session files.
Bootstrap preserves those resources. No schema migration or credential transfer is required for this initiative.
The new optional execution setting defaults to false when absent.
Installing pi-subagents and copying reference roles are explicit separate actions, not bootstrap defaults.
Review same-name role definitions before copying examples over your own configuration.
Use the [installation guide](optional-orchestration.md) and [reference workflow setup](reference-workflows.md) for the opt-in path.

## Report a qualification result

Record Poly and Pi versions, package version, native runtime and adapter versions, profile selection, execution path, model, workspace arrangement, observed outcome, and whether authentication was subscription-backed or API-key based.
Keep provider credentials and private task content out of reports.
Distinguish a deterministic fixture, SDK-driven live task, and keyboard-driven owner test.
The [progress record](ecosystem-orchestration.md) lists current coverage and remaining manual checks.
