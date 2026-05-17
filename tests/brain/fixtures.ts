import type { TripBrief } from "../../src/shared/types.js";

export const SEEDED_BRIEF: TripBrief = {
	id: "trip-seeded",
	title: "SF → Page → Bryce Canyon Road Trip",
	startDate: "2026-05-17",
	endDate: "2026-05-19",
	travelers: [
		{ name: "Varun", dietary: ["vegetarian"] },
		{ name: "Iman", dietary: ["gluten_free"] },
	],
	pets: [
		{
			name: "Buddy",
			species: "dog",
			breed: "Golden Retriever",
			weightLb: 40,
			ageYears: 4,
		},
	],
	transportMode: "car",
	vehicle: "Tesla Model Y",
	origin: { name: "San Francisco, CA", lat: 37.7749, lng: -122.4194 },
	destinations: [
		{ name: "Page, AZ", lat: 36.9147, lng: -111.4558 },
		{ name: "Bryce Canyon, UT", lat: 37.593, lng: -112.1871 },
	],
	interests: ["hiking", "photography", "easy access to coffee"],
	dietary: ["vegetarian", "gluten_free"],
};

export const FIVE_DAY_BRIEF: TripBrief = {
	id: "trip-5day",
	title: "Seattle → Portland → SF Pacific Coast Road Trip",
	startDate: "2026-06-01",
	endDate: "2026-06-05",
	travelers: [{ name: "Alex", dietary: [] }],
	pets: [],
	transportMode: "car",
	origin: { name: "Seattle, WA", lat: 47.6062, lng: -122.3321 },
	destinations: [
		{ name: "Portland, OR", lat: 45.5152, lng: -122.6784 },
		{ name: "Eugene, OR", lat: 44.0521, lng: -123.0868 },
		{ name: "Redwood National Park, CA", lat: 41.2132, lng: -124.0046 },
		{ name: "Mendocino, CA", lat: 39.3076, lng: -123.7997 },
		{ name: "San Francisco, CA", lat: 37.7749, lng: -122.4194 },
	],
	interests: ["coastal scenery", "coffee", "craft breweries"],
	dietary: [],
};

export const NO_PETS_BRIEF: TripBrief = {
	id: "trip-no-pets",
	title: "LA → Joshua Tree Weekend",
	startDate: "2026-04-10",
	endDate: "2026-04-11",
	travelers: [
		{ name: "Sam" },
		{ name: "Riley" },
	],
	pets: [],
	transportMode: "car",
	origin: { name: "Los Angeles, CA", lat: 34.0522, lng: -118.2437 },
	destinations: [
		{ name: "Joshua Tree National Park, CA", lat: 33.8734, lng: -115.901 },
	],
	interests: ["stargazing", "hiking"],
	dietary: [],
};
