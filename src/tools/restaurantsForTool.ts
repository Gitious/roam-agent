import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import type { Dietary } from "../shared/types.js";
import { restaurantsFor } from "../brain/restaurantsFor.js";
import { safeCall } from "./_safeCall.js";

const DIETARY_VALUES: readonly Dietary[] = [
	"vegetarian",
	"vegan",
	"gluten_free",
	"halal",
	"kosher",
	"dairy_free",
] as const;

interface RestaurantsForInput {
	location: string;
	dietary?: string[] | null;
}

function normalizeDietary(values: string[] | null | undefined): Dietary[] {
	if (!values) return [];
	const out: Dietary[] = [];
	for (const v of values) {
		const norm = v.toLowerCase().replace(/[\s-]+/g, "_") as Dietary;
		if (DIETARY_VALUES.includes(norm)) out.push(norm);
	}
	return out;
}

export const restaurantsForTool = {
	title: "Restaurants For Location With Dietary Filters",
	description:
		"Return 3 restaurant picks for a location filtered strictly by dietary needs. " +
		"Use when the user asks 'where should we eat in X' or wants restaurant recommendations.",
	schema: j.object({
		location: j
			.string()
			.describe("City or place name (e.g., 'Page, AZ')."),
		dietary: j
			.array(j.string())
			.describe(
				"Dietary restrictions (vegetarian, vegan, gluten_free, halal, kosher, dairy_free), or null.",
			)
			.nullable(),
	}),
	execute: async (input: RestaurantsForInput, _ctx: CapabilityContext) =>
		safeCall("restaurantsForTool", async () => {
			const picks = await restaurantsFor({
				location: input.location,
				dietary: normalizeDietary(input.dietary),
			});
			return { picks };
		}),
} as const;
