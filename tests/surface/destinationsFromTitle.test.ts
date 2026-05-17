import { describe, it, expect } from "vitest";
import {
	destinationsFromTitle,
	enrichBriefDestinations,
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
