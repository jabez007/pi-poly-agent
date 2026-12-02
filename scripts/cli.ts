import { randomUUID } from "node:crypto";
import { DEPENDENCY_PINS as VERSIONS } from "../src/client-info.ts";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { herdrEnvironment } from "../src/herdr.ts";
import {
	checkedDelegatePath,
	resumeProblem,
	parentPermissionLevel,
	type PermissionLevel,
} from "../src/herdr-resume.ts";
import {
	CODEX_ACP_PROVIDER,
	NATIVE_PROVIDERS,
	isGenericAcpProvider,
	AcpConfigurationError,
	delegationProvider,
	assertInvocationEnvironment,
	assertRequest,
} from "../src/policy.ts";
import {
	ResourceTrustRequired,
	assertInteractiveResourceTrust,
	trustInteractiveResources,
	validateProjectSafetySettings,
} from "../src/profile.ts";
import { doctor } from "../src/doctor.ts";
import { launchResumeEnvironment, NO_POLY_LAUNCH } from "../src/herdr-resume.ts";
import { execFile, spawn } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bootstrap, PROFILE, validateProfile, assertSafeProfile } from "../src/profile.ts";
import { conflictingEnvironment, providerStatus, claudeMode } from "../src/policy.ts";
import { discoverMemPalace } from "../src/memory.ts";

const ROOT = resolve(import.meta.dirname, "..");

export function assertNode(version = process.versions.node): void {
	const [major, minor] = version.split(".").map(Number);
	if (major < 22 || (major === 22 && minor < 19))
		throw new Error("Node >=22.19.0 is required. No installed runtime was changed.");
}

export function validateDependencies(): void {
	for (const [name, expected] of Object.entries(VERSIONS)) {
		const manifest = JSON.parse(
			readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8"),
		);
		if (manifest.version !== expected)
			throw new Error(
				"Installed dependency differs from its pinned version; run npm ci --ignore-scripts",
			);
	}
}

export function launchArguments(args: string[]): string[] {
	const result = args.indexOf("--delegate-result");
	if (result >= 0) args = args.filter((_arg, index) => index !== result && index !== result + 1);
	const accepted: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--continue" || arg === "--resume") {
			accepted.push(arg);
			continue;
		}

		if (arg === "--model" && /^[\w-]+\/[\w.:[\]-]+$/.test(args[i + 1] || "")) {
			accepted.push(arg, args[++i]);
			continue;
		}
		if (
			[
				"-e",
				"--extension",
				"--skill",
				"--prompt-template",
				"--theme",
				"--use-theme",
				"--session",
			].includes(arg) &&
			args[i + 1] &&
			!args[i + 1].startsWith("-")
		) {
			accepted.push(arg, args[++i]);
			continue;
		}
		if (["--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes"].includes(arg)) {
			accepted.push(arg);
			continue;
		}
		throw new Error(
			"Managed launch accepts session, model and native resource flags. Enter prompts inside Pi; automation modes are disabled.",
		);
	}
	return ["--offline", "-e", join(ROOT, "src/extension.ts"), ...accepted];
}

export function assertProjectConfiguration(cwd: string): void {
	validateProjectSafetySettings(cwd);
}

function reportValidation(policy: ReturnType<typeof validateProfile>): void {
	console.log(
		JSON.stringify(
			{
				dependencies: "pinned",
				node: process.versions.node,
				claude: providerStatus(`claude-${claudeMode(policy)}`, policy),
				google: providerStatus("antigravity-acp", policy),
				codex: providerStatus(CODEX_ACP_PROVIDER, policy),
				conflictingVariableNames: {
					claude: policy.claude.enabled ? conflictingEnvironment(process.env, "claude-acp") : [],
					google: policy.google.enabled
						? conflictingEnvironment(process.env, "antigravity-acp")
						: [],
					codex: policy.codex.enabled
						? conflictingEnvironment(process.env, CODEX_ACP_PROVIDER)
						: [],
				},
				mempalace: discoverMemPalace()
					? "installation found, not contacted"
					: "unavailable, optional",
			},
			null,
			2,
		),
	);
}
export function commandOptions(input: string[]) {
	const args = [...input];
	const options = {
		profile: input[0] === "delegate" ? process.env.PI_POLY_PROFILE || PROFILE : PROFILE,
		project: process.cwd(),
	};
	for (const name of ["profile", "project"] as const) {
		const flag = `--${name}`;
		const at = args.indexOf(flag);
		if (at < 0) continue;
		if (!args[at + 1] || args[at + 1].startsWith("--") || args.lastIndexOf(flag) !== at)
			throw new Error("Supply one explicit profile/project path");
		options[name] = resolve(args[at + 1]);
		assertSafeProfile(options[name]);
		args.splice(at, 2);
	}
	return { ...options, args };
}

export async function main(input: string[]): Promise<void> {
	const { args, profile, project } = commandOptions(input);
	const command = args[0] || "validate";
	if (command === "delegate") {
		await delegateCommand(args.slice(1), profile, project);
		return;
	}
	if (command === "doctor") {
		const report = await doctor(profile, project);
		console.log(JSON.stringify(report, null, 2));
		if (report.checks.some((c) => c.status === "error")) process.exitCode = 1;
		return;
	}
	assertNode();
	validateDependencies();
	if (await setupCommand(command, args, profile, project)) return;
	const policy = validateProfile(profile);
	if (command === "validate") {
		reportValidation(policy);
		return;
	}
	if (command !== "launch")
		throw new Error("Commands: doctor, bootstrap, validate, launch, pi install/remove/list/config");
	assertProjectConfiguration(project);
	if (!process.stdin.isTTY || !process.stdout.isTTY)
		throw new Error("Managed Pi launch requires an interactive terminal");
	const trusted = args.includes("--trust-native-resources");
	const launch = launchArguments(args.slice(1).filter((arg) => arg !== "--trust-native-resources"));
	if (trusted) trustInteractiveResources(profile);
	assertInteractiveResourceTrust(profile);
	await spawnPi(launch, profile, project, launchResumeEnvironment(input, profile));
}

async function setupCommand(
	command: string,
	args: string[],
	profile: string,
	project: string,
): Promise<boolean> {
	if (command === "bootstrap") {
		bootstrap(profile);
		console.log(
			`Isolated profile ready at ${profile}. Next: run doctor, then launch. No login or provider requests were made.`,
		);
	} else if (command === "pi") await runNativePi(args.slice(1), profile, project);
	else return false;
	return true;
}

/** Forward resource management to the pinned Pi CLI. Installation is an explicit trusted-code action. */
export async function runNativePi(
	args: string[],
	profile = PROFILE,
	project = process.cwd(),
): Promise<void> {
	if (!["install", "remove", "list", "config"].includes(args[0]))
		throw new Error("Native resource commands: pi install, remove, list, config");
	bootstrap(profile);
	if (["install", "config"].includes(args[0])) {
		console.log(
			"Native Pi resources run as trusted application code. Installation may run dependency scripts.",
		);
		trustInteractiveResources(profile);
	}
	await spawnPi(args, profile, project);
}
async function spawnPi(
	args: string[],
	profile: string,
	project: string,
	launchEnv: NodeJS.ProcessEnv = NO_POLY_LAUNCH,
): Promise<void> {
	const cli = join(ROOT, "node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js");
	const child = spawn(process.execPath, [cli, ...args], {
		stdio: "inherit",
		cwd: project,
		env: { ...process.env, ...launchEnv, PI_CODING_AGENT_DIR: profile, PI_POLY_PROFILE: profile },
	});
	const forward = (signal: NodeJS.Signals) => {
		if (child.exitCode === null) child.kill(signal);
	};
	const terminate = () => forward("SIGTERM");
	const interrupt = () => forward("SIGINT");
	process.on("SIGTERM", terminate);
	process.on("SIGINT", interrupt);
	await new Promise<void>((resolve, reject) => {
		child.once("error", () => reject(new Error("Pi could not start")));
		child.once("exit", (code) => {
			process.removeListener("SIGTERM", terminate);
			process.removeListener("SIGINT", interrupt);
			process.exitCode = code ?? 1;
			resolve();
		});
	});
}

class DelegateError extends Error {}

const DELEGATE_HELP = `poly delegate --model <provider/model> [--worktree <branch>] "<task>"
Creates a new Herdr pane, launches Poly and sends the task after native Pi is idle.
Targets: openai-codex, kimi-coding, zai, codex-acp, antigravity-acp, claude-acp; their existing policy checks apply.
Parent permission ceilings cap ACP startup modes. Native targets require full; Poly native panes use ask.
Only panes created by this command receive input. A blocked startup needs your answer in that pane.
Prints a delegate ID immediately after submitting the task; it does not wait for the answer.
poly delegate wait <id> [--timeout <seconds>]
Waits for a settled answer file, not just an idle pane. Default timeout: 540 seconds.
From Claude Code, request a Bash timeout of 600000 ms for wait, or pass --timeout below the Bash timeout you use.
Timeout exits with code 2 and reports Herdr state; run wait again with the same ID.
poly delegate list
Lists validated records with parent, start time, answer availability and live Herdr state.
poly delegate cancel <id>
Closes an unfinished recorded pi/poly pane. Keeps records, results and worktrees; finished children are left alone.
Children cannot delegate. Run inside Herdr with the calling Poly profile in PI_POLY_PROFILE.
`;

type DelegateRecord = {
	parent?: string;
	startedAt?: string;
	id: string;
	pane: string;
	model: string;
	resultPath: string;
	ceiling?: PermissionLevel;
};

async function delegateCommand(args: string[], profile: string, project: string): Promise<void> {
	if (args.length === 1 && args[0] === "--help") {
		console.log(DELEGATE_HELP);
		return;
	}
	assertNode();
	validateDependencies();
	if (!herdrEnvironment())
		throw new DelegateError("Delegation requires a Herdr pane and its environment.");
	if (process.env.PI_POLY_DELEGATE_RESULT)
		throw new DelegateError("A delegated child cannot start more children.");
	assertSafeProfile(profile);
	if (args[0] === "list") {
		if (args.length !== 1) throw new DelegateError("Usage: poly delegate list");
		await listDelegates(profile);
		return;
	}
	if (args[0] === "cancel") {
		if (args.length !== 2) throw new DelegateError("Usage: poly delegate cancel <id>");
		await cancelDelegate(profile, args[1]);
		return;
	}
	if (args[0] === "wait") {
		await waitDelegate(args.slice(1), profile);
		return;
	}
	await startDelegate(args, profile, project);
}

function delegateInput(args: string[]): { model: string; branch?: string; task: string } {
	const rest = [...args];
	const take = (flag: string) => {
		const at = rest.indexOf(flag);
		if (at < 0) return;
		if (rest.lastIndexOf(flag) !== at || !rest[at + 1] || rest[at + 1].startsWith("--"))
			throw new DelegateError(`Supply one value for ${flag}.`);
		return rest.splice(at, 2)[1];
	};
	const model = take("--model");
	const branch = take("--worktree");
	if (!model || rest.length !== 1 || !rest[0].trim() || rest[0].startsWith("--"))
		throw new DelegateError(
			'Usage: poly delegate --model <provider/model> [--worktree <branch>] "<task>"',
		);
	return { model, branch, task: rest[0] };
}

function validateDelegate(
	input: ReturnType<typeof delegateInput>,
	profile: string,
	project: string,
): void {
	const provider = input.model.split("/")[0];
	if (isGenericAcpProvider(provider))
		throw new DelegateError("Generic ACP agents are not delegate targets in this release.");
	if (!delegationProvider(provider) || !/^[\w-]+\/[\w.:[\]-]+$/.test(input.model))
		throw new DelegateError(
			"Delegate target must be native Codex, Kimi, Z.AI or an enabled Codex, Gemini or Claude ACP provider.",
		);
	const problem = resumeProblem([
		"poly",
		project,
		profile,
		...(input.branch ? [input.branch] : []),
	]);
	if (problem) throw new DelegateError(problem);
	const policy = validateProfile(profile);
	try {
		assertRequest(provider, policy);
		assertInvocationEnvironment(provider);
	} catch (error) {
		throw new DelegateError((error as Error).message);
	}
	if (provider === "kimi-coding" && process.env.KIMI_API_KEY && !policy.kimiApiKey)
		throw new DelegateError("Kimi API key use requires kimiApiKey in poly.json.");
	assertSafeProfile(project);
	assertProjectConfiguration(project);
}

async function herdr(args: string[], startup = false, timeout = 5000): Promise<any> {
	try {
		const result = await promisify(execFile)("herdr", args, {
			encoding: "utf8",
			timeout,
			killSignal: "SIGKILL",
			maxBuffer: 1024 * 1024,
		});
		// Herdr's pane run acknowledges success through its exit code alone.
		if (args.slice(0, 2).join(" ") === "pane run") return;
		const response = JSON.parse(result.stdout);
		if (response.error) {
			if (startup && response.error.code === "agent_not_found") return;
			throw new Error("Herdr error");
		}
		return response.result;
	} catch (error) {
		if (startup) {
			try {
				if (JSON.parse((error as any).stderr).error?.code === "agent_not_found") return;
			} catch {
				/* Await agent detection, not malformed responses. */
			}
		}
		throw new DelegateError("Herdr command failed; inspect the pane or server before retrying.");
	}
}

function paneIdentity(value: unknown): string {
	if (typeof value !== "string" || !/^w[0-9]+:p[0-9]+$/.test(value))
		throw new DelegateError("Herdr did not return a valid new pane ID.");
	if (value === process.env.HERDR_PANE_ID)
		throw new DelegateError("Herdr returned the calling pane instead of a new pane.");
	return value;
}

async function createDelegatePane(
	project: string,
	branch?: string,
): Promise<{ pane: string; project: string }> {
	if (!branch) {
		const result = await herdr([
			"pane",
			"split",
			"--current",
			"--direction",
			"right",
			"--no-focus",
			"--cwd",
			project,
		]);
		return { pane: paneIdentity(result?.pane?.pane_id), project };
	}
	const result = await herdr([
		"worktree",
		"create",
		"--cwd",
		project,
		"--branch",
		branch,
		"--no-focus",
	]);
	const checkout = result?.worktree?.path;
	if (typeof checkout !== "string" || !isAbsolute(checkout))
		throw new DelegateError("Herdr did not return an absolute worktree checkout path.");
	const problem = resumeProblem(["poly", checkout]);
	if (problem) throw new DelegateError(problem);
	return { pane: paneIdentity(result?.root_pane?.pane_id), project: checkout };
}

function newDelegateRecord(
	profile: string,
	pane: string,
	model: string,
	ceiling: PermissionLevel,
): DelegateRecord {
	const id = randomUUID();
	const root = join(profile, "delegates");
	const dir = checkedDelegatePath(profile, join(root, id));
	mkdirSync(root, { recursive: true, mode: 0o700 });
	mkdirSync(dir, { mode: 0o700 });
	const record = {
		id,
		pane,
		model,
		ceiling,
		parent: process.env.HERDR_PANE_ID!,
		startedAt: new Date().toISOString(),
		resultPath: join(dir, "result.txt"),
	};
	writeFileSync(join(dir, "record.json"), JSON.stringify(record) + "\n", {
		mode: 0o600,
		flag: "wx",
	});
	return record;
}

async function startDelegate(args: string[], profile: string, project: string): Promise<void> {
	const input = delegateInput(args);
	validateDelegate(input, profile, project);
	let ceiling: PermissionLevel;
	try {
		const callerProfile = process.env.PI_POLY_PROFILE || process.env.PI_CODING_AGENT_DIR || profile;
		ceiling = parentPermissionLevel(callerProfile, process.env.HERDR_PANE_ID!);
	} catch (error) {
		throw new DelegateError((error as Error).message);
	}
	if (
		ceiling !== "full" &&
		NATIVE_PROVIDERS.includes(input.model.split("/")[0] as (typeof NATIVE_PROVIDERS)[number])
	)
		throw new DelegateError(
			`Parent permission level ${ceiling} cannot start a native target. Native targets need a full caller outside Poly. Choose an ACP target or switch the parent permission mode to adjust its ACP ceiling.`,
		);
	const child = await createDelegatePane(project, input.branch);
	const record = newDelegateRecord(profile, child.pane, input.model, ceiling);
	const launch = [
		"poly",
		"launch",
		"--project",
		child.project,
		"--model",
		input.model,
		"--delegate-result",
		record.resultPath,
	];
	if (resolve(profile) !== PROFILE) launch.push("--profile", profile);
	// pane run types a shell command; agent prompt receives the task as a separate argv value.
	const shell = launch.map((arg) => "'" + arg.replaceAll("'", "'\\''") + "'").join(" ");
	await herdr(["pane", "run", record.pane, shell]);
	await awaitDelegateIdle(record);
	await herdr(["agent", "prompt", record.pane, input.task]);
	console.log(record.id);
}

async function awaitDelegateIdle(record: DelegateRecord): Promise<void> {
	const deadline = Date.now() + 30000;
	while (Date.now() < deadline) {
		const result = await herdr(
			["agent", "get", record.pane],
			true,
			Math.min(5000, deadline - Date.now()),
		);
		const agent = result?.agent;
		if (agent?.agent_status === "blocked")
			throw new DelegateError(
				`Delegate ${record.id} pane ${record.pane} is blocked; answer it there. No task was sent.`,
			);
		// Process detection can report idle before Pi initializes its editor and extensions.
		// Poly display metadata follows our session_start report, after the submit handler is ready.
		if (
			["pi", "poly"].includes(agent?.agent) &&
			agent.display_agent === "poly" &&
			agent.agent_status === "idle"
		)
			return;
		await delay(Math.min(200, Math.max(0, deadline - Date.now())));
	}
	throw new DelegateError(
		`Delegate ${record.id} pane ${record.pane} did not become idle within 30 seconds. No task was sent.`,
	);
}

function checkedWaitPath(profile: string, file: string, id: string): string {
	try {
		return checkedDelegatePath(profile, file);
	} catch {
		throw new DelegateError(`Delegate ${id} result path is unsafe.`);
	}
}

function readDelegate(profile: string, id: string): DelegateRecord {
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(id))
		throw new DelegateError("Supply a valid delegate ID.");
	try {
		const file = checkedWaitPath(profile, join(profile, "delegates", id, "record.json"), id);
		const record = JSON.parse(readFileSync(file, "utf8"));
		if (
			record.id !== id ||
			typeof record.model !== "string" ||
			!delegationProvider(record.model.split("/")[0]) ||
			record.resultPath !== join(profile, "delegates", id, "result.txt")
		)
			throw new Error("Invalid record");
		validateDelegateMetadata(record);
		// Records from earlier parents remain available for inspection and explicit cancellation.
		if (typeof record.pane !== "string" || !/^w[0-9]+:p[0-9]+$/.test(record.pane))
			throw new Error("Invalid pane");
		checkedWaitPath(profile, record.resultPath, id);
		return record;
	} catch (error) {
		if (error instanceof DelegateError) throw error;
		throw new DelegateError("Delegate record is missing, unsafe or invalid.");
	}
}

function validateDelegateMetadata(record: DelegateRecord): void {
	if (record.ceiling !== undefined && !["ask", "edits", "auto", "full"].includes(record.ceiling))
		throw new Error("Invalid ceiling");
	if (
		record.parent !== undefined &&
		(typeof record.parent !== "string" || !/^w[0-9]+:p[0-9]+$/.test(record.parent))
	)
		throw new Error("Invalid parent");
	if (
		record.startedAt !== undefined &&
		(typeof record.startedAt !== "string" || !Number.isFinite(Date.parse(record.startedAt)))
	)
		throw new Error("Invalid start time");
}

function delegateRecords(profile: string): DelegateRecord[] {
	try {
		const root = join(profile, "delegates");
		checkedDelegatePath(profile, join(root, ".records"));
		if (!existsSync(root)) return [];
		return readdirSync(root)
			.sort()
			.flatMap((id) => {
				try {
					return [readDelegate(profile, id)];
				} catch {
					return [];
				}
			});
	} catch {
		throw new DelegateError("Delegate records directory is unsafe or unreadable.");
	}
}

async function delegateState(record: DelegateRecord): Promise<string> {
	try {
		return String(
			(await herdr(["agent", "get", record.pane]))?.agent?.agent_status || "unavailable",
		);
	} catch {
		return "unavailable";
	}
}

async function listDelegates(profile: string): Promise<void> {
	for (const record of delegateRecords(profile)) {
		const result = existsSync(checkedWaitPath(profile, record.resultPath, record.id))
			? "yes"
			: "no";
		const state = await delegateState(record);
		console.log(
			`Delegate ${record.id} | ${record.model} | ${record.pane} | parent ${record.parent || "unknown"} | started ${record.startedAt || "unknown"} | result ${result} | ${state}`,
		);
	}
}

async function cancelDelegate(profile: string, id: string): Promise<void> {
	const record = readDelegate(profile, id);
	const finished = () => existsSync(checkedWaitPath(profile, record.resultPath, id));
	const reportFinished = () =>
		console.log(`Delegate ${id} already finished; pane ${record.pane} was left open.`);
	if (finished()) {
		reportFinished();
		return;
	}
	const agent = (await herdr(["agent", "get", record.pane]))?.agent;
	if (!["pi", "poly"].includes(agent?.agent))
		throw new DelegateError(
			`Delegate ${id} pane ${record.pane} no longer runs Poly; nothing was canceled.`,
		);
	if (finished()) {
		reportFinished();
		return;
	}
	// Closing stops a task even while a permission dialog owns Escape; it deletes no checkout.
	await herdr(["pane", "close", record.pane]);
	console.log(
		`Delegate ${id} canceled; closed pane ${record.pane}. Records, results and worktrees were kept.`,
	);
}

function delegateTimeout(args: string[]): number {
	if (!args.length) return 540;
	const seconds = Number(args[1]);
	if (args.length !== 2 || args[0] !== "--timeout" || !Number.isFinite(seconds) || seconds <= 0)
		throw new DelegateError("Supply a positive wait timeout in seconds.");
	return seconds;
}

async function waitDelegate(args: string[], profile: string): Promise<void> {
	const record = readDelegate(profile, args[0] || "");
	const deadline = Date.now() + delegateTimeout(args.slice(1)) * 1000;
	do {
		checkedWaitPath(profile, record.resultPath, record.id);
		if (existsSync(record.resultPath)) {
			console.log(`Delegate ${record.id} | ${record.model} | ${record.pane}`);
			console.log(readFileSync(record.resultPath, "utf8"));
			return;
		}
		await delay(Math.min(100, Math.max(0, deadline - Date.now())));
	} while (Date.now() < deadline);
	let state = "unavailable";
	try {
		state = String((await herdr(["agent", "get", record.pane]))?.agent?.agent_status || "unknown");
	} catch {
		/* Result-file timeout remains retryable if Herdr is unavailable. */
	}
	console.error(
		`Delegate ${record.id} | ${record.model} | ${record.pane}: timed out; state ${state}. Run wait again with this ID.`,
	);
	process.exitCode = 2;
}

export async function runCli(input: string[]): Promise<void> {
	await main(input).catch((error) => {
		console.error(
			error instanceof AcpConfigurationError ||
				error instanceof ResourceTrustRequired ||
				error instanceof DelegateError
				? error.message
				: "Managed operation failed. Check Node >=22.19, npm ci --ignore-scripts, profile configuration, and npm run validate. Diagnostic values were withheld.",
		);
		process.exitCode = 1;
	});
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	void runCli(process.argv.slice(2));
}
