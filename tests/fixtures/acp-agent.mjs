#!/usr/bin/env node
import { Readable, Writable } from "node:stream";
import process from "node:process";
import { writeFileSync } from "node:fs";
import { agent, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";

// Protocol fixture only. No provider runtime, account, or network connection.
const fixture = JSON.parse(process.argv[3] || "{}");
const codex = fixture.provider === "codex";
const claude = fixture.provider === "claude";
const mode = codex ? process.env.INITIAL_AGENT_MODE || "read-only" : "default";
const availableModes = fixture.availableModes || [mode];
const model = codex
	? "codex-fixture-process"
	: claude
		? "claude-fixture-process"
		: "gemini-fixture-process";
let capture = { requests: [] };
function record(method, params) {
	capture.requests.push({ method, params });
	if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(capture));
}
function sessionResponse() {
	return {
		sessionId: "fixture-process",
		modes: {
			currentModeId: mode,
			availableModes: availableModes.map((id) => ({ id, name: "Ask" })),
		},
		configOptions: fixture.noModels
			? []
			: [
					{
						id: "model",
						name: "Model",
						category: "model",
						type: "select",
						currentValue: model,
						options: [{ value: model, name: "Fixture process" }],
					},
				],
	};
}
const app = agent({ name: "fixture" })
	.onRequest("initialize", ({ params }) => {
		if (params.clientInfo.name !== "pi-poly-agent") throw new Error("Unexpected client identity");
		capture = {
			...params,
			initialMode: process.env.INITIAL_AGENT_MODE,
			literalArgs: process.argv.slice(4),
			requests: [],
		};
		record("initialize", params);
		return {
			protocolVersion: PROTOCOL_VERSION,
			agentCapabilities: codex || claude ? { auth: { status: {} }, loadSession: claude } : {},
			agentInfo: { name: "fixture", version: "0.0.0" },
			authMethods: claude ? [] : [{ id: "oauth-personal", name: "Fixture native auth" }],
		};
	})
	.onRequest("auth/status", { parse: (params) => params }, () => {
		record("auth/status", {});
		return { state: fixture.state || "authenticated" };
	})
	.onRequest("session/new", ({ params }) => {
		record("session/new", params);
		return sessionResponse();
	})
	.onRequest("session/load", ({ params }) => {
		record("session/load", params);
		return sessionResponse();
	})
	.onRequest("session/set_mode", async ({ params, client }) => {
		record("session/set_mode", params);
		if (!availableModes.includes(params.modeId)) throw new Error("Prompting mode required");
		if (fixture.autoFallback && params.modeId === "auto")
			await client.notify("session/update", {
				sessionId: params.sessionId,
				update: { sessionUpdate: "current_mode_update", currentModeId: "acceptEdits" },
			});
		return {};
	})
	.onRequest("session/set_config_option", ({ params }) => {
		record("session/set_config_option", params);
		return { configOptions: [] };
	})
	.onRequest("session/prompt", async ({ params, client }) => {
		record("session/prompt", params);
		const permission = await client.request("session/request_permission", {
			sessionId: params.sessionId,
			toolCall: {
				toolCallId: "fixture-tool",
				title: "Fixture permission",
				kind: "read",
				rawInput: { path: "/tmp/fixture" },
			},
			options: [{ optionId: "fixture-once", kind: "allow_once", name: "Allow once" }],
		});
		if (permission.outcome.outcome !== "selected") return { stopReason: "cancelled" };
		await client.notify("session/update", {
			sessionId: params.sessionId,
			update: {
				sessionUpdate: "agent_message_chunk",
				content: { type: "text", text: "ACP subprocess fixture succeeded" },
			},
		});
		return { stopReason: "end_turn" };
	});

process.stdin.resume();
const connection = app.connect(
	ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
await connection.closed;
