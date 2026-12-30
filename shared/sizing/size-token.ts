import type { UnknownRecord } from "../schemas/record";
import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import { deviceIdentityFromToken } from "./device-fit-identity";
import { resolveOrdinalSizeSortKey } from "./size-sort-policy";
import { readNonBlankString } from "../kernel/text";
import { ML_PER_US_FLUID_OUNCE } from "../kernel/units.ts";
import { formatCompactNumber, formatTokenLabel } from "./token-label";
import { readWallArtLayoutToken } from "./wall-art-layout";
import { captureGroup } from "../kernel/required";

/** What a label may draw on besides the token. */
type SizeLabelContext = {
  /** The supplier's own size label (raw), or the picker label when ordering. */
  readonly displayLabel?: string | null;
  /** One priced variant's stored fact evidence (device brand and model). */
  readonly evidence?: UnknownRecord | null;
};

/**
 * Position in a size picker, smallest first, compared element by element. The
 * first element groups kinds: 0 named scales, 1 measurements, 2 capacities,
 * 3 counts, 4 device size classes.
 */
type SizeOrder = readonly number[];

type SizeTokenKind<Parts> = {
  readonly prefix: string;
  readonly read: (token: string) => Parts | null;
  readonly label: (parts: Parts, context: SizeLabelContext) => string | null;
  readonly order: (parts: Parts, context: SizeLabelContext) => SizeOrder | null;
};

type SizeTokenReader = {
  readonly prefix: string;
  readonly label: SizeTokenAnswer<string>;
  readonly order: SizeTokenAnswer<SizeOrder>;
};

type SizeTokenAnswer<Value> = (
  token: string,
  context: SizeLabelContext
) => Value | null | undefined;

function defineKind<Parts>({
  prefix,
  read,
  label,
  order,
}: SizeTokenKind<Parts>): SizeTokenReader {
  const answer =
    <Value>(
      say: (parts: Parts, context: SizeLabelContext) => Value | null
    ): SizeTokenAnswer<Value> =>
    (token, context) => {
      const parts = read(token);
      return parts === null ? undefined : say(parts, context);
    };
  return { prefix, label: answer(label), order: answer(order) };
}

type Dimension = { widthTenthsMm: number; heightTenthsMm: number };

function parsePositiveDigits(value: string, start: number, end: number): number {
  if (start >= end) return -1;
  let num = 0;
  for (let i = start; i < end; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return -1;
    num = num * 10 + (code - 48);
  }
  return num;
}

function readDimension(prefix: string, token: string): Dimension | null {
  const prefixLen = prefix.length;
  if (
    token.length < prefixLen + 8 ||
    !token.startsWith(prefix) ||
    token.charCodeAt(prefixLen) !== 58 ||
    token.charCodeAt(prefixLen + 1) !== 100 ||
    token.charCodeAt(prefixLen + 2) !== 105 ||
    token.charCodeAt(prefixLen + 3) !== 109 ||
    token.charCodeAt(prefixLen + 4) !== 58
  ) {
    return null;
  }
  const start = prefixLen + 5;
  const xIndex = token.indexOf("x", start);
  if (xIndex <= start || xIndex >= token.length - 1) return null;
  const widthTenthsMm = parsePositiveDigits(token, start, xIndex);
  if (widthTenthsMm < 0) return null;
  const heightTenthsMm = parsePositiveDigits(token, xIndex + 1, token.length);
  if (heightTenthsMm < 0) return null;
  return { widthTenthsMm, heightTenthsMm };
}

const WALL_ART_DIAM_RE = /^wall-art:diam:([1-9]\d*)$/;
const HOME_BOX_RE = /^home-stationery:box:(\d+)x(\d+)x(\d+)$/;
const HOME_STRAP_BOX_RE = /^home-stationery:strap:(\d+)-(\d+):box:(\d+)x(\d+)x(\d+)$/;
const HOME_LEN_RE = /^home-stationery:len:(\d+)$/;
const HOME_PAPER_RE = /^home-stationery:paper:([a-z0-9-]+)$/i;
const ISO_A_PAPER_RE = /^a\d+$/;
const APPAREL_SIMPLE_TOKEN_RE = /^(?:\d*x{0,3}[sml]t?|\d+[tmyx])$/;
const APPAREL_AGE_RANGE_RE = /^(\d+)-(\d+)([tmy])$/;
const APPAREL_LETTER_RANGE_RE = /^(\d*x{0,3}[sml])-(\d*x{0,3}[sml])$/;
const APPAREL_YOUTH_PREFIX_RE = /^y(?=\d*x{0,3}[sml]$)/;
const APPAREL_WAIST_RE = /^apparel:waist:(\d+)(?::inseam:(\d+))?$/;
const FOOTWEAR_ALPHA_RE = /^footwear:alpha:([a-z0-9]+)$/i;
const FOOTWEAR_SIZE_RE =
  /^footwear:(us|eu|uk)(?:-(mens|womens|kids|youth|unisex))?:(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/i;
const PET_SIZE_RE = /^pet:size:([a-z0-9-]+)$/i;
const PUZZLE_PIECES_RE = /^puzzle:pieces:(\d+)$/;
const DEVICE_LAPTOP_RE = /^device-fit:laptop-(\d+)(?:-(\d))?in$/;
const DEVICE_WATCH_RE = /^device-fit:watch-case-(\d+)(?:-(\d+))?mm$/;
const SUPPLIER_SIZE_RE = /^supplier-size:(.+):([^:]+)$/;
const MODEL_ONE_SIZE_RE = /^model-size:([a-z0-9-]+):one-size$/;
const SLUG_NON_ALNUM_RE = /[^a-z0-9]+/g;
const SLUG_EDGE_DASH_RE = /^-+|-+$/g;

function dimensionOrder({ widthTenthsMm, heightTenthsMm }: Dimension): SizeOrder {
  return [1, widthTenthsMm, heightTenthsMm, widthTenthsMm, heightTenthsMm];
}

function formatDimensionInches({ widthTenthsMm, heightTenthsMm }: Dimension): string {
  return `${formatInchValue(widthTenthsMm / 254)}" x ${formatInchValue(heightTenthsMm / 254)}"`;
}

function labelInches(value: number): number {
  const nearestWhole = Math.round(value);
  return Math.abs(value - nearestWhole) < 0.03
    ? nearestWhole
    : Math.round(value * 10) / 10;
}

function formatInchValue(value: number): string {
  const shown = labelInches(value);
  return Number.isInteger(shown) ? String(shown) : formatCompactNumber(shown);
}

/**
 * The tenths of a millimetre a measured width or height is keyed by: the length
 * its size label shows, so one key reads as one label. Suppliers state one
 * physical size in metric, in inches to two decimals, rounded to one (A4 is
 * 210 × 297 mm, 8.27 × 11.69 in and 8.3 × 11.7 in), or measure it a millimetre
 * apart between products; a finer key would show sellers the same label twice
 * and price the suppliers on different options. Nominal inch sizes sit on the
 * grid already.
 */
export function sizeKeyTenthsMm(millimetres: number): number {
  return Math.round(labelInches(millimetres / 25.4) * 254);
}

const wallArtDimension = defineKind({
  prefix: "wall-art",
  read: token => readDimension("wall-art", token),
  label: dimension => {
    const { widthTenthsMm: width, heightTenthsMm: height } = dimension;
    const orientation =
      width === height ? "Square" : width < height ? "Portrait" : "Landscape";
    return `${formatDimensionInches(dimension)} · ${orientation}`;
  },
  order: dimensionOrder,
});

const wallArtDiameter = defineKind({
  prefix: "wall-art",
  read: token => {
    const match = WALL_ART_DIAM_RE.exec(token);
    return match ? { diameterTenthsMm: Number(match[1]) } : null;
  },
  label: ({ diameterTenthsMm }) => `Ø ${formatInchValue(diameterTenthsMm / 254)}"`,
  order: ({ diameterTenthsMm }) => [1, diameterTenthsMm, diameterTenthsMm, diameterTenthsMm, diameterTenthsMm],
});

const wallArtLayout = defineKind({
  prefix: "wall-art",
  read: readWallArtLayoutToken,
  label: (layout, { displayLabel }) => {
    const components = layout.components
      .map(
        part =>
          `${formatCompactNumber(part.widthMm / 25.4)}" × ${formatCompactNumber(part.heightMm / 25.4)}"`
      )
      .join(", ");
    return [displayLabel?.trim(), `${layout.quantity} prints`, components]
      .filter(Boolean)
      .join(" · ");
  },
  order: () => null,
});

const homeStationeryDimension = defineKind({
  prefix: "home-stationery",
  read: token => readDimension("home-stationery", token),
  label: formatDimensionInches,
  order: dimensionOrder,
});

type Box = { tenthsMm: readonly number[] };

const homeStationeryBox = defineKind({
  prefix: "home-stationery",
  read: (token): Box | null => {
    const match = HOME_BOX_RE.exec(token);
    if (!match) return null;
    const tenthsMm = match.slice(1).map(Number);
    const descending = tenthsMm.every((value, index) => value > 0 && value <= (tenthsMm[index - 1] ?? value));
    return descending ? { tenthsMm } : null;
  },
  label: ({ tenthsMm }) => tenthsMm.map(value => `${formatInchValue(value / 254)}"`).join(" x "),
  order: ({ tenthsMm }) => [1, ...[...tenthsMm].reverse()],
});

const homeStationeryStrapBox = defineKind({
  prefix: "home-stationery",
  read: token => {
    const match = HOME_STRAP_BOX_RE.exec(token);
    if (!match) return null;
    const [strapMin, strapMax, ...box] = match.slice(1).map(Number);
    return strapMin !== undefined && strapMax !== undefined && strapMin < strapMax ? { strapMin, strapMax, box } : null;
  },
  label: ({ strapMin, strapMax }) => `Strap ${formatInchValue(strapMin / 254)}–${formatInchValue(strapMax / 254)}"`,
  order: ({ strapMin, strapMax, box }) => [1, strapMin, strapMax, ...box],
});

const homeStationeryLength = defineKind({
  prefix: "home-stationery",
  read: token => {
    const match = HOME_LEN_RE.exec(token);
    return match ? { lengthTenthsMm: Number(match[1]) } : null;
  },
  label: ({ lengthTenthsMm }) => {
    const inches = lengthTenthsMm / 254;
    const nearestWhole = Math.round(inches);
    return Math.abs(inches - nearestWhole) < 0.03
      ? `${nearestWhole}"`
      : `${String(Math.round(inches * 100) / 100)}"`;
  },
  order: ({ lengthTenthsMm }) => [1, lengthTenthsMm, lengthTenthsMm, lengthTenthsMm, lengthTenthsMm],
});

const homeStationeryPaper = defineKind({
  prefix: "home-stationery",
  read: token => {
    const match = HOME_PAPER_RE.exec(token);
    return match ? { paper: captureGroup(match, 1).toLowerCase() } : null;
  },
  label: ({ paper }) => {
    if (ISO_A_PAPER_RE.test(paper)) return paper.toUpperCase();
    if (paper === "us-letter") return "US letter";
    return formatTokenLabel(paper);
  },
  order: ({ paper }) => ordinalOrder(`home-stationery:paper:${paper}`),
});

type Capacity = { amount: number; unit: string };

const CAPACITY_RE = /^(?:pet:)?capacity:(\d+(?:\.\d+)?)([a-z]+)$/i;

function readCapacity(prefix: string, token: string): Capacity | null {
  if (!token.startsWith(`${prefix}:`)) return null;
  const match = CAPACITY_RE.exec(token);
  return match ? { amount: Number(match[1]), unit: captureGroup(match, 2).toLowerCase() } : null;
}

const lookupMillilitresPerUnit = createClosedStringLookup<number>({
  ml: 1,
  cl: 10,
  l: 1000,
  oz: ML_PER_US_FLUID_OUNCE,
});

function capacityOrder({ amount, unit }: Capacity): SizeOrder | null {
  const factor = lookupMillilitresPerUnit(unit);
  return factor === undefined ? null : [2, amount * factor];
}

function formatCapacity({ amount, unit }: Capacity): string {
  return `${formatCompactNumber(amount)} ${unit}`;
}

const capacity = defineKind({
  prefix: "capacity",
  read: token => readCapacity("capacity", token),
  label: formatCapacity,
  order: capacityOrder,
});

function ordinalOrder(token: string): SizeOrder | null {
  const key = resolveOrdinalSizeSortKey(token);
  return key
    ? [0, key.scaleRank, key.sortRank, key.lowerRank, key.upperRank]
    : null;
}

const APPAREL_SIZE_FAMILY_LABELS = {
  "adult-range": "Adult",
  numeric: "Size",
  "height-cm": "",
  headwear: "",
  "sock-range": "",
} as const satisfies Readonly<Record<string, string>>;

const lookupApparelSizeFamilyLabel = createClosedStringLookup<string>(
  APPAREL_SIZE_FAMILY_LABELS
);

function formatApparelSizeLabel(parts: readonly string[]): string | null {
  const [family, ...sizes] = parts;
  if (!family) return null;

  const familyLabel =
    lookupApparelSizeFamilyLabel(family) ?? formatTokenLabel(family);
  const sizeLabels = sizes.map(size =>
    family === "height-cm"
      ? `${size} cm`
      : formatApparelSizeToken(
          family === "youth" ? size.replace(APPAREL_YOUTH_PREFIX_RE, "") : size
        )
  );
  return [familyLabel, ...sizeLabels].filter(Boolean).join(" ") || null;
}

function formatApparelSizeToken(token: string): string {
  if (APPAREL_SIMPLE_TOKEN_RE.test(token)) {
    return token.toUpperCase();
  }

  const ageRange = APPAREL_AGE_RANGE_RE.exec(token);
  if (ageRange) {
    return `${ageRange[1]}–${ageRange[2]}${captureGroup(ageRange, 3).toUpperCase()}`;
  }

  const letterRange = APPAREL_LETTER_RANGE_RE.exec(token);
  if (letterRange) {
    return `${captureGroup(letterRange, 1).toUpperCase()}/${captureGroup(letterRange, 2).toUpperCase()}`;
  }

  return formatTokenLabel(token);
}

const apparelWaist = defineKind({
  prefix: "apparel",
  read: token => {
    const match = APPAREL_WAIST_RE.exec(token);
    return match
      ? { waist: Number(match[1]), inseam: match[2] ? Number(match[2]) : null }
      : null;
  },
  label: ({ waist, inseam }) =>
    inseam === null ? `Waist ${waist}` : `Waist ${waist} Inseam ${inseam}`,
  order: ({ waist, inseam }) => [0, 45_000, waist, inseam ?? 0, inseam ?? 0],
});

const apparel = defineKind({
  prefix: "apparel",
  read: token => {
    const lower = token.toLowerCase();
    const parts = lower.split(":").slice(1).filter(Boolean);
    return parts.length > 0 ? { token: lower, parts } : null;
  },
  label: ({ parts }) => formatApparelSizeLabel(parts),
  order: ({ token, parts }) =>
    ordinalOrder(
      parts.length === 2 && token === `apparel:${parts[0]}:${parts[1]}`
        ? token
        : `apparel:${parts.join(":")}`
    ),
});

const FOOTWEAR_AUDIENCE_LABELS = {
  mens: "men's",
  womens: "women's",
  kids: "kids'",
  youth: "youth",
  unisex: "unisex",
} as const satisfies Readonly<Record<string, string>>;

const lookupFootwearAudienceLabel = createClosedStringLookup<string>(
  FOOTWEAR_AUDIENCE_LABELS
);

const footwear = defineKind({
  prefix: "footwear",
  read: token => {
    const alpha = FOOTWEAR_ALPHA_RE.exec(token);
    if (alpha) return { token, label: captureGroup(alpha, 1).toUpperCase() };
    const size = FOOTWEAR_SIZE_RE.exec(token);
    if (!size) return null;
    const audience = size[2]
      ? lookupFootwearAudienceLabel(size[2].toLowerCase())
      : null;
    const label = [
      captureGroup(size, 1).toUpperCase(),
      audience,
      size[4] ? `${size[3]}–${size[4]}` : size[3],
    ]
      .filter(Boolean)
      .join(" ");
    return { token, label };
  },
  label: ({ label }) => label,
  order: ({ token }) => ordinalOrder(token),
});

const petSize = defineKind({
  prefix: "pet",
  read: token => {
    const match = PET_SIZE_RE.exec(token);
    return match ? { size: captureGroup(match, 1).toLowerCase() } : null;
  },
  label: ({ size }) => `Pet ${formatApparelSizeToken(size)}`,
  order: ({ size }) => ordinalOrder(`pet:size:${size}`),
});

const petCapacity = defineKind({
  prefix: "pet",
  read: token => readCapacity("pet", token),
  label: formatCapacity,
  order: capacityOrder,
});

const puzzlePieces = defineKind({
  prefix: "puzzle",
  read: token => {
    const match = PUZZLE_PIECES_RE.exec(token);
    return match ? { count: Number(match[1]) } : null;
  },
  label: ({ count }) => `${count} pieces`,
  order: ({ count }) => [3, count],
});

const deviceSizeClass = defineKind({
  prefix: "device-fit",
  read: token => {
    const laptop = DEVICE_LAPTOP_RE.exec(token);
    if (laptop) {
      const inches = Number(`${laptop[1]}${laptop[2] ? `.${laptop[2]}` : ""}`);
      return { label: `${inches}" laptop`, lower: inches * 25.4, upper: inches * 25.4 };
    }
    const watchCase = DEVICE_WATCH_RE.exec(token);
    if (watchCase) {
      const lower = Number(watchCase[1]);
      const upper = watchCase[2] ? Number(watchCase[2]) : lower;
      return {
        label: `${lower}${watchCase[2] ? `–${upper}` : ""} mm case`,
        lower,
        upper,
      };
    }
    return null;
  },
  label: ({ label }) => label,
  order: ({ lower, upper }) => [4, lower, upper],
});

const deviceModel = defineKind({
  prefix: "device-fit",
  read: token => {
    const model = token.slice("device-fit:".length);
    return token.startsWith("device-fit:") && model ? { model } : null;
  },
  label: ({ model: token }, { evidence }) => {
    const identity = deviceIdentityFromToken(token);
    const model = identity?.model ?? readNonBlankString(evidence?.model);
    if (!model) return readNonBlankString(evidence?.raw);
    const brand = identity?.brand ?? readNonBlankString(evidence?.brand);
    return brand && !model.toLowerCase().startsWith(brand.toLowerCase())
      ? `${brand} ${model}`
      : model;
  },
  order: () => null,
});

export function slugifyOpaqueToken(value: string): string {
  return value
    .toLowerCase()
    .replace(SLUG_NON_ALNUM_RE, "-")
    .replace(SLUG_EDGE_DASH_RE, "");
}

const LITERAL_SUPPLIER_ALPHA_SIZE_LABELS = new Set([
  "XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL", "6XL", "7XL",
]);

type ReviewedSupplierSizeName = { label: string; scaleToken?: string };
const REVIEWED_SUPPLIER_SIZE_NAMES = {
  "printify:4073": selector => {
    const match = /^(\d*x{0,3}[sml])r$/.exec(selector);
    return match
      ? { label: `${captureGroup(match, 1).toUpperCase()} Regular`, scaleToken: captureGroup(match, 1) }
      : null;
  },
  "printify:5472": selector =>
    /^\d+$/.test(selector) ? { label: `US women's ${selector}` } : null,
  "printify:2943": selector =>
    /^\d+$/.test(selector) ? { label: `US ring size ${selector}` } : null,
  "printify:2944": selector =>
    /^\d+$/.test(selector) ? { label: `US ring size ${selector}` } : null,
} as const satisfies Readonly<
  Record<string, (selector: string) => ReviewedSupplierSizeName | null>
>;

const lookupReviewedSupplierSizeNamer = createClosedStringLookup<
  (selector: string) => ReviewedSupplierSizeName | null
>(REVIEWED_SUPPLIER_SIZE_NAMES);

function readReviewedSupplierSizeName(
  owner: string,
  selector: string
): ReviewedSupplierSizeName | null {
  return lookupReviewedSupplierSizeNamer(owner)?.(selector) ?? null;
}

const supplierSize = defineKind({
  prefix: "supplier-size",
  read: token => {
    const match = SUPPLIER_SIZE_RE.exec(token);
    return match ? { owner: captureGroup(match, 1), selector: captureGroup(match, 2) } : null;
  },
  label: ({ owner, selector }, { displayLabel }) => {
    const label = displayLabel?.trim();
    const reviewed = readReviewedSupplierSizeName(owner, selector);
    if (reviewed) return reviewed.label;
    if (selector.startsWith("literal-")) return label || null;
    if (label && slugifyOpaqueToken(label) === selector) return label;
    return formatTokenLabel(selector);
  },
  order: ({ owner, selector }, { displayLabel }) => {
    const scaleToken = readReviewedSupplierSizeName(owner, selector)?.scaleToken;
    if (scaleToken) return ordinalOrder(scaleToken);
    if (selector.startsWith("literal-")) {
      const label = displayLabel?.split(" — ")[0]?.trim().toUpperCase() ?? "";
      return LITERAL_SUPPLIER_ALPHA_SIZE_LABELS.has(label) ? ordinalOrder(label) : null;
    }
    return resolveOrdinalSizeSortKey(selector)?.scale === "apparel:adult"
      ? ordinalOrder(selector)
      : null;
  },
});

const modelOneSize = defineKind({
  prefix: "model-size",
  read: token => {
    const match = MODEL_ONE_SIZE_RE.exec(token);
    return match ? { canonicalId: captureGroup(match, 1) } : null;
  },
  label: () => "One size",
  order: () => ordinalOrder("apparel:one-size"),
});

const SIZE_TOKEN_KINDS: readonly SizeTokenReader[] = [
  wallArtDimension,
  wallArtDiameter,
  wallArtLayout,
  homeStationeryDimension,
  homeStationeryBox,
  homeStationeryStrapBox,
  homeStationeryLength,
  homeStationeryPaper,
  capacity,
  apparelWaist,
  apparel,
  footwear,
  petSize,
  petCapacity,
  puzzlePieces,
  deviceSizeClass,
  deviceModel,
  supplierSize,
  modelOneSize,
];

const KINDS_BY_PREFIX = new Map<string, SizeTokenReader[]>();
for (const kind of SIZE_TOKEN_KINDS) {
  const kinds = KINDS_BY_PREFIX.get(kind.prefix);
  if (kinds) kinds.push(kind);
  else KINDS_BY_PREFIX.set(kind.prefix, [kind]);
}

const EMPTY_SIZE_LABEL_CONTEXT: SizeLabelContext = {};

function answerSizeToken<Value>(
  token: string | null | undefined,
  answerOf: (kind: SizeTokenReader) => SizeTokenAnswer<Value>,
  context: SizeLabelContext
): Value | null {
  const trimmed = token?.trim() ?? "";
  const prefix = trimmed.slice(0, Math.max(0, trimmed.indexOf(":")));
  for (const kind of KINDS_BY_PREFIX.get(prefix) ?? []) {
    const answer = answerOf(kind)(trimmed, context);
    if (answer !== undefined) return answer;
  }
  return null;
}

export function formatSizeTokenLabel(
  token: string | null | undefined,
  context: SizeLabelContext = EMPTY_SIZE_LABEL_CONTEXT
): string | null {
  return answerSizeToken(token, kind => kind.label, context);
}

export function sizeTokenOrder(
  token: string | null | undefined,
  context: SizeLabelContext = EMPTY_SIZE_LABEL_CONTEXT
): SizeOrder | null {
  return answerSizeToken(token, kind => kind.order, context);
}

/** One measured length (a pin's diameter) in tenths of a millimetre. */
export function lengthSizeToken(lengthTenthsMm: number): string {
  return `home-stationery:len:${lengthTenthsMm}`;
}

/** A measured width and height (a tote, an apron), keyed like its label. */
export function dimensionSizeToken(widthMm: number, heightMm: number): string | null {
  if (!(widthMm > 0 && heightMm > 0)) return null;
  return `home-stationery:dim:${sizeKeyTenthsMm(widthMm)}x${sizeKeyTenthsMm(heightMm)}`;
}

/**
 * A bag's three measured lengths, keyed like a width or height and sorted:
 * suppliers name one bag's axes differently (a backpack's depth is its
 * "width" at one, its "length" at another), so only the set of lengths is
 * comparable.
 */
export function boxSizeToken(millimetres: readonly number[]): string | null {
  if (millimetres.length !== 3 || !millimetres.every(value => Number.isFinite(value) && value > 0)) return null;
  const keys = millimetres.map(sizeKeyTenthsMm).sort((a, b) => b - a);
  return `home-stationery:box:${keys.join("x")}`;
}

/**
 * A bag sold by strap size (a fanny pack's S/M and M/L): the strap's measured
 * range and the body's lengths. Equal straps on equal bodies are one size.
 */
export function strapBoxSizeToken(strapMinMm: number, strapMaxMm: number, bodyMm: readonly number[]): string | null {
  const box = boxSizeToken(bodyMm);
  if (!box || !(strapMinMm > 0 && strapMaxMm > strapMinMm)) return null;
  return `home-stationery:strap:${sizeKeyTenthsMm(strapMinMm)}-${sizeKeyTenthsMm(strapMaxMm)}:box:${box.slice("home-stationery:box:".length)}`;
}

export function puzzlePiecesSizeToken(count: number): string {
  return `puzzle:pieces:${count}`;
}

/** A reviewed selector of one supplier product; `productId` is lowercased. */
export function supplierSizeToken(productId: string, selector: string): string {
  return `supplier-size:${productId.trim().toLowerCase()}:${selector}`;
}


/** The one size of a branded model, keyed by its canonical product. */
export function modelOneSizeToken(canonicalProductId: string): string {
  return `model-size:${canonicalProductId.trim().toLowerCase()}:one-size`;
}
