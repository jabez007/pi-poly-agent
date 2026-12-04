import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const { version, dependencies } = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string; dependencies: Record<string, string> };

export const CLIENT_INFO = { name: "pi-poly-agent", version };
export const DEPENDENCY_PINS = Object.freeze(dependencies);

/**
 * Find a dependency the way Node resolves a bare import: the nearest `node_modules` above `from`.
 * A checkout and a global install keep dependencies inside the package; npx and project installs
 * put them beside it.
 */
export function dependencyDirectory(name: string, from = import.meta.dirname): string | undefined {
	for (let dir = from; ; dir = dirname(dir)) {
		const candidate = join(dir, "node_modules", name);
		if (existsSync(join(candidate, "package.json"))) return candidate;
		if (dir === dirname(dir)) return;
	}
}

export function installedVersion(name: string, from = import.meta.dirname): string | undefined {
	const directory = dependencyDirectory(name, from);
	if (!directory) return;
	return JSON.parse(readFileSync(join(directory, "package.json"), "utf8")).version;
}
