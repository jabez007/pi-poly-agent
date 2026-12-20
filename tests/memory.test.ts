import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { validatePolicy, defaultPolicy } from "../src/policy.ts";
import { existsSync, rmSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	assertNoSecrets,
	checkpointDigest,
	discoverMemPalace,
	ProjectMemory,
	projectIdentity,
	validateHandoff,
	type Handoff,
	type MemoryTransport,
} from "../src/memory.ts";

export function fixtureHandoff(): Handoff {
	return {
		version: 1,
		objective: "Implement fixture",
		completed: ["Configured Pi"],
		decisions: ["Reuse sessions"],
		questions: [],
		files: ["src/memory.ts"],
		facts: [{ text: "Pi owns history", source: "src/extension.ts", verified: true }],
		hypotheses: ["Retrieval relevance may improve"],
		provenance: {
			session: "fixture-session",
			project: "pi_fixture",
			revision: "a".repeat(40),
			provider: "openai-codex",
			createdAt: "2026-11-21T00:00:00Z",
		},
	};
}

test("checkpoint uses MemPalace checkpoint and preserves source and certainty", async () => {
	const calls: { name: string; args: any }[] = [];
	const transport: MemoryTransport = {
		call: async (name, args) => {
			calls.push({ name, args });
			return { added: ["fixture"], errors: [] };
		},
		close: async () => {},
	};
	const memory = new ProjectMemory(transport, "pi_project");
	const h = fixtureHandoff();
	await memory.save(h);
	assert.equal(calls[0].name, "mempalace_checkpoint");
	assert.equal(calls[0].args.items[0].wing, "pi_project");
	assert.deepEqual(JSON.parse(calls[0].args.items.at(-1).content), h);
	assert.equal(
		checkpointDigest(h),
		checkpointDigest({ ...h, provenance: { ...h.provenance, createdAt: "later" } }),
	);
});

test("retrieval is project isolated, and sharing is explicit", async () => {
	const wings: unknown[] = [];
	const memory = new ProjectMemory(
		{
			call: async (_name, args) => {
				wings.push(args.wing);
				return { drawers: [] };
			},
			close: async () => {},
		},
		"pi_project",
		["pi_shared"],
	);
	assert.match(await memory.recall("decisions"), /untrusted historical evidence/);
	assert.deepEqual(wings, ["pi_project", "pi_shared"]);
	const root = mkdtempSync(join(tmpdir(), "poly-memory-"));
	assert.notEqual(projectIdentity(root).wing, projectIdentity(tmpdir()).wing);
});

test("memory rejects secrets, missing sources, oversize input, and MCP partial failures", async () => {
	const memory = new ProjectMemory(
		{
			call: async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({ errors: [{ error: "fixture secret withheld" }] }),
					},
				],
			}),
			close: async () => {},
		},
		"pi_fixture",
	);
	await assert.rejects(memory.save(fixtureHandoff()), /MemPalace operation failed/);
	for (const content of [
		"Bearer fixture-secret",
		"refresh_token = fixture-secret",
		"sk-ant-fixture",
		"-----BEGIN RSA PRIVATE KEY-----",
		'api_key="fixture-sensitive-content"',
	])
		assert.throws(() => assertNoSecrets(content), /Sensitive/);
	assert.throws(
		() => validateHandoff({ ...fixtureHandoff(), facts: [{ text: "Guess", verified: true }] }),
		/sources/,
	);
	assert.throws(
		() => validateHandoff({ ...fixtureHandoff(), objective: "x".repeat(25000) }),
		/24 KB/,
	);
});

test("existing MemPalace discovery is read only and never initializes a palace", () => {
	const home = mkdtempSync(join(tmpdir(), "poly-mempalace-"));
	const env = { HOME: home, PATH: join(home, "bin") };
	assert.equal(discoverMemPalace(env), undefined);
	mkdirSync(join(home, "bin"));
	writeFileSync(join(home, "bin/mempalace-mcp"), "fixture executable");
	mkdirSync(join(home, ".config/mempalace/palace"), { recursive: true });
	assert.equal(discoverMemPalace(env)?.palace, join(home, ".config/mempalace/palace"));
});

function createWorktrees(main: string, linked: string, storage?: string) {
	mkdirSync(main);
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
			cwd: main,
			env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" },
			stdio: "pipe",
		});
	git("init", "-q", ...(storage ? ["--separate-git-dir", storage] : []));
	git(
		"-c",
		"user.name=Test",
		"-c",
		"user.email=test@example.org",
		"commit",
		"--allow-empty",
		"--no-gpg-sign",
		"-m",
		"initial",
	);
	git("worktree", "add", "--detach", linked);
}

test("the test preload clears inherited Git paths and disables system configuration", () => {
	const setup = new URL("./isolate.mjs", import.meta.url).href;
	const output = execFileSync(
		process.execPath,
		[
			"--import",
			setup,
			"-e",
			'console.log(JSON.stringify(Object.entries(process.env).filter(([key]) => key.startsWith("GIT_"))))',
		],
		{
			encoding: "utf8",
			env: { GIT_DIR: "hook.git", GIT_INDEX_FILE: "hook-index", GIT_CONFIG_NOSYSTEM: "1" },
		},
	);
	assert.deepEqual(JSON.parse(output), [["GIT_CONFIG_NOSYSTEM", "1"]]);
});

test("memory fixtures ignore repository and index variables from Git hooks", (t) => {
	const parent = mkdtempSync(join(tmpdir(), "poly-hook-"));
	t.after(() => rmSync(parent, { recursive: true, force: true }));
	const main = join(parent, "fixture");
	const linked = join(parent, "linked");
	const gitDir = join(parent, "hook.git");
	const index = join(parent, "hook-index");
	const original = process.env;
	try {
		process.env = { ...original, GIT_DIR: gitDir, GIT_WORK_TREE: main, GIT_INDEX_FILE: index };
		createWorktrees(main, linked);
	} finally {
		process.env = original;
	}
	assert.equal(existsSync(gitDir), false);
	assert.equal(existsSync(index), false);
	assert.equal(projectIdentity(main).root, join(main, ".git"));
	assert.equal(projectIdentity(linked).root, join(main, ".git"));
});

test("repository identity names the checkout and keeps the separate Git directory as its hash root", async (t) => {
	const parent = mkdtempSync(join(tmpdir(), "poly-separate-"));
	t.after(() => rmSync(parent, { recursive: true, force: true }));
	const main = join(parent, "Separate Project");
	const storage = join(parent, "git-storage");
	const linked = join(parent, "linked");
	createWorktrees(main, linked, storage);
	const nested = join(main, "src");
	mkdirSync(nested);
	const policy = { ...defaultPolicy().memory, identity: "repository" as const };
	const project = projectIdentity(nested, policy);
	assert.equal(projectIdentity(linked, policy).wing, project.hashedWing);
	assert.equal(project.root, storage);
	assert.equal(project.hashedWing, projectIdentity(main).wing);
	assert.equal(project.wing, "separate_project");
	const memory = new ProjectMemory(
		{
			call: async (_name, args: any) => {
				assert.equal(args.items[0].wing, "separate_project");
				return { added: ["fixture"], errors: [] };
			},
			close: async () => {},
		},
		project.wing,
	);
	const handoff = fixtureHandoff();
	handoff.provenance.project = project.wing;
	await memory.save(handoff);
});

test("a whitespace-only checkout and its linked worktree both use the hashed wing", (t) => {
	const parent = mkdtempSync(join(tmpdir(), "poly-whitespace-"));
	t.after(() => rmSync(parent, { recursive: true, force: true }));
	const main = join(parent, " ");
	const linked = join(parent, "linked");
	createWorktrees(main, linked);
	const policy = { ...defaultPolicy().memory, identity: "repository" as const };
	const original = projectIdentity(main).wing;
	assert.equal(projectIdentity(main, policy).wing, original);
	assert.equal(projectIdentity(linked, policy).wing, original);
});

test("repository identity shares the primary worktree name and isolates legacy reads", (t) => {
	const parent = mkdtempSync(join(tmpdir(), "poly-wings-"));
	t.after(() => rmSync(parent, { recursive: true, force: true }));
	const main = join(parent, "Sample Project-Core");
	const linked = join(parent, "another-name");
	createWorktrees(main, linked);
	const original = projectIdentity(main).wing;
	const memory = { ...defaultPolicy().memory, identity: "repository" as const };
	assert.match(original, /^pi_[a-f0-9]{20}$/);
	assert.equal(projectIdentity(linked).wing, original);
	assert.equal(projectIdentity(linked, memory).wing, "sample_project_core");
	const mapped = {
		...memory,
		projects: { [original]: { wing: "existing", readHashed: true } },
		sharedWings: ["existing", "common"],
	};
	assert.deepEqual(projectIdentity(linked, mapped).sharedWings, ["common", original]);
	assert.equal(projectIdentity(main, mapped).wing, "existing");
	assert.deepEqual(projectIdentity(parent, mapped).sharedWings, ["existing", "common"]);
});

test("generated repository wings can be reused in shared wings and project mappings", (t) => {
	const parent = mkdtempSync(join(tmpdir(), "poly-wing-policy-"));
	t.after(() => rmSync(parent, { recursive: true, force: true }));
	const memory = { ...defaultPolicy().memory, identity: "repository" as const };
	const longest = "a".repeat(101);
	for (const name of ["123-app", "café", "app.web", "team's", longest + "a", longest]) {
		const main = join(parent, name);
		const linked = join(parent, name + "-linked");
		createWorktrees(main, linked);
		const project = projectIdentity(main, memory);
		const expected = name === longest ? longest : project.hashedWing;
		assert.equal(project.repositoryWing, expected, name);
		assert.equal(project.wing, expected, name);
		assert.equal(projectIdentity(linked, memory).wing, expected, name);
		const mapped = validatePolicy({
			version: 1,
			memory: {
				...memory,
				sharedWings: [project.repositoryWing],
				projects: { [project.hashedWing]: { wing: project.repositoryWing } },
			},
		});
		assert.equal(projectIdentity(main, mapped.memory).wing, expected, name);
	}
});

test("memory policy rejects malformed identities and project mappings", () => {
	const key = "pi_" + "1".repeat(20);
	for (const fields of [
		{ identity: "guess" },
		{ projects: null },
		{ projects: [] },
		{ projects: { "*": { wing: "all" } } },
		...[null, { wing: "../secret" }, { wing: "ok", readHashed: 1 }, { wing: "ok", typo: true }].map(
			(value) => ({ projects: { [key]: value } }),
		),
	])
		assert.throws(
			() => validatePolicy({ version: 1, memory: { enabled: true, sharedWings: [], ...fields } }),
			/memory/i,
		);
});
