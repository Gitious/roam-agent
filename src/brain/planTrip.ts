import type { PlanTripFn, ItineraryDay, Stop } from "../shared/types.js";
import { buildDayMapsUrl } from "../shared/mapsUrl.js";
import { structuredCall, WEB_SEARCH_TOOL } from "./anthropic.js";
import { PLAN_TRIP_SYSTEM, PLAN_TRIP_USER } from "./prompts.js";
import { PLAN_TRIP_SCHEMA } from "./schemas.js";

type PlanTripResult = Awaited<ReturnType<PlanTripFn>>;

function ensureStopId(stop: Stop, dayNumber: number, idx: number): Stop {
	if (stop.id && stop.id.trim().length > 0) return stop;
	const slug = stop.name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 40);
	return { ...stop, id: `day${dayNumber}-${idx + 1}-${slug || "stop"}` };
}

function normalizeDay(day: ItineraryDay): ItineraryDay {
	const stops = day.stops.map((s, i) => ensureStopId(s, day.dayNumber, i));
	const normalized: ItineraryDay = {
		...day,
		stops,
		weatherAlerts: day.weatherAlerts ?? [],
	};
	normalized.mapsUrl = buildDayMapsUrl(normalized);
	return normalized;
}

export const planTrip: PlanTripFn = async (brief) => {
	const tripBriefStr = JSON.stringify(brief, null, 2);
	const result = await structuredCall<PlanTripResult>({
		system: PLAN_TRIP_SYSTEM,
		user: PLAN_TRIP_USER({ tripBrief: tripBriefStr }),
		schema: PLAN_TRIP_SCHEMA,
		tools: [WEB_SEARCH_TOOL],
		maxTokens: 12_288,
	});

	const days = result.days.map(normalizeDay);
	return {
		days,
		packingLists: result.packingLists ?? [],
		restaurants: result.restaurants ?? [],
	};
};
