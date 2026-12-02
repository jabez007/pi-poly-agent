import assert from "node:assert/strict";
import {
	mkdtempSync,
	mkdirSync,
	cpSync,
	symlinkSync,
	readFileSync,
	rmSync,
	writeFileSync,
	chmodSync,
	existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { bootstrap } from "../src/profile.ts";
import { defaultPolicy } from "../src/policy.ts";
import {
	AcpSession,
	GOOGLE_ACP_RUNTIME,
	officialAcpFactory,
	configuredAcpRuntime,
} from "../src/providers/acp.ts";
import { CLAUDE_ACP_RUNTIME } from "../src/providers/claude-acp.ts";
import { CODEX_ACP_RUNTIME, CODEX_LOGIN_MESSAGE } from "../src/providers/codex-acp.ts";

for (const kind of [
	"auto",
	"acceptEdits",
	"interactive",
	"wrong-parent",
	"unavailable",
	"native-fallback",
]) {
	test(`Claude ACP ${kind} launch selects and records the effective permission mode`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-claude-mode-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		const saved = {
			PI_POLY_PROFILE: process.env.PI_POLY_PROFILE,
			PI_POLY_LAUNCH: process.env.PI_POLY_LAUNCH,
			PI_POLY_DELEGATE_RESULT: process.env.PI_POLY_DELEGATE_RESULT,
		};
		t.after(() => {
			for (const [key, value] of Object.entries(saved)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
		});
		process.env.PI_POLY_PROFILE = join(root, "profile");
		process.env.PI_POLY_LAUNCH = kind === "wrong-parent" ? "wrong" : String(process.ppid);
		process.env.PI_POLY_DELEGATE_RESULT =
			kind === "interactive" ? "" : join(root, "profile/delegates/fixture/result.txt");
		const script = join(root, "agent.mjs"),
			captured = join(root, "requests.json");
		cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
		symlinkSync(resolve("node_modules"), join(root, "node_modules"));
		const availableModes =
			kind === "unavailable"
				? ["default"]
				: kind === "acceptEdits"
					? ["default", "acceptEdits"]
					: ["default", "acceptEdits", "auto"];
		const runtime = {
			...CLAUDE_ACP_RUNTIME,
			...(kind === "native-fallback" ? { initialMode: "auto" } : {}),
			command: () => ({
				executable: process.execPath,
				args: [
					script,
					captured,
					JSON.stringify({
						provider: "claude",
						availableModes,
						autoFallback: kind === "native-fallback",
					}),
				],
			}),
		};
		const session = new AcpSession(
			officialAcpFactory({ enabled: true }, root, runtime),
			root,
			async () => undefined,
			undefined,
			runtime,
		);
		t.after(() => session.close());
		if (kind === "unavailable") {
			await assert.rejects(session.discover(), (error: Error) => {
				assert.match(error.message, /"auto"/);
				assert.match(error.message, /"acceptEdits"/);
				return true;
			});
			const requests = JSON.parse(readFileSync(captured, "utf8")).requests;
			assert.ok(!requests.some((r: any) => r.method === "session/set_mode"));
			return;
		}
		await session.discover();
		const capture = JSON.parse(readFileSync(captured, "utf8"));
		const expected =
			kind === "interactive" || kind === "wrong-parent"
				? "default"
				: kind === "acceptEdits"
					? "acceptEdits"
					: "auto";
		assert.equal(
			capture.requests.find((r: any) => r.method === "session/set_mode").params.modeId,
			expected,
		);
		assert.equal(
			(session as any).currentMode,
			kind === "native-fallback" ? "acceptEdits" : expected,
		);
	});
}

test("Claude startup mode RPC failure names every requested mode", async (t) => {
	const runtime = { ...CLAUDE_ACP_RUNTIME, initialMode: ["auto", "acceptEdits"] };
	const session = new AcpSession(
		async () => ({
			request: async (method) => {
				if (method === "session/set_mode") throw new Error("Fixture mode refusal");
				return {
					sessionId: "mode-failure",
					modes: { currentModeId: "default", availableModes: [{ id: "auto", name: "Auto" }] },
				};
			},
			notify: async () => {},
			close: () => {},
		}),
		"/tmp",
		async () => undefined,
		undefined,
		runtime,
	);
	t.after(() => session.close());
	await assert.rejects(session.discover(), /requested modes.*"auto".*"acceptEdits"/);
});

for (const method of ["session/new", "session/load"]) {
	test(`Claude ACP ${method} disables native bypass availability without changing prompt params`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-claude-wire-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		const script = join(root, "agent.mjs"),
			captured = join(root, "requests.json");
		cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
		symlinkSync(resolve("node_modules"), join(root, "node_modules"));
		const runtime = {
			...CLAUDE_ACP_RUNTIME,
			command: () => ({
				executable: process.execPath,
				args: [script, captured, JSON.stringify({ provider: "claude" })],
			}),
		};
		const recovery =
			method === "session/load"
				? { saved: { sessionId: "saved", cwd: root }, save: () => {}, report: () => {} }
				: undefined;
		const session = new AcpSession(
			officialAcpFactory({ enabled: true }, root, runtime),
			root,
			async (_title, options) => options[0],
			recovery,
			runtime,
		);
		t.after(() => session.close());
		const models = await session.discover();
		let capture = JSON.parse(readFileSync(captured, "utf8"));
		assert.deepEqual(capture.requests.find((r: any) => r.method === method).params, {
			cwd: root,
			mcpServers: [],
			...(method === "session/load" ? { sessionId: "saved" } : {}),
			_meta: { claudeCode: { options: { allowDangerouslySkipPermissions: false } } },
		});
		await session.prompt(models[0].id, "User-authored fixture", undefined, () => {});
		capture = JSON.parse(readFileSync(captured, "utf8"));
		assert.deepEqual(capture.requests.find((r: any) => r.method === "session/prompt").params, {
			sessionId: method === "session/load" ? "saved" : "fixture-process",
			prompt: [{ type: "text", text: "User-authored fixture" }],
		});
	});
}

for (const mode of ["default", "read-only", "workspace-write", "auto"]) {
	test(`ACP initialization failure identifies requested ${mode} mode`, async () => {
		let closed = 0;
		const methods: string[] = [];
		const runtime = { ...GOOGLE_ACP_RUNTIME, initialMode: mode };
		const session = new AcpSession(
			async () => ({
				request: async (method) => {
					methods.push(method);
					return { sessionId: "fixture", modes: { currentModeId: "default", availableModes: [] } };
				},
				notify: async () => {},
				close: () => {
					closed++;
				},
			}),
			tmpdir(),
			async () => undefined,
			undefined,
			runtime,
		);
		await assert.rejects(session.discover(), (error: Error) => {
			assert.ok(
				error.message.includes(`"${mode}"`),
				`Expected requested mode "${mode}" in: ${error.message}`,
			);
			return true;
		});
		assert.deepEqual(methods, ["session/new"]);
		assert.equal(closed, 1);
	});
}

for (const kind of ["delegated", "interactive", "wrong-parent", "mode-unavailable"]) {
	test(
		kind === "mode-unavailable"
			? "Gemini delegate refuses a runtime without auto mode"
			: `Gemini ${kind} launch selects its expected session mode`,
		async (t) => {
			const root = mkdtempSync(join(tmpdir(), "poly-google-mode-"));
			t.after(() => rmSync(root, { recursive: true, force: true }));
			const saved = {
				PI_POLY_PROFILE: process.env.PI_POLY_PROFILE,
				PI_POLY_LAUNCH: process.env.PI_POLY_LAUNCH,
				PI_POLY_DELEGATE_RESULT: process.env.PI_POLY_DELEGATE_RESULT,
			};
			t.after(() => {
				for (const [name, value] of Object.entries(saved)) {
					if (value === undefined) delete process.env[name];
					else process.env[name] = value;
				}
			});
			process.env.PI_POLY_PROFILE = join(root, "profile");
			process.env.PI_POLY_LAUNCH = kind === "wrong-parent" ? "wrong" : String(process.ppid);
			process.env.PI_POLY_DELEGATE_RESULT =
				kind === "interactive" ? "" : join(root, "profile/delegates/fixture/result.txt");
			const expected = kind === "interactive" || kind === "wrong-parent" ? "default" : "auto";
			const native = join(root, "agy");
			writeFileSync(native, "#!/bin/sh\nexit 99\n");
			chmodSync(native, 0o700);
			const command = await GOOGLE_ACP_RUNTIME.command({ enabled: true, path: native }, root);
			assert.deepEqual(command.args, ["acp"]);
			assert.equal(command.env, undefined);
			const script = join(root, "agent.mjs"),
				captured = join(root, "requests.json");
			cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
			symlinkSync(resolve("node_modules"), join(root, "node_modules"));
			const runtime = {
				...GOOGLE_ACP_RUNTIME,
				command: () => ({
					...command,
					executable: process.execPath,
					args: [
						script,
						captured,
						JSON.stringify({
							availableModes: kind === "mode-unavailable" ? ["default"] : ["default", "auto"],
						}),
					],
				}),
			};
			const session = new AcpSession(
				officialAcpFactory({ enabled: true }, root, runtime),
				root,
				async (_title, options) => options[0],
				undefined,
				runtime,
			);
			t.after(() => session.close());
			if (kind === "mode-unavailable") {
				await assert.rejects(session.discover(), /ACP session initialization failed/);
				const capture = JSON.parse(readFileSync(captured, "utf8"));
				assert.ok(!capture.requests.some((request: any) => request.method === "session/set_mode"));
				return;
			}
			await session.discover();
			const capture = JSON.parse(readFileSync(captured, "utf8"));
			assert.equal(
				capture.requests.find((request: any) => request.method === "session/set_mode").params
					.modeId,
				expected,
			);
		},
	);
}

for (const kind of ["delegated", "interactive", "wrong-parent", "mode-unavailable"]) {
	test(
		kind === "mode-unavailable"
			? "Codex ACP delegate refuses a missing workspace-write mode"
			: `Codex ACP ${kind} launch keeps its initial environment and session modes in step`,
		async (t) => {
			const root = mkdtempSync(join(tmpdir(), "poly-codex-mode-"));
			t.after(() => rmSync(root, { recursive: true, force: true }));
			const saved = {
				PI_POLY_PROFILE: process.env.PI_POLY_PROFILE,
				PI_POLY_LAUNCH: process.env.PI_POLY_LAUNCH,
				PI_POLY_DELEGATE_RESULT: process.env.PI_POLY_DELEGATE_RESULT,
			};
			t.after(() => {
				for (const [name, value] of Object.entries(saved)) {
					if (value === undefined) delete process.env[name];
					else process.env[name] = value;
				}
			});
			process.env.PI_POLY_PROFILE = join(root, "profile");
			process.env.PI_POLY_LAUNCH = kind === "wrong-parent" ? "wrong" : String(process.ppid);
			process.env.PI_POLY_DELEGATE_RESULT =
				kind === "interactive" ? "" : join(root, "profile/delegates/fixture/result.txt");
			const expected =
				kind === "interactive" || kind === "wrong-parent" ? "read-only" : "workspace-write";
			const native = join(root, "codex");
			writeFileSync(native, "#!/bin/sh\nexit 99\n");
			chmodSync(native, 0o700);
			const command = await CODEX_ACP_RUNTIME.command({ enabled: true, path: native }, root);
			assert.equal(command.env?.INITIAL_AGENT_MODE, expected);
			const script = join(root, "agent.mjs"),
				captured = join(root, "requests.json");
			cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
			symlinkSync(resolve("node_modules"), join(root, "node_modules"));
			const runtime = {
				...CODEX_ACP_RUNTIME,
				command: () => ({
					...command,
					executable: process.execPath,
					args: [
						script,
						captured,
						JSON.stringify({
							provider: "codex",
							availableModes: kind === "mode-unavailable" ? ["read-only"] : undefined,
						}),
					],
				}),
			};
			const session = new AcpSession(
				officialAcpFactory({ enabled: true }, root, runtime),
				root,
				async (_title, options) => options[0],
				undefined,
				runtime,
			);
			t.after(() => session.close());
			if (kind === "mode-unavailable") {
				await assert.rejects(session.discover(), /ACP session initialization failed/);
				const capture = JSON.parse(readFileSync(captured, "utf8"));
				assert.ok(!capture.requests.some((request: any) => request.method === "session/set_mode"));
				return;
			}
			await session.discover();
			const capture = JSON.parse(readFileSync(captured, "utf8"));
			assert.equal(capture.initialMode, expected);
			assert.equal(
				capture.requests.find((request: any) => request.method === "session/set_mode").params
					.modeId,
				expected,
			);
		},
	);
}

for (const adapter of ["codex-acp", "claude-agent-acp"]) {
	test(`${adapter} refuses an installed adapter that differs from the checkout package pin`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-adapter-pin-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		cpSync(resolve("src"), join(root, "src"), { recursive: true });
		symlinkSync(resolve("node_modules"), join(root, "node_modules"));
		const manifest = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
		manifest.dependencies[`@agentclientprotocol/${adapter}`] = "0.0.0-fixture";
		writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
		const native = join(root, "native-fixture");
		writeFileSync(native, "#!/bin/sh\nexit 99\n");
		chmodSync(native, 0o700);
		const name = adapter === "codex-acp" ? "codex-acp" : "claude-acp";
		const module = await import(pathToFileURL(join(root, `src/providers/${name}.ts`)).href);
		const runtime = adapter === "codex-acp" ? module.CODEX_ACP_RUNTIME : module.CLAUDE_ACP_RUNTIME;
		await assert.rejects(async () => runtime.command({ enabled: true, path: native }, root), {
			message: "ACP adapter dependency differs from its installed pin",
		});
	});
}

for (const state of ["authenticated", "unauthenticated", "unknown", "not_required"]) {
	test(`Codex ACP wire ${state} login never initiates authentication`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-codex-wire-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		const script = join(root, "agent.mjs"),
			captured = join(root, "requests.json");
		cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
		symlinkSync(resolve("node_modules"), join(root, "node_modules"));
		const runtime = {
			...CODEX_ACP_RUNTIME,
			command: () => ({
				executable: process.execPath,
				args: [script, captured, JSON.stringify({ provider: "codex", state })],
			}),
		};
		const session = new AcpSession(
			officialAcpFactory({ enabled: true }, root, runtime),
			root,
			async (_title, options) => options[0],
			undefined,
			runtime,
		);
		t.after(() => session.close());
		if (state === "authenticated") {
			assert.equal((await session.discover())[0].id, "codex-fixture-process");
			assert.equal(
				await session.prompt("codex-fixture-process", "Fixture prompt", undefined, () => {}),
				"end_turn",
			);
		} else await assert.rejects(session.discover(), { message: CODEX_LOGIN_MESSAGE });
		const capture = JSON.parse(readFileSync(captured, "utf8"));
		assert.ok(capture.requests.some((r: any) => r.method === "auth/status"));
		assert.ok(!capture.requests.some((r: any) => /authenticate|providers\//.test(r.method)));
		assert.equal(
			capture.requests.some((r: any) => r.method === "session/new"),
			state === "authenticated",
		);
		if (state === "authenticated")
			assert.deepEqual(capture.requests.find((r: any) => r.method === "session/prompt").params, {
				sessionId: "fixture-process",
				prompt: [{ type: "text", text: "Fixture prompt" }],
			});
	});
}

test("Codex ACP waits for native authenticated status without initiating login", async () => {
	const states = ["unknown", "unknown", "authenticated"];
	const methods: string[] = [];
	await CODEX_ACP_RUNTIME.login(
		{ agentCapabilities: { auth: { status: {} } }, authMethods: [{ id: "chatgpt" }] },
		async (method, params) => {
			methods.push(method);
			assert.deepEqual(params, {});
			return { state: states.shift() };
		},
	);
	assert.deepEqual(methods, ["auth/status", "auth/status", "auth/status"]);
});

test("Codex ACP refuses a runtime without auth.status before sending any request", async () => {
	let requests = 0;
	await assert.rejects(
		CODEX_ACP_RUNTIME.login(
			{ agentCapabilities: {}, authMethods: [{ id: "chatgpt" }] },
			async () => {
				requests++;
			},
		),
		{ message: CODEX_LOGIN_MESSAGE },
	);
	assert.equal(requests, 0);
});

test("Codex ACP pins the adapter and passes the resolved executable through CODEX_PATH", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-codex-command-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const native = join(root, "codex");
	writeFileSync(native, "#!/bin/sh\nexit 99\n");
	chmodSync(native, 0o700);
	const command = await CODEX_ACP_RUNTIME.command({ enabled: true, path: native }, root);
	assert.equal(command.executable, process.execPath);
	assert.equal(command.env?.CODEX_PATH, native);
	assert.equal(command.env?.INITIAL_AGENT_MODE, "read-only");
	assert.match(command.args[0], /codex-acp\/dist\/index\.js$/);
	assert.equal(
		JSON.parse(
			readFileSync(resolve("node_modules/@agentclientprotocol/codex-acp/package.json"), "utf8"),
		).version,
		"2.12.1",
	);
});

for (const variable of [
	"CODEX_API_KEY",
	"OPENAI_API_KEY",
	"MODEL_PROVIDER",
	"DEFAULT_AUTH_REQUEST",
	"CODEX_CONFIG",
	"CODEX_ACCESS_TOKEN",
	"OPENAI_FEDERATION_RULE_ID",
	"OPENAI_IDENTITY_TOKEN_FILE",
]) {
	test(`Codex ACP refuses ${variable} before starting the adapter`, async (t) => {
		const before = process.env[variable],
			value = "fixture-private-value";
		process.env[variable] = value;
		t.after(() => {
			if (before === undefined) delete process.env[variable];
			else process.env[variable] = before;
		});
		let starts = 0;
		const runtime = {
			...CODEX_ACP_RUNTIME,
			command: () => {
				starts++;
				throw new Error("Fixture must not start");
			},
		};
		await assert.rejects(
			officialAcpFactory(
				{ enabled: true },
				tmpdir(),
				runtime,
			)({ update: () => {}, permission: async () => ({ outcome: { outcome: "cancelled" } }) }),
			(error: Error) => {
				assert.match(error.message, /billing|authentication.*override/);
				assert.ok(!error.message.includes(value));
				return true;
			},
		);
		assert.equal(starts, 0);
	});
}

test(
	"official ACP wire fixture discovers, prompts and asks permission without invoking native login",
	{ timeout: 15000 },
	async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-google-wire-"));
		const script = join(root, "agent.mjs");
		cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
		symlinkSync(resolve("node_modules"), join(root, "node_modules"));
		const runtime = {
			...GOOGLE_ACP_RUNTIME,
			command: () => ({ executable: process.execPath, args: [script] }),
		};
		const session = new AcpSession(
			officialAcpFactory({ enabled: true }, root, runtime),
			root,
			async (_title, options) => options[0],
		);
		t.after(() => session.close());
		assert.equal((await session.discover())[0].id, "gemini-fixture-process");
		const chunks: string[] = [];
		assert.equal(
			await session.prompt(
				"gemini-fixture-process",
				"Fixture direct prompt",
				undefined,
				({ update }) => {
					if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text")
						chunks.push(update.content.text);
				},
			),
			"end_turn",
		);
		assert.deepEqual(chunks, ["ACP subprocess fixture succeeded"]);
	},
);

test("ACP initialize reports package identity without advertising client tools or terminal auth", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-acp-version-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const script = join(root, "agent.mjs");
	const captured = join(root, "initialize.json");
	cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
	symlinkSync(resolve("node_modules"), join(root, "node_modules"));
	const port = await officialAcpFactory({ enabled: true }, root, {
		...GOOGLE_ACP_RUNTIME,
		command: () => ({ executable: process.execPath, args: [script, captured] }),
	})({ update: () => {}, permission: async () => ({ outcome: { outcome: "cancelled" } }) });
	t.after(() => port.close());
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	const initialized = JSON.parse(readFileSync(captured, "utf8"));
	assert.deepEqual(initialized.clientInfo, { name: "pi-poly-agent", version: pkg.version });
	assert.deepEqual(initialized.clientCapabilities, {
		fs: { readTextFile: false, writeTextFile: false },
		terminal: false,
		auth: { terminal: false },
	});
});

for (const [provider, base, modes, expected] of [
	[
		"claude-acp",
		CLAUDE_ACP_RUNTIME,
		["default", "acceptEdits", "auto"],
		["auto", "auto", "acceptEdits", "default"],
	],
	[
		"antigravity-acp",
		GOOGLE_ACP_RUNTIME,
		["default", "accept-edits", "auto"],
		["auto", "auto", "accept-edits", "default"],
	],
	[
		"codex-acp",
		CODEX_ACP_RUNTIME,
		["read-only", "workspace-write"],
		["workspace-write", "workspace-write", "read-only", "read-only"],
	],
] as const) {
	for (const [index, ceiling] of ["full", "auto", "edits", "ask"].entries()) {
		test(`${provider} delegate ceiling ${ceiling} selects ${expected[index]}`, async (t) => {
			const root = mkdtempSync(join(tmpdir(), "poly-ceiling-"));
			t.after(() => rmSync(root, { recursive: true, force: true }));
			const profile = join(root, "profile"),
				dir = join(profile, "delegates", "fixture");
			mkdirSync(dir, { recursive: true });
			const resultPath = join(dir, "result.txt");
			writeFileSync(join(dir, "record.json"), JSON.stringify({ resultPath, ceiling }));
			const saved = {
				PI_POLY_PROFILE: process.env.PI_POLY_PROFILE,
				PI_POLY_LAUNCH: process.env.PI_POLY_LAUNCH,
				PI_POLY_DELEGATE_RESULT: process.env.PI_POLY_DELEGATE_RESULT,
			};
			t.after(() => {
				for (const [key, value] of Object.entries(saved)) {
					if (value === undefined) delete process.env[key];
					else process.env[key] = value;
				}
			});
			Object.assign(process.env, {
				PI_POLY_PROFILE: profile,
				PI_POLY_LAUNCH: String(process.ppid),
				PI_POLY_DELEGATE_RESULT: resultPath,
			});
			const script = join(root, "agent.mjs"),
				captured = join(root, "requests.json");
			cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
			symlinkSync(resolve("node_modules"), join(root, "node_modules"));
			const runtime = {
				...base,
				command: () => ({
					executable: process.execPath,
					args: [
						script,
						captured,
						JSON.stringify({
							provider:
								provider === "claude-acp"
									? "claude"
									: provider === "codex-acp"
										? "codex"
										: "google",
							availableModes: modes,
						}),
					],
				}),
			};
			const session = new AcpSession(
				officialAcpFactory({ enabled: true }, root, runtime),
				root,
				async () => undefined,
				undefined,
				runtime,
			);
			t.after(() => session.close());
			await session.discover();
			const requests = JSON.parse(readFileSync(captured, "utf8")).requests;
			assert.equal(
				requests.find((r: any) => r.method === "session/set_mode").params.modeId,
				expected[index],
			);
		});
	}
}

test("generic ACP keeps the reported mode without a startup mode RPC", async () => {
	const calls: string[] = [];
	const runtime = { ...GOOGLE_ACP_RUNTIME, initialMode: null };
	const session = new AcpSession(
		async () => ({
			request: async (method) => {
				calls.push(method);
				return {
					sessionId: "generic",
					modes: { currentModeId: "build", availableModes: [{ id: "build", name: "Build" }] },
					configOptions: [],
				};
			},
			notify: async () => {},
			close: () => {},
		}),
		tmpdir(),
		async () => undefined,
		undefined,
		runtime,
	);
	await session.discover();
	assert.equal(session.currentMode, "build");
	assert.deepEqual(calls, ["session/new"]);
	session.close();
});

for (const fallback of [false, true]) {
	test(`configured ACP subprocess preserves literal args, permissions and ${fallback ? "fallback" : "reported"} models`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-configured-wire-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		const profile = join(root, "profile"),
			capture = join(root, "capture.json"),
			script = join(root, "agent.mjs");
		bootstrap(profile);
		cpSync(resolve("tests/fixtures/acp-agent.mjs"), script);
		symlinkSync(resolve("node_modules"), join(root, "node_modules"));
		const literal = `quotes'"\n$(touch ${join(root, "must-not-exist")})`;
		const policy = defaultPolicy();
		policy.acpAgents = {
			local: {
				enabled: true,
				command: process.execPath,
				args: [
					script,
					capture,
					JSON.stringify({ noModels: fallback, availableModes: [] }),
					literal,
				],
			},
		};
		writeFileSync(join(profile, "poly.json"), JSON.stringify(policy));
		const runtime = configuredAcpRuntime(profile, "local");
		let approvals = 0;
		const session = new AcpSession(
			officialAcpFactory({ enabled: true }, root, runtime),
			root,
			async (title, choices) => {
				assert.match(title, /Fixture permission/);
				assert.equal(choices.length, 1);
				approvals++;
				return choices[0];
			},
			undefined,
			runtime,
		);
		t.after(() => session.close());
		const models = await session.discover();
		assert.equal(models[0].id, fallback ? "default" : "gemini-fixture-process");
		await session.prompt(models[0].id, "Generated input", undefined, () => {});
		const recorded = JSON.parse(readFileSync(capture, "utf8"));
		assert.deepEqual(recorded.literalArgs, [literal]);
		// The SDK parser expands the empty advertised capabilities to false defaults.
		assert.deepEqual(recorded.clientCapabilities, {
			fs: { readTextFile: false, writeTextFile: false },
			terminal: false,
			auth: { terminal: false },
		});
		assert.equal(approvals, 1);
		assert.equal(existsSync(join(root, "must-not-exist")), false);
		assert.ok(
			!recorded.requests.some((r: any) => ["authenticate", "session/set_mode"].includes(r.method)),
		);
		assert.equal(
			recorded.requests.some((r: any) => r.method === "session/set_config_option"),
			!fallback,
		);
		assert.deepEqual(recorded.requests.find((r: any) => r.method === "session/prompt").params, {
			sessionId: "fixture-process",
			prompt: [{ type: "text", text: "Generated input" }],
		});
	});
}

test("configured ACP authentication-required errors direct native sign-in without authenticating", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-local-auth-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const methods: string[] = [];
	let closed = false;
	const runtime = configuredAcpRuntime(root, "local");
	const session = new AcpSession(
		async () => ({
			request: async (method) => {
				methods.push(method);
				throw { code: -32000 };
			},
			notify: async () => {},
			close: () => {
				closed = true;
			},
		}),
		root,
		async () => undefined,
		undefined,
		runtime,
	);
	await assert.rejects(
		session.discover(),
		/Sign in with the agent's own command, then retry \/poly-acp-discover local/,
	);
	assert.deepEqual(methods, ["session/new"]);
	assert.equal(closed, true);
});
