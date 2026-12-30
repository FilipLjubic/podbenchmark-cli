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

/**
 * What a cheapest claim holds equal between two offers. A bound product sold
 * one at a time is priced for its pages, so books with different or unknown
 * page counts never name a winner; anything else shares its item count.
 */
export function claimPurchaseBasisOf(
  row: Pick<QuickCompareRow, "pricedBasis">
): PurchaseBasis {
  const purchase = purchaseBasisOf(row);
  const pages = row.pricedBasis?.pageCount;
  if (!pages || itemCount(purchase) !== 1) return purchase;
  return pages.state === "count"
    ? { kind: "stated-count", count: pages.count }
    : { kind: "unavailable" };
}

function itemCount(purchase: PurchaseBasis): number | null {
  if (purchase.kind === "plain-offer") return 1;
  return purchase.kind === "stated-count" ? purchase.count : null;
}

export function purchaseBasesShareCount(
  left: PurchaseBasis,
  right: PurchaseBasis
): boolean {
  return itemCount(left) === itemCount(right);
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
  /** Null across a cohort already restricted to one currency. */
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
 * A price for a known bundle never competes with a price for a different
 * count, and an offer whose count is unknown leaves the claim without blocking
 * the rest; a back print or embroidery keeps its price on screen but never
 * competes with front prints. Two or more comparable offers in one
 * currency, with no conditional price among them, may name a winner.
 *
 * The winner is the lowest product + shipping + billed duty. An offer whose
 * billed duty is unknown never wins, and no one wins while such an offer's
 * known part already reaches the lowest known cost: its duty could flip it.
 *
 * `withholdBesideCheaperUnknownCount` is for a table that lists every price: a
 * badge below a cheaper or level price whose count is unknown contradicts the
 * page. Pages that say which offer they left out keep their winner.
 */
export function resolveCheapestClaim(
  offers: readonly CheapestClaimOffer[],
  options: {
    hasConditionalPrice: boolean;
    withholdBesideCheaperUnknownCount?: boolean;
  }
): CheapestClaim {
  const sharing = sharedPurchaseCounts(offers);
  const costs = offers.map((offer, index) =>
    offer.total !== null &&
    offer.purchase.kind !== "unavailable" &&
    offer.pricesStandardDecoration &&
    !offer.isClosestMapped &&
    sharing[index] === true
      ? {
          currency: offer.currency,
          minor: billedTotalMinor(offer.total, offer.billedDuty),
          dutyKnown: offer.billedDuty !== null,
        }
      : null
  );
  const comparable = costs.filter(cost => cost !== null);
  const currencies = new Set(comparable.map(cost => cost.currency));
  const canCompareTotals = currencies.size <= 1 && !options.hasConditionalPrice;
  const lowestMinor = Math.min(...comparable.map(cost => cost.minor));
  const canHighlightCheapest =
    canCompareTotals &&
    comparable.length >= 2 &&
    Number.isFinite(lowestMinor) &&
    !comparable.some(cost => cost.minor === lowestMinor && !cost.dutyKnown) &&
    !(
      options.withholdBesideCheaperUnknownCount === true &&
      offers.some(
        offer =>
          offer.total !== null &&
          offer.purchase.kind === "unavailable" &&
          offer.pricesStandardDecoration &&
          !offer.isClosestMapped &&
          billedTotalMinor(offer.total, offer.billedDuty) <= lowestMinor
      )
    );
  return {
    canCompareTotals,
    canHighlightCheapest,
    comparableCount: comparable.length,
    lowestTotal: canHighlightCheapest ? lowestMinor / 100 : null,
    offers: costs.map((cost, index) => ({
      sharesPurchaseCount: sharing[index] === true,
      comparable: cost !== null,
      isCheapest: canHighlightCheapest && cost?.minor === lowestMinor,
    })),
  };
}

function sharedPurchaseCounts(
  offers: readonly CheapestClaimOffer[]
): boolean[] {
  const counts = new Set<number>();
  for (const offer of offers) {
    const count = itemCount(offer.purchase);
    if (
      offer.total !== null &&
      count !== null &&
      offer.pricesStandardDecoration &&
      !offer.isClosestMapped
    ) {
      counts.add(count);
    }
  }
  return offers.map(offer => {
    if (offer.total === null) return true;
    const count = itemCount(offer.purchase);
    return count === 1 || (count !== null && counts.size === 1);
  });
}
