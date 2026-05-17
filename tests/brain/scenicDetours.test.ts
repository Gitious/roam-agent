import { describe, it, expect } from "vitest";
import { HAS_API_KEY } from "../setup.js";
import { scenicDetours } from "../../src/brain/scenicDetours.js";

const describeIfLive = HAS_API_KEY ? describe : describe.skip;

describeIfLive(
	"scenicDetours (live Sonnet 4.6 + web_search)",
	() => {
		it("returns 3 dog-friendly detours between Page and Bryce", async () => {
			const detours = await scenicDetours({
				from: "Page, AZ",
				to: "Bryce Canyon, UT",
				interests: ["photography", "hiking"],
				maxDetourMiles: 30,
				dogFriendly: true,
			});
			expect(detours.length).toBeGreaterThanOrEqual(1);
			expect(detours.length).toBeLessThanOrEqual(3);
			for (const d of detours) {
				expect(d.name).toBeTruthy();
				expect(typeof d.detourMiles).toBe("number");
				expect(d.detourMiles).toBeLessThanOrEqual(35);
				expect(d.reason.length).toBeGreaterThan(0);
				expect(d.mapsUrl).toMatch(/google\.com/);
			}
		});

		it("returns 3 generic detours for SF → LA without pet constraint", async () => {
			const detours = await scenicDetours({
				from: "San Francisco, CA",
				to: "Los Angeles, CA",
				interests: ["scenic coastline", "vista points"],
				maxDetourMiles: 20,
				dogFriendly: false,
			});
			expect(detours.length).toBeGreaterThanOrEqual(1);
			expect(detours.length).toBeLessThanOrEqual(3);
			for (const d of detours) {
				expect(d.name).toBeTruthy();
				expect(d.source).toMatch(/google_places|reddit|yelp|synthesized/);
			}
		});
	},
);

describe("scenicDetours (offline)", () => {
	it("exports as a function", () => {
		expect(typeof scenicDetours).toBe("function");
	});
});
