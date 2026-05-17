import { j } from "@notionhq/workers/schema-builder";
import type { CapabilityContext } from "@notionhq/workers";
import { scenicDetours } from "../brain/scenicDetours.js";
import { safeCall } from "./_safeCall.js";

interface ScenicDetoursInput {
	from: string;
	to: string;
	interests?: string[];
	maxDetourMiles?: number;
	dogFriendly?: boolean;
}

export const scenicDetoursTool = {
	title: "Scenic Detours Between Two Places",
	description:
		"Suggest 3 scenic detours between two places along a road-trip route, each within a max-detour-miles budget. " +
		"Each pick cites a real review snippet. Set dogFriendly=true to require leashed-dog-safe options. " +
		"Use when the user asks 'what should we see between X and Y' or wants scenic stop ideas.",
	schema: j.object({
		from: j.string().describe("Starting place name."),
		to: j.string().describe("Ending place name."),
		interests: j
			.array(j.string())
			.describe("Traveler interests (hiking, photography, food, etc.)."),
		maxDetourMiles: j
			.number()
			.describe(
				"Maximum extra miles off the main route per detour. Defaults to 25.",
			),
		dogFriendly: j
			.boolean()
			.describe("If true, every detour must be safe for a leashed dog."),
	}),
	execute: async (input: ScenicDetoursInput, _ctx: CapabilityContext) =>
		safeCall("scenicDetoursTool", async () => {
			const detours = await scenicDetours({
				from: input.from,
				to: input.to,
				interests: input.interests,
				maxDetourMiles: input.maxDetourMiles,
				dogFriendly: input.dogFriendly,
			});
			return { detours };
		}),
} as const;
