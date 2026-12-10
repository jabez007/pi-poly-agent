import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { AcpFactory, AcpHandlers, AcpPort } from "../src/providers/acp.ts";
import { bootstrap } from "../src/profile.ts";
import { defaultPolicy, validatePolicy } from "../src/policy.ts";
import {
	executeOneShot,
	executionModel,
	ExecutionError,
	readExecutionTask,
	READ_ONLY_CODEX_RUNTIME,
} from "../src/one-shot.ts";
import { CODEX_ACP_RUNTIME } from "../src/providers/codex-acp.ts";
import { cliErrorMessage } from "../scripts/cli.ts";

function fixture(
	t: TestContext,
	behavior: "success" | "permission" | "error" | "cancel" | "mode-fallback" = "success",
) {
	const root = mkdtempSync(join(tmpdir(), "poly-one-shot-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	bootstrap(root);
	const policy = defaultPolicy();
	policy.codex.enabled = true;
	policy.execution = { codexReadOnly: true };
	const save = () => writeFileSync(join(root, "poly.json"), JSON.stringify(policy));
	save();
	const controller = new AbortController();
	const input = {
		profile: root,
		project: root,
		model: "codex-acp/fixture",
		task: "Read this task unchanged. 雪",
		signal: controller.signal,
	};
	let handlers: AcpHandlers;
	let started = 0;
	let closed = 0;
	const calls: { method: string; params: any }[] = [];
	const port: AcpPort = {
		request: async (method, params, options) => {
			calls.push({ method, params });
			if (method === "session/new")
				return {
					sessionId: "one-shot",
					modes: {
						currentModeId: "workspace-write",
						availableModes: [{ id: "read-only", name: "Read only" }],
					},
					configOptions: [
						{
							id: "model",
							name: "Model",
							category: "model",
							type: "select",
							currentValue: "fixture",
							options: [{ value: "fixture", name: "Fixture" }],
						},
					],
				};
			if (method === "session/set_mode" && behavior === "mode-fallback")
				handlers.update({
					sessionId: "one-shot",
					update: { sessionUpdate: "current_mode_update", currentModeId: "workspace-write" },
				});
			if (method !== "session/prompt") return {};
			if (behavior === "error") throw new Error("private runtime diagnostic");
			if (behavior === "permission") {
				const decision = await handlers.permission({
					sessionId: "one-shot",
					toolCall: { toolCallId: "edit", title: "Edit file", kind: "edit" },
					options: [{ optionId: "allow", kind: "allow_once", name: "Allow" }],
				});
				assert.deepEqual(decision, { outcome: { outcome: "cancelled" } });
			}
			if (behavior === "cancel")
				return new Promise((_resolve, reject) => {
					options!.signal!.addEventListener("abort", () => reject(new Error("cancelled")), {
						once: true,
					});
					controller.abort();
				});
			handlers.update({
				sessionId: "one-shot",
				update: {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: "Evidence from fixture" },
				},
			});
			return { stopReason: "end_turn" };
		},
		notify: async (method, params) => {
			calls.push({ method, params });
		},
		close: () => {
			closed++;
		},
	};
	const factory: AcpFactory = async (h) => {
		started++;
		handlers = h;
		return port;
	};
	return {
		input,
		factory,
		policy,
		save,
		calls,
		get started() {
			return started;
		},
		get closed() {
			return closed;
		},
	};
}

test("read-only one-shot uses fresh ACP, exact input, discovered model, and closes on success", async (t) => {
	const f = fixture(t);
	assert.equal(await executeOneShot(f.input, f.factory), "Evidence from fixture");
	assert.equal(f.started, 1);
	assert.ok(f.closed > 0);
	assert.deepEqual(f.calls[0], {
		method: "session/new",
		params: { cwd: f.input.project, mcpServers: [] },
	});
	assert.equal(f.calls.find((c) => c.method === "session/set_mode")!.params.modeId, "read-only");
	assert.deepEqual(f.calls.find((c) => c.method === "session/prompt")!.params.prompt, [
		{ type: "text", text: f.input.task },
	]);
	assert.ok(!f.calls.some((c) => c.method === "session/load"));
});

for (const behavior of ["permission", "error", "cancel"] as const) {
	test(`one-shot ${behavior} never reports successful output and closes the connection`, async (t) => {
		const f = fixture(t, behavior);
		await assert.rejects(executeOneShot(f.input, f.factory), /no successful result|no fallback/);
		assert.ok(f.closed > 0);
		if (behavior === "cancel") assert.ok(f.calls.some((c) => c.method === "session/cancel"));
	});
}

test("activation, permission opt-in, model support, and billing refusal precede runtime creation", async (t) => {
	const f = fixture(t);
	f.policy.execution = { codexReadOnly: false };
	f.save();
	await assert.rejects(executeOneShot(f.input, f.factory), /execution.codexReadOnly/);
	f.policy.execution = { codexReadOnly: true };
	f.policy.codex.enabled = false;
	f.save();
	await assert.rejects(executeOneShot(f.input, f.factory), (error: unknown) => {
		assert.match(cliErrorMessage(error), /Codex ACP is off; enable codex in poly.json/);
		return true;
	});
	f.policy.codex.enabled = true;
	f.save();
	await assert.rejects(
		executeOneShot({ ...f.input, model: "claude-acp/fixture" }, f.factory),
		/only codex-acp/,
	);
	process.env.OPENAI_API_KEY = "fixture-private";
	t.after(() => delete process.env.OPENAI_API_KEY);
	await assert.rejects(executeOneShot(f.input, f.factory), /environment override refused/);
	assert.equal(f.started, 0);
});

test("old profiles default execution off and invalid or broader execution configuration is rejected", () => {
	assert.deepEqual(validatePolicy({ version: 1 }).execution, { codexReadOnly: false });
	for (const value of [null, [], true, { codexReadOnly: "true" }, { workspaceWrite: true }])
		assert.throws(() => validatePolicy({ ...defaultPolicy(), execution: value }));
	assert.equal(executionModel(["--model", "codex-acp/discovered"]), "codex-acp/discovered");
	assert.throws(() => executionModel(["--model", "codex-acp/x", "--dangerously-skip-permissions"]));
});

test("one-shot adapter startup cannot inherit a workspace-write delegate mode", async (t) => {
	t.mock.method(CODEX_ACP_RUNTIME, "command", () => ({
		executable: process.execPath,
		args: [],
		env: { INITIAL_AGENT_MODE: "workspace-write" },
	}));
	const command = await READ_ONLY_CODEX_RUNTIME.command({ enabled: true }, "/tmp");
	assert.equal(command.env!.INITIAL_AGENT_MODE, "read-only");
	assert.equal(READ_ONLY_CODEX_RUNTIME.initialMode, "read-only");
});

test("loading the execution command does not evaluate interactive delegate state", async (t) => {
	t.mock.getter(CODEX_ACP_RUNTIME, "initialMode", () => {
		throw new Error("interactive state read");
	});
	await assert.doesNotReject(
		import(new URL("../src/one-shot.ts?metadata-safe", import.meta.url).href),
	);
});

test("unavailable models and aborted tasks fail without output and release their connection", async (t) => {
	const f = fixture(t);
	await assert.rejects(
		executeOneShot({ ...f.input, model: "codex-acp/unavailable" }, f.factory),
		/no fallback/,
	);
	assert.ok(f.closed > 0);
	const controller = new AbortController();
	controller.abort();
	const fresh = fixture(t);
	await assert.rejects(
		executeOneShot({ ...fresh.input, signal: controller.signal }, fresh.factory),
		/cancelled/,
	);
	assert.equal(fresh.started, 0);
});

test("a runtime reporting a wider startup mode is refused before prompting", async (t) => {
	const f = fixture(t, "mode-fallback");
	await assert.rejects(executeOneShot(f.input, f.factory), /Read-only mode/);
	assert.ok(!f.calls.some((call) => call.method === "session/prompt"));
	assert.ok(f.closed > 0);
});

test("an aborted task stream reports execution cancellation through the CLI", async () => {
	const controller = new AbortController();
	const stream = new Readable({ read() {} });
	const result = readExecutionTask(stream, controller.signal);
	controller.abort();
	await assert.rejects(result, (error: unknown) => {
		assert.ok(error instanceof ExecutionError);
		assert.equal(error.message, "Execution cancelled or timed out; no successful result.");
		assert.equal(cliErrorMessage(error), error.message);
		return true;
	});
});

test("task streams preserve UTF-8 text across chunk boundaries", async () => {
	const text = Buffer.from("task 雪\n");
	const stream = Readable.from([text.subarray(0, 6), text.subarray(6)]);
	assert.equal(await readExecutionTask(stream, new AbortController().signal), "task 雪\n");
});

test("task streams over 65536 bytes retain the size refusal", async () => {
	const stream = Readable.from(["雪".repeat(21846)]);
	await assert.rejects(readExecutionTask(stream, new AbortController().signal), {
		message: "Task exceeds 65536 bytes.",
	});
});

test("task streams retain unrelated read errors", async () => {
	const failure = new Error("fixture read failure");
	const stream = new Readable({
		read() {
			this.destroy(failure);
		},
	});
	await assert.rejects(
		readExecutionTask(stream, new AbortController().signal),
		(error: unknown) => error === failure,
	);
});

test("read-only Codex runtime copies every field without reading the interactive getter", (t) => {
	let reads = 0;
	t.mock.getter(CODEX_ACP_RUNTIME, "initialMode", () => {
		reads++;
		throw new Error("interactive state read");
	});
	assert.deepEqual(
		Object.keys(READ_ONLY_CODEX_RUNTIME).sort(),
		Object.keys(CODEX_ACP_RUNTIME).sort(),
	);
	assert.equal(reads, 0, "Object.keys must not evaluate the interactive mode getter");
});
