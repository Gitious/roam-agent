import { describe, it, expect } from "vitest";
import { normalizeUrl } from "../../src/brain/normalizeUrl.js";

describe("normalizeUrl", () => {
	it("strips internal whitespace from URLs that already look like URLs", () => {
		expect(normalizeUrl("h ttp s://maps.go ogle.com/m aps/")).toBe(
			"https://maps.google.com/maps/",
		);
	});

	it("leaves clean URLs unchanged", () => {
		expect(normalizeUrl("https://maps.google.com/?q=Page+AZ")).toBe(
			"https://maps.google.com/?q=Page+AZ",
		);
	});

	it("leaves the empty string unchanged", () => {
		expect(normalizeUrl("")).toBe("");
	});

	it("does not strip whitespace from non-URL strings", () => {
		expect(normalizeUrl("not a url")).toBe("not a url");
	});
});
