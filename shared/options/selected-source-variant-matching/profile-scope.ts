import { compareUtf8Bytes } from "../../kernel/canonical-order.ts";
import { canSelectedSourceColorMatch } from "../selected-source-measurement-policy";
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
}): string[] {
  const selectedProfileIds = new Set<string>();
  const targetGroups = groupProfilesByProduct(input.targets);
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
  const sources = groupEquivalentProfiles(
    input.sources,
    evaluateTargetVariant.getEquivalentFactsIdentity
  ).map(group => group.representative);
  const targetGroupsByProduct = [...targetGroups.values()].map(targets =>
    groupEquivalentProfiles(targets, evaluateTargetVariant.getEquivalentFactsIdentity).map(
      group => ({
        ...group,
        target: { ...group.representative, variantId: group.representative.variantProfileId },
        color: group.representative.facts.find(fact => fact.field === "color") ?? null,
      })
    )
  );

  for (const source of sources) {
    const sourceColor = source.facts.find(fact => fact.field === "color") ?? null;
    for (const targetGroups of targetGroupsByProduct) {
      let bestCandidate: ProfileScopeCandidate | null = null;
      const bestProfileIds: string[] = [];

      for (const targetGroup of targetGroups) {
        if (canColorMatch && !canColorMatch(sourceColor, targetGroup.color)) {
          continue;
        }
        const evaluation = evaluateTargetVariant({
          sourceProfile: source,
          target: targetGroup.target,
          policy: input.policy,
        });
        if (
          !acceptedClassifications.has(evaluation.classification) ||
          failsRequiredSelectedSourceField(evaluation.fieldComparisons)
        ) {
          continue;
        }
        const candidate: ProfileScopeCandidate = {
          qualityRank:
            PROFILE_SCOPE_CLASSIFICATION_PRIORITY[evaluation.classification],
          fieldComparisons: evaluation.fieldComparisons,
        };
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
        selectedProfileIds.add(profileId);
      }
    }
  }

  return [...selectedProfileIds].sort(compareUtf8Bytes);
}

type ColorFact = SelectedSourceVariantProfileInput["facts"][number];
type ColorMatcher = (source: ColorFact | null, target: ColorFact | null) => boolean;

const colorMatchers = new WeakMap<SelectedSourceTargetVariantEvaluator, ColorMatcher>();

function colorMatcherFor(
  evaluator: SelectedSourceTargetVariantEvaluator
): ColorMatcher {
  const existing = colorMatchers.get(evaluator);
  if (existing) return existing;
  const bySource = new WeakMap<ColorFact, Map<ColorFact | null, boolean>>();
  const matcher: ColorMatcher = (source, target) => {
    if (!source) return canSelectedSourceColorMatch({ source, target });
    let byTarget = bySource.get(source);
    if (!byTarget) {
      byTarget = new Map();
      bySource.set(source, byTarget);
    }
    let matches = byTarget.get(target);
    if (matches === undefined) {
      matches = canSelectedSourceColorMatch({ source, target });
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
