import { assertEnvironment, CLAUDE_ACP_PROVIDER } from "../policy.ts";
import { runtimePath } from "../profile.ts";
import { delegateCeilingFromLaunch } from "../herdr-resume.ts";
import {
	AcpRuntimeError,
	adapterCommand,
	configModels,
	requireNativeLogin,
	type AcpPort,
	type AcpRuntime,
} from "./acp.ts";

export const CLAUDE_LOGIN_MESSAGE =
	"Claude Code is not logged in. Run claude auth login, then retry.";
export class ClaudeAcpError extends AcpRuntimeError {}
export function claudeAcpError(error: unknown, fallback: string): Error {
	if (error instanceof ClaudeAcpError) return error;
	return new ClaudeAcpError(
		(error as { code?: number })?.code === -32000 ? CLAUDE_LOGIN_MESSAGE : fallback,
	);
}
export async function requireClaudeLogin(request: AcpPort["request"]): Promise<void> {
	await requireNativeLogin(request, new ClaudeAcpError(CLAUDE_LOGIN_MESSAGE));
}
export const CLAUDE_ACP_RUNTIME = {
	provider: CLAUDE_ACP_PROVIDER,
	get initialMode() {
		const ceiling = delegateCeilingFromLaunch();
		if (!ceiling || ceiling === "ask") return "default";
		return ceiling === "edits" ? ["acceptEdits"] : ["auto", "acceptEdits"];
	},
	discoveryCommand: "poly-claude-discover",
	command: (activation) => {
		assertEnvironment(CLAUDE_ACP_PROVIDER);
		const command = adapterCommand(
			"@agentclientprotocol/claude-agent-acp",
			runtimePath(activation, "claude"),
			"CLAUDE_CODE_EXECUTABLE",
		);
		return {
			...command,
			env: { ...command.env, CLAUDE_AGENT_ACP_PROTOCOL: "v1" } as NodeJS.ProcessEnv,
		};
	},
	login: async (initialized, request) => {
		if (initialized.authMethods?.length || !initialized.agentCapabilities?.auth?.status)
			throw new ClaudeAcpError(CLAUDE_LOGIN_MESSAGE);
		await requireClaudeLogin(request);
	},
	models: (session) => configModels(session),
	beforeRequest: async (method, _cwd, _request, params) => {
		assertEnvironment(CLAUDE_ACP_PROVIDER);
		if (method === "session/new" || method === "session/load")
			params._meta = { claudeCode: { options: { allowDangerouslySkipPermissions: false } } };
	},
	error: claudeAcpError,
} satisfies AcpRuntime;
