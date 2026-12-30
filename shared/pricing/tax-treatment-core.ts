import {
  EU_MEMBER_COUNTRIES,
  normalizeOriginCountry,
  type DutyGoodsValue,
  type SupplierDutyEstimateProjection,
} from "./duty-rules";
import type { Destination, ShippingType } from "../kernel/enums";

export type TaxEvidenceKind =
  | "supplier-doc"
  | "supplier-api-doc"
  | "quote-data"
  | "government-doc"
  | "carrier-doc";

export type TaxEvidence = {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  /** The day the page or response was read, as YYYY-MM-DD. */
  readonly observedAt: string;
  readonly kind: TaxEvidenceKind;
  /** The page itself is old; its claim is kept but flagged. */
  readonly stale?: true;
};

/**
 * `included`: the delivered total contains it. `excluded`: it applies and is
 * not in the total. `none`: nothing of this kind applies on the route.
 * `unknown`: no evidence either way, never read as included.
 */
export type TaxBasis = "included" | "excluded" | "none" | "unknown";

export type TaxFact = {
  readonly basis: TaxBasis;
  /** What the sentence calls this charge, e.g. "VAT". */
  readonly label: string;
  readonly note: string | null;
  readonly evidence: readonly TaxEvidence[];
};

export type BuyerImportExposure = {
  readonly exposure: "none" | "possible" | "unknown";
  /** One short sentence for the seller's customer-facing warning. */
  readonly warning: string | null;
  readonly note: string | null;
  readonly evidence: readonly TaxEvidence[];
};

export type OfferRoute = {
  /** Normalized country code or "EU"; null when the offer does not say. */
  readonly origin: string | null;
  /** Whether the parcel crosses a customs border; null when not known. */
  readonly crossesCustomsBorder: boolean | null;
};

export type OfferTaxTreatment = {
  readonly route: OfferRoute;
  /** VAT, GST and similar the supplier bills the seller on top of the total. */
  readonly vat: TaxFact;
  /** Account/state-specific US sales tax is not established by catalog quotes. */
  readonly salesTax?: TaxFact;
  /** Import duty the supplier bills the seller. */
  readonly duty: TaxFact;
  /** Import charges the carrier or customs may collect from the customer. */
  readonly buyerImport: BuyerImportExposure;
};

export type OfferTaxTreatmentInput = {
  readonly supplierId: string;
  readonly providerId?: string | null;
  readonly destination: Destination;
  /** The variant's stored fulfillment region ("UK" and "EU" are accepted). */
  readonly fulfillmentRegion: string | null;
  readonly shippingType: ShippingType | null;
  /**
   * The countries the parcel may start from when the offer names no single
   * origin (several candidate facilities). They settle the route only when all
   * lie on the same side of the destination's customs border.
   */
  readonly candidateOrigins?: readonly string[] | null;
  /**
   * The supplier-billed duty stored with the offer, in the offer's currency:
   * above zero for a separate established charge, 0 when the rules found none,
   * null when it could not be established. Omitted when the offer carries none.
   */
  readonly dutyPrice?: number | null;
  readonly dutyEstimate?: SupplierDutyEstimateProjection | null;
  /**
   * The offer's product price, for rules that turn on a destination's
   * low-value limit. Without it, or without the FX to compare it, those
   * rules stay unknown.
   */
  readonly goodsValue?: DutyGoodsValue | null;
};

export type TaxDisclosure = {
  /** What the total includes or leaves out, in one short sentence or two; absent when only a warning applies. */
  readonly summary?: string;
  /** One short warning about charges the customer may pay, when it applies. */
  readonly warning: string | null;
  /** The source behind the statement, kept for the link and its date. */
  readonly source: TaxEvidence | null;
};

export type ReviewedSellerDutyReason =
  | "supplier_bills_no_duty"
  | "duty_paid_in_shipping"
  | "supplier_duty_unestablished"
  | "supplier_duty_unreviewed"
  | "provider_us_orders_on_hold";

export type ReviewedSellerDuty =
  | {
      readonly basis: "none" | "included" | "unknown";
      readonly reason: ReviewedSellerDutyReason;
      readonly note: string | null;
      readonly evidence: TaxEvidence | null;
      readonly everyRoute: boolean;
    }
  | { readonly basis: "supplier-rule"; readonly ruleId: string };

export type ReviewedSellerDutyInput = {
  readonly supplierId: string;
  readonly destination: Destination;
  readonly providerId?: string | null;
};

export type SupplierTaxPolicy = {
  readonly singleOrigin?: string;
  readonly vat: (destination: Destination, route: OfferRoute) => TaxFact;
  readonly ruleDuty?: (
    input: OfferTaxTreatmentInput,
    route: OfferRoute
  ) => TaxFact | null;
  readonly reviewedSellerDuty: (
    input: ReviewedSellerDutyInput
  ) => ReviewedSellerDuty;
  readonly buyerImport: (
    input: OfferTaxTreatmentInput,
    route: OfferRoute
  ) => BuyerImportExposure;
};

const CUSTOMS_AREA_BY_DESTINATION: Record<Destination, string> = {
  US: "US",
  GB: "GB",
  DE: "EU",
  CA: "CA",
  AU: "AU",
};

export function fact(
  label: string,
  basis: TaxBasis,
  note: string | null,
  evidence: readonly TaxEvidence[] = []
): TaxFact {
  return { basis, label, note, evidence };
}

export const vatFact = (
  basis: TaxBasis,
  note: string | null,
  evidence: readonly TaxEvidence[] = []
) => fact("VAT", basis, note, evidence);

export const dutyFact = (
  basis: TaxBasis,
  note: string | null,
  evidence: readonly TaxEvidence[] = [],
  label = "import duty"
) => fact(label, basis, note, evidence);

const VAT_NAME_BY_DESTINATION: Partial<Record<Destination, string>> = {
  CA: "GST/HST",
  AU: "GST",
};

function namedForDestination(vat: TaxFact, destination: Destination): TaxFact {
  const label = VAT_NAME_BY_DESTINATION[destination];
  return label && vat.label === "VAT" ? { ...vat, label } : vat;
}

export const UNKNOWN_VAT = vatFact("unknown", null);
export const UNKNOWN_DUTY = dutyFact("unknown", null);
export const NO_VAT_IN_US = vatFact("none", "The US has no VAT.");
export const NOT_AN_IMPORT = dutyFact(
  "none",
  "The parcel does not cross a customs border."
);

export function exposure(
  kind: BuyerImportExposure["exposure"],
  warning: string | null,
  note: string | null,
  evidence: readonly TaxEvidence[] = []
): BuyerImportExposure {
  return { exposure: kind, warning, note, evidence };
}

export const CUSTOMER_MAY_PAY =
  "Your customer may pay import charges on delivery.";

export function reviewed(
  basis: "none" | "included" | "unknown",
  reason: ReviewedSellerDutyReason,
  note: string | null,
  evidence: TaxEvidence | null,
  everyRoute = false
): ReviewedSellerDuty {
  return { basis, reason, note, evidence, everyRoute };
}

export const billsNoDutyOnAnyRoute = (
  note: string | null,
  evidence: TaxEvidence | null
): ReviewedSellerDuty =>
  reviewed("none", "supplier_bills_no_duty", note, evidence, true);

export const UNREVIEWED_DUTY = reviewed(
  "unknown",
  "supplier_duty_unreviewed",
  null,
  null
);

export const outsideTheUs =
  (vat: (destination: Destination, route: OfferRoute) => TaxFact) =>
  (destination: Destination, route: OfferRoute): TaxFact =>
    destination === "US" ? NO_VAT_IN_US : vat(destination, route);

export const onImport =
  (
    resolve: (
      input: OfferTaxTreatmentInput,
      route: OfferRoute
    ) => BuyerImportExposure
  ) =>
  (input: OfferTaxTreatmentInput, route: OfferRoute): BuyerImportExposure => {
    if (route.crossesCustomsBorder === false) {
      return exposure(
        "none",
        null,
        "The parcel does not cross a customs border."
      );
    }
    if (route.crossesCustomsBorder === null) {
      return exposure("unknown", null, null);
    }
    return resolve(input, route);
  };

export const UNREVIEWED_TAX_POLICY: SupplierTaxPolicy = {
  vat: outsideTheUs(() => UNKNOWN_VAT),
  reviewedSellerDuty: () => UNREVIEWED_DUTY,
  buyerImport: onImport(() => exposure("unknown", null, null)),
};

/** A stored region as a country code, "EU", or null when it names no place. */
export function normalizeFulfillmentRegion(
  region: string | null | undefined
): string | null {
  const code = region?.trim().toUpperCase();
  if (!code) return null;
  if (code === "EU") return "EU";
  return normalizeOriginCountry(code);
}

function customsAreaOf(region: string): string {
  return region === "EU" || EU_MEMBER_COUNTRIES.has(region) ? "EU" : region;
}

/**
 * An offer's stored candidate origins (`ProductVariant.candidateOrigins`) as
 * rows, selections and offers carry them: absent when it has none, so offers
 * with a named origin carry nothing extra.
 */
export function withCandidateOrigins(
  candidates: readonly string[] | null | undefined
): { candidateOrigins?: string[] } {
  return candidates && candidates.length > 0
    ? { candidateOrigins: [...candidates] }
    : {};
}

const UNKNOWN_ROUTE: OfferRoute = { origin: null, crossesCustomsBorder: null };

function resolveCandidateRoute(
  candidates: readonly string[],
  destination: Destination
): OfferRoute {
  const destinationArea = CUSTOMS_AREA_BY_DESTINATION[destination];
  let origin: string | null = null;
  let area: string | null = null;
  let crosses: boolean | null = null;
  for (const candidate of candidates) {
    const region = normalizeFulfillmentRegion(candidate);
    if (region === null) return UNKNOWN_ROUTE;
    const regionArea = customsAreaOf(region);
    const regionCrosses = regionArea !== destinationArea;
    if (crosses === null) {
      origin = region;
      area = regionArea;
      crosses = regionCrosses;
      continue;
    }
    if (regionCrosses !== crosses) return UNKNOWN_ROUTE;
    if (regionArea !== area) area = null;
    if (region !== origin) origin = area === "EU" ? "EU" : null;
  }
  return crosses === null
    ? UNKNOWN_ROUTE
    : { origin, crossesCustomsBorder: crosses };
}

export function resolveOfferRouteWithPolicy(
  input: Pick<
    OfferTaxTreatmentInput,
    | "supplierId"
    | "destination"
    | "fulfillmentRegion"
    | "shippingType"
    | "candidateOrigins"
  >,
  policyFor: (supplierId: string) => SupplierTaxPolicy
): OfferRoute {
  return resolveRouteFrom(input, policyFor(input.supplierId).singleOrigin);
}

function resolveRouteFrom(
  input: Pick<
    OfferTaxTreatmentInput,
    | "destination"
    | "fulfillmentRegion"
    | "shippingType"
    | "candidateOrigins"
  >,
  fixedOrigin: string | undefined
): OfferRoute {
  const origin =
    fixedOrigin ??
    (input.shippingType === "local"
      ? (normalizeFulfillmentRegion(input.fulfillmentRegion) ?? input.destination)
      : input.shippingType === "international"
        ? normalizeFulfillmentRegion(input.fulfillmentRegion)
        : null);
  if (origin === null) {
    return input.candidateOrigins
      ? resolveCandidateRoute(input.candidateOrigins, input.destination)
      : UNKNOWN_ROUTE;
  }
  return {
    origin,
    crossesCustomsBorder:
      customsAreaOf(origin) !== CUSTOMS_AREA_BY_DESTINATION[input.destination],
  };
}

function resolveStoredUnknownDuty(
  input: OfferTaxTreatmentInput,
  route: OfferRoute,
  policy: SupplierTaxPolicy
): TaxFact {
  const documented =
    route.crossesCustomsBorder === true
      ? policy.reviewedSellerDuty(input)
      : null;
  return dutyFact(
    "unknown",
    (documented?.basis === "unknown" ? documented.note : null) ??
      "The supplier's duty could not be established for this offer.",
    documented?.basis === "unknown" && documented.evidence
      ? [documented.evidence]
      : []
  );
}

function resolveDocumentedDuty(
  input: OfferTaxTreatmentInput,
  route: OfferRoute,
  policy: SupplierTaxPolicy,
  lowValueReliefFacts: Readonly<Partial<Record<Destination, TaxFact>>>
): TaxFact {
  const documented = policy.reviewedSellerDuty(input);
  if (documented.basis === "supplier-rule") return UNKNOWN_DUTY;
  const settled = route.crossesCustomsBorder === true || documented.everyRoute;
  if (settled && documented.basis !== "unknown") {
    return dutyFact(
      documented.basis,
      documented.note,
      documented.evidence ? [documented.evidence] : []
    );
  }
  const relief =
    input.dutyPrice === 0 ? lowValueReliefFacts[input.destination] : undefined;
  if (relief) return relief;
  if (!settled) return UNKNOWN_DUTY;
  return dutyFact(
    documented.basis,
    documented.note,
    documented.evidence ? [documented.evidence] : []
  );
}

function resolveDuty(
  input: OfferTaxTreatmentInput,
  route: OfferRoute,
  policy: SupplierTaxPolicy,
  lowValueReliefFacts: Readonly<Partial<Record<Destination, TaxFact>>>
): TaxFact {
  const { dutyPrice } = input;
  if (route.crossesCustomsBorder === false) return NOT_AN_IMPORT;
  const ruleDuty = policy.ruleDuty?.(input, route) ?? null;
  if (ruleDuty) return ruleDuty;
  if (dutyPrice === null) return resolveStoredUnknownDuty(input, route, policy);
  if (dutyPrice !== undefined && dutyPrice > 0) {
    return dutyFact(
      "excluded",
      "The supplier bills this duty separately from product and shipping.",
      []
    );
  }
  return resolveDocumentedDuty(input, route, policy, lowValueReliefFacts);
}

const US_SALES_TAX = fact(
  "sales tax",
  "unknown",
  "Catalog and shipping quotes do not establish state-specific sales tax or account exemptions."
);
const NO_SALES_TAX = fact("sales tax", "none", null);

export function resolveOfferTaxTreatmentWithPolicy(
  input: OfferTaxTreatmentInput,
  policyFor: (supplierId: string) => SupplierTaxPolicy,
  lowValueReliefFacts: Readonly<Partial<Record<Destination, TaxFact>>>
): OfferTaxTreatment {
  const policy = policyFor(input.supplierId);
  const route = resolveRouteFrom(input, policy.singleOrigin);
  return {
    route,
    vat: namedForDestination(
      policy.vat(input.destination, route),
      input.destination
    ),
    salesTax: input.destination === "US" ? US_SALES_TAX : NO_SALES_TAX,
    duty: resolveDuty(input, route, policy, lowValueReliefFacts),
    buyerImport: policy.buyerImport(input, route),
  };
}

/**
 * Whether the buyer can get an import bill on top of what they paid. Duty the
 * supplier bills the seller settles it, unless its terms leave more to pay.
 */
export function leavesImportBill(
  { route, buyerImport }: Pick<OfferTaxTreatment, "route" | "buyerImport">,
  duty: number | null
): boolean {
  if (route.crossesCustomsBorder !== true) return false;
  return duty !== null && duty > 0
    ? buyerImport.exposure === "possible"
    : buyerImport.exposure !== "none";
}

/**
 * Whether we can't confirm the buyer has nothing to pay on import. Wider than
 * `leavesImportBill`: a parcel of unknown origin counts here.
 */
export const importCostIsOpen = (
  treatment: Pick<OfferTaxTreatment, "buyerImport"> | null | undefined
): boolean => treatment?.buyerImport.exposure !== "none";

/**
 * Only established facts: what the total includes or leaves out, plus a
 * warning when the customer may pay import charges. Unconfirmed charges say
 * nothing; null when there is nothing to state.
 */
export function describeTaxTreatment(
  treatment: OfferTaxTreatment,
  options: { dutyShownSeparately?: boolean } = {}
): TaxDisclosure | null {
  const { vat, duty, buyerImport } = treatment;
  const included: string[] = [];
  const excluded: string[] = [];
  const classify = (taxFact: TaxFact) => {
    if (taxFact.basis === "included") included.push(taxFact.label);
    else if (taxFact.basis === "excluded") excluded.push(taxFact.label);
  };
  const dutyInSentence = !options.dutyShownSeparately;
  classify(vat);
  if (treatment.salesTax) classify(treatment.salesTax);
  if (dutyInSentence) classify(duty);

  const sentences: string[] = [];
  if (excluded.length > 0) {
    sentences.push(`Excludes ${excluded.join(" and ")}.`);
  }
  if (included.length > 0) {
    sentences.push(`Includes ${included.join(" and ")}.`);
  }

  const warning =
    buyerImport.exposure === "possible" ? buyerImport.warning : null;
  if (sentences.length === 0 && !warning) return null;
  const stated = [...(dutyInSentence ? [duty] : []), vat].filter(
    part => part.basis === "excluded" || part.basis === "included"
  );
  const source =
    [...stated, ...(warning ? [buyerImport] : [])]
      .flatMap(part => part.evidence)
      .find(Boolean) ?? null;
  const disclosure: { -readonly [Key in keyof TaxDisclosure]: TaxDisclosure[Key] } =
    {
      warning,
      source,
    };
  if (sentences.length > 0) disclosure.summary = sentences.join(" ");
  return disclosure;
}
