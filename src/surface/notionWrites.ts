/**
 * Persists a planTrip result into Notion: one page per itinerary day
 * (with stops, weather alerts, rich restaurant cards, and the Maps URL) and
 * one page per packing list, all related back to the Trip row. After the
 * day and packing writes, a best-effort concierge "hero summary" callout is
 * written to the top of the Trip page (failures here never block the write).
 */

import type { ItineraryDay, PackingList, RestaurantPick } from "../shared/types.js";
import {
	createItineraryDay,
	createPackingList,
	clearGeneratedPagesForTrip,
	getTripById,
	writeTripHeroSummary,
	mapLimit,
} from "../shared/notion-client.js";
import { tripSummary } from "../brain/tripSummary.js";

/** Max Notion writes in flight; the SDK retries 429s, ~4 is safely fast. */
const WRITE_CONCURRENCY = 4;

export interface PlanTripResult {
	days: ItineraryDay[];
	packingLists: PackingList[];
	/** Per-day restaurant picks, parallel-indexed with `days`. */
	restaurants: RestaurantPick[][];
}

export interface WriteItineraryResult {
	dayPageIds: string[];
	packingPageIds: string[];
}

/**
 * Write the full itinerary to Notion. Days and packing lists are written
 * sequentially so a partial failure still leaves the earlier pages intact
 * and the error surfaces with context.
 */
export async function writeItinerary(
	tripId: string,
	planTripResult: PlanTripResult,
): Promise<WriteItineraryResult> {
	const days = planTripResult.days ?? [];
	const packingLists = planTripResult.packingLists ?? [];
	const restaurants = planTripResult.restaurants ?? [];

	// Replace, don't duplicate: clear prior generated pages for this trip.
	try {
		await clearGeneratedPagesForTrip(tripId);
	} catch (err) {
		console.warn(
			`writeItinerary: cleanup of prior pages failed (continuing): ${
				err instanceof Error ? err.message : String(err)
			}`,
		);
	}

	// Schema discovery is cached by the cleanup call above, so the parallel
	// creates below reuse it rather than each re-fetching the schema.
	const dayPageIds = await mapLimit(days, WRITE_CONCURRENCY, async (day, i) => {
		try {
			return await createItineraryDay(tripId, day, restaurants[i] ?? []);
		} catch (err) {
			throw new Error(
				`writeItinerary: failed creating day ${day.dayNumber} (${day.date}) for trip ${tripId}: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}
	});

	const packingPageIds = await mapLimit(
		packingLists,
		WRITE_CONCURRENCY,
		async (list) => {
			try {
				return await createPackingList(tripId, list);
			} catch (err) {
				throw new Error(
					`writeItinerary: failed creating packing list "${list.forTravelerId}" (${list.category}) for trip ${tripId}: ${
						err instanceof Error ? err.message : String(err)
					}`,
				);
			}
		},
	);

	// Best-effort concierge hero summary on the Trip page. This is polish
	// only — any failure must never block or fail the itinerary write, and
	// the returned WriteItineraryResult is unaffected.
	try {
		const brief = await getTripById(tripId);
		const summary = await tripSummary(brief);
		await writeTripHeroSummary(tripId, summary);
	} catch (err) {
		console.warn(
			`writeItinerary: hero summary skipped for trip ${tripId} (continuing): ${
				err instanceof Error ? err.message : String(err)
			}`,
		);
	}

	return { dayPageIds, packingPageIds };
}
