import Anthropic from "@anthropic-ai/sdk";
import type {
	Message,
	MessageParam,
	ToolUnion,
	TextBlock,
} from "@anthropic-ai/sdk/resources/messages";
import { logRetry, logWarn } from "./logger.js";
import { validateJsonSchema } from "./validateJson.js";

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

export interface TokenUsage {
	input: number;
	output: number;
	cacheCreation?: number;
	cacheRead?: number;
}

export interface StructuredCallResult<T> {
	value: T;
	model: string;
	tokenUsage: TokenUsage;
	attempts: number;
	usedFallbackModel: boolean;
}

export interface StructuredCallOptions {
	functionName?: string;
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

function extractBalancedJson(text: string): string | null {
	let start = -1;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === "{" || c === "[") {
			start = i;
			break;
		}
	}
	if (start === -1) return null;

	const stack: string[] = [];
	let inString = false;
	let escape = false;

	for (let i = start; i < text.length; i++) {
		const c = text[i];
		if (escape) {
			escape = false;
			continue;
		}
		if (inString) {
			if (c === "\\") escape = true;
			else if (c === '"') inString = false;
			continue;
		}
		if (c === '"') {
			inString = true;
		} else if (c === "{") {
			stack.push("}");
		} else if (c === "[") {
			stack.push("]");
		} else if (c === "}" || c === "]") {
			const expected = stack.pop();
			if (expected !== c) return null;
			if (stack.length === 0) return text.slice(start, i + 1);
		}
	}
	return null;
}

function safeJsonParse<T>(text: string): T {
	const trimmed = text.trim();
	try {
		return JSON.parse(trimmed) as T;
	} catch {
		const balanced = extractBalancedJson(trimmed);
		if (!balanced) {
			throw new Error(
				`Failed to parse JSON from model output (no balanced JSON):\n${trimmed.slice(0, 500)}`,
			);
		}
		return JSON.parse(balanced) as T;
	}
}

function extractTokenUsage(message: Message): TokenUsage {
	const u = message.usage;
	const out: TokenUsage = {
		input: u.input_tokens,
		output: u.output_tokens,
	};
	if (typeof u.cache_creation_input_tokens === "number") {
		out.cacheCreation = u.cache_creation_input_tokens;
	}
	if (typeof u.cache_read_input_tokens === "number") {
		out.cacheRead = u.cache_read_input_tokens;
	}
	return out;
}

const STRICTER_SUFFIX =
	"\n\nIMPORTANT: Your previous response was not valid JSON. Return ONLY a single JSON object that matches the provided schema. No prose, no markdown code fences, no commentary.";

function resolveModel(requested: string): string {
	const override = process.env.ROAM_MODEL_OVERRIDE;
	if (override && override.length > 0) return override;
	return requested;
}

function isTransientStatus(err: unknown): number | null {
	const e = err as { status?: number };
	if (typeof e?.status === "number") {
		if (e.status === 429 || e.status === 529 || (e.status >= 500 && e.status < 600)) {
			return e.status;
		}
	}
	return null;
}

const MAX_TRANSIENT_RETRIES = 4;

async function createWithTransientRetry(
	client: ReturnType<typeof getAnthropicClient>,
	params: Parameters<Anthropic["messages"]["create"]>[0],
	fnName: string,
): Promise<Message> {
	let lastErr: unknown = null;
	for (let i = 1; i <= MAX_TRANSIENT_RETRIES; i++) {
		try {
			return (await client.messages.create(params)) as Message;
		} catch (err) {
			const status = isTransientStatus(err);
			if (status === null || i === MAX_TRANSIENT_RETRIES) throw err;
			const backoffMs = Math.min(8000, 500 * 2 ** (i - 1)) + Math.floor(Math.random() * 250);
			logRetry(fnName, i, `Anthropic ${status}; backing off ${backoffMs}ms`);
			await new Promise((r) => setTimeout(r, backoffMs));
			lastErr = err;
		}
	}
	throw lastErr;
}

export async function structuredCall<T>(
	opts: StructuredCallOptions,
): Promise<T> {
	const r = await structuredCallWithUsage<T>(opts);
	return r.value;
}

export async function structuredCallWithUsage<T>(
	opts: StructuredCallOptions,
): Promise<StructuredCallResult<T>> {
	const fnName = opts.functionName ?? "anonymous";
	const client = getAnthropicClient();
	const primary = resolveModel(opts.model ?? SONNET_MODEL);
	const fallback =
		primary === SONNET_MODEL ? SONNET_FALLBACK_MODEL : undefined;

	let lastError: unknown = null;
	let usedFallbackModel = false;
	for (let attempt = 1; attempt <= 2; attempt++) {
		const systemPrompt =
			attempt === 1 ? opts.system : opts.system + STRICTER_SUFFIX;
		const messages: MessageParam[] = [{ role: "user", content: opts.user }];
		const baseParams = {
			max_tokens: opts.maxTokens ?? 8192,
			system: systemPrompt,
			messages,
			tools: opts.tools,
			temperature: opts.temperature,
			output_config: {
				format: { type: "json_schema" as const, schema: opts.schema },
			},
		};

		let response: Message;
		let modelUsed = primary;
		try {
			response = await createWithTransientRetry(
				client,
				{ model: primary, ...baseParams },
				fnName,
			);
		} catch (err) {
			if (!fallback) throw err;
			logWarn(fnName, "primary model failed, falling back", {
				model: primary,
				fallbackModel: fallback,
				error: { name: (err as Error).name, message: (err as Error).message },
			});
			usedFallbackModel = true;
			modelUsed = fallback;
			response = await createWithTransientRetry(
				client,
				{ model: fallback, ...baseParams },
				fnName,
			);
		}

		const text = extractText(response);
		if (!text) {
			lastError = new Error(
				`Model returned no text content (stop_reason=${response.stop_reason}).`,
			);
			if (attempt === 1) {
				logRetry(fnName, attempt, "empty text content");
				continue;
			}
			throw lastError;
		}
		try {
			const parsed = safeJsonParse<unknown>(text);
			const value = validateJsonSchema<T>(
				`${fnName} model output`,
				opts.schema,
				parsed,
			);
			return {
				value,
				model: modelUsed,
				tokenUsage: extractTokenUsage(response),
				attempts: attempt,
				usedFallbackModel,
			};
		} catch (parseErr) {
			lastError = parseErr;
			if (attempt === 1) {
				logRetry(
					fnName,
					attempt,
					`malformed JSON: ${(parseErr as Error).message.slice(0, 200)}`,
				);
				continue;
			}
			throw parseErr;
		}
	}

	throw lastError instanceof Error
		? lastError
		: new Error("structuredCall: exhausted retries");
}
