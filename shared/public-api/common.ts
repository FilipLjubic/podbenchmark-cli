import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "../market/fx/types";
import { TARGET_DESTINATIONS, type Destination } from "../kernel/enums";
import {
  SUPPLIER_IDS,
  SUPPLIER_NAMES,
  type SupplierId,
} from "../kernel/suppliers";
import { CANONICAL_PATH_SEGMENT_PATTERN } from "../product-search/identity";
import { canonicalPathSegmentSchema } from "../product-search/identity-schema";
import { SUPPLIER_FEEDBACK_VERDICTS } from "../quality-signals/supplier-feedback";
import { pricedMarket, readCountry, readWorldCountry } from "./countries";
import { deferredSchema, once } from "./deferred";
import {
  PUBLIC_ERROR_CODES,
  type PublicError,
  type PublicToolResult,
} from "./errors";
import { PAGE_LIMIT_MAX } from "./page-limits";

export {
  PUBLIC_ERROR_STATUS,
  publicError,
  type PublicError,
  type PublicErrorCode,
  type PublicToolResult,
} from "./errors";

/**
 * The public API is the one contract behind the public MCP tools and the npm
 * CLI: each tool's input is its JSON body at `/api/v1/tools/<name>` and its
 * output is the response. Keep this module free of server imports so the CLI
 * can bundle it.
 */
export const PUBLIC_API_ORIGIN = "https://podbenchmark.com";
export const publicApiToolPath = (name: string) => `/api/v1/tools/${name}`;
/** Sent by the CLI so usage by agent harnesses can be counted. */
export const PUBLIC_API_AGENT_HEADER = "X-Podbenchmark-Agent";
export const PUBLIC_API_CLIENT_HEADER = "X-Podbenchmark-Client";

export const PUBLIC_SUPPLIER_IDS = SUPPLIER_IDS;

export const currencyCodeSchema = z.enum(SUPPORTED_CURRENCIES);

export const publicIdSchema = once(() => z.string().trim().min(1).max(200));
/** Only the markets we collect prices for. */
export const collectedMarketSchema = once(() => z
  .enum(TARGET_DESTINATIONS)
  .describe(
    "The buyer's country, where the order ships. Product cost, shipping and duty depend on it."
  ));

/** Any country we answer for, parsed to the market its prices come from. */
export const countrySchema = z
  .string()
  .transform((value, context): Destination => {
    const country = readCountry(value);
    if (country) return pricedMarket(country);
    context.addIssue({
      code: "custom",
      message: `${value.length > 80 ? "This country" : JSON.stringify(value)} is not covered. Use US, GB, CA, AU or an EU country such as DE, FR or PL.`,
    });
    return z.NEVER;
  })
  .pipe(z.enum(TARGET_DESTINATIONS));
export const destinationSchema = countrySchema.describe(
  "Where the order ships: US, GB, CA, AU or any EU country code. EU countries are priced from Germany."
);
/** Any world country for a shop's base: covered markets map to their pricing market; others keep their ISO code. */
export const shopLocationSchema = z
  .string()
  .transform((value, context): string => {
    const covered = readCountry(value);
    if (covered) return pricedMarket(covered);
    const world = readWorldCountry(value);
    if (world) return world;
    context.addIssue({
      code: "custom",
      message: `${value.length > 80 ? "This country" : JSON.stringify(value)} is not a recognized country. Use a two-letter country code such as US, GB, DE or TR, or an English country name.`,
    });
    return z.NEVER;
  });
/** Two EU countries can share a market; each market is answered once. */
export const uniqueMarkets = (markets: Destination[]) => [...new Set(markets)];
/** Units per country; EU countries priced from the same market add up. */
export const unitsByMarketSchema = once(() => z
  .record(z.string(), z.number().finite().nonnegative())
  .transform((units, context) => {
    const byMarket: Partial<Record<Destination, number>> = {};
    for (const [country, count] of Object.entries(units)) {
      const market = countrySchema.safeParse(country);
      if (market.success)
        byMarket[market.data] = (byMarket[market.data] ?? 0) + count;
      else
        for (const { message } of market.error.issues)
          context.addIssue({ code: "custom", message, path: [country] });
    }
    return byMarket;
  }));
export const optionalCurrencySchema = once(() => currencyCodeSchema.optional().describe(
  "Currency for every price. Defaults to the destination's own currency."
));
export const supplierIdSchema = z.enum(PUBLIC_SUPPLIER_IDS);
const supplierKey = (value: string) =>
  value.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
const suppliersByKey = new Map<string, SupplierId>(
  PUBLIC_SUPPLIER_IDS.flatMap(id => [
    [supplierKey(SUPPLIER_NAMES[id]), id] as const,
    [supplierKey(id), id] as const,
  ])
);
/** Rewrites text before its schema checks it; anything else goes through as sent. */
export const readText = (read: (text: string) => string | null | undefined) => {
  const textSchema = z.string();
  return (value: string) => {
    const text = textSchema.safeParse(value).data;
    return text === undefined ? value : (read(text) ?? text);
  };
};
/** A supplier in a request: its id, or its name however it is written. */
export const supplierInputSchema = z.preprocess(
  readText(text => suppliersByKey.get(supplierKey(text))),
  supplierIdSchema
);
const productIdDescription =
  "A product id from search_products or resolve_supplier_link, such as `cotton-ringer-tee`.";
export const canonicalProductIdSchema = canonicalPathSegmentSchema.describe(productIdDescription);
/** Accept a written brand and model without changing the product ids used in answers. */
export const canonicalProductInputSchema = z.string()
  .overwrite(text => {
    if (/^\s*\/|[\\?#%:]|\.\.|\/\//u.test(text)) return text;
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/['’]/gu, "").replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/g, "");
  })
  .regex(CANONICAL_PATH_SEGMENT_PATTERN)
  .describe(productIdDescription);
export const currencySchema = once(() => currencyCodeSchema.describe(
  "Currency for every price, such as USD, GBP or EUR."
));
export const limitDescription = "How many results to return.";
export const offsetDescription =
  "How many results to skip. Pass nextOffset from the previous page.";

export const pageInputShape = once(() => ({
  limit: z
    .number()
    .int()
    .min(1)
    .max(PAGE_LIMIT_MAX)
    .default(10)
    .describe(limitDescription),
  offset: z
    .number()
    .int()
    .min(0)
    .max(100000)
    .default(0)
    .describe(offsetDescription),
}));
export const pageOutputShape = once(() => ({
  totalCount: z
    .number()
    .int()
    .nonnegative()
    .describe("How many results match in total, across every page."),
  nextOffset: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .describe("Offset to pass for the next page; null on the last page."),
}));

export const publicSellerFeedbackSchema = once(() => z
  .strictObject({
    verdict: z.enum(SUPPLIER_FEEDBACK_VERDICTS),
    label: z.string(),
    mainComplaint: z.string().nullable(),
    channelNotes: z.array(z.string()),
    period: z.string().nullable(),
    methodologyUrl: z.url(),
  })
  .describe(
    "POD Benchmark's verdict from recent public reviews by sellers. State it beside the price; never turn it into a number or a star rating."
  ));

/**
 * The same verdict where a result lists many suppliers: only the parts that
 * tell suppliers apart. get_supplier carries the full record.
 */
export const publicSellerFeedbackSummarySchema = once(() => z
  .strictObject({
    verdict: z.enum(SUPPLIER_FEEDBACK_VERDICTS).exclude(["insufficient"]),
    mainComplaint: z.string().nullable(),
    channelNote: z.string().nullable(),
    period: z.string().nullable(),
  })
  .describe(
    "POD Benchmark's verdict from recent public reviews by sellers. State it beside the price; never turn it into a number or a star rating. Omitted when there are too few recent reviews."
  ));

export const publicErrorSchema = z.strictObject({
  ok: z.literal(false),
  error: z
    .strictObject({
      code: z
        .enum(PUBLIC_ERROR_CODES)
        .describe("The machine-readable reason the call failed."),
      message: z
        .string()
        .describe("What went wrong, in words, and what to do next."),
      retryable: z
        .boolean()
        .describe("Whether calling again could succeed."),
    })
    .describe("The error this call returned instead of a result."),
}) satisfies z.ZodType<PublicError>;

const countryNoteSchema = once(() => z
  .strictObject({
    destination: z.string().optional(),
    shopLocation: z.string().optional(),
    pricedFor: z.literal("DE"),
    note: z.string(),
  })
  .describe("Set for an EU country priced from Germany. Tell the seller."));
export type CountryNote = z.infer<ReturnType<typeof countryNoteSchema>>;

/** `{ ok: true, ...data } | error`, for a tool that takes collected markets only. */
export function collectedMarketResult<Shape extends z.ZodRawShape>(
  shape: Shape
) {
  return z.discriminatedUnion("ok", [
    z.strictObject({
      ok: z.literal(true),
      stale: z.literal(true).optional(),
      ...shape,
    }),
    publicErrorSchema,
  ]);
}

/** `{ ok: true, ...data } | error`, the envelope every other tool returns. */
export function publicResult<Shape extends z.ZodRawShape>(shape: Shape) {
  return collectedMarketResult({
    ...shape,
    countryNote: countryNoteSchema().optional(),
  });
}

/** Any tool's result as a client reads it: success with fields, or an error. */
export const publicToolResultSchema = deferredSchema(() => z.union([
  z.looseObject({ ok: z.literal(true) }),
  publicErrorSchema,
]) satisfies z.ZodType<PublicToolResult>);
