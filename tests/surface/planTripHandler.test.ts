import { describe, it, expect } from "vitest";
import { dropPetPackingIfNoPets } from "../../src/surface/planTripHandler.js";
import type { PlanTripResult } from "../../src/surface/notionWrites.js";
import type { PackingList } from "../../src/shared/types.js";

function pl(category: "human" | "pet", who: string): PackingList {
	return {
		forTravelerId: who,
		category,
		items: [{ name: "x", quantity: 1, reason: "y", category: "clothing" }],
		generatedAt: "2026-05-17T00:00:00Z",
	};
}

function result(lists: PackingList[]): PlanTripResult {
	return { days: [], packingLists: lists, restaurants: [] };
}

describe("dropPetPackingIfNoPets", () => {
	it("drops pet packing lists when the trip has no pets", () => {
		const r = result([pl("human", "Iman"), pl("pet", "Buddy")]);
		const dropped = dropPetPackingIfNoPets(r, 0);
		expect(dropped).toBe(1);
		expect(r.packingLists.map((p) => p.category)).toEqual(["human"]);
	});

	it("keeps everything when the trip has pets", () => {
		const r = result([pl("human", "Iman"), pl("pet", "Buddy")]);
		const dropped = dropPetPackingIfNoPets(r, 1);
		expect(dropped).toBe(0);
		expect(r.packingLists).toHaveLength(2);
	});

	it("is a no-op when there are no pet lists anyway", () => {
		const r = result([pl("human", "Iman")]);
		expect(dropPetPackingIfNoPets(r, 0)).toBe(0);
		expect(r.packingLists).toHaveLength(1);
	});

	it("handles an empty/absent packing list safely", () => {
		const r = result([]);
		expect(dropPetPackingIfNoPets(r, 0)).toBe(0);
		expect(r.packingLists).toEqual([]);
	});
});
