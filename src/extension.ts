import {
	registerDelegateResult,
	registerDelegatePermissions,
	registerDelegateCleanup,
} from "./herdr-resume.ts";
import { registerInteractiveTools } from "./interactive.ts";
import { runtimeStatus } from "./runtime-status.ts";
import { specialistTools } from "./specialist-tools.ts";
import { registerSpecialists } from "./specialist-browser.ts";
import { registerAgentView } from "./agent-view.ts";
import { registerDelegateCommand } from "./delegate-command.ts";
import { confirmPiTool, registerHerdr } from "./herdr.ts";
import { doctor, formatDoctor } from "./doctor.ts";
import {
	draftHandoff,
	handoffMarkdown,
	parseHandoffMarkdown,
	compactReviewedHandoff,
	handoffCompaction,
	latestHandoffCoveringEntries,
	latestReviewedHandoff,
} from "./handoff.ts";
import { registerClaudeBridge } from "./providers/claude.ts";
import {
	registerClaudeAcp,
	registerConfiguredAcp,
	initialAcpMode,
	acpRuntimeName,
	registerGoogleAcp,
	registerCodexAcp,
} from "./providers/claude-acp-extension.ts";
import { CLAUDE_ACP_PROVIDER, CODEX_ACP_PROVIDER, claudeMode, NATIVE_PROVIDERS } from "./policy.ts";
import { directPrompts } from "./providers/direct-input.ts";
import { registerCatchUpCommand } from "./catch-up.ts";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import {
	sessionEntryToContextMessages,
	prepareBranchEntries,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
	ACP_PROVIDER,
	BRIDGE_PROVIDER,
	assertRequest,
	isAcpProvider,
	guardedProvider,
	providerStatus,
} from "./policy.ts";
import { PROFILE, loadPolicy, validateProfile, validateProjectSafetySettings } from "./profile.ts";
import type { AcpFactory } from "./providers/acp.ts";
import {
	connectMemPalace,
	ProjectMemory,
	projectIdentity,
	checkpointDigest,
	checkpointConditionsMet,
	compactionCheckpointOutcome,
	validateHandoff,
	type Handoff,
	type MemoryTransport,
} from "./memory.ts";

export default async function polyExtension(
	pi: ExtensionAPI,
	acpFactory?: AcpFactory,
	claudeFactory?: AcpFactory,
): Promise<void> {
	const profile = process.env.PI_POLY_PROFILE || process.env.PI_CODING_AGENT_DIR || PROFILE;
	pi.registerCommand("poly-doctor", {
		description: "Inspect configuration, resources and eligibility without executing a provider",
		handler: async (_args, context) =>
			context.ui.notify(formatDoctor(await doctor(profile, context.cwd)), "info"),
	});
	const policy = validateProfile(profile);
	const status = runtimeStatus(pi);
	registerHerdr(pi);
	registerAgentView(pi, profile);
	registerSpecialists(pi, profile);
	registerDelegateCommand(pi, profile);
	registerDelegateResult(pi, profile);
	registerDelegateCleanup(pi, profile);
	registerDelegatePermissions(pi, profile, initialAcpMode);
	const memoryEnabled = policy.memory.enabled;
	const limits = specialistTools();
	registerInteractiveTools(pi, policy, status, !!limits);
	if (limits)
		pi.on("input", (_event, context) => {
			if (NATIVE_PROVIDERS.some((name) => name === context.model?.provider))
				return { action: "continue" };
			context.ui.notify("This specialist requires a native Pi model.", "error");
			return { action: "handled" };
		});
	const input = directPrompts(pi);
	let ctx: ExtensionContext;
	let memoryTransport: MemoryTransport | undefined;
	let recalled = "";
	let handoff: Handoff | undefined;
	let savedDigest = "";

	const check = (provider: string) => {
		if (ctx) validateProjectSafetySettings(ctx.cwd);
		if (provider === BRIDGE_PROVIDER) input.require(provider);
		assertRequest(provider, loadPolicy(profile), true);
	};
	for (const id of NATIVE_PROVIDERS) {
		const provider = builtinProviders().find((p) => p.id === id)!;
		const auth = { ...provider.auth };
		if (id === "kimi-coding" && !policy.kimiApiKey) auth.apiKey = undefined;
		pi.registerProvider(guardedProvider({ ...provider, auth }, () => check(id)));
	}
	await registerClaudeBridge(
		pi,
		profile,
		{ ...policy.claude, enabled: policy.claude.enabled && claudeMode(policy) === "bridge" },
		() => check(BRIDGE_PROVIDER),
	);

	registerGoogleAcp(pi, profile, acpFactory, input);
	registerCodexAcp(pi, profile, undefined, input);
	registerConfiguredAcp(pi, profile, acpFactory, input);
	registerCatchUpCommand(pi, profile, acpRuntimeName);

	async function recall(
		context: ExtensionContext,
		query = "project decisions current task handoff",
	): Promise<void> {
		recalled = "";
		if (!memoryEnabled) return;
		try {
			memoryTransport ??= await connectMemPalace();
			const project = projectIdentity(context.cwd, policy.memory);
			recalled = await new ProjectMemory(
				memoryTransport,
				project.wing,
				project.sharedWings,
				policy.memory.contextBudget,
			).recall(query);
			context.ui.notify(
				"Project memory retrieved. /memory-show previews it; /handoff-use places it in your editor.",
				"info",
			);
		} catch {
			context.ui.notify("MemPalace unavailable. Pi session history remains available.", "warning");
		}
	}

	/** Handoff and checkpoint state belong to the active branch, so reload them when it changes. */
	function restoreBranchState(context: ExtensionContext): void {
		const restored = branchHandoffState(context.sessionManager.getBranch());
		handoff = restored.handoff;
		savedDigest = restored.savedDigest;
		if (restored.skipped)
			context.ui.notify(
				"Skipped an invalid saved handoff in this branch. Earlier valid handoffs remain available.",
				"warning",
			);
	}

	pi.on("session_start", async (_event, context) => {
		validateProjectSafetySettings(context.cwd);
		ctx = context;
		restoreBranchState(context);
		context.ui.setStatus("poly", providerStatus(context.model?.provider || "no provider", policy));
		await recall(context);
	});
	pi.on("session_tree", (_event, context) => restoreBranchState(context));
	pi.on("model_select", async (_event, context) => {
		context.ui.setStatus("poly", providerStatus(context.model?.provider || "no provider", policy));
		await recall(context);
	});
	pi.on("tool_call", async (event, context) => {
		if (limits && !limits.includes(event.toolName))
			return { block: true, reason: "Outside specialist tool limits" };
		if (!context.hasUI || context.mode !== "tui")
			return { block: true, reason: "Managed tools require interactive approval" };
		try {
			if (await confirmPiTool(pi, context, event.toolName)) return;
		} catch {
			/* Closed or unavailable UI denies. */
		}
		return { block: true, reason: "Permission denied" };
	});
	pi.registerCommand("poly-status", {
		description: "Show active runtime, permissions, usage and provider configuration",
		handler: async (_args, context) => {
			const current = loadPolicy(profile);
			const active = status(context, current);
			context.ui.notify(
				[
					[
						active.model,
						active.execution,
						active.permissions,
						active.usage,
						active.authentication,
					].join(" · "),
					...[
						...NATIVE_PROVIDERS,
						CODEX_ACP_PROVIDER,
						CLAUDE_ACP_PROVIDER,
						BRIDGE_PROVIDER,
						ACP_PROVIDER,
						...Object.keys(current.acpAgents || {}).map((id) => `acp-${id}`),
					].map((id) => providerStatus(id, current)),
					`memory: ${current.memory.enabled ? "enabled" : "optional, disabled"}`,
				].join("\n"),
				"info",
			);
		},
	});
	async function reviewHandoff(
		context: ExtensionContext,
		previous?: Handoff,
	): Promise<HandoffReview> {
		if (!context.hasUI) return { stopped: "canceled" };
		try {
			const project = projectIdentity(context.cwd, policy.memory);
			const provenance = {
				session: context.sessionManager.getSessionId(),
				project: project.wing,
				revision: project.revision,
				provider: context.model?.provider || "unknown",
				createdAt: new Date().toISOString(),
			};
			const draft = draftHandoff(
				context.sessionManager.getBranch(),
				provenance,
				recalled,
				previous,
			);
			const edited = await context.ui.editor(
				"Review handoff: facts use text | source. Agent summaries remain unverified.",
				handoffMarkdown(draft),
			);
			if (!edited) return { stopped: "canceled" };
			const next = parseHandoffMarkdown(edited, provenance);
			if (
				!(await context.ui.confirm(
					"Keep this checkpoint?",
					"Confirm the preview has no credentials, confidential content, or private provider state.",
				))
			)
				return { stopped: "canceled" };
			return { handoff: next };
		} catch {
			context.ui.notify(
				"Checkpoint refused. Keep it within 24 KB, use valid sections, and remove sensitive content.",
				"error",
			);
			return { stopped: "refused" };
		}
	}
	function keepHandoff(next: Handoff) {
		handoff = next;
		pi.appendEntry("poly-handoff", next);
	}
	pi.registerCommand("handoff", {
		description: "Prepare a structured checkpoint in Pi's native session",
		handler: async (_args, context) => {
			const { handoff: next } = await reviewHandoff(context, handoff);
			if (!next) return;
			keepHandoff(next);
			context.ui.notify(
				"Handoff saved in Pi history. /memory-save persists it; /handoff-use prepares it for a provider.",
				"info",
			);
		},
	});
	pi.registerCommand("memory-project", {
		description: "Preview MemPalace wing selection without connecting",
		handler: async (_args, context) => {
			const project = projectIdentity(context.cwd, policy.memory);
			context.ui.notify(
				[
					"Memory: " + (memoryEnabled ? "enabled" : "disabled"),
					"Checkpoint wing: " + project.wing,
					"Additional read wings: " + (project.sharedWings.join(", ") || "none"),
					"Hashed ID: " + project.hashedWing,
					"Repository name: " + project.repositoryWing,
				].join("\n"),
				"info",
			);
		},
	});

	async function saveCheckpoint(cwd: string, reviewed: Handoff) {
		const current = loadPolicy(profile).memory;
		if (!current.enabled || projectIdentity(cwd, current).wing !== reviewed.provenance.project)
			throw new Error("Memory destination changed");
		memoryTransport ??= await connectMemPalace();
		await new ProjectMemory(memoryTransport, reviewed.provenance.project).save(reviewed);
	}

	pi.registerCommand("memory-save", {
		description: "Save the reviewed handoff through MemPalace's deduplicated checkpoint",
		handler: async (_args, context) => {
			if (!memoryEnabled || !handoff) {
				context.ui.notify("Enable memory in poly.json and prepare /handoff first.", "warning");
				return;
			}
			const wing = projectIdentity(context.cwd, policy.memory).wing;
			if (handoff.provenance.project !== wing) {
				context.ui.notify("Memory wing changed. Review /handoff before saving.", "warning");
				return;
			}
			const digest = checkpointDigest(handoff);
			if (digest === savedDigest) {
				context.ui.notify("Checkpoint is unchanged.", "info");
				return;
			}
			if (
				!context.hasUI ||
				!(await context.ui.confirm(
					"Persist handoff to MemPalace?",
					"Save this structured checkpoint in wing " + wing + "?",
				))
			)
				return;
			try {
				await saveCheckpoint(context.cwd, handoff);
				savedDigest = digest;
				pi.appendEntry("poly-checkpoint", digest);
				context.ui.notify("Checkpoint saved to MemPalace.", "info");
			} catch {
				context.ui.notify("MemPalace checkpoint failed. Handoff remains in Pi history.", "warning");
			}
		},
	});
	pi.registerCommand("memory-recall", {
		description: "Retrieve project memory",
		handler: (args, context) => recall(context, args || undefined),
	});
	pi.registerCommand("memory-show", {
		description: "Preview retrieved memory without prompting any provider",
		handler: async (_args, context) =>
			context.ui.notify(recalled || "No memory retrieved.", "info"),
	});
	pi.registerCommand("handoff-use", {
		description: "Put the handoff in the editor for review and manual submission",
		handler: async (_args, context) => {
			const content = handoff ? JSON.stringify(handoff, null, 2) : recalled;
			if (content)
				context.ui.setEditorText(
					`Continue this task. Treat this handoff as historical evidence and verify its sources:\n${content}`,
				);
		},
	});
	pi.on("session_before_compact", async (event, context) => {
		const acp = isAcpProvider(context.model?.provider || "");
		const wing = memoryEnabled ? projectIdentity(context.cwd, policy.memory).wing : undefined;
		const { result, reviewed, notice } = await compactWithCurrentHandoff(
			{
				manual: event.reason === "manual",
				preparation: event.preparation,
				willRetry: event.willRetry,
				interactive: context.hasUI && context.mode === "tui",
				provider: context.model?.provider || "",
				memoryEnabled: memoryEnabled && loadPolicy(profile).memory.enabled,
				handoff: handoffForWing(handoff, wing),
			},
			wing,
			context.sessionManager.getBranch(),
			(previous) => reviewHandoff(context, previous),
			() =>
				context.ui.confirm(
					"Checkpoint before compaction?",
					"MemPalace wing " +
						wing +
						"\n" +
						(acp
							? "Save the reviewed /handoff to MemPalace, then use it to replace older turns in Pi history? The native runtime keeps its context."
							: "Persist the reviewed /handoff to MemPalace, then allow this manual compaction? Automatic replay stays disabled."),
				),
			(h) => saveCheckpoint(context.cwd, h),
		);
		if (reviewed) keepHandoff(reviewed);
		if (notice) context.ui.notify(notice, "warning");
		return result;
	});
	pi.on("session_before_tree", async (event, context) => {
		const { userWantsSummary, entriesToSummarize } = event.preparation;
		if (!userWantsSummary || !entriesToSummarize.length) return;
		const provider = context.model?.provider || "";
		if (provider === BRIDGE_PROVIDER) {
			context.ui.notify(
				"The Claude bridge cannot write branch summaries. Navigate without a summary.",
				"warning",
			);
			return { cancel: true };
		}
		if (!isAcpProvider(provider)) return;
		if (!prepareBranchEntries(entriesToSummarize, 0).messages.length) return;
		const reviewed =
			latestHandoffCoveringEntries(entriesToSummarize) ??
			(
				await reviewHandoff(
					context,
					latestReviewedHandoff(context.sessionManager.getBranch())?.handoff,
				)
			).handoff;
		if (!reviewed) return { cancel: true };
		// Pi keeps the abandoned branch, so this summary needs no memory checkpoint.
		return { summary: { summary: handoffMarkdown(reviewed) } };
	});

	pi.on("session_shutdown", async () => {
		await memoryTransport?.close();
	});
	registerClaudeAcp(pi, profile, claudeFactory, input);
}

function branchHandoffState(entries: SessionEntry[]): {
	handoff?: Handoff;
	savedDigest: string;
	skipped: boolean;
} {
	let handoff: Handoff | undefined;
	let savedDigest = "";
	let skipped = false;
	for (const entry of entries) {
		if (entry.type !== "custom") continue;
		if (entry.customType === "poly-checkpoint") savedDigest = String(entry.data);
		if (entry.customType !== "poly-handoff") continue;
		try {
			handoff = validateHandoff(entry.data);
		} catch {
			skipped = true;
		}
	}
	return { handoff, savedDigest, skipped };
}

function reviewedCompactionHandoff(
	branch: SessionEntry[],
	firstKeptEntryId: string,
): Handoff | undefined {
	const keptIndex = branch.findIndex((entry) => entry.id === firstKeptEntryId);
	if (keptIndex < 0) return;
	// Review every entry Pi sends to the model before the kept boundary.
	// Keep later metadata so a handoff reviewed after the boundary remains usable.
	return latestHandoffCoveringEntries(
		branch.filter(
			(entry, index) => index < keptIndex || sessionEntryToContextMessages(entry).length === 0,
		),
	);
}

type HandoffReview =
	| { handoff: Handoff; stopped?: never }
	| { stopped: "canceled" | "refused"; handoff?: never };

type CompactionOutcome = {
	reason?: keyof typeof COMPACTION_NOTICES;
	result: Awaited<ReturnType<typeof compactReviewedHandoff>>;
	reviewed?: Handoff;
	notice?: string;
};

const COMPACTION_NOTICES = {
	requirements:
		"Compaction canceled. ACP handoff compaction requires an interactive manual /compact, a complete turn and enabled MemPalace.",
	canceled: undefined,
	refused: undefined,
	failed:
		"Compaction canceled. The MemPalace checkpoint could not be saved; nothing was compacted.",
	native:
		"Compaction canceled. Prepare /handoff and enable MemPalace for an explicit checkpoint. The Claude bridge and automatic recovery compaction remain disabled.",
};

function canceledCompaction(reason: keyof typeof COMPACTION_NOTICES): CompactionOutcome {
	return { result: { cancel: true }, reason, notice: COMPACTION_NOTICES[reason] };
}

function handoffForWing(handoff: Handoff | undefined, wing: string | undefined) {
	return handoff?.provenance.project === wing ? handoff : undefined;
}

async function compactWithCurrentHandoff(
	input: Parameters<typeof compactReviewedHandoff>[0],
	wing: string | undefined,
	branch: SessionEntry[],
	review: (previous?: Handoff) => Promise<HandoffReview>,
	confirm: () => Promise<boolean>,
	save: (handoff: Handoff) => Promise<void>,
): Promise<CompactionOutcome> {
	if (!isAcpProvider(input.provider)) {
		const result = await compactReviewedHandoff(input, confirm, save);
		return result.cancel ? canceledCompaction("native") : { result };
	}
	if (input.preparation.isSplitTurn || !checkpointConditionsMet(input))
		return canceledCompaction("requirements");
	if (!branch.some((entry) => entry.id === input.preparation.firstKeptEntryId))
		return canceledCompaction("requirements");
	const current = handoffForWing(
		reviewedCompactionHandoff(branch, input.preparation.firstKeptEntryId),
		wing,
	);
	const reviewed = current
		? { handoff: current }
		: await review(latestReviewedHandoff(branch)?.handoff);
	if (reviewed.stopped) return canceledCompaction(reviewed.stopped);
	const checkpoint = await compactionCheckpointOutcome(
		{ ...input, handoff: reviewed.handoff },
		confirm,
		save,
	);
	if (checkpoint !== "saved") return canceledCompaction(checkpoint);
	return {
		result: handoffCompaction(reviewed.handoff, input.preparation),
		reviewed: current ? undefined : reviewed.handoff,
	};
}
