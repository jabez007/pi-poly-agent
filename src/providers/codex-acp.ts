import { CODEX_ACP_PROVIDER, assertEnvironment } from "../policy.ts";
import { runtimePath } from "../profile.ts";
import { delegateCeilingFromLaunch } from "../herdr-resume.ts";
import {
	AcpRuntimeError,
	adapterCommand,
	configModels,
	requireNativeLogin,
	type AcpRuntime,
} from "./acp.ts";

export const CODEX_LOGIN_MESSAGE = "Codex is not logged in. Run codex login, then retry.";
export const CODEX_ACP_RUNTIME: AcpRuntime & { readonly initialMode: string } = {
	provider: CODEX_ACP_PROVIDER,
	discoveryCommand: "poly-codex-discover",
	get initialMode(): string {
		const ceiling = delegateCeilingFromLaunch();
		return ceiling === "auto" || ceiling === "full" ? "workspace-write" : "read-only";
	},
	command: (activation) => {
		assertEnvironment(CODEX_ACP_PROVIDER);
		const command = adapterCommand(
			"@agentclientprotocol/codex-acp",
			runtimePath(activation, "codex"),
			"CODEX_PATH",
		);
		return {
			...command,
			env: { ...command.env, INITIAL_AGENT_MODE: CODEX_ACP_RUNTIME.initialMode },
		};
	},
	login: async (initialized, request) => {
		if (!initialized.agentCapabilities?.auth?.status)
			throw new AcpRuntimeError(CODEX_LOGIN_MESSAGE);
		// This adapter initially reports unknown while its native account read completes.
		await requireNativeLogin(request, new AcpRuntimeError(CODEX_LOGIN_MESSAGE), 5000);
	},
	models: configModels,
	beforeRequest: async () => assertEnvironment(CODEX_ACP_PROVIDER),
	error: (error, fallback) =>
		error instanceof AcpRuntimeError ? error : new AcpRuntimeError(fallback),
};
