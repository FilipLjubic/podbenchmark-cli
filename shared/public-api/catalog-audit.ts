import { z } from "zod";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import type { Destination } from "../kernel/enums";
import type { Currency } from "../market/fx/types";
import { CurrencySchema } from "../pricing/schema";
import { PRICING_TIER_KEYS, type PricingTierKey } from "../pricing/types";
import {
  SALES_CHANNELS,
  type SalesChannel,
} from "../sales-channel-fees/channels";
import {
  canonicalProductIdSchema,
  currencySchema,
  destinationSchema,
  publicResult,
  supplierIdSchema,
} from "./common";

export const AUDIT_CATALOG_MAX_ITEMS = 25;
export const AUDIT_CATALOG_MAX_PAIRS = 50;

const choicesSchema = z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
  .refine(value => Object.keys(value).length <= 15, "At most 15 choices.")
  .describe(
    'Choices by field, such as { "size": "m", "color": "black" }.'
  );

export const auditCatalogItemInputSchema = z.strictObject({
  id: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe("Caller's stable SKU or row id. Defaults to an index id."),
  canonicalProductId: canonicalProductIdSchema.optional(),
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
  choices: choicesSchema.optional(),
  optionKey: z
    .string()
    .min(1)
    .max(2048)
    .optional()
    .describe("An exact option key from get_product_options."),
  currentSupplier: supplierIdSchema
    .optional()
    .describe("Overrides the top-level currentSupplier for this item."),
  monthlyUnitsByDestination: z
    .partialRecord(destinationSchema, z.number().finite().nonnegative())
    .optional()
    .describe("Estimated monthly order volume by destination country."),
});

export const auditCatalogInputSchema = z.strictObject({
  items: z
    .array(auditCatalogItemInputSchema)
    .min(1)
    .max(AUDIT_CATALOG_MAX_ITEMS)
    .describe("Products to audit, up to 25 per anonymous call."),
  destinations: z
    .array(destinationSchema)
    .min(1)
    .max(TARGET_DESTINATIONS.length)
    .describe("Destination countries to compare across."),
  currentSupplier: supplierIdSchema
    .optional()
    .describe("Default current supplier used as baseline across items."),
  currency: currencySchema
    .optional()
    .describe(
      "Single display currency for all totals. Defaults per destination when omitted."
    ),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .default("base")
    .describe("base is standard pricing; tier1 and tier2 are paid plans."),
  salesChannel: z.enum(SALES_CHANNELS).optional(),
  shopLocation: destinationSchema.optional(),
});

export type AuditCatalogItemInput = z.infer<typeof auditCatalogItemInputSchema>;
export type AuditCatalogInput = z.infer<typeof auditCatalogInputSchema>;
export type AuditCatalogBatchInput = {
  items: readonly AuditCatalogItemInput[];
  destinations: readonly Destination[];
  currentSupplier?: z.infer<typeof supplierIdSchema>;
  currency?: Currency;
  pricingTier?: PricingTierKey;
  salesChannel?: SalesChannel;
  shopLocation?: Destination;
};

const destinationAuditRowSchema = z.strictObject({
  destination: z.enum(TARGET_DESTINATIONS),
  currency: CurrencySchema,
  monthlyUnits: z.number().finite().nonnegative().nullable(),
  currentSupplierTotal: z.number().nonnegative().nullable(),
  bestSupplierId: z.string().nullable(),
  bestSupplierTotal: z.number().nonnegative().nullable(),
  savingsPerUnit: z.number().nullable(),
  monthlySavings: z.number().nullable(),
  dutyStatus: z.enum(["known", "estimated", "unknown"]),
  cheapestEligible: z.boolean(),
  url: z.url().nullable(),
});

const auditCatalogItemResultSchema = z.strictObject({
  id: z.string(),
  status: z.enum(["resolved", "ambiguous", "not_found", "unavailable"]),
  canonicalProductId: z.string().nullable(),
  productName: z.string().nullable(),
  productUrl: z.url().nullable(),
  optionLabel: z.string().nullable(),
  note: z.string().optional(),
  byDestination: z.array(destinationAuditRowSchema),
});

const singleSupplierBestSchema = z.strictObject({
  supplierId: z.string(),
  totalMonthlyCost: z.number().nonnegative().nullable(),
  monthlySavingsVsCurrent: z.number().nullable(),
  coveredPairs: z.number().int().nonnegative(),
});

const regionalSplitDestinationSchema = z.strictObject({
  destination: z.enum(TARGET_DESTINATIONS),
  supplierId: z.string().nullable(),
  comparablePairs: z.number().int().nonnegative(),
  monthlySavingsVsCurrent: z.number().nullable(),
});

const regionalSplitBestSchema = z.strictObject({
  byDestination: z.array(regionalSplitDestinationSchema),
  totalMonthlySavingsVsCurrent: z.number().nullable(),
});

const auditCurrencySummarySchema = z.strictObject({
  currency: CurrencySchema,
  comparablePairs: z.number().int().nonnegative(),
  skippedOrUnknownPairs: z.number().int().nonnegative(),
  singleSupplierBest: singleSupplierBestSchema.nullable(),
  regionalSplitBest: regionalSplitBestSchema,
  splitAdvantageMonthly: z.number().nullable(),
});

const topSwitchSchema = z.strictObject({
  itemId: z.string(),
  destination: z.enum(TARGET_DESTINATIONS),
  currency: CurrencySchema,
  fromSupplier: z.string(),
  toSupplier: z.string(),
  savingsPerUnit: z.number(),
  monthlySavings: z.number().nullable(),
  url: z.url().nullable(),
});

export const auditCatalogOutputSchema = publicResult({
  limits: z.strictObject({
    maxItems: z.number().int().nonnegative(),
    maxPairs: z.number().int().nonnegative(),
    requestedItems: z.number().int().nonnegative(),
    requestedPairs: z.number().int().nonnegative(),
    uniquePairsEvaluated: z.number().int().nonnegative(),
  }),
  items: z.array(auditCatalogItemResultSchema),
  summary: z.strictObject({
    currency: CurrencySchema.nullable(),
    byCurrency: z.array(auditCurrencySummarySchema),
    resolvedItems: z.number().int().nonnegative(),
    comparablePairs: z.number().int().nonnegative(),
    skippedOrUnknownPairs: z.number().int().nonnegative(),
    singleSupplierBest: singleSupplierBestSchema.nullable(),
    regionalSplitBest: regionalSplitBestSchema,
    splitAdvantageMonthly: z.number().nullable(),
    topSwitches: z.array(topSwitchSchema).max(5),
  }),
  url: z.url(),
  checkedAt: z.string(),
});

export type AuditCatalogOutput = z.infer<typeof auditCatalogOutputSchema>;
export type AuditCatalogSuccess = Extract<AuditCatalogOutput, { ok: true }>;
export type AuditCatalogItemResult = z.infer<
  typeof auditCatalogItemResultSchema
>;
export type AuditDestinationRow = z.infer<typeof destinationAuditRowSchema>;

export const auditCatalogTool = {
  title: "Audit a product catalog across suppliers",
  description:
    "Audit up to 25 products across destinations against your current supplier. Returns per-SKU savings, monthly totals, and single-supplier vs regional split-routing recommendations.",
  inputSchema: auditCatalogInputSchema,
  outputSchema: auditCatalogOutputSchema,
  cacheSeconds: 300,
} as const;
