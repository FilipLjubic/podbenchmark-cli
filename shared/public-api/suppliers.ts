import { z } from "zod";
import { PRICING_TIER_KEYS } from "../pricing/types";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { GUIDE_SALES_CHANNELS } from "../supplier-guide/types";
import { sellerTaxSchema } from "./seller-tax";
import { SELLER_ANSWER_TOPICS } from "../suppliers/seller-answer-topics";
import {
  publishedQualityEntitySchema,
  qualityEvidenceLaneSchema,
  retiredProviderAliasSchema,
} from "../quality-signals/contract";
import {
  collectedMarketResult,
  collectedMarketSchema,
  currencyCodeSchema,
  destinationSchema,
  limitDescription,
  optionalCurrencySchema,
  pageInputShape,
  pageOutputShape,
  publicIdSchema,
  publicResult,
  publicSellerFeedbackSchema,
  publicSellerFeedbackSummarySchema,
  readText,
  shopLocationSchema,
  supplierInputSchema,
} from "./common";
import { readCountry, readWorldCountry } from "./countries";
import { deferredSchema, once } from "./deferred";

const supplierSchema = once(() => z.strictObject({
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
}));
export const listSuppliersInputSchema = deferredSchema(() => z.strictObject({
  query: z
    .string()
    .trim()
    .max(200)
    .default("")
    .describe("Words in the supplier name, such as `print`. Leave empty for all."),
  sort: z
    .enum(["name", "reviews"])
    .default("name")
    .describe("`reviews` puts the suppliers sellers review best first."),
  ...pageInputShape(),
}));
export const listSuppliersOutputSchema = deferredSchema(() => publicResult({
  suppliers: z
    .array(
      supplierSchema().extend({
        sellerFeedback: publicSellerFeedbackSummarySchema().optional(),
      })
    )
    .describe("The matching suppliers."),
  ...pageOutputShape(),
}));

export const getSupplierInputSchema = deferredSchema(() => z.strictObject({
  supplierId: supplierInputSchema.describe(
    "Such as printify or gelato; list_suppliers lists them."
  ),
  include: z
    .array(
      z.enum([
        "facts",
        "tax",
        "eu_production",
        "moving_listings",
        "agent_access",
        "locations",
        "providers",
        "seller_signals",
      ])
    )
    .max(8)
    .default(["facts"])
    .describe(
      "facts: plans, fees, support and a short answer on each topic. Name a topic, such as tax, for its full detail. seller_signals: dated quality notes."
    ),
  country: z
    .preprocess(
      readText(readWorldCountry),
      z.string().regex(/^[A-Z]{2}$/)
    )
    .optional()
    .describe("Only production locations in this country, such as US."),
  provider: publicIdSchema()
    .optional()
    .describe(
      "Only this print provider, by name or id, such as SwiftPOD or `printify:39`."
    ),
  ...pageInputShape(),
}));
const signupShape = once(() => ({
  signupUrl: z
    .url()
    .nullable()
    .describe(
      "Where to open an account with this supplier; give the seller this link. Null when unknown."
    ),
  affiliate: z
    .boolean()
    .describe(
      "Whether signupUrl earns us a commission; it never changes a pick."
    ),
}));
const affiliateDisclosureSchema = once(() => z
  .string()
  .nullable()
  .describe("Show this next to an affiliate link; null when there is none."));

export const getSupplierOutputSchema = deferredSchema(() => publicResult({
  supplier: supplierSchema().describe("The supplier asked about."),
  ...signupShape(),
  affiliateDisclosure: affiliateDisclosureSchema(),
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
  sellerAnswers: z
    .strictObject({
      warning: z
        .strictObject({
          text: z.string().describe("The warning, ready to repeat."),
          source: z.url().describe("The supplier page behind it."),
          checked: z.string().describe("The date we read it."),
        })
        .nullable()
        .describe(
          "What a seller would most regret not knowing; tell them before they switch."
        ),
      answers: z
        .array(
          z.strictObject({
            topic: z
              .enum(SELLER_ANSWER_TOPICS)
              .describe("tax, eu_production, moving_listings or agent_access."),
            verdict: z
              .string()
              .describe("The answer as one value; not_confirmed when unknown."),
            text: z.string().describe("The answer in words, ready to repeat."),
            source: z
              .url()
              .nullable()
              .describe("The supplier page behind it; null when none."),
            checked: z
              .string()
              .nullable()
              .describe("The date we read it, as `YYYY-MM-DD`."),
            details: z
              .array(
                z.strictObject({
                  label: z.string().describe("What the detail is about."),
                  value: z
                    .string()
                    .describe("`Not confirmed` when we looked and found nothing."),
                  note: z.string().nullable().describe("The condition or quote."),
                  source: z.url().nullable().describe("The supplier page."),
                  checked: z.string().describe("The date we read it."),
                })
              )
              .describe("Filled only when include names this topic."),
          })
        )
        .describe("One answer per topic asked for."),
      taxNote: z
        .string()
        .nullable()
        .describe("Say this with any tax answer; null when tax is not included."),
    })
    .nullable()
    .describe(
      "Tax on the supplier's invoices, printing in the EU, moving live listings and AI agent access; null when not asked for."
    ),
  facts: z
    .strictObject({
      items: z
        .array(
          z.strictObject({
            title: z.string().describe("What the fact is about."),
            text: z
              .string()
              .nullable()
              .describe("The fact in brief; null when it is not confirmed."),
            status: z
              .string()
              .describe(
                "The fact's state, such as available, limited, unavailable, varies, not_confirmed or current."
              ),
            source: z
              .url()
              .nullable()
              .describe("The supplier page behind it; null when none is public."),
            checked: z
              .string()
              .nullable()
              .describe("The date we read it, as `YYYY-MM-DD`."),
          })
        )
        .describe("One fact each."),
      ...pageOutputShape(),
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
      ...pageOutputShape(),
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
      ...pageOutputShape(),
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
  sellerFeedback: publicSellerFeedbackSchema()
    .nullable()
    .optional()
    .describe(
      "POD Benchmark recent seller feedback verdict, recurring complaint, and channel-gap notes; null when unavailable."
    ),
  sellerSignals: z
    .strictObject({
      enabledLanes: z.array(qualityEvidenceLaneSchema),
      items: z.array(publishedQualityEntitySchema),
      retiredAlias: retiredProviderAliasSchema.nullable(),
      ...pageOutputShape(),
    })
    .nullable()
    .describe(
      "Structured non-verbatim quality and operating signals when include asked for seller_signals; null otherwise."
    ),
}));

export const getSupplierPricesInputSchema = deferredSchema(() => z.strictObject({
  supplierId: supplierInputSchema.describe(
    "The supplier whose prices to rank, such as printify. list_suppliers lists them."
  ),
  versus: supplierInputSchema
    .optional()
    .describe("Compare against this supplier only, instead of every other one."),
  category: publicIdSchema()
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
  destination: z
    .preprocess(
      readText(readCountry),
      collectedMarketSchema()
    )
    .default("US"),
  currency: optionalCurrencySchema(),
  ...pageInputShape(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(10)
    .describe(limitDescription),
  cheaperElsewhereOffset: z
    .number()
    .int()
    .min(0)
    .max(100000)
    .default(0)
    .describe("Offset for cheaperElsewhere."),
  categoryOffset: z
    .number()
    .int()
    .min(0)
    .max(100000)
    .default(0)
    .describe("Offset for categories."),
  categoryLimit: z
    .number()
    .int()
    .min(0)
    .max(50)
    .default(10)
    .describe("How many per-category tallies to return. 0 skips them."),
}));
const priceProductSchema = once(() => z.strictObject({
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
}));
const tallySchema = once(() => z.strictObject({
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
}));
export const getSupplierPricesOutputSchema = deferredSchema(() => collectedMarketResult({
  status: z
    .enum(["ready", "unavailable"])
    .describe("ready when prices could be compared, unavailable when not."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  currency: currencyCodeSchema.describe(
    "Currency for every price, such as USD, GBP or EUR."
  ),
  checkedAt: z
    .string()
    .nullable()
    .describe(
      "When this supplier's prices were last checked, as an ISO date-time; null when unknown."
    ),
  overview: tallySchema()
    .nullable()
    .describe("The comparison across every product; null when unavailable."),
  categories: z
    .array(
      tallySchema().extend({
        id: z.string().describe("The category id."),
        name: z.string().describe("The category's display name."),
      })
    )
    .describe("The same counts per category."),
  cheapest: z
    .strictObject({
      items: z
        .array(priceProductSchema())
        .describe("One product each."),
      ...pageOutputShape(),
    })
    .describe(
      "Products where this supplier is cheapest, largest gap first."
    ),
  cheaperElsewhere: z
    .strictObject({
      items: z
        .array(priceProductSchema())
        .describe("One product each."),
      ...pageOutputShape(),
    })
    .describe(
      "Products where another supplier is cheaper, largest gap first."
    ),
}));

const GUIDE_LIST_LIMIT = 5;
const ASK_FOR_PRODUCTS =
  'Send what the seller makes, such as "mugs" or "posters, hoodies".';
export const supplierGuideInputSchema = deferredSchema(() => z.strictObject({
  productType: z
    .string(ASK_FOR_PRODUCTS)
    .trim()
    .min(1, ASK_FOR_PRODUCTS)
    .max(300)
    .describe(
      "What they sell, in their words: `posters`, `baby clothes`, a canonicalProductId, or several separated by commas."
    ),
  destination: destinationSchema.default("US"),
  salesChannel: z
    .enum(GUIDE_SALES_CHANNELS)
    .optional()
    .describe("Leave out if undecided."),
  shopLocation: shopLocationSchema
    .optional()
    .describe("The shop's country. Leave out if unsaid."),
  needsCustomBranding: z
    .boolean()
    .default(false)
    .describe("Own branding on packaging, labels or inserts."),
  wantsFreeStart: z
    .boolean()
    .default(false)
    .describe("Start without a monthly fee."),
  wantsToChooseProvider: z
    .boolean()
    .default(false)
    .describe("Pick the print provider for each order."),
  ...pageInputShape(),
  limit: pageInputShape().limit.default(GUIDE_LIST_LIMIT),
  needsCheckOffset: z
    .number()
    .int()
    .min(0)
    .max(100000)
    .default(0)
    .describe("Offset for needsCheck."),
  doesNotFitOffset: z
    .number()
    .int()
    .min(0)
    .max(100000)
    .default(0)
    .describe("No effect."),
}));
const guideCostShape = once(() => ({
  total: z
    .number()
    .nullable()
    .describe(
      "Product, shipping and any known supplier-billed duty for one order, averaged over the products with a confirmed cost; null when unknown, never 0."
    ),
  daysMin: z
    .number()
    .nullable()
    .describe("Fastest delivery in business days; null when unknown."),
  daysMax: z
    .number()
    .nullable()
    .describe("Slowest delivery in business days; null when unknown."),
}));
const guideIdentityShape = once(() => ({
  supplierId: z.string().describe("The supplier's id."),
  name: z.string().describe("The supplier's name."),
}));
const guidePickSchema = once(() => z.strictObject({
  ...guideIdentityShape(),
  url: z
    .url()
    .nullable()
    .describe(
      "The supplier's profile page on POD Benchmark; null when it has none."
    ),
  ...signupShape(),
  why: z
    .array(
      z.enum([
        "covers_everything",
        "ships_within_region",
        "lowest_total",
        "well_reviewed",
        "fastest",
      ])
    )
    .describe("What it has going for it among the suppliers that fit."),
  provider: z
    .string()
    .nullable()
    .describe(
      "The print provider behind this price on a marketplace; null for a direct supplier or when it differs by product."
    ),
  cannotSupply: z
    .array(z.string())
    .optional()
    .describe("Products it has no confirmed cost for or can't take over."),
  byProduct: z
    .array(
      z.strictObject({
        product: z.string().describe("The product's canonicalProductId."),
        total: z.number().describe("One order of it, in this currency."),
        provider: z
          .string()
          .optional()
          .describe("Its print provider on a marketplace."),
      })
    )
    .optional()
    .describe("The cost of each product when the seller named several."),
  crossesBorder: z
    .boolean()
    .nullable()
    .describe(
      "Whether an order crosses a customs border on its way; null when unknown."
    ),
  ...guideCostShape(),
  duty: z
    .number()
    .nullable()
    .describe("Supplier-billed duty inside the total; 0 when none."),
  costsMoreBy: z
    .number()
    .describe(
      "How much more one order costs than with the start supplier, for the products both make; negative when less."
    ),
  checkedAt: z
    .string()
    .nullable()
    .describe("When this cost was checked; null when unknown."),
  sellerFeedback: publicSellerFeedbackSummarySchema().optional(),
  conditions: z
    .array(
      z.strictObject({
        status: z
          .string()
          .describe(
            "met when it holds as is, qualified when it needs an extra step or plan."
          ),
        label: z.string().describe("The condition, such as a connection."),
        note: z
          .string()
          .optional()
          .describe("What it depends on, such as a paid plan."),
        checkedAt: z
          .string()
          .nullable()
          .describe("When it was checked; null when unknown."),
        source: z
          .url()
          .nullish()
          .describe("The page that confirms it, when it comes with a catch."),
      })
    )
    .describe("How it meets the shop's needs besides the product."),
}));
const guideRowSchema = once(() => z.strictObject({
  ...guideIdentityShape(),
  ...guideCostShape(),
  reviews: publicSellerFeedbackSummarySchema().shape.verdict
    .nullable()
    .describe(
      "Verdict from recent seller reviews; null when there are too few to judge."
    ),
  note: z
    .string()
    .optional()
    .describe("What to confirm before relying on this supplier or its cost."),
}));
const guideListSchema = once(() => z.strictObject({
  items: z.array(guideRowSchema()).describe("One supplier each, cheapest first."),
  ...pageOutputShape(),
}));
export const supplierGuideOutputSchema = deferredSchema(() => publicResult({
  answer: z
    .string()
    .describe(
      "The recommendation in two or three sentences, ready to repeat to the seller."
    ),
  tax: sellerTaxSchema().optional(),
  state: z
    .string()
    .describe(
      "ready when suppliers were assessed; coverage-unknown when no product data covers this choice."
    ),
  productType: z.string().describe("What the seller sells, as asked."),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  products: z
    .array(
      z.strictObject({
        canonicalProductId: z
          .string()
          .describe("The product's id, to pass to compare_product."),
        name: z.string().describe("The product's name."),
        option: z
          .string()
          .nullable()
          .describe("The configuration its prices refer to; null when none."),
        url: z.url().describe("Its comparison page on POD Benchmark."),
      })
    )
    .describe("The products priced for what the seller named."),
  currency: currencyCodeSchema.describe("The currency of every amount here."),
  start: guidePickSchema()
    .nullable()
    .describe(
      "The one supplier to start with: it covers the most, ships within the buyers' region, then costs least; within 10%, reviews then speed decide. Null when none qualifies."
    ),
  backup: guidePickSchema()
    .nullable()
    .describe(
      "Another supplier with its own print shop that can take over; null when there is none."
    ),
  affiliateDisclosure: affiliateDisclosureSchema(),
  fits: guideListSchema().describe(
    "Every supplier that fits the shop, including the two picks. Confirmed costs for the exact product come first, unknown costs last."
  ),
  needsCheck: guideListSchema().describe(
    "Suppliers that might fit but need something confirmed first."
  ),
  doesNotFitCount: z
    .number()
    .int()
    .nonnegative()
    .describe(
      "How many suppliers do not sell this product there or cannot serve this shop."
    ),
}));

export const listSuppliersTool = {
  title: "List suppliers",
  description:
    "List POD suppliers with links and review verdicts (sort `reviews` to rank).",
  inputSchema: listSuppliersInputSchema,
  outputSchema: listSuppliersOutputSchema,
  cacheSeconds: 3600,
} as const;

export const getSupplierTool = {
  title: "Read a supplier's facts",
  description:
    "Tax, EU printing, migration, AI, plans, fees, reviews, printers.",
  inputSchema: getSupplierInputSchema,
  outputSchema: getSupplierOutputSchema,
  cacheSeconds: 3600,
} as const;

export const getSupplierPricesTool = {
  title: "Where a supplier is cheapest",
  description:
    "See where a supplier is cheapest overall, by category, or vs one rival (default US). Billed duty included; unknown excluded.",
  inputSchema: getSupplierPricesInputSchema,
  outputSchema: getSupplierPricesOutputSchema,
  cacheSeconds: 3600,
} as const;

export const supplierGuideTool = {
  title: "Pick a supplier and a backup",
  description:
    "One supplier and backup for a shop/product type: cost, days, reviews, links. Repeat `answer`.",
  inputSchema: supplierGuideInputSchema,
  outputSchema: supplierGuideOutputSchema,
  cacheSeconds: 1800,
} as const;
