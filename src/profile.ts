import {
	existsSync,
	lstatSync,
	mkdirSync,
	realpathSync,
	readFileSync,
	writeFileSync,
	renameSync,
	rmSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, join, resolve, isAbsolute } from "node:path";
import {
	defaultPolicy,
	validatePolicy,
	assertRequest,
	isAcpProvider,
	type Activation,
	type AcpAgentConfiguration,
	type Policy,
} from "./policy.ts";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";

/**
 * The profile under a home directory. The home directory is resolved first, because
 * assertSafeProfile rejects a symlink anywhere in the path, and some systems link /home elsewhere.
 * Symlinks at `.poly` and below are still rejected.
 */
export function homeProfile(home = homedir()): string {
	let canonical = home;
	try {
		canonical = realpathSync(home);
	} catch {
		// A missing home directory has no links to resolve.
	}
	return join(canonical, ".poly", "agent");
}
/** The default profile. It lives outside the package, so reinstalling Poly keeps logins and settings. */
export const PROFILE = homeProfile();
/** Where a checkout kept its profile before 0.17.0. */
export const CHECKOUT_PROFILE = resolve(import.meta.dirname, "../.poly/agent");

/** A checkout profile from before 0.17.0 still holds the user's logins, and the home profile does not exist yet. */
export class ProfileMoveRequired extends Error {
	constructor(home: string, checkout: string) {
		super(
			`Poly 0.17.0 keeps its profile in ${home}. Move ${checkout} to ${home}, or pass --profile ${checkout}.`,
		);
	}
}

/** The profile a command uses without `--profile`: `PI_POLY_PROFILE`, else the home profile. */
export function defaultProfile(
	env: NodeJS.ProcessEnv = process.env,
	home = PROFILE,
	checkout = CHECKOUT_PROFILE,
): string {
	if (env.PI_POLY_PROFILE) return resolve(env.PI_POLY_PROFILE);
	// Refuse to start an empty home profile while the checkout still holds the user's logins.
	if (!existsSync(home) && existsSync(checkout)) throw new ProfileMoveRequired(home, checkout);
	return home;
}
export const SETTINGS = {
	defaultProvider: "openai-codex",
	enabledModels: [
		"openai-codex/*",
		"codex-acp/*",
		"kimi-coding/*",
		"zai/*",
		"claude-bridge/*",
		"claude-acp/*",
		"antigravity-acp/*",
	],
	compaction: { enabled: false },
	retry: { enabled: false },
	cacheWarming: "off",
	packages: [],
	extensions: [resolve(import.meta.dirname, "extension.ts")],
};

export function readConfiguration(file: string): unknown {
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		throw new Error("Configuration is missing or malformed; values withheld");
	}
}

// Register only Poly's extension; preserve Pi's saved preferences and resources.
export function bootstrap(profile = PROFILE): void {
	assertSafeProfile(profile);
	mkdirSync(profile, { recursive: true, mode: 0o700 });
	const settings = join(profile, "settings.json");
	if (!existsSync(settings)) createOrCheck(settings, SETTINGS);
	validateSettings(settings);
	const current = readConfiguration(settings) as Record<string, any>;
	const extensions = registeredExtensions(current.extensions || []);
	if (JSON.stringify(extensions) !== JSON.stringify(current.extensions)) {
		current.extensions = extensions;
		writeFileSync(settings, JSON.stringify(current, null, 2) + "\n", { mode: 0o600 });
	}
	const policyFile = join(profile, "poly.json");
	if (!existsSync(policyFile)) createOrCheck(policyFile, defaultPolicy());
	loadPolicy(profile);
}

/**
 * Register this installation's extension and drop entries for other Poly installations.
 * A reinstall under another path, such as the move to `@jabez007/pi-poly-agent`, would otherwise
 * leave the old entry, which loads a second copy of Poly or names a missing file.
 */
function registeredExtensions(entries: unknown[]): unknown[] {
	const extension = SETTINGS.extensions[0];
	const kept = entries.filter((entry) => entry === extension || !isPolyExtension(entry));
	return kept.includes(extension) ? kept : [extension, ...kept];
}

const POLY_PACKAGES = new Set(["pi-poly-agent", "@jabez007/pi-poly-agent"]);

/** An entry is Poly's when it names `src/extension.ts` in a Poly package, or in a removed `pi-poly-agent` directory. */
export function isPolyExtension(entry: unknown): boolean {
	if (typeof entry !== "string" || !isAbsolute(entry)) return false;
	if (basename(entry) !== "extension.ts" || basename(dirname(entry)) !== "src") return false;
	const root = dirname(dirname(entry));
	try {
		return POLY_PACKAGES.has(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name);
	} catch {
		return !existsSync(root) && basename(root) === "pi-poly-agent";
	}
}

function validateSettings(file: string): void {
	if (lstatSync(file).isSymbolicLink()) throw new Error("Managed settings must not be a symlink");
	const settings = readConfiguration(file) as Record<string, unknown>;
	if (!settings || typeof settings !== "object" || Array.isArray(settings))
		throw new Error("Managed settings must be a JSON object");
	validateSafetySettings(settings);
	for (const key of ["compaction", "retry", "cacheWarming"] as const)
		if (settings[key] === undefined)
			throw new Error("Managed safety setting missing; existing configuration was left untouched");
}

/** Native Pi owns resource and display settings. These execution safeguards remain fixed. */
export function validateSafetySettings(settings: Record<string, any>): void {
	for (const key of ["compaction", "retry", "cacheWarming"] as const) {
		if (
			settings[key] !== undefined &&
			JSON.stringify(settings[key]) !== JSON.stringify(SETTINGS[key])
		)
			throw new Error("Managed safety settings differ; existing configuration was left untouched");
	}
	if (settings.defaultProjectTrust === "always")
		throw new Error("Project trust must be decided by the user");
}

export function loadPolicy(profile = PROFILE): Policy {
	assertSafeProfile(profile);
	const file = join(profile, "poly.json");
	if (lstatSync(file).isSymbolicLink()) throw new Error("Policy must not be a symlink");
	const value = readConfiguration(file);
	const policy = validatePolicy(value);
	legacyNotice(profile, value);
	return policy;
}

export function assertSafeProfile(profile: string): void {
	let path = resolve(profile);
	while (path !== dirname(path)) {
		if (existsSync(path) && lstatSync(path).isSymbolicLink())
			throw new Error("Profile path contains a symlink");
		path = dirname(path);
	}
}

export type RememberedAcpModel = { id: string; name: string };

export function rememberedAcpModels(profile: string, provider: string): RememberedAcpModel[] {
	const policy = loadPolicy(profile);
	try {
		assertRequest(provider, policy, true);
	} catch {
		return [];
	}
	return readModelCache(profile)[provider] || [];
}

export function rememberAcpModels(
	profile: string,
	provider: string,
	models: RememberedAcpModel[],
): boolean {
	const file = join(profile, "acp-models.json");
	const temporary = join(profile, `.acp-models-${randomUUID()}.tmp`);
	let created = false;
	try {
		assertSafeProfile(file);
		const cache = readModelCache(profile);
		cache[provider] = models.map(({ id, name }) => ({ id, name }));
		writeFileSync(temporary, JSON.stringify(cache, null, 2) + "\n", { flag: "wx", mode: 0o600 });
		created = true;
		renameSync(temporary, file);
		return true;
	} catch {
		return false;
	} finally {
		try {
			if (created) rmSync(temporary, { force: true });
		} catch {
			/* An optional metadata cache must not replace runtime diagnostics. */
		}
	}
}

function readModelCache(profile: string): Record<string, RememberedAcpModel[]> {
	const file = join(profile, "acp-models.json");
	try {
		assertSafeProfile(file);
		if (!existsSync(file)) return {};
		const value = readConfiguration(file) as Record<string, unknown>;
		return Object.fromEntries(
			Object.keys(value)
				.filter(isAcpProvider)
				.flatMap((provider) => {
					const models = value[provider];
					if (!Array.isArray(models) || !models.every(validRememberedModel)) return [];
					return [[provider, models.map(({ id, name }) => ({ id, name }))]];
				}),
		);
	} catch {
		return {};
	}
}

function validRememberedModel(value: unknown): value is RememberedAcpModel {
	const model = value as RememberedAcpModel;
	return (
		!!model &&
		typeof model.id === "string" &&
		!!model.id &&
		typeof model.name === "string" &&
		!!model.name
	);
}

function createOrCheck(file: string, value: unknown): void {
	const content = `${JSON.stringify(value, null, 2)}\n`;
	if (existsSync(file)) {
		if (lstatSync(file).isSymbolicLink() || readFileSync(file, "utf8") !== content) {
			throw new Error("Existing configuration differs; bootstrap left it untouched");
		}
		return;
	}
	writeFileSync(file, content, { flag: "wx", mode: 0o600 });
}

export function runtimePath(a: Activation, name: string): string {
	const candidates = a.path
		? [a.path]
		: (process.env.PATH || "")
				.split(":")
				.filter(Boolean)
				.map((directory) => join(directory, name));
	for (const candidate of candidates) {
		try {
			accessSync(candidate, constants.X_OK);
			if (lstatSync(candidate).isDirectory()) continue;
			return resolve(candidate);
		} catch {
			/* Try the next PATH entry. */
		}
	}
	throw new Error(`Cannot find ${name}; install it on PATH or set its path in poly.json`);
}

export function validateProfile(profile = PROFILE): Policy {
	assertSafeProfile(profile);
	if (!existsSync(join(profile, "settings.json")))
		throw new Error("Missing profile; run bootstrap first");
	validateSettings(join(profile, "settings.json"));
	return loadPolicy(profile);
}

const noticed = new Set<string>();
function legacyNotice(profile: string, value: any): void {
	if (noticed.has(profile)) return;
	const retired = ["review", "runtime", "sha256"];
	const oldActivation = [value?.claude, value?.google].some((a) =>
		retired.some((field) => a && Object.hasOwn(a, field)),
	);
	const oldConfiguration = [
		"agents",
		"roles",
		"packages",
		"concurrency",
		"timeoutMs",
		"integrations",
		"workflows",
		"recipes",
		"orchestration",
		"policy",
		"providers",
		"ui",
	].some((field) => Object.hasOwn(value, field));
	const oldContext = value.context && Object.keys(value.context).some((key) => key !== "catchUp");
	const oldFiles = ["platform.json", "orchestration.json", "integrations.json"].some((file) =>
		existsSync(join(profile, file)),
	);
	if (oldActivation || oldConfiguration || oldFiles || oldContext) {
		noticed.add(profile);
		console.warn("v0.6 ignores retired orchestration and runtime-review configuration.");
	}
}

export function validateProjectSafetySettings(cwd: string): void {
	const file = join(resolve(cwd), ".pi/settings.json");
	if (existsSync(file)) validateSafetySettings(readConfiguration(file) as Record<string, unknown>);
}

export class ResourceTrustRequired extends Error {
	constructor() {
		super(
			"Native Pi resources have application-process privileges. Review this profile's packages/extensions/MCP configuration, then launch with --trust-native-resources once. No resources were loaded. See docs/pi-ecosystem.md.",
		);
	}
}
/** User-owned trust acknowledgment, separate from Pi's native per-project trust store. */
export function trustInteractiveResources(profile: string): void {
	assertSafeProfile(profile);
	const file = join(profile, "interactive-trust.json");
	assertSafeProfile(file);
	createOrCheck(file, { version: 1, nativeResources: "trusted-application-code" });
}
export function assertInteractiveResourceTrust(profile: string): void {
	const settings = readConfiguration(join(profile, "settings.json")) as Record<string, any>;
	const executable =
		settings.extensions?.some((path: string) => path !== SETTINGS.extensions[0]) ||
		settings.packages?.length ||
		existsSync(join(profile, "extensions")) ||
		existsSync(join(profile, "mcp.json"));
	if (!executable) return;
	const file = join(profile, "interactive-trust.json");
	if (!existsSync(file)) throw new ResourceTrustRequired();
	assertSafeProfile(file);
	const trust = readConfiguration(file) as any;
	if (trust.version !== 1 || trust.nativeResources !== "trusted-application-code")
		throw new ResourceTrustRequired();
}

export function configuredAgentCommand(agent: AcpAgentConfiguration, id: string): string {
	try {
		return runtimePath(
			{ enabled: agent.enabled, path: isAbsolute(agent.command) ? agent.command : undefined },
			agent.command,
		);
	} catch {
		throw new Error(
			`Cannot resolve acpAgents.${id}.command; check PATH or its configured absolute path.`,
		);
	}
}
