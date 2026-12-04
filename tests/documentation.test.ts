import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { checkDocumentation } from "../scripts/check-docs.ts";

test("documentation checker validates local links, headings, commands and JSON examples", () => {
	const root = mkdtempSync(join(tmpdir(), "poly-docs-"));
	mkdirSync(join(root, "docs"));
	writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { bootstrap: "fixture" } }));
	writeFileSync(
		join(root, "README.md"),
		"# Fixture\n[guide](docs/guide.md#setup)\nnpm run bootstrap\n",
	);
	writeFileSync(join(root, "docs/guide.md"), '# Guide\n## Setup\n```json\n{"version":1}\n```\n');
	assert.deepEqual(checkDocumentation(root), []);
	writeFileSync(join(root, "README.md"), "[missing](gone.md)\nnpm run unknown\n```json\n{\n```\n");
	assert.equal(checkDocumentation(root).length, 3);
});

test("shipped documentation resolves without repository-only tests and lockfiles", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-package-docs-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const manifest = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
	for (const file of ["README.md", "LICENSE", "package.json", ...manifest.files]) {
		const target = join(root, file);
		mkdirSync(dirname(target), { recursive: true });
		cpSync(resolve(file), target, { recursive: true });
	}
	assert.deepEqual(checkDocumentation(root), []);
});
