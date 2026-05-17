import "dotenv/config";
import { planTrip } from "../src/brain/planTrip.js";
import brief from "../seed/trip_brief.json" with { type: "json" };
import type { TripBrief } from "../src/shared/types.js";

async function main() {
	const t0 = Date.now();
	const r = await planTrip(brief as TripBrief);
	const elapsedMs = Date.now() - t0;

	const VEG_TRIGGERS = [
		"steakhouse",
		"bbq joint",
		"barbecue joint",
		"smokehouse",
		"churrascaria",
		"butcher shop",
	];

	console.log("\n=========== DAYS ===========");
	for (const d of r.days) {
		console.log(`\nDay ${d.dayNumber} (${d.date}): ${d.startLocation} → ${d.endLocation}`);
		console.log(`  Drive: ${d.driveTimeMinutes}m / traffic ${d.driveTimeWithTrafficMinutes}m`);
		console.log(`  Weather: ${d.weatherSummary}`);
		console.log(`  mapsUrl: ${d.mapsUrl}`);
		console.log(`  Stops (${d.stops.length}, pet-friendly: ${d.stops.filter((s) => s.petFriendly).length}):`);
		for (const s of d.stops) {
			console.log(`    • [${s.category}${s.petFriendly ? "/🐕" : ""}] ${s.name} — ${s.reason}`);
		}
	}

	console.log("\n=========== RESTAURANT COMPLIANCE ===========");
	let violations = 0;
	r.restaurants.forEach((picks, i) => {
		for (const p of picks) {
			const blob = `${p.name} ${p.whyWePickedIt}`.toLowerCase();
			const hits = VEG_TRIGGERS.filter((kw) => blob.includes(kw));
			if (hits.length > 0) {
				console.log(`  ❌ Day ${i + 1}: "${p.name}" — vegetarian-trigger words: ${hits.join(", ")}`);
				violations++;
			}
			const hasSource =
				(p.redditQuote && p.redditQuote.length > 0) ||
				/yelp|google|reddit|tripadvisor|review|findmegluten|opentable|wanderlog|cozymeal/.test(blob) ||
				p.reviewCount > 0;
			if (!hasSource) console.log(`  ⚠ Day ${i + 1}: "${p.name}" — no clear review citation`);
		}
	});
	console.log(`  Violations: ${violations}`);

	console.log("\n=========== MAPS URL CHECK ===========");
	for (const d of r.days) {
		const hasOrigin = d.mapsUrl.includes("origin=");
		const hasDest = d.mapsUrl.includes("destination=");
		const hasWaypoints = d.mapsUrl.includes("waypoints=");
		console.log(`  Day ${d.dayNumber}: origin=${hasOrigin} destination=${hasDest} waypoints=${hasWaypoints}`);
	}

	console.log("\n=========== TIMING ===========");
	console.log(`Total elapsed: ${(elapsedMs / 1000).toFixed(1)}s`);
}

main().catch((err) => {
	console.error("FAILED:", err);
	process.exit(1);
});
