import { describe, it, expect } from "vitest";
import { HAS_API_KEY } from "../setup.js";
import { planTrip } from "../../src/brain/planTrip.js";
import {
	SEEDED_BRIEF,
	FIVE_DAY_BRIEF,
	NO_PETS_BRIEF,
} from "./fixtures.js";
import type { ItineraryDay } from "../../src/shared/types.js";

const describeIfLive = HAS_API_KEY ? describe : describe.skip;

function assertDayShape(day: ItineraryDay): void {
	expect(typeof day.dayNumber).toBe("number");
	expect(typeof day.date).toBe("string");
	expect(typeof day.startLocation).toBe("string");
	expect(typeof day.endLocation).toBe("string");
	expect(Array.isArray(day.stops)).toBe(true);
	expect(day.stops.length).toBeGreaterThan(0);
	expect(typeof day.driveTimeMinutes).toBe("number");
	expect(typeof day.driveTimeWithTrafficMinutes).toBe("number");
	expect(typeof day.weatherSummary).toBe("string");
	expect(Array.isArray(day.weatherAlerts)).toBe(true);
	expect(day.mapsUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1/);
	expect(day.mapsUrl).toContain("travelmode=driving");
	for (const s of day.stops) {
		expect(s.id).toBeTruthy();
		expect(s.name).toBeTruthy();
		expect(typeof s.petFriendly).toBe("boolean");
		expect(typeof s.reason).toBe("string");
		expect(s.reason.length).toBeGreaterThan(0);
	}
}

describeIfLive(
	"planTrip (live Sonnet 4.6)",
	() => {
		it(
			"plans the seeded SF → Page → Bryce 3-day trip with pet-friendly stops and dietary-aware restaurants",
			async () => {
				const result = await planTrip(SEEDED_BRIEF);
				expect(result.days.length).toBe(3);
				for (const d of result.days) assertDayShape(d);

				const allStops = result.days.flatMap((d) => d.stops);
				const petFriendlyCount = allStops.filter((s) => s.petFriendly).length;
				expect(petFriendlyCount).toBeGreaterThan(0);

				expect(result.restaurants.length).toBe(3);
				const flatRestaurants = result.restaurants.flat();
				expect(flatRestaurants.length).toBeGreaterThan(0);
				for (const r of flatRestaurants) {
					const blob = `${r.name} ${r.whyWePickedIt} ${(r.dietaryFlags ?? []).join(",")}`.toLowerCase();
					expect(blob).not.toMatch(/\bsteakhouse\b/);
				}
			},
		);

		it("plans a 5-day road trip with 5 days", async () => {
			const result = await planTrip(FIVE_DAY_BRIEF);
			expect(result.days.length).toBe(5);
			for (const d of result.days) assertDayShape(d);
		});

		it("plans a no-pets trip without requiring pet-friendly stops", async () => {
			const result = await planTrip(NO_PETS_BRIEF);
			expect(result.days.length).toBeGreaterThanOrEqual(1);
			for (const d of result.days) assertDayShape(d);
		});
	},
);

describe("planTrip (offline)", () => {
	it("is exported with the PlanTripFn signature", () => {
		expect(typeof planTrip).toBe("function");
	});
});
