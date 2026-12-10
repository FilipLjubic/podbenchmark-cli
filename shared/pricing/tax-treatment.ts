import {
  EU_MEMBER_COUNTRIES,
  LOW_VALUE_DUTY_RELIEF,
  compareWithLowValueLimit,
  type DutyGoodsValue,
  PRINTIFY_EU_IMPORT_DUTY,
  PRINTKK_EU_IMPORT_DUTY,
  SUBLIMINATOR_EU_IMPORT_DUTY,
  normalizeOriginCountry,
  readSupplierDutyEstimateProjection,
  type SupplierDutyEstimateProjection,
} from "./duty-rules";
import { PRINTIFY_US_RESTRICTION, isPrintifyUsDutyPaidProvider, supplierRouteRestriction } from "../suppliers/printify-route-restrictions";
import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import type { Destination, ShippingType } from "../kernel/enums";
import type { IngestionSupplierId } from "../kernel/suppliers";

/**
 * What VAT and import duty mean for one offer's delivered total, by supplier,
 * destination and the route the parcel actually takes. Every statement that
 * is not "unknown" cites a first-party source with the date it was read.
 *
 * Only the route, never cross-border alone, decides buyer exposure: a parcel
 * between two EU countries is not an import, and a supplier's duty-paid (DDP)
 * option is only assumed where its documentation says it is the default.
 */

type TaxEvidenceKind = "supplier-doc" | "supplier-api-doc" | "quote-data" | "government-doc" | "carrier-doc";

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

type TaxFact = {
  readonly basis: TaxBasis;
  /** What the sentence calls this charge, e.g. "VAT". */
  readonly label: string;
  readonly note: string | null;
  readonly evidence: readonly TaxEvidence[];
};

type BuyerImportExposure = {
  readonly exposure: "none" | "possible" | "unknown";
  /** One short sentence for the seller's customer-facing warning. */
  readonly warning: string | null;
  readonly note: string | null;
  readonly evidence: readonly TaxEvidence[];
};

type OfferRoute = {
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

type OfferTaxTreatmentInput = {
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

const CUSTOMS_AREA_BY_DESTINATION: Record<Destination, string> = {
  US: "US",
  GB: "GB",
  DE: "EU",
  CA: "CA",
  AU: "AU",
};

const EVIDENCE = {
  customcatTerms: {
    id: "customcat-terms", label: "CustomCat price and tax terms",
    url: "https://help.customcat.com/what-is-customcats-terms-of-service",
    observedAt: "2026-12-10", kind: "supplier-doc",
  },
  printifyUsTariffs: {
    id: "printify-us-tariffs", label: "Printify duty-paid providers",
    url: PRINTIFY_US_RESTRICTION.sourceUrl, observedAt: PRINTIFY_US_RESTRICTION.observedAt, kind: "supplier-doc",
  },
  printifyEuDuty: {
    id: "printify-eu-duty",
    label: "Printify EU customs duty",
    url: "https://printify.com/blog/eu-customs-duty/",
    observedAt: "2026-10-20",
    kind: "supplier-doc",
  },
  printifyIoss: {
    id: "printify-ioss",
    label: "Printify IOSS and VAT",
    url: "https://help.printify.com/hc/en-us/articles/4483616066321-How-does-IOSS-work-at-Printify",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  printifyTaxes: {
    id: "printify-taxes",
    label: "Printify taxes and customs",
    url: "https://help.printify.com/hc/en-us/articles/4483644252433-Which-taxes-apply-when-I-use-Printify",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  prodigiQuoteApi: {
    id: "prodigi-quote-api",
    label: "Prodigi quote API",
    url: "https://www.prodigi.com/print-api/docs/reference/",
    observedAt: "2026-10-20",
    kind: "supplier-api-doc",
  },
  prodigiEuCustoms: {
    id: "prodigi-eu-customs",
    label: "Prodigi EU customs changes",
    url: "https://support.prodigi.com/hc/en-us/articles/24939117383964-EU-Customs-Changes-from-1-July-2026-FAQ",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  prodigiUsTariff: {
    id: "prodigi-us-tariff",
    label: "Prodigi US tariff changes",
    url: "https://support.prodigi.com/hc/en-us/articles/19385579398556-What-do-the-US-Tariff-changes-mean-for-me",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  prodigiCustoms: {
    id: "prodigi-customs",
    label: "Prodigi customs on delivery",
    url: "https://support.prodigi.com/hc/en-us/articles/15758071490588-Will-customers-have-to-pay-Customs-on-delivery",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  printfulDdp: {
    id: "printful-ddp",
    label: "Printful delivered duty paid",
    url: "https://help.printful.com/hc/en-us/articles/50265097613329-What-is-the-Delivered-Duty-Paid-DDP-shipping-option",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printfulDuties: {
    id: "printful-duties",
    label: "Printful customs duties and taxes",
    url: "https://help.printful.com/hc/en-us/articles/50264522088209-Who-pays-the-customs-duties-taxes",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printfulAuGst: {
    id: "printful-au-gst",
    label: "Printful GST on Australian orders",
    url: "https://help.printful.com/hc/en-us/articles/50264786597265-Why-am-I-being-charged-tax-for-orders-going-to-Australia-and-New-Zealand",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printfulUkVat: {
    id: "printful-uk-vat",
    label: "Printful VAT on UK orders",
    url: "https://help.printful.com/hc/en-us/articles/50264510542097-How-is-VAT-charged-on-my-UK-orders",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printfulCaSalesTax: {
    id: "printful-ca-sales-tax",
    label: "Printful sales tax on Canadian orders",
    url: "https://help.printful.com/hc/en-us/articles/50264769445905-How-does-sales-tax-work-for-my-Canadian-orders",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  gelatoCustoms: {
    id: "gelato-customs",
    label: "Gelato customs fees",
    url: "https://support.gelato.com/en/articles/8996183-do-i-or-my-end-customer-have-to-pay-customs-fees-if-an-order-is-shipped-internationally",
    observedAt: "2026-12-09",
    kind: "supplier-doc",
  },
  inkthreadableUsTariffs: {
    id: "inkthreadable-us-tariffs",
    label: "Inkthreadable US tariffs",
    url: "https://www.inkthreadable.co.uk/usa-tariffs-august-2025",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  inkthreadableVat: {
    id: "inkthreadable-vat",
    label: "Inkthreadable VAT on orders",
    url: "https://help.inkthreadable.co.uk/en/articles/435625-calculating-vat-for-your-orders",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  inkthreadableIoss: {
    id: "inkthreadable-ioss",
    label: "Inkthreadable IOSS for EU exports",
    url: "https://help.inkthreadable.co.uk/en/articles/6221605-how-to-submit-your-ioss-number-for-eu-exports",
    observedAt: "2026-10-19",
    kind: "supplier-doc",
  },
  inkthreadableBasketQuotes: {
    id: "inkthreadable-basket-quotes",
    label: "Inkthreadable checkout quotes by destination",
    url: "https://www.inkthreadable.co.uk/basket",
    observedAt: "2026-10-19",
    kind: "quote-data",
  },
  inkthreadableUsDutyQuotes: {
    id: "inkthreadable-us-duty-quotes",
    label: "Inkthreadable US export-duty quotes",
    url: "https://www.inkthreadable.co.uk/basket",
    observedAt: "2026-10-20",
    kind: "quote-data",
  },
  fourthwallTax: {
    id: "fourthwall-tax",
    label: "Fourthwall tax and duties",
    url: "https://help.fourthwall.com/frequently-asked-questions/payments-and-pricing/creator-tax-information",
    observedAt: "2026-10-20",
    kind: "supplier-doc",
  },
  subliminatorCustoms: {
    id: "subliminator-customs",
    label: "Subliminator customs duties and taxes",
    url: "https://help.subliminator.com/en/articles/4875687-who-pays-the-customs-duties-taxes",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  subliminatorEuCustoms: {
    id: "subliminator-eu-customs",
    label: "Subliminator EU duties and fees",
    url: "https://help.subliminator.com/en/articles/15634416-eu-duties-and-fees-in-2026-orders-shipped-to-the-eu",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printseekersTerms: {
    id: "printseekers-terms",
    label: "Printseekers customs, duties and taxes terms",
    url: "https://www.printseekers.com/terms-of-service",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printseekersCustoms: {
    id: "printseekers-customs",
    label: "Printseekers customs fees",
    url: "https://help.printseekers.com/hc/en-us/articles/16113572942236-Are-there-any-customs-fees-applied-to-the-end-customers",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printseekersVat: {
    id: "printseekers-vat",
    label: "Printseekers VAT on orders",
    url: "https://help.printseekers.com/hc/en-us/articles/15695026223772-Will-I-be-charged-VAT-on-my-orders",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printshrimpGuide: {
    id: "printshrimp-pricing-guide",
    label: "PrintShrimp pricing guide",
    url: "https://printshrimp.com/blogs/ai-agents/pricing",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  printshrimpPricing: {
    id: "printshrimp-pricing-table",
    label: "PrintShrimp pricing table",
    url: "https://printshrimp.com/pages/pricing",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  shineonShipping: {
    id: "shineon-shipping-guide",
    label: "ShineOn shipping timescales and prices",
    url: "https://teamshineon.zendesk.com/hc/en-us/articles/10281047558545-Shipping-Timescales-Prices-Info",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  podpartnerSignedInQuote: {
    id: "podpartner-signed-in-quote",
    label: "PODpartner checkout tax and duty",
    url: "https://www.podpartner.com/help-center/why-am-i-being-charged-vat?detail=200",
    observedAt: "2026-12-02",
    kind: "quote-data",
  },
  printmelonCustoms: {
    id: "printmelon-customs",
    label: "Print Melon customs duties and taxes",
    url: "https://printmelon.com/help-center/",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  twofifteenCustoms: {
    id: "twofifteen-customs",
    label: "Two Fifteen: what are customs fees?",
    url: "https://help.twofifteen.co.uk/en/articles/5376544-what-are-customs-fees",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  twofifteenTerms: {
    id: "twofifteen-terms",
    label: "Two Fifteen terms of use: pricing",
    url: "https://www.twofifteen.co.uk/terms",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  twofifteenRateCard: {
    id: "twofifteen-rate-card",
    label: "Two Fifteen shipping costs",
    url: "https://www.twofifteen.co.uk/shipping-costs",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  royalMailUsaPddp: {
    id: "royal-mail-usa-pddp",
    label: "Royal Mail: changes to the export of goods to the USA",
    url: "https://www.royalmail.com/usabusinessupdates",
    observedAt: "2026-12-10",
    kind: "carrier-doc",
  },
  lumaprintsTerms: {
    id: "lumaprints-terms",
    label: "Lumaprints terms and conditions",
    url: "https://www.lumaprints.com/terms-and-conditions/",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  lumaprintsFaq: {
    id: "lumaprints-faq",
    label: "Lumaprints international shipping FAQ",
    url: "https://www.lumaprints.com/faq/",
    observedAt: "2026-12-09",
    kind: "supplier-doc",
  },
  dreamshipInternational: {
    id: "dreamship-international-shipping",
    label: "Dreamship international shipping information",
    url: "https://help.dreamship.com/international-shipping-information-1",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  dreamshipVat: {
    id: "dreamship-vat",
    label: "Dreamship VAT information",
    url: "https://help.dreamship.com/vat-information-adding-vat-to-dreamship-orders",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  merchizeShippingCountries: {
    id: "merchize-shipping-countries",
    label: "Merchize shipping countries",
    url: "https://merchize.com/helpdesk/shipping-countries/",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  merchizeEuDuty: {
    id: "merchize-eu-duty",
    label: "Merchize US-to-EU import duty",
    url: "https://merchize.com/helpdesk/import-duty-for-orders-shipped-from-the-us-to-europe/",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  gearmentTax: {
    id: "gearment-tax",
    label: "Gearment sales taxes and import charges",
    url: "https://help.gearment.com/en-us/article/sales-taxes-for-orders-shipped-to-california-uk-and-europe-1qyfppp/",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  yoycolGlobalShipping: {
    id: "yoycol-global-shipping",
    label: "Yoycol global shipping",
    url: "https://www.yoycol.com/fulfillment/global-shipping",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  yoycolIoss: {
    id: "yoycol-ioss",
    label: "Yoycol IOSS and VAT",
    url: "https://www.yoycol.com/helpcenter/10/186",
    observedAt: "2026-12-02",
    kind: "supplier-doc",
  },
  printfulEuVat: {
    id: "printful-eu-vat",
    label: "Printful VAT and EU customs duty",
    url: "https://help.printful.com/hc/en-us/articles/50264510208273-How-is-VAT-applied-to-my-EU-bound-orders",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  prodigiTaxation: {
    id: "prodigi-taxation",
    label: "Prodigi customs, duties and import taxes",
    url: "https://www.prodigi.com/faq/taxation/",
    observedAt: "2026-12-09",
    kind: "supplier-doc",
  },
  arteloShipping: {
    id: "artelo-shipping",
    label: "Artelo shipping and duties",
    url: "https://www.artelo.com/shipping",
    observedAt: "2026-12-09",
    kind: "supplier-doc",
  },
  apliiqTaxes: {
    id: "apliiq-dropshipping-taxes",
    label: "Apliiq taxes on dropshipped orders",
    url: "https://help.apliiq.com/portal/en/kb/articles/how-do-taxes-work-with-dropshipping",
    observedAt: "2026-12-09",
    kind: "supplier-doc",
  },
  apliiqCanadaDdp: {
    id: "apliiq-canada-ddp",
    label: "Apliiq duty-paid shipping to Canada",
    url: "https://help.apliiq.com/portal/en/kb/articles/new-2025-shipping-rates-for-canada",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  apliiqCanadaCheckout: {
    id: "apliiq-canada-checkout",
    label: "Apliiq dropship checkout to Canada",
    url: "https://checkout.apliiq.com/dropship",
    observedAt: "2026-12-10",
    kind: "quote-data",
  },
  podbaseTerms: {
    id: "podbase-terms",
    label: "Podbase terms of service",
    url: "https://www.podbase.com/policies/terms-of-service",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printkkOrderCharges: {
    id: "printkk-order-charges",
    label: "PrintKK charges on an order",
    url: "https://www.printkk.com/help/faqs/1777869926947487746",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printkkEuDuty: {
    id: "printkk-eu-duty",
    label: "PrintKK EU customs duty",
    url: "https://www.printkk.com/help/billing-taxes/1821347686071095071",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printkkIoss: {
    id: "printkk-ioss",
    label: "PrintKK EU IOSS",
    url: "https://www.printkk.com/help/billing-taxes/1777869928189001732",
    observedAt: "2026-12-10",
    kind: "supplier-doc",
  },
  printkkCheckoutQuotes: {
    id: "printkk-checkout-quotes",
    label: "PrintKK checkout by destination",
    url: "https://dashboard.printkk.com/cart",
    observedAt: "2026-12-10",
    kind: "quote-data",
  },
  govUkLowValueGoods: {
    id: LOW_VALUE_DUTY_RELIEF.GB.evidenceId,
    label: "GOV.UK tax and duty on goods sent from abroad",
    url: "https://www.gov.uk/goods-sent-from-abroad/tax-and-duty",
    observedAt: "2026-12-09",
    kind: "government-doc",
  },
  abfLowValueImports: {
    id: LOW_VALUE_DUTY_RELIEF.AU.evidenceId,
    label: "Australian Border Force: buying online",
    url: "https://www.abf.gov.au/buying-online/buying-online",
    observedAt: "2026-12-09",
    kind: "government-doc",
  },
} as const satisfies Record<string, TaxEvidence>;

const LOW_VALUE_RELIEF_FACTS: Readonly<Partial<Record<Destination, TaxFact>>> = {
  GB: fact("import duty", "none", "The UK charges no customs duty on goods worth £135 or less.", [EVIDENCE.govUkLowValueGoods]),
  AU: fact("import duty", "none", "Australia charges no duty at the border on goods worth AUD 1,000 or less.", [EVIDENCE.abfLowValueImports]),
};

function fact(
  label: string,
  basis: TaxBasis,
  note: string | null,
  evidence: readonly TaxEvidence[] = []
): TaxFact {
  return { basis, label, note, evidence };
}

const vatFact = (
  basis: TaxBasis,
  note: string | null,
  evidence: readonly TaxEvidence[] = []
) => fact("VAT", basis, note, evidence);

const dutyFact = (
  basis: TaxBasis,
  note: string | null,
  evidence: readonly TaxEvidence[] = [],
  label = "import duty"
) => fact(label, basis, note, evidence);

const UNKNOWN_VAT = vatFact("unknown", null);
const UNKNOWN_DUTY = dutyFact("unknown", null);
const NO_VAT_IN_US = vatFact("none", "The US has no VAT.");
const NOT_AN_IMPORT = dutyFact(
  "none",
  "The parcel does not cross a customs border."
);

function exposure(
  kind: BuyerImportExposure["exposure"],
  warning: string | null,
  note: string | null,
  evidence: readonly TaxEvidence[] = []
): BuyerImportExposure {
  return { exposure: kind, warning, note, evidence };
}

const CUSTOMER_MAY_PAY =
  "Your customer may pay import charges on delivery.";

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
 * Where the parcel starts and whether it crosses a customs border. A "varies"
 * offer or one without a stored region stays unknown: its stored region is a
 * placeholder for the destination, not a place it ships from. Candidate
 * origins then settle it when they all agree.
 */
export function resolveOfferRoute(
  input: Pick<
    OfferTaxTreatmentInput,
    "supplierId" | "destination" | "fulfillmentRegion" | "shippingType" | "candidateOrigins"
  >
): OfferRoute {
  const fixedOrigin = taxPolicyFor(input.supplierId).singleOrigin ?? null;
  const stored = normalizeFulfillmentRegion(input.fulfillmentRegion);
  const origin =
    fixedOrigin ??
    (input.shippingType === "local"
      ? (stored ?? input.destination)
      : input.shippingType === "international"
        ? stored
        : null);
  if (origin === null) return resolveCandidateRoute(input.candidateOrigins ?? [], input.destination);
  return {
    origin,
    crossesCustomsBorder:
      customsAreaOf(origin) !== CUSTOMS_AREA_BY_DESTINATION[input.destination],
  };
}

/**
 * An offer's stored candidate origins (`ProductVariant.candidateOrigins`) as
 * rows, selections and offers carry them: absent when it has none, so offers
 * with a named origin carry nothing extra.
 */
export function withCandidateOrigins(
  candidates: readonly string[] | null | undefined
): { candidateOrigins?: string[] } {
  return candidates && candidates.length > 0 ? { candidateOrigins: [...candidates] } : {};
}

function resolveCandidateRoute(candidates: readonly string[], destination: Destination): OfferRoute {
  const regions = candidates.map(normalizeFulfillmentRegion);
  const known = regions.filter(region => region !== null);
  if (known.length === 0 || known.length !== regions.length) {
    return { origin: null, crossesCustomsBorder: null };
  }
  const crossings = new Set(known.map(region => customsAreaOf(region) !== CUSTOMS_AREA_BY_DESTINATION[destination]));
  if (crossings.size !== 1) return { origin: null, crossesCustomsBorder: null };
  const countries = new Set(known);
  const origin =
    countries.size === 1
      ? (known[0] ?? null)
      : known.every(region => customsAreaOf(region) === "EU")
        ? "EU"
        : null;
  return { origin, crossesCustomsBorder: crossings.has(true) };
}

function resolveInkthreadableVat(destination: Destination): TaxFact {
  if (destination === "GB") {
    return vatFact(
      "excluded",
      "Inkthreadable prices exclude VAT. UK deliveries are charged UK VAT whichever country you are billed in, at 20% on adult items; children's items are zero rated.",
      [EVIDENCE.inkthreadableVat]
    );
  }
  return vatFact(
    "unknown",
    "Inkthreadable prices exclude VAT. UK-billed accounts are charged UK VAT on exports; accounts billed elsewhere pay VAT only on UK deliveries. The VAT charged depends on your billing country.",
    [EVIDENCE.inkthreadableVat]
  );
}

function resolveInkthreadableDuty(input: OfferTaxTreatmentInput): TaxFact {
  const { destination, dutyPrice } = input;
  if (destination !== "US") {
    if (dutyPrice === null) return UNKNOWN_DUTY;
    if (dutyPrice !== undefined && dutyPrice > 0) {
      return dutyFact("excluded", "The supplier bills this duty separately from product and shipping.");
    }
    return dutyFact(
      "none",
      "Inkthreadable adds no duty line at checkout for this destination.",
      [EVIDENCE.inkthreadableBasketQuotes]
    );
  }
  const estimate = dutyPrice == null ? readSupplierDutyEstimateProjection(input.dutyEstimate) : null;
  if (estimate) {
    return dutyFact(
      estimate.native.min > 0 ? "excluded" : "unknown",
      "Inkthreadable's retained per-product quotes support an estimated US duty at this net price. The exact amount remains unconfirmed and separate from product + shipping.",
      [EVIDENCE.inkthreadableUsTariffs, EVIDENCE.inkthreadableUsDutyQuotes],
      "estimated US duty"
    );
  }
  if (dutyPrice === null || dutyPrice === undefined) {
    return dutyFact(
      "unknown",
      "Inkthreadable's US duty rate for this product has not been established.",
      [EVIDENCE.inkthreadableUsTariffs]
    );
  }
  if (dutyPrice > 0) {
    return dutyFact(
      "excluded",
      "Inkthreadable bills US duty as a separate line at a rate it sets per product. It is separate from the product + shipping comparison price.",
      [EVIDENCE.inkthreadableUsTariffs, EVIDENCE.inkthreadableUsDutyQuotes],
      "US duty"
    );
  }
  return dutyFact(
    "none",
    "The retained Inkthreadable quote supports no additional US duty at this price.",
    [EVIDENCE.inkthreadableUsDutyQuotes]
  );
}

function resolveInkthreadableBuyerImport(
  input: OfferTaxTreatmentInput,
  route: OfferRoute
): BuyerImportExposure {
  if (route.crossesCustomsBorder === false) {
    return exposure("none", null, "The parcel does not cross a customs border.");
  }
  if (route.crossesCustomsBorder === null) return exposure("unknown", null, null);
  switch (input.destination) {
    case "US":
      return input.shippingType === "international"
        ? exposure(
            "none",
            null,
            "Inkthreadable delivers US orders duty paid and bills the duty to you.",
            [EVIDENCE.inkthreadableUsTariffs]
          )
        : exposure("unknown", null, null);
    case "DE":
      return exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Inkthreadable adds no EU duty at checkout and publishes no EU landed-cost figure. An IOSS number in your profile applies to EU exports; without one, import VAT may fall to your customer.",
        [EVIDENCE.inkthreadableIoss]
      );
    case "CA":
    case "AU":
      return exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Inkthreadable adds no duty at checkout for this destination and does not state who pays import charges.",
        [EVIDENCE.inkthreadableBasketQuotes]
      );
    default:
      return exposure("unknown", null, null);
  }
}

const PRINTFUL_NO_DUTY_NOTES: Record<Exclude<Destination, "US">, string> = {
  GB: "Printful doesn't bill import duty. The UK charges none on goods worth £135 or less.",
  AU: "Printful doesn't bill import duty. Australia charges none on goods worth AUD 1,000 or less.",
  CA: "Printful doesn't bill import duty. Your customer pays any customs fees.",
  DE: "Printful doesn't charge import duty.",
};

function resolvePrintfulVat(destination: Destination, route: OfferRoute): TaxFact {
  switch (destination) {
    case "GB":
      return vatFact(
        "excluded",
        route.crossesCustomsBorder === false
          ? "Printful adds 20% UK VAT to orders made in the UK."
          : "Printful adds 20% UK VAT to orders under £135 made outside the UK unless you provide a UK VAT ID.",
        [EVIDENCE.printfulUkVat]
      );
    case "AU":
      return fact(
        "GST",
        "excluded",
        "Printful adds 10% GST unless you're registered for GST or your marketplace collects it.",
        [EVIDENCE.printfulAuGst]
      );
    case "CA":
      return route.crossesCustomsBorder === false
        ? fact("sales tax", "excluded", "Printful adds GST, HST or provincial tax to orders made in Canada, based on the delivery province.", [EVIDENCE.printfulCaSalesTax])
        : UNKNOWN_VAT;
    case "DE":
      return vatFact(
        "excluded",
        route.crossesCustomsBorder === false
          ? "Printful adds 19% German VAT to orders made in the EU unless you're registered for EU VAT."
          : "Printful adds 19% German VAT to orders under €150 made outside the EU unless you're registered for EU VAT.",
        [EVIDENCE.printfulEuVat]
      );
    default:
      return UNKNOWN_VAT;
  }
}

function resolvePrintfulLowValueImport(
  limit: "within" | "over" | null,
  withinNote: string,
  overNote: string,
  evidence: readonly TaxEvidence[]
): BuyerImportExposure {
  if (limit === "within") return exposure("none", null, withinNote, evidence);
  if (limit === "over") return exposure("possible", CUSTOMER_MAY_PAY, overNote, evidence);
  return exposure("unknown", null, null);
}

function resolvePrintifyEuDuty(
  dutyPrice: number | null | undefined
): TaxFact {
  if (dutyPrice === null) {
    return dutyFact("unknown", "The supplier's duty could not be established for this offer.", [EVIDENCE.printifyEuDuty]);
  }
  if (dutyPrice === 0) {
    return dutyFact("none", "Printify's EU duty does not apply to this parcel.", [
      EVIDENCE.printifyEuDuty,
    ]);
  }
  return dutyFact(
    "excluded",
    "For the comparison scenario of one item, one parcel and one commodity code with declared value below €150, Printify bills €3. Actual declared value and mixed parcels require a separate quote.",
    [EVIDENCE.printifyEuDuty],
    "the €3 EU duty for one parcel under €150"
  );
}

function resolvePrintkkEuDuty(
  dutyPrice: number | null | undefined
): TaxFact {
  if (dutyPrice === null || dutyPrice === undefined || dutyPrice === 0) {
    return dutyFact("unknown", "PrintKK's EU duty for this item is unknown.", [EVIDENCE.printkkEuDuty]);
  }
  return dutyFact(
    "excluded",
    "PrintKK collects €3 EU duty per item at checkout on shipments under €150. Standard customs rates apply at €150 and above.",
    [EVIDENCE.printkkEuDuty],
    "the €3 EU duty for one item under €150"
  );
}

function resolveSubliminatorEuDuty(
  dutyPrice: number | null | undefined
): TaxFact {
  if (dutyPrice === null || dutyPrice === undefined || dutyPrice === 0) {
    return dutyFact("unknown", "Subliminator's EU customs charges for this item are unknown.", [EVIDENCE.subliminatorEuCustoms]);
  }
  return dutyFact(
    "excluded",
    "Subliminator bills €3 EU duty per product type on orders under €150, converted to USD on the billing day, plus a $2.50 customs handling fee per order.",
    [EVIDENCE.subliminatorEuCustoms],
    "the €3 EU duty and $2.50 customs handling fee for one item under €150"
  );
}

function resolveDuty(
  input: OfferTaxTreatmentInput,
  route: OfferRoute
): TaxFact {
  const { dutyPrice } = input;
  if (route.crossesCustomsBorder === false) return NOT_AN_IMPORT;
  const ruleDuty = taxPolicyFor(input.supplierId).ruleDuty?.(input, route) ?? null;
  if (ruleDuty) return ruleDuty;
  if (dutyPrice === null) return resolveStoredUnknownDuty(input, route);
  if (dutyPrice !== undefined && dutyPrice > 0) {
    return dutyFact(
      "excluded",
      "The supplier bills this duty separately from product and shipping.",
      []
    );
  }
  return resolveDocumentedDuty(input, route);
}

function resolveStoredUnknownDuty(
  input: OfferTaxTreatmentInput,
  route: OfferRoute
): TaxFact {
  const documented = route.crossesCustomsBorder === true ? resolveReviewedSellerDuty(input) : null;
  return dutyFact(
    "unknown",
    (documented?.basis === "unknown" ? documented.note : null) ??
      "The supplier's duty could not be established for this offer.",
    documented?.basis === "unknown" && documented.evidence ? [documented.evidence] : []
  );
}

function resolveDocumentedDuty(input: OfferTaxTreatmentInput, route: OfferRoute): TaxFact {
  const documented = resolveReviewedSellerDuty(input);
  if (documented.basis === "supplier-rule") return UNKNOWN_DUTY;
  const settled = route.crossesCustomsBorder === true || documented.everyRoute;
  if (settled && documented.basis !== "unknown") {
    return dutyFact(documented.basis, documented.note, documented.evidence ? [documented.evidence] : []);
  }
  const relief = input.dutyPrice === 0 ? LOW_VALUE_RELIEF_FACTS[input.destination] : undefined;
  if (relief) return relief;
  if (!settled) return UNKNOWN_DUTY;
  return dutyFact(documented.basis, documented.note, documented.evidence ? [documented.evidence] : []);
}

/**
 * Why a supplier does or does not bill the seller duty on a route that
 * crosses a customs border: the stored `data.duty.reason` of a reviewed
 * outcome.
 */
type ReviewedSellerDutyReason =
  | "supplier_bills_no_duty"
  | "duty_paid_in_shipping"
  | "supplier_duty_unestablished"
  | "supplier_duty_unreviewed"
  | "provider_us_orders_on_hold";

/**
 * Seller-billed duty on a route that crosses a customs border, from the
 * supplier's reviewed documents. `none`: no duty billed to the seller (the
 * customer may still pay on delivery); `included`: duty paid with the cost
 * inside shipping; `unknown`: no source establishes it. `supplier-rule`: the
 * supplier's own writer computes the charge (Inkthreadable's US export duty,
 * Printify's EU duty) and these documents do not decide it. `everyRoute`: the
 * fact holds whichever route the parcel takes (no duty billed for this
 * destination at all), so it settles a route whose origin is unknown.
 *
 * Receipts and the offer duty writers (`shared/pricing/offer-duty.ts`) both
 * read this one table.
 */
type ReviewedSellerDuty =
  | {
      readonly basis: "none" | "included" | "unknown";
      readonly reason: ReviewedSellerDutyReason;
      readonly note: string | null;
      readonly evidence: TaxEvidence | null;
      readonly everyRoute: boolean;
    }
  | { readonly basis: "supplier-rule"; readonly ruleId: string };

function reviewed(
  basis: "none" | "included" | "unknown",
  reason: ReviewedSellerDutyReason,
  note: string | null,
  evidence: TaxEvidence | null,
  everyRoute = false
): ReviewedSellerDuty {
  return { basis, reason, note, evidence, everyRoute };
}

const billsNoDutyOnAnyRoute = (note: string, evidence: TaxEvidence): ReviewedSellerDuty =>
  reviewed("none", "supplier_bills_no_duty", note, evidence, true);

const UNREVIEWED_DUTY = reviewed("unknown", "supplier_duty_unreviewed", null, null);

type ReviewedSellerDutyInput = {
  readonly supplierId: string;
  readonly destination: Destination;
  readonly providerId?: string | null;
};

type SupplierTaxPolicy = {
  readonly singleOrigin?: string;
  readonly vat: (destination: Destination, route: OfferRoute) => TaxFact;
  readonly ruleDuty?: (input: OfferTaxTreatmentInput, route: OfferRoute) => TaxFact | null;
  readonly reviewedSellerDuty: (input: ReviewedSellerDutyInput) => ReviewedSellerDuty;
  readonly buyerImport: (input: OfferTaxTreatmentInput, route: OfferRoute) => BuyerImportExposure;
};

const outsideTheUs =
  (vat: (destination: Destination, route: OfferRoute) => TaxFact) =>
  (destination: Destination, route: OfferRoute): TaxFact =>
    destination === "US" ? NO_VAT_IN_US : vat(destination, route);

const onImport =
  (resolve: (input: OfferTaxTreatmentInput, route: OfferRoute) => BuyerImportExposure) =>
  (input: OfferTaxTreatmentInput, route: OfferRoute): BuyerImportExposure => {
    if (route.crossesCustomsBorder === false) {
      return exposure("none", null, "The parcel does not cross a customs border.");
    }
    if (route.crossesCustomsBorder === null) {
      return exposure("unknown", null, null);
    }
    return resolve(input, route);
  };

const UNREVIEWED_TAX_POLICY: SupplierTaxPolicy = {
  vat: outsideTheUs(() => UNKNOWN_VAT),
  reviewedSellerDuty: () => UNREVIEWED_DUTY,
  buyerImport: onImport(() => exposure("unknown", null, null)),
};

const SUPPLIER_TAX_POLICIES: Record<IngestionSupplierId, SupplierTaxPolicy> = {
  apliiq: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: ({ destination }) =>
      destination === "CA"
        ? reviewed("included", "duty_paid_in_shipping", "Apliiq ships parcels under 4 lb to Canada duty paid, with no separate duty charge at checkout.", EVIDENCE.apliiqCanadaCheckout)
        : billsNoDutyOnAnyRoute("Apliiq leaves taxes, customs fees and import duties on international orders to the customer.", EVIDENCE.apliiqTaxes),
    buyerImport: onImport(({ destination }) =>
      destination === "CA"
        ? exposure("unknown", null, "Parcels under 4 lb ship duty paid; heavier parcels ship UPS DDU with duty due on delivery.", [EVIDENCE.apliiqCanadaDdp])
        : exposure("possible", CUSTOMER_MAY_PAY, null, [EVIDENCE.apliiqTaxes])
    ),
  },
  artelo: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed("included", "duty_paid_in_shipping", "Artelo ships international orders duty paid, with customs costs inside its shipping rates.", EVIDENCE.arteloShipping, true),
    buyerImport: onImport(() =>
      exposure("none", null, "Artelo ships international orders duty paid; the customer pays nothing on delivery.", [EVIDENCE.arteloShipping])
    ),
  },
  customcat: {
    singleOrigin: "US",
    vat: outsideTheUs(() =>
      vatFact("excluded", "CustomCat prices exclude taxes; the account and destination decide what is billed.", [EVIDENCE.customcatTerms])
    ),
    reviewedSellerDuty: () =>
      reviewed("unknown", "supplier_duty_unestablished", "Current terms exclude customs charges and may require the seller to pay or reimburse them; the quoted route does not identify the payer.", EVIDENCE.customcatTerms),
    buyerImport: onImport(() =>
      exposure("unknown", null, "The current terms do not establish whether these charges are collected from the seller or recipient for this route.", [EVIDENCE.customcatTerms])
    ),
  },
  fourthwall: {
    vat: outsideTheUs(() =>
      vatFact(
        "excluded",
        "Fourthwall collects VAT from the customer at checkout.",
        [EVIDENCE.fourthwallTax]
      )
    ),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute("Fourthwall never bills duty to the creator.", EVIDENCE.fourthwallTax),
    buyerImport: onImport(() =>
      exposure("possible", CUSTOMER_MAY_PAY, null, [
        EVIDENCE.fourthwallTax,
      ])
    ),
  },
  gelato: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute("Gelato bills no duty: Economy shipping is duty paid with no added customs fees, and on other methods the customer pays customs directly.", EVIDENCE.gelatoCustoms),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "Gelato's Economy shipping is duty paid; its other methods leave duty to the customer.",
        [EVIDENCE.gelatoCustoms]
      )
    ),
  },
  inkthreadable: {
    singleOrigin: "GB",
    vat: resolveInkthreadableVat,
    ruleDuty: resolveInkthreadableDuty,
    reviewedSellerDuty: () => ({ basis: "supplier-rule", ruleId: "inkthreadable-us-export-duty" }),
    buyerImport: resolveInkthreadableBuyerImport,
  },
  merchone: UNREVIEWED_TAX_POLICY,
  printful: {
    vat: outsideTheUs(resolvePrintfulVat),
    reviewedSellerDuty: ({ destination }) => {
      if (destination === "US") {
        return reviewed(
          "included",
          "duty_paid_in_shipping",
          "Printful ships imports to the US duty paid by default, with the cost in shipping.",
          EVIDENCE.printfulDdp
        );
      }
      return billsNoDutyOnAnyRoute(PRINTFUL_NO_DUTY_NOTES[destination], EVIDENCE.printfulDuties);
    },
    buyerImport: onImport(({ destination, goodsValue }) => {
      switch (destination) {
        case "US":
          return exposure("none", null, "Printful ships imports to the US duty paid by default.", [EVIDENCE.printfulDdp]);
        case "GB":
          return resolvePrintfulLowValueImport(
            compareWithLowValueLimit(destination, goodsValue),
            "Printful charges UK VAT at checkout on orders under £135 made outside the UK, unless you account for it under your UK VAT ID. The UK charges no duty.",
            "Printful charges no UK VAT on orders over £135 made outside the UK; your customer pays VAT and duty on delivery.",
            [EVIDENCE.printfulUkVat, EVIDENCE.govUkLowValueGoods]
          );
        case "AU":
          return resolvePrintfulLowValueImport(
            compareWithLowValueLimit(destination, goodsValue),
            "On orders under AUD 1,000, Australia charges no duty. Printful or your marketplace collects GST at checkout.",
            "Australia collects duty and GST from your customer on goods over AUD 1,000.",
            [EVIDENCE.printfulAuGst, EVIDENCE.abfLowValueImports]
          );
        case "CA":
          return exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Your customer pays duty and tax unless you choose optional duty-paid shipping.",
            [EVIDENCE.printfulDuties]
          );
        case "DE":
          return exposure(
            "possible",
            "Your customer may pay the EU's €3 duty per item on delivery.",
            "Printful doesn't collect customs duty, so your customer pays it. The EU charges €3 per item on imports under €150, and over €150 your customer may also pay VAT.",
            [EVIDENCE.printfulDuties, EVIDENCE.printfulEuVat]
          );
        default:
          return exposure("unknown", null, null);
      }
    }),
  },
  printify: {
    vat: outsideTheUs((destination, route) =>
      destination === "DE" &&
      route.crossesCustomsBorder === true &&
      route.origin !== null
        ? vatFact(
            "excluded",
            "Printify bills VAT on top for parcels shipped from outside the EU.",
            [EVIDENCE.printifyIoss]
          )
        : UNKNOWN_VAT
    ),
    ruleDuty: (input, route) =>
      input.destination === "DE" && route.crossesCustomsBorder === true
        ? resolvePrintifyEuDuty(input.dutyPrice)
        : null,
    reviewedSellerDuty: ({ supplierId, destination, providerId }) => {
      if (destination === "DE") return { basis: "supplier-rule", ruleId: PRINTIFY_EU_IMPORT_DUTY.ruleId };
      if (destination === "US" && isPrintifyUsDutyPaidProvider(providerId)) {
        return reviewed("included", "duty_paid_in_shipping", "The provider ships duty paid with no separate duty bill.", EVIDENCE.printifyUsTariffs);
      }
      if (supplierRouteRestriction({ supplierId, destination, providerId: providerId ?? null })) {
        return reviewed("unknown", "provider_us_orders_on_hold", "Printify puts US orders from this provider on hold, so no duty is established.", EVIDENCE.printifyUsTariffs);
      }
      return billsNoDutyOnAnyRoute("Printify bills no import duty for this destination.", EVIDENCE.printifyTaxes);
    },
    buyerImport: onImport(({ destination, providerId }) => {
      if (destination === "US") return isPrintifyUsDutyPaidProvider(providerId)
        ? exposure("none", null, "The provider ships US orders duty paid.", [EVIDENCE.printifyUsTariffs])
        : exposure("unknown", null, null);
      return destination === "DE"
        ? exposure(
            "possible",
            "Your customer may pay carrier handling fees on delivery.",
            "Printify pays the EU duty; customs may still charge handling fees.",
            [EVIDENCE.printifyEuDuty]
          )
        : exposure("possible", CUSTOMER_MAY_PAY, null, [
            EVIDENCE.printifyTaxes,
          ]);
    }),
  },
  printkk: {
    vat: outsideTheUs((destination, route) =>
      destination === "DE" && route.crossesCustomsBorder === true
        ? vatFact("excluded", "PrintKK charges EU VAT at checkout through its own IOSS number.", [EVIDENCE.printkkIoss])
        : UNKNOWN_VAT
    ),
    ruleDuty: (input, route) =>
      input.destination === "DE" && route.crossesCustomsBorder === true
        ? resolvePrintkkEuDuty(input.dutyPrice)
        : null,
    reviewedSellerDuty: ({ destination }) => {
      if (destination === "DE") return { basis: "supplier-rule", ruleId: PRINTKK_EU_IMPORT_DUTY.ruleId };
      if (destination === "US" || destination === "CA") {
        return billsNoDutyOnAnyRoute(
          "PrintKK's checkout adds no duty for this destination, though it lists EU duty on a separate line.",
          EVIDENCE.printkkCheckoutQuotes
        );
      }
      return reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "PrintKK doesn't say who pays import duty outside the EU.",
        EVIDENCE.printkkOrderCharges
      );
    },
    buyerImport: onImport(({ destination }) =>
      destination === "DE"
        ? exposure(
            "none",
            null,
            "PrintKK charges EU VAT and duty at checkout on shipments under €150. It says your customer pays no tax on delivery.",
            [EVIDENCE.printkkIoss, EVIDENCE.printkkEuDuty]
          )
        : exposure("unknown", null, null)
    ),
  },
  prodigi: {
    vat: outsideTheUs(destination =>
      destination === "DE" || destination === "GB"
        ? vatFact(
            "excluded",
            "Prodigi adds VAT on top of its quoted prices.",
            [EVIDENCE.prodigiQuoteApi]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: ({ destination }) => {
      if (destination === "US" || destination === "CA") {
        return billsNoDutyOnAnyRoute(
          "Prodigi leaves duty to the customer.",
          destination === "US" ? EVIDENCE.prodigiUsTariff : EVIDENCE.prodigiCustoms
        );
      }
      return billsNoDutyOnAnyRoute("Prodigi leaves customs fees and import taxes to the end customer.", EVIDENCE.prodigiTaxation);
    },
    buyerImport: onImport(({ destination }, route) => {
      if (destination === "US" && route.origin === "GB") {
        return exposure(
          "possible",
          "Your customer may pay about 10% import duty on delivery.",
          "Prodigi estimates around 10% duty on US orders from its UK labs.",
          [EVIDENCE.prodigiUsTariff]
        );
      }
      if (destination === "US") return exposure("possible", CUSTOMER_MAY_PAY, null, [EVIDENCE.prodigiCustoms]);
      if (destination === "DE") {
        return exposure(
          "possible",
          "Your customer may pay the EU duty and carrier handling fees on delivery.",
          null,
          [EVIDENCE.prodigiEuCustoms]
        );
      }
      return destination === "CA"
        ? exposure("possible", CUSTOMER_MAY_PAY, null, [EVIDENCE.prodigiCustoms])
        : exposure("possible", CUSTOMER_MAY_PAY, null, [EVIDENCE.prodigiTaxation]);
    }),
  },
  subliminator: {
    singleOrigin: "CN",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    ruleDuty: (input, route) =>
      input.destination === "DE" && route.crossesCustomsBorder === true
        ? resolveSubliminatorEuDuty(input.dutyPrice)
        : null,
    reviewedSellerDuty: ({ destination }) => {
      if (destination === "US") {
        return reviewed(
          "included",
          "duty_paid_in_shipping",
          "Subliminator states US tariffs are included in the catalog price.",
          EVIDENCE.subliminatorCustoms
        );
      }
      if (destination === "DE") return { basis: "supplier-rule", ruleId: SUBLIMINATOR_EU_IMPORT_DUTY.ruleId };
      return reviewed(
        "none",
        "supplier_bills_no_duty",
        "Subliminator leaves customs fees to your customer outside the EU and US.",
        EVIDENCE.subliminatorCustoms
      );
    },
    buyerImport: onImport(({ destination }) => {
      if (destination === "US") {
        return exposure("none", null, "US tariffs are included in the catalog price.", [EVIDENCE.subliminatorCustoms]);
      }
      if (destination === "DE") {
        return exposure("none", null, "Subliminator bills you for the EU duty and handling fee up front. It says your customer pays nothing on delivery.", [EVIDENCE.subliminatorEuCustoms]);
      }
      return exposure("possible", CUSTOMER_MAY_PAY, null, [EVIDENCE.subliminatorCustoms]);
    }),
  },
  jetprint: UNREVIEWED_TAX_POLICY,
  printseekers: {
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "excluded",
            "Printseekers adds 21% VAT to product and shipping on EU deliveries unless the seller gives an EU VAT number.",
            [EVIDENCE.printseekersVat, EVIDENCE.printseekersTerms]
          )
        : vatFact("none", "Printseekers charges 0% VAT on deliveries outside the EU.", [EVIDENCE.printseekersVat])
    ),
    reviewedSellerDuty: ({ destination }) =>
      destination === "US"
        ? reviewed(
            "included",
            "duty_paid_in_shipping",
            "Printseekers ships US orders duty paid, with duties and import fees inside its shipping price.",
            EVIDENCE.printseekersTerms,
            true
          )
        : billsNoDutyOnAnyRoute(
            "Printseekers leaves customs duties and import taxes to the customer as importer unless the seller asks it to pay them and add them to the invoice.",
            EVIDENCE.printseekersTerms
          ),
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure("none", null, "Printseekers pays US duties, tariffs and import taxes.", [EVIDENCE.printseekersCustoms])
        : exposure("possible", CUSTOMER_MAY_PAY, null, [EVIDENCE.printseekersTerms, EVIDENCE.printseekersCustoms])
    ),
  },
  tapstitch: UNREVIEWED_TAX_POLICY,
  papello: UNREVIEWED_TAX_POLICY,
  theprintspace: UNREVIEWED_TAX_POLICY,
  printshrimp: {
    vat: outsideTheUs(destination =>
      destination === "GB"
        ? vatFact(
            "excluded",
            "PrintShrimp's public UK pricing table excludes 20% VAT, which is added at checkout.",
            [EVIDENCE.printshrimpGuide, EVIDENCE.printshrimpPricing]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () => UNREVIEWED_DUTY,
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "PrintShrimp's pricing guide states local destination duties are never included in the price.",
        [EVIDENCE.printshrimpGuide]
      )
    ),
  },
  shineon: {
    singleOrigin: "US",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () => UNREVIEWED_DUTY,
    buyerImport: onImport(({ destination }) =>
      destination === "CA"
        ? exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "ShineOn ships Canada Standard delivery duties unpaid and customers pay assessed customs charges.",
            [EVIDENCE.shineonShipping]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Customers pay any customs charges assessed outside US routes.",
            [EVIDENCE.shineonShipping]
          )
    ),
  },
  podpartner: {
    singleOrigin: "CN",
    vat: outsideTheUs(destination => {
      if (destination === "GB" || destination === "DE" || destination === "CA") {
        return vatFact(
          "excluded",
          "PODpartner charges VAT or GST at checkout by destination on top of product and shipping.",
          [EVIDENCE.podpartnerSignedInQuote]
        );
      }
      return fact("GST", "none", "AU quotes showed 0 GST charged at checkout.", [
        EVIDENCE.podpartnerSignedInQuote,
      ]);
    }),
    reviewedSellerDuty: ({ destination }) =>
      destination === "DE"
        ? reviewed(
            "unknown",
            "supplier_duty_unestablished",
            "PODpartner adds a flat $1.70 customs duty fee to DE orders.",
            EVIDENCE.podpartnerSignedInQuote
          )
        : billsNoDutyOnAnyRoute(
            "PODpartner bills no separate import duty for this destination.",
            EVIDENCE.podpartnerSignedInQuote
          ),
    buyerImport: onImport(() =>
      exposure(
        "none",
        null,
        "PODpartner collects applicable checkout tax and DE duty upfront and bills nothing afterwards.",
        [EVIDENCE.podpartnerSignedInQuote]
      )
    ),
  },
  printmelon: {
    singleOrigin: "US",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "Print Melon says the buyer pays customs duties and taxes if they occur and bills the seller none.",
        EVIDENCE.printmelonCustoms
      ),
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure("none", null, "A domestic US order.", [
            EVIDENCE.printmelonCustoms,
          ])
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "The buyer pays customs duties and taxes if they occur; Print Melon states no amount.",
            [EVIDENCE.printmelonCustoms]
          )
    ),
  },
  lumaprints: {
    singleOrigin: "US",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute("Lumaprints ships international orders by USPS, which charges the recipient any customs tax.", EVIDENCE.lumaprintsFaq),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Lumaprints places import duties, taxes, and charges on the recipient; amounts stay unquoted.",
        [EVIDENCE.lumaprintsTerms, EVIDENCE.lumaprintsFaq]
      )
    ),
  },
  podbase: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed("unknown", "supplier_duty_unestablished", "Podbase's terms leave import charges to the seller or the recipient.", EVIDENCE.podbaseTerms),
    buyerImport: onImport(() =>
      exposure("unknown", null, "Podbase's terms leave import charges to the seller or the recipient.", [EVIDENCE.podbaseTerms])
    ),
  },
  printsage: UNREVIEWED_TAX_POLICY,
  fuel: UNREVIEWED_TAX_POLICY,
  dreamship: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "Dreamship ships international parcels DDU; the receiver pays any import duty and tax.",
        EVIDENCE.dreamshipInternational
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Dreamship ships DDU; the receiver may owe import duty and tax on arrival.",
        [EVIDENCE.dreamshipInternational]
      )
    ),
  },
  merchize: {
    vat: outsideTheUs((destination, route) =>
      destination === "DE" && route.origin === "EU"
        ? vatFact(
            "excluded",
            "Merchize charges 19% VAT automatically on EU-made orders to Germany.",
            [EVIDENCE.merchizeShippingCountries]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () => UNREVIEWED_DUTY,
    buyerImport: onImport(({ destination }, route) =>
      route.origin === "VN" &&
      (destination === "AU" ||
        destination === "CA" ||
        destination === "GB" ||
        destination === "US")
        ? exposure(
            "none",
            null,
            "Merchize ships Vietnam-made orders to AU, CA, GB, and US duties paid.",
            [EVIDENCE.merchizeShippingCountries]
          )
        : exposure("unknown", null, null, [
            EVIDENCE.merchizeShippingCountries,
            EVIDENCE.merchizeEuDuty,
          ])
    ),
  },
  gearment: {
    singleOrigin: "US",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () => UNREVIEWED_DUTY,
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Gearment says recipients may owe customs fees, duties or taxes.",
        [EVIDENCE.gearmentTax]
      )
    ),
  },
  artofwhere: UNREVIEWED_TAX_POLICY,
  teelaunch: UNREVIEWED_TAX_POLICY,
  ogo: UNREVIEWED_TAX_POLICY,
  peaprint: UNREVIEWED_TAX_POLICY,
  yoycol: {
    vat: outsideTheUs((destination, route) =>
      destination === "DE" && route.crossesCustomsBorder === true
        ? vatFact(
            "excluded",
            "Yoycol bills destination-rate VAT on the product subtotal for EU parcels it clears under its IOSS number.",
            [EVIDENCE.yoycolIoss]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Yoycol states destination duties and taxes may still apply and publishes no seller-billed duty rule.",
        EVIDENCE.yoycolGlobalShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Yoycol says destination duties and taxes may still apply.",
        [EVIDENCE.yoycolGlobalShipping]
      )
    ),
  },
  shirtee: UNREVIEWED_TAX_POLICY,
  snuggle: UNREVIEWED_TAX_POLICY,
  artsycouture: UNREVIEWED_TAX_POLICY,
  twofifteen: {
    singleOrigin: "GB",
    vat: outsideTheUs(destination =>
      destination === "GB"
        ? vatFact(
            "excluded",
            "Two Fifteen's prices exclude UK VAT: 20%, or 0% on children's clothing.",
            [EVIDENCE.twofifteenTerms]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: ({ destination }) =>
      destination === "US"
        ? reviewed(
            "unknown",
            "supplier_duty_unestablished",
            "Royal Mail prepays US import duty and invoices the sender; Two Fifteen doesn't say whether it passes that on.",
            EVIDENCE.royalMailUsaPddp
          )
        : billsNoDutyOnAnyRoute(
            "Two Fifteen is not responsible for customs fees charged in the destination country.",
            EVIDENCE.twofifteenCustoms
          ),
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure(
            "unknown",
            null,
            "Royal Mail prepays US import duty for business senders; Two Fifteen doesn't publish US duty terms.",
            [EVIDENCE.royalMailUsaPddp, EVIDENCE.twofifteenRateCard]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Two Fifteen ships from the UK by Royal Mail and leaves destination customs fees to the recipient.",
            [EVIDENCE.twofifteenCustoms]
          )
    ),
  },
  printoteca: UNREVIEWED_TAX_POLICY,
  interestprint: UNREVIEWED_TAX_POLICY,
  finerworks: UNREVIEWED_TAX_POLICY,
  artsadd: UNREVIEWED_TAX_POLICY,
  duplium: UNREVIEWED_TAX_POLICY,
  shirtigo: UNREVIEWED_TAX_POLICY,
  contrado: UNREVIEWED_TAX_POLICY,
  gooten: UNREVIEWED_TAX_POLICY,
  printedmint: UNREVIEWED_TAX_POLICY,
  gearlaunch: UNREVIEWED_TAX_POLICY,
  printeers: UNREVIEWED_TAX_POLICY,
  teemill: UNREVIEWED_TAX_POLICY,
  mia: UNREVIEWED_TAX_POLICY,
  simpleprint: UNREVIEWED_TAX_POLICY,
  inkedjoy: UNREVIEWED_TAX_POLICY,
  tpop: UNREVIEWED_TAX_POLICY,
  scalablepress: UNREVIEWED_TAX_POLICY,
  ecomerch: UNREVIEWED_TAX_POLICY,
  printdoors: UNREVIEWED_TAX_POLICY,
  tshirtgang: UNREVIEWED_TAX_POLICY,
  printdropper: UNREVIEWED_TAX_POLICY,
  aop: UNREVIEWED_TAX_POLICY,
  promio: UNREVIEWED_TAX_POLICY,
  kincustom: UNREVIEWED_TAX_POLICY,
  burgerprints: UNREVIEWED_TAX_POLICY,
  printy6: UNREVIEWED_TAX_POLICY,
  printegy: UNREVIEWED_TAX_POLICY,
  printedsimply: UNREVIEWED_TAX_POLICY,
  ownprint: UNREVIEWED_TAX_POLICY,
  lulu: UNREVIEWED_TAX_POLICY,
  ninjapod: UNREVIEWED_TAX_POLICY,
  oneprint: UNREVIEWED_TAX_POLICY,
  candlebuilders: UNREVIEWED_TAX_POLICY,
  instafreshener: UNREVIEWED_TAX_POLICY,
  marketprint: UNREVIEWED_TAX_POLICY,
  muzefab: UNREVIEWED_TAX_POLICY,
  styriashirts: UNREVIEWED_TAX_POLICY,
  sellfy: UNREVIEWED_TAX_POLICY,
  bookvault: UNREVIEWED_TAX_POLICY,
  pixels: UNREVIEWED_TAX_POLICY,
  digitalondemand: UNREVIEWED_TAX_POLICY,
  printrove: UNREVIEWED_TAX_POLICY,
  treatpod: UNREVIEWED_TAX_POLICY,
  makeplayingcards: UNREVIEWED_TAX_POLICY,
  dubow: UNREVIEWED_TAX_POLICY,
  taylor: UNREVIEWED_TAX_POLICY,
  backstoryprints: UNREVIEWED_TAX_POLICY,
  neatopod: UNREVIEWED_TAX_POLICY,
  jumbodtg: UNREVIEWED_TAX_POLICY,
  casestry: UNREVIEWED_TAX_POLICY,
  digitalab: UNREVIEWED_TAX_POLICY,
  universalpod: UNREVIEWED_TAX_POLICY,
  picthegift: UNREVIEWED_TAX_POLICY,
  printops: UNREVIEWED_TAX_POLICY,
  printway: UNREVIEWED_TAX_POLICY,
  woyc: UNREVIEWED_TAX_POLICY,
  decoplate: UNREVIEWED_TAX_POLICY,
  hoplix: UNREVIEWED_TAX_POLICY,
  bonfire: UNREVIEWED_TAX_POLICY,
};

const reviewedTaxPolicyFor = createClosedStringLookup(SUPPLIER_TAX_POLICIES);
const taxPolicyFor = (supplierId: string): SupplierTaxPolicy =>
  reviewedTaxPolicyFor(supplierId) ?? UNREVIEWED_TAX_POLICY;

export function resolveReviewedSellerDuty(input: ReviewedSellerDutyInput): ReviewedSellerDuty {
  return taxPolicyFor(input.supplierId).reviewedSellerDuty(input);
}

export function resolveOfferTaxTreatment(
  input: OfferTaxTreatmentInput
): OfferTaxTreatment {
  const route = resolveOfferRoute(input);
  return {
    route,
    vat: taxPolicyFor(input.supplierId).vat(input.destination, route),
    salesTax: input.destination === "US"
      ? fact("sales tax", "unknown", "Catalog and shipping quotes do not establish state-specific sales tax or account exemptions.")
      : fact("sales tax", "none", null),
    duty: resolveDuty(input, route),
    buyerImport: taxPolicyFor(input.supplierId).buyerImport(input, route),
  };
}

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
  if (excluded.length > 0) sentences.push(`Excludes ${excluded.join(" and ")}.`);
  if (included.length > 0) sentences.push(`Includes ${included.join(" and ")}.`);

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
  const disclosure: { -readonly [Key in keyof TaxDisclosure]: TaxDisclosure[Key] } = {
    warning,
    source,
  };
  if (sentences.length > 0) disclosure.summary = sentences.join(" ");
  return disclosure;
}

