import type { ColorFamily } from "../data/color-families";
import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import { srgbHexToOklab } from "./oklab";

/**
 * Bump whenever any color's family or texture can change: picker evidence
 * stores each shade's family, and its projection version includes this one,
 * so a bump re-materializes the stored families.
 */
export const PICKER_COLOR_CLASSIFIER_VERSION = "2026-11-07.1";

const PICKER_COLOR_TEXTURES = [
  "solid",
  "heather",
  "washed",
  "pattern",
] as const;

export type PickerColorTexture = (typeof PICKER_COLOR_TEXTURES)[number];

/**
 * Two solids or two heathers of one family can stand in for each other at
 * any distance; a washed shade or a pattern stands in only for a
 * near-identical swatch.
 */
export const INTERCHANGEABLE_PICKER_COLOR_TEXTURES: ReadonlySet<PickerColorTexture> =
  new Set(["solid", "heather"]);

export type PickerColorClass = {
  /** Null when the option is not a color a seller would filter by. */
  family: ColorFamily | null;
  texture: PickerColorTexture;
};

const PATTERN =
  /\b(tie ?dye[sd]?|dip ?dye[sd]?|spiral|camo|camouflage|cyclone|rainbow|multi(?:colou?r)?|stripes?|striped|plaid|leopard|floral|swirl|ombre|galaxy|scrunch|reverse dye|color ?block|colou?rblock|psychedelic)\b/;
const HEATHER =
  /\b(antique|heathers?|heathered|melange|mélange|tri ?blend|triblend|cvc|slub|marbled?|speckled?|flecked?|marled?|mock twist)\b/;
const WASHED =
  /\b(vintage|garment ?dyed|pigment(?: dyed)?|acid ?wash(?:ed)?|mineral ?wash(?:ed)?|stone ?wash(?:ed)?|washed|enzyme|vintage wash|snow ?wash(?:ed)?|faded)\b/;
const TEXTURE_WORDS = new RegExp(
  `${HEATHER.source}|${WASHED.source}|\\b(solid|blend|dyed)\\b`,
  "g"
);

const COLOR_WORD_FAMILIES = {
  white: "white",
  snow: "white",
  pfd: "white",
  optic: "white",
  black: "black",
  jet: "black",
  onyx: "black",
  ebony: "black",
  caviar: "black",
  grey: "gray",
  gray: "gray",
  charcoal: "gray",
  ash: "gray",
  silver: "gray",
  slate: "gray",
  graphite: "gray",
  pewter: "gray",
  gunmetal: "gray",
  smoke: "gray",
  steel: "gray",
  cement: "gray",
  concrete: "gray",
  asphalt: "gray",
  granite: "gray",
  pebble: "gray",
  storm: "gray",
  iron: "gray",
  carbon: "gray",
  lead: "gray",
  coal: "gray",
  dove: "gray",
  platinum: "gray",
  navy: "navy",
  midnight: "navy",
  oxford: "navy",
  ink: "navy",
  insignia: "navy",
  dusk: "navy",
  blue: "blue",
  royal: "blue",
  cobalt: "blue",
  sapphire: "blue",
  azure: "blue",
  sky: "blue",
  denim: "blue",
  indigo: "blue",
  turquoise: "blue",
  aqua: "blue",
  teal: "blue",
  cyan: "blue",
  carolina: "blue",
  columbia: "blue",
  chambray: "blue",
  ocean: "blue",
  saltwater: "blue",
  glacier: "blue",
  pacific: "blue",
  liberty: "blue",
  lagoon: "blue",
  cornflower: "blue",
  periwinkle: "blue",
  red: "red",
  cardinal: "red",
  maroon: "red",
  burgundy: "red",
  garnet: "red",
  wine: "red",
  cherry: "red",
  crimson: "red",
  scarlet: "red",
  ruby: "red",
  cranberry: "red",
  brick: "red",
  merlot: "red",
  oxblood: "red",
  bordeaux: "red",
  claret: "red",
  chili: "red",
  tomato: "red",
  rouge: "red",
  cherrywood: "red",
  green: "green",
  kelly: "green",
  forest: "green",
  olive: "green",
  military: "green",
  army: "green",
  sage: "green",
  mint: "green",
  lime: "green",
  emerald: "green",
  jade: "green",
  hunter: "green",
  moss: "green",
  pine: "green",
  kiwi: "green",
  pistachio: "green",
  seafoam: "green",
  celadon: "green",
  fern: "green",
  avocado: "green",
  eucalyptus: "green",
  cypress: "green",
  aloe: "green",
  agave: "green",
  loden: "green",
  spruce: "green",
  juniper: "green",
  basil: "green",
  cactus: "green",
  ivy: "green",
  clover: "green",
  shamrock: "green",
  matcha: "green",
  peppermint: "green",
  pickle: "green",
  wasabi: "green",
  artichoke: "green",
  yellow: "yellow",
  citrine: "yellow",
  gold: "yellow",
  mustard: "yellow",
  lemon: "yellow",
  butter: "yellow",
  daisy: "yellow",
  banana: "yellow",
  sunflower: "yellow",
  canary: "yellow",
  maize: "yellow",
  citrus: "yellow",
  orange: "orange",
  tangerine: "orange",
  pumpkin: "orange",
  peach: "orange",
  apricot: "orange",
  mango: "orange",
  rust: "orange",
  copper: "orange",
  terracotta: "orange",
  cantaloupe: "orange",
  papaya: "orange",
  persimmon: "orange",
  sunset: "orange",
  coral: "orange",
  melon: "orange",
  peachy: "orange",
  peche: "orange",
  terracota: "orange",
  fiesta: "orange",
  purple: "purple",
  violet: "purple",
  lavender: "purple",
  lilac: "purple",
  plum: "purple",
  eggplant: "purple",
  grape: "purple",
  orchid: "purple",
  amethyst: "purple",
  mauve: "purple",
  berry: "purple",
  boysenberry: "purple",
  lilak: "purple",
  aubergine: "purple",
  pink: "pink",
  fuchsia: "pink",
  magenta: "pink",
  rose: "pink",
  blush: "pink",
  salmon: "pink",
  azalea: "pink",
  raspberry: "pink",
  heliconia: "pink",
  bubblegum: "pink",
  flamingo: "pink",
  blossom: "pink",
  peony: "pink",
  crunchberry: "pink",
  fuschia: "pink",
  brown: "brown",
  chocolate: "brown",
  espresso: "brown",
  coffee: "brown",
  mocha: "brown",
  chestnut: "brown",
  cocoa: "brown",
  walnut: "brown",
  mahogany: "brown",
  cognac: "brown",
  caramel: "brown",
  cinnamon: "brown",
  sepia: "brown",
  umber: "brown",
  latte: "brown",
  adobe: "brown",
  cacao: "brown",
  sienna: "brown",
  sand: "neutral",
  natural: "neutral",
  cream: "neutral",
  ivory: "neutral",
  oatmeal: "neutral",
  oat: "neutral",
  bone: "neutral",
  ecru: "neutral",
  stone: "neutral",
  camel: "neutral",
  taupe: "neutral",
  tan: "neutral",
  beige: "neutral",
  nude: "neutral",
  linen: "neutral",
  vanilla: "neutral",
  biscuit: "neutral",
  desert: "neutral",
  dune: "neutral",
  wheat: "neutral",
  putty: "neutral",
  champagne: "neutral",
  parchment: "neutral",
  eggshell: "neutral",
  khaki: "neutral",
  dust: "neutral",
  mushroom: "neutral",
  sandshell: "neutral",
  shell: "neutral",
  coconut: "neutral",
  safari: "neutral",
  clear: null,
  transparent: null,
  frosted: null,
} satisfies Record<string, ColorFamily | null>;

const lookupColorWordFamily = createClosedStringLookup<ColorFamily | null>(
  COLOR_WORD_FAMILIES
);

const WEAK_COLOR_WORDS = new Set([
  "smoke",
  "storm",
  "oatmeal",
  "stone",
  "cream",
  "natural",
  "sand",
  "shell",
  "dust",
  "ivory",
  "bone",
]);

const REVIEWED_COLOR_CLASSES = {
  "ink blue": { family: "navy" },
  "india ink grey": { family: "gray" },
  "dark blue": { family: "navy" },
  "athletic heather": { family: "gray" },
  ballerina: { family: "pink" },
  burro: { family: "neutral" },
  clay: { family: "brown" },
  "french oak": { family: "neutral" },
  hemp: { family: "green" },
  hibiscus: { family: "pink" },
  hydrangea: { family: "blue" },
  iris: { family: "purple" },
  lapis: { family: "blue" },
  paprika: { family: "red" },
  sandstone: { family: "neutral" },
} satisfies Record<string, Partial<PickerColorClass>>;

const lookupReviewedColorClass = createClosedStringLookup<
  Partial<PickerColorClass>
>(REVIEWED_COLOR_CLASSES);

const DIACRITICS_RE = /[\u0300-\u036f]/g;
const SEP_RE = /[_-]+/g;
const NON_ALLOWED_COLOR_CHAR_RE = /[^a-z0-9/&+ ]+/g;
const MULTI_SPACE_RE = /\s+/g;
const SIDE_SPLIT_RE = /\s*(?:\/|&|\+|\band\b)\s*/;
const HAS_SIDE_DELIMITER_RE = /[/&+]|\band\b/;
const SOLID_BLEND_DYED_RE = /\b(?:solid|blend|dyed)\b/;

function normalizePickerColorName(label: string): string {
  const len = label.length;
  let hasNonAscii = false;
  let needsRewrite = false;
  let prevSpace = true;
  for (let i = 0; i < len; i += 1) {
    const code = label.charCodeAt(i);
    if (code >= 128) {
      hasNonAscii = true;
      needsRewrite = true;
      break;
    }
    if (code === 32) {
      if (prevSpace || i === len - 1) needsRewrite = true;
      prevSpace = true;
    } else if (
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 47 ||
      code === 38 ||
      code === 43
    ) {
      prevSpace = false;
    } else {
      needsRewrite = true;
      prevSpace = false;
    }
  }
  if (!needsRewrite) return label;
  const lowered = hasNonAscii
    ? label.toLowerCase().normalize("NFKD").replace(DIACRITICS_RE, "")
    : label.toLowerCase();
  return lowered
    .replace(SEP_RE, " ")
    .replace(NON_ALLOWED_COLOR_CHAR_RE, " ")
    .replace(MULTI_SPACE_RE, " ")
    .trim();
}

/**
 * Sort a picker color into one of the shared color families and a texture,
 * from the name a seller reads first and the swatch when the name has no
 * color word.
 */
export function classifyPickerColor(input: {
  label: string;
  hexes: readonly string[];
}): PickerColorClass {
  const name = normalizePickerColorName(input.label);
  const reviewed = lookupReviewedColorClass(name);
  if (reviewed?.family !== undefined && reviewed.texture !== undefined) {
    return { family: reviewed.family, texture: reviewed.texture };
  }
  const detected = detectTextureAndFamily(
    name,
    input.hexes,
    reviewed?.family === undefined
  );
  return {
    family:
      reviewed?.family !== undefined ? reviewed.family : detected.family,
    texture: reviewed?.texture ?? detected.texture,
  };
}

function detectTwoTonePattern(
  name: string,
  needFamily: boolean
): PickerColorClass | null {
  if (!HAS_SIDE_DELIMITER_RE.test(name)) return null;
  const rawSides = name.split(SIDE_SPLIT_RE);
  let firstNonEmpty: string | null = null;
  let twoTone = false;
  for (let i = 0; i < rawSides.length; i += 1) {
    const side = rawSides[i];
    if (!side) continue;
    if (firstNonEmpty === null) {
      firstNonEmpty = side;
    } else if (side !== firstNonEmpty) {
      twoTone = true;
      break;
    }
  }
  if (!twoTone) return null;
  if (!needFamily) return { family: null, texture: "pattern" };
  let main: ColorFamily | null | undefined;
  for (let i = 0; i < rawSides.length; i += 1) {
    const side = rawSides[i];
    if (!side) continue;
    const f = wordFamily(stripTexture(side));
    if (f !== undefined) {
      main = f;
      break;
    }
  }
  return { family: main ?? "multicolor", texture: "pattern" };
}

function detectTextureAndFamily(
  name: string,
  hexes: readonly string[],
  needFamily: boolean
): PickerColorClass {
  const twoTone = detectTwoTonePattern(name, needFamily);
  if (twoTone) return twoTone;
  if (PATTERN.test(name)) {
    if (!needFamily) return { family: null, texture: "pattern" };
    const main = wordFamily(stripTexture(name.replace(PATTERN, " ")));
    return { family: main ?? "multicolor", texture: "pattern" };
  }
  const isHeather = HEATHER.test(name);
  const isWashed = !isHeather && WASHED.test(name);
  const texture: PickerColorTexture = isHeather
    ? "heather"
    : isWashed
      ? "washed"
      : "solid";
  if (!needFamily) {
    return { family: null, texture };
  }
  const stripped =
    isHeather || isWashed || SOLID_BLEND_DYED_RE.test(name)
      ? stripTexture(name)
      : name;
  const family = wordFamily(stripped);
  return {
    family: family === undefined ? familyFromHexes(hexes) : family,
    texture,
  };
}

function stripTexture(name: string): string {
  return name.replace(TEXTURE_WORDS, " ").replace(MULTI_SPACE_RE, " ").trim();
}

function isWordSep(code: number): boolean {
  return (
    code === 32 ||
    code === 47 ||
    code === 38 ||
    code === 43 ||
    code === 9 ||
    code === 10 ||
    code === 13
  );
}

function wordFamily(name: string): ColorFamily | null | undefined {
  const len = name.length;
  let hasNavyOrMidnight = false;
  let hasBlack = false;
  let lastStrong: ColorFamily | null | undefined;
  let lastWeak: ColorFamily | null | undefined;
  let start = 0;

  while (start < len) {
    while (start < len && isWordSep(name.charCodeAt(start))) start += 1;
    if (start >= len) break;
    let end = start + 1;
    while (end < len && !isWordSep(name.charCodeAt(end))) end += 1;
    const word = start === 0 && end === len ? name : name.slice(start, end);
    start = end + 1;

    if (word === "navy" || word === "midnight") {
      hasNavyOrMidnight = true;
      break;
    }
    if (word === "black") {
      hasBlack = true;
      continue;
    }
    const family = lookupColorWordFamily(word);
    if (family === undefined) continue;
    if (WEAK_COLOR_WORDS.has(word)) {
      lastWeak = family;
    } else {
      lastStrong = family;
    }
  }

  if (hasNavyOrMidnight) return "navy";
  if (hasBlack) return "black";
  return lastStrong !== undefined ? lastStrong : lastWeak;
}

function medianOf(values: number[]): number {
  values.sort((left, right) => left - right);
  return values[values.length >> 1] ?? 0;
}

function familyFromHexes(hexes: readonly string[]): ColorFamily | null {
  const len = hexes.length;
  if (len === 0) return null;
  if (len === 1) {
    const firstHex = hexes[0];
    if (firstHex === undefined) return null;
    const lab = srgbHexToOklab(firstHex);
    if (!lab) return null;
    return familyFromOklch(
      lab.lightness,
      Math.hypot(lab.a, lab.b),
      ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360
    );
  }
  const lightnesses: number[] = [];
  const as: number[] = [];
  const bs: number[] = [];
  for (let i = 0; i < len; i += 1) {
    const hex = hexes[i];
    if (hex === undefined) continue;
    const lab = srgbHexToOklab(hex);
    if (!lab) continue;
    lightnesses.push(lab.lightness);
    as.push(lab.a);
    bs.push(lab.b);
  }
  if (lightnesses.length === 0) return null;
  const lightness = medianOf(lightnesses);
  const a = medianOf(as);
  const b = medianOf(bs);
  return familyFromOklch(
    lightness,
    Math.hypot(a, b),
    ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  );
}

function familyFromHueBand(lightness: number, hue: number): ColorFamily {
  if (hue < 20) return lightness > 0.75 ? "pink" : "red";
  if (hue < 45) return lightness > 0.68 ? "orange" : "red";
  if (hue < 80) return "orange";
  if (hue < 115) return "yellow";
  if (hue < 180) return "green";
  if (hue < 230) return "blue";
  if (hue < 290) return lightness < 0.4 ? "navy" : "blue";
  if (hue < 330) return lightness > 0.72 ? "pink" : "purple";
  if (hue < 350) return lightness > 0.6 ? "pink" : "purple";
  return lightness > 0.75 ? "pink" : "red";
}

function familyFromOklch(
  lightness: number,
  chroma: number,
  hue: number
): ColorFamily {
  if (chroma < 0.03) {
    if (lightness > 0.95) return "white";
    return lightness < 0.3 ? "black" : "gray";
  }
  if (hue >= 40 && hue < 110 && chroma < 0.09 && lightness > 0.7) {
    return "neutral";
  }
  if (hue >= 20 && hue < 100 && lightness < 0.55 && chroma < 0.16) {
    return "brown";
  }
  return familyFromHueBand(lightness, hue);
}
