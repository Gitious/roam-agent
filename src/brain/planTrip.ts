import type {
	PlanTripFn,
	ItineraryDay,
	Stop,
	RestaurantPick,
	ScenicDetour,
	TripBrief,
} from "../shared/types.js";
import { buildDayMapsUrl } from "../shared/mapsUrl.js";
import { structuredCallWithUsage } from "./anthropic.js";
import { startTimer, logWarn } from "./logger.js";
import { PLAN_TRIP_SYSTEM, PLAN_TRIP_USER } from "./prompts.js";
import { PLAN_TRIP_SCHEMA } from "./schemas.js";
import { packingListsForAll } from "./packingListFor.js";
import { restaurantsFor } from "./restaurantsFor.js";
import { scenicDetours } from "./scenicDetours.js";

const FN = "planTrip";
const LONG_DRIVE_THRESHOLD_MIN = 120;
const ENRICH_DAY_CONCURRENCY = 2;

type PlanTripResult = Awaited<ReturnType<PlanTripFn>>;

function slug(s: string): string {
	return s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 40);
}

function ensureStopId(stop: Stop, dayNumber: number, idx: number): Stop {
	if (stop.id && stop.id.trim().length > 0) return stop;
	return { ...stop, id: `day${dayNumber}-${idx + 1}-${slug(stop.name) || "stop"}` };
}

function normalizeDay(day: ItineraryDay): ItineraryDay {
	const stops = day.stops.map((s, i) => ensureStopId(s, day.dayNumber, i));
	const normalized: ItineraryDay = {
		...day,
		stops,
		weatherAlerts: day.weatherAlerts ?? [],
	};
	normalized.mapsUrl = buildDayMapsUrl(normalized);
	return normalized;
}

function detourToStop(
	detour: ScenicDetour,
	day: ItineraryDay,
	idx: number,
): Stop {
	return {
		id: `day${day.dayNumber}-detour-${idx + 1}-${slug(detour.name) || "detour"}`,
		name: detour.name,
		category: "scenic",
		lat: 0,
		lng: 0,
		arriveTime: "",
		durationMinutes: detour.estDurationMinutes,
		reason:
			detour.reviewSnippet && detour.reviewSnippet.length > 0
				? `${detour.reason} — "${detour.reviewSnippet.slice(0, 120)}"`
				: detour.reason,
		petFriendly: false,
		url: detour.mapsUrl,
	};
}

function mainMealLocation(day: ItineraryDay): string {
	// Anchor the restaurant web_search to a REAL route city. The model's
	// "meal" stop is a generic placeholder post-#25 (e.g. "Pet-Friendly
	// Lunch Spot") with no city — using its name made restaurantsFor return
	// famous-but-irrelevant spots (NYC/Boulder). endLocation is a real city.
	return day.endLocation || day.startLocation;
}

async function mapLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T) => Promise<R>,
): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (next < items.length) {
				const idx = next++;
				out[idx] = await fn(items[idx]);
			}
		},
	);
	await Promise.all(workers);
	return out;
}

async function generatePackingLists(
	brief: TripBrief,
	days: ItineraryDay[],
	fallback: PlanTripResult["packingLists"],
): Promise<PlanTripResult["packingLists"]> {
	const travelers = [...brief.travelers, ...brief.pets];
	if (travelers.length === 0) return fallback ?? [];

	try {
		return await packingListsForAll(travelers, {
			destinations: [
				brief.origin.name,
				...brief.destinations.map((d) => d.name),
			].filter(Boolean),
			weatherByDay: days.map((d) => `Day ${d.dayNumber}: ${d.weatherSummary}`),
			interests: brief.interests,
			durationDays: days.length,
		});
	} catch (err) {
		logWarn(FN, "packingListsForAll failed; using base planTrip packing lists", {
			error: { name: (err as Error).name, message: (err as Error).message },
		});
		return fallback ?? [];
	}
}

async function enrichDay(
	day: ItineraryDay,
	brief: TripBrief,
): Promise<{ day: ItineraryDay; picks: RestaurantPick[] }> {
	const picksPromise = restaurantsFor({
		location: mainMealLocation(day),
		dietary: brief.dietary,
	}).catch((err) => {
		logWarn(FN, "restaurantsFor failed for day; using base picks", {
			dayNumber: day.dayNumber,
			error: { name: (err as Error).name, message: (err as Error).message },
		});
		return [] as RestaurantPick[];
	});

	const detoursPromise: Promise<ScenicDetour[]> =
		day.driveTimeMinutes > LONG_DRIVE_THRESHOLD_MIN
			? scenicDetours({
					from: day.startLocation,
					to: day.endLocation,
					interests: brief.interests,
					dogFriendly: brief.pets.length > 0,
					maxDetourMiles: 25,
				}).catch((err) => {
					logWarn(FN, "scenicDetours failed for day; skipping merge", {
						dayNumber: day.dayNumber,
						error: {
							name: (err as Error).name,
							message: (err as Error).message,
						},
					});
					return [] as ScenicDetour[];
				})
			: Promise.resolve([] as ScenicDetour[]);

	const [picks, detours] = await Promise.all([picksPromise, detoursPromise]);

	let nextStops = day.stops;
	if (detours.length > 0) {
		const merged = detours
			.slice(0, 2)
			.map((d, i) => detourToStop(d, day, i));
		nextStops = [...day.stops];
		const lastHotelIdx = [...nextStops].reverse().findIndex(
			(s) => s.category === "hotel",
		);
		const insertAt =
			lastHotelIdx === -1
				? nextStops.length
				: nextStops.length - lastHotelIdx - 1;
		nextStops.splice(insertAt, 0, ...merged);
	}

	const next: ItineraryDay = { ...day, stops: nextStops };
	next.mapsUrl = buildDayMapsUrl(next);
	return { day: next, picks };
}

export const planTrip: PlanTripFn = async (brief) => {
	const days = Math.max(
		1,
		(new Date(brief.endDate).getTime() - new Date(brief.startDate).getTime()) /
			(1000 * 60 * 60 * 24) +
			1,
	);
	const timer = startTimer(FN, {
		tripId: brief.id,
		travelerCount: brief.travelers.length,
		petCount: brief.pets.length,
		destinationCount: brief.destinations.length,
		dietaryCount: brief.dietary.length,
		durationDaysHint: Number.isFinite(days) ? days : undefined,
	});

	try {
		const tripBriefStr = JSON.stringify(brief, null, 2);
		const baseResult = await structuredCallWithUsage<PlanTripResult>({
			functionName: FN,
			system: PLAN_TRIP_SYSTEM,
			user: PLAN_TRIP_USER({ tripBrief: tripBriefStr }),
			schema: PLAN_TRIP_SCHEMA,
			// No web_search on the structural pass: route/day-split/drive-time
			// is reasoning, not search. Real restaurants & scenic detours are
			// web-searched right after in enrichDay() — quality unchanged,
			// ~40-60s of redundant/discarded structural search removed.
			maxTokens: 12_288,
		});

		const expectedDays = Number.isFinite(days)
			? Math.round(days)
			: baseResult.value.days.length;
		const clamped = baseResult.value.days.slice(0, expectedDays);
		if (clamped.length !== baseResult.value.days.length) {
			logWarn(FN, "model returned wrong day count; clamped", {
				modelReturned: baseResult.value.days.length,
				expected: expectedDays,
			});
		}
		const baseDays = clamped.map(normalizeDay);

		const enriched = await mapLimit(
			baseDays,
			ENRICH_DAY_CONCURRENCY,
			(d) => enrichDay(d, brief),
		);

		const finalDays = enriched.map((e) => e.day);
		const restaurants = enriched.map((e, i) =>
			e.picks.length > 0
				? e.picks
				: (baseResult.value.restaurants?.[i] ?? []),
		);
		const packingLists = await generatePackingLists(
			brief,
			finalDays,
			baseResult.value.packingLists ?? [],
		);

		const totalTokens =
			baseResult.tokenUsage.input + baseResult.tokenUsage.output;
		timer.end({
			model: baseResult.model,
			tokenUsage: baseResult.tokenUsage,
			attempts: baseResult.attempts,
			daysProduced: finalDays.length,
			restaurantsPerDay: restaurants.map((r) => r.length),
			packingListsProduced: packingLists.length,
			fannedOutDays: enriched.length,
			baseTokensTotal: totalTokens,
		});

		return {
			days: finalDays,
			packingLists,
			restaurants,
		};
	} catch (err) {
		timer.error(err);
		throw err;
	}
};
