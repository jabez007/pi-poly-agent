import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { normalizeContext } from "@earendil-works/pi-ai";
import { registerHerdr } from "../src/herdr.ts";
import { launchResumeEnvironment, polyResumeCommand, resumeProblem } from "../src/herdr-resume.ts";
import { bootstrap, PROFILE } from "../src/profile.ts";
import { doctor } from "../src/doctor.ts";
import extension from "../src/extension.ts";

async function until(predicate: () => boolean): Promise<void> {
	const deadline = Date.now() + 3000;
	while (!predicate()) {
		assert.ok(Date.now() < deadline, "Expected fake Herdr request did not arrive");
		await delay(5);
	}
}

async function fixture(t: TestContext, reply = true) {
	const root = mkdtempSync(join(tmpdir(), "poly-herdr-"));
	const requests: any[] = [];
	const sockets = new Set<Socket>();
	const socketPath = join(root, "api.sock");
	const server = createServer((socket) => {
		sockets.add(socket);
		socket.on("error", () => {});
		let input = "";
		socket.on("data", (data) => {
			input += data.toString();
			if (!input.includes("\n")) return;
			const request = JSON.parse(input.trim());
			requests.push(request);
			if (reply) socket.end(JSON.stringify({ id: request.id, result: {} }) + "\n");
		});
		socket.on("close", () => sockets.delete(socket));
	});
	await new Promise<void>((resolve) => server.listen(socketPath, resolve));
	t.after(async () => {
		for (const socket of sockets) socket.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		rmSync(root, { recursive: true, force: true });
	});
	const saved = { ...process.env };
	const envKeys = [
		"HERDR_ENV",
		"HERDR_PANE_ID",
		"HERDR_SOCKET_PATH",
		"PI_POLY_LAUNCH",
		"PI_POLY_EXPLICIT_PROFILE",
		"PI_POLY_TRUST_NATIVE_RESOURCES",
		"PI_POLY_PROFILE",
		"PRIVATE_HERDR_FIXTURE",
	];
	t.after(() => {
		for (const key of envKeys)
			if (saved[key] === undefined) delete process.env[key];
			else process.env[key] = saved[key];
	});
	Object.assign(process.env, {
		HERDR_ENV: "1",
		HERDR_PANE_ID: "w1:p1",
		HERDR_SOCKET_PATH: socketPath,
		PRIVATE_HERDR_FIXTURE: "DO_NOT_SEND_ENVIRONMENT",
	});
	const handlers = new Map<string, any[]>();
	const commands = new Map<string, any>();
	const providers = new Map<string, any>();
	const bus = new EventEmitter();
	const pi: any = {
		on: (name: string, handler: any) =>
			handlers.set(name, [...(handlers.get(name) || []), handler]),
		events: {
			on: (name: string, handler: any) => {
				bus.on(name, handler);
				return () => bus.off(name, handler);
			},
			emit: (name: string, data: any) => bus.emit(name, data),
		},
		registerProvider: (id: any, config: any) =>
			providers.set(typeof id === "string" ? id : id.id, config || id),
		registerCommand: (id: string, config: any) => commands.set(id, config),
		appendEntry: (name: string, data: any) => context.sessionManager.appendCustomEntry(name, data),
	};
	const context: any = {
		mode: "tui",
		hasUI: true,
		cwd: root,
		isIdle: () => true,
		sessionManager: SessionManager.create(root, join(root, "sessions")),
		ui: {
			confirm: async () => true,
			notify: () => {},
			setStatus: () => {},
			select: async () => undefined,
		},
	};
	context.sessionManager.appendMessage({
		role: "user",
		content: "PRIVATE_PROMPT_NEVER_TRANSMIT",
		timestamp: 1,
	});
	const fire = async (name: string, event: any = {}) => {
		for (const handler of handlers.get(name) || []) await handler(event, context);
	};
	return {
		root,
		requests,
		pi,
		context,
		fire,
		commands,
		providers,
		bus,
		get stateRequests() {
			return requests.filter((r) => r.method !== "pane.report_metadata");
		},
	};
}

for (const condition of ["outside Herdr", "missing pane", "missing socket", "rpc mode"])
	test(`Herdr reporting sends nothing in ${condition}`, async (t) => {
		const f = await fixture(t);
		if (condition === "outside Herdr") delete process.env.HERDR_ENV;
		if (condition === "missing pane") delete process.env.HERDR_PANE_ID;
		if (condition === "missing socket") delete process.env.HERDR_SOCKET_PATH;
		if (condition === "rpc mode") f.context.mode = "rpc";
		registerHerdr(f.pi);
		await f.fire("session_start");
		await f.fire("agent_start");
		await f.fire("session_shutdown", { reason: "quit" });
		await delay(20);
		assert.deepEqual(f.requests, []);
	});

test("Herdr reports working then idle with increasing sequences and no private content", async (t) => {
	const f = await fixture(t);
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.stateRequests.length === 1);
	await f.fire("agent_start");
	await until(() => f.stateRequests.length === 2);
	await f.fire("agent_settled");
	await until(() => f.stateRequests.length === 3);
	assert.deepEqual(
		f.stateRequests.map((r) => r.params.state),
		["idle", "working", "idle"],
	);
	assert.ok(f.stateRequests.every((r) => r.params.source === "poly:pi" && r.params.agent === "pi"));
	assert.ok(
		f.stateRequests[0].params.seq < f.stateRequests[1].params.seq &&
			f.stateRequests[1].params.seq < f.stateRequests[2].params.seq,
	);
	assert.ok(
		f.stateRequests.every((r) => !r.params.resume_argv),
		"Plain Pi reports state only",
	);
	assert.doesNotMatch(
		JSON.stringify(f.requests),
		/DO_NOT_SEND_ENVIRONMENT|PRIVATE_PROMPT_NEVER_TRANSMIT|resume_argv/,
	);
});

for (const explicit of [false, true])
	test(`Herdr resume command preserves ${explicit ? "explicit profile and trust" : "default launch"}`, async (t) => {
		const f = await fixture(t);
		const args = explicit
			? ["launch", "--profile", join(f.root, "profile"), "--trust-native-resources"]
			: ["launch"];
		const profile = explicit ? join(f.root, "profile") : PROFILE;
		Object.assign(process.env, launchResumeEnvironment(args, profile));
		process.env.PI_POLY_LAUNCH = String(process.ppid);
		registerHerdr(f.pi);
		await f.fire("session_start");
		await until(() => f.stateRequests.length === 1);
		const expected = [
			"poly",
			"launch",
			"--project",
			f.root,
			"--session",
			f.context.sessionManager.getSessionFile(),
		];
		if (explicit) expected.push("--profile", join(f.root, "profile"), "--trust-native-resources");
		assert.deepEqual(f.stateRequests[0].params.resume_argv, expected);
		assert.equal(
			f.stateRequests[0].method,
			"pane.report_agent",
			"Ownership and resume are sent together",
		);
	});

test("Herdr resume omits one-off extension and skill flags", async (t) => {
	const f = await fixture(t);
	const profile = join(f.root, "profile");
	const args = [
		"launch",
		"--profile",
		profile,
		"--trust-native-resources",
		"-e",
		join(f.root, "first-extension.ts"),
		"--extension",
		join(f.root, "second-extension.ts"),
		"--skill",
		join(f.root, "skill"),
	];
	Object.assign(process.env, launchResumeEnvironment(args, profile));
	process.env.PI_POLY_LAUNCH = String(process.ppid);
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.stateRequests.length === 1);
	assert.deepEqual(f.stateRequests[0].params.resume_argv, [
		"poly",
		"launch",
		"--project",
		f.root,
		"--session",
		f.context.sessionManager.getSessionFile(),
		"--profile",
		profile,
		"--trust-native-resources",
	]);
});

test("Herdr reports state only for an invalid resume path and doctor names the rule", async (t) => {
	const f = await fixture(t);
	const project = join(f.root, "project's-source");
	mkdirSync(project);
	f.context.cwd = project;
	Object.assign(process.env, launchResumeEnvironment(["launch"], f.root));
	process.env.PI_POLY_LAUNCH = String(process.ppid);
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.stateRequests.length === 1);
	assert.equal(f.stateRequests[0].params.resume_argv, undefined);
	bootstrap(join(f.root, "profile"));
	const report = await doctor(join(f.root, "profile"), project);
	const warning = report.checks.find((c) => c.id === "herdr-resume")!;
	assert.equal(warning.status, "warning");
	assert.match(warning.summary, /apostrophes or control characters/);
	assert.ok(!warning.summary.includes(project));
});

test("Herdr changes session references without release and releases only on quit", async (t) => {
	const f = await fixture(t);
	Object.assign(process.env, launchResumeEnvironment(["launch"], f.root));
	process.env.PI_POLY_LAUNCH = String(process.ppid);
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.stateRequests.length === 1);
	await f.fire("session_shutdown", { reason: "fork" });
	const previous = f.context.sessionManager.getSessionFile();
	f.context.sessionManager = SessionManager.create(f.root, join(f.root, "new-sessions"));
	f.context.sessionManager.appendMessage({
		role: "user",
		content: "not transmitted",
		timestamp: 2,
	});
	await f.fire("session_start", { reason: "fork" });
	await until(() => f.stateRequests.length === 2);
	assert.notEqual(f.stateRequests[1].params.agent_session_path, previous);
	assert.equal(f.stateRequests[1].method, "pane.report_agent");
	await f.fire("session_shutdown", { reason: "quit" });
	await until(() => f.stateRequests.length === 3);
	assert.equal(f.stateRequests[2].method, "pane.release_agent");
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.stateRequests.length === 4);
	assert.ok(f.stateRequests[3].params.seq > f.stateRequests[2].params.seq);
});

for (const failure of ["missing", "unresponsive"])
	test(`Herdr ${failure} socket never stalls Pi event handlers`, async (t) => {
		const f = await fixture(t, false);
		if (failure === "missing") process.env.HERDR_SOCKET_PATH = join(f.root, "absent.sock");
		registerHerdr(f.pi);
		const started = performance.now();
		await f.fire("session_start");
		await f.fire("agent_start");
		await f.fire("agent_settled");
		await f.fire("session_shutdown", { reason: "quit" });
		assert.ok(
			performance.now() - started < 750,
			"Event handlers exceed their bounded socket deadline",
		);
	});

test("Herdr keeps only the latest pending state while a socket stalls", async (t) => {
	const f = await fixture(t, false);
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.stateRequests.length === 1);
	for (let i = 0; i < 20; i++) {
		await f.fire("agent_settled");
		await f.fire("agent_start");
	}
	await until(() => f.stateRequests.length === 2);
	assert.equal(f.stateRequests[1].params.state, "working");
	await delay(280);
	assert.equal(f.stateRequests.length, 2);
});

test("doctor detects the official Pi integration without executing it", async (t) => {
	const f = await fixture(t);
	const profile = join(f.root, "profile");
	bootstrap(profile);
	mkdirSync(join(profile, "extensions"));
	writeFileSync(
		join(profile, "extensions/herdr-agent-state.ts"),
		'// HERDR_INTEGRATION_ID=pi\nthrow new Error("Must not execute");',
	);
	const warning = (await doctor(profile, f.root)).checks.find((c) => c.id === "herdr-integration")!;
	assert.match(warning.action!, /PI_CODING_AGENT_DIR=.* herdr integration uninstall pi/);
	assert.equal(warning.status, "warning");
});

test("Herdr resume validation enforces command, character, argument and byte rules", () => {
	assert.match(resumeProblem(["/path/poly"])!, /plain command/);
	assert.match(resumeProblem(["-poly"])!, /plain command/);
	assert.match(resumeProblem(["poly", "bad\npath"])!, /control/);
	assert.match(resumeProblem(["poly", ...Array(64).fill("x")])!, /64 arguments/);
	assert.match(resumeProblem(["poly", "é".repeat(4096)])!, /8 KiB/);
	assert.equal(resumeProblem(["poly", "launch", "ordinary path"]), undefined);
	assert.equal(polyResumeCommand("/project", "/session", {}), undefined);
	assert.equal(
		polyResumeCommand("/project", "/session", { PI_POLY_LAUNCH: String(process.pid) }),
		undefined,
		"An inherited marker from a different parent cannot claim a managed launch",
	);
});

for (const providerId of ["antigravity-acp", "claude-acp"])
	test(`${providerId} permission wait emits balanced blocked events and reports denial`, async (t) => {
		const f = await fixture(t);
		const profile = join(f.root, "profile");
		bootstrap(profile);
		writeFileSync(
			join(profile, "poly.json"),
			JSON.stringify({ version: 1, claude: { enabled: true }, google: { enabled: true } }),
		);
		process.env.PI_POLY_PROFILE = profile;
		const modelId = providerId === "claude-acp" ? "claude-fixture" : "gemini-fixture";
		f.context.model = { provider: providerId, id: modelId };
		let decision: any;
		const factory = async (handlers: any) => ({
			request: async (method: string) => {
				if (method === "session/new")
					return {
						sessionId: "fixture",
						modes: {
							currentModeId: "default",
							availableModes: [{ id: "default", name: "Default" }],
						},
						configOptions: [
							{
								id: "model",
								name: "Model",
								category: "model",
								type: "select",
								currentValue: modelId,
								options: [{ value: modelId, name: "Fixture" }],
							},
						],
					};
				if (method === "session/prompt")
					decision = await handlers.permission({
						sessionId: "fixture",
						toolCall: {
							toolCallId: "test",
							title: "Read fixture",
							kind: "read",
							rawInput: { path: "source.ts" },
						},
						options: [{ kind: "allow_once", optionId: "once", name: "Allow once" }],
					});
				return { stopReason: "end_turn" };
			},
			notify: async () => {},
			close: () => {},
		});
		await extension(f.pi, factory, factory);
		await f.fire("session_start");
		const command = providerId === "claude-acp" ? "poly-claude-discover" : "poly-google-discover";
		await f.commands.get(command).handler("", f.context);
		let finish!: (value: undefined) => void;
		f.context.ui.select = () =>
			new Promise<undefined>((resolve) => {
				finish = resolve;
			});
		const events: any[] = [];
		f.bus.on("herdr:blocked", (event) => events.push(event));
		await f.fire("agent_start");
		await f.fire("input", { source: "interactive", text: "PRIVATE_PROMPT_NEVER_TRANSMIT" });
		const provider = f.providers.get(providerId);
		const turn = provider
			.streamSimple(
				{ ...provider.models[0], provider: providerId, api: providerId },
				normalizeContext({ messages: [] }),
			)
			.result();
		await until(() => f.stateRequests.some((r) => r.params.state === "blocked"));
		finish(undefined);
		await turn;
		assert.deepEqual(decision, { outcome: { outcome: "cancelled" } });
		assert.deepEqual(
			events.map((e) => e.active),
			[true, false],
		);
		assert.doesNotMatch(
			JSON.stringify(f.requests),
			/DO_NOT_SEND_ENVIRONMENT|PRIVATE_PROMPT_NEVER_TRANSMIT|source.ts/,
		);
		await f.fire("agent_settled");
		await f.fire("session_shutdown", { reason: "quit" });
	});

test("Herdr restoration starts no runtime and explicit ACP discovery needs no startup confirmation", async (t) => {
	const f = await fixture(t);
	const profile = join(f.root, "profile");
	bootstrap(profile);
	writeFileSync(
		join(profile, "poly.json"),
		JSON.stringify({ version: 1, claude: { enabled: true }, google: { enabled: true } }),
	);
	process.env.PI_POLY_PROFILE = profile;
	f.context.sessionManager.appendCustomEntry("poly-acp-binding", {
		sessionId: "old-google",
		cwd: f.root,
	});
	f.context.sessionManager.appendCustomEntry("poly-claude-acp-binding", {
		sessionId: "old-claude",
		cwd: f.root,
	});
	let starts = 0;
	const factory = async () => {
		starts++;
		throw new Error("Runtime initialization not authorized");
	};
	await extension(f.pi, factory, factory);
	await f.fire("session_start", { reason: "resume" });
	await until(() => f.stateRequests.length === 1);
	assert.equal(starts, 0);
	const confirmations: string[] = [];
	f.context.ui.confirm = async (title: string) => {
		confirmations.push(title);
		return false;
	};
	await f.commands.get("poly-google-discover").handler("", f.context);
	assert.equal(starts, 1);
	assert.deepEqual(confirmations, []);
	await f.commands.get("poly-claude-discover").handler("", f.context);
	assert.equal(starts, 2);
	assert.deepEqual(confirmations, []);
});

test("Herdr reports the detected pi name for resume reconciliation", async (t) => {
	const f = await fixture(t);
	registerHerdr(f.pi);
	await f.fire("session_start");
	await until(() => f.requests.length > 0);
	assert.equal(f.requests[0].method, "pane.report_agent");
	assert.equal(f.requests[0].params.agent, "pi");
	await until(() => f.requests.some((r) => r.method === "pane.report_metadata"));
	const metadata = f.requests.find((r) => r.method === "pane.report_metadata").params;
	assert.deepEqual(metadata, {
		pane_id: "w1:p1",
		source: "poly:display",
		agent: "pi",
		applies_to_source: "poly:pi",
		display_agent: "poly",
		seq: metadata.seq,
	});
	assert.ok(metadata.seq > f.requests[0].params.seq);
});

test("native tool approval reports blocked to Herdr and clears it on dialog failure", async (t) => {
	const f = await fixture(t);
	const profile = join(f.root, "profile");
	bootstrap(profile);
	process.env.PI_POLY_PROFILE = profile;
	await extension(f.pi);
	const events: unknown[] = [];
	f.bus.on("herdr:blocked", (event) => events.push(event));
	f.context.ui.confirm = async () => {
		throw new Error("closed");
	};
	await f.fire("tool_call", { toolName: "read" });
	assert.deepEqual(events, [{ active: true, label: "Pi permission" }, { active: false }]);
});
