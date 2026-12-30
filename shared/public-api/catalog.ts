import { z } from "zod";
import { canonicalPathSegmentSchema } from "../product-search/identity-schema";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { publishedQualityEntitySchema } from "../quality-signals/contract";
import { SPEC_FACETS } from "../site/spec-facets";
import {
  canonicalProductInputSchema,
  currencyCodeSchema,
  destinationSchema,
  limitDescription,
  optionalCurrencySchema,
  pageInputShape,
  pageOutputShape,
  PUBLIC_SUPPLIER_IDS,
  publicIdSchema,
  publicResult,
  supplierInputSchema,
} from "./common";
import { deferredSchema, once } from "./deferred";
import { CATEGORIES_PAGE_LIMIT_MAX } from "./page-limits";

export const SEARCH_SORTS = [
  "relevance",
  "cheapest",
  "priciest",
  "most-suppliers",
  "name",
] as const;

export const searchProductsInputSchema = deferredSchema(() => z
  .strictObject({
    query: z
      .string()
      .trim()
      .max(200)
      .default("")
      .describe(
        "Product type, brand or model, such as `hoodie` or `bella canvas 3001`. Leave empty to browse with filters."
      ),
    similarTo: canonicalProductInputSchema
      .optional()
      .describe(
        "A product id the seller offers: returns similar ones, closest first. Add suppliers for their own supplier's."
      ),
    sellAlongside: canonicalProductInputSchema
      .optional()
      .describe(
        "A product id the seller offers: returns other product types to sell next to it, one product per type. Add suppliers to stay with theirs."
      ),
    category: publicIdSchema()
      .optional()
      .describe("A category id from list_categories, such as `t-shirts`."),
    brands: z
      .array(publicIdSchema())
      .max(20)
      .default([])
      .describe(
        "Only these brands, by name such as `Gildan` or `Bella+Canvas`. An exact name wins; a name matching several brands returns an error naming them. includeFacets lists them."
      ),
    suppliers: z
      .array(supplierInputSchema)
      .max(PUBLIC_SUPPLIER_IDS.length)
      .default([])
      .describe("Only products at least one of these suppliers sells."),
    audiences: z
      .array(publicIdSchema())
      .max(10)
      .default([])
      .describe("Such as unisex, mens, womens or kids."),
    specs: z
      .partialRecord(
        z.enum(SPEC_FACETS),
        z.array(publicIdSchema()).min(1).max(30)
      )
      .default({})
      .describe(
        'Spec filters, any value per field, such as { "fit": ["classic"], "material": ["cotton"] }. An exact value wins; a value matching several returns an error naming them. includeFacets lists the values.'
      ),
    minWeightOz: z
      .number()
      .finite()
      .nonnegative()
      .max(100)
      .optional()
      .describe("Lightest product weight to include, in ounces."),
    maxWeightOz: z
      .number()
      .finite()
      .nonnegative()
      .max(100)
      .optional()
      .describe("Heaviest product weight to include, in ounces."),
    pricedOnly: z
      .boolean()
      .default(false)
      .describe("Only products with a delivered price for the destination."),
    sort: z
      .enum(SEARCH_SORTS)
      .default("relevance")
      .describe(
        "Result order. cheapest and priciest use the starting delivered price; most-suppliers puts the most widely sold products first."
      ),
    destination: destinationSchema.default("US"),
    currency: optionalCurrencySchema(),
    includeFacets: z
      .boolean()
      .default(false)
      .describe("Also count brands, suppliers, audiences and spec values."),
    ...pageInputShape(),
  })
  .refine(
    value =>
      value.minWeightOz === undefined ||
      value.maxWeightOz === undefined ||
      value.minWeightOz <= value.maxWeightOz,
    "minWeightOz cannot exceed maxWeightOz."
  )
  .refine(
    value => !value.similarTo || !value.sellAlongside,
    "Pass similarTo or sellAlongside, not both."
  ));
export type SearchProductsInput = z.infer<typeof searchProductsInputSchema>;

const facetValueSchema = once(() => z.strictObject({
  value: z.string().describe("The value to pass back in a filter."),
  count: z
    .number()
    .int()
    .nonnegative()
    .describe("How many products match this value."),
}));
const searchProductSchema = once(() => z.strictObject({
  canonicalProductId: canonicalPathSegmentSchema.describe(
    "The product's id, to pass to get_product, get_product_options or compare_product."
  ),
  name: z.string().describe("The product's name."),
  brand: z
    .string()
    .nullable()
    .describe("The brand, such as Gildan; null when the product has none."),
  category: z
    .string()
    .describe("The category id the product belongs to, such as `t-shirts`."),
  url: z.url().describe("The product's page on POD Benchmark."),
  audience: z
    .string()
    .describe("Who the product is made for, such as unisex, mens or kids."),
  weightOz: z
    .number()
    .nullable()
    .describe("The product's weight in ounces; null when unknown."),
  highlights: z
    .array(z.string())
    .describe(
      "Short facts about the product, such as fabric, fit or print method."
    ),
  suppliers: z
    .array(z.string())
    .describe("Ids of the suppliers that sell this product."),
  pricedSuppliers: z
    .array(z.string())
    .describe(
      "Ids of those suppliers that have a delivered price for the destination; empty when none."
    ),
  startingPrice: z
    .number()
    .nullable()
    .describe(
      "The lowest delivered price (product plus shipping) across suppliers' usual configuration, in the response currency; null when no supplier has one. Compare a specific size or colour with compare_product."
    ),
}));
const similaritySchema = once(() => z
  .strictObject({
    level: z
      .string()
      .describe("close alternative, or acceptable substitute when looser."),
    sharedTraits: z
      .array(z.string())
      .describe("What it has in common with the similarTo product."),
    differences: z
      .array(z.string())
      .describe("Where it differs in a way that matters."),
  })
  .describe("How it compares with the similarTo product."));
const cheaperPaperSchema = once(() => z
  .strictObject({
    canonicalProductId: z.string().describe("The cheaper paper's product id."),
    name: z.string().describe("The cheaper paper's name."),
    size: z.string().describe("The size both prices are for."),
    price: z.number().describe("The cheaper paper's lowest delivered price."),
    thisPrice: z
      .number()
      .describe("This product's lowest delivered price in the same size."),
  })
  .describe("Posters only: another paper that costs less in the same size."));
export const searchProductsOutputSchema = deferredSchema(() => publicResult({
  message: z
    .string()
    .optional()
    .describe(
      "Why nothing matched, or that these are only close. Tell the seller; absent when the products fit the search."
    ),
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  currency: currencyCodeSchema.describe(
    "Currency for every price, such as USD, GBP or EUR."
  ),
  similarTo: searchProductSchema()
    .nullable()
    .optional()
    .describe(
      "The product similarTo named, with its own price for the same suppliers to compare against; null when they don't sell it."
    ),
  products: z
    .array(
      searchProductSchema().extend({
        similarity: similaritySchema().optional(),
        cheaperPaper: cheaperPaperSchema().optional(),
        alongside: z
          .string()
          .optional()
          .describe(
            "Why it could sell next to the sellAlongside product. Our suggestion, not sales data."
          ),
      })
    )
    .describe("The matching products, in the requested order."),
  ...pageOutputShape(),
  facets: z
    .strictObject({
      brands: z
        .array(facetValueSchema())
        .describe("Brand values and how many products each matches."),
      suppliers: z
        .array(facetValueSchema())
        .describe("Supplier values and how many products each matches."),
      audiences: z
        .array(facetValueSchema())
        .describe("Audience values and how many products each matches."),
      specs: z
        .record(z.string(), z.array(facetValueSchema()))
        .describe(
          "Counts per spec field, keyed by field such as `fit` or `material`."
        ),
    })
    .nullable()
    .describe("Filter counts when includeFacets was true; null otherwise."),
}));
export type SearchProductsOutput = z.infer<typeof searchProductsOutputSchema>;

export const listCategoriesInputSchema = deferredSchema(() => z.strictObject({
  query: z
    .string()
    .trim()
    .max(200)
    .default("")
    .describe("Words in the category name, such as `mugs`. Leave empty for all."),
  parent: publicIdSchema()
    .optional()
    .describe("Only the children of this category."),
  destination: destinationSchema.default("US"),
  currency: optionalCurrencySchema(),
  ...pageInputShape(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(CATEGORIES_PAGE_LIMIT_MAX)
    .default(50)
    .describe(limitDescription),
}));
export const listCategoriesOutputSchema = deferredSchema(() => publicResult({
  destination: z
    .enum(TARGET_DESTINATIONS)
    .describe("The buyer's country these prices are for."),
  currency: currencyCodeSchema.describe(
    "Currency for every price, such as USD, GBP or EUR."
  ),
  categories: z
    .array(
      z.strictObject({
        id: z
          .string()
          .describe("The category id, to pass to search_products as `category`."),
        name: z.string().describe("The category's display name."),
        parent: z
          .string()
          .nullable()
          .describe("The parent category's id; null for a top-level category."),
        url: z.url().describe("The category's page on POD Benchmark."),
        productCount: z
          .number()
          .int()
          .nonnegative()
          .describe("How many products the category has."),
        pricedProductCount: z
          .number()
          .int()
          .nonnegative()
          .describe(
            "How many of them have a delivered price for the destination."
          ),
        supplierCount: z
          .number()
          .int()
          .nonnegative()
          .describe(
            "How many suppliers have a delivered price for a product in the category."
          ),
        startingPrice: z
          .number()
          .nullable()
          .describe(
            "The lowest delivered price in the category, in the response currency; null when nothing is priced."
          ),
      })
    )
    .describe("The matching categories."),
  ...pageOutputShape(),
}));

export const getProductInputSchema = deferredSchema(() => z.strictObject({
  canonicalProductId: canonicalProductInputSchema,
  similarLimit: z
    .number()
    .int()
    .min(0)
    .max(20)
    .default(5)
    .describe("How many similar products to return. 0 skips them."),
}));
export const getProductOutputSchema = deferredSchema(() => publicResult({
  product: z
    .strictObject({
      canonicalProductId: z.string().describe("The product's id."),
      name: z.string().describe("The product's name."),
      brand: z
        .string()
        .nullable()
        .describe("The brand, such as Gildan; null when the product has none."),
      model: z
        .string()
        .nullable()
        .describe("The brand's model code, such as `3001`; null when none."),
      category: z
        .strictObject({
          id: z.string().describe("The category id."),
          name: z.string().describe("The category's display name."),
        })
        .nullable()
        .describe("The category the product belongs to; null when it has none."),
      url: z
        .url()
        .nullable()
        .describe("The product's page on POD Benchmark; null when it has none."),
      audience: z
        .string()
        .nullable()
        .describe("Who the product is made for, such as unisex or mens."),
      description: z
        .string()
        .nullable()
        .describe("A description of the product in words."),
      highlights: z
        .array(z.string())
        .describe("Short facts about the product, such as fabric and fit."),
      printMethods: z
        .array(z.string())
        .describe(
          "Print methods the product supports, such as DTG or embroidery."
        ),
      specs: z
        .record(z.string(), z.string())
        .describe(
          "Product specs as label and value, such as `fabric`: `100% cotton`."
        ),
      faqs: z
        .array(
          z.strictObject({
            question: z.string().describe("The question."),
            answer: z.string().describe("The answer."),
          })
        )
        .describe("Questions sellers ask about this product."),
    })
    .describe("The product asked about."),
  similar: z
    .array(
      z.strictObject({
        canonicalProductId: z
          .string()
          .describe("The similar product's id."),
        name: z.string().describe("The similar product's name."),
        url: z.url().describe("The similar product's page on POD Benchmark."),
        similarity: z
          .string()
          .describe(
            "How close it is: close alternative or acceptable substitute."
          ),
        sharedTraits: z
          .array(z.string())
          .describe("What it has in common with the product."),
        differences: z
          .array(z.string())
          .describe("Where it differs in a way that matters."),
      })
    )
    .describe("Other products that could stand in for this one."),
  similarCount: z
    .number()
    .int()
    .nonnegative()
    .describe("How many similar products exist in total."),
  qualitySignals: publishedQualityEntitySchema
    .nullable()
    .optional()
    .describe(
      "Dated non-verbatim product quality and seller-report signals when available; null when none are compiled yet."
    ),
}));

export const resolveSupplierLinkInputSchema = deferredSchema(() => z.strictObject({
  url: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .describe(
      "A supplier's product page, such as a Printify or Printful product link."
    ),
}));
const resolvedChoiceSchema = once(() => z.strictObject({
  canonicalProductId: z
    .string()
    .describe("The product's id, to pass to compare_product."),
  name: z.string().describe("The product's name."),
  supplierId: z.string().describe("The supplier the link points at."),
  supplierProductName: z
    .string()
    .nullable()
    .describe("The product's name at that supplier; null when unknown."),
  url: z.url().describe("The product's page on POD Benchmark."),
  choices: z
    .record(z.string(), z.string())
    .describe(
      "What the link selects, ready for compare_product `choices`; empty for the product's usual choice."
    ),
  printProvider: z
    .strictObject({
      id: z.string().describe("The print provider's id at Printify."),
      name: z.string().describe("The print provider's name."),
    })
    .optional()
    .describe("The Printify print provider the link picks."),
  closest: z
    .array(z.string())
    .optional()
    .describe(
      "Set when the supplier sells a similar product, not this one: how it differs."
    ),
}));
export const resolveSupplierLinkOutputSchema = deferredSchema(() => publicResult({
  status: z
    .enum([
      "resolved",
      "ambiguous",
      "unsupported",
      "no-match",
      "configuration-unavailable",
      "unavailable",
    ])
    .describe(
      "resolved when one product matched, ambiguous when several did, otherwise why nothing matched."
    ),
  matches: z
    .array(resolvedChoiceSchema())
    .describe(
      "The matched product, or every candidate when ambiguous; empty when nothing matched."
    ),
  message: z.string().describe("What to do next, in words."),
}));

export const searchProductsTool = {
  title: "Search POD Benchmark products",
  description:
    "Find product ids by type, brand, category, supplier or spec. similarTo: swaps; sellAlongside: add-ons. Prices: compare_product.",
  inputSchema: searchProductsInputSchema,
  outputSchema: searchProductsOutputSchema,
  cacheSeconds: 600,
} as const;

export const listCategoriesTool = {
  title: "List product categories",
  description:
    "List category ids for search_products (parent: children).",
  inputSchema: listCategoriesInputSchema,
  outputSchema: listCategoriesOutputSchema,
  cacheSeconds: 3600,
} as const;

export const getProductTool = {
  title: "Read a product's details",
  description:
    "Product specs, fabric, fit, print methods, FAQs, similar. Prices: compare_product.",
  inputSchema: getProductInputSchema,
  outputSchema: getProductOutputSchema,
  cacheSeconds: 3600,
} as const;

export const resolveSupplierLinkTool = {
  title: "Find the product behind a supplier link",
  description:
    "Map a supplier URL to product id and color (never fetches URL).",
  inputSchema: resolveSupplierLinkInputSchema,
  outputSchema: resolveSupplierLinkOutputSchema,
  cacheSeconds: 3600,
} as const;
