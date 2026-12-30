import type { ProductSpecs } from "../schemas/product-data";
import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import {
  formatQuickComparePickerValueLabel,
  formatQuickComparePricedSizeLabel,
} from "./quick-compare-picker-labels";
import { NO_BLANK_COLOR_OPTION_KIND } from "../options/absent-color-choice";
import { readWallArtLayoutToken } from "../sizing/wall-art-layout";

const QUANTITY_FALLBACK_COMPLETION_FIELD =
  "__selectedSourceStructuredFallbackComplete:quantity";
const QUANTITY_FALLBACK_COMPLETION_VALUE =
  "structured-fallback-complete:quantity";

/**
 * What a summary-selected price was quoted for. A summary row prices one stored
 * variant, so it names that variant's size and color, and for printed-run
 * products the count the price buys. Missing evidence stays visible as unknown.
 */
export type QuickCompareSubstrateWeightLabel =
  | "Canvas weight"
  | "Substrate weight";

export type QuickComparePricedBasis = {
  /** Size and color labels of the variant whose price the row shows. */
  configuration: { field: "size" | "color"; label: string }[];
  /** Pages in the quoted item, independent of how many items the price buys. */
  pageCount?: { state: "count"; count: number } | { state: "unavailable" };
  /** The count the price buys, or the unit whose count the source never states. */
  quantity?:
    | { state: "count"; count: number; unit: string }
    | { state: "unavailable"; unit: string };
  /**
   * The paper or substrate the priced variant is printed on and its weight,
   * each only when the supplier states it, so a heavier stock is easy to spot.
   */
  paper?: {
    label?: string;
    weightGsm?: number;
    weightLabel?: QuickCompareSubstrateWeightLabel;
  };
};

const NO_BLANK_COLOR_VALUE = `color:${NO_BLANK_COLOR_OPTION_KIND}`;

/** Profile facts that describe the priced variant; all are selected-profile scoped. */
export const PRICED_BASIS_FACT_FIELDS = [
  "size",
  "color",
  "quantity",
  "pageCount",
  "pages",
  "paperType",
  "substrateWeightGsm",
] as const;

const readPrintRunUnitBySubtype = createClosedStringLookup({
  letterhead: "sheet",
  "business-card": "card",
  "greeting-card": "card",
  postcard: "card",
});

type PricedBasisFact = {
  field: string;
  normalizedValue: string | null;
  state?: string;
  /** Source evidence the fact was normalized from, when the read carried it. */
  valueJson?: unknown;
};

/** A printed-run unit ("card", "sheet"): its count is part of what the price buys. */
export function isQuickComparePrintRunUnit(unit: string): boolean {
  return unit === "card" || unit === "sheet";
}

/**
 * The unit a page counts every row in, or null when no row needs a count.
 * When any row prices a multi-unit count, or the product is sold by printed
 * run, every row states its count or says it is unknown, in the printed-run
 * unit when there is one; otherwise no row states a count, because one item
 * needs none.
 */
export function readQuickComparePageCountUnit(
  bases: readonly (QuickComparePricedBasis | null | undefined)[]
): string | null {
  const quantities = bases.flatMap(basis =>
    basis?.quantity ? [basis.quantity] : []
  );
  const printRunUnit = quantities.find(quantity =>
    isQuickComparePrintRunUnit(quantity.unit)
  )?.unit;
  if (printRunUnit) return printRunUnit;
  return quantities.some(
    quantity => quantity.state === "count" && quantity.count > 1
  )
    ? "item"
    : null;
}

export function readQuickCompareCanonicalPrintRunUnit(
  canonicalId: string
): string | null {
  return readPrintRunUnitBySubtype(canonicalId) ?? null;
}

type PricedBasisSource = {
  canonicalId?: string;
  facts: readonly PricedBasisFact[];
  /** The supplier's own color name, as the picker shows it, when the fact has one. */
  colorDisplayLabel?: string | null;
  /** Product-level `specs`, used only to recognise a printed-run listing. */
  specs: ProductSpecs | null;
};

function readSingleValue(
  facts: readonly PricedBasisFact[],
  field: string
): string | null {
  let single: string | null = null;
  for (const fact of facts) {
    if (
      fact.field !== field ||
      (fact.state !== undefined && fact.state !== "ready")
    )
      continue;
    const value = fact.normalizedValue?.trim();
    if (!value || value === single) continue;
    if (single !== null) return null;
    single = value;
  }
  return single;
}

function readWeightLabel(
  specs: ProductSpecs | null
): QuickCompareSubstrateWeightLabel | undefined {
  if (!specs) return undefined;
  const material =
    "material" in specs && typeof specs.material === "string"
      ? specs.material.toLowerCase()
      : null;
  if (material === "paper" || material === "poster") return undefined;
  if (material === "canvas") return "Canvas weight";
  return "Substrate weight";
}

function readPaper(
  facts: readonly PricedBasisFact[],
  specs: ProductSpecs | null
): QuickComparePricedBasis["paper"] {
  const paperType = readSingleValue(facts, "paperType");
  const label = paperType
    ? formatQuickComparePickerValueLabel({ field: "paperType", normalizedValue: paperType })
    : null;
  const weight = Number(readSingleValue(facts, "substrateWeightGsm")?.replace(/^gsm:/, ""));
  const weightGsm = Number.isFinite(weight) && weight > 0 ? weight : null;
  if (!label && weightGsm === null) return undefined;
  const weightLabel = !label && weightGsm !== null ? readWeightLabel(specs) : undefined;
  return {
    ...(label && { label }),
    ...(weightGsm !== null && { weightGsm }),
    ...(weightLabel && { weightLabel }),
  };
}

function readSingleValueFact(
  facts: readonly PricedBasisFact[],
  field: string,
  normalizedValue: string | null
): PricedBasisFact | undefined {
  return normalizedValue === null
    ? undefined
    : facts.find(
        fact =>
          fact.field === field &&
          fact.normalizedValue?.trim() === normalizedValue
      );
}

function readQuickCompareQuantityCount(
  normalizedValue: string
): number | null {
  const count = /(?:^|:)(\d+)$/.exec(normalizedValue)?.[1];
  const parsed = count === undefined ? Number.NaN : Number(count);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function readBundleUnit(source: PricedBasisSource, count: number): string | null {
  const sizeValue = readSingleValue(source.facts, "size");
  const layout = sizeValue ? readWallArtLayoutToken(sizeValue) : null;
  if (layout?.quantity === count) return "print";
  const { specs } = source;
  return specs?.type === "drinkware" && specs.shape === "mug" ? "mug" : null;
}

function readPrintRunUnit(specs: ProductSpecs | null): string | null {
  return specs?.type === "stationery" && specs.subtype
    ? (readPrintRunUnitBySubtype(specs.subtype) ?? null)
    : null;
}

export function pluralizeQuickCompareUnit(unit: string, count: number): string {
  return count === 1 ? unit : `${unit}s`;
}

const PAGE_COUNT_CANONICAL_IDS = new Set([
  "perfect-bound-brochure",
  "saddle-stitch-brochure",
  "wire-o-bound-brochure",
  "hardcover-photo-book",
  "softcover-photo-book",
  "layflat-photo-book",
  "magazine",
  "softcover-journal",
]);

/** Reviewed bound-product classes owe a page basis even when source evidence is missing. */
export function quickCompareCanonicalRequiresPageCount(
  canonicalId: string
): boolean {
  return PAGE_COUNT_CANONICAL_IDS.has(canonicalId);
}

function readPageCount(
  source: PricedBasisSource
): QuickComparePricedBasis["pageCount"] {
  let hasPageFact = false;
  let hasConflict = false;
  let count: number | null = null;
  for (const fact of source.facts) {
    if (fact.field !== "pageCount" && fact.field !== "pages") continue;
    hasPageFact = true;
    if (fact.state !== undefined && fact.state !== "ready") continue;
    const value = fact.normalizedValue?.trim();
    if (!value || !/^(?:page-count:|pages:)?\d+$/.test(value)) continue;
    const pages = readQuickCompareQuantityCount(value);
    if (pages === null || pages === count) continue;
    if (count !== null) hasConflict = true;
    count = pages;
  }
  if (count !== null && !hasConflict) return { state: "count", count };
  return hasPageFact ||
    quickCompareCanonicalRequiresPageCount(source.canonicalId ?? "") ||
    (source.specs?.type === "stationery" && source.specs.pageRange)
    ? { state: "unavailable" }
    : undefined;
}

/**
 * The basis for one summary-selected variant, or null when nothing about it is
 * known and no printed-run count is owed.
 */
export function buildQuickComparePricedBasis(
  source: PricedBasisSource
): QuickComparePricedBasis | null {
  const configuration = (["size", "color"] as const).flatMap(field => {
    const normalizedValue = readSingleValue(source.facts, field);
    if (field === "color" && normalizedValue === NO_BLANK_COLOR_VALUE)
      return [];
    const label =
      field === "size"
        ? formatQuickComparePricedSizeLabel({
            normalizedValue,
            valueJson: readSingleValueFact(source.facts, field, normalizedValue)
              ?.valueJson,
          })
        : formatQuickComparePickerValueLabel({
            field,
            normalizedValue,
            colorDisplayLabel: source.colorDisplayLabel,
          });
    return label ? [{ field, label }] : [];
  });
  const unit =
    readPrintRunUnit(source.specs) ??
    readQuickCompareCanonicalPrintRunUnit(source.canonicalId ?? "");
  const quantityValue = readSingleValue(source.facts, "quantity");
  const count =
    quantityValue === null
      ? null
      : readQuickCompareQuantityCount(quantityValue);
  const owesQuantity = source.facts.some(
    fact =>
      fact.field === "quantity" ||
      (fact.field === QUANTITY_FALLBACK_COMPLETION_FIELD &&
        fact.normalizedValue === QUANTITY_FALLBACK_COMPLETION_VALUE)
  );
  const quantity: QuickComparePricedBasis["quantity"] | undefined =
    count !== null
      ? {
          state: "count",
          count,
          unit: unit ?? readBundleUnit(source, count) ?? "item",
        }
      : count === null && (unit !== null || owesQuantity)
        ? { state: "unavailable", unit: unit ?? "item" }
        : undefined;
  const pageCount = readPageCount(source);
  const paper = readPaper(source.facts, source.specs);
  if (
    configuration.length === 0 &&
    quantity === undefined &&
    pageCount === undefined &&
    paper === undefined
  )
    return null;
  return {
    configuration,
    ...(quantity && { quantity }),
    ...(pageCount && { pageCount }),
    ...(paper && { paper }),
  };
}
