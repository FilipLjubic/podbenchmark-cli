import { z } from "zod";
import {
  canonicalProductInputSchema,
  currencySchema,
  destinationSchema,
  optionalCurrencySchema,
  publicResult,
  publicSellerFeedbackSummarySchema,
  supplierIdSchema,
  supplierInputSchema,
} from "./common";
import { deferredSchema, once } from "./deferred";

const planChoicesSchema = once(() => z
  .record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(100))
  .refine(value => Object.keys(value).length <= 10, "At most 10 choices."));

const planBreakevenItemSchema = once(() => z.strictObject({
  canonicalProductId: canonicalProductInputSchema.optional(),
  query: z.string().trim().min(1).max(160).optional(),
  choices: planChoicesSchema().optional(),
  optionKey: z.string().min(1).max(2048).optional(),
  monthlyOrders: z.number().int().min(1).max(1_000_000),
}));

const spendUnlockThresholdSchema = once(() => z.strictObject({
  amount: z.number().positive(),
  currency: z.string(),
  period: z.enum(["annual", "monthly"]),
  note: z.string(),
}));

const planEvaluationSchema = once(() => z.strictObject({
  planId: z.string(),
  planName: z.string(),
  tier: z.enum(["tier1", "tier2"]),
  monthlyFee: z.number().nonnegative().nullable(),
  feeCurrency: z.string().nullable(),
  feeSource: z.string().nullable(),
  feeVerifiedAt: z.string().nullable(),
  spendUnlockThreshold: spendUnlockThresholdSchema().nullable(),
  totalMonthlyOrders: z.number().int().nonnegative(),
  comparableMonthlyOrders: z.number().int().nonnegative(),
  unpricedItems: z.number().int().nonnegative(),
  weightedSavingsPerOrder: z.number().nullable(),
  grossMonthlySavings: z.number().nullable(),
  netMonthlyBenefit: z.number().nullable(),
  monthlyTotal: z
    .number()
    .nullable()
    .describe(
      "The month's orders on this plan, delivered, plus its fee; null when any item or the fee is unknown."
    ),
  annualNetBenefit: z.number().nullable(),
  breakevenOrdersPerMonth: z.number().int().positive().nullable(),
  recommendation: z.enum(["worth_it", "not_yet", "unknown"]),
  note: z.string(),
}));

const dutyOutcomeSchema = once(() => z.enum([
  "charged",
  "not_applicable",
  "estimated",
  "unknown",
]));

const itemBreakdownSchema = once(() => z.strictObject({
  query: z.string().nullable(),
  canonicalProductId: z.string().nullable(),
  productName: z.string().nullable(),
  optionLabel: z.string().nullable(),
  monthlyOrders: z.number().int().positive(),
  baseBilledTotal: z.number().nonnegative().nullable(),
  baseProductPrice: z.number().nonnegative().nullable().optional(),
  tier1BilledTotal: z.number().nonnegative().nullable(),
  tier2BilledTotal: z.number().nonnegative().nullable(),
  tier1SavingsPerOrder: z.number().nullable(),
  tier2SavingsPerOrder: z.number().nullable(),
  dutyOutcome: dutyOutcomeSchema().nullable(),
  comparable: z.boolean(),
  note: z.string().nullable(),
}));

export const calculatePlanBreakevenInputSchema = deferredSchema(() => z.strictObject({
  supplierId: supplierInputSchema,
  destination: destinationSchema.default("US"),
  currency: optionalCurrencySchema(),
  items: z.array(planBreakevenItemSchema()).min(1).max(15),
  billingCycle: z.enum(["monthly", "annual"]).default("monthly"),
  customMonthlyFee: z.number().nonnegative().max(100_000).optional(),
}));

export const calculatePlanBreakevenOutputSchema = deferredSchema(() => publicResult({
  supplierId: supplierIdSchema,
  supplierName: z.string(),
  destination: destinationSchema,
  currency: currencySchema(),
  billingCycle: z.enum(["monthly", "annual"]),
  answer: z
    .string()
    .describe("The advice in words: which plan, what it saves and the risk."),
  link: z
    .url()
    .nullable()
    .describe(
      "Where to open or upgrade the supplier account. Give it to the seller with the answer."
    ),
  affiliateDisclosure: z
    .string()
    .nullable()
    .describe("Say this beside the link; null when the link earns nothing."),
  sellerFeedback: publicSellerFeedbackSummarySchema().nullable(),
  plans: z.array(planEvaluationSchema()),
  itemBreakdown: z.array(itemBreakdownSchema()),
  url: z.url(),
  checkedAt: z.string(),
  caveats: z.array(z.string()),
}));

export const calculatePlanBreakevenTool = {
  title: "Calculate plan break-even",
  description:
    "Calculate whether a supplier's paid plan pays for itself across your monthly product mix, with the plan to pick, monthly bill and saving, break-even orders, and the supplier's link.",
  inputSchema: calculatePlanBreakevenInputSchema,
  outputSchema: calculatePlanBreakevenOutputSchema,
  cacheSeconds: 600,
} as const;

export type CalculatePlanBreakevenInput = z.output<
  typeof calculatePlanBreakevenInputSchema
>;
export type CalculatePlanBreakevenOutput = z.output<
  typeof calculatePlanBreakevenOutputSchema
>;
export type CalculatePlanBreakevenSuccess = Extract<
  CalculatePlanBreakevenOutput,
  { ok: true }
>;
export type PlanBreakevenEvaluation = z.output<ReturnType<typeof planEvaluationSchema>>;
export type PlanBreakevenItemBreakdown = z.output<ReturnType<typeof itemBreakdownSchema>>;
export type PlanSpendUnlockThreshold = z.output<
  ReturnType<typeof spendUnlockThresholdSchema>
>;
