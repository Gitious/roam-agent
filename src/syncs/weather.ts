/**
 * weatherSync — every 15 minutes, for each Trip in the Trips DB, polls
 * OpenWeather One Call 3.0 and NWS active alerts for the trip's origin and
 * destinations, and upserts a row per (trip, point, source) into a managed
 * "Weather Sync" database. Severe+ alerts trigger a best-effort reroute of
 * the matching itinerary day.
 */

import type { Worker } from "@notionhq/workers";
import * as Schema from "@notionhq/workers/schema";
import * as Builder from "@notionhq/workers/builder";
import type { SyncChangeUpsert } from "@notionhq/workers";
import type { WeatherAlert } from "../shared/types.js";
import { parseTripPage } from "../tools/parseTripPage.js";
import {
	getNotionClient,
	findItineraryDayPage,
	readDayFromPage,
	applyRerouteToDayPage,
	listPlacesAlternatives,
} from "../shared/notion-client.js";
import { rerouteForCondition } from "../brain/rerouteForCondition.js";
import { FALLBACK_PLACES } from "../surface/fallbackPlaces.js";
import { geocode, pointKey, type LatLng } from "./geocode.js";

function requiredEnv(name: string): string {
	const value = process.env[name];
	if (!value) {
		throw new Error(`${name} is required for syncs.`);
	}
	return value;
}

interface ForecastReading {
	tripId: string;
	tripTitle: string;
	location: string;
	point: LatLng;
	source: "openweather" | "nws";
	summary: string;
	tempF: number | null;
	alertSeverity: "none" | "advisory" | "watch" | "warning";
	alertEvent: string;
	observedAt: string;
}

function nwsSeverity(raw: string | undefined): {
	level: ForecastReading["alertSeverity"];
	severe: boolean;
} {
	const s = (raw ?? "").toLowerCase();
	if (s === "extreme" || s === "severe") return { level: "warning", severe: true };
	if (s === "moderate") return { level: "watch", severe: false };
	if (s === "minor") return { level: "advisory", severe: false };
	return { level: "none", severe: false };
}

async function pollOpenWeather(
	point: LatLng,
): Promise<{ tempF: number | null; summary: string; alertEvent: string; alertSeverity: ForecastReading["alertSeverity"] }> {
	const key = process.env.OPENWEATHER_API_KEY;
	if (!key) return { tempF: null, summary: "no OPENWEATHER_API_KEY", alertEvent: "", alertSeverity: "none" };
	const url =
		`https://api.openweathermap.org/data/3.0/onecall?lat=${point.lat}&lon=${point.lng}` +
		`&units=imperial&exclude=minutely,hourly,daily&appid=${key}`;
	const res = await fetch(url);
	if (!res.ok) {
		return {
			tempF: null,
			summary: `OpenWeather ${res.status}`,
			alertEvent: "",
			alertSeverity: "none",
		};
	}
	const data = (await res.json()) as {
		current?: { temp?: number; weather?: Array<{ description?: string }> };
		alerts?: Array<{ event?: string }>;
	};
	const tempF = typeof data.current?.temp === "number" ? data.current.temp : null;
	const summary = data.current?.weather?.[0]?.description ?? "—";
	const owAlert = data.alerts?.[0]?.event ?? "";
	return {
		tempF,
		summary,
		alertEvent: owAlert,
		alertSeverity: owAlert ? "watch" : "none",
	};
}

async function pollNws(point: LatLng): Promise<{
	alertEvent: string;
	severity: ForecastReading["alertSeverity"];
	severe: boolean;
	description: string;
	area: string;
	onset: string;
	ends: string;
}> {
	const url = `https://api.weather.gov/alerts/active?point=${point.lat},${point.lng}`;
	const res = await fetch(url, {
		headers: {
			"User-Agent": "roam-agent/1.0 (roam-agent weather sync)",
			Accept: "application/geo+json",
		},
	});
	if (!res.ok) {
		return {
			alertEvent: "",
			severity: "none",
			severe: false,
			description: `NWS ${res.status}`,
			area: "",
			onset: "",
			ends: "",
		};
	}
	const data = (await res.json()) as {
		features?: Array<{
			properties?: {
				event?: string;
				severity?: string;
				description?: string;
				areaDesc?: string;
				onset?: string;
				ends?: string;
			};
		}>;
	};
	const top = data.features?.[0]?.properties;
	if (!top) {
		return { alertEvent: "", severity: "none", severe: false, description: "", area: "", onset: "", ends: "" };
	}
	const sev = nwsSeverity(top.severity);
	return {
		alertEvent: top.event ?? "",
		severity: sev.level,
		severe: sev.severe,
		description: top.description ?? "",
		area: top.areaDesc ?? "",
		onset: top.onset ?? "",
		ends: top.ends ?? "",
	};
}

interface TripPoint {
	tripId: string;
	tripTitle: string;
	label: string;
	point: LatLng;
	dayNumber: number;
}

interface TripsPage {
	points: TripPoint[];
	hasMore: boolean;
	nextCursor: string | null;
}

/** Read Trips, resolve each origin/destination name to coordinates. */
async function collectTripPoints(cursor: string | undefined): Promise<TripsPage> {
	const notion = getNotionClient();
	const out: TripPoint[] = [];
	const res = (await notion.dataSources.query({
		data_source_id: requiredEnv("TRIPS_DATA_SOURCE_ID"),
		start_cursor: cursor,
		page_size: 25,
	})) as { results: unknown[]; has_more: boolean; next_cursor: string | null };

	for (const page of res.results) {
		let brief;
		try {
			brief = parseTripPage(page);
		} catch {
			continue;
		}
		const names = [
			brief.origin?.name,
			...brief.destinations.map((d) => d.name),
		].filter(Boolean) as string[];
		names.forEach((name, idx) => {
			const ll = geocode(name);
			if (ll) {
				out.push({
					tripId: brief.id,
					tripTitle: brief.title,
					label: name,
					point: ll,
					// origin = day 1 start; destination i ≈ day i.
					dayNumber: Math.max(1, idx),
				});
			} else {
				console.warn(`weatherSync: no coordinates for "${name}" (trip ${brief.id})`);
			}
		});
	}

	return {
		points: out,
		hasMore: res.has_more,
		nextCursor: res.next_cursor,
	};
}

function sameAlert(a: WeatherAlert, b: WeatherAlert): boolean {
	return (
		a.source === b.source &&
		a.event === b.event &&
		a.startsAt === b.startsAt &&
		a.affectedArea === b.affectedArea
	);
}

async function maybeReroute(
	tp: TripPoint,
	alert: WeatherAlert,
): Promise<void> {
	try {
		const pageId = await findItineraryDayPage(tp.tripId, tp.dayNumber);
		if (!pageId) return;
		const day = await readDayFromPage(pageId);
		if (!day) return;
		if ((day.weatherAlerts ?? []).some((existing) => sameAlert(existing, alert))) {
			return;
		}
		const alternatives = await listPlacesAlternatives(
			tp.tripId,
			alert.affectedArea,
		);
		const reroute = await rerouteForCondition(
			day,
			alert,
			alternatives.length > 0 ? alternatives : FALLBACK_PLACES,
		);
		await applyRerouteToDayPage(pageId, reroute, alert);
		console.log(
			`weatherSync: auto-rerouted trip ${tp.tripId} day ${tp.dayNumber} due to ${alert.event}`,
		);
	} catch (err) {
		console.error(
			`weatherSync: auto-reroute failed for trip ${tp.tripId}:`,
			err instanceof Error ? err.message : String(err),
		);
	}
}

export function registerWeatherSync(worker: Worker): void {
	// OpenWeather free tier ≈ 60 req/min; NWS asks for courteous use.
	const owPacer = worker.pacer("openWeather", {
		allowedRequests: 50,
		intervalMs: 60_000,
	});
	const nwsPacer = worker.pacer("nws", {
		allowedRequests: 30,
		intervalMs: 60_000,
	});

	const weatherDb = worker.database("weatherSyncDb", {
		type: "managed",
		initialTitle: "Weather Sync",
		primaryKeyProperty: "Forecast Key",
		schema: {
			properties: {
				"Forecast Key": Schema.title(),
				"Trip ID": Schema.richText(),
				Trip: Schema.richText(),
				Location: Schema.richText(),
				Source: Schema.select([
					{ name: "openweather", color: "blue" },
					{ name: "nws", color: "red" },
				]),
				Summary: Schema.richText(),
				"Temp F": Schema.number(),
				"Alert Severity": Schema.select([
					{ name: "none", color: "gray" },
					{ name: "advisory", color: "yellow" },
					{ name: "watch", color: "orange" },
					{ name: "warning", color: "red" },
				]),
				"Alert Event": Schema.richText(),
				"Observed At": Schema.date(),
			},
		},
	});

	worker.sync("weatherSync", {
		database: weatherDb,
		mode: "replace",
		schedule: "15m",
		execute: async (state: { cursor?: string } | undefined) => {
			const changes: SyncChangeUpsert<
				"Forecast Key",
				(typeof weatherDb)["config"]["schema"]["properties"]
			>[] = [];

			let tripsPage: TripsPage;
			try {
				tripsPage = await collectTripPoints(state?.cursor);
			} catch (err) {
				console.error(
					"weatherSync: could not read Trips DB:",
					err instanceof Error ? err.message : String(err),
				);
				throw err;
			}

			// Dedupe identical coordinates across trips for polling efficiency,
			// but still emit a row per (trip, point, source).
			const observedAt = new Date().toISOString();
			const cache = new Map<
				string,
				{ ow: Awaited<ReturnType<typeof pollOpenWeather>>; nws: Awaited<ReturnType<typeof pollNws>> }
			>();

			for (const tp of tripsPage.points) {
				const k = pointKey(tp.point);
				let polled = cache.get(k);
				if (!polled) {
					try {
						await owPacer.wait();
						const ow = await pollOpenWeather(tp.point);
						await nwsPacer.wait();
						const nws = await pollNws(tp.point);
						polled = { ow, nws };
						cache.set(k, polled);
					} catch (err) {
						console.error(
							`weatherSync: poll failed for ${tp.label}:`,
							err instanceof Error ? err.message : String(err),
						);
						continue;
					}
				}

				const baseKey = `${tp.tripId}:${k}`;
				changes.push({
					type: "upsert",
					key: `${baseKey}:openweather`,
					properties: {
						"Forecast Key": Builder.title(`${tp.tripTitle} · ${tp.label} · OpenWeather`),
						"Trip ID": Builder.richText(tp.tripId),
						Trip: Builder.richText(tp.tripTitle),
						Location: Builder.richText(tp.label),
						Source: Builder.select("openweather"),
						Summary: Builder.richText(polled.ow.summary),
						"Temp F": Builder.number(polled.ow.tempF ?? 0),
						"Alert Severity": Builder.select(polled.ow.alertSeverity),
						"Alert Event": Builder.richText(polled.ow.alertEvent),
						"Observed At": Builder.date(observedAt.slice(0, 10)),
					},
				});
				changes.push({
					type: "upsert",
					key: `${baseKey}:nws`,
					properties: {
						"Forecast Key": Builder.title(`${tp.tripTitle} · ${tp.label} · NWS`),
						"Trip ID": Builder.richText(tp.tripId),
						Trip: Builder.richText(tp.tripTitle),
						Location: Builder.richText(tp.label),
						Source: Builder.select("nws"),
						Summary: Builder.richText(polled.nws.description.slice(0, 200) || "—"),
						"Temp F": Builder.number(0),
						"Alert Severity": Builder.select(polled.nws.severity),
						"Alert Event": Builder.richText(polled.nws.alertEvent),
						"Observed At": Builder.date(observedAt.slice(0, 10)),
					},
				});

				if (polled.nws.severe) {
					const alert: WeatherAlert = {
						source: "nws",
						severity: "warning",
						event: polled.nws.alertEvent || "Severe Weather",
						description: polled.nws.description,
						startsAt: polled.nws.onset || observedAt,
						endsAt: polled.nws.ends || observedAt,
						affectedArea: polled.nws.area || tp.label,
					};
					await maybeReroute(tp, alert);
				}
			}

			return {
				changes,
				hasMore: tripsPage.hasMore,
				nextState: tripsPage.hasMore
					? { cursor: tripsPage.nextCursor ?? undefined }
					: undefined,
			};
		},
	});
}
