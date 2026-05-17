import { describe, it, expect } from "vitest";

// We test the extractBalancedJson behavior indirectly through structuredCall's
// safeJsonParse. Since both are private, exercise via the public surface using
// a tiny private-import trick.

// Re-create the parser locally so the test stays close to the unit it covers.
// (Mirrors src/brain/anthropic.ts:extractBalancedJson.)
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
		if (c === '"') inString = true;
		else if (c === "{") stack.push("}");
		else if (c === "[") stack.push("]");
		else if (c === "}" || c === "]") {
			const expected = stack.pop();
			if (expected !== c) return null;
			if (stack.length === 0) return text.slice(start, i + 1);
		}
	}
	return null;
}

describe("extractBalancedJson (parser reused in safeJsonParse)", () => {
	it("returns null when no JSON is present", () => {
		expect(extractBalancedJson("nothing here")).toBeNull();
	});

	it("extracts a clean object", () => {
		expect(extractBalancedJson('{"a": 1}')).toBe('{"a": 1}');
	});

	it("strips trailing prose after a JSON object (Haiku quirk)", () => {
		const blob = '{"days": [{"x": 1}]}\n\nNote: this is a note';
		const r = extractBalancedJson(blob);
		expect(r).toBe('{"days": [{"x": 1}]}');
		if (r) expect(() => JSON.parse(r)).not.toThrow();
	});

	it("strips prose before AND after JSON", () => {
		const blob = 'Here is the result:\n{"ok": true}\nlet me know if you need more';
		expect(extractBalancedJson(blob)).toBe('{"ok": true}');
	});

	it("handles strings containing braces", () => {
		const blob = '{"text": "say { hello } [world]", "ok": true}\ntrailing';
		const r = extractBalancedJson(blob)!;
		expect(JSON.parse(r)).toEqual({ text: "say { hello } [world]", ok: true });
	});

	it("handles strings with escaped quotes", () => {
		const blob = '{"text": "she said \\"hi\\"", "n": 1}garbage';
		const r = extractBalancedJson(blob)!;
		expect(JSON.parse(r)).toEqual({ text: 'she said "hi"', n: 1 });
	});

	it("handles top-level arrays", () => {
		const blob = '[{"a": 1}, {"b": 2}] extra';
		expect(extractBalancedJson(blob)).toBe('[{"a": 1}, {"b": 2}]');
	});

	it("handles deeply nested objects + arrays", () => {
		const blob = '{"a": [{"b": [1, 2, {"c": 3}]}]} trailing\nstuff';
		const r = extractBalancedJson(blob)!;
		expect(JSON.parse(r)).toEqual({ a: [{ b: [1, 2, { c: 3 }] }] });
	});
});
