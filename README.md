# Pi Poly Agent

Pi Poly Agent lets you switch between coding agents in one [Pi](https://github.com/earendil-works/pi) terminal session.
You can run a model with Pi's tools or connect to Codex, Claude Code, or Gemini through the Agent Client Protocol (ACP).
Each ACP agent uses its own login, tools, permissions, and session. With the default settings, Poly asks before sharing earlier turns from your Pi conversation.

For parallel work, [Herdr](docs/herdr.md) gives each delegate a terminal pane and, optionally, a Git worktree.
From Pi, you can see who needs input, inspect changes, and ask a second agent to review the same checkout.

## Start a Pi session

Use Node.js 22.19.0 or later. If you already use Poly, check the [upgrade instructions](docs/troubleshooting.md#upgrade-an-existing-poly-profile) first.

Run these commands in the project you want to work on.

```bash
npm install --global --ignore-scripts @jabez007/pi-poly-agent
poly bootstrap
poly doctor
poly launch
```

`poly bootstrap` creates a profile in `~/.poly/agent` and keeps existing settings and logins.
`poly doctor` reports setup problems without starting a model.
`poly launch` opens Pi in the current directory. You can also pass `--project /path/to/project`.

1. In Pi, run `/login` to sign in to a Pi provider, or [connect an external agent](#connect-an-external-agent).
2. Run `/model` to select a model. For example, `openai-codex` runs in Pi and `codex-acp` runs in Codex.
3. Run `/poly-status` to check the active model, permissions, and reported usage. Try `/poly-footer on` to keep them visible.

You can use a single session without Herdr, MemPalace, or an orchestration package.
For a separate profile, set `PI_POLY_PROFILE` before bootstrap or pass `--profile /path/to/profile` to each command.
To try changes that have yet to reach npm, [run from a checkout](docs/pi-ecosystem.md#run-from-a-checkout).

## Connect an external agent

These integrations are off by default. Sign in from your shell, then edit [the corresponding setting](docs/providers.md#configure-the-native-runtimes) in your profile's `poly.json`.
Back in Pi, run `/reload` and the discovery command for that agent. Choose a model with `/model`.

| Agent                  | Sign in from the shell | Set to `true`    | Discover in Pi          |
| ---------------------- | ---------------------- | ---------------- | ----------------------- |
| Codex                  | `codex login`          | `codex.enabled`  | `/poly-codex-discover`  |
| Claude Code            | `claude auth login`    | `claude.enabled` | `/poly-claude-discover` |
| Gemini via Antigravity | `agy`                  | `google.enabled` | `/poly-google-discover` |

Poly remembers discovered models. When you select one, the next prompt starts or restores the external session.
With [catch-up set to `"ask"`](docs/providers.md#choose-what-to-share-with-an-acp-agent), you can change what each agent receives on the current branch.
Use `/poly-catch-up review` to preview each transfer, or `/poly-catch-up off` to send only the new prompt.
For a summary you can edit, prepare `/handoff` and use `/handoff-use` to place it in the editor.

See [provider settings](docs/providers.md) for Kimi, Z.AI, the optional Claude bridge, and other local ACP agents such as OpenCode.
Run `poly runtimes` in the shell to inspect [configured capabilities](docs/runtime-capabilities.md) without starting an agent.

## Delegate and review a task

Start `poly launch` in a [Herdr pane](docs/herdr.md#set-up-the-poly-command).
Start with a clean checkout and pause other writers so you can distinguish the delegate's edits.

1. Run `/poly-delegate`. Pick a specialist if prompted, or select **General purpose**. Choose a model. Enter a new branch name for a separate Git worktree, or leave it blank to share your checkout.
2. Describe the task and confirm the destination. The delegate runs in a new pane. A worktree does not limit filesystem access.
3. Open `/poly-agents` to inspect progress. Focus a blocked pane to answer a question or approve a tool. Use `/poly-agents watch` for notifications.
4. When the answer arrives, inspect the Git changes. Choose **Send follow-up** to continue with the same agent or **Delegate a review** to start a separate conversation in that checkout.

For shell commands, see [delegate a task](docs/herdr.md#hand-a-task-to-another-model) and [recover an interrupted assignment](docs/delegation-lifecycle.md#find-an-interrupted-assignment).
Poly keeps the answers and worktrees. You decide what to merge.

## Customize your setup

| Goal                                        | Guide                                                                                                                         |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Bring your own specialists                  | [Install or export profile Markdown files](docs/specialists.md) and preview them with `/poly-specialists`.                    |
| Add Pi skills, prompts, or extensions       | [Use Pi's resource system](docs/pi-ecosystem.md) and review code before granting trust.                                       |
| Share reviewed project knowledge            | [Preview a MemPalace wing](docs/providers.md#choose-a-mempalace-wing) with `/memory-project` before enabling memory.          |
| Run scripted or parallel workflows          | [Install optional pi-subagents](docs/optional-orchestration.md) and try the [example workflows](docs/reference-workflows.md). |
| Get a read-only Codex opinion from a script | [Enable `poly exec`](docs/optional-orchestration.md#use-the-command-independently) for a fresh Codex ACP session.             |

See [security limits](docs/security.md), [terminal review and recovery](docs/terminal-workflow.md), and [troubleshooting](docs/troubleshooting.md).
The [roadmap](docs/roadmap.md) records release changes, live checks, and remaining test gaps.

Licensed under [GPL-3.0-or-later](LICENSE).
