import { compareUtf8Bytes } from "../kernel/canonical-order";
import type {
	QuickCompareVariantPickerField,
	QuickCompareVariantPickerOption,
	QuickCompareVariantPickerOptionValue,
} from "./contract";
import type { RepresentativeOptionCategoryPolicy } from "../options/representative-option-policy";

export type QuickCompareVariantPickerOptionIdentityValue = {
  readonly field: string;
  readonly valueKey: string;
};

const REVIEWED_SELECTED_SOURCE_SIZE_EQUIVALENCE_KEYS = new Map<
  string,
  readonly string[]
>([
  ["wall-art:dim:3988x5004", ["wall-art:dim:4064x5080"]],
]);

export function buildQuickCompareVariantPickerOptionKey(
  values: readonly QuickCompareVariantPickerOptionIdentityValue[]
): string {
  return values.map(buildQuickCompareVariantPickerOptionKeySegment).join("&");
}

/** One value's part of an option key; the parts join with `&`. */
export function buildQuickCompareVariantPickerOptionKeySegment(
  value: QuickCompareVariantPickerOptionIdentityValue
): string {
  return `${value.field}=${encodeURIComponent(value.valueKey)}`;
}

/**
 * Compares a transport option key with picker value identity without depending
 * on display labels or field order. Quick Compare owns the encoding; the picker
 * inventory's `parseSelectedOptionValues` decodes the same string against its
 * own dimension list, so both must accept the same form.
 */
export function quickCompareVariantPickerOptionKeyMatchesValues(input: {
  readonly optionKey: string;
  readonly values: readonly QuickCompareVariantPickerOptionIdentityValue[];
}): boolean {
  const parsedValues = parseQuickCompareVariantPickerOptionKey(input.optionKey);
  if (
    parsedValues === null ||
    !hasUniqueOptionIdentityFields(input.values) ||
    input.values.length === 0
  ) {
    return false;
  }

  return (
    buildCanonicalQuickCompareVariantPickerOptionKey(parsedValues) ===
    buildCanonicalQuickCompareVariantPickerOptionKey(input.values)
  );
}

/**
 * Resolves browser-requested option identities to the picker-owned option keys.
 * Workspace identities are canonicalized by field order, while picker keys
 * retain policy order, so callers must not use string equality here.
 */
export function resolveQuickCompareVariantPickerOptionKeys(input: {
  readonly requestedOptionKeys: readonly string[];
  readonly options: readonly Pick<
    QuickCompareVariantPickerOption,
    "key" | "values"
  >[];
}): string[] {
  const requestedValues = input.requestedOptionKeys.flatMap(optionKey => {
    const values = readCanonicalQuickCompareVariantPickerOptionKeyValues(
      optionKey
    );
    return values === null ? [] : [values];
  });
  if (requestedValues.length === 0) return [];
  const scratchFields = new Set<string>();
  return input.options
    .filter(option => {
      const canonicalValues = canonicalOptionIdentityValues(
        option,
        scratchFields
      );
      return (
        canonicalValues !== null &&
        requestedValues.some(requested =>
          optionIdentitiesEqual(requested, canonicalValues)
        )
      );
    })
    .map(option => option.key);
}

const optionIdentityValuesCache = new WeakMap<
  object,
  readonly QuickCompareVariantPickerOptionIdentityValue[] | null
>();

function canonicalOptionIdentityValues(
  option: Pick<QuickCompareVariantPickerOption, "values">,
  scratchFields: Set<string>
): readonly QuickCompareVariantPickerOptionIdentityValue[] | null {
  if (optionIdentityValuesCache.has(option)) {
    return optionIdentityValuesCache.get(option) ?? null;
  }
  const values = option.values.map(value => ({
    field: value.field,
    valueKey: value.valueKey,
  }));
  let identity: readonly QuickCompareVariantPickerOptionIdentityValue[] | null =
    null;
  if (values.length > 0) {
    scratchFields.clear();
    let unique = true;
    for (const value of values) {
      if (
        value.field.length === 0 ||
        value.valueKey.length === 0 ||
        value.field.includes("&") ||
        value.field.includes("=") ||
        scratchFields.has(value.field)
      ) {
        unique = false;
        break;
      }
      scratchFields.add(value.field);
    }
    if (unique) {
      identity = [...values].sort(
        (left, right) =>
          compareUtf8Bytes(left.field, right.field) ||
          compareUtf8Bytes(left.valueKey, right.valueKey)
      );
    }
  }
  optionIdentityValuesCache.set(option, identity);
  return identity;
}

function optionIdentitiesEqual(
  left: readonly QuickCompareVariantPickerOptionIdentityValue[],
  right: readonly QuickCompareVariantPickerOptionIdentityValue[]
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    if (
      leftValue === undefined ||
      rightValue === undefined ||
      leftValue.field !== rightValue.field ||
      leftValue.valueKey !== rightValue.valueKey
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Field-order-independent picker values of an option key, or null when the key
 * cannot name a picker option. Inventory scans compare these decoded values
 * with a group's own picker values instead of re-encoding every candidate key.
 */
export function readCanonicalQuickCompareVariantPickerOptionKeyValues(
  optionKey: string,
  options: { requireUniqueFields?: boolean } = {}
): QuickCompareVariantPickerOptionIdentityValue[] | null {
  const parsedValues = parseQuickCompareVariantPickerOptionKey(optionKey);
  if (
    parsedValues === null ||
    (options.requireUniqueFields && parsedValues.length === 0)
  ) {
    return null;
  }
  return [...parsedValues].sort(
    (left, right) =>
      compareUtf8Bytes(left.field, right.field) ||
      compareUtf8Bytes(left.valueKey, right.valueKey)
  );
}

/**
 * Field-order-independent form of an option key, or null when it cannot name a
 * picker option. Precomputing it lets inventory scans compare strings instead
 * of decoding every candidate key again per requested option.
 */
export function canonicalQuickCompareVariantPickerOptionKey(
  optionKey: string,
  options: { requireUniqueFields?: boolean } = {}
): string | null {
  const values = readCanonicalQuickCompareVariantPickerOptionKeyValues(
    optionKey,
    options
  );
  return values === null
    ? null
    : buildQuickCompareVariantPickerOptionKey(values);
}

/**
 * Size values whose reviewed equivalence admits the requested value, so an
 * inventory scan can match them without re-encoding every candidate key.
 */
export function quickCompareReviewedPrimaryOptionValueKeys(
  valueKey: string
): string[] {
  const values: string[] = [];
  for (const [primary, equivalents] of REVIEWED_SELECTED_SOURCE_SIZE_EQUIVALENCE_KEYS) {
    if (primary !== valueKey && equivalents.includes(valueKey)) values.push(primary);
  }
  return values;
}

function buildCanonicalQuickCompareVariantPickerOptionKey(
  values: readonly QuickCompareVariantPickerOptionIdentityValue[]
): string {
  return buildQuickCompareVariantPickerOptionKey(
    [...values].sort(
      (left, right) =>
        compareUtf8Bytes(left.field, right.field) ||
        compareUtf8Bytes(left.valueKey, right.valueKey)
    )
  );
}

function parseQuickCompareVariantPickerOptionKey(
  optionKey: string
): QuickCompareVariantPickerOptionIdentityValue[] | null {
  if (optionKey.length === 0) return null;

  const values: QuickCompareVariantPickerOptionIdentityValue[] = [];
  for (const segment of optionKey.split("&")) {
    const separatorIndex = segment.indexOf("=");
    if (
      separatorIndex <= 0 ||
      separatorIndex === segment.length - 1 ||
      segment.indexOf("=", separatorIndex + 1) !== -1
    ) {
      return null;
    }

    const field = segment.slice(0, separatorIndex);
    try {
      values.push({
        field,
        valueKey: decodeURIComponent(segment.slice(separatorIndex + 1)),
      });
    } catch {
      return null;
    }
  }

  return hasUniqueOptionIdentityFields(values) ? values : null;
}

function hasUniqueOptionIdentityFields(
  values: readonly QuickCompareVariantPickerOptionIdentityValue[]
): boolean {
  const fields = new Set<string>();
  for (const value of values) {
    if (
      value.field.length === 0 ||
      value.valueKey.length === 0 ||
      value.field.includes("&") ||
      value.field.includes("=") ||
      fields.has(value.field)
    ) {
      return false;
    }
    fields.add(value.field);
  }
  return true;
}

export function buildReviewedEquivalentOptionKeys(
  fields: readonly QuickCompareVariantPickerField[],
  values: readonly QuickCompareVariantPickerOptionValue[],
  policy: RepresentativeOptionCategoryPolicy | null
): string[] {
  if (fields.length !== 1 || fields[0]?.field !== "size") {
    return [];
  }

  const value = values[0];
  if (!value || value.field !== "size") {
    return [];
  }

  if (
    policy?.axes.find(axis => axis.field === value.field)?.equivalence !==
    "reviewed"
  ) {
    return [];
  }

  const equivalentValueKeys =
    REVIEWED_SELECTED_SOURCE_SIZE_EQUIVALENCE_KEYS.get(value.valueKey) ?? [];

  return equivalentValueKeys.map(equivalentValueKey =>
    buildQuickCompareVariantPickerOptionKey([
      {
        field: "size",
        valueKey: equivalentValueKey,
      },
    ])
  );
}
