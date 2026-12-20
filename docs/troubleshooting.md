# Troubleshoot runtime orchestration

Run `poly doctor` and `poly runtimes` in the same project and profile as the failed launch.
Use Node.js 22.19.0 or later. CI uses Node.js 22.21.1.

## Check a delegate that stopped responding

Run `poly delegate list --json`, then look up the assignment ID. Check `submission` and `result` separately.
An idle pane can mean the agent answered, the task never arrived, or a different process took over.

| What you see                                       | What to do                                                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `submission: not-sent`                             | No task went to Herdr. Resolve any startup question in the child pane before starting a new assignment.                                                                                     |
| `submission: uncertain`                            | Inspect the conversation before retrying. Herdr may have delivered the task even though Poly missed the acknowledgement.                                                                    |
| `wait` exits with code 2                           | No answer or recorded outcome appeared before the timeout. Check `/poly-agents` for a blocked pane. You can repeat `poly delegate wait <id>` without submitting the task again.             |
| `wait` exits with code 3                           | Read the reported status and reason. For `pane-closed`, inspect the retained checkout. For a failed turn, check the original conversation before retrying.                                  |
| Herdr restarted                                    | [Check the recovery field](delegation-lifecycle.md#find-an-interrupted-assignment). A restored conversation cannot publish a result for the old assignment.                                 |
| A specialist is missing or a target is unavailable | Run `poly specialists validate` and `poly specialists show <name>`. Check for duplicate names, [Pi tool restrictions](specialists.md#tool-limits), and requirements that need pi-subagents. |

## Diagnose runtime and package problems

| Symptom                                                             | Action                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Read-only execution is off`                                        | Enable `execution.codexReadOnly` only when you intend to authorize unattended read-only Codex tasks. Enable `codex.enabled` separately. Existing profiles remain off.                                                                  |
| Runtime is disabled                                                 | Inspect `poly runtimes` and the selected profile's `poly.json`. Model support and profile activation are separate from authentication.                                                                                                 |
| Billing environment override refused                                | Use `poly validate` and the [documented guard names](providers.md#billing-environment-guards). Resolve the conflicting authentication configuration deliberately. Do not retry through another provider or API-key path automatically. |
| Runtime execution failed                                            | Verify native `codex login status`, the configured executable, and `/poly-codex-discover`. Use an exact discovered model. Poly withholds native diagnostic values and attempts no fallback.                                            |
| Read-only mode was not retained                                     | The native runtime reported a wider mode after setup. Stop and inspect native configuration or adapter compatibility. The task was not submitted.                                                                                      |
| Execution did not complete without approval                         | The native turn requested approval, returned an incomplete stop reason, produced no answer, or reported a wider final mode. Inspect the run's artifacts. Use an interactive session if the task needs a decision.                      |
| Status says complete but contains no final answer                   | Read the stdout or output artifact identified by the CLI runner. The status summary need not inline the answer.                                                                                                                        |
| An ACP parent cannot find `subagent`                                | Pi tools are not forwarded into ACP. Use a native Pi parent or a reviewed handoff. See [ACP interoperability](acp-extension-interoperability.md).                                                                                      |
| An ACP child model borrows the wrong session or refuses fresh input | Do not select interactive ACP provider registrations as in-process children. Use the supported one-shot CLI profile or a visible standalone delegate.                                                                                  |
| Native background children cannot authenticate                      | Their runner discovers providers and resources in a separate process. Verify the selected profile there. Do not copy credentials between profiles as a workaround.                                                                     |
| A planning role can write or run Bash                               | Inspect its actual tool list. Built-in role names do not establish permissions. Use explicit restricted definitions and [execution policies](execution-policies.md).                                                                   |
| An implementation worktree disappears after completion              | Inspect retained patch and handoff artifacts. The package may clean up a captured temporary worktree. Do not assume a result's old directory survives.                                                                                 |
| File undo misses an ACP edit                                        | Inspect Git's diff in the actual worktree. Use a known Git checkpoint for selected-file recovery. Conversation navigation does not undo arbitrary external writes.                                                                     |
| Package upgrade leaves stale tools                                  | The evaluated pi-subagents version is 0.90.0. Inspect its installed-version guide. A full Pi restart may be required when bundled modules remain cached; do not assume `/reload` replaces an upgraded bundle.                          |

## Upgrade an existing Poly profile

If you installed versions 0.17.0 or 0.17.1 as `pi-poly-agent`, uninstall the old package first with `npm uninstall --global pi-poly-agent`.
Both package names install a command called `poly`.

Before 0.17.0, a checkout kept its profile in `.poly/agent`.
If that directory exists and `~/.poly/agent` does not, Poly stops with instructions unless you select a profile explicitly.
To keep the old location, set `PI_POLY_PROFILE` to its absolute path.
To move the old profile, stop Pi and run the following from the checkout only if the destination does not exist.

```bash
mkdir -m 700 -p ~/.poly
mv .poly/agent ~/.poly/agent
```

[Install the current package and run `poly bootstrap`](../README.md#start-a-pi-session).
Bootstrap updates Poly's extension path while keeping your policy, login stores, sessions, and other Pi resources.
Existing profiles keep their [catch-up setting](providers.md#choose-what-to-share-with-an-acp-agent). Check this setting before switching runtimes.
The separate read-only command stays off unless you enable `execution.codexReadOnly`.
Bootstrap does not install pi-subagents or copy example roles.
Review same-name definitions before you [install optional workflows](reference-workflows.md#configure-only-the-roles-you-need).

## Report a qualification result

Record Poly and Pi versions, package version, native runtime and adapter versions, profile selection, execution path, model, workspace arrangement, observed outcome, and whether authentication was subscription-backed or API-key based.
Keep provider credentials and private task content out of reports.
Distinguish a deterministic fixture, SDK-driven live task, and keyboard-driven owner test.
See the [live checks and remaining test gaps](roadmap.md#recorded-live-checks).
