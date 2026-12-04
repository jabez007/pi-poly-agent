import assert from "node:assert/strict";
import { test } from "node:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
	PROFILE,
	ProfileMoveRequired,
	SETTINGS,
	assertInteractiveResourceTrust,
	assertSafeProfile,
	bootstrap,
	defaultProfile,
	homeProfile,
} from "../src/profile.ts";
import { dependencyDirectory, installedVersion } from "../src/client-info.ts";
import { cliErrorMessage, commandOptions } from "../scripts/cli.ts";
import { launchResumeEnvironment } from "../src/herdr-resume.ts";

test("the default profile lives in the home directory, outside the installed package", () => {
	assert.equal(PROFILE, join(realpathSync(homedir()), ".poly", "agent"));
});

test("a home directory reached through a symlink still gives a safe default profile", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-linked-home-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	mkdirSync(join(root, "var", "home", "user"), { recursive: true });
	symlinkSync(join(root, "var", "home"), join(root, "home"));
	const profile = homeProfile(join(root, "home", "user"));
	assert.equal(profile, join(realpathSync(root), "var", "home", "user", ".poly", "agent"));
	assert.doesNotThrow(() => assertSafeProfile(profile));
	assert.equal(homeProfile(join(root, "missing")), join(root, "missing", ".poly", "agent"));
});

test("PI_POLY_PROFILE selects the profile, and the home profile is used without it", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-default-profile-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const home = join(root, "home", ".poly", "agent");
	const checkout = join(root, "checkout", ".poly", "agent");
	assert.equal(
		defaultProfile({ PI_POLY_PROFILE: join(root, "chosen") }, home, checkout),
		join(root, "chosen"),
	);
	assert.equal(defaultProfile({}, home, checkout), home);
});

test("a checkout profile from before 0.17.0 stops the command with the move instructions", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-checkout-profile-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const home = join(root, "home", ".poly", "agent");
	const checkout = join(root, "checkout", ".poly", "agent");
	mkdirSync(checkout, { recursive: true });
	assert.throws(
		() => defaultProfile({}, home, checkout),
		(error: Error) => {
			assert.ok(error instanceof ProfileMoveRequired);
			assert.equal(cliErrorMessage(error), error.message, "The CLI prints the move instructions");
			assert.match(error.message, /Poly 0\.17\.0 keeps its profile in /);
			assert.ok(error.message.includes(`Move ${checkout} to ${home}`));
			assert.ok(error.message.includes(`--profile ${checkout}`));
			return true;
		},
	);
	assert.equal(defaultProfile({ PI_POLY_PROFILE: checkout }, home, checkout), checkout);
	mkdirSync(home, { recursive: true });
	assert.equal(defaultProfile({}, home, checkout), home, "An existing home profile wins");
});

test("the CLI withholds the message of an unexpected error", () => {
	assert.doesNotMatch(cliErrorMessage(new Error("/secret/path")), /secret/);
});

test("every command uses PI_POLY_PROFILE unless --profile is supplied", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-profile-env-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const previous = process.env.PI_POLY_PROFILE;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_POLY_PROFILE;
		else process.env.PI_POLY_PROFILE = previous;
	});
	process.env.PI_POLY_PROFILE = join(root, "from-env");
	for (const command of ["bootstrap", "validate", "doctor", "launch", "delegate"])
		assert.equal(commandOptions([command]).profile, join(root, "from-env"), command);
	assert.equal(
		commandOptions(["launch", "--profile", join(root, "flag")]).profile,
		join(root, "flag"),
	);
});

test("Herdr restoration keeps a profile chosen through PI_POLY_PROFILE", () => {
	const chosen = join(tmpdir(), "poly-chosen-profile");
	assert.equal(launchResumeEnvironment(["launch"], chosen).PI_POLY_EXPLICIT_PROFILE, chosen);
	assert.equal(launchResumeEnvironment(["launch"], PROFILE).PI_POLY_EXPLICIT_PROFILE, "");
});

test("dependencies are found beside the package as well as inside it", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-hoisted-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const source = join(root, "node_modules", "@jabez007", "pi-poly-agent", "src");
	const hoisted = join(root, "node_modules", "@scope", "dep");
	mkdirSync(source, { recursive: true });
	mkdirSync(hoisted, { recursive: true });
	writeFileSync(join(hoisted, "package.json"), JSON.stringify({ version: "1.2.3" }));
	assert.equal(dependencyDirectory("@scope/dep", source), hoisted);
	assert.equal(installedVersion("@scope/dep", source), "1.2.3");
	const nested = join(
		root,
		"node_modules",
		"@jabez007",
		"pi-poly-agent",
		"node_modules",
		"@scope",
		"dep",
	);
	mkdirSync(nested, { recursive: true });
	writeFileSync(join(nested, "package.json"), JSON.stringify({ version: "2.0.0" }));
	assert.equal(installedVersion("@scope/dep", source), "2.0.0", "The nearest copy wins");
	assert.equal(dependencyDirectory("@scope/missing", source), undefined);
	assert.equal(installedVersion("@scope/missing", source), undefined);
});

test("installed dependencies resolve from this checkout", () => {
	assert.match(
		dependencyDirectory("@earendil-works/pi-coding-agent") || "",
		/node_modules[/\\]@earendil-works[/\\]pi-coding-agent$/,
	);
});

test("bootstrap replaces another Poly installation's extension entry", (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-moved-install-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const profile = join(root, "agent");
	bootstrap(profile);
	const checkout = join(root, "checkout");
	mkdirSync(join(checkout, "src"), { recursive: true });
	writeFileSync(join(checkout, "package.json"), JSON.stringify({ name: "pi-poly-agent" }));
	writeFileSync(join(checkout, "src", "extension.ts"), "");
	const removed = join(root, "lib", "node_modules", "pi-poly-agent", "src", "extension.ts");
	const other = join(root, "other", "src", "extension.ts");
	const settingsFile = join(profile, "settings.json");
	const write = (extensions: string[]) =>
		writeFileSync(
			settingsFile,
			JSON.stringify({ ...JSON.parse(readFileSync(settingsFile, "utf8")), extensions }),
		);
	const extensions = () => JSON.parse(readFileSync(settingsFile, "utf8")).extensions;
	write([removed, join(checkout, "src", "extension.ts")]);
	bootstrap(profile);
	assert.deepEqual(extensions(), [SETTINGS.extensions[0]]);
	assert.doesNotThrow(() => assertInteractiveResourceTrust(profile), "Nothing else needs trust");
	write([other, SETTINGS.extensions[0]]);
	bootstrap(profile);
	assert.deepEqual(
		extensions(),
		[other, SETTINGS.extensions[0]],
		"Other extensions keep their order",
	);
});
