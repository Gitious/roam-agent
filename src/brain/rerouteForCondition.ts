import type { RerouteFn, RerouteEvent } from "../shared/types.js";
import { structuredCallWithUsage } from "./anthropic.js";
import { startTimer } from "./logger.js";
import { REROUTE_SYSTEM, REROUTE_USER } from "./prompts.js";
import { REROUTE_EVENT_SCHEMA } from "./schemas.js";

const FN = "rerouteForCondition";

export const rerouteForCondition: RerouteFn = async (
	day,
	alert,
	alternatives,
) => {
	const timer = startTimer(FN, {
		inputSize: day.stops.length,
		dayNumber: day.dayNumber,
		alertEvent: alert.event,
		severity: alert.severity,
		alternativesCount: alternatives.length,
	});
	try {
		const result = await structuredCallWithUsage<RerouteEvent>({
			functionName: FN,
			system: REROUTE_SYSTEM,
			user: REROUTE_USER({
				day: JSON.stringify(day, null, 2),
				alert: JSON.stringify(alert, null, 2),
				alternatives: JSON.stringify(alternatives, null, 2),
			}),
			schema: REROUTE_EVENT_SCHEMA,
			maxTokens: 4096,
		});

		const event = result.value;
		if (!event.triggeredAt) {
			event.triggeredAt = new Date().toISOString();
		}
		if (typeof event.affectedDay !== "number") {
			event.affectedDay = day.dayNumber;
		}
		timer.end({
			model: result.model,
			tokenUsage: result.tokenUsage,
			attempts: result.attempts,
		});
		return event;
	} catch (err) {
		timer.error(err);
		throw err;
	}
};
