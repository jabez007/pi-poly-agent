import { checkoutBase, delegateChanges, formatChanges } from "../src/delegate-changes.ts";
import {
	DelegateError,
	herdr,
	checkedWaitPath,
	verifyFollowUp,
	nextAssignmentPath,
	verifiedChildSession,
	delegateTaskDigest,
	verifySpecialistTools,
	readDelegate,
	saveSubmission,
	cancelDelegate,
	focusDelegate,
	delegateOutcomePath,
	readDelegateOutcome,
	herdrServerId,
	type DelegateRecord,
} from "../src/herdr-resume.ts";
import { specialistLaunch } from "../src/specialist-tools.ts";
import {
	DELEGATE_ROLE,
	validateTask,
	delegateState,
	delegateSummaries,
	focusRestored,
} from "../src/delegates.ts";
import { randomUUID } from "node:crypto";
import {
	DEPENDENCY_PINS as VERSIONS,
	dependencyDirectory,
	installedVersion,
} from "../src/client-info.ts";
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
	isGenericAcpProvider,
	AcpConfigurationError,
	delegationProvider,
	assertInvocationEnvironment,
	assertRequest,
} from "../src/policy.ts";
import {
	ProfileMoveRequired,
	ResourceTrustRequired,
	assertInteractiveResourceTrust,
	trustInteractiveResources,
	validateProjectSafetySettings,
} from "../src/profile.ts";
import { doctor } from "../src/doctor.ts";
import { launchResumeEnvironment, NO_POLY_LAUNCH } from "../src/herdr-resume.ts";
import { spawn } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	bootstrap,
	defaultProfile,
	PROFILE,
	validateProfile,
	assertSafeProfile,
} from "../src/profile.ts";
import { conflictingEnvironment, providerStatus, claudeMode } from "../src/policy.ts";
import { discoverMemPalace } from "../src/memory.ts";
import { describeRuntimes } from "../src/runtime-capabilities.ts";
import { ExecutionError, runExecutionCommand } from "../src/one-shot.ts";

const ROOT = resolve(import.meta.dirname, "..");

export function assertNode(version = process.versions.node): void {
	const [major, minor] = version.split(".").map(Number);
	if (major < 22 || (major === 22 && minor < 19))
		throw new Error("Node >=22.19.0 is required. No installed runtime was changed.");
}

export function validateDependencies(): void {
	for (const [name, expected] of Object.entries(VERSIONS)) {
		if (installedVersion(name) !== expected)
			throw new Error(
				"Installed dependency differs from its pinned version; reinstall @jabez007/pi-poly-agent, or run npm ci --ignore-scripts in a checkout",
			);
	}
}

export function launchArguments(args: string[]): string[] {
	const specialist = specialistLaunch(args);
	args = specialist.args;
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
	return ["--offline", "-e", join(ROOT, "src/extension.ts"), ...accepted, ...specialist.flags];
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
	const explicit: { profile?: string; project?: string } = {};
	for (const name of ["profile", "project"] as const) {
		const flag = `--${name}`;
		const at = args.indexOf(flag);
		if (at < 0) continue;
		if (!args[at + 1] || args[at + 1].startsWith("--") || args.lastIndexOf(flag) !== at)
			throw new Error("Supply one explicit profile/project path");
		explicit[name] = resolve(args[at + 1]);
		assertSafeProfile(explicit[name]);
		args.splice(at, 2);
	}
	// Only look for the default when no --profile was given, so --profile can name a checkout profile.
	return {
		profile: explicit.profile ?? defaultProfile(),
		project: explicit.project ?? process.cwd(),
		args,
	};
}

function reportConfiguration(command: string, policy: ReturnType<typeof validateProfile>): boolean {
	if (command === "runtimes") {
		console.log(JSON.stringify({ version: 1, runtimes: describeRuntimes(policy) }, null, 2));
		return true;
	}
	if (command !== "validate") return false;
	reportValidation(policy);
	return true;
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
	if (command === "exec") {
		await runExecutionCommand(args.slice(1), profile, project);
		return;
	}
	const policy = validateProfile(profile);
	if (reportConfiguration(command, policy)) return;
	if (command !== "launch")
		throw new Error(
			"Commands: doctor, bootstrap, validate, runtimes, specialists, exec, launch, pi install/remove/list/config",
		);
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
	} else if (command === "specialists") {
		const { specialistCommand } = await import("../src/specialist-browser.ts");
		specialistCommand(profile, args.slice(1));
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
	const pi = dependencyDirectory("@earendil-works/pi-coding-agent");
	if (!pi) throw new Error("Pi is not installed; reinstall @jabez007/pi-poly-agent");
	const cli = join(pi, "dist/bundle/cli.js");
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

const DELEGATE_HELP = `poly delegate --model <provider/model> [--worktree <branch>] [--role <label>] "<task>"
poly delegate --agent <name> [--model <provider/model>] [--worktree <branch>] "<task>"
Use --parent <id> for a related assignment or --review-of <id> to review an answered assignment in its checkout. Neither flag copies text.
An agent loads profile instructions. An explicit model overrides the profile preference.
Creates a new Herdr pane, launches Poly and sends the task after native Pi is idle.
Targets: openai-codex, kimi-coding, zai, codex-acp, antigravity-acp, claude-acp; their existing policy checks apply.
Parent permission ceilings cap ACP startup modes. Native targets always ask before each Pi tool call.
Only panes created by this command receive input. A blocked startup needs your answer in that pane.
Prints a delegate ID immediately after submitting the task; it does not wait for the answer.
poly delegate wait <id> [--timeout <seconds>]
Waits for a settled answer file, not just an idle pane. Default timeout: 540 seconds.
From Claude Code, request a Bash timeout of 600000 ms for wait, or pass --timeout below the Bash timeout you use.
Timeout exits with code 2 and reports Herdr state; run wait again with the same ID.
A child turn that ends without an answer (error, cancel, limit or empty reply) exits with code 3.
poly delegate changes <id> [--json]
Compare the current checkout with the Git revision at assignment start.
poly delegate list [--json]
Lists submission, checkout, role, answer availability and live Herdr state. List and wait work offline.
A role labels a record only. It does not load instructions or change permissions.
poly delegate follow <id> "<task>"
Send a follow-up to the same idle session after its latest answer. Prints a new ID.
poly delegate recover <id>
Focus the unique restored Pi conversation without sending a task or changing ownership.
poly delegate focus <id>
Focus the original delegate pane through Herdr without sending input.
poly delegate cancel <id>
Closes an unfinished recorded pi/poly pane. Keeps records, results and worktrees; finished children are left alone.
Children cannot delegate. Run inside Herdr with the calling Poly profile in PI_POLY_PROFILE.
`;

async function delegateCommand(args: string[], profile: string, project: string): Promise<void> {
	if (args.length === 1 && args[0] === "--help") {
		console.log(DELEGATE_HELP);
		return;
	}
	assertNode();
	validateDependencies();
	if (!["wait", "list", "changes"].includes(args[0]) && !herdrEnvironment())
		throw new DelegateError("Delegation requires a Herdr pane and its environment.");
	if (process.env.PI_POLY_DELEGATE_RESULT)
		throw new DelegateError("A delegated child cannot start more children.");
	assertSafeProfile(profile);
	const inspect = new Map([
		["changes", showChanges],
		["list", listDelegates],
	]).get(args[0]);
	if (inspect) return inspect(profile, args.slice(1));
	const control = new Map<string, (profile: string, id: string) => Promise<string | void>>([
		["recover", focusRestored],
		["focus", focusDelegate],
		["cancel", cancelDelegate],
	]).get(args[0]);
	if (control) {
		if (args.length !== 2) throw new DelegateError("Usage: poly delegate " + args[0] + " <id>");
		const message = await control(profile, args[1]);
		if (message) console.log(message);
		return;
	}
	if (args[0] === "wait") {
		await waitDelegate(args.slice(1), profile);
		return;
	}
	if (args[0] === "follow") return followDelegate(args, profile);
	await startDelegate(args, profile, project);
}

async function showChanges(profile: string, args: string[]) {
	if (args.length !== 1 && !(args.length === 2 && args[1] === "--json"))
		throw new DelegateError("Usage: poly delegate changes <id> [--json]");
	const changes = await delegateChanges(readDelegate(profile, args[0]));
	console.log(args.length === 2 ? JSON.stringify(changes) : formatChanges(changes));
}

function delegateInput(args: string[]) {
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
	const role = take("--role");
	const agent = take("--agent");
	const digest = take("--agent-digest");
	const parent = take("--parent");
	const review = take("--review-of");
	if (role && !DELEGATE_ROLE.test(role))
		throw new DelegateError("Supply a short lowercase role label.");
	if ((!model && !agent) || rest.length !== 1 || !rest[0].trim() || rest[0].startsWith("--"))
		throw new DelegateError(
			'Usage: poly delegate --model <provider/model> [--worktree <branch>] [--role <label>] "<task>"',
		);
	return { model, branch, role, agent, digest, parent, review, task: rest[0] };
}

async function prepareDelegate(args: string[], profile: string) {
	const { agent, digest, model, ...task } = delegateInput(args);
	if ((agent && task.role) || (digest && !agent))
		throw new DelegateError("Choose either --agent or --role.");
	if (!agent) return { ...task, model: model!, specialist: undefined };
	const { resolveSpecialist, specialistDigest, specialistTask, SpecialistError } = await import(
		"../src/specialists.ts"
	);
	try {
		const specialist = resolveSpecialist(profile, agent);
		if (digest && specialistDigest(specialist) !== digest)
			throw new DelegateError("Specialist changed since preview. Review it again.");
		const target = model ?? specialist.model;
		if (!target) throw new DelegateError("Choose --model or configure a specialist model.");
		return {
			...task,
			model: target,
			role: specialist.name,
			specialist: {
				name: specialist.name,
				file: specialist.file,
				sha256: specialistDigest(specialist),
				tools: specialist.tools,
			},
			task: specialistTask(specialist, task.task, target),
		};
	} catch (error) {
		if (error instanceof SpecialistError) throw new DelegateError(error.message);
		throw error;
	}
}

function validateDelegate(
	input: Pick<Awaited<ReturnType<typeof prepareDelegate>>, "model" | "branch">,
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
	metadata: Pick<
		DelegateRecord,
		| "model"
		| "project"
		| "checkout"
		| "branch"
		| "role"
		| "specialist"
		| "baseRevision"
		| "dirtyAtStart"
		| "assignment"
		| "terminal"
		| "session"
		| "piSession"
		| "launchId"
		| "previous"
	>,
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
		...metadata,
		submission: "not-sent" as const,
		ceiling,
		parent: process.env.HERDR_PANE_ID!,
		startedAt: new Date().toISOString(),
		resultPath: join(dir, "result.txt"),
		server: herdrServerId(),
	};
	writeFileSync(join(dir, "record.json"), JSON.stringify(record) + "\n", {
		mode: 0o600,
		flag: "wx",
	});
	return record;
}

function relatedTask(
	profile: string,
	project: string,
	input: Pick<ReturnType<typeof delegateInput>, "parent" | "review" | "branch">,
) {
	const { parent, review, branch } = input;
	const id = parent ?? review;
	if (!id) return { project, checkout: project, assignment: undefined };
	if (review && [parent, branch].some(Boolean))
		throw new DelegateError("A review uses the original checkout. Omit --parent and --worktree.");
	const source = readDelegate(profile, id);
	if (!source.project || !source.checkout || ![source.checkout, source.project].includes(project))
		throw new DelegateError("Select the original project or checkout.");
	if (review && !existsSync(source.resultPath))
		throw new DelegateError("A review requires a completed answer.");
	return {
		project: source.project,
		checkout: review ? source.checkout : project,
		assignment: { id, kind: review ? ("review" as const) : ("child" as const) },
	};
}

async function startDelegate(args: string[], profile: string, project: string): Promise<void> {
	const input = await prepareDelegate(args, profile);
	const related = relatedTask(profile, project, input);
	const checkout = related.checkout;
	validateDelegate(input, profile, checkout);
	let ceiling: PermissionLevel;
	try {
		const callerProfile = process.env.PI_POLY_PROFILE || process.env.PI_CODING_AGENT_DIR || profile;
		ceiling = parentPermissionLevel(
			callerProfile,
			process.env.HERDR_PANE_ID!,
			!!process.env.PI_POLY_LAUNCH,
		);
	} catch (error) {
		throw new DelegateError((error as Error).message);
	}
	const child = await createDelegatePane(checkout, input.branch);
	const record = newDelegateRecord(
		profile,
		child.pane,
		{
			model: input.model,
			project: related.project,
			assignment: related.assignment,
			checkout: child.project,
			...(await checkoutBase(child.project)),
			branch: input.branch,
			role: input.role,
			specialist: input.specialist,
		},
		ceiling,
	);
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
	const tools = input.specialist?.tools;
	if (tools) launch.push("--specialist-tools", tools.join(","));
	if (resolve(profile) !== PROFILE) launch.push("--profile", profile);
	// pane run types a shell command; agent prompt receives the task as a separate argv value.
	const shell = launch.map((arg) => "'" + arg.replaceAll("'", "'\\''") + "'").join(" ");
	await herdr(["pane", "run", record.pane, shell]);
	await awaitDelegateIdle(record);
	if (tools) verifySpecialistTools(profile, record, tools);
	record.piSession = verifiedChildSession(profile, record);
	await submitAssignment(profile, record, input.task);
}

async function followDelegate(args: string[], profile: string) {
	const task = args[2];
	if (args.length !== 3 || !task.trim() || task.trimStart().startsWith("-"))
		throw new DelegateError("Supply one plain text follow-up.");
	validateTask(task);
	const prior = readDelegate(profile, args[1]);
	const caller = process.env.PI_POLY_PROFILE || process.env.PI_CODING_AGENT_DIR || profile;
	const ceiling = parentPermissionLevel(
		caller,
		process.env.HERDR_PANE_ID!,
		!!process.env.PI_POLY_LAUNCH,
	);
	const { model, project, checkout, branch, role, specialist, terminal, session, piSession } =
		prior;
	if (!checkout) throw new DelegateError("Missing original checkout.");
	validateDelegate({ model, branch: undefined }, profile, checkout);
	const base = await checkoutBase(checkout);
	await verifyFollowUp(profile, prior, ceiling);
	const next = newDelegateRecord(
		profile,
		prior.pane,
		{
			model,
			project,
			checkout,
			branch,
			role,
			specialist,
			assignment: prior.assignment,
			...base,
			terminal,
			session,
			piSession,
			launchId: prior.launchId ?? prior.id,
			previous: prior.id,
		},
		prior.ceiling!,
	);
	// Claim exactly one successor even if two operators act on the same snapshot.
	try {
		writeFileSync(nextAssignmentPath(profile, prior), next.id, { flag: "wx", mode: 0o600 });
	} catch {
		throw new DelegateError("Could not claim this follow-up. Inspect the latest assignment.");
	}
	await submitAssignment(profile, next, task);
}

async function submitAssignment(profile: string, record: DelegateRecord, task: string) {
	record.taskDigest = delegateTaskDigest(record.id, task);
	// After dispatch begins even a timeout can mean Herdr delivered the task.
	saveSubmission(profile, record, "uncertain");
	try {
		await herdr(["agent", "prompt", record.pane, task]);
		saveSubmission(profile, record, "submitted");
	} catch {
		throw new DelegateError(
			`Delegate ${record.id} delivery is uncertain. Inspect pane ${record.pane} before retrying.`,
		);
	}
	console.log(record.id);
}

function captureHerdrIdentity(
	record: DelegateRecord,
	agent: { terminal_id?: string; agent_session?: { value?: string } },
) {
	if (typeof agent.terminal_id === "string") record.terminal = agent.terminal_id;
	const session = agent.agent_session?.value;
	if (typeof session === "string" && isAbsolute(session)) record.session = session;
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
		) {
			captureHerdrIdentity(record, agent);
			return;
		}
		await delay(Math.min(200, Math.max(0, deadline - Date.now())));
	}
	throw new DelegateError(
		`Delegate ${record.id} pane ${record.pane} did not become idle within 30 seconds. No task was sent.`,
	);
}

function recoveryLabel(row: { recovery?: string; restoredPane?: string }) {
	return row.recovery ? " | " + [row.recovery, row.restoredPane].filter(Boolean).join(" ") : "";
}

async function listDelegates(profile: string, args: string[]) {
	if (args.length && (args.length !== 1 || args[0] !== "--json"))
		throw new DelegateError("Usage: poly delegate list [--json]");
	const delegates = await delegateSummaries(profile);
	if (args.length) {
		console.log(JSON.stringify({ version: 1, delegates }, null, 2));
		return;
	}
	for (const r of delegates) {
		console.log(
			`Delegate ${r.id} | ${r.model} | ${r.pane} | parent ${r.parent || "unknown"} | started ${r.startedAt || "unknown"} | result ${r.result} | ${r.state} | ${r.submission} | ${r.specialist ? r.specialist.name + "@" + r.specialist.sha256.slice(0, 12) : r.role || "unassigned"} | ${r.checkout || "unknown"}${recoveryLabel(r)}${r.assignment ? " | " + r.assignment.kind + " of " + r.assignment.id : ""}`,
		);
	}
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
	const label = `Delegate ${record.id} | ${record.model} | ${record.pane}`;
	do {
		checkedWaitPath(profile, record.resultPath, record.id);
		if (existsSync(record.resultPath)) {
			console.log(label);
			console.log(readFileSync(record.resultPath, "utf8"));
			return;
		}
		const outcome = readDelegateOutcome(
			checkedWaitPath(profile, delegateOutcomePath(record.resultPath), record.id),
		);
		if (outcome) {
			const advice =
				outcome.reason === "pane-closed"
					? "The pane was closed. Inspect the retained checkout."
					: "Inspect the pane; if you continue the task there, run wait again with this ID.";
			console.error(
				`${label}: stopped without a successful answer (${outcome.status}: ${outcome.reason}). ${advice}`,
			);
			process.exitCode = 3;
			return;
		}
		await delay(Math.min(100, Math.max(0, deadline - Date.now())));
	} while (Date.now() < deadline);
	// The timeout remains retryable even when Herdr is unavailable.
	const state = await delegateState(record);
	console.error(`${label}: timed out; state ${state}. Run wait again with this ID.`);
	process.exitCode = 2;
}

/** Errors written for the user print as they are. Any other message may hold paths or secrets, so it is withheld. */
export function cliErrorMessage(error: unknown): string {
	return error instanceof AcpConfigurationError ||
		error instanceof ExecutionError ||
		error instanceof ResourceTrustRequired ||
		error instanceof ProfileMoveRequired ||
		error instanceof DelegateError
		? error.message
		: "Managed operation failed. Check Node >=22.19, the installed dependencies, profile configuration, and poly validate. Diagnostic values were withheld.";
}

export async function runCli(input: string[]): Promise<void> {
	await main(input).catch((error) => {
		console.error(cliErrorMessage(error));
		process.exitCode = 1;
	});
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	void runCli(process.argv.slice(2));
}
