/**
 * placesSync — every 6 hours, for each Trip in the Trips DB, uses Claude
 * web_search to find a handful of pet-friendly POIs near each destination
 * and caches them in a managed "Places Sync" database. These rows feed the
 * weather-alert reroute path with real alternatives.
 */

import type { Worker } from "@notionhq/workers";
import * as Schema from "@notionhq/workers/schema";
import * as Builder from "@notionhq/workers/builder";
import type { SyncChangeUpsert } from "@notionhq/workers";
import { parseTripPage } from "../tools/parseTripPage.js";
import {
	getNotionClient,
	enrichBriefDestinations,
} from "../shared/notion-client.js";
import { structuredCall, WEB_SEARCH_TOOL, HAIKU_MODEL } from "../brain/anthropic.js";

function requiredEnv(name: string): string {
	const value = process.env[name];
	if (!value) {
		throw new Error(`${name} is required for ${name === "TRIPS_DATA_SOURCE_ID" ? "syncs" : "this operation"}.`);
	}
	return value;
}

interface PoiResult {
	name: string;
	category: string;
	reason: string;
	petFriendly: boolean;
	approxLat: number | null;
	approxLng: number | null;
}

const POI_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: ["pois"],
	properties: {
		pois: {
			type: "array",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["name", "category", "reason", "petFriendly", "approxLat", "approxLng"],
				properties: {
					name: { type: "string" },
					category: { type: "string" },
					reason: { type: "string" },
					petFriendly: { type: "boolean" },
					approxLat: { type: ["number", "null"] },
					approxLng: { type: ["number", "null"] },
				},
			},
		},
	},
} as const;

async function findPois(
	destination: string,
	interests: string[],
	waitForModel: () => Promise<void>,
): Promise<PoiResult[]> {
	try {
		await waitForModel();
		const result = await structuredCall<{ pois: PoiResult[] }>({
			system:
				"You are a travel scout. Use web_search to find 5 real, currently-open " +
				"points of interest near the given destination. Favor weather-resilient " +
				"(indoor/covered) and pet-friendly options. Return approximate coordinates " +
				"when known, else null.",
			user:
				`Destination: ${destination}\n` +
				`Traveler interests: ${interests.join(", ") || "general sightseeing"}\n` +
				"Find 5 POIs.",
			schema: POI_SCHEMA as unknown as Record<string, unknown>,
			tools: [WEB_SEARCH_TOOL],
			model: HAIKU_MODEL, // cheaper model for the recurring 6h places sync
			maxTokens: 4096,
		});
		return Array.isArray(result.pois) ? result.pois.slice(0, 5) : [];
	} catch (err) {
		console.error(
			`placesSync: web_search failed for "${destination}":`,
			err instanceof Error ? err.message : String(err),
		);
		throw err;
	}
}

export function registerPlacesSync(worker: Worker): void {
	const modelPacer = worker.pacer("placesModelSearch", {
		allowedRequests: 20,
		intervalMs: 60_000,
	});

	const placesDb = worker.database("placesSyncDb", {
		type: "managed",
		initialTitle: "Places Sync",
		primaryKeyProperty: "Place Key",
		schema: {
			properties: {
				"Place Key": Schema.title(),
				"Trip ID": Schema.richText(),
				Near: Schema.richText(),
				Name: Schema.richText(),
				Category: Schema.select([
					{ name: "scenic", color: "green" },
					{ name: "meal", color: "orange" },
					{ name: "hotel", color: "blue" },
					{ name: "activity", color: "purple" },
					{ name: "coffee", color: "brown" },
					{ name: "park", color: "green" },
					{ name: "other", color: "gray" },
				]),
				"Pet Friendly": Schema.checkbox(),
				Reason: Schema.richText(),
				Lat: Schema.number(),
				Lng: Schema.number(),
			},
		},
	});

	worker.sync("placesSync", {
		database: placesDb,
		mode: "replace",
		schedule: "6h",
		execute: async (state: { cursor?: string } | undefined) => {
			const changes: SyncChangeUpsert<
				"Place Key",
				(typeof placesDb)["config"]["schema"]["properties"]
			>[] = [];

			let results: unknown[];
			let hasMore = false;
			let nextCursor: string | null = null;
			try {
				const notion = getNotionClient();
				const res = (await notion.dataSources.query({
					data_source_id: requiredEnv("TRIPS_DATA_SOURCE_ID"),
					start_cursor: state?.cursor,
					page_size: 20,
				})) as {
					results: unknown[];
					has_more: boolean;
					next_cursor: string | null;
				};
				results = res.results;
				hasMore = res.has_more;
				nextCursor = res.next_cursor;
			} catch (err) {
				console.error(
					"placesSync: could not read Trips DB:",
					err instanceof Error ? err.message : String(err),
				);
				throw err;
			}

			for (const page of results) {
				let brief;
				try {
					brief = enrichBriefDestinations(parseTripPage(page));
				} catch {
					continue;
				}
				for (const dest of brief.destinations) {
					if (!dest.name) continue;
					const pois = await findPois(
						dest.name,
						brief.interests,
						() => modelPacer.wait(),
					);
					for (const poi of pois) {
						const cat = [
							"scenic",
							"meal",
							"hotel",
							"activity",
							"coffee",
							"park",
						].includes(poi.category)
							? poi.category
							: "other";
						changes.push({
							type: "upsert",
							key: `${brief.id}:${dest.name}:${poi.name}`,
							properties: {
								"Place Key": Builder.title(`${poi.name} — near ${dest.name}`),
								"Trip ID": Builder.richText(brief.id),
								Near: Builder.richText(dest.name),
								Name: Builder.richText(poi.name),
								Category: Builder.select(cat),
								"Pet Friendly": Builder.checkbox(Boolean(poi.petFriendly)),
								Reason: Builder.richText(poi.reason ?? ""),
								Lat: Builder.number(poi.approxLat ?? 0),
								Lng: Builder.number(poi.approxLng ?? 0),
							},
						});
					}
				}
			}

			return {
				changes,
				hasMore,
				nextState: hasMore ? { cursor: nextCursor ?? undefined } : undefined,
			};
		},
	});
}
