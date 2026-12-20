import { selectAcpPermission } from "../herdr.ts";
import type {
	ExtensionAPI,
	ExtensionContext,
	ProviderConfig,
} from "@earendil-works/pi-coding-agent";
import {
	ACP_PROVIDER,
	CLAUDE_ACP_PROVIDER,
	CODEX_ACP_PROVIDER,
	assertInvocationEnvironment,
	assertRequest,
} from "../policy.ts";
import {
	loadPolicy,
	rememberedAcpModels,
	rememberAcpModels,
	type RememberedAcpModel,
} from "../profile.ts";
import {
	AcpRuntimeError,
	AcpSession,
	AcpStartupCanceled,
	officialAcpFactory,
	GOOGLE_ACP_RUNTIME,
	configuredAcpRuntime,
	type AcpFactory,
	type AcpRuntime,
} from "./acp.ts";
import { CLAUDE_ACP_RUNTIME } from "./claude-acp.ts";
import { CODEX_ACP_RUNTIME } from "./codex-acp.ts";
import { directPrompts } from "./direct-input.ts";
import { acpStream } from "./stream.ts";
import { catchUpAllowed, type CatchUpChoice } from "../catch-up.ts";

export function registerClaudeAcp(
	pi: ExtensionAPI,
	profile: string,
	factory?: AcpFactory,
	input = directPrompts(pi),
): void {
	const native = registerAcp(pi, profile, CLAUDE_ACP_RUNTIME, input, factory);
	pi.registerCommand("poly-claude-mode", {
		description: "Select a mode offered by the current Claude Code session",
		handler: async (args, ctx) => {
			try {
				native.check(ctx);
				const session = native.session();
				if (!session) throw new Error("Discovery required");
				const mode =
					args.trim() ||
					(await ctx.ui.select(
						`Claude Code permission mode (current: ${session.currentMode})`,
						session.availableModes(),
					));
				if (mode) {
					await session.selectMode(mode);
					ctx.ui.notify(`Claude Code permission mode: ${session.currentMode}.`, "info");
				}
			} catch (error) {
				ctx.ui.notify(
					error instanceof AcpRuntimeError
						? error.message
						: "Start Claude ACP first, then choose an offered mode while idle.",
					"error",
				);
			}
		},
	});
}

export function registerGoogleAcp(
	pi: ExtensionAPI,
	profile: string,
	factory?: AcpFactory,
	input = directPrompts(pi),
): void {
	registerAcp(pi, profile, GOOGLE_ACP_RUNTIME, input, factory);
}
export function registerCodexAcp(
	pi: ExtensionAPI,
	profile: string,
	factory?: AcpFactory,
	input = directPrompts(pi),
): void {
	registerAcp(pi, profile, CODEX_ACP_RUNTIME, input, factory);
}

/** User-facing names, session binding types and provider metadata of the built-in ACP runtimes. */
const BUILTIN_ACP = {
	[CLAUDE_ACP_PROVIDER]: {
		name: "Claude Code",
		activation: "claude",
		binding: "poly-claude-acp-binding",
		title: "Claude Code via ACP",
		url: "acp://claude-code",
	},
	[ACP_PROVIDER]: {
		name: "Antigravity",
		activation: "google",
		binding: "poly-acp-binding",
		title: "Google Gemini via official ACP",
		url: "acp://official-runtime",
	},
	[CODEX_ACP_PROVIDER]: {
		name: "Codex",
		activation: "codex",
		binding: "poly-codex-acp-binding",
		title: "Codex via ACP",
		url: "acp://codex",
	},
} as const;

/** The runtime name Poly shows for an ACP provider, such as "Claude Code" or a configured agent ID. */
export function acpRuntimeName(provider: string): string {
	return BUILTIN_ACP[provider as keyof typeof BUILTIN_ACP]?.name ?? provider.replace(/^acp-/, "");
}

function promptReview(
	pi: ExtensionAPI,
	ctx: ExtensionContext | undefined,
	name: string,
	signal?: AbortSignal,
) {
	return async (text: string) => {
		if (!ctx?.hasUI || ctx.mode !== "tui" || signal?.aborted) return false;
		// Pi's editor has no signal option. Stop waiting and ignore any later submission.
		let cancel!: () => void;
		const canceled = new Promise<void>((resolve) => {
			cancel = () => resolve();
		});
		signal?.addEventListener("abort", cancel, { once: true });
		pi.events.emit("herdr:blocked", { active: true, label: "ACP prompt review" });
		try {
			const editor = ctx.ui.editor(
				`Send to ${name}? Submit unchanged to approve. Escape or changes cancel.`,
				text,
			);
			const reviewed = await Promise.race([editor, canceled]);
			// Pi's editor normalizes line endings and tabs on load and trims on submit.
			// Approve only that rendering or the exact text. Send the original in either case.
			const rendered = text.replace(/\r\n?/g, "\n").replaceAll("\t", "    ").trim();
			return reviewed === text || reviewed === rendered;
		} finally {
			signal?.removeEventListener("abort", cancel);
			pi.events.emit("herdr:blocked", { active: false });
		}
	};
}

// Native runtimes share Pi's prompt tracking and saved-binding path.
function registerAcp(
	pi: ExtensionAPI,
	profile: string,
	runtime: AcpRuntime,
	input: ReturnType<typeof directPrompts>,
	factory?: AcpFactory,
	agentId?: string,
) {
	const provider = runtime.provider;
	const {
		name,
		activation,
		binding: bindingType,
		title,
		url,
	} = agentId
		? {
				name: agentId,
				activation: undefined,
				binding: `poly-local-acp-binding:${agentId}`,
				title: `${agentId} via ACP`,
				url: `acp://local/${agentId}`,
			}
		: BUILTIN_ACP[provider as keyof typeof BUILTIN_ACP];
	let session: AcpSession | undefined;
	let context: ExtensionContext | undefined;
	let binding: { sessionId: string; cwd: string } | undefined;
	// Set after tree navigation while a saved native conversation exists on the new branch.
	const choiceType = `${bindingType}:pending-choice`;
	let diverged = false;
	// Decided while preparing each prompt, then used once by the stream that sends it.
	let shareHistory: CatchUpChoice = false;
	let models = rememberedAcpModels(profile, provider);
	const placeholder = [{ id: "activation-required", name: `${name} ACP [off or undiscovered]` }];
	const check = (ctx: ExtensionContext) =>
		assertRequest(provider, loadPolicy(profile), ctx.hasUI && ctx.mode === "tui");
	const configure = (list: RememberedAcpModel[]): ProviderConfig => ({
		name: title,
		baseUrl: url,
		apiKey: "runtime-owned",
		api: provider,
		models: list.map((model) => ({
			...model,
			reasoning: true,
			input: ["text"],
			contextWindow: 128000,
			maxTokens: 32000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		})),
		streamSimple: (model, transcript, options) => {
			assertInvocationEnvironment(provider, options);
			assertRequest(provider, loadPolicy(profile), true);
			const expanded = input.expansion(provider);
			const prompt = input.consume(provider);
			const enabled = shareHistory;
			shareHistory = false;
			if (!session) throw new Error(`Run /${runtime.discoveryCommand} first`);
			return acpStream(session, model, transcript, options, expanded ?? prompt, {
				enabled: !!enabled,
				review:
					expanded !== undefined || enabled === "review"
						? promptReview(pi, context, name, options?.signal)
						: undefined,
				report: (message) => context?.ui.notify(message, "info"),
				usage: (usage) => pi.events?.emit("poly:acp-usage", { provider, usage }),
				activity: (status) => context?.ui.setStatus?.("poly-acp-tool", status),
			});
		},
	});
	pi.registerProvider(provider, configure(models.length ? models : placeholder));

	function allowed(ctx: ExtensionContext): boolean {
		try {
			check(ctx);
			assertInvocationEnvironment(provider);
			return true;
		} catch (error) {
			ctx.ui.notify(
				`${error instanceof Error ? error.message : "Runtime startup refused"}. Prompt not sent.`,
				"error",
			);
			return false;
		}
	}

	function createSession(ctx: ExtensionContext): AcpSession {
		const policy = loadPolicy(profile);
		return new AcpSession(
			factory ||
				officialAcpFactory(
					activation ? policy[activation] : (policy.acpAgents?.[agentId!] ?? { enabled: false }),
					ctx.cwd,
					runtime,
				),
			ctx.cwd,
			(title, choices) => selectAcpPermission(pi, ctx, title, choices),
			{
				saved: binding,
				save: (next) => {
					binding = next;
					pi.appendEntry(bindingType, next);
				},
				report: (message) => ctx.ui.notify(message, "info"),
				modeChanged: (mode) => pi.events?.emit("poly:permission-mode", { provider, mode }),
			},
			runtime,
		);
	}

	async function start(
		ctx: ExtensionContext,
		fresh = false,
	): Promise<RememberedAcpModel[] | undefined> {
		context = ctx;
		if (!allowed(ctx)) return;
		let current: AcpSession | undefined;
		try {
			if (!allowed(ctx)) return;
			session?.close();
			binding ??= savedBinding(ctx, bindingType);
			current = session = createSession(ctx);
			const found = await current.discover(fresh);
			// Tree navigation or a newer start replaced this session; leave their state alone.
			if (session !== current) return;
			models = found;
			if (!models.length) throw new Error("No models discovered");
			// Only a started session settles the branch choice; a failed start must keep refusing prompts.
			pi.registerProvider(provider, configure(models));
			if (diverged) pi.appendEntry(choiceType, false);
			diverged = false;
			if (!rememberAcpModels(profile, provider, models))
				ctx.ui.notify("Models discovered but could not be remembered in this profile.", "warning");
			return models;
		} catch (error) {
			startFailed(ctx, error, current);
		}
	}

	function startFailed(ctx: ExtensionContext, error: unknown, current: AcpSession | undefined) {
		if (error instanceof AcpStartupCanceled || (current && session !== current)) {
			ctx.ui.notify(
				`Stopped starting ${name} because the session changed. Nothing was sent.`,
				"info",
			);
			return;
		}
		session?.close();
		session = undefined;
		ctx.ui.notify(
			error instanceof AcpRuntimeError
				? error.message
				: "ACP startup failed. Prompt not sent. Check poly.json, the runtime path and native login.",
			"error",
		);
	}

	function selected(id: string | undefined, ctx: ExtensionContext): boolean {
		if (models.some((model) => model.id === id)) return true;
		ctx.ui.notify(
			"Selected model is unavailable. Prompt not sent. Choose again with /model.",
			"warning",
		);
		return false;
	}

	input.prepare(provider, (ctx) => {
		context = ctx;
		if (!allowed(ctx)) return false;
		if (diverged) {
			const command = `/${runtime.discoveryCommand}`;
			ctx.ui.notify(
				`The branch changed, and ${name}'s native conversation may include turns from the branch you left. Run ${command} new for a fresh native session, or ${command} to keep the saved one. Prompt not sent.`,
				"warning",
			);
			return false;
		}
		const id = ctx.model?.id;
		if (session?.initialized) return decideCatchUp(ctx, selected(id, ctx));
		return start(ctx).then((found) => decideCatchUp(ctx, !!found && selected(id, ctx)));
	});

	/** Runs after the session is ready, so a refused startup never asks about sharing. */
	function decideCatchUp(ctx: ExtensionContext, ready: boolean): boolean | Promise<boolean> {
		shareHistory = false;
		if (!ready) return false;
		const setting = loadPolicy(profile).context?.catchUp ?? "ask";
		const share = catchUpAllowed(pi, ctx, provider, name, setting);
		if (typeof share !== "object") {
			shareHistory = share;
			return true;
		}
		return share.then((value) => {
			shareHistory = value;
			return true;
		});
	}
	if (!agentId)
		pi.registerCommand(runtime.discoveryCommand, {
			description: `Explicitly start ${name} ACP and discover its models`,
			handler: async (args, ctx) => {
				if (await start(ctx, args.trim() === "new"))
					ctx.ui.notify(`${name} models discovered. Choose one with /model.`, "info");
			},
		});
	pi.on("session_start", (_event, ctx) => {
		context = ctx;
		session?.close();
		session = undefined;
		binding = savedBinding(ctx, bindingType);
		const choice = ctx.sessionManager
			.getBranch()
			.findLast((entry) => entry.type === "custom" && entry.customType === choiceType);
		diverged = choice?.type === "custom" && choice.data === true;
	});
	// The native runtime cannot rewind, so the old conversation must not silently continue here.
	pi.on("session_tree", (event, ctx) => {
		if (event.newLeafId === event.oldLeafId) return;
		context = ctx;
		session?.close();
		session = undefined;
		binding = savedBinding(ctx, bindingType);
		diverged = !!binding;
		if (diverged) pi.appendEntry(choiceType, true);
	});
	pi.on("session_shutdown", () => session?.close());
	return { check, session: () => session, start };
}

export function initialAcpMode(provider: string): string | undefined {
	const runtime = [CLAUDE_ACP_RUNTIME, GOOGLE_ACP_RUNTIME, CODEX_ACP_RUNTIME].find(
		(runtime) => runtime.provider === provider,
	);
	return runtime ? [runtime.initialMode ?? "default"].flat()[0] : undefined;
}

function savedBinding(
	ctx: ExtensionContext,
	type: string,
): { sessionId: string; cwd: string } | undefined {
	const entry = ctx.sessionManager
		.getBranch()
		.findLast((entry) => entry.type === "custom" && entry.customType === type);
	return entry?.type === "custom" ? (entry.data as { sessionId: string; cwd: string }) : undefined;
}

export function registerConfiguredAcp(
	pi: ExtensionAPI,
	profile: string,
	factory?: AcpFactory,
	input = directPrompts(pi),
): void {
	const agents = new Map<string, ReturnType<typeof registerAcp>>();
	const ensure = (id: string) => {
		let registration = agents.get(id);
		if (!registration) {
			registration = registerAcp(
				pi,
				profile,
				configuredAcpRuntime(profile, id),
				input,
				factory,
				id,
			);
			agents.set(id, registration);
		}
		return registration;
	};
	for (const id of Object.keys(loadPolicy(profile).acpAgents || {})) ensure(id);
	pi.registerCommand("poly-acp-discover", {
		description: "Discover a profile-configured ACP agent: <id> [new]",
		handler: async (args, ctx) => {
			const [id, option, ...extra] = args.trim().split(/\s+/);
			if (!id || extra.length || (option !== undefined && option !== "new")) {
				ctx.ui.notify("Usage: /poly-acp-discover <id> [new]", "error");
				return;
			}
			try {
				const configured = loadPolicy(profile).acpAgents || {};
				if (!Object.hasOwn(configured, id))
					throw new AcpRuntimeError(
						`No ACP agent configured at acpAgents.${id} in the Poly profile.`,
					);
				if (await ensure(id).start(ctx, option === "new"))
					ctx.ui.notify(`${id} models discovered. Choose one with /model.`, "info");
			} catch (error) {
				ctx.ui.notify(
					error instanceof AcpRuntimeError
						? error.message
						: "Configured ACP discovery refused; check the Poly profile.",
					"error",
				);
			}
		},
	});
}
