import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { registerDelegateResult } from "../src/herdr-resume.ts";

function completionFixture(t: TestContext, tracked = false) {
	const root = mkdtempSync(join(tmpdir(), "poly-completion-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const id = tracked ? randomUUID() : "fixture";
	const dir = join(root, "delegates", id);
	mkdirSync(dir, { recursive: true });
	const result = join(dir, "result.txt");
	const outcome = join(dir, "outcome.json");
	const previous = {
		launch: process.env.PI_POLY_LAUNCH,
		result: process.env.PI_POLY_DELEGATE_RESULT,
	};
	process.env.PI_POLY_LAUNCH = String(process.ppid);
	process.env.PI_POLY_DELEGATE_RESULT = result;
	t.after(() => {
		for (const [key, value] of [
			["PI_POLY_LAUNCH", previous.launch],
			["PI_POLY_DELEGATE_RESULT", previous.result],
		]) {
			if (value === undefined) delete process.env[key!];
			else process.env[key!] = value;
		}
	});
	const handlers = new Map<string, any>();
	registerDelegateResult(
		{ on: (event: string, callback: any) => handlers.set(event, callback) } as any,
		root,
	);
	const branch: any[] = [];
	const context = {
		model: { provider: "openai-codex", id: "fixture" },
		sessionManager: { getSessionFile: () => "/pi.jsonl", getBranch: () => branch },
		ui: { notify: () => {} },
	};
	const assistant = (text: string, stopReason: string) =>
		branch.push({
			type: "message",
			message: { role: "assistant", stopReason, content: [{ type: "text", text }] },
		});
	const user = (text: string) =>
		branch.push({ type: "message", message: { role: "user", content: text } });
	return {
		bind: (overrides: object = {}) =>
			writeFileSync(
				join(dir, "record.json"),
				JSON.stringify({
					id,
					model: "openai-codex/fixture",
					pane: "w1:p1",
					resultPath: result,
					submission: "submitted",
					piSession: "/pi.jsonl",
					taskDigest: createHash("sha256")
						.update(id + "\nTask")
						.digest("hex"),
					...overrides,
				}),
			),
		branch,
		result,
		outcome,
		assistant,
		user,
		start: () => handlers.get("agent_start")?.({}, context),
		incoming: (text: string) =>
			handlers.get("message_start")?.(
				{ message: { role: "user", content: [{ type: "text", text }] } },
				context,
			),
		settle: (aborted = false) => handlers.get("agent_settled")({ aborted }, context),
		readOutcome: () => JSON.parse(readFileSync(outcome, "utf8")),
	};
}

const OUTCOMES: Record<string, { status: string; reason: string }> = {
	error: { status: "failed", reason: "error" },
	aborted: { status: "canceled", reason: "aborted" },
	length: { status: "incomplete", reason: "length" },
	toolUse: { status: "incomplete", reason: "toolUse" },
	"pending-user": { status: "incomplete", reason: "no-answer" },
	empty: { status: "incomplete", reason: "empty" },
};

for (const reason of [...Object.keys(OUTCOMES), "stop"]) {
	test(`delegate completion ${reason} publishes only a successful final answer`, async (t) => {
		const f = completionFixture(t);
		f.assistant("Old answer", "stop");
		f.user("New task");
		if (reason !== "pending-user")
			f.assistant(reason === "empty" ? "" : "Current answer", reason === "empty" ? "stop" : reason);
		await f.settle();
		assert.equal(existsSync(f.result), reason === "stop");
		if (reason === "stop") {
			assert.equal(readFileSync(f.result, "utf8"), "Current answer");
			assert.ok(!existsSync(f.outcome));
		} else assert.deepEqual(f.readOutcome(), OUTCOMES[reason]);
	});
}

test("delegate completion records an aborted run without an answer as canceled", async (t) => {
	const f = completionFixture(t);
	f.user("Task");
	// Pi's abort() also cancels a pending retry, which leaves the failed attempt last.
	f.assistant("", "error");
	await f.settle(true);
	assert.deepEqual(f.readOutcome(), OUTCOMES.aborted);
	f.assistant("Answer", "stop");
	await f.settle(true);
	assert.equal(readFileSync(f.result, "utf8"), "Answer", "an answer is kept even when aborted");
});

/** The entries Pi 1.7.0 writes before it waits to retry: the failed attempt, then its omission. */
function retryBackoffBranch(omitted: boolean) {
	const session = SessionManager.inMemory("/tmp");
	session.appendMessage({ role: "user", content: "Task", timestamp: 0 } as any);
	const failed = session.appendMessage({
		role: "assistant",
		stopReason: "error",
		content: [{ type: "text", text: "" }],
	} as any);
	if (omitted) session.appendContextEdit(failed, null);
	return session.getBranch();
}

test("delegate completion records Escape during retry backoff as canceled", async (t) => {
	// Escape calls abortRetry(), which settles with aborted: false.
	for (const [omitted, expected] of [
		[true, OUTCOMES.aborted],
		[false, OUTCOMES.error],
	] as const) {
		const f = completionFixture(t);
		f.branch.push(...retryBackoffBranch(omitted));
		await f.settle(false);
		assert.deepEqual(f.readOutcome(), expected);
	}
});

test("delegate completion keeps the first successful answer for the submitted task", async (t) => {
	const f = completionFixture(t);
	f.user("Task");
	f.assistant("Task answer", "stop");
	await f.settle();
	f.user("A later question typed in the child pane");
	f.assistant("Later answer", "stop");
	await f.start();
	await f.settle();
	assert.equal(readFileSync(f.result, "utf8"), "Task answer");
	f.assistant("A later failure", "error");
	await f.settle();
	assert.ok(!existsSync(f.outcome), "a later turn cannot mark an answered task as failed");
});

test("delegate completion clears a failure when a retry starts and answers", async (t) => {
	const f = completionFixture(t);
	f.user("Task");
	f.assistant("", "error");
	await f.settle();
	assert.equal(f.readOutcome().status, "failed");
	await f.start();
	assert.ok(!existsSync(f.outcome), "a running retry is not reported as failed");
	f.user("Retry the task");
	f.assistant("Retried answer", "stop");
	await f.settle();
	assert.equal(readFileSync(f.result, "utf8"), "Retried answer");
	assert.ok(!existsSync(f.outcome));
});

test("delegate completion ignores a settle before the task arrives", async (t) => {
	const f = completionFixture(t);
	await f.settle();
	assert.ok(!existsSync(f.result));
	assert.ok(!existsSync(f.outcome));
});

test("delegate completion success removes an earlier unreadable outcome file", async (t) => {
	const f = completionFixture(t);
	writeFileSync(f.outcome, "not json");
	f.user("Task");
	f.assistant("Answer", "stop");
	await f.settle();
	assert.equal(readFileSync(f.result, "utf8"), "Answer");
	assert.ok(!existsSync(f.outcome), "a success removes any earlier outcome file");
});

test("ACP tool progress never supplies a delegate answer", async (t) => {
	const f = completionFixture(t);
	const { acpStream } = await import("../src/providers/stream.ts");
	const session = {
		prompt: async (_model: string, text: string, _signal: unknown, send: any) => {
			send({ update: { sessionUpdate: "tool_call", title: "Read fixture" } });
			send({ update: { sessionUpdate: "tool_call_update", status: "completed" } });
			if (text === "retry")
				send({
					update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done" } },
				});
			return "end_turn";
		},
	};
	for (const text of ["initial", "retry"]) {
		f.user(text);
		const message = await acpStream(
			session as any,
			{ provider: "claude-acp", id: "mock" } as any,
			{ messages: [] } as any,
			undefined,
			text,
		).result();
		f.branch.push({ type: "message", message });
		await f.settle();
		if (text === "initial") assert.equal(existsSync(f.result), false);
	}
	assert.equal(readFileSync(f.result, "utf8"), "Done");
});

test("a tracked retry clears the stale outcome only when Pi starts the matching user message", async (t) => {
	const f = completionFixture(t, true);
	f.bind();
	f.user("Task");
	f.assistant("", "error");
	await f.settle();
	// Pi emits agent_start before persisting the new prompt, so the branch still ends in failure.
	await f.start();
	await f.incoming("Unrelated");
	assert.deepEqual(f.readOutcome(), OUTCOMES.error);
	for (const overrides of [
		{ piSession: "/other.jsonl" },
		{ model: "openai-codex/other" },
		{ submission: "not-sent" },
	]) {
		f.bind(overrides);
		await f.incoming("Task");
		assert.deepEqual(f.readOutcome(), OUTCOMES.error);
	}
	f.bind();
	await f.incoming("Task");
	assert.equal(existsSync(f.outcome), false);
	f.user("Task");
	f.assistant("Retried answer", "stop");
	await f.settle();
	assert.equal(readFileSync(f.result, "utf8"), "Retried answer");
});

test("only the submitted task in its original Pi session can settle a tracked delegate", async (t) => {
	const f = completionFixture(t, true);
	f.user("Task");
	f.assistant("Answer", "stop");
	for (const overrides of [
		{ submission: "not-sent" },
		{ piSession: "/other.jsonl" },
		{ model: "openai-codex/other" },
	]) {
		f.bind(overrides);
		await f.settle();
		assert.ok(!existsSync(f.result));
	}
	f.bind();
	f.user("Task");
	f.assistant("", "error");
	await f.settle();
	await f.start();
	f.user("Something unrelated");
	f.assistant("Other answer", "stop");
	await f.settle();
	assert.ok(!existsSync(f.result));
	assert.deepEqual(f.readOutcome(), OUTCOMES.error);
	f.user("Task");
	f.assistant("Right answer", "stop");
	await f.settle();
	assert.equal(readFileSync(f.result, "utf8"), "Right answer");
});
