import { z } from "zod";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import type { Destination } from "../kernel/enums";
import type { Currency } from "../market/fx/types";
import { PRICING_TIER_KEYS, type PricingTierKey } from "../pricing/types";
import {
  SALES_CHANNELS,
  type SalesChannel,
} from "../sales-channel-fees/channels";
import {
  canonicalProductInputSchema,
  countrySchema,
  currencyCodeSchema,
  currencySchema,
  destinationSchema,
  publicResult,
  shopLocationSchema,
  type supplierIdSchema,
  supplierInputSchema,
  uniqueMarkets,
  unitsByMarketSchema,
} from "./common";
import { profitVatSchema } from "./comparison";
import { deferredSchema, once } from "./deferred";

/**
 * What one call can finish: 600 prices took 33 s and 1,108 upstream reads on
 * 23 December 2026, and clients give up on a call at about a minute.
 */
export const AUDIT_CATALOG_MAX_PAIRS = 600;

const choicesSchema = once(() => z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
  .refine(value => Object.keys(value).length <= 15, "At most 15 choices.")
  .describe(
    'Choices by field, such as { "size": "m", "color": "black" }.'
  ));

const pricesByMarketSchema = once(() => z
  .record(z.string(), z.number().positive().max(100000))
  .transform((prices, context) => {
    const byMarket: Partial<Record<Destination, number>> = {};
    const askedAs: Partial<Record<Destination, string>> = {};
    for (const [country, price] of Object.entries(prices)) {
      const market = countrySchema.safeParse(country);
      if (!market.success) {
        for (const { message } of market.error.issues)
          context.addIssue({ code: "custom", message, path: [country] });
        continue;
      }
      const earlier = askedAs[market.data];
      if (earlier !== undefined && byMarket[market.data] !== price)
        context.addIssue({
          code: "custom",
          message: `${country} and ${earlier} are priced together, so send one price for both.`,
          path: [country],
        });
      byMarket[market.data] = price;
      askedAs[market.data] = country;
    }
    return byMarket;
  }));

const auditItemSchema = once(() => z.strictObject({
  id: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe("Caller's stable SKU or row id. Defaults to an index id."),
  canonicalProductId: canonicalProductInputSchema.optional(),
  supplierUrl: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .optional()
    .describe("A supplier product link to resolve when no product id is given."),
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("Search text to match a product when no id or link is given."),
  choices: choicesSchema().optional(),
  optionKey: z
    .string()
    .min(1)
    .max(2048)
    .optional()
    .describe("An exact option key from get_product_options."),
  currentSupplier: supplierInputSchema
    .optional()
    .describe("Overrides the top-level currentSupplier for this item."),
  monthlyUnitsByDestination: unitsByMarketSchema()
    .optional()
    .describe("Estimated monthly order volume by destination country."),
  sellingPriceByDestination: pricesByMarketSchema()
    .optional()
    .describe(
      'What the buyer pays now by country, such as { "US": 27 }, in `currency` or that country\'s own. Only when the seller said so.'
    ),
}));
export const auditCatalogItemInputSchema = deferredSchema(auditItemSchema);

export const auditCatalogInputSchema = deferredSchema(() => z
  .strictObject({
  items: z
    .array(auditItemSchema())
    .min(1)
    .max(AUDIT_CATALOG_MAX_PAIRS)
    .describe("Products to audit; products times destinations up to 600."),
  destinations: z
    .array(destinationSchema)
    .min(1)
    .max(TARGET_DESTINATIONS.length)
    .overwrite(uniqueMarkets)
    .describe("Destination countries to compare across."),
  currentSupplier: supplierInputSchema
    .optional()
    .describe("Default current supplier used as baseline across items."),
  currency: currencySchema()
    .optional()
    .describe(
      "Single display currency for all totals. Defaults per destination when omitted."
    ),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .default("base")
    .describe("base is standard pricing; tier1 and tier2 are paid plans."),
  targetMargin: z
    .number()
    .gt(0)
    .lt(95)
    .optional()
    .describe(
      "The share of each sale, in percent, the seller wants to keep. Returns the price to charge per product and country."
    ),
  salesChannel: z
    .enum(SALES_CHANNELS)
    .optional()
    .describe(
      "Where the seller sells. Needed with targetMargin or a selling price."
    ),
  shopLocation: shopLocationSchema
    .optional()
    .describe(
      "The shop's country. Needed with targetMargin or a selling price."
    ),
})
  .refine(
    ({ items, targetMargin, salesChannel, shopLocation }) =>
      (salesChannel !== undefined && shopLocation !== undefined) ||
      (targetMargin === undefined &&
        items.every(item => item.sellingPriceByDestination === undefined)),
    "Send salesChannel and shopLocation too: platform fees depend on them."
  ));

export type AuditCatalogItemInput = z.infer<typeof auditCatalogItemInputSchema>;
export type AuditCatalogInput = z.infer<typeof auditCatalogInputSchema>;
export type AuditCatalogBatchInput = {
  items: readonly AuditCatalogItemInput[];
  destinations: readonly Destination[];
  currentSupplier?: z.infer<typeof supplierIdSchema>;
  currency?: Currency;
  pricingTier?: PricingTierKey;
  salesChannel?: SalesChannel;
  shopLocation?: string;
  targetMargin?: number;
};

const auditPricedOfferSchema = once(() => z.strictObject({
  supplierId: z.string(),
  supplier: z.string(),
  cost: z.number().describe("Product, shipping and known duty."),
  sellingPrice: z
    .number()
    .describe("With targetMargin, the price to charge."),
  keep: z
    .number()
    .describe("What the seller keeps per sale, before income tax."),
  margin: z.number().nullable().describe("Share of the sale kept, 0 to 1."),
  atCurrentPrice: z
    .strictObject({ margin: z.number(), reachesTarget: z.boolean() })
    .optional()
    .describe("The same supplier at the price the seller charges now."),
  vat: profitVatSchema().optional(),
  vatStatus: z
    .enum(["included", "excluded", "none", "unknown"])
    .optional()
    .describe("VAT in the cost; unknown: it may be added at checkout."),
  buyerMayPayImport: z.boolean().optional(),
  link: z.string(),
}));

const auditPricingSchema = once(() => z.strictObject({
  currentPrice: z.number().nullable(),
  pick: auditPricedOfferSchema().nullable(),
  backup: auditPricedOfferSchema().nullable(),
  current: auditPricedOfferSchema()
    .nullable()
    .describe("The seller's own supplier."),
  note: z.string().optional().describe("Why there is no pick."),
}));

const destinationAuditRowSchema = once(() => z.strictObject({
  destination: z.enum(TARGET_DESTINATIONS),
  currency: currencyCodeSchema,
  monthlyUnits: z.number().finite().nonnegative().nullable(),
  currentSupplierTotal: z.number().nonnegative().nullable(),
  bestSupplierId: z.string().nullable(),
  bestSupplierTotal: z.number().nonnegative().nullable(),
  bestSupplierImportsFrom: z
    .string()
    .optional()
    .describe("Set when the buyer may pay import charges."),
  savingsPerUnit: z.number().nullable(),
  monthlySavings: z.number().nullable(),
  dutyStatus: z.enum(["known", "estimated", "unknown"]),
  cheapestEligible: z.boolean(),
  url: z.url().nullable(),
  pricing: auditPricingSchema()
    .optional()
    .describe("Set with a targetMargin or a selling price."),
}));

const auditCatalogItemResultSchema = once(() => z.strictObject({
  id: z.string(),
  status: z.enum(["resolved", "ambiguous", "not_found", "unavailable"]),
  canonicalProductId: z.string().nullable(),
  productName: z.string().nullable(),
  productUrl: z.url().nullable(),
  optionLabel: z.string().nullable(),
  currentSupplier: z.string().optional(),
  note: z.string().optional(),
  byDestination: z.array(destinationAuditRowSchema()),
}));

const singleSupplierBestSchema = once(() => z.strictObject({
  supplierId: z.string(),
  totalMonthlyCost: z.number().nonnegative().nullable(),
  monthlySavingsVsCurrent: z.number().nullable(),
  coveredPairs: z.number().int().nonnegative(),
}));

const regionalSplitDestinationSchema = once(() => z.strictObject({
  destination: z.enum(TARGET_DESTINATIONS),
  supplierId: z.string().nullable(),
  comparablePairs: z.number().int().nonnegative(),
  monthlySavingsVsCurrent: z.number().nullable(),
}));

const regionalSplitBestSchema = once(() => z.strictObject({
  byDestination: z.array(regionalSplitDestinationSchema()),
  totalMonthlySavingsVsCurrent: z.number().nullable(),
}));

const auditCurrencySummarySchema = once(() => z.strictObject({
  currency: currencyCodeSchema,
  comparablePairs: z.number().int().nonnegative(),
  skippedOrUnknownPairs: z.number().int().nonnegative(),
  singleSupplierBest: singleSupplierBestSchema().nullable(),
  regionalSplitBest: regionalSplitBestSchema(),
  splitAdvantageMonthly: z.number().nullable(),
}));

const topSwitchSchema = once(() => z.strictObject({
  itemId: z.string(),
  destination: z.enum(TARGET_DESTINATIONS),
  currency: currencyCodeSchema,
  fromSupplier: z.string(),
  toSupplier: z.string(),
  savingsPerUnit: z.number(),
  monthlySavings: z.number().nullable(),
  url: z.url().nullable(),
}));

export const auditCatalogOutputSchema = deferredSchema(() => publicResult({
  pricing: z
    .strictObject({
      answer: z
        .array(z.string())
        .describe("Repeat this to the seller, then the rows."),
      targetMargin: z.number().nullable(),
      salesChannel: z.enum(SALES_CHANNELS),
      shopLocation: z.enum(TARGET_DESTINATIONS),
    })
    .optional(),
  limits: z.strictObject({
    maxItems: z.number().int().nonnegative(),
    maxPairs: z.number().int().nonnegative(),
    requestedItems: z.number().int().nonnegative(),
    requestedPairs: z.number().int().nonnegative(),
    uniquePairsEvaluated: z.number().int().nonnegative(),
  }),
  items: z.array(auditCatalogItemResultSchema()),
  summary: z.strictObject({
    currency: currencyCodeSchema.nullable(),
    byCurrency: z.array(auditCurrencySummarySchema()),
    resolvedItems: z.number().int().nonnegative(),
    comparablePairs: z.number().int().nonnegative(),
    skippedOrUnknownPairs: z.number().int().nonnegative(),
    singleSupplierBest: singleSupplierBestSchema().nullable(),
    regionalSplitBest: regionalSplitBestSchema(),
    splitAdvantageMonthly: z.number().nullable(),
    topSwitches: z.array(topSwitchSchema()).max(5),
    cautions: z
      .array(
        z.strictObject({
          supplierId: z.string(),
          reviews: z.enum(["too_few", "frequent_complaints"]),
        })
      )
      .optional()
      .describe("Suggested suppliers to sample first or avoid."),
  }),
  url: z.url(),
  checkedAt: z.string(),
}));

export type AuditCatalogOutput = z.infer<typeof auditCatalogOutputSchema>;
export type AuditCatalogSuccess = Extract<AuditCatalogOutput, { ok: true }>;
export type AuditCatalogItemResult = z.infer<
  ReturnType<typeof auditCatalogItemResultSchema>
>;
export type AuditPricedOffer = z.infer<ReturnType<typeof auditPricedOfferSchema>>;
export type AuditPricing = z.infer<ReturnType<typeof auditPricingSchema>>;
export type AuditDestinationRow = z.infer<ReturnType<typeof destinationAuditRowSchema>>;

export const auditCatalogTool = {
  title: "Audit a product catalog across suppliers",
  description:
    "Price a whole shop across countries in one call. With targetMargin, the price to charge per product and country, what is kept, a backup and links. Without it, savings against the current supplier.",
  inputSchema: auditCatalogInputSchema,
  outputSchema: auditCatalogOutputSchema,
  cacheSeconds: 300,
} as const;
