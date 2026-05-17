import { Worker } from "@notionhq/workers";
import { j } from "@notionhq/workers/schema-builder";

const worker = new Worker();
export default worker;

// Health check tool. Used to verify the worker is deployed and reachable.
worker.tool("ping", {
	title: "Ping",
	description: "Health check. Returns ok: true and the current timestamp.",
	schema: j.object({}),
	execute: () => ({ ok: true, at: new Date().toISOString() }),
});

// Webhook stub for the Plan Trip button in the Trips Notion database.
// Pod B will flesh this out to parse the button payload and kick off trip planning.
worker.webhook("onPlanTripButton", {
	title: "Plan Trip Button Webhook",
	description: "Receives Plan Trip button clicks from the Trips Notion database.",
	execute: async (events) => {
		for (const event of events) {
			console.log("onPlanTripButton received:", JSON.stringify(event.body));
		}
	},
});
