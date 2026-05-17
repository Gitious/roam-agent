import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../src/brain/restaurantsFor.js", () => ({
	restaurantsFor: vi.fn(),
}));

import { restaurantsForTool } from "../../src/tools/restaurantsForTool.js";
import { restaurantsFor } from "../../src/brain/restaurantsFor.js";
import type { CapabilityContext } from "@notionhq/workers";

const mocked = vi.mocked(restaurantsFor);
const ctx = {} as CapabilityContext;

describe("restaurantsForTool (offline)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	it("has the expected shape", () => {
		expect(restaurantsForTool.title).toBeTruthy();
		expect(typeof restaurantsForTool.execute).toBe("function");
	});

	it("normalizes dietary strings (case + dashes)", async () => {
		mocked.mockResolvedValue([]);
		await restaurantsForTool.execute(
			{ location: "Page, AZ", dietary: ["Vegetarian", "gluten-free", "BAD"] },
			ctx,
		);
		expect(mocked).toHaveBeenCalledWith({
			location: "Page, AZ",
			dietary: ["vegetarian", "gluten_free"],
		});
	});

	it("wraps brain output in { picks: [...] }", async () => {
		mocked.mockResolvedValue([
			{
				name: "X",
				rating: 4,
				reviewCount: 100,
				dietaryFlags: ["vegetarian"],
				whyWePickedIt: "review says good",
				address: "1 Main",
				mapsUrl: "https://maps.google.com",
			},
		]);
		const result = await restaurantsForTool.execute(
			{ location: "Portland, OR" },
			ctx,
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			const data = result.data as { picks: unknown[] };
			expect(data.picks.length).toBe(1);
		}
	});

	it("returns { ok: false } when brain throws", async () => {
		mocked.mockRejectedValue(new Error("timeout"));
		const result = await restaurantsForTool.execute(
			{ location: "X" },
			ctx,
		);
		expect(result.ok).toBe(false);
	});
});
