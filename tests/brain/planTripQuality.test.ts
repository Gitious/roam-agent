import { describe, it, expect } from "vitest";
import { HAS_API_KEY } from "../setup.js";
import { planTrip } from "../../src/brain/planTrip.js";
import { SEEDED_BRIEF } from "./fixtures.js";

const describeIfLive = HAS_API_KEY ? describe : describe.skip;

const MEAT_ONLY_KEYWORDS = [
	"steakhouse",
	"bbq joint",
	"barbecue joint",
	"smokehouse",
	"churrascaria",
	"butcher shop",
];

describeIfLive(
	"planTrip quality bar (live, end-to-end on SEEDED_BRIEF)",
	() => {
		it(
			"produces a 3-day plan with waypoint-rich Maps URLs, pet-friendly stops every day, vegetarian-safe restaurants, and sourced picks",
			async () => {
				const result = await planTrip(SEEDED_BRIEF);

				// Shape
				expect(result.days.length).toBe(3);

				for (const day of result.days) {
					// Each Maps URL must contain origin, destination, AND waypoints
					expect(day.mapsUrl).toContain("origin=");
					expect(day.mapsUrl).toContain("destination=");
					expect(day.mapsUrl).toContain("waypoints=");
					expect(day.mapsUrl).toContain("travelmode=driving");

					// At least one pet-friendly stop per day (Buddy is in the brief)
					const petFriendlyCount = day.stops.filter((s) => s.petFriendly).length;
					expect(petFriendlyCount).toBeGreaterThanOrEqual(1);
				}

				// Restaurants: 3 days × 3 picks each (per-day fan-out, may degrade to 0 on failure)
				expect(result.restaurants.length).toBe(3);
				const flatPicks = result.restaurants.flat();
				expect(flatPicks.length).toBeGreaterThanOrEqual(3);

				// No meat-only restaurants for vegetarian travelers
				for (const pick of flatPicks) {
					const blob = `${pick.name} ${pick.whyWePickedIt}`.toLowerCase();
					for (const kw of MEAT_ONLY_KEYWORDS) {
						expect(blob).not.toContain(kw);
					}
				}

				// Restaurants cite sources: either redditQuote, or whyWePickedIt
				// references a review/score signal, or non-zero reviewCount.
				const sourcedCount = flatPicks.filter((p) => {
					const why = (p.whyWePickedIt ?? "").toLowerCase();
					const hasReviewSignal =
						why.includes("review") ||
						why.includes("yelp") ||
						why.includes("google") ||
						why.includes("reddit") ||
						why.includes("tripadvisor") ||
						/\b\d(\.\d)?\s*(stars?|\/5)\b/.test(why);
					return (
						(p.redditQuote && p.redditQuote.length > 0) ||
						hasReviewSignal ||
						(typeof p.reviewCount === "number" && p.reviewCount > 0)
					);
				}).length;
				expect(sourcedCount).toBeGreaterThanOrEqual(
					Math.ceil(flatPicks.length / 2),
				);
			},
			240_000,
		);
	},
);

describe("planTrip quality (offline guard)", () => {
	it("exports planTrip", () => {
		expect(typeof planTrip).toBe("function");
	});
});
