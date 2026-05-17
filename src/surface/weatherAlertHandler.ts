/**
 * onWeatherAlert webhook handler: a severe-weather alert for a trip day →
 * reroute that day's risky stop and annotate the Notion day page.
 *
 * Alert envelope shape (seed/alert_thunderstorm.json):
 *   { source, severity, event, description, startsAt, endsAt,
 *     affectedArea, tripId, affectedDay }
 *
 * Never throws — logs and returns 200.
 */

import type { WebhookEvent } from "@notionhq/workers";
import type { Stop, WeatherAlert } from "../shared/types.js";
import {
	findItineraryDayPage,
	readDayFromPage,
	applyRerouteToDayPage,
	listPlacesAlternatives,
} from "../shared/notion-client.js";
import { rerouteForCondition } from "../brain/rerouteForCondition.js";
import { FALLBACK_PLACES } from "./fallbackPlaces.js";

interface AlertEnvelope {
	tripId?: string;
	trip_id?: string;
	affectedDay?: number;
	affected_day?: number;
	source?: string;
	severity?: string;
	event?: string;
	description?: string;
	startsAt?: string;
	endsAt?: string;
	affectedArea?: string;
}

function normalizeSeverity(raw: string | undefined): WeatherAlert["severity"] {
	const s = (raw ?? "").toLowerCase();
	if (s.includes("advis")) return "advisory";
	if (s.includes("watch")) return "watch";
	return "warning"; // warning / severe / extreme / unknown → highest we model
}

function normalizeSource(raw: string | undefined): WeatherAlert["source"] {
	const s = (raw ?? "").toLowerCase();
	if (s === "openweather") return "openweather";
	if (s === "nws") return "nws";
	return "manual";
}

function fallbackAlternatives(area: string): Stop[] {
	const all = FALLBACK_PLACES;
	const a = area.toLowerCase();
	const near = all.filter((p) => {
		const n = `${p.name}`.toLowerCase();
		return (
			a.includes("bryce") ||
			a.includes("kanab") ||
			a.includes("page") ||
			n.includes("bryce") ||
			n.includes("kanab")
		);
	});
	return near.length > 0 ? near : all;
}

async function alternativesFor(tripId: string, area: string): Promise<Stop[]> {
	try {
		const fromSync = await listPlacesAlternatives(tripId, area);
		if (fromSync.length > 0) return fromSync;
	} catch (err) {
		console.warn(
			"onWeatherAlert: Places Sync alternatives unavailable:",
			err instanceof Error ? err.message : String(err),
		);
	}
	return fallbackAlternatives(area);
}

export async function handleWeatherAlert(events: WebhookEvent[]): Promise<void> {
	for (const event of events) {
		try {
			const body = (event.body ?? {}) as AlertEnvelope;
			const tripId = body.tripId ?? body.trip_id;
			const affectedDay = body.affectedDay ?? body.affected_day;

			if (!tripId || typeof affectedDay !== "number") {
				console.warn(
					"onWeatherAlert: missing tripId/affectedDay:",
					JSON.stringify(event.body).slice(0, 500),
				);
				continue;
			}

			const alert: WeatherAlert = {
				source: normalizeSource(body.source),
				severity: normalizeSeverity(body.severity),
				event: body.event ?? "Weather Alert",
				description: body.description ?? "",
				startsAt: body.startsAt ?? new Date().toISOString(),
				endsAt: body.endsAt ?? new Date().toISOString(),
				affectedArea: body.affectedArea ?? "",
			};

			const pageId = await findItineraryDayPage(tripId, affectedDay);
			if (!pageId) {
				console.warn(
					`onWeatherAlert: no itinerary day page for trip ${tripId} day ${affectedDay}`,
				);
				continue;
			}

			const day = await readDayFromPage(pageId);
			if (!day) {
				console.warn(
					`onWeatherAlert: could not read structured day from page ${pageId}`,
				);
				continue;
			}

			const alternatives = await alternativesFor(tripId, alert.affectedArea);
			const reroute = await rerouteForCondition(day, alert, alternatives);
			await applyRerouteToDayPage(pageId, reroute, alert);

			console.log(
				`onWeatherAlert: rerouted trip ${tripId} day ${affectedDay} — ` +
					`"${reroute.oldStop?.name}" → "${reroute.newStop?.name}" (${alert.event})`,
			);
		} catch (err) {
			console.error(
				"onWeatherAlert: failed:",
				err instanceof Error ? err.stack ?? err.message : String(err),
			);
		}
	}
}
