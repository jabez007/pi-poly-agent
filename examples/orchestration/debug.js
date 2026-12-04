const task = typeof args.task === "string" ? args.task.trim() : "";
if (!task) throw new Error("Supply args.task with the failure and competing hypotheses.");
return await runs.all([
	{
		key: "first",
		agent: "poly-investigator",
		task: "Investigate the first hypothesis. Seek disconfirming evidence.\n" + task,
	},
	{
		key: "second",
		agent: "poly-investigator",
		task: "Investigate the competing hypothesis independently.\n" + task,
	},
]);
