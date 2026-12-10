import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { registerDelegateResult } from "../src/herdr-resume.ts";

for (const reason of ["error", "aborted", "length", "toolUse", "pending-user", "empty", "stop"]) {
	test(`delegate completion ${reason} publishes only a successful final answer`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-completion-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		const dir = join(root, "delegates", "fixture");
		mkdirSync(dir, { recursive: true });
		const result = join(dir, "result.txt");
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
		let settled: any;
		registerDelegateResult(
			{
				on: (_event: string, callback: any) => {
					settled = callback;
				},
			} as any,
			root,
		);
		const assistant = (text: string, stopReason: string) => ({
			type: "message",
			message: { role: "assistant", stopReason, content: [{ type: "text", text }] },
		});
		const branch: any[] = [
			assistant("Old answer", "stop"),
			{ type: "message", message: { role: "user", content: "New task" } },
		];
		if (reason !== "pending-user")
			branch.push(
				assistant(reason === "empty" ? "" : "Current answer", reason === "empty" ? "stop" : reason),
			);
		await settled({}, { sessionManager: { getBranch: () => branch }, ui: { notify: () => {} } });
		assert.equal(existsSync(result), reason === "stop");
		if (reason === "stop") assert.equal(readFileSync(result, "utf8"), "Current answer");
	});
}
