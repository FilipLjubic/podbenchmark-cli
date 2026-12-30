import { compareUtf8Bytes } from "../../kernel/canonical-order.ts";
import { srgbHexOklabDelta } from "../../color/oklab";
import {
  canSelectedSourceColorMatch,
  inspectSelectedSourceNamedColorFact,
  inspectSelectedSourcePerceptualColorFact,
  readCapacityMl,
  readDimensions,
  wallArtNearestSize,
} from "../selected-source-measurement-policy";
import {
  createSelectedSourceTargetVariantEvaluator,
  type SelectedSourceTargetVariantEvaluator,
} from "./comparison";
import { compareSelectedSourceVariantOptionFit } from "./ranking";
import type {
  SelectedSourceNearestValue,
  SelectedSourceVariantFieldFit,
  SelectedSourceVariantMatchingPolicy,
  SelectedSourceVariantProfileFact,
  SelectedSourceVariantProfileInput,
} from "./types";

const AGREEING_STATES: ReadonlySet<string> = new Set([
  "matched",
  "equivalent",
  "defaulted",
  "ignored",
]);
const MAX_CAPACITY_LOG_RATIO = Math.log(2);

type Nearness = { kind: "excluded" } | { kind: "ranked"; distance: number | null };

type Alternative = {
  value: SelectedSourceNearestValue;
  fieldComparisons: readonly SelectedSourceVariantFieldFit[];
  distance: number | null;
};

/**
 * What a product with no compatible option has nearest to the pick: the one
 * value of one required field that its SKUs offer while matching every other
 * picked field, nearest by a real measure (colour distance within the picked
 * colour's family, bounded size or capacity drift) by at least a noticeable
 * margin over the next, or its only such value.
 * Null when no SKU differs in just that one field, when the nearest isn't
 * unique, when sources disagree, or when the policy has an unsupported field,
 * which never agrees. Callers ask only about products with no
 * compatible SKU.
 */
export function selectNearestAvailableValue(input: {
  sources: readonly SelectedSourceVariantProfileInput[];
  targets: readonly SelectedSourceVariantProfileInput[];
  policy: SelectedSourceVariantMatchingPolicy;
  evaluateTargetVariant?: SelectedSourceTargetVariantEvaluator;
}): SelectedSourceNearestValue | null {
  if (input.policy.fields.some(field => field.role === "unsupported")) return null;
  const evaluate =
    input.evaluateTargetVariant ??
    createSelectedSourceTargetVariantEvaluator({ cacheEquivalentFacts: true });
  const sources = deduplicateEquivalentProfiles(
    input.sources,
    evaluate.getCrossProductEquivalentFactsIdentity ??
      evaluate.getEquivalentFactsIdentity
  );
  const targets = deduplicateEquivalentProfiles(
    input.targets,
    evaluate.getEquivalentFactsIdentity
  );
  let agreed: SelectedSourceNearestValue | null = null;
  for (const source of sources) {
    const nearest = nearestForSource(source, targets, input.policy, evaluate);
    if (!nearest || (agreed && !sameValue(agreed, nearest))) return null;
    agreed = nearest;
  }
  return agreed;
}

function deduplicateEquivalentProfiles(
  profiles: readonly SelectedSourceVariantProfileInput[],
  getEquivalentFactsIdentity:
    | SelectedSourceTargetVariantEvaluator["getEquivalentFactsIdentity"]
    | undefined
): readonly SelectedSourceVariantProfileInput[] {
  if (!getEquivalentFactsIdentity || profiles.length <= 1) return profiles;
  const seen = new Set<number>();
  const unique: SelectedSourceVariantProfileInput[] = [];
  for (const profile of profiles) {
    const identity = getEquivalentFactsIdentity(profile.facts, profile);
    if (seen.has(identity)) continue;
    seen.add(identity);
    unique.push(profile);
  }
  return unique;
}

function nearestForSource(
  source: SelectedSourceVariantProfileInput,
  targets: readonly SelectedSourceVariantProfileInput[],
  policy: SelectedSourceVariantMatchingPolicy,
  evaluate: SelectedSourceTargetVariantEvaluator
): SelectedSourceNearestValue | null {
  const alternatives: Alternative[] = [];
  for (const target of targets) {
    const { fieldComparisons } = evaluate({
      sourceProfile: source,
      target: { ...target, variantId: target.variantProfileId },
      policy,
    });
    const differing = fieldComparisons.filter(
      comparison => !AGREEING_STATES.has(comparison.state)
    );
    const only = differing[0];
    if (
      differing.length !== 1 ||
      !only ||
      only.role !== "required" ||
      only.state !== "different"
    ) {
      continue;
    }
    const nearness = measureNearness(
      only.field,
      factFor(source.facts, only.field),
      factFor(target.facts, only.field)
    );
    if (nearness.kind === "excluded") continue;
    alternatives.push({
      value: {
        field: only.field,
        sourceValue: only.sourceValue,
        targetValue: only.targetValue,
      },
      fieldComparisons,
      distance: nearness.distance,
    });
  }
  return uniqueNearest(alternatives);
}

function uniqueNearest(
  alternatives: readonly Alternative[]
): SelectedSourceNearestValue | null {
  const best = alternatives.reduce<Alternative | null>(
    (current, alternative) =>
      !current ||
      compareSelectedSourceVariantOptionFit(
        alternative.fieldComparisons,
        current.fieldComparisons
      ) < 0
        ? alternative
        : current,
    null
  );
  if (!best) return null;
  const byValue = new Map<string, Alternative>();
  for (const alternative of alternatives) {
    if (
      compareSelectedSourceVariantOptionFit(
        alternative.fieldComparisons,
        best.fieldComparisons
      ) === 0
    ) {
      byValue.set(valueKey(alternative.value), alternative);
    }
  }
  const distinct = [...byValue.values()];
  if (distinct.length === 1) return distinct[0]?.value ?? null;
  if (distinct.some(alternative => alternative.distance === null)) return null;
  const [first, second] = distinct.sort(
    (left, right) =>
      (left.distance ?? 0) - (right.distance ?? 0) ||
      compareUtf8Bytes(valueKey(left.value), valueKey(right.value))
  );
  const gap = noticeableDistanceGap(first?.value.field);
  return first && second && (second.distance ?? 0) - (first.distance ?? 0) >= gap
    ? first.value
    : null;
}

function noticeableDistanceGap(field: string | undefined): number {
  switch (field) {
    case "color":
      return 0.02;
    case "size":
    case "capacity":
      return 0.05;
    default:
      return Infinity;
  }
}

function measureNearness(
  field: string,
  source: SelectedSourceVariantProfileFact | null,
  target: SelectedSourceVariantProfileFact | null
): Nearness {
  if (!source?.normalizedValue || !target?.normalizedValue) {
    return { kind: "excluded" };
  }
  if (field === "color") return colorNearness(source, target);
  if (field === "capacity") return capacityNearness(source, target);
  if (field === "size") return sizeNearness(source, target);
  return { kind: "ranked", distance: null };
}

function colorNearness(
  source: SelectedSourceVariantProfileFact,
  target: SelectedSourceVariantProfileFact
): Nearness {
  const sourceSwatch = inspectSelectedSourcePerceptualColorFact(source);
  const targetSwatch = inspectSelectedSourcePerceptualColorFact(target);
  const targetIsTrueColor =
    targetSwatch.eligible || inspectSelectedSourceNamedColorFact(target).eligible;
  if (
    !sourceSwatch.eligible ||
    !targetIsTrueColor ||
    !canSelectedSourceColorMatch({ source, target })
  ) {
    return { kind: "excluded" };
  }
  return {
    kind: "ranked",
    distance: targetSwatch.eligible
      ? srgbHexOklabDelta(sourceSwatch.swatch.hex, targetSwatch.swatch.hex)
      : null,
  };
}

function capacityNearness(
  source: SelectedSourceVariantProfileFact,
  target: SelectedSourceVariantProfileFact
): Nearness {
  const sourceMl = readCapacityMl(source);
  const targetMl = readCapacityMl(target);
  if (!sourceMl || !targetMl) return { kind: "excluded" };
  const distance = Math.abs(Math.log(targetMl / sourceMl));
  return distance > MAX_CAPACITY_LOG_RATIO
    ? { kind: "excluded" }
    : { kind: "ranked", distance };
}

function sizeNearness(
  source: SelectedSourceVariantProfileFact,
  target: SelectedSourceVariantProfileFact
): Nearness {
  const sourceDimensions = readDimensions(source);
  const targetDimensions = readDimensions(target);
  if (sourceDimensions && targetDimensions) {
    const nearest = wallArtNearestSize(
      shortSideFirst(sourceDimensions),
      shortSideFirst(targetDimensions)
    );
    return nearest.kind === "nearest"
      ? { kind: "ranked", distance: nearest.distance }
      : { kind: "excluded" };
  }
  return isOrdinalApparelSize(source) && isOrdinalApparelSize(target)
    ? { kind: "ranked", distance: null }
    : { kind: "excluded" };
}

function shortSideFirst(dimensions: { widthMm: number; heightMm: number }) {
  return {
    widthMm: Math.min(dimensions.widthMm, dimensions.heightMm),
    heightMm: Math.max(dimensions.widthMm, dimensions.heightMm),
  };
}

function isOrdinalApparelSize(fact: SelectedSourceVariantProfileFact): boolean {
  return /^(?:apparel|footwear):/.test(fact.normalizedValue ?? "");
}

function factFor(
  facts: readonly SelectedSourceVariantProfileFact[],
  field: string
): SelectedSourceVariantProfileFact | null {
  return facts.find(fact => fact.field === field) ?? null;
}

function valueKey(value: SelectedSourceNearestValue): string {
  return `${value.field}\u0000${value.targetValue ?? ""}`;
}

function sameValue(
  left: SelectedSourceNearestValue,
  right: SelectedSourceNearestValue
): boolean {
  return valueKey(left) === valueKey(right);
}
