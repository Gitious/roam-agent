import { describe, it, expect } from "vitest";
import { getSchema, type SchemaBuilder } from "@notionhq/workers/schema-builder";
import { planTripTool } from "../../src/tools/planTripTool.js";
import { rerouteForConditionTool } from "../../src/tools/rerouteForConditionTool.js";
import { packingListForTool } from "../../src/tools/packingListForTool.js";
import { scenicDetoursTool } from "../../src/tools/scenicDetoursTool.js";
import { restaurantsForTool } from "../../src/tools/restaurantsForTool.js";
import { ROAM_AGENT_TOOL_KEYS } from "../../src/tools/index.js";

const TOOLS = [
	{ key: "planTrip", config: planTripTool },
	{ key: "rerouteForCondition", config: rerouteForConditionTool },
	{ key: "packingListFor", config: packingListForTool },
	{ key: "scenicDetours", config: scenicDetoursTool },
	{ key: "restaurantsFor", config: restaurantsForTool },
] as const;

describe("tool schemas (offline)", () => {
	it("exports exactly 5 capability keys matching the tool list", () => {
		expect(ROAM_AGENT_TOOL_KEYS.length).toBe(5);
		for (const t of TOOLS) {
			expect(ROAM_AGENT_TOOL_KEYS).toContain(t.key);
		}
	});

	it("every tool has a non-empty title, description, schema, execute", () => {
		for (const t of TOOLS) {
			expect(t.config.title.length).toBeGreaterThan(0);
			expect(t.config.description.length).toBeGreaterThan(20);
			expect(t.config.schema).toBeDefined();
			expect(typeof t.config.execute).toBe("function");
		}
	});

	it("every schema serializes to JSONSchema with required, properties, additionalProperties:false", () => {
		for (const t of TOOLS) {
			const json = getSchema(
				t.config.schema as SchemaBuilder<unknown>,
			) as Record<string, unknown>;
			expect(json.type).toBe("object");
			expect(json.properties).toBeDefined();
			expect(Array.isArray(json.required)).toBe(true);
			expect(json.additionalProperties).toBe(false);
		}
	});
});
