import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import childProcess from "node:child_process";
import { test } from "node:test";
import { main } from "../scripts/cli.ts";
import { bootstrap } from "../src/profile.ts";

for (const trust of [false, true])
	test(`managed launch forwards only explicit resume flags with trust=${trust}`, async (t) => {
		const root = mkdtempSync(join(tmpdir(), "poly-launch-env-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		const profile = join(root, "profile");
		bootstrap(profile);
		const original = childProcess.spawn;
		let env: NodeJS.ProcessEnv = {};
		childProcess.spawn = ((_command: string, _args: string[], options: any) => {
			env = options.env;
			const child: any = new EventEmitter();
			child.exitCode = null;
			child.kill = () => {};
			setImmediate(() => child.emit("exit", 0));
			return child;
		}) as any;
		syncBuiltinESMExports();
		const input = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
		const output = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
		Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
		Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: true });
		t.after(() => {
			childProcess.spawn = original;
			syncBuiltinESMExports();
			if (input) Object.defineProperty(process.stdin, "isTTY", input);
			else delete (process.stdin as any).isTTY;
			if (output) Object.defineProperty(process.stdout, "isTTY", output);
			else delete (process.stdout as any).isTTY;
		});
		const flags = trust ? ["--trust-native-resources"] : [];
		await main(["launch", "--project", root, "--profile", profile, ...flags]);
		assert.equal(env.PI_POLY_LAUNCH, String(process.pid));
		assert.equal(env.PI_POLY_EXPLICIT_PROFILE, profile);
		assert.equal(env.PI_POLY_TRUST_NATIVE_RESOURCES, trust ? "1" : "0");
		await main(["pi", "list", "--profile", profile]);
		assert.equal(
			env.PI_POLY_LAUNCH,
			"",
			"Native package commands must not claim managed launch provenance",
		);
	});

test("managed launch passes delegate result only to the child environment and never to resume argv", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-result-launch-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const profile = join(root, "profile");
	bootstrap(profile);
	const file = join(profile, "delegates", "fixture", "result.txt");
	mkdirSync(join(profile, "delegates", "fixture"), { recursive: true });
	const { launchResumeEnvironment, polyResumeCommand } = await import("../src/herdr-resume.ts");
	const { launchArguments } = await import("../scripts/cli.ts");
	const input = ["launch", "--delegate-result", file];
	const env = launchResumeEnvironment(input, profile);
	assert.equal(env.PI_POLY_DELEGATE_RESULT, file);
	assert.ok(!launchArguments(input.slice(1)).includes("--delegate-result"));
	assert.deepEqual(
		polyResumeCommand(root, join(root, "session.jsonl"), {
			...env,
			PI_POLY_LAUNCH: String(process.ppid),
		}),
		// The profile came from PI_POLY_PROFILE, so restoration names it.
		[
			"poly",
			"launch",
			"--project",
			root,
			"--session",
			join(root, "session.jsonl"),
			"--profile",
			profile,
		],
	);
});

test("non-launch Pi starts clear an inherited delegate result marker", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-inherited-result-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const profile = join(root, "profile");
	bootstrap(profile);
	const previous = process.env.PI_POLY_DELEGATE_RESULT;
	process.env.PI_POLY_DELEGATE_RESULT = join(root, "inherited-result.txt");
	t.after(() => {
		if (previous === undefined) delete process.env.PI_POLY_DELEGATE_RESULT;
		else process.env.PI_POLY_DELEGATE_RESULT = previous;
	});
	let env: NodeJS.ProcessEnv = {};
	t.mock.method(childProcess, "spawn", (_command: string, _args: string[], options: any) => {
		env = options.env;
		const child: any = new EventEmitter();
		child.exitCode = null;
		child.kill = () => {};
		setImmediate(() => child.emit("exit", 0));
		return child;
	});
	syncBuiltinESMExports();
	t.after(() => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	});
	await main(["pi", "list", "--profile", profile, "--project", root]);
	assert.equal(
		env.PI_POLY_DELEGATE_RESULT,
		"",
		"Native Pi starts must clear inherited delegate-result provenance",
	);
});

test("specialist limits restrict native tools, disable MCP and survive Herdr restore", async () => {
	const { launchArguments } = await import("../scripts/cli.ts");
	const { launchResumeEnvironment, polyResumeCommand } = await import("../src/herdr-resume.ts");
	const flags = ["--specialist-tools", "read,grep"];
	const args = launchArguments(flags);
	assert.deepEqual(args.slice(-3), ["--no-mcp", "--tools", "read,grep"]);
	for (const value of ["*", "read,", "mcp__server", "read,read"])
		assert.throws(() => launchArguments(["--specialist-tools", value]));
	const env = launchResumeEnvironment(["launch", ...flags], "/profile");
	env.PI_POLY_LAUNCH = String(process.ppid);
	assert.deepEqual(polyResumeCommand("/project", "/session", env)?.slice(-2), flags);
});
