import type {
	ExtensionAPI,
	ExtensionContext,
	InputEvent,
	InputEventResult,
} from "@earendil-works/pi-coding-agent";
import { BRIDGE_PROVIDER, directOnlyProvider } from "../policy.ts";

/** Track prompt text and startup. Direct-only runtimes additionally require the interactive editor. */
export function directPrompts(pi: ExtensionAPI) {
	let pending: { provider: string; text: string } | undefined;
	let generation = 0;
	const preparations = new Map<string, (context: ExtensionContext) => boolean | Promise<boolean>>();
	const clear = () => {
		pending = undefined;
		generation++;
	};
	pi.on("input", (event, context) => {
		clear();
		const provider = context.model?.provider || "";
		const direct = directOnlyProvider(provider);
		const preparation = preparations.get(provider);
		if (!direct && !preparation) return { action: "continue" };
		if (direct && !eligibleInput(event, context, provider)) return { action: "handled" };
		const started = generation;
		const complete = (ready: boolean): InputEventResult => {
			if (!ready || generation !== started) return { action: "handled" };
			pending = { provider, text: event.text };
			return { action: "continue" };
		};
		return prepareInput(preparation, context, complete);
	});
	pi.on("agent_settled", clear);
	pi.on("model_select", clear);
	pi.on("session_start", clear);
	pi.on("session_shutdown", clear);
	const require = (provider: string): string => {
		if (pending?.provider !== provider)
			throw new Error("This runtime requires a direct interactive user prompt");
		return pending.text;
	};
	return {
		require,
		prepare(provider: string, start: (context: ExtensionContext) => boolean | Promise<boolean>) {
			preparations.set(provider, start);
		},
		consume(provider: string): string {
			const text = require(provider);
			clear();
			return text;
		},
	};
}

function eligibleInput(event: InputEvent, context: ExtensionContext, provider: string): boolean {
	if (event.source !== "interactive" || !context.hasUI || context.mode !== "tui") {
		context.ui.notify("This runtime accepts direct interactive user input only.", "error");
		return false;
	}
	if (event.streamingBehavior) {
		context.ui.notify(
			"Wait for or cancel the current runtime turn before submitting another prompt.",
			"warning",
		);
		return false;
	}
	if (provider !== BRIDGE_PROVIDER && (event.images?.length || event.text.startsWith("!"))) {
		context.ui.notify(
			"Claude ACP accepts direct text prompts. Images and shell commands are not forwarded.",
			"warning",
		);
		return false;
	}
	return true;
}

function prepareInput(
	prepare: ((context: ExtensionContext) => boolean | Promise<boolean>) | undefined,
	context: ExtensionContext,
	complete: (ready: boolean) => InputEventResult,
): InputEventResult | Promise<InputEventResult> {
	const refused = () => {
		context.ui.notify("Runtime startup refused. Prompt not sent.", "error");
		return complete(false);
	};
	try {
		const ready = prepare ? prepare(context) : true;
		return ready instanceof Promise ? ready.then(complete, refused) : complete(ready);
	} catch {
		return refused();
	}
}
