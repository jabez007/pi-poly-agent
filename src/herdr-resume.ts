import { isAbsolute } from "node:path";

export const NO_POLY_LAUNCH = {
	PI_POLY_LAUNCH: "",
	PI_POLY_EXPLICIT_PROFILE: "",
	PI_POLY_TRUST_NATIVE_RESOURCES: "",
};

export function launchResumeEnvironment(input: string[], profile: string): NodeJS.ProcessEnv {
	return {
		PI_POLY_LAUNCH: String(process.pid),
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
