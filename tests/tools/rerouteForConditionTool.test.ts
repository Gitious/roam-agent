import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../src/brain/rerouteForCondition.js", () => ({
	rerouteForCondition: vi.fn(),
}));

import { rerouteForConditionTool } from "../../src/tools/rerouteForConditionTool.js";
import { rerouteForCondition } from "../../src/brain/rerouteForCondition.js";
import type { CapabilityContext } from "@notionhq/workers";

const mockedReroute = vi.mocked(rerouteForCondition);
const ctx = {} as CapabilityContext;

const DAY = {
	dayNumber: 2,
	date: "2026-05-18",
	startLocation: "Page, AZ",
	endLocation: "Bryce Canyon, UT",
	stops: [],
	driveTimeMinutes: 165,
	driveTimeWithTrafficMinutes: 180,
	weatherSummary: "ok",
	weatherAlerts: [],
	mapsUrl: "",
};

describe("rerouteForConditionTool (offline)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	it("has the expected shape", () => {
		expect(rerouteForConditionTool.title).toBeTruthy();
		expect(rerouteForConditionTool.description.length).toBeGreaterThan(0);
		expect(typeof rerouteForConditionTool.execute).toBe("function");
	});

	it("parses JSON inputs and returns { ok: true } on success", async () => {
		mockedReroute.mockResolvedValue({
			tripId: "t",
			affectedDay: 2,
			trigger: { source: "nws", severity: "warning", event: "x", description: "x", startsAt: "", endsAt: "", affectedArea: "" },
			oldStop: { id: "1", name: "a", category: "scenic", lat: 0, lng: 0, arriveTime: "", durationMinutes: 0, reason: "x", petFriendly: true },
			newStop: { id: "2", name: "b", category: "scenic", lat: 0, lng: 0, arriveTime: "", durationMinutes: 0, reason: "x", petFriendly: true },
			reasoning: "ok",
			triggeredAt: "2026-05-18T00:00:00Z",
		});
		const result = await rerouteForConditionTool.execute(
			{
				day: JSON.stringify(DAY),
				alert: JSON.stringify({
					source: "nws",
					severity: "warning",
					event: "Severe Thunderstorm Warning",
					description: "",
					startsAt: "",
					endsAt: "",
					affectedArea: "",
				}),
				alternatives: JSON.stringify([]),
			},
			ctx,
		);
		expect(result.ok).toBe(true);
		expect(mockedReroute).toHaveBeenCalledOnce();
	});

	it("returns { ok: false } when day JSON is invalid", async () => {
		const result = await rerouteForConditionTool.execute(
			{ day: "not json", alert: JSON.stringify({}), alternatives: "[]" },
			ctx,
		);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.message).toMatch(/day.*JSON/);
		}
	});

	it("works without alternatives field", async () => {
		mockedReroute.mockResolvedValue({
			tripId: "t",
			affectedDay: 2,
			trigger: { source: "nws", severity: "warning", event: "x", description: "x", startsAt: "", endsAt: "", affectedArea: "" },
			oldStop: { id: "1", name: "a", category: "scenic", lat: 0, lng: 0, arriveTime: "", durationMinutes: 0, reason: "x", petFriendly: true },
			newStop: { id: "2", name: "b", category: "scenic", lat: 0, lng: 0, arriveTime: "", durationMinutes: 0, reason: "x", petFriendly: true },
			reasoning: "ok",
			triggeredAt: "2026-05-18T00:00:00Z",
		});
		const result = await rerouteForConditionTool.execute(
			{
				day: JSON.stringify(DAY),
				alert: JSON.stringify({
					source: "nws",
					severity: "warning",
					event: "x",
					description: "",
					startsAt: "",
					endsAt: "",
					affectedArea: "",
				}),
			},
			ctx,
		);
		expect(result.ok).toBe(true);
		expect(mockedReroute).toHaveBeenCalledWith(
			expect.anything(),
			expect.anything(),
			[],
		);
	});
});
