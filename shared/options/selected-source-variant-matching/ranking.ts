import { compareUtf8Bytes } from "../../kernel/canonical-order.ts";
import type {
  SelectedSourceVariantFallbackFactor,
  SelectedSourceVariantFieldFit,
  SelectedSourceVariantFieldComparisonState,
} from "./types";

const FIELD_STATE_PRIORITY: Record<
  SelectedSourceVariantFieldComparisonState,
  number
> = {
  matched: 0,
  equivalent: 0,
  defaulted: 2,
  fallback: 3,
  ignored: 4,
  unsupported: 5,
  missing: 6,
  unnormalized: 7,
  absent: 8,
  different: 9,
};

const FIELD_PRECEDENCE = {
  size: 0,
  capacity: 0,
  deviceFit: 0,
  shape: 0,
  scent: 0,
  quantity: 1,
  pageCount: 1,
  printDecoration: 3,
  color: 4,
  tasselColor: 4,
  borderColor: 4,
  hardwareFinish: 4,
} as const satisfies Readonly<Record<string, number>>;
const CONFIGURATION_FIELD_PRECEDENCE = 2;

function isPrecedenceField(field: string): field is keyof typeof FIELD_PRECEDENCE {
  return Object.hasOwn(FIELD_PRECEDENCE, field);
}

function fieldPrecedence(field: string): number {
  return isPrecedenceField(field) ? FIELD_PRECEDENCE[field] : CONFIGURATION_FIELD_PRECEDENCE;
}

function compareFieldPrecedence(left: string, right: string): number {
  return fieldPrecedence(left) - fieldPrecedence(right) || compareUtf8Bytes(left, right);
}

type OptionFitSummary = {
  matched: number;
  fields: readonly string[];
  byField: ReadonlyMap<string, SelectedSourceVariantFieldFit>;
};

const optionFitSummaries = new WeakMap<
  readonly SelectedSourceVariantFieldFit[],
  OptionFitSummary
>();

function optionFitSummary(
  comparisons: readonly SelectedSourceVariantFieldFit[]
): OptionFitSummary {
  const cached = optionFitSummaries.get(comparisons);
  if (cached) return cached;
  const hard = hardFieldComparisons(comparisons);
  const summary: OptionFitSummary = {
    matched: stateCount(hard, "matched"),
    fields: internFieldList([...new Set(hard.map(item => item.field))].sort(compareFieldPrecedence)),
    byField: new Map(hard.map(item => [item.field, item])),
  };
  optionFitSummaries.set(comparisons, summary);
  return summary;
}

const internedFieldLists = new Map<string, readonly string[]>();
function internFieldList(fields: readonly string[]): readonly string[] {
  const key = fields.join("\u0000");
  const existing = internedFieldLists.get(key);
  if (existing) return existing;
  if (internedFieldLists.size < 1024) internedFieldLists.set(key, fields);
  return fields;
}

function mergeSortedFields(left: readonly string[], right: readonly string[]): readonly string[] {
  if (left === right) return left;
  const merged: string[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    const order = i >= left.length ? 1 : j >= right.length ? -1 : compareFieldPrecedence(left[i]!, right[j]!);
    if (order <= 0) merged.push(left[i++]!);
    if (order >= 0) merged.push(right[j++]!);
  }
  return merged;
}

/**
 * A fit that contradicts a required field of the picked option: no SKU with
 * this fit is that option, so selection never picks it and the row reports
 * that the supplier has no compatible option.
 */
export function failsRequiredSelectedSourceField(
  comparisons: readonly { readonly role: string; readonly state: string }[]
): boolean {
  return comparisons.some(
    comparison =>
      comparison.role === "required" && comparison.state === "different"
  );
}

/**
 * Orders two candidates' option fit field by field, most price-relevant field
 * first: the first field where one candidate is exact and the other isn't, or
 * where both fall back but one is nearer, decides. A numeric factor is compared
 * only against the same field, factor kind, and unit; unlike units never mix.
 * A field with no comparison on one side carries no difference there (print
 * placement is recorded only for non-standard prints).
 */
export function compareSelectedSourceVariantOptionFit(
  left: readonly SelectedSourceVariantFieldFit[],
  right: readonly SelectedSourceVariantFieldFit[]
): number {
  const leftSummary = optionFitSummary(left);
  const rightSummary = optionFitSummary(right);

  for (const field of mergeSortedFields(leftSummary.fields, rightSummary.fields)) {
    const leftComparison = leftSummary.byField.get(field);
    const rightComparison = rightSummary.byField.get(field);
    const stateDifference =
      fieldStatePriority(leftComparison) - fieldStatePriority(rightComparison);
    if (stateDifference !== 0) return stateDifference;

    if (
      leftComparison?.state === "fallback" &&
      rightComparison?.state === "fallback"
    ) {
      const factorDifference = compareFieldLocalFactor(
        leftComparison,
        rightComparison
      );
      if (factorDifference !== 0) return factorDifference;
    }
  }

  return rightSummary.matched - leftSummary.matched;
}

function fieldStatePriority(
  comparison: SelectedSourceVariantFieldFit | undefined
): number {
  return comparison ? FIELD_STATE_PRIORITY[comparison.state] : FIELD_STATE_PRIORITY.matched;
}

function hardFieldComparisons(
  comparisons: readonly SelectedSourceVariantFieldFit[]
): SelectedSourceVariantFieldFit[] {
  return comparisons.filter(comparison =>
    ["required", "conditional", "defaultable"].includes(comparison.role)
  );
}

function stateCount(
  comparisons: readonly SelectedSourceVariantFieldFit[],
  state: SelectedSourceVariantFieldComparisonState
): number {
  return comparisons.filter(comparison => comparison.state === state).length;
}

function compareFieldLocalFactor(
  left: SelectedSourceVariantFieldFit,
  right: SelectedSourceVariantFieldFit
): number {
  const leftFactor = left.fallbackFactor;
  const rightFactor = right.fallbackFactor;
  if (leftFactor && rightFactor) {
    const leftNamed = leftFactor.kind === "color-family-name";
    const rightNamed = rightFactor.kind === "color-family-name";
    if (leftNamed || rightNamed) {
      const other = leftNamed ? rightFactor : leftFactor;
      if (leftNamed && rightNamed) return 0;
      return other.kind === "perceptual-color" ? (leftNamed ? 1 : -1) : 0;
    }
    const leftKey = `${leftFactor.kind}:${leftFactor.unit}`;
    const rightKey = `${rightFactor.kind}:${rightFactor.unit}`;
    if (leftKey !== rightKey) return 0;
    return (
      compareColorFamilyLook(leftFactor, rightFactor) ||
      compareFiniteNumbers(leftFactor.value, rightFactor.value)
    );
  }
  if (leftFactor || rightFactor) return leftFactor ? -1 : 1;
  return 0;
}

function compareColorFamilyLook(
  left: SelectedSourceVariantFallbackFactor,
  right: SelectedSourceVariantFallbackFactor
): number {
  if (
    left.kind !== "perceptual-color" ||
    right.kind !== "perceptual-color"
  ) {
    return 0;
  }
  return Number(left.maximum !== null) - Number(right.maximum !== null);
}

function compareFiniteNumbers(left: number, right: number): number {
  const leftFinite = Number.isFinite(left);
  const rightFinite = Number.isFinite(right);
  if (leftFinite && rightFinite) return left - right;
  if (leftFinite) return -1;
  if (rightFinite) return 1;
  return 0;
}
