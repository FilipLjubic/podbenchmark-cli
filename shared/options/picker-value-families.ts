import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import { WALL_ART_PICKER_CATEGORIES } from "./variant-picker-policy";

export const PICKER_VALUE_FAMILY_VERSION = "2026-12-20.1";

const lookupFinishFamily = createClosedStringLookup<string>({
  matte: "matte",
  velvet: "matte",
  glossy: "glossy",
  satin: "satin",
  "semi-glossy": "satin",
  "semi-matte": "satin",
  luster: "satin",
  lustre: "satin",
  pearl: "satin",
});

const lookupPaperFamily = createClosedStringLookup<string>({
  matteposter: "poster-paper",
  glossyposter: "poster-paper",
  semiglossposter: "poster-paper",
  semimattelinenposter: "poster-paper",
  "semi-glossy": "poster-paper",
  "classic-matte": "poster-paper",
  "premium-matte": "poster-paper",
  "classic-semi-glossy": "poster-paper",
  "premium-semi-glossy": "poster-paper",
  matte: "poster-paper",
  glossy: "poster-paper",
  satin: "poster-paper",
  "fine-art": "fine-art-paper",
  "enhanced-matte": "poster-paper",
  "premium-luster": "poster-paper",
  "enhanced-uncoated": "poster-paper",
  "high-quality-matte": "poster-paper",
  "archival-matte": "fine-art-paper",
  archivalmattefineart: "fine-art-paper",
  coldpressfineart: "fine-art-paper",
  hotpressfineart: "fine-art-paper",
  germanetchingfineart: "fine-art-paper",
  watercolorfineart: "fine-art-paper",
  velvetfineart: "fine-art-paper",
  pearlfineart: "fine-art-paper",
  ragsatinphoto: "fine-art-paper",
  glossyphoto: "poster-paper",
  lusterphoto: "poster-paper",
  mattephoto: "poster-paper",
  pearlphoto: "poster-paper",
  semimattephoto: "poster-paper",
  "budget-art": "poster-paper",
  "enhanced-matte-art": "poster-paper",
  "smooth-art": "poster-paper",
  "lustre-photo": "poster-paper",
  "hahnemuhle-photo-rag": "fine-art-paper",
  "hahnemuhle-photorag": "fine-art-paper",
  "smooth-cotton-rag": "fine-art-paper",
  "hahnemuhle-german-etching": "fine-art-paper",
  "cold-press-watercolour": "fine-art-paper",
  "archival-matte-fine-art-paper": "fine-art-paper",
  "hot-press-fine-art-paper": "fine-art-paper",
  "cold-press-fine-art-paper": "fine-art-paper",
  "somerset-velvet-fine-art-paper": "fine-art-paper",
  "semi-glossy-luster-photo-paper": "poster-paper",
  "glossy-photo-paper": "poster-paper",
  "premium-poster-paper": "poster-paper",
  "poster-paper": "poster-paper",
  "fine-art-paper": "fine-art-paper",
});

const FAMILY_LOOKUPS = {
  finish: lookupFinishFamily,
  paperType: lookupPaperFamily,
} as const;

const lookupFamilyField = createClosedStringLookup<(value: string) => string | undefined>(
  FAMILY_LOOKUPS
);

const WALL_ART_CATEGORIES: ReadonlySet<string> = new Set(WALL_ART_PICKER_CATEGORIES);

/** The family a value belongs to, or null when the field or value has none. */
export function readPickerValueFamily(field: string, value: string | null | undefined): string | null {
  const token = value?.trim();
  if (!token) return null;
  return lookupFamilyField(field)?.(token) ?? null;
}

function categoryUsesPickerValueFamilies(categorySlug: string | null | undefined): boolean {
  return categorySlug ? WALL_ART_CATEGORIES.has(categorySlug) : false;
}

/** The value the picker keys and shows: the family where one applies, else the value. */
export function pickerFamilyValue(input: {
  categorySlug: string | null | undefined;
  field: string;
  normalizedValue: string | null;
}): string | null {
  if (!categoryUsesPickerValueFamilies(input.categorySlug)) return input.normalizedValue;
  return readPickerValueFamily(input.field, input.normalizedValue) ?? input.normalizedValue;
}
