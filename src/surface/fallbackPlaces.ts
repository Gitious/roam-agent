/**
 * First-pass fallback POIs for weather-alert rerouting, used until the
 * placesSync-populated Places Sync DB is queryable. Mirrors
 * seed/places.json (kept as a TS module so it survives worker bundling,
 * since the deployed worker has no filesystem access to seed/).
 */

import type { Stop } from "../shared/types.js";

export const FALLBACK_PLACES: Stop[] = [
	{
		id: "alt-kanab-visitor-center",
		name: "Kanab Visitor Center",
		category: "activity",
		lat: 37.0475,
		lng: -112.5263,
		arriveTime: "13:00",
		durationMinutes: 60,
		reason:
			"Indoor exhibits — safe during severe thunderstorms, leashed pets welcome in courtyard",
		petFriendly: true,
	},
	{
		id: "alt-bryce-canyon-lodge",
		name: "Bryce Canyon Lodge (indoor)",
		category: "hotel",
		lat: 37.6283,
		lng: -112.1676,
		arriveTime: "14:00",
		durationMinutes: 90,
		reason:
			"Historic lodge with covered dining — shelter from storms, dog-friendly patio",
		petFriendly: true,
	},
	{
		id: "alt-kanab-coffee",
		name: "Kanab Creek Bakery",
		category: "coffee",
		lat: 37.0486,
		lng: -112.5278,
		arriveTime: "12:30",
		durationMinutes: 45,
		reason:
			"Covered seating, gluten-free options, indoor wait-out-the-storm spot",
		petFriendly: true,
	},
	{
		id: "alt-page-powell-museum",
		name: "Powell Museum, Page AZ",
		category: "activity",
		lat: 36.9147,
		lng: -111.4558,
		arriveTime: "11:00",
		durationMinutes: 75,
		reason: "Indoor museum — weatherproof alternative to canyon hikes",
		petFriendly: false,
	},
];
