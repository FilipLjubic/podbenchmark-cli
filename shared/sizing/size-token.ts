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

type SizeTokenReader = (token: string) => {
  readonly label: (context: SizeLabelContext) => string | null;
  readonly order: (context: SizeLabelContext) => SizeOrder | null;
} | null;

type DefinedSizeTokenKind<Name extends string> = {
  readonly name: Name;
  readonly prefix: string;
  readonly read: SizeTokenReader;
};

function defineKind<const Name extends string, Parts>(
  name: Name,
  kind: SizeTokenKind<Parts>
): DefinedSizeTokenKind<Name> {
  return {
    name,
    prefix: kind.prefix,
    read: token => {
      const parts = kind.read(token);
      return parts === null
        ? null
        : {
            label: context => kind.label(parts, context),
            order: context => kind.order(parts, context),
          };
    },
  };
}

type Dimension = { widthTenthsMm: number; heightTenthsMm: number };

function readDimension(prefix: string, token: string): Dimension | null {
  const match = /^([a-z0-9-]+):dim:(\d+)x(\d+)$/.exec(token);
  if (match?.[1] !== prefix) return null;
  return { widthTenthsMm: Number(match[2]), heightTenthsMm: Number(match[3]) };
}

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

const wallArtDimension = defineKind("wallArtDimension", {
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

const wallArtDiameter = defineKind("wallArtDiameter", {
  prefix: "wall-art",
  read: token => {
    const match = /^wall-art:diam:([1-9]\d*)$/.exec(token);
    return match ? { diameterTenthsMm: Number(match[1]) } : null;
  },
  label: ({ diameterTenthsMm }) => `Ø ${formatInchValue(diameterTenthsMm / 254)}"`,
  order: ({ diameterTenthsMm }) => [1, diameterTenthsMm, diameterTenthsMm, diameterTenthsMm, diameterTenthsMm],
});

const wallArtLayout = defineKind("wallArtLayout", {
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

const homeStationeryDimension = defineKind("homeStationeryDimension", {
  prefix: "home-stationery",
  read: token => readDimension("home-stationery", token),
  label: formatDimensionInches,
  order: dimensionOrder,
});

type Box = { tenthsMm: readonly number[] };

const homeStationeryBox = defineKind("homeStationeryBox", {
  prefix: "home-stationery",
  read: (token): Box | null => {
    const match = /^home-stationery:box:(\d+)x(\d+)x(\d+)$/.exec(token);
    if (!match) return null;
    const tenthsMm = match.slice(1).map(Number);
    const descending = tenthsMm.every((value, index) => value > 0 && value <= (tenthsMm[index - 1] ?? value));
    return descending ? { tenthsMm } : null;
  },
  label: ({ tenthsMm }) => tenthsMm.map(value => `${formatInchValue(value / 254)}"`).join(" x "),
  order: ({ tenthsMm }) => [1, ...[...tenthsMm].reverse()],
});

const homeStationeryStrapBox = defineKind("homeStationeryStrapBox", {
  prefix: "home-stationery",
  read: token => {
    const match = /^home-stationery:strap:(\d+)-(\d+):box:(\d+)x(\d+)x(\d+)$/.exec(token);
    if (!match) return null;
    const [strapMin, strapMax, ...box] = match.slice(1).map(Number);
    return strapMin !== undefined && strapMax !== undefined && strapMin < strapMax ? { strapMin, strapMax, box } : null;
  },
  label: ({ strapMin, strapMax }) => `Strap ${formatInchValue(strapMin / 254)}–${formatInchValue(strapMax / 254)}"`,
  order: ({ strapMin, strapMax, box }) => [1, strapMin, strapMax, ...box],
});

const homeStationeryLength = defineKind("homeStationeryLength", {
  prefix: "home-stationery",
  read: token => {
    const match = /^home-stationery:len:(\d+)$/.exec(token);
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

const homeStationeryPaper = defineKind("homeStationeryPaper", {
  prefix: "home-stationery",
  read: token => {
    const match = /^home-stationery:paper:([a-z0-9-]+)$/i.exec(token);
    return match ? { paper: captureGroup(match, 1).toLowerCase() } : null;
  },
  label: ({ paper }) => {
    if (/^a\d+$/.test(paper)) return paper.toUpperCase();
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

const capacity = defineKind("capacity", {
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
          family === "youth" ? size.replace(/^y(?=\d*x{0,3}[sml]$)/, "") : size
        )
  );
  return [familyLabel, ...sizeLabels].filter(Boolean).join(" ") || null;
}

function formatApparelSizeToken(token: string): string {
  if (/^(?:\d*x{0,3}[sml]t?|\d+[tmyx])$/.test(token)) {
    return token.toUpperCase();
  }

  const ageRange = /^(\d+)-(\d+)([tmy])$/.exec(token);
  if (ageRange) {
    return `${ageRange[1]}–${ageRange[2]}${captureGroup(ageRange, 3).toUpperCase()}`;
  }

  const letterRange = /^(\d*x{0,3}[sml])-(\d*x{0,3}[sml])$/.exec(token);
  if (letterRange) {
    return `${captureGroup(letterRange, 1).toUpperCase()}/${captureGroup(letterRange, 2).toUpperCase()}`;
  }

  return formatTokenLabel(token);
}

const apparelWaist = defineKind("apparelWaist", {
  prefix: "apparel",
  read: token => {
    const match = /^apparel:waist:(\d+)(?::inseam:(\d+))?$/.exec(token);
    return match
      ? { waist: Number(match[1]), inseam: match[2] ? Number(match[2]) : null }
      : null;
  },
  label: ({ waist, inseam }) =>
    inseam === null ? `Waist ${waist}` : `Waist ${waist} Inseam ${inseam}`,
  order: ({ waist, inseam }) => [0, 45_000, waist, inseam ?? 0, inseam ?? 0],
});

const apparel = defineKind("apparel", {
  prefix: "apparel",
  read: token => {
    const parts = token.toLowerCase().split(":").slice(1).filter(Boolean);
    return parts.length > 0 ? { parts } : null;
  },
  label: ({ parts }) => formatApparelSizeLabel(parts),
  order: ({ parts }) => ordinalOrder(`apparel:${parts.join(":")}`),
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

const footwear = defineKind("footwear", {
  prefix: "footwear",
  read: token => {
    const alpha = /^footwear:alpha:([a-z0-9]+)$/i.exec(token);
    if (alpha) return { token, label: captureGroup(alpha, 1).toUpperCase() };
    const size =
      /^footwear:(us|eu|uk)(?:-(mens|womens|kids|youth|unisex))?:(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/i.exec(
        token
      );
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

const petSize = defineKind("petSize", {
  prefix: "pet",
  read: token => {
    const match = /^pet:size:([a-z0-9-]+)$/i.exec(token);
    return match ? { size: captureGroup(match, 1).toLowerCase() } : null;
  },
  label: ({ size }) => `Pet ${formatApparelSizeToken(size)}`,
  order: ({ size }) => ordinalOrder(`pet:size:${size}`),
});

const petCapacity = defineKind("petCapacity", {
  prefix: "pet",
  read: token => readCapacity("pet", token),
  label: formatCapacity,
  order: capacityOrder,
});

const puzzlePieces = defineKind("puzzlePieces", {
  prefix: "puzzle",
  read: token => {
    const match = /^puzzle:pieces:(\d+)$/.exec(token);
    return match ? { count: Number(match[1]) } : null;
  },
  label: ({ count }) => `${count} pieces`,
  order: ({ count }) => [3, count],
});

const deviceSizeClass = defineKind("deviceSizeClass", {
  prefix: "device-fit",
  read: token => {
    const laptop = /^device-fit:laptop-(\d+)(?:-(\d))?in$/.exec(token);
    if (laptop) {
      const inches = Number(`${laptop[1]}${laptop[2] ? `.${laptop[2]}` : ""}`);
      return { label: `${inches}" laptop`, lower: inches * 25.4, upper: inches * 25.4 };
    }
    const watchCase = /^device-fit:watch-case-(\d+)(?:-(\d+))?mm$/.exec(token);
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

const deviceModel = defineKind("deviceModel", {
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
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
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

const supplierSize = defineKind("supplierSize", {
  prefix: "supplier-size",
  read: token => {
    const match = /^supplier-size:(.+):([^:]+)$/.exec(token);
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

const modelOneSize = defineKind("modelOneSize", {
  prefix: "model-size",
  read: token => {
    const match = /^model-size:([a-z0-9-]+):one-size$/.exec(token);
    return match ? { canonicalId: captureGroup(match, 1) } : null;
  },
  label: () => "One size",
  order: () => ordinalOrder("apparel:one-size"),
});

const SIZE_TOKEN_KINDS = [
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
] as const;

type SizeTokenKindName = (typeof SIZE_TOKEN_KINDS)[number]["name"];

/** A token read as its kind; label and order take the context the caller has. */
type SizeTokenReading = {
  readonly kind: SizeTokenKindName;
  label(context?: SizeLabelContext): string | null;
  order(context?: SizeLabelContext): SizeOrder | null;
};

const KINDS_BY_PREFIX = (() => {
  const byPrefix = new Map<string, (typeof SIZE_TOKEN_KINDS)[number][]>();
  for (const kind of SIZE_TOKEN_KINDS) {
    const entries = byPrefix.get(kind.prefix) ?? [];
    entries.push(kind);
    byPrefix.set(kind.prefix, entries);
  }
  return byPrefix;
})();

/** The token's kind and parts, or null for a token no kind reads. */
export function readSizeToken(token: string | null | undefined): SizeTokenReading | null {
  const trimmed = token?.trim();
  if (!trimmed) return null;
  const prefix = trimmed.slice(0, trimmed.indexOf(":"));
  for (const kind of KINDS_BY_PREFIX.get(prefix) ?? []) {
    const reading = kind.read(trimmed);
    if (reading === null) continue;
    return {
      kind: kind.name,
      label: (context = {}) => reading.label(context),
      order: (context = {}) => reading.order(context),
    };
  }
  return null;
}

export function formatSizeTokenLabel(
  token: string | null | undefined,
  context: SizeLabelContext = {}
): string | null {
  return readSizeToken(token)?.label(context) ?? null;
}

export function sizeTokenOrder(
  token: string | null | undefined,
  context: SizeLabelContext = {}
): SizeOrder | null {
  return readSizeToken(token)?.order(context) ?? null;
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
