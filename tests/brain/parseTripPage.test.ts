import { describe, it, expect } from "vitest";
import { parseTripPage } from "../../src/tools/parseTripPage.js";

function richText(text: string) {
	return [
		{
			type: "text" as const,
			text: { content: text, link: null },
			annotations: {
				bold: false,
				italic: false,
				strikethrough: false,
				underline: false,
				code: false,
				color: "default" as const,
			},
			plain_text: text,
			href: null,
		},
	];
}

function makePage(
	properties: Record<string, unknown>,
): Record<string, unknown> {
	return {
		object: "page",
		id: "trip-page-123",
		created_time: "2026-05-01T00:00:00.000Z",
		last_edited_time: "2026-05-01T00:00:00.000Z",
		properties,
	};
}

describe("parseTripPage", () => {
	it("parses a minimal trip page with title, dates, and multi-selects", () => {
		const page = makePage({
			Name: { id: "1", type: "title", title: richText("SF to Bryce") },
			"Start Date": {
				id: "2",
				type: "date",
				date: { start: "2026-05-17", end: "2026-05-19" },
			},
			"End Date": {
				id: "3",
				type: "date",
				date: { start: "2026-05-19", end: null },
			},
			Destinations: {
				id: "4",
				type: "multi_select",
				multi_select: [
					{ id: "a", name: "Page, AZ", color: "blue" },
					{ id: "b", name: "Bryce Canyon, UT", color: "red" },
				],
			},
			Dietary: {
				id: "5",
				type: "multi_select",
				multi_select: [
					{ id: "c", name: "vegetarian", color: "green" },
					{ id: "d", name: "gluten_free", color: "yellow" },
				],
			},
			Interests: {
				id: "6",
				type: "multi_select",
				multi_select: [
					{ id: "e", name: "hiking", color: "default" },
				],
			},
			Origin: { id: "7", type: "rich_text", rich_text: richText("San Francisco, CA") },
			Travelers: { id: "8", type: "rich_text", rich_text: richText("Varun, Iman") },
			Pets: { id: "9", type: "rich_text", rich_text: [] },
			Transport: {
				id: "10",
				type: "select",
				select: { id: "f", name: "car", color: "default" },
			},
		});

		const brief = parseTripPage(page);
		expect(brief.id).toBe("trip-page-123");
		expect(brief.title).toBe("SF to Bryce");
		expect(brief.startDate).toBe("2026-05-17");
		expect(brief.endDate).toBe("2026-05-19");
		expect(brief.destinations.map((d) => d.name)).toEqual([
			"Page, AZ",
			"Bryce Canyon, UT",
		]);
		expect(brief.dietary).toEqual(["vegetarian", "gluten_free"]);
		expect(brief.interests).toEqual(["hiking"]);
		expect(brief.origin.name).toBe("San Francisco, CA");
		expect(brief.travelers).toEqual([{ name: "Varun" }, { name: "Iman" }]);
		expect(brief.pets).toEqual([]);
		expect(brief.transportMode).toBe("car");
	});

	it("parses a JSON-encoded travelers and pets field", () => {
		const page = makePage({
			Name: { id: "1", type: "title", title: richText("Trip") },
			"Start Date": { id: "2", type: "date", date: { start: "2026-05-17", end: null } },
			Travelers: {
				id: "3",
				type: "rich_text",
				rich_text: richText(
					'[{"name":"Varun","dietary":["vegetarian"]}]',
				),
			},
			Pets: {
				id: "4",
				type: "rich_text",
				rich_text: richText(
					'[{"name":"Buddy","species":"dog","breed":"Golden","weightLb":40}]',
				),
			},
		});
		const brief = parseTripPage(page);
		expect(brief.travelers).toEqual([
			{ name: "Varun", dietary: ["vegetarian"] },
		]);
		expect(brief.pets[0]).toMatchObject({
			name: "Buddy",
			species: "dog",
			breed: "Golden",
			weightLb: 40,
		});
	});

	it("falls back to defaults when properties are missing", () => {
		const page = makePage({
			Name: { id: "1", type: "title", title: richText("Tiny") },
		});
		const brief = parseTripPage(page);
		expect(brief.title).toBe("Tiny");
		expect(brief.startDate).toBe("");
		expect(brief.destinations).toEqual([]);
		expect(brief.dietary).toEqual([]);
		expect(brief.transportMode).toBe("car");
	});

	it("throws on non-page input", () => {
		expect(() => parseTripPage({ object: "not-a-page" })).toThrow();
	});
});
