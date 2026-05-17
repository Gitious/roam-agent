import { Worker } from "@notionhq/workers";
import { j } from "@notionhq/workers/schema-builder";

import { planTripTool } from "./tools/planTripTool.js";
import { rerouteForConditionTool } from "./tools/rerouteForConditionTool.js";
import { packingListForTool } from "./tools/packingListForTool.js";
import { scenicDetoursTool } from "./tools/scenicDetoursTool.js";
import { restaurantsForTool } from "./tools/restaurantsForTool.js";

import { handlePlanTripButton } from "./surface/planTripHandler.js";
import { handleWeatherAlert } from "./surface/weatherAlertHandler.js";
import { registerWeatherSync } from "./syncs/weather.js";
import { registerPlacesSync } from "./syncs/places.js";

const worker = new Worker();
export default worker;

// --- Health check ----------------------------------------------------------

worker.tool("ping", {
	title: "Ping",
	description: "Health check. Returns ok: true and the current timestamp.",
	schema: j.object({}),
	execute: () => ({ ok: true, at: new Date().toISOString() }),
});

// --- Pod A brain tools (Custom Agent surface) ------------------------------

worker.tool("planTrip", planTripTool);
worker.tool("rerouteForCondition", rerouteForConditionTool);
worker.tool("packingListFor", packingListForTool);
worker.tool("scenicDetours", scenicDetoursTool);
worker.tool("restaurantsFor", restaurantsForTool);

// --- Webhooks --------------------------------------------------------------

// Plan Trip button in the Trips database → full itinerary written to Notion.
worker.webhook("onPlanTripButton", {
	title: "Plan Trip Button Webhook",
	description: "Receives Plan Trip button clicks from the Trips Notion database.",
	execute: async (events) => {
		await handlePlanTripButton(events);
	},
});

// Severe-weather alert for a trip day → reroute the risky stop.
worker.webhook("onWeatherAlert", {
	title: "Weather Alert Webhook",
	description:
		"Receives severe-weather alerts and reroutes the affected itinerary day.",
	execute: async (events) => {
		await handleWeatherAlert(events);
	},
});

// --- Syncs -----------------------------------------------------------------

registerWeatherSync(worker);
registerPlacesSync(worker);
