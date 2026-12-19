import { z } from "zod";
import { PRICING_TIER_KEYS } from "../pricing/types";
import { CurrencySchema } from "../pricing/schema";
import { supplierPricingContextSchema } from "../pricing/required-charges";
import { supplierDutyEstimateProjectionSchema } from "../pricing/duty";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import {
  canonicalProductIdSchema,
  currencySchema,
  destinationSchema,
  limitDescription,
  offsetDescription,
  publicErrorSchema,
  publicResult,
  supplierIdSchema,
} from "./common";

const choicesSchema = z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
  .refine(value => Object.keys(value).length <= 15, "At most 15 choices.")
  .describe(
    'Choices by field, such as { "size": "m", "color": "black" }. Values match a value key, its last part or its label, case-insensitively; get_product_options lists them.'
  );

export const getProductOptionsInputSchema = z.strictObject({
  canonicalProductId: canonicalProductIdSchema,
  destination: destinationSchema,
  currency: currencySchema,
  query: z
    .string()
    .trim()
    .max(120)
    .default("")
    .describe("Words to narrow the list, such as `m black`."),
  choices: choicesSchema.optional(),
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
    .max(100)
    .default(50)
    .describe(limitDescription),
});
export type GetProductOptionsInput = z.infer<
  typeof getProductOptionsInputSchema
>;

export const compareProductInputSchema = z
  .strictObject({
    canonicalProductId: canonicalProductIdSchema,
    destination: destinationSchema,
    currency: currencySchema,
    optionKey: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe("An exact key from get_product_options."),
    choices: choicesSchema.optional(),
    pricingTier: z
      .enum(PRICING_TIER_KEYS)
      .default("base")
      .describe(
        "base is each supplier's standard price; tier1 and tier2 are its paid plans."
      ),
    supplier: supplierIdSchema
      .optional()
      .describe(
        "Show only this supplier, with every product and print provider it offers for the choice."
      ),
    yourSupplier: supplierIdSchema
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
    shopLocation: z
      .enum(TARGET_DESTINATIONS)
      .optional()
      .describe(
        "The country the seller's shop is based in, which can differ from the destination the order ships to. Needed with sellingPrice or targetMargin for platform fees."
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
  );
export type CompareProductInput = z.infer<typeof compareProductInputSchema>;

const optionValueSchema = z.strictObject({
  value: z.string().describe("The value to pass back in `choices`."),
  label: z.string().describe("That value as the supplier names it."),
});
const optionSchema = z.strictObject({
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
});
const optionFieldSchema = z.strictObject({
  field: z
    .string()
    .describe("The field name to use in `choices`, such as size or color."),
  label: z
    .string()
    .describe("The field as a person would say it, such as Size."),
  values: z
    .array(optionValueSchema)
    .describe("The values this field has among the matching configurations."),
});

const feeComponentSchema = z.strictObject({
  label: z.string().describe("The fee's name, such as transaction fee."),
  amount: z.number().describe("The fee amount in the response currency."),
});
const offerProfitSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z
      .literal("calculated")
      .describe("Profit could be worked out for this offer."),
    dutyStatus: z
      .enum(["known", "estimated", "unknown"])
      .describe(
        "How well the supplier-billed duty is established: known, estimated from bounded quotes, or unknown."
      ),
    qualification: z
      .string()
      .describe(
        "In words, whether supplier-billed duty is included in or left out of this profit."
      ),
    estimatedDutyDeducted: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        "The estimated duty deducted from the sale; null when duty is known or was not deducted."
      ),
    sale: z
      .number()
      .describe(
        "The selling price in the response currency; with targetMargin, the price to charge."
      ),
    supplierCost: z
      .number()
      .describe(
        "What the supplier charges in the response currency: product, shipping and any known duty."
      ),
    fees: z
      .number()
      .describe("Platform fees for this sale in the response currency."),
    feeBreakdown: z
      .array(feeComponentSchema)
      .describe("Each platform fee and its amount."),
    keep: z
      .number()
      .describe(
        "What the seller keeps per sale before tax, in the response currency."
      ),
    margin: z
      .number()
      .nullable()
      .describe(
        "Share of the sale the seller keeps, 0 to 1; null when the sale is zero."
      ),
    breakevenPrice: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        "Lowest selling price covering supplier cost, fees and deducted duty at zero profit; null when unavailable."
      ),
    breakevenRoas: z
      .number()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        "Selling price divided by profit before ad spend; null when profit is zero or negative."
      ),
    setupFeeExcluded: z
      .literal(true)
      .optional()
      .describe(
        "One-time setup or digitisation charges stay out of per-order profit."
      ),
    separateSetupFeeNote: z
      .string()
      .optional()
      .describe(
        "The listed one-time setup charge and its scope, kept separate from per-order profit."
      ),
  }),
  z.strictObject({
    status: z
      .literal("unavailable")
      .describe("Profit could not be worked out for this offer."),
    reason: z
      .enum(["missing_cost", "fees_unavailable", "target_not_reachable"])
      .describe(
        "Why: the supplier cost is unknown, the platform fees are unavailable, or the target margin cannot be reached."
      ),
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
]);
const offerSchema = z.strictObject({
  supplierId: z.string().describe("The supplier's id."),
  supplier: z.string().describe("The supplier's name."),
  provider: z
    .string()
    .nullable()
    .describe(
      "The print provider that makes the order, for a marketplace; null for a direct supplier."
    ),
  product: z.string().describe("The supplier's own name for the product."),
  price: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Product cost in the response currency, before shipping; null when unknown, never 0."
    ),
  shipping: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Shipping cost in the response currency; null when unknown, never 0."
    ),
  duty: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Supplier-billed duty in the response currency, separate from the delivered total; 0 when the supplier bills none, null when unverified."
    ),
  dutyOutcome: z
    .enum(["charged", "not_applicable", "estimated", "unknown"])
    .nullable()
    .optional()
    .describe(
      "charged when the supplier bills duty, not_applicable when none applies, estimated when only a range is known, unknown when unverified."
    ),
  dutyEstimate: supplierDutyEstimateProjectionSchema
    .nullable()
    .optional()
    .describe(
      "The bounded duty estimate when only a range is known; absent otherwise."
    ),
  priceBasis: z
    .literal("product-and-shipping")
    .describe(
      "What the delivered total covers: product and shipping. Rankings use billedTotal, which adds supplier-billed duty."
    ),
  dutySource: z
    .object({
      amount: z
        .number()
        .nonnegative()
        .describe("The supplier's own duty amount, in its own currency."),
      currency: CurrencySchema.describe(
        "The currency the supplier states that duty in."
      ),
    })
    .nullable()
    .optional()
    .describe(
      "The supplier's own duty charge as it states it; null when none is published."
    ),
  sourceCurrency: CurrencySchema.nullable()
    .optional()
    .describe(
      "The currency the supplier quoted its price in, before conversion to the response currency; null when no quote exists."
    ),
  taxNote: z
    .string()
    .optional()
    .describe("How VAT or sales tax applies to this price, in words."),
  buyerImportWarning: z
    .string()
    .nullable()
    .optional()
    .describe(
      "A charge the buyer may pay on import, in words; null when there is none."
    ),
  delivered: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Product plus shipping in the response currency; null when the supplier cannot price it, never 0."
    ),
  billedTotal: z
    .number()
    .nonnegative()
    .nullable()
    .optional()
    .describe(
      "Product, shipping and supplier-billed duty, which cheapest and versusYours compare. Null when the delivered total or duty is unknown."
    ),
  currency: CurrencySchema.nullable().describe(
    "The currency these amounts are in; null when no price is known."
  ),
  available: z
    .boolean()
    .describe(
      "The supplier sells this configuration and quotes it for the destination."
    ),
  comparable: z
    .boolean()
    .describe(
      "The priced configuration matches the requested choice closely enough to compare."
    ),
  cheapest: z
    .boolean()
    .describe(
      "Has the lowest product plus shipping plus supplier-billed duty among comparable offers; false when the comparison cannot rank suppliers or an unknown duty could change the result."
    ),
  mostKept: z
    .boolean()
    .describe(
      "Leaves the seller the most per sale; false unless profit is shown, every supplier-billed duty is known and no other supplier ties it."
    ),
  isYourSupplier: z
    .boolean()
    .describe("The supplier the seller said they use today."),
  profit: offerProfitSchema
    .nullable()
    .describe(
      "This offer's profit when a selling price or target margin was given; null otherwise."
    ),
  versusYours: z
    .number()
    .nullable()
    .describe(
      "Per sale against the seller's own supplier: positive means the seller keeps more here. Uses profit when shown, otherwise product plus shipping plus supplier-billed duty; null when the two cannot be compared or either duty is unknown."
    ),
  note: z
    .string()
    .nullable()
    .describe(
      "How this offer's configuration differs from the one asked about, in words; null when there is nothing to add."
    ),
  substitution: z
    .strictObject({
      fields: z
        .array(z.string())
        .describe("The fields substituted, such as size or color."),
      label: z
        .string()
        .describe(
          "What this supplier priced instead, such as `18\" x 24\" · Portrait`."
        ),
      sizeChangePercent: z
        .number()
        .nullable()
        .describe(
          "How much larger (positive) or smaller (negative) a substituted print size is, in percent of width and height; null when no size was substituted."
        ),
    })
    .nullable()
    .describe(
      "Set when the supplier lacks the configuration asked about and its closest one is priced instead; null for an exact match."
    ),
  criticalDifferences: z
    .array(z.string().trim().min(1))
    .describe(
      "Ways this product differs from the one asked about; empty for the same product."
    ),
  differencesUnresolved: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .describe(
      "A difference that could not be confirmed; null when everything is known."
    ),
  pricingContext: supplierPricingContextSchema
    .optional()
    .describe(
      "Present when this price only holds under stated conditions, such as a design the seller already has."
    ),
  pricingBasis: z
    .string()
    .optional()
    .describe("The selected price basis and any setup disclosure, in words."),
  pricingPlan: z
    .string()
    .describe(
      "The supplier plan this price uses, such as Standard pricing."
    ),
  pricingPlanId: z
    .string()
    .nullable()
    .describe(
      "The stable id of that plan, such as `printify:premium`; pass it back instead of guessing from its name. Null when no price is known."
    ),
  deliveryDaysMin: z
    .number()
    .nullable()
    .describe(
      "The supplier's shortest stated delivery time, in days from order to arrival; null when unknown."
    ),
  deliveryDaysMax: z
    .number()
    .nullable()
    .describe(
      "The supplier's longest stated delivery time, in days from order to arrival; null when unknown."
    ),
  checkedAt: z
    .string()
    .nullable()
    .describe(
      "When this price was last checked, as an ISO date-time; null when unknown."
    ),
  actionUrl: z
    .url()
    .describe(
      "The main link out to this offer: the supplier's product page, or its sign-up page when the affiliate programme pays only for sign-ups."
    ),
  productUrl: z
    .url()
    .describe("The supplier's page for this product and configuration."),
  affiliate: z
    .boolean()
    .describe(
      "Whether actionUrl earns a commission; it never changes prices or rankings."
    ),
  facts: z
    .array(
      z.strictObject({
        label: z.string().describe("What the fact is about."),
        value: z.string().describe("The fact's value."),
      })
    )
    .describe(
      "Labelled facts about this offer, such as print method, size range and quantity."
    ),
});
const groupSchema = z.strictObject({
  offer: offerSchema.describe("The offer this supplier's row shows."),
  otherOffers: z
    .array(offerSchema)
    .max(50)
    .describe(
      "This supplier's other products and print providers for the choice."
    ),
  otherOfferCount: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "How many other offers this supplier has, including any beyond otherOffers."
    ),
});
export type ComparisonOffer = z.infer<typeof offerSchema>;
export type ComparisonGroup = z.infer<typeof groupSchema>;

const profitSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z
      .literal("off")
      .describe(
        "No selling price or target margin was given, so profit is not calculated."
      ),
  }),
  z.strictObject({
    status: z
      .literal("needs_input")
      .describe(
        "Profit needs the sales channel or the shop country before it can be calculated."
      ),
    missing: z
      .array(z.enum(["salesChannel", "shopLocation"]))
      .min(1)
      .describe("What to ask the seller for."),
    message: z.string().describe("What to ask the seller, in words."),
  }),
  z.strictObject({
    status: z
      .literal("unavailable")
      .describe("Profit cannot be calculated for this comparison."),
    message: z.string().describe("Why profit is unavailable, in words."),
  }),
  z.strictObject({
    status: z
      .literal("ready")
      .describe(
        "Profit is calculated for every offer whose supplier cost is complete."
      ),
    mode: z
      .enum(["selling-price", "target-margin"])
      .describe(
        "selling-price uses the price the seller gave; target-margin returns the price to charge."
      ),
    sellingPrice: z
      .number()
      .nullable()
      .describe(
        "The selling price given, in the response currency; null with targetMargin."
      ),
    targetMargin: z
      .number()
      .nullable()
      .describe("The target margin in percent; null with sellingPrice."),
    salesChannel: z
      .enum(SALES_CHANNELS)
      .describe("The sales channel whose platform fees apply."),
    salesChannelLabel: z
      .string()
      .describe("That sales channel as a person would say it."),
    shopLocation: z
      .enum(TARGET_DESTINATIONS)
      .describe(
        "The country the seller's shop is based in, which sets the fees."
      ),
    fallbackFromLabel: z
      .string()
      .nullable()
      .describe(
        "Set when the requested channel has no fees for the shop, so another was used."
      ),
    feesCheckedAt: z
      .string()
      .nullable()
      .describe(
        "The date of the fee research in use, as `YYYY-MM-DD`; null when unknown."
      ),
    assumptions: z
      .strictObject({
        shopLocationDefaulted: z
          .literal(true)
          .describe(
            "True when shopLocation was omitted and defaulted to the destination."
          ),
        assumedShopLocation: z
          .enum(TARGET_DESTINATIONS)
          .describe("The destination used as the shop country."),
      })
      .optional()
      .describe("Assumptions used to calculate profit."),
    buyerImportWarning: z
      .string()
      .optional()
      .describe(
        "Buyer-side import duty or VAT that may apply on cross-border orders to this destination."
      ),
  }),
]);
const yourSupplierSchema = z.strictObject({
  id: z.string().describe("The supplier's id."),
  name: z.string().describe("The supplier's name."),
  sellsProduct: z
    .boolean()
    .describe(
      "False when the supplier does not sell this product in this configuration."
    ),
});

export const compareProductOutputSchema = publicResult({
  product: z
    .strictObject({
      id: z.string().describe("The product's id."),
      name: z.string().describe("The product's name."),
      subtitle: z
        .string()
        .nullable()
        .describe("A short qualifier under the name; null when there is none."),
      category: z
        .string()
        .describe(
          "The category slug from the product's path, such as `t-shirts`."
        ),
      url: z
        .url()
        .describe("The product's comparison page with these choices applied."),
    })
    .describe("The product that was compared."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  currency: CurrencySchema.describe(
    "Currency for every price, such as USD, GBP or EUR."
  ),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .describe(
      "The supplier plan the prices come from: base is standard, tier1 and tier2 are paid plans."
    ),
  optionKey: z
    .string()
    .nullable()
    .describe(
      "The configuration compared, from the product's options; null when the product has none."
    ),
  optionLabel: z
    .string()
    .nullable()
    .describe(
      "That configuration in words, such as `Adult M / Black`; null when the product has none."
    ),
  optionChoices: z
    .record(z.string(), z.string())
    .describe(
      "The selected option by field, such as { size: \"Adult M\", color: \"Black\" }."
    ),
  profit: profitSchema.describe(
    "Whether profit is shown, and the selling price or target margin it uses."
  ),
  yourSupplier: yourSupplierSchema
    .nullable()
    .describe(
      "The supplier the seller said they use; null when they did not say."
    ),
  supplier: z
    .strictObject({
      id: z.string().describe("The supplier's id."),
      name: z.string().describe("The supplier's name."),
    })
    .nullable()
    .describe("Set when the request asked for one supplier's offers."),
  optionCount: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "How many configurations the product supports; get_product_options lists them."
    ),
  suppliers: z
    .array(groupSchema)
    .describe(
      "One entry per supplier, the seller's own pinned first when given, then most profit first when profit is shown."
    ),
  alternatives: z
    .array(groupSchema)
    .describe(
      "Similar products compared alongside, kept separate from the same product's suppliers."
    ),
  priceContext: z
    .string()
    .describe("What the prices cover and which option they reflect, in words."),
  servedAt: z
    .string()
    .describe("When this comparison's data was read, as an ISO date-time."),
  affiliateDisclosure: z
    .string()
    .describe("The commission disclosure that applies to affiliate links."),
});
export type CompareProductOutput = z.infer<typeof compareProductOutputSchema>;
export type CompareProductSuccess = Extract<CompareProductOutput, { ok: true }>;

const optionSelectionSchema = z
  .strictObject({
    destination: destinationSchema,
    currency: currencySchema,
    optionKey: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe("An exact key from get_product_options."),
    choices: choicesSchema.optional(),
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
  );

export const compareOptionsInputSchema = z.strictObject({
  canonicalProductId: canonicalProductIdSchema,
  selections: z
    .array(optionSelectionSchema)
    .min(1)
    .max(100)
    .describe(
      "The configurations to compare, each with the destination and currency it is priced for. Rows keep this order, grouped by destination."
    ),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .default("base")
    .describe(
      "base is each supplier's standard price; tier1 and tier2 are its paid plans."
    ),
});
export type CompareOptionsInput = z.infer<typeof compareOptionsInputSchema>;

const matrixCellSchema = z.strictObject({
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
  substitution: offerSchema.shape.substitution,
  note: z
    .string()
    .nullable()
    .describe(
      "How this offer differs from the configuration asked about, in words; null when there is nothing to add."
    ),
});

const matrixRowSchema = z.strictObject({
  label: z
    .string()
    .describe("The row's name: the seller's label or the configuration."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country this row is priced for."),
  currency: CurrencySchema.describe("The currency of every amount in the row."),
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
    .array(matrixCellSchema)
    .describe(
      "One entry per supplier that sells the product here, in `suppliers` order."
    ),
  error: z
    .string()
    .nullable()
    .describe(
      "Why this row could not be compared, such as an unknown size; null when it was."
    ),
});
export type OptionsMatrixRow = z.infer<typeof matrixRowSchema>;
export type OptionsMatrixCell = z.infer<typeof matrixCellSchema>;

export const compareOptionsOutputSchema = publicResult({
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
      })
    )
    .describe(
      "The matrix's columns: suppliers of this product, those priced in the most rows first."
    ),
  rows: z
    .array(matrixRowSchema)
    .describe("One row per selection, grouped by destination."),
  priceContext: z
    .string()
    .describe("What the totals cover, in words."),
  servedAt: z
    .string()
    .describe("When the newest row's data was read, as an ISO date-time."),
});
export type CompareOptionsOutput = z.infer<typeof compareOptionsOutputSchema>;

export const getProductOptionsOutputSchema = publicResult({
  fields: z
    .array(optionFieldSchema)
    .describe("The choice fields this product has and their available values."),
  options: z
    .array(optionSchema)
    .max(100)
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
});
export type GetProductOptionsOutput = z.infer<
  typeof getProductOptionsOutputSchema
>;

export { publicErrorSchema };
