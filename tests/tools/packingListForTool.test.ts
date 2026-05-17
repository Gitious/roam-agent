import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../src/brain/packingListFor.js", () => ({
	packingListFor: vi.fn(),
}));

import { packingListForTool } from "../../src/tools/packingListForTool.js";
import { packingListFor } from "../../src/brain/packingListFor.js";
import type { CapabilityContext } from "@notionhq/workers";

const mocked = vi.mocked(packingListFor);
const ctx = {} as CapabilityContext;

describe("packingListForTool (offline)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	it("has the expected shape", () => {
		expect(packingListForTool.title).toBeTruthy();
		expect(typeof packingListForTool.execute).toBe("function");
	});

	it("parses a human traveler and calls packingListFor", async () => {
		mocked.mockResolvedValue({
			forTravelerId: "human:Varun",
			category: "human",
			items: [{ name: "x", quantity: 1, reason: "y", category: "clothing" }],
			generatedAt: "2026-05-17",
		});
		const result = await packingListForTool.execute(
			{
				travelerJson: JSON.stringify({ name: "Varun", age: 30 }),
				destinations: ["Page, AZ"],
				durationDays: 3,
			},
			ctx,
		);
		expect(result.ok).toBe(true);
		const traveler = mocked.mock.calls[0][0];
		expect(traveler).toEqual({ name: "Varun", age: 30 });
		expect("species" in traveler).toBe(false);
	});

	it("parses a pet traveler when isPet=true", async () => {
		mocked.mockResolvedValue({
			forTravelerId: "pet:Buddy",
			category: "pet",
			items: [],
			generatedAt: "",
		});
		await packingListForTool.execute(
			{
				travelerJson: JSON.stringify({
					name: "Buddy",
					species: "dog",
					weightLb: 40,
					breed: "Golden",
				}),
				destinations: ["Page, AZ"],
				durationDays: 3,
				isPet: true,
			},
			ctx,
		);
		const traveler = mocked.mock.calls[0][0];
		expect("species" in traveler).toBe(true);
		if ("species" in traveler) {
			expect(traveler.species).toBe("dog");
			expect(traveler.weightLb).toBe(40);
		}
	});

	it("returns { ok: false } when travelerJson is malformed", async () => {
		const result = await packingListForTool.execute(
			{
				travelerJson: "not json",
				destinations: [],
				durationDays: 1,
			},
			ctx,
		);
		expect(result.ok).toBe(false);
	});
});
