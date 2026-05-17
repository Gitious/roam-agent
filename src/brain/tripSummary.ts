import type { TripBrief } from "../shared/types.js";
import { structuredCallWithUsage, SONNET_MODEL } from "./anthropic.js";
import { startTimer } from "./logger.js";

const FN = "tripSummary";

interface TripSummaryResult {
	summary: string;
}

const TRIP_SUMMARY_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: ["summary"],
	properties: {
		summary: { type: "string" },
	},
} as const;

const TRIP_SUMMARY_SYSTEM = `You are a world-class travel concierge writing the welcome note that greets travelers at the top of their trip plan.

Voice and style:
- Warm, evocative, and personal. Write in the second person ("you", "your").
- Make it feel handcrafted for these specific people, pets, and places.
- Weave in the travelers, any pets, the destinations, the dates, and a couple of their stated interests naturally — never as a list.

Hard formatting rules:
- Return EXACTLY two paragraphs separated by a single blank line (\\n\\n).
- Roughly 120–180 words total across both paragraphs.
- Plain prose only: no markdown, no headings, no bullet lists, no emoji.`;

function buildUserPrompt(brief: TripBrief): string {
	const travelers = brief.travelers.map((t) => t.name);
	const pets = brief.pets.map((p) => `${p.name} (${p.species})`);
	const destinations = brief.destinations.map((d) => d.name);
	const facts = {
		title: brief.title,
		dates: `${brief.startDate}–${brief.endDate}`,
		travelerCount: travelers.length,
		travelers,
		pets: pets.length ? pets : "none",
		origin: brief.origin.name,
		destinations,
		transportMode: brief.transportMode,
		interests: brief.interests,
		notes: brief.notes ?? "",
	};
	return `Write the concierge welcome note for this trip.

Trip facts:
${JSON.stringify(facts, null, 2)}`;
}

export async function tripSummary(brief: TripBrief): Promise<string> {
	const timer = startTimer(FN, {
		travelerKind: "human",
		destinationCount: brief.destinations.length,
	});
	try {
		const result = await structuredCallWithUsage<TripSummaryResult>({
			functionName: FN,
			model: SONNET_MODEL,
			system: TRIP_SUMMARY_SYSTEM,
			user: buildUserPrompt(brief),
			schema: TRIP_SUMMARY_SCHEMA,
			maxTokens: 1024,
		});
		timer.end({
			model: result.model,
			tokenUsage: result.tokenUsage,
			attempts: result.attempts,
		});
		return result.value.summary.trim();
	} catch (err) {
		timer.error(err);
		throw err;
	}
}
