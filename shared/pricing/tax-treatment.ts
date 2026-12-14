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
  teelaunchTerms: {
    id: "teelaunch-terms-of-use",
    label: "Teelaunch Terms of Use (prices exclusive of taxes)",
    url: "https://teelaunch.com/terms-of-use/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  teelaunchInternational: {
    id: "teelaunch-international-shipping-guide",
    label: "Teelaunch International Shipping Guide",
    url: "https://docs.teelaunch.com/hc/en-us/articles/4413281887380-international-shipping-guide",
    observedAt: "2026-12-13",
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
  jetprintTax: {
    id: "jetprint-tax",
    label: "JetPrint customs declarations and recipient tax",
    url: "https://help.jetprintapp.com/en/articles/9439258-will-my-recipient-got-tax-charged",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  jetprintIoss: {
    id: "jetprint-ioss",
    label: "JetPrint EU IOSS and seller-billed VAT",
    url: "https://help.jetprintapp.com/en/articles/9765306-how-does-ioss-work-at-jetprint",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  jetprintRemoteAreas: {
    id: "jetprint-remote-areas",
    label: "JetPrint remote-area shipping surcharge notice",
    url: "https://help.jetprintapp.com/en/articles/9964837-the-recipient-address-is-a-remote-area",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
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
  tapstitchShippingFaq: {
    id: "tapstitch-shipping-faq",
    label: "Tapstitch shipping and customs FAQ",
    url: "https://www.tapstitch.com/shipping",
    observedAt: "2026-12-11",
    kind: "supplier-doc",
  },
  tapstitchDdpDap: {
    id: "tapstitch-ddp-dap",
    label: "Tapstitch DDP and DAP shipping",
    url: "https://www.tapstitch.com/help-center/faq/detail/Understanding-DDP-and-DAP-Shipping",
    observedAt: "2026-12-11",
    kind: "supplier-doc",
  },
  tapstitchTariffs: {
    id: "tapstitch-us-tariffs",
    label: "Tapstitch US tariff pre-collection notice",
    url: "https://www.tapstitch.com/help-center/notifications/detail/tariffs",
    observedAt: "2026-12-11",
    kind: "supplier-doc",
    stale: true,
  },
  teemillPricingPage: {
    id: "teemill-pricing-page",
    label: "Teemill integration pricing (GBP inc. UK VAT)",
    url: "https://teemill.com/integrations/pricing/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  teemillShippingGuide: {
    id: "teemill-shipping-guide",
    label: "Teemill international shipping and fulfilment guide",
    url: "https://teemill.com/blog/international-shipping-and-fulfilment/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  papelloTaxation: {
    id: "papello-taxation-duties",
    label: "Papello taxation and duties",
    url: "https://papello.com/help/articles/taxation-duties",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  papelloUsTariffs: {
    id: "papello-us-tariffs",
    label: "Papello US tariffs and duties (PDDP)",
    url: "https://papello.com/help/articles/understanding-us-tariffs-duties",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  papelloEuCustoms: {
    id: "papello-eu-customs",
    label: "Papello EU customs changes July 2026",
    url: "https://papello.com/help/articles/eu-customs-changes-july-2026",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  papelloEtsyIoss: {
    id: "papello-etsy-ioss",
    label: "Papello Etsy IOSS numbers for UK to EU orders",
    url: "https://papello.com/help/articles/etsy-ioss-numbers-for-uk-to-eu-orders",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  papelloTerms: {
    id: "papello-terms",
    label: "Papello terms and conditions",
    url: "https://papello.com/terms-conditions",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  contradoCalculator: {
    id: "contrado-dropship-calculator",
    label: "Contrado dropshipping profit calculator (regional VAT and pricing)",
    url: "https://www.contrado.co.uk/dropshipping-profit-calculator",
    observedAt: "2026-12-13",
    kind: "quote-data",
  },
  contradoShipping: {
    id: "contrado-production-shipping",
    label: "Contrado production, shipping and customs duties",
    url: "https://www.contrado.co.uk/production-and-shipping",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  theprintspaceVat: {
    id: "theprintspace-vat",
    label: "Creativehub VAT and tax on dropship orders",
    url: "https://creativehub.io/help/how-does-vat-work-on-creativehub/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  theprintspaceBorder: {
    id: "theprintspace-border",
    label: "theprintspace dropshipping fulfilment locations and customs",
    url: "https://www.theprintspace.co.uk/art-dropshipping/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  theprintspaceDdp: {
    id: "theprintspace-ddp",
    label: "Creativehub optional DDP for international orders",
    url: "https://creativehub.io/help/what-is-ddp-delivered-duty-paid/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shirtigoCustoms: {
    id: "shirtigo-customs",
    label: "Shirtigo non-EU DAP customs and import charges",
    url: "https://helpcenter.shirtigo.de/faq/versand/internationaler-versand/welche-kosten-entstehen-dem-empfaenger-beim-versand-ins-nicht-europaeische-ausland/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shirtigoVat: {
    id: "shirtigo-vat",
    label: "Shirtigo VAT calculation on print-on-demand orders",
    url: "https://helpcenter.shirtigo.de/faq/konto-buchhaltung/steuern-konto-buchhaltung/wie-wird-die-umsatzsteuer-vat-auf-bestellungen-berechnet/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shirtigoPricing: {
    id: "shirtigo-pricing",
    label: "Shirtigo Cockpit net and gross pricing table",
    url: "https://cockpit.shirtigo.com/en/pricing",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  fuelTerms: {
    id: "fuel-terms",
    label: "Fuel Terms of Service Section 7 (Taxes)",
    url: "https://www.getfuelpod.com/terms-of-service",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  fuelEuUkVat: {
    id: "fuel-eu-uk-vat",
    label: "Fuel EU and UK VAT guide",
    url: "https://help.getfuelpod.com/en/articles/5410264-eu-and-uk-vat",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  fuelUsStateTax: {
    id: "fuel-us-state-tax",
    label: "Fuel US State Tax FAQ",
    url: "https://help.getfuelpod.com/en/articles/6194374-us-state-tax-faq",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printedmintTerms: {
    id: "printedmint-terms",
    label: "Printed Mint Terms of Service (orders, payment, and international customs)",
    url: "https://printedmint.com/terms",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printedmintWorldwide: {
    id: "printedmint-worldwide",
    label: "Printed Mint worldwide shipping and VAT notes",
    url: "https://help.printedmint.com/hc/en-us/articles/8994196088468-Do-you-ship-worldwide",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  ninjapodTerms: {
    id: "ninjapod-terms",
    label: "NinjaPOD Merchant Terms of Service (§11.7 customs and duties, §15 taxes)",
    url: "https://ninjaprintondemand.com/policies/terms-of-service",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  gootenPaymentTaxes: {
    id: "gooten-payment-taxes",
    label: "Gooten payment, pricing, and taxes",
    url: "https://help.gooten.com/hc/en-us/articles/360047739271-Payment-pricing-and-taxes",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  gootenVat: {
    id: "gooten-vat",
    label: "Gooten VAT guide",
    url: "https://help.gooten.com/hc/en-us/articles/4403643473435-What-is-VAT-and-what-changes",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  tpopVat: {
    id: "tpop-vat",
    label: "TPOP VAT policy",
    url: "https://www.tpop.com/en/page/vat",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  tpopCustoms: {
    id: "tpop-customs",
    label: "TPOP customs fees",
    url: "https://help.tpop.com/en/impression-a-la-demande/delivery-and-shipping/customs-fees",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printeersVat: {
    id: "printeers-vat",
    label: "Printeers VAT policy",
    url: "https://printeers.com/support/billing/do-i-have-to-pay-vat",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printeersCustoms: {
    id: "printeers-customs",
    label: "Printeers customs, duties and import fees",
    url: "https://printeers.com/support/shipping/customs-duties-and-import-fees",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  interestprintHelp: {
    id: "interestprint-help-customs",
    label: "InterestPrint Help Center: Customs Taxes and Duties",
    url: "https://www.interestprint.com/help",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  interestprintFaq: {
    id: "interestprint-faq-customs",
    label: "InterestPrint FAQ: international customs taxes",
    url: "https://www.interestprint.com/help/faq",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  artsaddCustoms: {
    id: "artsadd-customs",
    label: "ArtsAdd customs, taxes and duties policy",
    url: "https://www.artsadd.com/article?customstaxesandduties",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  finerworksShipping: {
    id: "finerworks-shipping",
    label: "FinerWorks Shipping Rates (international import duties and taxes)",
    url: "https://finerworks.com/shipping.aspx",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  finerworksFaqs: {
    id: "finerworks-faqs",
    label: "FinerWorks FAQs (Texas sales tax and VAT collection)",
    url: "https://support.finerworks.com/faqs/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  snuggleShipping: {
    id: "snuggle-shipping",
    label: "Snuggle Partners shipping and delivery tariffs",
    url: "https://snugglepartners.co.uk/shipping-and-delivery",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  snuggleTerms: {
    id: "snuggle-terms",
    label: "Snuggle Partners terms and conditions",
    url: "https://snugglepartners.co.uk/terms-and-conditions",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printsagePod: {
    id: "printsage-pod",
    label: "ShipSage Print on Demand overview (US fulfillment centers)",
    url: "https://shipsage.com/print-on-demand/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  artofwhereTaxes: {
    id: "artofwhere-taxes",
    label: "Art of Where Help Center: Will I be charged taxes?",
    url: "https://artofwhere.zendesk.com/hc/en-us/articles/37892200403351-Will-I-be-charged-taxes",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  artofwhereTariffs: {
    id: "artofwhere-tariffs",
    label: "Art of Where Help Center: Tariffs on US-bound orders",
    url: "https://artofwhere.zendesk.com/hc/en-us/articles/44980454175383-What-is-the-current-status-of-tariffs-on-US-bound-orders",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  artofwhereTerms: {
    id: "artofwhere-terms",
    label: "Art of Where Terms of Service (customs fees and duties)",
    url: "https://artofwhere.com/info/terms-of-service",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  dupliumStorefrontTerms: {
    id: "duplium-storefront-terms",
    label: "PrintMerch4u terms of service (taxes, customs, and import charges)",
    url: "https://printmerch4u.com/policies/terms-of-service",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  dupliumCorporateTerms: {
    id: "duplium-corporate-terms",
    label: "Duplium Corporation terms and conditions",
    url: "https://www.duplium.com/terms-and-conditions/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  peaprintEuTax: {
    id: "peaprint-eu-taxes",
    label: "Peaprint EU taxes and IOSS guide",
    url: "https://peaprint.com/help/taxes-and-fees-in-eu-countries",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  peaprintCustoms: {
    id: "peaprint-customs-outside-eu-us",
    label: "Peaprint customs charges outside the EU or US",
    url: "https://peaprint.com/help/are-there-any-customs-charges-for-orders-shipped-outside-the-eu-or-the-us",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  artsycoutureSalesTax: {
    id: "artsycouture-sales-tax",
    label: "Artsy Couture Sales Tax Exemption Status (Avalara US sales tax)",
    url: "https://artsycouture.zendesk.com/hc/en-us/articles/11786652762267-Sales-Tax-Exemption-Status",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  artsycoutureInternationalDuties: {
    id: "artsycouture-international-duties",
    label: "Artsy Couture Duties and Taxes for International Orders",
    url: "https://artsycouture.zendesk.com/hc/en-us/articles/360048577694-Duties-and-Taxes-for-International-Orders",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shineonGermanyDdp: {
    id: "shineon-germany-ddp",
    label: "ShineOn selling and shipping to Germany (DHL DDP)",
    url: "https://teamshineon.zendesk.com/hc/en-us/articles/10281155089297-Selling-Shipping-to-Germany",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shineonUkVat: {
    id: "shineon-uk-vat",
    label: "ShineOn UK VAT regulations (DDU)",
    url: "https://teamshineon.zendesk.com/hc/en-us/articles/10281883985809-UK-VAT-Regulations",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shirteeVat: {
    id: "shirtee-vat-policy",
    label: "Shirtee.Cloud VAT application FAQ",
    url: "https://shirtee.cloud/how-will-vat-apply-to-orders/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  shirteeShipping: {
    id: "shirtee-shipping-customs",
    label: "Shirtee.Cloud shipping and customs information",
    url: "https://shirtee.cloud/shipping/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  ogoGstFaq: {
    id: "ogo-gst-faq",
    label: "OGO Help Centre GST and AUD billing policy",
    url: "https://help.ogo.com.au/article/193-do-your-prices-include-gst",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  ogoInternationalShipping: {
    id: "ogo-international-shipping",
    label: "OGO Help Centre international shipping policy",
    url: "https://help.ogo.com.au/article/110-do-you-ship-internationally",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printotecaTerms: {
    id: "printoteca-terms",
    label: "Printoteca Terms and Conditions (RON ex-VAT, foreign VAT note)",
    url: "https://printoteca.ro/terms-and-conditions",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printotecaShipping: {
    id: "printoteca-shipping",
    label: "Printoteca Livrare (Bucharest workshop, EU shipping & unconfirmed non-EU POD)",
    url: "https://printoteca.ro/livrare",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  gearlaunchFaq: {
    id: "gearlaunch-faq",
    label: "GearLaunch FAQ (customs, duties, and taxes)",
    url: "https://www.gearlaunch.com/resources/faq",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  ecomerchShipping: {
    id: "ecomerch-shipping",
    label: "Eco Merch shipping methods (UK origin and international duties)",
    url: "https://ecomerch.com/shipping-methods",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  tshirtgangFaqTax: {
    id: "tshirtgang-faq-tax",
    label: "T-Shirt Gang FAQ (Canadian GST/HST tax and international customs)",
    url: "https://www.tshirtgang.com/faq#is_tax_charged_on_my_orders",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  burgerprintsEuVat: {
    id: "burgerprints-eu-vat",
    label: "BurgerPrints Help Center (IOSS, EU VAT, and July 2026 EU customs duty)",
    url: "https://help.burgerprints.com/docs/billing-and-taxes/ioss-and-vat/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  burgerprintsFulfillmentPolicy: {
    id: "burgerprints-fulfillment-policy",
    label: "BurgerPrints Fulfillment Policy (regional facility shipping & customs)",
    url: "https://burgerprints.com/fulfillment-policy/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printegyAgb: {
    id: "printegy-agb",
    label: "Printegy General Terms and Conditions (AGB § 6 net EUR ex-VAT)",
    url: "https://printegy.de/terms-and-conditions",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printegyShipping: {
    id: "printegy-shipping",
    label: "Printegy shipping rates, delivery windows, and US suspension notice",
    url: "https://printegy.de/versandtarife-und-lieferzeiten",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printegyCommercialInvoice: {
    id: "printegy-commercial-invoice",
    label: "Printegy Help Center (commercial invoice rule for non-EU orders >= 1 kg)",
    url: "https://printegy.de/how-can-we-help/zahlung/abrechnung/warum-sollen-fuer-manche-bestellungen-handelsrechnungen-hochgeladen-werden",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  simpleprintInternationalShipping: {
    id: "simpleprint-help-international",
    label:
      "SimplePrint Help Center (California in-house production and international customs)",
    url: "https://help.simpleprint.com/support/solutions/articles/43000763258-do-you-ship-internationally-",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printedsimplyShipping: {
    id: "printedsimply-shipping-policy",
    label: "PrintedSimply Shipping Policy (US-only plant shipping and checkout sales tax)",
    url: "https://printedsimply.com/shipping",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printedsimplyPricing: {
    id: "printedsimply-pricing-policy",
    label: "PrintedSimply Pricing (US-only shipping; non-US refused 422 destination_unavailable)",
    url: "https://printedsimply.com/pricing",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  printdoorsIoss: {
    id: "printdoors-ioss",
    label: "PrintDoors signed-in IOSS/VAT settings and public logistics notes",
    url: "https://www.printdoors.com/personal_center/iossnumber",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  aopReturnPolicy: {
    id: "aop-return-policy",
    label: "AOP+ Policy for Replacement, Exchange, Refund, and Order Updates (customs & duties exclusion)",
    url: "https://aopplus.freshdesk.com/support/solutions/articles/77000262742-aop-policy-for-replacement-exchange-refund-and-order-updates",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  aopHelloIoss: {
    id: "aop-hello-ioss",
    label: "AOP+ HELLO IOSS! (seller tax responsibility & optional IOSS pass-through in app Profile)",
    url: "https://aop.plus/blog/hello-ioss/",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  ownprintVat: {
    id: "ownprint-vat-guide",
    label: "Ownprint European VAT guide (net EUR prices, EU reverse charge, 21% Dutch VAT, 0% export)",
    url: "https://www.ownprint.co/blog/vat-print-on-demand-europe",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
  },
  ownprintFaq: {
    id: "ownprint-faq-tax-customs",
    label: "Ownprint FAQ (Montclair US & Rotterdam NL local fulfillment vs non-US/EU customs)",
    url: "https://www.ownprint.co/faq",
    observedAt: "2026-12-13",
    kind: "supplier-doc",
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
  jetprint: {
    singleOrigin: "CN",
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "unknown",
            "For EU orders up to €150, JetPrint clears customs under its own IOSS ID unless you provide yours, and says it may bill you VAT on production and shipping costs without publishing a fixed checkout rate.",
            [EVIDENCE.jetprintIoss, EVIDENCE.jetprintTax]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "All JetPrint orders ship from China. JetPrint says it declares lower customs values to avoid or reduce VAT (not guaranteed), uses its IOSS ID for EU orders unless you supply one (and may bill you VAT on production and shipping), and may charge additional remote-area shipping surcharges after ordering; no fixed duty rate or DDP guarantee is published.",
        EVIDENCE.jetprintTax
      ),
    buyerImport: onImport(({ destination }) =>
      destination === "DE"
        ? exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "JetPrint clears EU orders under its IOSS ID unless you supply yours and submits lower declared values, but states tax avoidance is not guaranteed and Express EU parcels carry higher VAT risk.",
            [EVIDENCE.jetprintTax, EVIDENCE.jetprintIoss]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "JetPrint ships from China and submits lower declared customs values, but states customs charges are not 100% guaranteed to be avoided and local customs or couriers may levy duties or taxes.",
            [EVIDENCE.jetprintTax, EVIDENCE.jetprintRemoteAreas]
          )
    ),
  },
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
  tapstitch: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: ({ destination }) =>
      destination === "US"
        ? reviewed(
            "included",
            "duty_paid_in_shipping",
            "Tapstitch's Shipping FAQ says customs duties and import-related fees for US deliveries are covered by Tapstitch, and its tariff notice pre-collects part of China-to-US duty at checkout (separate Import Fee line) with Tapstitch handling clearance.",
            EVIDENCE.tapstitchShippingFaq,
            true
          )
        : reviewed(
            "unknown",
            "supplier_duty_unestablished",
            "Tapstitch's Shipping FAQ says non-US duty-paid cover is 'usually' the case except remote areas, with no fixed list; its DDP/DAP guide says terms vary by channel and destination and must be checked at checkout, and its Terms treat the merchant as importer of record.",
            EVIDENCE.tapstitchShippingFaq
          ),
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure(
            "unknown",
            null,
            "Tapstitch's Shipping FAQ says US customs are covered by Tapstitch, but its DDP/DAP guide says terms vary by service and DDP display is for US International Express at checkout; check checkout before promising duty-free delivery.",
            [EVIDENCE.tapstitchShippingFaq, EVIDENCE.tapstitchDdpDap]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "For non-US destinations Tapstitch says duty-paid cover is 'usually' the case except remote areas may pay on delivery, and non-DDP duties are the customer's responsibility.",
            [EVIDENCE.tapstitchShippingFaq, EVIDENCE.tapstitchDdpDap]
          )
    ),
  },
  papello: {
    singleOrigin: "GB",
    vat: outsideTheUs(destination =>
      destination === "GB"
        ? vatFact(
            "excluded",
            "Papello catalog prices exclude VAT; 20% UK VAT is calculated on UK invoices.",
            [EVIDENCE.papelloTaxation]
          )
        : vatFact(
            "unknown",
            "Papello catalog prices exclude tax and VAT is calculated at checkout by seller location, destination and VAT registration; anonymous quotes itemise GB VAT on exports.",
            [EVIDENCE.papelloTaxation]
          )
    ),
    reviewedSellerDuty: ({ destination }) => {
      if (destination === "US") {
        return reviewed(
          "unknown",
          "supplier_duty_unestablished",
          "Papello pre-collects US tariffs and Royal Mail PDDP handling per SKU via its Landed Cost Calculator; rely on the stored quote duty line.",
          EVIDENCE.papelloUsTariffs
        );
      }
      if (destination === "DE") {
        return reviewed(
          "unknown",
          "supplier_duty_unestablished",
          "Papello bills the July 2026 temporary flat €3 per-item EU import duty at checkout; rely on the stored quote duty line.",
          EVIDENCE.papelloEuCustoms
        );
      }
      return reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Papello's public quotes return no tariff data for Canada or Australia, and international buyers remain responsible for customs charges under Papello's terms.",
        EVIDENCE.papelloTerms
      );
    },
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure(
            "none",
            null,
            "Papello ships US orders via Royal Mail PDDP (Pre-Declared Duties Paid) and bills estimated tariffs at checkout.",
            [EVIDENCE.papelloUsTariffs]
          )
        : destination === "DE"
          ? exposure(
              "possible",
              CUSTOMER_MAY_PAY,
              "Papello bills the temporary €3 EU import duty at checkout and passes Etsy IOSS automatically on Etsy orders under €150; non-Etsy shipments without an IOSS number may owe import VAT on delivery.",
              [EVIDENCE.papelloEuCustoms, EVIDENCE.papelloEtsyIoss]
            )
          : exposure(
              "possible",
              CUSTOMER_MAY_PAY,
              "Papello quotes no tariff data for Canada or Australia and treats international import charges as the customer's responsibility.",
              [EVIDENCE.papelloTerms]
            )
    ),
  },
  theprintspace: {
    vat: outsideTheUs(destination => {
      if (destination === "GB") {
        return vatFact(
          "excluded",
          "theprintspace tariff prices exclude VAT. UK deliveries always incur 20% UK VAT (Printspace Studios Limited GB 913 1746 40).",
          [EVIDENCE.theprintspaceVat]
        );
      }
      if (destination === "DE") {
        return vatFact(
          "excluded",
          "theprintspace tariff prices exclude VAT. EU deliveries incur 19% German VAT (theprintspace GmbH DE273158335) unless you supply a valid EU VAT number for reverse charge.",
          [EVIDENCE.theprintspaceVat]
        );
      }
      return vatFact(
        "none",
        "theprintspace charges 0% UK/EU VAT on fulfillment invoices delivered outside the UK and EU.",
        [EVIDENCE.theprintspaceVat]
      );
    }),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "theprintspace ships cross-border orders DAP by default unless you enable optional DDP per country in Settings -> Fulfilment (CA, AU, NO, NZ, CH, IS, MX), which bills import duty, GST, and a £6.24 / €7.11 / $7.49 courier handling fee.",
        EVIDENCE.theprintspaceDdp
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "theprintspace ships cross-border orders DAP by default, so your customer may pay import duty and GST on delivery unless you enable optional DDP per country (adds duty, GST, and a £6.24 / €7.11 / $7.49 handling fee).",
        [EVIDENCE.theprintspaceDdp, EVIDENCE.theprintspaceBorder]
      )
    ),
  },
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
    vat: outsideTheUs(destination => {
      if (destination === "GB") {
        return vatFact(
          "none",
          "ShineOn does not collect UK VAT on seller sales; the merchant is UK importer of record.",
          [EVIDENCE.shineonUkVat]
        );
      }
      if (destination === "DE") {
        return vatFact(
          "excluded",
          "Germany Standard orders bill prepaid 19% German import VAT (+ 2% DHL fee) on the seller invoice separately from base prices.",
          [EVIDENCE.shineonGermanyDdp]
        );
      }
      return UNKNOWN_VAT;
    }),
    reviewedSellerDuty: () => UNREVIEWED_DUTY,
    buyerImport: onImport(({ destination }) => {
      if (destination === "DE") {
        return exposure(
          "none",
          null,
          "As of December 7, 2026, Germany Standard orders ship DHL DDP with duties and 19% import VAT prepaid by the seller (FedEx Priority remains DDU).",
          [EVIDENCE.shineonGermanyDdp, EVIDENCE.shineonShipping]
        );
      }
      if (destination === "CA") {
        return exposure(
          "possible",
          CUSTOMER_MAY_PAY,
          "ShineOn ships Canada Standard delivery duties unpaid and customers pay assessed customs charges.",
          [EVIDENCE.shineonShipping]
        );
      }
      if (destination === "GB") {
        return exposure(
          "possible",
          CUSTOMER_MAY_PAY,
          "ShineOn ships UK orders DDU; the carrier collects any applicable import VAT, customs duties and clearance fees from the recipient.",
          [EVIDENCE.shineonUkVat, EVIDENCE.shineonShipping]
        );
      }
      return exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Customers pay any customs charges assessed outside US and Germany Standard DDP routes.",
        [EVIDENCE.shineonShipping]
      );
    }),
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
  printsage: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "PrintSage operates US fulfillment centers via ShipSage and publishes no international shipping or cross-border import duty policy for non-US destinations.",
        EVIDENCE.printsagePod
      ),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "PrintSage documents US domestic fulfillment only and publishes no international duty or import-tax policy.",
        [EVIDENCE.printsagePod]
      )
    ),
  },
  fuel: {
    vat: outsideTheUs(destination =>
      destination === "GB" || destination === "DE"
        ? vatFact(
            "excluded",
            "Fuel does not collect EU or UK VAT; sellers must register for EU IOSS or UK VAT and include their number on packages.",
            [EVIDENCE.fuelEuUkVat, EVIDENCE.fuelTerms]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Fuel publishes no Delivered Duty Paid service and bills no seller-side import duty in its workbook; per-SKU ship-from origin is unconfirmed across its US Kornit plants and listed overseas sourcing.",
        EVIDENCE.fuelEuUkVat
      ),
    buyerImport: onImport(({ destination }) =>
      destination === "GB" || destination === "DE"
        ? exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Fuel does not collect EU or UK VAT and warns parcels without IOSS or UK VAT details may face customs delays and recipient-paid VAT and handling fees.",
            [EVIDENCE.fuelEuUkVat, EVIDENCE.fuelTerms]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Fuel ships international parcels without published DDP coverage, leaving import taxes or customs charges to the recipient.",
            [EVIDENCE.fuelTerms, EVIDENCE.fuelEuUkVat]
          )
    ),
  },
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
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Gearment says buyers pay destination import duties and taxes and charges an unpublished EU fee when IOSS is omitted; no seller-billed duty tariff is published.",
        EVIDENCE.gearmentTax
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Gearment says recipients may owe customs fees, duties or taxes.",
        [EVIDENCE.gearmentTax]
      )
    ),
  },
  artofwhere: {
    singleOrigin: "CA",
    vat: outsideTheUs(destination =>
      destination === "CA"
        ? fact(
            "sales tax",
            "excluded",
            "Art of Where charges Canadian federal and provincial taxes (GST/HST/QST) according to the delivery province unless an eligible business tax exemption is registered.",
            [EVIDENCE.artofwhereTaxes]
          )
        : destination === "GB" || destination === "DE"
          ? vatFact(
              "excluded",
              "Art of Where applies VAT to orders shipped to the EU and UK where required by law unless an eligible business tax exemption is registered.",
              [EVIDENCE.artofwhereTaxes]
            )
          : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Art of Where manufactures in Montreal and publishes a SKU-level US tariff schedule (0%, 17.5%, 26.5%, or 50%), while its Terms of Service exclude customs fees and import duties from Art of Where's responsibility; live checkout tariff billing remains unexercised.",
        EVIDENCE.artofwhereTariffs
      ),
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Art of Where publishes US tariffs of 0% on most Montreal cut-and-sew items, 17.5% on patch caps, 26.5% on placement-print premade apparel, and 50% on listed items; Terms state customs fees and import duties are not Art of Where's responsibility.",
            [EVIDENCE.artofwhereTariffs, EVIDENCE.artofwhereTerms]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Art of Where ships internationally from Montreal and states under its Terms of Service that customs fees and import duties are not Art of Where's responsibility.",
            [EVIDENCE.artofwhereTerms]
          )
    ),
  },
  teelaunch: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Teelaunch states posted prices exclude taxes and publishes no import-duty or VAT collection policy for cross-border orders.",
        EVIDENCE.teelaunchTerms
      ),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "Teelaunch publishes no import-duty or VAT collection policy for cross-border orders.",
        [EVIDENCE.teelaunchTerms, EVIDENCE.teelaunchInternational]
      )
    ),
  },
  ogo: {
    singleOrigin: "AU",
    vat: outsideTheUs(destination =>
      destination === "AU"
        ? vatFact(
            "included",
            "OGO states advertised product, printing, and shipping prices are inclusive of Australian GST and invoiced in AUD.",
            [EVIDENCE.ogoGstFaq]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "OGO prints in Melbourne, Australia and publishes no cross-border seller import-duty or DDP billing rule for international destinations.",
        EVIDENCE.ogoInternationalShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "OGO states advertised AUD prices include Australian GST without publishing export GST zero-rating or buyer customs/import-charge rules for international shipments.",
        [EVIDENCE.ogoGstFaq, EVIDENCE.ogoInternationalShipping]
      )
    ),
  },
  peaprint: {
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "excluded",
            "Peaprint requires an IOSS code in the Store menu or charges a partner tax rate on declared value for EU shipments (e.g., 21% for Germany).",
            [EVIDENCE.peaprintEuTax]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Peaprint's public logistics calculator omits ship-from origin and checkout duty lines; orders outside the EU and US may incur local customs charges payable by the end customer.",
        EVIDENCE.peaprintCustoms
      ),
    buyerImport: ({ destination }, route) => {
      if (route.crossesCustomsBorder === false) {
        return exposure("none", null, "The parcel does not cross a customs border.");
      }
      if (destination === "GB" || destination === "CA" || destination === "AU" || route.crossesCustomsBorder === true) {
        return exposure(
          "possible",
          CUSTOMER_MAY_PAY,
          "Peaprint states that shipments outside the European Union or the United States may incur local customs charges payable by the end customer.",
          [EVIDENCE.peaprintCustoms]
        );
      }
      return exposure("unknown", null, null);
    },
  },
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
  shirtee: {
    singleOrigin: "DE",
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "excluded",
            "Shirtee.Cloud prices exclude VAT; orders delivered to Germany always carry 19% German VAT, while EU VAT-registered sellers submitting a valid VAT ID receive 0% reverse-charge invoices on other EU destinations.",
            [EVIDENCE.shirteeVat]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Shirtee.Cloud ships from Cologne, Germany without a published DDP option or seller-billed duty schedule for non-EU destinations (US, GB, CA, AU).",
        EVIDENCE.shirteeShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Shirtee.Cloud fulfills from Cologne, Germany with no published DDP service and warns that customs duties may be charged on international deliveries.",
        [EVIDENCE.shirteeShipping]
      )
    ),
  },
  snuggle: {
    vat: outsideTheUs(destination =>
      destination === "GB"
        ? vatFact(
            "excluded",
            "Snuggle Partners catalog and shipping tariffs exclude UK VAT (20% standard; 0% on youth and baby clothing); merchant checkout VAT invoicing is unverified.",
            [EVIDENCE.snuggleShipping, EVIDENCE.snuggleTerms]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Snuggle Partners publishes no seller-billed customs duty or DDP/DDU policy across its UK and international shipping tariffs.",
        EVIDENCE.snuggleShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "Snuggle Partners publishes no import-duty or recipient customs policy for international orders.",
        [EVIDENCE.snuggleShipping, EVIDENCE.snuggleTerms]
      )
    ),
  },
  artsycouture: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Artsy Couture states international recipients are responsible for destination taxes, duties, and customs fees upon delivery; international shipping quotes and checkout tax remain custom-quoted and unestablished.",
        EVIDENCE.artsycoutureInternationalDuties
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Artsy Couture states international shipments are subject to taxes, duties, and customs fees paid by the recipient upon delivery.",
        [EVIDENCE.artsycoutureInternationalDuties, EVIDENCE.artsycoutureSalesTax]
      )
    ),
  },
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
  printoteca: {
    singleOrigin: "RO",
    vat: outsideTheUs(() =>
      vatFact(
        "unknown",
        "Printoteca's stored prices are RON excluding VAT (guest storefront prices include 21% Romanian VAT); terms note VAT may not be paid by foreign customers, so destination VAT treatment depends on billing registration.",
        [EVIDENCE.printotecaTerms]
      )
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Printoteca prints in Bucharest, Romania; EU deliveries (including Germany) cross no customs border, while non-EU POD eligibility and customs duty terms remain unestablished.",
        EVIDENCE.printotecaShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "Printoteca does not publish non-EU POD customs or DDP terms, and its Help Center restricts POD delivery to EU countries while its shipping page lists non-EU zones.",
        [EVIDENCE.printotecaShipping, EVIDENCE.printotecaTerms]
      )
    ),
  },
  interestprint: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "InterestPrint states international orders may incur customs duties and taxes payable by the recipient on delivery and does not confirm seller-billed duty on standard cross-border parcels.",
        EVIDENCE.interestprintHelp
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "InterestPrint states international orders may be subject to import duties and taxes payable to local customs on receipt ('We will not afford the taxes fee').",
        [EVIDENCE.interestprintHelp, EVIDENCE.interestprintFaq]
      )
    ),
  },
  finerworks: {
    vat: outsideTheUs(() =>
      vatFact(
        "excluded",
        "FinerWorks FAQs explicitly state it does not collect VAT and leaves VAT compliance outside the FinerWorks purchase.",
        [EVIDENCE.finerworksFaqs, EVIDENCE.finerworksShipping]
      )
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "FinerWorks shipping policy states destination duty fees or taxes are the recipient's responsibility; international shipping and checkout tax remain cart-only and unestablished.",
        EVIDENCE.finerworksShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "FinerWorks shipping policy states duty fees or taxes imposed by the destination country are the responsibility of the recipient.",
        [EVIDENCE.finerworksShipping, EVIDENCE.finerworksFaqs]
      )
    ),
  },
  artsadd: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "ArtsAdd states the ordering customer is the importer of record responsible for any customs duties and taxes.",
        EVIDENCE.artsaddCustoms
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "ArtsAdd ships cross-border orders delivery duty unpaid and assigns import duties and taxes to the importer.",
        [EVIDENCE.artsaddCustoms]
      )
    ),
  },
  duplium: {
    vat: outsideTheUs(() =>
      vatFact(
        "excluded",
        "PrintMerch4u storefront terms exclude taxes, shipping, handling, customs, and import charges from posted prices, and Duplium corporate terms assign taxes and duties to the customer; checkout GST/HST or VAT invoicing is unverified.",
        [EVIDENCE.dupliumStorefrontTerms, EVIDENCE.dupliumCorporateTerms]
      )
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "PrintMerch4u storefront terms and Duplium corporate terms exclude customs duties and import charges from posted prices without establishing whether checkout bills or omits a duty line.",
        EVIDENCE.dupliumStorefrontTerms
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "PrintMerch4u terms exclude customs and import charges from posted prices, and Duplium corporate terms place taxes and duties on the customer.",
        [EVIDENCE.dupliumStorefrontTerms, EVIDENCE.dupliumCorporateTerms]
      )
    ),
  },
  shirtigo: {
    singleOrigin: "DE",
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "excluded",
            "Shirtigo catalog and shipping prices exclude 19% German VAT, which applies to German deliveries regardless of EU reverse-charge VAT ID.",
            [EVIDENCE.shirtigoVat, EVIDENCE.shirtigoPricing]
          )
        : vatFact(
            "none",
            "Shirtigo bills 0% German VAT on print-on-demand deliveries shipped outside the EU; recipients pay any local import VAT on delivery under DAP.",
            [EVIDENCE.shirtigoVat, EVIDENCE.shirtigoCustoms]
          )
    ),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "Shirtigo ships all non-EU orders DAP (Delivered at Place) with no DDP option; recipients pay import duties, taxes, and clearance fees on delivery, and Shirtigo bills the seller none.",
        EVIDENCE.shirtigoCustoms
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Shirtigo ships non-EU orders DAP with no DDP option; the recipient pays import VAT, customs duties, and carrier clearance fees on delivery.",
        [EVIDENCE.shirtigoCustoms]
      )
    ),
  },
  contrado: {
    singleOrigin: "GB",
    vat: outsideTheUs((destination) =>
      destination === "GB"
        ? vatFact(
            "included",
            "Contrado UK calculator prices include 20% UK VAT (0% on three zero-rated photo books: IDs 27, 134, 328).",
            [EVIDENCE.contradoCalculator]
          )
        : destination === "DE"
          ? vatFact(
              "included",
              "Contrado Germany calculator prices include 19% VAT.",
              [EVIDENCE.contradoCalculator]
            )
          : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Contrado ships from London and states it pays customs duties 'for most countries' on regional sites without naming which countries are covered.",
        EVIDENCE.contradoShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Contrado ships from London and states it pays customs duties 'for most countries' without naming them; deliveries outside covered countries or to military/PO addresses may incur customs tax and handling fees.",
        [EVIDENCE.contradoShipping]
      )
    ),
  },
  gooten: {
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "unknown",
            "Gooten states it is still working to implement EU VAT systems and currently offers no order-level VAT/IOSS field.",
            [EVIDENCE.gootenVat]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "Gooten states it is not responsible for covering international customs duties and taxes; recipients typically cover them on delivery.",
        EVIDENCE.gootenPaymentTaxes
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Gooten ships international orders DDU and does not cover customs duties or import taxes; recipients typically pay them on arrival.",
        [EVIDENCE.gootenPaymentTaxes]
      )
    ),
  },
  printedmint: {
    vat: outsideTheUs(() =>
      vatFact(
        "excluded",
        "Printed Mint terms exclude destination VAT and GST from the price paid to Printed Mint and leave them to the retailer or end customer.",
        [EVIDENCE.printedmintTerms, EVIDENCE.printedmintWorldwide]
      )
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Printed Mint terms (§12) exclude destination customs duties, import taxes, and brokerage fees from the price paid to Printed Mint and place them on the retailer or end customer; authenticated checkout tax and duty behavior remain unestablished.",
        EVIDENCE.printedmintTerms
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Printed Mint terms (§12) state destination customs duties, import taxes, VAT, GST, and brokerage fees are not included in the price paid to Printed Mint and are the responsibility of the retailer or end customer.",
        [EVIDENCE.printedmintTerms, EVIDENCE.printedmintWorldwide]
      )
    ),
  },
  gearlaunch: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "GearLaunch FAQ states all taxes, duties, and customs fees are the responsibility of the recipient where applicable.",
        EVIDENCE.gearlaunchFaq
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "GearLaunch FAQ states all taxes, duties, and customs fees are the responsibility of the recipient where applicable depending on origin, size, weight, and order value.",
        [EVIDENCE.gearlaunchFaq]
      )
    ),
  },
  printeers: {
    singleOrigin: "NL",
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "excluded",
            "Printeers prices exclude VAT. EU deliveries bill destination-country VAT for private individuals or non-VAT-registered EU businesses, 21% Dutch VAT for Dutch-only VAT holders, or 0% intra-Community supply with a verified EU VAT ID.",
            [EVIDENCE.printeersVat]
          )
        : vatFact(
            "none",
            "Printeers prices exclude VAT and bills 0% Dutch VAT on exports outside the EU; destination import VAT is handled under local customs rules.",
            [EVIDENCE.printeersVat, EVIDENCE.printeersCustoms]
          )
    ),
    reviewedSellerDuty: ({ destination }) =>
      destination === "US"
        ? reviewed(
            "included",
            "duty_paid_in_shipping",
            "Printeers moves US Basic, Tracked, and Parcel orders to its US warehouse before domestic USPS mail delivery with no import fees for the seller or customer (Express ships directly from the Netherlands under DAP).",
            EVIDENCE.printeersCustoms,
            true
          )
        : billsNoDutyOnAnyRoute(
            "Printeers ships non-EU orders outside US Basic/Tracked/Parcel from the Netherlands under DAP (Delivered At Place); carriers collect any import duties or VAT from the recipient unless the seller registers a local UK VAT, VOEC, or Swiss UID number.",
            EVIDENCE.printeersCustoms
          ),
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure(
            "none",
            null,
            "Printeers moves Basic, Tracked, and Parcel US orders to its US warehouse before domestic USPS delivery with no import fees (Express ships directly from the Netherlands under DAP).",
            [EVIDENCE.printeersCustoms]
          )
        : exposure(
            "possible",
            CUSTOMER_MAY_PAY,
            "Printeers ships outside the EU from the Netherlands under DAP; the recipient may pay import VAT, duties, or carrier fees on delivery unless the seller registers a local UK VAT, VOEC, or Swiss UID number where supported.",
            [EVIDENCE.printeersCustoms]
          )
    ),
  },
  teemill: {
    vat: outsideTheUs((destination, route) =>
      destination === "GB" && route.crossesCustomsBorder === false
        ? vatFact(
            "included",
            "Teemill's GBP integration price list includes UK VAT: 20% on adult items and accessories, 0% on zero-rated children's clothing.",
            [EVIDENCE.teemillPricingPage]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: ({ destination }) => {
      if (destination === "US") {
        return reviewed(
          "included",
          "duty_paid_in_shipping",
          "Teemill ships US integration orders on its Delivered Duty Paid service (£15.00) and states all orders to the US arrive duty-paid.",
          EVIDENCE.teemillShippingGuide,
          true
        );
      }
      if (destination === "DE") {
        return reviewed(
          "unknown",
          "supplier_duty_unestablished",
          "Teemill states it currently absorbs EU customs duties subject to change, while the same guide says any additional customs, import clearance and handling charges must be paid by you.",
          EVIDENCE.teemillShippingGuide
        );
      }
      return reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Teemill publishes no seller-billed duty rule outside the US and EU, and says any additional customs, import clearance and handling charges must be paid by you.",
        EVIDENCE.teemillShippingGuide
      );
    },
    buyerImport: onImport(({ destination }) =>
      destination === "US"
        ? exposure(
            "none",
            null,
            "Teemill states all orders to the US arrive duty-paid.",
            [EVIDENCE.teemillShippingGuide]
          )
        : destination === "DE"
          ? exposure(
              "possible",
              CUSTOMER_MAY_PAY,
              "Teemill states it currently absorbs EU customs duties subject to change, while the same guide says additional customs, import clearance and handling charges must be paid by you.",
              [EVIDENCE.teemillShippingGuide]
            )
          : exposure(
              "possible",
              CUSTOMER_MAY_PAY,
              "Teemill states any additional customs, import clearance and handling charges must be paid by you.",
              [EVIDENCE.teemillShippingGuide]
            )
    ),
  },
  mia: UNREVIEWED_TAX_POLICY,
  simpleprint: {
    singleOrigin: "US",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "SimplePrint prints solely in California, USA without DDP duty prepayment; international customers may be responsible for customs duties or import fees on delivery.",
        EVIDENCE.simpleprintInternationalShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "SimplePrint ships internationally from California with no VAT/IOSS input and states international customers may be responsible for customs duties or import fees depending on country regulations.",
        [EVIDENCE.simpleprintInternationalShipping]
      )
    ),
  },
  inkedjoy: UNREVIEWED_TAX_POLICY,
  tpop: {
    singleOrigin: "FR",
    vat: outsideTheUs(() =>
      vatFact(
        "unknown",
        "TPOP product and shipping prices exclude VAT. TPOP bills 20% VAT to French sellers and to EU sellers without a valid intra-community VAT number; sellers outside the EU and EU sellers with a valid VIES VAT number are invoiced without VAT.",
        [EVIDENCE.tpopVat]
      )
    ),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "TPOP ships from France and states the end customer is responsible for paying destination customs fees and import taxes on orders leaving the EU.",
        EVIDENCE.tpopCustoms
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "TPOP ships from France and states parcels leaving the European Union may incur customs fees and import taxes paid by the end customer.",
        [EVIDENCE.tpopCustoms]
      )
    ),
  },
  scalablepress: UNREVIEWED_TAX_POLICY,
  ecomerch: {
    singleOrigin: "GB",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "Eco Merch ships from Hereford, UK and warns that orders delivered outside the UK will most likely be subject to recipient-paid customs duties and local taxes.",
        EVIDENCE.ecomerchShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Eco Merch shipping methods state that orders delivered outside the UK will most likely be subject to customs duties and local taxes.",
        [EVIDENCE.ecomerchShipping]
      )
    ),
  },
  printdoors: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "PrintDoors ships from seven fixed per-product origins (CN, US, CA, JP, UK, AU, DE). Domestic routes incur no import duty, while cross-border shipping calculator rows return vat_* = 0 without confirming live checkout EU VAT, UK VAT, or import-duty billing.",
        EVIDENCE.printdoorsIoss
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "PrintDoors cross-border shipments from China omit live checkout tax and duty lines; signed-in accounts expose an unvalidated IOSS ID field and Chinese carrier notes warn EU taxes bill back on actual logistics bills.",
        [EVIDENCE.printdoorsIoss]
      )
    ),
  },
  tshirtgang: {
    vat: outsideTheUs(destination =>
      destination === "CA"
        ? vatFact(
            "excluded",
            "T-Shirt Gang charges Canadian provincial GST/HST (5%–15%) on Canada-bound orders in addition to published USD base prices.",
            [EVIDENCE.tshirtgangFaqTax]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "T-Shirt Gang operates print facilities in Canada and the US without binding per-order routing or seller-billed duty terms on public Creators references; international recipients may pay customs duties and import taxes on delivery.",
        EVIDENCE.tshirtgangFaqTax
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "T-Shirt Gang does not collect UK/EU VAT or IOSS and states international customs duties and import charges are not included in published USD prices; recipients may pay them on delivery.",
        [EVIDENCE.tshirtgangFaqTax]
      )
    ),
  },
  printdropper: UNREVIEWED_TAX_POLICY,
  aop: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "AOP+ prints core apparel in London (GB), 11oz mugs via a US partner, and phone cases in the Netherlands, explicitly disclaims responsibility for destination customs duties and import taxes on cross-border orders, and publishes no public merchant shipping or checkout duty schedule.",
        EVIDENCE.aopReturnPolicy
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "AOP+ states that it is not responsible for destination customs fees, duties, or taxes on cross-border shipments (sellers can enter an EU IOSS number inside the store app for orders up to €150, while live merchant checkout VAT and non-EU customs remain unpaid by AOP+).",
        [EVIDENCE.aopReturnPolicy, EVIDENCE.aopHelloIoss]
      )
    ),
  },
  promio: UNREVIEWED_TAX_POLICY,
  kincustom: UNREVIEWED_TAX_POLICY,
  burgerprints: {
    vat: outsideTheUs((destination, route) =>
      destination === "DE" && route.crossesCustomsBorder === true
        ? vatFact(
            "excluded",
            "For non-EU-produced orders shipped into the EU, BurgerPrints uses its own IOSS and charges destination EU VAT (~20% average) unless the seller supplies a valid IOSS number (for orders <= EUR 150); /admin/billing/taxes separately verifies EU VAT IDs.",
            [EVIDENCE.burgerprintsEuVat]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "BurgerPrints operates 31 US/UK/EU/CN/VN facilities with dashboard-only shipping quotes, flags the July 1, 2026 EU EUR 3 fixed customs duty per unique HS6 code, and publishes no public checkout duty rate card across international routes.",
        EVIDENCE.burgerprintsEuVat
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Cross-border BurgerPrints orders outside domestic facility zones may incur destination customs duties and import taxes (including the July 1, 2026 EU EUR 3/HS6 customs duty on non-EU imports).",
        [EVIDENCE.burgerprintsEuVat, EVIDENCE.burgerprintsFulfillmentPolicy]
      )
    ),
  },
  printy6: UNREVIEWED_TAX_POLICY,
  printegy: {
    singleOrigin: "DE",
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? vatFact(
            "excluded",
            "Printegy catalog and shipping prices are listed in EUR excluding 19% German VAT; no self-serve VAT ID or IOSS field appeared inside the signed-in dashboard.",
            [EVIDENCE.printegyAgb, EVIDENCE.printegyShipping]
          )
        : UNKNOWN_VAT
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Printegy ships from Essen, Germany with no published DDP service or seller-billed duty schedule for UK or other non-EU destinations, and US postal shipping is temporarily suspended.",
        EVIDENCE.printegyShipping
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Printegy ships from Essen, Germany without a published DDP option and requires seller-uploaded commercial invoices for non-EU orders of 1 kg or more without guaranteeing seller-paid import charges.",
        [EVIDENCE.printegyShipping, EVIDENCE.printegyCommercialInvoice]
      )
    ),
  },
  printedsimply: {
    singleOrigin: "US",
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "PrintedSimply prints in Redmond, WA and ships poster orders strictly to US addresses ($0 domestic US import duty; non-US poster addresses are refused with 422 destination_unavailable).",
        EVIDENCE.printedsimplyPricing
      ),
    buyerImport: onImport(() =>
      exposure(
        "unknown",
        null,
        "PrintedSimply refuses non-US poster addresses (422 destination_unavailable); the European UPS route covers stickers only.",
        [EVIDENCE.printedsimplyShipping, EVIDENCE.printedsimplyPricing]
      )
    ),
  },
  ownprint: {
    vat: outsideTheUs(destination =>
      destination === "DE"
        ? fact(
            "VAT",
            "excluded",
            "Ownprint prices are net of VAT: non-NL EU businesses with a verified EU VAT ID pay 0% reverse charge, EU orders without a VAT ID pay delivery-country VAT, and Netherlands-based sellers pay 21% Dutch VAT.",
            [EVIDENCE.ownprintVat, EVIDENCE.ownprintFaq]
          )
        : fact(
            "VAT",
            "none",
            "Ownprint invoices 0% export VAT on deliveries outside the EU (US, UK, Canada, Australia).",
            [EVIDENCE.ownprintVat]
          )
    ),
    reviewedSellerDuty: () =>
      reviewed(
        "unknown",
        "supplier_duty_unestablished",
        "Ownprint ships US orders locally from Montclair, CA and EU orders locally from Rotterdam, NL without recipient import fees, while UK, Canada, and Australia cross borders with potential local customs; public EUR reference rows do not confirm checkout duty billing or assigned hub.",
        EVIDENCE.ownprintFaq
      ),
    buyerImport: onImport(() =>
      exposure(
        "possible",
        CUSTOMER_MAY_PAY,
        "Ownprint states US and EU deliveries avoid import charges via local US/EU fulfillment, while customers outside the US or EU (including UK, Canada, and Australia) may face local customs charges.",
        [EVIDENCE.ownprintFaq]
      )
    ),
  },
  lulu: UNREVIEWED_TAX_POLICY,
  ninjapod: {
    vat: outsideTheUs(() => UNKNOWN_VAT),
    reviewedSellerDuty: () =>
      billsNoDutyOnAnyRoute(
        "NinjaPOD Merchant Terms (§11.7, §15.4) leave international customs duties, import taxes and customs fees to the recipient or merchant and bill no duty line.",
        EVIDENCE.ninjapodTerms
      ),
    buyerImport: ({ destination }, route) => {
      if (route.crossesCustomsBorder === false) {
        return exposure("none", null, "The parcel does not cross a customs border.");
      }
      if (destination === "CA" || route.crossesCustomsBorder === true) {
        return exposure(
          "possible",
          CUSTOMER_MAY_PAY,
          "NinjaPOD Merchant Terms (§11.7) state that duties, import taxes and customs fees for international shipments are the responsibility of the recipient.",
          [EVIDENCE.ninjapodTerms]
        );
      }
      return exposure("unknown", null, null);
    },
  },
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

