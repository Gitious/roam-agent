import { describe, it, expect } from "vitest";
import { HAS_API_KEY } from "../setup.js";
import { restaurantsFor } from "../../src/brain/restaurantsFor.js";

const describeIfLive = HAS_API_KEY ? describe : describe.skip;

describeIfLive(
	"restaurantsFor (live Sonnet 4.6 + web_search)",
	() => {
		it("returns 1-3 vegetarian + gluten-free picks for Page, AZ", async () => {
			const picks = await restaurantsFor({
				location: "Page, AZ",
				dietary: ["vegetarian", "gluten_free"],
			});
			expect(picks.length).toBeGreaterThanOrEqual(1);
			expect(picks.length).toBeLessThanOrEqual(3);
			for (const p of picks) {
				expect(p.name).toBeTruthy();
				expect(p.address).toBeTruthy();
				expect(p.mapsUrl).toMatch(/google\.com/);
				expect(p.whyWePickedIt.length).toBeGreaterThan(0);
				const blob = `${p.name} ${p.whyWePickedIt}`.toLowerCase();
				expect(blob).not.toMatch(/\bsteakhouse\b/);
			}
		});

		it("returns 1-3 picks with no dietary restrictions", async () => {
			const picks = await restaurantsFor({ location: "Portland, OR" });
			expect(picks.length).toBeGreaterThanOrEqual(1);
			expect(picks.length).toBeLessThanOrEqual(3);
			for (const p of picks) {
				expect(p.name).toBeTruthy();
				expect(typeof p.rating).toBe("number");
				expect(typeof p.reviewCount).toBe("number");
			}
		});
	},
);

describe("restaurantsFor (offline)", () => {
	it("exports as a function", () => {
		expect(typeof restaurantsFor).toBe("function");
	});
});
