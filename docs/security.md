# Security limits

## Native runtime guards

Claude, Codex ACP and Gemini are off by default.
`claude.enabled`, `claude.mode`, `codex.enabled` and `google.enabled` control their activation and selection.
Poly resolves the executable from `PATH` or the optional absolute path setting.
It does not attest the executable or require a review revision.

Login stays inside Claude Code, Codex or Antigravity.
Poly does not read, copy or store their credential files.
The ACP client advertises no terminal-auth capability.
It does not call `authenticate` or `providers/*`.
Claude and Codex authentication status comes from each adapter's native status operation.
Gemini uses cached native login and reports the native login command when authentication is required.

The [billing environment guards](providers.md#billing-environment-guards) apply only to the corresponding runtime.
Native settings, helpers and account choices remain under your control.
Poly does not verify account kind or subscription entitlement.
It does not change providers or enable API billing after an error.

Claude ACP keeps native tools, prompt and settings.
It selects `default` before prompting.
You may explicitly choose any mode the runtime offers, including modes that reduce native permission prompts.
Permission requests that reach Poly show contextual details and offer only single-use decisions.
Opaque requests are denied.
The bridge uses Pi's tools; managed Pi tool calls require interactive approval.

## Human input

One shared input check covers both Claude modes.
It requires Pi's interactive input source and a terminal UI.
ACP consumes that input for one prompt.
Default catch-up prepends a bounded selection of earlier user and assistant text and tool names from the current Pi branch.
It excludes system prompts, thinking, images and tool output bodies.
Pi converts `!` commands and their output, and extension conversation messages, into user text, so catch-up includes them; Pi excludes `!!` commands.
For ACP, set `context.catchUp` to `false` to send only your typed text.
Remembered model listing does not start a runtime.
Claude first-prompt startup requires confirmation before its runtime is opened or restored.
Enabled Codex ACP and Gemini accept generated input and start without that confirmation.
Interactive Codex starts in `read-only`.
A launcher-owned Codex ACP delegate starts in `workspace-write`, using the same parent-PID and result-marker check as result capture.
Interactive Gemini starts in `default`.
A launcher-owned Gemini delegate starts in `auto` using the same launch check.
Antigravity [documents Auto](https://antigravity.google/docs/cli/headless#permissions-in-headless-mode) as permitting workspace edits and safe commands, with approval for outside-workspace writes and risky or irreversible actions.
Gemini's `auto` can run network commands without Codex's `workspace-write` approval, as shown by the [live delegate checks](herdr.md#hand-a-task-to-another-model).
Native permission settings determine which actions ask.
Poly does not change Antigravity settings or permission rules and never passes `--dangerously-skip-permissions`.
Permission requests use the shared contextual single-use approval UI.
The bridge may continue Pi tool results within that human-initiated turn.
Turn completion, model changes and session changes clear the authorization.
Generated handoffs only populate the editor.
Automatic compaction, retries and cache warming remain disabled in the managed profile.
Manual compaction requires a confirmed MemPalace checkpoint and is unavailable for both Claude modes.

Trusted native Pi extensions execute with the host process's privileges.
Poly does not sandbox that code.
Native Pi owns project trust and resource loading.
The isolated profile requires an explicit trust acknowledgment before loading installed executable resources through the managed launcher.
Terminal automation outside Pi can look like interactive input; [Herdr helper selection](herdr.md) remains an operator responsibility.

## Removed execution guarantees

Poly has no worker runtime, worker tools, sandbox or review gate.
`poly delegate` starts an ordinary child Poly session through Herdr, with native Pi tools and your user permissions.
There is no Bubblewrap execution path.
Native runtimes and Pi tools act in the selected project with your user permissions.
Herdr does not replace the removed sandbox or reviewed-integration gate.
Old task files and Git worktrees are left on disk for manual inspection.

## Context

Pi owns conversation history.
MemPalace is optional project knowledge storage.
Reviewed handoffs preserve provenance and uncertainty.
Known secret patterns are screened before checkpointing; this does not detect every confidential value.
You review a handoff before saving it or submitting it to another model.
Provider-private execution state is not a shared-memory artifact.

## Herdr delegation

Only `poly delegate` sends terminal input, and only to the new pane it created.
The state reporter sends no terminal input.
Delegation targets are `openai-codex`, `codex-acp`, `antigravity-acp`, `kimi-coding` and `zai`, with activation and coding-plan policy checks.
Both Claude modes are refused as targets.
A delegated child cannot use this command to start more children while its delegate-result environment marker is present.
That marker is a recursion guard, not an operating-system sandbox.
Tasks are passed to `herdr agent prompt` as one argument without a shell.
Launch arguments are shell-quoted for `herdr pane run`.
No task is submitted while startup reports blocked.
Delegate records and answer files stay under the profile's `delegates` directory.
Result capture requires launcher parent-PID provenance and rejects symlink paths.
It writes text blocks only, with an atomic rename and mode `0600`.
These local answers may contain confidential model output; the Herdr state reporter does not transmit them.
