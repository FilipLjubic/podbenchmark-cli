import { z } from "zod";
import { destinationSchema, publicResult, supplierIdSchema, supplierInputSchema } from "./common";
import { deferredSchema, once } from "./deferred";

export const ORDER_DEADLINE_SEASONS = [
  "christmas-2026",
  "valentines-2027",
  "lunar-new-year-2027",
] as const;

export const orderDeadlineSeasonSchema = once(() => z.enum(ORDER_DEADLINE_SEASONS));

const calendarDateSchema = once(() => z.iso.date());

const officialCutoffSchema = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  supplierName: z.string(),
  productGroup: z.string().describe("Which products the date covers."),
  shippingMethod: z.string().describe("Standard, Express or the faster method named by the supplier."),
  orderByDate: calendarDateSchema()
    .nullable()
    .describe("Published last order date; null when the supplier posted none for this season."),
  status: z
    .enum(["open", "passed", "not_published"])
    .describe("open before the cutoff, passed after it, not_published when no date exists."),
  daysRemaining: z
    .number()
    .int()
    .nullable()
    .describe("Days from orderDate to orderByDate, negative once passed; null when not published."),
  timezone: z
    .string()
    .nullable()
    .describe("The supplier's stated cutoff timezone; null when it states none."),
  checkedOn: calendarDateSchema(),
  regionNote: z
    .string()
    .nullable()
    .describe("Fulfilment or origin caveat under the cutoff; null when none is stated."),
}));

const closureSchema = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  supplierName: z.string(),
  closedFrom: calendarDateSchema().nullable(),
  closedTo: calendarDateSchema().nullable(),
  impactNote: z.string().describe("Which facility or product the closure affects, in words."),
  checkedOn: calendarDateSchema(),
}));

const arrivalEstimateSchema = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  basis: z
    .literal("estimate_not_holiday_guarantee")
    .describe("Normal delivery-window arithmetic, not a holiday guarantee."),
  deliveryDaysMin: z.number().int().nonnegative().nullable(),
  deliveryDaysMax: z.number().int().nonnegative().nullable(),
  latestOrderDateEstimate: calendarDateSchema()
    .nullable()
    .describe("targetDate minus deliveryDaysMax; null when delivery days are unknown."),
  feasible: z
    .enum(["likely", "tight", "unlikely", "unknown"])
    .describe("likely with 3+ spare days, tight with 0-2, unlikely when late, unknown without delivery days."),
}));

const lagCaveatSchema = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  note: z.string(),
  source: z.string(),
}));

export const checkOrderDeadlinesInputSchema = deferredSchema(() => z.strictObject({
  destination: destinationSchema,
  season: orderDeadlineSeasonSchema()
    .optional()
    .describe("Holiday season to check; defaults from targetDate or orderDate."),
  targetDate: calendarDateSchema()
    .optional()
    .describe("Date the customer needs the order to arrive, as YYYY-MM-DD."),
  orderDate: calendarDateSchema()
    .optional()
    .describe("Date the order is placed, as YYYY-MM-DD; defaults to today UTC."),
  productGroup: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .optional()
    .describe("Narrow cutoffs to a product group, such as apparel, wall-art or mugs."),
  supplierIds: z
    .array(supplierInputSchema)
    .min(1)
    .max(20)
    .optional()
    .describe("Narrow results to these supplier ids."),
  includeObservedLag: z
    .boolean()
    .default(true)
    .describe("Include seller-reported handoff-lag caveats."),
}));

export const checkOrderDeadlinesOutputSchema = deferredSchema(() => publicResult({
  destination: destinationSchema,
  season: orderDeadlineSeasonSchema(),
  targetDate: calendarDateSchema().nullable(),
  orderDate: calendarDateSchema(),
  url: z.url().describe("The holiday deadline page for this market."),
  officialCutoffs: z
    .array(officialCutoffSchema())
    .describe("Published supplier cutoffs: still open first, soonest first; then unpublished, then the ones most recently passed."),
  closures: z
    .array(closureSchema())
    .describe("Holiday factory closures, including Lunar New Year where relevant."),
  arrivalEstimates: z
    .array(arrivalEstimateSchema())
    .describe("Normal delivery-window estimates when targetDate is supplied."),
  lagCaveats: z
    .array(lagCaveatSchema())
    .describe("The latest seller-reported delay for each supplier asked about, or for each one still taking orders."),
  notPublishedSuppliers: z
    .array(supplierIdSchema)
    .describe("Covered suppliers with no published cutoff date for this season and destination."),
}));

export const checkOrderDeadlinesTool = {
  title: "Check holiday order deadlines",
  description:
    "Check POD supplier holiday order cutoffs, Lunar New Year closures, and arrival feasibility for a destination and season or target date, with observed handoff-lag notes.",
  inputSchema: checkOrderDeadlinesInputSchema,
  outputSchema: checkOrderDeadlinesOutputSchema,
  cacheSeconds: 3600,
} as const;

export type CheckOrderDeadlinesInput = z.output<
  typeof checkOrderDeadlinesInputSchema
>;
export type CheckOrderDeadlinesOutput = z.output<
  typeof checkOrderDeadlinesOutputSchema
>;
export type CheckOrderDeadlinesSuccess = Extract<
  CheckOrderDeadlinesOutput,
  { ok: true }
>;
