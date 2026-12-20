import process from "node:process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Every test process gets empty auth stores. Never point a fixture at a real account.
const root = mkdtempSync(join(tmpdir(), "pi-poly-test-"));
process.env.HOME = root;
process.env.USERPROFILE = root;
process.env.XDG_CONFIG_HOME = join(root, "config");
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
process.env.PI_POLY_PROFILE = join(root, "poly-agent");
process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
process.env.CODEX_HOME = join(root, "codex");
process.env.MEMPALACE_CONFIG_DIR = join(root, "memory-unavailable");
process.env.PI_OFFLINE = "1";
for (const key of Object.keys(process.env)) {
	// A Git hook can otherwise redirect fixture commits to the caller's index.
	if (key.startsWith("GIT_")) delete process.env[key];
	if (
		/^(HERDR_|PI_POLY_SPECIALIST_TOOLS|PI_POLY_DELEGATE_RESULT|PI_POLY_LAUNCH|PI_POLY_EXPLICIT_PROFILE|PI_POLY_TRUST_NATIVE_RESOURCES)/.test(
			key,
		)
	)
		delete process.env[key];
	if (
		/^(ANTHROPIC_|GOOGLE_|GEMINI_|AGY_|PI_AGY_|CLAUDE_BRIDGE_|CLAUDE_CODE_OAUTH|OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|CODEX_CONFIG|MODEL_PROVIDER|DEFAULT_AUTH_REQUEST|OPENAI_FEDERATION_RULE_ID|OPENAI_IDENTITY_TOKEN_FILE|KIMI_API_KEY|ZAI_API_KEY)/.test(
			key,
		)
	)
		delete process.env[key];
}
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
