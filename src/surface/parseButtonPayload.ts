/**
 * Parses the Trip page ID out of a Notion "Plan Trip" button webhook payload.
 *
 * The real captured shape (seed/button_payload_capture.json) is:
 *
 *   {
 *     "source": { "type": "automation", ... },
 *     "data": { "object": "page", "id": "<trip page id>", "parent": {...}, ... }
 *   }
 *
 * so the page ID lives at `body.data.id`. Notion has shipped several
 * button/automation payload shapes over time, so this parser walks a
 * prioritized list of fallbacks and never throws — it returns `null`
 * when no plausible page ID can be found, leaving the caller to log and
 * return 200.
 */

const RAW_NOTION_ID = /[0-9a-f]{32}/i;
const DASHED_NOTION_ID =
	/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalize a 32-hex (dashed or undashed) string to canonical dashed lowercase. */
function normalizeNotionId(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();

	const dashed = trimmed.match(DASHED_NOTION_ID);
	if (dashed) return dashed[0].toLowerCase();

	const raw = trimmed.replace(/-/g, "").match(RAW_NOTION_ID);
	if (raw) {
		const h = raw[0].toLowerCase();
		return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
	}
	return null;
}

/** Pull `.id` off a value if it is a record, else treat the value itself as an id. */
function idFrom(value: unknown): string | null {
	if (isRecord(value)) return normalizeNotionId(value.id);
	return normalizeNotionId(value);
}

/**
 * Best-effort scan of a Notion `properties` map for something that points at
 * a page: a relation's first related id, or a rich_text/title/formula/rollup
 * whose plain text is a Notion ID.
 */
function idFromProperties(properties: unknown): string | null {
	if (!isRecord(properties)) return null;

	for (const prop of Object.values(properties)) {
		if (!isRecord(prop)) {
			const direct = normalizeNotionId(prop);
			if (direct) return direct;
			continue;
		}

		// Relation property: [{ id }, ...]
		if (Array.isArray(prop.relation) && prop.relation.length > 0) {
			const relId = idFrom(prop.relation[0]);
			if (relId) return relId;
		}

		// rich_text / title: [{ plain_text }, ...]
		for (const key of ["rich_text", "title"] as const) {
			const arr = prop[key];
			if (Array.isArray(arr)) {
				for (const token of arr) {
					if (isRecord(token)) {
						const fromPlain = normalizeNotionId(token.plain_text);
						if (fromPlain) return fromPlain;
					}
				}
			}
		}

		// formula / rollup string outputs
		for (const key of ["formula", "rollup"] as const) {
			const sub = prop[key];
			if (isRecord(sub)) {
				const fromSub = normalizeNotionId(sub.string ?? sub.value);
				if (fromSub) return fromSub;
			}
		}

		// Bare string-valued property
		const bare = normalizeNotionId(prop.string ?? prop.value);
		if (bare) return bare;
	}
	return null;
}

/**
 * Extract the Trip page ID from a Plan Trip button / automation webhook body.
 * Returns a canonical dashed lowercase Notion ID, or `null` if none found.
 */
export function parseTripPageId(body: unknown): string | null {
	if (!isRecord(body)) return null;

	const data = isRecord(body.data) ? body.data : undefined;
	const page = isRecord(body.page) ? body.page : undefined;
	const entity = isRecord(body.entity) ? body.entity : undefined;
	const dataEntity =
		data && isRecord(data.entity)
			? (data.entity as Record<string, unknown>)
			: undefined;
	const dataPage =
		data && isRecord(data.page) ? (data.page as Record<string, unknown>) : undefined;
	const bodyObject = typeof body.object === "string" ? body.object : "";
	const dataObject = typeof data?.object === "string" ? data.object : "";
	const entityObject = typeof entity?.object === "string" ? entity.object : "";

	// Ordered fallbacks, most-specific real shape first.
	const candidates: unknown[] = [
		dataObject === "page" ? data?.id : undefined, // real captured shape: body.data.id
		entityObject === "page" ? entity?.id : undefined,
		dataEntity?.id,
		page?.id, // body.page.id
		dataPage?.id, // body.data.page.id
		bodyObject === "page" ? body.id : undefined, // flat PageObjectResponse-like body
		body.pageId,
		body.page_id,
		data?.pageId,
		data?.page_id,
		body.tripId,
		body.trip_id,
	];

	for (const candidate of candidates) {
		const id = normalizeNotionId(candidate);
		if (id) return id;
	}

	// Last resort: scan properties maps for an embedded page id.
	return (
		idFromProperties(data?.properties) ??
		idFromProperties(body.properties) ??
		idFromProperties(dataPage?.properties) ??
		null
	);
}
