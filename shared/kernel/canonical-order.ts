const SURROGATE_OR_LATER = /[\ud800-\uffff]/;

/**
 * PostgreSQL `C` collation order. UTF-16 order differs from UTF-8 order only
 * where both strings carry a unit from the surrogate range up, so every other
 * pair takes the engine's own string comparison.
 */
export function compareUtf8Bytes(left: string, right: string): number {
	if (left === right) return 0;

	const leftCodeUnit = left.charCodeAt(0);
	const rightCodeUnit = right.charCodeAt(0);
	if (
		leftCodeUnit !== rightCodeUnit &&
		leftCodeUnit < 0xd800 &&
		rightCodeUnit < 0xd800
	) {
		return leftCodeUnit - rightCodeUnit;
	}

	if (left < right) {
		if (!SURROGATE_OR_LATER.test(left)) return -1;
	} else if (!SURROGATE_OR_LATER.test(right)) {
		return 1;
	}
	return compareEncodedCodePoints(left, right);
}

/**
 * Sorts in place into `compareUtf8Bytes` order. Strings without a unit from the
 * surrogate range up take the engine's own sort, which calls no comparator.
 */
export function sortUtf8Bytes(values: string[]): string[] {
	return values.some(value => SURROGATE_OR_LATER.test(value))
		? values.sort(compareUtf8Bytes)
		: values.sort();
}

function compareEncodedCodePoints(left: string, right: string): number {
	const length = Math.min(left.length, right.length);
	let index = 0;
	while (index < length) {
		const leftCodePoint = encodedCodePointAt(left, index);
		const rightCodePoint = encodedCodePointAt(right, index);
		if (leftCodePoint !== rightCodePoint) return leftCodePoint - rightCodePoint;
		index += leftCodePoint > 0xffff ? 2 : 1;
	}
	return left.length - right.length || (left < right ? -1 : 1);
}

function encodedCodePointAt(value: string, index: number): number {
	const codePoint = value.codePointAt(index) ?? 0;
	return codePoint >= 0xd800 && codePoint <= 0xdfff ? 0xfffd : codePoint;
}

/** UTF-8 byte length with TextEncoder-compatible lone-surrogate handling. */export function utf8ByteLength(value: string): number {
	let bytes = 0;
	for (let index = 0; index < value.length; index += 1) {
		const codeUnit = value.charCodeAt(index);
		if (codeUnit <= 0x7f) {
			bytes += 1;
		} else if (codeUnit <= 0x7ff) {
			bytes += 2;
		} else if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
			const nextCodeUnit = value.charCodeAt(index + 1);
			if (nextCodeUnit >= 0xdc00 && nextCodeUnit <= 0xdfff) {
				bytes += 4;
				index += 1;
			} else {
				bytes += 3;
			}
		} else {
			bytes += 3;
		}
	}
	return bytes;
}

let baseFoldedCollator: Intl.Collator | undefined;

/**
 * Human-facing name and label ordering: case- and accent-insensitive `en`
 * collation. Every catalog list that shows strings to a seller sorts with this
 * one comparator so the same pair of names never orders differently.
 */
export function compareBaseFoldedStrings(left: string, right: string): number {
	baseFoldedCollator ??= new Intl.Collator("en", { sensitivity: "base" });
	return baseFoldedCollator.compare(left, right);
}

/**
 * Ascending numbers with a missing value last: the order every list that ranks
 * rows by a possibly absent price or transit time sorts with, so the same pair
 * of rows never orders two ways.
 */
export function compareNullableNumbers(
	left: number | null,
	right: number | null
): number {
	if (left !== null && right !== null) return left - right;
	if (left !== null) return -1;
	if (right !== null) return 1;
	return 0;
}

/** The distinct values, in `compareBaseFoldedStrings` order. */
export function uniqueSortedStrings(values: readonly string[]): string[] {
	return [...new Set(values)].sort(compareBaseFoldedStrings);
}
