import { describe, it, expect } from "vitest";
import { filterDietarySafe } from "../../src/brain/dietaryFilter.js";
import type { RestaurantPick } from "../../src/shared/types.js";

function pick(name: string, why = ""): RestaurantPick {
	return {
		name,
		rating: 4.0,
		reviewCount: 100,
		dietaryFlags: [],
		whyWePickedIt: why,
		address: "1 Main",
		mapsUrl: "https://maps.google.com",
	};
}

describe("filterDietarySafe", () => {
	it("returns input unchanged when no dietary restrictions", () => {
		const picks = [pick("Steakhouse Bob's"), pick("Vegan Bob's")];
		expect(filterDietarySafe(picks, [])).toEqual(picks);
	});

	it("removes steakhouse picks when vegetarian is in dietary", () => {
		const picks = [
			pick("Harris Ranch Inn - Prime Steakhouse"),
			pick("Flower Child"),
		];
		const out = filterDietarySafe(picks, ["vegetarian", "gluten_free"]);
		expect(out.map((p) => p.name)).toEqual(["Flower Child"]);
	});

	it("removes BBQ / smokehouse / chophouse picks for vegetarian travelers", () => {
		const picks = [
			pick("IDK BBQ"),
			pick("Smokehouse 13"),
			pick("Chophouse"),
			pick("Veggie Cafe"),
		];
		const out = filterDietarySafe(picks, ["vegetarian"]);
		expect(out.map((p) => p.name)).toEqual(["Veggie Cafe"]);
	});

	it("flags steakhouse mentioned in whyWePickedIt", () => {
		const picks = [
			pick(
				"Harris Ranch Inn & Restaurant",
				"prime steakhouse with vegetarian salad options",
			),
		];
		expect(filterDietarySafe(picks, ["vegetarian"]).length).toBe(0);
	});

	it("removes pork picks for halal travelers", () => {
		const picks = [pick("Joe's Pork Palace"), pick("Falafel House")];
		const out = filterDietarySafe(picks, ["halal"]);
		expect(out.map((p) => p.name)).toEqual(["Falafel House"]);
	});

	it("removes shellfish picks for kosher travelers", () => {
		const picks = [
			pick("Oyster Bar"),
			pick("Shrimp Shack"),
			pick("Bagel & Lox Deli"),
		];
		const out = filterDietarySafe(picks, ["kosher"]);
		expect(out.map((p) => p.name)).toEqual(["Bagel & Lox Deli"]);
	});
});
