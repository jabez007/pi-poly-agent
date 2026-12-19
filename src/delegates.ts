import { existsSync } from "node:fs";
import {
	checkedWaitPath,
	delegateOutcomePath,
	delegateRecords,
	delegateServer,
	herdr,
	herdrEnvironment,
	readDelegateOutcome,
	type DelegateRecord,
} from "./herdr-resume.ts";

export async function delegateState(record: DelegateRecord): Promise<string> {
	if (!herdrEnvironment()) return "offline";
	if (delegateServer(record) === "other") return "another Herdr server";
	try {
		const agent = (await herdr(["agent", "get", record.pane], false, 1000))?.agent;
		if (!["pi", "poly"].includes(agent?.agent)) return "unavailable";
		return ["idle", "working", "blocked", "done", "unknown"].includes(agent.agent_status)
			? agent.agent_status
			: "unavailable";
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
		submission: submission ?? "unknown",
		result: answered ? "yes" : (outcome?.status ?? "no"),
		reason: outcome?.reason,
		server: herdrEnvironment() ? delegateServer(record) : "offline",
	};
}

export async function delegateSummaries(profile: string) {
	const records = delegateRecords(profile);
	const rows = [];
	for (const record of records) {
		try {
			rows.push({ ...summary(profile, record), state: await delegateState(record) });
		} catch {
			// A replaced or unsafe outcome path invalidates only this row.
		}
	}
	return rows;
}
