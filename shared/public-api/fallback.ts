import { z } from "zod";
import { PRICING_TIER_KEYS } from "../pricing/types";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import {
  canonicalProductInputSchema,
  currencySchema,
  destinationSchema,
  optionalCurrencySchema,
  publicIdSchema,
  publicResult,
  publicSellerFeedbackSummarySchema,
  supplierIdSchema,
  supplierInputSchema,
  uniqueMarkets,
} from "./common";
import { checkDesign, designShape } from "./design-fit";
import { deferredSchema, once } from "./deferred";

const fallbackChoicesSchema = once(() => z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
  .refine(value => Object.keys(value).length <= 15, "At most 15 choices.")
  .describe('Choices by field, such as { "size": "m", "color": "black" }.'));

const fallbackDesignSchema = once(() => z
  .strictObject({
    ...designShape(),
    method: publicIdSchema().optional(),
    placement: publicIdSchema().optional(),
  })
  .superRefine(checkDesign));

const dutyOutcomeSchema = once(() => z.enum([
  "charged",
  "not_applicable",
  "estimated",
  "unknown",
]));

const currentDestinationSchema = once(() => z.strictObject({
  destination: destinationSchema,
  currency: currencySchema(),
  delivered: z.number().nonnegative().nullable(),
  billedTotal: z.number().nonnegative().nullable(),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
  dutyOutcome: dutyOutcomeSchema().nullable(),
  available: z.boolean(),
}));

const backupDestinationSchema = once(() => z.strictObject({
  destination: destinationSchema,
  provider: z
    .string()
    .optional()
    .describe("The print shop here, when it differs from the backup's own."),
  currency: currencySchema(),
  available: z.boolean(),
  delivered: z.number().nonnegative().nullable(),
  billedTotal: z.number().nonnegative().nullable(),
  dutyOutcome: dutyOutcomeSchema().nullable(),
  costDelta: z.number().nullable(),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
  deliveryDaysDeltaMin: z.number().nullable(),
  deliveryDaysDeltaMax: z.number().nullable(),
  comparable: z.boolean(),
  importNote: z
    .string()
    .optional()
    .describe("Where it ships from and what the buyer may owe on import."),
  url: z
    .url()
    .nullable()
    .describe("Set on the first available country only; one link per backup."),
  actionUrl: z.url().nullable(),
  link: z.url().optional(),
  overlapCount: z.number().int().nonnegative().optional(),
  rivalCheaperCount: z.number().int().nonnegative().optional(),
  medianSavingPercent: z.number().nullable().optional(),
}));

const fallbackDesignFitSchema = once(() => z.strictObject({
  status: z
    .enum(["fits", "smaller_area", "too_large", "low_dpi", "unknown"])
    .describe(
      "With a design: whether it fits. Without one: whether a file made for the current supplier's print area fits this one."
    ),
  shortfallMm: z
    .strictObject({
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    })
    .nullable()
    .optional(),
  effectiveDpi: z.number().nullable().optional(),
  note: z.string().nullable().optional(),
}));

const fallbackQualitySignalSchema = once(() => z.strictObject({
  summary: z.string(),
  evidenceLane: z.string(),
  observedRange: z.string(),
  sampleSize: z.number().int().nonnegative(),
  group: z.enum(["fulfillment_support", "print_product"]).optional(),
}));

const fallbackSwitchingFactSchema = once(() => z.strictObject({
  label: z.string(),
  value: z.string(),
  verifiedAt: z.string().nullable().optional(),
}));

const printerOverlapSchema = once(() => z.strictObject({
  status: z.enum(["same_printer", "may_share_printer", "not_confirmed"]),
  note: z.string(),
}));

const switchingStepsSchema = once(() => z.strictObject({
  status: z
    .enum(["confirmed", "not_possible", "not_confirmed"])
    .describe("Whether a live listing can move without being made again."),
  summary: z.string(),
  moves: z.array(
    z.strictObject({
      title: z.string(),
      steps: z.array(z.string()).readonly(),
      warning: z.string().optional(),
      channels: z.array(z.enum(SALES_CHANNELS)).readonly().optional(),
      source: z.url(),
      checkedAt: z.string(),
    })
  ).readonly(),
}));

const samePlatformSchema = once(() => z.strictObject({
  printers: z.array(
    z.strictObject({
      provider: z.string(),
      coverageCount: z.number().int().nonnegative(),
      averageBilledTotal: z.number().nonnegative().nullable(),
      byDestination: z.array(
        z.strictObject({
          destination: destinationSchema,
          currency: currencySchema(),
          billedTotal: z.number().nonnegative().nullable(),
          costDelta: z.number().nullable(),
          deliveryDaysMin: z.number().nullable(),
          deliveryDaysMax: z.number().nullable(),
        })
      ),
      designFit: fallbackDesignFitSchema().nullable(),
    })
  ),
  howToSwitch: switchingStepsSchema(),
}));

const fallbackCandidateSchema = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  supplierName: z.string(),
  provider: z.string().nullable().optional(),
  coverageCount: z.number().int().nonnegative(),
  averageBilledTotal: z.number().nonnegative().nullable(),
  byDestination: z.array(backupDestinationSchema()),
  printerOverlap: printerOverlapSchema()
    .optional()
    .describe(
      "Whether this backup and the current supplier use the same print shop. Independence is never confirmed."
    ),
  caution: z
    .string()
    .nullable()
    .optional()
    .describe("Why this one is not an easy choice, in a few words."),
  designFit: fallbackDesignFitSchema().nullable(),
  howToSwitch: switchingStepsSchema()
    .optional()
    .describe("Steps for moving live listings, on the recommended backup only."),
  switchingFacts: z.array(fallbackSwitchingFactSchema()),
  qualitySignals: z.array(fallbackQualitySignalSchema()),
  sellerFeedback: publicSellerFeedbackSummarySchema().optional(),
  overlapCount: z.number().int().nonnegative().optional(),
  rivalCheaperCount: z.number().int().nonnegative().optional(),
  medianSavingPercent: z.number().nullable().optional(),
}));

const similarBlankSchema = once(() => z.strictObject({
  canonicalProductId: z.string(),
  name: z.string(),
  url: z.url(),
  similarity: z.string(),
  sharedTraits: z.array(z.string()),
  differences: z.array(z.string()),
  optionLabel: z
    .string()
    .nullable()
    .describe("The size and color these prices are for."),
  backups: z
    .array(fallbackCandidateSchema())
    .describe(
      "Who sells this similar product, the seller's current supplier included. costDelta is against what the seller pays now for their own product."
    ),
}));

export const findFallbackSupplierInputSchema = deferredSchema(() => z.strictObject({
  canonicalProductId: canonicalProductInputSchema.optional(),
  supplierUrl: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .optional()
    .describe("Supplier product link."),
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("Product name, when the id is unknown."),
  currentSupplier: supplierInputSchema.describe("Supplier the seller uses today."),
  currentProvider: publicIdSchema()
    .optional()
    .describe("Print provider used today, by name."),
  destinations: z
    .array(destinationSchema)
    .min(1)
    .max(5)
    .overwrite(uniqueMarkets)
    .describe("Buyer countries."),
  currency: optionalCurrencySchema(),
  choices: fallbackChoicesSchema().optional(),
  optionKey: z
    .string()
    .min(1)
    .max(2048)
    .optional()
    .describe("From get_product_options."),
  pricingTier: z.enum(PRICING_TIER_KEYS).default("base"),
  salesChannel: z
    .enum(SALES_CHANNELS)
    .optional()
    .describe(
      "Where the seller sells."
    ),
  design: fallbackDesignSchema()
    .optional()
    .describe("The file's pixels or the printed size, to check it fits."),
  includeSimilarBlanks: z
    .boolean()
    .optional()
    .describe(
      "Default: only when no good backup exists."
    ),
  includeQualityRisks: z
    .boolean()
    .default(true)
    .describe("Add dated seller reports."),
  limit: z.number().int().min(1).max(15).default(5),
}));

export const findFallbackSupplierOutputSchema = deferredSchema(() => publicResult({
  answer: z
    .string()
    .describe("The backup to name, why, and what the switch costs."),
  mode: z.enum(["product", "supplier"]),
  recommendedSupplierId: supplierIdSchema.nullable(),
  runnerUpSupplierId: supplierIdSchema.nullable(),
  backupsByCountry: z
    .array(
      z.strictObject({
        destinations: z.array(destinationSchema),
        supplierId: supplierIdSchema,
      })
    )
    .optional()
    .describe("Set when different countries need different backups."),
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
    providerAssumed: z
      .boolean()
      .describe("True when the seller named no printer and we used one."),
    providerNote: z
      .string()
      .nullable()
      .describe(
        "What we assumed about the seller's printer, or why it has no price."
      ),
    destinations: z.array(currentDestinationSchema()),
  }),
  samePlatform: samePlatformSchema()
    .nullable()
    .describe(
      "Other print shops on the platform the seller already uses, and how to change to one."
    ),
  backups: z.array(fallbackCandidateSchema()),
  similarBlanks: z.array(similarBlankSchema()),
  url: z.url(),
  checkedAt: z.string(),
  caveats: z.array(z.string()),
  affiliateDisclosure: z
    .string()
    .optional()
    .describe("Show this next to a backup's link; set when one is paid."),
}));

export const findFallbackSupplierTool = {
  title: "Find a backup supplier",
  description:
    "Backup supplier: cost and delivery change, reviews, shared printers, how to move.",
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
export type FallbackCandidate = z.output<ReturnType<typeof fallbackCandidateSchema>>;
export type FallbackDesignFit = z.output<ReturnType<typeof fallbackDesignFitSchema>>;
export type FallbackQualitySignal = z.output<ReturnType<typeof fallbackQualitySignalSchema>>;
export type FallbackSwitchingFact = z.output<ReturnType<typeof fallbackSwitchingFactSchema>>;
export type FallbackSimilarBlank = z.output<ReturnType<typeof similarBlankSchema>>;
export type FallbackPrinterOverlap = z.output<ReturnType<typeof printerOverlapSchema>>;
export type FallbackSamePlatform = z.output<ReturnType<typeof samePlatformSchema>>;
export type FindFallbackSupplierSuccess = Extract<
  FindFallbackSupplierOutput,
  { ok: true }
>;
