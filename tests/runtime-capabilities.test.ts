import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultPolicy } from "../src/policy.ts";
import { describeRuntimes, runtimeCapabilities } from "../src/runtime-capabilities.ts";

test("capabilities distinguish a Pi model from the external Codex runtime", () => {
	const policy = defaultPolicy();
	const pi = runtimeCapabilities("openai-codex", policy)!;
	const acp = runtimeCapabilities("codex-acp", policy)!;
	assert.equal(pi.execution, "pi");
	assert.equal(pi.extensionTools, true);
	assert.equal(pi.authentication.owner, "pi");
	assert.equal(pi.unattended, "requires-tool-approval");
	assert.equal(acp.enabled, false);
	assert.equal(acp.extensionTools, false);
	assert.equal(acp.sessionContinuation, "native-acp");
	assert.equal(acp.restoration, "agent-advertised");
	assert.equal(acp.steering, "unsupported");
	assert.equal(acp.oneShot, "read-only");
	assert.equal(acp.oneShotEnabled, false);
	policy.codex.enabled = true;
	assert.equal(runtimeCapabilities("codex-acp", policy)!.enabled, true);
	assert.equal(runtimeCapabilities("codex-acp", policy)!.oneShotEnabled, false);
	policy.execution = { codexReadOnly: true };
	assert.equal(runtimeCapabilities("codex-acp", policy)!.oneShotEnabled, true);
});

test("bridge and configured ACP capabilities never imply unattended parity or unknown provider support", () => {
	const policy = defaultPolicy();
	policy.claude = { enabled: true, mode: "bridge" };
	const bridge = runtimeCapabilities("claude-bridge", policy)!;
	assert.equal(bridge.enabled, true);
	assert.equal(bridge.unattended, "unsupported");
	assert.equal(bridge.herdrDelegate, false);
	assert.equal(runtimeCapabilities("claude-acp", policy)!.enabled, false);
	policy.acpAgents = { local: { enabled: true, command: "local-agent", args: [] } };
	const generic = runtimeCapabilities("acp-local", policy)!;
	assert.equal(generic.authentication.billingEnvironmentGuard, false);
	assert.equal(generic.herdrDelegate, false);
	assert.equal(generic.extensionTools, false);
	assert.equal(runtimeCapabilities("acp-missing", policy), undefined);
	assert.equal(runtimeCapabilities("unknown", policy), undefined);
	assert.equal(describeRuntimes(policy).length, 8);
});
