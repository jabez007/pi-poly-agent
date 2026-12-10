const task = typeof args.task === "string" ? args.task.trim() : "";
if (!task) throw new Error("Supply args.task.");
const scout = await runs.run("scout", { agent: "poly-scout", task });
if (!scout.ok) throw new Error("Scout failed. Inspect its result before retrying.");
const plan = await runs.run("plan", {
	agent: "poly-architect",
	task: task + "\nSource evidence:\n" + scout.output,
});
if (!plan.ok) throw new Error("Planning failed.");
return { stage: "awaiting-human-approval", plan: plan.output };
