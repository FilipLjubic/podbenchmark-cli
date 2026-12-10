import { boxSizeToken } from "./size-token";
import { soleMember } from "../kernel/sole-member";

/** Categories whose sizes are a bag's (or apron's) measured lengths. */
export const MEASURED_BAG_SIZE_CATEGORIES: ReadonlySet<string> = new Set([
	"aprons",
	"backpacks",
	"bags",
	"crossbody-sling-bags",
	"drawstring-bags",
	"duffel-bags",
	"fanny-packs",
	"lunch-bags",
	"tote-bags",
]);

export function isMeasuredBagSizeCategory(categorySlug: string | null | undefined): boolean {
	return MEASURED_BAG_SIZE_CATEGORIES.has(categorySlug?.trim().toLowerCase() ?? "");
}

type LengthUnit = "mm" | "cm" | "in";

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = String.raw`(mm|cm|inch(?:es)?|in|["″”]|'')`;
const LENGTH = String.raw`${NUMBER}\s*${UNIT}?`;
const SEPARATOR = String.raw`\s*[x×]\s*`;
/** Two or three lengths, each with its own unit or one unit after the last. */
export const MEASURED_LENGTHS_PATTERN = String.raw`${LENGTH}${SEPARATOR}${LENGTH}(?:${SEPARATOR}${LENGTH})?(?:\s*(mm|cm|inch(?:es)?|in)\b)?`;
const MEASURED_LENGTHS_RE = new RegExp(String.raw`^\s*${MEASURED_LENGTHS_PATTERN}\s*$`, "i");

const MILLIMETRES_PER_UNIT: Readonly<Record<LengthUnit, number>> = { mm: 1, cm: 10, in: 25.4 };

function lengthUnit(mark: string): LengthUnit {
	const lower = mark.toLowerCase();
	return lower === "mm" || lower === "cm" ? lower : "in";
}

/**
 * The lengths a measurement states ("22″ × 11.5″ × 11.5″", "11 × 7 × 16.5 in",
 * "45 x 30 x 17 cm"), in millimetres, or null when it states no unit or mixes
 * units. `unitless` names the unit a supplier states elsewhere for a bare label.
 */
export function parseMeasuredLengths(
	text: string,
	unitless?: LengthUnit,
): number[] | null {
	const match = MEASURED_LENGTHS_RE.exec(text);
	if (!match) return null;
	const values = [match[1], match[3], match[5]].filter((value): value is string => value !== undefined).map(Number);
	const units = new Set(
		[match[2], match[4], match[6], match[7]].filter((mark): mark is string => mark !== undefined).map(lengthUnit),
	);
	const unit = units.size === 0 ? unitless : soleMember(units);
	if (!unit || !values.every(value => Number.isFinite(value) && value > 0)) return null;
	return values.map(value => value * MILLIMETRES_PER_UNIT[unit]);
}

/** A three-length bag label with explicit units, keyed as one bag size. */
export function createBagBoxToken(categorySlug: string | null | undefined, rawSize: string): string | null {
	if (!isMeasuredBagSizeCategory(categorySlug)) return null;
	const lengths = parseMeasuredLengths(rawSize);
	return lengths ? boxSizeToken(lengths) : null;
}
