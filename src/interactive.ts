import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { basename } from "node:path";
import { changedPaths } from "./delegate-changes.ts";
import { isAcpProvider, type Policy } from "./policy.ts";
import type { RuntimeStatus } from "./runtime-status.ts";
import { assertNoSecrets } from "./secrets.ts";

const CUSTOM = "Type an answer…";
const question = Type.Object({
	question: Type.String({ minLength: 1, maxLength: 500 }),
	choices: Type.Optional(
		Type.Array(Type.String({ minLength: 1, maxLength: 120 }), { maxItems: 8, uniqueItems: true }),
	),
});

function safeLabel(value: string) {
	return value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value);
}

async function ask(ctx: ExtensionContext, title: string, choices: string[], signal?: AbortSignal) {
	if (!safeLabel(title) || choices.some((label) => !safeLabel(label) || label === CUSTOM))
		throw new Error("Invalid question or choices.");
	const selected = choices.length
		? await ctx.ui.select(title, [...choices, CUSTOM], { signal })
		: CUSTOM;
	const answer =
		selected === CUSTOM
			? await ctx.ui.input(title, "Answer for the active model", { signal })
			: selected;
	if (signal?.aborted || !answer?.trim()) return;
	try {
		assertNoSecrets(answer);
	} catch {
		throw new Error("Possible sensitive content. Answer withheld.");
	}
	return answer;
}

function registerQuestion(pi: ExtensionAPI) {
	pi.registerTool?.({
		name: "poly_ask",
		label: "Ask for clarification",
		parameters: question,
		executionMode: "sequential",
		description:
			"Ask one clarification question, optionally with choices. Never request secrets. A canceled question grants no permission.",
		async execute(_id, { question, choices = [] }, signal, _update, ctx) {
			if (ctx.mode !== "tui" || !ctx.hasUI || isAcpProvider(ctx.model?.provider ?? ""))
				throw new Error("Clarification requires an interactive Pi tool session.");
			pi.events.emit("herdr:blocked", { active: true, label: "Clarification" });
			try {
				const answer = await ask(ctx, question, choices, signal);
				return {
					content: [
						{ type: "text", text: answer ?? "Question canceled. No answer or approval given." },
					],
					details: { answered: answer !== undefined },
				};
			} finally {
				pi.events.emit("herdr:blocked", { active: false });
			}
		},
	});
}

function installFooter(ctx: ExtensionContext, policy: Policy, status: RuntimeStatus) {
	ctx.ui.setFooter((tui, _theme, data) => {
		let disposed = false;
		let changes = "checking Git";
		let timer: NodeJS.Timeout | undefined;
		const refresh = async () => {
			const count = await changedPaths(ctx.cwd).catch(() => undefined);
			if (disposed) return;
			changes = count === undefined ? "Git unavailable" : count + " changed";
			tui.requestRender();
			timer = setTimeout(refresh, 15000).unref();
		};
		void refresh();
		const off = data.onBranchChange(() => tui.requestRender());
		return {
			invalidate() {},
			dispose() {
				disposed = true;
				clearTimeout(timer);
				off();
			},
			render(width) {
				const current = status(ctx, policy);
				const extra = [...data.getExtensionStatuses()]
					.filter(([key]) => key !== "poly")
					.map(([, text]) => text);
				const lines = [
					[current.model, current.execution, current.permissions, current.authentication],
					[basename(ctx.cwd).replace(/\p{Cc}/gu, " "), data.getGitBranch(), changes, current.usage],
					extra,
				];
				return lines
					.filter((line) => line.length)
					.map((line) =>
						truncateToWidth(
							line
								.filter(Boolean)
								.join(" · ")
								.replace(/[\r\n]/g, " "),
							width,
						),
					);
			},
		};
	});
}

export function registerInteractiveTools(
	pi: ExtensionAPI,
	policy: Policy,
	status: RuntimeStatus,
	restricted: boolean,
) {
	if (!restricted) registerQuestion(pi);
	pi.registerCommand("poly-footer", {
		description: "Enable the Poly footer or restore Pi's footer [on|off]",
		handler: async (args, ctx) => {
			if (!ctx.hasUI || ctx.mode !== "tui") return;
			if (args.trim() === "off") return ctx.ui.setFooter(undefined);
			if (args.trim() && args.trim() !== "on")
				return ctx.ui.notify("Usage: /poly-footer [on|off]", "warning");
			installFooter(ctx, policy, status);
		},
	});
}
