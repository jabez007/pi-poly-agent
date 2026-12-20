import { NATIVE_PROVIDERS } from "./policy.ts";
import type { ProfileSpecialist } from "./specialists.ts";

// Deliberately exclude patterns, MCP names and extension-defined tools.
const builtinTools = new Set(["read", "grep", "ls", "find", "write", "edit", "bash", "powershell"]);

export function specialistProblem(agent: ProfileSpecialist, provider?: string) {
	if (agent.packageFields.length)
		return "Use pi-subagents for these requirements: " + agent.packageFields.join(", ");
	if (!agent.tools) return;
	if (agent.tools.some((tool) => !builtinTools.has(tool)))
		return "Only built-in Pi tool names can be enforced for a Herdr specialist.";
	if (provider && !NATIVE_PROVIDERS.some((id) => id === provider))
		return "Specialist tool limits require a native Pi provider.";
}

export function specialistToolArgument(args: string[]) {
	const index = args.indexOf("--specialist-tools");
	if (index < 0) return "";
	const value = args[index + 1] || "";
	const tools = value.split(",");
	if (
		index !== args.lastIndexOf("--specialist-tools") ||
		tools.some((name) => !builtinTools.has(name)) ||
		tools.length !== new Set(tools).size
	)
		throw new Error("Invalid specialist tool selection");
	return value;
}

export function specialistLaunch(args: string[]) {
	const tools = specialistToolArgument(args);
	if (!tools) return { args, flags: [] };
	const at = args.indexOf("--specialist-tools");
	return {
		args: args.filter((_, i) => i !== at && i !== at + 1),
		flags: ["--no-mcp", "--tools", tools],
	};
}

export function specialistTools(env: NodeJS.ProcessEnv = process.env) {
	if (env.PI_POLY_LAUNCH === String(process.ppid) && env.PI_POLY_SPECIALIST_TOOLS)
		return env.PI_POLY_SPECIALIST_TOOLS.split(",");
}
