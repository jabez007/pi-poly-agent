# Compose specialist workflows

These optional examples use pi-subagents 0.90.0's native agent Markdown and workflow scripts.
They add no workflow engine or automatic reviewer. Ordinary coding can remain a single Pi conversation.
Install the package with the [optional orchestration guide](optional-orchestration.md).

## Configure only the roles you need

Review the [example roles](../examples/orchestration/agents) before installing them.
The worker grants file and shell tools. The other roles omit mutation tools and child extensions.
From a checkout, copy the files into your selected profile. If you normally pass `--profile`, replace the first line with the path to that profile.
These commands skip files that already exist.

```bash
profile="${PI_POLY_PROFILE:-$HOME/.poly/agent}"
mkdir -p "$profile/agents"
cp -n examples/orchestration/agents/*.md "$profile/agents/"
```

For an npm installation, use the installed package's `examples/orchestration/agents` directory.
Check for same-name roles before running a workflow. These examples use package-specific fields and require pi-subagents.
Run `/reload` after configuration.

Roles inherit the parent's available native Pi model by default.
To use distinct models, merge exact available IDs into the profile's native Pi `settings.json`:

```json
{
	"subagents": {
		"agentOverrides": {
			"poly-scout": { "model": "openai-codex/AVAILABLE_MODEL" },
			"poly-advisor-a": { "model": "openai-codex/AVAILABLE_MODEL" },
			"poly-advisor-b": { "model": "kimi-coding/AVAILABLE_MODEL" }
		}
	}
}
```

Replace those placeholders with IDs from your own model registry. Leave overrides out when one available model is sufficient.
Selecting a different model does not select an external coding runtime.
For Codex ACP advice, configure the separate `poly-codex` CLI role from the optional guide.
Do not use an interactive ACP provider as an in-process native child model. Its captured parent session is not an independent child runtime.

## Run a workflow

Ask a native Pi parent to run one of the scripts with explicit context. A model-facing invocation for a checkout at `/absolute/path/to/pi-poly-agent` is:

```json
{
	"workflow": "/absolute/path/to/pi-poly-agent/examples/orchestration/parallel-review.js",
	"async": true,
	"args": {
		"task": "Review the supplied diff and named source files. Focus on this task's acceptance criteria."
	}
}
```

Use an absolute installed-package path if you are not in a checkout.
Use `action: "validate"` with that workflow path to check its structure without launching work.
Background completion notifies the parent. The coordinator assesses the returned findings and artifacts.
Stop or inspect the run through the package's existing controls rather than polling indefinitely or starting a replacement runner.

| Pattern                  | Example                                                              | Handoff and completion rule                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scout and plan           | [plan.js](../examples/orchestration/plan.js)                         | Scout evidence becomes the architect's explicit input. The result stops at `awaiting-human-approval`.                                                                               |
| Implement and review     | [implement-review.js](../examples/orchestration/implement-review.js) | Supply `args.approvedPlan` only after the user approves the concrete plan. One writer uses a package-managed worktree, then reviewers inspect retained patch and handoff artifacts. |
| Parallel code review     | [parallel-review.js](../examples/orchestration/parallel-review.js)   | Reviewers independently assess correctness, tests, and maintainability. Supply the diff and source references. The coordinator consolidates findings.                               |
| Architectural council    | [council.js](../examples/orchestration/council.js)                   | Two configurable advice roles challenge the same proposal. The parent reconciles evidence and disagreements.                                                                        |
| Root-cause investigation | [debug.js](../examples/orchestration/debug.js)                       | Two investigators examine competing hypotheses without writes or commands. The parent selects a discriminating test before authorizing implementation.                              |
| Second opinion           | [second-opinion.js](../examples/orchestration/second-opinion.js)     | Choose `args.agent` as a configured advice role or `poly-codex`. Supply a bounded question and explicit context, then continue in the original parent conversation.                 |

The approved-plan argument is task data, not an unforgeable approval token.
The coordinating agent and user retain the approval decision. Do not treat an agent-invented value as human consent.
These scripts do not grant commit, push, merge, release, or cleanup authority.

Each script carries a small local argument check because the upstream workflow interpreter runs standalone scripts without module imports.
The checks keep task requirements beside their use without adding a Poly workflow loader.

## Review and integrate a writing result

The package can capture a managed worktree's patch and handoff manifest, then clean up that temporary worktree after the child settles.
The implementation workflow therefore gives reviewers `artifactPaths`, rather than assuming a returned working directory survives.
The source checkout can remain unchanged. Inspect the retained patch, review the findings, and integrate through Git explicitly.
Retained commits and failed capture can keep a branch or worktree. Follow the package's manifest and cleanup controls.
Poly does not delete those resources or automatically apply their patch.
Use a caller-owned or Herdr worktree and an interactive specialist when continued direct editing is more useful than a captured patch.

## Hand off interactively

For a specialist you want to work with directly, use Poly's existing interactive path:

1. Run `/handoff` and review the objective, facts, files, and uncertainties.
2. Select the intended native provider or ACP runtime with `/model`.
3. Run `/handoff-use`, edit the prepared context, and submit it yourself.
4. Continue directly in that conversation, or use a [visible Herdr delegate](herdr.md#hand-a-task-to-another-model) for another interactive child.

MemPalace remains optional. A reviewed handoff is not the provider's private session state.
The one-shot CLI role cannot become an interactive continuation or transfer its closed native session.

## Qualification and limits

The pinned package's public validator checks all six scripts.
The offline compatibility test executes planning, parallel review, council, competing hypotheses, and native second opinion with deterministic transports.
It also inspects their actual tool declarations for absence of Write, Edit, and Bash.
The writing workflow has static validation only. Managed worktree writing, patch capture, and live reviewer quality remain unverified.
Native background provider authentication, cross-model deliberation quality, and keyboard-driven handoff need live qualification.
The live read-only Codex runner check is recorded separately in the optional guide.
