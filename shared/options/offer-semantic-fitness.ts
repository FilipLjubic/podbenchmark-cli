import { normalizeMaterialToken } from "../sizing/material-token";
import { readUnknownRecord } from "../schemas/record";
import { isBooleanValue, isNumberValue, isObjectValue } from "../kernel/primitives";
import { isTextValue } from "../kernel/text";
import {
  JsonValueSchema,
  type JsonTraversalValue,
} from "../schemas/json.ts";

import {
  productSpecsSchema,
  type ProductSpecs,
} from "../schemas/product-data";
import { resolveSelectedProfileFact } from "./selected-profile-facts";
import {
  componentFactKey,
  findCompatibleComponentFact,
  getComponentFacts,
  isKnownComponentRole,
} from "../catalog/component-specs";
import type { SelectedSourceVariantProfileFact } from "./selected-source-variant-matching";
import type {
  ComponentFactField,
  ComponentRole,
} from "../schemas/product-data";
import { getProfileFactCardinalityPolicy } from "./profile-fact-cardinality";
import {
  PRINT_DECORATION_FACT_FIELD,
  printDecorationSurfaceForCategory,
} from "../catalog/print-decoration";

export const OFFER_SEMANTIC_BANDS = [
  "canonical-fit",
  "compatible-fit",
  "fallback-fit",
  "reject",
] as const;

export type OfferSemanticBand = (typeof OFFER_SEMANTIC_BANDS)[number];

type OfferSemanticEvidence =
  | "structured-complete"
  | "structured-partial"
  | "mapping-only";

export type OfferSemanticSourceKind =
  | "exact-mapping"
  | "closest-mapping"
  | "canonical-alternative";

export type OfferSemanticReason = {
  code:
    | "structured-specs-match"
    | "identity-alias-match"
    | "critical-field-mismatch"
    | "hard-field-mismatch"
    | "missing-product-critical-field"
    | "missing-selected-profile-critical-field"
    | "conflicting-selected-profile-critical-field"
    | "missing-canonical-critical-evidence"
    | "canonical-specs-invalid"
    | "product-specs-invalid"
    | "product-spec-type-unknown"
    | "runtime-semantic-policy-incomplete";
  field?: string;
  componentRole?: ComponentRole;
  canonicalValue?: string;
  productValue?: string;
};

export type OfferSemanticFitness = {
  band: OfferSemanticBand;
  evidence: OfferSemanticEvidence;
  sourceKind: OfferSemanticSourceKind;
  comparedFields: string[];
  missingFields: string[];
  mismatchedFields: string[];
  reasons: OfferSemanticReason[];
};

export type OfferSemanticCanonical = {
  specs: unknown;
  brand: string | null;
  model: string | null;
  data: unknown;
  audienceAgeGroup: string | null;
  audienceGenderFit: string | null;
};

type SemanticFieldPolicy = {
  critical: readonly string[];
  hardGates: readonly string[];
};

const BASE_SEMANTIC_FIELD_POLICIES: Record<
  ProductSpecs["type"],
  SemanticFieldPolicy
> = {
  apparel: {
    critical: ["fabricBlendCategory", "fit"],
    hardGates: [],
  },
  drinkware: {
    critical: ["material", "shape", "capacity"],
    hardGates: ["shape"],
  },
  "wall-art": {
    critical: [],
    hardGates: [],
  },
  "home-decor": {
    critical: ["material", "fillIncluded"],
    hardGates: [],
  },
  accessories: {
    critical: ["material", "baseMetal", "plating"],
    hardGates: [],
  },
  stationery: {
    critical: ["material", "paperType", "paperWeightGsm"],
    hardGates: [],
  },
  "phone-cases": {
    critical: ["protection", "caseType", "material"],
    hardGates: [],
  },
  bags: {
    critical: ["material", "closure"],
    hardGates: [],
  },
  headwear: {
    critical: ["style", "structured"],
    hardGates: [],
  },
  "pet-products": {
    critical: ["material"],
    hardGates: [],
  },
  unknown: {
    critical: [],
    hardGates: [],
  },
};

/**
 * Returns only selected-profile fields that can affect any compared
 * canonical's semantic fitness. Product-invariant facts already arrive in
 * Product.specs; querying the global union for every category only
 * retransmits unused facts.
 */
export function getOfferSemanticProfileFactFields(input: {
  canonicals: readonly Pick<
    OfferSemanticCanonical,
    "specs" | "audienceAgeGroup" | "audienceGenderFit"
  >[];
  /** Apparel offers also carry the print decoration they are ranked by. */
  categorySlug?: string | null;
}): string[] {
  const candidates = [
    ...(printDecorationSurfaceForCategory(input.categorySlug)
      ? [PRINT_DECORATION_FACT_FIELD]
      : []),
    ...input.canonicals.flatMap(canonicalSemanticFactFields),
  ];

  return [...new Set(candidates)]
    .filter(
      field =>
        getProfileFactCardinalityPolicy(field).cardinality ===
        "profile-scoped",
    )
    .sort();
}

function canonicalSemanticFactFields(
  canonical: Pick<
    OfferSemanticCanonical,
    "specs" | "audienceAgeGroup" | "audienceGenderFit"
  >
): string[] {
  const canonicalSpecs = readProductSpecs(canonical.specs);
  if (!canonicalSpecs) return [];

  return [
    ...canonicalCriticalScope(canonicalSpecs).criticalFields,
    ...(canonicalAudienceConstraint("audienceAgeGroup", canonical.audienceAgeGroup)
      ? ["audienceAgeGroup"]
      : []),
    ...(canonicalAudienceConstraint("audienceGenderFit", canonical.audienceGenderFit)
      ? ["audienceGenderFit"]
      : []),
  ];
}

const productSpecsByRaw = new WeakMap<object, ProductSpecs | null>();

function readProductSpecs(raw: unknown): ProductSpecs | null {
  if (!isObjectValue(raw)) return productSpecsSchema.safeParse(raw).data ?? null;
  let specs = productSpecsByRaw.get(raw);
  if (specs === undefined) {
    specs = productSpecsSchema.safeParse(raw).data ?? null;
    productSpecsByRaw.set(raw, specs);
  }
  return specs;
}

type CanonicalCriticalScope = {
  policy: SemanticFieldPolicy;
  criticalFields: readonly string[];
};

const criticalScopeBySpecs = new WeakMap<ProductSpecs, CanonicalCriticalScope>();

function canonicalCriticalScope(
  canonicalSpecs: ProductSpecs
): CanonicalCriticalScope {
  let scope = criticalScopeBySpecs.get(canonicalSpecs);
  if (!scope) {
    const policy = getSemanticFieldPolicy(canonicalSpecs);
    scope = {
      policy,
      criticalFields: policy.critical.filter(
        field => readSpecField(canonicalSpecs, field) !== undefined
      ),
    };
    criticalScopeBySpecs.set(canonicalSpecs, scope);
  }
  return scope;
}

export function deriveOfferSemanticFitness(input: {
  canonicalSpecs: unknown;
  productSpecs: unknown;
  sourceKind: OfferSemanticSourceKind;
  canonicalIdentity?: {
    brand: string | null;
    model: string | null;
    aliases?: readonly string[];
    audienceAgeGroup?: string | null;
    audienceGenderFit?: string | null;
  };
  productName?: string | null;
  selectedProfileFacts: readonly SelectedSourceVariantProfileFact[] | null;
}): OfferSemanticFitness {
  const canonicalSpecs = readProductSpecs(input.canonicalSpecs);
  if (!canonicalSpecs) {
    return mappingOnlyFitness(input.sourceKind, "canonical-specs-invalid");
  }

  const productSpecs = readProductSpecs(input.productSpecs);
  if (!productSpecs) {
    return mappingOnlyFitness(input.sourceKind, "product-specs-invalid");
  }

  if (productSpecs.type === "unknown" && canonicalSpecs.type !== "unknown") {
    return {
      ...mappingOnlyFitness(input.sourceKind, "product-spec-type-unknown"),
      evidence: "structured-partial",
    };
  }

  if (canonicalSpecs.type !== productSpecs.type) {
    return {
      band: "reject",
      evidence: "structured-complete",
      sourceKind: input.sourceKind,
      comparedFields: ["type"],
      missingFields: [],
      mismatchedFields: ["type"],
      reasons: [
        {
          code: "hard-field-mismatch",
          field: "type",
          canonicalValue: canonicalSpecs.type,
          productValue: productSpecs.type,
        },
      ],
    };
  }

  const { policy, criticalFields: canonicalCriticalFields } =
    canonicalCriticalScope(canonicalSpecs);
  const outcome: SemanticComparisonOutcome = {
    comparedFields: ["type"],
    missingFields: [],
    mismatchedFields: [],
    reasons: [],
    hasHardMismatch: false,
  };
  compareIdentitySemanticFields({
    canonicalIdentity: input.canonicalIdentity,
    productName: input.productName,
    selectedProfileFacts: input.selectedProfileFacts,
    sourceKind: input.sourceKind,
    productSpecs,
    outcome,
  });
  compareCriticalSemanticFields({
    canonicalSpecs,
    productSpecs,
    selectedProfileFacts: input.selectedProfileFacts,
    sourceKind: input.sourceKind,
    canonicalCriticalFields,
    policy,
    outcome,
  });
  const {
    comparedFields,
    missingFields,
    mismatchedFields,
    reasons,
    hasHardMismatch,
  } = outcome;

  if (canonicalCriticalFields.length === 0) {
    reasons.push({ code: "missing-canonical-critical-evidence" });
  }

  const runtimePolicyReady = isRuntimeSemanticPolicyReady({
    type: canonicalSpecs.type,
    hasBrandedIdentity:
      Boolean(input.canonicalIdentity?.brand) &&
      Boolean(input.canonicalIdentity?.model),
    missingFields,
    mismatchedFields,
  });
  if (!runtimePolicyReady) {
    reasons.push({ code: "runtime-semantic-policy-incomplete" });
  }

  if (hasHardMismatch) {
    return {
      band: "reject",
      evidence: "structured-complete",
      sourceKind: input.sourceKind,
      comparedFields,
      missingFields,
      mismatchedFields,
      reasons,
    };
  }

  const evidence =
    canonicalCriticalFields.length > 0 &&
    missingFields.length === 0 &&
    mismatchedFields.length === 0 &&
    runtimePolicyReady
      ? "structured-complete"
      : "structured-partial";
  const band = resolveStructuredBand({
    sourceKind: input.sourceKind,
  });

  if (mismatchedFields.length === 0) {
    reasons.push({ code: "structured-specs-match" });
  }

  return {
    band,
    evidence,
    sourceKind: input.sourceKind,
    comparedFields,
    missingFields,
    mismatchedFields,
    reasons,
  };
}

type SemanticComparisonOutcome = {
  comparedFields: string[];
  missingFields: string[];
  mismatchedFields: string[];
  reasons: OfferSemanticReason[];
  hasHardMismatch: boolean;
};

type SemanticIdentityField = {
  field: string;
  value: string | null;
  resolved: ReturnType<typeof resolveSelectedSemanticField> | null;
  aliasMatch: boolean;
};

function canonicalAudienceConstraint(field: "audienceAgeGroup" | "audienceGenderFit", value: string | null | undefined): string | null {
  if (!value || value === "not_applicable" || (field === "audienceAgeGroup" && value === "all_ages")) return null;
  return value;
}

function compareIdentityField(input: {
  identityField: SemanticIdentityField;
  productName: string | null | undefined;
  selectedProfileFacts: readonly SelectedSourceVariantProfileFact[] | null;
  sourceKind: OfferSemanticSourceKind;
  productSpecs: ProductSpecs;
  outcome: SemanticComparisonOutcome;
}): void {
  const { identityField, outcome } = input;
  if (!identityField.value) return;
  const resolved =
    identityField.resolved ??
    resolveSelectedSemanticField({
      field: identityField.field,
      productSpecs: input.productSpecs,
      selectedProfileFacts: input.selectedProfileFacts,
    });
  if (identityField.aliasMatch) {
    outcome.comparedFields.push(identityField.field);
    outcome.reasons.push({
      code: "identity-alias-match",
      field: identityField.field,
      canonicalValue: identityField.value,
      productValue:
        resolved.value === undefined
          ? input.productName ?? undefined
          : serializeSemanticValue(resolved.value),
    });
    return;
  }
  if (resolved.value === undefined) {
    outcome.missingFields.push(identityField.field);
    outcome.reasons.push({
      code: missingSemanticFieldReason(resolved.state),
      field: identityField.field,
      canonicalValue: identityField.value,
    });
    return;
  }
  outcome.comparedFields.push(identityField.field);
  if (
    identityValuesEqual(identityField.field, identityField.value, resolved.value)
  ) {
    return;
  }
  outcome.mismatchedFields.push(identityField.field);
  const hardIdentityMismatch =
    input.sourceKind !== "closest-mapping" ||
    identityField.field === "audienceAgeGroup" ||
    identityField.field === "audienceGenderFit";
  outcome.hasHardMismatch ||= hardIdentityMismatch;
  outcome.reasons.push({
    code: hardIdentityMismatch
      ? "hard-field-mismatch"
      : "critical-field-mismatch",
    field: identityField.field,
    canonicalValue: identityField.value,
    productValue: serializeSemanticValue(resolved.value),
  });
}

function compareIdentitySemanticFields(input: {
  canonicalIdentity:
    | {
        brand: string | null;
        model: string | null;
        aliases?: readonly string[];
        audienceAgeGroup?: string | null;
        audienceGenderFit?: string | null;
      }
    | undefined;
  productName: string | null | undefined;
  selectedProfileFacts: readonly SelectedSourceVariantProfileFact[] | null;
  sourceKind: OfferSemanticSourceKind;
  productSpecs: ProductSpecs;
  outcome: SemanticComparisonOutcome;
}): void {
  const canonicalBrand = input.canonicalIdentity?.brand ?? null;
  const canonicalModel = input.canonicalIdentity?.model ?? null;
  const canonicalAliases = input.canonicalIdentity?.aliases ?? [];

  let resolvedBrand: ReturnType<typeof resolveSelectedSemanticField> | null =
    null;
  let brandAliasMatch = false;
  if (canonicalBrand) {
    resolvedBrand = resolveSelectedSemanticField({
      field: "brand",
      productSpecs: input.productSpecs,
      selectedProfileFacts: input.selectedProfileFacts,
    });
    if (canonicalAliases.length > 0) {
      const resolvedBrandValue = readSemanticText(resolvedBrand.value);
      brandAliasMatch =
        resolvedBrandValue !== null &&
        canonicalIdentityAliasMatchesBrand(canonicalAliases, resolvedBrandValue);
    }
  }

  let resolvedModel: ReturnType<typeof resolveSelectedSemanticField> | null =
    null;
  let modelAliasMatch = false;
  if (canonicalModel) {
    resolvedModel = resolveSelectedSemanticField({
      field: "model",
      productSpecs: input.productSpecs,
      selectedProfileFacts: input.selectedProfileFacts,
    });
    if (canonicalAliases.length > 0) {
      modelAliasMatch = canonicalIdentityAliasMatchesModel({
        aliases: canonicalAliases,
        productModel: readSemanticText(resolvedModel.value),
        productName: input.productName ?? null,
      });
    }
  }

  const identityFields: SemanticIdentityField[] = [
    {
      field: "brand",
      value: canonicalBrand,
      resolved: resolvedBrand,
      aliasMatch: brandAliasMatch,
    },
    {
      field: "model",
      value: canonicalModel,
      resolved: resolvedModel,
      aliasMatch: modelAliasMatch,
    },
    {
      field: "audienceAgeGroup",
      value: canonicalAudienceConstraint("audienceAgeGroup", input.canonicalIdentity?.audienceAgeGroup),
      resolved: null,
      aliasMatch: false,
    },
    {
      field: "audienceGenderFit",
      value: canonicalAudienceConstraint("audienceGenderFit", input.canonicalIdentity?.audienceGenderFit),
      resolved: null,
      aliasMatch: false,
    },
  ];
  for (const identityField of identityFields) {
    compareIdentityField({
      identityField,
      productName: input.productName,
      selectedProfileFacts: input.selectedProfileFacts,
      sourceKind: input.sourceKind,
      productSpecs: input.productSpecs,
      outcome: input.outcome,
    });
  }
}

function compareCriticalSemanticFields(input: {
  canonicalSpecs: ProductSpecs;
  productSpecs: ProductSpecs;
  selectedProfileFacts: readonly SelectedSourceVariantProfileFact[] | null;
  sourceKind: OfferSemanticSourceKind;
  canonicalCriticalFields: readonly string[];
  policy: SemanticFieldPolicy;
  outcome: SemanticComparisonOutcome;
}): void {
  const { outcome } = input;
  for (const field of input.canonicalCriticalFields) {
    const comparedByComponent = compareComponentScopedField({
      field,
      canonicalSpecs: input.canonicalSpecs,
      productSpecs: input.productSpecs,
      hardGate: input.policy.hardGates.includes(field),
      outcome,
    });
    if (comparedByComponent) continue;

    const canonicalValue = readSpecField(input.canonicalSpecs, field);
    const resolved = resolveSelectedSemanticField({
      field,
      productSpecs: input.productSpecs,
      selectedProfileFacts: input.selectedProfileFacts,
    });
    if (resolved.value === undefined) {
      outcome.missingFields.push(field);
      outcome.reasons.push({
        code: missingSemanticFieldReason(resolved.state),
        field,
        canonicalValue: serializeSemanticValue(canonicalValue),
      });
      continue;
    }

    outcome.comparedFields.push(field);
    const canonicalToken = readSpecFieldToken(input.canonicalSpecs, field);
    const productToken =
      resolved.state === "product-invariant"
        ? readSpecFieldToken(input.productSpecs, field)
        : normalizeSemanticValue(field, resolved.value);
    if (canonicalToken !== null && canonicalToken === productToken) continue;

    outcome.mismatchedFields.push(field);
    const hardMismatch =
      input.policy.hardGates.includes(field) &&
      !(input.sourceKind === "closest-mapping" && field === "shape");
    outcome.hasHardMismatch ||= hardMismatch;
    outcome.reasons.push({
      code: hardMismatch
        ? "hard-field-mismatch"
        : "critical-field-mismatch",
      field,
      canonicalValue: serializeSemanticValue(canonicalValue),
      productValue: serializeSemanticValue(resolved.value),
    });
  }
}

function compareComponentScopedField(input: {
  field: string;
  canonicalSpecs: ProductSpecs;
  productSpecs: ProductSpecs;
  hardGate: boolean;
  outcome: SemanticComparisonOutcome;
}): boolean {
  if (!isComponentFactField(input.field)) return false;

  const canonicalFacts = getComponentFacts(input.canonicalSpecs, input.field)
    .filter((fact) => isKnownComponentRole(fact.componentRole));
  if (canonicalFacts.length === 0) return false;

  const productFacts = getComponentFacts(input.productSpecs, input.field);
  const { outcome } = input;

  for (const canonicalFact of canonicalFacts) {
    const key = componentFactKey(canonicalFact);
    const productFact = findCompatibleComponentFact(
      productFacts,
      canonicalFact,
    );
    if (!productFact) {
      outcome.missingFields.push(key);
      outcome.reasons.push({
        code: "missing-product-critical-field",
        field: input.field,
        componentRole: canonicalFact.componentRole,
        canonicalValue: serializeSemanticValue(canonicalFact.value),
      });
      continue;
    }

    outcome.comparedFields.push(key);
    if (
      semanticValuesEqual(input.field, canonicalFact.value, productFact.value)
    ) {
      continue;
    }

    outcome.mismatchedFields.push(key);
    outcome.hasHardMismatch ||= input.hardGate;
    outcome.reasons.push({
      code: input.hardGate
        ? "hard-field-mismatch"
        : "critical-field-mismatch",
      field: input.field,
      componentRole: canonicalFact.componentRole,
      canonicalValue: serializeSemanticValue(canonicalFact.value),
      productValue: serializeSemanticValue(productFact.value),
    });
  }

  return true;
}

function isComponentFactField(field: string): field is ComponentFactField {
  return (
    field === "material" ||
    field === "construction" ||
    field === "finish" ||
    field === "thicknessMm" ||
    field === "weightGsm"
  );
}

function mappingOnlyFitness(
  sourceKind: OfferSemanticSourceKind,
  code: Extract<
    OfferSemanticReason["code"],
    | "canonical-specs-invalid"
    | "product-specs-invalid"
    | "product-spec-type-unknown"
  >
): OfferSemanticFitness {
  return {
    band:
      sourceKind === "exact-mapping"
        ? "canonical-fit"
        : sourceKind === "closest-mapping"
          ? "compatible-fit"
          : "fallback-fit",
    evidence: "mapping-only",
    sourceKind,
    comparedFields: [],
    missingFields: [],
    mismatchedFields: [],
    reasons: [{ code }],
  };
}

function resolveStructuredBand(input: {
  sourceKind: OfferSemanticSourceKind;
}): OfferSemanticBand {
  if (input.sourceKind === "canonical-alternative") {
    return "fallback-fit";
  }
  if (input.sourceKind === "exact-mapping") {
    return "canonical-fit";
  }
  return "compatible-fit";
}

const CANVAS_WALL_ART_SEMANTIC_FIELD_POLICY: SemanticFieldPolicy = {
  critical: [
    "material",
    "decorativeFrameIncluded",
    "stretcherFrameIncluded",
    "finish",
    "edgeTreatment",
    "archivalGrade",
    "wrapDepthMm",
  ],
  hardGates: [
    "material",
    "decorativeFrameIncluded",
    "stretcherFrameIncluded",
  ],
};

const PAPER_WALL_ART_SEMANTIC_FIELD_POLICY: SemanticFieldPolicy = {
  critical: [
    "material",
    "decorativeFrameIncluded",
    "paperClass",
    "finish",
    "archivalGrade",
    "substrateWeightGsm",
  ],
  hardGates: ["material", "decorativeFrameIncluded"],
};

function getSemanticFieldPolicy(
  canonicalSpecs: ProductSpecs
): SemanticFieldPolicy {
  if (canonicalSpecs.type !== "wall-art") {
    return BASE_SEMANTIC_FIELD_POLICIES[canonicalSpecs.type];
  }

  const material = normalizeSemanticValue(
    "material",
    readSpecField(canonicalSpecs, "material")
  );
  return material === "canvas"
    ? CANVAS_WALL_ART_SEMANTIC_FIELD_POLICY
    : PAPER_WALL_ART_SEMANTIC_FIELD_POLICY;
}

function readSemanticText(value: unknown): string | null {
  if (!isTextValue(value)) return null;
  const text: string = value;
  return text.trim() ? text : null;
}

function readSemanticValue(value: unknown): JsonTraversalValue | undefined {
  if (value === undefined) return undefined;
  if (value === null || isTextValue(value) || isBooleanValue(value)) {
    return value;
  }
  if (isNumberValue(value)) {
    return Number.isFinite(value) ? value : undefined;
  }
  const parsed = JsonValueSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function readSpecField(specs: ProductSpecs, field: string): JsonTraversalValue | undefined {
  const record: Readonly<Record<string, unknown>> = specs;
  if (!Object.hasOwn(record, field)) return undefined;
  return readSemanticValue(record[field]);
}

const fieldTokensBySpecs = new WeakMap<
  ProductSpecs,
  Map<string, string | null>
>();

function readSpecFieldToken(specs: ProductSpecs, field: string): string | null {
  let tokens = fieldTokensBySpecs.get(specs);
  if (!tokens) {
    tokens = new Map();
    fieldTokensBySpecs.set(specs, tokens);
  }
  let token = tokens.get(field);
  if (token === undefined) {
    token = normalizeSemanticValue(field, readSpecField(specs, field));
    tokens.set(field, token);
  }
  return token;
}

function resolveSelectedSemanticField(input: {
  field: string;
  productSpecs: ProductSpecs;
  selectedProfileFacts: readonly SelectedSourceVariantProfileFact[] | null;
}): {
  value: JsonTraversalValue | undefined;
  state:
    | "resolved"
    | "product-invariant"
    | "missing"
    | "incomplete"
    | "conflicting";
} {
  const productValue = readSpecField(input.productSpecs, input.field);
  if (input.selectedProfileFacts === null) {
    return { value: productValue, state: "product-invariant" };
  }
  const resolved = resolveSelectedProfileFact({
    field: input.field,
    productValue,
    facts: input.selectedProfileFacts,
  });
  return { value: readSemanticValue(resolved.value), state: resolved.state };
}

function missingSemanticFieldReason(
  state: ReturnType<typeof resolveSelectedSemanticField>["state"]
): Extract<
  OfferSemanticReason["code"],
  | "missing-product-critical-field"
  | "missing-selected-profile-critical-field"
  | "conflicting-selected-profile-critical-field"
> {
  if (state === "conflicting") {
    return "conflicting-selected-profile-critical-field";
  }
  if (state === "missing" || state === "incomplete") {
    return "missing-selected-profile-critical-field";
  }
  return "missing-product-critical-field";
}

function semanticValuesEqual(
  field: string,
  left: JsonTraversalValue | undefined,
  right: JsonTraversalValue | undefined
): boolean {
  const normalizedLeft = normalizeSemanticValue(field, left);
  const normalizedRight = normalizeSemanticValue(field, right);
  return normalizedLeft !== null && normalizedLeft === normalizedRight;
}

function soleToken(tokens: readonly string[]): string | null {
  return tokens.length === 1 ? (tokens[0] ?? null) : null;
}

function identityValuesEqual(
  field: string,
  left: JsonTraversalValue | undefined,
  right: JsonTraversalValue | undefined
): boolean {
  const leftText = readSemanticText(left);
  const rightText = readSemanticText(right);
  if (!leftText || !rightText) return false;
  const normalizedLeft = normalizeIdentityValue(field, leftText);
  const normalizedRight = normalizeIdentityValue(field, rightText);
  if (!normalizedLeft || !normalizedRight) return false;
  if (normalizedLeft === normalizedRight) return true;
  if (field === "brand") {
    const shorter =
      normalizedLeft.length <= normalizedRight.length
        ? normalizedLeft
        : normalizedRight;
    const longer = shorter === normalizedLeft ? normalizedRight : normalizedLeft;
    return shorter.length >= 6 && longer.startsWith(shorter);
  }
  if (field !== "model") return false;
  if (modelCodesEqual(normalizedLeft, normalizedRight)) return true;

  const leftTokens = identityTokens(leftText);
  const rightTokens = identityTokens(rightText);
  const onlyLeftToken = soleToken(leftTokens);
  if (onlyLeftToken !== null) {
    const normalizedToken = normalizeIdentityValue("model", onlyLeftToken);
    return (
      normalizedToken.length >= 3 &&
      rightTokens.some(
        rightToken =>
          normalizeIdentityValue("model", rightToken) === normalizedToken
      )
    );
  }
  const onlyRightToken = soleToken(rightTokens);
  if (onlyRightToken !== null) {
    const normalizedToken = normalizeIdentityValue("model", onlyRightToken);
    return (
      normalizedToken.length >= 3 &&
      leftTokens.some(
        leftToken =>
          normalizeIdentityValue("model", leftToken) === normalizedToken
      )
    );
  }
  return false;
}

function modelCodesEqual(left: string, right: string): boolean {
  if (left === right) return true;
  const [shorter, longer] =
    left.length <= right.length ? [left, right] : [right, left];
  return (
    shorter.length >= 3 &&
    longer.length - shorter.length <= 3 &&
    longer.endsWith(shorter)
  );
}

function normalizeIdentityValue(field: string, value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/\bcolou?rs?\b/g, "color")
    .replace(
      field === "brand"
        ? /\b(?:and|apparel|company|co)\b/g
        : /$^/,
      ""
    )
    .replace(/[^a-z0-9]/g, "");
  if (field === "brand" && normalized.endsWith("company")) {
    return normalized.slice(0, -"company".length);
  }
  return normalized;
}

function identityTokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function canonicalIdentityAliasMatchesBrand(
  aliases: readonly string[],
  productBrand: string
): boolean {
  const normalizedBrand = normalizeIdentityValue("brand", productBrand);
  if (normalizedBrand.length < 3) return false;

  return aliases.some(alias => {
    const normalizedAlias = normalizeIdentityValue("brand", alias);
    return (
      normalizedAlias === normalizedBrand ||
      normalizedAlias.startsWith(normalizedBrand)
    );
  });
}

function canonicalIdentityAliasMatchesModel(input: {
  aliases: readonly string[];
  productModel: string | null;
  productName: string | null;
}): boolean {
  if (input.productModel) {
    const productModel = normalizeIdentityValue("model", input.productModel);
    return input.aliases.some(alias =>
      modelCodesEqual(normalizeIdentityValue("model", alias), productModel)
    );
  }
  if (!input.productName) return false;
  const productName = normalizeIdentityValue("model", input.productName);
  return input.aliases.some(
    alias => normalizeIdentityValue("model", alias) === productName
  );
}

/**
 * The names that identify a canonical for one supplier listing: the
 * canonical's own aliases plus any alias reviewed for that listing alone
 * (`data.listingAliases[productId]`).
 */
export function parseCanonicalIdentityAliases(
  data: unknown,
  productId: string
): string[] {
  const record = readUnknownRecord(data);
  if (!record) return [];
  const aliases = Array.isArray(record.aliases) ? record.aliases : [];
  const listingAlias = readUnknownRecord(record.listingAliases)?.[productId];

  const values = new Set<string>();
  for (const alias of [...aliases, listingAlias]) {
    const text = readSemanticText(alias);
    if (text) values.add(text.trim());
  }
  return [...values];
}

function isRuntimeSemanticPolicyReady(input: {
  type: ProductSpecs["type"];
  hasBrandedIdentity: boolean;
  missingFields: readonly string[];
  mismatchedFields: readonly string[];
}): boolean {
  if (input.missingFields.length > 0 || input.mismatchedFields.length > 0) {
    return false;
  }
  if (input.hasBrandedIdentity) return true;
  return (
    input.type === "wall-art" ||
    input.type === "drinkware" ||
    input.type === "stationery"
  );
}

function normalizeSemanticValue(field: string, value: JsonTraversalValue | undefined): string | null {
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (!normalized) return null;
  if (field === "capacity") {
    const capacity = normalized
      .replace(/^capacity:/, "")
      .match(/^(\d+(?:\.\d+)?)-?(oz|ml|l)$/);
    if (capacity) {
      return `capacity:${Number(capacity[1])}${capacity[2]}`;
    }
  }
  if (field === "material") {
    const material = normalizeMaterialToken(value);
    return material === "poster" ? "paper" : material;
  }
  if (field === "shape" && normalized === "cup") {
    return "mug";
  }
  return normalized;
}

function serializeSemanticValue(value: JsonTraversalValue | undefined): string | undefined {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    const serialized = String(value).trim();
    return serialized || undefined;
  }
  return undefined;
}
