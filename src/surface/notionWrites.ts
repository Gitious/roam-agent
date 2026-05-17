/**
 * Persists a planTrip result into Notion: one page per itinerary day
 * (with stops, weather alerts, restaurant bullets, and the Maps URL) and
 * one page per packing list, all related back to the Trip row.
 */

import type { ItineraryDay, PackingList, RestaurantPick } from "../shared/types.js";
import {
	createItineraryDay,
	createPackingList,
	clearGeneratedPagesForTrip,
} from "../shared/notion-client.js";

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

	const dayPageIds: string[] = [];
	for (let i = 0; i < days.length; i++) {
		const day = days[i];
		const dayRestaurants = restaurants[i] ?? [];
		try {
			const id = await createItineraryDay(tripId, day, dayRestaurants);
			dayPageIds.push(id);
		} catch (err) {
			throw new Error(
				`writeItinerary: failed creating day ${day.dayNumber} (${day.date}) for trip ${tripId}: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}
	}

	const packingPageIds: string[] = [];
	for (const list of packingLists) {
		try {
			const id = await createPackingList(tripId, list);
			packingPageIds.push(id);
		} catch (err) {
			throw new Error(
				`writeItinerary: failed creating packing list "${list.forTravelerId}" (${list.category}) for trip ${tripId}: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}
	}

	return { dayPageIds, packingPageIds };
}
