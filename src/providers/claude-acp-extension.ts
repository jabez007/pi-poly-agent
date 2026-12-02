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
	officialAcpFactory,
	GOOGLE_ACP_RUNTIME,
	type AcpFactory,
	type AcpRuntime,
} from "./acp.ts";
import { CLAUDE_ACP_RUNTIME } from "./claude-acp.ts";
import { CODEX_ACP_RUNTIME } from "./codex-acp.ts";
import { directPrompts } from "./direct-input.ts";
import { acpStream } from "./stream.ts";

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

// Native runtimes share Pi's prompt tracking and saved-binding path.
function registerAcp(
	pi: ExtensionAPI,
	profile: string,
	runtime: AcpRuntime,
	input: ReturnType<typeof directPrompts>,
	factory?: AcpFactory,
) {
	const provider = runtime.provider;
	const definition = {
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
	const {
		name,
		activation,
		binding: bindingType,
		title,
		url,
	} = definition[provider as keyof typeof definition];
	let session: AcpSession | undefined;
	let context: ExtensionContext | undefined;
	let binding: { sessionId: string; cwd: string } | undefined;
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
			const prompt = input.consume(provider);
			if (!session) throw new Error(`Run /${runtime.discoveryCommand} first`);
			return acpStream(session, model, transcript, options, prompt, {
				enabled: loadPolicy(profile).context?.catchUp,
				report: (message) => context?.ui.notify(message, "info"),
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
			factory || officialAcpFactory(policy[activation], ctx.cwd, runtime),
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
		try {
			if (!allowed(ctx)) return;
			session?.close();
			session = createSession(ctx);
			models = await session.discover(fresh);
			if (!models.length) throw new Error("No models discovered");
			pi.registerProvider(provider, configure(models));
			if (!rememberAcpModels(profile, provider, models))
				ctx.ui.notify("Models discovered but could not be remembered in this profile.", "warning");
			return models;
		} catch (error) {
			session?.close();
			session = undefined;
			ctx.ui.notify(
				error instanceof AcpRuntimeError
					? error.message
					: "ACP startup failed. Prompt not sent. Check poly.json, the runtime path and native login.",
				"error",
			);
		}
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
		const id = ctx.model?.id;
		if (session?.availableModes().length) return selected(id, ctx);
		return start(ctx).then((found) => !!found && selected(id, ctx));
	});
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
		binding = undefined;
		for (const entry of ctx.sessionManager.getBranch())
			if (entry.type === "custom" && entry.customType === bindingType)
				binding = entry.data as typeof binding;
	});
	pi.on("session_shutdown", () => session?.close());
	return { check, session: () => session };
}

export function initialAcpMode(provider: string): string | undefined {
	const runtime = [CLAUDE_ACP_RUNTIME, GOOGLE_ACP_RUNTIME, CODEX_ACP_RUNTIME].find(
		(runtime) => runtime.provider === provider,
	);
	return runtime ? [runtime.initialMode ?? "default"].flat()[0] : undefined;
}
