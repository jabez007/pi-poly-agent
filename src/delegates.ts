import { assertNoSecrets } from "./secrets.ts";
import { existsSync } from "node:fs";
import {
	changedSession,
	nextAssignmentPath,
	paneSession,
	DelegateError,
	checkedWaitPath,
	delegateOutcomePath,
	delegateRecords,
	delegateServer,
	herdr,
	herdrEnvironment,
	readDelegateOutcome,
	readDelegate,
	type DelegateRecord,
} from "./herdr-resume.ts";

export function validateTask(task: string) {
	if (
		/^(?:[!/]|--)/.test(task.trimStart()) ||
		/\p{Cc}/u.test(task.replaceAll("\n", "")) ||
		Buffer.byteLength(task) > 65536
	)
		throw new DelegateError(
			"Use a plain text task up to 64 KiB without commands or terminal controls.",
		);
	try {
		assertNoSecrets(task);
	} catch {
		throw new DelegateError("Possible sensitive content. Task not sent.");
	}
}

export const DELEGATE_ROLE = /^[a-z][a-z0-9-]{0,63}$/;

interface HerdrAgent {
	pane_id: string;
	terminal_id: string;
	agent: string;
	agent_status: string;
	display_agent?: string;
	agent_session?: { value?: string };
	cwd?: string;
}

export async function liveAgents(): Promise<Map<string, HerdrAgent>> {
	const agents = new Map<string, HerdrAgent>();
	if (!herdrEnvironment()) return agents;
	try {
		for (const agent of (await herdr(["agent", "list"], false, 1500)).agents) {
			if (
				/^w[0-9]+:p[0-9]+$/.test(agent.pane_id) &&
				typeof agent.terminal_id === "string" &&
				typeof agent.agent === "string" &&
				/^[a-zA-Z0-9_-]+$/.test(agent.agent)
			)
				agents.set(agent.pane_id, agent);
		}
	} catch {
		// Durable records are still browsable while Herdr is unavailable.
	}
	return agents;
}

export function liveState(agent: HerdrAgent) {
	return ["idle", "working", "blocked", "done", "unknown"].includes(agent.agent_status)
		? agent.agent_status
		: "unavailable";
}

export async function delegateState(
	record: DelegateRecord,
	live?: Map<string, HerdrAgent>,
): Promise<string> {
	if (!herdrEnvironment()) return "offline";
	if (delegateServer(record) === "other") return "another Herdr server";
	try {
		const agent = live
			? live.get(record.pane)
			: (await herdr(["agent", "get", record.pane], false, 1000))?.agent;
		if (!["pi", "poly"].includes(agent?.agent)) return "unavailable";
		if (changedSession(record, agent)) return "replaced";
		return liveState(agent);
	} catch {
		return "unavailable";
	}
}

/** Allowlist fields for terminal and JSON consumers. A record can contain private or foreign data. */
function summary(profile: string, record: DelegateRecord) {
	const {
		id,
		model,
		pane,
		parent,
		startedAt,
		ceiling,
		project,
		checkout,
		branch,
		role,
		submission,
	} = record;
	const answered = existsSync(checkedWaitPath(profile, record.resultPath, id));
	const outcome = answered
		? undefined
		: readDelegateOutcome(checkedWaitPath(profile, delegateOutcomePath(record.resultPath), id));
	return {
		id,
		model,
		pane,
		parent,
		startedAt,
		ceiling,
		project,
		checkout,
		branch,
		role,
		specialist: record.specialist,
		previous: record.previous,
		assignment: record.assignment,
		baseRevision: record.baseRevision,
		dirtyAtStart: record.dirtyAtStart,
		superseded: existsSync(nextAssignmentPath(profile, record)),
		submission: submission ?? "unknown",
		result: answered ? "yes" : (outcome?.status ?? "no"),
		reason: outcome?.reason,
		session: record.piSession ?? record.session,
		server: herdrEnvironment() ? delegateServer(record) : "offline",
	};
}

function restoredSession(profile: string, record: DelegateRecord, agent: HerdrAgent) {
	if (!record.piSession || agent.display_agent !== "poly" || !["pi", "poly"].includes(agent.agent))
		return false;
	if (agent.agent_session?.value && agent.agent_session.value !== record.piSession) return false;
	const state = paneSession(profile, agent.pane_id);
	return state?.session === record.piSession && !state.delegate;
}

function reconcile(
	profile: string,
	record: DelegateRecord,
	live: Map<string, HerdrAgent>,
	state: string,
) {
	if (delegateServer(record) !== "this") return {};
	const matches = [...live.values()].filter((agent) => restoredSession(profile, record, agent));
	if (matches.length > 1) return { recovery: "ambiguous" };
	if (matches.length === 1) return { recovery: "restored", restoredPane: matches[0].pane_id };
	if (state !== "unavailable" && state !== "replaced") {
		const current = paneSession(profile, record.pane);
		const id = record.launchId || record.id;
		if (current && current.delegate === id && current.session === record.piSession)
			return { recovery: "original" };
	}
	if (record.submission === "uncertain") return { recovery: "check-delivery" };

	return { recovery: existsSync(record.piSession!) ? "session-saved" : "disconnected" };
}

export async function focusRestored(profile: string, id: string) {
	const record = readDelegate(profile, id);
	if (!record.piSession || !herdrEnvironment() || delegateServer(record) !== "this")
		throw new DelegateError("Use the original Herdr server.");
	const live = await liveAgents();
	const { restoredPane } = reconcile(profile, record, live, "unavailable");
	if (!restoredPane) throw new DelegateError("No unique restored conversation. Inspect Herdr.");
	const agent = (await herdr(["agent", "get", restoredPane]))?.agent;
	if (
		agent?.pane_id !== restoredPane ||
		agent.terminal_id !== live.get(restoredPane)?.terminal_id ||
		!restoredSession(profile, record, agent)
	)
		throw new DelegateError("The restored conversation changed. Refresh before focusing.");
	await herdr(["agent", "focus", restoredPane]);
}

async function recoverySnapshot(records: DelegateRecord[]) {
	if (herdrEnvironment() && records.some((r) => r.piSession)) return liveAgents();
}

export async function delegateSummaries(
	profile: string,
	project?: string,
	live?: Map<string, HerdrAgent>,
) {
	const records = delegateRecords(profile);
	live ??= await recoverySnapshot(records);
	const rows = [];
	for (const record of records) {
		if (project && record.project !== project && record.checkout !== project) continue;
		try {
			const details = summary(profile, record);

			const state = await delegateState(record, live);
			const recovery =
				record.piSession && live ? reconcile(profile, record, live, state) : undefined;
			rows.push({
				...details,
				state,
				recovery: recovery?.recovery,
				restoredPane: recovery?.restoredPane,
			});
		} catch {
			// A replaced or unsafe outcome path invalidates only this row.
		}
	}
	return rows;
}
