import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { assertSafeProfile, readConfiguration } from "./profile.ts";
import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { specialistProblem } from "./specialist-tools.ts";
import { assertNoSecrets } from "./secrets.ts";

export class SpecialistError extends Error {}
const filename = /^[\w.-]+\.md$/;
const MAX_BYTES = 65536;
const portableFields = new Set(["name", "description", "model", "tools"]);
const packageFields = new Set([
	"runner",
	"async",
	"systemPromptMode",
	"extensions",
	"inheritSkills",
	"inheritProjectContext",
	"skills",
	"excludeTools",
	"thinking",
	"allowNestedSubagents",
	"allowedAgents",
	"output",
	"outputMode",
	"defaultReads",
]);

function invalid(reason: string): never {
	throw new SpecialistError("Specialist " + reason + ".");
}

function readHeader(text: string) {
	if (Buffer.byteLength(text) > MAX_BYTES || /\p{Cc}/u.test(text.replace(/[\r\n\t]/g, "")))
		invalid("must be plain Markdown up to 64 KiB");
	try {
		assertNoSecrets(text);
		const parsed = parseFrontmatter(text);
		assertNoSecrets(parsed);
		return parsed;
	} catch {
		return invalid("contains malformed frontmatter or possible sensitive content");
	}
}

export function checkModel(model: unknown): string {
	if (typeof model !== "string" || !/^[\w-]+\/[\w.:[\]-]+$/.test(model))
		invalid("model must use provider/model");
	return model;
}

function parseTools(value: unknown) {
	if (value === undefined) return;
	if (typeof value !== "string") invalid("tools must be a comma-separated string");
	const names = value.split(",").map((v) => v.trim());
	if (names.some((name) => !/^[a-zA-Z][\w-]*$/.test(name)) || new Set(names).size !== names.length)
		invalid("tools must be distinct literal names");
	return names;
}

/** Interpret data only. Never import runners or silently discard execution requirements. */
export function parseSpecialist(text: string) {
	const { frontmatter: data, body } = readHeader(text);
	const { name, description } = data;
	if (typeof name !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(name))
		invalid("name must be a lowercase slug up to 64 characters");
	if (typeof description !== "string" || !description.trim() || /\p{Cc}/u.test(description))
		invalid("needs a one-line description");
	if (!body.trim()) invalid("has no instructions");
	const fields = Object.keys(data)
		.filter((k) => !portableFields.has(k))
		.sort();
	if (fields.some((k) => !packageFields.has(k))) invalid("has unsupported frontmatter");
	return {
		name,
		description: description.trim(),
		model: data.model === undefined ? undefined : checkModel(data.model),
		tools: parseTools(data.tools),
		packageFields: fields,
		instructions: body.trim(),
	};
}

export type Specialist = ReturnType<typeof parseSpecialist>;

export type ProfileSpecialist = Specialist & { file: string };
type Catalog = { agents: ProfileSpecialist[]; errors: string[] };

function profileOverrides(profile: string) {
	const file = join(profile, "settings.json");
	if (!lstatSync(file, { throwIfNoEntry: false })) return {};
	assertSafeProfile(file);
	const settings = readConfiguration(file) as {
		subagents?: { agentOverrides?: Record<string, unknown> };
	};
	const overrides = settings.subagents?.agentOverrides;
	if (overrides === undefined) return {};
	if (!overrides || typeof overrides !== "object" || Array.isArray(overrides))
		invalid("overrides are malformed");
	return overrides;
}

function readDefinition(
	root: string,
	file: string,
	overrides: Record<string, unknown>,
): ProfileSpecialist {
	const path = join(root, file);
	const stat = lstatSync(path);
	if (!stat.isFile() || stat.size > MAX_BYTES) invalid("must be a regular file up to 64 KiB");
	const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
	const agent = parseSpecialist(text);
	if (Object.hasOwn(overrides, agent.name)) {
		const local = overrides[agent.name];
		if (!local || typeof local !== "object" || Array.isArray(local))
			invalid("override must be an object");
		if ("model" in local) agent.model = checkModel(local.model);
		if (Object.keys(local).some((key) => key !== "model"))
			agent.packageFields.push("agentOverrides");
	}
	return { ...agent, file };
}

/** Only direct profile Markdown entries participate. No project, PATH or package lookup. */
export function specialistCatalog(profile: string): Catalog {
	const root = join(profile, "agents");
	let files: string[];
	let overrides: Record<string, unknown>;
	try {
		assertSafeProfile(root);
		if (!lstatSync(root, { throwIfNoEntry: false })) return { agents: [], errors: [] };
		files = readdirSync(root)
			.filter((file) => file.endsWith(".md") && !file.endsWith(".chain.md"))
			.sort();
		overrides = profileOverrides(profile);
	} catch {
		return invalid("directory or profile settings are unsafe or unreadable");
	}
	const groups = new Map<string, ProfileSpecialist[]>();
	const errors: string[] = [];
	for (const file of files) {
		try {
			if (!filename.test(file))
				invalid("filename must use letters, numbers, dots, underscores or hyphens");
			const agent = readDefinition(root, file, overrides);
			const group = groups.get(agent.name) ?? [];
			group.push(agent);
			groups.set(agent.name, group);
		} catch (error) {
			const label = filename.test(file) ? file : "<invalid filename>";
			errors.push(
				label +
					": " +
					(error instanceof SpecialistError ? error.message : "Cannot read specialist."),
			);
		}
	}
	const agents: ProfileSpecialist[] = [];
	for (const group of groups.values()) {
		if (group.length === 1) agents.push(group[0]);
		else
			for (const agent of group) errors.push(agent.file + ": duplicate specialist " + agent.name);
	}
	return { agents: agents.sort((a, b) => a.name.localeCompare(b.name)), errors };
}

export function resolveSpecialist(profile: string, name: string): ProfileSpecialist {
	const found = specialistCatalog(profile).agents.find((agent) => agent.name === name);
	if (!found) invalid("not found or ambiguous. Check the profile's agents directory");
	return found;
}

/** Bind the TUI preview to the effective profile definition read by the CLI. */
export function specialistDigest(agent: ProfileSpecialist) {
	return createHash("sha256").update(JSON.stringify(agent)).digest("hex");
}

export function specialistTask(agent: ProfileSpecialist, task: string, model: string) {
	const problem = specialistProblem(agent, model.split("/")[0]);
	if (problem) throw new SpecialistError(problem);
	const text = ["Specialist: " + agent.name, agent.instructions, "Assignment", task].join("\n\n");
	if (Buffer.byteLength(text) > MAX_BYTES || /\p{Cc}/u.test(text.replace(/[\n\t]/g, "")))
		invalid("assignment exceeds 64 KiB or contains controls");
	try {
		assertNoSecrets(text);
	} catch {
		invalid("assignment contains possible sensitive content");
	}
	return text;
}
