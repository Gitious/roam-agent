import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import type {
	ItineraryDay,
	Stop,
	WeatherAlert,
} from "../shared/types.js";
import { rerouteForCondition } from "../brain/rerouteForCondition.js";
import { safeCall } from "./_safeCall.js";

interface RerouteInput {
	day: string;
	alert: string;
	alternatives?: string;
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

export const rerouteForConditionTool = {
	title: "Reroute Day For Weather Condition",
	description:
		"Given a single ItineraryDay (JSON string), a weather alert (JSON string), and optionally a list of " +
		"alternative stops (JSON array string), produce a RerouteEvent that replaces one stop with a safer " +
		"alternative. Use when conditions like a storm, road closure, or severe heat make an outdoor stop unsafe.",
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
			),
	}),
	execute: async (input: RerouteInput, _ctx: CapabilityContext) =>
		safeCall("rerouteForConditionTool", async () => {
			const day = parse<ItineraryDay>("day", input.day);
			const alert = parse<WeatherAlert>("alert", input.alert);
			const alternatives = input.alternatives
				? parse<Stop[]>("alternatives", input.alternatives)
				: [];
			return rerouteForCondition(day, alert, alternatives);
		}),
} as const;
