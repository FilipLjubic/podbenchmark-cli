import {
  CANVAS_PRINT_PICKER_CATEGORIES,
  POSTER_PICKER_CATEGORIES,
  OTHER_WALL_ART_PICKER_CATEGORIES,
  PANEL_PRINT_PICKER_CATEGORIES,
  WALL_ART_PICKER_CATEGORIES,
  T_SHIRT_PICKER_CATEGORIES,
  BRANDED_APPAREL_PICKER_CATEGORIES,
  HEADWEAR_MATCHING_CATEGORIES,
} from "./picker-categories";
import { resolveSelectedConfigurationFamily, type SelectedConfigurationClass } from "./selected-configuration-family";
import type { VariantPickerDimension } from "./variant-picker-dimensions";

export {
  getVariantPickerFieldUi,
  isVariantPickerDimension,
  VARIANT_PICKER_DIMENSIONS,
  VARIANT_PICKER_FIELD_UI,
  type VariantPickerControl,
  type VariantPickerDimension,
} from "./variant-picker-dimensions";
export {
  CANVAS_PRINT_PICKER_CATEGORIES,
  POSTER_PICKER_CATEGORIES,
  OTHER_WALL_ART_PICKER_CATEGORIES,
  PANEL_PRINT_PICKER_CATEGORIES,
  WALL_ART_PICKER_CATEGORIES,
  T_SHIRT_PICKER_CATEGORIES,
  BRANDED_APPAREL_PICKER_CATEGORIES,
  HEADWEAR_MATCHING_CATEGORIES,
};

const STRUCTURED_APPAREL_PICKER_CATEGORY_SET = new Set<string>([
  ...T_SHIRT_PICKER_CATEGORIES,
  ...BRANDED_APPAREL_PICKER_CATEGORIES,
]);

export function isStructuredApparelPickerCategory(
  categorySlug: string | null | undefined
): boolean {
  return Boolean(
    categorySlug && STRUCTURED_APPAREL_PICKER_CATEGORY_SET.has(categorySlug)
  );
}

export const WALL_ART_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "matIncluded",
  "finish",
  "mountType",
  "standIncluded",
  "edgeTreatment",
  "paperType",
  "materialOption",
  "color",
] as const satisfies readonly VariantPickerDimension[];

const PANEL_PRINT_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "matIncluded",
  "finish",
  "mountType",
  "standIncluded",
  "edgeTreatment",
  "paperType",
  "materialOption",
  "color",
] as const satisfies readonly VariantPickerDimension[];

const CANVAS_PRINT_VARIANT_PICKER_DIMENSIONS = [
  "frameProfile",
  "color",
  "backboardIncluded",
  "size",
  "wrapDepthMm",
  "quantity",
  "canvasStretchAllowance",
  "canvasBorderStyle",
  "mountType",
  "standIncluded",
  "materialOption",
] as const satisfies readonly VariantPickerDimension[];

const POSTER_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "finish",
  "mountType",
  "standIncluded",
  "edgeTreatment",
  "materialOption",
  "color",
] as const satisfies readonly VariantPickerDimension[];

const T_SHIRT_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "color",
] as const satisfies readonly VariantPickerDimension[];

const DRINKWARE_VARIANT_PICKER_DIMENSIONS = [
  "strawKit",
  "capacity",
  "color",
  "finish",
  "lidIncluded",
  "materialOption",
] as const satisfies readonly VariantPickerDimension[];

export const MULTIPACK_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "quantity",
  "finish",
  "shape",
] as const satisfies readonly VariantPickerDimension[];

const PAPER_SIZE_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "quantity",
  "finish",
  "paperType",
  "printSides",
  "shape",
] as const satisfies readonly VariantPickerDimension[];

const PRINT_RUN_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "quantity",
  "printSides",
  "shape",
] as const satisfies readonly VariantPickerDimension[];

const STICKER_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "quantity",
  "finish",
  "printSides",
  "shape",
] as const satisfies readonly VariantPickerDimension[];

const WRAPPING_PAPER_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "quantity",
  "printSides",
] as const satisfies readonly VariantPickerDimension[];

const NOTEBOOK_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "pageCount",
  "pageStyle",
  "paperType",
  "color",
] as const satisfies readonly VariantPickerDimension[];

const PHOTO_BOOK_VARIANT_PICKER_DIMENSIONS = [
  "size",
] as const satisfies readonly VariantPickerDimension[];

const PHONE_CASE_VARIANT_PICKER_DIMENSIONS = [
  "deviceFit",
  "finish",
  "color",
  "materialOption",
] as const satisfies readonly VariantPickerDimension[];

const DIMENSIONAL_HOME_VARIANT_PICKER_DIMENSIONS = [
  "tasselColor",
  "borderColor",
  "size",
  "color",
  "fillIncluded",
  "finish",
  "closure",
  "materialOption",
  "liningOption",
  "quantity",
  "printSides",
] as const satisfies readonly VariantPickerDimension[];

const FLEXIBLE_HOME_VARIANT_PICKER_DIMENSIONS = [
  "electricalConfiguration",
  "size",
  "matIncluded",
  "color",
  "finish",
  "fillIncluded",
  "closure",
  "materialOption",
  "lampStyle",
  "designStyle",
  "liningOption",
  "standIncluded",
  "printSides",
] as const satisfies readonly VariantPickerDimension[];

const ORNAMENT_VARIANT_PICKER_DIMENSIONS = [
  "hardwareFinish",
  "shape",
  "size",
  "quantity",
  "color",
  "designStyle",
  "thicknessType",
  "materialOption",
  "printSides",
] as const satisfies readonly VariantPickerDimension[];

const DISPLAY_VARIANT_PICKER_DIMENSIONS = [
  "ribbonIncluded",
  "size",
  "standIncluded",
  "finish",
  "closure",
  "printSides",
  "quantity",
  "color",
  "materialOption",
] as const satisfies readonly VariantPickerDimension[];

const CANDLE_VARIANT_PICKER_DIMENSIONS = [
  "scent",
  "size",
  "color",
  "finish",
] as const satisfies readonly VariantPickerDimension[];

const FACE_MASK_VARIANT_PICKER_DIMENSIONS = [
  "size",
  "color",
  "fit",
  "construction",
] as const satisfies readonly VariantPickerDimension[];

export type VariantPickerCategoryPolicy = {
  id: string;
  label: string;
  specType: string;
  categorySlugs: readonly string[];
  dimensions: readonly VariantPickerDimension[];
};

const CANVAS_PRINT_VARIANT_PICKER_POLICY = {
  id: "canvas-prints",
  label: "Canvas prints",
  specType: "wall-art",
  categorySlugs: CANVAS_PRINT_PICKER_CATEGORIES,
  dimensions: CANVAS_PRINT_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const POSTER_VARIANT_PICKER_POLICY = {
  id: "posters",
  label: "Posters",
  specType: "wall-art",
  categorySlugs: POSTER_PICKER_CATEGORIES,
  dimensions: POSTER_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const WALL_ART_VARIANT_PICKER_POLICY = {
  id: "wall-art",
  label: "Wall Art",
  specType: "wall-art",
  categorySlugs: OTHER_WALL_ART_PICKER_CATEGORIES,
  dimensions: WALL_ART_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const PANEL_PRINT_VARIANT_PICKER_POLICY = {
  id: "panel-prints",
  label: "Metal and acrylic prints",
  specType: "wall-art",
  categorySlugs: PANEL_PRINT_PICKER_CATEGORIES,
  dimensions: PANEL_PRINT_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const T_SHIRT_VARIANT_PICKER_POLICY = {
  id: "t-shirts",
  label: "T-Shirts",
  specType: "apparel",
  categorySlugs: T_SHIRT_PICKER_CATEGORIES,
  dimensions: T_SHIRT_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const HEADWEAR_VARIANT_PICKER_POLICY = {
  id: "headwear",
  label: "Headwear",
  specType: "apparel",
  categorySlugs: HEADWEAR_MATCHING_CATEGORIES,
  dimensions: ["size", "color", "embroideryFoam"],
} as const satisfies VariantPickerCategoryPolicy;

const BRANDED_APPAREL_VARIANT_PICKER_POLICY = {
  id: "branded-apparel",
  label: "Branded apparel",
  specType: "apparel",
  categorySlugs: BRANDED_APPAREL_PICKER_CATEGORIES.filter(
    category =>
      !HEADWEAR_MATCHING_CATEGORIES.some(headwear => headwear === category)
  ),
  dimensions: T_SHIRT_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const DRINKWARE_VARIANT_PICKER_POLICY = {
  id: "drinkware",
  label: "Drinkware",
  specType: "drinkware",
  categorySlugs: [
    "drinkware",
    "glassware",
    "mugs",
    "tumblers",
    "water-bottles",
  ],
  dimensions: DRINKWARE_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const MULTIPACK_VARIANT_PICKER_POLICY = {
  id: "card-packs",
  label: "Cards",
  specType: "paper-products",
  categorySlugs: ["cards", "greeting-cards", "postcards"],
  dimensions: MULTIPACK_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const PAPER_SIZE_VARIANT_PICKER_POLICY = {
  id: "paper-size",
  label: "Paper products",
  specType: "paper-products",
  categorySlugs: [
    "brochures",
    "calendars",
    "commercial",
    "flyers",
    "paper-products",
    "stationery",
  ],
  dimensions: PAPER_SIZE_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const WRAPPING_PAPER_VARIANT_PICKER_POLICY = {
  id: "wrapping-paper",
  label: "Wrapping paper",
  specType: "paper-products",
  categorySlugs: ["wrapping-paper"],
  dimensions: WRAPPING_PAPER_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const PRINT_RUN_VARIANT_PICKER_POLICY = {
  id: "print-runs",
  label: "Print runs",
  specType: "paper-products",
  categorySlugs: ["business-cards"],
  dimensions: PRINT_RUN_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const STICKER_VARIANT_PICKER_POLICY = {
  id: "stickers",
  label: "Stickers",
  specType: "paper-products",
  categorySlugs: ["stickers"],
  dimensions: STICKER_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const NOTEBOOK_VARIANT_PICKER_POLICY = {
  id: "notebooks",
  label: "Notebooks",
  specType: "paper-products",
  categorySlugs: ["notebooks"],
  dimensions: NOTEBOOK_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const PHOTO_BOOK_VARIANT_PICKER_POLICY = {
  id: "photo-books",
  label: "Photo books",
  specType: "paper-products",
  categorySlugs: ["photo-books"],
  dimensions: PHOTO_BOOK_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const PHONE_CASE_VARIANT_PICKER_POLICY = {
  id: "phone-cases",
  label: "Phone cases",
  specType: "device-cases",
  categorySlugs: ["phone-cases"],
  dimensions: PHONE_CASE_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const DIMENSIONAL_HOME_VARIANT_PICKER_POLICY = {
  id: "dimensional-home",
  label: "Home products",
  specType: "home-decor",
  categorySlugs: ["bedding", "blankets", "pillows", "rugs", "towels"],
  dimensions: DIMENSIONAL_HOME_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const FLEXIBLE_HOME_VARIANT_PICKER_POLICY = {
  id: "flexible-home",
  label: "Home products",
  specType: "home-decor",
  categorySlugs: ["home-decor", "kitchen-accessories"],
  dimensions: FLEXIBLE_HOME_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const ORNAMENT_VARIANT_PICKER_POLICY = {
  id: "ornaments",
  label: "Ornaments",
  specType: "ornaments",
  categorySlugs: ["ornaments"],
  dimensions: ORNAMENT_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const DISPLAY_VARIANT_PICKER_POLICY = {
  id: "displays",
  label: "Displays",
  specType: "display",
  categorySlugs: ["banners", "flags", "signage"],
  dimensions: DISPLAY_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const CANDLE_VARIANT_PICKER_POLICY = {
  id: "candles",
  label: "Candles",
  specType: "home-decor",
  categorySlugs: ["candles"],
  dimensions: CANDLE_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

const FACE_MASK_VARIANT_PICKER_POLICY = {
  id: "face-masks",
  label: "Face masks",
  specType: "apparel",
  categorySlugs: ["face-masks"],
  dimensions: FACE_MASK_VARIANT_PICKER_DIMENSIONS,
} as const satisfies VariantPickerCategoryPolicy;

export const VARIANT_PICKER_POLICIES = [
  CANVAS_PRINT_VARIANT_PICKER_POLICY,
  POSTER_VARIANT_PICKER_POLICY,
  PANEL_PRINT_VARIANT_PICKER_POLICY,
  WALL_ART_VARIANT_PICKER_POLICY,
  T_SHIRT_VARIANT_PICKER_POLICY,
  HEADWEAR_VARIANT_PICKER_POLICY,
  BRANDED_APPAREL_VARIANT_PICKER_POLICY,
  DRINKWARE_VARIANT_PICKER_POLICY,
  MULTIPACK_VARIANT_PICKER_POLICY,
  PAPER_SIZE_VARIANT_PICKER_POLICY,
  WRAPPING_PAPER_VARIANT_PICKER_POLICY,
  PRINT_RUN_VARIANT_PICKER_POLICY,
  STICKER_VARIANT_PICKER_POLICY,
  NOTEBOOK_VARIANT_PICKER_POLICY,
  PHOTO_BOOK_VARIANT_PICKER_POLICY,
  PHONE_CASE_VARIANT_PICKER_POLICY,
  DIMENSIONAL_HOME_VARIANT_PICKER_POLICY,
  FLEXIBLE_HOME_VARIANT_PICKER_POLICY,
  ORNAMENT_VARIANT_PICKER_POLICY,
  DISPLAY_VARIANT_PICKER_POLICY,
  CANDLE_VARIANT_PICKER_POLICY,
  FACE_MASK_VARIANT_PICKER_POLICY,
] as const satisfies readonly VariantPickerCategoryPolicy[];

const VARIANT_PICKER_POLICY_BY_CATEGORY = indexPoliciesByCategory(
  VARIANT_PICKER_POLICIES
);

const NON_CANVAS_PRINT_VARIANT_PICKER_POLICY: VariantPickerCategoryPolicy = {
  ...CANVAS_PRINT_VARIANT_PICKER_POLICY,
  dimensions: CANVAS_PRINT_VARIANT_PICKER_DIMENSIONS.filter(
    field => field !== "wrapDepthMm"
  ),
};

export function getVariantPickerPolicy(
  categorySlug: string,
  canonicalSpecs?: SelectedConfigurationClass | null
): VariantPickerCategoryPolicy | null {
  if (
    categorySlug === "canvas-prints" &&
    canonicalSpecs &&
    canonicalSpecs.subtype !== "canvas-print"
  ) {
    return NON_CANVAS_PRINT_VARIANT_PICKER_POLICY;
  }
  return (
    resolveSelectedConfigurationFamily(categorySlug, canonicalSpecs)?.picker ??
    VARIANT_PICKER_POLICY_BY_CATEGORY.get(categorySlug) ?? null
  );
}

function indexPoliciesByCategory(
  policies: readonly VariantPickerCategoryPolicy[]
): Map<string, VariantPickerCategoryPolicy> {
  const result = new Map<string, VariantPickerCategoryPolicy>();
  for (const policy of policies) {
    for (const categorySlug of policy.categorySlugs) {
      const existing = result.get(categorySlug);
      if (existing) {
        throw new Error(
          `Variant-picker category ${categorySlug} is covered by both ${existing.id} and ${policy.id}.`
        );
      }
      result.set(categorySlug, policy);
    }
  }
  return result;
}
