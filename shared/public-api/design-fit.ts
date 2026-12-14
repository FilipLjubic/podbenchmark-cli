import { z } from "zod";
import {
  canonicalProductIdSchema,
  currencySchema,
  destinationSchema,
  optionalCurrencySchema,
  pageInputShape,
  pageOutputShape,
  publicIdSchema,
  publicResult,
  supplierIdSchema,
} from "./common";

const length = z.number().positive();
const rectangle = z.strictObject({ width: length, height: length });
const print = z.strictObject({
  method: publicIdSchema,
  placement: publicIdSchema,
});
const design = rectangle.extend({
  unit: z.enum(["mm", "cm", "in"]),
  filePixels: z
    .strictObject({ width: z.int().positive(), height: z.int().positive() })
    .optional()
    .describe(
      "Original file width and height in pixels for a resolution check. Do not send an image or URL."
    ),
});
const quote = z.strictObject({
  product: z.number(),
  shipping: z.number().nullable(),
  deliveredTotal: z.number().nullable(),
  estimated: z.boolean().optional(),
  fulfillmentRegion: z.string().nullable(),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
});
const option = z.strictObject({
  supplierId: supplierIdSchema,
  provider: z.string().nullable(),
  productName: z.string(),
  size: z.string(),
  areaMm: rectangle.nullable(),
  areaConflict: z.boolean(),
  room: z.enum(["enough", "too-small", "unknown", "conflict"]).nullable(),
  shortfallMm: z
    .strictObject({
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    })
    .nullable(),
  minimumDpi: length.nullable(),
  recommendedDpi: length.nullable(),
  file: z
    .enum(["meets-minimum", "below-minimum", "different-shape", "unknown"])
    .nullable(),
  effectiveDpi: z.number().nullable(),
  scalingWarning: z.boolean(),
  offsetStatus: z.enum(["known", "unknown", "conflict"]),
  placementOffset: z
    .strictObject({
      x: z.number(),
      y: z.number(),
      unit: z.literal("mm"),
      origin: z.string(),
    })
    .nullable(),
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
  quote: quote
    .nullable()
    .describe(
      "One standard item, product plus shipping before duty and tax. No price for combined placements."
    ),
});

export const checkDesignFit = {
  title: "Check design fit",
  description:
    "Compare upright print areas across suppliers, print providers and garment sizes for one product and color. Omit design to browse measured areas. With a design, check unscaled width and height, file resolution, scaling warnings, stock and price separately. Enough room does not guarantee the final print size.",
  inputSchema: z.strictObject({
    canonicalProductId: canonicalProductIdSchema,
    destination: destinationSchema,
    currency: optionalCurrencySchema,
    color: publicIdSchema
      .optional()
      .describe("Exact color name. Defaults to Black when available."),
    print: print
      .optional()
      .describe(
        "Use a method and placement from choices. Defaults to front DTG when available."
      ),
    design: design
      .optional()
      .describe(
        "Intended printed dimensions, upright without rotation or resizing."
      ),
    sizes: z
      .array(publicIdSchema)
      .optional()
      .describe("Exact size labels, for example M and L."),
    supplierId: supplierIdSchema.optional(),
    provider: publicIdSchema
      .optional()
      .describe("Exact print provider name, such as Marco Fine Arts."),
    additionalPlacements: z
      .array(publicIdSchema)
      .default([])
      .describe(
        "Other placements to check for conflicts. Prices are for single placements only."
      ),
    ...pageInputShape,
  }),
  outputSchema: publicResult({
    canonicalProductId: canonicalProductIdSchema,
    url: z.url(),
    destination: destinationSchema,
    currency: currencySchema,
    color: z.string(),
    colors: z.array(z.string()),
    print,
    choices: z.array(print),
    sizes: z.array(z.string()),
    designMm: rectangle.nullable(),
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
    rows: z.array(option),
    ...pageOutputShape,
  }),
  cacheSeconds: 600,
};
