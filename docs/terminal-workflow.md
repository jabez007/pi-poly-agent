# Work across runtimes in the terminal

Use one Herdr workspace for a repository, with Pi as the interactive agent, Neovim for editing, and LazyGit or Git for source review.
Create another worktree for an independent writer. Keep its editor and agent in the same checkout.
This arrangement needs no additional multiplexer, dashboard, or Poly daemon.
Use [Herdr's existing setup](herdr.md), [optional orchestration](optional-orchestration.md), and [reference workflows](reference-workflows.md) as needed.

## Inspect changes where they happen

For a Poly delegate, start with [`poly delegate changes <id>`](herdr.md#inspect-an-assignments-checkout) or **Inspect Git changes** in `/poly-agents`.
That summary compares current files with the assignment's starting commit and may include other writers' changes.
Run `git status --short`, `git diff`, and `git diff --cached` in the agent's actual worktree.
LazyGit and Neovim can inspect that same Git state regardless of which runtime wrote the files.
For an unmodified Neovim buffer, `:checktime` notices external changes. Coordinate before allowing an agent to edit a buffer with unsaved local changes.
AstroNvim's configuration and plugin behavior remain user-owned and need their own interactive qualification.

The optional `pi-git-diff` 0.1.1 package loads beside Poly and renders a filesystem edit made outside Pi tools in the [existing regression test](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/pi-git-diff.test.ts).
Install that evaluated version through Pi if you want its native diff UI:

```bash
poly pi install npm:pi-git-diff@0.1.1
```

Review the package and acknowledge native-resource trust before loading it.
That regression uses its actual renderer and a test UI, not keyboard-driven acceptance.
Git and LazyGit remain available without another extension.

## Checkpoint source independently of conversation

Before an agent writes, inspect the working tree and index, then create an ordinary Git checkpoint of the intended task files.
Use interactive staging or explicitly named paths. Preserve unrelated partial staging rather than committing everything in the checkout.
Include new files deliberately if you need them in that checkpoint. Git cannot recover uncommitted ignored or untracked files from a commit.
Record the checkpoint commit with `git rev-parse HEAD`.

After execution, review the diff and retain partial work before deciding what to recover.
To inspect a known checkpoint without changing files:

```bash
git diff CHECKPOINT_COMMIT -- path/to/task-file
git show CHECKPOINT_COMMIT:path/to/task-file
```

To replace only the selected working-tree file with its checkpoint contents, after reviewing the current diff:

```bash
git restore --source CHECKPOINT_COMMIT --worktree -- path/to/task-file
```

Replace the placeholders with your checkpoint and task path. This command overwrites that working-tree file.
It preserves the index and other paths. It does not resume a native session, roll back a conversation, erase provider-side actions, or undo network operations.
If the index already contains a different staged version of the selected file, inspect both diffs afterward.

For concurrent writers, checkpoint and recover each owned worktree separately.
Pi-subagents' managed worktree path can disappear after patch capture. Review its retained artifact and handoff manifest before applying or cleaning anything.
Use the [lifecycle ownership guide](delegation-lifecycle.md) to select the correct cleanup controls.

## Why native undo is not cross-runtime recovery

The installed Pi 1.7.0 `examples/extensions/git-checkpoint.ts` creates stash objects on `turn_start`, associates them with IDs observed through Pi `tool_result`, and clears its in-memory map on `agent_settled`.
It is a short extension example, not a durable all-runtime checkpoint manager.
ACP-native filesystem operations do not necessarily emit Pi tool results or acquire those checkpoint associations.

The evaluated [pi-undo-redo snapshot](https://github.com/justram/pi-undo-redo/tree/5eb39354317281a76917b091bc6318cdce92b615) declares version 0.2.0 and Pi peer packages in the older `@mariozechner` namespace at 0.51.2.
It wraps Pi tools and sandboxed Bash, then snapshots paths those tools touch.
Its source does not establish coverage for an external ACP agent's independent writes. It has not been loaded or qualified with Poly's Pi 1.7.0.
Poly installs no undo package or automatic restore hook.

Pi session navigation and native runtime continuation remain useful conversation operations.
Keep those operations independent of selected-file Git recovery. A MemPalace checkpoint preserves reviewed knowledge, not a source-tree snapshot.

## Compose existing ecosystem tools

| Need                            | Existing route                                                                                                                                                   | Qualification                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Diff inspection                 | Git, LazyGit, or pinned `pi-git-diff`.                                                                                                                           | Actual extension and external-edit regression. LazyGit command availability only.                   |
| Background agent monitoring     | [`/poly-agents watch`](herdr.md#inspect-and-focus-agents) reports delegate changes and the optional pi-subagents count. Use `/subagents-fleet` for package jobs. | The published package reported a running local child. Combined interactive use needs owner testing. |
| Visible interactive specialists | [Poly delegation in Herdr](herdr.md#hand-a-task-to-another-model).                                                                                               | [Live checks](roadmap.md#herdr-supervision-checks) covered Codex, Claude Code, and Kimi.            |
| Context management              | Pi sessions, bounded reviewed handoffs, optional wing-scoped MemPalace retrieval.                                                                                | Existing deterministic coverage. Native runtime private context remains separate.                   |
| Codebase exploration            | Native Pi read, grep, find, and ls, plus explicitly configured native MCP or extension tools.                                                                    | Existing Pi tools. ACP parents do not inherit the Pi tool registry.                                 |
| Interactive clarification       | [`poly_ask`](pi-ecosystem.md#use-the-poly-footer-and-clarification-tool) offers choices or a typed response in the Pi TUI.                                       | A live Kimi check covered approval and the selected answer. ACP agents do not receive this tool.    |
| Long-running shell work         | Herdr terminal or a separately reviewed background-terminal package. Ben Davis's background-terminal module is a composable reference.                           | Source inspected. Poly adds no competing terminal process manager.                                  |

Ben Davis reference paths use the [evaluated snapshot](https://github.com/davis7dotsh/my-pi-setup/tree/5a0863f442402aa35cb0830805d67639957c7172).
Herdr's official Pi reporter should stay removed from the Poly profile to avoid competing state reporters.
Pi-subagents' metadata bridge and Poly's resume reporter have different responsibilities, but their complete interactive combination still needs owner testing.

## Observed terminal checks

An owned disposable repository on Git 2.55.0 confirmed that an external write appears in Git's diff and selected-file recovery preserves an unrelated staged change.
A separate conversation marker remained unchanged.
Clean headless Neovim 0.12.6, with no user configuration, plugins, or ShaDa file, reloaded another external edit through `:checktime`.
Those checks do not qualify AstroNvim, LazyGit interaction, or a full Herdr session. Installed LazyGit 0.59.0 and Herdr 0.9.5 version checks establish availability only.
