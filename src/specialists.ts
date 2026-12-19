import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { assertNoSecrets } from "./secrets.ts";

export class SpecialistError extends Error {}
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
