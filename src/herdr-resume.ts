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
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";

import { PROFILE } from "./profile.ts";

export const NO_POLY_LAUNCH = {
	PI_POLY_LAUNCH: "",
	PI_POLY_DELEGATE_RESULT: "",
	PI_POLY_EXPLICIT_PROFILE: "",
	PI_POLY_TRUST_NATIVE_RESOURCES: "",
};

export function launchResumeEnvironment(input: string[], profile: string): NodeJS.ProcessEnv {
	return {
		PI_POLY_LAUNCH: String(process.pid),
		PI_POLY_DELEGATE_RESULT: delegateResultArgument(input, profile) || "",
		PI_POLY_EXPLICIT_PROFILE: input.includes("--profile") ? profile : "",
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

export function registerDelegateResult(pi: ExtensionAPI, profile: string): void {
	const requested = delegateResultFromLaunch();
	if (!requested) return;
	pi.on("agent_settled", async (_event, context) => {
		let temporary: string | undefined;
		try {
			const file = checkedDelegatePath(profile, requested);
			const last = context.sessionManager
				.getBranch()
				.findLast((entry) => entry.type === "message" && entry.message.role === "assistant");
			if (last?.type !== "message" || last.message.role !== "assistant") return;
			const text = last.message.content
				.filter((block) => block.type === "text")
				.map((block) => block.text)
				.join("\n");
			temporary = join(dirname(file), `.result-${randomUUID()}.tmp`);
			writeFileSync(temporary, text, { mode: 0o600, flag: "wx" });
			checkedDelegatePath(profile, requested);
			renameSync(temporary, file);
		} catch {
			context.ui.notify(
				"Delegate answer could not be written to its approved result file.",
				"warning",
			);
		} finally {
			if (temporary) rmSync(temporary, { force: true });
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

// Pane IDs are local to a Herdr server; the socket hash prevents cross-server collisions.
function paneStatePath(profile: string, pane: string): string {
	if (!/^w[0-9]+:p[0-9]+$/.test(pane)) throw new Error("Invalid parent pane identity");
	return checkedDelegatePath(
		profile,
		join(
			profile,
			"delegates",
			`pane-${createHash("sha256")
				.update(process.env.HERDR_SOCKET_PATH || "")
				.digest("hex")}-${pane.replace(":", "-")}.json`,
		),
	);
}

export function parentPermissionLevel(profile: string, pane: string): PermissionLevel {
	try {
		const file = paneStatePath(profile, pane);
		if (!existsSync(file)) return "full";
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
