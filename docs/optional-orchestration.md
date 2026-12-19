# Use optional orchestration

Poly works without an orchestration package. To add scripted workflows, review the package and install the evaluated version through Pi.
Use the same `--profile /absolute/path/to/profile` for installation and launch if you use a separate profile.

```bash
poly pi install npm:pi-subagents@0.90.0
poly pi list
```

Before granting [profile trust](pi-ecosystem.md#install-resources), check the installed package and any other executable resources in the profile.

```bash
poly launch --trust-native-resources
```

The package is not a Poly production dependency.
Use `/subagents-doctor` and `/subagents-guide` inside Pi.
Version 0.90.0 uses `subagents_enable` to activate delegation tools. The later main-branch README documents a different schema.
See [the compatibility report](subagents-compatibility.md) before upgrading.

## Inspect active children from Poly

With pi-subagents loaded, run `/poly-agents` to see active children alongside delegates and Herdr panes.
The package reports children for the current Pi session, even in `/poly-agents all`.
Select a package row to put `/subagents-fleet` in an empty editor. Press Enter to open the package inspector.
Poly leaves an existing draft intact.

While the list is open or `/poly-agents watch` is active, Poly reads the version 1 fleet through the package's in-process `status` request.
The list shows up to 16 agent and model names plus an overflow count.
Watch reports the active child count separately from Poly delegates.
An unsupported reply or a timeout after 750 ms shows as unavailable (`?` in watch).
Use `/subagents-fleet` directly for details, output and controls.

Poly ignores goals, raw status text, paths and run IDs.
It sends no package control requests and reads no package files.
Without the fleet command, Poly skips the request.

## Run a read-only Codex specialist

Sign in with `codex login` in your shell.
To authorize fresh read-only Codex tasks without interactive approvals, enable both settings in the selected profile's `poly.json`.
Merge these fields into the existing file.

```json
{
	"version": 1,
	"codex": { "enabled": true },
	"execution": { "codexReadOnly": true }
}
```

In Pi, run `/reload`, then `/poly-codex-discover`. Check `/model` for an available ID.
If `execution.codexReadOnly` is absent, it defaults to `false`.
If Codex is disabled, the command reports `Codex ACP is off; enable codex in poly.json.`
This setting enables no writer or other runtime.
Poly retains activation, executable, native login, and billing environment checks.
It does not change native account configuration or verify subscription entitlement.

For pi-subagents, save the following specialist in `<profile>/agents/poly-codex.md`. Its `runner` field makes it a package role, so `poly delegate --agent` will refuse it.

```yaml
---
name: poly-codex
description: Read-only second opinion through Poly-managed Codex ACP
runner:
  type: external-cli
  command: poly
  args: [exec, --model, codex-acp/gpt-6.2-sol]
  promptDelivery: stdin
async: true
systemPromptMode: replace
inheritProjectContext: false
inheritSkills: false
---
Analyze the supplied task and return findings with file evidence. Keep the workspace unchanged.
```

Replace the example model with one your Codex runtime offers.
For this generic CLI profile, configure the model in `runner.args`, rather than a Pi child `model` override.
Add `--profile` and an absolute path to `args` for explicit child profile selection. Otherwise it inherits the parent's `PI_POLY_PROFILE`.
Run `/reload` and ask Pi to use `poly-codex` for a bounded second opinion.

Pi still asks you to approve the orchestration tool call. The child then performs the authorized read-only task without further approvals.
[The command](../src/one-shot.ts) forces `read-only` during adapter startup and session selection even under a more permissive inherited delegate ceiling.
Every ACP approval request receives denial. A denied request fails the command even if the runtime later emits text.
If the runtime reports a wider startup mode, Poly refuses to send the task. A wider final mode also prevents a successful result.

## Use the command independently

For direct shell use, enable [both Codex settings](#run-a-read-only-codex-specialist) and replace the sample model ID with a discovered ID. You can skip the package and role file.

```bash
poly exec --model codex-acp/gpt-6.2-sol < task.txt
```

The command reads up to 65,536 bytes of UTF-8 task text from stdin and returns assistant text on stdout after successful completion.
It excludes thinking and tool-output bodies. Assistant commentary can precede the answer.
A two-minute deadline, SIGINT, and SIGTERM cancel the turn and close the ACP connection.
Cancellation while stdin is open reports `Execution cancelled or timed out; no successful result.`
Startup RPCs retain bounded waits, so startup cleanup can finish after the deadline signal.
Failures exit nonzero without successful stdout. Runtime diagnostic values stay withheld.
This path loads no Pi tools, worktree, pane, or workflow engine.

Pi-subagents owns its CLI process, timeout, stop, status, artifacts, and completion notification.
Status can identify an output artifact without inlining the answer. Read that artifact after terminal completion.
Generic CLI runs cannot steer or resume. Use an [interactive Poly handoff](herdr.md#hand-a-task-to-another-model) when native continuation matters.
[Runtime metadata](runtime-capabilities.md) distinguishes support from profile activation.

## Permission and runtime limits

ACP parents cannot automatically invoke Pi extension tools. The [ACP interoperability report](acp-extension-interoperability.md) records the protocol evidence, MCP options, and supported manual paths.

Only read-only Codex ACP is supported by `poly exec`.
Other runtimes, workspace writing, arbitrary flags, and continuation are refused by this entry point.
Their existing interactive Poly integrations remain available.
The package's own built-in CLI profiles retain their own policies. They do not acquire Poly's billing guards automatically.
Native Codex enforces its sandbox policy. Git worktrees isolate changes, not user privileges.
Poly adds no read-root restrictions beyond native policy. Read-only execution is not a guarantee that every readable path stays inside the checkout.
Trusted native settings and helpers remain operator responsibilities. Poly grants no headless approval to widen access.

## Qualification

The ordinary suite uses empty authentication stores, ACP fixtures, and a real local external CLI process.
The pinned package runs native foreground and scripted workflows against a deterministic transport.
No paid provider call is required by the suite.

SDK-driven live smokes used Pi 1.7.0, pi-subagents 0.90.0, Codex CLI 0.171.0, adapter 2.12.1, and native ChatGPT login.
The chain was Pi's SDK extension tool, the package's external CLI runner, `poly exec`, and native Codex ACP.
The child read synthetic `evidence.txt` in an empty temporary workspace and returned its marker.
The status artifact recorded completion and the stdout artifact contained the file text.
The first harness incorrectly expected inline stdout in status. Inspecting the documented artifact established the result without another provider task.
A corrected repeat against the actual package archive passed after the final reported-mode guard. Its stdout contained the marker and the synthetic source file remained unchanged.
This check used no parent model prompt or keyboard-driven TUI interaction.
It does not qualify permission escape resistance, native continuation, Herdr panes, or every runtime combination.

To repeat manually, create a disposable project with a synthetic file, configure this specialist, and ask a native Pi parent to have it read the file.
Confirm terminal completion, inspect stdout, and verify the file remains unchanged.
Use the package's status and stop controls for a longer task. Keep live subscription tests separate from the ordinary suite.
