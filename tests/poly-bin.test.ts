import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { bootstrap } from "../src/profile.ts";

test("poly bin reaches the existing CLI from outside the checkout", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-bin-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const profile = join(root, "profile");
	bootstrap(profile);
	const bin = join(root, "bin");
	mkdirSync(bin);
	symlinkSync(resolve("bin/poly.mjs"), join(bin, "poly"));
	const result = spawnSync("poly", ["validate", "--profile", profile], {
		cwd: root,
		env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` },
		encoding: "utf8",
		timeout: 15000,
	});
	assert.equal(result.status, 0, result.stderr);
	const report = JSON.parse(result.stdout);
	assert.equal(report.dependencies, "pinned");
	assert.match(report.claude, /off/);
});
