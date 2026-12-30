import type { RepresentativeOptionTypicalValuePreference } from "../options/representative-option-policy";
import { resolveOrdinalSizeSortKey } from "../sizing/size-sort-policy";

type ChoiceTuple = readonly {
  readonly field: string;
  readonly normalizedValue: string;
}[];

type CompiledTypicalPreference =
  | {
      readonly kind: "preferred-values";
      readonly field: string;
      readonly rankByValue: ReadonlyMap<string, number>;
      readonly fallbackRank: number;
    }
  | {
      readonly kind: "closest-typical-size";
      readonly field: string;
      readonly typicalRanksByScale: ReadonlyMap<string, readonly number[]>;
    }
  | {
      readonly kind: "closest-typical-area";
      readonly field: string;
      readonly typical: { readonly area: number; readonly aspect: number } | null;
    };

function compileTypicalChoicePreferences(
  preferences:
    | readonly RepresentativeOptionTypicalValuePreference[]
    | undefined
): readonly CompiledTypicalPreference[] {
  if (!preferences || preferences.length === 0) return [];
  return preferences.map((preference): CompiledTypicalPreference => {
    if (preference.kind === "preferred-values") {
      const rankByValue = new Map<string, number>();
      for (let i = 0; i < preference.normalizedValues.length; i += 1) {
        const val = preference.normalizedValues[i];
        if (val !== undefined && !rankByValue.has(val)) {
          rankByValue.set(val, i);
        }
      }
      return {
        kind: "preferred-values",
        field: preference.field,
        rankByValue,
        fallbackRank: preference.normalizedValues.length,
      };
    }
    if (preference.kind === "closest-typical-size") {
      const typicalRanksByScale = new Map<string, number[]>();
      for (const typicalSize of preference.typicalSizes) {
        const parsed = resolveOrdinalSizeSortKey(typicalSize);
        if (!parsed) continue;
        const ranks = typicalRanksByScale.get(parsed.scale);
        if (ranks) ranks.push(parsed.sortRank);
        else typicalRanksByScale.set(parsed.scale, [parsed.sortRank]);
      }
      return {
        kind: "closest-typical-size",
        field: preference.field,
        typicalRanksByScale,
      };
    }
    return {
      kind: "closest-typical-area",
      field: preference.field,
      typical: readDimensions(preference.typicalSize),
    };
  });
}

function appendCompiledPreferenceRank(
  out: number[],
  preference: CompiledTypicalPreference,
  value: string | null
): void {
  if (preference.kind === "preferred-values") {
    out.push(
      value !== null
        ? (preference.rankByValue.get(value) ?? preference.fallbackRank)
        : preference.fallbackRank
    );
    return;
  }
  if (preference.kind === "closest-typical-size") {
    const size = value ? resolveOrdinalSizeSortKey(value) : null;
    if (!size) {
      out.push(Number.POSITIVE_INFINITY, 0, 0);
      return;
    }
    const scaleRanks = preference.typicalRanksByScale.get(size.scale);
    let minDist = 0;
    if (scaleRanks && scaleRanks.length > 0) {
      minDist = Number.POSITIVE_INFINITY;
      for (let k = 0; k < scaleRanks.length; k += 1) {
        const dist = Math.abs(size.sortRank - (scaleRanks[k] ?? 0));
        if (dist < minDist) minDist = dist;
      }
    }
    out.push(size.scaleRank, minDist, -size.sortRank);
    return;
  }
  const size = value ? readDimensions(value) : null;
  const typical = preference.typical;
  if (size === null || typical === null) {
    out.push(Number.POSITIVE_INFINITY, 0);
  } else {
    out.push(
      ratioDistance(size.area, typical.area) *
        ratioDistance(size.aspect, typical.aspect),
      -size.area
    );
  }
}

function ratioDistance(value: number, typical: number): number {
  return value >= typical ? value / typical : typical / value;
}

function readDimensions(
  normalizedValue: string
): { area: number; aspect: number } | null {
  const dimensions = /(?:^|:)dim:(\d+)x(\d+)$/.exec(normalizedValue);
  const width = dimensions ? Number(dimensions[1]) : 0;
  const height = dimensions ? Number(dimensions[2]) : 0;
  if (width <= 0 || height <= 0) return null;
  return {
    area: width * height,
    aspect: Math.max(width, height) / Math.min(width, height),
  };
}

function compareTypicalChoiceRanks(
  left: readonly number[],
  right: readonly number[]
): number {
  const sharedLength = Math.min(left.length, right.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    if (leftValue === undefined || rightValue === undefined) continue;
    const difference = compareRankValues(leftValue, rightValue);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

function compareRankValues(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function readFirstTupleValue(
  tuple: ChoiceTuple,
  field: string
): string | undefined {
  for (const entry of tuple) {
    if (entry?.field === field) return entry.normalizedValue;
  }
  return undefined;
}

function readTypicalChoiceOrdinals(
  preference: CompiledTypicalPreference,
  tuples: readonly ChoiceTuple[]
): Uint32Array {
  const choiceByValue = new Map<string | undefined, number>();
  const ranks: number[][] = [];
  const ordinals = new Uint32Array(tuples.length);
  for (const [position, tuple] of tuples.entries()) {
    const value = readFirstTupleValue(tuple, preference.field);
    let choice = choiceByValue.get(value);
    if (choice === undefined) {
      choice = ranks.length;
      choiceByValue.set(value, choice);
      const rank: number[] = [];
      appendCompiledPreferenceRank(rank, preference, value?.toLowerCase() ?? null);
      ranks.push(rank);
    }
    ordinals[position] = choice;
  }
  const ordinalByChoice = new Uint32Array(ranks.length);
  let ordinal = 0;
  let previous: readonly number[] | null = null;
  const ordered = ranks
    .map((rank, choice) => ({ rank, choice }))
    .sort((left, right) =>
      compareTypicalChoiceRanks(left.rank, right.rank)
    );
  for (const { rank, choice } of ordered) {
    if (
      previous !== null &&
      compareTypicalChoiceRanks(previous, rank) !== 0
    ) {
      ordinal += 1;
    }
    ordinalByChoice[choice] = ordinal;
    previous = rank;
  }
  return ordinals.map(choice => ordinalByChoice[choice] ?? 0);
}

function compareTypicalChoiceOrdinals(
  ordinalsByPreference: readonly Uint32Array[],
  left: number,
  right: number
): number {
  for (const ordinals of ordinalsByPreference) {
    const difference = (ordinals[left] ?? 0) - (ordinals[right] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Orders options, by their position in `tuples`, by how typical their values
 * are under the policy's preferences. This orders a first display choice; it
 * is not evidence that two sizes fit alike.
 */
export function createTypicalChoiceComparer(
  preferences:
    | readonly RepresentativeOptionTypicalValuePreference[]
    | undefined,
  tuples: readonly ChoiceTuple[]
): (left: number, right: number) => number {
  const ordinals = compileTypicalChoicePreferences(preferences).map(
    preference => readTypicalChoiceOrdinals(preference, tuples)
  );
  return (left, right) => compareTypicalChoiceOrdinals(ordinals, left, right);
}

let stableKeyCollator: Intl.Collator | undefined;

/**
 * The final tie-break. An explicit locale keeps a browser's re-derivation in
 * the server's order; code-unit order settles collator ties.
 */
export function compareRepresentativeStableKeys(
  left: string,
  right: string
): number {
  stableKeyCollator ??= new Intl.Collator("en");
  return (
    stableKeyCollator.compare(left, right) ||
    (left < right ? -1 : left > right ? 1 : 0)
  );
}
