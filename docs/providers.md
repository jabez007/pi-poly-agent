# Providers

| Provider ID       | Execution                                       | Authentication                                                |
| ----------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| `openai-codex`    | Native Pi provider                              | Pi-managed ChatGPT OAuth                                      |
| `codex-acp`       | Codex App Server through the pinned ACP adapter | Native Codex login                                            |
| `kimi-coding`     | Native Pi provider                              | Pi-managed OAuth; coding-plan keys require `kimiApiKey: true` |
| `zai`             | Native Pi provider                              | Coding-plan key; requires `zaiCodingPlan: true`               |
| `claude-acp`      | Claude Code through the pinned ACP adapter      | Native Claude Code login                                      |
| `claude-bridge`   | Opt-in `pi-claude-bridge`                       | Native Claude Code/SDK authentication                         |
| `antigravity-acp` | Official `agy acp`                              | Cached native Google login                                    |

For Pi-managed logins, use `/login`. Set `kimiApiKey` or `zaiCodingPlan` to `true` only if you intend to use the corresponding coding-plan key.
Use `/model` to select a model.
For a model listed by both providers, choose `openai-codex/<id>` for Pi's loop or `codex-acp/<id>` for Codex's loop.
Poly does not substitute another provider after a failure.

## Configure the native runtimes

Start with the `poly.json` that `poly bootstrap` creates in your profile, normally `~/.poly/agent/poly.json`.
This example leaves the optional runtimes off. Merge only the changes you need.

```json
{
	"version": 1,
	"claude": { "enabled": false, "mode": "acp" },
	"google": { "enabled": false },
	"codex": { "enabled": false },
	"acpAgents": {},
	"kimiApiKey": false,
	"zaiCodingPlan": false,
	"context": { "catchUp": "ask" },
	"execution": { "codexReadOnly": false },
	"memory": { "enabled": false, "sharedWings": [], "contextBudget": 12000 }
}
```

Set the runtime's `enabled` flag to `true` to use it.
Use Pi's `/reload` after editing configuration.
Executables come from `PATH` unless you set an absolute `claude.path`, `codex.path` or `google.path`.
Poly does not check executable checksums or review revisions.

On Linux x64, the bundled Codex platform package occupies about 429 MiB, and npm installs it even when Codex ACP is disabled.

### Sign in and discover models

Sign in from your shell. Enable the agent in `poly.json`, then run `/reload` and its discovery command inside Pi.

| Agent       | Shell               | Profile setting                                  | Pi                      |
| ----------- | ------------------- | ------------------------------------------------ | ----------------------- |
| Codex       | `codex login`       | `codex.enabled`                                  | `/poly-codex-discover`  |
| Claude Code | `claude auth login` | `claude.enabled` with `claude.mode` set to `acp` | `/poly-claude-discover` |
| Gemini      | `agy`, then sign in | `google.enabled`                                 | `/poly-google-discover` |

Use `/model` to select a discovered model. If you still see a placeholder, press Tab to switch from scoped to all models.
Poly saves model IDs and names by provider in the profile's `acp-models.json`.
After discovery you can select a remembered model without starting the agent.
Your next input starts or restores its session without a separate startup confirmation.

The [Antigravity ACP documentation](https://antigravity.google/docs/ide/extensions/acp/) describes reuse of cached native credentials.
Poly does not start client-side login, Console login or provider-routing methods for these adapters.
Missing native login produces guidance naming the native login command.
Codex ACP requires the adapter's `auth.status` capability.
Only an `authenticated` status permits a session.
An initial `unknown` status gets up to five seconds to finish loading before Poly refuses startup.

### Startup modes and recovery

ACP tool activity appears in the status line. Only assistant text contributes to a delegate answer.
The native runtime controls reasoning effort. Pi's thinking selector does not change it.

Claude ACP, Codex ACP, and Gemini accept interactive or generated prompts. You can also select them as `poly delegate` targets.
Poly consumes each prompt once. Switching models or sessions clears pending input.
If you see "No new prompt is available to send to this runtime", check the selected model before entering a new prompt.

Interactive Codex starts in `read-only`.
Launcher-owned Codex ACP children start in `workspace-write` for an `auto` or `full` parent ceiling, and `read-only` for `ask` or `edits`.
Both modes send approval requests to the shared single-use permission UI.
Poly uses the configured `codex` executable through `CODEX_PATH`, rather than the adapter's bundled fallback executable.

Interactive Gemini uses `default`.
Launcher-owned Gemini delegates use `auto` for an `auto` or `full` parent ceiling, `accept-edits` for `edits`, and `default` for `ask`.
The Gemini runtime must offer the requested mode or startup fails. For example, a child with an `auto` ceiling needs the `auto` mode.
The live check with `agy` 1.5.21 offered `default`, `accept-edits`, `auto`, and `plan`.
Antigravity's [auto mode documentation](https://antigravity.google/docs/cli/headless#permissions-in-headless-mode) describes workspace edits and safe commands as automatic, with approval for outside-workspace writes and risky or irreversible actions.
Gemini's `auto` can run network commands without Codex's `workspace-write` approval, as shown by the [live delegate checks](herdr.md#hand-a-task-to-another-model).
Native permission settings determine which actions ask.
Poly forwards the requests that `agy` emits.

If your remembered selection is absent from discovery, Poly registers the new list and asks you to choose again with `/model` without sending the prompt.
The discovery commands remain available, including their `new` argument for explicitly starting a fresh session.
If `session/load` fails or is unavailable, Poly reports the relevant discovery command with `new`.
Pi history and saved handoffs remain available.

## Choose what to share with an ACP agent

Catch-up adds selected earlier turns from the current Pi branch to your prompt.
The `context.catchUp` setting applies to Claude ACP, Codex ACP, Gemini, and profile-configured ACP agents.

| Setting           | What Poly sends                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `"ask"` (default) | Poly asks once per runtime on a branch when the prompt follows earlier turns. Closing the dialog records **No**. |
| `true`            | Poly includes eligible history for every ACP runtime without asking.                                             |
| `false`           | Poly omits earlier turns for every ACP runtime.                                                                  |

With `"ask"`, Poly uses the most recent choice for the selected runtime on the current branch.
If no UI is available and no choice is recorded, Poly sends only the new prompt and records nothing.
A recorded choice also applies without a UI, but a required preview needs the interactive Pi TUI.

Profiles created from v0.8.0 through v0.18.0 defaulted to `"catchUp": true`.
Upgrades preserve explicit settings. Set `context.catchUp` to `"ask"` to choose for each runtime.

With `"ask"`, `/poly-catch-up` shows the choice for the current runtime, and `/poly-catch-up on` or `/poly-catch-up off` changes it.
With that same setting, `/poly-catch-up review` includes eligible history and previews the complete outgoing text on every turn.
If you set `context.catchUp` to `true` or `false`, the command reports the profile setting and cannot override it.
Poly also previews [expanded interactive skills and templates](pi-ecosystem.md#use-a-personal-or-team-collection) even with catch-up off.
Submit the preview unchanged to approve. Pi displays tabs as spaces, normalizes line endings and trims outer whitespace on submit.
Poly accepts that rendering and sends the original text. Other edits, pressing Escape or running without a Pi TUI cancel delivery.
Pi may still keep the canceled turn in local history. Check the next preview or switch catch-up off before continuing.
A choice does not erase what a native runtime already received.

### What the history includes

The labelled history block is limited to 16,000 UTF-8 bytes, including labels and omission counts.
It includes user and assistant text and tool-call names.
It excludes system prompts, thinking, images, tool output bodies and Poly custom entries.
Pi converts `!` commands and their output, and extension conversation messages, into user text, so catch-up includes them; Pi excludes `!!` commands.
Selection keeps the first missed user message and newest turns, with labelled excerpts when a historical turn is too large.
The block reports how many earlier turns were omitted.
Your submitted text follows unchanged and is never shortened for history.
A new ACP session receives selected context from the whole branch.
A restored or already-used session receives only turns after that provider's last non-error assistant message.

### Send a handoff you reviewed

1. Run `/handoff` to edit and confirm a summary. Pi keeps it in the current branch.
2. Switch models with `/model`. To send just the summary to an ACP agent, turn off catch-up for that destination first.
3. Run `/handoff-use` to put the summary in the editor. Check the text before you submit it.

A handoff works without MemPalace. If you enable memory, `/memory-save` asks before saving the handoff in the [selected wing](#choose-a-mempalace-wing).

## Compact Pi history

Run `/compact` in the Pi TUI after a complete turn. Poly requires enabled MemPalace and a confirmed checkpoint.
Pi retains its own summarizer for native models. The Claude bridge does not support compaction.

For an ACP agent, Poly uses a reviewed handoff as the summary. The agent receives no summary request and keeps its own context.

1. Poly checks for a reviewed handoff on this branch that covers the turns to replace and matches the selected wing. If none qualifies, the handoff editor opens. The draft includes the last request, two recent replies marked unverified, and sections from the previous handoff.
2. If the editor opens, review the draft and confirm it contains no sensitive information.
3. Check the destination wing and confirm the MemPalace checkpoint. After a successful save, Poly adds any newly reviewed handoff immediately before Pi's compaction entry.

Canceling the editor or either confirmation saves nothing. Pi displays "Compaction cancelled".
If Poly refuses an edit or cannot save the checkpoint, it explains why and leaves the history intact.

## Switch conversation branches

ACP `/tree` navigation with a summary uses a covering handoff from the portion being left, after the common ancestor.
Otherwise it opens the same handoff editor on the branch you are leaving.
Canceling the editor or its confirmation cancels navigation.
The reviewed Markdown becomes the branch summary without recording or caching a new handoff or saving a MemPalace checkpoint.
The handoff covers the whole session up to its review, so it repeats context already present in the shared branch.
Pi keeps the abandoned branch in the session file.
Pi wraps the summary in its usual branch-summary preamble when preparing model context.
That text can enter the next ACP model's bounded catch-up when catch-up is enabled.
Metadata-only navigation needs no review.
Native Pi models keep Pi's branch summarizer.
The Claude bridge refuses summarized navigation; it can navigate without a summary.

After `/tree` navigation, `/handoff-use` and `/memory-save` use the handoff on the selected branch.
Poly discards pending input and closes the live ACP connection. Changing Pi branches cannot rewind an external conversation.

- **No saved binding.** The next prompt starts a fresh native session. Catch-up can include history from the new branch.
- **Saved binding.** The native conversation may contain turns from the branch you left. Run the runtime's discovery command with `new` for a fresh session, or without `new` to keep that conversation.

Poly records a pending choice on the branch. If discovery fails, reloading or reopening the branch still requires a successful discovery before prompting.
If you switch branches during discovery, Poly cancels startup without saving the abandoned binding or sending a prompt. Run discovery again on the new branch.

## Choose a MemPalace wing

With `memory.enabled` set to `true`, Poly searches an existing MemPalace installation at session start and when you select a model.
Use `/memory-recall` with an optional query to search again. `/memory-show` previews the retrieved text.
`/handoff-use` prefers the branch's reviewed handoff and uses recalled text only when no handoff is available.

Run `/memory-project` to see the checkpoint wing, additional read wings, hashed ID and repository name.
The preview works with memory disabled and makes no MemPalace requests.

By default Poly hashes the absolute common Git directory, so linked worktrees share a wing.
Set `memory.identity` to `"repository"` to use the primary checkout's directory name across a profile.
Poly lowercases the name and replaces spaces and hyphens with underscores, so `pi-poly-agent` becomes `pi_poly_agent`.
With `git init --separate-git-dir`, the primary checkout uses its own name. From a linked worktree, Git may expose only the metadata directory. Poly then falls back to the hash. Use the mapping below to give both checkouts the same wing.
Outside Git, Poly uses the current directory.

Wing names must start with a lowercase ASCII letter. Up to 100 lowercase ASCII letters, digits, or underscores can follow.
If the normalized name is empty, too long, or invalid, Poly uses the hashed ID.
For example, `123-app` falls back to its hash because the name starts with a digit.
Repositories that select the same wing share memory.

To link just one project, keep the hashed default and replace the sample key below with its hashed ID from `/memory-project`.
Merge this `memory` section into the profile's `poly.json`.

```json
{
	"memory": {
		"enabled": true,
		"sharedWings": [],
		"projects": {
			"pi_0123456789abcdef0123": { "wing": "pi_poly_agent", "readHashed": true }
		}
	}
}
```

An explicit mapping takes precedence over `identity`.
Mapped names and `sharedWings` follow the same naming rule.
With `readHashed` enabled, only this project also searches its old hashed wing.
Every project using the profile also searches `sharedWings`.
New saves go to the selected wing. Poly never copies or deletes old records.
After `/reload`, check `/memory-project` and review `/handoff` again before saving to a different wing.

## Profile-configured ACP agents

`acpAgents` in the Poly profile's `poly.json` configures local ACP commands.
Entries default to off and use the provider ID `acp-<id>`.
IDs contain up to 32 lowercase letters, digits and hyphens and start with a letter.
Poly refuses IDs that collide with a built-in provider.
Each entry accepts `enabled`, `command` and optional `args`.
The command is a plain name on `PATH` or an absolute path.
Arguments are literal strings passed without a shell.
Project configuration cannot add these commands.
`poly doctor` checks whether each configured command resolves without running it.

Use `/poly-acp-discover <id>` to start an enabled agent and remember its models.
Use `/poly-acp-discover <id> new` to explicitly open a fresh session instead of restoring its saved binding.
An agent that reports no model options gets one model named `default`.
Remembered models appear under `acp-<id>` at launch.
If the scoped picker still shows a placeholder, press Tab in `/model` to see all models.
Selected agents start on their next input without confirmation.
They use the same text catch-up, single-use permission dialog and reviewed-handoff compaction as the built-in ACP runtimes.
Poly does not start login or call `authenticate` for them.
If an agent reports authentication required during session creation, Poly asks you to sign in with the agent's own command and retry discovery.

Poly leaves the session's reported mode unchanged and sends no startup `session/set_mode` request.
A generic ACP pane always has permission level `ask` for the parent ceiling.
Generic ACP agents cannot be `poly delegate` targets in this release.
Their own configuration controls authentication, billing, tools and permissions.
The built-in runtime billing-variable guards do not apply to generic agents.

### OpenCode

Poly was tested with OpenCode 1.18.29 and its `opencode acp` command.
Add this entry to your profile's `poly.json`:

```json
{
	"acpAgents": {
		"opencode": { "enabled": true, "command": "opencode", "args": ["acp"] }
	}
}
```

Run `/poly-acp-discover opencode`, then select an `acp-opencode` model with `/model`.
The tested session reported no modes.
In the live check, `opencode/big-pickle` created a workspace file and ran `cat` without asking.
OpenCode's own configuration decides which actions ask.
Its [ACP documentation](https://opencode.ai/docs/cli/acp/) describes its own agent loop, project configuration and MCP servers.
Poly runs that loop rather than supplying Pi's tools.

Pi 1.7.0 also has native `opencode` and `opencode-go` providers for OpenCode-hosted models.
Poly's profile permits them, but its default model scope does not include them.
After configuring their authentication in Pi, press Tab in `/model` to see all models.
Choose a native provider for Pi's tools and loop, or `acp-opencode` for OpenCode's tools, configuration and MCP servers.

## Claude modes

`claude.mode` defaults to `acp`.
ACP leaves Claude Code's tools, system prompt and user/project/local settings with the native runtime.
Poly sends no tool or system-prompt override.
Session creation and restoration send only the `_meta` option that disables bypass availability.
Interactive Claude ACP selects `default` before prompting on a newly opened or restored session.
Launcher-owned Claude ACP delegates use the [parent ceiling](herdr.md#hand-a-task-to-another-model): `default` for `ask`, `acceptEdits` for `edits`, and `auto` then `acceptEdits` for `auto` or `full`.
For an `auto` or `full` ceiling, startup fails if neither `auto` nor `acceptEdits` is available.
The adapter can also replace `auto` with `acceptEdits` for an unsupported model.
Poly records native mode updates, and `/poly-claude-mode` shows the current mode.
`/poly-claude-mode` lets you select any mode that session offers while it is idle.
A failed mode-change request closes the ACP connection but keeps the saved session binding.
Your next Claude ACP input attempts to restore that session and apply its startup mode again.
If restoration fails, use `/poly-claude-discover new` to start a fresh session.
Bypass permissions are not offered in Claude ACP sessions.
Auto availability remains controlled by the native runtime.

The bridge loads only when `claude.enabled` is true and `claude.mode` is `bridge`.
It uses Pi's agent loop and tools through the upstream bridge.
The pinned bridge appends Pi's system prompt to its Claude Code preset.
Its `claude-bridge.json` in the profile retains `provider.plan` and `provider.longContextExtraUsage` as billing choices.
They default to `pro` and `false`.
Poly writes the resolved executable into `provider.pathToClaudeCodeExecutable` as launcher plumbing.
Bridge startup replaces the file with those three fields; other historical options no longer apply.
Account-level Extra Usage and native account settings remain your responsibility.

Anthropic's [legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance) describes conditions for hosting unmodified Claude Code and restrictions on credential handling.
[Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) distinguishes plan-authenticated usage from API-key usage.
These statements do not establish Anthropic approval of either Pi integration.

## Billing environment guards

Poly checks the following nonempty variables when preparing or requesting the corresponding runtime.
A bridge startup refusal locks only the bridge and leaves Poly's other providers and commands available.
Bridge startup refusals include billing environment overrides and an unavailable `claude` executable.
Invalid `plan` or `longContextExtraUsage` values also lock the bridge.
Configuration refusals include symlinked paths, unreadable or malformed configuration, and filesystem inspection or write errors.
The bridge package is not imported when startup refuses.
Models show `[off]` when the bridge is disabled or unselected.
An enabled bridge with a startup refusal shows `[locked]`.
It checks both inherited and per-request environments.
Diagnostics show names rather than values.

| Runtime             | Refused variables                                                                                                                                                                   | Source                                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Claude, either mode | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_CUSTOM_HEADERS`, `ANTHROPIC_PROFILE`, `ANTHROPIC_FEDERATION_RULE_ID`                                  | [Claude environment reference](https://code.claude.com/docs/en/env-vars)                                                        |
| Claude, either mode | `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`, `CLAUDE_CODE_USE_MANTLE`, `CLAUDE_CODE_USE_ANTHROPIC_AWS`, `CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD` | [Claude environment reference](https://code.claude.com/docs/en/env-vars)                                                        |
| Gemini              | `GEMINI_API_KEY`, `GOOGLE_GEMINI_BASE_URL`, `AGY_ADC_AUTH`                                                                                                                          | [Antigravity authentication](https://antigravity.google/docs/install/)                                                          |
| Gemini              | `GOOGLE_API_KEY` is refused defensively; the current CLI documents that it ignores this variable                                                                                    | [Antigravity authentication](https://antigravity.google/docs/install/)                                                          |
| Codex ACP           | `CODEX_API_KEY`, `OPENAI_API_KEY`, `MODEL_PROVIDER`, `DEFAULT_AUTH_REQUEST`, `CODEX_CONFIG`                                                                                         | [Codex ACP 2.12.1 runtime options](https://github.com/agentclientprotocol/codex-acp/blob/v2.12.1/README.md#runtime-options)     |
| Codex ACP           | `CODEX_ACCESS_TOKEN`, `OPENAI_FEDERATION_RULE_ID`, `OPENAI_IDENTITY_TOKEN_FILE`                                                                                                     | [Codex authentication environment](https://learn.chatgpt.com/docs/config-file/environment-variables#authentication-and-network) |

During the v0.6.1 review, the [Claude environment reference](https://code.claude.com/docs/en/env-vars) did not document `CLAUDE_CODE_USE_GATEWAY` or `ANTHROPIC_UNIX_SOCKET`.
Neither variable is included in this guard.

Proxy variables, `NODE_OPTIONS`, `LD_*` and unrelated-provider variables are not refused by this guard.
Codex documents `openai_base_url` in native configuration rather than a current public base-URL environment override; see [advanced configuration](https://learn.chatgpt.com/docs/config-file/config-advanced#config-and-state-locations).
Native settings can also affect authentication and billing; Poly no longer preflights them.
The login check does not attest an account's subscription plan.

Only the Claude bridge requires direct interactive Pi input.
`/handoff-use` only prepares editor text; you submit it yourself.
See [security limits](security.md) and [Herdr helper restrictions](herdr.md).
