import {
	ADULT_APPAREL_SIZES,
	ADULT_TALL_APPAREL_SIZES,
	APPROVED_APPAREL_ONE_SIZE_VALUES,
	type ApparelSizeBucket,
	BABY_APPAREL_SIZES,
	CANONICAL_SIZES,
	type CanonicalSize,
	SIZE_ALIASES,
	TODDLER_APPAREL_SIZES,
	YOUTH_APPAREL_SIZES,
} from "../data/size-aliases";
import { createClosedStringLookup } from "../kernel/closed-string-lookup";

export type UnknownSizeLogContext = {
	supplierId?: string | null;
	categorySlug?: string | null;
};

type ApparelAgeGroupHint = "baby" | "toddler" | "youth";

export type NormalizeSizeOptions = {
	unknownSizeLogContext?: UnknownSizeLogContext | null;
	apparelAgeGroupHint?: ApparelAgeGroupHint | null;
	allowYouthFallbackFromToddlerContext?: boolean;
};

type UnknownSizeReporter = (
	size: string,
	context?: UnknownSizeLogContext | null,
) => void;

let unknownSizeReporter: UnknownSizeReporter | null = null;

const canonicalSizeSet: ReadonlySet<string> = new Set(CANONICAL_SIZES);
const isCanonicalSize = (value: string): value is CanonicalSize =>
	canonicalSizeSet.has(value);
const lookupSizeAlias = createClosedStringLookup(SIZE_ALIASES);
const adultApparelSizeSet: ReadonlySet<string> = new Set(ADULT_APPAREL_SIZES);
const adultTallApparelSizeSet: ReadonlySet<string> = new Set(ADULT_TALL_APPAREL_SIZES);
const toddlerApparelSizeSet: ReadonlySet<string> = new Set(TODDLER_APPAREL_SIZES);
const babyApparelSizeSet: ReadonlySet<string> = new Set(BABY_APPAREL_SIZES);
const monthSizedApparelRe = /^\d+(?:[-/]\d+)?\s*(?:m|months?)$/i;
const toddlerSizedApparelRe = /^(?:toddler\s+)?\d+t$/i;
const newbornSizedApparelRe = /^(?:n\/?b|newborn)$/i;
const parenthesizedBabyOrToddlerSizeRe = /^\s*[0-9]+\s*\(([^()]+)\)\s*$/i;
const YEAR_SUFFIX_RE = /\s*(?:years?|yrs?|yr|y)\s*$/i;
const WHITESPACE_RE = /\s+/g;
const DIMENSIONAL_LIKE_SIZE_RE =
	/^(?:(?:ca|approx)-)?\d+(?:[.-]\d+)?(?:\s*-?[×x]-?\s*\d+(?:[.-]\d+)?){1,2}\s*-?(?:mm|cm|in|inch|inches)?(?:\(\d+(?:\.\d+)?x\d+(?:\.\d+)?\))?$/i;
const NOMINAL_SIZE_RE =
	/^(?:adult|kid|sm|2x|w\d{2}|\d+(?:\.\d+)?in|(?:s\/m|l\/xl)\s*\(\d+cm\)|(?:xs|s|m|l|xl)\s+\d+-\d+|\d+\s*-\s*\d+\/\d+|xs-xl)$/i;
const WAIST_INSEAM_RE = /^(\d{2})(\d{2})$/;
const unknownSizeSummaryByScope = new Map<string, Map<string, number>>();
let unknownSizeSummaryHookRegistered = false;

const TODDLER_CONTEXTUAL_SIZE_MAP = new Map<string, CanonicalSize>([
	["1-2", "1-2T"],
	["2", "2T"],
	["2-3", "2-3T"],
	["3", "3T"],
	["3-4", "3-4T"],
	["4", "4T"],
	["4-5", "4-5T"],
	["5", "5T"],
	["5-6", "5-6T"],
	["6", "6T"],
]);

const BABY_CONTEXTUAL_SIZE_MAP = new Map<string, CanonicalSize>([
	["0-3", "0-3M"],
	["0-6", "0-6M"],
	["3-6", "3-6M"],
	["6-9", "6-9M"],
	["6-12", "6-12M"],
	["9-12", "9-12M"],
	["12-18", "12-18M"],
	["18-23", "18-23M"],
	["18-24", "18-24M"],
	["24-36", "24-36M"],
]);

const YOUTH_EXPLICIT_RANGE_SIZE_MAP = new Map<string, CanonicalSize>([
	["3-4", "3-4Y"],
	["5-6", "5-6Y"],
	["6-8", "6-8Y"],
	["7-8", "7-8Y"],
	["9-10", "9-10Y"],
	["9-11", "9-11Y"],
	["11-12", "11-12Y"],
	["12-13", "12-13Y"],
	["12-14", "12-14Y"],
]);

const YOUTH_CONTEXTUAL_SINGLE_SIZE_MAP = new Map<string, CanonicalSize>([
	["4a", "4Y"],
	["6", "6Y"],
	["6a", "6Y"],
	["6x", "6X"],
	["7", "7Y"],
	["8", "8Y"],
	["8a", "8Y"],
	["10", "10Y"],
	["10a", "10Y"],
	["12", "12Y"],
	["12a", "12Y"],
	["14", "14Y"],
	["14a", "14Y"],
	["16", "16Y"],
	["18", "18Y"],
	["20", "20Y"],
]);

function normalizeChildSizeToken(size: string): string {
	return size
		.trim()
		.replace(YEAR_SUFFIX_RE, "")
		.replace(WHITESPACE_RE, "")
		.replace(/\//g, "-")
		.toLowerCase();
}

function resolveContextualApparelSize(
	size: string,
	options: NormalizeSizeOptions,
): CanonicalSize | null {
	const normalizedToken = normalizeChildSizeToken(size);
	const hasExplicitYearSuffix = YEAR_SUFFIX_RE.test(size);
	const hint = options.apparelAgeGroupHint ?? null;

	if (
		hasExplicitYearSuffix &&
		(normalizedToken === "1-2" || normalizedToken === "2-3")
	) {
		return TODDLER_CONTEXTUAL_SIZE_MAP.get(normalizedToken) ?? null;
	}
	if (hint === "baby") {
		return BABY_CONTEXTUAL_SIZE_MAP.get(normalizedToken) ?? null;
	}

	if (hint === "toddler") {
		const toddlerSize = TODDLER_CONTEXTUAL_SIZE_MAP.get(normalizedToken) ?? null;
		if (toddlerSize) return toddlerSize;
		if (options.allowYouthFallbackFromToddlerContext) {
			return YOUTH_CONTEXTUAL_SINGLE_SIZE_MAP.get(normalizedToken) ?? null;
		}
		return null;
	}

	const explicitYouthRange = YOUTH_EXPLICIT_RANGE_SIZE_MAP.get(normalizedToken) ?? null;
	if (explicitYouthRange) {
		return explicitYouthRange;
	}

	if (normalizedToken === "1-2") {
		return "1-2T";
	}

	if (normalizedToken === "2-3") {
		return "2-3T";
	}

	if (hint === "youth") {
		return YOUTH_CONTEXTUAL_SINGLE_SIZE_MAP.get(normalizedToken) ?? null;
	}

	return null;
}

const NUMERIC_XL_RE = /^[0-9]+x[ls]$/i;
const SIMPLE_RANGE_RE = /^(\d{1,3})[-/](\d{1,3})$/;
const OZ_SIZE_RE = /^\d+oz$/i;
const METRIC_AGE_LABEL_RE = /^(\d+-\d+)\s*(m)?\s*\/\s*\d+-\d+\s*cm$/i;
const PAREN_AGE_LABEL_RE = /^\d+\/\d+\s*\((\d+-\d+)\)$/;
const AGES_PREFIX_RE = /^ages?\s+(\d+-\d+)$/i;
const ADULT_PAREN_LABEL_RE = /^([^()]+?)\s*\(([^()]+)\)$/;
const DIM_QUOTE_RE = /["″“”'']/g;
const DIM_PRIME_RE = /[′‘’]/g;

const APPAREL_SIZE_BUCKET_BY_CANONICAL = (() => {
	const map = new Map<string, ApparelSizeBucket>();
	for (const s of ADULT_APPAREL_SIZES) map.set(s, "adult");
	for (const s of ADULT_TALL_APPAREL_SIZES) map.set(s, "adult-tall");
	for (const s of YOUTH_APPAREL_SIZES) map.set(s, "youth");
	for (const s of TODDLER_APPAREL_SIZES) map.set(s, "toddler");
	for (const s of BABY_APPAREL_SIZES) map.set(s, "baby");
	for (const s of APPROVED_APPAREL_ONE_SIZE_VALUES) map.set(s, "one-size");
	return map;
})();

function isDimensionalLikeSize(size: string): boolean {
	const normalized = size
		.trim()
		.replace(DIM_QUOTE_RE, "")
		.replace(DIM_PRIME_RE, "")
		.replace(WHITESPACE_RE, " ");

	return DIMENSIONAL_LIKE_SIZE_RE.test(normalized);
}

function isRecognizedSizeLabel(size: string): boolean {
	const pair = WAIST_INSEAM_RE.exec(size);
	if (pair) {
		const waist = Number(pair[1]);
		const inseam = Number(pair[2]);
		return waist >= 24 && waist <= 60 && inseam >= 26 && inseam <= 38;
	}
	const range = SIMPLE_RANGE_RE.exec(size);
	return (
		(range !== null && Number(range[1]) < Number(range[2])) ||
		NOMINAL_SIZE_RE.test(size) ||
		isDimensionalLikeSize(size) ||
		OZ_SIZE_RE.test(size) ||
		monthSizedApparelRe.test(size) ||
		toddlerSizedApparelRe.test(size) ||
		newbornSizedApparelRe.test(size)
	);
}

function resolveAgeLabel(size: string): CanonicalSize | null {
	const metricLabel = METRIC_AGE_LABEL_RE.exec(size);
	if (metricLabel?.[1] && metricLabel[2]) return BABY_CONTEXTUAL_SIZE_MAP.get(metricLabel[1]) ?? null;
	const years =
		metricLabel?.[1] ??
		(size.includes("(") ? PAREN_AGE_LABEL_RE.exec(size)?.[1] : undefined) ??
		AGES_PREFIX_RE.exec(size)?.[1] ??
		(YEAR_SUFFIX_RE.test(size) ? normalizeChildSizeToken(size) : null);
	if (!years) return null;
	const label = years + "Y";
	return isCanonicalSize(label) ? label : null;
}

function resolveAdultLabel(size: string): CanonicalSize | null {
	if (!size.includes("(")) return null;
	const [, outerToken, innerToken] = ADULT_PAREN_LABEL_RE.exec(size) ?? [];
	if (!outerToken || !innerToken) return null;
	const outer = lookupSizeAlias(outerToken.toLowerCase()) ?? outerToken.toUpperCase();
	const inner = lookupSizeAlias(innerToken.toLowerCase()) ?? innerToken.toUpperCase();
	if (!adultApparelSizeSet.has(outer) || !isCanonicalSize(inner)) return null;
	return inner === outer || (adultTallApparelSizeSet.has(inner) && inner === outer + "T")
		? inner
		: null;
}

function buildUnknownSizeScopeKey(context: UnknownSizeLogContext): string | null {
	const supplierId = context.supplierId?.trim();
	const categorySlug = context.categorySlug?.trim();
	if (!supplierId || !categorySlug) {
		return null;
	}

	return `${supplierId}\u0000${categorySlug}`;
}

function ensureUnknownSizeSummaryExitHook(): void {
	if (
		unknownSizeSummaryHookRegistered ||
		typeof process === "undefined" ||
		typeof process.once !== "function"
	) {
		return;
	}

	process.once("exit", () => {
		flushUnknownSizeSummary();
	});
	unknownSizeSummaryHookRegistered = true;
}

function recordUnknownSizeSummary(size: string, context: UnknownSizeLogContext | null | undefined): void {
	if (!context) {
		return;
	}

	const scopeKey = buildUnknownSizeScopeKey(context);
	if (!scopeKey) {
		return;
	}

	ensureUnknownSizeSummaryExitHook();

	const scopedEntries = unknownSizeSummaryByScope.get(scopeKey) ?? new Map<string, number>();
	scopedEntries.set(size, (scopedEntries.get(size) ?? 0) + 1);
	unknownSizeSummaryByScope.set(scopeKey, scopedEntries);
}

export function setUnknownSizeReporter(reporter: UnknownSizeReporter | null): void {
	unknownSizeReporter = reporter;
}

function reportUnknownSize(
	size: string,
	context: UnknownSizeLogContext | null | undefined,
): void {
	unknownSizeReporter?.(size, context);
}

export function resetUnknownSizeSummary(): void {
	unknownSizeSummaryByScope.clear();
}

export function flushUnknownSizeSummary(
	logger: (message: string) => void = console.warn,
): void {
	if (unknownSizeSummaryByScope.size === 0) {
		return;
	}

	logger("[normalize-size] Unknown size summary");

	const sortedScopes = Array.from(unknownSizeSummaryByScope.entries()).sort(([leftKey], [rightKey]) =>
		leftKey.localeCompare(rightKey),
	);

	for (const [scopeKey, values] of sortedScopes) {
		const [supplierId, categorySlug] = scopeKey.split("\u0000");
		const sortedValues = Array.from(values.entries()).sort((left, right) => {
			if (right[1] !== left[1]) {
				return right[1] - left[1];
			}

			return left[0].localeCompare(right[0]);
		});
		const totalCount = sortedValues.reduce((sum, [, count]) => sum + count, 0);

		logger(
			`  - supplier=${supplierId} category=${categorySlug} total=${totalCount} unique=${sortedValues.length}`,
		);
		for (const [value, count] of sortedValues) {
			logger(`    - "${value}" × ${count}`);
		}
	}

	resetUnknownSizeSummary();
}

const resolveCanonicalSizeTrimmed = (
	trimmed: string,
	options: NormalizeSizeOptions = {},
): CanonicalSize | null => {
	const directAlias = lookupSizeAlias(trimmed);
	if (directAlias) {
		return directAlias;
	}

	const lowerTrimmed = trimmed.toLowerCase();
	if (lowerTrimmed !== trimmed) {
		const lowerAlias = lookupSizeAlias(lowerTrimmed);
		if (lowerAlias) {
			return lowerAlias;
		}
	}

	if (isCanonicalSize(trimmed)) {
		return trimmed;
	}

	if (NUMERIC_XL_RE.test(trimmed)) {
		const upper = trimmed.toUpperCase();
		if (isCanonicalSize(upper)) return upper;
	}

	const contextualCanonicalSize =
		resolveContextualApparelSize(trimmed, options) ??
		resolveAgeLabel(trimmed) ??
		resolveAdultLabel(trimmed);
	if (contextualCanonicalSize) {
		return contextualCanonicalSize;
	}

	if (!trimmed.includes("(")) {
		return null;
	}

	const parenthesizedMatch = parenthesizedBabyOrToddlerSizeRe.exec(trimmed);
	if (!parenthesizedMatch) {
		return null;
	}

	const innerSize = parenthesizedMatch[1]?.trim();
	if (!innerSize) {
		return null;
	}

	const resolvedInnerSize = resolveCanonicalSizeTrimmed(innerSize, options);
	if (!resolvedInnerSize) {
		return null;
	}

	return babyApparelSizeSet.has(resolvedInnerSize) || toddlerApparelSizeSet.has(resolvedInnerSize)
		? resolvedInnerSize
		: null;
};

export const normalizeSize = (
	size: string | null | undefined,
	options: NormalizeSizeOptions = {},
): string | null => {
	if (!size) {
		return null;
	}

	const trimmed = size.trim();
	if (trimmed === "") {
		return null;
	}

	const canonicalSize = resolveCanonicalSizeTrimmed(trimmed, options);
	if (canonicalSize) {
		return canonicalSize;
	}

	if (
		(options.unknownSizeLogContext != null || unknownSizeReporter !== null) &&
		!isRecognizedSizeLabel(trimmed)
	) {
		recordUnknownSizeSummary(trimmed, options.unknownSizeLogContext);
		reportUnknownSize(trimmed, options.unknownSizeLogContext);
	}

	return trimmed;
};

export const isKnownSize = (
	size: string,
	options: NormalizeSizeOptions = {},
): boolean => {
	const trimmed = size.trim();
	return resolveCanonicalSizeTrimmed(trimmed, options) !== null || isRecognizedSizeLabel(trimmed);
};

export const getApparelSizeBucket = (
	size: string | null | undefined,
	options: NormalizeSizeOptions = {},
): ApparelSizeBucket | null => {
	if (!size) {
		return null;
	}
	const direct = APPAREL_SIZE_BUCKET_BY_CANONICAL.get(size);
	if (direct !== undefined) {
		return direct;
	}
	const normalized = normalizeSize(size, options);
	if (!normalized) {
		return null;
	}
	return APPAREL_SIZE_BUCKET_BY_CANONICAL.get(normalized) ?? null;
};
