import { describe, it, expect } from "vitest";
import {
	restaurantCardBlocks,
	isRenderableUrl,
} from "../../src/shared/notion-client.js";
import { RESTAURANTS_FOR_SCHEMA } from "../../src/brain/schemas.js";
import type { RestaurantPick } from "../../src/shared/types.js";

const base: RestaurantPick = {
	name: "Sego",
	rating: 4.6,
	reviewCount: 210,
	dietaryFlags: ["vegetarian", "gluten_free"],
	whyWePickedIt: "Reviewers rave about the seasonal tasting menu.",
	address: "190 N 300 W, Kanab, UT",
	mapsUrl: "https://maps.google.com/?q=Sego+Kanab",
};

function types(blocks: Array<Record<string, unknown>>): string[] {
	return blocks.map((b) => b.type as string);
}

describe("isRenderableUrl", () => {
	it("accepts http(s) URLs only", () => {
		expect(isRenderableUrl("https://images.unsplash.com/photo-1.jpg")).toBe(
			true,
		);
		expect(isRenderableUrl("http://example.com/a.png")).toBe(true);
	});
	it("rejects empty, undefined, and non-http schemes", () => {
		expect(isRenderableUrl(undefined)).toBe(false);
		expect(isRenderableUrl("")).toBe(false);
		expect(isRenderableUrl("not a url")).toBe(false);
		expect(isRenderableUrl("ftp://h/x")).toBe(false);
		expect(isRenderableUrl("javascript:alert(1)")).toBe(false);
	});
});

describe("restaurantCardBlocks", () => {
	it("renders a backward-safe card when only legacy fields are present", () => {
		const blocks = restaurantCardBlocks(base);
		const t = types(blocks);
		expect(t).not.toContain("image"); // no photoUrl -> no image block
		expect(t).toContain("heading_3");
		expect(t).toContain("paragraph"); // rationale + info line
		// No menu bullets, no quote when those fields are absent.
		expect(t).not.toContain("bulleted_list_item");
		expect(t).not.toContain("quote");

		const heading = blocks.find((b) => b.type === "heading_3") as {
			heading_3: { rich_text: Array<{ text: { content: string } }> };
		};
		expect(heading.heading_3.rich_text[0].text.content).toContain("Sego");
		expect(heading.heading_3.rich_text[0].text.content).toContain("⭐ 4.6");
	});

	it("renders the full magazine card with image, quote, menu, and info line", () => {
		const rich: RestaurantPick = {
			...base,
			photoUrl: "https://images.unsplash.com/photo-rest.jpg",
			redditQuote: "best GF pasta in southern Utah",
			menuItems: ["Wild mushroom risotto", "GF tagliatelle"],
			hours: "Tue-Sat 5-9pm",
			bookingUrl: "https://resy.com/sego",
		};
		const blocks = restaurantCardBlocks(rich);
		const t = types(blocks);

		expect(t[0]).toBe("image");
		const img = blocks[0] as {
			image: { type: string; external: { url: string } };
		};
		expect(img.image.type).toBe("external");
		expect(img.image.external.url).toBe(
			"https://images.unsplash.com/photo-rest.jpg",
		);

		expect(t).toContain("quote");
		expect(t.filter((x) => x === "bulleted_list_item")).toHaveLength(2);

		// Info line carries address, hours, and linked Book + Map.
		const info = blocks[blocks.length - 1] as {
			paragraph: {
				rich_text: Array<{ text: { content: string; link?: { url: string } } }>;
			};
		};
		const flat = info.paragraph.rich_text.map((s) => s.text);
		const text = flat.map((s) => s.content).join("");
		expect(text).toContain("190 N 300 W");
		expect(text).toContain("Tue-Sat 5-9pm");
		const links = flat.filter((s) => s.link).map((s) => s.link!.url);
		expect(links).toContain("https://resy.com/sego");
		expect(links).toContain("https://maps.google.com/?q=Sego+Kanab");
	});

	it("drops a hallucinated/invalid photoUrl instead of emitting a bad image block", () => {
		const bad = { ...base, photoUrl: "definitely not a url" };
		const blocks = restaurantCardBlocks(bad);
		expect(types(blocks)).not.toContain("image");
		expect(types(blocks)).toContain("heading_3"); // rest still renders
	});

	it("ignores an empty menuItems array", () => {
		const blocks = restaurantCardBlocks({ ...base, menuItems: [] });
		expect(types(blocks)).not.toContain("bulleted_list_item");
	});
});

describe("RESTAURANT_PICK_SCHEMA rich fields", () => {
	const pick = (
		RESTAURANTS_FOR_SCHEMA.properties.picks as {
			items: {
				properties: Record<string, unknown>;
				required: string[];
				additionalProperties: boolean;
			};
		}
	).items;

	it("exposes the new optional rich fields", () => {
		for (const f of ["photoUrl", "menuItems", "hours", "bookingUrl"]) {
			expect(pick.properties).toHaveProperty(f);
		}
		// maxItems removed: Anthropic structured-output schema rejects it
		// (the prompt asks for 2-3 dishes; the model self-limits).
		expect(pick.properties.menuItems).toMatchObject({
			type: "array",
			items: { type: "string" },
		});
	});

	it("keeps the rich fields optional and the object closed", () => {
		for (const f of ["photoUrl", "menuItems", "hours", "bookingUrl"]) {
			expect(pick.required).not.toContain(f);
		}
		expect(pick.additionalProperties).toBe(false);
		// Legacy required contract is unchanged.
		expect(pick.required).toEqual(
			expect.arrayContaining([
				"name",
				"rating",
				"reviewCount",
				"dietaryFlags",
				"whyWePickedIt",
				"address",
				"mapsUrl",
			]),
		);
	});
});
