const task = typeof args.task === "string" ? args.task.trim() : "";
if (!task) throw new Error("Supply args.task with a bounded question and explicit context.");
const agent = args.agent ?? "poly-advisor-b";
if (!["poly-advisor-a", "poly-advisor-b", "poly-codex"].includes(agent))
	throw new Error("Choose a configured advice role.");
return await runs.run("opinion", { agent, task });
