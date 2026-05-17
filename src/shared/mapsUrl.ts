import type { ItineraryDay, Stop } from "./types.js";

const MAX_WAYPOINTS = 9;

function encodePlace(value: string): string {
	return encodeURIComponent(value.trim()).replace(/%20/g, "+");
}

function stopLabel(stop: Stop): string {
	if (Number.isFinite(stop.lat) && Number.isFinite(stop.lng) && (stop.lat !== 0 || stop.lng !== 0)) {
		return `${stop.lat},${stop.lng}`;
	}
	return stop.name;
}

export function buildDayMapsUrl(day: ItineraryDay): string {
	const origin = encodePlace(day.startLocation);
	const destination = encodePlace(day.endLocation);
	const params = [
		"api=1",
		`origin=${origin}`,
		`destination=${destination}`,
	];

	const intermediates = day.stops.slice(0, MAX_WAYPOINTS);
	if (intermediates.length > 0) {
		const waypoints = intermediates
			.map((s) => encodePlace(stopLabel(s)))
			.join("%7C");
		params.push(`waypoints=${waypoints}`);
	}

	params.push("travelmode=driving");
	return `https://www.google.com/maps/dir/?${params.join("&")}`;
}
