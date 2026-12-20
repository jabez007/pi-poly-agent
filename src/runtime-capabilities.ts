import {
	ACP_PROVIDER,
	BRIDGE_PROVIDER,
	CLAUDE_ACP_PROVIDER,
	CODEX_ACP_PROVIDER,
	NATIVE_PROVIDERS,
	claudeMode,
	isAcpProvider,
	isGenericAcpProvider,
	type Policy,
} from "./policy.ts";

/** Describes Poly's integration, not runtime attestation or current account availability. */
export interface RuntimeCapabilities {
	provider: string;
	execution: "pi" | "acp" | "bridge";
	enabled: boolean;
	authentication: { owner: "pi" | "runtime"; mechanism: string; billingEnvironmentGuard: boolean };
	interactive: boolean;
	oneShot: false | "read-only";
	oneShotEnabled: boolean;
	sessionContinuation: "pi-history" | "native-acp" | "direct-turn-only";
	restoration: "pi-history" | "agent-advertised" | "unsupported";
	readOnly: "tool-selection" | "native-mode-required" | "unsupported";
	workspaceEditing: "pi-tools-with-approval" | "native-policy";
	shellExecution: "pi-tools-with-approval" | "native-policy";
	unattended: "requires-tool-approval" | "native-policy" | "unsupported";
	approval: "pi-single-use" | "native-single-use-when-requested";
	structuredResults: false;
	streaming: "pi-events" | "acp-notifications";
	steering: "pi-native" | "unsupported";
	cancellation: "pi-abort" | "acp-cancel-and-close";
	extensionTools: boolean;
	worktrees: "caller-owned-git-directory";
	herdrDelegate: boolean;
}

const authentication: Record<string, string> = {
	"openai-codex": "ChatGPT OAuth",
	"kimi-coding": "Kimi coding-plan OAuth; acknowledged key optional",
	zai: "acknowledged Z.AI coding-plan key",
	[CODEX_ACP_PROVIDER]: "native Codex login",
	[CLAUDE_ACP_PROVIDER]: "native Claude Code login",
	[BRIDGE_PROVIDER]: "native Claude Code SDK authentication",
	[ACP_PROVIDER]: "cached native Antigravity login",
};

type ExecutionCapabilities = Omit<
	RuntimeCapabilities,
	"provider" | "enabled" | "authentication" | "herdrDelegate"
>;
const native: ExecutionCapabilities = {
	execution: "pi",
	interactive: true,
	oneShot: false,
	oneShotEnabled: false,
	sessionContinuation: "pi-history",
	restoration: "pi-history",
	readOnly: "tool-selection",
	workspaceEditing: "pi-tools-with-approval",
	shellExecution: "pi-tools-with-approval",
	unattended: "requires-tool-approval",
	approval: "pi-single-use",
	structuredResults: false,
	streaming: "pi-events",
	steering: "pi-native",
	cancellation: "pi-abort",
	extensionTools: true,
	worktrees: "caller-owned-git-directory",
};
const acp: ExecutionCapabilities = {
	...native,
	execution: "acp",
	sessionContinuation: "native-acp",
	restoration: "agent-advertised",
	readOnly: "native-mode-required",
	workspaceEditing: "native-policy",
	shellExecution: "native-policy",
	unattended: "native-policy",
	approval: "native-single-use-when-requested",
	streaming: "acp-notifications",
	steering: "unsupported",
	cancellation: "acp-cancel-and-close",
	extensionTools: false,
};
const bridge: ExecutionCapabilities = {
	...native,
	execution: "bridge",
	sessionContinuation: "direct-turn-only",
	restoration: "unsupported",
	readOnly: "unsupported",
	unattended: "unsupported",
	steering: "unsupported",
};

function enabled(provider: string, policy: Policy): boolean {
	if (isGenericAcpProvider(provider))
		return policy.acpAgents?.[provider.slice(4)]?.enabled === true;
	if (provider === CODEX_ACP_PROVIDER) return policy.codex.enabled;
	if (provider === ACP_PROVIDER) return policy.google.enabled;
	if (provider === CLAUDE_ACP_PROVIDER || provider === BRIDGE_PROVIDER)
		return policy.claude.enabled && provider === `claude-${claudeMode(policy)}`;
	return provider !== "zai" || policy.zaiCodingPlan;
}

function runtimeAuthentication(provider: string): RuntimeCapabilities["authentication"] {
	const external = isAcpProvider(provider) || provider === BRIDGE_PROVIDER;
	return {
		owner: external ? "runtime" : "pi",
		mechanism: authentication[provider] ?? "configured agent owns authentication",
		billingEnvironmentGuard: external && !isGenericAcpProvider(provider),
	};
}

function oneShotEnabled(provider: string, policy: Policy): boolean {
	return (
		provider === CODEX_ACP_PROVIDER &&
		policy.codex.enabled &&
		policy.execution?.codexReadOnly === true
	);
}

/** Unknown providers have no Poly execution contract. Inspect them through their owning extension. */
export function runtimeCapabilities(
	provider: string,
	policy: Policy,
): RuntimeCapabilities | undefined {
	const generic = isGenericAcpProvider(provider);
	if (generic ? !policy.acpAgents?.[provider.slice(4)] : !Object.hasOwn(authentication, provider))
		return undefined;
	const external = isAcpProvider(provider);
	const direct = provider === BRIDGE_PROVIDER;
	return {
		...(external ? acp : direct ? bridge : native),
		provider,
		oneShot: provider === CODEX_ACP_PROVIDER ? "read-only" : false,
		oneShotEnabled: oneShotEnabled(provider, policy),
		enabled: enabled(provider, policy),
		authentication:
			provider === "kimi-coding" && !policy.kimiApiKey
				? { ...runtimeAuthentication(provider), mechanism: "Kimi coding-plan OAuth" }
				: runtimeAuthentication(provider),
		herdrDelegate: !direct && !generic,
	};
}

export function describeRuntimes(policy: Policy): RuntimeCapabilities[] {
	return [
		...NATIVE_PROVIDERS,
		CODEX_ACP_PROVIDER,
		CLAUDE_ACP_PROVIDER,
		BRIDGE_PROVIDER,
		ACP_PROVIDER,
		...Object.keys(policy.acpAgents ?? {}).map((id) => `acp-${id}`),
	].map((provider) => runtimeCapabilities(provider, policy)!);
}
