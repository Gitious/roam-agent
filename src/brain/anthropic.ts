import Anthropic from "@anthropic-ai/sdk";
import type {
	Message,
	MessageParam,
	ToolUnion,
	TextBlock,
} from "@anthropic-ai/sdk/resources/messages";

export const SONNET_MODEL = "claude-sonnet-4-6";
export const SONNET_FALLBACK_MODEL = "claude-sonnet-4-5";
export const HAIKU_MODEL = "claude-haiku-4-5";

export const WEB_SEARCH_TOOL: ToolUnion = {
	type: "web_search_20250305",
	name: "web_search",
	max_uses: 5,
};

let cachedClient: Anthropic | null = null;

export function getAnthropicClient(): Anthropic {
	if (cachedClient) return cachedClient;
	const apiKey = process.env.ANTHROPIC_API_KEY;
	if (!apiKey) {
		throw new Error(
			"ANTHROPIC_API_KEY is not set. Add it to .env or the worker environment.",
		);
	}
	cachedClient = new Anthropic({ apiKey });
	return cachedClient;
}

export interface StructuredCallOptions {
	model?: string;
	system: string;
	user: string;
	schema: Record<string, unknown>;
	maxTokens?: number;
	tools?: ToolUnion[];
	temperature?: number;
}

function extractText(message: Message): string {
	return message.content
		.filter((b): b is TextBlock => b.type === "text")
		.map((b) => b.text)
		.join("");
}

function safeJsonParse<T>(text: string): T {
	const trimmed = text.trim();
	try {
		return JSON.parse(trimmed) as T;
	} catch {
		const firstBrace = trimmed.indexOf("{");
		const firstBracket = trimmed.indexOf("[");
		const start =
			firstBrace === -1
				? firstBracket
				: firstBracket === -1
					? firstBrace
					: Math.min(firstBrace, firstBracket);
		const lastBrace = trimmed.lastIndexOf("}");
		const lastBracket = trimmed.lastIndexOf("]");
		const end = Math.max(lastBrace, lastBracket);
		if (start === -1 || end === -1 || end <= start) {
			throw new Error(
				`Failed to parse JSON from model output:\n${trimmed.slice(0, 500)}`,
			);
		}
		return JSON.parse(trimmed.slice(start, end + 1)) as T;
	}
}

export async function structuredCall<T>(
	opts: StructuredCallOptions,
): Promise<T> {
	const client = getAnthropicClient();
	const messages: MessageParam[] = [{ role: "user", content: opts.user }];
	const baseParams = {
		max_tokens: opts.maxTokens ?? 8192,
		system: opts.system,
		messages,
		tools: opts.tools,
		temperature: opts.temperature,
		output_config: {
			format: { type: "json_schema" as const, schema: opts.schema },
		},
	};

	const primary = opts.model ?? SONNET_MODEL;
	const fallback =
		primary === SONNET_MODEL ? SONNET_FALLBACK_MODEL : undefined;

	let response: Message;
	try {
		response = await client.messages.create({
			model: primary,
			...baseParams,
		});
	} catch (err) {
		if (!fallback) throw err;
		response = await client.messages.create({
			model: fallback,
			...baseParams,
		});
	}

	const text = extractText(response);
	if (!text) {
		throw new Error(
			`Model returned no text content (stop_reason=${response.stop_reason}).`,
		);
	}
	return safeJsonParse<T>(text);
}
