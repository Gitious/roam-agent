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
import type { ItineraryDay, PackingList, RestaurantPick, Stop, TripBrief } from "./types.js";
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
const NOTION_CHILDREN_CHUNK_SIZE = 100;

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

function propByPreferredNames(
	schema: TargetSchema,
	type: string,
	preferredNames: string[],
	envName?: string,
): string | undefined {
	const configured = envName ? process.env[envName] : undefined;
	if (configured) {
		if ((schema.byType[type] ?? []).includes(configured)) return configured;
		throw new Error(
			`${envName}=${configured} does not exist as a ${type} property on data source ${schema.dataSourceId}.`,
		);
	}

	const candidates = schema.byType[type] ?? [];
	for (const preferred of preferredNames) {
		const exact = candidates.find(
			(name) => name.toLowerCase() === preferred.toLowerCase(),
		);
		if (exact) return exact;
	}
	return candidates.length === 1 ? candidates[0] : undefined;
}

async function appendChildBlocks(parentId: string, blocks: Json[]): Promise<void> {
	const notion = getNotionClient();
	for (let i = 0; i < blocks.length; i += NOTION_CHILDREN_CHUNK_SIZE) {
		await notion.blocks.children.append({
			block_id: parentId,
			children: blocks.slice(i, i + NOTION_CHILDREN_CHUNK_SIZE) as never,
		});
	}
}

async function createPageWithChildren(args: {
	dataSourceId: string;
	properties: Json;
	children: Json[];
}): Promise<string> {
	const notion = getNotionClient();
	const firstChildren = args.children.slice(0, NOTION_CHILDREN_CHUNK_SIZE);
	const remaining = args.children.slice(NOTION_CHILDREN_CHUNK_SIZE);
	const created = await notion.pages.create({
		parent: { type: "data_source_id", data_source_id: args.dataSourceId },
		properties: args.properties as never,
		children: firstChildren as never,
	});
	if (remaining.length > 0) await appendChildBlocks(created.id, remaining);
	return created.id;
}

/** Caption marker that tags the machine-readable itinerary-day code block. */
const DAY_JSON_MARKER = "roam-agent:itinerary-day-json";

/** Notion caps a single rich_text segment at 2000 chars; chunk safely. */
function chunkRichText(text: string): Json[] {
	const out: Json[] = [];
	for (let i = 0; i < text.length; i += 1900) {
		out.push(rt(text.slice(i, i + 1900)));
	}
	return out.length ? out : [rt("")];
}

/**
 * A collapsed JSON code block embedding the full ItineraryDay so the
 * weather-alert reroute path can round-trip the structured day without
 * scraping the human-readable bullets.
 */
function dayJsonBlock(day: ItineraryDay): Json {
	return {
		object: "block",
		type: "code",
		code: {
			language: "json",
			caption: [rt(DAY_JSON_MARKER)],
			rich_text: chunkRichText(JSON.stringify(day)),
		},
	};
}

function blockPlainText(block: Json): string {
	const body = block[block.type as string] as
		| { rich_text?: Array<{ plain_text?: string; text?: { content?: string } }> }
		| undefined;
	const spans = body?.rich_text ?? [];
	return spans
		.map((s) => s.plain_text ?? s.text?.content ?? "")
		.join("");
}

function propRichText(prop: unknown): string {
	const p = prop as
		| { rich_text?: Array<{ plain_text?: string }>; title?: Array<{ plain_text?: string }> }
		| undefined;
	return [...(p?.rich_text ?? []), ...(p?.title ?? [])]
		.map((s) => s.plain_text ?? "")
		.join("")
		.trim();
}

function propSelect(prop: unknown): string {
	const p = prop as { select?: { name?: string } } | undefined;
	return p?.select?.name ?? "";
}

function propNumber(prop: unknown): number {
	const p = prop as { number?: number } | undefined;
	return typeof p?.number === "number" ? p.number : 0;
}

function propCheckbox(prop: unknown): boolean {
	const p = prop as { checkbox?: boolean } | undefined;
	return Boolean(p?.checkbox);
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
	blocks.push(dayJsonBlock(day));
	return blocks;
}

export async function createItineraryDay(
	tripId: string,
	day: ItineraryDay,
	restaurants: RestaurantPick[] = [],
): Promise<string> {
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
	setIf(props, schema, propByPreferredNames(schema, "date", ["Date"], "NOTION_ITINERARY_DATE_PROP"), {
		__type: "date",
		date: { start: day.date },
	});
	setIf(props, schema, propByPreferredNames(schema, "number", ["Day Number", "Day"], "NOTION_ITINERARY_DAY_NUMBER_PROP"), {
		__type: "number",
		number: day.dayNumber,
	});
	setIf(props, schema, propByPreferredNames(schema, "url", ["Maps URL", "Route URL"], "NOTION_ITINERARY_MAPS_URL_PROP"), {
		__type: "url",
		url: day.mapsUrl,
	});

	const existing = await findItineraryDayPage(tripId, day.dayNumber);
	if (existing) await archivePage(existing);

	return createPageWithChildren({
		dataSourceId: schema.dataSourceId,
		properties: props,
		children: dayBlocks(day, restaurants),
	});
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
	setIf(props, schema, propByPreferredNames(schema, "select", ["Category"], "NOTION_PACKING_CATEGORY_PROP"), {
		__type: "select",
		select: { name: list.category },
	});
	setIf(props, schema, propByPreferredNames(schema, "rich_text", ["For"], "NOTION_PACKING_FOR_PROP"), {
		__type: "rich_text",
		rich_text: [rt(list.forTravelerId || "")],
	});

	const existing = await findPackingListPage(tripId, packingTitle(list));
	if (existing) await archivePage(existing);

	return createPageWithChildren({
		dataSourceId: schema.dataSourceId,
		properties: props,
		children: packingBlocks(list),
	});
}

async function archivePage(pageId: string): Promise<void> {
	const notion = getNotionClient();
	await notion.pages.update({ page_id: pageId, archived: true });
}

async function findPackingListPage(
	tripId: string,
	title: string,
): Promise<string | null> {
	const notion = getNotionClient();
	const { targets } = await resolveTargets(tripId);
	const schema = targets.packingLists;
	if (!schema) return null;

	const filter = schema.tripRelationProp
		? { property: schema.tripRelationProp, relation: { contains: tripId } }
		: undefined;

	let cursor: string | undefined;
	do {
		const res = (await notion.dataSources.query({
			data_source_id: schema.dataSourceId,
			start_cursor: cursor,
			page_size: 100,
			...(filter ? { filter: filter as never } : {}),
		})) as {
			results: Array<{ id: string; properties?: AnyProps }>;
			has_more: boolean;
			next_cursor: string | null;
		};

		for (const page of res.results) {
			const titleEntry = Object.values(page.properties ?? {}).find(
				(p) => p.type === "title",
			) as { title?: Array<{ plain_text?: string }> } | undefined;
			const titleText = (titleEntry?.title ?? [])
				.map((t) => t.plain_text ?? "")
				.join("");
			if (titleText === title) return page.id;
		}
		cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
	} while (cursor);
	return null;
}

// --- Places Sync read ------------------------------------------------------

function placePageToStop(page: { id: string; properties?: Record<string, unknown> }): Stop | null {
	const props = page.properties ?? {};
	const name = propRichText(props.Name);
	if (!name) return null;
	const categoryRaw = propSelect(props.Category);
	const category = (
		["scenic", "meal", "hotel", "vet", "park", "fuel", "coffee", "activity"].includes(categoryRaw)
			? categoryRaw
			: "activity"
	) as Stop["category"];

	return {
		id: `places-sync:${page.id}`,
		name,
		category,
		lat: propNumber(props.Lat),
		lng: propNumber(props.Lng),
		arriveTime: "",
		durationMinutes: 60,
		reason: propRichText(props.Reason) || "Places Sync alternative",
		petFriendly: propCheckbox(props["Pet Friendly"]),
	};
}

/**
 * Read reroute alternatives from the worker-managed Places Sync data source.
 * Set NOTION_PLACES_SYNC_DS to the Places Sync data source ID after deploy.
 */
export async function listPlacesAlternatives(
	tripId: string,
	area: string,
): Promise<Stop[]> {
	const dataSourceId = process.env.NOTION_PLACES_SYNC_DS;
	if (!dataSourceId) return [];

	const notion = getNotionClient();
	const out: Stop[] = [];
	const areaLower = area.toLowerCase();
	let cursor: string | undefined;
	do {
		const res = (await notion.dataSources.query({
			data_source_id: dataSourceId,
			start_cursor: cursor,
			page_size: 100,
		})) as {
			results: Array<{ id: string; properties?: Record<string, unknown> }>;
			has_more: boolean;
			next_cursor: string | null;
		};

		for (const page of res.results) {
			const props = page.properties ?? {};
			if (propRichText(props["Trip ID"]) !== tripId) continue;
			const near = propRichText(props.Near).toLowerCase();
			const name = propRichText(props.Name).toLowerCase();
			if (
				areaLower &&
				!areaLower.includes(near) &&
				!near.includes(areaLower) &&
				!areaLower.includes(name) &&
				!name.includes(areaLower)
			) {
				continue;
			}
			const stop = placePageToStop(page);
			if (stop) out.push(stop);
		}
		cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
	} while (cursor);

	return out.slice(0, 10);
}

// --- Weather-alert reroute helpers ----------------------------------------

import type { RerouteEvent, WeatherAlert } from "./types.js";

type BlockList = { results: Array<Json & { id: string; type: string }> };

async function listAllChildren(blockId: string): Promise<Array<Json & { id: string; type: string }>> {
	const notion = getNotionClient();
	const all: Array<Json & { id: string; type: string }> = [];
	let cursor: string | undefined;
	do {
		const res = (await notion.blocks.children.list({
			block_id: blockId,
			start_cursor: cursor,
			page_size: 100,
		})) as unknown as BlockList & { has_more: boolean; next_cursor: string | null };
		all.push(...res.results);
		cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
	} while (cursor);
	return all;
}

/**
 * Find the Itinerary Day Notion page for a given trip + day number by
 * querying the Itinerary Days data source on its back-relation to the Trip.
 */
export async function findItineraryDayPage(
	tripId: string,
	dayNumber: number,
): Promise<string | null> {
	const notion = getNotionClient();
	const { targets } = await resolveTargets(tripId);
	const schema = targets.itineraryDays;
	if (!schema) return null;

	const filter = schema.tripRelationProp
		? { property: schema.tripRelationProp, relation: { contains: tripId } }
		: undefined;

	let cursor: string | undefined;
	do {
		const res = (await notion.dataSources.query({
			data_source_id: schema.dataSourceId,
			start_cursor: cursor,
			page_size: 100,
			...(filter ? { filter: filter as never } : {}),
		})) as { results: Array<{ id: string; properties?: AnyProps }>; has_more: boolean; next_cursor: string | null };

		for (const page of res.results) {
			const props = page.properties ?? {};
			const numName = propByPreferredNames(
				schema,
				"number",
				["Day Number", "Day"],
				"NOTION_ITINERARY_DAY_NUMBER_PROP",
			);
			const num = numName
				? (props[numName] as { number?: number } | undefined)?.number
				: undefined;
			if (num === dayNumber) return page.id;

			const titleEntry = Object.values(props).find((p) => p.type === "title") as
				| { title?: Array<{ plain_text?: string }> }
				| undefined;
			const titleText = (titleEntry?.title ?? [])
				.map((t) => t.plain_text ?? "")
				.join("");
			if (new RegExp(`\\bDay\\s+${dayNumber}\\b`).test(titleText)) return page.id;
		}
		cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
	} while (cursor);
	return null;
}

/** Read the structured ItineraryDay back out of a day page's embedded JSON block. */
export async function readDayFromPage(pageId: string): Promise<ItineraryDay | null> {
	const children = await listAllChildren(pageId);
	for (const block of children) {
		if (block.type !== "code") continue;
		const code = block.code as
			| { caption?: Array<{ plain_text?: string }>; rich_text?: Array<{ plain_text?: string }> }
			| undefined;
		const caption = (code?.caption ?? []).map((c) => c.plain_text ?? "").join("");
		if (!caption.includes(DAY_JSON_MARKER)) continue;
		const json = (code?.rich_text ?? []).map((r) => r.plain_text ?? "").join("");
		try {
			return JSON.parse(json) as ItineraryDay;
		} catch {
			return null;
		}
	}
	return null;
}

function strikeSpan(content: string): Json {
	return {
		type: "text",
		text: { content },
		annotations: { strikethrough: true },
	};
}

function normalizeStopName(name: string): string {
	return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isSameAlert(a: WeatherAlert, b: WeatherAlert): boolean {
	return (
		a.source === b.source &&
		a.event === b.event &&
		a.startsAt === b.startsAt &&
		a.affectedArea === b.affectedArea
	);
}

function stopMatches(candidate: Stop, target: Stop | undefined): boolean {
	if (!target) return false;
	if (candidate.id && target.id && candidate.id === target.id) return true;
	return normalizeStopName(candidate.name) === normalizeStopName(target.name);
}

/**
 * Apply a reroute to a day page: strike the old stop's bullet, append the
 * new stop, refresh the embedded JSON, and add a timestamped annotation.
 */
export async function applyRerouteToDayPage(
	pageId: string,
	reroute: RerouteEvent,
	alert: WeatherAlert,
): Promise<void> {
	const notion = getNotionClient();
	const children = await listAllChildren(pageId);
	const day = await readDayFromPage(pageId);
	if (day?.weatherAlerts?.some((existing) => isSameAlert(existing, alert))) {
		return;
	}
	const matchedOldStop = day?.stops.find((s) =>
		stopMatches(s, reroute.oldStop),
	);
	if (!matchedOldStop) {
		console.warn(
			`applyRerouteToDayPage: old stop not found on page ${pageId}; skipping mutation`,
		);
		return;
	}

	// 1. Strike through the old stop's bullet.
	const oldName = matchedOldStop.name;
	if (oldName) {
		const target = children.find(
			(b) =>
				b.type === "bulleted_list_item" &&
				normalizeStopName(blockPlainText(b)).startsWith(
					normalizeStopName(oldName),
				),
		);
		if (target) {
			await notion.blocks.update({
				block_id: target.id,
				bulleted_list_item: {
					rich_text: [strikeSpan(`${blockPlainText(target)}  (rerouted)`)],
				},
			} as never);
		}
	}

	// 2. Refresh the embedded ItineraryDay JSON with the swapped stop.
	if (day) {
		day.stops = day.stops.map((s: Stop) =>
			stopMatches(s, matchedOldStop) ? reroute.newStop : s,
		);
		day.weatherAlerts = [...(day.weatherAlerts ?? []), alert];
		const codeBlock = children.find((b) => {
			if (b.type !== "code") return false;
			const cap = ((b.code as { caption?: Array<{ plain_text?: string }> })?.caption ?? [])
				.map((c) => c.plain_text ?? "")
				.join("");
			return cap.includes(DAY_JSON_MARKER);
		});
		if (codeBlock) {
			await notion.blocks.update({
				block_id: codeBlock.id,
				code: {
					language: "json",
					caption: [rt(DAY_JSON_MARKER)],
					rich_text: chunkRichText(JSON.stringify(day)),
				},
			} as never);
		}
	}

	// 3. Append the new stop + a timestamped reroute annotation.
	const at = new Date(reroute.triggeredAt || Date.now());
	const hhmm = `${String(at.getHours()).padStart(2, "0")}:${String(
		at.getMinutes(),
	).padStart(2, "0")}`;
	await notion.blocks.children.append({
		block_id: pageId,
		children: [
			{
				object: "block",
				type: "bulleted_list_item",
				bulleted_list_item: {
					rich_text: [
						rt(
							`${reroute.newStop?.name ?? "New stop"} (rerouted) — ${
								reroute.newStop?.reason ?? reroute.reasoning ?? ""
							}`,
						),
					],
				},
			},
			{
				object: "block",
				type: "callout",
				callout: {
					icon: { type: "emoji", emoji: "🔀" },
					rich_text: [rt(`Rerouted at ${hhmm} — ${alert.event}`)],
				},
			},
		] as never,
	});
}
