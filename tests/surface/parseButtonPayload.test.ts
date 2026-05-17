import { describe, it, expect } from "vitest";
import { parseTripPageId } from "../../src/surface/parseButtonPayload.js";
import capture from "../../seed/button_payload_capture.json";

const REAL_ID = "0f685b84-d861-4bcd-b320-b461c9533e12";

describe("parseTripPageId", () => {
	it("parses the real captured button payload (body.data.id)", () => {
		expect(parseTripPageId(capture)).toBe(REAL_ID);
	});

	it("fallback: flat page object body.id", () => {
		expect(parseTripPageId({ object: "page", id: REAL_ID })).toBe(REAL_ID);
	});

	it("prefers entity page id over a top-level webhook event id", () => {
		const eventId = "11111111-1111-4111-8111-111111111111";
		expect(
			parseTripPageId({
				id: eventId,
				entity: { object: "page", id: REAL_ID },
			}),
		).toBe(REAL_ID);
	});

	it("fallback: body.page.id", () => {
		expect(parseTripPageId({ page: { id: REAL_ID } })).toBe(REAL_ID);
	});

	it("fallback: body.data.id", () => {
		expect(parseTripPageId({ data: { object: "page", id: REAL_ID } })).toBe(
			REAL_ID,
		);
	});

	it("fallback: body.data.page.id", () => {
		expect(parseTripPageId({ data: { page: { id: REAL_ID } } })).toBe(REAL_ID);
	});

	it("fallback: body.pageId / body.page_id / body.tripId", () => {
		expect(parseTripPageId({ pageId: REAL_ID })).toBe(REAL_ID);
		expect(parseTripPageId({ page_id: REAL_ID })).toBe(REAL_ID);
		expect(parseTripPageId({ tripId: REAL_ID })).toBe(REAL_ID);
	});

	it("fallback: properties relation reference", () => {
		const body = {
			data: {
				properties: {
					Trip: { type: "relation", relation: [{ id: REAL_ID }] },
				},
			},
		};
		expect(parseTripPageId(body)).toBe(REAL_ID);
	});

	it("fallback: properties rich_text containing an id", () => {
		const body = {
			properties: {
				"Trip ID": {
					type: "rich_text",
					rich_text: [{ plain_text: REAL_ID }],
				},
			},
		};
		expect(parseTripPageId(body)).toBe(REAL_ID);
	});

	it("normalizes an undashed 32-hex id to canonical dashed lowercase", () => {
		expect(
			parseTripPageId({
				object: "page",
				id: "0F685B84D8614BCDB320B461C9533E12",
			}),
		).toBe(REAL_ID);
	});

	it("returns null for malformed / missing payloads (never throws)", () => {
		expect(parseTripPageId(null)).toBeNull();
		expect(parseTripPageId(undefined)).toBeNull();
		expect(parseTripPageId("not-json")).toBeNull();
		expect(parseTripPageId(42)).toBeNull();
		expect(parseTripPageId([])).toBeNull();
		expect(parseTripPageId({})).toBeNull();
		expect(parseTripPageId({ id: "not-a-uuid" })).toBeNull();
		expect(parseTripPageId({ data: { id: 12345 } })).toBeNull();
	});

	it("prefers data.id over a stray non-id body.id", () => {
		expect(
			parseTripPageId({ id: "garbage", data: { object: "page", id: REAL_ID } }),
		).toBe(REAL_ID);
	});
});
