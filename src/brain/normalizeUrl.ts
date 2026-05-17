export function normalizeUrl(url: string): string {
	if (!url) return url;
	const stripped = url.replace(/\s+/g, "");
	if (/^https?:\/\//i.test(stripped)) return stripped;
	return url;
}
