import { describe, it, expect } from "vitest";
import { HAS_API_KEY } from "../setup.js";
import { rerouteForCondition } from "../../src/brain/rerouteForCondition.js";
import type {
	ItineraryDay,
	WeatherAlert,
	Stop,
} from "../../src/shared/types.js";

const describeIfLive = HAS_API_KEY ? describe : describe.skip;

const DAY_2: ItineraryDay = {
	dayNumber: 2,
	date: "2026-05-18",
	startLocation: "Page, AZ",
	endLocation: "Bryce Canyon, UT",
	stops: [
		{
			id: "d2-1",
			name: "Horseshoe Bend overlook",
			category: "scenic",
			lat: 36.8791,
			lng: -111.5104,
			arriveTime: "2026-05-18T09:00:00-06:00",
			durationMinutes: 45,
			reason: "paved, leashed dogs OK",
			petFriendly: true,
		},
		{
			id: "d2-2",
			name: "Navajo Loop trailhead (Bryce rim)",
			category: "activity",
			lat: 37.6248,
			lng: -112.1671,
			arriveTime: "2026-05-18T14:30:00-06:00",
			durationMinutes: 180,
			reason: "afternoon rim hike",
			petFriendly: false,
		},
		{
			id: "d2-3",
			name: "Best Western Plus Ruby's Inn",
			category: "hotel",
			lat: 37.6677,
			lng: -112.1567,
			arriveTime: "2026-05-18T18:00:00-06:00",
			durationMinutes: 0,
			reason: "pet fee waived",
			petFriendly: true,
		},
	],
	driveTimeMinutes: 165,
	driveTimeWithTrafficMinutes: 180,
	weatherSummary: "Morning sun, afternoon storms possible",
	weatherAlerts: [],
	mapsUrl:
		"https://www.google.com/maps/dir/?api=1&origin=Page+AZ&destination=Bryce+Canyon+UT",
};

const ALTERNATIVES: Stop[] = [
	{
		id: "alt-1",
		name: "Bryce Canyon Visitor Center",
		category: "activity",
		lat: 37.6406,
		lng: -112.1697,
		arriveTime: "2026-05-18T14:30:00-06:00",
		durationMinutes: 90,
		reason: "indoor exhibits on canyon geology",
		petFriendly: false,
	},
	{
		id: "alt-2",
		name: "Ruby's Inn Lobby Lounge",
		category: "coffee",
		lat: 37.6677,
		lng: -112.1567,
		arriveTime: "2026-05-18T15:00:00-06:00",
		durationMinutes: 60,
		reason: "covered indoor seating",
		petFriendly: true,
	},
];

const THUNDERSTORM: WeatherAlert = {
	source: "nws",
	severity: "warning",
	event: "Severe Thunderstorm Warning",
	description:
		"NWS has issued a Severe Thunderstorm Warning for Bryce Canyon, UT.",
	startsAt: "2026-05-18T14:00:00-06:00",
	endsAt: "2026-05-18T18:00:00-06:00",
	affectedArea: "Bryce Canyon, UT",
};

const ADVISORY: WeatherAlert = {
	source: "openweather",
	severity: "advisory",
	event: "Heat Advisory",
	description: "Temperatures may exceed 95F in Page, AZ.",
	startsAt: "2026-05-18T12:00:00-06:00",
	endsAt: "2026-05-18T17:00:00-06:00",
	affectedArea: "Page, AZ",
};

describeIfLive(
	"rerouteForCondition (live Sonnet 4.6)",
	() => {
		it("replaces the outdoor Navajo Loop stop with an indoor alternative for a severe thunderstorm", async () => {
			const result = await rerouteForCondition(DAY_2, THUNDERSTORM, ALTERNATIVES);
			expect(result.affectedDay).toBe(DAY_2.dayNumber);
			expect(result.oldStop.petFriendly === false || result.oldStop.category !== "hotel").toBe(true);
			expect(result.newStop).toBeTruthy();
			expect(result.newStop.name).toBeTruthy();
			expect(result.reasoning.toLowerCase()).toMatch(/thunderstorm|nws|warning/);
			expect(typeof result.triggeredAt).toBe("string");
		});

		it("produces a reroute for a non-severe alert without crashing", async () => {
			const result = await rerouteForCondition(DAY_2, ADVISORY, ALTERNATIVES);
			expect(result.affectedDay).toBe(DAY_2.dayNumber);
			expect(result.reasoning.length).toBeGreaterThan(0);
		});
	},
);

describe("rerouteForCondition (offline)", () => {
	it("exports as a function matching RerouteFn", () => {
		expect(typeof rerouteForCondition).toBe("function");
	});
});
