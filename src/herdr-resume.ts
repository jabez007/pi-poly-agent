import { lstatSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";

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
