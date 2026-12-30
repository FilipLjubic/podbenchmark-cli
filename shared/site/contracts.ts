import { PRICING_TIER_KEYS } from "../pricing/types";
import { z } from "zod";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { SUPPORTED_CURRENCIES } from "../market/user-preferences";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import { GUIDE_SALES_CHANNELS } from "../supplier-guide/types";
import { supplierPriceAnalysisOptionsSchema } from "../supplier-price-analysis/options-schema";
import { deferredSchema, once } from "../public-api/deferred";
import { SPEC_FACETS } from "./spec-facets";

export { SiteDataError } from "./error";
export { siteMarket, sitePage } from "./scope";
export { SPEC_FACETS };

const siteId = once(() => z.string().trim().min(1).max(200));
/** The largest page a list or public tool returns. */
export const PAGE_LIMIT_MAX = 500;
const pageShape = once(() => ({
  offset: z.number().int().min(0).max(100000).default(0),
  limit: z.number().int().min(1).max(PAGE_LIMIT_MAX).default(10),
}));
const marketShape = once(() => ({
  destination: z.enum(TARGET_DESTINATIONS).default("US"),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
}));
/** The largest page of categories either the site or the public tool pages through. */
export const CATEGORIES_PAGE_LIMIT_MAX = 100;
export const categoriesInputSchema = deferredSchema(() =>
  z.strictObject({
    ...marketShape(),
    ...pageShape(),
    limit: z.number().int().min(1).max(CATEGORIES_PAGE_LIMIT_MAX).default(10),
    query: z.string().trim().max(200).default(""),
    parentId: siteId().nullable().optional(),
  })
);
export const catalogInputSchema = deferredSchema(() =>
  z
    .strictObject({
      ...marketShape(),
      ...pageShape(),
      category: siteId().optional(),
      facetOffset: z.number().int().min(0).max(100000).default(0),
      facetLimit: z.number().int().min(1).max(50).default(20),
      query: z.string().trim().max(200).default(""),
      brands: z.array(siteId()).max(50).default([]),
      supplierIds: z.array(siteId()).max(20).default([]),
      demographics: z.array(siteId()).max(20).default([]),
      specs: z
        .partialRecord(z.enum(SPEC_FACETS), z.array(siteId()).min(1).max(30))
        .default({}),
      minimumWeightOz: z.number().finite().nonnegative().max(100).optional(),
      maximumWeightOz: z.number().finite().nonnegative().max(100).optional(),
      pricedOnly: z.boolean().default(false),
      sort: z
        .enum([
          "recommended",
          "name",
          "price-asc",
          "price-desc",
          "supplier-count",
        ])
        .default("recommended"),
    })
    .refine(
      value =>
        value.minimumWeightOz === undefined ||
        value.maximumWeightOz === undefined ||
        value.minimumWeightOz <= value.maximumWeightOz,
      "Minimum weight cannot exceed maximum weight."
    )
);
export const productInputSchema = deferredSchema(() =>
  z.strictObject({
    canonicalId: siteId(),
    ...pageShape(),
  })
);
const optionValues = once(() =>
  z
    .record(siteId(), siteId())
    .refine(
      values => Object.keys(values).length <= 15,
      "At most 15 option fields."
    )
);
export const optionsInputSchema = deferredSchema(() =>
  z.strictObject({
    canonicalId: siteId(),
    ...pageShape(),
    values: optionValues().optional(),
  })
);
const comparisonInput = once(() =>
  z.strictObject({
    canonicalId: siteId(),
    ...marketShape(),
    ...pageShape(),
    selection: z
      .union([
        z.literal("representative"),
        z.literal("summary"),
        z.strictObject({ optionKey: siteId().max(4000) }),
        z.strictObject({ values: optionValues() }),
      ])
      .default("representative"),
    pricingTier: z.enum(PRICING_TIER_KEYS).default("base"),
    includeAlternatives: z.boolean().default(false),
    supplierId: siteId().optional(),
    offerOffset: z.number().int().min(0).max(100000).default(0),
    offerLimit: z.number().int().min(1).max(50).default(5),
  })
);
export const comparisonInputSchema = deferredSchema(comparisonInput);
export const suppliersInputSchema = deferredSchema(() =>
  z.strictObject({
    query: z.string().trim().max(200).default(""),
    ...pageShape(),
  })
);
export const supplierInputSchema = deferredSchema(() =>
  z.strictObject({
    supplierId: siteId(),
    ...pageShape(),
    include: z
      .array(z.enum(["facts", "locations", "providers"]))
      .max(3)
      .default(["facts"]),
    factKeys: z.array(siteId()).max(30).optional(),
    omitProfile: z.boolean().default(false),
    providerId: siteId().optional(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
  })
);
export const pricesInputSchema = deferredSchema(() =>
  z.strictObject({
    ...marketShape(),
    ...supplierPriceAnalysisOptionsSchema.shape,
    supplierId: siteId(),
    categoryOffset: pageShape().offset,
    categoryLimit: pageShape().limit,
  })
);
export const guideInputSchema = deferredSchema(() =>
  z.strictObject({
    ...pageShape(),
    productFamilyId: siteId().default("mugs"),
    productId: siteId().nullable().default(null),
    destination: z.enum(TARGET_DESTINATIONS).default("US"),
    salesChannel: z
      .enum(["not-decided", ...GUIDE_SALES_CHANNELS])
      .default("not-decided"),
    sellerMarket: z.enum(TARGET_DESTINATIONS).nullable().default(null),
    brandingNeed: z
      .enum(["not-required", "custom-required"])
      .default("not-required"),
    planPreference: z.enum(["free-start", "paid-okay"]).default("paid-okay"),
    providerPreference: z
      .enum(["no-preference", "choose-provider"])
      .default("no-preference"),
  })
);
export const profitInputSchema = deferredSchema(() =>
  comparisonInput().extend({
    sellerMarket: z.enum(TARGET_DESTINATIONS),
    channel: z.enum(SALES_CHANNELS).default("etsy"),
    shippingSetupId: siteId().default("merchant-fulfilled"),
    mode: z
      .discriminatedUnion("kind", [
        z.strictObject({
          kind: z.literal("selling-price"),
          amountMinor: z.number().int().min(0).max(100000000),
        }),
        z.strictObject({
          kind: z.literal("target-margin"),
          percent: z.number().finite().min(0).lt(100),
          displayIncrementMinor: z
            .number()
            .int()
            .min(1)
            .max(100000)
            .default(50),
        }),
      ])
      .default({
        kind: "target-margin",
        percent: 30,
        displayIncrementMinor: 50,
      }),
  })
);
export const supplierLinkInputSchema = deferredSchema(() =>
  z.strictObject({
    url: z.string().trim().min(1).max(4096),
  })
);
export const feesInputSchema = deferredSchema(() =>
  z.strictObject({
    canonicalId: siteId(),
    sellerMarket: z.enum(TARGET_DESTINATIONS),
    channel: z.enum(SALES_CHANNELS).default("etsy"),
    shippingSetupId: siteId().default("merchant-fulfilled"),
  })
);
