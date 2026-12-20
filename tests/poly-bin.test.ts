import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
	mkdtempSync,
	mkdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
	readFileSync,
	existsSync,
	chmodSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { test, type TestContext } from "node:test";
import timers from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";
import { main, runCli } from "../scripts/cli.ts";
import { bootstrap } from "../src/profile.ts";

function parentStateFile(profile: string, socket: string): string {
	return join(
		profile,
		"delegates",
		`pane-${createHash("sha256").update(socket).digest("hex")}-w1-p1.json`,
	);
}

test("delegate ceilings distinguish equal pane IDs in different Herdr servers", async (t) => {
	const f = await delegateFixture(t);
	mkdirSync(join(f.profile, "delegates"));
	writeFileSync(
		parentStateFile(f.profile, f.env.HERDR_SOCKET_PATH!),
		JSON.stringify({ pid: process.pid, provider: "claude-acp", level: "ask" }),
	);
	const inside = await f.run(["--model", "openai-codex/fixture", "hello"]);
	assert.equal(inside.code, 0, inside.stderr);
	assert.equal(
		JSON.parse(
			readFileSync(join(f.profile, "delegates", inside.stdout.trim(), "record.json"), "utf8"),
		).ceiling,
		"ask",
	);
	f.env.HERDR_SOCKET_PATH = join(f.root, "other-server.sock");
	const outside = await f.run(["--model", "openai-codex/fixture", "hello"]);
	assert.equal(outside.code, 0, outside.stderr);
	const record = JSON.parse(
		readFileSync(join(f.profile, "delegates", outside.stdout.trim(), "record.json"), "utf8"),
	);
	assert.equal(record.ceiling, "full");
});

test("delegate keeps the caller ceiling when an explicit destination profile is selected", async (t) => {
	const f = await delegateFixture(t);
	mkdirSync(join(f.profile, "delegates"));
	writeFileSync(
		parentStateFile(f.profile, f.env.HERDR_SOCKET_PATH!),
		JSON.stringify({ pid: process.pid, provider: "claude-acp", level: "ask" }),
	);
	const destination = join(f.root, "other-profile");
	bootstrap(destination);
	const result = await f.run([
		"--profile",
		destination,
		"--model",
		"openai-codex/fixture",
		"hello",
	]);
	assert.equal(result.code, 0, result.stderr);
	const record = JSON.parse(
		readFileSync(join(destination, "delegates", result.stdout.trim(), "record.json"), "utf8"),
	);
	assert.equal(record.ceiling, "ask");
	assert.deepEqual(f.calls().at(-1), ["agent", "prompt", record.pane, "hello"]);
});

test("poly bin reaches the existing CLI from outside the checkout", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-bin-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const profile = join(root, "profile");
	bootstrap(profile);
	const bin = join(root, "bin");
	mkdirSync(bin);
	symlinkSync(resolve("bin/poly.mjs"), join(bin, "poly"));
	const result = spawnSync("poly", ["validate", "--profile", profile], {
		cwd: root,
		env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` },
		encoding: "utf8",
		timeout: 15000,
	});
	assert.equal(result.status, 0, result.stderr);
	const report = JSON.parse(result.stdout);
	assert.equal(report.dependencies, "pinned");
	assert.match(report.claude, /off/);
});

async function delegateFixture(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "poly-delegate-cli-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const profile = join(root, "profile");
	bootstrap(profile);
	const bin = join(root, "bin");
	mkdirSync(bin);
	const log = join(root, "calls.jsonl");
	const config = join(root, "fake.json");
	const checkout = join(root, "checkout");
	mkdirSync(checkout);
	writeFileSync(config, JSON.stringify({ checkout, state: "idle" }));
	const fake = join(bin, "herdr");
	writeFileSync(
		fake,
		`#!/usr/bin/env node
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
const a=process.argv.slice(2); appendFileSync(process.env.FAKE_LOG,JSON.stringify(a)+'\\n');
const c=JSON.parse(readFileSync(process.env.FAKE_CONFIG,'utf8'));
const command=a.slice(0,2).join(' ');
const id=command==='pane run'?'cli:request':'cli:'+a.slice(0,2).join(':');
const fail=code=>{console.error(JSON.stringify({id,error:{code,message:'Fixture refusal'}}));process.exit(1);};
if(c.fail===command)fail('fixture_error');
if(c.empty===command)process.exit(0);
if(command==='agent get'&&c.byPane?.[a[2]]){const p=c.byPane[a[2]];if(p.fail)fail('fixture_unavailable');c.state=p.state;c.agent=p.agent;}
if(command==='agent get'&&c.states){const n=readFileSync(process.env.FAKE_LOG,'utf8').trim().split('\\n').map(JSON.parse).filter(x=>x[0]==='agent'&&x[1]==='get').length; c.state=c.states[Math.min(n-1,c.states.length-1)]; if(c.state==='not-found')fail('agent_not_found');}
const polls=command==='agent get'?readFileSync(process.env.FAKE_LOG,'utf8').trim().split('\\n').map(JSON.parse).filter(x=>x[0]==='agent'&&x[1]==='get').length:0;
// Both follow-ups have checked the same answer before either can claim it.
if(command==='agent get'&&c.barrier){
 appendFileSync(c.barrier,'x');
 const deadline=Date.now()+4000;
 while(readFileSync(c.barrier,'utf8').length<2){
  if(Date.now()>deadline)fail('barrier_timeout');
  await new Promise(resolve=>setTimeout(resolve,10));
 }
}
let result={};
if(command==='agent list')result={agents:c.agents||(c.state?[{agent:c.agent||'pi',terminal_id:"t1",agent_session:{value:"/tmp/session.jsonl"},pane_id:c.pane||"w2:p3",agent_status:c.state,display_agent:"poly"}]:[])};
if(a[0]==='pane'&&a[1]==='split')result={pane:{pane_id:c.pane||'w2:p3'}};
if(a[0]==='worktree'&&a[1]==='create')result={root_pane:{pane_id:'w8:p4'},worktree:{path:c.checkout}};
if(a[0]==='agent'&&a[1]==='get')result={agent:{agent:c.agent||'pi',terminal_id:"t1",agent_session:c.paneState?undefined:{value:"/tmp/session.jsonl"},pane_id:a[2],agent_status:c.state,display_agent:polls>=(c.reportAfter||1)?'poly':undefined}};
if(command==='pane run'){
 const root=a[3].split("'--delegate-result' '")[1].split('/delegates/')[0]+'/delegates/';
 const delegate=a[3].split('/delegates/')[1].split('/')[0];
 const record=JSON.parse(readFileSync(root+delegate+'/record.json','utf8'));
 const pane='pane-'+record.server+'-'+a[2].replace(':','-')+'.json';
 writeFileSync(root+pane, JSON.stringify({delegate,pid:${process.pid},model:c.model||record.model,session:c.session||"/tmp/session.jsonl"}));
 process.exit(0);
}
console.log(JSON.stringify({id,result}));
`,
	);
	chmodSync(fake, 0o700);
	const env: NodeJS.ProcessEnv = {
		...process.env,
		PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`,
		PI_POLY_PROFILE: profile,
		HERDR_ENV: "1",
		HERDR_PANE_ID: "w1:p1",
		HERDR_SOCKET_PATH: join(root, "api.sock"),
		FAKE_LOG: log,
		FAKE_CONFIG: config,
	};
	const run = async (args: string[]) => {
		try {
			const r = await promisify(execFile)(
				process.execPath,
				[resolve("bin/poly.mjs"), "delegate", ...args],
				{ cwd: root, env, timeout: 15000 },
			);
			return { ...r, code: 0 };
		} catch (error: any) {
			return { stdout: error.stdout, stderr: error.stderr, code: error.code };
		}
	};
	const calls = () =>
		existsSync(log)
			? readFileSync(log, "utf8")
					.trim()
					.split("\n")
					.map((line) => JSON.parse(line))
			: [];
	return { root, profile, checkout, config, env, run, calls };
}

test("delegate split launches its own pane and passes the task as one unchanged argument", async (t) => {
	const f = await delegateFixture(t);
	const task = `Read 'quotes' and "double quotes"\nKeep $(touch do-not-run) literal`;
	const r = await f.run(["--model", "openai-codex/fixture", task]);
	assert.equal(r.code, 0, r.stderr);
	const id = r.stdout.trim();
	assert.match(id, /^[0-9a-f-]{36}$/);
	const dir = join(f.profile, "delegates", id),
		file = join(dir, "result.txt");
	const quote = (value: string) => `'${value}'`;
	assert.deepEqual(f.calls(), [
		["pane", "split", "--current", "--direction", "right", "--no-focus", "--cwd", f.root],
		[
			"pane",
			"run",
			"w2:p3",
			[
				"poly",
				"launch",
				"--project",
				f.root,
				"--model",
				"openai-codex/fixture",
				"--delegate-result",
				file,
				"--profile",
				f.profile,
			]
				.map(quote)
				.join(" "),
		],
		["agent", "get", "w2:p3"],
		["agent", "prompt", "w2:p3", task],
	]);
	assert.equal(statSync(dir).mode & 0o777, 0o700);
	assert.equal(statSync(join(dir, "record.json")).mode & 0o777, 0o600);
	assert.doesNotMatch(readFileSync(join(dir, "record.json"), "utf8"), /do-not-run/);
	const record = JSON.parse(readFileSync(join(dir, "record.json"), "utf8"));
	assert.equal(record.server, serverId(f.env.HERDR_SOCKET_PATH));
	assert.doesNotMatch(JSON.stringify(record), /api\.sock/, "the record stores no socket path");
});

test("delegate accepts enabled Gemini, waits for results and refuses disabled Gemini and the bridge", async (t) => {
	const f = await delegateFixture(t);
	const policy = JSON.parse(readFileSync(join(f.profile, "poly.json"), "utf8"));
	policy.google.enabled = true;
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(policy));
	const started = await f.run(["--model", "antigravity-acp/gemini-fixture", "say hello"]);
	assert.equal(started.code, 0, started.stderr);
	const id = started.stdout.trim();
	assert.deepEqual(f.calls().at(-1), ["agent", "prompt", "w2:p3", "say hello"]);
	writeFileSync(join(f.profile, "delegates", id, "result.txt"), "Hello from Gemini");
	const answer = await f.run(["wait", id, "--timeout", "1"]);
	assert.equal(answer.code, 0, answer.stderr);
	assert.match(answer.stdout, /antigravity-acp\/gemini-fixture.*w2:p3\nHello from Gemini/);
	const calls = f.calls();
	policy.google.enabled = false;
	policy.claude.enabled = true;
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(policy));
	const off = await f.run(["--model", "antigravity-acp/gemini-fixture", "say hello"]);
	assert.equal(off.code, 1);
	assert.match(off.stderr, /Google ACP is off; enable it in poly.json/);
	const claude = await f.run(["--model", "claude-bridge/claude-fixture", "say hello"]);
	assert.equal(claude.code, 1);
	assert.match(claude.stderr, /Delegate target must be/);
	assert.deepEqual(f.calls(), calls);
});

test("delegate accepts enabled Claude ACP records and rejects disabled, unselected and bridge targets", async (t) => {
	const f = await delegateFixture(t);
	const policy = JSON.parse(readFileSync(join(f.profile, "poly.json"), "utf8"));
	policy.claude = { enabled: true, mode: "acp" };
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(policy));
	const started = await f.run(["--model", "claude-acp/fixture", "say hello"]);
	assert.equal(started.code, 0, started.stderr);
	const id = started.stdout.trim();
	assert.deepEqual(f.calls().at(-1), ["agent", "prompt", "w2:p3", "say hello"]);
	writeFileSync(join(f.profile, "delegates", id, "result.txt"), "Hello from Claude ACP");
	const answer = await f.run(["wait", id, "--timeout", "1"]);
	assert.equal(answer.code, 0, answer.stderr);
	assert.match(answer.stdout, /claude-acp\/fixture.*w2:p3\nHello from Claude ACP/);
	const calls = f.calls();
	policy.claude.enabled = false;
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(policy));
	const off = await f.run(["--model", "claude-acp/fixture", "say hello"]);
	assert.equal(off.code, 1);
	assert.match(off.stderr, /Claude is off; enable it in poly.json/);
	policy.claude = { enabled: true, mode: "bridge" };
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(policy));
	const unselected = await f.run(["--model", "claude-acp/fixture", "say hello"]);
	assert.equal(unselected.code, 1);
	assert.match(unselected.stderr, /Claude mode is not selected in poly.json/);
	const bridge = await f.run(["--model", "claude-bridge/fixture", "say hello"]);
	assert.equal(bridge.code, 1);
	assert.match(bridge.stderr, /Delegate target must be/);
	assert.deepEqual(f.calls(), calls);
});

test("delegate supports enabled Codex ACP records and waits for their answers", async (t) => {
	const f = await delegateFixture(t);
	const policy = JSON.parse(readFileSync(join(f.profile, "poly.json"), "utf8"));
	policy.codex.enabled = true;
	writeFileSync(join(f.profile, "poly.json"), JSON.stringify(policy));
	const run = await f.run(["--model", "codex-acp/codex-fixture", "say hello"]);
	assert.equal(run.code, 0, run.stderr);
	const id = run.stdout.trim();
	assert.deepEqual(f.calls().at(-1), ["agent", "prompt", "w2:p3", "say hello"]);
	writeFileSync(join(f.profile, "delegates", id, "result.txt"), "Hello from Codex ACP");
	const answer = await f.run(["wait", id, "--timeout", "1"]);
	assert.equal(answer.code, 0, answer.stderr);
	assert.match(answer.stdout, /codex-acp\/codex-fixture.*w2:p3\nHello from Codex ACP/);
});

test("delegate waits for Poly readiness instead of the detected startup idle state", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(f.config, JSON.stringify({ state: "idle", reportAfter: 3 }));
	const r = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(r.code, 0, r.stderr);
	assert.deepEqual(
		f.calls().map((call: string[]) => call.slice(0, 2).join(" ")),
		["pane split", "pane run", "agent get", "agent get", "agent get", "agent prompt"],
	);
});

test("delegate worktree uses the returned root pane and checkout without trusting the repository", async (t) => {
	const f = await delegateFixture(t);
	const r = await f.run([
		"--model",
		"kimi-coding/fixture",
		"--worktree",
		"fix/example",
		"Inspect this task",
	]);
	assert.equal(r.code, 0, r.stderr);
	const id = r.stdout.trim();
	assert.match(id, /^[0-9a-f-]{36}$/);
	assert.deepEqual(f.calls(), [
		["worktree", "create", "--cwd", f.root, "--branch", "fix/example", "--no-focus"],
		[
			"pane",
			"run",
			"w8:p4",
			[
				"poly",
				"launch",
				"--project",
				f.checkout,
				"--model",
				"kimi-coding/fixture",
				"--delegate-result",
				join(f.profile, "delegates", id, "result.txt"),
				"--profile",
				f.profile,
			]
				.map((value) => `'${value}'`)
				.join(" "),
		],
		["agent", "get", "w8:p4"],
		["agent", "prompt", "w8:p4", "Inspect this task"],
	]);
});

test("delegate refuses a failed pane run without submitting a task and retains its record", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(f.config, JSON.stringify({ fail: "pane run" }));
	const r = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(r.code, 1);
	assert.equal(r.stdout, "");
	assert.equal(
		r.stderr.trim(),
		"Herdr command failed; inspect the pane or server before retrying.",
	);
	assert.deepEqual(
		f.calls().map((call: string[]) => call.slice(0, 2)),
		[
			["pane", "split"],
			["pane", "run"],
		],
	);
	const records = fs.readdirSync(join(f.profile, "delegates"));
	assert.equal(records.length, 1);
	assert.equal(
		JSON.parse(readFileSync(join(f.profile, "delegates", records[0], "record.json"), "utf8")).pane,
		"w2:p3",
	);
});

for (const command of ["pane split", "worktree create"]) {
	test(`delegate refuses empty ${command} output before launching a pane`, async (t) => {
		const f = await delegateFixture(t);
		writeFileSync(f.config, JSON.stringify({ empty: command }));
		const flags = command === "worktree create" ? ["--worktree", "fix/example"] : [];
		const r = await f.run(["--model", "openai-codex/fixture", ...flags, "Task"]);
		assert.equal(r.code, 1);
		assert.equal(r.stdout, "");
		assert.equal(
			r.stderr.trim(),
			"Herdr command failed; inspect the pane or server before retrying.",
		);
		assert.equal(f.calls().length, 1);
		assert.ok(!existsSync(join(f.profile, "delegates")));
	});
}

for (const reason of [
	"claude-acp",
	"claude-bridge",
	"antigravity-acp",
	"unknown",
	"outside-herdr",
	"child",
	"kimi-key",
	"zai-plan",
	"project-path",
	"profile-path",
	"branch-path",
]) {
	test(`delegate refuses ${reason} before creating records or calling Herdr`, async (t) => {
		const f = await delegateFixture(t);
		let model = "openai-codex/fixture";
		let extra: string[] = [];
		if (["claude-acp", "claude-bridge", "antigravity-acp", "unknown"].includes(reason))
			model = reason + "/fixture";
		if (reason === "outside-herdr") delete f.env.HERDR_SOCKET_PATH;
		if (reason === "child") f.env.PI_POLY_DELEGATE_RESULT = "child-result";
		if (reason === "kimi-key") {
			model = "kimi-coding/fixture";
			f.env.KIMI_API_KEY = "fixture-key";
		}
		if (reason === "zai-plan") model = "zai/fixture";
		if (reason === "project-path") extra = ["--project", join(f.root, "bad'project")];
		if (reason === "profile-path") {
			const path = join(f.root, "bad'profile");
			bootstrap(path);
			extra = ["--profile", path];
		}
		if (reason === "branch-path") extra = ["--worktree", "bad'branch"];
		const r = await f.run(["--model", model, ...extra, "Task"]);
		assert.equal(r.code, 1);
		assert.match(r.stderr, /native|Herdr|child|Kimi|Z.AI|Google|Claude|apostrophe/i);
		assert.deepEqual(f.calls(), []);
		assert.ok(!existsSync(join(f.profile, "delegates")));
	});
}

test("Claude ACP delegate targets still refuse recursive child launches", async (t) => {
	const f = await delegateFixture(t);
	const file = join(f.profile, "poly.json");
	const policy = JSON.parse(readFileSync(file, "utf8"));
	policy.claude = { enabled: true, mode: "acp" };
	writeFileSync(file, JSON.stringify(policy));
	f.env.PI_POLY_DELEGATE_RESULT = join(f.profile, "delegates", "parent", "result.txt");
	const r = await f.run(["--model", "claude-acp/sonnet", "Start another child"]);
	assert.equal(r.code, 1);
	assert.equal(r.stderr.trim(), "A delegated child cannot start more children.");
	assert.deepEqual(f.calls(), []);
	assert.ok(!existsSync(join(f.profile, "delegates")));
});

test("delegate blocked startup never submits a task and identifies the new pane", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(f.config, JSON.stringify({ state: "blocked", checkout: f.checkout }));
	const r = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(r.code, 1);
	assert.match(r.stderr, /w2:p3.*blocked.*answer/i);
	assert.ok(!f.calls().some((call: any) => call[0] === "agent" && call[1] === "prompt"));
});

test("delegate wait watches the result file rather than idle and prints its answer", async (t) => {
	const f = await delegateFixture(t);
	const started = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(started.code, 0, started.stderr);
	const id = started.stdout.trim();
	const waiting = f.run(["wait", id, "--timeout", "3"]);
	const timer = setTimeout(
		() =>
			writeFileSync(join(f.profile, "delegates", id, "result.txt"), "Final answer", {
				mode: 0o600,
			}),
		250,
	);
	t.after(() => clearTimeout(timer));
	const r = await waiting;
	assert.equal(r.code, 0, r.stderr);
	assert.equal(r.stdout, `Delegate ${id} | openai-codex/fixture | w2:p3\nFinal answer\n`);
});

test("delegate wait timeout reports child state with exit code two and permits another wait", async (t) => {
	const f = await delegateFixture(t);
	const started = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(started.code, 0, started.stderr);
	const id = started.stdout.trim();
	const r = await f.run(["wait", id, "--timeout", "0.05"]);
	assert.equal(r.code, 2);
	assert.match(r.stderr, /idle.*wait again/i);
	writeFileSync(join(f.profile, "delegates", id, "result.txt"), "Later answer");
	assert.equal((await f.run(["wait", id])).code, 0);
});

for (const [status, reason] of [
	["failed", "error"],
	["canceled", "aborted"],
	["incomplete", "no-answer"],
]) {
	test(`delegate wait reports outcome ${status} with exit code three instead of waiting out the timeout`, async (t) => {
		const f = await delegateFixture(t);
		const started = await f.run(["--model", "openai-codex/fixture", "Task"]);
		assert.equal(started.code, 0, started.stderr);
		const id = started.stdout.trim();
		const dir = join(f.profile, "delegates", id);
		writeFileSync(join(dir, "outcome.json"), JSON.stringify({ status, reason }), { mode: 0o600 });
		const began = Date.now();
		const r = await f.run(["wait", id, "--timeout", "30"]);
		assert.ok(Date.now() - began < 10000, "a settled failure returns without the full timeout");
		assert.equal(r.code, 3);
		assert.equal(r.stdout, "");
		assert.equal(
			r.stderr.trim(),
			`Delegate ${id} | openai-codex/fixture | w2:p3: stopped without a successful answer (${status}: ${reason}). Inspect the pane; if you continue the task there, run wait again with this ID.`,
		);
		const listed = await f.run(["list"]);
		assert.match(listed.stdout, new RegExp(`result ${status} \\| idle`));
		writeFileSync(join(dir, "result.txt"), "Answer after a retry");
		const answered = await f.run(["wait", id, "--timeout", "1"]);
		assert.equal(answered.code, 0, answered.stderr);
		assert.match(answered.stdout, /Answer after a retry/);
	});
}

test("delegate wait ignores an unreadable outcome file and keeps waiting for a result", async (t) => {
	const f = await delegateFixture(t);
	const started = await f.run(["--model", "openai-codex/fixture", "Task"]);
	const id = started.stdout.trim();
	writeFileSync(join(f.profile, "delegates", id, "outcome.json"), '{"status":"done"}');
	const r = await f.run(["wait", id, "--timeout", "0.05"]);
	assert.equal(r.code, 2);
});

test("delegate help explains start, wait, native targets and completion", async (t) => {
	const f = await delegateFixture(t);
	const r = await f.run(["--help"]);
	assert.equal(r.code, 0, r.stderr);
	assert.match(r.stdout, /delegate --model/);
	assert.match(r.stdout, /delegate wait/);
	assert.match(r.stdout, /540/);
	assert.match(
		r.stdout,
		/Claude Code.*Bash timeout of 600000 ms.*wait.*--timeout.*below.*Bash timeout/,
	);
	assert.deepEqual(f.calls(), []);
});

test("delegate waits through absent and working agent detection before prompting", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(
		f.config,
		JSON.stringify({ checkout: f.checkout, states: ["not-found", "working", "idle"] }),
	);
	const r = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(r.code, 0, r.stderr);
	assert.deepEqual(f.calls().slice(2), [
		["agent", "get", "w2:p3"],
		["agent", "get", "w2:p3"],
		["agent", "get", "w2:p3"],
		["agent", "prompt", "w2:p3", "Task"],
	]);
});

test("delegate accepts an explicitly acknowledged Z.AI coding-plan target", async (t) => {
	const f = await delegateFixture(t);
	const file = join(f.profile, "poly.json");
	const policy = JSON.parse(readFileSync(file, "utf8"));
	policy.zaiCodingPlan = true;
	writeFileSync(file, JSON.stringify(policy));
	const r = await f.run(["--model", "zai/fixture", "Task"]);
	assert.equal(r.code, 0, r.stderr);
	assert.deepEqual(f.calls().at(-1), ["agent", "prompt", "w2:p3", "Task"]);
});

test("delegate refuses unsafe returned checkout paths before sending terminal input", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(
		f.config,
		JSON.stringify({ checkout: join(f.root, "bad'checkout"), state: "idle" }),
	);
	const r = await f.run(["--model", "openai-codex/fixture", "--worktree", "branch", "Task"]);
	assert.equal(r.code, 1);
	assert.match(r.stderr, /apostrophe/i);
	assert.equal(f.calls().length, 1);
	assert.ok(!existsSync(join(f.profile, "delegates")));
});

test("delegate wait without a timeout retains a 540-second deadline", async (t) => {
	const f = await delegateFixture(t);
	const started = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(started.code, 0, started.stderr);
	const id = started.stdout.trim();
	for (const key of ["HERDR_ENV", "HERDR_PANE_ID", "HERDR_SOCKET_PATH"]) {
		const saved = process.env[key];
		process.env[key] = f.env[key];
		t.after(() => {
			if (saved === undefined) delete process.env[key];
			else process.env[key] = saved;
		});
	}
	let reads = 0;
	t.mock.method(Date, "now", () => (reads++ === 0 ? 0 : 539950));
	const stop = new Error("Stop after observing the remaining deadline");
	t.mock.method(timers, "setTimeout", (milliseconds: number) => {
		assert.equal(milliseconds, 50, "At 539950ms the default wait must have exactly 50ms left");
		throw stop;
	});
	syncBuiltinESMExports();
	t.after(() => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	});
	await assert.rejects(
		main(["delegate", "wait", id, "--profile", f.profile]),
		(error) => error === stop,
	);
	assert.equal(reads, 2);
	assert.equal(
		f.calls().length,
		4,
		"Observing the deadline must not call Herdr or submit another task",
	);
});

test("delegate refuses a split that returns the calling pane without sending terminal input", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(f.config, JSON.stringify({ checkout: f.checkout, state: "idle", pane: "w1:p1" }));
	const result = await f.run(["--model", "openai-codex/fixture", "Task"]);
	assert.equal(result.code, 1, result.stderr);
	assert.match(result.stderr, /Herdr returned the calling pane instead of a new pane/);
	assert.deepEqual(f.calls(), [
		["pane", "split", "--current", "--direction", "right", "--no-focus", "--cwd", f.root],
	]);
	assert.ok(!existsSync(join(f.profile, "delegates")));
});

for (const timing of ["before waiting", "during polling"]) {
	test(`delegate wait names an unsafe result directory replaced ${timing} without reading its target`, async (t) => {
		const f = await delegateFixture(t);
		const started = await f.run(["--model", "openai-codex/fixture", "Task"]);
		assert.equal(started.code, 0, started.stderr);
		const id = started.stdout.trim();
		const dir = join(f.profile, "delegates", id);
		const outside = join(f.root, "outside-answer");
		mkdirSync(outside);
		writeFileSync(join(outside, "record.json"), readFileSync(join(dir, "record.json")));
		writeFileSync(join(outside, "result.txt"), "OUTSIDE_ANSWER_MUST_NOT_BE_READ");
		for (const key of ["HERDR_ENV", "HERDR_PANE_ID", "HERDR_SOCKET_PATH"]) {
			const saved = process.env[key];
			process.env[key] = f.env[key];
			t.after(() => {
				if (saved === undefined) delete process.env[key];
				else process.env[key] = saved;
			});
		}
		let replaced = false;
		const replace = () => {
			rmSync(dir, { recursive: true });
			symlinkSync(outside, dir, "dir");
			replaced = true;
		};
		const unsafeReads: string[] = [];
		const originalRead = fs.readFileSync;
		t.mock.method(fs, "readFileSync", ((path: any, options: any) => {
			if (replaced && String(path).startsWith(dir + "/")) unsafeReads.push(String(path));
			return originalRead(path, options);
		}) as typeof fs.readFileSync);
		const output: string[] = [];
		t.mock.method(console, "error", (message: string) => output.push(message));
		t.mock.method(console, "log", (message: string) => output.push(message));
		const previousExit = process.exitCode;
		t.after(() => {
			process.exitCode = previousExit;
		});
		if (timing === "before waiting") replace();
		else
			t.mock.method(timers, "setTimeout", async () => {
				replace();
			});
		syncBuiltinESMExports();
		t.after(() => {
			t.mock.restoreAll();
			syncBuiltinESMExports();
		});
		await runCli(["delegate", "wait", id, "--profile", f.profile]);
		assert.equal(process.exitCode, 1);
		assert.match(output.join("\n"), new RegExp(`Delegate ${id} result path is unsafe`));
		assert.doesNotMatch(output.join("\n"), /OUTSIDE_ANSWER_MUST_NOT_BE_READ/);
		assert.ok(!output.join("\n").includes(outside));
		assert.deepEqual(
			unsafeReads,
			[],
			"Wait must not read metadata or answers through the replaced directory",
		);
		assert.equal(f.calls().length, 4, "Unsafe wait must not call Herdr again");
	});
}

test("delegate starts a native target under an ask ceiling and records the parent level", async (t) => {
	const f = await delegateFixture(t);
	const dir = join(f.profile, "delegates");
	mkdirSync(dir);
	writeFileSync(
		parentStateFile(f.profile, f.env.HERDR_SOCKET_PATH!),
		JSON.stringify({ pid: process.pid, provider: "claude-acp", level: "ask" }),
	);
	const result = await f.run(["--model", "openai-codex/fixture", "say hello"]);
	assert.equal(result.code, 0, result.stderr);
	const record = JSON.parse(readFileSync(join(dir, result.stdout.trim(), "record.json"), "utf8"));
	assert.equal(record.model, "openai-codex/fixture");
	assert.equal(record.ceiling, "ask");
	assert.deepEqual(f.calls().at(-1), ["agent", "prompt", record.pane, "say hello"]);
});

for (const kind of ["missing", "managed-missing", "malformed", "symlink", "outside"]) {
	test(`delegate parent permission state ${kind} is handled before creating a pane`, async (t) => {
		const f = await delegateFixture(t),
			dir = join(f.profile, "delegates");
		mkdirSync(dir);
		// A managed Poly parent passes PI_POLY_LAUNCH to its tool calls; a plain shell does not.
		if (kind === "managed-missing") f.env.PI_POLY_LAUNCH = "4242";
		const file = parentStateFile(f.profile, f.env.HERDR_SOCKET_PATH!);
		if (kind === "malformed")
			writeFileSync(file, JSON.stringify({ pid: "wrong", provider: "claude-acp", level: "auto" }));
		if (kind === "symlink") {
			const outside = join(f.root, "outside.json");
			writeFileSync(
				outside,
				JSON.stringify({ pid: process.pid, provider: "claude-acp", level: "full" }),
			);
			symlinkSync(outside, file);
		}
		if (kind === "outside") f.env.HERDR_PANE_ID = "../outside";
		const result = await f.run(["--model", "openai-codex/fixture", "hello"]);
		if (kind === "missing") {
			assert.equal(result.code, 0, result.stderr);
			const record = JSON.parse(
				readFileSync(join(dir, result.stdout.trim(), "record.json"), "utf8"),
			);
			assert.equal(record.ceiling, "full");
		} else {
			assert.equal(result.code, 1, result.stdout);
			assert.match(result.stderr, /Parent permission state is missing, unsafe or invalid/);
			assert.deepEqual(f.calls(), []);
		}
	});
}

const serverId = (socket: string | undefined) =>
	createHash("sha256")
		.update(socket || "")
		.digest("hex");

function fixtureRecord(
	profile: string,
	id: string,
	pane: string,
	extra: Record<string, unknown> = {},
) {
	const dir = join(profile, "delegates", id);
	mkdirSync(dir, { recursive: true });
	const record = {
		id,
		pane,
		model: "claude-acp/fixture",
		resultPath: join(dir, "result.txt"),
		...extra,
	};
	writeFileSync(join(dir, "record.json"), JSON.stringify(record));
	return record;
}

test("delegate list includes finished, running and old records while skipping unsafe records", async (t) => {
	const f = await delegateFixture(t);
	const done = fixtureRecord(f.profile, "11111111-1111-4111-8111-111111111111", "w2:p1", {
		parent: "w1:p1",
		startedAt: "2026-12-02T12:00:00.000Z",
		ceiling: "ask",
	});
	writeFileSync(done.resultPath, "done");
	const running = fixtureRecord(f.profile, "22222222-2222-4222-8222-222222222222", "w2:p2", {
		parent: "w1:p1",
		startedAt: "2026-12-02T12:01:00.000Z",
	});
	const old = fixtureRecord(f.profile, "33333333-3333-4333-8333-333333333333", "w2:p3");
	const elsewhere = fixtureRecord(f.profile, "66666666-6666-4666-8666-666666666666", "w2:p2", {
		server: serverId("/another/herdr.sock"),
	});
	fixtureRecord(f.profile, "44444444-4444-4444-8444-444444444444", "w2:p4", {
		resultPath: "/outside/refused",
	});
	const linked = fixtureRecord(f.profile, "77777777-7777-4777-8777-777777777777", "w2:p5");
	fs.symlinkSync(done.resultPath, join(dirname(linked.resultPath), "outcome.json"));
	writeFileSync(
		f.config,
		JSON.stringify({
			byPane: {
				"w2:p1": { state: "idle" },
				"w2:p2": { state: "working" },
				"w2:p3": { fail: true },
			},
		}),
	);
	const result = await f.run(["list"]);
	assert.equal(result.code, 0, result.stderr);
	assert.match(
		result.stdout,
		new RegExp(
			`${done.id}.*claude-acp/fixture.*w2:p1.*w1:p1.*2026-12-02T12:00:00.000Z.*result yes.*idle`,
		),
	);
	assert.match(result.stdout, new RegExp(`${running.id}.*result no.*working`));
	assert.match(
		result.stdout,
		new RegExp(`${old.id}.*parent unknown.*started unknown.*result no.*unavailable`),
	);
	assert.match(result.stdout, new RegExp(`${elsewhere.id}.*result no \\| another Herdr server`));
	assert.doesNotMatch(result.stdout, /44444444|77777777/);
	assert.deepEqual(f.calls(), [
		["agent", "get", "w2:p1"],
		["agent", "get", "w2:p2"],
		["agent", "get", "w2:p3"],
	]);
});

const CANCEL_ID = "55555555-5555-4555-8555-555555555555";
const GET = ["agent", "get", "w2:p1"];
const CANCEL_SCENARIOS: Record<
	string,
	{ server?: string; code: number; output: RegExp; calls: string[][]; agent?: string }
> = {
	running: {
		code: 0,
		output: /canceled.*w2:p1/,
		calls: [GET, ["pane", "close", "w2:p1"]],
	},
	finished: { code: 0, output: /already finished/, calls: [] },
	unknown: { code: 1, output: /Delegate record is missing, unsafe or invalid/, calls: [] },
	"different-agent": {
		code: 1,
		agent: "claude",
		output: /no longer runs Poly; nothing was canceled/,
		calls: [GET],
	},
	"other-server": {
		server: "/another/herdr.sock",
		code: 1,
		output: new RegExp(
			`^Delegate ${CANCEL_ID} belongs to another Herdr server; cancel it from a pane on that server\\. Nothing was canceled\\.$`,
		),
		calls: [],
	},
	legacy: {
		server: "",
		code: 1,
		output: new RegExp(
			`^Delegate ${CANCEL_ID} has no Herdr server binding, so pane w2:p1 may belong to another server\\. Close it in Herdr yourself; nothing was canceled\\.$`,
		),
		calls: [],
	},
};

for (const [scenario, expected] of Object.entries(CANCEL_SCENARIOS)) {
	test(`delegate cancel ${scenario} acts only on an unfinished Poly pane on this server`, async (t) => {
		const f = await delegateFixture(t);
		const server =
			expected.server === undefined
				? serverId(f.env.HERDR_SOCKET_PATH)
				: expected.server && serverId(expected.server);
		const record = fixtureRecord(f.profile, CANCEL_ID, "w2:p1", { server: server || undefined });
		if (scenario === "finished") writeFileSync(record.resultPath, "finished");
		if (scenario === "unknown") rmSync(dirname(record.resultPath), { recursive: true });
		writeFileSync(f.config, JSON.stringify({ state: "working", agent: expected.agent ?? "pi" }));
		const result = await f.run(["cancel", CANCEL_ID]);
		assert.equal(result.code, expected.code, result.stderr);
		assert.match((expected.code ? result.stderr : result.stdout).trim(), expected.output);
		assert.deepEqual(f.calls(), expected.calls, "no Herdr request reaches an unrelated pane");
		const kept = existsSync(join(dirname(record.resultPath), "record.json"));
		assert.equal(kept, scenario !== "unknown");
		if (scenario === "finished") assert.equal(readFileSync(record.resultPath, "utf8"), "finished");
	});
}

test("generic ACP delegation is refused before records or Herdr commands", async (t) => {
	const f = await delegateFixture(t);
	const result = await f.run(["--model", "acp-local/default", "Task"]);
	assert.equal(result.code, 1);
	assert.match(result.stderr, /Generic ACP agents are not delegate targets/);
	assert.deepEqual(f.calls(), []);
	assert.equal(existsSync(join(f.profile, "delegates")), false);
});

test("delegate JSON distinguishes an accepted worktree task from an unsubmitted task offline", async (t) => {
	const f = await delegateFixture(t);
	const result = await f.run([
		"--model",
		"openai-codex/fixture",
		"--worktree",
		"fix/task",
		"--role",
		"journeyman",
		"Private task",
	]);
	assert.equal(result.code, 0, result.stderr);
	const id = result.stdout.trim();
	const dir = join(f.profile, "delegates", id);
	writeFileSync(join(dir, "result.txt"), "Private answer");
	writeFileSync(f.config, JSON.stringify({ state: "blocked" }));
	const blocked = await f.run(["--model", "openai-codex/fixture", "Another private task"]);
	assert.equal(blocked.code, 1);
	const calls = f.calls();
	delete f.env.HERDR_SOCKET_PATH;
	const listed = await f.run(["list", "--json"]);
	assert.equal(listed.code, 0, listed.stderr);
	const view = JSON.parse(listed.stdout);
	assert.equal(view.version, 1);
	assert.equal(view.delegates.length, 2);
	const accepted = view.delegates.find((item: any) => item.id === id);
	assert.equal(accepted.session, "/tmp/session.jsonl");
	assert.equal(accepted.role, "journeyman");
	assert.equal(accepted.project, f.root);
	assert.equal(accepted.checkout, f.checkout);
	assert.equal(accepted.branch, "fix/task");
	assert.equal(accepted.submission, "submitted");
	assert.equal(accepted.result, "yes");
	assert.equal(accepted.state, "offline");
	assert.equal(view.delegates.find((item: any) => item.id !== id).submission, "not-sent");
	assert.doesNotMatch(listed.stdout, /private|api\.sock|result\.txt/i);
	const answer = await f.run(["wait", id]);
	assert.match(answer.stdout, /Private answer/);
	assert.deepEqual(f.calls(), calls);
});

test("delegate preserves ambiguous delivery on Herdr prompt failure without retrying", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(f.config, JSON.stringify({ state: "idle", fail: "agent prompt" }));
	const result = await f.run(["--model", "openai-codex/fixture", "Secret"]);
	assert.equal(result.code, 1);
	assert.match(result.stderr, /delivery is uncertain/i);
	const listed = await f.run(["list", "--json"]);
	const [entry] = JSON.parse(listed.stdout).delegates;
	assert.equal(entry.submission, "uncertain");
	assert.ok(result.stderr.includes(entry.id));
	assert.equal(f.calls().filter(([a, b]) => a === "agent" && b === "prompt").length, 1);
});

test("delegate focus needs the original Poly delegate in this server's pane", async (t) => {
	const f = await delegateFixture(t);
	const server = serverId(f.env.HERDR_SOCKET_PATH);
	fixtureRecord(f.profile, CANCEL_ID, "w2:p1", { server, submission: "submitted" });
	const args = ["focus", CANCEL_ID];
	const state = join(f.profile, "delegates", `pane-${server}-w2-p1.json`);
	for (const delegate of ["different", CANCEL_ID]) {
		writeFileSync(state, JSON.stringify({ pid: process.pid, delegate }));
		const result = await f.run(args);
		assert.equal(result.code, delegate === CANCEL_ID ? 0 : 1, result.stderr);
	}
	assert.deepEqual(
		f.calls().filter((a: string[]) => a[1] === "focus"),
		[["agent", "focus", "w2:p1"]],
	);
	assert.ok(!f.calls().some((a: string[]) => a[1] === "prompt" || a[1] === "close"));
});

test("cancel refuses a replaced session and wait reports a confirmed close", async (t) => {
	const f = await delegateFixture(t);
	const server = serverId(f.env.HERDR_SOCKET_PATH);
	const record = fixtureRecord(f.profile, CANCEL_ID, "w2:p1", {
		server,
		submission: "submitted",
		terminal: "t1",
		session: "/tmp/previous.jsonl",
	});
	const state = join(f.profile, "delegates", `pane-${server}-w2-p1.json`);
	writeFileSync(state, JSON.stringify({ pid: process.pid, delegate: CANCEL_ID }));
	assert.equal((await f.run(["cancel", CANCEL_ID])).code, 1);
	assert.deepEqual(f.calls(), [GET]);
	writeFileSync(
		join(dirname(record.resultPath), "record.json"),
		JSON.stringify({ ...record, session: "/tmp/session.jsonl" }),
	);
	assert.equal((await f.run(["cancel", CANCEL_ID])).code, 0);
	const wait = await f.run(["wait", CANCEL_ID, "--timeout", "0.1"]);
	assert.equal(wait.code, 3);
	assert.match(wait.stderr, /canceled: pane-closed/);
	assert.deepEqual(f.calls(), [GET, GET, ["pane", "close", "w2:p1"]]);
});

test("delegate retains the child Pi session when Herdr omits it at startup", async (t) => {
	const f = await delegateFixture(t);
	const paneState = `pane-${serverId(f.env.HERDR_SOCKET_PATH)}-w2-p3.json`;
	const session = join(f.profile, "sessions", "task.jsonl");
	writeFileSync(f.config, JSON.stringify({ state: "idle", paneState, session }));
	const result = await f.run(["--model", "openai-codex/fixture", "Test"]);
	assert.equal(result.code, 0, result.stderr);
	const id = result.stdout.trim();
	assert.equal((await f.run(["focus", id])).code, 0);
	const path = join(f.profile, "delegates", paneState);
	writeFileSync(path, JSON.stringify({ delegate: id, pid: process.pid, session: "/other.jsonl" }));
	assert.equal((await f.run(["cancel", id])).code, 1);
	rmSync(path);
	delete f.env.HERDR_SOCKET_PATH;
	const listed = await f.run(["list", "--json"]);
	assert.equal(JSON.parse(listed.stdout).delegates[0].session, session);
});

test("delegate agent resolves a model preference and submits the role as task text only", async (t) => {
	const f = await delegateFixture(t);
	mkdirSync(join(f.profile, "agents"));
	writeFileSync(
		join(f.profile, "agents", "audit.md"),
		"---\nname: auditor\ndescription: Read evidence\nmodel: openai-codex/fixture\n---\nCheck $(false) literally.",
	);
	const args = ["--agent", "auditor", "Explain findings."];
	const changed = await f.run(["--agent-digest", "bad", ...args]);
	assert.equal(changed.code, 1);
	assert.deepEqual(f.calls(), []);
	const r = await f.run(args);
	assert.equal(r.code, 0, r.stderr);
	const submitted = f.calls().at(-1);
	assert.deepEqual(submitted.slice(0, 3), ["agent", "prompt", "w2:p3"]);
	assert.match(
		submitted[3],
		/auditor[\s\S]*Check \$\(false\) literally\.[\s\S]*Explain findings\./,
	);
	assert.doesNotMatch(f.calls()[1][3], /Check|Explain/);
	const record = readFileSync(join(f.profile, "delegates", r.stdout.trim(), "record.json"), "utf8");
	assert.equal(JSON.parse(record).model, "openai-codex/fixture");
	assert.doesNotMatch(record, /Check|Explain/);
	const data = JSON.parse(record);
	assert.equal(data.specialist.name, "auditor");
	assert.equal(data.specialist.file, "audit.md");
	assert.match(data.specialist.sha256, /^[a-f0-9]{64}$/);
	rmSync(join(f.profile, "agents", "audit.md"));
	delete f.env.HERDR_SOCKET_PATH;
	const list = await f.run(["list", "--json"]);
	assert.deepEqual(JSON.parse(list.stdout).delegates[0].specialist, data.specialist);
	assert.doesNotMatch(list.stdout, /Check|Explain/);
});

test("delegate refuses incompatible specialist policy before dispatch and checks the native child", async (t) => {
	const f = await delegateFixture(t);
	mkdirSync(join(f.profile, "agents"));
	const file = join(f.profile, "agents", "auditor.md");
	const set = (fields: string) =>
		writeFileSync(
			file,
			"---\nname: auditor\ndescription: Inspect changes\n" + fields + "\n---\nInspect evidence.",
		);
	const run = (target: string) => f.run(["--agent", "auditor", "--model", target, "Review."]);
	set("tools: read, grep");
	assert.match((await run("claude-acp/test")).stderr, /native Pi/);
	set("runner:\n  type: external-cli\n  command: ignored");
	assert.match((await run("openai-codex/fixture")).stderr, /pi-subagents/);
	set("tools: unknown");
	assert.equal((await run("openai-codex/fixture")).code, 1);
	assert.deepEqual(f.calls(), []);
	set("tools: read, grep");
	const r = await run("openai-codex/fixture");
	assert.equal(r.code, 1);
	assert.match(r.stderr, /tool limits/);
	assert.match(f.calls()[1][3], /--specialist-tools' 'read,grep'/);
	assert.ok(!f.calls().some((a) => a[1] === "prompt"));
});

test("a different active model prevents dispatch even without tool restrictions", async (t) => {
	const f = await delegateFixture(t);
	writeFileSync(f.config, JSON.stringify({ state: "idle", model: "openai-codex/other" }));
	const r = await f.run(["--model", "openai-codex/fixture", "Private task"]);
	assert.equal(r.code, 1);
	assert.match(r.stderr, /verify the delegate model/);
	assert.ok(!f.calls().some((a) => a[1] === "prompt"));
});

test("recovery locates one restored session without transferring result or cancellation authority", async (t) => {
	const f = await delegateFixture(t);
	const server = serverId(f.env.HERDR_SOCKET_PATH);
	const session = join(f.profile, "session.jsonl");
	writeFileSync(session, "{}");
	const record = fixtureRecord(f.profile, CANCEL_ID, "w2:p1", {
		server,
		submission: "submitted",
		piSession: session,
	});
	const list = async () => JSON.parse((await f.run(["list", "--json"])).stdout).delegates[0];
	assert.equal((await list()).recovery, "session-saved");
	const publish = (pane_id: string) => {
		writeFileSync(
			join(f.profile, "delegates", "pane-" + server + "-" + pane_id.replace(":", "-") + ".json"),
			JSON.stringify({ session, pid: process.pid }),
		);
		return { pane_id, terminal_id: "t1", agent: "pi", display_agent: "poly", agent_status: "idle" };
	};
	const restored = publish("w4:p5");
	writeFileSync(f.config, JSON.stringify({ agents: [restored], paneState: true }));
	const row = await list();
	assert.equal(row.recovery, "restored");
	assert.equal(row.restoredPane, "w4:p5");
	assert.equal((await f.run(["recover", CANCEL_ID])).code, 0);
	assert.deepEqual(f.calls().at(-1), ["agent", "focus", "w4:p5"]);
	writeFileSync(
		f.config,
		JSON.stringify({ agents: [restored, publish("w5:p6")], paneState: true }),
	);
	assert.equal((await list()).recovery, "ambiguous");
	assert.equal((await f.run(["recover", CANCEL_ID])).code, 1);
	assert.equal(existsSync(record.resultPath), false);
	assert.ok(!f.calls().some((a) => ["prompt", "close", "run"].includes(a[1])));
});

test("follow requires a confirmed answer and idle original pane and claims one successor", async (t) => {
	const f = await delegateFixture(t);
	const original = await f.run(["--model", "openai-codex/fixture", "Initial"]);
	assert.equal(original.code, 0, original.stderr);
	const id = original.stdout.trim();
	const follow = (task = "Explain the decision") => f.run(["follow", id, task]);
	assert.equal((await follow()).code, 1);
	const path = join(f.profile, "delegates", id, "result.txt");
	writeFileSync(path, "Initial response");
	for (const task of ["!touch something", "/reload", "api_key=fixture"]) {
		assert.equal((await follow(task)).code, 1);
	}
	writeFileSync(f.config, JSON.stringify({ state: "working" }));
	assert.equal((await follow()).code, 1);
	writeFileSync(f.config, JSON.stringify({ state: "idle" }));
	const response = await follow();
	assert.equal(response.code, 0, response.stderr);
	assert.equal((await follow()).code, 1);
	const successor = JSON.parse(
		readFileSync(join(f.profile, "delegates", response.stdout.trim(), "record.json"), "utf8"),
	);
	assert.equal(successor.previous, id);
	assert.equal(successor.launchId, id);
	assert.equal(successor.submission, "submitted");
	assert.equal(readFileSync(path, "utf8"), "Initial response");
	assert.deepEqual(
		f
			.calls()
			.filter((a) => a[1] === "prompt")
			.map((a) => a[3]),
		["Initial", "Explain the decision"],
	);
});

test("concurrent follow-ups expose only the claimed assignment to list and cancel", async (t) => {
	const f = await delegateFixture(t);
	const original = await f.run(["--model", "openai-codex/fixture", "Initial"]);
	assert.equal(original.code, 0, original.stderr);
	const id = original.stdout.trim();
	const root = join(f.profile, "delegates");
	writeFileSync(join(root, id, "result.txt"), "Initial answer");
	writeFileSync(f.config, JSON.stringify({ state: "idle", barrier: join(f.root, "ready") }));
	const attempts = await Promise.all(
		["First", "Second"].map((task) => f.run(["follow", id, task])),
	);
	assert.deepEqual(attempts.map((r) => r.code).sort(), [0, 1]);
	assert.match(attempts.find((r) => r.code === 1)!.stderr, /Could not claim/);
	const winner = attempts.find((r) => r.code === 0)!.stdout.trim();
	assert.equal(readFileSync(join(root, id, "next"), "utf8"), winner);
	const listed = JSON.parse((await f.run(["list", "--json"])).stdout).delegates;
	assert.deepEqual(listed.map((r: any) => r.id).sort(), [id, winner].sort());
	for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
		if (entry.isDirectory() && ![id, winner].includes(entry.name))
			assert.equal((await f.run(["cancel", entry.name])).code, 1);
	}
	assert.equal(f.calls().filter((a) => a[1] === "prompt").length, 2);
	assert.ok(!f.calls().some((a) => a[1] === "close"));
});

test("delegate changes preserves trailing spaces in the checkout name", async (t) => {
	const f = await delegateFixture(t);
	const checkout = f.checkout + " ";
	mkdirSync(checkout);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: checkout, encoding: "utf8" });
	git("init", "-q");
	git(
		"-c",
		"user.name=Fixture",
		"-c",
		"user.email=test@example.invalid",
		"commit",
		"--allow-empty",
		"--no-gpg-sign",
		"-qm",
		"base",
	);
	fixtureRecord(f.profile, CANCEL_ID, "w2:p3", {
		checkout,
		baseRevision: git("rev-parse", "HEAD").trim(),
	});
	writeFileSync(join(checkout, "correct.txt"), "");
	const result = await f.run(["changes", CANCEL_ID, "--json"]);
	assert.equal(result.code, 0, result.stderr);
	assert.deepEqual(JSON.parse(result.stdout).untracked, ["correct.txt"]);
});

test("delegate changes compares the real checkout to its recorded base offline without exposing contents", async (t) => {
	const f = await delegateFixture(t);
	const git = (...args: string[]) => {
		const r = spawnSync(
			"git",
			["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", ...args],
			{ cwd: f.checkout, encoding: "utf8" },
		);
		assert.equal(r.status, 0, r.stderr);
		return r.stdout.trim();
	};
	git("init", "-q");
	const file = join(f.checkout, "tracked.txt");
	writeFileSync(file, "old\n");
	git("add", "tracked.txt");
	git("commit", "-qm", "initial");
	const base = git("rev-parse", "HEAD");
	writeFileSync(join(f.checkout, "existing"), "preexisting");
	const started = await f.run([
		"--model",
		"openai-codex/fixture",
		"--worktree",
		"feature",
		"Inspect",
	]);
	assert.equal(started.code, 0, started.stderr);
	const id = started.stdout.trim();
	writeFileSync(file, "secret contents\n");
	git("add", "tracked.txt");
	writeFileSync(file, "secret contents\nmore\n");
	writeFileSync(join(f.checkout, "new\nfile"), "private");
	delete f.env.HERDR_SOCKET_PATH;
	const changes = await f.run(["changes", id, "--json"]);
	assert.equal(changes.code, 0, changes.stderr);
	assert.deepEqual(JSON.parse(changes.stdout), {
		baseRevision: base,
		dirtyAtStart: true,
		files: [{ path: "tracked.txt", added: 2, deleted: 1 }],
		untracked: ["existing", "new\nfile"],
	});
	const summary = await f.run(["changes", id]);
	assert.match(summary.stdout, /already had changes/);
	assert.match(summary.stdout, /new\\nfile/);
	assert.doesNotMatch(summary.stdout, /secret contents|private/);
});

test("review links an answered assignment and uses its checkout without forwarding private text", async (t) => {
	const f = await delegateFixture(t);
	const source = fixtureRecord(f.profile, CANCEL_ID, "w2:p1", {
		project: f.root,
		checkout: f.checkout,
	});
	const run = (...flags: string[]) =>
		f.run(["--model", "openai-codex/fixture", ...flags, "Inspect changes"]);
	assert.equal((await run("--review-of", source.id)).code, 1);
	writeFileSync(source.resultPath, "Private response");
	assert.equal((await run("--review-of", source.id, "--worktree", "other")).code, 1);
	assert.deepEqual(f.calls(), []);
	const review = await run("--review-of", source.id);
	assert.equal(review.code, 0, review.stderr);
	assert.equal(f.calls()[0].at(-1), f.checkout);
	assert.doesNotMatch(JSON.stringify(f.calls()), /Private response/);
	const child = await run("--parent", review.stdout.trim());
	assert.equal(child.code, 0, child.stderr);
	delete f.env.HERDR_SOCKET_PATH;
	const rows = JSON.parse((await f.run(["list", "--json"])).stdout).delegates;
	const link = (id: string) => rows.find((r: any) => r.id === id.trim()).assignment;
	assert.deepEqual(link(review.stdout), { id: source.id, kind: "review" });
	assert.deepEqual(link(child.stdout), { id: review.stdout.trim(), kind: "child" });
});
