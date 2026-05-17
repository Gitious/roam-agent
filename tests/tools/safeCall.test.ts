import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { safeCall } from "../../src/tools/_safeCall.js";

describe("safeCall (offline)", () => {
	let spy: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		spy = vi.spyOn(console, "log").mockImplementation(() => {});
	});
	afterEach(() => spy.mockRestore());

	it("wraps a success in { ok: true, data }", async () => {
		const result = await safeCall("ok", async () => ({ value: 42, note: undefined }));
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.data).toEqual({ value: 42 });
		}
	});

	it("wraps a thrown error in { ok: false, error }", async () => {
		const result = await safeCall("fail", async () => {
			throw new Error("nope");
		});
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.message).toBe("nope");
			expect(result.error.functionName).toBe("fail");
			expect(result.error.name).toBe("Error");
		}
	});

	it("strips undefined values from successful payloads", async () => {
		const result = await safeCall("strip", async () => ({
			a: 1,
			b: undefined,
			nested: { c: undefined, d: 2 },
		}));
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.data).toEqual({ a: 1, nested: { d: 2 } });
		}
	});
});
