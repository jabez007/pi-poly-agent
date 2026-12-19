import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { assertNoSecrets } from "./secrets.ts";

type Fleet = {
	version: number;
	totalActive: number;
	entries: { agent?: unknown; model?: unknown }[];
};
type Reply = { version: number; requestId: string; success: boolean; data?: { fleet?: Fleet } };

function displayName(value: unknown) {
	if (typeof value !== "string" || value.length > 96 || !/^[\w.:-]+(?:\/[\w.:-]+)?$/.test(value))
		return;
	try {
		assertNoSecrets(value);
		return value;
	} catch {
		return;
	}
}

// Only consume the public current-session fleet. Status text, goals and run IDs stay with the package.
function displayFleet(fleet?: Fleet) {
	if (
		fleet?.version !== 1 ||
		!Array.isArray(fleet.entries) ||
		!Number.isSafeInteger(fleet.totalActive) ||
		fleet.totalActive < fleet.entries.length
	)
		return { labels: ["pi-subagents | status unavailable | /subagents-fleet"], count: "?" };
	const labels = fleet.entries
		.slice(0, 16)
		.map((entry, index) =>
			[
				"pi-subagents",
				"#" + (index + 1),
				displayName(entry?.agent) ?? "child",
				displayName(entry?.model),
			]
				.filter(Boolean)
				.join(" | "),
		);
	const omitted = fleet.totalActive - labels.length;
	if (omitted) labels.push("pi-subagents | " + omitted + " more | /subagents-fleet");
	return { labels, count: String(fleet.totalActive) };
}

function status(pi: ExtensionAPI): Promise<Fleet | undefined> {
	return new Promise((resolve) => {
		const requestId = randomUUID();
		function finish(fleet?: Fleet) {
			clearTimeout(timer);
			unsubscribe();
			resolve(fleet);
		}
		const unsubscribe = pi.events.on("subagents:rpc:v1:reply:" + requestId, (payload) => {
			const reply = payload as Reply;
			if (reply?.requestId !== requestId) return;
			finish(reply.version === 1 && reply.success === true ? reply.data?.fleet : undefined);
		});
		const timer = setTimeout(finish, 750);
		try {
			pi.events.emit("subagents:rpc:v1:request", {
				version: 1,
				requestId,
				method: "status",
				params: {},
			});
		} catch {
			finish();
		}
	});
}

export async function subagentView(
	pi: ExtensionAPI,
): Promise<{ labels: string[]; count: string | undefined }> {
	if (
		!pi
			.getCommands?.()
			.some((command) => command.source === "extension" && command.name === "subagents-fleet")
	)
		return { labels: [], count: undefined };
	return displayFleet(await status(pi));
}

export function prepareFleet(ctx: ExtensionContext) {
	if (ctx.ui.getEditorText()) {
		ctx.ui.notify("Save your draft, then run /subagents-fleet to inspect package jobs.", "warning");
		return;
	}
	ctx.ui.setEditorText("/subagents-fleet");
}
