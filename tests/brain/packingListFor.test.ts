import { describe, it, expect } from "vitest";
import { HAS_API_KEY } from "../setup.js";
import {
	packingListFor,
	packingListsForAll,
} from "../../src/brain/packingListFor.js";
import { SEEDED_BRIEF } from "./fixtures.js";

const describeIfLive = HAS_API_KEY ? describe : describe.skip;

describeIfLive(
	"packingListFor (live Haiku 4.5)",
	() => {
		it("generates a human packing list with categorized items", async () => {
			const human = SEEDED_BRIEF.travelers[0];
			const list = await packingListFor(human, {
				destinations: SEEDED_BRIEF.destinations.map((d) => d.name),
				interests: SEEDED_BRIEF.interests,
				durationDays: 3,
				weatherByDay: [
					"Day 1: sunny 70-85F",
					"Day 2: morning sun, afternoon storms",
					"Day 3: clear 55-70F",
				],
			});
			expect(list.category).toBe("human");
			expect(list.items.length).toBeGreaterThan(0);
			for (const item of list.items) {
				expect(item.name).toBeTruthy();
				expect(item.reason.length).toBeGreaterThan(0);
				expect(typeof item.quantity).toBe("number");
			}
		});

		it("generates a pet packing list with species-specific items", async () => {
			const buddy = SEEDED_BRIEF.pets[0];
			const list = await packingListFor(buddy, {
				destinations: SEEDED_BRIEF.destinations.map((d) => d.name),
				durationDays: 3,
			});
			expect(list.category).toBe("pet");
			const itemNames = list.items.map((i) => i.name.toLowerCase()).join(" ");
			expect(itemNames).toMatch(/leash|waste|bowl|water|food/);
		});

		it("runs in parallel for multiple travelers and pets without state collision", async () => {
			const all = [...SEEDED_BRIEF.travelers, ...SEEDED_BRIEF.pets];
			const lists = await packingListsForAll(all, {
				destinations: SEEDED_BRIEF.destinations.map((d) => d.name),
				interests: SEEDED_BRIEF.interests,
				durationDays: 3,
			});
			expect(lists.length).toBe(all.length);
			const humanCount = lists.filter((l) => l.category === "human").length;
			const petCount = lists.filter((l) => l.category === "pet").length;
			expect(humanCount).toBe(SEEDED_BRIEF.travelers.length);
			expect(petCount).toBe(SEEDED_BRIEF.pets.length);
		});
	},
);

describe("packingListFor (offline)", () => {
	it("exports as a function", () => {
		expect(typeof packingListFor).toBe("function");
		expect(typeof packingListsForAll).toBe("function");
	});
});
