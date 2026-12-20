import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Policy } from "./policy.ts";
import { runtimeCapabilities } from "./runtime-capabilities.ts";
import { specialistTools } from "./specialist-tools.ts";

type Reading = { used?: number; size?: number; cost?: { amount: number; currency: string } | null };

function contextLabel(used: unknown, size: unknown) {
	if (
		typeof used !== "number" ||
		typeof size !== "number" ||
		!Number.isSafeInteger(used) ||
		!Number.isSafeInteger(size) ||
		used < 0 ||
		size <= 0
	)
		return "context unknown";
	return "context " + used + "/" + size + " (" + Math.round((100 * used) / size) + "%)";
}

function sessionCost(cost: Reading["cost"]) {
	if (
		!cost ||
		!Number.isFinite(cost.amount) ||
		cost.amount < 0 ||
		typeof cost.currency !== "string" ||
		!/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(cost.currency)
	)
		return "session cost unknown";
	return "session cost " + cost.amount + " " + cost.currency;
}

function acpUsage(reading?: Reading) {
	return contextLabel(reading?.used, reading?.size) + " · " + sessionCost(reading?.cost);
}

function localPermissions() {
	const tools = specialistTools();
	return "Pi tool approval" + (tools ? " (" + tools.join(", ") + ")" : "");
}

// ACP reports cumulative session readings. They cannot populate Pi's per-turn usage counters.
export function runtimeStatus(pi: ExtensionAPI) {
	const modes = new Map<string, string>();
	const readings = new Map<string, Reading>();
	const offMode = pi.events?.on("poly:permission-mode", (data) => {
		const { provider, mode } = (data ?? {}) as { provider: string; mode?: string };
		if (typeof mode === "string" && /^[\w.:-]{1,64}$/.test(mode)) modes.set(provider, mode);
		else {
			modes.delete(provider);
			readings.delete(provider);
		}
	});
	const offUsage = pi.events?.on("poly:acp-usage", (data) => {
		const { provider, usage } = (data ?? {}) as { provider: string; usage?: Reading };
		if (usage) readings.set(provider, usage);
		else readings.delete(provider);
	});
	pi.on("session_start", () => {
		modes.clear();
		readings.clear();
	});
	pi.on("model_select", () => {
		readings.clear();
	});
	pi.on("session_shutdown", () => {
		offMode?.();
		offUsage?.();
	});
	return (ctx: ExtensionContext, policy: Policy) => {
		const provider = ctx.model?.provider ?? "none";
		const model = provider + "/" + (ctx.model?.id ?? "unknown");
		const runtime = runtimeCapabilities(provider, policy);
		if (!runtime)
			return {
				model,
				execution: "extension",
				permissions: "permissions unknown",
				usage: "context unknown",
				authentication: "authentication unknown",
			};
		const authentication = runtime.authentication.mechanism;
		if (runtime.execution === "acp") {
			return {
				model,
				execution: "ACP",
				permissions: "mode " + (modes.get(provider) ?? "unknown"),
				usage: acpUsage(readings.get(provider)),
				authentication,
			};
		}
		const usage = ctx.getContextUsage?.();
		return {
			model,
			execution: runtime.execution === "bridge" ? "Claude bridge" : "Pi",
			permissions: localPermissions(),
			usage: "estimated " + contextLabel(usage?.tokens, usage?.contextWindow),
			authentication,
		};
	};
}
export type RuntimeStatus = ReturnType<typeof runtimeStatus>;
