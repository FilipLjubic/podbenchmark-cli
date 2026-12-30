import type { PriceAuthority } from "../pricing/authority";
import { compareNullableNumbers, compareUtf8Bytes } from "../kernel/canonical-order";
import type {
  DestinationOffer,
  OptionFit,
  OptionFitKind,
  RequestedOption,
  ResolvedComparisonOffer,
  ResolutionDecidingFactor,
} from "../offers/comparison-offer";
import type { DestinationQuoteOutcome } from "../offers/destination-quote-state";
import type {
  OfferSemanticBand,
  OfferSemanticFitness,
} from "../options/offer-semantic-fitness";
import { NO_BLANK_COLOR_OPTION_NORMALIZED_VALUE } from "../options/absent-color-choice";
import type { SelectedSourceVariantFieldFit } from "../options/selected-source-variant-matching";
import { compareSelectedSourceVariantOptionFit } from "../options/selected-source-variant-matching/ranking";
import { readCanonicalQuickCompareVariantPickerOptionKeyValues } from "./quick-compare-picker-option-keys";
import { billedTotalMinor } from "./cheapest-claim";

const OPTION_FIT_PRIORITY: Record<OptionFitKind, number> = {
  exact: 0,
  equivalent: 0,
  defaulted: 2,
  closest: 3,
  unresolved: 4,
  incompatible: 5,
};

/** UI provenance only; it never participates in offer identity or ranking. */
export type QuickCompareSelectionIntent = "none" | "implicit" | "explicit";

/** The only same-supplier winner selector. */
export function resolveComparisonOffer(input: {
  readonly requestedOption: RequestedOption;
  readonly offers: readonly DestinationOffer[];
}): ResolvedComparisonOffer {
  const pickedFields = pickedFieldsOf(input.requestedOption);
  const ranked = input.offers
    .map(offer => rankDestinationOffer(offer, pickedFields))
    .sort((left, right) => compareRankedOffers(left, right).order);
  const [selected, runnerUp] = ranked;
  return {
    requestedOption: input.requestedOption,
    selectedOffer: selected?.offer ?? null,
    orderedOffers: ranked.map(({ offer }) => offer),
    decidingFactor: !selected
      ? "none"
      : !runnerUp
        ? "only-offer"
        : compareRankedOffers(selected, runnerUp).factor,
  };
}

/** The entries behind `orderedOffers`, in that order. */
export function orderByResolvedOffers<
  T extends { readonly offer: DestinationOffer },
>(entries: readonly T[], orderedOffers: readonly DestinationOffer[]): T[] {
  const entryByOffer = new Map<DestinationOffer, T>();
  for (const entry of entries) {
    if (!entryByOffer.has(entry.offer)) entryByOffer.set(entry.offer, entry);
  }
  return orderedOffers.flatMap(offer => {
    const entry = entryByOffer.get(offer);
    return entry ? [entry] : [];
  });
}

type RankedDestinationOffer = {
  readonly offer: DestinationOffer;
  readonly gaps: readonly SelectedSourceVariantFieldFit[];
  readonly fitPriority: number;
  readonly listingRank: 0 | 1 | 2;
};

function rankDestinationOffer(
  offer: DestinationOffer,
  pickedFields: ReadonlySet<string>
): RankedDestinationOffer {
  const gaps = pickedOptionGaps(offer, pickedFields);
  return {
    offer,
    gaps,
    fitPriority: optionFitPriority(offer, gaps),
    listingRank: selectedOptionListingRank(offer, pickedFields),
  };
}

const NO_PICKED_FIELDS: ReadonlySet<string> = new Set();
let lastPicked = { optionKey: "", fields: NO_PICKED_FIELDS };

function pickedFieldsOf(requestedOption: RequestedOption): ReadonlySet<string> {
  if (requestedOption.kind !== "selected") return NO_PICKED_FIELDS;
  const { optionKey } = requestedOption;
  if (lastPicked.optionKey !== optionKey) {
    const values =
      readCanonicalQuickCompareVariantPickerOptionKeyValues(optionKey);
    lastPicked = {
      optionKey,
      fields: new Set(values?.map(value => value.field)),
    };
  }
  return lastPicked.fields;
}

function compareRankedOffers(
  leftRanked: RankedDestinationOffer,
  rightRanked: RankedDestinationOffer
): { order: number; factor: ResolutionDecidingFactor } {
  const { offer: left } = leftRanked;
  const { offer: right } = rightRanked;
  const fit = leftRanked.fitPriority - rightRanked.fitPriority;
  if (fit !== 0) return { order: fit, factor: "option-fit" };

  const selected = rightRanked.listingRank - leftRanked.listingRank;
  if (selected !== 0) return { order: selected, factor: "selected-variant" };

  const alignment =
    leftRanked.gaps.length === 0 && rightRanked.gaps.length === 0
      ? 0
      : compareSelectedSourceVariantOptionFit(leftRanked.gaps, rightRanked.gaps);
  if (alignment !== 0) return { order: alignment, factor: "option-fit-factor" };

  const leftQuoted = hasCurrentComparableQuote(left);
  const rightQuoted = hasCurrentComparableQuote(right);
  if (leftQuoted !== rightQuoted) {
    return { order: leftQuoted ? -1 : 1, factor: "current-comparable-quote" };
  }
  if (leftQuoted && rightQuoted) {
    const cost =
      billedTotalMinor(left.price.deliveredTotal, left.price.duty) -
        billedTotalMinor(right.price.deliveredTotal, right.price.duty) ||
      Number(left.price.duty == null) - Number(right.price.duty == null);
    if (cost !== 0) return { order: cost, factor: "comparison-price" };
  }

  const delivery = compareNullableNumbers(
    left.delivery.daysMax,
    right.delivery.daysMax
  );
  if (delivery !== 0) return { order: delivery, factor: "delivery-estimate" };

  return {
    order: compareUtf8Bytes(left.offerId, right.offerId),
    factor: "offer-id",
  };
}

const NO_GAP_FIELD_STATES = new Set(["matched", "equivalent", "ignored"]);

function pickedOptionGaps(
  { optionFit }: DestinationOffer,
  pickedFields: ReadonlySet<string>
): readonly SelectedSourceVariantFieldFit[] {
  return (optionFit.optionComparisons ?? optionFit.differences).filter(
    comparison =>
      !NO_GAP_FIELD_STATES.has(comparison.state) &&
      !colorDefaultMeetsThePick(comparison, pickedFields)
  );
}

function colorDefaultMeetsThePick(
  { field, state, sourceValue, targetValue }: SelectedSourceVariantFieldFit,
  pickedFields: ReadonlySet<string>
): boolean {
  if (field !== "color" || state !== "defaulted") return false;
  return (
    !pickedFields.has("color") ||
    (sourceValue === "white" &&
      targetValue === NO_BLANK_COLOR_OPTION_NORMALIZED_VALUE)
  );
}

function optionFitPriority(
  { optionFit }: DestinationOffer,
  gaps: readonly SelectedSourceVariantFieldFit[]
): number {
  const meetsThePick =
    optionFit.kind === "defaulted" &&
    optionFit.optionComparisons !== undefined &&
    !gaps.some(({ state }) => state === "defaulted");
  return OPTION_FIT_PRIORITY[meetsThePick ? "equivalent" : optionFit.kind];
}

const HARD_FIELD_ROLES = new Set(["required", "conditional", "defaultable"]);
const CONFIRMED_PICKED_FIELD_STATES = new Set([
  "matched",
  "equivalent",
  "defaulted",
  "ignored",
]);

const UNKNOWN_PICKED_FIELD_STATES = new Set(["missing", "unnormalized"]);

function selectedOptionListingRank(
  offer: DestinationOffer,
  pickedFields: ReadonlySet<string>
): 0 | 1 | 2 {
  if (offer.variantId === null) return 0;
  const comparisons =
    offer.optionFit.optionComparisons ?? offer.optionFit.differences;
  let rank: 0 | 1 | 2 = 2;
  for (const comparison of comparisons) {
    if (!pickedFields.has(comparison.field)) {
      if (
        comparison.state === "different" &&
        HARD_FIELD_ROLES.has(comparison.role)
      )
        return 0;
    } else if (UNKNOWN_PICKED_FIELD_STATES.has(comparison.state)) {
      rank = 1;
    } else if (!CONFIRMED_PICKED_FIELD_STATES.has(comparison.state)) {
      return 0;
    }
  }
  return rank;
}

/** Only current quoted totals may make cheapest/lowest/from claims. */
export function hasCurrentComparableQuote(
  offer: DestinationOffer
): offer is DestinationOffer & {
  readonly price: DestinationOffer["price"] & {
    readonly deliveredTotal: number;
  };
} {
  return offer.price.deliveredTotal !== null && offer.quote.state === "quoted";
}

export function canSetCurrentComparisonPriceClaim(
  requestedOption: RequestedOption,
  offer: DestinationOffer
): boolean {
  if (!hasCurrentComparableQuote(offer)) return false;
  return (
    requestedOption.kind === "summary" ||
    isComparableOptionFit(offer.optionFit.kind)
  );
}

/** Whether the offer holds the picked option or its closest stand-in. */
export function isComparableOptionFit(kind: OptionFitKind): boolean {
  return kind !== "unresolved" && kind !== "incompatible";
}

type QuickCompareDecisionOptionFit =
  | "summary"
  | "exact"
  | "equivalent"
  | "defaulted"
  | "fallback"
  | "unavailable";

type QuickCompareOfferDecisionRejectionCode =
  | "semantic-reject"
  | "quote-not-quoted"
  | "incomplete-active-tier-quote"
  | "selected-option-unavailable"
  | "substituted-option-suppressed";

export type QuickCompareOfferDecision = {
  id: string;
  stableKey: string;
  fallbackStableKey: string;
  eligible: boolean;
  rejectionCodes: QuickCompareOfferDecisionRejectionCode[];
  semanticBand: OfferSemanticBand;
  semanticEvidence: OfferSemanticFitness["evidence"];
  semanticReasons: OfferSemanticFitness["reasons"];
  optionFit: QuickCompareDecisionOptionFit;
  selectionIntent: QuickCompareSelectionIntent;
  quoteState: DestinationQuoteOutcome["state"];
  quoteReasonCode: DestinationQuoteOutcome["reasonCode"];
  quoteSource: DestinationQuoteOutcome["source"];
  quoteProvenance?: DestinationQuoteOutcome["provenance"];
  quoteObservedAt?: string | null;
  hasCompleteActiveTierQuote: boolean;
  priceAuthority: PriceAuthority | null;
  totalPrice: number | null;
  deliveryDaysMax: number | null;
  shippingType: string | null;
  shippingPriceSource: string | null;
  providerScore: number | null;
};

type QuickCompareOfferResolutionDecision = QuickCompareOfferDecision & {
  order: number;
  alignment: OptionFit;
  deliveredTotal: number | null;
};

export type QuickCompareOfferResolutionResult = {
  selectedId: string | null;
  mode: "alignment-first" | "none";
  confidence: "high" | "medium" | "low" | "none";
  reasonCodes: string[];
  decisions: QuickCompareOfferResolutionDecision[];
};

