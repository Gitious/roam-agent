import type { RestaurantPick, Dietary } from "../shared/types.js";
import { structuredCallWithUsage, WEB_SEARCH_TOOL } from "./anthropic.js";
import { startTimer } from "./logger.js";
import { RESTAURANTS_FOR_SYSTEM, RESTAURANTS_FOR_USER } from "./prompts.js";
import { RESTAURANTS_FOR_SCHEMA } from "./schemas.js";
import { normalizeUrl } from "./normalizeUrl.js";
import { filterDietarySafe } from "./dietaryFilter.js";

const FN = "restaurantsFor";

export interface RestaurantsForInput {
	location: string;
	dietary?: Dietary[];
}

export async function restaurantsFor(
	input: RestaurantsForInput,
): Promise<RestaurantPick[]> {
	const dietary = input.dietary ?? [];
	const timer = startTimer(FN, {
		location: input.location,
		dietaryCount: dietary.length,
	});
	try {
		const result = await structuredCallWithUsage<{ picks: RestaurantPick[] }>({
			functionName: FN,
			system: RESTAURANTS_FOR_SYSTEM,
			user: RESTAURANTS_FOR_USER({
				location: input.location,
				dietary: dietary.length ? dietary.join(", ") : "no restrictions",
			}),
			schema: RESTAURANTS_FOR_SCHEMA,
			tools: [WEB_SEARCH_TOOL],
			maxTokens: 4096,
		});
		const normalized = result.value.picks.map((p) => ({
			...p,
			mapsUrl: normalizeUrl(p.mapsUrl),
		}));
		const picks = filterDietarySafe(normalized, dietary);
		timer.end({
			model: result.model,
			tokenUsage: result.tokenUsage,
			attempts: result.attempts,
			picksReturned: picks.length,
			picksFiltered: normalized.length - picks.length,
		});
		return picks;
	} catch (err) {
		timer.error(err);
		throw err;
	}
}
