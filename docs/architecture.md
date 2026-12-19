# Architecture

Pi Poly Agent registers provider adapters and handoff commands in a native Pi session.
It has no in-process worker scheduler or workflow engine.

The [ecosystem integration record](ecosystem-orchestration.md) describes the source baseline, capability comparison, experiments, and integration decisions.
The metadata-only [`poly runtimes` command](runtime-capabilities.md) describes supported execution paths without starting them.
Optional orchestration composes the upstream CLI runner with [`poly exec`](optional-orchestration.md). [`src/one-shot.ts`](../src/one-shot.ts) reuses the ACP transport for explicitly enabled, fresh read-only Codex tasks. Pi-subagents owns its workflow and process monitoring, while Poly owns the ACP connection and billing guards.

```mermaid
flowchart LR
    Herdr[Herdr terminal hosting] --> Pi[Pi interactive session]
    Pi --> Native[Pi providers: openai-codex, Kimi, Z.AI]
    Pi --> View[Poly agent list]
    View -->|inspect and focus| Herdr
    View -->|read session fleet| Orchestration
    Pi -->|assign a task| Delegate[Poly delegate in a Herdr pane]
    Pi --> Bridge[Opt-in Claude bridge]
    Pi --> ACP[Shared ACP client]
    ACP --> Claude[Claude Code ACP adapter]
    ACP --> Codex[Codex App Server ACP adapter]
    ACP --> Google[Official agy acp]
    ACP --> Local[Profile-configured local ACP agents]
    Pi --> Handoff[Reviewed context handoff]
    Handoff --> Memory[Optional MemPalace]
    Pi --> Orchestration[Optional pi-subagents]
    Orchestration --> Children[Native Pi specialist sessions]
    Orchestration --> OneShot[poly exec read-only command]
    OneShot -->|Codex only| ACP
```

## Ownership

Pi owns the TUI, agent loop, sessions, native providers and resource system.
Its package manager installs packages and resolves extensions, skills, prompts and themes.
Native Pi project trust controls project resources.
[Herdr](herdr.md) hosts terminals and helpers independently of Poly.
Poly reports state and its launcher resume command through [`src/herdr.ts`](../src/herdr.ts) when running in a Herdr TUI pane.
Poly reports as `pi` and shows `poly` through display metadata because Herdr 0.9.5's [`reconcile_reported_resume`](https://github.com/herdrdev/herdr/blob/v0.9.5/src/terminal/state.rs#L1995-L2009) drops a resume command whose agent differs from the detected Pi process.
Poly relies on Pi for session history.
The reporter follows the official Pi integration's lifecycle events and ignores labels, prompts and model output.
It sends only the latest pending state and bounds each socket request to 250 milliseconds.
Quit waits for one bounded release request; session changes do not release the pane.
[`src/herdr-resume.ts`](../src/herdr-resume.ts) validates the [resume command](herdr.md#restore-a-pane). It preserves profile selection, explicit trust, and specialist tool limits. It drops the delegate result path.
The launcher sets `PI_POLY_LAUNCH` to its PID, `PI_POLY_EXPLICIT_PROFILE` to an explicitly selected profile, and `PI_POLY_TRUST_NATIVE_RESOURCES` to the explicit trust choice.
The extension accepts launch provenance only when the PID matches its parent, so inherited flags do not turn an unrelated Pi process into a managed launch.
Pi approvals, ACP approvals, and [clarification questions](../src/interactive.ts) emit `herdr:blocked` events while waiting for the operator.
After Pi restores local history, enabled ACP runtimes start on your next input or discovery command without startup confirmation.

[`src/extension.ts`](../src/extension.ts) registers provider adapters and commands.
[`src/runtime-status.ts`](../src/runtime-status.ts) supplies the active runtime, permissions, and usage to `/poly-status` and the optional footer.
It keeps cumulative ACP session readings separate from Pi's per-message counters.
[`src/providers/claude-acp-extension.ts`](../src/providers/claude-acp-extension.ts) shares Claude, Codex and Gemini's Pi model registration, startup and discovery.
[`src/providers/acp.ts`](../src/providers/acp.ts) owns transport, cancellation, permission UI and native ACP bindings.
ACP and MemPalace share the `pi-poly-agent` client identity from [`src/client-info.ts`](../src/client-info.ts).
That module reads the client version and dependency pins from `package.json` once at module load.
The launcher, doctor and ACP adapters use the shared pins.
A binding is saved in Pi history; enabled Claude ACP, Codex ACP and Gemini restore on their next input without startup confirmation.
[`src/providers/codex-acp.ts`](../src/providers/codex-acp.ts) selects the configured Codex executable, checks native login and starts the pinned adapter.
A failed load preserves history and requires explicit authorization for a new session.

[`src/policy.ts`](../src/policy.ts) validates the retained configuration and checks runtime activation and billing environments.
[`src/providers/direct-input.ts`](../src/providers/direct-input.ts) requires direct interactive input for the Claude bridge and tracks fresh input for ACP runtimes.
ACP adapters receive the fresh user prompt with optional bounded catch-up context from the current Pi branch.
The bridge uses Pi's transcript and tools for the current human-initiated turn.
Claude ACP sends no tool or system-prompt override.
Its only session metadata disables bypass availability.
Native runtime modes remain user-selectable.

Profile-owned `acpAgents` entries build runtime descriptions in [`src/providers/acp.ts`](../src/providers/acp.ts).
They reuse model registration, bindings, text catch-up and the permission dialog through `/poly-acp-discover <id> [new]`.
The command inherits Poly's environment and receives literal arguments without a shell.
Generic sessions keep their reported mode without a startup mode request.
Their parent permission level is always `ask`, and they are not delegation targets.
Doctor resolves their executables without starting them.
OpenCode uses this generic path as `acp-opencode`, with no dedicated provider implementation.

## Profile and resources

[`src/profile.ts`](../src/profile.ts) bootstraps `~/.poly/agent` without copying another Pi profile's credentials.
Every command uses `--profile` when given, then `PI_POLY_PROFILE`, then `~/.poly/agent`.
The profile stays outside the package, so reinstalling Poly keeps it.
A checkout profile from before 0.17.0 stops commands with move instructions until `~/.poly/agent` exists.
[`src/client-info.ts`](../src/client-info.ts) finds dependencies in the nearest `node_modules` above Poly, as Node does, so it works in a global install and in a project install run through `npx poly`.
Bootstrap registers Poly's own extension in native `settings.json` and preserves other resource selections.
It removes extension entries for other Poly installations: a `src/extension.ts` inside a `pi-poly-agent` or `@jabez007/pi-poly-agent` package, or inside a `pi-poly-agent` directory that no longer exists.
The launcher also passes its extension explicitly.
An ordinary Pi launch can select the profile through `PI_CODING_AGENT_DIR` without `PI_POLY_PROFILE`.
[`scripts/cli.ts`](../scripts/cli.ts) forwards package management to the pinned Pi CLI.
[`src/platform/pi-resources.ts`](../src/platform/pi-resources.ts) provides metadata-only resource inspection for doctor.
Doctor prefixes Claude environment and executable check IDs with the selected provider, `claude-acp` or `claude-bridge`.
There is no Poly package manager or executable integration loader.
Retired configuration is ignored with one notice per profile per process.

## Context

[`src/handoff.ts`](../src/handoff.ts) drafts from Pi messages and the previous reviewed handoff.
It does not load retired task records.
The editor allows correction before a confirmed checkpoint is saved to Pi history.
`/handoff-use` prepares text without submitting it.
[`src/memory.ts`](../src/memory.ts) optionally uses MemPalace checkpoint and search operations.
[`src/memory-context.ts`](../src/memory-context.ts) selects bounded, deduplicated knowledge with provenance and certainty labels.
[Wing selection](providers.md#choose-a-mempalace-wing) uses the common Git directory across linked worktrees. Saves recheck the selected wing against the reviewed handoff.
The default retrieval budget is 12,000 characters. You can set it from 256 to 24,000.
A handoff is limited to 24,000 serialized characters.
Memory failure leaves Pi history and handoffs available.
ACP compaction checks checkpoint requirements, reuses a current handoff or opens the shared handoff editor, then confirms and saves the checkpoint.
ACP tree summaries use the same review editor when the branch being left has no covering handoff, without saving a checkpoint.
The draft holds the last request, two recent assistant replies marked unverified and the previous handoff's sections; edit it before keeping it.

See [provider configuration](providers.md), [native resources](pi-ecosystem.md), [security limits](security.md) and [migration](migration-v060.md).

## Herdr delegation

The [delegation lifecycle guide](delegation-lifecycle.md) distinguishes Poly-owned interactive children from package-owned workflow runs and records their recovery limits.

[`src/delegate-command.ts`](../src/delegate-command.ts) prepares and confirms tasks for `/poly-delegate`.
[`src/specialists.ts`](../src/specialists.ts) reads profile Markdown and model overrides. [`src/specialist-tools.ts`](../src/specialist-tools.ts) rejects unsupported tool requirements before launch.
The TUI and CLI share [the submission path](../scripts/cli.ts). Poly creates a Herdr pane or worktree, verifies the child session and model, and submits the task.
A follow-up requires the original idle child and creates a new linked record. A review starts a separate child in the writer's checkout.
[`src/herdr.ts`](../src/herdr.ts) reports state without sending terminal input.

[`src/agent-view.ts`](../src/agent-view.ts) combines delegate records and live Herdr state with the optional [pi-subagents session fleet](../src/subagent-view.ts).
The package owns its jobs. Poly requests status and can prepare the package's inspector command.
[`src/delegates.ts`](../src/delegates.ts) matches records to original or restored sessions. Recovery focuses a verified conversation without replaying a task.

Records live in `<profile>/delegates/<id>/record.json`, with settled answers in `result.txt`.
[`src/herdr-resume.ts`](../src/herdr-resume.ts) shares path validation and registers result capture on `agent_settled`.
The launcher passes the absolute result path as `PI_POLY_DELEGATE_RESULT`, alongside its existing parent-PID provenance.
Result capture checks the task fingerprint, session, and model for new records. It records the first matching answer when the latest message is a normally completed assistant response with nonempty text. It omits thinking and tool calls.
A settled turn without an answer writes `outcome.json` with a `failed`, `canceled` or `incomplete` status.
The resume command drops the result flag, so restored panes do not write delegate answers.
`wait` observes the result and outcome files rather than Herdr idle state, and exits with code 3 on an outcome.
`list` reads safe records, including older records without parent or start-time fields, and reports unavailable Herdr states per record.
`cancel` leaves answered assignments open. For unfinished tasks, it checks the server binding and pane identity before closing the pane.
For new records it verifies the original launcher and records a confirmed closure as `canceled: pane-closed`.
It does not remove the worktree, delegate record or answer file.
Parent quit attempts cancellation through the shared validated-record logic in `src/herdr-resume.ts`.
It selects unfinished children of this pane started after the Pi process began.
Other teardown reasons and turn aborts leave children running; forced termination may skip cleanup.
Child sessions have no automatic integration or sandbox.
