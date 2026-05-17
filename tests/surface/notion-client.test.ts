import { describe, it, expect } from "vitest";
import { getTripById } from "../../src/shared/notion-client.js";
import tripBrief from "../../seed/trip_brief.json";

const HAS_NOTION = Boolean(process.env.NOTION_API_TOKEN);
const TRIP_ID = tripBrief.id;

// Read-only integration test against the real seeded Trip page.
// Skips automatically when NOTION_API_TOKEN is not configured locally.
describe.skipIf(!HAS_NOTION)("notion-client.getTripById (integration)", () => {
	it("maps the seeded Trip page into a TripBrief", async () => {
		const brief = await getTripById(TRIP_ID);

		expect(brief.id).toBe(TRIP_ID);
		expect(brief.title.toLowerCase()).toContain("bryce");
		expect(brief.startDate).toBe("2026-05-17");
		expect(brief.endDate).toBe("2026-05-19");
		expect(brief.dietary).toEqual(
			expect.arrayContaining(["vegetarian", "gluten_free"]),
		);
		expect(brief.travelers.length).toBeGreaterThanOrEqual(1);
		expect(brief.origin.name.toLowerCase()).toContain("san francisco");
		expect(brief.transportMode).toBe("car");
	}, 60_000);
});

describe("notion-client (no token)", () => {
	it.skipIf(HAS_NOTION)(
		"throws a clear error when NOTION_API_TOKEN is missing",
		async () => {
			await expect(getTripById(TRIP_ID)).rejects.toThrow(
				/NOTION_API_TOKEN is not set/,
			);
		},
	);
});
