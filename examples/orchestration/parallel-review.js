const task = typeof args.task === "string" ? args.task.trim() : "";
if (!task) throw new Error("Supply args.task with the diff and source references.");
return await runs.all([
	{ key: "correctness", agent: "poly-reviewer", task: "Review correctness.\n" + task },
	{ key: "tests", agent: "poly-reviewer", task: "Review test coverage.\n" + task },
	{ key: "maintenance", agent: "poly-reviewer", task: "Review maintainability.\n" + task },
]);
