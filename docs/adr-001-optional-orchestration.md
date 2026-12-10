# ADR 001: compose optional orchestration through native Pi resources

Status: accepted, 2026-12-04.

## Context

The [compatibility evaluation](subagents-compatibility.md) demonstrates that published pi-subagents 0.90.0 loads beside Poly without modification.
It already owns agent discovery, native children, workflow composition, background execution, run artifacts, FleetView, and Herdr integrations.
Its generic external CLI runner accepts stdin, literal argv, timeout, and cancellation.
Its built-in Claude and Codex runners do not automatically apply Poly's activation and billing environment guards.
Its external-job provider protocol has optional follow-up but no cancellation method.
Poly's interactive ACP registration captures its parent's input tracker and session context, so it is not a reusable independent child model registration.

## Decision

Select Option A, configuration-only orchestration integration, with a small Poly runtime interoperability command.
Users explicitly install the pinned optional Pi package through `poly pi install`.
Poly does not import pi-subagents, register a second scheduler, or install it automatically.
Use pi-subagents' existing generic external CLI runner for a bounded Poly-owned execution command.

The first command supports one-shot read-only Codex ACP execution through the existing `AcpSession`, `officialAcpFactory`, native login check, and billing guards.
It receives task text on stdin and emits the final text on stdout.
It rejects approvals rather than waiting for an unavailable UI, and it closes the session on completion, cancellation, or failure.
An explicit profile opt-in is required before this new noninteractive entry point can execute.
Unsupported runtimes and permission levels fail before execution. They are not emulated with another provider.

This small interoperability fix does not change the orchestration strategy into a custom provider adapter.
The orchestrator already understands processes. Poly supplies one guarded process command, which is also useful without the optional package.
Expand only after the first real contract is tested.

Keep persistent interactive ACP sessions and visible Herdr delegates for specialist handoff and native continuation.
The one-shot runner deliberately does not promise their continuation semantics.
Represent this difference in runtime capability metadata.

## Alternatives

| Criterion                  | A: native package and CLI composition                                               | B: custom external-job adapter                                    | C: shared execution framework                                     | D: another orchestrator                                          |
| -------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| Maintenance                | Small command and pinned compatibility tests.                                       | Provider registration, job state, reattach, and reload lifecycle. | Refactor interactive and terminal execution before a proven need. | New compatibility and upgrade burden.                            |
| Complexity                 | Existing process and workflow ownership.                                            | Extra lifecycle owner in the parent.                              | Broader interface than the first use needs.                       | Replaces a working package integration.                          |
| Runtime compatibility      | Begin with explicit read-only Codex ACP. Native Pi children stay native.            | Could add persistent ACP jobs, but requires independent sessions. | Potentially broad, still requires runtime qualification.          | Does not remove ACP tool-access or billing issues automatically. |
| Native sessions            | Interactive Poly sessions remain available. One-shot completion closes its session. | Follow-up is possible, cancellation is missing from protocol 1.   | Must preserve several existing lifecycle contracts.               | Durable alternative is archived at Pi 1.5.2.                     |
| Authentication             | Reuse Poly guards and native login. Never substitute API billing.                   | Same checks still need implementation.                            | Same checks still need implementation.                            | Provider policies differ and need another audit.                 |
| Extension interoperability | Documented stdin and argv interface.                                                | Public API available, but incomplete for required controls.       | New Poly interface requires consumers and versioning.             | Native Pi support exists, external runtime fit unproven.         |
| User experience            | Explicit install and role configuration. Standalone command also works.             | More seamless sessions only after additional lifecycle code.      | More configuration and concepts.                                  | Another tool and workflow format.                                |
| Upgrade resilience         | Version pin and actual package fixture.                                             | Coupled to optional provider protocol.                            | Coupled to both CLI and extension execution assumptions.          | Another upstream release stream.                                 |
| Dependencies               | No added production dependency.                                                     | Optional package resolution and API loading required.             | Framework code regardless of optional installation.               | Alternative package and its dependencies.                        |
| Testability                | Real process contract, deterministic ACP fixtures, separate live smoke.             | Requires process and provider-registry recovery tests.            | Larger regression scope.                                          | Another fixture and behavior matrix.                             |
| Project alignment          | Preserves Pi, provider distinctions, Herdr, and package composition.                | Useful later if persistent supervised ACP jobs become necessary.  | Premature for the bounded initial requirement.                    | No demonstrated reason to switch.                                |

## Consequences and limits

The orchestrator owns scheduling, process timeout, status, result artifacts, and stop for its external CLI child.
The command owns ACP connection and child-process cleanup inside that execution.
Herdr does not own an invisible pane for this runner because no pane is created.
Interactive Herdr delegates retain their existing ownership and remain independent of pi-subagents' worktree cleanup.

ACP parent sessions still cannot call Pi extension tools automatically.
The [ACP interoperability report](acp-extension-interoperability.md) investigated supported native MCP facilities, but this decision does not authorize unrestricted tool forwarding or imply it already works.
One-shot agents cannot steer or resume. Use an interactive Poly handoff when native continuation matters.
Read-only behavior depends on the native runtime's reported mode and sandbox policy, not on a Git worktree.

Revisit Option B only when a supported cancellation contract and a demonstrated need for supervised persistent ACP jobs justify its lifecycle cost.
Do not add an adapter merely to mirror features already supplied by the optional package.
