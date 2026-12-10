import type { OptionFit } from "../offers/comparison-offer";
import type { QuickCompareRow } from "./contract";

/** How many items one price buys: a plain offer, a stated count, or an unknown count. */
export type PurchaseBasis =
  | { kind: "plain-offer" }
  | { kind: "stated-count"; count: number }
  | { kind: "unavailable" };

export function purchaseBasisOf(
  row: Pick<QuickCompareRow, "pricedBasis">
): PurchaseBasis {
  const quantity = row.pricedBasis?.quantity;
  if (!quantity) return { kind: "plain-offer" };
  return quantity.state === "count"
    ? { kind: "stated-count", count: quantity.count }
    : { kind: "unavailable" };
}

export function purchaseBasesShareCount(
  left: PurchaseBasis,
  right: PurchaseBasis
): boolean {
  if (left.kind === "unavailable" || right.kind === "unavailable")
    return left.kind === right.kind;
  if (left.kind === "plain-offer" && right.kind === "plain-offer") return true;
  if (left.kind === "stated-count" && right.kind === "stated-count")
    return left.count === right.count;
  return (
    (left.kind === "stated-count"
      ? left.count
      : right.kind === "stated-count"
        ? right.count
        : null) === 1
  );
}

/** A back print or embroidery price is for a decoration other than the standard print. */
export function hasPrintDecorationFallback(optionFit: OptionFit): boolean {
  return optionFit.differences.some(
    difference => difference.fallbackFactor?.kind === "print-decoration"
  );
}

/**
 * What one order costs the seller, in minor units: product + shipping + the
 * duty the supplier bills on top (0 none, null unknown). Import charges the
 * customer pays on delivery are never in it. With the duty unknown it is a
 * floor: the order costs at least this much.
 */
export function billedTotalMinor(
  total: number,
  billedDuty: number | null
): number {
  return (
    Math.round(total * 100) + Math.round(Math.max(0, billedDuty ?? 0) * 100)
  );
}

export type CheapestClaimOffer = {
  /** Delivered total (product + shipping); null when unknown. */
  total: number | null;
  /** Duty the supplier bills the seller on top of `total`: 0 none, null unknown. */
  billedDuty: number | null;
  currency: string | null;
  purchase: PurchaseBasis;
  /** False when the price is for a decoration other than the standard print. */
  pricesStandardDecoration: boolean;
  /** A listing the catalog maps closest never sets a cheapest claim. */
  isClosestMapped: boolean;
};

export type CheapestClaim = {
  canCompareTotals: boolean;
  canHighlightCheapest: boolean;
  /** Offers that may take part in a cheapest claim. */
  comparableCount: number;
  /**
   * The winners' product + shipping + billed duty; null when no winner may be
   * named, including when an unknown billed duty could beat or tie it.
   */
  lowestTotal: number | null;
  /** In input order. */
  offers: readonly {
    /** Priced for the same count of items as every other priced offer it is compared with. */
    sharesPurchaseCount: boolean;
    /** Priced, standard, exact and sharing a count: may take part in the claim. */
    comparable: boolean;
    /** The comparison may name a winner and this offer holds the lowest total. */
    isCheapest: boolean;
  }[];
};

/**
 * A price for a known bundle never competes with a price for a different or
 * unstated count; a back print or embroidery keeps its price on screen but
 * never competes with front prints. Two or more comparable offers in one
 * currency, with no conditional price among them, may name a winner.
 *
 * The winner is the lowest product + shipping + billed duty. An offer whose
 * billed duty is unknown never wins, and no one wins while such an offer's
 * known part already reaches the lowest known cost: its duty could flip it.
 */
export function resolveCheapestClaim(
  offers: readonly CheapestClaimOffer[],
  options: { hasConditionalPrice: boolean }
): CheapestClaim {
  const sharing = sharedPurchaseCounts(offers);
  const comparable = offers.map(
    (offer, index) =>
      offer.total !== null &&
      offer.purchase.kind !== "unavailable" &&
      offer.pricesStandardDecoration &&
      !offer.isClosestMapped &&
      sharing[index] === true
  );
  const comparableOffers = offers.filter((_, index) => comparable[index]);
  const currencies = new Set(
    comparableOffers.flatMap(offer =>
      offer.currency === null ? [] : [offer.currency]
    )
  );
  const canCompareTotals = currencies.size <= 1 && !options.hasConditionalPrice;
  const canHighlightCheapest = canCompareTotals && comparableOffers.length >= 2;
  const costs = offers.map((offer, index) =>
    comparable[index] && offer.total !== null
      ? {
          minor: billedTotalMinor(offer.total, offer.billedDuty),
          dutyKnown: offer.billedDuty !== null,
        }
      : null
  );
  const lowestKnownMinor = Math.min(
    ...costs.flatMap(cost => (cost?.dutyKnown ? [cost.minor] : []))
  );
  const dutyCouldFlip = costs.some(
    cost => cost !== null && !cost.dutyKnown && cost.minor <= lowestKnownMinor
  );
  const lowestMinor =
    canHighlightCheapest && Number.isFinite(lowestKnownMinor) && !dutyCouldFlip
      ? lowestKnownMinor
      : null;
  return {
    canCompareTotals,
    canHighlightCheapest,
    comparableCount: comparableOffers.length,
    lowestTotal: lowestMinor === null ? null : lowestMinor / 100,
    offers: costs.map((cost, index) => ({
      sharesPurchaseCount: sharing[index] === true,
      comparable: comparable[index] === true,
      isCheapest:
        lowestMinor !== null &&
        cost?.dutyKnown === true &&
        cost.minor === lowestMinor,
    })),
  };
}

function sharedPurchaseCounts(
  offers: readonly CheapestClaimOffer[]
): boolean[] {
  const priced = offers.filter(offer => offer.total !== null);
  const singleOffers = priced.filter(
    offer =>
      offer.purchase.kind !== "stated-count" || offer.purchase.count === 1
  );
  const singleBasis = singleOffers[0]?.purchase;
  const singleOffersShareBasis =
    singleBasis !== undefined &&
    singleOffers.every(offer =>
      purchaseBasesShareCount(singleBasis, offer.purchase)
    );
  return offers.map(offer => {
    if (offer.total === null) return true;
    return offer.purchase.kind !== "stated-count" || offer.purchase.count === 1
      ? singleOffersShareBasis
      : priced.every(other =>
          purchaseBasesShareCount(offer.purchase, other.purchase)
        );
  });
}
