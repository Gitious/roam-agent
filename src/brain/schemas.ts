const DIETARY_ENUM = [
	"vegetarian",
	"vegan",
	"gluten_free",
	"halal",
	"kosher",
	"dairy_free",
];

const STOP_CATEGORY_ENUM = [
	"scenic",
	"meal",
	"hotel",
	"vet",
	"park",
	"fuel",
	"coffee",
	"activity",
];

const PACKING_CATEGORY_ENUM = [
	"clothing",
	"toiletries",
	"electronics",
	"docs",
	"food",
	"safety",
	"pet_supply",
];

export const STOP_SCHEMA = {
	type: "object",
	properties: {
		id: { type: "string" },
		name: { type: "string" },
		category: { type: "string", enum: STOP_CATEGORY_ENUM },
		lat: { type: "number" },
		lng: { type: "number" },
		arriveTime: { type: "string" },
		durationMinutes: { type: "number" },
		reason: { type: "string" },
		petFriendly: { type: "boolean" },
		placeId: { type: "string" },
		url: { type: "string" },
	},
	required: [
		"id",
		"name",
		"category",
		"lat",
		"lng",
		"arriveTime",
		"durationMinutes",
		"reason",
		"petFriendly",
	],
	additionalProperties: false,
} as const;

export const WEATHER_ALERT_SCHEMA = {
	type: "object",
	properties: {
		source: { type: "string", enum: ["openweather", "nws", "manual"] },
		severity: { type: "string", enum: ["advisory", "watch", "warning"] },
		event: { type: "string" },
		description: { type: "string" },
		startsAt: { type: "string" },
		endsAt: { type: "string" },
		affectedArea: { type: "string" },
	},
	required: [
		"source",
		"severity",
		"event",
		"description",
		"startsAt",
		"endsAt",
		"affectedArea",
	],
	additionalProperties: false,
} as const;

export const ITINERARY_DAY_SCHEMA = {
	type: "object",
	properties: {
		dayNumber: { type: "number" },
		date: { type: "string" },
		startLocation: { type: "string" },
		endLocation: { type: "string" },
		stops: { type: "array", items: STOP_SCHEMA },
		driveTimeMinutes: { type: "number" },
		driveTimeWithTrafficMinutes: { type: "number" },
		weatherSummary: { type: "string" },
		weatherAlerts: { type: "array", items: WEATHER_ALERT_SCHEMA },
		mapsUrl: { type: "string" },
		notes: { type: "string" },
	},
	required: [
		"dayNumber",
		"date",
		"startLocation",
		"endLocation",
		"stops",
		"driveTimeMinutes",
		"driveTimeWithTrafficMinutes",
		"weatherSummary",
		"weatherAlerts",
		"mapsUrl",
	],
	additionalProperties: false,
} as const;

const PACKING_ITEM_SCHEMA = {
	type: "object",
	properties: {
		name: { type: "string" },
		quantity: { type: "number" },
		reason: { type: "string" },
		category: { type: "string", enum: PACKING_CATEGORY_ENUM },
	},
	required: ["name", "quantity", "reason", "category"],
	additionalProperties: false,
} as const;

export const PACKING_LIST_SCHEMA = {
	type: "object",
	properties: {
		forTravelerId: { type: "string" },
		category: { type: "string", enum: ["human", "pet"] },
		items: { type: "array", items: PACKING_ITEM_SCHEMA },
		generatedAt: { type: "string" },
	},
	required: ["forTravelerId", "category", "items", "generatedAt"],
	additionalProperties: false,
} as const;

const RESTAURANT_PICK_SCHEMA = {
	type: "object",
	properties: {
		name: { type: "string" },
		yelpId: { type: "string" },
		googlePlaceId: { type: "string" },
		rating: { type: "number" },
		reviewCount: { type: "number" },
		dietaryFlags: {
			type: "array",
			items: { type: "string", enum: DIETARY_ENUM },
		},
		whyWePickedIt: { type: "string" },
		redditQuote: { type: "string" },
		address: { type: "string" },
		mapsUrl: { type: "string" },
		photoUrl: { type: "string" },
		menuItems: { type: "array", items: { type: "string" }, maxItems: 3 },
		hours: { type: "string" },
		bookingUrl: { type: "string" },
	},
	required: [
		"name",
		"rating",
		"reviewCount",
		"dietaryFlags",
		"whyWePickedIt",
		"address",
		"mapsUrl",
	],
	additionalProperties: false,
} as const;

const SCENIC_DETOUR_SCHEMA = {
	type: "object",
	properties: {
		name: { type: "string" },
		detourMiles: { type: "number" },
		estDurationMinutes: { type: "number" },
		reason: { type: "string" },
		reviewSnippet: { type: "string" },
		source: {
			type: "string",
			enum: [
				"google_places",
				"reddit",
				"yelp",
				"tripadvisor",
				"alltrails",
				"synthesized",
			],
		},
		mapsUrl: { type: "string" },
	},
	required: [
		"name",
		"detourMiles",
		"estDurationMinutes",
		"reason",
		"source",
		"mapsUrl",
	],
	additionalProperties: false,
} as const;

export const PLAN_TRIP_SCHEMA = {
	type: "object",
	properties: {
		days: { type: "array", items: ITINERARY_DAY_SCHEMA, minItems: 1 },
		packingLists: { type: "array", items: PACKING_LIST_SCHEMA },
		restaurants: {
			type: "array",
			items: { type: "array", items: RESTAURANT_PICK_SCHEMA },
		},
	},
	required: ["days", "packingLists", "restaurants"],
	additionalProperties: false,
} as const;

export const REROUTE_EVENT_SCHEMA = {
	type: "object",
	properties: {
		tripId: { type: "string" },
		affectedDay: { type: "number" },
		trigger: WEATHER_ALERT_SCHEMA,
		oldStop: STOP_SCHEMA,
		newStop: STOP_SCHEMA,
		reasoning: { type: "string" },
		triggeredAt: { type: "string" },
	},
	required: [
		"tripId",
		"affectedDay",
		"trigger",
		"oldStop",
		"newStop",
		"reasoning",
		"triggeredAt",
	],
	additionalProperties: false,
} as const;

export const SCENIC_DETOURS_SCHEMA = {
	type: "object",
	properties: {
		detours: {
			type: "array",
			items: SCENIC_DETOUR_SCHEMA,
			minItems: 1,
		},
	},
	required: ["detours"],
	additionalProperties: false,
} as const;

export const RESTAURANTS_FOR_SCHEMA = {
	type: "object",
	properties: {
		picks: {
			type: "array",
			items: RESTAURANT_PICK_SCHEMA,
			minItems: 1,
		},
	},
	required: ["picks"],
	additionalProperties: false,
} as const;
