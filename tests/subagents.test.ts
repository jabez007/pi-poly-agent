import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
	cpSync,
	mkdtempSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	createAgentSession,
	DefaultPackageManager,
	DefaultResourceLoader,
	ModelRegistry,
	ModelRuntime,
	SessionManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { resolveSpecialist, specialistTask } from "../src/specialists.ts";
import { bootstrap } from "../src/profile.ts";
import { deterministicProvider } from "./fixtures/deterministic-provider.ts";
import { getCurrentTools } from "@earendil-works/pi-ai";

test("published pi-subagents 0.90.0 loads through Pi beside Poly and executes native child workflows offline", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-subagents-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const archive = resolve("tests/fixtures/vendor/pi-subagents-0.90.0.tgz");
	const review = JSON.parse(readFileSync(archive.replace(".tgz", ".review.json"), "utf8"));
	assert.equal(
		"sha512-" + createHash("sha512").update(readFileSync(archive)).digest("base64"),
		review.integrity,
	);
	execFileSync("tar", ["-xzf", archive, "-C", root]);
	const pkg = join(root, "package");
	// Pi supplies the extension's peers. Use the same locked host modules without npm or scripts.
	symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
	const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
	assert.equal(manifest.version, "0.90.0");
	assert.equal(manifest.license, "MIT");
	const profile = join(root, "profile");
	const project = join(root, "project");
	mkdirSync(project);
	bootstrap(profile);
	const previous = process.env.PI_POLY_PROFILE;
	const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
	const previousTempRoot = process.env.PI_SUBAGENTS_TEMP_ROOT;
	process.env.PI_POLY_PROFILE = profile;
	process.env.PI_CODING_AGENT_DIR = profile;
	process.env.PI_SUBAGENTS_TEMP_ROOT = join(root, "subagents-runtime");
	mkdirSync(join(profile, "agents"));
	cpSync(resolve("examples/orchestration/agents"), join(profile, "agents"), { recursive: true });
	writeFileSync(
		join(profile, "agents", "independent.md"),
		"---\nname: independent\ndescription: Check evidence\ntools: read, grep\n---\nCite the source of every finding.",
	);
	mkdirSync(join(profile, "extensions", "subagent"), { recursive: true });
	writeFileSync(
		join(profile, "extensions", "subagent", "config.json"),
		JSON.stringify({ asyncByDefault: false }),
	);
	const runner = join(root, "external.mjs");
	writeFileSync(
		runner,
		'import {existsSync} from "node:fs"; let text=""; for await (const chunk of process.stdin) text+=chunk; ' +
			'for(let i=0;i<200 && !existsSync(new URL("./release",import.meta.url));i++) await new Promise(resolve=>setTimeout(resolve,50)); ' +
			'console.log("external stdin received: "+text);',
	);
	writeFileSync(
		join(profile, "agents", "fixture-cli.md"),
		`---\nname: fixture-cli\ndescription: Local process contract fixture\nrunner:\n  type: external-cli\n  command: ${JSON.stringify(process.execPath)}\n  args: [${JSON.stringify(runner)}]\n  promptDelivery: stdin\nasync: true\nsystemPromptMode: replace\n---\nReturn the input.\n`,
	);
	t.after(() => {
		if (previous === undefined) delete process.env.PI_POLY_PROFILE;
		else process.env.PI_POLY_PROFILE = previous;
		if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
		if (previousTempRoot === undefined) delete process.env.PI_SUBAGENTS_TEMP_ROOT;
		else process.env.PI_SUBAGENTS_TEMP_ROOT = previousTempRoot;
	});
	const settings = SettingsManager.create(project, profile, { projectTrusted: false });
	await new DefaultPackageManager({
		cwd: project,
		agentDir: profile,
		settingsManager: settings,
	}).installAndPersist(pkg);
	const loader = new DefaultResourceLoader({
		cwd: project,
		agentDir: profile,
		settingsManager: settings,
		noContextFiles: true,
	});
	await loader.reload();
	assert.deepEqual(loader.getExtensions().errors, []);
	const runtime = await ModelRuntime.create({
		authPath: join(profile, "auth.json"),
		modelsPath: null,
		allowModelNetwork: false,
		refreshOnCreate: false,
	});
	const { session } = await createAgentSession({
		cwd: project,
		agentDir: profile,
		resourceLoader: loader,
		modelRuntime: runtime,
		sessionManager: SessionManager.create(project, join(profile, "sessions")),
		settingsManager: settings,
		tools: [],
	});
	t.after(async () => {
		await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
		session.dispose();
	});
	await session.bindExtensions({ mode: "tui", uiContext: session.extensionRunner.getUIContext() });
	const observedTools: string[][] = [];
	let lastRequest = "";
	new ModelRegistry(runtime).registerProvider(
		deterministicProvider("openai-codex", (context) => {
			lastRequest = JSON.stringify(context.messages);
			observedTools.push(getCurrentTools(context.messages).map((tool) => tool.name));
			return [{ type: "text", text: "offline child evidence" }];
		}),
	);
	await session.setModel(runtime.getModel("openai-codex", "fixture")!);
	const commands = session.extensionRunner.getRegisteredCommands().map((command) => command.name);
	assert.ok(commands.includes("poly-status"));
	assert.ok(commands.includes("poly-specialists"));
	assert.ok(commands.includes("subagents-doctor"));
	assert.equal(new Set(commands).size, commands.length);
	const subagents = loader.getExtensions().extensions.find((ext) => ext.tools.has("subagent"))!;
	assert.ok(subagents.tools.has("subagents_enable"));
	const tool = subagents.tools.get("subagent")!.definition;
	const ctx = session.extensionRunner.createToolContext("compatibility", undefined);
	const call = (params: any) =>
		tool.execute("compatibility", params, new AbortController().signal, undefined, ctx);
	const catalog = await call({ action: "list", options: { capabilities: true } });
	assert.match(JSON.stringify(catalog), /codex-exec/);
	assert.match(JSON.stringify(catalog), /claude-code/);
	const definition = resolveSpecialist(profile, "independent");
	assert.match(
		specialistTask(definition, "Review.", "openai-codex/fixture"),
		/Cite the source of every finding/,
	);
	const shared = await call({ agent: definition.name, task: "Review.", async: false });
	assert.equal(shared.isError, undefined, JSON.stringify(shared));
	assert.ok(lastRequest.includes(definition.instructions));
	// The package augments its foreground child with its own supervisor channel.
	assert.deepEqual(
		observedTools.at(-1)?.toSorted(),
		["contact_supervisor", ...definition.tools!].toSorted(),
	);
	assert.throws(
		() =>
			specialistTask(resolveSpecialist(profile, "fixture-cli"), "Review.", "openai-codex/fixture"),
		/pi-subagents/,
	);
	const single = await call({ agent: "scout", task: "Return evidence.", async: false });
	assert.equal(single.isError, undefined, JSON.stringify(single));
	assert.match(JSON.stringify(single), /offline child evidence/);
	for (const workflow of ["parallel", "chain"]) {
		const script = join(root, `${workflow}.mjs`);
		writeFileSync(
			script,
			workflow === "parallel"
				? 'return await runs.all([{ key: "first", agent: "scout", task: "First", async: false }, { key: "second", agent: "scout", task: "Second", async: false }]);'
				: 'const first = await runs.run("first", { agent: "scout", task: "First", async: false }); return await runs.run("second", { agent: "scout", task: first.output, async: false });',
		);
		const result = await call({
			workflow: script,
			async: false,
			options: { mission: false },
		});
		assert.equal(result.isError, undefined, JSON.stringify(result));
		assert.match(JSON.stringify(result), /offline child evidence/);
	}
	// Calling a tool definition above isolates the extension contract. The real Poly gate still denies
	// unattended tool calls, including orchestration tools, when there is no approval UI.
	const gate = await session.extensionRunner.emitToolCall({
		type: "tool_call",
		toolCallId: "gate",
		toolName: "subagent",
		input: { agent: "scout", task: "Do work." },
	});
	assert.equal(gate?.block, true);
	const launched = await call({ agent: "fixture-cli", task: "bounded external task", async: true });
	const id = (launched.details as any).asyncId;
	const asyncDir = (launched.details as any).asyncDir;
	assert.ok(id, JSON.stringify(launched));
	const commandContext = session.extensionRunner.createCommandContext();
	let menu: string[] = [];
	try {
		await session.extensionRunner.getCommand("poly-agents")!.handler("", {
			...commandContext,
			hasUI: true,
			mode: "tui",
			ui: {
				...commandContext.ui,
				select: async (_title, options) => {
					menu = options;
					return undefined;
				},
			},
		});
		assert.match(menu.join(" "), /pi-subagents.*fixture-cli/);
		assert.doesNotMatch(menu.join(" "), /bounded external task/);
	} finally {
		writeFileSync(join(root, "release"), "");
	}
	const deadline = Date.now() + 20000;
	let status = "";
	while (!status.includes("Process terminal: observed")) {
		assert.ok(Date.now() < deadline, status);
		await delay(100);
		status = JSON.stringify(await call({ action: "status", id }));
	}
	assert.match(status, /State: complete/);
	const output = readFileSync(join(asyncDir, "external-0.stdout.log"), "utf8");
	assert.match(output, /external stdin received:/);
	assert.match(output, /bounded external task/);
	const examples = resolve("examples/orchestration");
	for (const file of readdirSync(examples).filter((name) => name.endsWith(".js"))) {
		const validation = await call({
			action: "validate",
			workflow: join(examples, file),
			args: { task: "Inspect fixture evidence.", approvedPlan: "Fixture plan." },
		});
		assert.equal(validation.isError, undefined, JSON.stringify(validation));
		if (file === "implement-review.js") continue;
		const beforeExample = observedTools.length;
		const result = await call({
			workflow: join(examples, file),
			async: false,
			args: { task: "Inspect fixture evidence." },
			options: { mission: false },
		});
		assert.equal(result.isError, undefined, JSON.stringify(result));
		assert.match(JSON.stringify(result), /offline child evidence/);
		assert.ok(
			observedTools
				.slice(beforeExample)
				.every((tools) => !tools.some((name) => ["write", "edit", "bash"].includes(name))),
			"Read-only examples must not declare mutation tools",
		);
	}
	const api = await import(
		pathToFileURL(join(pkg, manifest.exports["./capability-ceiling"].default)).href
	);
	const restriction = api.registerSubagentCapabilityCeiling({
		sessionId: ctx.sessionManager.getSessionId(),
		source: "poly-compatibility-read-only",
		ceiling: {
			allowedAgents: ["scout"],
			allowedTools: ["read", "grep", "find", "ls"],
			denyExtensions: true,
		},
	});
	try {
		const before = observedTools.length;
		await assert.rejects(
			call({ agent: "worker", task: "Write source.", async: false }),
			/ceiling|allow/i,
		);
		assert.equal(observedTools.length, before, "A denied role must not reach the provider");
		const beforeScout = observedTools.length;
		const scout = await call({
			agent: "scout",
			task: "Inspect without mutation tools.",
			async: false,
		});
		assert.equal(scout.isError, undefined, JSON.stringify(scout));
		assert.ok(observedTools.length > beforeScout, "The allowed scout must reach the provider");
		const tools = observedTools.at(-1)!;
		assert.ok(tools.includes("read"));
		assert.ok(!tools.some((name) => ["write", "edit", "bash"].includes(name)));
	} finally {
		restriction.dispose();
	}
});
