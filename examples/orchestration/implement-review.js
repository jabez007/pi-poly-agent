const plan = typeof args.approvedPlan === "string" ? args.approvedPlan.trim() : "";
if (!plan) throw new Error("Supply the human-approved plan as args.approvedPlan.");
const implementation = await runs.run("implement", {
	agent: "poly-worker",
	task: plan,
	worktree: true,
});
if (!implementation.ok)
	throw new Error("Implementation failed. Inspect its worktree and partial diff.");
const evidence = JSON.stringify({
	summary: implementation.output,
	artifacts: implementation.artifactPaths,
});
return await runs.all([
	{
		key: "correctness",
		agent: "poly-reviewer",
		task:
			plan +
			"\nReview correctness using retained patch and handoff artifacts. The source checkout may be unchanged:\n" +
			evidence,
	},
	{
		key: "tests",
		agent: "poly-reviewer",
		task:
			plan +
			"\nReview test coverage using retained patch and handoff artifacts. The source checkout may be unchanged:\n" +
			evidence,
	},
	{
		key: "maintenance",
		agent: "poly-reviewer",
		task:
			plan +
			"\nReview maintainability using retained patch and handoff artifacts. The source checkout may be unchanged:\n" +
			evidence,
	},
]);
