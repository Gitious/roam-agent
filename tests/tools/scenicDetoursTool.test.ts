import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../src/brain/scenicDetours.js", () => ({
	scenicDetours: vi.fn(),
}));

import { scenicDetoursTool } from "../../src/tools/scenicDetoursTool.js";
import { scenicDetours } from "../../src/brain/scenicDetours.js";
import type { CapabilityContext } from "@notionhq/workers";

const mocked = vi.mocked(scenicDetours);
const ctx = {} as CapabilityContext;

describe("scenicDetoursTool (offline)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	it("has the expected shape", () => {
		expect(scenicDetoursTool.title).toBeTruthy();
		expect(typeof scenicDetoursTool.execute).toBe("function");
	});

	it("wraps brain output in { detours: [...] }", async () => {
		mocked.mockResolvedValue([
			{
				name: "Test Detour",
				detourMiles: 10,
				estDurationMinutes: 30,
				reason: "fun",
				source: "synthesized",
				mapsUrl: "https://maps.google.com/?q=Test",
			},
		]);
		const result = await scenicDetoursTool.execute(
			{ from: "A", to: "B", dogFriendly: true },
			ctx,
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			const data = result.data as { detours: unknown[] };
			expect(Array.isArray(data.detours)).toBe(true);
			expect(data.detours.length).toBe(1);
		}
		expect(mocked).toHaveBeenCalledWith({
			from: "A",
			to: "B",
			interests: undefined,
			maxDetourMiles: undefined,
			dogFriendly: true,
		});
	});

	it("returns { ok: false } when brain throws", async () => {
		mocked.mockRejectedValue(new Error("rate limited"));
		const result = await scenicDetoursTool.execute(
			{ from: "A", to: "B" },
			ctx,
		);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.message).toBe("rate limited");
	});
});
