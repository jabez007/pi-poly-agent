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

Use Pi's `/login` for native providers.
Use `/model` to select a model.
For a model listed by both providers, choose `openai-codex/<id>` for Pi's loop or `codex-acp/<id>` for Codex's loop.
Poly does not substitute another provider after a failure.

## Configure the native runtimes

Edit `poly.json` in your profile, `~/.poly/agent/poly.json` by default:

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

Run `codex login` yourself before Codex discovery.
Run `claude auth login` yourself before Claude discovery.
Run `agy` yourself and sign in before Gemini discovery.
Poly's live Gemini checks used official `agy` 1.5.21.
Its ACP session offered `default`, `accept-edits`, `auto` and `plan`.
A runtime whose ACP session does not offer `auto` cannot start Gemini delegates.
When that mode is missing, Poly reports:

> ACP session initialization failed. Check the executable, native login and requested mode "auto".

The [Antigravity ACP documentation](https://antigravity.google/docs/ide/extensions/acp/) describes reuse of cached native credentials.
Poly does not start client-side login, Console login or provider-routing methods for these adapters.
Missing native login produces guidance naming the native login command.
Codex ACP requires the adapter's `auth.status` capability.
Only an `authenticated` status permits a session.
An initial `unknown` status gets up to five seconds to finish loading before Poly refuses startup.

Run `/poly-claude-discover` to discover Claude models after enabling Claude ACP.
Run `/poly-google-discover` to discover Gemini models after enabling `google`.
Run `/poly-codex-discover` to discover Codex models after enabling `codex`.
If `/model` still shows the placeholder after Claude, Codex or Gemini discovery, press Tab to switch from scoped to all models and select a discovered model without relaunching.
Successful discovery remembers only model IDs and names in the profile's `acp-models.json`, keyed by provider.
Enabled ACP providers register remembered models for `/model` at launch without starting a runtime.
Enabled Claude ACP, Codex ACP and Gemini start or restore on their next input without startup confirmation.
Claude ACP, Codex ACP and Gemini accept generated input and `poly delegate` targets as well as interactive prompts.
If ACP is called without a fresh input, after consuming it or after a session or model change clears it, Poly reports "No new prompt is available to send to this runtime."
Interactive Codex starts in `read-only`.
Launcher-owned Codex ACP children start in `workspace-write` for an `auto` or `full` parent ceiling, and `read-only` for `ask` or `edits`.
Both modes send approval requests to the shared single-use permission UI.
Poly uses the configured `codex` executable through `CODEX_PATH`, rather than the adapter's bundled fallback executable.
Interactive Gemini uses `default`.
Launcher-owned Gemini delegates use `auto` for an `auto` or `full` parent ceiling, `accept-edits` for `edits`, and `default` for `ask`.
The ACP runtime must offer the selected mode or startup is refused.
Antigravity's [auto mode documentation](https://antigravity.google/docs/cli/headless#permissions-in-headless-mode) describes workspace edits and safe commands as automatic, with approval for outside-workspace writes and risky or irreversible actions.
Gemini's `auto` can run network commands without Codex's `workspace-write` approval, as shown by the [live delegate checks](herdr.md#hand-a-task-to-another-model).
Native permission settings determine which actions ask.
Poly forwards the requests that `agy` emits.
If your remembered selection is absent from discovery, Poly registers the new list and asks you to choose again with `/model` without sending the prompt.
The discovery commands remain available, including their `new` argument for explicitly starting a fresh session.
If `session/load` fails or is unavailable, Poly reports the relevant discovery command with `new`.
Pi history and saved handoffs remain available.

ACP catch-up adds earlier turns in the current Pi branch to your prompt for Claude, Codex, Gemini or a configured agent.
`context.catchUp` decides when it runs:

- `"ask"`, the default for new profiles and for profiles without `context.catchUp`, asks before the first prompt to each runtime on a branch that already has turns, even if that runtime saw them already. Poly records the answer for that runtime on that branch and does not ask again there. Closing the dialog records No. Without a UI, Poly can't ask. It applies a choice already recorded for that runtime on the branch, and otherwise sends only your text and records nothing.
- `true` sends catch-up to every ACP runtime without asking.
- `false` never sends it.

Profiles created from v0.8.0 through v0.18.0 have `"catchUp": true` in `poly.json`; change it to `"ask"` to choose for each runtime.
An older profile without the setting sent catch-up before v0.18.1 and now asks.
With `"ask"`, `/poly-catch-up` shows the choice for the current runtime, and `/poly-catch-up on` or `/poly-catch-up off` changes it.
Use `/poly-catch-up review` to include eligible history and preview the complete outgoing text on every turn.
Submit the preview unchanged to approve. Pi displays tabs as spaces, normalizes line endings and trims outer whitespace on submit.
Poly accepts that rendering and sends the original text. Other edits, pressing Escape or running without a Pi TUI cancel delivery.
Pi may still keep the canceled turn in local history. Check the next preview or switch catch-up off before continuing.
A choice does not erase what a native runtime already received.
The labelled history block is limited to 16,000 UTF-8 bytes, including labels and omission counts.
It includes user and assistant text and tool-call names.
It excludes system prompts, thinking, images, tool output bodies and Poly custom entries.
Pi converts `!` commands and their output, and extension conversation messages, into user text, so catch-up includes them; Pi excludes `!!` commands.
Selection keeps the first missed user message and newest turns, with labelled excerpts when a historical turn is too large.
The block reports how many earlier turns were omitted.
Your submitted text follows unchanged and is never shortened for history.
A new ACP session receives selected context from the whole branch.
A restored or already-used session receives only turns after that provider's last non-error assistant message.
`/handoff`, `/handoff-use` and `/memory-save` remain available for curated context.

Manual ACP `/compact` requires MemPalace and a complete turn.
If no reviewed handoff covers everything being replaced that Pi sends to the model, Poly opens the handoff editor during the command.
The draft contains your last request, the last two assistant replies marked unverified and the previous handoff's completed work, decisions, questions, files and facts.
Edit the draft before keeping it.
The editor uses the same sensitive-content confirmation as `/handoff`.
A current handoff skips the editor.
After the checkpoint confirmation and successful MemPalace save, Poly records a newly reviewed handoff immediately before Pi's compaction entry.
Canceling the editor or either confirmation appends nothing and saves nothing.
Poly uses the reviewed Markdown as the compaction summary without prompting the runtime.
Other unmet requirements retain the ACP requirements message without opening the editor.
It names an interactive manual `/compact`, a complete turn and enabled MemPalace.
Canceling the editor or either confirmation adds no Poly notice.
An invalid edit shows only Poly's "Checkpoint refused" notice.
A failed save reports that the MemPalace checkpoint could not be saved and nothing was compacted.
Pi also shows "Compaction cancelled" whenever the hook cancels manual compaction.
Split-turn ACP compaction remains refused.
Compaction shortens Pi's local history and catch-up context; the native ACP session keeps its own context.
Native Pi models keep Pi's summarizer, and the Claude bridge remains refused.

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

After any `/tree` navigation, `/handoff-use` and `/memory-save` use the handoff saved on the new branch, and a prompt accepted before navigation is discarded.
A native ACP runtime cannot rewind its conversation, so Poly closes the live ACP session.
If the new branch has no saved ACP binding, the next prompt starts a fresh native session, and catch-up, when enabled, sends the new branch's history.
If the new branch has a saved binding, that native conversation may include turns from the branch you left.
Poly saves the pending choice in the Pi branch. Reloading or reopening that branch still requires a successful discovery before the next prompt.
ACP tool activity appears in the status line. Only assistant text contributes to a delegate answer.
The next prompt is not sent until you run the discovery command with `new` for a fresh native session, or without it to keep the saved conversation.
If that command fails to start the runtime, prompts stay refused until a later run succeeds.
Navigating with `/tree` while that command is still starting the runtime stops the start without saving the abandoned session's binding or sending a prompt; run the command again on the new branch.

The Pi thinking selector is not mapped to ACP reasoning effort; the native runtime keeps its own reasoning configuration.

## Choose a MemPalace wing

Run `/memory-project` to see the checkpoint wing, additional read wings, hashed ID and repository name.
The preview works with memory disabled and makes no MemPalace requests.

By default Poly hashes the absolute common Git directory, so linked worktrees share a wing.
Set `memory.identity` to `"repository"` to use the primary checkout's directory name across a profile.
Poly lowercases the name and replaces spaces and hyphens with underscores, so `pi-poly-agent` becomes `pi_poly_agent`.
Outside Git, Poly uses the current directory. An empty normalized name falls back to the hash.
Repositories with the same normalized name will share memory.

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
Use a lowercase letter followed by up to 100 lowercase letters, digits or underscores for a mapped name.
With `readHashed` enabled, only this project also searches its old hashed wing.
In contrast, every project using the profile searches `sharedWings`.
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
Startup refuses if neither mode is offered.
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
