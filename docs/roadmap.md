# Roadmap

## v0.10.0

The supported scope is several models and runtimes in one Pi session.
Native Codex, Kimi and Z.AI remain available.
Pi is pinned to 1.7.0.
Opt-in Codex ACP runs the Codex agent through its native login alongside Pi's `openai-codex` provider.
Claude ACP is the default Claude mode; the bridge remains opt-in.
Gemini uses official Antigravity ACP.
Context handoffs remain user-reviewed, with optional MemPalace storage.
Native Pi owns resource loading and configuration.
Poly reports its own Herdr state and launcher resume command.
Workers, worktrees, review gates, agent recipes and workflow execution have been removed.

## Qualification still pending

The automated suite uses mocked providers, local protocol fixtures and native Pi resource fixtures.
It does not establish live subscription compatibility or Anthropic endorsement.
Live Claude, Gemini, Codex, Kimi and Z.AI usage needs separate owner testing.
Codex ACP 2.12.1 can initially report `unknown` while reading a native login.
Poly waits up to five seconds for that status to resolve and proceeds only when authenticated.
A supervised restart with Herdr 0.9.5 and Poly commit `212c0e9` restored the same Pi session through `poly launch` using a temporary profile and no provider authentication.
Daily use with authenticated models still needs owner testing.

The next useful work is supervised provider qualification and reporting concrete model-switching or handoff failures.
No additional orchestration engine is planned here.
