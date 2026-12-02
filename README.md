# Pi Poly Agent

Several models and runtimes in one [Pi](https://github.com/badlogic/pi-mono) session: native Codex, Kimi and Z.AI, plus opt-in Codex, Claude Code, Gemini and profile-configured local ACP agents.
Pi owns the terminal, sessions and native packages.
Poly adds runtime selection and user-reviewed context handoffs.

Use Node >=22.19, then run:

```bash
npm ci --ignore-scripts
npm run bootstrap
npm run doctor
npm start
```

Use `/login` for Pi-managed providers and `/model` to switch models.
Codex ACP, Claude and Gemini are off by default in `.poly/agent/poly.json`.

- Codex ACP: run `codex login`, enable `codex.enabled`, then use `/poly-codex-discover`; native `openai-codex` remains available.
- Claude: run `claude auth login` yourself, enable `claude.enabled`, then discover models once with `/poly-claude-discover`.
  ACP is the default; `claude.mode: "bridge"` selects the alternative Pi tool loop.
- Gemini: run `agy` yourself and sign in, enable `google.enabled`, then discover models once with `/poly-google-discover`.

Select remembered models with `/model`; enabled ACP runtimes start on your next input. Missed turns are included by default. Use `/handoff` and `/handoff-use` for curated context.
Configure [other local ACP agents](docs/providers.md#profile-configured-acp-agents) with `acpAgents`; OpenCode is tested. MemPalace is optional.

See [provider settings](docs/providers.md), [native Pi resources](docs/pi-ecosystem.md), [Herdr setup](docs/herdr.md) and [migration to v0.6](docs/migration-v060.md).
Use `poly launch` in a [Herdr pane](docs/herdr.md) for managed session restoration; Herdr handles terminal sessions and background helpers.

[Hand a task to another model](docs/herdr.md#hand-a-task-to-another-model) with `poly delegate`, then read its answer with `poly delegate wait`.

GPL-3.0-or-later; see [LICENSE](LICENSE).
