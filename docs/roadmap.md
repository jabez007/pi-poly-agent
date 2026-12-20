# Roadmap

## v0.19.0

### Supervise work from Pi

Run [`/poly-delegate`](herdr.md#hand-a-task-to-another-model) in Herdr to send a task to another model.
You can include a reviewed handoff or select a [specialist from your profile](specialists.md).
Specialists can carry instructions across runtimes. Roles that require specific Pi tools need a native Pi target.

Open [`/poly-agents`](herdr.md#inspect-and-focus-agents) to find blocked panes, inspect Git changes, and bring an answer into the editor.
Watch mode reports changes while you work. If pi-subagents is installed, Poly also shows [active children in this Pi session](optional-orchestration.md#inspect-active-children-from-poly).

- [Send a follow-up](herdr.md#follow-up-in-the-same-conversation) in the original session. Each assignment retains its own answer.
- [Request a review](delegation-lifecycle.md#link-assignments-and-request-a-review) in a separate conversation that uses the writer's checkout.
- [Check delivery and recover a conversation](delegation-lifecycle.md#find-an-interrupted-assignment) after a restart. Restoring a pane does not repeat the task.

### Check usage and control shared context

[`/poly-status`](runtime-capabilities.md#inspect-the-active-runtime) and the [optional footer](pi-ecosystem.md#use-the-poly-footer-and-clarification-tool) show permissions and usage when available.
Pi models can ask for clarification through `poly_ask`.
With `context.catchUp` set to `"ask"`, [`/poly-catch-up review`](providers.md#choose-what-to-share-with-an-acp-agent) previews outgoing ACP prompts.
Poly also previews interactive skill and template expansions before sending them to ACP.

MemPalace remains optional. Use [`/memory-project`](providers.md#choose-a-mempalace-wing) to see the selected wing, hashed project ID and repository name.
To use an existing wing, open your profile's `poly.json` and map the hashed ID to the wing under `memory.projects`. Run `/reload` to apply the mapping.
Existing profiles keep their hashed wing names unless you change the memory settings.

See the [Herdr supervision checks](#herdr-supervision-checks) for the Codex, Claude Code, and Kimi runs.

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

A separate Kimi TUI check in a disposable Herdr session covered the optional footer and `poly_ask`.
Pi requested tool approval, Herdr reported a blocked pane during the question, and Kimi received the selected answer.
The [fleet integration test](https://github.com/jabez007/pi-poly-agent/blob/a4f28da/tests/subagents.test.ts) used the published pi-subagents 0.90.0 package and a local child process.
The memory checks used linked Git worktrees and a simulated MemPalace service.

## Qualification still pending

The automated suite combines Pi sessions and published packages with simulated agents, Herdr responses, and local protocol fixtures.
The v0.16.0 summary checks used Pi's session API with real models, not keyboard-driven TUI navigation.
They used owned synthetic history in addition to two real prompts to reach the compaction threshold.
This release has no new live Z.AI or Claude bridge check.
Generic agents other than the OpenCode example need their own live qualification.
Daily authenticated use across reloads, model switches and Herdr restoration still needs owner testing.

Continue supervised qualification of those paths and report concrete model-switching, delegation or reviewed-context failures.
Keep pane and workspace management in Herdr rather than adding another orchestration engine.

## Herdr supervision checks

These CLI checks used Pi 1.7.0, Herdr 0.9.5 and disposable profiles on 2026-12-19. The mixed-harness run used commit `d5df4ab`.
The ACP runs used native logins with Codex CLI 0.179.0 and Claude Code 2.1.348. Kimi used its own API key in a separate test server.

### Implementation and independent review

1. A profile specialist running `codex-acp/gpt-6.2-sol` implemented a numeric clamp function in a fresh Herdr worktree.
2. `poly delegate changes` reported the tracked file and untracked Serena metadata. The original checkout remained clean. A separate local check passed 201 integer inputs.
3. After a server restart, Poly identified the restored implementation session and retained its answer.
4. A new `claude-acp/haiku` specialist launched with `--review-of` used the implementation checkout. Its record linked to the writer and flagged the dirty starting state.
5. The reviewer reported the expected behavior. A second review reproduced the exact return statement without receiving it in the request. The implementation file remained unchanged.

To repeat the check with your own [specialists](specialists.md), select a disposable Git repository with a committed fixture.
Run the commands in a Herdr shell. The examples assume your profile defines `implementer` and `auditor` with available model preferences.
If a role has no model preference, pass `--model` with the provider and model ID. Inspect the checkout before giving another agent access.

```bash
writer=$(poly delegate --agent implementer --worktree feature/clamp "Implement numeric clamp in clamp.mjs. Do not commit.")
poly delegate wait "$writer"
poly delegate changes "$writer"
```

Once you have inspected the changes, request a review from the same project.

```bash
review=$(poly delegate --agent auditor --review-of "$writer" "Read clamp.mjs without editing. Check values below, inside and above the bounds.")
poly delegate wait "$review"
poly delegate list --json
```

### Follow-ups and interruptions

A native Kimi delegate answered two requests in one session. Each ID returned its own answer after the follow-up.
In a separate run, Herdr stopped while Kimi waited for approval to read a fixture.
After restart the restored conversation was idle. `poly delegate recover` focused it, and `wait` timed out with exit code 2.
Poly recorded no successful answer for the interrupted request.

These checks cover sequential CLI delegation. The Pi review editor, confirmation and watch behavior have automated coverage.
Concurrent writers, keyboard-driven review and recovery after authentication expiry still need live checks.
The optional pi-subagents [writing workflow](reference-workflows.md#qualification-and-limits) has separate qualification requirements.
