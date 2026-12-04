const task = typeof args.task === "string" ? args.task.trim() : "";
if (!task) throw new Error("Supply args.task with the proposal and constraints.");
const opinions = await runs.all([
	{ key: "simple", agent: "poly-advisor-a", task },
	{ key: "challenge", agent: "poly-advisor-b", task },
]);
if (opinions.some((result) => !result.ok))
	throw new Error("An advisor failed. Inspect the partial results.");
return {
	opinions: opinions.map((result) => result.output),
	coordinatorAction: "Compare evidence, reconcile disagreements, and return a recommendation.",
};
