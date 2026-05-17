import type {
	PackingList,
	Traveler,
	PetProfile,
} from "../shared/types.js";
import { structuredCallWithUsage, HAIKU_MODEL } from "./anthropic.js";
import { startTimer } from "./logger.js";
import { PACKING_LIST_SYSTEM, PACKING_LIST_USER } from "./prompts.js";
import { PACKING_LIST_SCHEMA } from "./schemas.js";

const FN = "packingListFor";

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
	const timer = startTimer(FN, {
		travelerKind: category,
		durationDays: context.durationDays,
		destinationCount: context.destinations.length,
	});
	try {
		const result = await structuredCallWithUsage<PackingList>({
			functionName: FN,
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

		const list: PackingList = {
			...result.value,
			forTravelerId: result.value.forTravelerId || travelerId(traveler),
			category,
			generatedAt: result.value.generatedAt || new Date().toISOString(),
		};
		timer.end({
			model: result.model,
			tokenUsage: result.tokenUsage,
			attempts: result.attempts,
			items: list.items.length,
		});
		return list;
	} catch (err) {
		timer.error(err);
		throw err;
	}
}

export async function packingListsForAll(
	travelers: (Traveler | PetProfile)[],
	context: PackingListContext,
): Promise<PackingList[]> {
	return Promise.all(travelers.map((t) => packingListFor(t, context)));
}
