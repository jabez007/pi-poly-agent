import { readFileSync } from "node:fs";

const { version, dependencies } = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string; dependencies: Record<string, string> };

export const CLIENT_INFO = { name: "pi-poly-agent", version };
export const DEPENDENCY_PINS = Object.freeze(dependencies);
