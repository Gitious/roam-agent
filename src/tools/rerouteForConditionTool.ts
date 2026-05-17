import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import type {
	ItineraryDay,
	Stop,
	WeatherAlert,
} from "../shared/types.js";
import { rerouteForCondition } from "../brain/rerouteForCondition.js";
import {
	ITINERARY_DAY_SCHEMA,
	STOP_SCHEMA,
	WEATHER_ALERT_SCHEMA,
} from "../brain/schemas.js";
import { validateJsonSchema } from "../brain/validateJson.js";
import { safeCall } from "./_safeCall.js";

interface RerouteInput {
	day: string;
	alert: string;
	alternatives?: string | null;
}

function parse<T>(label: string, raw: string): T {
	try {
		return JSON.parse(raw) as T;
	} catch (err) {
		throw new Error(
			`rerouteForCondition: '${label}' was not valid JSON: ${(err as Error).message}`,
		);
	}
}

const STOPS_SCHEMA = {
	type: "array",
	items: STOP_SCHEMA,
} as const;

export const rerouteForConditionTool = {
	title: "Reroute Day For Weather Condition",
	description:
		"Given a single ItineraryDay (JSON string), a weather alert (JSON string), and optionally a list of " +
		"alternative stops (JSON array string), produce a RerouteEvent that replaces one stop with a safer " +
		"alternative. Use when weather conditions like a storm or severe heat make an outdoor stop unsafe.",
	schema: j.object({
		day: j
			.string()
			.describe(
				"Full ItineraryDay object as JSON string (dayNumber, date, stops, etc).",
			),
		alert: j
			.string()
			.describe(
				"WeatherAlert object as JSON string (source, severity, event, description, startsAt, endsAt, affectedArea).",
			),
		alternatives: j
			.string()
			.describe(
				"Optional JSON array of Stop objects as alternatives near the affected area.",
			)
			.nullable(),
	}),
	execute: async (input: RerouteInput, _ctx: CapabilityContext) =>
		safeCall("rerouteForConditionTool", async () => {
			const day = validateJsonSchema<ItineraryDay>(
				"rerouteForCondition day",
				ITINERARY_DAY_SCHEMA,
				parse<unknown>("day", input.day),
			);
			const alert = validateJsonSchema<WeatherAlert>(
				"rerouteForCondition alert",
				WEATHER_ALERT_SCHEMA,
				parse<unknown>("alert", input.alert),
			);
			const alternatives = input.alternatives
				? validateJsonSchema<Stop[]>(
						"rerouteForCondition alternatives",
						STOPS_SCHEMA,
						parse<unknown>("alternatives", input.alternatives),
					)
				: [];
			return rerouteForCondition(day, alert, alternatives);
		}),
} as const;
