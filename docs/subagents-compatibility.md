# pi-subagents compatibility evaluation

This report evaluates the published `pi-subagents@0.90.0` artifact with Poly 0.17.3 and Pi 1.7.0.
The [ecosystem integration record](ecosystem-orchestration.md) describes the baseline, responsibility boundaries, and integration decisions.
The [fixture review](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/fixtures/vendor/pi-subagents-0.90.0.review.json) records the registry URL, MIT license, and SHA-512 integrity.
The archive is a test fixture, not a runtime dependency or an automatic installation.

## Reproduce the offline check

Use the repository's Node version and locked dependencies:

```bash
npm ci --ignore-scripts
node --import ./tests/isolate.mjs --import tsx --test tests/subagents.test.ts
```

The test verifies the archive integrity, extracts it into a disposable directory, installs the local package through Pi's `DefaultPackageManager`, and loads it alongside Poly with `DefaultResourceLoader`.
The host supplies its locked Pi peer modules. No package installation scripts or provider requests run.
The test creates a separate Poly profile and empty authentication stores.
The offline fixture uses the locked host's YAML 2.9.0. A separate final installation through `poly pi install npm:pi-subagents@0.90.0` resolved its declared YAML 2.8.3 and loaded alongside Poly without a dependency symlink or command collisions. That startup-only check sent no provider prompt.

The test exercises actual Pi sessions and the published orchestration implementation with a deterministic native-provider transport.
It invokes the extension tool directly to test its contract separately from Poly's approval UI.
It also checks that Poly's ordinary tool-call gate still refuses unapproved orchestration calls.
This is integration evidence for local code, not successful live Codex authentication or model execution.

## Artifact and extension contracts

The published package differs from the later main-branch source reviewed in Slice 1.
Its manifest points to bundled JavaScript and TypeScript declarations. It registers `subagents_enable` to activate the full `subagent` tool progressively.
Its bundled documentation uses `options` for management fields.
The later source README describes a single guided tool instead. Do not copy that newer schema into a 0.90.0 integration.

The package declares five dependencies: `@js-temporal/polyfill` 0.5.1, `acorn` 8.18.0, `jiti` 2.7.0, `undici` 8.12.4, and `yaml` 2.8.3.
Pi agent-core, AI, coding-agent, TUI, and `typebox` are optional peer dependencies.
The published bundle imports Pi peers and YAML from the host in the offline fixture. A normal npm installation resolves its declared dependencies.
The archive includes the MIT license and built-in Markdown agents. Do not modify its vendored contents.

Public package subpaths include `agents`, `delegation`, `capability-ceiling`, `workflow-resources`, `external-job-provider`, `external-runs`, `background-work`, `inspectors`, `project-panes`, and `preflight`.
The evaluated archive's declarations and bundled implementations, rather than current main, define their contract.

| Area                              | Evaluated behavior                                                                                                                              | Evidence level                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Installation and registration     | Native Pi local package installation loads Poly and pi-subagents with no command collisions. Poly remains independently installed.              | Automated actual package and SDK.                                                                               |
| Specialist definitions            | Built-in scout, reviewer, worker, oracle, and external CLI profiles use Markdown definitions. User and project overrides configure role models. | Catalog exercised. Definition and precedence source verified in bundled docs.                                   |
| Native model selection            | Foreground scout resolves the parent's exact `openai-codex/fixture` through the host registry.                                                  | Automated deterministic transport. No live OAuth claim.                                                         |
| Sequential and parallel workflows | Script files call `runs.run` and `runs.all`, collect results, and propagate earlier output into a later task.                                   | Automated real workflow engine with deterministic foreground children.                                          |
| Script isolation                  | The package uses a separate Node permission-restricted script process. Host calls require named workflow authority.                             | Source verified. This does not sandbox agent tools or guarantee blocked network access.                         |
| Background execution              | Detached runners rediscover providers and resources. They do not inherit in-memory transport overrides.                                         | Observed failed empty-auth experiment. Successful native background execution remains unverified.               |
| Persistent artifacts              | Native runs and workflows record IDs, results, sessions, and receipts.                                                                          | Foreground results exercised. Cold restart and native background recovery unverified.                           |
| FleetView and supervision         | Status, stop, steer, resume, and a fleet inspector are implemented for eligible native children.                                                | Source verified. No keyboard-driven TUI qualification.                                                          |
| Worktrees                         | Workflow children can request isolated Git worktrees. Clean-source admission and explicit cleanup apply.                                        | Source verified. No claim of security isolation or automatic merge.                                             |
| Herdr                             | Native metadata bridge, project panes, and worktree provider already exist.                                                                     | Source verified. Actual combined Herdr session remains unverified.                                              |
| Context and progressive discovery | Fresh, fork, and profile context, scoped model overrides, and tool activation are package-owned.                                                | Tool catalog and foreground fresh context exercised. Fork and background context propagation unverified.        |
| External jobs                     | Public provider contract supports start, status, result, reattach, and optional follow-up. It has no cancellation operation in version 1.       | Published declarations inspected. A cancellable ACP provider cannot be assumed to fit this contract completely. |
| External runs                     | Registering run state makes an existing execution visible without transferring process ownership.                                               | Published API source verified. Not an execution adapter.                                                        |

## Runtime scenario matrix

This matrix records Slice 2. Slice 5 subsequently qualified a bounded Codex ACP child through the real external CLI runner, as described in the [optional orchestration guide](optional-orchestration.md#qualification). Other live combinations remain unverified. The automated column states only what the offline experiment proves.

| Scenario                         | Automated or source result                                                                               | Integration requirement or limitation                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Native parent, native child      | Foreground single child and scripted parallel and sequential children pass with deterministic transport. | Use an exact available native model. Background needs provider discovery in its runner.                                                   |
| Native parent, Claude Code child | Published `claude-code` and `claude-code-writer` external CLI profiles exist.                            | Async one-shot execution. Native login and trusted user settings required. Poly billing guards do not cover those commands automatically. |
| Native parent, Codex child       | Published `codex-exec` and writer profiles exist.                                                        | Async one-shot execution. Native login required. Poly billing guards do not cover those commands automatically.                           |
| Native parent, Antigravity child | Generic external CLI runners can invoke a configured executable. No built-in Poly ACP runner.            | Needs an explicit supported command or small execution interface. Do not assume headless Antigravity argv.                                |
| ACP parent, native child         | Pi extension tools are absent from the ACP protocol.                                                     | Unsupported through automatic tool registration. Requires a separately configured supported tool transport.                               |
| ACP parent, external child       | Same ACP tool-access gap.                                                                                | Native runtime MCP configuration may supply its own tools. Poly sends an empty server list and must not claim those tools are inherited.  |
| Parallel read-only agents        | Two deterministic foreground scouts run and results return.                                              | This establishes orchestration, not OS-enforced read-only execution.                                                                      |
| Sequential workflows             | The second task consumes the first child's output.                                                       | Explicit output propagation. No implicit shared private runtime context.                                                                  |
| Background agents                | Empty-auth detached native children fail with no API key, without provider fallback.                     | Live background completion and notifications need configured authentication.                                                              |
| Herdr workspaces                 | Both projects implement native Herdr interfaces.                                                         | Combined pane state and metadata ownership require terminal qualification.                                                                |
| Git worktrees                    | Existing Poly and pi-subagents implementations both provide worktree paths.                              | Select one lifecycle owner for each execution. Do not wrap a managed child in a second worktree manager.                                  |
| Session restart                  | Poly persists ACP bindings. pi-subagents persists run artifacts separately.                              | Cold recovery of the combined environment is unverified. One-shot CLI profiles cannot resume native sessions.                             |

## External CLI runners and persistent ACP

The initial parallel scout check establishes execution and collection, not a read-only tool policy. The evaluated built-in scout includes Bash and Write. Slice 8 separately verifies the public capability ceiling removes mutation tools and refuses unauthorized roles. See [execution policies](execution-policies.md).

The package's built-in Codex runner owns `codex exec --json`, uses `read-only` or `workspace-write`, requests approval policy `never`, and checks terminal JSONL plus a final-message artifact.
The Claude profiles own `claude -p` argv. The advice profile has no tools. The writer permits file tools without Bash.
They retain normal native login rather than requiring a separately billed API key.
Their safety receipts describe requested adapter settings, not measured confinement. Wrapper commands and trusted user hooks can change behavior.

Generic external CLI runners accept argv arrays and stdin without a shell, collect stdout and stderr artifacts, and support timeout and stop.
They intentionally reject native-child options they cannot implement, including Pi tools, fork context, foreground interaction, steer, and resume.
These runners already solve bounded cross-provider advice and editing without an ACP provider adapter.

Poly's ACP sessions offer independent native conversation bindings, discovered runtime models and modes, interactive permission dialogs, cancellation, and explicit native restoration.
They remain useful for interactive specialist handoffs and continuing a native conversation after returning to Pi.
They should not be replaced with ephemeral one-shot subprocesses merely to make all execution look the same.

## Findings for the integration decision

- Configuration-only installation is viable. It does not by itself establish ACP parent tool access, independent ACP child sessions, or equivalent permission policies.
- Reuse the published CLI runner contract for a first bounded cross-runtime result. A small Poly-owned execution command can preserve its guards without becoming another workflow engine.
- An external-job adapter adds follow-up but lacks a public cancellation method in the evaluated protocol. It also requires a parent-owned job registry and recovery lifecycle. Do not add that machinery before it solves a demonstrated requirement.
- Preserve standalone Herdr delegation for visible interactive children. Keep workflow supervision and artifacts with pi-subagents for its own executions.
- Do not enable every upstream writer profile merely because its parent has approved one orchestration tool. Use explicit role and execution configuration.

The compatibility test passes without modifying pi-subagents. No live provider or combined Herdr TUI result is claimed.

The local preflight found Codex CLI 0.171.0 using ChatGPT login, Claude Code 2.1.335 reporting API-key authentication, `agy` 1.2.14, and Herdr 0.9.5.
Version commands and authentication status do not qualify execution. Claude subscription-backed execution is unverified in this environment.
