import { describe, it, expect } from "vitest";
import { buildDayMapsUrl } from "../../src/shared/mapsUrl.js";
import type { ItineraryDay, Stop } from "../../src/shared/types.js";

function stop(name: string, lat = 0, lng = 0): Stop {
	return {
		id: name,
		name,
		category: "scenic",
		lat,
		lng,
		arriveTime: "2026-05-17T10:00:00Z",
		durationMinutes: 30,
		reason: "test",
		petFriendly: true,
	};
}

function day(stops: Stop[], start = "San Francisco, CA", end = "Page, AZ"): ItineraryDay {
	return {
		dayNumber: 1,
		date: "2026-05-17",
		startLocation: start,
		endLocation: end,
		stops,
		driveTimeMinutes: 600,
		driveTimeWithTrafficMinutes: 660,
		weatherSummary: "Sunny",
		weatherAlerts: [],
		mapsUrl: "",
	};
}

describe("buildDayMapsUrl", () => {
	it("builds a Maps URL with origin, destination, waypoints, travelmode", () => {
		const url = buildDayMapsUrl(
			day([stop("Tehachapi Loop"), stop("Hoover Dam")]),
		);
		expect(url).toContain("https://www.google.com/maps/dir/?api=1");
		expect(url).toContain("origin=San+Francisco%2C+CA");
		expect(url).toContain("destination=Page%2C+AZ");
		expect(url).toContain("waypoints=Tehachapi+Loop%7CHoover+Dam");
		expect(url).toContain("travelmode=driving");
	});

	it("omits waypoints when there are no stops", () => {
		const url = buildDayMapsUrl(day([]));
		expect(url).not.toContain("waypoints=");
		expect(url).toContain("origin=San+Francisco%2C+CA");
		expect(url).toContain("destination=Page%2C+AZ");
	});

	it("prefers lat,lng for stops that have real coordinates", () => {
		const url = buildDayMapsUrl(day([stop("Horseshoe Bend", 36.8791, -111.5104)]));
		expect(url).toContain("waypoints=36.8791%2C-111.5104");
	});

	it("caps waypoints at 9 (Maps URL limit)", () => {
		const stops = Array.from({ length: 12 }, (_, i) => stop(`S${i}`));
		const url = buildDayMapsUrl(day(stops));
		const wp = new URL(url).searchParams.get("waypoints") ?? "";
		expect(wp.split("|").length).toBe(9);
	});
});
