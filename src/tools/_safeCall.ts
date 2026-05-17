import type { JSONValue } from "@notionhq/workers/types";
import { toJson } from "./_jsonValue.js";

export interface ToolErrorEnvelope {
	ok: false;
	error: {
		name: string;
		message: string;
		functionName: string;
		[key: string]: string;
	};
	[key: string]: JSONValue;
}

export interface ToolSuccessEnvelope {
	ok: true;
	data: JSONValue;
	[key: string]: JSONValue;
}

export type ToolEnvelope = ToolErrorEnvelope | ToolSuccessEnvelope;

export async function safeCall<T>(
	functionName: string,
	fn: () => Promise<T>,
): Promise<ToolEnvelope> {
	try {
		const data = await fn();
		return { ok: true, data: toJson(data) };
	} catch (err) {
		const e = err instanceof Error ? err : new Error(String(err));
		console.log(
			JSON.stringify({
				source: "roam-agent.tool",
				at: new Date().toISOString(),
				phase: "error",
				functionName,
				error: { name: e.name, message: e.message },
			}),
		);
		return {
			ok: false,
			error: {
				name: e.name,
				message: e.message,
				functionName,
			},
		};
	}
}
