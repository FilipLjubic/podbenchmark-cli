import { z } from "zod";
import { PRICING_TIER_KEYS } from "../pricing/types";
import { CurrencySchema } from "../pricing/schema";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import {
  publishedQualityEntitySchema,
  qualityEvidenceLaneSchema,
  retiredProviderAliasSchema,
} from "../quality-signals/contract";
import {
  destinationSchema,
  optionalCurrencySchema,
  pageInputShape,
  pageOutputShape,
  publicIdSchema,
  publicResult,
  supplierIdSchema,
} from "./common";

const supplierSchema = z.strictObject({
  id: z
    .string()
    .describe(
      "The supplier's id, to pass to get_supplier, get_supplier_prices or compare_product."
    ),
  name: z.string().describe("The supplier's name."),
  type: z
    .string()
    .nullable()
    .describe(
      "direct when the supplier makes and ships orders itself, marketplace when it routes them to independent print providers; null when unknown."
    ),
  website: z.url().describe("The supplier's own website."),
  url: z
    .url()
    .nullable()
    .describe("The supplier's profile page on POD Benchmark; null when it has none."),
});
const sourceSchema = z.strictObject({
  label: z
    .string()
    .describe("What the source is, such as the supplier's pricing page."),
  url: z.url().describe("The source page itself."),
});

export const listSuppliersInputSchema = z.strictObject({
  query: z
    .string()
    .trim()
    .max(200)
    .default("")
    .describe("Words in the supplier name, such as `print`. Leave empty for all."),
  ...pageInputShape,
});
export const listSuppliersOutputSchema = publicResult({
  suppliers: z.array(supplierSchema).describe("The matching suppliers."),
  ...pageOutputShape,
});

export const getSupplierInputSchema = z.strictObject({
  supplierId: supplierIdSchema.describe(
    "The supplier to read, such as printify or gelato. list_suppliers lists them."
  ),
  include: z
    .array(z.enum(["facts", "locations", "providers", "seller_signals"]))
    .max(4)
    .default(["facts"])
    .describe(
      "facts: plans, fees, branding, support. locations: printing countries. providers: marketplace providers. seller_signals: dated non-verbatim quality and provider signals."
    ),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional()
    .describe("Only production locations in this country, such as US."),
  provider: publicIdSchema
    .optional()
    .describe(
      "Only this print provider, by id such as `printify:14`, from the providers list."
    ),
  ...pageInputShape,
});
export const getSupplierOutputSchema = publicResult({
  supplier: supplierSchema.describe("The supplier asked about."),
  activeListingCount: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .describe(
      "How many of this supplier's products POD Benchmark compares; null when not counted."
    ),
  introduction: z
    .string()
    .nullable()
    .describe("An introduction to the supplier in words; null when there is none."),
  summary: z
    .array(
      z.strictObject({
        label: z.string().describe("What the row is about."),
        value: z.string().describe("The short answer."),
        detail: z
          .string()
          .nullable()
          .describe("A sentence of detail; null when there is none."),
      })
    )
    .describe(
      "The supplier at a glance: rows such as plans, support, branding and routing."
    ),
  facts: z
    .strictObject({
      items: z
        .array(
          z.strictObject({
            title: z.string().describe("What the fact is about."),
            summary: z
              .string()
              .nullable()
              .describe("The fact in one line; null when it has none."),
            detail: z
              .string()
              .nullable()
              .describe(
                "The full claim in the supplier's own terms; null when there is none."
              ),
            status: z
              .string()
              .describe(
                "The fact's state, such as available, limited, unavailable, varies, not_confirmed or current."
              ),
            verifiedAt: z
              .string()
              .nullable()
              .describe(
                "When the fact was verified, as an ISO date-time; null when unknown."
              ),
            sources: z
              .array(sourceSchema)
              .describe("Where the fact comes from."),
          })
        )
        .describe("One fact each."),
      ...pageOutputShape,
    })
    .nullable()
    .describe("Operating facts when include asked for facts; null otherwise."),
  providers: z
    .strictObject({
      items: z
        .array(
          z.strictObject({
            id: z.string().describe("The provider's id, to pass as `provider`."),
            name: z.string().describe("The provider's name."),
          })
        )
        .describe("One print provider each."),
      ...pageOutputShape,
    })
    .nullable()
    .describe(
      "A marketplace's print providers when include asked for them; null otherwise."
    ),
  locations: z
    .strictObject({
      countries: z
        .array(
          z.strictObject({
            countryCode: z.string().describe("The country's code, such as US."),
            countryName: z.string().describe("The country's name."),
            locationCount: z
              .number()
              .int()
              .nonnegative()
              .describe("How many production locations are in this country."),
          })
        )
        .describe("Production locations counted by country."),
      items: z
        .array(
          z.strictObject({
            label: z
              .string()
              .describe("The location as the supplier names it."),
            countryCode: z.string().describe("The country's code, such as US."),
            provider: z
              .string()
              .nullable()
              .describe(
                "The print provider at this location; null for a direct supplier."
              ),
          })
        )
        .describe("One production location each."),
      ...pageOutputShape,
      checkedAt: z
        .string()
        .nullable()
        .describe(
          "The date these locations were last checked, as `YYYY-MM-DD`; null when unknown."
        ),
    })
    .nullable()
    .describe(
      "Where the supplier reports printing, when include asked for locations; null otherwise."
    ),
  sellerSignals: z
    .strictObject({
      enabledLanes: z.array(qualityEvidenceLaneSchema),
      items: z.array(publishedQualityEntitySchema),
      retiredAlias: retiredProviderAliasSchema.nullable(),
      ...pageOutputShape,
    })
    .nullable()
    .describe(
      "Structured non-verbatim quality and operating signals when include asked for seller_signals; null otherwise."
    ),
});

export const getSupplierPricesInputSchema = z.strictObject({
  supplierId: supplierIdSchema.describe(
    "The supplier whose prices to rank, such as printify. list_suppliers lists them."
  ),
  versus: supplierIdSchema
    .optional()
    .describe("Compare against this supplier only, instead of every other one."),
  category: publicIdSchema
    .optional()
    .describe("Only this category, by id from list_categories, such as `mugs`."),
  search: z
    .string()
    .trim()
    .max(200)
    .default("")
    .describe("Only products matching these words, such as `hoodie`."),
  within: z
    .discriminatedUnion("kind", [
      z.strictObject({
        kind: z
          .literal("amount")
          .describe("Measure closeness as a fixed amount of money."),
        amount: z
          .number()
          .finite()
          .nonnegative()
          .max(1000)
          .describe(
            "How far above the cheapest price still counts, in the response currency."
          ),
      }),
      z.strictObject({
        kind: z
          .literal("percent")
          .describe("Measure closeness as a share of the cheapest price."),
        percent: z
          .number()
          .finite()
          .nonnegative()
          .max(100)
          .describe(
            "How far above the cheapest price still counts, as a percent of it."
          ),
      }),
    ])
    .default({ kind: "amount", amount: 1 })
    .describe("How close to the cheapest still counts as near-cheapest."),
  pricingTier: z
    .enum(PRICING_TIER_KEYS)
    .default("base")
    .describe(
      "base is each supplier's standard price; tier1 and tier2 are its paid plans."
    ),
  destination: destinationSchema.default("US"),
  currency: optionalCurrencySchema,
  ...pageInputShape,
  categoryLimit: z
    .number()
    .int()
    .min(0)
    .max(50)
    .default(10)
    .describe("How many per-category tallies to return. 0 skips them."),
});
const priceProductSchema = z.strictObject({
  canonicalProductId: z
    .string()
    .describe("The product's id, to pass to compare_product."),
  name: z.string().describe("The product's name."),
  url: z
    .url()
    .nullable()
    .describe("The product's page on POD Benchmark; null when it has none."),
  option: z.string().describe("The configuration both prices refer to."),
  delivered: z
    .number()
    .describe(
      "This supplier's delivered price in the response currency: product, shipping and any import duty it bills the seller on top (duty)."
    ),
  duty: z
    .number()
    .describe(
      "Import duty this supplier bills the seller on top, already in delivered; 0 when it bills none."
    ),
  otherDelivered: z
    .number()
    .nullable()
    .describe(
      "The other supplier's delivered price on the same basis as delivered; null when unknown."
    ),
  otherDuty: z
    .number()
    .nullable()
    .describe(
      "Import duty the other supplier bills on top, already in otherDelivered; 0 when none, null when unknown."
    ),
  otherSupplier: z
    .string()
    .nullable()
    .describe("The other supplier's id; null when unknown."),
  gap: z
    .number()
    .describe(
      "How far apart delivered and otherDelivered are, in the response currency, always positive."
    ),
});
const tallySchema = z.strictObject({
  compared: z
    .number()
    .int()
    .nonnegative()
    .describe("How many products were compared."),
  cheapest: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "How many of them it wins outright, costing less than every other supplier."
    ),
  tied: z
    .number()
    .int()
    .nonnegative()
    .describe("How many where it ties another supplier as cheapest."),
  cheaperElsewhere: z
    .number()
    .int()
    .nonnegative()
    .describe("How many where another supplier is cheaper."),
  nearCheapest: z
    .number()
    .int()
    .nonnegative()
    .describe("How many of those are within the near-cheapest amount."),
  medianWinningGap: z
    .number()
    .nullable()
    .describe(
      "The typical amount it wins by, in the response currency; null when it never wins."
    ),
  medianLosingGap: z
    .number()
    .nullable()
    .describe(
      "The typical amount it loses by, in the response currency; null when it never loses."
    ),
});
export const getSupplierPricesOutputSchema = publicResult({
  status: z
    .enum(["ready", "unavailable"])
    .describe("ready when prices could be compared, unavailable when not."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  currency: CurrencySchema.describe(
    "Currency for every price, such as USD, GBP or EUR."
  ),
  checkedAt: z
    .string()
    .nullable()
    .describe(
      "When this supplier's prices were last checked, as an ISO date-time; null when unknown."
    ),
  overview: tallySchema
    .nullable()
    .describe("The comparison across every product; null when unavailable."),
  categories: z
    .array(
      tallySchema.extend({
        id: z.string().describe("The category id."),
        name: z.string().describe("The category's display name."),
      })
    )
    .describe("The same counts per category."),
  cheapest: z
    .strictObject({
      items: z
        .array(priceProductSchema)
        .describe("One product each."),
      ...pageOutputShape,
    })
    .describe(
      "Products where this supplier is cheapest, largest gap first."
    ),
  cheaperElsewhere: z
    .strictObject({
      items: z
        .array(priceProductSchema)
        .describe("One product each."),
      ...pageOutputShape,
    })
    .describe(
      "Products where another supplier is cheaper, largest gap first."
    ),
});

export const SUPPLIER_GUIDE_PRODUCT_TYPES = [
  "t-shirts",
  "hoodies",
  "mugs",
  "wall-art",
  "stickers",
  "phone-cases",
] as const;
export const supplierGuideInputSchema = z.strictObject({
  productType: z
    .enum(SUPPLIER_GUIDE_PRODUCT_TYPES)
    .default("t-shirts")
    .describe("What the seller wants to sell."),
  destination: destinationSchema.default("US"),
  salesChannel: z
    .enum(SALES_CHANNELS)
    .optional()
    .describe("Where the seller sells. Leave out if they haven't decided."),
  shopLocation: z
    .enum(TARGET_DESTINATIONS)
    .optional()
    .describe(
      "The country the seller's shop is based in, for platform fees. Leave out if they haven't said."
    ),
  needsCustomBranding: z
    .boolean()
    .default(false)
    .describe(
      "The seller wants their own branding on packaging, labels or inserts."
    ),
  wantsFreeStart: z
    .boolean()
    .default(false)
    .describe("The seller wants to start without a monthly fee."),
  wantsToChooseProvider: z
    .boolean()
    .default(false)
    .describe(
      "The seller wants to pick the print provider that makes each order."
    ),
  ...pageInputShape,
});
const guideReasonSchema = z.strictObject({
  status: z
    .string()
    .describe(
      "met when the condition holds, qualified when it holds with conditions, unknown when unconfirmed, blocked when it fails."
    ),
  label: z.string().describe("The condition, such as monthly fee."),
  detail: z.string().describe("What the supplier states about it."),
  checkedAt: z
    .string()
    .nullable()
    .describe(
      "When it was checked, as an ISO date-time; null when unknown."
    ),
  source: sourceSchema
    .nullable()
    .describe("Where the answer comes from; null when there is no source."),
});
const guideSupplierSchema = z.strictObject({
  supplierId: z.string().describe("The supplier's id."),
  name: z.string().describe("The supplier's name."),
  url: z
    .url()
    .nullable()
    .describe("The supplier's profile page on POD Benchmark; null when it has none."),
  reasons: z
    .array(guideReasonSchema)
    .describe("Why it fits, needs a check or does not fit."),
});
const guideListSchema = z.strictObject({
  items: z.array(guideSupplierSchema).describe("One supplier each."),
  ...pageOutputShape,
});
export const supplierGuideOutputSchema = publicResult({
  state: z
    .string()
    .describe(
      "ready when suppliers were assessed; coverage-unknown when no product data covers this choice."
    ),
  productType: z.string().describe("The product type the guide answers for."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  exampleProduct: z
    .strictObject({
      canonicalProductId: z
        .string()
        .describe("The example product's id, to pass to compare_product."),
      name: z.string().describe("The example product's name."),
      option: z
        .string()
        .nullable()
        .describe("The configuration the prices refer to; null when none."),
      url: z
        .url()
        .describe("The example product's comparison page on POD Benchmark."),
    })
    .nullable()
    .describe("The product the delivered prices refer to; null when none."),
  fits: guideListSchema.describe("Suppliers that fit the shop."),
  needsCheck: guideListSchema.describe(
    "Suppliers that might fit but need something confirmed first."
  ),
  doesNotFit: guideListSchema.describe("Suppliers that do not fit."),
  deliveredRange: z
    .strictObject({
      minimum: z
        .number()
        .describe("The lowest delivered price, in this currency."),
      maximum: z
        .number()
        .describe("The highest delivered price, in this currency."),
      currency: CurrencySchema.describe("The currency of this range."),
    })
    .nullable()
    .describe(
      "The delivered price range across the suppliers that fit; null when unavailable."
    ),
});
