import type { PageObjectResponse } from "@notionhq/client";
import type {
	TripBrief,
	Dietary,
	Traveler,
	PetProfile,
	GeoPoint,
} from "../shared/types.js";

const DIETARY_VALUES: readonly Dietary[] = [
	"vegetarian",
	"vegan",
	"gluten_free",
	"halal",
	"kosher",
	"dairy_free",
] as const;

function isPageObjectResponse(
	page: unknown,
): page is PageObjectResponse {
	return (
		typeof page === "object" &&
		page !== null &&
		"properties" in page &&
		typeof (page as PageObjectResponse).properties === "object"
	);
}

function getProperty(
	page: PageObjectResponse,
	...candidateNames: string[]
): PageObjectResponse["properties"][string] | undefined {
	for (const name of candidateNames) {
		if (page.properties[name]) return page.properties[name];
		const lower = name.toLowerCase();
		for (const key of Object.keys(page.properties)) {
			if (key.toLowerCase() === lower) return page.properties[key];
		}
	}
	return undefined;
}

function richTextToString(
	prop: PageObjectResponse["properties"][string] | undefined,
): string {
	if (!prop) return "";
	if (prop.type === "rich_text") {
		return prop.rich_text.map((r) => r.plain_text).join("").trim();
	}
	if (prop.type === "title") {
		return prop.title.map((r) => r.plain_text).join("").trim();
	}
	return "";
}

function dateStart(
	prop: PageObjectResponse["properties"][string] | undefined,
): string | undefined {
	if (!prop || prop.type !== "date" || !prop.date) return undefined;
	return prop.date.start;
}

function dateEnd(
	prop: PageObjectResponse["properties"][string] | undefined,
): string | undefined {
	if (!prop || prop.type !== "date" || !prop.date) return undefined;
	return prop.date.end ?? prop.date.start;
}

function multiSelectNames(
	prop: PageObjectResponse["properties"][string] | undefined,
): string[] {
	if (!prop || prop.type !== "multi_select") return [];
	return prop.multi_select.map((o) => o.name).filter(Boolean);
}

function selectName(
	prop: PageObjectResponse["properties"][string] | undefined,
): string | undefined {
	if (!prop || prop.type !== "select") return undefined;
	return prop.select?.name;
}

function parseDietary(values: string[]): Dietary[] {
	const out: Dietary[] = [];
	for (const v of values) {
		const norm = v.toLowerCase().replace(/[\s-]+/g, "_") as Dietary;
		if (DIETARY_VALUES.includes(norm)) out.push(norm);
	}
	return out;
}

function parseTravelersField(raw: string): Traveler[] {
	const trimmed = raw.trim();
	if (!trimmed) return [];
	try {
		const parsed = JSON.parse(trimmed);
		if (Array.isArray(parsed)) {
			return parsed.map((p) => normalizeTraveler(p)).filter(Boolean) as Traveler[];
		}
	} catch {
		// fall through
	}
	return trimmed
		.split(/[\n,;]+/)
		.map((s) => s.trim())
		.filter(Boolean)
		.map((name) => ({ name }));
}

function normalizeTraveler(value: unknown): Traveler | null {
	if (typeof value === "string") return { name: value };
	if (typeof value !== "object" || value === null) return null;
	const obj = value as Record<string, unknown>;
	const name = typeof obj.name === "string" ? obj.name : "";
	if (!name) return null;
	const traveler: Traveler = { name };
	if (typeof obj.age === "number") traveler.age = obj.age;
	if (Array.isArray(obj.dietary)) {
		traveler.dietary = parseDietary(obj.dietary.map(String));
	}
	if (
		obj.mobility === "easy" ||
		obj.mobility === "moderate" ||
		obj.mobility === "strenuous"
	) {
		traveler.mobility = obj.mobility;
	}
	return traveler;
}

function parsePetsField(raw: string): PetProfile[] {
	const trimmed = raw.trim();
	if (!trimmed) return [];
	try {
		const parsed = JSON.parse(trimmed);
		if (Array.isArray(parsed)) {
			return parsed
				.map((p) => normalizePet(p))
				.filter((p): p is PetProfile => p !== null);
		}
	} catch {
		// fall through
	}
	return trimmed
		.split(/[\n,;]+/)
		.map((s) => s.trim())
		.filter(Boolean)
		.map((name) => ({
			name,
			species: "dog" as const,
			weightLb: 40,
		}));
}

function normalizePet(value: unknown): PetProfile | null {
	if (typeof value !== "object" || value === null) return null;
	const obj = value as Record<string, unknown>;
	const name = typeof obj.name === "string" ? obj.name : "";
	if (!name) return null;
	const species =
		obj.species === "dog" || obj.species === "cat" || obj.species === "other"
			? obj.species
			: "dog";
	const pet: PetProfile = {
		name,
		species,
		weightLb: typeof obj.weightLb === "number" ? obj.weightLb : 40,
	};
	if (typeof obj.breed === "string") pet.breed = obj.breed;
	if (typeof obj.ageYears === "number") pet.ageYears = obj.ageYears;
	if (typeof obj.diet === "string") pet.diet = obj.diet;
	if (Array.isArray(obj.medications)) {
		pet.medications = obj.medications.map(String);
	}
	if (typeof obj.vetContact === "string") pet.vetContact = obj.vetContact;
	return pet;
}

function nameToGeoPoint(name: string): GeoPoint {
	return { name, lat: 0, lng: 0 };
}

function parseOriginField(raw: string): GeoPoint {
	const trimmed = raw.trim();
	if (!trimmed) return { name: "", lat: 0, lng: 0 };
	try {
		const parsed = JSON.parse(trimmed);
		if (parsed && typeof parsed === "object" && "name" in parsed) {
			const obj = parsed as Record<string, unknown>;
			return {
				name: typeof obj.name === "string" ? obj.name : trimmed,
				lat: typeof obj.lat === "number" ? obj.lat : 0,
				lng: typeof obj.lng === "number" ? obj.lng : 0,
			};
		}
	} catch {
		// fall through
	}
	return nameToGeoPoint(trimmed);
}

export function parseTripPage(page: unknown): TripBrief {
	if (!isPageObjectResponse(page)) {
		throw new Error("parseTripPage: input is not a full PageObjectResponse");
	}

	const title = richTextToString(getProperty(page, "Title", "Name"));
	const startDate =
		dateStart(getProperty(page, "Start Date", "Start", "startDate")) ?? "";
	const endDate =
		dateEnd(getProperty(page, "End Date", "End", "endDate")) ?? startDate;
	const travelersRaw = richTextToString(getProperty(page, "Travelers"));
	const petsRaw = richTextToString(getProperty(page, "Pets"));
	const originRaw = richTextToString(getProperty(page, "Origin"));
	const destinationNames = multiSelectNames(
		getProperty(page, "Destinations"),
	);
	const dietary = parseDietary(
		multiSelectNames(getProperty(page, "Dietary")),
	);
	const interests = multiSelectNames(getProperty(page, "Interests"));
	const transportRaw =
		selectName(getProperty(page, "Transport", "Transport Mode")) ?? "car";
	const vehicle = richTextToString(getProperty(page, "Vehicle"));
	const notes = richTextToString(getProperty(page, "Notes"));

	const transportMode: TripBrief["transportMode"] =
		transportRaw === "car" ||
		transportRaw === "flight" ||
		transportRaw === "mixed"
			? transportRaw
			: "car";

	const brief: TripBrief = {
		id: page.id,
		title: title || "Untitled Trip",
		startDate,
		endDate,
		travelers: parseTravelersField(travelersRaw),
		pets: parsePetsField(petsRaw),
		transportMode,
		origin: parseOriginField(originRaw),
		destinations: destinationNames.map(nameToGeoPoint),
		interests,
		dietary,
	};
	if (vehicle) brief.vehicle = vehicle;
	if (notes) brief.notes = notes;
	return brief;
}
