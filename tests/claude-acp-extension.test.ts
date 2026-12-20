import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { registerDelegatePermissions } from "../src/herdr-resume.ts";
import { initialAcpMode } from "../src/providers/claude-acp-extension.ts";
import { test, type TestContext } from "node:test";
import {
	SessionManager,
	DefaultResourceLoader,
	ModelRuntime,
	SettingsManager,
	createAgentSession,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import { normalizeContext } from "@earendil-works/pi-ai";
import { ModelSelectorComponent } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/model-selector.js";
import { initTheme } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { bootstrap } from "../src/profile.ts";
import { defaultPolicy } from "../src/policy.ts";
import {
	registerClaudeAcp,
	registerCodexAcp,
	registerGoogleAcp,
	registerConfiguredAcp,
} from "../src/providers/claude-acp-extension.ts";
import { CODEX_ACP_RUNTIME } from "../src/providers/codex-acp.ts";
import type { AcpFactory, AcpPort } from "../src/providers/acp.ts";

async function setup(t: TestContext, provider = "claude-acp", nativeFallback = false) {
	const root = mkdtempSync(join(tmpdir(), "claude-acp-extension-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const previous = process.env.CLAUDE_CONFIG_DIR;
	t.after(() => {
		if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
		else process.env.CLAUDE_CONFIG_DIR = previous;
	});
	process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
	mkdirSync(process.env.CLAUDE_CONFIG_DIR);
	const profile = join(root, "profile");
	bootstrap(profile);
	const runtime = join(root, "never-execute");
	writeFileSync(runtime, "fixture");
	const policy = defaultPolicy();
	const codex = provider === "codex-acp";
	const google = provider === "antigravity-acp";
	const modelId = codex ? "codex-fixture" : google ? "gemini-fixture" : "claude-fixture";
	policy.google.enabled = google;
	policy.codex.enabled = codex;
	policy.claude = {
		enabled: true,
		path: runtime,
	};
	writeFileSync(join(profile, "poly.json"), JSON.stringify(policy));
	const commands = new Map<string, any>();
	const handlers = new Map<string, any[]>();
	const providers = new Map<string, any>();
	const requests: { method: string; params: any }[] = [];
	const notices: string[] = [];
	let starts = 0;
	let closes = 0;
	let failMode = false;
	const sessionManager = SessionManager.inMemory(root);
	const events = new EventEmitter();
	const pi = {
		events: {
			on: (name: string, handler: (data: unknown) => void) => {
				events.on(name, handler);
				return () => events.off(name, handler);
			},
			emit: (name: string, data: unknown) => {
				events.emit(name, data);
			},
		},
		registerProvider: (id: string, config: any) => providers.set(id, config),
		registerCommand: (id: string, config: any) => commands.set(id, config),
		appendEntry: (type: string, data: any) => sessionManager.appendCustomEntry(type, data),
		on: (name: string, handler: any) =>
			handlers.set(name, [...(handlers.get(name) || []), handler]),
	} as unknown as ExtensionAPI;
	const ctx: any = {
		cwd: root,
		hasUI: true,
		mode: "tui",
		model: { provider, id: modelId },
		sessionManager,
		ui: {
			confirm: async () => true,
			select: async () => "plan",
			notify: (message: string) => notices.push(message),
		},
	};
	let nativeUpdate: (mode: string) => void = () => {};
	const factory: AcpFactory = async (handlers) => {
		nativeUpdate = (mode) =>
			handlers.update({
				sessionId: "claude-mock",
				update: { sessionUpdate: "current_mode_update", currentModeId: mode },
			});
		starts++;
		const port: AcpPort = {
			supportsLoad: true,
			request: async (method, params) => {
				requests.push({ method, params });
				if (method === "session/set_mode" && failMode) throw new Error("Fixture mode failure");
				if (method === "auth/status") return { state: "authenticated" };
				if (method === "session/set_mode" && params.modeId === "auto" && nativeFallback)
					handlers.update({
						sessionId: "claude-mock",
						update: { sessionUpdate: "current_mode_update", currentModeId: "acceptEdits" },
					});
				if (method === "session/new" || method === "session/load")
					return {
						sessionId: "claude-mock",
						modes: {
							currentModeId: "default",
							availableModes: [
								codex ? "read-only" : "default",
								"plan",
								"acceptEdits",
								...(nativeFallback ? ["auto"] : []),
							].map((id) => ({ id, name: id })),
						},
						configOptions: [
							{
								id: "model",
								name: "Model",
								category: "model",
								type: "select",
								currentValue: modelId,
								options: [{ value: modelId, name: "Runtime fixture" }],
							},
						],
					};
				return { stopReason: "end_turn" };
			},
			notify: async () => {},
			close: () => {
				closes++;
			},
		};
		if (codex)
			await CODEX_ACP_RUNTIME.login(
				{
					agentCapabilities: { auth: { status: {} } },
					authMethods: [{ id: "chatgpt", name: "Native login" }],
				},
				port.request,
			);
		return port;
	};
	const register = codex ? registerCodexAcp : google ? registerGoogleAcp : registerClaudeAcp;
	register(pi, profile, factory);
	for (const handler of handlers.get("session_start") || []) await handler({}, ctx);
	return {
		root,
		profile,
		policy,
		pi,
		commands,
		handlers,
		providers,
		requests,
		notices,
		ctx,
		factory,
		nativeUpdate: (mode: string) => nativeUpdate(mode),
		starts: () => starts,
		closes: () => closes,
		failMode: (value: boolean) => {
			failMode = value;
		},
	};
}

test("Claude ACP registration starts nothing and discovery never asks for startup confirmation", async (t) => {
	const f = await setup(t);
	assert.equal(f.starts(), 0);
	assert.equal(f.providers.get("claude-acp").models[0].id, "activation-required");
	f.ctx.ui.confirm = async () => {
		assert.fail("ACP startup must not ask for confirmation");
	};
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	assert.equal(f.starts(), 1);
	assert.equal(f.providers.get("claude-acp").models[0].id, "claude-fixture");
});

test("enabled Codex ACP discovers its models and handles generated prompts without a direct-input confirmation", async (t) => {
	const f = await setup(t, "codex-acp");
	let confirmations = 0;
	f.ctx.ui.confirm = async () => {
		confirmations++;
		return false;
	};
	assert.equal(f.starts(), 0);
	await f.commands.get("poly-codex-discover").handler("", f.ctx);
	const provider = f.providers.get("codex-acp");
	assert.deepEqual(
		provider.models.map((m: any) => m.id),
		["codex-fixture"],
	);
	const input = f.handlers.get("input")![0];
	assert.equal(
		(await input({ source: "extension", text: "Generated task" }, f.ctx)).action,
		"continue",
	);
	const model = { ...provider.models[0], provider: "codex-acp", api: "codex-acp" };
	assert.equal(
		(await provider.streamSimple(model, normalizeContext({ messages: [] })).result()).stopReason,
		"stop",
	);
	assert.equal(confirmations, 0);
	assert.equal(f.starts(), 1);
	assert.deepEqual(f.requests.find((r) => r.method === "session/prompt")!.params, {
		sessionId: "claude-mock",
		prompt: [{ type: "text", text: "Generated task" }],
	});
	assert.equal(f.requests.find((r) => r.method === "session/set_mode")!.params.modeId, "read-only");
	f.policy.codex.enabled = false;
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(f.policy));
	assert.throws(
		() => provider.streamSimple(model, normalizeContext({ messages: [] })),
		/Codex.*off/,
	);
});

for (const providerId of ["codex-acp", "antigravity-acp", "claude-acp"]) {
	test(`${providerId} forwards only text from image attachments and literal generated bang input`, async (t) => {
		const f = await setup(t, providerId);
		f.ctx.ui.confirm = async () => {
			assert.fail("Generated-input runtime must not ask for startup confirmation");
		};
		const input = f.handlers.get("input")![0];
		for (const event of [
			{
				source: "extension",
				text: "Image caption",
				images: [{ type: "image", mimeType: "image/png", data: "fixture" }],
			},
			{ source: "extension", text: "!literal generated text" },
		]) {
			assert.equal((await input(event, f.ctx)).action, "continue");
			const config = f.providers.get(providerId);
			const model = { ...config.models[0], provider: providerId, api: providerId };
			assert.equal(
				(await config.streamSimple(model, normalizeContext({ messages: [] })).result()).stopReason,
				"stop",
			);
			assert.deepEqual(
				f.requests.filter((request) => request.method === "session/prompt").at(-1)!.params.prompt,
				[{ type: "text", text: event.text }],
			);
		}
		assert.equal(f.starts(), 1);
	});
}

test("Claude ACP discovery remains selectable in Pi's All scope without relaunching", async (t) => {
	const f = await setup(t);
	const settings = SettingsManager.create(f.root, f.profile);
	const loader = new DefaultResourceLoader({
		cwd: f.root,
		agentDir: f.profile,
		settingsManager: settings,
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		noContextFiles: true,
		extensionFactories: [(pi) => registerClaudeAcp(pi, f.profile, f.factory)],
	});
	await loader.reload();
	assert.deepEqual(loader.getExtensions().errors, []);
	const runtime = await ModelRuntime.create({
		authPath: join(f.profile, "auth.json"),
		modelsPath: null,
		allowModelNetwork: false,
		refreshOnCreate: false,
	});
	const { session } = await createAgentSession({
		cwd: f.root,
		agentDir: f.profile,
		settingsManager: settings,
		modelRuntime: runtime,
		resourceLoader: loader,
		sessionManager: SessionManager.inMemory(f.root),
		noTools: "all",
	});
	t.after(() => session.dispose());
	await session.bindExtensions({
		uiContext: {
			...session.extensionRunner.getUIContext(),
			confirm: async () => true,
			notify: (message) => f.notices.push(message),
		},
		mode: "tui",
	});
	const placeholder = runtime.getModel("claude-acp", "activation-required")!;
	await session.setModel(placeholder);
	session.setScopedModels([{ model: placeholder }]);
	await session.prompt("/poly-claude-discover");
	await runtime.refresh({ allowNetwork: false });
	assert.deepEqual(
		runtime
			.getAvailableSnapshot()
			.filter((model) => model.provider === "claude-acp")
			.map((model) => model.id),
		["claude-fixture"],
	);
	assert.equal(session.model?.id, "activation-required");
	initTheme("dark", false);
	let selected: any;
	const picker = new ModelSelectorComponent(
		{ requestRender() {} } as any,
		session.model,
		runtime,
		session.scopedModels,
		(model) => {
			selected = model;
		},
		() => {},
	);
	t.after(() => picker.dispose());
	picker.handleInput("\t");
	const view = picker.render(120).join("\n");
	assert.match(view, /claude-fixture/);
	assert.doesNotMatch(view, /activation-required/);
	picker.handleInput("\r");
	assert.equal(selected.id, "claude-fixture");
	await session.setModel(selected);
	assert.equal(session.model?.id, "claude-fixture");
	assert.equal(f.starts(), 1);
	assert.ok(!f.requests.some((request) => request.method === "session/prompt"));
});
test("Claude ACP consumes generated, RPC and interactive input once without automatic replay", async (t) => {
	const f = await setup(t);
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	const provider = f.providers.get("claude-acp");
	const model = { ...provider.models[0], provider: "claude-acp", api: "claude-acp" };
	const input = f.handlers.get("input")![0];
	const stream = () => provider.streamSimple(model, normalizeContext({ messages: [] }));
	for (const source of ["extension", "rpc", "interactive"]) {
		assert.equal((await input({ source, text: `${source} task` }, f.ctx)).action, "continue");
		assert.equal((await stream().result()).stopReason, "stop");
		assert.throws(stream, /No new prompt is available/);
	}
	assert.deepEqual(
		f.requests.filter((r) => r.method === "session/prompt").map((r) => r.params),
		["extension", "rpc", "interactive"].map((source) => ({
			sessionId: "claude-mock",
			prompt: [{ type: "text", text: `${source} task` }],
		})),
	);
});
test("Claude ACP command restores its own binding without confirmation and mode selection stays explicit", async (t) => {
	const f = await setup(t);
	f.ctx.ui.confirm = async () => {
		assert.fail("Restoration must not ask for startup confirmation");
	};
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	await f.commands.get("poly-claude-mode").handler("plan", f.ctx);
	assert.equal(f.requests.at(-1)!.params.modeId, "plan");
	await f.commands.get("poly-claude-mode").handler("auto", f.ctx);
	assert.match(f.notices.at(-1)!, /offered mode/);
	for (const handler of f.handlers.get("session_start") || []) await handler({}, f.ctx);
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	assert.ok(f.requests.some((r) => r.method === "session/load"));
});

test("failed Claude mode changes close the port and the next input restores the saved session", async (t) => {
	const f = await setup(t);
	f.ctx.ui.confirm = async () => {
		assert.fail("ACP recovery must not ask for startup confirmation");
	};
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	f.failMode(true);
	await f.commands.get("poly-claude-mode").handler("plan", f.ctx);
	assert.ok(f.notices.includes("ACP permission mode change failed"));
	assert.equal(f.closes(), 1);
	f.failMode(false);
	for (const handler of f.handlers.get("input") || []) {
		assert.equal(
			(await handler({ source: "extension", text: "Continue after the failed mode change" }, f.ctx))
				.action,
			"continue",
		);
	}
	assert.equal(f.starts(), 2);
	assert.equal(f.requests.filter((r) => r.method === "session/new").length, 1);
	assert.deepEqual(f.requests.find((r) => r.method === "session/load")?.params, {
		sessionId: "claude-mock",
		cwd: f.root,
		mcpServers: [],
	});
	const config = f.providers.get("claude-acp");
	const stream = config.streamSimple(
		{ ...config.models[0], provider: "claude-acp", api: "claude-acp" },
		normalizeContext({ messages: [] }),
	);
	assert.equal((await stream.result()).stopReason, "stop");
	assert.deepEqual(f.requests.find((r) => r.method === "session/prompt")?.params, {
		sessionId: "claude-mock",
		prompt: [{ type: "text", text: "Continue after the failed mode change" }],
	});
});

test("Claude mode selector shows the native fallback instead of the requested Auto mode", async (t) => {
	const f = await setup(t, "claude-acp", true);
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	await f.commands.get("poly-claude-mode").handler("auto", f.ctx);
	let title = "";
	f.ctx.ui.select = async (text: string) => {
		title = text;
		return undefined;
	};
	await f.commands.get("poly-claude-mode").handler("", f.ctx);
	assert.match(title, /current: acceptEdits/);
	assert.doesNotMatch(title, /current: auto/);
});

test("parent permission file follows model selection, Claude mode changes and native notifications, then is removed", async (t) => {
	const saved = {
		HERDR_ENV: process.env.HERDR_ENV,
		HERDR_PANE_ID: process.env.HERDR_PANE_ID,
		HERDR_SOCKET_PATH: process.env.HERDR_SOCKET_PATH,
	};
	t.after(() => {
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	});
	Object.assign(process.env, {
		HERDR_ENV: "1",
		HERDR_PANE_ID: "w1:p1",
		HERDR_SOCKET_PATH: "unused-fixture",
	});
	const f = await setup(t);
	registerDelegatePermissions(f.pi, f.profile, initialAcpMode);
	const fire = async (name: string) => {
		for (const handler of f.handlers.get(name) || []) await handler({}, f.ctx);
	};
	const file = join(
		f.profile,
		"delegates",
		`pane-${createHash("sha256").update("unused-fixture").digest("hex")}-w1-p1.json`,
	);
	const state = () => JSON.parse(readFileSync(file, "utf8"));
	await fire("session_start");
	assert.deepEqual(state(), { pid: process.pid, provider: "claude-acp", level: "ask" });
	await f.commands.get("poly-claude-discover").handler("", f.ctx);
	await f.commands.get("poly-claude-mode").handler("acceptEdits", f.ctx);
	assert.equal(state().level, "edits");
	f.nativeUpdate("auto");
	assert.equal(state().level, "auto");
	f.nativeUpdate("unrecognized-mode");
	assert.equal(state().level, "ask");
	f.nativeUpdate("toString");
	assert.equal(state().level, "ask");
	f.ctx.model.provider = "openai-codex";
	await fire("model_select");
	assert.deepEqual(state(), { pid: process.pid, provider: "openai-codex", level: "ask" });
	f.nativeUpdate("auto");
	assert.equal(state().level, "ask");
	f.ctx.mode = "rpc";
	f.ctx.model.provider = "claude-acp";
	await fire("model_select");
	assert.equal(state().provider, "claude-acp");
	assert.equal(state().level, "auto");
	f.ctx.model = undefined;
	await fire("model_select");
	assert.equal(state().provider, "unknown");
	assert.equal(state().level, "ask");
	await fire("session_shutdown");
	assert.equal(existsSync(file), false);
});

async function localSetup(t: TestContext, emptyModels = false) {
	const f = await setup(t);
	f.policy.acpAgents = { local: { enabled: true, command: "never-execute", args: ["acp"] } };
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(f.policy));
	registerConfiguredAcp(f.pi, f.profile, async (handlers) => {
		const port = await f.factory(handlers);
		return {
			...port,
			request: async (method, params, options) => {
				const response = await port.request(method, params, options);
				if (method !== "session/new" && method !== "session/load") return response;
				return { ...response, modes: undefined, ...(emptyModels ? { configOptions: [] } : {}) };
			},
		};
	});
	f.ctx.model = { provider: "acp-local", id: "claude-fixture" };
	return f;
}

test("configured ACP discovery registers and remembers models without a mode RPC or confirmation", async (t) => {
	const f = await localSetup(t);
	assert.equal(f.starts(), 0);
	f.ctx.ui.confirm = async () => assert.fail("Generic startup must not confirm");
	await f.commands.get("poly-acp-discover").handler("local", f.ctx);
	const provider = f.providers.get("acp-local");
	assert.deepEqual(
		provider.models.map((m: any) => m.id),
		["claude-fixture"],
	);
	assert.deepEqual(
		JSON.parse(readFileSync(join(f.profile, "acp-models.json"), "utf8"))["acp-local"],
		[{ id: "claude-fixture", name: "Runtime fixture" }],
	);
	assert.ok(!f.requests.some((r) => r.method === "session/set_mode"));
	const model = { ...provider.models[0], provider: "acp-local", api: "acp-local" };
	const input = f.handlers.get("input")!.at(-1);
	for (const text of ["Generated one", "Generated two"]) {
		assert.equal((await input({ source: "extension", text }, f.ctx)).action, "continue");
		assert.equal(
			(await provider.streamSimple(model, normalizeContext({ messages: [] })).result()).stopReason,
			"stop",
		);
	}
	assert.equal(f.starts(), 1);
	assert.deepEqual(
		f.requests.filter((r) => r.method === "session/prompt").map((r) => r.params),
		["Generated one", "Generated two"].map((text) => ({
			sessionId: "claude-mock",
			prompt: [{ type: "text", text }],
		})),
	);
});

test("configured ACP discovery reads only the profile and preserves its own saved binding", async (t) => {
	const f = await localSetup(t);
	writeFileSync(
		join(f.root, "poly.json"),
		JSON.stringify({ acpAgents: { project: { enabled: true, command: "never-execute" } } }),
	);
	mkdirSync(join(f.root, ".pi"));
	writeFileSync(
		join(f.root, ".pi/settings.json"),
		JSON.stringify({ acpAgents: { project: { enabled: true, command: "never-execute" } } }),
	);
	await f.commands.get("poly-acp-discover").handler("project", f.ctx);
	assert.equal(f.starts(), 0);
	assert.equal(f.providers.has("acp-project"), false);
	assert.match(f.notices.at(-1)!, /No ACP agent configured.*acpAgents.project.*Poly profile/);
	f.ctx.sessionManager.appendCustomEntry("poly-local-acp-binding:local", {
		sessionId: "retained",
		cwd: f.root,
	});
	await f.commands.get("poly-acp-discover").handler("local", f.ctx);
	assert.equal(f.requests.find((r) => r.method === "session/load")!.params.sessionId, "retained");
	await f.commands.get("poly-acp-discover").handler("local new", f.ctx);
	assert.equal(f.requests.filter((r) => r.method === "session/new").length, 1);
});

test("configured ACP can register a profile entry added after Pi starts", async (t) => {
	const f = await setup(t);
	registerConfiguredAcp(f.pi, f.profile, f.factory);
	assert.equal(f.providers.has("acp-later"), false);
	f.policy.acpAgents = { later: { enabled: true, command: "never-execute", args: [] } };
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(f.policy));
	await f.commands.get("poly-acp-discover").handler("later", f.ctx);
	assert.equal(f.providers.get("acp-later").models[0].id, "claude-fixture");
});

test("configured ACP remembers a default model when the agent has no model option", async (t) => {
	const f = await localSetup(t, true);
	await f.commands.get("poly-acp-discover").handler("local", f.ctx);
	assert.deepEqual(
		f.providers.get("acp-local").models.map((model: any) => ({ id: model.id, name: model.name })),
		[{ id: "default", name: "default" }],
	);
	assert.deepEqual(
		JSON.parse(readFileSync(join(f.profile, "acp-models.json"), "utf8"))["acp-local"],
		[{ id: "default", name: "default" }],
	);
	registerConfiguredAcp(f.pi, f.profile, f.factory);
	assert.equal(f.providers.get("acp-local").models[0].id, "default");
	assert.equal(f.starts(), 1);
});

test("Pi expands a local template and skill for review before Claude ACP receives them", async (t) => {
	const f = await setup(t);
	const settingsManager = SettingsManager.create(f.root, f.profile);
	const cwd = f.root;
	const agentDir = f.profile;
	mkdirSync(join(agentDir, "prompts"), { recursive: true });
	mkdirSync(join(agentDir, "skills", "local-review"), { recursive: true });
	writeFileSync(
		join(agentDir, "prompts", "commit.md"),
		"Review staged files for $ARGUMENTS\n\tUse judgment.\n",
	);
	writeFileSync(
		join(agentDir, "skills", "local-review", "SKILL.md"),
		"---\nname: local-review\ndescription: Local practice\n---\nCheck this diff.",
	);
	const resourceLoader = new DefaultResourceLoader({
		cwd,
		agentDir,
		settingsManager,
		noExtensions: true,
		noContextFiles: true,
		extensionFactories: [(pi) => registerClaudeAcp(pi, agentDir, f.factory)],
	});
	await resourceLoader.reload();
	const modelRuntime = await ModelRuntime.create({
		authPath: join(agentDir, "auth.json"),
		modelsPath: null,
		allowModelNetwork: false,
		refreshOnCreate: false,
	});
	const { session } = await createAgentSession({
		cwd,
		agentDir,
		settingsManager,
		modelRuntime,
		resourceLoader,
		sessionManager: SessionManager.inMemory(cwd),
		noTools: "all",
	});
	t.after(() => session.dispose());
	const previews: string[] = [];
	await session.bindExtensions({
		mode: "tui",
		uiContext: {
			...session.extensionRunner.getUIContext(),
			confirm: async () => false,
			editor: async (_title, text) => {
				previews.push(text!);
				return previews.length === 3 ? text + " edited" : text?.replaceAll("\t", "    ").trim();
			},
		},
	});
	await session.setModel(modelRuntime.getModel("claude-acp", "activation-required")!);
	await session.prompt("/poly-claude-discover");
	await modelRuntime.refresh({ allowNetwork: false });
	await session.setModel(modelRuntime.getModel("claude-acp", "claude-fixture")!);
	await session.prompt("/commit example");
	await session.prompt("/skill:local-review try this");
	await session.prompt("/commit decline");
	const sent = f.requests
		.filter((r) => r.method === "session/prompt")
		.map((r) => r.params.prompt[0].text);
	assert.match(sent[0], /Review staged files for example/);
	assert.match(sent[1], /Check this diff\.[\s\S]*try this/);
	assert.match(previews[2], /Review staged files for decline/);
	assert.deepEqual(previews.slice(0, 2), sent);
});
