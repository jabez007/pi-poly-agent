# Specialist definitions

A specialist is a Markdown file with YAML frontmatter and a nonempty body. Use the same simple fields as [pi-subagents](optional-orchestration.md). The body describes the work. Keep account details, credentials and private repository data out of the definition.

```markdown
---
name: auditor
description: Check a change against its acceptance criteria
---

Cite evidence for each finding and identify any missing checks.
```

Use a lowercase ASCII letter followed by letters, digits or hyphens for the name, up to 64 characters. Keep the description on one line and the file within 64 KiB.
An optional `model` is a preferred `provider/model`. An optional `tools` line is a comma-separated list of distinct literal tool names.
Poly recognizes package-specific requirements such as `runner`, `extensions` and `systemPromptMode` for inspection. Leave their execution to pi-subagents. Unknown fields fail validation.

## Install definitions

Put regular `.md` files directly in `<profile>/agents/`, normally `~/.poly/agent/agents/`. Use simple filenames such as `review.md`.
Poly uses the frontmatter name. Duplicate names disable every conflicting definition. A broken file does not hide unrelated specialists.
Poly skips chain files and subdirectories. It rejects links and reads no project agents. An empty or absent directory is fine.

The active profile's `settings.json` can supply a model through [Pi subagent overrides](reference-workflows.md#configure-only-the-roles-you-need). This overrides the file's preference. Keep other overrides with the package runner that implements them.

## Inspect a profile

```bash
poly specialists list
poly specialists list --json
poly specialists show auditor
poly specialists validate
```

These commands work offline without Herdr or pi-subagents. The version 1 JSON listing omits instruction bodies. Only `show` prints them.
Validation exits nonzero for broken or conflicting definitions. A valid file may still require pi-subagents to run.
In Pi use `/poly-specialists` or `/poly-specialists auditor` for a preview. Edits in this preview are discarded.
