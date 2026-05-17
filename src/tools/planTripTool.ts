import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import { planTrip } from "../brain/planTrip.js";
import { parseTripPage } from "./parseTripPage.js";
import { toJson } from "./_jsonValue.js";

export const planTripTool = {
	title: "Plan Trip",
	description:
		"Generate a full road-trip itinerary from a Trip page in the Trips database. " +
		"Returns days (ordered stops, Maps URL per day), packing lists for each traveler and pet, " +
		"and dietary-filtered restaurant picks per day. " +
		"Use when the user asks to plan a new trip or when the Plan Trip button is clicked.",
	schema: j.object({
		tripId: j
			.string()
			.describe("Notion page ID of the Trip row in the Trips database."),
	}),
	execute: async (
		{ tripId }: { tripId: string },
		ctx: CapabilityContext,
	) => {
		const page = await ctx.notion.pages.retrieve({ page_id: tripId });
		const brief = parseTripPage(page);
		const result = await planTrip(brief);
		return toJson(result);
	},
} as const;
