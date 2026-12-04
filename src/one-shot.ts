import { addAbortSignal, type Readable } from "node:stream";
import { assertRequest, assertInvocationEnvironment, CODEX_ACP_PROVIDER } from "./policy.ts";
import { assertSafeProfile, validateProfile, validateProjectSafetySettings } from "./profile.ts";
import { runtimeCapabilities } from "./runtime-capabilities.ts";
import {
	AcpSession,
	officialAcpFactory,
	type AcpFactory,
	type AcpRuntime,
} from "./providers/acp.ts";
import { CODEX_ACP_RUNTIME } from "./providers/codex-acp.ts";

export class ExecutionError extends Error {}

// Both adapter startup and session mode selection must ignore an inherited delegate ceiling.
export const READ_ONLY_CODEX_RUNTIME: AcpRuntime = {
	provider: CODEX_ACP_RUNTIME.provider,
	discoveryCommand: CODEX_ACP_RUNTIME.discoveryCommand,
	login: CODEX_ACP_RUNTIME.login,
	models: CODEX_ACP_RUNTIME.models,
	beforeRequest: CODEX_ACP_RUNTIME.beforeRequest,
	error: CODEX_ACP_RUNTIME.error,
	initialMode: "read-only",
	command: async (activation, cwd) => {
		const command = await CODEX_ACP_RUNTIME.command(activation, cwd);
		return { ...command, env: { ...command.env, INITIAL_AGENT_MODE: "read-only" } };
	},
};

export interface OneShotInput {
	profile: string;
	project: string;
	model: string;
	task: string;
	signal: AbortSignal;
}

function executionTarget(input: OneShotInput) {
	const policy = validateProfile(input.profile);
	const [provider, ...parts] = input.model.split("/");
	const model = parts.join("/");
	if (!model || runtimeCapabilities(provider, policy)?.oneShot !== "read-only")
		throw new ExecutionError("One-shot execution supports only codex-acp/<discovered-model>.");
	if (!policy.execution?.codexReadOnly)
		throw new ExecutionError(
			"Read-only execution is off; set execution.codexReadOnly in poly.json.",
		);
	if (!policy.codex.enabled)
		throw new ExecutionError("Codex ACP is off; enable codex in poly.json.");
	assertRequest(provider, policy);
	assertInvocationEnvironment(provider);
	assertSafeProfile(input.project);
	validateProjectSafetySettings(input.project);
	if (!input.task.trim() || Buffer.byteLength(input.task) > 65536)
		throw new ExecutionError("Supply 1–65536 bytes of task text on stdin.");
	return { policy, model };
}

/** Fresh read-only execution. There is no session registry, fallback, pane, or resumed conversation. */
export async function executeOneShot(input: OneShotInput, factory?: AcpFactory): Promise<string> {
	const { policy, model } = executionTarget(input);
	let denied = false;
	const create =
		factory ?? officialAcpFactory(policy.codex, input.project, READ_ONLY_CODEX_RUNTIME);
	const session = new AcpSession(
		(handlers) =>
			create({
				...handlers,
				permission: async () => {
					denied = true;
					return { outcome: { outcome: "cancelled" } };
				},
			}),
		input.project,
		async () => undefined,
		undefined,
		READ_ONLY_CODEX_RUNTIME,
	);
	let output = "";
	try {
		input.signal.throwIfAborted();
		await session.discover();
		input.signal.throwIfAborted();
		if (session.currentMode !== "read-only")
			throw new ExecutionError("Read-only mode was not retained; execution refused.");
		const stop = await session.prompt(model, input.task, input.signal, ({ update }) => {
			if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text")
				output += update.content.text;
		});
		if (denied || stop !== "end_turn" || !output.trim() || session.currentMode !== "read-only")
			throw new ExecutionError(
				"Execution did not complete without approval; no successful result.",
			);
		return output;
	} catch (error) {
		if (error instanceof ExecutionError) throw error;
		throw new ExecutionError(
			input.signal.aborted
				? "Execution cancelled or timed out; no successful result."
				: "Runtime execution failed; no fallback attempted. Check native login and the discovered model.",
		);
	} finally {
		session.close();
	}
}

export function executionModel(args: string[]): string {
	if (args.length !== 2 || args[0] !== "--model" || !args[1].startsWith(`${CODEX_ACP_PROVIDER}/`))
		throw new ExecutionError(
			"Usage: poly exec --model codex-acp/<model>, with task text on stdin.",
		);
	return args[1];
}

export async function readExecutionTask(input: Readable, signal: AbortSignal): Promise<string> {
	let task = "";
	input.setEncoding("utf8");
	try {
		for await (const chunk of addAbortSignal(signal, input)) {
			task += chunk.toString();
			if (Buffer.byteLength(task) > 65536) throw new ExecutionError("Task exceeds 65536 bytes.");
		}
		return task;
	} catch (error) {
		if (error instanceof ExecutionError) throw error;
		if (signal.aborted)
			throw new ExecutionError("Execution cancelled or timed out; no successful result.");
		throw error;
	}
}

export async function runExecutionCommand(args: string[], profile: string, project: string) {
	const model = executionModel(args);
	if (process.stdin.isTTY) throw new ExecutionError("Pipe task text to poly exec on stdin.");
	const controller = new AbortController();
	const abort = () => controller.abort();
	const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]);
	process.once("SIGINT", abort);
	process.once("SIGTERM", abort);
	try {
		const task = await readExecutionTask(process.stdin, signal);
		const output = await executeOneShot({ profile, project, model, task, signal });
		process.stdout.write(output.endsWith("\n") ? output : `${output}\n`);
	} finally {
		process.removeListener("SIGINT", abort);
		process.removeListener("SIGTERM", abort);
	}
}
