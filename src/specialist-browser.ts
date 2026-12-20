import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { DelegateError } from "./herdr-resume.ts";
import {
	specialistCatalog,
	resolveSpecialist,
	SpecialistError,
	type ProfileSpecialist,
} from "./specialists.ts";

function label(agent: ProfileSpecialist) {
	const support = agent.packageFields.length
		? "pi-subagents"
		: agent.tools
			? "native tools"
			: "portable";
	return [agent.name, support, agent.description].join(" | ");
}

export function specialistDetails(agent: ProfileSpecialist) {
	return [
		label(agent),
		"Source: agents/" + agent.file,
		agent.model && "Preferred model: " + agent.model,
		agent.tools && "Tools: " + agent.tools.join(", "),
		agent.packageFields.length
			? "Requires pi-subagents: " + agent.packageFields.join(", ")
			: undefined,
		"\n" + agent.instructions,
	]
		.filter(Boolean)
		.join("\n");
}

function list(profile: string, json: boolean) {
	const { agents, errors } = specialistCatalog(profile);
	if (json) {
		const metadata = agents.map(({ instructions: _private, ...item }) => item);
		console.log(JSON.stringify({ version: 1, agents: metadata, errors }, null, 2));
		return;
	}
	for (const item of agents) console.log(label(item));
	if (!agents.length) console.log("No specialists in this profile.");
	for (const error of errors) console.error(error);
}

export function specialistCommand(profile: string, args: string[]) {
	const [action, name] = args;
	try {
		if (action === "list" && (args.length === 1 || (args.length === 2 && name === "--json")))
			return list(profile, !!name);
		if (action === "show" && args.length === 2)
			return console.log(specialistDetails(resolveSpecialist(profile, name)));
		if (action === "validate" && args.length === 1) {
			const { agents, errors } = specialistCatalog(profile);
			if (errors.length) throw new DelegateError(errors.join("\n"));
			console.log("Valid specialist definitions: " + agents.length);
			return;
		}
		throw new DelegateError("Usage: poly specialists list [--json] | show <name> | validate");
	} catch (error) {
		if (error instanceof SpecialistError) throw new DelegateError(error.message);
		throw error;
	}
}

export function registerSpecialists(pi: ExtensionAPI, profile: string) {
	pi.registerCommand("poly-specialists", {
		description: "Inspect profile specialists and their requirements",
		handler: async (args, ctx) => {
			if (!ctx.hasUI || ctx.mode !== "tui") return;
			try {
				const { agents, errors } = specialistCatalog(profile);
				for (const error of errors) ctx.ui.notify(error, "warning");
				if (!agents.length) return ctx.ui.notify("No specialists in this profile.", "info");
				const choice = args.trim() || (await ctx.ui.select("Specialists", agents.map(label)));
				if (!choice) return;
				const agent = agents.find((item) => item.name === choice || label(item) === choice);
				if (!agent) return ctx.ui.notify("Unknown specialist.", "warning");
				await ctx.ui.editor("Specialist preview · Changes are discarded", specialistDetails(agent));
			} catch (error) {
				ctx.ui.notify(
					error instanceof SpecialistError ? error.message : "Cannot inspect specialists.",
					"error",
				);
			}
		},
	});
}
