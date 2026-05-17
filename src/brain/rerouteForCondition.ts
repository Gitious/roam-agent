import type { RerouteFn, RerouteEvent } from "../shared/types.js";
import { structuredCall } from "./anthropic.js";
import { REROUTE_SYSTEM, REROUTE_USER } from "./prompts.js";
import { REROUTE_EVENT_SCHEMA } from "./schemas.js";

export const rerouteForCondition: RerouteFn = async (
	day,
	alert,
	alternatives,
) => {
	const result = await structuredCall<RerouteEvent>({
		system: REROUTE_SYSTEM,
		user: REROUTE_USER({
			day: JSON.stringify(day, null, 2),
			alert: JSON.stringify(alert, null, 2),
			alternatives: JSON.stringify(alternatives, null, 2),
		}),
		schema: REROUTE_EVENT_SCHEMA,
		maxTokens: 4096,
	});

	if (!result.triggeredAt) {
		result.triggeredAt = new Date().toISOString();
	}
	if (typeof result.affectedDay !== "number") {
		result.affectedDay = day.dayNumber;
	}
	return result;
};
