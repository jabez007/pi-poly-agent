import { createConnection } from "node:net";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
export { herdrEnvironment } from "./herdr-resume.ts";
import { polyResumeCommand, herdrEnvironment } from "./herdr-resume.ts";

type State = "idle" | "working" | "blocked";
type Report = { method: string; params: Record<string, unknown> };
let sequence = Date.now() * 1000;

/** A single pending slot bounds background work and discards superseded state. */
class Reports {
	private pending?: Report;
	private sending = false;
	private stopped = false;
	constructor(private socketPath: string) {}

	queue(report: Report): void {
		if (this.stopped) return;
		this.pending = report;
		if (!this.sending) void this.drain();
	}

	stop(): void {
		this.stopped = true;
		this.pending = undefined;
	}

	async release(identity: Record<string, string>): Promise<void> {
		this.stop();
		await this.send({ method: "pane.release_agent", params: identity });
	}

	private send(report: Report): Promise<void> {
		sequence = Math.max(sequence + 1, Date.now() * 1000);
		return deliver(this.socketPath, {
			id: `poly:${sequence}`,
			method: report.method,
			params: { ...report.params, seq: sequence },
		});
	}

	private async drain(): Promise<void> {
		this.sending = true;
		while (this.pending) {
			const report = this.pending;
			this.pending = undefined;
			await this.send(report);
			if (!this.stopped)
				await this.send({
					method: "pane.report_metadata",
					params: {
						pane_id: report.params.pane_id,
						source: "poly:display",
						agent: "pi",
						applies_to_source: "poly:pi",
						display_agent: "poly",
					},
				});
		}
		this.sending = false;
	}
}

function deliver(socketPath: string, request: unknown): Promise<void> {
	return new Promise((resolve) => {
		let socket: ReturnType<typeof createConnection> | undefined;
		const finish = () => {
			clearTimeout(timer);
			socket?.destroy();
			resolve();
		};
		const timer = setTimeout(finish, 250);
		timer.unref();
		try {
			const endpoint = process.platform === "win32" ? `\\\\.\\pipe\\${socketPath}` : socketPath;
			socket = createConnection(endpoint);
			socket.once("error", finish);
			socket.once("end", finish);
			socket.once("data", finish);
			socket.once("connect", () => {
				try {
					socket!.write(JSON.stringify(request) + "\n");
				} catch {
					finish();
				}
			});
		} catch {
			finish();
		}
	});
}

export function registerHerdr(pi: ExtensionAPI): void {
	if (!herdrEnvironment()) return;
	const reports = new Reports(process.env.HERDR_SOCKET_PATH!);
	// Herdr 0.9.5's reconcile_reported_resume drops commands whose agent differs
	// from its detected Pi process, even after this source acquires the pane.
	// Keep pi ownership with Poly display metadata until Herdr retains such commands.
	const identity = { pane_id: process.env.HERDR_PANE_ID!, source: "poly:pi", agent: "pi" };
	let context: ExtensionContext | undefined;
	let working = false;
	let blocked = 0;

	const publish = () => {
		if (context?.mode !== "tui") return;
		const state: State = blocked > 0 ? "blocked" : working ? "working" : "idle";
		const argv = polyResumeCommand(context.cwd, context.sessionManager.getSessionFile());
		const session = argv ? { agent_session_path: argv[5], resume_argv: argv } : {};
		reports.queue({ method: "pane.report_agent", params: { ...identity, state, ...session } });
	};

	// Event mapping follows the official Herdr Pi integration v9 at 6fe8f818b91a.
	pi.on("session_start", (_event, ctx) => {
		context = ctx;
		blocked = 0;
		working = !ctx.isIdle();
		publish();
	});
	pi.on("agent_start", (_event, ctx) => {
		context = ctx;
		working = true;
		publish();
	});
	pi.on("agent_settled", (_event, ctx) => {
		if (!ctx.isIdle()) return;
		context = ctx;
		working = false;
		publish();
	});
	const unsubscribe = pi.events.on("herdr:blocked", (event) => {
		const active = (event as { active?: boolean })?.active;
		blocked = Math.max(0, blocked + (active ? 1 : -1));
		publish();
	});
	pi.on("session_shutdown", (event, ctx) => {
		if (ctx.mode !== "tui") return;
		if (event.reason === "quit") {
			context = undefined;
			unsubscribe();
			return reports.release(identity);
		} else if (event.reason === "reload") {
			reports.stop();
			context = undefined;
			unsubscribe();
		}
	});
}

export async function confirmPiTool(pi: ExtensionAPI, ctx: ExtensionContext, tool: string) {
	const report = herdrEnvironment() && ctx.mode === "tui";
	if (report) pi.events.emit("herdr:blocked", { active: true, label: "Pi permission" });
	try {
		return await ctx.ui.confirm(
			`Allow ${tool}?`,
			"Approve this single Pi tool call? Inspect its arguments in the tool display.",
		);
	} finally {
		if (report) pi.events.emit("herdr:blocked", { active: false });
	}
}

export async function selectAcpPermission(
	pi: ExtensionAPI,
	context: ExtensionContext,
	title: string,
	choices: string[],
): Promise<string | undefined> {
	if (!herdrEnvironment() || context.mode !== "tui") return context.ui.select(title, choices);
	pi.events.emit("herdr:blocked", { active: true, label: "ACP permission" });
	try {
		return await context.ui.select(title, choices);
	} finally {
		pi.events.emit("herdr:blocked", { active: false });
	}
}
