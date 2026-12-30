import { z } from "zod";
import { SALES_CHANNELS } from "../sales-channel-fees/channels";
import { GIFT_SEASON_KEYS, THEME_KEYS } from "../what-to-sell/evidence";
import {
  countrySchema,
  currencySchema,
  publicResult,
  shopLocationSchema,
} from "./common";
import { deferredSchema, once } from "./deferred";

export const whatToSellInputSchema = deferredSchema(() => z.strictObject({
  destination: countrySchema.describe(
    "Where the buyers are: US, GB, CA, AU or any EU country code. EU countries are answered from Germany."
  ),
  productType: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "One kind of product to check, such as `mugs`. Leave out to get ideas."
    ),
  personalized: z
    .boolean()
    .optional()
    .describe(
      "true: they'll add each buyer's name or photo. false: finished designs only. Leave out if unsaid."
    ),
  salesChannel: z
    .enum(SALES_CHANNELS)
    .optional()
    .describe("Leave out if undecided; Etsy fees are used."),
  shopLocation: shopLocationSchema
    .optional()
    .describe("The shop's country. Leave out if unsaid."),
  limit: z.number().int().min(1).max(5).default(3),
}));

const month = once(() => z.number().int().min(1).max(12));
const theme = once(() => z.enum(THEME_KEYS));
const supplier = once(() => z.strictObject({
  supplierId: z.string(),
  name: z.string(),
  link: z.string().nullable(),
}));

const pickSchema = once(() => z.strictObject({
  product: z.string(),
  canonicalProductId: z
    .string()
    .describe("The product we priced, ready for compare_product."),
  url: z.url(),
  selling: z.number().int().describe("Listings with sales we counted."),
  pricedHighEnough: z
    .number()
    .int()
    .describe("How many of those charge enough to pay for print on demand."),
  boughtAtLeast: z
    .number()
    .int()
    .describe("The least those sold on Amazon in the past month."),
  price: z.number().describe("The middle price of those listings."),
  cost: z.number().describe("One, printed and delivered."),
  priced: z.string().describe("The exact item and option that cost is for."),
  keep: z.number().describe("What the seller keeps at that price after fees."),
  keepIsBeforeVat: z.boolean(),
  printMethod: z
    .string()
    .nullable()
    .describe("Set when the idea is named after how it is made."),
  newDesignFee: z
    .string()
    .nullable()
    .describe("Charged once per new design, not in the cost."),
  start: supplier(),
  backup: supplier().nullable(),
  themes: z.array(theme()),
  searches: z.array(
    z.strictObject({ phrase: z.string(), monthly: z.number().int() })
  ),
  busiestMonth: month().nullable(),
  bestsellingOptions: z
    .strictObject({ note: z.string(), source: z.url() })
    .nullable()
    .describe("Sizes and colors that sell most, from published orders."),
}));

export const whatToSellOutputSchema = deferredSchema(() => publicResult({
  answer: z.string(),
  destination: z.string(),
  currency: currencySchema(),
  checkedAt: z.iso.date(),
  salesChannel: z.enum(SALES_CHANNELS),
  picks: z.array(pickSchema()),
  skip: z.array(
    z.strictObject({
      product: z.string(),
      boughtAtLeast: z.number().int(),
      usualPrice: z.number(),
      cost: z.number(),
    })
  ),
  nextSeason: z
    .strictObject({ season: z.enum(GIFT_SEASON_KEYS), peakMonth: month() })
    .nullable()
    .describe("The next gift season, by when its searches peak there."),
  askNext: z
    .strictObject({
      question: z.string(),
      field: z.enum(["personalized", "salesChannel"]),
    })
    .nullable(),
  nextStep: z
    .string()
    .nullable()
    .describe("For the assistant: what to do once they pick an idea."),
  affiliateDisclosure: z.string().nullable(),
}));

export type WhatToSellInput = z.output<typeof whatToSellInputSchema>;
export type WhatToSellOutput = z.output<typeof whatToSellOutputSchema>;

export const whatToSellTool = {
  title: "Find what to sell",
  description:
    "Product ideas (or check one) from last month's sales: price, profit, supplier. Repeat `answer`, ask `askNext`.",
  inputSchema: whatToSellInputSchema,
  outputSchema: whatToSellOutputSchema,
  cacheSeconds: 1800,
} as const;
