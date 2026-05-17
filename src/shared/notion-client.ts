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
 * process. Env overrides: ROAM_ITINERARY_DAYS_DS, ROAM_PACKING_LISTS_DS (NOTION_ prefix is reserved by the platform).
 */

import { Client } from "@notionhq/client";
import type {
	Dietary,
	GeoPoint,
	ItineraryDay,
	PackingList,
	PetProfile,
	RestaurantPick,
	Traveler,
	TripBrief,
} from "./types.js";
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

/**
 * Derive destination names from a trip title when the Trips DB's
 * Destinations field is empty (it's an unfilled relation in seeded rows,
 * so `parseTripPage` yields none — leaving `planTrip` with no endpoint and
 * inventing a route). Titles encode the route, e.g.
 * "SF to Page to Bryce Canyon Road Trip" → ["Page", "Bryce Canyon"].
 *
 * The first segment is treated as the origin (already parsed from the
 * Origin field) and dropped. Returns [] when nothing parseable, so the
 * behavior degrades to exactly the pre-fix state.
 */
export function destinationsFromTitle(title: string): string[] {
	if (!title) return [];
	const cleaned = title
		.replace(
			/\s+(road\s*trip|roadtrip|trip|getaway|tour|loop|adventure|vacation|drive)\s*$/i,
			"",
		)
		.trim();
	const segments = cleaned
		.split(/\s*(?:→|->|–|—|\bto\b|\bvia\b)\s*/i)
		.map((s) => s.replace(/^[\s,–—-]+|[\s,–—-]+$/g, "").trim())
		.filter(Boolean);
	if (segments.length < 2) return []; // need at least origin + one destination
	const dests = segments.slice(1);
	// De-dupe while preserving order; cap to a sane number.
	const seen = new Set<string>();
	const out: string[] = [];
	for (const d of dests) {
		const key = d.toLowerCase();
		if (!seen.has(key)) {
			seen.add(key);
			out.push(d);
		}
	}
	return out.slice(0, 8);
}

/**
 * Fill `brief.destinations` from the title when empty. Mutates and returns
 * the same brief. No-op when destinations are already present.
 */
export function enrichBriefDestinations(brief: TripBrief): TripBrief {
	if (brief.destinations && brief.destinations.length > 0) return brief;
	const names = destinationsFromTitle(brief.title);
	if (names.length > 0) {
		const points: GeoPoint[] = names.map((name) => ({ name, lat: 0, lng: 0 }));
		brief.destinations = points;
		console.log(
			`enrichBriefDestinations: derived ${points.length} destination(s) from title "${brief.title}": ${names.join(" → ")}`,
		);
	}
	return brief;
}

const WEIGHT_FRAGMENT = /^\s*\d+(?:\.\d+)?\s*(lbs?|kg|pounds?)\s*$/i;
const AGE_FRAGMENT =
	/^\s*\d+(?:\.\d+)?\s*(yo|y\/o|yrs?|years?|months?|mos?)\s*(old)?\s*$/i;

/**
 * Repair pets that a comma-splitting parser fragmented, e.g. the Trips
 * "Pets" text `Buddy - Golden Retriever, 40lb, 4yo` becoming three "pets"
 * (`Buddy - Golden Retriever`, `40lb`, `4yo`). Drops attribute-only
 * fragments and folds weight/age back into the real pet. Conservative:
 * if no real-named pet survives, the original list is kept unchanged.
 */
const CAT_HINT = /\b(cat|kitten|feline|siamese|persian|tabby|snowshoe|maine\s*coon|sphynx|bengal|ragdoll)\b/i;
const DOG_HINT = /\b(dog|puppy|pup|canine|retriever|terrier|poodle|shepherd|spaniel|bulldog|husky|labrador|chihuahua|dachshund|beagle|corgi|collie|pug|boxer)\b/i;
const SPECIES_NOUN = /\b(cats?|kittens?|felines?|dogs?|puppies|puppys?|pups?|canines?)\b/gi;

/**
 * Pod A's parseTripPage hard-defaults every text pet to
 * `species:"dog", weightLb:40` and never reads species/breed. Recover the
 * real values from the name string the user typed, e.g.
 * "Yuzu - Snowshoe Cat" → name "Yuzu", species "cat", breed "Snowshoe".
 * Mutates the pet in place; only overrides placeholder/empty fields.
 */
function refinePetDetails(p: PetProfile): void {
	const raw = (p.name ?? "").trim();
	if (!raw) return;

	const m = raw.match(/^(.*?)\s*[-–—:]\s*(.+)$/);
	const namePart = (m ? m[1] : raw).trim();
	const descriptor = (m ? m[2] : "").trim();
	const hintText = `${descriptor} ${raw}`;

	if (CAT_HINT.test(hintText)) p.species = "cat";
	else if (DOG_HINT.test(hintText)) p.species = "dog";

	if (descriptor && !p.breed) {
		const breed = descriptor
			.replace(SPECIES_NOUN, "")
			.replace(/\s{2,}/g, " ")
			.trim();
		if (breed) p.breed = breed;
	}
	if (namePart && m) p.name = namePart;
}

export function normalizeBriefPets(brief: TripBrief): TripBrief {
	let pets = brief.pets ?? [];

	// Phase 1: collapse comma-fragmented pets ("Yuzu - Snowshoe Cat", "10lbs",
	// "1yo" → one pet). User-typed weight/age override the parser placeholder.
	if (pets.length >= 2) {
		const real: PetProfile[] = [];
		const fragments: string[] = [];
		for (const p of pets) {
			const n = (p.name ?? "").trim();
			if (WEIGHT_FRAGMENT.test(n) || AGE_FRAGMENT.test(n) || /^\d+$/.test(n)) {
				fragments.push(n);
			} else {
				real.push(p);
			}
		}
		if (real.length > 0 && fragments.length > 0) {
			const first = real[0];
			for (const f of fragments) {
				if (WEIGHT_FRAGMENT.test(f)) {
					const w = parseFloat(f);
					if (Number.isFinite(w)) first.weightLb = w;
				} else if (AGE_FRAGMENT.test(f)) {
					const a = parseFloat(f);
					if (Number.isFinite(a)) first.ageYears = a;
				}
			}
			console.log(
				`normalizeBriefPets: collapsed ${pets.length} parsed pet(s) → ${real.length} (dropped fragments: ${fragments.join(", ")})`,
			);
			brief.pets = real;
			pets = real;
		}
	}

	// Phase 2: recover species/breed/clean-name for every surviving pet.
	for (const p of pets) refinePetDetails(p);
	return brief;
}

/** Inclusive trip length in days from start/end date; 0 if unparseable. */
function tripDays(brief: TripBrief): number {
	const s = Date.parse(brief.startDate);
	const e = Date.parse(brief.endDate);
	if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
	return Math.floor((e - s) / 86_400_000) + 1;
}

/**
 * Inject an explicit destination-first routing policy into the brief so
 * planTrip stops padding the itinerary with a full day at every
 * intermediate town. The traveler's real goal is to REACH the final
 * destination; in-between places should be brief en-route stops unless an
 * overnight is genuinely warranted. (The durable fix belongs in Pod A's
 * planTrip system prompt — this brief-level nudge is the Pod B-scoped
 * interim, mirroring enrichBriefDestinations / normalizeBriefPets.)
 */
export function withRoutingPolicy(brief: TripBrief): TripBrief {
	const dests = (brief.destinations ?? [])
		.map((d) => d.name)
		.filter(Boolean) as string[];
	if (dests.length === 0) return brief;

	const finalDest = dests[dests.length - 1];
	const days = tripDays(brief);
	const policy =
		`ROUTING POLICY (follow strictly): The traveler's real destination(s) are: ${dests.join(" → ")}. ` +
		`The primary goal is to GET TO ${finalDest} efficiently — not to tour intermediate towns. ` +
		`Treat any location NOT in that destination list as a brief en-route stop only ` +
		`(scenic viewpoint, meal, coffee, leg-stretch / pet break) — never an overnight day-anchor. ` +
		`Do NOT pad the itinerary by giving a full day to each intermediate place. ` +
		`Schedule an overnight between destinations ONLY if one day's drive would exceed ~8 hours, ` +
		`or if an intermediate place is genuinely exceptional and worth a deliberate stay (state why). ` +
		`Otherwise reach ${finalDest} as directly as the drive allows, then spend the remaining ` +
		`${days > 0 ? `${days} ` : ""}day(s) on activities and sightseeing at or around ${finalDest}.`;

	const existing = brief.notes?.trim();
	brief.notes = existing ? `${existing}\n\n${policy}` : policy;
	console.log(
		`withRoutingPolicy: injected destination-first policy (final="${finalDest}", days=${days})`,
	);
	return brief;
}

export async function getTripById(pageId: string): Promise<TripBrief> {
	const notion = getNotionClient();
	const page = await notion.pages.retrieve({ page_id: pageId });
	return withRoutingPolicy(
		normalizeBriefTravelers(
			normalizeBriefPets(enrichBriefDestinations(parseTripPage(page))),
		),
	);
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
	petProfiles?: TargetSchema;
	people?: TargetSchema;
}

// Short TTL so newly-added Trips relations (e.g. a freshly-created Pet
// Profiles / People relation) are picked up on the next click instead of
// being masked by a warm worker's stale schema. Warm within a single run
// (clicks are minutes apart), re-discovered across runs.
const SCHEMA_TTL_MS = 60_000;
const targetsCache = new Map<
	string,
	{ targets: ResolvedTargets; at: number }
>();

type AnyProps = Record<string, { type: string; name?: string; [k: string]: unknown }>;

type RelCfg = { data_source_id?: string; database_id?: string };

/** databases.retrieve → first data source id; cached. Lets us resolve a
 * relation that only carries `database_id` (Notion's 2025-09 data-source
 * split can omit `data_source_id` on newer/UI/AI-created relations). */
const dbToDsCache = new Map<string, string | undefined>();
async function dbToDataSourceId(
	databaseId: string | undefined,
): Promise<string | undefined> {
	if (!databaseId) return undefined;
	if (dbToDsCache.has(databaseId)) return dbToDsCache.get(databaseId);
	let dsId: string | undefined;
	try {
		const db = (await getNotionClient().databases.retrieve({
			database_id: databaseId,
		})) as { data_sources?: Array<{ id: string }> };
		dsId = db.data_sources?.[0]?.id;
	} catch (err) {
		console.warn(
			`dbToDataSourceId: could not resolve database ${databaseId}: ${
				err instanceof Error ? err.message : String(err)
			}`,
		);
	}
	dbToDsCache.set(databaseId, dsId);
	return dsId;
}

/** Target data source id for a relation: prefer data_source_id, else
 * resolve from database_id. */
async function relTargetDsId(rel: RelCfg | undefined): Promise<string | undefined> {
	if (!rel) return undefined;
	return rel.data_source_id ?? (await dbToDataSourceId(rel.database_id));
}

function indexSchemaProps(
	dataSourceId: string,
	properties: AnyProps,
	tripsDataSourceId: string,
	tripsDatabaseId: string,
): TargetSchema {
	let titleProp = "Name";
	let tripRelationProp: string | undefined;
	const byType: Record<string, string[]> = {};

	for (const [name, cfg] of Object.entries(properties)) {
		(byType[cfg.type] ??= []).push(name);
		if (cfg.type === "title") titleProp = name;
		if (cfg.type === "relation") {
			const rel = cfg.relation as RelCfg | undefined;
			if (
				(rel?.data_source_id && rel.data_source_id === tripsDataSourceId) ||
				(rel?.database_id && rel.database_id === tripsDatabaseId)
			) {
				tripRelationProp = name;
			}
		}
	}
	return { dataSourceId, titleProp, tripRelationProp, byType };
}

async function retrieveSchema(
	dataSourceId: string,
	tripsDataSourceId: string,
	tripsDatabaseId: string,
): Promise<TargetSchema> {
	const notion = getNotionClient();
	const ds = await notion.dataSources.retrieve({ data_source_id: dataSourceId });
	const properties = (ds as { properties?: AnyProps }).properties ?? {};
	return indexSchemaProps(
		dataSourceId,
		properties,
		tripsDataSourceId,
		tripsDatabaseId,
	);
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
	})) as {
		parent?: { type?: string; data_source_id?: string; database_id?: string };
		properties?: Record<string, { type?: string }>;
	};

	const tripsDataSourceId =
		page.parent?.type === "data_source_id" && page.parent.data_source_id
			? page.parent.data_source_id
			: "";
	const tripsDatabaseId = page.parent?.database_id ?? "";

	if (!tripsDataSourceId) {
		throw new Error(
			`Trip page ${tripPageId} has no data_source_id parent; cannot resolve target databases.`,
		);
	}

	const cached = targetsCache.get(tripsDataSourceId);
	if (cached && Date.now() - cached.at < SCHEMA_TTL_MS) {
		return { tripsDataSourceId, targets: cached.targets };
	}

	// A Notion database can have multiple data sources, and a relation can
	// be present on the database/pages while a single data source's schema
	// response omits it (observed: "People" relation on Trip pages + UI but
	// absent from dataSources.retrieve of the page's data source, while
	// Pet Profiles is present). So union the property schema across EVERY
	// data source of the Trips database, preferring relation-typed configs.
	const dsIds: string[] = [tripsDataSourceId];
	if (tripsDatabaseId) {
		try {
			const db = (await notion.databases.retrieve({
				database_id: tripsDatabaseId,
			})) as { data_sources?: Array<{ id?: string }> };
			for (const d of db.data_sources ?? []) {
				if (d?.id && !dsIds.includes(d.id)) dsIds.push(d.id);
			}
		} catch (err) {
			console.warn(
				`resolveTargets: databases.retrieve failed: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}
	}
	const props: AnyProps = {};
	const scannedDs: string[] = [];
	for (const dsId of dsIds) {
		try {
			const ds = (await notion.dataSources.retrieve({
				data_source_id: dsId,
			})) as { properties?: AnyProps };
			scannedDs.push(dsId);
			for (const [n, c] of Object.entries(ds.properties ?? {})) {
				if (!props[n] || (c.type === "relation" && props[n].type !== "relation")) {
					props[n] = c;
				}
			}
		} catch (err) {
			console.warn(
				`resolveTargets: dataSources.retrieve(${dsId}) failed: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}
	}
	// Last-resort: relation property NAMES from the trip page object itself
	// (page properties include relations even when a data source schema
	// omits them). We can't learn the target ds from a page value, so these
	// only help diagnostics + env-override resolution.
	const pageRelNames: string[] = [];
	for (const [n, c] of Object.entries(page.properties ?? {})) {
		if (c?.type === "relation") {
			pageRelNames.push(n);
			if (!props[n]) props[n] = { type: "relation" } as AnyProps[string];
		}
	}

	// Classify Trips relation properties into buckets by name. Store the
	// relation cfg; resolve its data source id afterwards (so a relation
	// that only carries database_id still resolves).
	const bucketRel: Record<string, RelCfg | undefined> = {};
	const seen: string[] = [];
	for (const [name, cfg] of Object.entries(props)) {
		if (cfg.type !== "relation") continue;
		const rel = cfg.relation as RelCfg | undefined;
		const lower = name.toLowerCase();
		seen.push(
			`${name}[ds=${rel?.data_source_id ? "y" : "n"},db=${rel?.database_id ? "y" : "n"}]`,
		);
		if (!bucketRel.itinerary && lower.includes("itinerar")) {
			bucketRel.itinerary = rel;
		} else if (
			!bucketRel.packing &&
			(lower.includes("packing") || lower.includes("pack list"))
		) {
			bucketRel.packing = rel;
		} else if (!bucketRel.pet && lower.includes("pet")) {
			bucketRel.pet = rel;
		} else if (
			!bucketRel.people &&
			(lower.includes("people") ||
				lower.includes("person") ||
				lower.includes("traveler") ||
				lower.includes("guest") ||
				lower.includes("companion") ||
				lower.includes("member") ||
				lower.includes("attendee"))
		) {
			bucketRel.people = rel;
		}
	}
	console.log(
		`resolveTargets: trips ds=${tripsDataSourceId} db=${tripsDatabaseId}; scanned ds=[${scannedDs.join(
			",",
		)}]; page rel props=[${pageRelNames.join(",")}]; relation props seen: ${
			seen.join(", ") || "(none)"
		}; matched: itinerary=${!!bucketRel.itinerary} packing=${!!bucketRel.packing} pet=${!!bucketRel.pet} people=${!!bucketRel.people}`,
	);

	const itineraryDsId =
		process.env.ROAM_ITINERARY_DAYS_DS ??
		(await relTargetDsId(bucketRel.itinerary));
	const packingDsId =
		process.env.ROAM_PACKING_LISTS_DS ??
		(await relTargetDsId(bucketRel.packing));
	const petProfilesDsId =
		process.env.ROAM_PET_PROFILES_DS ??
		(await relTargetDsId(bucketRel.pet));
	const peopleDsId =
		process.env.ROAM_PEOPLE_DS ?? (await relTargetDsId(bucketRel.people));

	// Resilient: a missing/unshared target DB must only disable THAT target,
	// never crash the whole Plan Trip (itinerary/packing). Each schema
	// retrieve is isolated.
	const targets: ResolvedTargets = {};
	const safeSchema = async (
		dsId: string | undefined,
		label: string,
	): Promise<TargetSchema | undefined> => {
		if (!dsId) return undefined;
		try {
			return await retrieveSchema(dsId, tripsDataSourceId, tripsDatabaseId);
		} catch (err) {
			console.warn(
				`resolveTargets: ${label} schema retrieve failed for ds=${dsId} (target disabled; is it shared with the connection?): ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
			return undefined;
		}
	};
	const [iSchema, pSchema, petSchema, peoSchema] = await Promise.all([
		safeSchema(itineraryDsId, "itineraryDays"),
		safeSchema(packingDsId, "packingLists"),
		safeSchema(petProfilesDsId, "petProfiles"),
		safeSchema(peopleDsId, "people"),
	]);
	if (iSchema) targets.itineraryDays = iSchema;
	if (pSchema) targets.packingLists = pSchema;
	if (petSchema) targets.petProfiles = petSchema;
	if (peoSchema) targets.people = peoSchema;

	targetsCache.set(tripsDataSourceId, { targets, at: Date.now() });
	return { tripsDataSourceId, targets };
}

/** Test seam: drop cached schema discovery (used by integration tests). */
export function _resetSchemaCache(): void {
	targetsCache.clear();
}

// --- Notion value / block builders ----------------------------------------

type Json = Record<string, unknown>;

// Notion API caps page creation + block append at 100 children per request.
const NOTION_CHILDREN_CHUNK_SIZE = 100;

async function appendChildBlocks(
	parentId: string,
	blocks: Json[],
): Promise<void> {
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
	const first = args.children.slice(0, NOTION_CHILDREN_CHUNK_SIZE);
	const rest = args.children.slice(NOTION_CHILDREN_CHUNK_SIZE);
	const created = await notion.pages.create({
		parent: { type: "data_source_id", data_source_id: args.dataSourceId },
		properties: args.properties as never,
		children: first as never,
	});
	if (rest.length > 0) await appendChildBlocks(created.id, rest);
	return created.id;
}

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

/** Find a property of `type` whose name contains any candidate (case-insensitive). */
function pick(
	schema: TargetSchema,
	type: string,
	candidates: string[],
): string | undefined {
	const names = schema.byType[type] ?? [];
	for (const cand of candidates) {
		const c = cand.toLowerCase();
		for (const name of names) {
			if (name.toLowerCase().includes(c)) return name;
		}
	}
	return undefined;
}

function setText(
	props: Json,
	schema: TargetSchema,
	candidates: string[],
	text: string,
): void {
	const name = pick(schema, "rich_text", candidates);
	if (name && text) props[name] = { rich_text: [rt(text)] };
}

function setNumber(
	props: Json,
	schema: TargetSchema,
	candidates: string[],
	value: number,
): void {
	const name = pick(schema, "number", candidates);
	if (name) props[name] = { number: value };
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
 * The full ItineraryDay as JSON, wrapped in a **collapsed toggle** so it
 * stays out of sight for human readers but is still machine-readable for
 * the weather-alert reroute round-trip. (Notion toggles render collapsed
 * by default.)
 */
function dayJsonBlock(day: ItineraryDay): Json {
	return {
		object: "block",
		type: "toggle",
		toggle: {
			rich_text: [rt("⚙︎ Auto-reroute data — do not edit")],
			children: [
				{
					object: "block",
					type: "code",
					code: {
						language: "json",
						caption: [rt(DAY_JSON_MARKER)],
						rich_text: chunkRichText(JSON.stringify(day)),
					},
				},
			],
		},
	};
}

/**
 * Find the structured-day code block whether it sits at the page top level
 * (legacy pages) or nested inside the collapsed toggle (current). Returns
 * the block id and its concatenated text, or null.
 */
async function findDayCodeBlock(
	pageId: string,
): Promise<{ id: string; text: string } | null> {
	const isMarked = (b: Json): boolean => {
		if ((b as { type?: string }).type !== "code") return false;
		const cap = (
			((b as { code?: { caption?: Array<{ plain_text?: string }> } }).code
				?.caption ?? []) as Array<{ plain_text?: string }>
		)
			.map((c) => c.plain_text ?? "")
			.join("");
		return cap.includes(DAY_JSON_MARKER);
	};
	const extract = (b: Json): { id: string; text: string } => ({
		id: (b as { id: string }).id,
		text: (
			((b as { code?: { rich_text?: Array<{ plain_text?: string }> } }).code
				?.rich_text ?? []) as Array<{ plain_text?: string }>
		)
			.map((r) => r.plain_text ?? "")
			.join(""),
	});

	const top = await listAllChildren(pageId);
	for (const b of top) if (isMarked(b)) return extract(b);
	for (const b of top) {
		if ((b as { type?: string }).type === "toggle") {
			const kids = await listAllChildren((b as { id: string }).id);
			for (const k of kids) if (isMarked(k)) return extract(k);
		}
	}
	return null;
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

// --- Itinerary day write ---------------------------------------------------

function dayTitle(day: ItineraryDay): string {
	const route =
		day.startLocation === day.endLocation
			? day.startLocation
			: `${day.startLocation} → ${day.endLocation}`;
	return `Day ${day.dayNumber}: ${route}`;
}

/**
 * True only for a syntactically valid http(s) URL. Used to gate the external
 * image / booking link so a hallucinated or empty photoUrl can never make
 * Notion reject the whole itinerary-day page create.
 */
export function isRenderableUrl(u: string | undefined): boolean {
	if (!u) return false;
	try {
		const p = new URL(u);
		return p.protocol === "https:" || p.protocol === "http:";
	} catch {
		return false;
	}
}

/**
 * Magazine-style card for one restaurant pick: optional hero image, a
 * name/rating heading, the pick rationale, an optional Reddit pull-quote, a
 * bulleted signature menu, and an address · hours · book · map info line.
 * Every rich field is optional — a pick with only the legacy fields still
 * renders cleanly (heading + rationale + map), so this is backward safe.
 */
export function restaurantCardBlocks(r: RestaurantPick): Json[] {
	const blocks: Json[] = [];

	if (isRenderableUrl(r.photoUrl)) {
		blocks.push({
			object: "block",
			type: "image",
			image: { type: "external", external: { url: r.photoUrl } },
		});
	}

	const flags = r.dietaryFlags.length
		? `  ·  ${r.dietaryFlags.join(", ")}`
		: "";
	blocks.push({
		object: "block",
		type: "heading_3",
		heading_3: {
			rich_text: [
				rt(`${r.name}  —  ⭐ ${r.rating} (${r.reviewCount})${flags}`),
			],
		},
	});

	if (r.whyWePickedIt) blocks.push(para(r.whyWePickedIt));
	if (r.redditQuote) {
		blocks.push({
			object: "block",
			type: "quote",
			quote: { rich_text: [rt(r.redditQuote)] },
		});
	}

	for (const item of r.menuItems ?? []) {
		if (item) blocks.push(bullet([rt(item)]));
	}

	const info: Json[] = [];
	const sep = () => {
		if (info.length) info.push(rt("   ·   "));
	};
	if (r.address) info.push(rt(`📍 ${r.address}`));
	if (r.hours) {
		sep();
		info.push(rt(`🕒 ${r.hours}`));
	}
	if (isRenderableUrl(r.bookingUrl)) {
		sep();
		info.push(rt("Book a table ↗", r.bookingUrl));
	}
	if (r.mapsUrl) {
		sep();
		info.push(rt("Map ↗", r.mapsUrl));
	}
	if (info.length) {
		blocks.push({
			object: "block",
			type: "paragraph",
			paragraph: { rich_text: info },
		});
	}

	return blocks;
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

	// Route link follows the itinerary; restaurants are tucked into ONE
	// collapsed toggle so the day plan (stops / what to do) stays prominent
	// instead of being buried under magazine cards.
	blocks.push({
		object: "block",
		type: "paragraph",
		paragraph: { rich_text: [rt("🗺️ Open route in Google Maps", day.mapsUrl)] },
	});
	const restToggle = restaurantToggleBlock(restaurants, day);
	if (restToggle) blocks.push(restToggle);
	blocks.push(dayJsonBlock(day));
	return blocks;
}

/**
 * All restaurant cards inside ONE collapsed toggle so the itinerary stays
 * the prominent content. Best-effort: a bad card never breaks the page
 * (restaurantCardBlocks already guards). Null when no restaurants.
 */
function restaurantToggleBlock(
	restaurants: RestaurantPick[],
	day: ItineraryDay,
): Json | null {
	if (!restaurants || restaurants.length === 0) return null;
	const near = day.endLocation || day.startLocation || "the route";
	const children: Json[] = [];
	for (const r of restaurants) children.push(...restaurantCardBlocks(r));
	if (children.length === 0) return null;
	return {
		object: "block",
		type: "toggle",
		toggle: {
			rich_text: [
				rt(
					`🍽️ Restaurants near ${near} (${restaurants.length}) — tap to expand`,
				),
			],
			children,
		},
	};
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
				"Set ROAM_ITINERARY_DAYS_DS to override.",
		);
	}

	const props: Json = {
		[schema.titleProp]: { title: [rt(dayTitle(day))] },
	};
	if (schema.tripRelationProp) {
		props[schema.tripRelationProp] = { relation: [{ id: tripId }] };
	}
	setIf(props, schema, pick(schema, "date", ["date"]) ?? firstOfType(schema, "date"), {
		__type: "date",
		date: { start: day.date },
	});
	// Deterministic number columns: Day Number vs Drive Time.
	const dayNumProp =
		pick(schema, "number", ["day number", "day #", "day no", "day"]) ??
		firstOfType(schema, "number");
	setIf(props, schema, dayNumProp, { __type: "number", number: day.dayNumber });
	setNumber(props, schema, ["drive"], day.driveTimeWithTrafficMinutes);
	setIf(props, schema, pick(schema, "url", ["maps", "url"]) ?? firstOfType(schema, "url"), {
		__type: "url",
		url: day.mapsUrl,
	});
	setText(props, schema, ["start location", "start loc", "from"], day.startLocation);
	setText(props, schema, ["end location", "end loc", "destination"], day.endLocation);
	setText(props, schema, ["weather"], day.weatherSummary);
	if (day.notes) setText(props, schema, ["notes"], day.notes);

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
	const notion = getNotionClient();
	const { targets } = await resolveTargets(tripId);
	const schema = targets.packingLists;
	if (!schema) {
		throw new Error(
			"Could not resolve the Packing Lists data source from the Trips relations. " +
				"Set ROAM_PACKING_LISTS_DS to override.",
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

	return createPageWithChildren({
		dataSourceId: schema.dataSourceId,
		properties: props,
		children: packingBlocks(list),
	});
}

// --- Pet Profiles ----------------------------------------------------------

function petSummary(pet: PetProfile): string {
	const bits = [
		pet.breed,
		pet.weightLb ? `${pet.weightLb} lb` : "",
		pet.ageYears != null ? `${pet.ageYears} yr` : "",
		pet.diet ? `diet: ${pet.diet}` : "",
	].filter(Boolean);
	return `${pet.species}${bits.length ? ` — ${bits.join(", ")}` : ""}`;
}

/**
 * Create one Pet Profile page for a trip's pet, linked back to the Trip.
 * Schema-adaptive (maps by property name/type like the other writers).
 * Requires a Trips → Pet Profiles relation; if absent, callers skip.
 */
export async function createPetProfile(
	tripId: string,
	pet: PetProfile,
): Promise<string> {
	const { targets } = await resolveTargets(tripId);
	const schema = targets.petProfiles;
	if (!schema) {
		throw new Error(
			"Could not resolve the Pet Profiles data source. Add a Trips → Pet " +
				"Profiles relation (or set ROAM_PET_PROFILES_DS).",
		);
	}

	const props: Json = {
		[schema.titleProp]: { title: [rt(pet.name || "Pet")] },
	};
	if (schema.tripRelationProp) {
		props[schema.tripRelationProp] = { relation: [{ id: tripId }] };
	}
	// Species: prefer a select, else rich_text.
	const speciesSelect = pick(schema, "select", ["species", "type", "kind"]);
	if (speciesSelect) {
		setIf(props, schema, speciesSelect, {
			__type: "select",
			select: { name: pet.species },
		});
	} else {
		setText(props, schema, ["species", "type", "kind"], pet.species);
	}
	setText(props, schema, ["breed"], pet.breed ?? "");
	setText(props, schema, ["diet", "food"], pet.diet ?? "");
	if (pet.vetContact) setText(props, schema, ["vet"], pet.vetContact);
	if (pet.medications?.length) {
		setText(props, schema, ["medication", "meds"], pet.medications.join(", "));
	}
	if (typeof pet.weightLb === "number" && pet.weightLb > 0) {
		setNumber(props, schema, ["weight", "lb"], pet.weightLb);
	}
	if (typeof pet.ageYears === "number") {
		setNumber(props, schema, ["age", "year"], pet.ageYears);
	}

	return createPageWithChildren({
		dataSourceId: schema.dataSourceId,
		properties: props,
		children: [
			{
				object: "block",
				type: "paragraph",
				paragraph: { rich_text: [rt(petSummary(pet))] },
			},
		],
	});
}

/**
 * Create Pet Profile pages for all of a trip's pets (parallel, bounded).
 * Gracefully no-ops (logs) when there are no pets or no Pet Profiles
 * relation is configured, so the demo never breaks on this.
 */
export async function writePetProfiles(
	tripId: string,
	pets: PetProfile[],
): Promise<string[]> {
	if (!pets || pets.length === 0) return [];
	const { targets } = await resolveTargets(tripId);
	if (!targets.petProfiles) {
		console.warn(
			`writePetProfiles: no Pet Profiles relation on Trips — skipping ${pets.length} pet(s) for trip ${tripId}. ` +
				"Add a Trips → Pet Profiles relation column (or ROAM_PET_PROFILES_DS) to enable.",
		);
		return [];
	}
	const ids = await mapLimit(pets, 4, (pet) => createPetProfile(tripId, pet));
	console.log(
		`writePetProfiles: created ${ids.length} pet profile page(s) for trip ${tripId}`,
	);
	return ids;
}

// --- People ----------------------------------------------------------------

const DIETARY_VALUES: readonly Dietary[] = [
	"vegetarian",
	"vegan",
	"gluten_free",
	"halal",
	"kosher",
	"dairy_free",
];

/**
 * The Trips "Travelers" text is parsed by Pod A into travelers whose name
 * can still carry a parenthetical diet, e.g. "Varun (vegetarian)". Recover
 * a clean name + dietary list. Mutates in place.
 */
/** Traveler plus per-person interests (Pod A's Traveler type has none yet —
 * adding it there is the durable fix, flagged to Varun; carried here at
 * runtime so we can populate the People DB's Interests now). */
type RichTraveler = Traveler & { interests?: string[] };

function refineTravelerDetails(t: Traveler): void {
	const raw = (t.name ?? "").trim();
	if (!raw) return;
	const paren = raw.match(/^(.*?)\s*[([{]\s*(.+?)\s*[)\]}]\s*$/);
	if (!paren) return;

	t.name = paren[1].trim() || raw;
	// Diet tokens are normalized (gluten free → gluten_free); interest
	// tokens keep their human spelling.
	const parts = paren[2].split(/[,;/&]+/).map((s) => s.trim()).filter(Boolean);
	const diet: Dietary[] = [];
	const interests: string[] = [];
	for (const p of parts) {
		const norm = p.toLowerCase().replace(/[\s-]+/g, "_");
		if ((DIETARY_VALUES as readonly string[]).includes(norm)) {
			diet.push(norm as Dietary);
		} else {
			interests.push(p);
		}
	}
	if (diet.length && (!t.dietary || t.dietary.length === 0)) {
		t.dietary = diet;
	}
	const rt = t as RichTraveler;
	if (interests.length && (!rt.interests || rt.interests.length === 0)) {
		rt.interests = interests;
	}
}

export function normalizeBriefTravelers(brief: TripBrief): TripBrief {
	for (const t of brief.travelers ?? []) refineTravelerDetails(t);
	return brief;
}

function personSummary(t: Traveler): string {
	const ints = (t as RichTraveler).interests ?? [];
	const bits = [
		t.age != null ? `age ${t.age}` : "",
		t.dietary?.length ? `dietary: ${t.dietary.join(", ")}` : "",
		t.mobility ? `mobility: ${t.mobility}` : "",
		ints.length ? `interests: ${ints.join(", ")}` : "",
	].filter(Boolean);
	return bits.length ? bits.join(" · ") : "Traveler";
}

/**
 * Create one People page for a traveler, linked back to the Trip.
 * Schema-adaptive; safe no-op handled by writePeople when no relation.
 */
export async function createPerson(
	tripId: string,
	t: Traveler,
): Promise<string> {
	const { targets } = await resolveTargets(tripId);
	const schema = targets.people;
	if (!schema) {
		throw new Error(
			"Could not resolve the People data source. Add a Trips → People " +
				"relation (or set ROAM_PEOPLE_DS).",
		);
	}

	const props: Json = {
		[schema.titleProp]: { title: [rt(t.name || "Traveler")] },
	};
	if (schema.tripRelationProp) {
		props[schema.tripRelationProp] = { relation: [{ id: tripId }] };
	}
	if (typeof t.age === "number") {
		setNumber(props, schema, ["age", "year"], t.age);
	}
	if (t.dietary?.length) {
		const msName = pick(schema, "multi_select", ["dietary", "diet"]);
		if (msName) {
			props[msName] = {
				multi_select: t.dietary.map((d) => ({ name: d })),
			};
		} else {
			setText(props, schema, ["dietary", "diet"], t.dietary.join(", "));
		}
	}
	if (t.mobility) {
		const mob = pick(schema, "select", ["mobility", "fitness"]);
		if (mob) {
			setIf(props, schema, mob, {
				__type: "select",
				select: { name: t.mobility },
			});
		} else {
			setText(props, schema, ["mobility", "fitness"], t.mobility);
		}
	}
	const interests = (t as RichTraveler).interests ?? [];
	if (interests.length) {
		const ms = pick(schema, "multi_select", ["interest", "hobb", "like"]);
		if (ms) {
			props[ms] = { multi_select: interests.map((i) => ({ name: i })) };
		} else {
			setText(props, schema, ["interest", "hobb", "like"], interests.join(", "));
		}
	}

	return createPageWithChildren({
		dataSourceId: schema.dataSourceId,
		properties: props,
		children: [
			{
				object: "block",
				type: "paragraph",
				paragraph: { rich_text: [rt(personSummary(t))] },
			},
		],
	});
}

/**
 * Create People pages for all travelers (parallel, bounded). Safe no-op
 * (logs) when there are no travelers or no People relation is configured.
 */
export async function writePeople(
	tripId: string,
	travelers: Traveler[],
): Promise<string[]> {
	if (!travelers || travelers.length === 0) return [];
	const { targets } = await resolveTargets(tripId);
	if (!targets.people) {
		console.warn(
			`writePeople: no People relation on Trips — skipping ${travelers.length} traveler(s) for trip ${tripId}. ` +
				"Add a Trips → People relation column (or ROAM_PEOPLE_DS) to enable.",
		);
		return [];
	}
	const ids = await mapLimit(travelers, 4, (t) => createPerson(tripId, t));
	console.log(
		`writePeople: created ${ids.length} people page(s) for trip ${tripId}`,
	);
	return ids;
}

// --- Bounded concurrency ---------------------------------------------------

/**
 * Run `fn` over `items` with at most `limit` in flight, preserving result
 * order. Notion's SDK already retries 429s with backoff, so a small fan-out
 * (~4–5) is well within rate limits and far faster than sequential calls.
 */
export async function mapLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let next = 0;
	async function worker(): Promise<void> {
		for (;;) {
			const i = next++;
			if (i >= items.length) return;
			results[i] = await fn(items[i], i);
		}
	}
	const workers = Array.from(
		{ length: Math.min(Math.max(1, limit), items.length || 1) },
		() => worker(),
	);
	await Promise.all(workers);
	return results;
}

// --- Idempotent replace ----------------------------------------------------

async function trashRelatedPages(
	schema: TargetSchema | undefined,
	tripId: string,
): Promise<number> {
	if (!schema?.tripRelationProp) return 0;
	const notion = getNotionClient();

	// Collect all matching page ids (paginated), then trash concurrently.
	const ids: string[] = [];
	let cursor: string | undefined;
	do {
		const res = (await notion.dataSources.query({
			data_source_id: schema.dataSourceId,
			start_cursor: cursor,
			page_size: 100,
			filter: {
				property: schema.tripRelationProp,
				relation: { contains: tripId },
			} as never,
		})) as { results: Array<{ id: string }>; has_more: boolean; next_cursor: string | null };
		ids.push(...res.results.map((p) => p.id));
		cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
	} while (cursor);

	const outcomes = await mapLimit(ids, 5, async (id) => {
		try {
			await notion.pages.update({ page_id: id, in_trash: true } as never);
			return true;
		} catch (err) {
			console.warn(
				`trashRelatedPages: could not trash ${id}:`,
				err instanceof Error ? err.message : String(err),
			);
			return false;
		}
	});
	return outcomes.filter(Boolean).length;
}

/**
 * Make Plan Trip idempotent: trash any previously-generated Itinerary Day
 * and Packing List pages for this trip before fresh ones are written, so
 * re-clicking the button replaces rather than duplicates.
 */
export async function clearGeneratedPagesForTrip(tripId: string): Promise<void> {
	const { targets } = await resolveTargets(tripId);
	const [days, packing, petProfiles, people] = await Promise.all([
		trashRelatedPages(targets.itineraryDays, tripId),
		trashRelatedPages(targets.packingLists, tripId),
		trashRelatedPages(targets.petProfiles, tripId),
		trashRelatedPages(targets.people, tripId),
	]);
	console.log(
		`clearGeneratedPagesForTrip: trashed ${days} itinerary + ${packing} packing + ${petProfiles} pet-profile + ${people} people pages for trip ${tripId}`,
	);
}

// --- Weather-alert reroute helpers ----------------------------------------

import type { RerouteEvent, Stop, WeatherAlert } from "./types.js";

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
 * Write (or rewrite) the concierge "hero summary" callout at the top of a
 * Trip database row's page body.
 *
 * Notion's block-append API has no insert-before / prepend primitive, so a
 * true "prepend" is emulated by first deleting any prior 🌅 hero callout and
 * then appending a fresh one. A Trip database row's page body is otherwise
 * empty (all trip data lives in related rows), so the single appended callout
 * renders at the very top. Deleting prior 🌅 callouts first also keeps this
 * idempotent across repeated Plan Trip clicks — re-clicks replace, never stack.
 */
export async function writeTripHeroSummary(
	tripId: string,
	summary: string,
): Promise<void> {
	const notion = getNotionClient();
	const children = await listAllChildren(tripId);
	for (const b of children) {
		if (b.type !== "callout") continue;
		const callout = (b as { callout?: { icon?: unknown } }).callout;
		const icon = callout?.icon as
			| { type?: string; emoji?: string }
			| undefined;
		if (icon?.type === "emoji" && icon.emoji === "🌅") {
			await notion.blocks.delete({ block_id: b.id });
		}
	}
	await notion.blocks.children.append({
		block_id: tripId,
		children: [
			{
				object: "block",
				type: "callout",
				callout: {
					icon: { type: "emoji", emoji: "🌅" },
					color: "blue_background",
					rich_text: [rt(summary)],
				},
			},
		] as never,
	});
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
			const numName = firstOfType(schema, "number");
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
	const found = await findDayCodeBlock(pageId);
	if (!found) return null;
	try {
		return JSON.parse(found.text) as ItineraryDay;
	} catch {
		return null;
	}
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
 *
 * Idempotent: if the same alert (source/event/startsAt/affectedArea) has
 * already been recorded on this day, this is a no-op. Also no-ops if the
 * old stop named in `reroute` is no longer on the day (already rerouted).
 */
export async function applyRerouteToDayPage(
	pageId: string,
	reroute: RerouteEvent,
	alert: WeatherAlert,
): Promise<void> {
	const notion = getNotionClient();
	const children = await listAllChildren(pageId);

	// Idempotency: skip if this alert is already recorded on the day.
	const dayBefore = await readDayFromPage(pageId);
	if (
		dayBefore?.weatherAlerts?.some((existing) => isSameAlert(existing, alert))
	) {
		return;
	}
	const matchedOldStop = dayBefore?.stops.find((s) =>
		stopMatches(s, reroute.oldStop),
	);
	if (dayBefore && !matchedOldStop) {
		console.warn(
			`applyRerouteToDayPage: old stop "${reroute.oldStop?.name ?? "(none)"}" not found on page ${pageId}; skipping mutation`,
		);
		return;
	}

	// 1. Strike through the old stop's bullet.
	const oldName = (matchedOldStop?.name ?? reroute.oldStop?.name) ?? "";
	if (oldName) {
		const target = children.find(
			(b) =>
				b.type === "bulleted_list_item" &&
				normalizeStopName(blockPlainText(b)).startsWith(normalizeStopName(oldName)),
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
	const day = dayBefore ?? (await readDayFromPage(pageId));
	if (day) {
		day.stops = day.stops.map((s: Stop) =>
			stopMatches(s, matchedOldStop ?? reroute.oldStop) ? reroute.newStop : s,
		);
		day.weatherAlerts = [...(day.weatherAlerts ?? []), alert];
		const codeBlock = await findDayCodeBlock(pageId);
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
