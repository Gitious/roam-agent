import { describe, it, expect, vi, beforeEach } from "vitest";
import type { PackingList } from "../../src/shared/types.js";
import { SEEDED_BRIEF } from "./fixtures.js";

vi.mock("../../src/brain/anthropic.js", () => ({
	WEB_SEARCH_TOOL: { type: "web_search_20250305", name: "web_search" },
	structuredCallWithUsage: vi.fn(),
}));

vi.mock("../../src/brain/restaurantsFor.js", () => ({
	restaurantsFor: vi.fn(async () => []),
}));

vi.mock("../../src/brain/scenicDetours.js", () => ({
	scenicDetours: vi.fn(async () => []),
}));

vi.mock("../../src/brain/packingListFor.js", () => ({
	packingListsForAll: vi.fn(),
}));

import { structuredCallWithUsage } from "../../src/brain/anthropic.js";
import { packingListsForAll } from "../../src/brain/packingListFor.js";
import { planTrip } from "../../src/brain/planTrip.js";

const mockedStructuredCall = vi.mocked(structuredCallWithUsage);
const mockedPackingListsForAll = vi.mocked(packingListsForAll);

const generatedPackingList: PackingList = {
	forTravelerId: "pet:Buddy",
	category: "pet",
	items: [
		{
			name: "Collapsible bowl",
			quantity: 1,
			reason: "Buddy needs water during long desert drives.",
			category: "pet_supply",
		},
	],
	generatedAt: "2026-05-16T00:00:00.000Z",
};

describe("planTrip offline integration", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockedStructuredCall.mockResolvedValue({
			value: {
				days: [
					{
						dayNumber: 1,
						date: "2026-05-17",
						startLocation: "San Francisco, CA",
						endLocation: "Page, AZ",
						stops: [
							{
								id: "stop-1",
								name: "Dog-friendly overlook",
								category: "scenic",
								lat: 37,
								lng: -122,
								arriveTime: "10:00",
								durationMinutes: 30,
								reason: "A good break for the route.",
								petFriendly: true,
							},
						],
						driveTimeMinutes: 120,
						driveTimeWithTrafficMinutes: 135,
						weatherSummary: "Sunny",
						weatherAlerts: [],
						mapsUrl: "",
					},
				],
				packingLists: [],
				restaurants: [[]],
			},
			model: "claude-sonnet-4-6",
			tokenUsage: { input: 10, output: 20 },
			attempts: 1,
			usedFallbackModel: false,
		});
		mockedPackingListsForAll.mockResolvedValue([generatedPackingList]);
	});

	it("fans out dedicated packing-list generation for every traveler and pet", async () => {
		const result = await planTrip(SEEDED_BRIEF);

		expect(mockedPackingListsForAll).toHaveBeenCalledWith(
			[...SEEDED_BRIEF.travelers, ...SEEDED_BRIEF.pets],
			expect.objectContaining({
				durationDays: 1,
				interests: SEEDED_BRIEF.interests,
				weatherByDay: ["Day 1: Sunny"],
			}),
		);
		expect(result.packingLists).toEqual([generatedPackingList]);
	});
});
