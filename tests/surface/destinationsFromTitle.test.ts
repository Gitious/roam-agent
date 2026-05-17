import { describe, it, expect } from "vitest";
import {
	destinationsFromTitle,
	enrichBriefDestinations,
	normalizeBriefPets,
	normalizeBriefTravelers,
	withRoutingPolicy,
} from "../../src/shared/notion-client.js";
import type { TripBrief } from "../../src/shared/types.js";

describe("destinationsFromTitle", () => {
	it("parses the seeded trip title (origin dropped, trip-suffix stripped)", () => {
		expect(
			destinationsFromTitle("SF to Page to Bryce Canyon Road Trip"),
		).toEqual(["Page", "Bryce Canyon"]);
	});

	it("handles arrow and dash separators", () => {
		expect(destinationsFromTitle("Seattle → Portland → SF Roadtrip")).toEqual([
			"Portland",
			"SF",
		]);
		expect(destinationsFromTitle("LA -> Joshua Tree Getaway")).toEqual([
			"Joshua Tree",
		]);
		expect(destinationsFromTitle("Denver — Moab — Arches Tour")).toEqual([
			"Moab",
			"Arches",
		]);
	});

	it("does not split place names that merely contain 'to'", () => {
		expect(destinationsFromTitle("Toronto to Toledo Trip")).toEqual([
			"Toledo",
		]);
	});

	it("returns [] when nothing is parseable (degrades to pre-fix behavior)", () => {
		expect(destinationsFromTitle("")).toEqual([]);
		expect(destinationsFromTitle("Weekend Getaway")).toEqual([]);
		expect(destinationsFromTitle("Just One Place")).toEqual([]);
	});

	it("de-dupes and caps", () => {
		expect(
			destinationsFromTitle("A to B to B to C Trip"),
		).toEqual(["B", "C"]);
	});
});

function brief(partial: Partial<TripBrief>): TripBrief {
	return {
		id: "t1",
		title: "",
		startDate: "2026-05-17",
		endDate: "2026-05-19",
		travelers: [],
		pets: [],
		transportMode: "car",
		origin: { name: "San Francisco, CA", lat: 0, lng: 0 },
		destinations: [],
		interests: [],
		dietary: [],
		...partial,
	};
}

describe("enrichBriefDestinations", () => {
	it("fills empty destinations from the title", () => {
		const b = enrichBriefDestinations(
			brief({ title: "SF to Page to Bryce Canyon Road Trip" }),
		);
		expect(b.destinations.map((d) => d.name)).toEqual([
			"Page",
			"Bryce Canyon",
		]);
		expect(b.destinations[0]).toMatchObject({ lat: 0, lng: 0 });
	});

	it("is a no-op when destinations already exist", () => {
		const existing = [{ name: "Reno, NV", lat: 39.5, lng: -119.8 }];
		const b = enrichBriefDestinations(
			brief({ title: "SF to Page Trip", destinations: existing }),
		);
		expect(b.destinations).toBe(existing);
	});

	it("leaves destinations empty when the title is unparseable", () => {
		const b = enrichBriefDestinations(brief({ title: "Road Trip" }));
		expect(b.destinations).toEqual([]);
	});
});

describe("normalizeBriefPets", () => {
	it("collapses fragments and recovers name/breed/species (Buddy the dog)", () => {
		const b = normalizeBriefPets(
			brief({
				pets: [
					{ name: "Buddy - Golden Retriever", species: "dog", weightLb: 40 },
					{ name: "40lb", species: "dog", weightLb: 40 },
					{ name: "4yo", species: "dog", weightLb: 40 },
				],
			}),
		);
		expect(b.pets).toHaveLength(1);
		expect(b.pets[0].name).toBe("Buddy");
		expect(b.pets[0].breed).toBe("Golden Retriever");
		expect(b.pets[0].species).toBe("dog");
		expect(b.pets[0].weightLb).toBe(40);
		expect(b.pets[0].ageYears).toBe(4);
	});

	it("recovers a CAT from the typed name (the Yuzu bug)", () => {
		const b = normalizeBriefPets(
			brief({
				pets: [
					{ name: "Yuzu - Snowshoe Cat", species: "dog", weightLb: 40 },
					{ name: "10lbs", species: "dog", weightLb: 40 },
					{ name: "1yo", species: "dog", weightLb: 40 },
				],
			}),
		);
		expect(b.pets).toHaveLength(1);
		expect(b.pets[0].name).toBe("Yuzu");
		expect(b.pets[0].species).toBe("cat");
		expect(b.pets[0].breed).toBe("Snowshoe");
		expect(b.pets[0].weightLb).toBe(10); // user "10lbs" overrides the 40 default
		expect(b.pets[0].ageYears).toBe(1);
	});

	it("is a no-op for a single well-formed pet", () => {
		const pets = [
			{ name: "Buddy", species: "dog" as const, weightLb: 40, ageYears: 4 },
		];
		expect(normalizeBriefPets(brief({ pets })).pets).toBe(pets);
	});

	it("keeps genuine multi-pet lists intact (no fragments)", () => {
		const pets = [
			{ name: "Buddy", species: "dog" as const, weightLb: 40 },
			{ name: "Luna", species: "cat" as const, weightLb: 9 },
		];
		expect(normalizeBriefPets(brief({ pets })).pets).toHaveLength(2);
	});

	it("degrades safely when every entry looks like a fragment", () => {
		const pets = [
			{ name: "40lb", species: "dog" as const, weightLb: 0 },
			{ name: "4yo", species: "dog" as const, weightLb: 0 },
		];
		// no real-named pet survives → keep original rather than empty it
		expect(normalizeBriefPets(brief({ pets })).pets).toHaveLength(2);
	});
});

describe("normalizeBriefTravelers", () => {
	it("splits 'Name (dietary)' into a clean name + dietary list", () => {
		const b = normalizeBriefTravelers(
			brief({
				travelers: [
					{ name: "Varun (vegetarian)" },
					{ name: "Iman (gluten_free)" },
				],
			}),
		);
		expect(b.travelers[0]).toMatchObject({
			name: "Varun",
			dietary: ["vegetarian"],
		});
		expect(b.travelers[1]).toMatchObject({
			name: "Iman",
			dietary: ["gluten_free"],
		});
	});

	it("handles multi-diet and normalizes 'gluten free' → gluten_free", () => {
		const b = normalizeBriefTravelers(
			brief({ travelers: [{ name: "Sam (vegan, gluten free)" }] }),
		);
		expect(b.travelers[0].name).toBe("Sam");
		expect(b.travelers[0].dietary).toEqual(["vegan", "gluten_free"]);
	});

	it("extracts non-diet tokens as per-person interests", () => {
		const b = normalizeBriefTravelers(
			brief({
				travelers: [{ name: "Varun (vegetarian, hiking, photography)" }],
			}),
		);
		const t = b.travelers[0] as typeof b.travelers[0] & {
			interests?: string[];
		};
		expect(t.name).toBe("Varun");
		expect(t.dietary).toEqual(["vegetarian"]);
		expect(t.interests).toEqual(["hiking", "photography"]);
	});

	it("leaves a plain name untouched", () => {
		const b = normalizeBriefTravelers(brief({ travelers: [{ name: "Alex" }] }));
		expect(b.travelers[0].name).toBe("Alex");
		expect(b.travelers[0].dietary).toBeUndefined();
	});
});

describe("withRoutingPolicy", () => {
	it("injects a destination-first policy naming the final destination", () => {
		const b = withRoutingPolicy(
			brief({
				title: "SF to Yosemite",
				startDate: "2026-05-21",
				endDate: "2026-05-23",
				destinations: [{ name: "Yosemite", lat: 0, lng: 0 }],
			}),
		);
		expect(b.notes).toMatch(/ROUTING POLICY/);
		expect(b.notes).toMatch(/Yosemite/);
		expect(b.notes).toMatch(/3 day/); // 05-21..05-23 inclusive
		expect(b.notes).toMatch(/never an overnight day-anchor/);
	});

	it("preserves any existing user notes", () => {
		const b = withRoutingPolicy(
			brief({
				notes: "Avoid toll roads.",
				destinations: [{ name: "Reno", lat: 0, lng: 0 }],
			}),
		);
		expect(b.notes?.startsWith("Avoid toll roads.")).toBe(true);
		expect(b.notes).toMatch(/ROUTING POLICY/);
	});

	it("is a no-op when there are no destinations", () => {
		const b = withRoutingPolicy(brief({ destinations: [] }));
		expect(b.notes).toBeUndefined();
	});
});
