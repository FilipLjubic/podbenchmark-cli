import { z } from "zod";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import { PUBLIC_COUNTRIES } from "./countries";
import {
  countrySchema,
  currencyCodeSchema,
  optionalCurrencySchema,
  shopLocationSchema,
  supplierInputSchema,
  uniqueMarkets,
} from "./common";
import { once } from "./deferred";

const namesSchema = once(() => z.array(z.string().trim().min(1).max(120)).min(1));

/** What compare_options takes for a price list; every field is optional beside `destinations`. */
export const costSheetInputShape = once(() => ({
  destinations: z
    .array(countrySchema)
    .min(1)
    .transform(uniqueMarkets)
    .optional()
    .describe(
      'For a price list: every country it ships to, such as ["CA"] or ["US", "GB"].'
    ),
  sizes: namesSchema()
    .optional()
    .describe('Such as ["S", "2XL"]. Leave out for every size.'),
  colors: namesSchema()
    .optional()
    .describe('Such as ["Black"]. Leave out for every color.'),
  suppliers: z
    .array(supplierInputSchema)
    .min(1)
    .transform(ids => [...new Set(ids)])
    .optional()
    .describe(
      "Only these suppliers. Name one to also get its product and variant ids; leave out for every supplier that sells the product."
    ),
  provider: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe(
      "A print provider's name or id, such as Monster Digital. Leave out for the one compare_product shows for each size and color."
    ),
  currency: optionalCurrencySchema(),
  sellingPrice: z
    .number()
    .positive()
    .max(100000)
    .optional()
    .describe("What the customer pays, to show what the seller keeps."),
  salesChannel: z
    .enum(SALES_CHANNELS)
    .optional()
    .describe("Needed with sellingPrice for platform fees."),
  shopLocation: shopLocationSchema
    .optional()
    .describe("The shop's country. Needed with sellingPrice for platform fees."),
} satisfies z.ZodRawShape));

const namedIdSchema = once(() => z.strictObject({
  id: z.string().optional(),
  name: z.string().nullable(),
}));

const amount = (description: string) =>
  z.number().nullable().describe(description);

const sheetProductIdsSchema = once(() => z.strictObject({
  blueprint: namedIdSchema().optional().describe("The Printify product."),
  printProvider: namedIdSchema().optional(),
  product: namedIdSchema().optional().describe("The supplier's product."),
  print: z
    .strictObject({
      method: z.string().nullable(),
      position: z.string().nullable(),
    })
    .optional(),
  sizes: z.array(z.string()).describe("The column order of `variantIds`."),
  variantIds: z
    .record(z.string(), z.array(z.string().nullable()))
    .describe(
      "The supplier's variant id or SKU by color, one per size; null when that size is not made in it."
    ),
}));

export const costSheetSchema = once(() => z.strictObject({
  supplierId: z.string(),
  supplier: z.string(),
  product: z.string().nullable().describe("The supplier's product name."),
  provider: z
    .string()
    .nullable()
    .describe("The print provider of every line that names no other; null when none."),
  otherProviders: z
    .number()
    .int()
    .describe("Other print providers with this product at the supplier."),
  destination: z.enum(TARGET_DESTINATIONS),
  country: z
    .enum(PUBLIC_COUNTRIES)
    .optional()
    .describe("The EU country asked for, when priced from Germany."),
  currency: currencyCodeSchema,
  optionCount: z.number().int().describe("Sizes and colors priced."),
  lines: z
    .array(
      z.strictObject({
        options: z.string().describe("The sizes and colors at this price."),
        provider: z
          .string()
          .nullable()
          .optional()
          .describe("Print provider, when not the sheet's `provider`."),
        price: amount("Product and print."),
        shipping: amount("Shipping; null when unknown."),
        duty: amount("Duty the supplier bills; null when unverified."),
        total: amount("All three; null when any is unknown, never 0."),
        keep: amount("What the seller keeps; null without a sellingPrice."),
        keepBasis: z
          .enum([
            "small_business",
            "vat_registered",
            "marketplace_collects",
            "before_vat",
          ])
          .optional()
          .describe("Whose figure `keep` is. Never compare before_vat."),
        keepIfVatRegistered: z.number().optional(),
      })
    )
    .describe("Every different price once, cheapest first."),
  profitBasis: z
    .string()
    .nullable()
    .describe("What `keep` counts, or why it is missing."),
  leftOut: z.array(z.string()).describe("What has no price here, and why."),
  notes: z.array(z.string()),
  importWarning: z
    .string()
    .optional()
    .describe("What the buyer may owe when the order crosses a border."),
  deliveryDaysMin: z.number().nullable(),
  deliveryDaysMax: z.number().nullable(),
  create: z
    .strictObject({
      firstStep: z.string().optional().describe("Do this first."),
      products: z.array(sheetProductIdsSchema()).optional(),
      note: z.string().optional(),
    })
    .optional()
    .describe("Ids to create the product; only with one supplier."),
  link: z.string().nullable().describe("The supplier's page or sign-up link."),
  url: z.string().describe("This comparison on podbenchmark.com."),
  checkedAt: z.string().nullable(),
}));
export type CostSheet = z.infer<ReturnType<typeof costSheetSchema>>;
export type CostSheetIds = z.infer<ReturnType<typeof sheetProductIdsSchema>>;
