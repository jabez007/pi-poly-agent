import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import {
	DefaultPackageManager,
	DefaultResourceLoader,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { loadThemeFromPath } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { bootstrap } from "../src/profile.ts";

test("pi-git-diff 0.1.1 loads beside Poly and renders an external Git edit on pinned Pi", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-diff-package-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const archive = resolve("tests/fixtures/vendor/pi-git-diff-0.1.1.tgz");
	const review = JSON.parse(
		readFileSync(resolve("tests/fixtures/vendor/pi-git-diff-0.1.1.review.json"), "utf8"),
	);
	assert.equal(
		"sha512-" + createHash("sha512").update(readFileSync(archive)).digest("base64"),
		review.integrity,
	);
	execFileSync("tar", ["-xzf", archive, "-C", root]);
	const pkg = join(root, "package");
	assert.equal(JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version, "0.1.1");
	const project = join(root, "project");
	mkdirSync(project);
	const git = (args: string[]) => execFileSync("git", args, { cwd: project, stdio: "ignore" });
	git(["init", "-b", "main"]);
	git(["config", "user.name", "Fixture"]);
	git(["config", "user.email", "fixture@example.invalid"]);
	writeFileSync(join(project, "example.txt"), "before external edit\n");
	git(["add", "."]);
	git(["commit", "-m", "base"]);
	// A runtime can write directly to disk without invoking Pi's edit tool.
	writeFileSync(join(project, "example.txt"), "after external edit\n");
	const profile = join(root, "profile");
	bootstrap(profile);
	const previous = process.env.PI_POLY_PROFILE;
	process.env.PI_POLY_PROFILE = profile;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_POLY_PROFILE;
		else process.env.PI_POLY_PROFILE = previous;
	});
	const settings = SettingsManager.create(project, profile, { projectTrusted: false });
	await new DefaultPackageManager({
		cwd: project,
		agentDir: profile,
		settingsManager: settings,
	}).installAndPersist(pkg);
	const loader = new DefaultResourceLoader({
		cwd: project,
		agentDir: profile,
		settingsManager: settings,
		noContextFiles: true,
	});
	await loader.reload();
	assert.deepEqual(loader.getExtensions().errors, []);
	const extensions = loader.getExtensions().extensions;
	const commands = extensions.flatMap((extension) => [...extension.commands.keys()]);
	assert.equal(commands.filter((name) => name === "diff").length, 1);
	assert.ok(commands.includes("poly-status"));
	const diff = extensions.find((extension) => extension.commands.has("diff"))!;
	const theme = loadThemeFromPath(
		resolve("node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/dark.json"),
	);
	let rendered = "";
	await diff.commands.get("diff")!.handler("", {
		cwd: project,
		mode: "tui",
		hasUI: true,
		ui: {
			custom: async (factory: any) => {
				const view = factory(
					{ terminal: { rows: 30 }, requestRender: () => {} },
					theme,
					{},
					() => {},
				);
				const deadline = Date.now() + 3000;
				while (!rendered.includes("after external edit")) {
					rendered = view.render(120).join("\n");
					assert.ok(Date.now() < deadline, rendered);
					await delay(10);
				}
				view.handleInput("q");
			},
		},
	} as any);
	assert.match(rendered, /after external edit/);
});
