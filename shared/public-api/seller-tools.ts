import { z } from "zod";
import { publicResult } from "./common";
import { deferredSchema, once } from "./deferred";

export const SELLER_TOOL_CATEGORIES = [
  "storefront",
  "etsy-research",
  "mockups",
  "design",
  "automation",
  "calculator",
] as const;

export const SELLER_TOOL_CHANNELS = [
  "etsy",
  "shopify",
  "woocommerce",
  "tiktok-shop",
  "multi-channel",
] as const;

export const SELLER_TOOL_BILLINGS = ["monthly", "annual"] as const;

export const SELLER_TOOLS_CHECKED_AT = "2026-12-20" as const;

export const sellerToolCategorySchema = once(() => z.enum(SELLER_TOOL_CATEGORIES));
export const sellerToolChannelSchema = once(() => z.enum(SELLER_TOOL_CHANNELS));
export const sellerToolBillingSchema = once(() => z.enum(SELLER_TOOL_BILLINGS));

export const findSellerToolsInputSchema = deferredSchema(() => z.strictObject({
  category: sellerToolCategorySchema().optional(),
  channel: sellerToolChannelSchema().optional(),
  query: z.string().trim().min(1).max(120).optional(),
  billing: sellerToolBillingSchema().default("monthly"),
  monthlyOrders: z.number().int().min(1).max(100_000).optional(),
  profitPerOrder: z.number().positive().max(10_000).optional(),
  includeFreeCalculators: z.boolean().default(true),
  limit: z.number().int().min(1).max(25).default(12),
}));

export const sellerToolItemSchema = once(() => z.strictObject({
  id: z.string(),
  name: z.string(),
  category: sellerToolCategorySchema(),
  channels: z.array(sellerToolChannelSchema()),
  summary: z.string(),
  bestFor: z.string(),
  freeTier: z.boolean(),
  startingMonthlyUsd: z.number().nonnegative().nullable(),
  startingAnnualMonthlyUsd: z.number().nonnegative().nullable(),
  pricingNotes: z.string(),
  caveats: z.array(z.string()),
  url: z.url(),
  isAffiliate: z.boolean(),
}));

export const sellerToolStackEstimateSchema = once(() => z.strictObject({
  billing: sellerToolBillingSchema(),
  includedToolIds: z.array(z.string()),
  monthlyFixedUsd: z.number().nonnegative().nullable(),
  annualFixedUsd: z.number().nonnegative().nullable(),
  breakevenOrdersPerMonth: z.number().int().nonnegative().nullable(),
  netAnnualAfterStackUsd: z.number().nullable(),
  note: z.string(),
}));

export const findSellerToolsOutputSchema = deferredSchema(() => publicResult({
  checkedAt: z.literal(SELLER_TOOLS_CHECKED_AT),
  filters: z.strictObject({
    category: sellerToolCategorySchema().nullable(),
    channel: sellerToolChannelSchema().nullable(),
    query: z.string().nullable(),
    billing: sellerToolBillingSchema(),
    includeFreeCalculators: z.boolean(),
    limit: z.number().int().min(1).max(25),
  }),
  tools: z.array(sellerToolItemSchema()),
  stackEstimate: sellerToolStackEstimateSchema().nullable(),
  affiliateDisclosure: z.string().nullable(),
  detailsUrl: z.url(),
  note: z.string().optional(),
}));

export const findSellerToolsTool = {
  title: "Find seller tools",
  description:
    "Free calculators (VAT, duty, margin, DPI) and seller software (stores, Etsy SEO, mockups).",
  inputSchema: findSellerToolsInputSchema,
  outputSchema: findSellerToolsOutputSchema,
  cacheSeconds: 3600,
} as const;

export type SellerToolCategory = z.output<ReturnType<typeof sellerToolCategorySchema>>;
export type SellerToolChannel = z.output<ReturnType<typeof sellerToolChannelSchema>>;
export type SellerToolBilling = z.output<ReturnType<typeof sellerToolBillingSchema>>;
export type FindSellerToolsInput = z.output<typeof findSellerToolsInputSchema>;
export type FindSellerToolsOutput = z.output<typeof findSellerToolsOutputSchema>;
export type FindSellerToolsSuccess = Extract<
  FindSellerToolsOutput,
  { ok: true }
>;
export type SellerToolItem = z.output<ReturnType<typeof sellerToolItemSchema>>;
export type SellerToolStackEstimate = z.output<
  ReturnType<typeof sellerToolStackEstimateSchema>
>;
