import type { JSONValue } from "@notionhq/workers/types";

export function toJson<T>(value: T): JSONValue {
	return JSON.parse(JSON.stringify(value)) as JSONValue;
}
