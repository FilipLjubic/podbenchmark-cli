import { isSupplierUnspecifiedColorIdentity } from "../../suppliers/supplier-color-identity";
import { readPickerValueFamily } from "../picker-value-families";
import { compareUtf8Bytes } from "../../kernel/canonical-order";
import { readUnknownRecord, type UnknownRecord } from "../../schemas/record";
import { isNonBlankString, isTextValue, readNonBlankString } from "../../kernel/text";
import { isObjectValue } from "../../kernel/primitives";
import {
  createSelectedSourceMeasurementMatchEvaluator,
  evaluateSelectedSourceMeasurementMatch,
  wallArtNearestSize,
  type SelectedSourceMeasurementMatchEvaluator,
} from "../selected-source-measurement-policy";
import {
  getVariantPickerPolicy,
  isStructuredApparelPickerCategory,
  WALL_ART_PICKER_CATEGORIES,
} from "../variant-picker-policy";
import {
  isAbsentColorChoice,
  isTShirtPickerProfileEvidenceReady,
  isFixedSizeHeadwearPickerEvidenceReady,
  NO_BLANK_COLOR_OPTION_KIND,
  readValidatedSupplierProductSize,
  readValidatedSupplierUnspecifiedColor,
  readRecordConflictPresence,
  type VariantPickerProfileEvidence,
  type VariantPickerProfileOwner,
} from "../variant-picker-profile-evidence";
import {
  assertSelectedSourceVariantFactsSignatureValid,
  buildSelectedSourceVariantFactsSignature,
  createSelectedSourceFactSignatureCache,
  isTrustedSelectedSourceFact,
  restatesSelectedSourceFact,
  selectedSourceVariantFactSignature,
  factState,
  inferFactState,
  normalizeCanonicalJsonText,
  normalizedFactValue,
  normalizedNumericFactValue,
} from "./facts";
import type {
  SelectedSourceDistanceFallbackFactor,
  SelectedSourceVariantFactState,
  SelectedSourceVariantFallbackFactor,
  SelectedSourceVariantFallbackStrategy,
  SelectedSourceVariantFieldComparison,
  SelectedSourceVariantFieldComparisonState,
  SelectedSourceVariantFieldPolicy,
  SelectedSourceVariantMatchClassification,
  SelectedSourceVariantMatchingPolicy,
  SelectedSourceVariantProfileFact,
  SelectedSourceVariantProfileInput,
  SelectedSourceTargetVariantInput,
} from "./types";

export type SelectedSourceTargetVariantEvaluationInput = {
  sourceProfile: SelectedSourceVariantProfileInput;
  target: SelectedSourceTargetVariantInput;
  policy: SelectedSourceVariantMatchingPolicy;
};

export type SelectedSourceTargetVariantEvaluation = {
  classification: SelectedSourceVariantMatchClassification;
  matchedFields: string[];
  fieldComparisons: SelectedSourceVariantFieldComparison[];
  disclosureReasons: string[];
};

export type SelectedSourceTargetVariantEvaluator = ((
  input: SelectedSourceTargetVariantEvaluationInput
) => SelectedSourceTargetVariantEvaluation) & {
  /**
   * Present only for evaluators that can prove two fact snapshots are
   * interchangeable. The identity is local to this evaluator instance.
   */
  getEquivalentFactsIdentity?: (
    facts: readonly SelectedSourceVariantProfileFact[],
    owner: VariantPickerProfileOwner
  ) => number;
  /**
   * Like `getEquivalentFactsIdentity`, but collapses profiles from distinct
   * products/suppliers when none of their facts are owner-scoped.
   */
  getCrossProductEquivalentFactsIdentity?: (
    facts: readonly SelectedSourceVariantProfileFact[],
    owner: VariantPickerProfileOwner
  ) => number;
  /**
   * Same-owner equivalent fact identity for profiles already grouped by
   * `(supplierId, productId)`.
   */
  getFactsOnlyIdentityId?: (
    facts: readonly SelectedSourceVariantProfileFact[]
  ) => number;
  /**
   * Fail-fast scope evaluation returning only classification and field
   * comparisons when accepted (omitting matchedFields and disclosureReasons).
   */
  evaluateForProfileScope?: (input: {
    sourceProfile: SelectedSourceVariantProfileInput;
    target: SelectedSourceVariantProfileInput;
    policy: SelectedSourceVariantMatchingPolicy;
    acceptedClassifications: ReadonlySet<SelectedSourceVariantMatchClassification>;
    preResolvedSourceFacts?: readonly (SelectedSourceVariantProfileFact | null)[];
    maxQualityRank?: number;
  }) => {
    classification: SelectedSourceVariantMatchClassification;
    fieldComparisons: readonly SelectedSourceVariantFieldComparison[];
  } | null;
  /** Pre-resolves source facts indexed by policy field order for tight target loops. */
  prepareSourceForProfileScope?: (
    sourceProfile: SelectedSourceVariantProfileInput,
    policy: SelectedSourceVariantMatchingPolicy
  ) => readonly (SelectedSourceVariantProfileFact | null)[];
};

type SelectedSourceFactLookup = Map<
  string,
  SelectedSourceVariantProfileFact
>;

type SelectedSourceFactLookupCache = WeakMap<
  readonly SelectedSourceVariantProfileFact[],
  SelectedSourceFactLookup
>;

type SelectedSourceFactIdentity = {
  signature: string;
  id: number;
  ownerScoped: boolean;
};

type SelectedSourceFactSignature = (
  fact: SelectedSourceVariantProfileFact
) => string;

type SelectedSourceFactsIdentityCache = WeakMap<
  readonly SelectedSourceVariantProfileFact[],
  Map<string, Map<string, number>>
>;

type SelectedSourceEvaluationCache = WeakMap<
  SelectedSourceVariantMatchingPolicy,
  Map<number | string, SelectedSourceTargetVariantEvaluation>
>;

const IDENTITY_PAIR_RADIX = 0x4000000;

function identityPairKey(sourceIdentity: number, targetIdentity: number): number | string {
  return sourceIdentity < IDENTITY_PAIR_RADIX && targetIdentity < IDENTITY_PAIR_RADIX
    ? sourceIdentity * IDENTITY_PAIR_RADIX + targetIdentity
    : `${sourceIdentity}:${targetIdentity}`;
}

const signedFactByValueJson = new WeakMap<
  object,
  { fact: SelectedSourceVariantProfileFact; signature: string }
>();

function readSharedFactSignature(
  fact: SelectedSourceVariantProfileFact,
  cache: ReturnType<typeof createSelectedSourceFactSignatureCache>
): string {
  const { valueJson } = fact;
  if (!isObjectValue(valueJson)) {
    return selectedSourceVariantFactSignature(fact, cache);
  }
  const signed = signedFactByValueJson.get(valueJson);
  if (signed && restatesSelectedSourceFact(signed.fact, fact)) {
    return signed.signature;
  }
  const signature = selectedSourceVariantFactSignature(fact, cache);
  signedFactByValueJson.set(valueJson, { fact, signature });
  return signature;
}

type IdentifiedFact = {
  fact: SelectedSourceVariantProfileFact;
  identity: SelectedSourceFactIdentity;
};

function restatesFlatValue(left: UnknownRecord, right: UnknownRecord): boolean {
  let keyCount = 0;
  for (const key in left) {
    const value = left[key];
    if (value === undefined || isObjectValue(value) || right[key] !== value) {
      return false;
    }
    keyCount += 1;
  }
  for (const _key in right) keyCount -= 1;
  return keyCount === 0;
}

function createRestatedFactIndex(): {
  find: (fact: SelectedSourceVariantProfileFact) => SelectedSourceFactIdentity | null;
  add: (
    fact: SelectedSourceVariantProfileFact,
    identity: SelectedSourceFactIdentity
  ) => void;
} {
  const byNormalizedValue = new Map<
    SelectedSourceVariantProfileFact["normalizedValue"],
    Map<unknown, IdentifiedFact>
  >();
  return {
    find: fact => {
      if (!isTrustedSelectedSourceFact(fact)) return null;
      const value = readUnknownRecord(fact.valueJson);
      if (!value) return null;
      const known = byNormalizedValue.get(fact.normalizedValue)?.get(value.raw);
      if (!known || !restatesSelectedSourceFact(known.fact, fact)) return null;
      const knownValue = readUnknownRecord(known.fact.valueJson);
      return knownValue && restatesFlatValue(knownValue, value)
        ? known.identity
        : null;
    },
    add: (fact, identity) => {
      if (!isTrustedSelectedSourceFact(fact)) return;
      const value = readUnknownRecord(fact.valueJson);
      if (!value) return;
      let byRaw = byNormalizedValue.get(fact.normalizedValue);
      if (!byRaw) {
        byRaw = new Map();
        byNormalizedValue.set(fact.normalizedValue, byRaw);
      }
      byRaw.set(value.raw, { fact, identity });
    },
  };
}

function readOrCreatePolicyEvaluationMap(
  cache: SelectedSourceEvaluationCache,
  policy: SelectedSourceVariantMatchingPolicy
): Map<number | string, SelectedSourceTargetVariantEvaluation> {
  let policyEvaluations = cache.get(policy);
  if (!policyEvaluations) {
    policyEvaluations = new Map();
    cache.set(policy, policyEvaluations);
  }
  return policyEvaluations;
}

export function evaluateSelectedSourceTargetVariant(
  input: SelectedSourceTargetVariantEvaluationInput
): SelectedSourceTargetVariantEvaluation {
  return evaluateSelectedSourceTargetVariantWithFactLookupCache(input);
}

type FactsOnlyIdentity = {
  id: number;
  ownerScoped: boolean;
};

export function createSelectedSourceTargetVariantEvaluator(options: {
  cacheEquivalentFacts?: boolean;
} = {}): SelectedSourceTargetVariantEvaluator {
  const factLookupCache: SelectedSourceFactLookupCache = new WeakMap();
  const factSignatureCache = createSelectedSourceFactSignatureCache();
  const factIdentityCache = new WeakMap<SelectedSourceVariantProfileFact, SelectedSourceFactIdentity>();
  const factIdentityBySignature = new Map<string, SelectedSourceFactIdentity>();
  const restatedFacts = options.cacheEquivalentFacts
    ? createRestatedFactIndex()
    : null;
  const factsOnlyIdentityCache = new WeakMap<
    readonly SelectedSourceVariantProfileFact[],
    FactsOnlyIdentity
  >();
  const factsOnlyIdentityBySignature = new Map<string, number>();
  const factsIdentityCache: SelectedSourceFactsIdentityCache = new WeakMap();
  const factsIdentityBySignature = new Map<string, number>();
  const evaluationCache: SelectedSourceEvaluationCache = new WeakMap();
  const factOnlyEvaluationCache: SelectedSourceEvaluationCache = new WeakMap();
  const evaluateMeasurement = createSelectedSourceMeasurementMatchEvaluator();
  const conflictCache = new WeakMap<SelectedSourceVariantProfileFact, boolean>();
  const isConflictFact = (fact: SelectedSourceVariantProfileFact | null): boolean => {
    if (!fact) return false;
    const cached = conflictCache.get(fact);
    if (cached !== undefined) return cached;
    const result = isConflictSelectedSourceFact(fact);
    conflictCache.set(fact, result);
    return result;
  };
  const fieldComparisonMemo: SelectedSourceFieldComparisonMemo = {
    byFieldPolicy: new WeakMap(),
    byPolicy: new WeakMap(),
    factMeta: fact => getFactIdentity(fact),
    isConflictFact,
  };
  let nextFactsOnlyIdentity = 1;
  let nextFactsIdentity = 1;
  let nextFactIdentity = 1;

  const getFactIdentity = (fact: SelectedSourceVariantProfileFact): SelectedSourceFactIdentity => {
    const cached = factIdentityCache.get(fact);
    if (cached) return cached;
    const restated = restatedFacts?.find(fact);
    if (restated) {
      factIdentityCache.set(fact, restated);
      return restated;
    }
    const signature = options.cacheEquivalentFacts
      ? readSharedFactSignature(fact, factSignatureCache)
      : selectedSourceVariantFactSignature(fact, factSignatureCache);
    let entry = factIdentityBySignature.get(signature);
    if (!entry) {
      entry = {
        signature,
        id: nextFactIdentity,
        ownerScoped: isOwnerScopedFact(fact),
      };
      nextFactIdentity += 1;
      factIdentityBySignature.set(signature, entry);
    }
    factIdentityCache.set(fact, entry);
    restatedFacts?.add(fact, entry);
    return entry;
  };
  const getFactSignature: SelectedSourceFactSignature = fact => getFactIdentity(fact).signature;

  const getFactsOnlyIdentity = (
    facts: readonly SelectedSourceVariantProfileFact[]
  ): FactsOnlyIdentity => {
    const cached = factsOnlyIdentityCache.get(facts);
    if (cached) return cached;
    assertSelectedSourceVariantFactsSignatureValid(facts, factSignatureCache);
    const length = facts.length;
    const factIds = new Array<number>(length);
    let ownerScoped = false;
    for (let index = 0; index < length; index += 1) {
      const fact = facts[index];
      if (!fact) continue;
      const meta = getFactIdentity(fact);
      factIds[index] = meta.id;
      if (meta.ownerScoped) ownerScoped = true;
    }
    if (length > 1) {
      factIds.sort((left, right) => left - right);
    }
    const signature = factIds.join(",");
    let id = factsOnlyIdentityBySignature.get(signature);
    if (id === undefined) {
      id = nextFactsOnlyIdentity;
      nextFactsOnlyIdentity += 1;
      factsOnlyIdentityBySignature.set(signature, id);
    }
    const meta: FactsOnlyIdentity = {
      id,
      ownerScoped,
    };
    factsOnlyIdentityCache.set(facts, meta);
    return meta;
  };

  const getEquivalentFactsIdentity = (
    facts: readonly SelectedSourceVariantProfileFact[],
    owner: VariantPickerProfileOwner
  ): number => {
    const ownerSupplierKey = owner.supplierId ?? "\u0001";
    let identitiesByProduct = factsIdentityCache.get(facts);
    if (!identitiesByProduct) {
      identitiesByProduct = new Map();
      factsIdentityCache.set(facts, identitiesByProduct);
    }
    let identities = identitiesByProduct.get(owner.productId);
    if (!identities) {
      identities = new Map();
      identitiesByProduct.set(owner.productId, identities);
    }
    const cached = identities.get(ownerSupplierKey);
    if (cached !== undefined) return cached;

    const factsOnly = getFactsOnlyIdentity(facts);
    const signature = `${owner.productId}\u0000${ownerSupplierKey}\u0000${factsOnly.id}`;
    let identity = factsIdentityBySignature.get(signature);
    if (identity === undefined) {
      identity = nextFactsIdentity;
      nextFactsIdentity += 1;
      factsIdentityBySignature.set(signature, identity);
    }
    identities.set(ownerSupplierKey, identity);
    return identity;
  };

  const getCrossProductEquivalentFactsIdentity = (
    facts: readonly SelectedSourceVariantProfileFact[],
    owner: VariantPickerProfileOwner
  ): number => {
    const factsOnly = getFactsOnlyIdentity(facts);
    return factsOnly.ownerScoped
      ? getEquivalentFactsIdentity(facts, owner)
      : -factsOnly.id;
  };

  const evaluate: SelectedSourceTargetVariantEvaluator = input => {
    if (!options.cacheEquivalentFacts) {
      return evaluateSelectedSourceTargetVariantWithFactLookupCache(
        input,
        factLookupCache,
        evaluateMeasurement,
        getFactSignature,
        fieldComparisonMemo
      );
    }

    const sourceOnly = getFactsOnlyIdentity(input.sourceProfile.facts);
    const targetOnly = getFactsOnlyIdentity(input.target.facts);
    const useFactOnlyCache = !sourceOnly.ownerScoped && !targetOnly.ownerScoped;
    const policyEvaluations = readOrCreatePolicyEvaluationMap(
      useFactOnlyCache ? factOnlyEvaluationCache : evaluationCache,
      input.policy
    );
    const pairKey = useFactOnlyCache
      ? identityPairKey(sourceOnly.id, targetOnly.id)
      : identityPairKey(
          getEquivalentFactsIdentity(input.sourceProfile.facts, input.sourceProfile),
          getEquivalentFactsIdentity(input.target.facts, input.target)
        );
    const cached = policyEvaluations.get(pairKey);
    if (cached) return cached;

    const evaluation = evaluateSelectedSourceTargetVariantWithFactLookupCache(
      input,
      factLookupCache,
      evaluateMeasurement,
      getFactSignature,
      fieldComparisonMemo
    );
    policyEvaluations.set(pairKey, evaluation);
    return evaluation;
  };

  const getFactsOnlyIdentityId = (
    facts: readonly SelectedSourceVariantProfileFact[]
  ): number => getFactsOnlyIdentity(facts).id;

  const prepareSourceForProfileScope = (
    sourceProfile: SelectedSourceVariantProfileInput,
    policy: SelectedSourceVariantMatchingPolicy
  ): readonly (SelectedSourceVariantProfileFact | null)[] => {
    const sourceFacts = cachedFactsByField(
      sourceProfile.facts,
      factLookupCache,
      getFactSignature
    );
    const policyFields = policy.fields;
    const resolved = new Array<SelectedSourceVariantProfileFact | null>(
      policyFields.length
    );
    for (let index = 0; index < policyFields.length; index += 1) {
      const fieldPolicy = policyFields[index];
      resolved[index] = fieldPolicy
        ? (sourceFacts.get(fieldPolicy.field) ?? null)
        : null;
    }
    return resolved;
  };

  const evaluateForProfileScope: NonNullable<
    SelectedSourceTargetVariantEvaluator["evaluateForProfileScope"]
  > = scopeInput =>
    runProfileScopeEvaluation({
      scopeInput,
      factLookupCache,
      getFactSignature,
      fieldComparisonMemo,
      evaluateMeasurement,
    });

  return options.cacheEquivalentFacts
    ? Object.assign(evaluate, {
        getEquivalentFactsIdentity,
        getCrossProductEquivalentFactsIdentity,
        getFactsOnlyIdentityId,
        evaluateForProfileScope,
        prepareSourceForProfileScope,
      })
    : evaluate;
}

const PROFILE_SCOPE_STATE_RANK: Readonly<
  Partial<Record<SelectedSourceVariantFieldComparisonState, number>>
> = {
  equivalent: 1,
  defaulted: 2,
  fallback: 3,
  absent: 5,
  different: 5,
  missing: 4,
  unnormalized: 4,
};

function resolveProfileScopeClassificationFromBitmask(
  mask: number
): SelectedSourceVariantMatchClassification {
  if ((mask & 16) !== 0) return "normalization-needed";
  if ((mask & 32) !== 0) return "not-comparable";
  if ((mask & 8) !== 0) return "fallback";
  if ((mask & 4) !== 0) return "defaulted";
  if ((mask & 2) !== 0) return "equivalent";
  return "exact";
}

function nextProfileScopeMask(
  mask: number,
  comparison: SelectedSourceVariantFieldComparison,
  maxRank: number,
  acceptFallback: boolean,
  acceptNormNeeded: boolean,
  acceptNotComparable: boolean
): number {
  const { role, state } = comparison;
  if (role === "required" && state === "different") return -1;
  if (role !== "required" && role !== "conditional" && role !== "defaultable") {
    return mask;
  }
  const rank = PROFILE_SCOPE_STATE_RANK[state];
  if (rank === undefined) return mask;
  if (rank === 4) return acceptNormNeeded ? mask | 16 : -1;
  if (rank === 5) return acceptNotComparable || acceptNormNeeded ? mask | 32 : -1;
  if (rank === 3) {
    return maxRank >= 3 && (acceptFallback || acceptNotComparable || acceptNormNeeded)
      ? mask | 8
      : -1;
  }
  return maxRank >= rank ? mask | (1 << rank) : -1;
}

const SCANNED_TARGET_FACT_COUNT = 8;

function buildOrReadTargetFact(
  targetFactList: readonly SelectedSourceVariantProfileFact[],
  targetFacts: SelectedSourceFactLookup | undefined,
  field: string,
  index: number
): SelectedSourceVariantProfileFact | null | undefined {
  if (targetFacts !== undefined) {
    return targetFacts.get(field) ?? null;
  }
  if (index === 0 || targetFactList.length <= SCANNED_TARGET_FACT_COUNT) {
    return findUniqueFieldFact(targetFactList, field);
  }
  return undefined;
}

function runProfileScopeEvaluation(input: {
  scopeInput: Parameters<
    NonNullable<SelectedSourceTargetVariantEvaluator["evaluateForProfileScope"]>
  >[0];
  factLookupCache: SelectedSourceFactLookupCache;
  getFactSignature: SelectedSourceFactSignature;
  fieldComparisonMemo: SelectedSourceFieldComparisonMemo;
  evaluateMeasurement: SelectedSourceMeasurementMatchEvaluator;
}): ReturnType<
  NonNullable<SelectedSourceTargetVariantEvaluator["evaluateForProfileScope"]>
> {
  const { scopeInput, factLookupCache, getFactSignature, fieldComparisonMemo, evaluateMeasurement } =
    input;
  const preResolvedSourceFacts = scopeInput.preResolvedSourceFacts;
  const sourceFacts = preResolvedSourceFacts
    ? null
    : cachedFactsByField(scopeInput.sourceProfile.facts, factLookupCache, getFactSignature);
  const targetFactList = scopeInput.target.facts;
  let targetFacts: SelectedSourceFactLookup | undefined = factLookupCache.get(targetFactList);
  const categorySlug = scopeInput.policy.categorySlugs[0] ?? null;
  const policyFields = scopeInput.policy.fields;
  const fieldCount = policyFields.length;
  const buckets = fieldComparisonBucketsForPolicy(
    fieldComparisonMemo,
    scopeInput.policy,
    categorySlug
  );
  const maxRank = scopeInput.maxQualityRank ?? 5;
  const acceptNormNeeded =
    maxRank >= 4 && scopeInput.acceptedClassifications.has("normalization-needed");
  const acceptNotComparable =
    maxRank >= 5 && scopeInput.acceptedClassifications.has("not-comparable");
  const acceptFallback =
    maxRank >= 3 && scopeInput.acceptedClassifications.has("fallback");
  let mask = 0;
  let fieldComparisons: SelectedSourceVariantFieldComparison[] | null = null;
  for (let index = 0; index < fieldCount; index += 1) {
    const fieldPolicy = policyFields[index];
    const bucket = buckets[index];
    if (!fieldPolicy || !bucket) continue;
    let targetFact = buildOrReadTargetFact(
      targetFactList,
      targetFacts,
      fieldPolicy.field,
      index
    );
    if (targetFact === undefined) {
      targetFacts = cachedFactsByField(
        targetFactList,
        factLookupCache,
        getFactSignature
      );
      targetFact = targetFacts.get(fieldPolicy.field) ?? null;
    }
    const sourceFact = preResolvedSourceFacts
      ? (preResolvedSourceFacts[index] ?? null)
      : (sourceFacts?.get(fieldPolicy.field) ?? null);
    const comparison = resolveMemoizedFieldComparison(
      bucket,
      fieldPolicy,
      sourceFact,
      targetFact,
      categorySlug,
      scopeInput.sourceProfile,
      scopeInput.target,
      fieldComparisonMemo.factMeta,
      evaluateMeasurement,
      fieldComparisonMemo.isConflictFact
    );
    mask = nextProfileScopeMask(
      mask,
      comparison,
      maxRank,
      acceptFallback,
      acceptNormNeeded,
      acceptNotComparable
    );
    if (mask < 0) return null;
    fieldComparisons ??= new Array<SelectedSourceVariantFieldComparison>(fieldCount);
    fieldComparisons[index] = comparison;
  }
  const classification = resolveProfileScopeClassificationFromBitmask(mask);
  if (!scopeInput.acceptedClassifications.has(classification)) return null;
  return { classification, fieldComparisons: fieldComparisons ?? [] };
}

const MATCHED_EVALUATION_STATES: ReadonlySet<SelectedSourceVariantFieldComparisonState> =
  new Set(["matched", "equivalent", "defaulted", "fallback"]);

const NOTABLE_DISCLOSURE_STATES: ReadonlySet<SelectedSourceVariantFieldComparisonState> =
  new Set([
    "equivalent",
    "defaulted",
    "fallback",
    "different",
    "missing",
    "unnormalized",
    "absent",
  ]);

function evaluateSelectedSourceTargetVariantWithFactLookupCache(
  input: SelectedSourceTargetVariantEvaluationInput,
  factLookupCache?: SelectedSourceFactLookupCache,
  evaluateMeasurement: SelectedSourceMeasurementMatchEvaluator =
    evaluateSelectedSourceMeasurementMatch,
  getFactSignature?: SelectedSourceFactSignature,
  fieldComparisonMemo?: SelectedSourceFieldComparisonMemo
): SelectedSourceTargetVariantEvaluation {
  const sourceFacts = cachedFactsByField(
    input.sourceProfile.facts,
    factLookupCache,
    getFactSignature
  );
  const targetFacts = cachedFactsByField(input.target.facts, factLookupCache, getFactSignature);
  const categorySlug = input.policy.categorySlugs[0] ?? null;
  const policyFields = input.policy.fields;
  const fieldCount = policyFields.length;
  const fieldComparisons = new Array<SelectedSourceVariantFieldComparison>(fieldCount);
  if (!fieldComparisonMemo) {
    for (let index = 0; index < fieldCount; index += 1) {
      const fieldPolicy = policyFields[index];
      if (!fieldPolicy) continue;
      fieldComparisons[index] = compareSelectedSourceField(
        {
          fieldPolicy,
          sourceFact: sourceFacts.get(fieldPolicy.field) ?? null,
          targetFact: targetFacts.get(fieldPolicy.field) ?? null,
          categorySlug,
          sourceOwner: input.sourceProfile,
          targetOwner: input.target,
        },
        evaluateMeasurement
      );
    }
  } else {
    const buckets = fieldComparisonBucketsForPolicy(
      fieldComparisonMemo,
      input.policy,
      categorySlug
    );
    for (let index = 0; index < fieldCount; index += 1) {
      const fieldPolicy = policyFields[index];
      const bucket = buckets[index];
      if (!fieldPolicy || !bucket) continue;
      const sourceFact = sourceFacts.get(fieldPolicy.field) ?? null;
      const targetFact = targetFacts.get(fieldPolicy.field) ?? null;
      fieldComparisons[index] = resolveMemoizedFieldComparison(
        bucket,
        fieldPolicy,
        sourceFact,
        targetFact,
        categorySlug,
        input.sourceProfile,
        input.target,
        fieldComparisonMemo.factMeta,
        evaluateMeasurement,
        fieldComparisonMemo.isConflictFact
      );
    }
  }

  const classification = classifyFieldComparisons(fieldComparisons);
  const matchedFields: string[] = [];
  for (const comparison of fieldComparisons) {
    if (MATCHED_EVALUATION_STATES.has(comparison.state)) {
      matchedFields.push(comparison.field);
    }
  }

  return {
    classification,
    matchedFields,
    fieldComparisons,
    disclosureReasons: buildDisclosureReasons(classification, fieldComparisons),
  };
}

type FieldComparisonsByFactPair = Map<
  number,
  Map<number, SelectedSourceVariantFieldComparison>
>;

type FieldComparisonMemoBucket = {
  bySourceFactId: FieldComparisonsByFactPair;
  byOwnerScopedKey: Map<string, SelectedSourceVariantFieldComparison>;
};

type SelectedSourceFieldComparisonMemo = {
  byFieldPolicy: WeakMap<
    SelectedSourceVariantFieldPolicy,
    Map<string, FieldComparisonMemoBucket>
  >;
  byPolicy: WeakMap<
    SelectedSourceVariantMatchingPolicy,
    readonly FieldComparisonMemoBucket[]
  >;
  factMeta: (fact: SelectedSourceVariantProfileFact) => SelectedSourceFactIdentity;
  isConflictFact: (fact: SelectedSourceVariantProfileFact | null) => boolean;
};

function fieldComparisonBucketsForPolicy(
  memo: SelectedSourceFieldComparisonMemo,
  policy: SelectedSourceVariantMatchingPolicy,
  categorySlug: string | null
): readonly FieldComparisonMemoBucket[] {
  let buckets = memo.byPolicy.get(policy);
  if (!buckets) {
    buckets = policy.fields.map(fieldPolicy =>
      fieldComparisonMemoForField(memo, fieldPolicy, categorySlug)
    );
    memo.byPolicy.set(policy, buckets);
  }
  return buckets;
}

function fieldComparisonMemoForField(
  memo: SelectedSourceFieldComparisonMemo,
  fieldPolicy: SelectedSourceVariantFieldPolicy,
  categorySlug: string | null
): FieldComparisonMemoBucket {
  let byCategory = memo.byFieldPolicy.get(fieldPolicy);
  if (!byCategory) {
    byCategory = new Map();
    memo.byFieldPolicy.set(fieldPolicy, byCategory);
  }
  const categoryKey = categorySlug ?? "";
  let bucket = byCategory.get(categoryKey);
  if (!bucket) {
    bucket = { bySourceFactId: new Map(), byOwnerScopedKey: new Map() };
    byCategory.set(categoryKey, bucket);
  }
  return bucket;
}

function resolveMemoizedFieldComparison(
  memo: FieldComparisonMemoBucket,
  fieldPolicy: SelectedSourceVariantFieldPolicy,
  sourceFact: SelectedSourceVariantProfileFact | null,
  targetFact: SelectedSourceVariantProfileFact | null,
  categorySlug: string | null,
  sourceOwner: VariantPickerProfileOwner,
  targetOwner: VariantPickerProfileOwner,
  factMeta: (fact: SelectedSourceVariantProfileFact) => SelectedSourceFactIdentity,
  evaluateMeasurement: SelectedSourceMeasurementMatchEvaluator,
  isConflictFact: (fact: SelectedSourceVariantProfileFact | null) => boolean = isConflictSelectedSourceFact
): SelectedSourceVariantFieldComparison {
  const sourceInfo = sourceFact ? factMeta(sourceFact) : null;
  const targetInfo = targetFact ? factMeta(targetFact) : null;
  if (sourceInfo?.ownerScoped || targetInfo?.ownerScoped) {
    const key = `${fieldPolicy.field}\u0000${sourceInfo ? sourceInfo.id : ""}\u0000${targetInfo ? targetInfo.id : ""}\u0000${sourceOwner.supplierId ?? ""}\u0001${sourceOwner.productId}\u0001${targetOwner.supplierId ?? ""}\u0001${targetOwner.productId}`;
    const cached = memo.byOwnerScopedKey.get(key);
    if (cached) return cached;
    const comparison = compareSelectedSourceField(
      { fieldPolicy, sourceFact, targetFact, categorySlug, sourceOwner, targetOwner, isConflictFact },
      evaluateMeasurement
    );
    memo.byOwnerScopedKey.set(key, comparison);
    return comparison;
  }
  const sourceId = sourceInfo ? sourceInfo.id : 0;
  const targetId = targetInfo ? targetInfo.id : 0;
  let byTarget = memo.bySourceFactId.get(sourceId);
  if (byTarget) {
    const cached = byTarget.get(targetId);
    if (cached) return cached;
  } else {
    byTarget = new Map();
    memo.bySourceFactId.set(sourceId, byTarget);
  }
  const comparison = compareSelectedSourceField(
    { fieldPolicy, sourceFact, targetFact, categorySlug, sourceOwner, targetOwner, isConflictFact },
    evaluateMeasurement
  );
  byTarget.set(targetId, comparison);
  return comparison;
}

function isOwnerScopedFact(fact: SelectedSourceVariantProfileFact | null): boolean {
  if (!fact) return false;
  return (fact.normalizedValue ?? "").startsWith("supplier-") ||
    (fact.field === "size" && fact.originScope === "product");
}

function findUniqueFieldFact(
  facts: readonly SelectedSourceVariantProfileFact[],
  field: string
): SelectedSourceVariantProfileFact | null | undefined {
  let found: SelectedSourceVariantProfileFact | null = null;
  for (let index = 0; index < facts.length; index += 1) {
    const fact = facts[index];
    if (fact && fact.field === field) {
      if (found !== null) return undefined;
      found = fact;
    }
  }
  return found;
}

function cachedFactsByField(
  facts: readonly SelectedSourceVariantProfileFact[],
  cache?: SelectedSourceFactLookupCache,
  getFactSignature?: SelectedSourceFactSignature
): SelectedSourceFactLookup {
  const cached = cache?.get(facts);
  if (cached) return cached;

  const lookup = factsByFieldWithSignature(facts, getFactSignature);
  cache?.set(facts, lookup);
  return lookup;
}

type SelectedSourceFieldComparisonInput = {
  fieldPolicy: SelectedSourceVariantFieldPolicy;
  sourceFact: SelectedSourceVariantProfileFact | null;
  targetFact: SelectedSourceVariantProfileFact | null;
  categorySlug: string | null;
  sourceOwner: VariantPickerProfileOwner;
  targetOwner: VariantPickerProfileOwner;
  isConflictFact?: (fact: SelectedSourceVariantProfileFact | null) => boolean;
};

type SelectedSourceFieldComparisonContext = {
  sourceFactState: SelectedSourceVariantFactState | "missing";
  targetFactState: SelectedSourceVariantFactState | "missing";
  sourceValue: string | null;
  targetValue: string | null;
};

function compareDefaultableSelectedSourceField(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): SelectedSourceVariantFieldComparison | null {
  if (input.fieldPolicy.role !== "defaultable" || input.fieldPolicy.field === "trimConfiguration") return null;
  if (
    context.sourceFactState !== "missing" &&
    context.sourceFactState !== "absent"
  ) {
    return null;
  }

  if (context.targetFactState === "missing") {
    return buildFieldComparison({
      input,
      state: "ignored",
      ...context,
      message: `${input.fieldPolicy.field} is defaultable, but neither side expresses it.`,
    });
  }

  if (context.targetFactState === "unnormalized") {
    return buildFieldComparison({
      input,
      state: "unnormalized",
      ...context,
      message: `${input.fieldPolicy.field} is defaultable, but target evidence is not normalized.`,
    });
  }

  if (
    context.sourceFactState === "absent" ||
    context.targetFactState === "absent"
  ) {
    return buildFieldComparison({
      input,
      state: "absent",
      ...context,
      message: `${input.fieldPolicy.field} is documented as absent for one side and cannot be defaulted into a match.`,
    });
  }

  if (Array.isArray(input.fieldPolicy.defaultValue) && input.fieldPolicy.defaultValue.length === 0) {
    return buildFieldComparison({
      input,
      state: "missing",
      ...context,
      message: `${input.fieldPolicy.field} is unknown on the selected source; no default value is approved.`,
    });
  }

  if (
    !targetMatchesDefaultablePolicyValue(input.fieldPolicy, context.targetValue)
  ) {
    return buildFieldComparison({
      input,
      state: "different",
      ...context,
      message: `${input.fieldPolicy.field} target value ${context.targetValue ?? "(missing)"} does not match policy default ${formatDefaultablePolicyValue(input.fieldPolicy)}; selected-source matching must not invent this assumption.`,
    });
  }

  return buildFieldComparison({
    input,
    state: "defaulted",
    ...context,
    message: `${input.fieldPolicy.field} was safely defaulted by policy.`,
  });
}

function compareStandardOnlySelectedSourceField(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): SelectedSourceVariantFieldComparison | null {
  if (!input.fieldPolicy.standardOnly) return null;
  const field = input.fieldPolicy.field;
  if (context.targetFactState === "missing" || context.targetFactState === "absent") {
    return buildFieldComparison({
      input,
      state: "ignored",
      ...context,
      message: `${field} is not offered as a choice and this supplier does not state it.`,
    });
  }
  const checkConflict = input.isConflictFact ?? isConflictSelectedSourceFact;
  if (context.targetFactState === "unnormalized" || checkConflict(input.targetFact)) {
    return buildFieldComparison({
      input,
      state: "unnormalized",
      ...context,
      message: unnormalizedSelectedSourceFactMessage(input),
    });
  }
  return targetMatchesDefaultablePolicyValue(input.fieldPolicy, context.targetValue)
    ? buildFieldComparison({
        input,
        state: "matched",
        ...context,
        message: `${field} is not offered as a choice; this is the standard version.`,
      })
    : buildFieldComparison({
        input,
        state: "different",
        ...context,
        message: `${field} is not offered as a choice and ${context.targetValue ?? "(missing)"} is not the standard version ${formatDefaultablePolicyValue(input.fieldPolicy)}.`,
      });
}

function compareSupplierUnspecifiedColor(input: SelectedSourceFieldComparisonInput, context: SelectedSourceFieldComparisonContext): SelectedSourceVariantFieldComparison | null {
  if (input.fieldPolicy.field !== "color") return null;
  const sourceReserved = isSupplierUnspecifiedColorIdentity(input.sourceFact?.normalizedValue);
  const targetReserved = isSupplierUnspecifiedColorIdentity(input.targetFact?.normalizedValue);
  if (!sourceReserved && !targetReserved) return null;
  const source = input.sourceFact ? readValidatedSupplierUnspecifiedColor(pickerEvidence(input.sourceFact), input.sourceOwner) : null;
  const target = input.targetFact ? readValidatedSupplierUnspecifiedColor(pickerEvidence(input.targetFact), input.targetOwner) : null;
  if ((sourceReserved && !source) || (targetReserved && !target)) return buildFieldComparison({ input, ...context, state: "unnormalized", message: "Unspecified-color identity does not validate against its source product and provenance." });
  return buildFieldComparison({ input, ...context, state: source && source === target ? "matched" : "different", message: source && source === target ? "Same supplier product's fixed source color configuration; its physical hue is unspecified." : "Unspecified color has no cross-product or named-color equivalence and cannot default." });
}

function isUnexpressedBlankColorChoice(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): boolean {
  if (input.fieldPolicy.field !== "color") return false;
  if (input.targetFact !== null || context.targetFactState !== "missing") return false;
  if (context.sourceFactState !== "ready") return false;
  const fact = input.sourceFact;
  if (!fact || !isAbsentColorChoice(fact)) return false;
  if (fact.originScope !== "variant" || fact.normalizationStatus !== "exact") return false;
  const checkConflict = input.isConflictFact ?? isConflictSelectedSourceFact;
  if (checkConflict(fact)) return false;
  const category = input.categorySlug;
  if (
    !category ||
    (!WALL_ART_CATEGORY_SET.has(category) &&
      getVariantPickerPolicy(category)?.id !== "dimensional-home")
  ) return false;
  const valueJson = readUnknownRecord(fact.valueJson);
  const colorMeta = readUnknownRecord(valueJson?.colorMeta);
  return (
    !readRecordConflictPresence(valueJson) &&
    !readRecordConflictPresence(colorMeta) &&
    colorMeta?.kind === NO_BLANK_COLOR_OPTION_KIND &&
    colorMeta.owner === "base-product"
  );
}

function ignoreUnexpressedConditionalField(input: SelectedSourceFieldComparisonInput, context: SelectedSourceFieldComparisonContext): boolean {
  if (input.fieldPolicy.role !== "conditional") return false;
  if (input.fieldPolicy.field === "trimConfiguration") return input.sourceFact === null && input.targetFact === null;
  if (isUnexpressedBlankColorChoice(input, context)) return true;
  return context.sourceFactState === "missing" || context.sourceFactState === "absent";
}

function comparePreMeasurementSelectedSourceField(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): SelectedSourceVariantFieldComparison | null {
  if (input.fieldPolicy.role === "unsupported") {
    return buildFieldComparison({
      input,
      state: "unsupported",
      ...context,
      message: `${input.fieldPolicy.field} is outside the selected-source matching policy.`,
    });
  }

  const standardOnly = compareStandardOnlySelectedSourceField(input, context);
  if (standardOnly) return standardOnly;

  const checkConflict = input.isConflictFact ?? isConflictSelectedSourceFact;
  if (checkConflict(input.sourceFact) || checkConflict(input.targetFact)) {
    return buildFieldComparison({
      input,
      state: "unnormalized",
      ...context,
      message: unnormalizedSelectedSourceFactMessage(input),
    });
  }

  const sourceIdentity = compareSupplierUnspecifiedColor(input, context);
  if (sourceIdentity) return sourceIdentity;

  if (
    input.fieldPolicy.role === "cosmetic" &&
    (context.sourceFactState === "missing" ||
      context.targetFactState === "missing")
  ) {
    return buildFieldComparison({
      input,
      state: "ignored",
      ...context,
      message: `${input.fieldPolicy.field} is context-only for selected-source matching and is not expressed on both sides.`,
    });
  }

  if (ignoreUnexpressedConditionalField(input, context)) {
    return buildFieldComparison({
      input,
      state: "ignored",
      ...context,
      message: `${input.fieldPolicy.field} is conditional and is not expressed by the selected source option.`,
    });
  }

  const defaultableComparison = compareDefaultableSelectedSourceField(
    input,
    context
  );
  if (defaultableComparison) return defaultableComparison;

  return compareUnavailableOrMissingSelectedSourceField(input, context);
}

function compareUnavailableOrMissingSelectedSourceField(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): SelectedSourceVariantFieldComparison | null {
  if (
    input.fieldPolicy.field === "color" &&
    context.sourceFactState === "ready" &&
    context.targetFactState === "absent" &&
    isReviewedUnavailableColorAxisFact(input.targetFact)
  ) {
    return buildFieldComparison({
      input,
      state: "defaulted",
      ...context,
      message:
        "Color is not selectable for this supplier, so the product remains comparable without claiming a color match.",
    });
  }

  if (
    context.sourceFactState === "missing" ||
    context.targetFactState === "missing"
  ) {
    return buildFieldComparison({
      input,
      state: "missing",
      ...context,
      message: `${input.fieldPolicy.field} is missing from profile facts.`,
    });
  }

  if (
    context.sourceFactState === "unnormalized" ||
    context.targetFactState === "unnormalized"
  ) {
    return buildFieldComparison({
      input,
      state: "unnormalized",
      ...context,
      message: unnormalizedSelectedSourceFactMessage(input),
    });
  }

  if (
    context.sourceFactState === "absent" ||
    context.targetFactState === "absent"
  ) {
    return buildFieldComparison({
      input,
      state: "absent",
      ...context,
      message: `${input.fieldPolicy.field} is documented as absent for one side.`,
    });
  }

  return null;
}

function compareSelectedSourceValueFamily(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): SelectedSourceVariantFieldComparison | null {
  if (!input.fieldPolicy.valueFamily) return null;
  const field = input.fieldPolicy.field;
  const sourceFamily = readPickerValueFamily(field, context.sourceValue);
  const targetFamily = readPickerValueFamily(field, context.targetValue);
  if (!sourceFamily || !targetFamily) return null;
  return buildFieldComparison({
    input,
    state: sourceFamily === targetFamily ? "matched" : "different",
    ...context,
    message:
      sourceFamily === targetFamily
        ? `${field} is in the picked ${sourceFamily} family.`
        : `${field} is ${targetFamily}, not the picked ${sourceFamily}.`,
  });
}

function compareSelectedSourceField(
  input: SelectedSourceFieldComparisonInput,
  evaluateMeasurement: SelectedSourceMeasurementMatchEvaluator
): SelectedSourceVariantFieldComparison {
  const context: SelectedSourceFieldComparisonContext = {
    sourceFactState: selectedSourceFactState(
      input,
      input.sourceFact,
      input.sourceOwner
    ),
    targetFactState: selectedSourceFactState(
      input,
      input.targetFact,
      input.targetOwner
    ),
    sourceValue: normalizedFactValue(input.sourceFact),
    targetValue: normalizedFactValue(input.targetFact),
  };

  const preMeasurement = comparePreMeasurementSelectedSourceField(
    input,
    context
  );
  if (preMeasurement) return preMeasurement;

  const familyComparison = compareSelectedSourceValueFamily(input, context);
  if (familyComparison) return familyComparison;

  const supplierSizeComparison = compareSupplierProductSizes(input, context);
  if (supplierSizeComparison) return supplierSizeComparison;

  const policyComparison = compareStructuredMeasurementPolicy(
    input,
    context,
    evaluateMeasurement
  );
  if (policyComparison) {
    return policyComparison;
  }

  if (
    context.sourceValue &&
    context.targetValue &&
    context.sourceValue === context.targetValue
  ) {
    const state = rawValuesAreEquivalent(input.sourceFact, input.targetFact)
      ? "matched"
      : "equivalent";

    return buildFieldComparison({
      input,
      state,
      ...context,
      message:
        state === "matched"
          ? `${input.fieldPolicy.field} matches exactly.`
          : `${input.fieldPolicy.field} uses normalized equivalent values.`,
    });
  }

  const fallbackStrategy = input.fieldPolicy.fallback ?? "none";
  if (
    isTransposedWallArtFallback({
      strategy: fallbackStrategy,
      sourceValue: context.sourceValue,
      targetValue: context.targetValue,
    })
  ) {
    return buildFieldComparison({
      input,
      state: "different",
      ...context,
      message: `${input.fieldPolicy.field} has transposed wall-art dimensions; orientation/aspect differs and nearest fallback is blocked until reviewed.`,
    });
  }

  const blockedFallbackReason = weakWallArtNormalizedTokenFallbackReason({
    strategy: fallbackStrategy,
    sourceFact: input.sourceFact,
    targetFact: input.targetFact,
    sourceValue: context.sourceValue,
    targetValue: context.targetValue,
  });
  if (blockedFallbackReason) {
    return buildFieldComparison({
      input,
      state: "unnormalized",
      ...context,
      message: blockedFallbackReason,
    });
  }

  const fallbackFactor = computeFallbackFactor({
    strategy: fallbackStrategy,
    sourceValue: context.sourceValue,
    targetValue: context.targetValue,
  });
  if (fallbackFactor !== null) {
    return buildFieldComparison({
      input,
      state: "fallback",
      ...context,
      fallbackFactor,
      message: `${input.fieldPolicy.field} uses the nearest policy-approved fallback value.`,
    });
  }

  return buildFieldComparison({
    input,
    state: "different",
    ...context,
    message: `${input.fieldPolicy.field} differs and is not fallback-compatible.`,
  });
}

function isReviewedUnavailableColorAxisFact(
  fact: SelectedSourceVariantProfileFact | null
): boolean {
  if (
    fact?.field !== "color" ||
    fact.state !== "absent" ||
    fact.originScope !== "product" ||
    fact.normalizationStatus !== "absent" ||
    fact.source !== "reviewed-profile-fact-outcome" ||
    !fact.evidencePath?.trim() ||
    fact.confidence !== 1 ||
    isConflictSelectedSourceFact(fact)
  ) {
    return false;
  }

  return isReviewedUnavailableColorAxisEvidence(fact.valueJson);
}

type ReviewedUnavailableColorAxisEvidence = {
  absent: true;
  outcomeId: string;
  evidenceState: "unavailable";
  evidenceRoute: string;
  reason: string;
  reviewedAt: string;
};

function isReviewedUnavailableColorAxisEvidence(
  value: unknown
): value is ReviewedUnavailableColorAxisEvidence {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "absent" in value &&
    value.absent === true &&
    "evidenceState" in value &&
    value.evidenceState === "unavailable" &&
    "outcomeId" in value &&
    isNonBlankString(value.outcomeId) &&
    "evidenceRoute" in value &&
    isNonBlankString(value.evidenceRoute) &&
    "reason" in value &&
    isNonBlankString(value.reason) &&
    "reviewedAt" in value &&
    isNonBlankString(value.reviewedAt)
  );
}

function pickerEvidence(
  fact: SelectedSourceVariantProfileFact
): VariantPickerProfileEvidence {
  return {
    field: fact.field,
    normalizedValue: fact.normalizedValue,
    originScope: fact.originScope ?? null,
    normalizationStatus: fact.normalizationStatus ?? null,
    valueJson: fact.valueJson,
    source: fact.source,
    evidencePath: fact.evidencePath,
  };
}

function isReadyFixedSizeHeadwear(
  categorySlug: string | null,
  fact: SelectedSourceVariantProfileFact,
  owner: VariantPickerProfileOwner
): boolean {
  return (
    fact.field === "size" &&
    fact.originScope === "product" &&
    isFixedSizeHeadwearPickerEvidenceReady(
      pickerEvidence(fact),
      owner,
      categorySlug
    )
  );
}

function selectedSourceFactState(
  input: {
    categorySlug: string | null;
    fieldPolicy: SelectedSourceVariantFieldPolicy;
  },
  fact: SelectedSourceVariantProfileFact | null,
  owner: VariantPickerProfileOwner
): SelectedSourceVariantFactState | "missing" {
  const state = factState(fact);
  if (state !== "ready" || !fact) return state;
  if (input.fieldPolicy.field === "trimConfiguration" && (fact.originScope !== "variant" || fact.normalizationStatus !== "exact" || readRecordConflictPresence(readUnknownRecord(fact.valueJson)))) return "unnormalized";
  if (isWallArtPrintSurfaceColor(input, fact)) return "missing";
  if (isReadyFixedSizeHeadwear(input.categorySlug, fact, owner)) return "ready";
  if (input.fieldPolicy.field === "size" && hasSupplierSizeIdentity(fact)) {
    return isTShirtPickerProfileEvidenceReady(pickerEvidence(fact), owner)
      ? "ready"
      : "unnormalized";
  }
  if (
    !isStructuredApparelPickerCategory(input.categorySlug) ||
    (input.fieldPolicy.field !== "size" && input.fieldPolicy.field !== "color")
  ) {
    return state;
  }

  if (isTShirtPickerProfileEvidenceReady(pickerEvidence(fact), owner)) {
    return "ready";
  }
  if (fact.originScope !== "variant" || fact.normalizationStatus !== "exact") {
    return "unnormalized";
  }
  return input.fieldPolicy.field === "color" ? "ready" : "unnormalized";
}

const WALL_ART_CATEGORY_SET: ReadonlySet<string> = new Set(
  WALL_ART_PICKER_CATEGORIES
);

function isWallArtPrintSurfaceColor(
  input: { categorySlug: string | null; fieldPolicy: SelectedSourceVariantFieldPolicy },
  fact: SelectedSourceVariantProfileFact
): boolean {
  if (input.fieldPolicy.field !== "color") return false;
  if (!input.categorySlug || !WALL_ART_CATEGORY_SET.has(input.categorySlug))
    return false;
  const colorMeta = readUnknownRecord(readUnknownRecord(fact.valueJson)?.colorMeta);
  return colorMeta?.owner === "print-substrate";
}

function hasSupplierSizeIdentity(
  fact: SelectedSourceVariantProfileFact | null
): boolean {
  return fact?.normalizedValue?.startsWith("supplier-size:") ?? false;
}

function compareSupplierProductSizes(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): SelectedSourceVariantFieldComparison | null {
  if (input.fieldPolicy.field !== "size") return null;
  if (
    !hasSupplierSizeIdentity(input.sourceFact) &&
    !hasSupplierSizeIdentity(input.targetFact)
  ) {
    return null;
  }
  const source = input.sourceFact && readValidatedSupplierProductSize(
    pickerEvidence(input.sourceFact),
    input.sourceOwner
  );
  const target = input.targetFact && readValidatedSupplierProductSize(
    pickerEvidence(input.targetFact),
    input.targetOwner
  );
  if (!source && !target) return null;
  const sameSelector = Boolean(
    source && target && source.identity === target.identity &&
      input.sourceOwner.productId === input.targetOwner.productId &&
      input.sourceOwner.supplierId === input.targetOwner.supplierId
  );
  return buildFieldComparison({
    input,
    ...context,
    state: sameSelector ? "matched" : "different",
    message: sameSelector
      ? "Size matches the same reviewed supplier product selector."
      : "Supplier product size selectors do not establish shared fit or nearest-size equivalence.",
  });
}

function hasStructuredMeasurementFacts(
  input: SelectedSourceFieldComparisonInput
): boolean {
  return (
    input.sourceFact?.valueJson !== undefined ||
    input.targetFact?.valueJson !== undefined ||
    input.sourceFact?.numericValue !== undefined ||
    input.targetFact?.numericValue !== undefined
  );
}

function needsMeasurementPolicyForNormalizedOnlyFacts(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext
): boolean {
  return (
    input.fieldPolicy.field === "color" ||
    isCapacityLikeSizeComparison(input, context) ||
    isApparelLikeSizeComparison(input, context) ||
    isSourceLocalNormalizedValueComparison(context) ||
    isSourceLocalOriginScopeComparison(input)
  );
}

function compareStructuredMeasurementPolicy(
  input: SelectedSourceFieldComparisonInput,
  context: SelectedSourceFieldComparisonContext,
  evaluateMeasurement: SelectedSourceMeasurementMatchEvaluator
): SelectedSourceVariantFieldComparison | null {
  const sourceAxisKey =
    input.fieldPolicy.sourceAxisKey ??
    input.sourceFact?.sourceAxisKey ??
    input.targetFact?.sourceAxisKey ??
    null;
  if (
    !hasStructuredMeasurementFacts(input) &&
    !sourceAxisKey &&
    !needsMeasurementPolicyForNormalizedOnlyFacts(input, context)
  ) {
    return null;
  }

  const result = evaluateMeasurement({
    categorySlug: input.categorySlug,
    field: input.fieldPolicy.field,
    sourceAxisKey,
    source: input.sourceFact,
    target: input.targetFact,
  });

  if (
    result.classification === "fallback" &&
    !isDelegatedMeasurementFallbackAllowed(input.fieldPolicy, result.policyId)
  ) {
    return buildFieldComparison({
      input,
      state: "different",
      sourceFactState: context.sourceFactState,
      targetFactState: context.targetFactState,
      sourceValue: context.sourceValue,
      targetValue: context.targetValue,
      message: `${input.fieldPolicy.field} has a #105 ${result.policyId} nearest fallback candidate, but selected-source fallback strategy ${input.fieldPolicy.fallback ?? "none"} disallows fallback for this policy/domain.`,
    });
  }

  return buildFieldComparison({
    input,
    state: fieldComparisonStateFromMeasurementClassification(
      result.classification
    ),
    sourceFactState: context.sourceFactState,
    targetFactState: context.targetFactState,
    sourceValue: context.sourceValue,
    targetValue: context.targetValue,
    fallbackFactor: result.fallbackFactor,
    message: result.disclosureReason,
  });
}

function isDelegatedMeasurementFallbackAllowed(
  fieldPolicy: SelectedSourceVariantFieldPolicy,
  policyId: string
): boolean {
  switch (fieldPolicy.fallback ?? "none") {
    case "wall-art-size-nearest":
      return policyId === "wall-art-2d-size";
    case "ordered-count-nearest":
      return policyId === "ordered-quantity-and-page-count";
    case "color-family-nearest":
      return policyId === "color-option-kind-owner";
    case "none":
      return false;
  }
}

function isSourceLocalNormalizedValueComparison(context: {
  sourceValue: string | null;
  targetValue: string | null;
}): boolean {
  return Boolean(
    context.sourceValue?.startsWith("source-local:") ||
      context.targetValue?.startsWith("source-local:")
  );
}

function isSourceLocalOriginScopeValue(
  value: string | null | undefined
): boolean {
  const normalized = normalizeSourceLocalScopeValue(value);
  return normalized === "metadata" || normalized === "sourcelocal";
}

function isSourceLocalOriginScopeComparison(input: {
  sourceFact: SelectedSourceVariantProfileFact | null;
  targetFact: SelectedSourceVariantProfileFact | null;
}): boolean {
  return (
    isSourceLocalOriginScopeValue(input.sourceFact?.originScope) ||
    isSourceLocalOriginScopeValue(input.targetFact?.originScope)
  );
}

const NON_ALNUM_SCOPE_RE = /[^a-z0-9]+/g;

function normalizeSourceLocalScopeValue(
  value: string | null | undefined
): string | null {
  const normalized = readNonBlankString(value);
  return normalized ? normalized.toLowerCase().replace(NON_ALNUM_SCOPE_RE, "") : null;
}

function isCapacityLikeSizeComparison(
  input: {
    fieldPolicy: SelectedSourceVariantFieldPolicy;
    categorySlug: string | null;
  },
  context: {
    sourceValue: string | null;
    targetValue: string | null;
  }
): boolean {
  if (input.fieldPolicy.field === "capacity") return true;
  if (input.fieldPolicy.field !== "size") return false;
  return Boolean(
    context.sourceValue?.startsWith("capacity:") ||
      context.targetValue?.startsWith("capacity:") ||
      input.categorySlug?.includes("mug") ||
      input.categorySlug?.includes("bottle") ||
      input.categorySlug?.includes("drinkware")
  );
}

const APPAREL_LIKE_SIZE_TERMS = [
  "shirt",
  "hoodie",
  "apparel",
  "shoe",
  "sock",
] as const;

function isApparelLikeSizeComparison(
  input: {
    fieldPolicy: SelectedSourceVariantFieldPolicy;
    categorySlug: string | null;
  },
  context: {
    sourceValue: string | null;
    targetValue: string | null;
  }
): boolean {
  if (input.fieldPolicy.field !== "size") return false;
  if (
    context.sourceValue?.startsWith("apparel:") ||
    context.targetValue?.startsWith("apparel:")
  ) {
    return true;
  }
  const categorySlug = input.categorySlug?.toLowerCase() ?? "";
  for (let i = 0; i < APPAREL_LIKE_SIZE_TERMS.length; i += 1) {
    const term = APPAREL_LIKE_SIZE_TERMS[i];
    if (term && categorySlug.includes(term)) return true;
  }
  return false;
}

function targetMatchesDefaultablePolicyValue(
  fieldPolicy: SelectedSourceVariantFieldPolicy,
  targetValue: string | null
): boolean {
  const policyDefault = fieldPolicy.defaultValue;
  if (policyDefault === undefined || policyDefault === null) {
    return true;
  }

  const values = isPolicyDefaultValueList(policyDefault)
    ? policyDefault
    : [policyDefault];
  return targetValue !== null && values.includes(targetValue);
}

function isPolicyDefaultValueList(
  value: string | readonly string[]
): value is readonly string[] {
  return Array.isArray(value);
}

function formatDefaultablePolicyValue(
  fieldPolicy: SelectedSourceVariantFieldPolicy
): string {
  const policyDefault = fieldPolicy.defaultValue;
  if (policyDefault === undefined || policyDefault === null) {
    return "(any policy-approved value)";
  }
  return isPolicyDefaultValueList(policyDefault)
    ? policyDefault.join(" or ")
    : policyDefault;
}

function fieldComparisonStateFromMeasurementClassification(
  classification: SelectedSourceVariantMatchClassification
): SelectedSourceVariantFieldComparisonState {
  switch (classification) {
    case "exact":
      return "matched";
    case "equivalent":
      return "equivalent";
    case "defaulted":
      return "defaulted";
    case "fallback":
      return "fallback";
    case "not-comparable":
      return "different";
    case "normalization-needed":
      return "unnormalized";
  }
}

function buildFieldComparison(input: {
  input: {
    fieldPolicy: SelectedSourceVariantFieldPolicy;
  };
  state: SelectedSourceVariantFieldComparisonState;
  sourceFactState: SelectedSourceVariantFactState | "missing";
  targetFactState: SelectedSourceVariantFactState | "missing";
  sourceValue: string | null;
  targetValue: string | null;
  fallbackFactor?: SelectedSourceVariantFallbackFactor | null;
  message: string;
}): SelectedSourceVariantFieldComparison {
  return {
    field: input.input.fieldPolicy.field,
    role: input.input.fieldPolicy.role,
    state: input.state,
    sourceValue: input.sourceValue,
    targetValue: input.targetValue,
    sourceFactState: input.sourceFactState,
    targetFactState: input.targetFactState,
    fallbackFactor: input.fallbackFactor ?? null,
    message: input.message,
  };
}

function classifyFieldComparisons(
  comparisons: readonly SelectedSourceVariantFieldComparison[]
): SelectedSourceVariantMatchClassification {
  let hasNotComparable = false;
  let hasFallback = false;
  let hasDefaulted = false;
  let hasEquivalent = false;
  for (const comparison of comparisons) {
    if (
      comparison.role !== "required" &&
      comparison.role !== "conditional" &&
      comparison.role !== "defaultable"
    ) {
      continue;
    }
    const state = comparison.state;
    if (state === "missing" || state === "unnormalized") {
      return "normalization-needed";
    }
    if (state === "absent" || state === "different") {
      hasNotComparable = true;
    } else if (state === "fallback") {
      hasFallback = true;
    } else if (state === "defaulted") {
      hasDefaulted = true;
    } else if (state === "equivalent") {
      hasEquivalent = true;
    }
  }
  if (hasNotComparable) return "not-comparable";
  if (hasFallback) return "fallback";
  if (hasDefaulted) return "defaulted";
  if (hasEquivalent) return "equivalent";
  return "exact";
}

function buildDisclosureReasons(
  classification: SelectedSourceVariantMatchClassification,
  comparisons: readonly SelectedSourceVariantFieldComparison[]
): string[] {
  let reasons: string[] | null = null;
  for (const comparison of comparisons) {
    if (!NOTABLE_DISCLOSURE_STATES.has(comparison.state)) continue;
    if (reasons === null) {
      reasons = [selectedSourceClassificationSummary(classification)];
    }
    reasons.push(comparison.message);
  }
  return reasons ?? ["All required selected-source fields match."];
}

function selectedSourceClassificationSummary(
  classification: SelectedSourceVariantMatchClassification
): string {
  switch (classification) {
    case "exact":
      return "All required selected-source fields match.";
    case "equivalent":
      return "Required fields match through normalized equivalent values.";
    case "defaulted":
      return "One or more options were safely defaulted by policy.";
    case "fallback":
      return "The exact option is unavailable; a policy-approved fallback was selected.";
    case "not-comparable":
      return "Required selected-source fields are materially different or absent.";
    case "normalization-needed":
      return "Profile facts need normalization before this row can be classified safely.";
  }
}

function factsByField(
  facts: readonly SelectedSourceVariantProfileFact[]
): Map<string, SelectedSourceVariantProfileFact> {
  return factsByFieldWithSignature(facts);
}

function factsByFieldWithSignature(
  facts: readonly SelectedSourceVariantProfileFact[],
  getFactSignature?: SelectedSourceFactSignature
): SelectedSourceFactLookup {
  const lookup = new Map<string, SelectedSourceVariantProfileFact>();
  let hasDuplicate = false;
  for (const fact of facts) {
    if (lookup.has(fact.field)) {
      hasDuplicate = true;
      break;
    }
    lookup.set(fact.field, fact);
  }
  if (!hasDuplicate) return lookup;

  lookup.clear();
  for (const fact of sortFactsBySignature(facts, getFactSignature)) {
    const existing = lookup.get(fact.field);
    lookup.set(
      fact.field,
      existing ? mergeDuplicateSelectedSourceFact(existing, fact) : fact
    );
  }

  return lookup;
}

export function canonicalizeSelectedSourceProfileFacts(
  facts: readonly SelectedSourceVariantProfileFact[]
): SelectedSourceVariantProfileFact[] {
  return sortFactsBySignature([...factsByField(facts).values()]);
}

function sortFactsBySignature(
  facts: readonly SelectedSourceVariantProfileFact[],
  getFactSignature: SelectedSourceFactSignature = fact => buildSelectedSourceVariantFactsSignature([fact])
): SelectedSourceVariantProfileFact[] {
  return facts
    .map(fact => ({
      fact,
      signature: getFactSignature(fact),
    }))
    .sort((left, right) => compareUtf8Bytes(left.signature, right.signature))
    .map(entry => entry.fact);
}

function mergeDuplicateSelectedSourceFact(
  existing: SelectedSourceVariantProfileFact,
  next: SelectedSourceVariantProfileFact
): SelectedSourceVariantProfileFact {
  if (isConflictSelectedSourceFact(existing)) {
    return existing;
  }

  if (!areDuplicateSelectedSourceFactsCompatible(existing, next)) {
    return buildDuplicateSelectedSourceFieldConflict(existing, next);
  }

  return {
    ...existing,
    rawValue: existing.rawValue ?? next.rawValue,
    originScope: existing.originScope ?? next.originScope,
    normalizationStatus:
      existing.normalizationStatus ?? next.normalizationStatus,
    sourceAxisKey: existing.sourceAxisKey ?? next.sourceAxisKey,
    valueJson: existing.valueJson ?? next.valueJson,
    numericValue: existing.numericValue ?? next.numericValue,
    source: existing.source ?? next.source,
    evidencePath: existing.evidencePath ?? next.evidencePath,
    confidence: existing.confidence ?? next.confidence,
  };
}

function areDuplicateSelectedSourceFactsCompatible(
  left: SelectedSourceVariantProfileFact,
  right: SelectedSourceVariantProfileFact
): boolean {
  if (isConflictSelectedSourceFact(left) || isConflictSelectedSourceFact(right)) {
    return false;
  }

  const leftState = factState(left);
  const rightState = factState(right);
  if (leftState !== "ready" || rightState !== "ready") {
    return false;
  }

  const leftValue = normalizedFactValue(left);
  const rightValue = normalizedFactValue(right);
  if (leftValue && rightValue && leftValue !== rightValue) {
    return false;
  }

  const leftNumeric = normalizedNumericFactValue(left.numericValue);
  const rightNumeric = normalizedNumericFactValue(right.numericValue);
  if (leftNumeric && rightNumeric && leftNumeric !== rightNumeric) {
    return false;
  }

  if (left.field === "pageCount" && right.field === "pageCount") {
    return Boolean(leftValue && rightValue && leftNumeric && rightNumeric);
  }

  if (left.valueJson !== undefined && right.valueJson !== undefined) {
    return normalizeCanonicalJsonText(left.valueJson) === normalizeCanonicalJsonText(right.valueJson);
  }

  return true;
}

function buildDuplicateSelectedSourceFieldConflict(
  left: SelectedSourceVariantProfileFact,
  right: SelectedSourceVariantProfileFact
): SelectedSourceVariantProfileFact {
  return {
    field: left.field,
    normalizedValue: null,
    rawValue: "duplicate/conflicting selected-source profile facts",
    state: "unnormalized",
    originScope: left.originScope ?? right.originScope ?? "variant",
    normalizationStatus: "conflict",
    sourceAxisKey: left.sourceAxisKey ?? right.sourceAxisKey ?? null,
    valueJson: {
      conflict: "duplicate selected-source facts for the same field disagree",
      facts: [selectedSourceFactConflictSummary(left), selectedSourceFactConflictSummary(right)],
    },
    numericValue: null,
    source: left.source ?? right.source ?? null,
    evidencePath: left.evidencePath ?? right.evidencePath ?? null,
    confidence: left.confidence ?? right.confidence ?? null,
  };
}

function selectedSourceFactConflictSummary(
  fact: SelectedSourceVariantProfileFact
) {
  return {
    field: fact.field,
    normalizedValue: readNonBlankString(fact.normalizedValue),
    rawValue: readNonBlankString(fact.rawValue),
    state: fact.state ?? inferFactState(fact),
    normalizationStatus: readNonBlankString(fact.normalizationStatus),
    sourceAxisKey: readNonBlankString(fact.sourceAxisKey),
    numericValue: fact.numericValue ?? null,
    source: readNonBlankString(fact.source),
    evidencePath: readNonBlankString(fact.evidencePath),
    confidence: fact.confidence ?? null,
    valueJson: fact.valueJson ?? null,
  };
}

type ConflictInspectableFactValue = SelectedSourceVariantProfileFact["valueJson"];

const CONFLICT_TEXT_RE = /conflict/i;

function valueJsonContainsConflict(
  value: ConflictInspectableFactValue,
  depth: number
): boolean {
  if (value === null || value === undefined) return false;
  if (isTextValue(value)) return CONFLICT_TEXT_RE.test(value);
  if (!isObjectValue(value)) return false;
  if (depth > 32) {
    return normalizeCanonicalJsonText(value).toLowerCase().includes("conflict");
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (valueJsonContainsConflict(value[i], depth + 1)) return true;
    }
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return normalizeCanonicalJsonText(value).toLowerCase().includes("conflict");
  }
  const record = readUnknownRecord(value);
  if (!record) return false;
  for (const key in record) {
    if (!Object.hasOwn(record, key)) continue;
    if (CONFLICT_TEXT_RE.test(key)) return true;
    if (valueJsonContainsConflict(record[key], depth + 1)) return true;
  }
  return false;
}

function isConflictSelectedSourceFact(
  fact: SelectedSourceVariantProfileFact | null
): boolean {
  if (!fact) return false;
  return (
    readNonBlankString(fact.normalizationStatus)?.toLowerCase() === "conflict" ||
    valueJsonContainsConflict(fact.valueJson, 0)
  );
}

function unnormalizedSelectedSourceFactMessage(input: {
  fieldPolicy: SelectedSourceVariantFieldPolicy;
  sourceFact: SelectedSourceVariantProfileFact | null;
  targetFact: SelectedSourceVariantProfileFact | null;
  categorySlug?: string | null;
}): string {
  const conflictFact = [input.sourceFact, input.targetFact].find(
    isConflictSelectedSourceFact
  );
  if (conflictFact) {
    const conflictText = normalizeCanonicalJsonText(conflictFact.valueJson ?? "").toLowerCase();
    const duplicatePrefix = conflictText.includes("duplicate")
      ? "duplicate/conflicting"
      : "conflicting";
    return `${input.fieldPolicy.field} has ${duplicatePrefix} profile facts; normalization-needed before selected-source matching.`;
  }

  if (
    isStructuredApparelPickerCategory(input.categorySlug) &&
    (input.fieldPolicy.field === "size" || input.fieldPolicy.field === "color")
  ) {
    return `${input.fieldPolicy.field} lacks exact variant-scoped structured T-shirt picker evidence.`;
  }

  return `${input.fieldPolicy.field} exists but is not normalized.`;
}

function rawValuesAreEquivalent(
  sourceFact: SelectedSourceVariantProfileFact | null,
  targetFact: SelectedSourceVariantProfileFact | null
): boolean {
  const sourceRaw = readNonBlankString(sourceFact?.rawValue);
  const targetRaw = readNonBlankString(targetFact?.rawValue);

  if (!sourceRaw || !targetRaw) {
    return true;
  }

  return sourceRaw.toLowerCase() === targetRaw.toLowerCase();
}

function weakWallArtNormalizedTokenFallbackReason(input: {
  strategy: SelectedSourceVariantFallbackStrategy;
  sourceFact: SelectedSourceVariantProfileFact | null;
  targetFact: SelectedSourceVariantProfileFact | null;
  sourceValue: string | null;
  targetValue: string | null;
}): string | null {
  if (input.strategy !== "wall-art-size-nearest") return null;
  if (!parseWallArtDimension(input.sourceValue) || !parseWallArtDimension(input.targetValue)) {
    return null;
  }

  if (
    hasStructuredWallArtDimensions(input.sourceFact) &&
    hasStructuredWallArtDimensions(input.targetFact)
  ) {
    return null;
  }

  const weakSides: string[] = [];
  for (const [side, fact] of [
    ["source", input.sourceFact],
    ["target", input.targetFact],
  ] as const) {
    const status = readNonBlankString(fact?.normalizationStatus)?.toLowerCase();
    if (
      status === null ||
      status === undefined ||
      status === "exact" ||
      status === "legacy-derived"
    ) {
      continue;
    }
    weakSides.push(`${side} normalizationStatus=${status}`);
  }

  if (weakSides.length === 0) return null;

  return `wall-art nearest fallback requires structured VariantProfileValue.valueJson widthMm/heightMm or trusted normalized-token evidence (normalizationStatus=exact or legacy-derived); ${weakSides.join(" and ")} needs normalization before closest fallback can run.`;
}

function hasStructuredWallArtDimensions(
  fact: SelectedSourceVariantProfileFact | null
): boolean {
  const record = readUnknownRecord(fact?.valueJson);
  return (
    record !== null &&
    isFiniteNumberLike(record.widthMm) &&
    isFiniteNumberLike(record.heightMm)
  );
}

function isFiniteNumberLike(value: unknown): value is number | string {
  return (
    (typeof value === "number" && Number.isFinite(value)) ||
    (typeof value === "string" &&
      value.trim() !== "" &&
      Number.isFinite(Number(value)))
  );
}

function computeFallbackFactor(input: {
  strategy: SelectedSourceVariantFallbackStrategy;
  sourceValue: string | null;
  targetValue: string | null;
}): SelectedSourceDistanceFallbackFactor | null {
  if (input.strategy !== "wall-art-size-nearest") {
    return null;
  }

  const sourceDimensions = parseWallArtDimension(input.sourceValue);
  const targetDimensions = parseWallArtDimension(input.targetValue);
  if (
    !sourceDimensions ||
    !targetDimensions ||
    sourceDimensions.widthTenthsMm <= 0 ||
    sourceDimensions.heightTenthsMm <= 0 ||
    targetDimensions.widthTenthsMm <= 0 ||
    targetDimensions.heightTenthsMm <= 0 ||
    wallArtTokenOrientation(sourceDimensions) !== wallArtTokenOrientation(targetDimensions)
  ) {
    return null;
  }

  const nearest = wallArtNearestSize(
    { widthMm: sourceDimensions.widthTenthsMm, heightMm: sourceDimensions.heightTenthsMm },
    { widthMm: targetDimensions.widthTenthsMm, heightMm: targetDimensions.heightTenthsMm }
  );
  if (nearest.kind !== "nearest") {
    return null;
  }

  return {
    kind: "wall-art-size",
    unit: "log-ratio",
    value: nearest.distance,
  };
}

function wallArtTokenOrientation(dimensions: {
  widthTenthsMm: number;
  heightTenthsMm: number;
}): "square" | "landscape" | "portrait" {
  if (Math.abs(dimensions.widthTenthsMm - dimensions.heightTenthsMm) <= 5) return "square";
  return dimensions.widthTenthsMm > dimensions.heightTenthsMm ? "landscape" : "portrait";
}

function isTransposedWallArtFallback(input: {
  strategy: SelectedSourceVariantFallbackStrategy;
  sourceValue: string | null;
  targetValue: string | null;
}): boolean {
  if (input.strategy !== "wall-art-size-nearest") {
    return false;
  }
  const sourceDimensions = parseWallArtDimension(input.sourceValue);
  const targetDimensions = parseWallArtDimension(input.targetValue);
  if (!sourceDimensions || !targetDimensions) {
    return false;
  }
  return sourceDimensions.widthTenthsMm !== sourceDimensions.heightTenthsMm &&
    sourceDimensions.widthTenthsMm === targetDimensions.heightTenthsMm &&
    sourceDimensions.heightTenthsMm === targetDimensions.widthTenthsMm;
}

function parseWallArtDimension(
  normalizedValue: string | null
): { widthTenthsMm: number; heightTenthsMm: number } | null {
  const match = /^wall-art:dim:(\d+)x(\d+)$/.exec(normalizedValue ?? "");
  if (!match) {
    return null;
  }

  return {
    widthTenthsMm: Number(match[1]),
    heightTenthsMm: Number(match[2]),
  };
}
