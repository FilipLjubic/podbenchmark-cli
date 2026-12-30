import { z } from "zod";
import {
  canonicalProductIdSchema,
  canonicalProductInputSchema,
  currencySchema,
  destinationSchema,
  optionalCurrencySchema,
  pageInputShape,
  pageOutputShape,
  publicIdSchema,
  publicResult,
  supplierIdSchema,
  supplierInputSchema,
} from "./common";
import { exportFileSchema } from "./export-file";
import { deferredSchema, once } from "./deferred";

const length = once(() => z.number().positive());
const rectangle = once(() => z.strictObject({ width: length(), height: length() }));
const print = once(() => z.strictObject({
  method: publicIdSchema(),
  placement: publicIdSchema(),
}));
const UNITS = "Use mm, cm, in or px.";
/** A seller's file in pixels, or a printed size, for every tool that checks artwork. */
export const designShape = once(() => ({
  width: length().optional(),
  height: length().optional(),
  unit: z
    .enum(["mm", "cm", "in", "px"])
    .optional()
    .describe("px means width and height are the file's pixels."),
  filePixels: z
    .strictObject({ width: z.int().positive(), height: z.int().positive() })
    .optional()
    .describe(
      "The file's width and height in pixels. Enough on its own. Do not send an image or URL."
    ),
}));
type Design = z.output<z.ZodObject<ReturnType<typeof designShape>>>;

export function checkDesign(value: Design, context: z.RefinementCtx) {
  const sized = value.width !== undefined || value.height !== undefined;
  const problem = (path: string[], message: string) =>
    context.addIssue({ code: "custom", path, message });
  if (!sized && !value.filePixels)
    problem([], `Send filePixels, or width and height with a unit. ${UNITS}`);
  if (sized && value.width === undefined)
    problem(["width"], "Send the width too.");
  if (sized && value.height === undefined)
    problem(["height"], "Send the height too.");
  if (sized && !value.unit) problem(["unit"], `Say which unit. ${UNITS}`);
}
const design = once(() => z.strictObject(designShape()).superRefine(checkDesign));
const quote = once(() => z.strictObject({
  product: z.number(),
  shipping: z.number().nullable(),
  deliveredTotal: z.number().nullable(),
  estimated: z.boolean().optional(),
  fulfillmentRegion: z.string().nullable(),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
}));
const option = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  provider: z.string().nullable(),
  productName: z.string(),
  size: z.string(),
  areaMm: rectangle().nullable(),
  areaConflict: z.boolean(),
  room: z.enum(["enough", "too-small", "unknown", "conflict"]).nullable(),
  shortfallMm: z
    .strictObject({
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    })
    .nullable(),
  minimumDpi: length().nullable(),
  recommendedDpi: length().nullable(),
  file: z
    .enum(["meets-minimum", "below-minimum", "different-shape", "unknown"])
    .nullable(),
  effectiveDpi: z.number().nullable(),
  exportFile: exportFileSchema()
    .nullable()
    .optional()
    .describe("The file to export; null when the supplier's size is not confirmed."),
  fileAdvice: z
    .string()
    .optional()
    .describe("Whether the seller's file is big enough, and the size to export if not."),
  scalingWarning: z.boolean(),
  offsetStatus: z.enum(["known", "unknown", "conflict"]),
  placementOffset: z
    .strictObject({
      x: z.number(),
      y: z.number(),
      unit: z.literal("mm"),
      origin: z.string(),
      measuredFrom: z.string().optional(),
    })
    .nullable()
    .describe(
      "Where the area starts. y runs straight down from measuredFrom. Without measuredFrom we don't know what the supplier measures from."
    ),
  excludes: z.array(z.string()),
  conflicts: z
    .array(z.string())
    .describe(
      "Stated conflicts with the extra placements. An empty list cannot confirm the combination."
    ),
  stock: z.enum([
    "unknown",
    "in-stock",
    "on-demand",
    "out-of-stock",
    "discontinued",
  ]),
  priceStatus: z.enum([
    "quoted",
    "no-comparable-offer",
    "bundle-unpriced",
    "fx-unavailable",
    "shipping-unknown",
    "stock-exception",
    "route-restricted",
  ]),
  quote: quote()
    .nullable()
    .describe(
      "One standard item, product plus shipping before duty and tax. No price for combined placements."
    ),
}));

const recommended = once(() => z.strictObject({
  supplierId: supplierIdSchema,
  supplier: z.string(),
  provider: z.string().nullable(),
  productName: z.string(),
  sizes: z.array(z.string()),
  deliveredTotal: z
    .number()
    .describe("The lowest total of these sizes, before duty and tax."),
  exportFile: exportFileSchema()
    .nullable()
    .optional()
    .describe("One file that covers these sizes; null when not confirmed."),
  link: z
    .url()
    .describe("The supplier's site or sign-up page. Give it to the seller."),
}));

export const checkDesignFit = {
  title: "Check design fit",
  description:
    "Get the file size to export for one product at each supplier, in pixels and inches, and whether the seller's own file is big enough. Send the file's pixels alone, or the printed size wanted. Works for clothing, posters, canvas and mugs.",
  inputSchema: deferredSchema(() => z.strictObject({
    canonicalProductId: canonicalProductInputSchema,
    destination: destinationSchema,
    currency: optionalCurrencySchema(),
    color: publicIdSchema()
      .optional()
      .describe("Exact color name. Defaults to Black when available."),
    print: print()
      .optional()
      .describe(
        "Use a method and placement from choices. Defaults to front DTG when available."
      ),
    design: design()
      .optional()
      .describe(
        "The seller's file in pixels, or the printed size wanted, upright and unscaled."
      ),
    sizes: z
      .array(publicIdSchema())
      .optional()
      .describe("Exact size labels, for example M and L, or 18x24 in."),
    supplierId: supplierInputSchema.optional(),
    provider: publicIdSchema()
      .optional()
      .describe("Exact print provider name, such as Marco Fine Arts."),
    additionalPlacements: z
      .array(publicIdSchema())
      .default([])
      .describe("Extra placements for conflict check (unpriced)."),
    ...pageInputShape(),
  })),
  outputSchema: deferredSchema(() => publicResult({
    canonicalProductId: canonicalProductIdSchema,
    answer: z
      .string()
      .describe("Which supplier to use for this design, in words."),
    recommended: recommended()
      .nullable()
      .describe(
        "The supplier compare_product starts with when its size is confirmed, else the cheapest with enough good reviews; among sizes asked for, one covering the most. The answer says when its print area is unknown. Null when no size is known."
      ),
    affiliateDisclosure: z
      .string()
      .nullable()
      .describe(
        "Say this beside recommended.link; null when the link earns nothing."
      ),
    url: z.url(),
    destination: destinationSchema,
    currency: currencySchema(),
    color: z.string(),
    colors: z.array(z.string()),
    print: print()
      .nullable()
      .describe("Null for wall art and mugs, which have one print."),
    choices: z.array(print()),
    sizes: z.array(z.string()),
    designMm: rectangle().nullable(),
    additionalPlacements: z.array(z.string()),
    bySize: z
      .array(
        z.strictObject({
          size: z.string(),
          measured: z.int().nonnegative(),
          withRoom: z.int().nonnegative().nullable(),
          withRoomAndPrice: z.int().nonnegative().nullable(),
        })
      )
      .describe(
        "Counts cover all matching options, not just this page. Room and a price do not confirm stock, file quality or final print size."
      ),
    stockExceptions: z
      .array(
        z.strictObject({
          supplierId: supplierIdSchema,
          color: z.string(),
          size: z.string(),
          reason: z.enum(["DISCONTINUED", "OUT_OF_STOCK"]),
        })
      )
      .describe("Known stock warnings, including sizes with no offer."),
    rows: z.array(option()),
    ...pageOutputShape(),
  })),
  cacheSeconds: 600,
};
