import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSpecialist, specialistCatalog, resolveSpecialist } from "../src/specialists.ts";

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

function fixture() {
	const profile = mkdtempSync(join(tmpdir(), "poly-library-"));
	const dir = join(profile, "agents");
	mkdirSync(dir);
	const save = (file: string, text: string) => writeFileSync(join(dir, file), text);
	return { profile, dir, save };
}

test("catalog isolates the active profile, diagnoses duplicates and never follows links", () => {
	const f = fixture();
	assert.deepEqual(specialistCatalog(f.profile), { agents: [], errors: [] });
	f.save("a.md", role());
	f.save("duplicate.md", role());
	f.save("b.md", role("", "architect"));
	f.save("bad.md", role() + "password=hidden");
	f.save("thing.chain.md", "workflow");
	f.save("x.txt", "ignored");
	symlinkSync(join(f.dir, "b.md"), join(f.dir, "link.md"));
	const view = specialistCatalog(f.profile);
	assert.deepEqual(
		view.agents.map((a) => a.name),
		["architect"],
	);
	assert.equal(view.errors.length, 4);
	assert.doesNotMatch(JSON.stringify(view), /password|hidden/);
	assert.throws(() => resolveSpecialist(f.profile, "auditor"), /not found|ambiguous/);
	assert.equal(resolveSpecialist(f.profile, "architect").file, "b.md");
	const other = mkdtempSync(join(tmpdir(), "poly-other-"));
	assert.equal(specialistCatalog(other).agents.length, 0);
	symlinkSync(f.dir, join(other, "agents"));
	assert.throws(() => specialistCatalog(other), /Specialist/);
});

test("profile model defaults stay local and cannot silently change tool policy", () => {
	const f = fixture();
	f.save("local.md", role("model: kimi-coding/file"));
	const set = (entry: unknown) =>
		writeFileSync(
			join(f.profile, "settings.json"),
			JSON.stringify({ subagents: { agentOverrides: { auditor: entry } } }),
		);
	set({ model: "openai-codex/override" });
	assert.equal(resolveSpecialist(f.profile, "auditor").model, "openai-codex/override");
	set({ tools: ["read"] });
	assert.deepEqual(resolveSpecialist(f.profile, "auditor").packageFields, ["agentOverrides"]);
	set({ model: 42 });
	assert.equal(specialistCatalog(f.profile).errors.length, 1);
});

test("specialist CLI lists safe metadata, shows explicit instructions and fails validation offline", async (t) => {
	const { main } = await import("../scripts/cli.ts");
	const f = fixture();
	f.save("a.md", role());
	const lines: string[] = [];
	t.mock.method(console, "log", (line: string) => lines.push(line));
	const run = (...args: string[]) => main(["specialists", "--profile", f.profile, ...args]);
	await run("list", "--json");
	assert.equal(JSON.parse(lines[0]).agents[0].name, "auditor");
	assert.doesNotMatch(lines[0], /Report the evidence/);
	await run("show", "auditor");
	assert.match(lines.at(-1)!, /Report the evidence/);
	await run("validate");
	f.save("bad.md", "secret content");
	await assert.rejects(run("validate"), /bad.md/);
	await assert.rejects(run("show", "../outside"), /not found/);
	await assert.rejects(run("list", "--other"), /Usage/);
});

test("the example collection works as an independent profile without a package or provider", () => {
	const catalog = specialistCatalog("examples/specialists");
	assert.deepEqual(catalog.errors, []);
	assert.deepEqual(
		catalog.agents.map((agent) => agent.name),
		["change-auditor", "source-mapper"],
	);
	assert.equal(catalog.agents[0].tools, undefined);
	assert.deepEqual(catalog.agents[1].tools, ["read", "grep", "find", "ls"]);
	for (const agent of catalog.agents) {
		assert.equal(agent.model, undefined);
		assert.deepEqual(agent.packageFields, []);
	}
});
