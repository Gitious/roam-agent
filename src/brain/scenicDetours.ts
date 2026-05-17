import type { ScenicDetour } from "../shared/types.js";
import { structuredCallWithUsage, WEB_SEARCH_TOOL } from "./anthropic.js";
import { startTimer } from "./logger.js";
import { SCENIC_DETOURS_SYSTEM, SCENIC_DETOURS_USER } from "./prompts.js";
import { SCENIC_DETOURS_SCHEMA } from "./schemas.js";
import { normalizeUrl } from "./normalizeUrl.js";

const FN = "scenicDetours";

export interface ScenicDetoursInput {
	from: string;
	to: string;
	interests?: string[];
	maxDetourMiles?: number;
	dogFriendly?: boolean;
}

export async function scenicDetours(
	input: ScenicDetoursInput,
): Promise<ScenicDetour[]> {
	const maxDetourMiles = input.maxDetourMiles ?? 25;
	const timer = startTimer(FN, {
		from: input.from,
		to: input.to,
		maxDetourMiles,
		dogFriendly: Boolean(input.dogFriendly),
	});
	try {
		const result = await structuredCallWithUsage<{ detours: ScenicDetour[] }>({
			functionName: FN,
			system: SCENIC_DETOURS_SYSTEM,
			user: SCENIC_DETOURS_USER({
				from: input.from,
				to: input.to,
				interests:
					(input.interests ?? []).join(", ") || "general scenic interest",
				maxDetourMiles,
				dogFriendly: Boolean(input.dogFriendly),
			}),
			schema: SCENIC_DETOURS_SCHEMA,
			tools: [WEB_SEARCH_TOOL],
			maxTokens: 4096,
		});
		const VALID_SOURCES = new Set<ScenicDetour["source"]>([
			"google_places",
			"reddit",
			"yelp",
			"synthesized",
		]);
		const detours: ScenicDetour[] = result.value.detours.map((d) => ({
			...d,
			mapsUrl: normalizeUrl(d.mapsUrl),
			source: VALID_SOURCES.has(d.source) ? d.source : "synthesized",
		}));
		timer.end({
			model: result.model,
			tokenUsage: result.tokenUsage,
			attempts: result.attempts,
			detoursReturned: detours.length,
		});
		return detours;
	} catch (err) {
		timer.error(err);
		throw err;
	}
}
