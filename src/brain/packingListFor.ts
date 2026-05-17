import type {
	PackingList,
	Traveler,
	PetProfile,
} from "../shared/types.js";
import { structuredCall, HAIKU_MODEL } from "./anthropic.js";
import { PACKING_LIST_SYSTEM, PACKING_LIST_USER } from "./prompts.js";
import { PACKING_LIST_SCHEMA } from "./schemas.js";

export interface PackingListContext {
	destinations: string[];
	weatherByDay?: string[];
	interests?: string[];
	durationDays: number;
}

function isPet(t: Traveler | PetProfile): t is PetProfile {
	return "species" in t;
}

function travelerId(t: Traveler | PetProfile): string {
	if (isPet(t)) return `pet:${t.name}`;
	return `human:${t.name}`;
}

export async function packingListFor(
	traveler: Traveler | PetProfile,
	context: PackingListContext,
): Promise<PackingList> {
	const category: "human" | "pet" = isPet(traveler) ? "pet" : "human";
	const result = await structuredCall<PackingList>({
		model: HAIKU_MODEL,
		system: PACKING_LIST_SYSTEM,
		user: PACKING_LIST_USER({
			traveler: JSON.stringify(traveler, null, 2),
			destinations: context.destinations.join(", "),
			weather: (context.weatherByDay ?? []).join("\n") || "Unknown",
			interests: (context.interests ?? []).join(", ") || "general travel",
			durationDays: context.durationDays,
		}),
		schema: PACKING_LIST_SCHEMA,
		maxTokens: 3072,
	});

	return {
		...result,
		forTravelerId: result.forTravelerId || travelerId(traveler),
		category,
		generatedAt: result.generatedAt || new Date().toISOString(),
	};
}

export async function packingListsForAll(
	travelers: (Traveler | PetProfile)[],
	context: PackingListContext,
): Promise<PackingList[]> {
	return Promise.all(travelers.map((t) => packingListFor(t, context)));
}
