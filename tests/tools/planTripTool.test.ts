import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../src/brain/planTrip.js", () => ({
	planTrip: vi.fn(),
}));
vi.mock("../../src/tools/parseTripPage.js", () => ({
	parseTripPage: vi.fn(),
}));

import { planTripTool } from "../../src/tools/planTripTool.js";
import { planTrip } from "../../src/brain/planTrip.js";
import { parseTripPage } from "../../src/tools/parseTripPage.js";
import type { CapabilityContext } from "@notionhq/workers";

const mockedPlanTrip = vi.mocked(planTrip);
const mockedParse = vi.mocked(parseTripPage);

function makeCtx(): CapabilityContext {
	return {
		notion: {
			pages: { retrieve: vi.fn().mockResolvedValue({ id: "page-1" }) },
		} as unknown as CapabilityContext["notion"],
	};
}

describe("planTripTool (offline)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	it("has title, description, schema, execute", () => {
		expect(planTripTool.title).toBeTruthy();
		expect(planTripTool.description.length).toBeGreaterThan(0);
		expect(planTripTool.schema).toBeDefined();
		expect(typeof planTripTool.execute).toBe("function");
	});

	it("returns { ok: true, data } when planTrip succeeds", async () => {
		mockedParse.mockReturnValue({ id: "trip-1" } as never);
		mockedPlanTrip.mockResolvedValue({
			days: [],
			packingLists: [],
			restaurants: [],
		});
		const result = await planTripTool.execute({ tripId: "page-1" }, makeCtx());
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.data).toEqual({ days: [], packingLists: [], restaurants: [] });
		}
		expect(mockedParse).toHaveBeenCalledWith({ id: "page-1" });
		expect(mockedPlanTrip).toHaveBeenCalled();
	});

	it("returns { ok: false, error } when planTrip throws", async () => {
		mockedParse.mockReturnValue({ id: "trip-1" } as never);
		mockedPlanTrip.mockRejectedValue(new Error("Anthropic 500"));
		const result = await planTripTool.execute({ tripId: "page-1" }, makeCtx());
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.message).toBe("Anthropic 500");
			expect(result.error.functionName).toBe("planTripTool");
		}
	});

	it("returns { ok: false, error } when page retrieval throws", async () => {
		const ctx = {
			notion: {
				pages: { retrieve: vi.fn().mockRejectedValue(new Error("Not found")) },
			} as unknown as CapabilityContext["notion"],
		};
		const result = await planTripTool.execute({ tripId: "missing" }, ctx);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.message).toBe("Not found");
		}
	});
});
