# Run Poly in Herdr

The [terminal workflow guide](terminal-workflow.md) combines Neovim, Git review, optional specialist monitoring, and source recovery across runtimes.

Install Herdr using its [installation guide](https://herdr.dev/tui/docs/install/).
Custom resume commands require Herdr 0.9.2 or later, as described in [Add Herdr support to your agent](https://herdr.dev/tui/docs/add-herdr-support/).

## Set up the Poly command

`npm install --global @jabez007/pi-poly-agent` puts `poly` in your npm prefix's bin directory; keep that directory on `PATH`.
If you installed 0.17.0 or 0.17.1 as `pi-poly-agent`, run `npm uninstall --global pi-poly-agent` first, because both packages install `poly`.
From a checkout, run `npm run bootstrap` and `npm link` instead, and keep the checkout and its dependencies installed.

If you previously installed Herdr's official Pi integration in this profile, remove it to avoid competing state reporters:

```bash
PI_CODING_AGENT_DIR="$HOME/.poly/agent" herdr integration uninstall pi
```

If you chose another profile with `--profile` or `PI_POLY_PROFILE`, set `PI_CODING_AGENT_DIR` to that profile's path instead.

Herdr documents the uninstall command and profile override in [Integrations](https://herdr.dev/tui/docs/integrations/).
Poly's doctor warns when that integration file remains in the profile.

Start [Herdr](https://herdr.dev/tui/docs/quick-start/) and run Poly in a pane:

```bash
herdr
poly launch --project /absolute/path/to/your/project --trust-native-resources
```

Review executable Pi resources before acknowledging trust.
For another Poly profile, add `--profile /absolute/path/to/profile` or set `PI_POLY_PROFILE`.

## Restore a pane

Poly reports state only inside a Herdr TUI pane.
Poly reports as `pi` and shows `poly` through display metadata because Herdr 0.9.5's [`reconcile_reported_resume`](https://github.com/herdrdev/herdr/blob/v0.9.5/src/terminal/state.rs#L1995-L2009) drops a resume command whose agent differs from the detected Pi process.
Poly will report `poly` once Herdr keeps those commands.
For managed launches, it also reports a command that returns through `poly launch` with the project and Pi session file.
The command preserves a profile chosen with `--profile` or `PI_POLY_PROFILE`, and a `--trust-native-resources` choice.
Other launch flags such as `-e`, `--extension`, `--skill` and `--delegate-result` are not preserved, so restored panes start without those flags or delegate-result writing.
A restored Codex ACP pane therefore starts in interactive `read-only` mode.
A restored Gemini pane uses `default`.
Pi restores the recorded model when it is available with configured authentication, so the command does not override the model.
Herdr's [resume protocol](https://herdr.dev/tui/docs/add-herdr-support/#report-the-resume-command) describes replaying that command after a server restart.

After a Herdr restore, enabled Claude ACP, Codex ACP and Gemini start or restore on their next submitted input without startup confirmation.
The `/poly-claude-discover` and `/poly-google-discover` commands remain available.
Restoring Pi history does not reconnect those runtimes or send a prompt.

A plain Pi launch reports state without a Poly resume command.
Herdr refuses resume arguments containing apostrophes or control characters, more than 64 arguments, or more than 8 KiB in total.
Poly omits an invalid command and doctor warns about invalid project or profile arguments without naming the path.
If no resume command was reported, stop Pi and restart manually:

```bash
poly launch --project /absolute/path/to/project --session /absolute/path/to/session.jsonl --profile /absolute/path/to/profile --trust-native-resources
```

Herdr allows users to disable restoration with `resume_agents_on_restore = false`; see [Session state and restore](https://herdr.dev/tui/docs/session-state/).

## Check restoration

Use a separate named session, following Herdr's [integration check](https://herdr.dev/tui/docs/add-herdr-support/#check-your-integration):

1. Run `herdr --session poly-test`.
2. Run `poly launch --project /absolute/path/to/project` in a pane.
3. From another terminal, run `herdr session stop poly-test`.
4. Run `herdr --session poly-test` again.
5. Check that the pane returns through Poly to the same Pi session.

## Work in a separate worktree

Create a worktree for your own thread with Herdr's [worktree commands](https://herdr.dev/tui/docs/cli-reference/#worktrees):

```bash
herdr worktree create --cwd /absolute/path/to/project --branch my-change --base main
```

The response gives the workspace ID in `result.workspace.workspace_id` and checkout path in `result.worktree.path`.
`herdr worktree list --cwd /absolute/path/to/project` lists checkout `path` values and an `open_workspace_id` for each open workspace.
Select the new workspace's pane and run:

```bash
poly launch --project /absolute/path/to/checkout
```

With restoration enabled and a valid Poly resume command reported, Herdr restores this pane like one in the main checkout.
Herdr's [restore rules](https://herdr.dev/tui/docs/session-state/#native-agent-session-restore) apply across workspaces and tabs.
After saving your work and quitting Poly, remove the checkout with:

```bash
herdr worktree remove --workspace <workspace-id>
```

Removal leaves the branch and refuses a dirty checkout unless forced.

## Review changes

The optional [pi-git-diff](https://github.com/max-miller1204/pi-git-diff) 0.1.1 package is MIT licensed.
Install it into Poly's profile with:

```bash
poly pi install npm:pi-git-diff@0.1.1
```

This version loads with pinned Pi 1.7.0, and its `/diff` command does not clash with a Poly command.
Run `/diff` to inspect staged, unstaged and untracked Git changes.
It reads Git, so it also shows changes Claude Code, Codex and Gemini write through ACP.
Extensions that listen only to Pi's edit tools miss those ACP tool operations.
The viewer labels truncated patches and keeps reviewed marks only for the current viewer session.
Use `lazygit` or `git` in another Herdr pane for Git actions.
After committing with `lazygit` or `git`, open a pull request with [`gh pr create`](https://cli.github.com/manual/gh_pr_create).
No Poly review or integration gate is added.

## Undo a turn

The optional [pi-undo-redo](https://github.com/Yueby/pi-undo-redo) 0.1.4 package is MIT licensed.
Install it into Poly's profile with:

```bash
poly pi install npm:pi-undo-redo@0.1.4
```

After a turn using Pi's tools finishes, run `/undo` to restore its changed files and move Pi's conversation branch back.
Use `/redo` to reapply it.
In a Git repository, its Git snapshots capture changes made through Pi's Bash tool.
Version 0.1.4 does not detect Poly's ACP tool operations, so `/undo` can move the conversation back without reverting Claude Code's, Codex's or Gemini's files.
Inspect and revert those file changes with Git.
Ignored untracked files and oversized untracked files are excluded.
Outside Git, only paths touched by Pi's `write` and `edit` tools are covered, so ACP edits are not covered.
Install only one of `pi-undo-redo` and `@ian-pascoe/pi-git-checkpoints`, because both restore files on `/tree`.
Default snapshots live under `<profile>/state/pi-undo-redo` and retain file contents.
Run `/undo-cleanup` to prune older snapshot references while keeping the newest 256 and any still referenced by the current session.

When using ACP, undo does not rewind Claude Code's, Codex's or Gemini's own session history.
After reverting the files with Git, tell the runtime in your next prompt that you undid the last turn and reverted its file changes.
Catch-up on the next ACP prompt can resend earlier turns that the runtime already saw.

## Choose helper providers yourself

Start Claude bridge panes yourself.
Use Claude ACP, Codex, Gemini, Kimi or Z.AI for helpers started with [`herdr agent start`](https://herdr.dev/tui/docs/cli-reference/#agents) and driven with [`herdr agent prompt`](https://herdr.dev/tui/docs/cli-reference/#agents).
`herdr agent prompt` types into a pane, so Poly cannot distinguish it from your typing in a Claude bridge pane.
Poly cannot enforce provider selection inside Herdr.
Herdr does not replace Poly's retired sandbox or independent-review integration gate.

## Inspect and focus agents

In Pi, run `/poly-agents` to list delegates for this project and other Herdr agents in this directory.
Use `/poly-agents all` to include older records, other projects in this profile and the rest of the current Herdr server.
The list checks for changes every three seconds while open. Choose **Refresh** to update it immediately. Poly queries [Herdr's agent list](https://github.com/herdrdev/herdr/blob/v0.9.5/src/app/api/agents.rs) once per refresh.
Use `/poly-agents watch` for project notifications while you work elsewhere in Pi.
Poly reports new answers, failures, cancellations and blocked agents without showing prompt or answer text.
Use `/poly-agents stop` to stop watching. Session shutdown and reload also stop notifications.
Native Pi tool approvals and ACP permission requests report `blocked` while the dialog waits.

- Select a Herdr agent to focus its terminal. Answer questions, send follow-ups and inspect terminal output there.
- Select a Poly delegate to inspect the checkout and its Pi session path when available. Choose **Focus in Herdr** or run `poly delegate focus <id>`.
- **Cancel delegate** asks before closing an unfinished pane. A confirmed closure of a new delegate records `canceled: pane-closed` for `wait`. New launches require a matching delegate ID and live Pi process in the pane state file. Poly also checks the terminal and session identities when recorded. If the original session changed, inspect the pane in Herdr.
- **Prepare result in editor** places up to 65,536 bytes of unverified evidence in an empty editor. Larger results and suspected secrets stay out. Review the text and choose the receiving model before submitting it.
- Select an [optional pi-subagents child](optional-orchestration.md#inspect-active-children-from-poly) to prepare `/subagents-fleet` in an empty editor. The package owns inspection and control for these jobs.

Herdr owns the terminal and its restoration. To reopen the saved conversation manually, use `poly launch --project <checkout> --session <session-path>` with the original profile.
For a restricted specialist, also pass [the original tool list](specialists.md#tool-limits) when restoring manually.
Restoring the conversation cannot resubmit work or write a new result for the old task.

## Delegate result capture

`poly launch --delegate-result /absolute/profile/delegates/id/result.txt` writes the answer to the submitted task: the text blocks of the first settled turn that ends normally with nonempty text.
It writes the file atomically with mode `0600`, and later turns typed into the child pane do not replace it.
A settled turn without an answer writes `outcome.json` beside it instead: `failed` for an error, `canceled` for an abort, and `incomplete` for a length or tool-use stop, an empty reply or no reply.
ACP refusals and turn request limits end the Pi turn as errors, so they also count as `failed`.
For tracked assignments, Poly retains the outcome until a matching task settles in the same Pi session and model. An unrelated turn cannot publish an answer.
The extension accepts this only from its launcher parent and refuses paths outside the profile's `delegates` directory or paths containing symlinks.
Thinking and tool calls are not written.
Non-launch Pi package commands clear any delegate-result marker inherited from their parent.

## Hand a task to another model

In a parent pane started with `poly launch`, use `/poly-delegate` to choose a [profile specialist](specialists.md) or send a general task.
For a label alone use `/poly-delegate reviewer`. This skips specialist selection and loads no instructions.
Choose an available model, then enter a branch for a new Herdr worktree or leave the input blank to share your checkout.
If this Pi branch has a reviewed `/handoff`, choose **Include reviewed handoff** to prefill the task editor or **Blank** to start without history.
Edit the assignment, check the destination and startup ceiling, then confirm.
Use `/poly-agents` to follow the task and prepare its answer in your editor.
Check the evidence before sending it to the next model. Nothing automatically forwards the result.

From the CLI, supply the target model ID. For example, use Codex ACP to investigate a failing test.

```bash
poly delegate --model codex-acp/<model-id> "Inspect the failing test and report the cause without changing files."
poly delegate wait <delegate-id>
poly delegate list
poly delegate list --json
poly delegate cancel <unfinished-delegate-id>
```

The first command prints an ID after submitting the task and does not wait for the answer.
`list` shows validated records in the profile, including the parent pane, start time, result state (`yes`, `no`, or the outcome status) and Herdr state.
Older records without parent or time show `unknown`; an unavailable Herdr state does not stop the list.
Pane IDs are local to a Herdr server, so each new record stores a hash of the Herdr socket path that identifies its server.
`list` reports a record from another server as `another Herdr server` instead of asking this server about a pane with the same ID.
`cancel` refuses a record from another server, and a record from before v0.18.1 that has no server binding; close such a pane in Herdr yourself.
For a record from this server, `cancel` checks that the recorded pane runs `pi` or `poly`, then closes that unfinished pane with [`herdr pane close`](https://herdr.dev/tui/docs/cli-reference/#panes).
It keeps the record, any result file and the worktree.
A delegate with an answer file is already finished and its pane stays open.
Quitting Pi with `/quit`, Ctrl+D or its quit action attempts to close this process's unfinished children of the current pane.
Only delegate records from this Herdr server, started after this Pi process began, qualify; records, results and worktrees remain.
Reloading, switching sessions and aborting a turn leave children running.
A failed Herdr request prints a warning to stderr and does not prevent quitting.
Herdr 0.9.5 [pane closure](https://github.com/herdrdev/herdr/blob/v0.9.5/src/pane.rs#L1702-L1808) escalates to a forced kill and can interrupt cleanup; use `/quit` when you want child cancellation.
A forced kill cannot run cleanup.
Pi's graceful SIGTERM and SIGHUP handlers attempt quit cleanup, but cleanup must finish before another process forces termination.
`wait` prints the ID, model and pane, followed by the answer.
If the child's turn ended without an answer, `wait` reports the outcome status and reason and exits with code 3 without waiting for the timeout.
If you resubmit the same task in the child pane, run `wait` again with the same ID after it settles.
Its default timeout is 540 seconds; a timeout reports the Herdr state, exits with code 2 and permits another `wait` with the same ID.
An unsafe result path stops `wait` with the delegate ID and a refusal that does not reveal the target path.
From Claude Code, request a [Bash timeout](https://code.claude.com/docs/en/env-vars) of `600000` ms for `wait`, or pass `--timeout` below the Bash timeout used by that call.
Claude Code applies its own Bash permission rules to these commands and asks for approval when those rules require it.
Poly adds no tool to Claude Code.
The child pane is a normal Poly session that you can read and type into.

Only `openai-codex`, `codex-acp`, `claude-acp`, `antigravity-acp`, `kimi-coding` and `zai` targets are accepted.
The parent pane fixes the delegate's startup ceiling when the command runs, including a typed `!` command.
Poly records the pane's Pi PID, provider and current level in `<profile>/delegates/pane-<socket-hash>-wN-pN.json`.
The socket hash separates identical pane IDs on different Herdr servers.
Choosing a different destination with `--profile` does not raise the caller's ceiling.
A missing pane file means an outside caller with `full`, such as another agent's shell in a Herdr pane.
When the caller runs inside a Poly launch, so `PI_POLY_LAUNCH` is set, a missing pane file means the parent could not save its state, and delegation is refused.
An unsafe or malformed file also refuses delegation.

| Parent level | Parent modes                                                                                | Claude child                          | Gemini child   | Codex ACP child   | Native child |
| ------------ | ------------------------------------------------------------------------------------------- | ------------------------------------- | -------------- | ----------------- | ------------ |
| `ask`        | Claude and Gemini `default` or `plan`, Codex `read-only`, native Poly models, unknown modes | `default`                             | `default`      | `read-only`       | `ask`        |
| `edits`      | Claude `acceptEdits`, Gemini `accept-edits`                                                 | `acceptEdits`                         | `accept-edits` | `read-only`       | `ask`        |
| `auto`       | Claude or Gemini `auto`, Codex `workspace-write`                                            | `auto`, falling back to `acceptEdits` | `auto`         | `workspace-write` | `ask`        |
| `full`       | Caller outside a Poly pane                                                                  | Same as `auto`                        | Same as `auto` | Same as `auto`    | `ask`        |

Native Poly models use `ask` because Poly requires approval for each Pi tool call.
An unset model also counts as `ask`.
Native targets start at `ask` at every parent level because Poly asks before each Pi tool call.
They cannot finish a task that uses tools unattended; someone must approve each tool call in the child pane.
A Claude ACP parent in `default` starts asking children; select `auto` with `/poly-claude-mode auto` before starting a delegate to permit unattended actions allowed by that mode.
Changing the parent mode later does not change a running child.
A person in the child pane may still choose any offered mode with `/poly-claude-mode`.
The ceiling caps startup preferences, not later human choices or operating-system access.

For Claude ACP, enable Claude in ACP mode, run `claude auth login` and discover models with `/poly-claude-discover` first.
With an `auto` or `full` parent ceiling, Claude ACP delegates prefer `auto` and fall back to `acceptEdits` when the session does not offer `auto`.
The native adapter also falls back to `acceptEdits` when a selected model does not support Auto.
Native permission settings determine which actions ask in the child pane.
In live checks with Claude Code 2.1.333, `auto` wrote to the caller's checkout and a scratch directory under home and ran `curl -sI https://example.com` without asking.
In an `acceptEdits` live check, a write outside the working directory still required approval.
`/poly-claude-mode` shows the current mode, including native fallbacks.
A Herdr-restored Claude pane has no delegate-result marker and starts in `default`.
For Codex ACP, enable `codex`, run `codex login` and discover models with `/poly-codex-discover` first.
With an `auto` or `full` ceiling, Codex ACP delegates use `workspace-write` to edit workspace files without per-file approvals.
Requests for broader file or network access ask in the child pane.
With an `auto` or `full` ceiling, Gemini delegates use `auto` for workspace edits and safe commands without per-action approval.
Gemini `auto` can run network commands without asking, unlike Codex ACP's `workspace-write`.
In live checks with `agy` 1.5.21 and no custom permission rules, a delegate ran `curl -sI https://example.com` without asking.
It also created a file under `/tmp` outside its worktree without asking.
Separate writes to the caller's checkout and a scratch directory under home both required approval.
Native permission settings determine which actions ask.
For Gemini, enable `google`, sign in through `agy` and discover models with `/poly-google-discover` first.
Kimi key use requires `kimiApiKey`, and Z.AI requires `zaiCodingPlan`.
Start and cancel tasks inside Herdr with the calling profile in `PI_POLY_PROFILE`. Delegated children cannot start more children.
Use [the submission and result fields](delegation-lifecycle.md#standalone-poly-delegates) to check uncertain delivery before retrying. You can list tasks and read answers outside Herdr.
Without a worktree, the child shares the project directory.
Use `--worktree <branch>` for tasks that change files, so Herdr creates a separate checkout.
A worktree gives the delegate its own checkout but does not stop an `auto` delegate from writing elsewhere, as the live checks above show.
Native permission settings determine which actions ask.
The CLI never passes `--trust-repository`.
It validates the returned checkout path before launching Poly there.
Afterwards, inspect your changes and use [`herdr worktree remove --workspace <workspace-id>`](https://herdr.dev/tui/docs/cli-reference/#worktrees) to remove the checkout.

The CLI uses [`pane split` and `pane run`](https://herdr.dev/tui/docs/cli-reference/#panes), followed by [`agent get` and `agent prompt`](https://herdr.dev/tui/docs/cli-reference/#agents).
Only the new pane returned by the creation command receives launch input and the task.
A blocked child receives no task; answer its question in the reported pane.
Startup waits up to 30 seconds for the child to report Poly display metadata and become idle.
A detected Pi process alone is not enough to submit a task.
A startup failure can leave the created pane and delegate record behind; inspect the pane before retrying.
Completion instead requires the answer file; an idle pane alone is not completion.

Delegate metadata is stored in `<profile>/delegates/<id>/record.json`, and the answer is stored in `result.txt` beside it.
New directories use `0700`, and new files use `0600`.
The record contains the ID, pane, model, result path, startup ceiling, parent pane, start time and Herdr server hash, without task text or the socket path.
The answer contains assistant text only, and later turns in the child pane do not replace it.
Herdr worktree responses provide the new pane as `result.root_pane.pane_id` and checkout as `result.worktree.path`; see the [v0.9.5 response builder](https://github.com/herdrdev/herdr/blob/v0.9.5/src/app/api/worktrees/deferred.rs) and [checkout field](https://github.com/herdrdev/herdr/blob/v0.9.5/src/app/api/worktrees.rs).

## Follow up in the same conversation

Once the original child has answered and is idle, make sure its editor is empty.
From the same parent pane, select **Send follow-up** in `/poly-agents` or run `poly delegate follow <id> "Explain the remaining risks"`.
The CLI prints a new ID. Use that ID with `wait` and for the next follow-up.
The new record links to the previous assignment through `previous`. The original answer stays available.

Poly rechecks the model, session, parent permissions and specialist tool limits.
It accepts one successor per confirmed answer. It refuses a busy or restored pane and ambiguous delivery.
If delivery fails, inspect the conversation before taking further action. Herdr owns the editor, so avoid typing in that pane during submission.

## Inspect an assignment's checkout

Select **Inspect Git changes** in `/poly-agents` or run `poly delegate changes <id>` even outside Herdr.
Add `--json` for the base revision, initial dirty flag, tracked line counts and untracked paths.
Binary files have no line counts. Renames appear as a deletion and an addition.

Poly compares the recorded checkout's current files with its starting commit.
The summary includes committed and pending changes, including other writers' changes. It flags a checkout that started dirty.
The summary contains no file contents. Use Git to inspect the index separately or review a patch.
A missing checkout, missing base commit or oversized report can prevent inspection. Delegation still works outside Git.
