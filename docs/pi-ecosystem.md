# Native Pi resources

The pinned Pi runtime is 1.7.0.
Pi owns packages, extensions, skills, prompt templates, themes and custom providers.
Poly does not load a separate orchestration package format.
The [optional orchestration guide](optional-orchestration.md) covers the evaluated pi-subagents package and guarded cross-runtime advice.
The [reference workflows](reference-workflows.md) compose optional role definitions, planning, review, debugging, and second opinions in the package's native format.

Bootstrap creates the isolated `~/.poly/agent` profile, or the profile that `PI_POLY_PROFILE` or `--profile` names.
The managed launcher sets `PI_CODING_AGENT_DIR` and `PI_POLY_PROFILE` to that profile.
It does not copy another profile's authentication store.

## Install resources

Use `poly pi` to manage packages in the selected profile. Review the package before installation. Dependencies can run installation scripts.

```bash
poly pi install /absolute/path/to/reviewed-package
poly pi list
poly pi config
poly pi remove /absolute/path/to/reviewed-package
```

Poly forwards these operations to Pi. Pi accepts local, npm, and Git package sources.

To use an existing skill or prompt template, add it to the profile's Pi settings or pass the path at launch.

```bash
poly launch --skill /absolute/path/to/skill --prompt-template /absolute/path/to/prompt.md
```

Native extensions and their tools run as application code with your user privileges.
Review the profile's packages, extensions, and MCP configuration before you grant trust. The following command records your decision for this profile.

```bash
poly launch --trust-native-resources
```

Poly remembers this decision across launches, so review new code when you add or upgrade packages.
Pi asks separately whether to trust project resources.
Use Pi's `/reload` after changing resources.

### Use a personal or team collection

Point your installer and `poly launch` at the same profile. A collection can supply [specialists](specialists.md#export-an-existing-collection), skills and prompt templates independently.
Review the installed prompts and skills before use.
For an interactive slash prompt such as `/commit` or `/skill:codebase-design`, Pi expands the resource.
If the text changed, Poly previews the entire outgoing ACP prompt, including paths, arguments and any catch-up history.
Submit it unchanged to send it. Editing it or pressing Escape cancels delivery.
The native runtime still owns its tools and permissions. A skill that assumes a particular Pi tool may need different instructions there.
Poly does not copy Pi's system prompt, persona or installed extensions into an ACP agent.
Claude bridge keeps its direct-input rule.

`poly doctor` inspects installed resource metadata without importing extensions or starting providers.

Native custom providers can be supplied through Pi's own extensions and model configuration.
Poly ignores the old `platform.json` and `integrations.json` files and orchestration-specific package contributions.
See [migration from the old worker system](migration-v060.md) for details.

## Use the Poly command

Keep the npm prefix's `bin` directory on `PATH` so Herdr can run `poly` when it restores a session.
See the [installation steps](../README.md#start-a-pi-session) or [upgrade an existing profile](troubleshooting.md#upgrade-an-existing-poly-profile).

## Run from a checkout

From the repository root, install the locked dependencies and start Pi. These commands use the same profile as the global installation unless you set `PI_POLY_PROFILE`.

```bash
npm ci --ignore-scripts
npm run bootstrap
npm run doctor
npm start
```

For a different project, use `npm start -- --project /absolute/path/to/project`.
You can also run the CLI directly, for example `node bin/poly.mjs runtimes`.
To make this checkout available as `poly` on `PATH`, run `npm link` and keep the checkout and its dependencies installed.
Run `poly bootstrap` after switching installations to update the extension path in the profile.

## Use the Poly footer and clarification tool

Run `/poly-footer on` in the Pi TUI to replace the current footer for this session.
It shows the active runtime, permission mode, configured login path, context usage, checkout name, branch and changed path count.
Git status refreshes every 15 seconds. A rename counts as two paths.
Use `/poly-agents watch` to add active and blocked project delegate counts alongside other extension statuses.
If [pi-subagents is installed](optional-orchestration.md#inspect-active-children-from-poly), watch shows its session count separately.
Run `/poly-footer off` to restore Pi's built-in footer. A different custom footer may need its own command to reactivate it.

A Pi model can call `poly_ask` with a question and up to eight choices.
Approve the single tool call, then select a choice or enter your own answer.
The answer becomes a tool result in the conversation. Keep secrets out of it.
Escape cancels the question without granting permission. Herdr shows the pane as blocked during the dialog.
The tool requires the interactive Pi TUI. Restricted specialists and external ACP agents do not receive it.
