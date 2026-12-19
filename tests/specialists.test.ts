import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSpecialist } from "../src/specialists.ts";

const role = (extra = "", name = "auditor") => `---
name: ${name}
description: Inspect a change
${extra}
---
Report the evidence.
`;

test("specialists use Pi agent Markdown and keep package-only requirements visible", () => {
	const specialist = parseSpecialist(role("tools: read, grep\nmodel: kimi-coding/fixture"));
	assert.deepEqual(specialist.tools, ["read", "grep"]);
	assert.equal(specialist.model, "kimi-coding/fixture");
	assert.equal(specialist.instructions, "Report the evidence.");
	const native = parseSpecialist(
		readFileSync("examples/orchestration/agents/poly-reviewer.md", "utf8"),
	);
	assert.deepEqual(native.packageFields, ["extensions", "inheritSkills", "systemPromptMode"]);
	const runner = parseSpecialist(role("runner:\n  command: ignored"));
	assert.deepEqual(runner.packageFields, ["runner"]);
	assert.doesNotMatch(JSON.stringify(runner), /ignored/);
});

test("invalid specialist definitions fail without echoing private content", () => {
	for (const input of [
		"no header",
		role("", "../unsafe"),
		role("name: duplicate"),
		role("tools: read, read"),
		role("tools: []"),
		role("model: --bad"),
		role("description: []"),
		role("unknown: yes"),
		role().replace("Report the evidence.", " "),
		role() + "\x1b[31m",
		role() + "password=private",
		role() + "x".repeat(65536),
		role("tools: [invalid"),
	])
		assert.throws(
			() => parseSpecialist(input),
			(error: Error) => /Specialist/.test(error.message) && !/private/.test(error.message),
		);
});
