import { describe, it, expect, vi, beforeEach } from "vitest";
import { SEEDED_BRIEF } from "./fixtures.js";

vi.mock("../../src/brain/anthropic.js", () => ({
	SONNET_MODEL: "claude-sonnet-4-6",
	structuredCallWithUsage: vi.fn(),
}));

import { structuredCallWithUsage } from "../../src/brain/anthropic.js";
import { tripSummary } from "../../src/brain/tripSummary.js";

const mockedCall = vi.mocked(structuredCallWithUsage);

function ok(summary: string) {
	return {
		value: { summary },
		model: "claude-sonnet-4-6",
		tokenUsage: { input: 10, output: 20 },
		attempts: 1,
		usedFallbackModel: false,
	};
}

describe("tripSummary", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("returns the model's summary, trimmed", async () => {
		mockedCall.mockResolvedValue(
			ok("  Paragraph one.\n\nParagraph two.  ") as never,
		);
		const out = await tripSummary(SEEDED_BRIEF);
		expect(out).toBe("Paragraph one.\n\nParagraph two.");
	});

	it("calls Sonnet 4.6 with a summary-only JSON schema", async () => {
		mockedCall.mockResolvedValue(ok("A.\n\nB.") as never);
		await tripSummary(SEEDED_BRIEF);

		expect(mockedCall).toHaveBeenCalledTimes(1);
		const opts = mockedCall.mock.calls[0][0];
		expect(opts.model).toBe("claude-sonnet-4-6");
		expect(opts.functionName).toBe("tripSummary");
		expect(opts.schema).toMatchObject({
			type: "object",
			required: ["summary"],
			properties: { summary: { type: "string" } },
		});
	});

	it("threads concrete trip facts into the user prompt", async () => {
		mockedCall.mockResolvedValue(ok("A.\n\nB.") as never);
		await tripSummary(SEEDED_BRIEF);

		const user = mockedCall.mock.calls[0][0].user;
		expect(user).toContain(SEEDED_BRIEF.title);
		expect(user).toContain(SEEDED_BRIEF.startDate);
		expect(user).toContain(SEEDED_BRIEF.endDate);
		expect(user).toContain("Varun");
		expect(user).toContain("Buddy");
		expect(user).toContain("Bryce Canyon, UT");
	});

	it("asks for concierge tone and exactly two paragraphs", async () => {
		mockedCall.mockResolvedValue(ok("A.\n\nB.") as never);
		await tripSummary(SEEDED_BRIEF);
		const system = mockedCall.mock.calls[0][0].system.toLowerCase();
		expect(system).toContain("concierge");
		expect(system).toMatch(/two paragraphs/);
	});

	it("propagates model failures (caller decides how to degrade)", async () => {
		mockedCall.mockRejectedValue(new Error("Anthropic 529"));
		await expect(tripSummary(SEEDED_BRIEF)).rejects.toThrow(/Anthropic 529/);
	});
});
