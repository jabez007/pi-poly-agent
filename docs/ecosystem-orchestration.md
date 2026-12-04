# Ecosystem integration initiative

This document records the source baseline, compatibility evaluation, and decisions for optional ecosystem orchestration.
The baseline is Poly 0.17.3 at `c0910171349849bd67786886fc34cd8b5da3961f`.
The evaluation began on 2026-12-04. The existing [architecture](architecture.md) remains the source for module ownership.
Provider setup belongs in [providers](providers.md), resource installation in [native Pi resources](pi-ecosystem.md), and permissions in [security limits](security.md).

## Evidence rules

"Automated" means a deterministic test exercised the implementation, usually with empty authentication stores and local protocol fixtures.
"Source verified" means the evaluated source implements the behavior, without a live provider claim.
"Historical live" means the repository records an earlier qualification. It is not a new check or comprehensive acceptance.
"Unverified" means the recorded evaluation has not exercised the combination with its actual provider or terminal host.
Installed executables and successful package loading do not establish authenticated execution.

## Current architecture

[Poly's extension](../src/extension.ts) registers guarded native providers, ACP providers, reviewed handoffs, optional memory, and Herdr lifecycle reporting in Pi.
Pi owns model selection, local session history, tools, resources, and the interactive TUI.
Poly has no workflow scheduler. [The launcher](../scripts/cli.ts) forwards package operations to Pi and delegates interactive children through Herdr.

The seams already available for reuse are `AcpSession`, `AcpRuntime`, `officialAcpFactory`, `assertRequest`, and `assertInvocationEnvironment`.
[ACP registration](../src/providers/claude-acp-extension.ts) owns one session and saved binding per provider registration.
It captures the parent input tracker and extension context. Inheriting that provider in an in-process child does not establish an independent ACP child session.
This distinction matters because model registration is not a general runtime execution interface.

| Capability                        | Baseline and evidence                                                                                                                                                                                                                                                                                                                                                                     | Qualification                                                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Native Codex                      | `openai-codex` wraps Pi's builtin provider, guards its endpoint, and disables transport retries. Pi owns ChatGPT OAuth. [Policy](../src/policy.ts), [foundation tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/foundation.test.ts).                                                                                                 | Automated. Live switching and restoration still need owner qualification.                                                              |
| Kimi and Z.AI                     | Native Pi loop. Kimi keys require acknowledgment. Z.AI requires a coding-plan opt-in. [Policy](../src/policy.ts), [provider tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/provider-session.test.ts).                                                                                                                               | Automated. No new live Z.AI qualification.                                                                                             |
| Claude Code                       | Default opt-in `claude-acp` preserves the native loop, settings, tools, and login. The separate opt-in bridge uses Pi tools and requires direct interactive input. [Claude ACP](../src/providers/claude-acp.ts), [bridge](../src/providers/claude.ts), [tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/claude-acp.test.ts).         | Automated protocol and mocked SDK checks. Earlier live checks are listed in [roadmap](roadmap.md).                                     |
| Codex ACP                         | Pinned adapter starts the selected native Codex executable, requires authenticated native status, and selects discovered models. [Runtime](../src/providers/codex-acp.ts), [process tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/acp-process.test.ts).                                                                            | Automated. Historical live reviewed-summary check.                                                                                     |
| Antigravity ACP                   | Official `agy acp`, cached native login, reported models and modes. [ACP](../src/providers/acp.ts), [tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/acp.test.ts).                                                                                                                                                                   | Automated. Historical live delegate checks with `agy` 1.5.21.                                                                          |
| Other ACP agents                  | Profile-owned `acpAgents` commands use literal argv, common registration, permission UI, and bindings. They retain native mode and are refused as Herdr delegate targets. [Policy](../src/policy.ts), [process tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/acp-process.test.ts).                                                 | Automated. Historical OpenCode 1.18.29 check only.                                                                                     |
| Session switching and restoration | Pi history stores ACP bindings. `session/load` requires advertised support and matching cwd. Failed restoration preserves history and requires explicit `new`. [ACP](../src/providers/acp.ts), [context tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/context-v02.test.ts).                                                        | Automated. Daily TUI use across reloads remains unverified.                                                                            |
| Context handoff                   | Reviewed, bounded, sourced handoff in Pi history. ACP catch-up sends bounded text, not native tools or private runtime state. [Handoff](../src/handoff.ts), [stream](../src/providers/stream.ts), [tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/handoff.test.ts).                                                                 | Automated. Historical session-API summary checks are not keyboard-driven acceptance.                                                   |
| Standalone delegation             | `poly delegate`, `wait`, `list`, and `cancel` create Herdr children and retain records and text results. [CLI](../scripts/cli.ts), [resume helpers](../src/herdr-resume.ts), [CLI tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/poly-bin.test.ts).                                                                                 | Automated fake Herdr. Historical parent-quit smoke check. No workflow composition, persistent execution queue, or concurrency limiter. |
| Herdr and worktrees               | Herdr owns panes and workspace creation. Poly reports state and launcher resume metadata. Delegation can request a separate worktree. Cancellation retains worktrees. [Reporter](../src/herdr.ts), [tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/herdr.test.ts).                                                                  | Automated sockets and fake CLI. Worktrees isolate Git changes, not user privileges.                                                    |
| Native packages                   | Bootstrap preserves Pi resource settings. `poly pi install/remove/list/config` forwards to pinned Pi. Explicit resource trust precedes managed executable loading. [Profile](../src/profile.ts), [ecosystem tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/ecosystem.test.ts).                                                      | Automated real SDK and offline package fixture. No separate Poly package manager.                                                      |
| Permissions and billing           | Managed Pi tool calls require one interactive approval each. ACP forwards contextual single-use approvals and checks runtime-specific billing environment names. No provider fallback. [Extension](../src/extension.ts), [policy](../src/policy.ts), [guard tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/runtime-guards.test.ts). | Automated. Runtime modes differ. A native mode name is not proof of confinement or subscription entitlement.                           |
| Extension tools in ACP            | ACP initialize advertises no Pi tools. Both new and restored sessions receive `mcpServers: []`. [ACP](../src/providers/acp.ts), [protocol tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/acp-process.test.ts).                                                                                                                      | Source verified and protocol tested. Registering `subagent` in Pi cannot make it callable from ACP.                                    |
| MemPalace                         | Optional wing-scoped retrieval and reviewed checkpointing. Failure preserves local history. [Memory](../src/memory.ts), [context](../src/memory-context.ts), [tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/memory.test.ts).                                                                                                       | Automated mocked MCP. No new live memory check.                                                                                        |
| Diff and recovery                 | Optional `pi-git-diff` 0.1.1 loads beside Poly and reads an edit made outside Pi's tools. [Regression test](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/pi-git-diff.test.ts).                                                                                                                                                           | Automated real extension. No automatic cross-runtime undo or Git checkpoint manager.                                                   |

Dependency versions come from [package.json](../package.json) and [package-lock.json](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/package-lock.json).
The evaluated Pi runtime is `@earendil-works/pi-coding-agent` 1.7.0, not an assumed latest release.
Its installed `docs/sdk.md`, `docs/packages.md`, `docs/extensions.md`, and exported declarations define the SDK and resource contracts used by Poly.

## Ecosystem comparison

References are immutable source snapshots unless a later experiment records another artifact.

| Project              | Snapshot                                                                                                                               | Relevant implementation and comparison                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T3Code               | [`d43a072f1b10044a944b0187c73041a118e83e8e`](https://github.com/pingdotgg/t3code/tree/d43a072f1b10044a944b0187c73041a118e83e8e)        | `packages/provider-core/src/server/ProviderAdapter.ts` separates provider session, turn, policy, workspace, and event state. `apps/server/src/persistence/OrchestrationEventStore.ts` persists orchestration events. Explicit capability and policy metadata are useful references. Its server and application UI architecture does not justify replacing Pi or adding a service to Poly. |
| Ben Davis's setup    | [`5a0863f442402aa35cb0830805d67639957c7172`](https://github.com/davis7dotsh/my-pi-setup/tree/5a0863f442402aa35cb0830805d67639957c7172) | `extensions/subagents/src/backend.ts` separates Pi SDK, Claude streaming SDK, and Codex app-server backends. Claude and Codex backends preserve their native conversations. Background terminals, file search, and ask-user are separate extensions. Reuse composable specialist workflows and explicit handoffs, without importing another runtime manager.                              |
| pi-subagents         | [`bee7e4b9e30f787282a0a95d39ea52ba4464bc4c`](https://github.com/nicobailon/pi-subagents/tree/bee7e4b9e30f787282a0a95d39ea52ba4464bc4c) | Primary candidate. Package manifest says 0.90.0 while README describes 0.91. Native children, scripted workflows, async artifacts, FleetView, worktrees, Herdr metadata, public external-job and external-run interfaces already exist. Pin the evaluated published artifact separately before implementation.                                                                            |
| pi-subagentura       | [Repository](https://github.com/lmn451/pi-subagentura)                                                                                 | Evaluated checkout manifest 4.5.1. Attachable children and reusable workflow scripts support several terminal hosts, including Herdr. Alternative if the primary candidate cannot satisfy the needed seam. Not an added dependency.                                                                                                                                                       |
| pi-durable-subagents | [Repository](https://github.com/xian0x5a/pi-durable-subagents)                                                                         | Final manifest 0.4.7. README explicitly marks the repository archived and maintained through Pi 1.5.2 only. Transcript-based supervision and native child interaction are references. Do not adopt an unmaintained runtime dependency.                                                                                                                                                    |
| Herdr                | [`e8d7d9705a7a2c89cef4dd42079379f05685af87`](https://github.com/herdrdev/herdr/tree/e8d7d9705a7a2c89cef4dd42079379f05685af87)          | Manifest 0.9.5. Native CLI and socket APIs own panes, workspaces, and worktrees. `docs/next` includes unreleased material, so it is not evidence of released behavior. Keep Poly's tested CLI contracts and verify any new command.                                                                                                                                                       |

| Outcome                                             | Poly baseline                                                 | Ecosystem opportunity                                                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Multiple native models and external coding runtimes | Implemented with distinct authentication and execution paths. | Preserve this capability rather than normalize every runtime into Pi tools.                                                                          |
| Specialist definitions and configurable role models | Missing as a Poly feature.                                    | pi-subagents agent Markdown and model overrides. Already outside Poly's runtime responsibility.                                                      |
| Sequential, parallel, and scripted workflows        | Missing as a Poly feature.                                    | pi-subagents workflows and artifacts. Do not build a second engine.                                                                                  |
| Background work and supervision                     | Herdr delegate records and result files only.                 | pi-subagents async status, FleetView, stop, and notifications. Avoid two owners for one process.                                                     |
| Cross-runtime one-shot advice                       | Interactive Herdr delegates exist.                            | pi-subagents already has external CLI runners, including code-owned Claude and Codex profiles. Evaluate their authorization and billing assumptions. |
| Native external-session continuation                | ACP binding and restore implemented.                          | External CLI runners explicitly lack steer, resume, and foreground interaction. Poly's persistent ACP sessions remain useful.                        |
| ACP parent invoking Pi extensions                   | Missing.                                                      | Investigate supported MCP configuration. An implicit tool registry bridge is insufficient.                                                           |
| Browser dashboard and centralized scheduler         | Intentionally outside Poly's scope.                           | Retain terminal-native Pi and Herdr.                                                                                                                 |

## Gaps, risks, and debt

1. Poly's per-tool interactive approval prevents unattended native Pi children from completing ordinary tool work. Do not remove that default globally.
2. Native external CLI runner profiles do not automatically inherit Poly's activation or billing environment checks. Package availability alone cannot establish safe subscription routing.
3. In-process ACP provider closures retain parent input and session state. Treat ACP child model selection as unsupported until independently tested, rather than borrowing the parent's session.
4. ACP has no automatic access to Pi extension tools. A bridge requires a supported explicit mechanism and a narrow authorization contract.
5. Herdr delegates have stable IDs and atomic text results, but no explicit durable failure or cancellation state. Process disappearance is not successful completion.
6. Native modes have different guarantees. Claude Auto and Antigravity Auto cannot be equated to Codex workspace-write. Child ceilings are local policy, not an operating-system sandbox.
7. Native Pi tool-based checkpoints cannot observe every external edit. Git review and selected-file recovery must stay separate from conversation rollback.
8. Generic ACP commands inherit the process environment and own their authentication. Poly does not attest their billing path.
9. Upstream pi-subagents README and manifest drift requires artifact-specific tests. Optional extensions can also contend over Herdr metadata or lifecycle events.
10. Existing `polyExtension` and `registerAcp` combine several responsibilities in long functions. ESLint's configured complexity limit is 12 per function. Long source length alone is not a threshold failure. Avoid unrelated refactoring during integration.

There are no `TODO`, `FIXME`, `XXX`, or `HACK` markers in baseline `src` and `scripts`, as checked with `rg`.
That is not evidence of no debt. The limitations above come from source, tests, and the [recorded qualification gaps](roadmap.md#qualification-still-pending).

## Responsibility boundaries

| Owner                            | Responsibility                                                                                                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pi                               | Interactive TUI, native model loop, local history, tools, resource loading, and package installation.                                                                 |
| Poly                             | Runtime activation, provider registration, authentication and billing checks, ACP transport and bindings, reviewed handoffs, and standalone cross-runtime delegation. |
| Optional orchestration extension | Specialist discovery, workflow composition, concurrency, supervision, and artifacts for the executions it owns.                                                       |
| Herdr                            | Terminals, pane visibility, workspace placement, and worktree creation.                                                                                               |
| MemPalace                        | Optional project knowledge and reviewed checkpoints.                                                                                                                  |
| Git                              | Authoritative source state, change isolation, review, and integration.                                                                                                |

An orchestration extension must not independently close a Poly-owned pane or delete its worktree.
Poly must not become the scheduler for native Pi children that the extension already supports.

## Incremental delivery plan

| Slice | Next observable result                                                          | Check                                                                                 |
| ----- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1     | Evidence-based baseline and progress record.                                    | Repository checks, documentation links, source-to-test review.                        |
| 2     | Pinned pi-subagents compatibility report and reproducible isolated experiments. | Real package load and contract tests, separately labelled live results.               |
| 3     | Integration decision with rejected alternatives.                                | Compare configuration-only support before proposing an adapter.                       |
| 4     | Small runtime capability contract.                                              | Metadata distinguishes execution paths and unsupported operations.                    |
| 5     | Optional end-to-end cross-runtime orchestration.                                | Reuse a proven upstream runner or existing ACP execution seam.                        |
| 6     | Explicit ACP parent-tool interoperability result.                               | Protocol evidence and a narrow bridge only if justified and supportable.              |
| 7     | Predictable standalone delegation lifecycle.                                    | Failure, cancellation, ownership, and recovery regression tests.                      |
| 8     | Practical configured execution permissions.                                     | Defaults preserved, child authorization limits tested, runtime guarantees documented. |
| 9     | Reproducible composable workflow examples.                                      | Upstream format validation with configurable model mappings.                          |
| 10    | Coherent terminal development and recovery guide.                               | Existing packages and Git behavior verified before recommending them.                 |
| 11    | Final regression and review-ready PR.                                           | Full offline gates, packaging validation, and separate live qualification ledger.     |

Later slices may be subdivided or select documentation-only outcomes where supported behavior does not justify new execution code.
An unavailable provider remains an explicit qualification gap, not a reason to fabricate a successful run.

## Integration decision

The [pi-subagents compatibility report](subagents-compatibility.md) records the pinned artifact, reproduction commands, scenario matrix, and public API limits.

### Decisions

- [ADR 001](adr-001-optional-orchestration.md) selects native optional package installation and its existing external CLI runner. A small explicit one-shot Codex ACP command reuses Poly's transport and guards. No custom job provider or shared scheduler is needed.
- Keep module ownership in the existing architecture document and compatibility evidence in this evaluation.
- Keep pi-subagents optional and evaluate its supported runners before adding a Poly adapter.
- Do not adopt another multiplexer, service, workflow engine, or memory requirement.

## Final qualification and remaining work

The following limits remain explicit:

- ACP parents cannot automatically invoke Pi extension orchestration tools. No unrestricted MCP proxy is added.
- `poly exec` supports only fresh read-only Codex ACP. Interactive continuation and native runtime-specific capabilities remain in existing Poly paths.
- Claude subscription-backed execution was not qualified. Live Claude, Antigravity, Kimi, Z.AI, generic ACP, native background provider execution, and authenticated multi-model parallel workflows remain unverified in the recorded evaluation.
- Cancellation, failure, approval denial, and recovery have deterministic coverage. Live cancellation, subscription failure recovery, and cold restart of the combined orchestrator need further qualification.
- Full Herdr workspace and pane interaction, AstroNvim, and LazyGit interaction remain unverified.
- Standalone delegates retain text results, retryable waits, and interactive ownership. They have no durable failure-state queue or standalone concurrency limiter.
- Native child tool restrictions and trusted extensions are not OS sandboxes. Native runtime policy and configuration remain meaningful.
- Managed writer worktrees, patch capture and integration, and live reviewer quality require supervised qualification before relying on those examples for production work.
- No new live MemPalace check ran. Memory remains optional and conversation checkpoints are separate from source recovery.

Additional live qualification needs the relevant native login, provider availability, and an appropriate interactive environment.
