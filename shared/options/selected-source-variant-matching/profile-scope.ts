import { compareUtf8Bytes } from "../../kernel/canonical-order.ts";
import { createSelectedSourceColorMatcher } from "../selected-source-measurement-policy";
import {
  createSelectedSourceTargetVariantEvaluator,
  type SelectedSourceTargetVariantEvaluator,
} from "./comparison";
import {
  compareSelectedSourceVariantOptionFit,
  failsRequiredSelectedSourceField,
} from "./ranking";
import type {
  SelectedSourceVariantFieldComparison,
  SelectedSourceVariantMatchClassification,
  SelectedSourceVariantMatchingPolicy,
  SelectedSourceVariantProfileFact,
  SelectedSourceVariantProfileInput,
} from "./types";

const PROFILE_SCOPE_CLASSIFICATIONS: ReadonlySet<SelectedSourceVariantMatchClassification> = new Set([
  "exact",
  "equivalent",
  "defaulted",
  "fallback",
  "normalization-needed",
  "not-comparable",
]);

const PROFILE_SCOPE_CLASSIFICATION_PRIORITY: Record<
  SelectedSourceVariantMatchClassification,
  number
> = {
  exact: 0,
  equivalent: 1,
  defaulted: 2,
  fallback: 3,
  "normalization-needed": 4,
  "not-comparable": 5,
};

type ProfileScopeCandidate = {
  qualityRank: number;
  fieldComparisons: readonly SelectedSourceVariantFieldComparison[];
};

type EquivalentProfileGroup = {
  representative: SelectedSourceVariantProfileInput;
  profileIds: string[];
};

type PreparedTargetGroup = EquivalentProfileGroup & {
  color: SelectedSourceVariantProfileInput["facts"][number] | null;
};

export type PreparedSelectedSourceTargetGroups = {
  readonly groupsByProduct: readonly (readonly PreparedTargetGroup[])[];
};

export function prepareSelectedSourceTargetGroups(input: {
  targets: readonly SelectedSourceVariantProfileInput[];
  evaluateTargetVariant: SelectedSourceTargetVariantEvaluator;
  alreadyCollapsedSingleProduct?: boolean;
}): PreparedSelectedSourceTargetGroups {
  if (input.alreadyCollapsedSingleProduct) {
    if (input.targets.length === 0) return { groupsByProduct: [] };
    const groups = new Array<PreparedTargetGroup>(input.targets.length);
    for (let index = 0; index < input.targets.length; index += 1) {
      const representative = input.targets[index];
      if (!representative) continue;
      let color: SelectedSourceVariantProfileFact | null = null;
      for (const fact of representative.facts) {
        if (fact.field === "color") {
          color = fact;
          break;
        }
      }
      groups[index] = {
        representative,
        profileIds: [representative.variantProfileId],
        color,
      };
    }
    return { groupsByProduct: [groups] };
  }
  const targetGroups = groupProfilesByProduct(input.targets);
  const targetIdentity = input.evaluateTargetVariant.getFactsOnlyIdentityId
    ? (facts: SelectedSourceVariantProfileInput["facts"]) =>
        input.evaluateTargetVariant.getFactsOnlyIdentityId?.(facts) ?? 0
    : input.evaluateTargetVariant.getEquivalentFactsIdentity;
  const groupsByProduct = [...targetGroups.values()].map(targets =>
    groupEquivalentProfiles(targets, targetIdentity).map(group => ({
      ...group,
      color: group.representative.facts.find(fact => fact.field === "color") ?? null,
    }))
  );
  return { groupsByProduct };
}

/**
 * Selects every profile tied for the best option fit per target product.
 * Pricing is deliberately absent at this stage: callers hydrate priced
 * variants only for these profiles and apply destination price afterwards.
 * A product whose best fit fails a required field keeps no profile: selection
 * never picks such a SKU, so its prices are never needed.
 */
export function selectBestSelectedSourceTargetProfileIds(input: {
  sources: readonly SelectedSourceVariantProfileInput[];
  targets: readonly SelectedSourceVariantProfileInput[];
  policy: SelectedSourceVariantMatchingPolicy;
  acceptedClassifications?: readonly SelectedSourceVariantMatchClassification[];
  evaluateTargetVariant?: SelectedSourceTargetVariantEvaluator;
  preparedTargets?: PreparedSelectedSourceTargetGroups;
}): string[] {
  const selectedProfileIds = new Set<string>();
  const acceptedClassifications = input.acceptedClassifications
    ? new Set(input.acceptedClassifications)
    : PROFILE_SCOPE_CLASSIFICATIONS;
  const evaluateTargetVariant =
    input.evaluateTargetVariant ?? createSelectedSourceTargetVariantEvaluator();
  const colorMatchesFamily = input.policy.fields.some(
    field => field.field === "color" && field.fallback === "color-family-nearest"
  );
  const canColorMatch = colorMatchesFamily
    ? colorMatcherFor(evaluateTargetVariant)
    : null;
  const sourceIdentity =
    evaluateTargetVariant.getCrossProductEquivalentFactsIdentity ??
    evaluateTargetVariant.getEquivalentFactsIdentity;
  const sources =
    input.sources.length <= 1
      ? input.sources
      : groupEquivalentProfiles(input.sources, sourceIdentity).map(
          group => group.representative
        );
  const targetGroupsByProduct = (
    input.preparedTargets ??
    prepareSelectedSourceTargetGroups({
      targets: input.targets,
      evaluateTargetVariant,
    })
  ).groupsByProduct;
  const evaluateForProfileScope = evaluateTargetVariant.evaluateForProfileScope;
  const prepareSourceForProfileScope =
    evaluateTargetVariant.prepareSourceForProfileScope;

  for (const source of sources) {
    const sourceColor = colorMatchesFamily
      ? (source.facts.find(fact => fact.field === "color") ?? null)
      : null;
    const preResolvedSourceFacts = prepareSourceForProfileScope
      ? prepareSourceForProfileScope(source, input.policy)
      : undefined;
    for (const targetGroups of targetGroupsByProduct) {
      selectBestProductProfileIdsForSource({
        source,
        sourceColor,
        targetGroups,
        canColorMatch,
        policy: input.policy,
        acceptedClassifications,
        evaluateTargetVariant,
        evaluateForProfileScope,
        preResolvedSourceFacts,
        selectedProfileIds,
      });
    }
  }

  return [...selectedProfileIds].sort(compareUtf8Bytes);
}

function selectBestProductProfileIdsForSource(input: {
  source: SelectedSourceVariantProfileInput;
  sourceColor: ColorFact | null;
  targetGroups: readonly PreparedTargetGroup[];
  canColorMatch: ColorMatcher | null;
  policy: SelectedSourceVariantMatchingPolicy;
  acceptedClassifications: ReadonlySet<SelectedSourceVariantMatchClassification>;
  evaluateTargetVariant: SelectedSourceTargetVariantEvaluator;
  evaluateForProfileScope: SelectedSourceTargetVariantEvaluator["evaluateForProfileScope"];
  preResolvedSourceFacts?: readonly (SelectedSourceVariantProfileFact | null)[];
  selectedProfileIds: Set<string>;
}): void {
  let bestCandidate: ProfileScopeCandidate | null = null;
  const bestProfileIds: string[] = [];

  for (const targetGroup of input.targetGroups) {
    if (input.canColorMatch && !input.canColorMatch(input.sourceColor, targetGroup.color)) {
      continue;
    }
    const candidate = evaluateProfileScopeCandidate({
      source: input.source,
      target: targetGroup.representative,
      policy: input.policy,
      acceptedClassifications: input.acceptedClassifications,
      evaluateTargetVariant: input.evaluateTargetVariant,
      evaluateForProfileScope: input.evaluateForProfileScope,
      preResolvedSourceFacts: input.preResolvedSourceFacts,
      maxQualityRank: bestCandidate?.qualityRank,
    });
    if (!candidate) continue;
    const comparison = bestCandidate
      ? compareProfileCandidateQuality(candidate, bestCandidate)
      : -1;

    if (comparison < 0) {
      bestCandidate = candidate;
      bestProfileIds.length = 0;
      bestProfileIds.push(...targetGroup.profileIds);
    } else if (comparison === 0) {
      bestProfileIds.push(...targetGroup.profileIds);
    }
  }

  for (const profileId of bestProfileIds) {
    input.selectedProfileIds.add(profileId);
  }
}

function evaluateProfileScopeCandidate(input: {
  source: SelectedSourceVariantProfileInput;
  target: SelectedSourceVariantProfileInput;
  policy: SelectedSourceVariantMatchingPolicy;
  acceptedClassifications: ReadonlySet<SelectedSourceVariantMatchClassification>;
  evaluateTargetVariant: SelectedSourceTargetVariantEvaluator;
  evaluateForProfileScope: SelectedSourceTargetVariantEvaluator["evaluateForProfileScope"];
  preResolvedSourceFacts?: readonly (SelectedSourceVariantProfileFact | null)[];
  maxQualityRank?: number;
}): ProfileScopeCandidate | null {
  if (input.evaluateForProfileScope) {
    const scopeResult = input.evaluateForProfileScope({
      sourceProfile: input.source,
      target: input.target,
      policy: input.policy,
      acceptedClassifications: input.acceptedClassifications,
      preResolvedSourceFacts: input.preResolvedSourceFacts,
      maxQualityRank: input.maxQualityRank,
    });
    if (!scopeResult) return null;
    return {
      qualityRank:
        PROFILE_SCOPE_CLASSIFICATION_PRIORITY[scopeResult.classification],
      fieldComparisons: scopeResult.fieldComparisons,
    };
  }
  const evaluation = input.evaluateTargetVariant({
    sourceProfile: input.source,
    target: { ...input.target, variantId: input.target.variantProfileId },
    policy: input.policy,
  });
  if (
    !input.acceptedClassifications.has(evaluation.classification) ||
    failsRequiredSelectedSourceField(evaluation.fieldComparisons)
  ) {
    return null;
  }
  return {
    qualityRank:
      PROFILE_SCOPE_CLASSIFICATION_PRIORITY[evaluation.classification],
    fieldComparisons: evaluation.fieldComparisons,
  };
}

type ColorFact = SelectedSourceVariantProfileInput["facts"][number];
type ColorMatcher = (source: ColorFact | null, target: ColorFact | null) => boolean;

const colorMatchers = new WeakMap<SelectedSourceTargetVariantEvaluator, ColorMatcher>();

function colorMatcherFor(
  evaluator: SelectedSourceTargetVariantEvaluator
): ColorMatcher {
  const existing = colorMatchers.get(evaluator);
  if (existing) return existing;
  const matchColor = createSelectedSourceColorMatcher();
  const bySource = new WeakMap<ColorFact, Map<ColorFact | null, boolean>>();
  const byNullSource = new Map<ColorFact | null, boolean>();
  const matcher: ColorMatcher = (source, target) => {
    if (!source) {
      let matches = byNullSource.get(target);
      if (matches === undefined) {
        matches = matchColor(source, target);
        byNullSource.set(target, matches);
      }
      return matches;
    }
    let byTarget = bySource.get(source);
    if (!byTarget) {
      byTarget = new Map();
      bySource.set(source, byTarget);
    }
    let matches = byTarget.get(target);
    if (matches === undefined) {
      matches = matchColor(source, target);
      byTarget.set(target, matches);
    }
    return matches;
  };
  colorMatchers.set(evaluator, matcher);
  return matcher;
}

function groupEquivalentProfiles(
  profiles: readonly SelectedSourceVariantProfileInput[],
  getEquivalentFactsIdentity:
    | SelectedSourceTargetVariantEvaluator["getEquivalentFactsIdentity"]
    | undefined
): EquivalentProfileGroup[] {
  if (!getEquivalentFactsIdentity) {
    return profiles.map(profile => ({
      representative: profile,
      profileIds: [profile.variantProfileId],
    }));
  }

  const groups = new Map<number, EquivalentProfileGroup>();
  for (const profile of profiles) {
    const identity = getEquivalentFactsIdentity(profile.facts, profile);
    const group = groups.get(identity);
    if (group) {
      group.profileIds.push(profile.variantProfileId);
      continue;
    }
    groups.set(identity, {
      representative: profile,
      profileIds: [profile.variantProfileId],
    });
  }
  return [...groups.values()];
}

function groupProfilesByProduct(
  profiles: readonly SelectedSourceVariantProfileInput[]
): Map<string, SelectedSourceVariantProfileInput[]> {
  const groups = new Map<string, SelectedSourceVariantProfileInput[]>();
  for (const profile of profiles) {
    const key = `${profile.supplierId}\u0000${profile.productId}`;
    const group = groups.get(key) ?? [];
    group.push(profile);
    groups.set(key, group);
  }
  return groups;
}

function compareProfileCandidateQuality(
  left: ProfileScopeCandidate,
  right: ProfileScopeCandidate
): number {
  return (
    left.qualityRank - right.qualityRank ||
    compareSelectedSourceVariantOptionFit(
      left.fieldComparisons,
      right.fieldComparisons
    )
  );
}
