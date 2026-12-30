import { z } from "zod";
import { destinationSchema, publicResult } from "./common";
import { deferredSchema, once } from "./deferred";

const daysRangeSchema = once(() => z.strictObject({
  min: z.number().int().nonnegative(),
  max: z.number().int().nonnegative(),
}));

const providerScoreSchema = once(() => z.strictObject({
  overall: z.number().min(0).max(10),
  quality: z.number().min(0).max(10).nullable(),
  productionSpeed: z.number().min(0).max(10).nullable(),
  samplesAndShipping: z.number().min(0).max(10).nullable(),
  scoreDate: z.string().nullable(),
  sourceAttribution: z.literal("Printify Performance Score (0-10)"),
}));

const providerRivalSchema = once(() => z.strictObject({
  providerId: z.string(),
  sharedProducts: z.number().int().nonnegative(),
  thisCheaper: z.number().int().nonnegative(),
  rivalCheaper: z.number().int().nonnegative(),
  medianGap: z.number().finite(),
}));

const printifyProviderRowSchema = once(() => z.strictObject({
  providerId: z.string(),
  slug: z.string(),
  name: z.string(),
  country: z.string().nullable(),
  isRoutingProgram: z.boolean(),
  score: providerScoreSchema().nullable(),
  status: z.enum(["ships", "restricted", "none", "unknown"]),
  products: z.number().int().nonnegative().nullable(),
  offers: z.number().int().nonnegative().nullable(),
  inStockShare: z.number().min(0).max(1).nullable(),
  shipping: z.number().nonnegative().nullable(),
  currency: z.string().nullable(),
  productionDays: daysRangeSchema().nullable(),
  deliveryDays: daysRangeSchema().nullable(),
  cheapestShare: z.number().min(0).max(1).nullable(),
  topRivals: z.array(providerRivalSchema()),
  brandingTags: z.array(z.string()),
  technologies: z.array(z.string()),
  qualityNotes: z.array(z.string()),
}));

const retiredAliasSchema = once(() => z.strictObject({
  requested: z.string(),
  aliasSlug: z.string(),
  legacyName: z.string(),
  status: z.literal("retired"),
  replacementProviderId: z.string().nullable(),
  note: z.string(),
}));

const heldProviderSchema = once(() => z.strictObject({
  providerId: z.string(),
  name: z.string(),
  reason: z.string(),
  observedAt: z.string(),
  sourceUrl: z.url(),
}));

export const PRINTIFY_PROVIDER_SORT_KEYS = [
  "score",
  "cheapest",
  "delivery",
  "in_stock",
] as const;

export const comparePrintifyProvidersInputSchema = deferredSchema(() => z.strictObject({
  destination: destinationSchema.default("US"),
  providerIds: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(10)
    .optional(),
  category: z.string().trim().min(1).max(80).optional(),
  technology: z.string().trim().min(1).max(40).optional(),
  includeChoice: z.boolean().default(true),
  sortBy: z
    .enum(PRINTIFY_PROVIDER_SORT_KEYS)
    .default("score")
    .describe(
      "score puts shops that deliver to the destination quickly with a real range first, best score first among them."
    ),
  limit: z.number().int().min(1).max(20).default(10),
}));

export const comparePrintifyProvidersOutputSchema = deferredSchema(() => publicResult({
  answer: z
    .string()
    .describe(
      "Which print shop to pick, what a cheaper one saves and what Printify Choice costs, in words."
    ),
  destination: destinationSchema,
  checkedAt: z.string().nullable(),
  providers: z.array(printifyProviderRowSchema()),
  retiredAliases: z.array(retiredAliasSchema()),
  heldProviders: z.array(heldProviderSchema()),
  url: z.url(),
  caveats: z.array(z.string()),
}));

export const comparePrintifyProvidersTool = {
  title: "Compare Printify providers",
  description:
    "Compare Printify print providers by performance score, shipping, delivery days, stock, cheapest share, and quality notes for a destination. Resolves retired aliases and flags Printify Choice routing.",
  inputSchema: comparePrintifyProvidersInputSchema,
  outputSchema: comparePrintifyProvidersOutputSchema,
  cacheSeconds: 1800,
} as const;

export type ComparePrintifyProvidersInput = z.output<
  typeof comparePrintifyProvidersInputSchema
>;
export type ComparePrintifyProvidersOutput = z.output<
  typeof comparePrintifyProvidersOutputSchema
>;
export type ComparePrintifyProvidersSuccess = Extract<
  ComparePrintifyProvidersOutput,
  { ok: true }
>;
export type PrintifyProviderRow = z.output<ReturnType<typeof printifyProviderRowSchema>>;
export type PrintifyRetiredAliasResult = z.output<ReturnType<typeof retiredAliasSchema>>;
export type PrintifyHeldProvider = z.output<ReturnType<typeof heldProviderSchema>>;
