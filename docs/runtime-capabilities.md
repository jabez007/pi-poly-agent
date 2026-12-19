# Runtime capabilities

Run `poly runtimes` after bootstrap to print versioned JSON describing Poly's runtime integrations.
Use `--profile` to inspect another profile.
The command reads configuration and dependency metadata. It does not start agents, discover live models, inspect credentials, or probe subscriptions.
[The implementation](../src/runtime-capabilities.ts) and [contract tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/runtime-capabilities.test.ts) define version 1.

`provider` identifies the execution path. A model ID is a separate choice.
`openai-codex` uses Pi's loop and tools. `codex-acp` uses native Codex through ACP.
`enabled` describes profile activation, not authentication or executable availability.
Unknown custom providers have no Poly capability contract and remain owned by their registering Pi extension.

| Field                                | Meaning                                                                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `execution`                          | `pi`, `acp`, or the direct-input Claude `bridge`.                                                                                                                              |
| `authentication`                     | Credential owner and intended authentication path. `billingEnvironmentGuard` describes Poly's environment checks, not account entitlement or native configuration attestation. |
| `interactive`                        | The runtime is selectable in the managed Pi TUI when enabled and available.                                                                                                    |
| `oneShot`                            | `read-only` for the supported Codex ACP command, false for other paths. This describes support rather than activation.                                                         |
| `oneShotEnabled`                     | The profile enables both Codex and its separate read-only execution opt-in. This does not verify native authentication.                                                        |
| `sessionContinuation`                | Pi history, a native ACP session binding, or a bridge turn authorized by direct input.                                                                                         |
| `restoration`                        | Native Pi history restoration, conditional ACP `loadSession` support, or unsupported. A runtime's advertised capability still has to succeed.                                  |
| `readOnly`                           | A required policy mechanism, not a guarantee that every action is safe. Native Pi needs tool selection. ACP needs an offered native mode.                                      |
| `workspaceEditing`, `shellExecution` | Pi tools under Poly's approval gate, or the external runtime's own policy. Neither implies arbitrary unattended execution.                                                     |
| `unattended`, `approval`             | Whether tool approval is needed, runtime policy applies, or unattended use is unsupported. External requests that reach Poly use its single-use UI.                            |
| `structuredResults`                  | Whether Poly promises a typed final execution result. False. Pi tool results and ACP notifications do not establish a uniform final-result schema.                             |
| `streaming`                          | Pi events or ACP notifications supply incremental output and progress. Native runtime detail can differ.                                                                       |
| `steering`, `cancellation`           | Pi's native steering, unsupported steering, Pi abort, or ACP cancellation followed by connection cleanup.                                                                      |
| `extensionTools`                     | Whether the loop uses Pi tools. False for ACP, even if the same model family appears in Pi.                                                                                    |
| `worktrees`                          | Every integration can use a caller-selected Git directory. This neither allocates a worktree nor grants an OS sandbox.                                                         |
| `herdrDelegate`                      | Whether the existing `poly delegate` CLI accepts this integration as a target, still subject to activation and policy.                                                         |

Keep native runtime modes and provider-specific configuration visible to their callers.
Do not infer equivalent permissions from an `auto` label or silently emulate missing operations.
Use [the compatibility report](subagents-compatibility.md) for orchestration-specific limitations and [security limits](security.md) for permission details.

## Inspect the active runtime

Run `/poly-status` in Pi to see the selected model, execution loop, permission mode and context usage above the provider configuration.
The authentication label describes the configured login path. Poly does not inspect account balances or infer subscription eligibility.

For a Pi model the estimate comes from Pi. For ACP, the runtime supplies context and optional cumulative session cost through `usage_update`.
Poly displays the reported unit and marks missing readings as unknown. A new request clears the previous reading.
The model registration limits and zero-filled per-message counters required by Pi are compatibility values. They cannot establish remaining context or price for an ACP session.
