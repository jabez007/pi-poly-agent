import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { registerDelegateResult } from "../src/herdr-resume.ts";

function completionFixture(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "poly-completion-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const dir = join(root, "delegates", "fixture");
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
	const context = { sessionManager: { getBranch: () => branch }, ui: { notify: () => {} } };
	const assistant = (text: string, stopReason: string) =>
		branch.push({
			type: "message",
			message: { role: "assistant", stopReason, content: [{ type: "text", text }] },
		});
	const user = (text: string) =>
		branch.push({ type: "message", message: { role: "user", content: text } });
	return {
		result,
		outcome,
		assistant,
		user,
		start: () => handlers.get("agent_start")?.({}, context),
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

test("delegate completion records a cancel during retry backoff as canceled", async (t) => {
	const f = completionFixture(t);
	f.user("Task");
	// Pi keeps the failed attempt in the branch when Escape cancels the retry that would replace it.
	f.assistant("", "error");
	await f.settle(true);
	assert.deepEqual(f.readOutcome(), OUTCOMES.aborted);
	f.assistant("Answer", "stop");
	await f.settle(true);
	assert.equal(readFileSync(f.result, "utf8"), "Answer", "an answer is kept even when aborted");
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
