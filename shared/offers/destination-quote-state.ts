import type { PriceAuthority } from "../pricing/authority";

export const DESTINATION_QUOTE_STATES = [
  "quoted",
  "confirmed-unavailable",
  "incomplete",
  "unsupported",
  "error",
  "unknown",
  "stale",
] as const;

export type DestinationQuoteState =
  (typeof DESTINATION_QUOTE_STATES)[number];

export const DESTINATION_QUOTE_ATTEMPT_OUTCOMES = [
  "quoted",
  "confirmed-unavailable",
  "incomplete",
  "unsupported",
  "error",
] as const;

export type DestinationQuoteAttemptOutcome =
  (typeof DESTINATION_QUOTE_ATTEMPT_OUTCOMES)[number];

export const DESTINATION_QUOTE_PROVENANCES = [
  "direct-api",
  "catalog-api",
  "catalog-table",
  "scraped-page",
  "derived-model",
  "fallback-estimate",
  "legacy-summary",
] as const;

export type DestinationQuoteProvenance =
  (typeof DESTINATION_QUOTE_PROVENANCES)[number];

export const DESTINATION_QUOTE_REASON_CODES = [
  "direct-quote",
  "destination-fallback-estimate",
  "product-inactive",
  "pricing-incomplete",
  "destination-quote-missing",
  "not-attempted",
  "base-price-missing",
  "shipping-price-missing",
  "currency-missing",
  "suspicious-shipping",
  "source-marked-stale",
  "source-expired",
  "supplier-confirmed-unavailable",
  "destination-unsupported",
  "variant-unavailable",
  "request-failed",
  "request-timeout",
  "rate-limited",
  "authentication-failed",
  "malformed-response",
] as const;

export type DestinationQuoteReasonCode =
  (typeof DESTINATION_QUOTE_REASON_CODES)[number];

export type DestinationQuoteSource =
  | "product-summary"
  | "product-variant"
  | "destination-fallback"
  | "quote-attempt"
  | "product-lifecycle"
  | "product-pricing";

/**
 * Normalized read-model outcome for one product, destination, and selected
 * option context. `unknown` is deliberately distinct from a supplier-confirmed
 * absence so missing rows never silently become "unavailable".
 */
export type DestinationQuoteOutcome = {
  state: DestinationQuoteState;
  reasonCode: DestinationQuoteReasonCode;
  source: DestinationQuoteSource;
  observedAt: string | null;
  authority: PriceAuthority | null;
  /** Always present for persisted evidence; optional on legacy in-memory fixtures. */
  provenance?: DestinationQuoteProvenance | null;
  requestedDestination: string;
  sourceDestination: string | null;
};

type DeriveDestinationQuoteOutcomeInput = {
  lifecycleStatus: string;
  pricingComplete: boolean;
  requestedDestination: string;
  sourceDestination: string | null;
  isDestinationFallback: boolean;
  hasQuoteRow: boolean;
  basePrice: number | null;
  shippingPrice: number | null;
  currency: string | null;
  observedAt: string | null;
  authority: PriceAuthority | null;
  source?: Extract<DestinationQuoteSource, "product-summary" | "product-variant">;
  suspiciousShipping?: boolean;
};

export function deriveDestinationQuoteOutcome(
  input: DeriveDestinationQuoteOutcomeInput
): DestinationQuoteOutcome {
  if (input.lifecycleStatus === "retired") {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: null,
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "confirmed-unavailable",
      reasonCode: "product-inactive",
      source: "product-lifecycle",
    };
  }

  if (input.lifecycleStatus !== "active") {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: null,
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "unknown",
      reasonCode: "product-inactive",
      source: "product-lifecycle",
    };
  }

  if (!input.hasQuoteRow) {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: null,
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: input.pricingComplete ? "unknown" : "incomplete",
      reasonCode: input.pricingComplete
        ? "destination-quote-missing"
        : "pricing-incomplete",
      source: "product-pricing",
    };
  }

  const defaultSource = input.source ?? "product-summary";

  if (input.basePrice === null) {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: "legacy-summary",
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "incomplete",
      reasonCode: "base-price-missing",
      source: defaultSource,
    };
  }

  if (input.suspiciousShipping) {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: "legacy-summary",
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "incomplete",
      reasonCode: "suspicious-shipping",
      source: defaultSource,
    };
  }

  if (input.shippingPrice === null) {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: "legacy-summary",
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "incomplete",
      reasonCode: "shipping-price-missing",
      source: defaultSource,
    };
  }

  if (input.currency === null) {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: "legacy-summary",
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "incomplete",
      reasonCode: "currency-missing",
      source: defaultSource,
    };
  }

  if (input.isDestinationFallback) {
    return {
      observedAt: input.observedAt,
      authority: input.authority,
      provenance: "fallback-estimate",
      requestedDestination: input.requestedDestination,
      sourceDestination: input.sourceDestination,
      state: "quoted",
      reasonCode: "destination-fallback-estimate",
      source: "destination-fallback",
    };
  }

  return {
    observedAt: input.observedAt,
    authority: input.authority,
    provenance: "legacy-summary",
    requestedDestination: input.requestedDestination,
    sourceDestination: input.sourceDestination,
    state: "quoted",
    reasonCode: "direct-quote",
    source: defaultSource,
  };
}
