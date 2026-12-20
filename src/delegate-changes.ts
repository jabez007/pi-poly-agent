import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DelegateError, type DelegateRecord } from "./herdr-resume.ts";

// Keep the caller's Git worktree and index overrides out of the delegate checkout.
async function git(cwd: string, args: string[]) {
	const { stdout } = await promisify(execFile)(
		"git",
		[
			"--no-optional-locks",
			"-c",
			"core.hooksPath=/dev/null",
			"-c",
			"core.fsmonitor=false",
			...args,
		],
		{
			cwd,
			encoding: "utf8",
			env: Object.fromEntries(
				Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
			),
			timeout: 4000,
			maxBuffer: 1024 * 1024,
		},
	);
	return stdout;
}

export async function changedPaths(cwd: string, untracked: "all" | "normal" = "all") {
	const status = await git(cwd, [
		"status",
		"--porcelain=v1",
		"-z",
		"--untracked-files=" + untracked,
		"--no-renames",
	]);
	return status.split("\0").length - 1;
}

export async function checkoutBase(cwd: string) {
	try {
		const baseRevision = (await git(cwd, ["rev-parse", "--verify", "HEAD"])).trim();
		const dirtyAtStart = (await changedPaths(cwd, "normal")) > 0;
		return { baseRevision, dirtyAtStart };
	} catch {
		// A missing Git checkout or unborn HEAD never prevents normal delegation.
		return {};
	}
}

function tracked(line: string) {
	const [added, deleted, ...name] = line.split("\t");
	return {
		path: name.join("\t"),
		added: added === "-" ? null : Number(added),
		deleted: deleted === "-" ? null : Number(deleted),
	};
}

export async function delegateChanges(record: DelegateRecord) {
	const { checkout, baseRevision, dirtyAtStart } = record;
	if (!checkout || !baseRevision || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(baseRevision))
		throw new DelegateError("No Git base was recorded for this assignment.");
	try {
		const root = (await git(checkout, ["rev-parse", "--show-toplevel"])).replace(/\n$/, "");
		const diff = await git(root, [
			"diff",
			"--no-ext-diff",
			"--no-textconv",
			"--no-renames",
			"--numstat",
			"-z",
			baseRevision,
			"--",
		]);
		const files = diff.split("\0").filter(Boolean).map(tracked);
		const untracked = (await git(root, ["ls-files", "--others", "--exclude-standard", "-z"]))
			.split("\0")
			.filter(Boolean);
		return { baseRevision, dirtyAtStart, files, untracked };
	} catch {
		throw new DelegateError(
			"Git changes unavailable. Inspect the recorded checkout and base revision.",
		);
	}
}

export function formatChanges(changes: Awaited<ReturnType<typeof delegateChanges>>) {
	const { files, untracked, dirtyAtStart, baseRevision } = changes;
	const added = files.reduce((n, f) => n + (f.added ?? 0), 0);
	const deleted = files.reduce((n, f) => n + (f.deleted ?? 0), 0);
	return [
		"Checkout compared with " + baseRevision,
		dirtyAtStart ? "Checkout already had changes at launch." : "Changes can include other writers.",
		files.length + " tracked (+" + added + " -" + deleted + "), " + untracked.length + " untracked",
		...files.map(
			(f) =>
				(f.added === null ? "binary" : "+" + f.added + " -" + f.deleted) +
				" " +
				JSON.stringify(f.path),
		),
		...untracked.map((path) => "? " + JSON.stringify(path)),
	].join("\n");
}
