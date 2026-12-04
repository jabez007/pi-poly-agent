# ACP parents and Pi extension tools

An ACP parent does not acquire Pi's `subagent` tool when pi-subagents loads.
Poly models the native runtime as a provider. Its ACP prompt contains user text and bounded catch-up, not Pi's tool definitions or extension event bus.
[Runtime metadata](runtime-capabilities.md) reports `extensionTools: false` for every ACP integration.

## Verified protocol boundary

[The ACP client](../src/providers/acp.ts) advertises an empty `clientCapabilities` object and sends `mcpServers: []` on both `session/new` and `session/load`.
The [wire tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/acp-process.test.ts) verify these messages, including restored sessions.
[Claude protocol tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/claude-acp.test.ts) additionally reject unexpected session metadata and tool or prompt overrides.
These are local protocol fixtures, not live orchestration tests against every provider.

| Operation through a Pi extension                                  | Claude ACP                                             | Codex ACP                                              | Antigravity ACP                                        | Configured ACP                             |
| ----------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------ |
| Discover or invoke `subagent`                                     | Not exposed                                            | Not exposed                                            | Not exposed                                            | Not exposed                                |
| Submit and inspect an orchestration task                          | Not exposed                                            | Not exposed                                            | Not exposed                                            | Not exposed                                |
| Receive extension-native completion notifications as tool events  | Not exposed                                            | Not exposed                                            | Not exposed                                            | Not exposed                                |
| Consume typed tool results, steer, or stop via Pi extension tools | Not exposed                                            | Not exposed                                            | Not exposed                                            | Not exposed                                |
| Continue the native parent conversation                           | Existing ACP prompt and session path remains available | Existing ACP prompt and session path remains available | Existing ACP prompt and session path remains available | Agent-dependent ACP path remains available |

Pi can render an extension notification locally. That does not establish that an active ACP conversation consumes it, starts a turn, or can reply through the extension's tools.
ACP catch-up can include selected extension message text on a later prompt, but text is not a tool transport or completion acknowledgment.
No live ACP-parent orchestration combination is qualified by this initiative.

## Supported upstream mechanisms and the remaining gap

The [ACP session-setup contract](https://agentclientprotocol.com/protocol/v1/session-setup) supports an explicit MCP server list when creating or loading a session.
It does not automatically serialize a host's in-process extension tools.
The installed Claude adapter 0.112.0 accepts client-supplied MCP definitions in `dist/v1/acp-agent.js`.
Codex adapter 2.12.1 accepts MCP session configuration in its bundled `dist/index.js`.
The exact adapter versions are [pinned by Poly](../package.json).
Native runtime settings may independently load their own MCP servers. Those servers retain native authentication and permission rules.
The empty Poly server list is not a claim that native settings disable every MCP integration.

Pi-subagents 0.90.0 exposes in-process event-bus RPC and TypeScript registration interfaces.
Its published `delegation` and `external-job-provider` declarations do not provide an MCP server for an external ACP parent to call.
A bridge would need an explicit parent-session identity, restricted task authority, transport lifetime, cancellation, completion routing, and reload recovery.
Launching an unrestricted Pi-tool proxy would bypass the policy and ownership distinctions this initiative preserves.

The practical decision is to retain the documented gap rather than add that extra host and authority protocol now.
No MCP process, listener, credential access, or automatic execution grant is added.
An operator may configure a reviewed native MCP integration separately, but it needs its own live qualification and does not establish access to the current Pi session.

## Work with the current boundary

Use a native Pi parent when the workflow needs the optional package's tools, FleetView, and notifications.
Use `/handoff` and `/handoff-use` to review context before switching to an ACP specialist, then continue directly in that runtime.
Use existing [Herdr delegation](herdr.md#hand-a-task-to-another-model) when you need a visible, interactive child.
An ACP runtime with an authorized native shell can invoke the bounded `poly exec` command or standalone delegation CLI under its own policy.
That remains native shell execution, not transparent Pi-tool interoperability.
The read-only command grants no approval and cannot widen its policy based on the parent runtime's mode.

Revisit a bridge when an upstream MCP transport for the owning Pi session, or a sufficiently narrow supported ACP facility, removes the need for a second lifecycle manager.
