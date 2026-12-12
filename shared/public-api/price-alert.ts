import { z } from "zod";
import { canonicalPathSegmentSchema } from "../product-search/identity-schema";
import {
  canonicalProductIdSchema,
  destinationSchema,
  publicResult,
  supplierIdSchema,
} from "./common";

const selection = {
  supplierId: supplierIdSchema,
  destination: destinationSchema,
  watch: z
    .union([
      z.literal("all"),
      z.strictObject({
        category: canonicalPathSegmentSchema.describe(
          "A category id from list_categories. Watches that category and its subcategories."
        ),
      }),
      z.strictObject({ canonicalProductId: canonicalProductIdSchema }),
    ])
    .describe(
      'Use "all" for the whole supplier, or choose one category or product. Product watches include all versions and print providers until the seller narrows them on the form.'
    ),
};

export const preparePriceAlert = {
  title: "Prepare a price alert",
  description:
    "Prepare a link to watch product prices and shipping costs for one supplier and destination. The seller reviews the selection and joins the waitlist on the site. Never ask for an email address. No emails are going out yet.",
  inputSchema: z.strictObject(selection),
  outputSchema: publicResult({
    ...selection,
    status: z.literal("waitlist"),
    subscribed: z.literal(false),
    url: z
      .url()
      .describe(
        "Give this link to the seller to review the selection and join the waitlist."
      ),
  }),
  cacheSeconds: 600,
};
