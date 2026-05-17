/**
 * Thin wrapper around @notionhq/client for the Roam Agent surface layer.
 *
 * Authenticates with `NOTION_API_TOKEN` from the environment (required for
 * webhook/sync capabilities, which — unlike Custom Agent tools — are not
 * pre-authenticated by the platform).
 *
 * Exposes the three operations the Plan Trip flow needs:
 *   - getTripById(pageId)            -> TripBrief
 *   - createItineraryDay(tripId, …)  -> created page id
 *   - createPackingList(tripId, …)   -> created page id
 *
 * Trip parsing reuses Pod A's canonical `parseTripPage` mapper (rich_text,
 * date, multi_select, select, relation, number) so the webhook path and the
 * Custom Agent tool path stay byte-for-byte consistent.
 *
 * Target databases (Itinerary Days / Packing Lists) are discovered at
 * runtime from the Trips data source's relation properties and cached per
 * process. Env overrides: NOTION_ITINERARY_DAYS_DS, NOTION_PACKING_LISTS_DS.
 */

import { Client } from "@notionhq/client";
import type { ItineraryDay, PackingList, RestaurantPick, TripBrief } from "./types.js";
import { parseTripPage } from "../tools/parseTripPage.js";

let cachedClient: Client | null = null;

export function getNotionClient(): Client {
	if (cachedClient) return cachedClient;
	const auth = process.env.NOTION_API_TOKEN;
	if (!auth) {
		throw new Error(
			"NOTION_API_TOKEN is not set. Add it to .env locally or push it with " +
				"`ntn workers env push` for the deployed worker.",
		);
	}
	cachedClient = new Client({ auth });
	return cachedClient;
}

// --- Trip read -------------------------------------------------------------

export async function getTripById(pageId: string): Promise<TripBrief> {
	const notion = getNotionClient();
	const page = await notion.pages.retrieve({ page_id: pageId });
	return parseTripPage(page);
}

// --- Schema discovery ------------------------------------------------------

interface TargetSchema {
	dataSourceId: string;
	/** Name of the (sole) title property. */
	titleProp: string;
	/** Name of the relation property pointing back to the Trips data source, if any. */
	tripRelationProp?: string;
	/** Property name by Notion type, first match wins. */
	byType: Record<string, string[]>;
}

interface ResolvedTargets {
	itineraryDays?: TargetSchema;
	packingLists?: TargetSchema;
}

const targetsCache = new Map<string, ResolvedTargets>();

type AnyProps = Record<string, { type: string; name?: string; [k: string]: unknown }>;

function indexSchemaProps(
	dataSourceId: string,
	properties: AnyProps,
	tripsDataSourceId: string,
): TargetSchema {
	let titleProp = "Name";
	let tripRelationProp: string | undefined;
	const byType: Record<string, string[]> = {};

	for (const [name, cfg] of Object.entries(properties)) {
		(byType[cfg.type] ??= []).push(name);
		if (cfg.type === "title") titleProp = name;
		if (cfg.type === "relation") {
			const rel = cfg.relation as { data_source_id?: string } | undefined;
			if (rel?.data_source_id === tripsDataSourceId) tripRelationProp = name;
		}
	}
	return { dataSourceId, titleProp, tripRelationProp, byType };
}

async function retrieveSchema(
	dataSourceId: string,
	tripsDataSourceId: string,
): Promise<TargetSchema> {
	const notion = getNotionClient();
	const ds = await notion.dataSources.retrieve({ data_source_id: dataSourceId });
	const properties = (ds as { properties?: AnyProps }).properties ?? {};
	return indexSchemaProps(dataSourceId, properties, tripsDataSourceId);
}

/**
 * Discover the Itinerary Days and Packing Lists data sources by reading the
 * Trips data source's relation properties. Cached per Trips data source.
 */
async function resolveTargets(tripPageId: string): Promise<{
	tripsDataSourceId: string;
	targets: ResolvedTargets;
}> {
	const notion = getNotionClient();
	const page = (await notion.pages.retrieve({
		page_id: tripPageId,
	})) as { parent?: { type?: string; data_source_id?: string } };

	const tripsDataSourceId =
		page.parent?.type === "data_source_id" && page.parent.data_source_id
			? page.parent.data_source_id
			: "";

	if (!tripsDataSourceId) {
		throw new Error(
			`Trip page ${tripPageId} has no data_source_id parent; cannot resolve target databases.`,
		);
	}

	const cached = targetsCache.get(tripsDataSourceId);
	if (cached) return { tripsDataSourceId, targets: cached };

	const tripsDs = await notion.dataSources.retrieve({
		data_source_id: tripsDataSourceId,
	});
	const props = (tripsDs as { properties?: AnyProps }).properties ?? {};

	let itineraryDsId = process.env.NOTION_ITINERARY_DAYS_DS;
	let packingDsId = process.env.NOTION_PACKING_LISTS_DS;

	for (const [name, cfg] of Object.entries(props)) {
		if (cfg.type !== "relation") continue;
		const rel = cfg.relation as { data_source_id?: string } | undefined;
		if (!rel?.data_source_id) continue;
		const lower = name.toLowerCase();
		if (!itineraryDsId && lower.includes("itinerar")) {
			itineraryDsId = rel.data_source_id;
		} else if (
			!packingDsId &&
			(lower.includes("packing") || lower.includes("pack list"))
		) {
			packingDsId = rel.data_source_id;
		}
	}

	const targets: ResolvedTargets = {};
	if (itineraryDsId) {
		targets.itineraryDays = await retrieveSchema(itineraryDsId, tripsDataSourceId);
	}
	if (packingDsId) {
		targets.packingLists = await retrieveSchema(packingDsId, tripsDataSourceId);
	}

	targetsCache.set(tripsDataSourceId, targets);
	return { tripsDataSourceId, targets };
}

/** Test seam: drop cached schema discovery (used by integration tests). */
export function _resetSchemaCache(): void {
	targetsCache.clear();
}

// --- Notion value / block builders ----------------------------------------

type Json = Record<string, unknown>;

function rt(content: string, link?: string): Json {
	const text: Json = { content };
	if (link) text.link = { url: link };
	return { type: "text", text };
}

function para(text: string): Json {
	return { object: "block", type: "paragraph", paragraph: { rich_text: [rt(text)] } };
}

function heading(text: string): Json {
	return {
		object: "block",
		type: "heading_2",
		heading_2: { rich_text: [rt(text)] },
	};
}

function bullet(spans: Json[]): Json {
	return {
		object: "block",
		type: "bulleted_list_item",
		bulleted_list_item: { rich_text: spans },
	};
}

/** Only set properties that actually exist (by name) in the target schema. */
function setIf(
	props: Json,
	schema: TargetSchema,
	name: string | undefined,
	value: Json,
): void {
	if (name && (schema.byType[value.__type as string] ?? []).includes(name)) {
		const { __type, ...rest } = value;
		void __type;
		props[name] = rest;
	}
}

function firstOfType(schema: TargetSchema, type: string): string | undefined {
	return schema.byType[type]?.[0];
}

// --- Itinerary day write ---------------------------------------------------

function dayTitle(day: ItineraryDay): string {
	const route =
		day.startLocation === day.endLocation
			? day.startLocation
			: `${day.startLocation} → ${day.endLocation}`;
	return `Day ${day.dayNumber}: ${route}`;
}

function dayBlocks(day: ItineraryDay, restaurants: RestaurantPick[]): Json[] {
	const blocks: Json[] = [];
	const driveH = (day.driveTimeWithTrafficMinutes / 60).toFixed(1);
	blocks.push(
		para(
			`${day.date} · ${day.startLocation} → ${day.endLocation} · ~${driveH}h drive (with traffic) · ${day.weatherSummary}`,
		),
	);

	if (day.weatherAlerts.length > 0) {
		blocks.push(heading("⚠️ Weather Alerts"));
		for (const a of day.weatherAlerts) {
			blocks.push(bullet([rt(`${a.severity.toUpperCase()} — ${a.event}: ${a.description}`)]));
		}
	}

	blocks.push(heading("Stops"));
	for (const s of day.stops) {
		const pet = s.petFriendly ? " 🐾" : "";
		blocks.push(
			bullet([
				rt(`${s.name}${pet} — `),
				rt(`${s.category}`),
				rt(s.reason ? ` · ${s.reason}` : ""),
			]),
		);
	}

	if (restaurants.length > 0) {
		blocks.push(heading("Restaurants"));
		for (const r of restaurants) {
			const flags = r.dietaryFlags.length ? ` [${r.dietaryFlags.join(", ")}]` : "";
			const spans: Json[] = [
				rt(`${r.name}${flags} — ⭐ ${r.rating} (${r.reviewCount}) · ${r.whyWePickedIt}`),
			];
			if (r.mapsUrl) spans.push(rt("  ↗ map", r.mapsUrl));
			blocks.push(bullet(spans));
		}
	}

	blocks.push({
		object: "block",
		type: "paragraph",
		paragraph: { rich_text: [rt("🗺️ Open route in Google Maps", day.mapsUrl)] },
	});
	return blocks;
}

export async function createItineraryDay(
	tripId: string,
	day: ItineraryDay,
	restaurants: RestaurantPick[] = [],
): Promise<string> {
	const notion = getNotionClient();
	const { targets } = await resolveTargets(tripId);
	const schema = targets.itineraryDays;
	if (!schema) {
		throw new Error(
			"Could not resolve the Itinerary Days data source from the Trips relations. " +
				"Set NOTION_ITINERARY_DAYS_DS to override.",
		);
	}

	const props: Json = {
		[schema.titleProp]: { title: [rt(dayTitle(day))] },
	};
	if (schema.tripRelationProp) {
		props[schema.tripRelationProp] = { relation: [{ id: tripId }] };
	}
	setIf(props, schema, firstOfType(schema, "date"), {
		__type: "date",
		date: { start: day.date },
	});
	setIf(props, schema, firstOfType(schema, "number"), {
		__type: "number",
		number: day.dayNumber,
	});
	setIf(props, schema, firstOfType(schema, "url"), {
		__type: "url",
		url: day.mapsUrl,
	});

	const created = await notion.pages.create({
		parent: { type: "data_source_id", data_source_id: schema.dataSourceId },
		properties: props as never,
		children: dayBlocks(day, restaurants) as never,
	});
	return created.id;
}

// --- Packing list write ----------------------------------------------------

function packingTitle(list: PackingList): string {
	const who = list.forTravelerId || (list.category === "pet" ? "Pet" : "Traveler");
	return `Packing — ${who} (${list.category})`;
}

function packingBlocks(list: PackingList): Json[] {
	const blocks: Json[] = [];
	const byCat = new Map<string, typeof list.items>();
	for (const item of list.items) {
		const arr = byCat.get(item.category) ?? [];
		arr.push(item);
		byCat.set(item.category, arr);
	}
	for (const [cat, items] of byCat) {
		blocks.push(heading(cat.replace(/_/g, " ")));
		for (const it of items) {
			blocks.push({
				object: "block",
				type: "to_do",
				to_do: {
					checked: false,
					rich_text: [
						rt(`${it.name}${it.quantity > 1 ? ` ×${it.quantity}` : ""}`),
						rt(it.reason ? ` — ${it.reason}` : ""),
					],
				},
			});
		}
	}
	return blocks;
}

export async function createPackingList(
	tripId: string,
	list: PackingList,
): Promise<string> {
	const notion = getNotionClient();
	const { targets } = await resolveTargets(tripId);
	const schema = targets.packingLists;
	if (!schema) {
		throw new Error(
			"Could not resolve the Packing Lists data source from the Trips relations. " +
				"Set NOTION_PACKING_LISTS_DS to override.",
		);
	}

	const props: Json = {
		[schema.titleProp]: { title: [rt(packingTitle(list))] },
	};
	if (schema.tripRelationProp) {
		props[schema.tripRelationProp] = { relation: [{ id: tripId }] };
	}
	setIf(props, schema, firstOfType(schema, "select"), {
		__type: "select",
		select: { name: list.category },
	});
	setIf(props, schema, firstOfType(schema, "rich_text"), {
		__type: "rich_text",
		rich_text: [rt(list.forTravelerId || "")],
	});

	const created = await notion.pages.create({
		parent: { type: "data_source_id", data_source_id: schema.dataSourceId },
		properties: props as never,
		children: packingBlocks(list) as never,
	});
	return created.id;
}
