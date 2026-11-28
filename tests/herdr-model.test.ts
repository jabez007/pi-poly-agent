import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	createAgentSession,
	DefaultResourceLoader,
	ModelRegistry,
	ModelRuntime,
	SessionManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { deterministicProvider } from "./fixtures/deterministic-provider.ts";

test("Pi restores an available configured model from its session without a model override", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "poly-model-restore-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const runtime = await ModelRuntime.create({
		authPath: join(root, "auth.json"),
		modelsPath: null,
		allowModelNetwork: false,
		refreshOnCreate: false,
	});
	new ModelRegistry(runtime).registerProvider(
		deterministicProvider("kimi-coding", () => {
			throw new Error("No model request allowed during restoration");
		}),
	);
	await runtime.refresh();
	assert.equal(runtime.hasConfiguredAuth("kimi-coding"), true);
	const original = SessionManager.create(root, join(root, "sessions"));
	original.appendModelChange("kimi-coding", "fixture");
	original.appendMessage({ role: "user", content: "Retained history", timestamp: 1 });
	const settings = SettingsManager.inMemory({ defaultProvider: "openai-codex" });
	const resources = new DefaultResourceLoader({
		cwd: root,
		agentDir: root,
		settingsManager: settings,
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		noContextFiles: true,
	});
	await resources.reload();
	const { session } = await createAgentSession({
		cwd: root,
		agentDir: root,
		sessionManager: SessionManager.open(original.getSessionFile()!),
		modelRuntime: runtime,
		settingsManager: settings,
		resourceLoader: resources,
	});
	t.after(() => session.dispose());
	assert.equal(session.model?.provider, "kimi-coding");
	assert.equal(session.model?.id, "fixture");
});
