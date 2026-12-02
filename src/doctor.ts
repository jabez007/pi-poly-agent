import { resumeProblem } from "./herdr-resume.ts";
import { DEPENDENCY_PINS as PINNED_DEPENDENCIES } from "./client-info.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { discoverMemPalace, assertNoSecrets } from "./memory.ts";
import {
	ACP_PROVIDER,
	CODEX_ACP_PROVIDER,
	claudeMode,
	conflictingEnvironment,
	providerStatus,
	AcpConfigurationError,
	type Policy,
} from "./policy.ts";
import {
	assertInteractiveResourceTrust,
	runtimePath,
	configuredAgentCommand,
	validateProfile,
	validateProjectSafetySettings,
} from "./profile.ts";
import { nativeResourceInventory } from "./platform/pi-resources.ts";

export interface Diagnostic {
	id: string;
	status: "ok" | "warning" | "error";
	summary: string;
	action?: string;
}
export interface DoctorReport {
	version: 1;
	profile: string;
	project: string;
	checks: Diagnostic[];
	providers: string[];
	resources?: Awaited<ReturnType<typeof nativeResourceInventory>>;
}
/** Inspect configuration and resource metadata without resolving credentials or launching runtimes. */
export async function doctor(profile: string, project: string): Promise<DoctorReport> {
	const report: DoctorReport = { version: 1, profile, project, checks: [], providers: [] };
	check(
		report,
		"runtime",
		() => {
			const [major, minor] = process.versions.node.split(".").map(Number);
			if (major < 22 || (major === 22 && minor < 19)) throw new Error();
			for (const name of ["pi-coding-agent", "pi-ai"])
				if (
					JSON.parse(
						readFileSync(
							join(import.meta.dirname, "../node_modules/@earendil-works", name, "package.json"),
							"utf8",
						),
					).version !== PINNED_DEPENDENCIES[`@earendil-works/${name}`]
				)
					throw new Error();
		},
		`Node and pinned Pi ${PINNED_DEPENDENCIES["@earendil-works/pi-coding-agent"]} are compatible.`,
		"Use Node >=22.19 and npm ci --ignore-scripts.",
	);
	let policy: Policy | undefined;
	check(
		report,
		"profile",
		() => {
			policy = validateProfile(profile);
		},
		"Isolated profile is valid.",
		"Run bootstrap or inspect settings.json and poly.json.",
	);
	check(
		report,
		"project-trust",
		() => validateProjectSafetySettings(project),
		"Project settings preserve interactive operation and native trust.",
		"Remove automatic trust or retry/compaction overrides from project settings.",
	);
	check(
		report,
		"native-trust",
		() => assertInteractiveResourceTrust(profile),
		"Native resource trust accepted.",
		"Review resources, then launch with --trust-native-resources once.",
	);
	if (policy) providerChecks(report, policy);
	herdrChecks(report, profile, project);
	try {
		if (policy) report.resources = await nativeResourceInventory(profile, project);
	} catch {
		report.checks.push({
			id: "resources",
			status: "warning",
			summary: "Native resource inventory unavailable; no executable resource was loaded.",
		});
	}
	report.checks.push({
		id: "memory",
		status: "ok",
		summary: discoverMemPalace()
			? "MemPalace installation found, not contacted."
			: "MemPalace unavailable; Pi history and handoffs remain usable.",
	});
	assertNoSecrets(report);
	return report;
}
function providerChecks(report: DoctorReport, policy: Policy): void {
	configuredAgentChecks(report, policy);
	report.providers = [
		"openai-codex",
		CODEX_ACP_PROVIDER,
		"kimi-coding",
		"zai",
		"claude-acp",
		"claude-bridge",
		ACP_PROVIDER,
	]
		.concat(Object.keys(policy.acpAgents || {}).map((id) => `acp-${id}`))
		.map((id) => providerStatus(id, policy));
	for (const [id, activation, command] of [
		[`claude-${claudeMode(policy)}`, policy.claude, "claude"],
		[ACP_PROVIDER, policy.google, "agy"],
		[CODEX_ACP_PROVIDER, policy.codex, "codex"],
	] as const) {
		if (!activation.enabled) continue;
		const names = conflictingEnvironment(process.env, id);
		report.checks.push({
			id: `${id}-environment`,
			status: names.length ? "warning" : "ok",
			summary: names.length
				? `Runtime start refused by variable names: ${names.join(", ")}`
				: "No runtime billing environment overrides.",
			action: "Only this runtime is affected. Values are never shown.",
		});
		check(
			report,
			`${id}-executable`,
			() => {
				runtimePath(activation, command);
			},
			`${command} found, not executed (${command === "claude" ? claudeMode(policy) : "acp"}).`,
			`Install ${command} on PATH or set its path in poly.json.`,
			"warning",
		);
	}
}
function configuredAgentChecks(report: DoctorReport, policy: Policy): void {
	for (const [id, agent] of Object.entries(policy.acpAgents || {}))
		check(
			report,
			`acp-${id}-executable`,
			() => {
				configuredAgentCommand(agent, id);
			},
			`acp-${id} command resolves, not executed.`,
			`Check acpAgents.${id}.command in the Poly profile.`,
			"warning",
		);
}
function check(
	report: DoctorReport,
	id: string,
	run: () => void,
	summary: string,
	action: string,
	status: Diagnostic["status"] = "error",
): void {
	try {
		run();
		report.checks.push({ id, status: "ok", summary });
	} catch (error) {
		report.checks.push({
			id,
			status,
			summary:
				error instanceof AcpConfigurationError
					? error.message
					: `${id} check failed; values withheld.`,
			action,
		});
	}
}
export function formatDoctor(report: DoctorReport): string {
	return [
		"Pi Poly Agent doctor",
		...report.checks.map(
			(c) => `${c.status.toUpperCase()} ${c.id}: ${c.summary}${c.action ? `\n  ${c.action}` : ""}`,
		),
		"Provider configuration only; credentials were not checked:",
		...report.providers,
	].join("\n");
}

function herdrChecks(report: DoctorReport, profile: string, project: string): void {
	const problem = resumeProblem(["poly", "launch", "--project", project, "--profile", profile]);
	if (problem)
		report.checks.push({
			id: "herdr-resume",
			status: "warning",
			summary: problem,
			action:
				"Poly can report state only. Use a path that meets Herdr's resume rules or restart the pane manually.",
		});
	try {
		const file = join(profile, "extensions/herdr-agent-state.ts");
		if (readFileSync(file, "utf8").includes("HERDR_INTEGRATION_ID=pi"))
			report.checks.push({
				id: "herdr-integration",
				status: "warning",
				summary: "The official Herdr Pi integration competes with Poly's state reporter.",
				action: `PI_CODING_AGENT_DIR='${profile.replaceAll("'", "'\\''")}' herdr integration uninstall pi`,
			});
	} catch {
		// A missing integration needs no uninstall. Inspection never executes it.
	}
}
