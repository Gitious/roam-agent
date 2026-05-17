/**
 * onPlanTripButton webhook handler: Plan Trip button click → full itinerary
 * written back to Notion.
 *
 * Never throws: malformed payloads and downstream failures are logged and
 * swallowed so the webhook always returns 200 (the unique webhook URL path
 * is the shared secret; there is no signature to verify).
 */

import type { WebhookEvent } from "@notionhq/workers";
import { parseTripPageId } from "./parseButtonPayload.js";
import { getTripById } from "../shared/notion-client.js";
import { writeItinerary } from "./notionWrites.js";
import { planTrip } from "../brain/planTrip.js";

export async function handlePlanTripButton(events: WebhookEvent[]): Promise<void> {
	for (const event of events) {
		const startedAt = Date.now();
		let tripId: string | null = null;
		try {
			tripId = parseTripPageId(event.body);
			if (!tripId) {
				console.warn(
					"onPlanTripButton: could not extract a Trip page ID from payload:",
					JSON.stringify(event.body).slice(0, 500),
				);
				continue;
			}

			console.log(`onPlanTripButton: planning trip ${tripId} …`);
			const brief = await getTripById(tripId);
			const tBrief = Date.now();

			const result = await planTrip(brief);
			const tPlan = Date.now();

			const written = await writeItinerary(tripId, result);
			const tWrite = Date.now();

			console.log(
				`onPlanTripButton: trip ${tripId} done in ${tWrite - startedAt}ms ` +
					`(fetch ${tBrief - startedAt}ms, plan ${tPlan - tBrief}ms, write ${tWrite - tPlan}ms) — ` +
					`${written.dayPageIds.length} day pages, ${written.packingPageIds.length} packing pages`,
			);
		} catch (err) {
			console.error(
				`onPlanTripButton: failed for trip ${tripId ?? "<unknown>"} after ` +
					`${Date.now() - startedAt}ms:`,
				err instanceof Error ? err.stack ?? err.message : String(err),
			);
			// Swallow: return 200 so Notion does not retry-storm a failing plan.
		}
	}
}
