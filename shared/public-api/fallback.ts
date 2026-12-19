import { z } from "zod";
import { PRICING_TIER_KEYS } from "../pricing/types";
import {
  canonicalProductIdSchema,
  currencySchema,
  destinationSchema,
  optionalCurrencySchema,
  publicIdSchema,
  publicResult,
  supplierIdSchema,
} from "./common";

const fallbackChoicesSchema = z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
  .refine(value => Object.keys(value).length <= 15, "At most 15 choices.")
  .describe('Choices by field, such as { "size": "m", "color": "black" }.');

const fallbackDesignSchema = z.strictObject({
  width: z.number().positive(),
  height: z.number().positive(),
  unit: z.enum(["in", "cm", "mm"]),
  filePixels: z
    .strictObject({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional()
    .describe("Original file dimensions in pixels for a resolution check."),
  method: publicIdSchema.optional(),
  placement: publicIdSchema.optional(),
});

const dutyOutcomeSchema = z.enum([
  "charged",
  "not_applicable",
  "estimated",
  "unknown",
]);

const currentDestinationSchema = z.strictObject({
  destination: destinationSchema,
  currency: currencySchema,
  delivered: z.number().nonnegative().nullable(),
  billedTotal: z.number().nonnegative().nullable(),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
  dutyOutcome: dutyOutcomeSchema.nullable(),
  available: z.boolean(),
});

const backupDestinationSchema = z.strictObject({
  destination: destinationSchema,
  currency: currencySchema,
  available: z.boolean(),
  delivered: z.number().nonnegative().nullable(),
  billedTotal: z.number().nonnegative().nullable(),
  dutyOutcome: dutyOutcomeSchema.nullable(),
  costDelta: z.number().nullable(),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
  deliveryDaysDeltaMin: z.number().nullable(),
  deliveryDaysDeltaMax: z.number().nullable(),
  comparable: z.boolean(),
  url: z.url().nullable(),
  actionUrl: z.url().nullable(),
  overlapCount: z.number().int().nonnegative().optional(),
  rivalCheaperCount: z.number().int().nonnegative().optional(),
  medianSavingPercent: z.number().nullable().optional(),
});

const fallbackDesignFitSchema = z.strictObject({
  status: z.enum(["fits", "too_large", "low_dpi", "unknown"]),
  shortfallMm: z
    .strictObject({
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    })
    .nullable()
    .optional(),
  effectiveDpi: z.number().nullable().optional(),
  note: z.string().nullable().optional(),
});

const fallbackQualitySignalSchema = z.strictObject({
  summary: z.string(),
  evidenceLane: z.string(),
  observedRange: z.string(),
  sampleSize: z.number().int().nonnegative(),
});

const fallbackSwitchingFactSchema = z.strictObject({
  label: z.string(),
  value: z.string(),
  verifiedAt: z.string().nullable().optional(),
});

const fallbackCandidateSchema = z.strictObject({
  supplierId: supplierIdSchema,
  supplierName: z.string(),
  provider: z.string().nullable().optional(),
  coverageCount: z.number().int().nonnegative(),
  averageBilledTotal: z.number().nonnegative().nullable(),
  byDestination: z.array(backupDestinationSchema),
  designFit: fallbackDesignFitSchema.nullable(),
  switchingFacts: z.array(fallbackSwitchingFactSchema),
  qualitySignals: z.array(fallbackQualitySignalSchema),
  overlapCount: z.number().int().nonnegative().optional(),
  rivalCheaperCount: z.number().int().nonnegative().optional(),
  medianSavingPercent: z.number().nullable().optional(),
});

const similarBlankSchema = z.strictObject({
  canonicalProductId: z.string(),
  name: z.string(),
  url: z.url(),
  similarity: z.string(),
  sharedTraits: z.array(z.string()),
  differences: z.array(z.string()),
  backups: z.array(fallbackCandidateSchema),
});

export const findFallbackSupplierInputSchema = z.strictObject({
  canonicalProductId: canonicalProductIdSchema.optional(),
  supplierUrl: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .optional()
    .describe("Supplier product link to match without fetching it."),
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("Product search text when the product id is unknown."),
  currentSupplier: supplierIdSchema.describe("Supplier the seller uses today."),
  currentProvider: publicIdSchema
    .optional()
    .describe("Current print provider name or id for a marketplace."),
  destinations: z
    .array(destinationSchema)
    .min(1)
    .max(5)
    .describe("Buyer countries to check backup coverage for (1 to 5)."),
  currency: optionalCurrencySchema,
  choices: fallbackChoicesSchema.optional(),
  optionKey: z
    .string()
    .min(1)
    .max(2048)
    .optional()
    .describe("Exact configuration key from get_product_options."),
  pricingTier: z.enum(PRICING_TIER_KEYS).default("base"),
  design: fallbackDesignSchema
    .optional()
    .describe("Optional artwork dimensions to verify print-area fit."),
  includeSimilarBlanks: z
    .boolean()
    .default(false)
    .describe("Also return top 3 similar products separately from exact matches."),
  includeQualityRisks: z
    .boolean()
    .default(true)
    .describe("Attach dated quality risk summaries when available."),
  limit: z.number().int().min(1).max(15).default(5),
});

export const findFallbackSupplierOutputSchema = publicResult({
  mode: z.enum(["product", "supplier"]),
  product: z
    .strictObject({
      canonicalProductId: z.string(),
      name: z.string(),
      url: z.url(),
      optionLabel: z.string().nullable().optional(),
      optionKey: z.string().nullable().optional(),
    })
    .nullable(),
  currentSupplier: z.strictObject({
    supplierId: supplierIdSchema,
    name: z.string(),
    provider: z.string().nullable().optional(),
    destinations: z.array(currentDestinationSchema),
  }),
  backups: z.array(fallbackCandidateSchema),
  similarBlanks: z.array(similarBlankSchema),
  url: z.url(),
  checkedAt: z.string(),
  caveats: z.array(z.string()),
});

export const findFallbackSupplierTool = {
  title: "Find fallback POD suppliers",
  description:
    "Find backup POD suppliers for a product or supplier link across 1-5 destinations, with delivered cost and delivery deltas, optional artwork fit, similar blanks, and switching risks.",
  inputSchema: findFallbackSupplierInputSchema,
  outputSchema: findFallbackSupplierOutputSchema,
  cacheSeconds: 300,
} as const;

export type FindFallbackSupplierInput = z.output<
  typeof findFallbackSupplierInputSchema
>;
export type FindFallbackSupplierOutput = z.output<
  typeof findFallbackSupplierOutputSchema
>;
export type FallbackCandidate = z.output<typeof fallbackCandidateSchema>;
export type FallbackDesignFit = z.output<typeof fallbackDesignFitSchema>;
export type FallbackQualitySignal = z.output<typeof fallbackQualitySignalSchema>;
export type FallbackSwitchingFact = z.output<typeof fallbackSwitchingFactSchema>;
export type FallbackSimilarBlank = z.output<typeof similarBlankSchema>;
