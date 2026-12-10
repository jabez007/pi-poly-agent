# Roadmap

## v0.18.1

A delegated turn that ends without an answer, through an error, cancellation, a length or turn limit, a refusal or an empty reply, now writes `outcome.json` beside the record.
`poly delegate wait` reports it and exits with code 3 instead of waiting for its timeout, and `list` shows the outcome.
The first successful answer is kept; later turns in the child pane no longer replace `result.txt`.
Claude ACP refusals and turn-request limits are errors instead of successful stops.

Handoffs and ACP native-session bindings follow `/tree` navigation.
After navigation to another branch, an ACP runtime refuses the next prompt until you choose a fresh native session or keep the saved one, so turns from the branch you left are not mixed in.
An invalid saved handoff is skipped with a notice instead of hiding earlier valid ones.

New profiles set `context.catchUp` to `"ask"`: Poly asks once per branch and runtime before sending earlier turns, and `/poly-catch-up on|off` changes the choice.
Existing profiles keep their configured value.

Delegate records store a hash of their Herdr server.
`cancel` and quit cleanup act only on records from the current server; `cancel` refuses older records without a server binding.
A Poly parent whose pane permission state is missing no longer delegates under the `full` ceiling.
CI installs the packed package globally and in a project, and upgrades a kept profile from the published release.

## v0.18.0

The [ecosystem integration record](ecosystem-orchestration.md) describes optional pi-subagents composition, runtime capability metadata, read-only Codex execution, workflow examples, and qualification limits.
The [accepted decision](adr-001-optional-orchestration.md) retains Pi's package system and the upstream CLI runner rather than adding another scheduler.
Existing native and interactive ACP paths remain available.

## v0.17.3

Poly runs several models and runtimes in one Pi 1.7.0 session.
Native `openai-codex`, `kimi-coding` and `zai` use Pi's agent loop.
Opt-in `codex-acp`, `claude-acp` and `antigravity-acp` use the native agents' loops and login.
Claude ACP is the default Claude mode; `claude-bridge` remains an opt-in direct-only alternative.
Profile-configured `acpAgents` run other local agents as `acp-<id>`, including the tested OpenCode example.
Pi's native `opencode` and `opencode-go` providers remain available for Pi's tools and loop.
See [provider configuration](providers.md) for the differences and activation settings.
Poly installs from npm as `@jabez007/pi-poly-agent` and keeps its profile in `~/.poly/agent`.

ACP `/compact` and summarized `/tree` navigation open the reviewed-handoff editor when a covering handoff is missing.
Compaction requires a confirmed MemPalace checkpoint; tree navigation retains the old branch without one.
Herdr manages panes and workspaces.
Poly reports state and its launcher resume command, delegates tasks and attempts to cancel a parent's recent unfinished children on Pi quit.
Forced termination can interrupt cleanup.
Poly has no worker sandbox, review gate or workflow engine.

## Recorded live checks

These are individual qualification results, not a claim of complete coverage.

| Runtime or integration | Version used                                                           | Observed check                                                                                                                                                                                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude ACP             | Claude Code 2.1.333                                                    | `auto` wrote outside the workspace and used the network without asking; an `acceptEdits` outside-directory write asked. See [delegate checks](herdr.md#hand-a-task-to-another-model).                                                                                                       |
| Gemini ACP             | `agy` 1.5.21                                                           | The session offered `default`, `accept-edits`, `auto` and `plan`; delegate network and temporary-directory writes ran without asking, while caller-checkout and home-directory writes asked. See [Gemini setup](providers.md) and [delegate checks](herdr.md#hand-a-task-to-another-model). |
| Generic OpenCode ACP   | OpenCode 1.18.29, Pi 1.7.0                                             | `opencode/big-pickle` created a workspace file and ran `cat` without asking; the session reported no modes. See [OpenCode](providers.md#opencode).                                                                                                                                          |
| Reviewed ACP summaries | Pi 1.7.0, Claude Code 2.1.335, Codex CLI 0.171.0, Codex adapter 2.12.1 | The v0.16.0 manual session-API run reviewed and saved a one-step compaction, then sent its summary to Codex in catch-up; a Claude tree navigation reviewed a summary without another checkpoint.                                                                                            |
| Parent quit cleanup    | Herdr 0.9.5, Pi 1.7.0, native Kimi `k3`                                | `/quit` closed a child waiting for Pi tool approval and retained its record; closing the parent pane left the second child running.                                                                                                                                                         |
| Git review extension   | `pi-git-diff` 0.1.1, Pi 1.7.0                                          | The extension loaded without a Poly command clash. See [review changes](herdr.md#review-changes).                                                                                                                                                                                           |

## Qualification still pending

The automated suite uses fake agents, fake Herdr and local protocol fixtures.
The v0.16.0 summary checks used Pi's session API with real models, not keyboard-driven TUI navigation.
They used owned synthetic history in addition to two real prompts to reach the compaction threshold.
This release has no new live Z.AI or Claude bridge check.
Generic agents other than the OpenCode example need their own live qualification.
Daily authenticated use across reloads, model switches and Herdr restoration still needs owner testing.

Continue supervised qualification of those paths and report concrete model-switching, delegation or reviewed-context failures.
Keep pane and workspace management in Herdr rather than adding another orchestration engine.
