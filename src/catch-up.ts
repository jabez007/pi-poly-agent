import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { isAcpProvider, type CatchUpSetting } from "./policy.ts";
import { loadPolicy } from "./profile.ts";

/** A session entry records one runtime's catch-up choice on the branch where it was made. */
export const CATCH_UP_ENTRY = "poly-catch-up";

export function recordedCatchUp(entries: SessionEntry[], provider: string): boolean | undefined {
	for (const entry of entries.toReversed()) {
		if (entry.type !== "custom" || entry.customType !== CATCH_UP_ENTRY) continue;
		const data = entry.data as { provider?: unknown; share?: unknown } | undefined;
		if (data?.provider === provider && typeof data.share === "boolean") return data.share;
	}
}

function choiceNotice(name: string, share: boolean): string {
	return `Catch-up to ${name} is ${share ? "on" : "off"} in this branch.`;
}

/**
 * Decides whether this prompt may carry earlier turns. With "ask", the first prompt to a runtime
 * that follows earlier turns asks once and records the answer; without a UI nothing is shared.
 * Only a prompt that needs the question returns a promise.
 */
export function catchUpAllowed(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	provider: string,
	name: string,
	setting: CatchUpSetting,
): boolean | Promise<boolean> {
	if (setting !== "ask") return setting;
	const entries = ctx.sessionManager.getBranch();
	const recorded = recordedCatchUp(entries, provider);
	if (recorded !== undefined) return recorded;
	if (!entries.some((entry) => entry.type === "message") || !ctx.hasUI) return false;
	return askCatchUp(pi, ctx, provider, name);
}

async function askCatchUp(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	provider: string,
	name: string,
): Promise<boolean> {
	let share = false;
	try {
		share = await ctx.ui.confirm(
			`Share earlier turns with ${name}?`,
			"Yes adds up to 16 KB of earlier user and assistant text and tool names from this Pi branch to your prompt. " +
				"It never sends thinking, images, tool arguments or tool output bodies. " +
				"No sends only what you type. Change it later with /poly-catch-up on or off.",
		);
	} catch {
		/* A closed dialog shares nothing. */
	}
	pi.appendEntry(CATCH_UP_ENTRY, { provider, share });
	ctx.ui.notify(choiceNotice(name, share), "info");
	return share;
}

export function registerCatchUpCommand(
	pi: ExtensionAPI,
	profile: string,
	runtimeName: (provider: string) => string,
): void {
	pi.registerCommand("poly-catch-up", {
		description: "Show or set whether the current ACP runtime receives earlier turns: [on|off]",
		handler: async (args, ctx) => {
			const provider = ctx.model?.provider || "";
			const choice = args.trim();
			if (!isAcpProvider(provider)) {
				ctx.ui.notify("Catch-up applies to ACP runtimes. Select one with /model first.", "warning");
				return;
			}
			const setting = loadPolicy(profile).context?.catchUp ?? "ask";
			if (setting !== "ask") {
				ctx.ui.notify(
					`context.catchUp is ${setting} in poly.json and applies to every ACP runtime. Set it to "ask" to choose for each runtime.`,
					"info",
				);
				return;
			}
			const name = runtimeName(provider);
			if (choice === "on" || choice === "off") {
				pi.appendEntry(CATCH_UP_ENTRY, { provider, share: choice === "on" });
				ctx.ui.notify(choiceNotice(name, choice === "on"), "info");
				return;
			}
			if (choice) {
				ctx.ui.notify("Usage: /poly-catch-up [on|off]", "error");
				return;
			}
			const recorded = recordedCatchUp(ctx.sessionManager.getBranch(), provider);
			ctx.ui.notify(
				recorded === undefined
					? `Catch-up to ${name} is not chosen in this branch. Poly asks before the first prompt that follows earlier turns.`
					: choiceNotice(name, recorded),
				"info",
			);
		},
	});
}
