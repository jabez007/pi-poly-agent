import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DELEGATE_ROLE, validateTask } from "./delegates.ts";
import { handoffMarkdown, latestReviewedHandoff } from "./handoff.ts";
import { DelegateError, herdrEnvironment, parentPermissionLevel } from "./herdr-resume.ts";
import { loadPolicy } from "./profile.ts";
import { runtimeCapabilities } from "./runtime-capabilities.ts";
import {
	specialistCatalog,
	specialistDigest,
	specialistTask,
	SpecialistError,
	type ProfileSpecialist,
} from "./specialists.ts";
import { specialistProblem } from "./specialist-tools.ts";

async function chooseSpecialist(profile: string, ctx: ExtensionContext) {
	const { agents, errors } = specialistCatalog(profile);
	if (errors.length)
		ctx.ui.notify("Some specialists are unavailable. Check /poly-specialists.", "warning");
	if (!agents.length) return undefined;
	const labels = agents.map((a) => a.name + " | " + a.description);
	const choice = await ctx.ui.select("Delegate as", ["General purpose", ...labels]);
	if (!choice) return null;
	return agents[labels.indexOf(choice)];
}

async function chooseTarget(profile: string, ctx: ExtensionContext, agent?: ProfileSpecialist) {
	const problem = agent && specialistProblem(agent);
	if (problem) throw new DelegateError(problem);
	const policy = loadPolicy(profile);
	const targets = ctx.modelRegistry
		.getAvailable()
		.filter(({ provider, id }) => {
			const runtime = runtimeCapabilities(provider, policy);
			if (agent && specialistProblem(agent, provider)) return false;
			return runtime?.enabled && runtime.herdrDelegate && id !== "activation-required";
		})
		.map(({ provider, id }) => provider + "/" + id);
	if (!targets.length)
		throw new DelegateError("No delegate models available. Check /model and provider discovery.");
	if (agent?.model) targets.sort((a, b) => Number(b === agent.model) - Number(a === agent.model));
	return ctx.ui.select("Delegate to which model?", targets);
}

type Review = { id: string; checkout: string; draft: string };

async function composeTask(ctx: ExtensionContext, model: string, review?: Review) {
	const reviewed = latestReviewedHandoff(ctx.sessionManager.getBranch());
	let draft = review?.draft ?? "";
	if (!review && reviewed) {
		const choice = await ctx.ui.select("Start a task", ["Blank", "Include reviewed handoff"]);
		if (!choice) return;
		if (choice === "Include reviewed handoff")
			draft =
				"\n\nTreat this handoff as historical evidence. Verify its sources.\n\n" +
				handoffMarkdown(reviewed.handoff);
	}
	const task = await ctx.ui.editor(`Task for ${model} · Review all text before sending`, draft);
	if (!task?.trim()) return;
	validateTask(task);
	return task;
}

export async function dispatch(
	pi: ExtensionAPI,
	profile: string,
	ctx: ExtensionContext,
	role: string,
	review?: Review,
) {
	const agent = role ? undefined : await chooseSpecialist(profile, ctx);
	if (agent === null) return;
	const model = await chooseTarget(profile, ctx, agent);
	if (!model) return;
	const branch = review
		? ""
		: (
				await ctx.ui.input("New Herdr worktree branch · Leave blank to share this checkout")
			)?.trim();
	if (branch === undefined) return;
	const task = await composeTask(ctx, model, review);
	if (!task) return;
	if (agent) {
		const text = specialistTask(agent, task, model);
		const preview = await ctx.ui.editor(
			"Review specialist assignment · Submit unchanged to continue",
			text,
		);
		if (preview !== text && preview !== text.replaceAll("\t", "    ").trim()) return;
	}
	await submit(pi, profile, ctx, { role, model, agent, branch, task, review });
}

function describeTools(agent?: ProfileSpecialist) {
	return agent?.tools
		? "Allowed Pi tools: " + agent.tools.join(", ")
		: "Native tools may run without asking";
}

function roleName(role: string, agent?: ProfileSpecialist) {
	return agent?.name || role || "unassigned";
}

async function submit(
	pi: ExtensionAPI,
	profile: string,
	ctx: ExtensionContext,
	{
		role,
		model,
		agent,
		branch,
		task,
		review,
	}: {
		review?: Review;
		role: string;
		model: string;
		agent?: ProfileSpecialist;
		branch: string;
		task: string;
	},
) {
	const ceiling = parentPermissionLevel(profile, process.env.HERDR_PANE_ID!, true);
	const project = review?.checkout ?? ctx.cwd;
	const destination = branch
		? `New branch ${branch} from ${ctx.cwd}`
		: `Shared checkout ${project}`;
	if (
		!(await ctx.ui.confirm(
			`Send to ${model}?`,
			`${destination}\nRole ${roleName(role, agent)} · Startup ceiling ${ceiling}\n${describeTools(agent)}. Worktrees do not restrict filesystem access.`,
		))
	)
		return;

	// Pi exec passes an argv array. Keep policy checks, submission and recovery in the CLI.
	const args = [
		resolve(import.meta.dirname, "../bin/poly.mjs"),
		"delegate",
		"--profile",
		profile,
		"--project",
		project,
		"--model",
		model,
	];
	if (agent) args.push("--agent", agent.name, "--agent-digest", specialistDigest(agent));
	if (role) args.push("--role", role);
	if (branch) args.push("--worktree", branch);
	if (review) args.push("--review-of", review.id);
	ctx.ui.notify("Starting delegate in Herdr…", "info");
	const result = await pi.exec(process.execPath, [...args, task], { timeout: 60000 });
	const id = result.stdout.trim();
	if (result.code !== 0 || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(id))
		throw new DelegateError(
			"Submission unconfirmed. Inspect /poly-agents and Herdr before retrying.",
		);
	ctx.ui.notify(`Delegate ${id} submitted. Use /poly-agents to follow it.`, "info");
}

export function registerDelegateCommand(pi: ExtensionAPI, profile: string) {
	pi.registerCommand("poly-delegate", {
		description: "Send a reviewed task to a new Herdr delegate [role label]",
		handler: async (args, ctx) => {
			if (!ctx.hasUI || ctx.mode !== "tui") return;
			if (
				!herdrEnvironment() ||
				process.env.PI_POLY_LAUNCH !== String(process.ppid) ||
				process.env.PI_POLY_DELEGATE_RESULT
			)
				return ctx.ui.notify("Use poly launch in a Herdr parent pane to delegate.", "warning");
			const role = args.trim();
			if (role && !DELEGATE_ROLE.test(role))
				return ctx.ui.notify("Supply a short lowercase role label.", "warning");
			try {
				await dispatch(pi, profile, ctx, role);
			} catch (error) {
				ctx.ui.notify(
					error instanceof DelegateError || error instanceof SpecialistError
						? error.message
						: "Delegation unavailable. Inspect /poly-agents and Herdr before retrying.",
					"error",
				);
			}
		},
	});
}
