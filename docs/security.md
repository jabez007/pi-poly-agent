# Security limits

The [specialist execution policy guide](execution-policies.md) covers native child tools, unattended read-only execution, writer authorization, and policy differences between runtimes.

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
Interactive Claude ACP selects `default` before prompting.
Launcher-owned Claude ACP delegates cap startup at the parent pane's permission level.
They prefer `auto` then `acceptEdits` for an `auto` or `full` ceiling, `acceptEdits` for `edits`, and `default` for `ask`.
The native adapter may also select `acceptEdits` for a model without Auto support.
Native permission settings determine which actions ask.
A Claude ACP delegate in `auto` can write outside its workspace and use the network without asking, as shown by the [live delegate checks](herdr.md#hand-a-task-to-another-model).
You may explicitly choose any mode the runtime offers.
Claude ACP session metadata disables bypass availability without changing native settings.
Permission requests that reach Poly show contextual details and offer only single-use decisions.
Opaque requests are denied.
The bridge uses Pi's tools; managed Pi tool calls require interactive approval.

## Read-only tasks

The separate [`poly exec` command](optional-orchestration.md#permission-and-runtime-limits) requires `execution.codexReadOnly: true` and enabled Codex.
It always selects read-only mode, denies every ACP approval request, and treats a denied request as failed execution.
It cannot restore a session or select a writer policy. Ordinary interactive tools retain the approval behavior above.

## Profile-configured ACP agents

Poly reads `acpAgents` only from the selected Poly profile's `poly.json`.
It runs the configured command with your user permissions and inherited environment.
Arguments are passed directly without a shell.
A repository's project configuration cannot define these commands.
Poly sends no Pi tools, system prompt or terminal-auth capability to the agent.
It never calls `authenticate` or starts a login.
The agent owns its credentials, configuration and permission policy.
An agent can load its own project configuration and MCP servers, as [OpenCode documents](https://opencode.ai/docs/cli/acp/#sessions).
The built-in billing-variable guards do not cover generic agents.
Permission requests that reach Poly use its contextual single-use dialog.
Poly leaves the session's mode unchanged.
A generic ACP parent always has level `ask`, regardless of its reported mode.
It is refused as a delegate target.

## Human input

The Claude bridge requires Pi's interactive input source and a terminal UI.
ACP runtimes accept generated or interactive text and consume each fresh input once.
ACP catch-up prepends a bounded selection of earlier user and assistant text and tool names from the current Pi branch.
With the default `context.catchUp: "ask"`, Poly asks before the first prompt to each runtime that follows earlier turns, so a new destination receives earlier text only after you agree.
It excludes system prompts, thinking, images and tool output bodies.
Pi converts `!` commands and their output, and extension conversation messages, into user text, so catch-up includes them; Pi excludes `!!` commands.
For ACP, set `context.catchUp` to `false` to omit earlier turns, or use `/poly-catch-up off` for the current runtime.
With the default policy, `/poly-catch-up review` previews each outgoing ACP prompt including eligible history.
Review also applies to expanded interactive Pi skills and templates even with catch-up off.
The preview covers the text Poly sends. Native agents may read their own settings, instructions and session history.
Canceling delivery does not remove local Pi history.
Profiles created before v0.18.1 keep `"catchUp": true` until you change it.
Remembered model listing does not start a runtime.
Enabled Claude ACP, Codex ACP and Gemini accept generated input and start without startup confirmation.
Interactive Codex starts in `read-only`.
A launcher-owned Codex ACP delegate starts in `workspace-write` for an `auto` or `full` parent ceiling, and `read-only` for `ask` or `edits`.
Interactive Gemini starts in `default`.
A launcher-owned Gemini delegate starts in `auto` for an `auto` or `full` parent ceiling, `accept-edits` for `edits`, and `default` for `ask`.
Antigravity [documents Auto](https://antigravity.google/docs/cli/headless#permissions-in-headless-mode) as permitting workspace edits and safe commands, with approval for outside-workspace writes and risky or irreversible actions.
Gemini's `auto` can run network commands without Codex's `workspace-write` approval, as shown by the [live delegate checks](herdr.md#hand-a-task-to-another-model).
Native permission settings determine which actions ask.
Poly does not change Antigravity settings or permission rules and never passes `--dangerously-skip-permissions`.
Permission requests use the shared contextual single-use approval UI.
The bridge may continue Pi tool results within that human-initiated turn.
Turn completion, model changes and session changes clear the authorization.
Generated handoffs only populate the editor.
Automatic compaction, retries and cache warming remain disabled in the managed profile.
Manual compaction for native Pi models requires a confirmed MemPalace checkpoint.
Manual ACP compaction requires an interactive request, a complete turn and enabled MemPalace.
A covering handoff skips review; otherwise Poly opens the handoff editor within `/compact`.
The draft contains the last request, two assistant replies marked unverified and the previous handoff's sections.
Edit it before keeping it and confirming its sensitive content.
Only after checkpoint confirmation and a successful save does Poly append a new handoff and supply the compaction summary.
Canceling either confirmation or the editor appends nothing and saves nothing.
Other unmet requirements retain the ACP requirements message without opening the editor.
It names an interactive manual `/compact`, a complete turn and enabled MemPalace.
Canceling the editor or either confirmation adds no Poly notice.
An invalid edit shows only Poly's "Checkpoint refused" notice.
A failed save reports that the MemPalace checkpoint could not be saved and nothing was compacted.
Pi also shows "Compaction cancelled" whenever the hook cancels manual compaction.
Poly sends no summary request to the ACP runtime.
ACP compaction still refuses split turns.
It changes Pi's local history and catch-up context, not the native runtime's context.
The Claude bridge cannot be compacted.

ACP `/tree` summaries reuse a covering reviewed handoff or open the same editor on the branch being left.
Canceling that review cancels navigation.
Tree summaries send no runtime summary request and save no checkpoint or new handoff entry because Pi retains the abandoned branch.
The summary may repeat shared history because the handoff covers the whole session.
A branch containing only metadata needs no review.
The Claude bridge refuses summarized navigation and still requires direct input for prompts.
Navigation without a summary and native Pi branch summaries keep Pi's behavior.
After navigation, Poly reloads the reviewed handoff from the new branch and does not send the next ACP prompt to a saved native conversation until you choose a fresh or saved session.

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
Check [wing selection](providers.md#choose-a-mempalace-wing) before enabling repository names or shared reads. Two checkouts with the same normalized name can read and write the same wing.
Reviewed handoffs preserve provenance and uncertainty.
Known secret patterns are screened before checkpointing; this does not detect every confidential value.
You review a handoff before saving it or submitting it to another model.
Provider-private execution state is not a shared-memory artifact.

## Herdr delegation

Only `poly delegate` sends terminal input, and only to the new pane it created.
The state reporter sends no terminal input.
Delegation targets are `openai-codex`, `codex-acp`, `claude-acp`, `antigravity-acp`, `kimi-coding` and `zai`, with activation and coding-plan policy checks.
The Claude bridge is refused as a target.
Native targets are accepted at every parent level and start at `ask` because Poly requires approval for each Pi tool call.
Someone must approve those calls in the child pane before a native delegate can finish.
ACP targets use the [parent ceiling mappings](herdr.md#hand-a-task-to-another-model).
The ceiling is fixed at creation and does not constrain later mode choices by a person in the child pane.
A missing pane state file gives an outside caller `full`; unsafe or malformed state is refused.
Pane state and delegate ceilings are local policy, not an operating-system sandbox.
A delegated child cannot use this command to start more children while its delegate-result environment marker is present.
That marker is a recursion guard, not an operating-system sandbox.
Tasks are passed to `herdr agent prompt` as one argument without a shell.
The `/poly-delegate` editor accepts up to 65,536 bytes of plain text, rejects leading commands and checks for known secrets.
It includes a reviewed handoff only when selected. Check for private text before confirming.
Both the Poly and Herdr commands can expose task arguments to local process inspection. The child also saves its own Pi history.
Launch arguments are shell-quoted for `herdr pane run`.
No task is submitted while startup reports blocked.
`poly delegate list` reads validated records and queries Herdr state without sending input.
`poly delegate cancel` checks the recorded pane still runs `pi` or `poly`, then sends `pane close` to Herdr.
It preserves records, results and worktrees, and does nothing when an answer file already exists.
On Pi quit, Poly attempts to cancel unfinished delegates belonging to this pane and started after this process began.
It applies the same validated-record and current `pi`/`poly` identity checks as explicit cancellation.
Records, results and worktrees remain.
Reloads, session switches and turn aborts leave children running.
Herdr failures print a warning to stderr without throwing; quit-time requests each time out after 500 ms.
Forced termination may prevent cleanup, so use `/quit` for this behavior.
Delegate records and answer files stay under the profile's `delegates` directory.
Result capture requires launcher parent-PID provenance and rejects symlink paths.
It writes text blocks only, with an atomic rename and mode `0600`.
These local answers may contain confidential model output; the Herdr state reporter does not transmit them.
