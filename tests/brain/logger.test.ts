import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { startTimer, logWarn, logRetry } from "../../src/brain/logger.js";

describe("logger (offline)", () => {
	let logs: string[];
	let spy: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		logs = [];
		delete process.env.ROAM_LOG_SILENT;
		spy = vi.spyOn(console, "log").mockImplementation((msg: unknown) => {
			logs.push(String(msg));
		});
	});

	afterEach(() => {
		spy.mockRestore();
	});

	it("emits a start event then an end event with durationMs", async () => {
		const t = startTimer("testFn", { inputSize: 3 });
		await new Promise((r) => setTimeout(r, 5));
		t.end({ tokenUsage: { input: 100, output: 50 } });

		expect(logs.length).toBe(2);
		const start = JSON.parse(logs[0]) as Record<string, unknown>;
		const end = JSON.parse(logs[1]) as Record<string, unknown>;

		expect(start.phase).toBe("start");
		expect(start.functionName).toBe("testFn");
		expect(start.inputSize).toBe(3);
		expect(start.cacheHit).toBe(false);
		expect(typeof start.at).toBe("string");

		expect(end.phase).toBe("end");
		expect(end.functionName).toBe("testFn");
		expect(typeof end.durationMs).toBe("number");
		expect((end.durationMs as number) >= 0).toBe(true);
		expect(end.tokenUsage).toEqual({ input: 100, output: 50 });
	});

	it("emits an error event with name and message", () => {
		const t = startTimer("failingFn");
		t.error(new Error("boom"));
		const err = JSON.parse(logs[1]) as Record<string, unknown>;
		expect(err.phase).toBe("error");
		expect(err.functionName).toBe("failingFn");
		const e = err.error as { name: string; message: string };
		expect(e.message).toBe("boom");
	});

	it("logWarn and logRetry emit structured events", () => {
		logWarn("fn", "something soft failed", { detail: "x" });
		logRetry("fn", 1, "malformed JSON");
		const warn = JSON.parse(logs[0]) as Record<string, unknown>;
		const retry = JSON.parse(logs[1]) as Record<string, unknown>;
		expect(warn.phase).toBe("warn");
		expect(warn.functionName).toBe("fn");
		expect(warn.message).toBe("something soft failed");
		expect(retry.phase).toBe("retry");
		expect(retry.attempt).toBe(1);
		expect(retry.reason).toBe("malformed JSON");
	});

	it("respects ROAM_LOG_SILENT=1", () => {
		process.env.ROAM_LOG_SILENT = "1";
		const t = startTimer("silent");
		t.end();
		expect(logs.length).toBe(0);
		delete process.env.ROAM_LOG_SILENT;
	});
});
