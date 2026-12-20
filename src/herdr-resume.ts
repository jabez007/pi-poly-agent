import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readdirSync } from "node:fs";
import { delegationProvider } from "./policy.ts";
import {
	lstatSync,
	writeFileSync,
	renameSync,
	rmSync,
	readFileSync,
	existsSync,
	mkdirSync,
} from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import type {
	ExtensionAPI,
	ExtensionContext,
	MessageStartEvent,
} from "@earendil-works/pi-coding-agent";
import { basename, dirname, join, relative, resolve, isAbsolute } from "node:path";

import { specialistToolArgument, specialistTools } from "./specialist-tools.ts";
import { PROFILE } from "./profile.ts";

export const NO_POLY_LAUNCH = {
	PI_POLY_LAUNCH: "",
	PI_POLY_SPECIALIST_TOOLS: "",
	PI_POLY_DELEGATE_RESULT: "",
	PI_POLY_EXPLICIT_PROFILE: "",
	PI_POLY_TRUST_NATIVE_RESOURCES: "",
};

export function launchResumeEnvironment(input: string[], profile: string): NodeJS.ProcessEnv {
	return {
		PI_POLY_LAUNCH: String(process.pid),
		PI_POLY_SPECIALIST_TOOLS: specialistToolArgument(input),
		PI_POLY_DELEGATE_RESULT: delegateResultArgument(input, profile) || "",
		// A profile from --profile or PI_POLY_PROFILE must survive restoration in a fresh shell.
		PI_POLY_EXPLICIT_PROFILE: input.includes("--profile") || profile !== PROFILE ? profile : "",
		PI_POLY_TRUST_NATIVE_RESOURCES: input.includes("--trust-native-resources") ? "1" : "0",
	};
}

/** Herdr validates argv, not a shell command. Never interpolate a command string. */
export function resumeProblem(argv: string[]): string | undefined {
	if (!/^(?!-)[a-zA-Z0-9_.-]+$/.test(argv[0] || ""))
		return "Herdr resume requires a plain command name on PATH.";
	if (argv.some((arg) => /['\p{Cc}]/u.test(arg)))
		return "Herdr resume arguments cannot contain apostrophes or control characters.";
	if (argv.length > 64) return "Herdr resume allows at most 64 arguments.";
	if (argv.reduce((size, arg) => size + Buffer.byteLength(arg), 0) > 8192)
		return "Herdr resume arguments cannot exceed 8 KiB in total.";
}

export function polyResumeCommand(
	project: string,
	session: string | undefined,
	env: NodeJS.ProcessEnv = process.env,
): string[] | undefined {
	if (
		env.PI_POLY_LAUNCH !== String(process.ppid) ||
		!session ||
		!isAbsolute(session) ||
		!isAbsolute(project)
	)
		return;
	const argv = ["poly", "launch", "--project", project, "--session", session];
	if (env.PI_POLY_EXPLICIT_PROFILE) argv.push("--profile", env.PI_POLY_EXPLICIT_PROFILE);
	if (env.PI_POLY_TRUST_NATIVE_RESOURCES === "1") argv.push("--trust-native-resources");
	const tools = specialistTools(env);
	if (tools) argv.push("--specialist-tools", tools.join(","));
	if (!resumeProblem(argv)) return argv;
}

/** Result files are launch-scoped, not resume state. */
export function delegateResultArgument(input: string[], profile: string): string | undefined {
	const at = input.indexOf("--delegate-result");
	if (at < 0) return;
	if (input.lastIndexOf("--delegate-result") !== at || !input[at + 1])
		throw new Error("Supply one absolute delegate result path");
	return checkedDelegatePath(profile, input[at + 1]);
}

export function checkedDelegatePath(profile: string, file: string): string {
	const root = resolve(profile, "delegates");
	const path = resolve(file);
	const name = relative(root, path);
	if (!isAbsolute(file) || !name || name.startsWith("..") || isAbsolute(name))
		throw new Error("Delegate result must be inside the profile delegates directory");
	let part = path;
	while (part !== dirname(part)) {
		if (lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink())
			throw new Error("Delegate path must not contain symlinks");
		part = dirname(part);
	}
	return path;
}

export function delegateResultFromLaunch(env: NodeJS.ProcessEnv = process.env): string | undefined {
	return env.PI_POLY_LAUNCH === String(process.ppid)
		? env.PI_POLY_DELEGATE_RESULT || undefined
		: undefined;
}

export type DelegateOutcome = {
	status: "failed" | "canceled" | "incomplete";
	reason: "error" | "aborted" | "length" | "toolUse" | "no-answer" | "empty" | "pane-closed";
};

/** The outcome file sits beside result.txt and reports a settled turn that produced no answer. */
export function delegateOutcomePath(result: string): string {
	return join(dirname(result), "outcome.json");
}

export function readDelegateOutcome(file: string): DelegateOutcome | undefined {
	try {
		const value = JSON.parse(readFileSync(file, "utf8"));
		const statuses = ["failed", "canceled", "incomplete"];
		const reasons = ["error", "aborted", "length", "toolUse", "no-answer", "empty", "pane-closed"];
		if (statuses.includes(value?.status) && reasons.includes(value?.reason))
			return { status: value.status, reason: value.reason };
	} catch {
		/* A missing or unreadable outcome is not a settled failure. */
	}
}

type BranchEntry = ReturnType<ExtensionContext["sessionManager"]["getBranch"]>[number];

/**
 * The delegate's answer is the latest assistant text, only when that turn ended normally. A run
 * that was aborted or whose retry was canceled is canceled, although its last message says "error".
 */
export function settledDelegateTurn(
	branch: BranchEntry[],
	aborted = false,
): { answer: string } | DelegateOutcome | undefined {
	const turn = lastDelegateTurn(branch);
	if (turn && !("answer" in turn) && (aborted || retryCanceled(branch)))
		return { status: "canceled", reason: "aborted" };
	return turn;
}

/**
 * Before Pi waits to retry a failed attempt, it omits that attempt from model context. A retry
 * that ran replaces it as the last message, and Pi omits nothing when retries run out, so an omitted
 * last message means the retry was canceled. Escape calls abortRetry(), which leaves
 * agent_settled.aborted false.
 */
function retryCanceled(branch: BranchEntry[]): boolean {
	const last = branch.findLast((entry) => entry.type === "message");
	return branch.some(
		(entry) =>
			entry.type === "context_edit" && entry.replacement === null && entry.targetId === last?.id,
	);
}

function lastDelegateTurn(branch: BranchEntry[]): { answer: string } | DelegateOutcome | undefined {
	const last = branch.findLast((entry) => entry.type === "message");
	if (last?.type !== "message") return;
	const message = last.message;
	if (message.role !== "assistant") return { status: "incomplete", reason: "no-answer" };
	if (message.stopReason === "error") return { status: "failed", reason: "error" };
	if (message.stopReason === "aborted") return { status: "canceled", reason: "aborted" };
	if (message.stopReason === "length" || message.stopReason === "toolUse")
		return { status: "incomplete", reason: message.stopReason };
	const answer = message.content
		.filter((block) => block.type === "text")
		.map((block) => block.text)
		.join("\n");
	return answer.trim() ? { answer } : { status: "incomplete", reason: "empty" };
}

function writeDelegateFile(profile: string, file: string, text: string): void {
	const temporary = join(dirname(file), `.result-${randomUUID()}.tmp`);
	try {
		writeFileSync(temporary, text, { mode: 0o600, flag: "wx" });
		checkedDelegatePath(profile, file);
		renameSync(temporary, file);
	} finally {
		rmSync(temporary, { force: true });
	}
}

export function delegateTaskDigest(id: string, text: string): string {
	// Match Pi's interactive editor normalization without retaining the prompt.
	const rendered = text.replace(/\r\n?/g, "\n").replaceAll("\t", "    ").trim();
	return createHash("sha256")
		.update(id + "\n" + rendered)
		.digest("hex");
}

function matchesAssignment(
	record: DelegateRecord,
	context: ExtensionContext,
	message: MessageStartEvent["message"] | undefined,
) {
	if (record.submission !== "submitted" && record.submission !== "uncertain") return false;
	if (!record.piSession || record.piSession !== context.sessionManager.getSessionFile())
		return false;
	if (record.model !== context.model?.provider + "/" + context.model?.id) return false;
	if (message?.role !== "user") return false;
	const content = message.content;
	const text =
		typeof content === "string"
			? content
			: content.map((block) => (block.type === "text" ? block.text : "")).join("");
	return delegateTaskDigest(record.id, text) === record.taskDigest;
}

/**
 * The first successful answer belongs to the submitted task; later turns in the child pane do not
 * replace it. Until then, each settled turn without an answer records why, so wait can stop early.
 */
export function registerDelegateResult(pi: ExtensionAPI, profile: string): void {
	const requested = delegateResultFromLaunch();
	if (!requested) return;
	const id = basename(dirname(requested));
	// Direct --delegate-result paths predate assignment records.
	const tracked = /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(id);
	if (tracked && requested !== join(profile, "delegates", id, "result.txt")) return;
	const paths = (target = requested) => {
		const result = checkedDelegatePath(profile, target!);
		return { result, outcome: checkedDelegatePath(profile, delegateOutcomePath(result)) };
	};
	const clearFailure = (context: ExtensionContext, message?: MessageStartEvent["message"]) => {
		try {
			const record = tracked ? activeAssignment(profile, id) : undefined;
			if (record && !matchesAssignment(record, context, message)) return;
			const { result, outcome } = paths(record?.resultPath);
			if (!existsSync(result)) rmSync(outcome, { force: true });
		} catch {
			context.ui.notify(
				"Delegate outcome could not be reset in its approved directory.",
				"warning",
			);
		}
	};
	// At agent_start the branch still contains the previous prompt. Pi persists the
	// incoming user message only after the message_end extension hook.
	if (tracked) {
		pi.on("message_start", (event, context) => {
			if (event.message.role === "user") clearFailure(context, event.message);
		});
	} else pi.on("agent_start", (_event, context) => clearFailure(context));
	pi.on("agent_settled", async (event, context) => {
		try {
			const record = tracked ? activeAssignment(profile, id) : undefined;
			const { result, outcome } = paths(record?.resultPath);
			if (existsSync(result)) return;
			const branch = context.sessionManager.getBranch();
			if (record) {
				const user = branch.findLast(
					(entry) => entry.type === "message" && entry.message.role === "user",
				);
				if (user?.type !== "message" || !matchesAssignment(record, context, user.message)) return;
			}
			const settled = settledDelegateTurn(branch, event.aborted);
			if (!settled) return;
			if ("answer" in settled) {
				writeDelegateFile(profile, result, settled.answer);
				rmSync(outcome, { force: true });
			} else writeDelegateFile(profile, outcome, JSON.stringify(settled) + "\n");
		} catch {
			context.ui.notify(
				"Delegate answer could not be written to its approved result file.",
				"warning",
			);
		}
	});
}

export type PermissionLevel = "ask" | "edits" | "auto" | "full";
const LEVELS: readonly string[] = ["ask", "edits", "auto", "full"];

const MODE_LEVELS = new Map<string, Map<string, PermissionLevel>>([
	[
		"claude-acp",
		new Map([
			["acceptEdits", "edits"],
			["auto", "auto"],
		]),
	],
	[
		"antigravity-acp",
		new Map([
			["accept-edits", "edits"],
			["auto", "auto"],
		]),
	],
	["codex-acp", new Map([["workspace-write", "auto"]])],
]);

export function permissionLevel(provider: string, mode?: string): PermissionLevel {
	// Native targets start at ask regardless of the parent ceiling: Poly approves each Pi tool call.
	// Unknown modes also fail closed to ask.
	return MODE_LEVELS.get(provider)?.get(mode || "") ?? "ask";
}

/** Pane IDs are local to a Herdr server, so the socket path's hash identifies the server. */
export function herdrServerId(socket = process.env.HERDR_SOCKET_PATH): string {
	return createHash("sha256")
		.update(socket || "")
		.digest("hex");
}

function paneStatePath(profile: string, pane: string): string {
	if (!/^w[0-9]+:p[0-9]+$/.test(pane)) throw new Error("Invalid parent pane identity");
	return checkedDelegatePath(
		profile,
		join(profile, "delegates", `pane-${herdrServerId()}-${pane.replace(":", "-")}.json`),
	);
}

/**
 * A caller outside Poly has no pane state and keeps the "full" startup ceiling. A managed Poly
 * parent always publishes its state, so missing state there means the write failed.
 */
export function parentPermissionLevel(
	profile: string,
	pane: string,
	managedParent = false,
): PermissionLevel {
	try {
		const file = paneStatePath(profile, pane);
		if (!existsSync(file)) {
			if (managedParent) throw new Error("Missing managed parent state");
			return "full";
		}
		const state = JSON.parse(readFileSync(file, "utf8"));
		if (
			!Number.isSafeInteger(state.pid) ||
			state.pid <= 0 ||
			typeof state.provider !== "string" ||
			!state.provider ||
			!LEVELS.includes(state.level)
		)
			throw new Error("Invalid state");
		return state.level;
	} catch {
		throw new Error("Parent permission state is missing, unsafe or invalid.");
	}
}

export function delegateCeilingFromLaunch(): PermissionLevel | undefined {
	const result = delegateResultFromLaunch();
	if (!result) return;
	try {
		const profile = process.env.PI_POLY_PROFILE || process.env.PI_CODING_AGENT_DIR || PROFILE;
		checkedDelegatePath(profile, result);
		const file = checkedDelegatePath(profile, join(dirname(result), "record.json"));
		// Older launch-scoped result files and records predate permission ceilings.
		if (!existsSync(file)) return "full";
		const record = JSON.parse(readFileSync(file, "utf8"));
		if (record.resultPath !== result) throw new Error("Invalid result");
		if (record.ceiling === undefined) return "full";
		if (!LEVELS.includes(record.ceiling)) throw new Error("Invalid ceiling");
		return record.ceiling;
	} catch {
		throw new Error("Delegate permission record is missing, unsafe or invalid.");
	}
}

function specialistState(pi: ExtensionAPI, ctx: ExtensionContext) {
	return {
		model: ctx.model?.provider + "/" + ctx.model?.id,
		activeTools: specialistTools() ? pi.getActiveTools() : undefined,
	};
}

export function registerDelegatePermissions(
	pi: ExtensionAPI,
	profile: string,
	initialMode: (provider: string) => string | undefined,
): void {
	const pane =
		process.env.HERDR_ENV === "1" && process.env.HERDR_SOCKET_PATH && process.env.HERDR_PANE_ID;
	if (!pane) return;
	let context: ExtensionContext | undefined;
	let stopped = false;
	const result = delegateResultFromLaunch();
	const delegate = result && basename(dirname(result));
	const modes = new Map<string, string>();
	const publish = () => {
		if (stopped || !context) return;
		const provider = context.model?.provider || "unknown";
		let temporary: string | undefined;
		try {
			const file = paneStatePath(profile, pane);
			mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
			temporary = checkedDelegatePath(profile, join(dirname(file), `.pane-${randomUUID()}.tmp`));
			writeFileSync(
				temporary,
				JSON.stringify({
					pid: process.pid,
					delegate: delegate || undefined,
					...(delegate ? specialistState(pi, context) : {}),
					session: context.sessionManager?.getSessionFile?.(),
					provider,
					level: permissionLevel(provider, modes.get(provider) ?? initialMode(provider)),
				}) + "\n",
				{ mode: 0o600, flag: "wx" },
			);
			checkedDelegatePath(profile, file);
			renameSync(temporary, file);
		} catch {
			context.ui.notify("Delegate permission state could not be saved.", "error");
		} finally {
			if (temporary) rmSync(temporary, { force: true });
		}
	};
	const unsubscribe = pi.events?.on("poly:permission-mode", (data: unknown) => {
		const event = data as { provider: string; mode?: string };
		if (!event || typeof event.provider !== "string") return;
		if (event.mode) modes.set(event.provider, event.mode);
		else modes.delete(event.provider);
		publish();
	});
	pi.on("session_start", (_event, ctx) => {
		stopped = false;
		context = ctx;
		modes.clear();
		publish();
	});
	pi.on("model_select", (_event, ctx) => {
		context = ctx;
		publish();
	});
	pi.on("session_shutdown", () => {
		stopped = true;
		unsubscribe?.();
		try {
			rmSync(paneStatePath(profile, pane), { force: true });
		} catch {
			/* Never remove an unsafe path. */
		}
	});
}

export class DelegateError extends Error {}
export type DelegateRecord = {
	terminal?: string;
	session?: string;
	/** Pi supplies this before Herdr necessarily knows the session path. */
	piSession?: string;
	taskDigest?: string;
	launchId?: string;
	previous?: string;
	assignment?: { id: string; kind: "child" | "review" };
	project?: string;
	checkout?: string;
	baseRevision?: string;
	dirtyAtStart?: boolean;
	branch?: string;
	role?: string;
	specialist?: { name: string; file: string; sha256: string; tools?: string[] };
	submission?: "not-sent" | "uncertain" | "submitted";
	parent?: string;
	startedAt?: string;
	id: string;
	pane: string;
	model: string;
	resultPath: string;
	ceiling?: PermissionLevel;
	/** Hash of the Herdr socket path; records from before v0.18.1 have none. */
	server?: string;
};

/** "this" or "other" Herdr server, or "unknown" for a record without a server binding. */
export function delegateServer(record: DelegateRecord): "this" | "other" | "unknown" {
	if (!record.server) return "unknown";
	return record.server === herdrServerId() ? "this" : "other";
}

export async function herdr(args: string[], startup = false, timeout = 5000): Promise<any> {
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

export function checkedWaitPath(profile: string, file: string, id: string): string {
	try {
		return checkedDelegatePath(profile, file);
	} catch {
		throw new DelegateError(`Delegate ${id} result path is unsafe.`);
	}
}

export function readDelegate(profile: string, id: string): DelegateRecord {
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
		verifyFollowUpClaim(profile, record);
		if (record.specialist !== undefined) record.specialist = readSpecialist(record.specialist);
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

export function saveSubmission(
	profile: string,
	record: DelegateRecord,
	submission: NonNullable<DelegateRecord["submission"]>,
): void {
	validateSubmission(record);
	const file = checkedWaitPath(
		profile,
		join(profile, "delegates", record.id, "record.json"),
		record.id,
	);
	writeDelegateFile(profile, file, JSON.stringify({ ...record, submission }) + "\n");
}

function validDigest(value: unknown) {
	return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function validateSubmission(record: DelegateRecord): void {
	if (record.taskDigest !== undefined && !validDigest(record.taskDigest))
		throw new Error("Invalid task fingerprint");
	for (const value of [
		record.terminal,
		record.piSession,
		record.session,
		record.project,
		record.checkout,
		record.branch,
		record.role,
		record.model,
		record.startedAt,
	]) {
		if (value !== undefined && (typeof value !== "string" || /\p{Cc}/u.test(value)))
			throw new Error("Invalid delegate metadata");
	}
	for (const directory of [record.project, record.checkout]) {
		if (directory !== undefined && !isAbsolute(directory)) throw new Error("Invalid directory");
	}
	if (
		record.submission !== undefined &&
		!["not-sent", "uncertain", "submitted"].includes(record.submission)
	)
		throw new Error("Invalid submission");
}

function readSpecialist(value: NonNullable<DelegateRecord["specialist"]>) {
	const { name, file, sha256, tools } = value;
	if (typeof name !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(name))
		throw new Error("Invalid specialist");
	if (typeof file !== "string" || !/^[\w.-]+\.md$/.test(file))
		throw new Error("Invalid specialist source");
	if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256))
		throw new Error("Invalid fingerprint");
	if (tools !== undefined) {
		if (
			!Array.isArray(tools) ||
			tools.some((tool) => typeof tool !== "string" || tool.includes(","))
		)
			throw new Error("Invalid tools");
		specialistToolArgument(["--specialist-tools", tools.join(",")]);
	}
	return { name, file, sha256, tools };
}

function validateParent(record: DelegateRecord) {
	if (record.assignment === undefined) return;
	const { id, kind } = record.assignment;
	if (
		typeof id !== "string" ||
		!/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(id) ||
		id === record.id ||
		!["child", "review"].includes(kind)
	)
		throw new Error("Invalid parent assignment");
	record.assignment = { id, kind };
}

function validateAssignmentLinks(record: DelegateRecord) {
	validateParent(record);
	if (
		record.baseRevision !== undefined &&
		(typeof record.baseRevision !== "string" ||
			!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(record.baseRevision))
	)
		throw new Error("Invalid Git base");
	if (record.dirtyAtStart !== undefined && typeof record.dirtyAtStart !== "boolean")
		throw new Error("Invalid Git state");
	for (const id of [record.launchId, record.previous]) {
		if (id !== undefined && (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(id)))
			throw new Error("Invalid assignment link");
	}
}

function validateDelegateMetadata(record: DelegateRecord): void {
	validateAssignmentLinks(record);
	validateSubmission(record);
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
	if (
		record.server !== undefined &&
		(typeof record.server !== "string" || !/^[0-9a-f]{64}$/.test(record.server))
	)
		throw new Error("Invalid server");
}

export function delegateRecords(profile: string): DelegateRecord[] {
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

/** A restored conversation has a fresh launcher without authority over the old result. */
export function paneSession(profile: string, pane: string) {
	try {
		const state = JSON.parse(readFileSync(paneStatePath(profile, pane), "utf8"));
		if (
			!Number.isSafeInteger(state.pid) ||
			state.pid <= 0 ||
			typeof state.session !== "string" ||
			!isAbsolute(state.session)
		)
			return;
		process.kill(state.pid, 0);
		return { session: state.session as string, delegate: state.delegate as string | undefined };
	} catch {
		return;
	}
}

function delegatePaneState(profile: string, record: DelegateRecord) {
	const state = JSON.parse(readFileSync(paneStatePath(profile, record.pane), "utf8"));
	if (
		state.delegate !== (record.launchId ?? record.id) ||
		!Number.isSafeInteger(state.pid) ||
		state.pid <= 0
	)
		throw new DelegateError("The original delegate is unavailable.");
	process.kill(state.pid, 0);
	return state;
}

/** The pane must confirm the exact model and active tool set before receiving task text. */
export function verifySpecialistTools(profile: string, record: DelegateRecord, tools: string[]) {
	try {
		const state = delegatePaneState(profile, record);
		if (
			state.model === record.model &&
			Array.isArray(state.activeTools) &&
			state.activeTools.length === tools.length &&
			tools.every((name) => state.activeTools.includes(name))
		)
			return;
	} catch {
		// Missing state also means this may be an older launcher.
	}
	throw new DelegateError(
		"Cannot verify specialist tool limits in the child pane. No task was sent.",
	);
}

export function verifiedChildSession(profile: string, record: DelegateRecord): string {
	try {
		const state = delegatePaneState(profile, record);
		if (
			state.model === record.model &&
			typeof state.session === "string" &&
			isAbsolute(state.session)
		)
			return state.session;
	} catch {
		// Older launchers cannot confirm the active model.
	}
	throw new DelegateError("Cannot verify the delegate model and Pi session. No task was sent.");
}

export function changedSession(record: DelegateRecord, agent: any) {
	return Boolean(
		(record.terminal && record.terminal !== agent?.terminal_id) ||
			(record.session && record.session !== agent?.agent_session?.value),
	);
}

/** Only a matching live launcher may receive control requests for a new delegate. */
function assertOwner(profile: string, record: DelegateRecord, agent: any): void {
	try {
		const state = delegatePaneState(profile, record);
		if (
			(record.piSession && state.session !== record.piSession) ||
			agent?.pane_id !== record.pane ||
			changedSession(record, agent) ||
			agent.display_agent !== "poly" ||
			!["poly", "pi"].includes(agent.agent) ||
			record.pane === process.env.HERDR_PANE_ID
		)
			throw new Error();
	} catch {
		throw new DelegateError("Cannot verify the original Poly delegate. Inspect the pane in Herdr.");
	}
}

// A follow-up gains control of the pane only when its predecessor names it.
// This also excludes abandoned attempts left by earlier launches or a crash.
function verifyFollowUpClaim(profile: string, record: DelegateRecord) {
	if (!record.previous) return;
	const link = nextAssignmentPath(profile, { id: record.previous });
	if (readFileSync(link, "utf8") !== record.id) throw new Error("Unclaimed follow-up");
}

export function nextAssignmentPath(profile: string, record: Pick<DelegateRecord, "id">) {
	return checkedWaitPath(profile, join(profile, "delegates", record.id, "next"), record.id);
}

// Only the last accepted link in this launch can still receive a result.
function activeAssignment(profile: string, launch: string) {
	let record = readDelegate(profile, launch);
	const seen = new Set<string>();
	while (existsSync(nextAssignmentPath(profile, record))) {
		if (seen.has(record.id)) throw new Error("Circular assignment");
		seen.add(record.id);
		const next = readDelegate(profile, readFileSync(nextAssignmentPath(profile, record), "utf8"));
		if (
			next.launchId !== launch ||
			next.previous !== record.id ||
			next.piSession !== record.piSession
		)
			throw new Error("Invalid continuation");
		record = next;
	}
	return record;
}

function latestAnswer(profile: string, record: DelegateRecord) {
	return (
		record.submission === "submitted" &&
		record.taskDigest &&
		existsSync(record.resultPath) &&
		activeAssignment(profile, record.launchId ?? record.id).id === record.id
	);
}

export async function verifyFollowUp(
	profile: string,
	record: DelegateRecord,
	ceiling: PermissionLevel,
) {
	if (
		delegateServer(record) !== "this" ||
		record.parent !== process.env.HERDR_PANE_ID ||
		!record.ceiling ||
		LEVELS.indexOf(ceiling) < LEVELS.indexOf(record.ceiling)
	)
		throw new DelegateError("Follow up from the original parent with sufficient permissions.");
	if (!latestAnswer(profile, record))
		throw new DelegateError("Follow up only on the latest confirmed answer.");
	const agent = (await herdr(["agent", "get", record.pane]))?.agent;
	assertOwner(profile, record, agent);
	if (agent.agent_status !== "idle" || verifiedChildSession(profile, record) !== record.piSession)
		throw new DelegateError("The original session must be idle before a follow-up.");
	const tools = record.specialist?.tools;
	if (tools) verifySpecialistTools(profile, record, tools);
}

export async function focusDelegate(profile: string, id: string): Promise<void> {
	const record = readDelegate(profile, id);
	if (!herdrEnvironment() || delegateServer(record) !== "this" || !record.submission)
		throw new DelegateError("Focus requires a delegate launched on this Herdr server.");
	const agent = (await herdr(["agent", "get", record.pane]))?.agent;
	assertOwner(profile, record, agent);
	await herdr(["agent", "focus", record.pane]);
}

function recordClosure(profile: string, record: DelegateRecord) {
	try {
		const file = checkedWaitPath(profile, delegateOutcomePath(record.resultPath), record.id);
		writeDelegateFile(
			profile,
			file,
			JSON.stringify({ status: "canceled", reason: "pane-closed" }) + "\n",
		);
	} catch {
		throw new DelegateError(`Closed pane ${record.pane}, but could not save its cancellation.`);
	}
}

export async function cancelDelegate(profile: string, id: string, timeout = 5000): Promise<string> {
	const record = readDelegate(profile, id);
	const finished = () => existsSync(checkedWaitPath(profile, record.resultPath, id));
	const reportFinished = () =>
		`Delegate ${id} already finished; pane ${record.pane} was left open.`;
	if (finished()) {
		return reportFinished();
	}
	// A pane ID names a pane only on its own server; never close one that may be someone else's.
	const server = delegateServer(record);
	if (server === "unknown")
		throw new DelegateError(
			`Delegate ${id} has no Herdr server binding, so pane ${record.pane} may belong to another server. Close it in Herdr yourself; nothing was canceled.`,
		);
	if (server === "other")
		throw new DelegateError(
			`Delegate ${id} belongs to another Herdr server; cancel it from a pane on that server. Nothing was canceled.`,
		);
	const agent = (await herdr(["agent", "get", record.pane], false, timeout))?.agent;
	if (!["pi", "poly"].includes(agent?.agent))
		throw new DelegateError(
			`Delegate ${id} pane ${record.pane} no longer runs Poly; nothing was canceled.`,
		);
	if (finished()) {
		return reportFinished();
	}
	if (record.submission) assertOwner(profile, record, agent);
	// Closing stops a task even while a permission dialog owns Escape; it deletes no checkout.
	await herdr(["pane", "close", record.pane], false, timeout);
	if (record.submission) recordClosure(profile, record);
	return `Delegate ${id} canceled; closed pane ${record.pane}. Records, results and worktrees were kept.`;
}

export function herdrEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.HERDR_ENV === "1" && !!env.HERDR_PANE_ID && !!env.HERDR_SOCKET_PATH;
}

export function registerDelegateCleanup(pi: ExtensionAPI, profile: string): void {
	const pane = process.env.HERDR_PANE_ID;
	if (!herdrEnvironment() || !/^w[0-9]+:p[0-9]+$/.test(pane || "")) return;
	const started = Date.now() - process.uptime() * 1000;
	pi.on("session_shutdown", async (event) => {
		if (event.reason !== "quit") return;
		try {
			const children = delegateRecords(profile).filter(
				(record) =>
					record.parent === pane &&
					delegateServer(record) === "this" &&
					Date.parse(record.startedAt || "") > started,
			);
			const outcomes = await Promise.allSettled(
				children.map((record) => cancelDelegate(profile, record.id, 500)),
			);
			if (outcomes.some((outcome) => outcome.status === "rejected"))
				console.warn("Some delegate panes could not be canceled; inspect them in Herdr.");
		} catch {
			console.warn(
				"Delegate panes could not be inspected for cancellation; inspect them in Herdr.",
			);
		}
	});
}
