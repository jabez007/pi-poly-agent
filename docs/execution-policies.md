# Execution policies for specialist work

Keep Poly's interactive approval default. Configure the authority of a delegated task before starting it.
Approving an orchestration call authorizes the configured child execution. It does not make every external runtime obey Pi's tool hook.
Trusted extensions and native runtime helpers retain your user privileges.

| Work                                                | Practical policy                                                                                                            | Limits                                                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Research, architecture, or review through native Pi | Explicit read, grep, find, and ls tools. Suppress child extensions and skills unless reviewed.                              | Tool selection is not OS confinement. Read access can extend outside the checkout. Shell access can mutate files even for an agent called "reviewer". |
| Codex read-only second opinion                      | `poly exec` with enabled Codex and `execution.codexReadOnly: true`.                                                         | Native read-only mode and denied approval requests. No writer, steer, or resume.                                                                      |
| Workspace implementation                            | Explicitly select a writer role and grant only its task and assigned files. Use a separate worktree for concurrent writers. | A worktree does not contain execution privileges. Pi tools or the native runtime still determine permissions.                                         |
| Test runner                                         | Authorize the particular test command in the owning runtime.                                                                | Tests execute code and can mutate files or use the network. A shell-capable agent is not read-only.                                                   |
| Interactive developer                               | Continue directly in Pi or the native ACP conversation and select its offered policy.                                       | Native modes differ. User-selected wider permissions are not an unattended child default.                                                             |

## Standalone specialists in Herdr

A [Poly specialist](specialists.md#tool-limits) can require a list of built-in Pi tools.
Poly checks that list against the running child before sending the task. Each allowed tool still needs approval.
An ACP agent uses its own tools, so Poly refuses to send it a specialist with mandatory Pi tool limits.
A role name or a request to avoid edits grants no protection against writes.

The [parent's permission level](herdr.md#check-startup-permissions) limits the initial mode for an ACP delegate.
Check the child pane before allowing work to continue. A person can change the mode after launch.

## Native Pi children

The following rules apply to children that the optional pi-subagents package starts.

Pi-subagents owns child tool selection, optional permission rules, and capability ceilings.
Its published 0.90.0 `capability-ceiling` API intersects allowed tools and agents, suppresses extensions when requested, and carries restrictions to nested and async work.
Its package-owned coordination and structured-output tools have documented exceptions.
The [actual-package regression](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/subagents.test.ts) verifies an unauthorized worker is refused before reaching the provider.
It also inspects Pi 1.7's normalized tool declarations and verifies that a permitted scout has read access without write, edit, or bash.
That is tool-policy evidence, not a live sandbox test.

Poly does not install an automatic ceiling provider or custom policy extension.
A reviewed host extension can use the package's public API. Otherwise define restricted agents directly in its native Markdown format.
Do not assume an agent's name establishes its authority.
The evaluated built-in scout includes Bash and Write for its context artifact, and oracle includes Bash.
Define restricted roles with explicit tools rather than relabeling those defaults.

The package's permission rules leave Bash policy to a separate guard and allow package-owned coordination tools.
They are not a universal replacement for a native provider's sandbox or Poly's approval UI.
Foreground native children inherit registered providers without automatically loading the parent's extension hooks.
Background children load their configured resources in another process.
Review child extensions and tools before approving the workflow, rather than assuming every child has Poly's parent hook.

## External runtimes

`poly exec` has one fixed Codex policy. Both adapter startup and session selection use `read-only`, regardless of an inherited delegate ceiling.
It denies every approval request and fails the execution when any request occurs.
It preserves billing guards and native login without accepting arbitrary flags or automatically enabling API-key billing.
[Tests](https://github.com/jabez007/pi-poly-agent/blob/2b48a464532e194c0317cf944ab2d34e94af96d8/tests/one-shot.test.ts) verify activation, inherited-mode resistance, billing refusal, denial, cancellation, and unavailable models.

Standalone Herdr delegates retain [the existing parent-ceiling mappings](herdr.md#hand-a-task-to-another-model).
Those mappings select native modes, not equivalent guarantees across providers.
Claude Auto, Antigravity Auto, and Codex workspace-write have different access and approval behavior.
A person in an interactive child can later choose a different offered mode.
Generic ACP agents own their policy and remain outside standalone delegation targets.

The optional package's own CLI adapters are trusted execution paths under their own declared policies.
They do not inherit Poly's activation or environment guards automatically. Configure them explicitly if you use them.
If a runtime or runner cannot enforce the required restriction, select another supported execution path or keep the task interactive.
Do not silently retry with a broader writer, another provider, or an unrestricted shell.

## Consent and recovery

Separate planning from writing when human plan approval is required.
Return the plan first. Start the implementation workflow only after the user approves that concrete plan.
Delegate findings are evidence for the coordinator to assess, not approval to merge, publish, or delete a worktree.
Retain failures and partial diffs for inspection. Use the owning engine's stop controls, then inspect Git state before retrying.
