import type { ScenicDetour } from "../shared/types.js";
import { structuredCall, WEB_SEARCH_TOOL } from "./anthropic.js";
import { SCENIC_DETOURS_SYSTEM, SCENIC_DETOURS_USER } from "./prompts.js";
import { SCENIC_DETOURS_SCHEMA } from "./schemas.js";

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
	const result = await structuredCall<{ detours: ScenicDetour[] }>({
		system: SCENIC_DETOURS_SYSTEM,
		user: SCENIC_DETOURS_USER({
			from: input.from,
			to: input.to,
			interests: (input.interests ?? []).join(", ") || "general scenic interest",
			maxDetourMiles,
			dogFriendly: Boolean(input.dogFriendly),
		}),
		schema: SCENIC_DETOURS_SCHEMA,
		tools: [WEB_SEARCH_TOOL],
		maxTokens: 4096,
	});

	return result.detours;
}
