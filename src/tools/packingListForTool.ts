import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import type { Traveler, PetProfile } from "../shared/types.js";
import { packingListFor } from "../brain/packingListFor.js";
import { safeCall } from "./_safeCall.js";

interface PackingListInput {
	travelerJson: string;
	destinations: string[];
	durationDays: number;
	interests?: string[] | null;
	weatherByDay?: string[] | null;
	isPet?: boolean | null;
}

function parseTraveler(raw: string, isPet: boolean): Traveler | PetProfile {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (err) {
		throw new Error(
			`packingListFor: travelerJson was not valid JSON: ${(err as Error).message}`,
		);
	}
	if (typeof parsed !== "object" || parsed === null) {
		throw new Error("packingListFor: travelerJson must be an object");
	}
	const obj = parsed as Record<string, unknown>;
	if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
		throw new Error("packingListFor: travelerJson.name is required");
	}
	if (isPet || "species" in obj) {
		if ("weightLb" in obj && typeof obj.weightLb !== "number") {
			throw new Error("packingListFor: pet weightLb must be a number when present");
		}
		return {
			name: obj.name,
			species:
				obj.species === "cat" || obj.species === "other"
					? obj.species
					: "dog",
			weightLb: typeof obj.weightLb === "number" ? obj.weightLb : 40,
			...(typeof obj.breed === "string" ? { breed: obj.breed } : {}),
			...(typeof obj.ageYears === "number" ? { ageYears: obj.ageYears } : {}),
			...(typeof obj.diet === "string" ? { diet: obj.diet } : {}),
		};
	}
	return {
		name: obj.name,
		...(typeof obj.age === "number" ? { age: obj.age } : {}),
	};
}

export const packingListForTool = {
	title: "Packing List For Traveler",
	description:
		"Generate a categorized packing list for a single traveler (human or pet). " +
		"Inputs are a traveler JSON, destinations, trip duration, and nullable weather/interests fields. " +
		"Use when the user asks 'what should I pack' or wants a list per traveler.",
	schema: j.object({
		travelerJson: j
			.string()
			.describe("Traveler or PetProfile object as JSON string."),
		destinations: j
			.array(j.string())
			.describe("Array of destination place names."),
		durationDays: j.number().describe("Number of days for the trip."),
		interests: j
			.array(j.string())
			.describe("Interests / activities to inform the list, or null.")
			.nullable(),
		weatherByDay: j
			.array(j.string())
			.describe("Per-day weather summaries, or null.")
			.nullable(),
		isPet: j
			.boolean()
			.describe(
				"True if travelerJson represents a pet, false for human, or null to infer from species.",
			)
			.nullable(),
	}),
	execute: async (input: PackingListInput, _ctx: CapabilityContext) =>
		safeCall("packingListForTool", async () => {
			const traveler = parseTraveler(input.travelerJson, Boolean(input.isPet));
			return packingListFor(traveler, {
				destinations: input.destinations,
				durationDays: input.durationDays,
				interests: input.interests ?? undefined,
				weatherByDay: input.weatherByDay ?? undefined,
			});
		}),
} as const;
