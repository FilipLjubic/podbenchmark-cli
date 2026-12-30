const SIZE_SORT_RANK_GAP = 1_000;

export type OrdinalSizeSortKey = {
  readonly scale: string;
  readonly scaleRank: number;
  readonly sortRank: number;
  readonly lowerRank: number;
  readonly upperRank: number;
};

type RankRange = {
  readonly lowerRank: number;
  readonly upperRank: number;
};

const atRank = (rank: number): RankRange => ({
  lowerRank: rank,
  upperRank: rank,
});

const SIZE_SCALE_RANKS = new Map<string, number>([
  ["apparel:adult", 1_000],
  ["apparel:numeric", 1_500],
  ["apparel:adult-tall", 2_000],
  ["apparel:youth", 3_000],
  ["apparel:height-cm", 3_500],
  ["apparel:toddler", 4_000],
  ["apparel:baby", 5_000],
  ["apparel:one-size", 6_000],
  ["paper:iso-a", 7_000],
  ["paper:us", 8_000],
  ["footwear:alpha", 9_000],
  ["pet:size", 40_000],
  ...["us", "uk", "eu"].flatMap((system, at) =>
    ["", "-mens", "-womens", "-kids", "-youth", "-unisex"].map(
      (audience, position): [string, number] => [
        `footwear:${system}${audience}`,
        (at + 1) * 10_000 + position * 1_000,
      ]
    )
  ),
]);

const ADULT_SIZE_RANKS = new Map<string, number>([
  ["xxs", 1_000],
  ["xs", 2_000],
  ["s", 3_000],
  ["m", 4_000],
  ["l", 5_000],
  ["xl", 6_000],
  ["2xl", 7_000],
  ["3xl", 8_000],
  ["4xl", 9_000],
  ["5xl", 10_000],
  ["6xl", 11_000],
  ["7xl", 12_000],
]);

const ADULT_TALL_SIZE_RANKS = new Map<string, number>([
  ["lt", 1_000],
  ["xlt", 2_000],
  ["2xlt", 3_000],
  ["3xlt", 4_000],
  ["4xlt", 5_000],
]);

const YOUTH_ALPHA_SIZE_RANKS = new Map<string, number>([
  ["y2xs", 500],
  ["yxs", 1_000],
  ["ys", 2_000],
  ["ym", 3_000],
  ["yl", 4_000],
  ["yxl", 5_000],
  ["y2xl", 6_000],
]);

const ISO_PAPER_SIZE_RANKS = new Map<string, number>([
  ["a5", 1_000],
  ["a5-long", 1_500],
  ["a4", 2_000],
  ["a3", 3_000],
  ["a2", 4_000],
  ["a1", 5_000],
  ["a0", 6_000],
]);

const US_PAPER_SIZE_RANKS = new Map<string, number>([
  ["letter", 1_000],
  ["legal", 2_000],
  ["tabloid", 3_000],
  ["ledger", 3_000],
]);

const SIZE_TOKEN_ALIASES = new Map<string, string>([
  ["extra-extra-small", "xxs"],
  ["2x-small", "xxs"],
  ["2xs", "xxs"],
  ["xx-small", "xxs"],
  ["extra-small", "xs"],
  ["x-small", "xs"],
  ["small", "s"],
  ["medium", "m"],
  ["large", "l"],
  ["extra-large", "xl"],
  ["x-large", "xl"],
  ["xxl", "2xl"],
  ["xxxl", "3xl"],
  ["xxxxl", "4xl"],
  ["xxxxxl", "5xl"],
  ["xxxxxxl", "6xl"],
  ["xxxxxxxl", "7xl"],
  ["onesize", "one-size"],
  ["os", "one-size"],
  ["osfa", "one-size"],
  ["o-s", "one-size"],
  ["one-size-fits-all", "one-size"],
]);

const APPAREL_ADULT_SYSTEMS = new Set([
  "adult",
  "adult-range",
  "alpha",
  "headwear",
  "sock-range",
]);

const YOUTH_YEARS_RE = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?y$/;
const TODDLER_T_RE = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?t$/;
const BABY_M_RE = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?m$/;
const NUMERIC_FOOTWEAR_RE =
  /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?(?:-[a-z]+)?$/;
const DASH_SLASH_RE = /[‐‑‒–—―/]+/g;
const SPACE_UNDERSCORE_RE = /[\s_]+/g;
const MULTI_DASH_RE = /-+/g;
const EDGE_DASH_RE = /^-|-$/g;

function createExactOrdinalSortKeyCache(): Map<string, OrdinalSizeSortKey> {
  const cache = new Map<string, OrdinalSizeSortKey>();
  const add = (key: string, scale: string, rank: number) => {
    const scaleRank = SIZE_SCALE_RANKS.get(scale);
    if (scaleRank === undefined) return;
    cache.set(key, {
      scale,
      scaleRank,
      sortRank: rank,
      lowerRank: rank,
      upperRank: rank,
    });
  };
  for (const [token, rank] of ADULT_SIZE_RANKS) {
    add(`apparel:adult:${token}`, "apparel:adult", rank);
    add(token, "apparel:adult", rank);
    add(token.toUpperCase(), "apparel:adult", rank);
    add(`pet:size:${token}`, "pet:size", rank);
    add(`footwear:alpha:${token}`, "footwear:alpha", rank);
  }
  for (const [token, rank] of ADULT_TALL_SIZE_RANKS) {
    add(`apparel:adult-tall:${token}`, "apparel:adult-tall", rank);
    add(token, "apparel:adult-tall", rank);
    add(token.toUpperCase(), "apparel:adult-tall", rank);
  }
  for (const [token, rank] of YOUTH_ALPHA_SIZE_RANKS) {
    add(`apparel:youth:${token}`, "apparel:youth", rank);
    add(token, "apparel:youth", rank);
    add(token.toUpperCase(), "apparel:youth", rank);
  }
  add("apparel:one-size", "apparel:one-size", 1_000);
  add("one-size", "apparel:one-size", 1_000);
  add("One Size", "apparel:one-size", 1_000);
  for (const [token, rank] of ISO_PAPER_SIZE_RANKS) {
    add(`home-stationery:paper:${token}`, "paper:iso-a", rank);
    add(token, "paper:iso-a", rank);
    add(token.toUpperCase(), "paper:iso-a", rank);
  }
  for (const [token, rank] of US_PAPER_SIZE_RANKS) {
    add(`home-stationery:paper:${token}`, "paper:us", rank);
    add(token, "paper:us", rank);
  }
  return cache;
}

const EXACT_ORDINAL_SORT_KEYS = createExactOrdinalSortKeyCache();

/**
 * Returns a display-only order for named size scales.
 *
 * Ranks are deliberately sparse so a new size can be inserted without
 * renumbering the scale. A range uses the midpoint of its endpoint ranks, so
 * S/M naturally lands at 3,500 between S (3,000) and M (4,000).
 *
 * These ranks are ordinal UI policy. Rank differences must never be used as
 * evidence that two sizes fit alike or as nearest-size matching distance.
 */
export function resolveOrdinalSizeSortKey(
  value: string
): OrdinalSizeSortKey | null {
  const fast = EXACT_ORDINAL_SORT_KEYS.get(value);
  if (fast !== undefined) return fast;

  const trimmed = value.trim();
  if (!trimmed) return null;

  if (trimmed !== value) {
    const fastTrimmed = EXACT_ORDINAL_SORT_KEYS.get(trimmed);
    if (fastTrimmed !== undefined) return fastTrimmed;
  }

  if (!trimmed.includes(":")) {
    return resolveUnscopedSizeSortKey(trimmed);
  }

  const parts = trimmed
    .toLowerCase()
    .split(":")
    .map(part => part.trim())
    .filter(Boolean);

  if (parts[0] === "apparel") {
    return resolveApparelSizeSortKey(parts);
  }

  if (parts[0] === "footwear") {
    return resolveFootwearSizeSortKey(parts);
  }

  if (parts[0] === "pet") {
    return resolvePetSizeSortKey(parts);
  }

  if (parts[0] === "home-stationery" && parts[1] === "paper") {
    return resolvePaperSizeSortKey(parts[2] ?? "");
  }

  if (parts.length > 1) {
    return null;
  }

  return resolveUnscopedSizeSortKey(trimmed);
}

export function compareOrdinalSizeSortKeys(
  left: OrdinalSizeSortKey,
  right: OrdinalSizeSortKey
): number {
  return (
    left.scaleRank - right.scaleRank ||
    left.sortRank - right.sortRank ||
    left.lowerRank - right.lowerRank ||
    left.upperRank - right.upperRank ||
    (left.scale === right.scale ? 0 : left.scale.localeCompare(right.scale))
  );
}

function resolveApparelSizeSortKey(
  parts: readonly string[]
): OrdinalSizeSortKey | null {
  if (parts.length === 2 && parts[1] === "one-size") {
    return buildSortKey("apparel:one-size", atRank(1_000));
  }

  const system = parts[1];
  const token = parts.slice(2).join(":");
  if (!system || !token) return null;

  if (APPAREL_ADULT_SYSTEMS.has(system)) {
    return buildSortKey(
      "apparel:adult",
      resolveMappedRankRange(token, ADULT_SIZE_RANKS)
    );
  }

  if (system === "numeric" || system === "height-cm") {
    return buildSortKey(
      `apparel:${system}`,
      resolveNumericFootwearRankRange(token)
    );
  }

  if (system === "adult-tall") {
    return buildSortKey(
      "apparel:adult-tall",
      resolveMappedRankRange(token, ADULT_TALL_SIZE_RANKS)
    );
  }

  if (system === "youth") {
    return buildSortKey("apparel:youth", resolveYouthRankRange(token));
  }

  if (system === "toddler") {
    return buildSortKey("apparel:toddler", resolveToddlerRankRange(token));
  }

  if (system === "baby") {
    return buildSortKey("apparel:baby", resolveBabyRankRange(token));
  }

  if (system === "one-size") {
    return buildSortKey("apparel:one-size", atRank(1_000));
  }

  if (system === "generic") {
    return resolveUnscopedSizeSortKey(token);
  }

  return null;
}

function resolveFootwearSizeSortKey(
  parts: readonly string[]
): OrdinalSizeSortKey | null {
  const system = parts[1];
  const token = parts.slice(2).join(":");
  if (!system || !token) return null;

  const scale = `footwear:${system}`;
  if (system === "alpha") {
    return buildSortKey(
      scale,
      resolveMappedRankRange(token, ADULT_SIZE_RANKS)
    );
  }

  return buildSortKey(scale, resolveNumericFootwearRankRange(token));
}

function resolvePetSizeSortKey(
  parts: readonly string[]
): OrdinalSizeSortKey | null {
  if (parts[1] !== "size") return null;
  const token = parts.slice(2).join(":");
  if (!token) return null;

  return buildSortKey(
    "pet:size",
    resolveMappedRankRange(token, ADULT_SIZE_RANKS)
  );
}

function resolveUnscopedSizeSortKey(
  value: string
): OrdinalSizeSortKey | null {
  const token = canonicalizeSizeToken(value);

  return (
    buildSortKey(
      "apparel:adult",
      resolveMappedRankRange(token, ADULT_SIZE_RANKS)
    ) ??
    buildSortKey(
      "apparel:adult-tall",
      resolveMappedRankRange(token, ADULT_TALL_SIZE_RANKS)
    ) ??
    buildSortKey("apparel:youth", resolveYouthRankRange(token)) ??
    buildSortKey("apparel:toddler", resolveToddlerRankRange(token)) ??
    buildSortKey("apparel:baby", resolveBabyRankRange(token)) ??
    resolveOneSizeSortKey(token) ??
    resolvePaperSizeSortKey(token)
  );
}

function resolveOneSizeSortKey(
  token: string
): OrdinalSizeSortKey | null {
  if (token !== "one-size" && token !== "standard") {
    return null;
  }

  const rank = token === "one-size" ? 1_000 : 2_000;
  return buildSortKey("apparel:one-size", atRank(rank));
}

function resolvePaperSizeSortKey(
  rawToken: string
): OrdinalSizeSortKey | null {
  const token = normalizeSizeToken(rawToken);
  const isoRank = ISO_PAPER_SIZE_RANKS.get(token);
  if (isoRank !== undefined) {
    return buildSortKey("paper:iso-a", atRank(isoRank));
  }

  const usRank = US_PAPER_SIZE_RANKS.get(token);
  if (usRank === undefined) return null;

  return buildSortKey("paper:us", atRank(usRank));
}

function resolveMappedRankRange(
  rawToken: string,
  ranks: ReadonlyMap<string, number>
): RankRange | null {
  const token = canonicalizeSizeToken(rawToken);
  const exactRank = ranks.get(token);
  if (exactRank !== undefined) {
    return atRank(exactRank);
  }

  const endpoints = token.split("-");
  if (endpoints.length !== 2) return null;

  const lowerRank = ranks.get(endpoints[0] ?? "");
  const upperRank = ranks.get(endpoints[1] ?? "");
  if (
    lowerRank === undefined ||
    upperRank === undefined ||
    lowerRank >= upperRank
  ) {
    return null;
  }

  return { lowerRank, upperRank };
}

function resolveYouthRankRange(rawToken: string): RankRange | null {
  const token = canonicalizeSizeToken(rawToken);
  const alphaRank = YOUTH_ALPHA_SIZE_RANKS.get(token);
  if (alphaRank !== undefined) {
    return atRank(alphaRank);
  }

  if (token === "6x") {
    return atRank(16_500);
  }

  const match = YOUTH_YEARS_RE.exec(token);
  if (!match) return null;

  return buildNumericRange(match[1], match[2], 10_000);
}

function resolveToddlerRankRange(rawToken: string): RankRange | null {
  const token = canonicalizeSizeToken(rawToken);
  const match = TODDLER_T_RE.exec(token);
  if (!match) return null;

  return buildNumericRange(match[1], match[2]);
}

function resolveBabyRankRange(rawToken: string): RankRange | null {
  const token = canonicalizeSizeToken(rawToken);
  if (token === "preemie") {
    return atRank(1_000);
  }
  if (token === "newborn") {
    return atRank(2_000);
  }

  const match = BABY_M_RE.exec(token);
  if (!match) return null;

  return buildNumericRange(match[1], match[2], 3_000);
}

function resolveNumericFootwearRankRange(
  rawToken: string
): RankRange | null {
  const token = normalizeSizeToken(rawToken);
  const match = NUMERIC_FOOTWEAR_RE.exec(token);
  if (!match) return null;

  return buildNumericRange(match[1], match[2]);
}

function buildNumericRange(
  rawLower: string | undefined,
  rawUpper: string | undefined,
  baseRank = 0
): RankRange | null {
  const lowerValue = Number(rawLower);
  const upperValue = rawUpper === undefined ? lowerValue : Number(rawUpper);
  if (
    !Number.isFinite(lowerValue) ||
    !Number.isFinite(upperValue) ||
    lowerValue > upperValue
  ) {
    return null;
  }

  return {
    lowerRank: baseRank + lowerValue * SIZE_SORT_RANK_GAP,
    upperRank: baseRank + upperValue * SIZE_SORT_RANK_GAP,
  };
}

function buildSortKey(
  scale: string,
  range: RankRange | null
): OrdinalSizeSortKey | null {
  if (!range) return null;
  const scaleRank = SIZE_SCALE_RANKS.get(scale);
  if (scaleRank === undefined) return null;

  return {
    scale,
    scaleRank,
    sortRank: (range.lowerRank + range.upperRank) / 2,
    lowerRank: range.lowerRank,
    upperRank: range.upperRank,
  };
}

function canonicalizeSizeToken(value: string): string {
  const token = normalizeSizeToken(value);
  return SIZE_TOKEN_ALIASES.get(token) ?? token;
}

function isAlreadyNormalizedSizeToken(value: string): boolean {
  const len = value.length;
  if (len === 0) return true;
  if (value.charCodeAt(0) === 45 || value.charCodeAt(len - 1) === 45) return false;
  let prevDash = false;
  for (let i = 0; i < len; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 45) {
      if (prevDash) return false;
      prevDash = true;
    } else if (
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 46
    ) {
      prevDash = false;
    } else {
      return false;
    }
  }
  return true;
}

function normalizeSizeToken(value: string): string {
  if (isAlreadyNormalizedSizeToken(value)) return value;
  return value
    .trim()
    .toLowerCase()
    .replace(DASH_SLASH_RE, "-")
    .replace(SPACE_UNDERSCORE_RE, "-")
    .replace(MULTI_DASH_RE, "-")
    .replace(EDGE_DASH_RE, "");
}
