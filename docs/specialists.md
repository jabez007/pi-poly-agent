# Specialist definitions

A specialist gives an agent a role and instructions for a task. Poly reads one Markdown file per role from your profile.
You can use a specialist in a Herdr pane without installing pi-subagents.

Create `~/.poly/agent/agents/` if needed and save the example as `auditor.md` there. Choose an unused name if you already have an auditor.
The YAML header identifies the role. The Markdown body must contain instructions.

```markdown
---
name: auditor
description: Check a change against its acceptance criteria
---

Cite evidence for each finding and identify any missing checks.
```

Keep account details, credentials, and private project data out of the definition.
Start the name with a lowercase ASCII letter. Use only lowercase ASCII letters, digits, and hyphens, up to 64 characters.
Keep the description on one line and the file within 64 KiB.
An optional `model` is a preferred `provider/model`. An optional `tools` line is a comma-separated list of distinct literal tool names.
Poly recognizes package-specific requirements such as `runner`, `extensions` and `systemPromptMode` for inspection. Leave their execution to pi-subagents. Unknown fields fail validation.

## Install definitions

Put regular `.md` files directly in `<profile>/agents/`, normally `~/.poly/agent/agents/`. Use simple filenames such as `review.md`.
Poly uses the frontmatter name. Duplicate names disable every conflicting definition. A broken file does not hide unrelated specialists.
Poly skips chain files and subdirectories. It rejects links and reads no project agents. An empty or absent directory is fine.

The active profile's `settings.json` can supply a model through [Pi subagent overrides](reference-workflows.md#configure-only-the-roles-you-need). This overrides the file's preference. Any override field besides `model` makes that specialist package-only, even if the Markdown file is portable.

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

## Delegate a task

Run `/poly-delegate` in a managed Herdr parent pane. Choose **General purpose** or a specialist. The model picker puts an available preference first. Check the combined assignment and submit the preview unchanged, then confirm the destination.
A changed definition or model preference between preview and dispatch cancels submission. Inspect the profile before retrying.

Run the CLI command inside Herdr with an available model. The CLI uses the definition without an interactive preview.

```bash
poly delegate --agent auditor --model kimi-coding/kimi-for-coding "Check the proposed change."
```

An explicit model overrides the profile preference, then the file preference. Without any of these, the CLI requires `--model`.
The instructions and assignment travel as one user prompt, up to 64 KiB combined. The destination keeps its own system instructions and permissions. Review sensitive content before sending. Local processes can see task arguments.
Use `--role` or `/poly-delegate reviewer` for a label alone. Labels never load files.

## Tool limits

Choose a target that can enforce the specialist's requirements.

| Definition                                                 | Where it can run                                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `name`, `description`, body, and optional `model`          | Any [supported delegate target](herdr.md#check-startup-permissions), including Gemini via `antigravity-acp`. |
| A required `tools` list of built-in Pi tools               | Native `openai-codex`, `kimi-coding`, or `zai`.                                                              |
| Package-specific settings such as `runner` or `extensions` | Use [pi-subagents](optional-orchestration.md) and check the package's own requirements.                      |

Add `tools: read, grep, find, ls` to the frontmatter to allow only those Pi tools. The supported names are `read`, `grep`, `ls`, `find`, `write`, `edit`, `bash`, and `powershell`. The child must expose exactly the requested tools. Each allowed tool still requires interactive approval.
Poly filters the model picker and rejects incompatible CLI requests before creating a pane. ACP owns its tools, so an ACP target can receive a portable specialist without a `tools` declaration. A read-only instruction alone cannot enforce read-only access.

Managed launches use Pi's tool selection and disable MCP for restricted tasks. Poly checks the child model and active tools before submitting the task and blocks out-of-list calls. Herdr restore carries the tool list forward.
For a manual relaunch of a restricted session include `--specialist-tools read,grep,find,ls` with the original list. A Pi session file alone does not enforce tool limits.
Trusted extensions run as application code. Tool selection does not sandbox extensions, shell access or filesystem access.

## Inspect a past assignment

`poly delegate list` shows a specialist name and a short fingerprint. Use `poly delegate list --json` for the full `specialist` object with `name`, profile-relative agent filename `file`, `sha256` and any `tools`.
The fingerprint covers the parsed instructions, source filename and effective settings. Formatting-only edits can leave it unchanged.
`/poly-agents` compares the current definition with the original when you inspect a delegate.
You can still retrieve results if the definition changes or disappears. The record cannot reconstruct old instructions. Use your collection's version history for that.

## Interoperate with pi-subagents

The [offline integration test](https://github.com/jabez007/pi-poly-agent/blob/5d3f8cd/tests/subagents.test.ts) uses the same profile file in Poly and the published pi-subagents 0.90.0 package. The package's foreground runner adds `contact_supervisor` to the declared `read, grep` tools in this fixture. A Poly-managed Herdr delegate requires the exact declared list.
Use the package's own controls and capability checks for package jobs. Poly never invokes an external runner from frontmatter.
For ACP, [review the context you share](providers.md) and use the native harness's permission settings.

## Try the example collection

From a checkout, inspect the [example profile](../examples/specialists/agents) without installing anything.

```bash
node bin/poly.mjs specialists list --profile ./examples/specialists
node bin/poly.mjs specialists show change-auditor --profile ./examples/specialists
node bin/poly.mjs specialists validate --profile ./examples/specialists
```

[Change auditor](../examples/specialists/agents/change-auditor.md) gives review instructions to a native Pi or ACP agent. Its request to leave files unchanged is guidance.
[Source mapper](../examples/specialists/agents/source-mapper.md) requires four named Pi tools. Use a native Pi target for that specialist.

To try both in an existing profile, review the files first. The following commands copy them without overwriting existing definitions.

```bash
profile="${PI_POLY_PROFILE:-$HOME/.poly/agent}"
mkdir -p "$profile/agents"
cp -n examples/specialists/agents/*.md "$profile/agents/"
poly specialists validate --profile "$profile"
```

Inside Herdr, start `poly launch`, run `/poly-specialists` to check the installed roles and open `/poly-delegate` to assign a task. The catalog is read each time. Use Pi's `/reload` for changes to package resources.

## Export an existing collection

Keep your original definitions wherever you maintain them. Your installer can render a profile with only the roles the user chooses. No collection name or registration is required.

1. Write one UTF-8 Markdown file per role into a staging profile's `agents/` directory. Use stable names such as `team-reviewer`. Avoid collisions with other collections and package built-ins.
2. Map the source description and role instructions to the header and body. Use simple scalar fields and comma-separated tool names. Keep the body self-contained. Relative includes, shell substitutions and skill references do not trigger a second expansion.
3. Translate required permissions only when the destination can enforce them. If a required capability has no equivalent, skip the role and explain why. Do not discard restrictions to make a role portable.
4. Keep machine-specific models and authentication outside the shared collection. For example, merge the following preference into the user's `settings.json` with an available native model ID.

```json
{
	"subagents": {
		"agentOverrides": {
			"source-mapper": { "model": "kimi-coding/kimi-for-coding" }
		}
	}
}
```

5. Run `poly specialists validate --profile <staging-profile>`. Inspect `poly specialists list --json` for package-only fields. Install regular files into the selected profile, preserve files owned by the user or other collections, then validate the combined profile.
6. Use [Pi resources](pi-ecosystem.md) for skills, prompts and extensions. Use [pi-subagents workflows](reference-workflows.md) for package-specific execution. A persona or a shared instruction file belongs to the harness that loads it.

An exporter can support multiple harnesses by rendering separate outputs from the same source. Poly reads only the rendered profile files.
