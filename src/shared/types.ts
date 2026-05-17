export type Dietary =
	| "vegetarian"
	| "vegan"
	| "gluten_free"
	| "halal"
	| "kosher"
	| "dairy_free";

export type StopCategory =
	| "scenic"
	| "meal"
	| "hotel"
	| "vet"
	| "park"
	| "fuel"
	| "coffee"
	| "activity";

export interface GeoPoint {
	name: string;
	lat: number;
	lng: number;
}

export interface Traveler {
	name: string;
	age?: number;
	dietary?: Dietary[];
	mobility?: "easy" | "moderate" | "strenuous";
}

export interface PetProfile {
	name: string;
	species: "dog" | "cat" | "other";
	breed?: string;
	weightLb: number;
	ageYears?: number;
	diet?: string;
	medications?: string[];
	vetContact?: string;
}

export interface TripBrief {
	id: string;
	title: string;
	startDate: string;
	endDate: string;
	travelers: Traveler[];
	pets: PetProfile[];
	transportMode: "car" | "flight" | "mixed";
	vehicle?: string;
	origin: GeoPoint;
	destinations: GeoPoint[];
	interests: string[];
	dietary: Dietary[];
	notes?: string;
}

export interface Stop {
	id: string;
	name: string;
	category: StopCategory;
	lat: number;
	lng: number;
	arriveTime: string;
	durationMinutes: number;
	reason: string;
	petFriendly: boolean;
	placeId?: string;
	url?: string;
}

export interface WeatherAlert {
	source: "openweather" | "nws" | "manual";
	severity: "advisory" | "watch" | "warning";
	event: string;
	description: string;
	startsAt: string;
	endsAt: string;
	affectedArea: string;
}

export interface ItineraryDay {
	dayNumber: number;
	date: string;
	startLocation: string;
	endLocation: string;
	stops: Stop[];
	driveTimeMinutes: number;
	driveTimeWithTrafficMinutes: number;
	weatherSummary: string;
	weatherAlerts: WeatherAlert[];
	mapsUrl: string;
	notes?: string;
}

export interface PackingItem {
	name: string;
	quantity: number;
	reason: string;
	category:
		| "clothing"
		| "toiletries"
		| "electronics"
		| "docs"
		| "food"
		| "safety"
		| "pet_supply";
}

export interface PackingList {
	forTravelerId: string;
	category: "human" | "pet";
	items: PackingItem[];
	generatedAt: string;
}

export interface RestaurantPick {
	name: string;
	yelpId?: string;
	googlePlaceId?: string;
	rating: number;
	reviewCount: number;
	dietaryFlags: string[];
	whyWePickedIt: string;
	redditQuote?: string;
	address: string;
	mapsUrl: string;
	/** Rich-card fields (Feature 1). All optional — the model may omit any. */
	photoUrl?: string;
	menuItems?: string[];
	hours?: string;
	bookingUrl?: string;
}

export interface ScenicDetour {
	name: string;
	detourMiles: number;
	estDurationMinutes: number;
	reason: string;
	reviewSnippet?: string;
	source: "google_places" | "reddit" | "yelp" | "synthesized";
	mapsUrl: string;
}

export interface RerouteEvent {
	tripId: string;
	affectedDay: number;
	trigger:
		| WeatherAlert
		| { type: "place_closure" | "traffic"; detail: string };
	oldStop: Stop;
	newStop: Stop;
	reasoning: string;
	triggeredAt: string;
}

export type PlanTripFn = (brief: TripBrief) => Promise<{
	days: ItineraryDay[];
	packingLists: PackingList[];
	restaurants: RestaurantPick[][];
}>;

export type RerouteFn = (
	day: ItineraryDay,
	alert: WeatherAlert,
	alternatives: Stop[],
) => Promise<RerouteEvent>;
