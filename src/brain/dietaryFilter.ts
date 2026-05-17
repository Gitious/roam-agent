import type { RestaurantPick, Dietary } from "../shared/types.js";

const VEGETARIAN_BLOCK_RE =
	/\b(steak\s*house|bbq|barbecue|smoke\s*house|chop\s*house|prime\s+(?:steak|cut|rib|grill)|butcher\s+(?:shop|house)|churrascaria|burger\s+joint|fried\s+chicken|seafood\s+(?:house|joint|spot)|oyster\s+(?:house|bar)|carnitas|brazilian\s+(?:steak|grill))\b/i;

const HALAL_BLOCK_RE = /\b(pork|bacon|ham\b)/i;
const KOSHER_BLOCK_RE =
	/\b(pork|bacon|ham\b|shellfish|shrimp|lobster|crab|oyster|clam)/i;

function isVegetarianUnsafe(blob: string): boolean {
	return VEGETARIAN_BLOCK_RE.test(blob);
}

export function filterDietarySafe(
	picks: RestaurantPick[],
	dietary: Dietary[],
): RestaurantPick[] {
	const needsVeg =
		dietary.includes("vegetarian") || dietary.includes("vegan");
	const needsHalal = dietary.includes("halal");
	const needsKosher = dietary.includes("kosher");
	if (!needsVeg && !needsHalal && !needsKosher) return picks;

	return picks.filter((p) => {
		const blob = `${p.name} ${p.whyWePickedIt}`;
		if (needsVeg && isVegetarianUnsafe(blob)) return false;
		if (needsHalal && HALAL_BLOCK_RE.test(blob)) return false;
		if (needsKosher && KOSHER_BLOCK_RE.test(blob)) return false;
		return true;
	});
}
