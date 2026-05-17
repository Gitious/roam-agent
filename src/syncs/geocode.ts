/**
 * Tiny static gazetteer. The Trips DB stores Origin/Destinations as text
 * (no coordinates), but the weather APIs need lat/lng. This resolves the
 * place names that appear in seeded/demo trips. Unknown names return null
 * and are skipped (logged) rather than guessed.
 */

export interface LatLng {
	lat: number;
	lng: number;
}

const GAZETTEER: Array<{ match: string; lat: number; lng: number }> = [
	{ match: "san francisco", lat: 37.7749, lng: -122.4194 },
	{ match: "page", lat: 36.9147, lng: -111.4558 },
	{ match: "bryce canyon", lat: 37.593, lng: -112.1871 },
	{ match: "bryce", lat: 37.593, lng: -112.1871 },
	{ match: "kanab", lat: 37.0475, lng: -112.5263 },
	{ match: "zion", lat: 37.2982, lng: -113.0263 },
	{ match: "las vegas", lat: 36.1699, lng: -115.1398 },
	{ match: "seattle", lat: 47.6062, lng: -122.3321 },
	{ match: "portland", lat: 45.5152, lng: -122.6784 },
	{ match: "eugene", lat: 44.0521, lng: -123.0868 },
	{ match: "redwood", lat: 41.2132, lng: -124.0046 },
	{ match: "mendocino", lat: 39.3076, lng: -123.7997 },
	{ match: "los angeles", lat: 34.0522, lng: -118.2437 },
	{ match: "joshua tree", lat: 33.8734, lng: -115.901 },
];

export function geocode(name: string | undefined | null): LatLng | null {
	if (!name) return null;
	const n = name.toLowerCase();
	for (const g of GAZETTEER) {
		if (n.includes(g.match)) return { lat: g.lat, lng: g.lng };
	}
	return null;
}

/** Round to 3 dp (~110 m) for stable forecast keys / dedupe. */
export function pointKey(p: LatLng): string {
	return `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
}
