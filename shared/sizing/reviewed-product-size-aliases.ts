import { createClosedStringLookup } from "../kernel/closed-string-lookup";

/**
 * Reviewed product-scoped size aliases that change the size token itself
 * (apparel comparison class or device fit).
 *
 * This is deliberately separate from
 * `PRODUCT_SCOPED_SIZE_NORMALIZATION_RULES` in `size-normalization-registry.ts`:
 * that registry names opaque supplier selector identities for one listing
 * (choice identity), while these rules translate a reviewed label into the
 * shared apparel/device-fit namespace. Keep a new rule in the table its
 * evidence belongs to instead of mixing the two mechanisms.
 */
type ReviewedProductSizeAliasClass = "apparel" | "device-fit";

type ReviewedProductSizeAliasRule = {
	readonly sizeClass: ReviewedProductSizeAliasClass;
	readonly supplierId: string;
	readonly model: string;
	/** Where the labels and their reading were reviewed. */
	readonly evidence: string;
	/** Observed supplier labels; the aliases translate only these. */
	readonly supportedLabels: readonly string[];
	/**
	 * Keyed by the label after this rule class's normalization: apparel keys are
	 * the trimmed, lowercased label; device-fit keys are
	 * `normalizeReviewedIphoneCompatibilityLabel` output.
	 */
	readonly aliases: Readonly<Record<string, string>>;
	readonly categorySlug?: string;
	/**
	 * The inline rule this replaces also required this exact supplier. Rules
	 * without it keep their product-id-only guard.
	 */
	readonly requiresSupplierMatch?: boolean;
};

const youthLabels = {
	"XS / 3-4": "YXS", "S / 5-6": "YS", "M / 7-8": "YM", "L / 9-11": "YL", "XL / 12-13": "YXL",
};

function dualYouthSizes(
	supplierId: "inkthreadable" | "twofifteen",
	model: string,
	categorySlug: string,
	includeXs: boolean,
): ReviewedProductSizeAliasRule {
	const labels = Object.entries(youthLabels).filter(([label]) => includeXs || !label.startsWith("XS "));
	return {
		sizeClass: "apparel", supplierId, model, categorySlug, requiresSupplierMatch: true,
		evidence: "ProductVariant.size on the exact youth blank, docs/research/2026-12-29-supplier-default-price-gaps.md",
		supportedLabels: labels.map(([label]) => label),
		aliases: Object.fromEntries(labels.map(([label, letter]) => [label.toLowerCase(), letter])),
	};
}

function latCurvySizes(model: string): ReviewedProductSizeAliasRule {
	return {
		sizeClass: "apparel", supplierId: "printmelon", model, requiresSupplierMatch: true,
		evidence:
			"LAT Curvy 1-4 (14/16-26/28) in Print Melon's spec sheets measures 28.5/29.5/30.5/31.5 in long and 23/24/25/27 in wide, the lengths printify:1751 (LAT 3816) publishes for XL/2XL/3XL/4XL",
		supportedLabels: ["1 - 14/16", "2 - 18/20", "3 - 22/24", "4 - 26/28"],
		aliases: { "1 - 14/16": "XL", "2 - 18/20": "2XL", "3 - 22/24": "3XL", "4 - 26/28": "4XL" },
	};
}

export const REVIEWED_PRODUCT_SIZE_ALIAS_RULES = {
	"printmelon:427": latCurvySizes("3816"),
	"inkthreadable:50260185": {
		sizeClass: "apparel",
		supplierId: "inkthreadable",
		model: "AS-5620",
		evidence:
			"https://ascolour.co.uk/active-shorts-18-5620/ and https://ascolour.com/active-shorts-18-5620/ — manufacturer 5620 nominal columns 30–40 match the retained Waist selectors; docs/research/2026-11-12-new-supplier-option-normalization.md",
		supportedLabels: ["Waist 30", "Waist 32", "Waist 34", "Waist 36", "Waist 38", "Waist 40"],
		aliases: { "waist 30": "30", "waist 32": "32", "waist 34": "34", "waist 36": "36", "waist 38": "38", "waist 40": "40" },
		categorySlug: "shorts",
		requiresSupplierMatch: true,
	},
	"inkthreadable:50783855": {
		sizeClass: "apparel",
		supplierId: "inkthreadable",
		model: "AS-5983",
		evidence:
			"https://ascolour.co.uk/mens-canvas-shorts/ and https://ascolour.com/mens-canvas-shorts/ — manufacturer 5983 nominal columns 28/30/32/34/36/40 match the retained Waist selectors; docs/research/2026-11-12-new-supplier-option-normalization.md",
		supportedLabels: ["Waist 28", "Waist 30", "Waist 32", "Waist 34", "Waist 36", "Waist 40"],
		aliases: { "waist 28": "28", "waist 30": "30", "waist 32": "32", "waist 34": "34", "waist 36": "36", "waist 40": "40" },
		categorySlug: "shorts",
		requiresSupplierMatch: true,
	},
	"inkthreadable:2296290": dualYouthSizes("inkthreadable", "JH001J", "hoodies", true),
	"inkthreadable:2301293": dualYouthSizes("inkthreadable", "64000B", "t-shirts", true),
	"inkthreadable:44191886": dualYouthSizes("inkthreadable", "5000B", "t-shirts", true),
	"twofifteen:2296289": dualYouthSizes("twofifteen", "JH030J", "sweatshirts", true),
	"twofifteen:2296290": dualYouthSizes("twofifteen", "JH001J", "hoodies", false),
	"twofifteen:2301293": dualYouthSizes("twofifteen", "64000B", "t-shirts", true),
	"twofifteen:44312146": dualYouthSizes("twofifteen", "5000B", "t-shirts", false),
	"inkthreadable:15078803": {
		sizeClass: "apparel",
		supplierId: "inkthreadable",
		model: "JH030J",
		evidence:
			"https://awdis.com/products/kids-awdis-sweat-jh030j/ — XS (3-4yrs) through XL (12-13yrs), matching the retained supplier guide measurements; docs/research/2026-11-12-new-supplier-option-normalization.md",
		supportedLabels: ["XS / 3-4", "S / 5-6", "M / 7-8", "L / 9-11", "XL / 12-13"],
		aliases: { "xs / 3-4": "YXS", "s / 5-6": "YS", "m / 7-8": "YM", "l / 9-11": "YL", "xl / 12-13": "YXL" },
		categorySlug: "sweatshirts",
		requiresSupplierMatch: true,
	},
	"printify:1318": {
		sizeClass: "apparel",
		supplierId: "printify",
		model: "2000T",
		evidence:
			"https://printify.com/app/products/1318/gildan/unisex-ultra-cotton-tall-t-shirt — model 2000T, titled Tall; options read XL/2XL/3XL",
		supportedLabels: ["XL", "2XL", "3XL"],
		aliases: { xl: "XLT", "2xl": "2XLT", "3xl": "3XLT" },
	},
	"printify:1617": {
		sizeClass: "apparel",
		supplierId: "printify",
		model: "3036",
		evidence:
			"https://ascolour.com/kids-relax-hood-3036/ size guide lists only 2, 4 and 6; its size 6 (16.5 in wide, 18.5 in long) is the Printify guide's 6T (419.1 x 469.9 mm)",
		supportedLabels: ["2T", "4T", "6T"],
		aliases: { "6t": "6Y" },
		requiresSupplierMatch: true,
	},
	"printify:4196": {
		sizeClass: "apparel",
		supplierId: "printify",
		model: "CSJ504",
		evidence:
			"https://printify.com/app/products/4196/cornerstone/ansi-107-class-3-rain-jacket — CSJ504 guide matches 2/3XL and 4/5XL to the 2/3X and 4/5X options under jackets",
		supportedLabels: ["2/3X", "4/5X"],
		aliases: { "2/3x": "2XL/3XL", "4/5x": "4XL/5XL" },
		categorySlug: "jackets",
	},
	"prodigi:lat-apparel-6101": {
		sizeClass: "apparel",
		supplierId: "prodigi",
		model: "6101",
		evidence:
			"https://www.prodigi.com/products/kids-clothing/kids-t-shirts/lat-apparel-6101/, sizing table prints S (6-8Y), M (9-10Y), L (11-12Y); widths 381/432/457 mm match LAT 6101 S/M/L",
		supportedLabels: ["6-8 Years", "9-10 Years", "11-12 Years"],
		aliases: { "6-8 years": "YS", "9-10 years": "YM", "11-12 years": "YL" },
		categorySlug: "t-shirts",
		requiresSupplierMatch: true,
	},
	"printful:181": {
		sizeClass: "device-fit",
		supplierId: "printful",
		model: "Clear Case for iPhone",
		evidence:
			"Printful Clear Case for iPhone® (printful:181): the bare iPhone SE compatibility label is the 2020 iPhone SE (2nd generation)",
		supportedLabels: ["iPhone SE"],
		aliases: { "iphone se": "iphone-se-2nd-generation" },
		requiresSupplierMatch: true,
	},
} as const satisfies Readonly<Record<string, ReviewedProductSizeAliasRule>>;

const lookupReviewedProductSizeAliasRule =
	createClosedStringLookup<ReviewedProductSizeAliasRule>(
		REVIEWED_PRODUCT_SIZE_ALIAS_RULES,
	);

export function resolveReviewedProductSizeAliasRule(input: {
	readonly sizeClass: ReviewedProductSizeAliasClass;
	readonly productId?: string | null;
	readonly supplierId?: string | null;
	readonly categorySlug?: string | null;
}): ReviewedProductSizeAliasRule | null {
	const productId = input.productId?.trim().toLowerCase() ?? "";
	const rule = lookupReviewedProductSizeAliasRule(productId);
	if (!rule || rule.sizeClass !== input.sizeClass) return null;
	if (
		rule.requiresSupplierMatch &&
		input.supplierId?.trim().toLowerCase() !== rule.supplierId
	) {
		return null;
	}
	if (
		rule.categorySlug !== undefined &&
		input.categorySlug?.trim().toLowerCase() !== rule.categorySlug
	) {
		return null;
	}
	return rule;
}
