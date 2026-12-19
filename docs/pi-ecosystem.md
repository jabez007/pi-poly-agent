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

Use Pi's native package commands through the launcher:

```bash
poly pi install /absolute/path/to/reviewed-package
poly pi list
poly pi config
poly pi remove /absolute/path/to/reviewed-package
```

Installation and configuration are explicit trusted-code actions.
Packages may run dependency installation scripts.
Poly forwards these operations to Pi rather than installing packages itself.
Native Pi supports local, npm and Git package sources.

You can reference existing reviewed resources through this profile's native settings or launcher flags:

```bash
poly launch --skill /absolute/path/to/skill --prompt-template /absolute/path/to/prompt.md
```

Native extensions and their tools run as application code with your user privileges.
Before the managed launcher loads executable resources, review them and acknowledge trust once:

```bash
poly launch --trust-native-resources
```

Project resources still use native Pi's project-trust decision.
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
Poly has no custom provider-instance registry in v0.6.
Existing `platform.json`, `integrations.json` and orchestration-specific package contributions are no longer loaded.
See [migration](migration-v060.md) for preserved files and removed interfaces.

## Use the Poly command

`npm install --global @jabez007/pi-poly-agent` puts `poly` in your npm prefix's bin directory, which must be on `PATH`.
If you installed 0.17.0 or 0.17.1 as `pi-poly-agent`, run `npm uninstall --global pi-poly-agent` first, because both packages install `poly`.
From a checkout, run `npm link` once instead, and keep the checkout and its installed dependencies available while the command is linked.
`poly launch` uses the same CLI as `npm start`.
The bin loads `tsx` from Poly's own dependencies, so it works from any project directory.

## Use the Poly footer and clarification tool

Run `/poly-footer on` in the Pi TUI to replace the current footer for this session.
It shows the active runtime, permission mode, configured login path, context usage, checkout name, branch and changed path count.
Git status refreshes every 15 seconds. A rename counts as two paths.
Other extension statuses remain visible. Use `/poly-agents watch` to add active and blocked project delegate counts.
Run `/poly-footer off` to restore Pi's built-in footer. A different custom footer may need its own command to reactivate it.

A Pi model can call `poly_ask` with a question and up to eight choices.
Approve the single tool call, then select a choice or enter your own answer.
The answer becomes a tool result in the conversation. Keep secrets out of it.
Escape cancels the question without granting permission. Herdr shows the pane as blocked during the dialog.
The tool requires the interactive Pi TUI. Restricted specialists and external ACP agents do not receive it.
