import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import type { Traveler, PetProfile } from "../shared/types.js";
import { packingListFor } from "../brain/packingListFor.js";
import { safeCall } from "./_safeCall.js";

interface PackingListInput {
	travelerJson: string;
	destinations: string[];
	durationDays: number;
	interests?: string[];
	weatherByDay?: string[];
	isPet?: boolean;
}

function parseTraveler(raw: string, isPet: boolean): Traveler | PetProfile {
	const parsed: unknown = JSON.parse(raw);
	if (typeof parsed !== "object" || parsed === null) {
		throw new Error("packingListFor: travelerJson must be an object");
	}
	const obj = parsed as Record<string, unknown>;
	if (isPet || "species" in obj) {
		return {
			name: typeof obj.name === "string" ? obj.name : "Unnamed",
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
		name: typeof obj.name === "string" ? obj.name : "Unnamed",
		...(typeof obj.age === "number" ? { age: obj.age } : {}),
	};
}

export const packingListForTool = {
	title: "Packing List For Traveler",
	description:
		"Generate a categorized packing list for a single traveler (human or pet). " +
		"Inputs are a traveler JSON, destinations, trip duration, and optional weather/interests. " +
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
			.describe("Optional interests / activities to inform the list."),
		weatherByDay: j
			.array(j.string())
			.describe("Optional per-day weather summaries."),
		isPet: j
			.boolean()
			.describe(
				"True if travelerJson represents a pet (will use pet-specific items).",
			),
	}),
	execute: async (input: PackingListInput, _ctx: CapabilityContext) =>
		safeCall("packingListForTool", async () => {
			const traveler = parseTraveler(input.travelerJson, Boolean(input.isPet));
			return packingListFor(traveler, {
				destinations: input.destinations,
				durationDays: input.durationDays,
				interests: input.interests,
				weatherByDay: input.weatherByDay,
			});
		}),
} as const;
