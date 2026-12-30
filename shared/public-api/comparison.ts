import { z } from "zod";
import { PRICING_TIER_KEYS } from "../pricing/types";
import { supplierPricingContextSchema } from "../pricing/required-charges";
import { supplierDutyEstimateProjectionSchema } from "../pricing/duty";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import { costSheetInputShape, costSheetSchema } from "./cost-sheet";
import { PUBLIC_COUNTRIES } from "./countries";
import { sellerTaxSchema } from "./seller-tax";
import {
  canonicalProductInputSchema,
  currencyCodeSchema,
  destinationSchema,
  limitDescription,
  offsetDescription,
  optionalCurrencySchema,
  publicErrorSchema,
  publicResult,
  publicSellerFeedbackSummarySchema,
  shopLocationSchema,
  supplierInputSchema,
} from "./common";
import { exportFileSchema } from "./export-file";
import { deferredSchema, once } from "./deferred";
import { PAGE_LIMIT_MAX } from "./page-limits";

const choicesSchema = once(() => z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
  .refine(value => Object.keys(value).length <= 15, "At most 15 choices.")
  .describe(
    'Choices by the product\'s own fields, usually size and color (not print method), such as { "size": "m", "color": "black" }. Values match a value key, its last part or its label, case-insensitively; get_product_options lists them.'
  ));

export const getProductOptionsInputSchema = deferredSchema(() => z.strictObject({
  canonicalProductId: canonicalProductInputSchema,
  destination: destinationSchema,
  currency: optionalCurrencySchema(),
  query: z
    .string()
    .trim()
    .max(120)
    .default("")
    .describe("Words to narrow the list, such as `m black`."),
  choices: choicesSchema().optional(),
  offset: z
    .number()
    .int()
    .min(0)
    .max(10000)
    .default(0)
    .describe(offsetDescription),
  limit: z
    .number()
    .int()
    .min(1)
    .max(PAGE_LIMIT_MAX)
    .default(50)
    .describe(limitDescription),
}));
export type GetProductOptionsInput = z.infer<
  typeof getProductOptionsInputSchema
>;

export const compareProductInputSchema = deferredSchema(() => z
  .strictObject({
    canonicalProductId: canonicalProductInputSchema,
    destination: destinationSchema,
    currency: optionalCurrencySchema(),
    optionKey: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe("An exact key from get_product_options."),
    choices: choicesSchema().optional(),
    pricingTier: z
      .enum(PRICING_TIER_KEYS)
      .default("base")
      .describe(
        "base is each supplier's standard price; tier1 and tier2 are its paid plans."
      ),
    supplier: supplierInputSchema
      .optional()
      .describe(
        "Show only this supplier, with every product and print provider it offers for the choice."
      ),
    provider: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "The Printify print provider the seller names, such as Monster Digital. Printify is priced there."
      ),
    yourSupplier: supplierInputSchema
      .optional()
      .describe(
        "The supplier the seller uses today. Only when the seller said so; never guess."
      ),
    sellingPrice: z
      .number()
      .positive()
      .max(100000)
      .optional()
      .describe(
        "What the seller's customer pays for one selected configuration or pack, in the chosen currency, including any shipping the seller charges. Only when the seller said so."
      ),
    targetMargin: z
      .number()
      .gt(0)
      .lt(95)
      .optional()
      .describe(
        "The share of the sale, in percent, the seller wants to keep after supplier cost and platform fees. Returns the price to charge with each supplier. Use instead of sellingPrice."
      ),
    salesChannel: z
      .enum(SALES_CHANNELS)
      .optional()
      .describe(
        "The platform the seller sells on. Needed with sellingPrice or targetMargin for platform fees."
      ),
    shopLocation: shopLocationSchema
      .optional()
      .describe(
        "The country the seller's shop is based in, if different from destination. Needed with sellingPrice or targetMargin for platform fees."
      ),
  })
  .refine(
    value =>
      value.sellingPrice === undefined || value.targetMargin === undefined,
    "Give sellingPrice or targetMargin, not both."
  )
  .refine(
    value => value.optionKey === undefined || value.choices === undefined,
    "Give optionKey or choices, not both."
  ));
export type CompareProductInput = z.infer<typeof compareProductInputSchema>;

const optionValueSchema = once(() => z.strictObject({
  value: z.string().describe("The value to pass back in `choices`."),
  label: z.string().describe("That value as the supplier names it."),
}));
const optionSchema = once(() => z.strictObject({
  key: z
    .string()
    .describe("The configuration's key, to pass as optionKey."),
  label: z
    .string()
    .describe("The configuration in words, such as `Adult M / Black`."),
  choices: z
    .record(z.string(), z.string())
    .describe("The same choice by field, ready for compare_product `choices`."),
  supplierCount: z
    .number()
    .int()
    .nonnegative()
    .describe("How many suppliers price this configuration."),
}));
const optionFieldSchema = once(() => z.strictObject({
  field: z
    .string()
    .describe("The field name to use in `choices`, such as size or color."),
  label: z
    .string()
    .describe("The field as a person would say it, such as Size."),
  values: z
    .array(optionValueSchema())
    .describe("The values this field has among the matching configurations."),
}));

const feeComponentSchema = once(() => z.strictObject({
  label: z.string(),
  amount: z.number(),
}));
export const profitVatSchema = once(() => z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("after_vat"),
    basis: z
      .enum(["small_business", "vat_registered", "marketplace_collects"])
      .describe("Whose figures keep and sale are."),
    ratePercent: z.number(),
    supplierVat: z.number(),
    vatRegistered: z
      .strictObject({
        keep: z.number(),
        sale: z.number(),
        breakevenPrice: z.number().nullable(),
      })
      .nullable()
      .describe("The same figures for a VAT-registered shop."),
  }),
  z.strictObject({
    status: z
      .literal("before_vat")
      .describe("Don't compare with after_vat offers."),
    reason: z.string(),
    smallBusiness: z
      .strictObject({ keep: z.number(), sale: z.number() })
      .optional()
      .describe("After the VAT it can't reclaim."),
  }),
]));
const offerProfitSchema = once(() => z.discriminatedUnion("status", [
  z.strictObject({
    status: z
      .literal("calculated"),
    dutyStatus: z
      .enum(["known", "estimated", "unknown"]),
    qualification: z
      .string()
      .describe(
        "Whether this profit counts duty, in words."
      ),
    estimatedDutyDeducted: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        "Null when none was."
      ),
    sale: z
      .number()
      .describe(
        "With targetMargin, the price to charge."
      ),
    supplierCost: z
      .number()
      .describe(
        "Product, shipping, known duty and salesTax."
      ),
    fees: z
      .number()
      .describe("Platform fees."),
    feeBreakdown: z
      .array(feeComponentSchema()),
    saleVat: feeComponentSchema()
      .optional()
      .describe("VAT apart from fees."),
    keep: z
      .number()
      .describe(
        "What the seller keeps per sale, before income tax."
      ),
    margin: z
      .number()
      .nullable()
      .describe(
        "Share of the sale kept, 0 to 1."
      ),
    breakevenPrice: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        "Selling price at zero profit."
      ),
    breakevenRoas: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        "Null without a profit."
      ),
    vat: profitVatSchema()
      .optional()
      .describe("Set for shops in the EU and UK."),
  }),
  z.strictObject({
    status: z
      .literal("unavailable"),
    reason: z
      .enum(["missing_cost", "fees_unavailable", "target_not_reachable"]),
    breakevenPrice: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe("Always null when profit is unavailable."),
    breakevenRoas: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe("Always null when profit is unavailable."),
  }),
]));
/** Ids are only ever for the exact offer that was priced. */
export const createBlockSchema = once(() => z.strictObject({
  firstStep: z
    .string()
    .optional()
    .describe("Do this first: open an account, with the link."),
  blueprint: z
    .strictObject({ id: z.string(), name: z.string() })
    .optional()
    .describe("The Printify product."),
  printProvider: z
    .strictObject({ id: z.string(), name: z.string().nullable() })
    .optional()
    .describe("The Printify print provider that was priced."),
  product: z
    .strictObject({ id: z.string().optional(), name: z.string() })
    .optional()
    .describe("The supplier's product; no id when its API orders by variant."),
  print: z
    .strictObject({
      method: z.string().nullable(),
      position: z.string().nullable(),
    })
    .optional()
    .describe("The print method and position the price is for."),
  variants: z
    .array(
      z.strictObject({
        option: z.string().nullable().describe("The size and color."),
        id: z.string().describe("The supplier's own variant id or SKU."),
        total: z
          .number()
          .nullable()
          .describe("Product, shipping and duty; null when unknown."),
        keep: z.number().optional().describe("What the seller keeps."),
      })
    )
    .optional()
    .describe("Absent when the supplier's id is not known."),
  file: exportFileSchema()
    .nullable()
    .optional()
    .describe("The file to export; null when the size is not confirmed."),
  note: z.string().optional().describe("What is missing or needs care."),
  checked: z.string().optional().describe("When the price was checked."),
}));
const offerSchema = once(() => z.strictObject({
  supplierId: z.string().describe("The supplier's id."),
  supplier: z.string(),
  provider: z
    .string()
    .nullable()
    .describe(
      "The print provider; null for a direct supplier."
    ),
  product: z.string().describe("The supplier's name for it."),
  price: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Product cost; null when unknown, never 0."
    ),
  shipping: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Null when unknown, never 0."
    ),
  duty: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Billed by the supplier, not in delivered; 0 when none, null when unknown."
    ),
  dutyOutcome: z
    .enum(["charged", "not_applicable", "estimated", "unknown"])
    .nullable()
    .optional(),
  dutyEstimate: supplierDutyEstimateProjectionSchema
    .nullable()
    .optional()
    .describe(
      "Set when only a range is known."
    ),
  priceBasis: z
    .literal("product-and-shipping")
    .describe(
      "What delivered covers."
    ),
  dutySource: z
    .object({
      amount: z
        .number()
        .nonnegative(),
      currency: currencyCodeSchema,
    })
    .nullable()
    .optional()
    .describe(
      "The duty as the supplier states it."
    ),
  taxNote: z
    .string()
    .optional()
    .describe("How VAT or sales tax applies."),
  buyerImportWarning: z
    .string()
    .nullable()
    .optional()
    .describe(
      "What the buyer may pay on import."
    ),
  vatStatus: z
    .enum(["included", "excluded", "none", "unknown"])
    .optional()
    .describe(
      "VAT in this price; unknown: it may be added at checkout."
    ),
  shipsFrom: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Country; null when not stated."
    ),
  crossesBorder: z.boolean().nullable().optional(),
  importCostOpen: z.boolean().optional(),
  salesTax: z
    .number()
    .optional()
    .describe("Average US sales tax on the seller's bill, not in the total."),
  delivered: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Product plus shipping; null when unknown, never 0."
    ),
  billedTotal: z
    .number()
    .nonnegative()
    .nullable()
    .optional()
    .describe(
      "Delivered plus duty, which rankings compare; null when either is unknown."
    ),
  currency: currencyCodeSchema.nullable(),
  available: z
    .boolean()
    .describe(
      "Sold and quoted for this destination."
    ),
  comparable: z
    .boolean()
    .describe(
      "Close enough to the choice to rank."
    ),
  shippingUnconfirmed: z
    .boolean()
    .optional()
    .describe("Shipping is Germany's price; it may differ. Never the cheapest."),
  cheapest: z
    .boolean()
    .describe(
      "Lowest billedTotal; false when an unknown duty could change that."
    ),
  mostKept: z
    .boolean()
    .describe(
      "Leaves the seller the most per sale; false when unsure or tied."
    ),
  isYourSupplier: z
    .boolean(),
  profit: offerProfitSchema()
    .nullable()
    .describe(
      "Null without a selling price or target margin."
    ),
  versusYours: z
    .number()
    .nullable()
    .describe(
      "Per sale against yourSupplier: positive means the seller keeps more here; null when not comparable."
    ),
  note: z
    .string()
    .nullable()
    .describe(
      "How this differs from what was asked."
    ),
  sellerFeedback: publicSellerFeedbackSummarySchema().optional(),
  create: createBlockSchema()
    .optional()
    .describe(
      "What you need to create this exact product there."
    ),
  substitution: z
    .strictObject({
      fields: z
        .array(z.string()),
      label: z
        .string(),
      sizeChangePercent: z
        .number()
        .nullable()
        .describe(
          "How much larger (positive) or smaller the print is."
        ),
    })
    .nullable()
    .describe(
      "The closest option priced instead; null for an exact match."
    ),
  criticalDifferences: z
    .array(z.string().trim().min(1))
    .describe(
      "How this product differs; empty for the same one."
    ),
  differencesUnresolved: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .describe(
      "A difference we could not confirm."
    ),
  pricingContext: supplierPricingContextSchema
    .optional()
    .describe(
      "Conditions this price depends on."
    ),
  pricingBasis: z
    .string()
    .optional()
    .describe("The price basis and setup cost, in words."),
  stitchFiles: z
    .object({
      status: z.enum(["accepted", "refused", "not-stated"]),
      summary: z.string(),
      rules: z.string().nullable(),
      sourceUrl: z.string().nullable(),
      checkedOn: z.string(),
    })
    .optional()
    .describe("Whether the supplier accepts seller-supplied embroidery stitch files (such as DST)."),
  pricingPlan: z
    .string()
    .describe(
      "The supplier plan priced."
    ),
  pricingPlanId: z
    .string()
    .nullable()
    .describe(
      "Such as `printify:premium`."
    ),
  deliveryDaysMin: z
    .number()
    .nullable()
    .describe(
      "Fastest, order to arrival."
    ),
  deliveryDaysMax: z
    .number()
    .nullable()
    .describe(
      "Slowest, order to arrival."
    ),
  checkedAt: z
    .string()
    .nullable()
    .describe(
      "ISO date-time of the last price check."
    ),
  actionUrl: z
    .url()
    .describe(
      "The supplier's product or sign-up page."
    ),
  link: z
    .url()
    .optional()
    .describe(
      "Give the seller this link."
    ),
  productUrl: z
    .url()
    .describe("The supplier's product page."),
  affiliate: z
    .boolean()
    .describe(
      "The link earns us a commission; it never changes rankings."
    ),
  facts: z
    .array(
      z.strictObject({
        label: z.string(),
        value: z.string(),
      })
    )
    .describe(
      "Such as print method and size range."
    ),
}));
const groupSchema = once(() => z.strictObject({
  offer: offerSchema(),
  localPrinter: offerSchema().optional(),
  otherOffers: z
    .array(offerSchema())
    .max(50)
    .describe(
      "Its other products and print providers."
    ),
  otherOfferCount: z
    .number()
    .int()
    .nonnegative(),
}));
export type ComparisonOffer = z.infer<ReturnType<typeof offerSchema>>;
export type ComparisonGroup = z.infer<ReturnType<typeof groupSchema>>;

const profitSchema = once(() => z.discriminatedUnion("status", [
  z.strictObject({
    status: z
      .literal("off"),
  }),
  z.strictObject({
    status: z
      .literal("needs_input"),
    missing: z
      .array(z.enum(["salesChannel", "shopLocation"]))
      .min(1),
    message: z.string().describe("What to ask the seller."),
  }),
  z.strictObject({
    status: z
      .literal("unavailable"),
    message: z.string().describe("Why."),
  }),
  z.strictObject({
    status: z
      .literal("ready")
      .describe(
        "Offers with a complete cost carry a profit."
      ),
    mode: z
      .enum(["selling-price", "target-margin"]),
    sellingPrice: z
      .number()
      .nullable(),
    targetMargin: z
      .number()
      .nullable()
      .describe("In percent."),
    salesChannel: z
      .enum(SALES_CHANNELS),
    salesChannelLabel: z
      .string(),
    shopLocation: z
      .enum(PUBLIC_COUNTRIES),
    fallbackFromLabel: z
      .string()
      .nullable()
      .describe(
        "The channel asked for, when another's fees were used."
      ),
    feesCheckedAt: z
      .string()
      .nullable()
      .describe(
        "`YYYY-MM-DD`."
      ),
    feesNote: z
      .string()
      .optional()
      .describe("A fee left out."),
    assumptions: z
      .strictObject({
        shopLocationDefaulted: z
          .literal(true),
        assumedShopLocation: z
          .enum(PUBLIC_COUNTRIES),
      })
      .optional()
      .describe("Set when no shopLocation was sent."),
    buyerImportWarning: z
      .string()
      .optional()
      .describe(
        "Import duty or VAT the buyer may pay."
      ),
    vat: z
      .string()
      .optional()
      .describe("What the figures assume about VAT."),
  }),
]));
const yourSupplierSchema = once(() => z.strictObject({
  id: z.string().describe("The supplier's id."),
  name: z.string(),
  sellsProduct: z
    .boolean(),
}));

const decidedSupplierShape = once(() => ({
  supplierId: z.string().describe("The supplier's id."),
  supplier: z.string(),
  link: z
    .string()
    .describe("Give it to the seller."),
}));
const comparisonDecisionSchema = once(() => z
  .strictObject({
    answer: z
      .array(z.string())
      .describe(
        "The supplier and why, the backup, what the seller keeps, warnings."
      ),
    start: z
      .strictObject(decidedSupplierShape())
      .nullable()
      .describe(
        "Null when none can be named."
      ),
    backup: z
      .strictObject({
        ...decidedSupplierShape(),
        extraPerSale: z
          .number(),
      })
      .nullable()
      .describe("Null when none is good enough."),
  })
  .describe("Our advice. Read this first; the prices behind it follow."));
export type ComparisonDecision = z.infer<ReturnType<typeof comparisonDecisionSchema>>;

export const compareProductOutputSchema = deferredSchema(() => publicResult({
  decision: comparisonDecisionSchema().optional(),
  product: z
    .strictObject({
      id: z.string(),
      name: z.string(),
      subtitle: z
        .string()
        .nullable(),
      category: z
        .string(),
      url: z
        .url()
        .describe("Our page with these choices."),
    }),
  destination: z
    .enum(TARGET_DESTINATIONS),
  currency: currencyCodeSchema.describe(
    "Of every price."
  ),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .describe(
      "base is standard; tier1 and tier2 are paid plans."
    ),
  optionKey: z
    .string()
    .nullable(),
  optionLabel: z
    .string()
    .nullable()
    .describe(
      "The option compared, in words."
    ),
  optionChoices: z
    .record(z.string(), z.string())
    .describe(
      "The same option by field."
    ),
  salesChannel: z
    .enum(SALES_CHANNELS)
    .optional(),
  choiceNote: z
    .string()
    .optional()
    .describe(
      "A choice we adjusted or left out, and why. Tell the seller."
    ),
  printerNote: z
    .string()
    .optional()
    .describe(
      "The print provider asked for has no price; what is shown instead. Tell the seller."
    ),
  chosenColor: z
    .strictObject({
      color: z.string(),
      cheaper: z
        .array(
          z.strictObject({
            supplierId: z.string().describe("The supplier's id."),
            color: z.string(),
            total: z
              .number()
              .describe(
                "Its billed total in that color."
              ),
          })
        )
        .describe(
          "Suppliers that charge less in another color."
        ),
    })
    .optional()
    .describe(
      "Set when no color was named, so we chose one."
    ),
  tax: sellerTaxSchema().optional(),
  profit: profitSchema(),
  yourSupplier: yourSupplierSchema()
    .nullable(),
  supplier: z
    .strictObject({
      id: z.string().describe("The supplier's id."),
      name: z.string(),
    })
    .nullable()
    .describe("Set when one supplier was asked for."),
  optionCount: z
    .number()
    .int()
    .nonnegative(),
  suppliers: z
    .array(groupSchema())
    .describe(
      "One per supplier, yourSupplier first, then best first."
    ),
  alternatives: z
    .array(groupSchema())
    .describe(
      "Similar products, never the same one."
    ),
  priceContext: z
    .string()
    .describe("What the prices cover."),
  servedAt: z
    .string()
    .describe("ISO date-time."),
  affiliateDisclosure: z
    .string(),
}));
export type CompareProductOutput = z.infer<typeof compareProductOutputSchema>;
export type CompareProductSuccess = Extract<CompareProductOutput, { ok: true }>;

const optionSelectionSchema = once(() => z
  .strictObject({
    destination: destinationSchema,
    currency: optionalCurrencySchema(),
    optionKey: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe("An exact key from get_product_options."),
    choices: choicesSchema().optional(),
    label: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .optional()
      .describe(
        "The seller's own name for this row, such as `Medium · 45×60 cm`; defaults to the configuration's label."
      ),
  })
  .refine(
    value => value.optionKey === undefined || value.choices === undefined,
    "Give optionKey or choices, not both."
  ));

export const compareOptionsInputSchema = deferredSchema(() => z
  .strictObject({
    canonicalProductId: canonicalProductInputSchema,
    ...costSheetInputShape(),
    choices: choicesSchema()
      .optional()
      .describe(
        'Other choices for the whole price list, such as { "finish": "matte" }.'
      ),
    selections: z
      .array(optionSelectionSchema())
      .min(1)
      .max(100)
      .optional()
      .describe(
        "Instead of a price list: a few exact configurations side by side, each with its own destination and currency."
      ),
    pricingTier: z
      .enum(PRICING_TIER_KEYS)
      .default("base")
      .describe(
        "base is each supplier's standard price; tier1 and tier2 are its paid plans."
      ),
  })
  .refine(value => value.selections || value.destinations, {
    message:
      'Say where it ships, such as destinations: ["US"], to get every size and color.',
    path: ["destinations"],
  })
  .refine(
    value =>
      !value.selections ||
      !(
        value.destinations ??
        value.sizes ??
        value.colors ??
        value.choices ??
        value.sellingPrice ??
        value.provider
      ),
    {
      message:
        "Send selections, or destinations with sizes and colors, not both.",
      path: ["selections"],
    }
  )
  .refine(
    value =>
      value.sellingPrice === undefined ||
      value.currency !== undefined ||
      (value.destinations?.length ?? 1) === 1,
    {
      message: "Send currency too: it says what sellingPrice is in.",
      path: ["currency"],
    }
  ));
export type CompareOptionsInput = z.infer<typeof compareOptionsInputSchema>;

const matrixCellSchema = once(() => z.strictObject({
  supplierId: z.string().describe("The supplier's id, a key of `suppliers`."),
  product: z.string().describe("The supplier's own name for the product."),
  total: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Product, shipping and supplier-billed duty, which `cheapest` compares; null when any part is unknown, never 0."
    ),
  delivered: z
    .number()
    .nonnegative()
    .nullable()
    .describe("Product plus shipping; null when unknown, never 0."),
  duty: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Duty the supplier bills the seller, included in total; 0 when none, null when unverified."
    ),
  deliveryDaysMin: z
    .number()
    .nullable()
    .describe("Shortest stated delivery time in days; null when unknown."),
  deliveryDaysMax: z
    .number()
    .nullable()
    .describe("Longest stated delivery time in days; null when unknown."),
  available: z
    .boolean()
    .describe("The supplier sells and quotes this configuration here."),
  cheapest: z
    .boolean()
    .describe(
      "Lowest total in this row; false when the row cannot be ranked or an unknown duty could change it."
    ),
  substitution: offerSchema().shape.substitution,
  note: z
    .string()
    .nullable()
    .describe(
      "How this offer differs from the configuration asked about, in words; null when there is nothing to add."
    ),
}));

const matrixRowSchema = once(() => z.strictObject({
  label: z
    .string()
    .describe("The row's name: the seller's label or the configuration."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country this row is priced for."),
  currency: currencyCodeSchema.describe("The currency of every amount in the row."),
  optionKey: z
    .string()
    .nullable()
    .describe("The configuration compared; null when the product has none."),
  optionLabel: z
    .string()
    .nullable()
    .describe("That configuration in words; null when the product has none."),
  url: z
    .url()
    .describe(
      "This row's comparison on podbenchmark.com, with sources and every offer."
    ),
  cells: z
    .array(matrixCellSchema())
    .describe(
      "One entry per supplier that sells the product here, in `suppliers` order."
    ),
  importWarning: z
    .string()
    .optional()
    .describe("What the buyer may owe on orders from outside their customs area."),
  error: z
    .string()
    .nullable()
    .describe(
      "Why this row could not be compared, such as an unknown size; null when it was."
    ),
}));
export type OptionsMatrixRow = z.infer<ReturnType<typeof matrixRowSchema>>;
export type OptionsMatrixCell = z.infer<ReturnType<typeof matrixCellSchema>>;

export const compareOptionsOutputSchema = deferredSchema(() => publicResult({
  product: z
    .strictObject({
      id: z.string().describe("The product's id."),
      name: z.string().describe("The product's name."),
      category: z
        .string()
        .describe("The category slug from the product's path."),
      url: z.url().describe("The product's comparison page."),
    })
    .describe("The product that was compared."),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .describe("The supplier plan the prices come from."),
  suppliers: z
    .array(
      z.strictObject({
        id: z.string().describe("The supplier's id."),
        name: z.string().describe("The supplier's name."),
        link: z
          .url()
          .optional()
          .describe(
            "Give the seller this link. In a price list each sheet has its own."
          ),
        sellerFeedback: publicSellerFeedbackSummarySchema().optional(),
      })
    )
    .describe(
      "The matrix's columns: suppliers of this product, those priced in the most rows first."
    ),
  rows: z
    .array(matrixRowSchema())
    .describe("One row per selection; empty for a price list."),
  sheets: z
    .array(costSheetSchema())
    .optional()
    .describe("The price list: one per supplier and destination."),
  affiliateDisclosure: z
    .string()
    .optional()
    .describe("Say this when you give one of the supplier links."),
  priceContext: z
    .string()
    .describe("What the totals cover, in words."),
  servedAt: z
    .string()
    .describe("When the newest row's data was read, as an ISO date-time."),
}));
export type CompareOptionsOutput = z.infer<typeof compareOptionsOutputSchema>;

export const getProductOptionsOutputSchema = deferredSchema(() => publicResult({
  message: z
    .string()
    .optional()
    .describe("Why nothing is listed and what to do next; absent otherwise."),
  fields: z
    .array(optionFieldSchema())
    .describe("The choice fields this product has and their available values."),
  options: z
    .array(optionSchema())
    .max(PAGE_LIMIT_MAX)
    .describe("The matching configurations."),
  totalCount: z
    .number()
    .int()
    .nonnegative()
    .describe("How many configurations match in total, across every page."),
  nextOffset: z
    .number()
    .int()
    .nullable()
    .describe("Offset to pass for the next page; null on the last page."),
  defaultOptionKey: z
    .string()
    .nullable()
    .describe(
      "The configuration compare_product uses when none is given; null when the product has none."
    ),
}));
export type GetProductOptionsOutput = z.infer<
  typeof getProductOptionsOutputSchema
>;

export { publicErrorSchema };

export const getProductOptionsTool = {
  title: "Find product configurations",
  description:
    "List product sizes, colors, optionKeys when asked or a choice is refused.",
  inputSchema: getProductOptionsInputSchema,
  outputSchema: getProductOptionsOutputSchema,
  cacheSeconds: 600,
} as const;

export const compareProductTool = {
  title: "Compare print-on-demand suppliers",
  description:
    "Supplier and backup for one size/color: delivered cost, days, reviews, profit, links, VAT/import. Pass choices like size M, color Black. Many sizes/colors: compare_options.",
  inputSchema: compareProductInputSchema,
  outputSchema: compareProductOutputSchema,
  cacheSeconds: 300,
} as const;

export const compareOptionsTool = {
  title: "Full price list for one product",
  description:
    "Price multiple sizes/colors of one product (cost sheet, full list) by supplier, country, with profit.",
  inputSchema: compareOptionsInputSchema,
  outputSchema: compareOptionsOutputSchema,
  cacheSeconds: 300,
} as const;
