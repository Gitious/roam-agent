import { describe, it, expect, vi, beforeEach } from "vitest";
import type {
	ItineraryDay,
	PackingList,
	RestaurantPick,
} from "../../src/shared/types.js";

const createItineraryDay = vi.fn(async () => "day-page-id");
const createPackingList = vi.fn(async () => "packing-page-id");
const clearGeneratedPagesForTrip = vi.fn(async () => undefined);
const BRIEF = { id: "trip-1", title: "Trip" } as unknown;
const getTripById = vi.fn(async () => BRIEF);
const writeTripHeroSummary = vi.fn(async () => undefined);
const tripSummary = vi.fn(async () => "Para one.\n\nPara two.");

vi.mock("../../src/brain/tripSummary.js", () => ({
	tripSummary: (...args: unknown[]) => tripSummary(...args),
}));

vi.mock("../../src/shared/notion-client.js", () => ({
	createItineraryDay: (...args: unknown[]) => createItineraryDay(...args),
	createPackingList: (...args: unknown[]) => createPackingList(...args),
	clearGeneratedPagesForTrip: (...args: unknown[]) =>
		clearGeneratedPagesForTrip(...args),
	getTripById: (...args: unknown[]) => getTripById(...args),
	writeTripHeroSummary: (...args: unknown[]) => writeTripHeroSummary(...args),
	// Real (pure) implementation so order/args assertions stay meaningful.
	mapLimit: async <T, R>(
		items: T[],
		_limit: number,
		fn: (item: T, i: number) => Promise<R>,
	): Promise<R[]> => {
		const out: R[] = [];
		for (let i = 0; i < items.length; i++) out.push(await fn(items[i], i));
		return out;
	},
}));

import { writeItinerary } from "../../src/surface/notionWrites.js";

function day(n: number): ItineraryDay {
	return {
		dayNumber: n,
		date: `2026-05-${16 + n}`,
		startLocation: "A",
		endLocation: "B",
		stops: [
			{
				id: `d${n}-1`,
				name: "Overlook",
				category: "scenic",
				lat: 0,
				lng: 0,
				arriveTime: "10:00",
				durationMinutes: 30,
				reason: "views",
				petFriendly: true,
			},
		],
		driveTimeMinutes: 120,
		driveTimeWithTrafficMinutes: 150,
		weatherSummary: "Sunny",
		weatherAlerts: [],
		mapsUrl: `https://maps.example/day${n}`,
	};
}

const restaurant: RestaurantPick = {
	name: "Sego",
	rating: 4.6,
	reviewCount: 210,
	dietaryFlags: ["vegetarian", "gluten_free"],
	whyWePickedIt: "GF menu",
	address: "Kanab, UT",
	mapsUrl: "https://maps.example/sego",
};

const packing: PackingList = {
	forTravelerId: "Varun",
	category: "human",
	items: [
		{ name: "Boots", quantity: 1, reason: "hiking", category: "clothing" },
	],
	generatedAt: "2026-05-16T00:00:00Z",
};

describe("writeItinerary", () => {
	beforeEach(() => {
		createItineraryDay.mockClear();
		createPackingList.mockClear();
		clearGeneratedPagesForTrip.mockClear();
		getTripById.mockClear().mockResolvedValue(BRIEF);
		writeTripHeroSummary.mockClear().mockResolvedValue(undefined);
		tripSummary.mockClear().mockResolvedValue("Para one.\n\nPara two.");
	});

	it("clears prior generated pages before writing new ones (idempotent)", async () => {
		await writeItinerary("trip-1", {
			days: [day(1)],
			packingLists: [],
			restaurants: [],
		});
		expect(clearGeneratedPagesForTrip).toHaveBeenCalledWith("trip-1");
		expect(clearGeneratedPagesForTrip).toHaveBeenCalledBefore(createItineraryDay);
	});

	it("writes N day pages + M packing pages and threads per-day restaurants", async () => {
		const result = await writeItinerary("trip-1", {
			days: [day(1), day(2)],
			packingLists: [packing],
			restaurants: [[restaurant], []],
		});

		expect(createItineraryDay).toHaveBeenCalledTimes(2);
		expect(createPackingList).toHaveBeenCalledTimes(1);

		// Day 1 gets its restaurant list; day 2 gets an empty array.
		expect(createItineraryDay).toHaveBeenNthCalledWith(
			1,
			"trip-1",
			expect.objectContaining({ dayNumber: 1 }),
			[restaurant],
		);
		expect(createItineraryDay).toHaveBeenNthCalledWith(
			2,
			"trip-1",
			expect.objectContaining({ dayNumber: 2 }),
			[],
		);
		expect(createPackingList).toHaveBeenCalledWith("trip-1", packing);

		expect(result).toEqual({
			dayPageIds: ["day-page-id", "day-page-id"],
			packingPageIds: ["packing-page-id"],
		});
	});

	it("handles missing restaurants/packing arrays defensively", async () => {
		const result = await writeItinerary("trip-2", {
			days: [day(1)],
			packingLists: [],
			restaurants: [],
		});
		expect(createItineraryDay).toHaveBeenCalledWith(
			"trip-2",
			expect.objectContaining({ dayNumber: 1 }),
			[],
		);
		expect(result.packingPageIds).toEqual([]);
	});

	it("surfaces a contextual error if a day write fails", async () => {
		createItineraryDay.mockRejectedValueOnce(new Error("Notion 403"));
		await expect(
			writeItinerary("trip-3", {
				days: [day(1)],
				packingLists: [],
				restaurants: [],
			}),
		).rejects.toThrow(/failed creating day 1 .* Notion 403/);
	});

	it("writes the concierge hero summary after the day & packing writes", async () => {
		await writeItinerary("trip-1", {
			days: [day(1)],
			packingLists: [packing],
			restaurants: [[]],
		});

		expect(getTripById).toHaveBeenCalledWith("trip-1");
		expect(tripSummary).toHaveBeenCalledWith(BRIEF);
		expect(writeTripHeroSummary).toHaveBeenCalledTimes(1);
		expect(writeTripHeroSummary).toHaveBeenCalledWith(
			"trip-1",
			"Para one.\n\nPara two.",
		);
		// Hero summary is the last thing written, after the itinerary.
		expect(writeTripHeroSummary).toHaveBeenCalledAfter(createItineraryDay);
		expect(writeTripHeroSummary).toHaveBeenCalledAfter(createPackingList);
	});

	it("does NOT block or fail the itinerary write if the summary throws", async () => {
		tripSummary.mockRejectedValueOnce(new Error("Anthropic 529"));
		const result = await writeItinerary("trip-1", {
			days: [day(1), day(2)],
			packingLists: [packing],
			restaurants: [[], []],
		});
		// Itinerary result is fully intact despite the summary failing.
		expect(result).toEqual({
			dayPageIds: ["day-page-id", "day-page-id"],
			packingPageIds: ["packing-page-id"],
		});
		expect(writeTripHeroSummary).not.toHaveBeenCalled();
	});

	it("swallows a getTripById failure (best-effort hero summary)", async () => {
		getTripById.mockRejectedValueOnce(new Error("Notion 404"));
		const result = await writeItinerary("trip-1", {
			days: [day(1)],
			packingLists: [],
			restaurants: [],
		});
		expect(result.dayPageIds).toEqual(["day-page-id"]);
		expect(tripSummary).not.toHaveBeenCalled();
		expect(writeTripHeroSummary).not.toHaveBeenCalled();
	});

	it("swallows a writeTripHeroSummary failure without throwing", async () => {
		writeTripHeroSummary.mockRejectedValueOnce(new Error("Notion 500"));
		const result = await writeItinerary("trip-1", {
			days: [day(1)],
			packingLists: [],
			restaurants: [],
		});
		expect(result).toEqual({
			dayPageIds: ["day-page-id"],
			packingPageIds: [],
		});
	});
});
