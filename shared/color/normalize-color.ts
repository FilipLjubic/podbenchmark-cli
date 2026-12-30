const COLOR_KEY_SEP_RE = /[_-]+/g;
const COLOR_KEY_SPACE_RE = /\s+/g;

function normalizeTrimmedHex(trimmed: string): string | null {
	const len = trimmed.length;
	let offset: number;
	if (len === 7) {
		if (trimmed.charCodeAt(0) !== 35) return null;
		offset = 1;
	} else if (len === 6) {
		offset = 0;
	} else {
		return null;
	}

	let hasLower = false;
	for (let i = offset; i < len; i += 1) {
		const code = trimmed.charCodeAt(i);
		if (code >= 48 && code <= 57) continue;
		if (code >= 65 && code <= 70) continue;
		if (code >= 97 && code <= 102) {
			hasLower = true;
			continue;
		}
		return null;
	}

	if (!hasLower) {
		return offset === 1 ? trimmed : `#${trimmed}`;
	}
	return `#${(offset === 1 ? trimmed.slice(1) : trimmed).toUpperCase()}`;
}

export const normalizeColorHex = (
	hex: string | null | undefined,
): string | null => {
	if (typeof hex !== "string") {
		return null;
	}

	const len = hex.length;
	if (len === 0) return null;
	const first = hex.charCodeAt(0);
	const last = hex.charCodeAt(len - 1);
	if (first <= 32 || first >= 127 || last <= 32 || last >= 127) {
		return normalizeTrimmedHex(hex.trim());
	}
	return normalizeTrimmedHex(hex);
};

/** Ordered option-bound component chips; a malformed component invalidates the palette. */
export function readColorSwatchHexes(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const hexes: string[] = [];
	for (const component of value) {
		// eslint-disable-next-line podbenchmark/no-runtime-typeof -- Each palette entry is checked here so browser bundles need no schema library.
		const hex = normalizeColorHex(typeof component === "string" ? component : null);
		if (!hex) return [];
		hexes.push(hex);
	}
	return hexes;
}

export const getNormalizedColorKey = (color: string): string => {
	const len = color.length;
	if (len === 0) return "";
	let fast = true;
	let prevSpace = true;
	for (let i = 0; i < len; i += 1) {
		const code = color.charCodeAt(i);
		if (code === 32) {
			if (prevSpace || i === len - 1) {
				fast = false;
				break;
			}
			prevSpace = true;
		} else if (
			(code >= 97 && code <= 122) ||
			(code >= 48 && code <= 57)
		) {
			prevSpace = false;
		} else if (
			code < 32 ||
			code >= 127 ||
			code === 45 ||
			code === 95 ||
			(code >= 65 && code <= 90)
		) {
			fast = false;
			break;
		} else {
			prevSpace = false;
		}
	}
	if (fast) return color;
	return color
		.trim()
		.toLowerCase()
		.replace(COLOR_KEY_SEP_RE, " ")
		.replace(COLOR_KEY_SPACE_RE, " ");
};
