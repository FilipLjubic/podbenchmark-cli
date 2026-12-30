import { z } from "zod";
import { canonicalPathSegmentSchema } from "../product-search/identity-schema";
import {
  canonicalProductIdSchema,
  canonicalProductInputSchema,
  destinationSchema,
  publicResult,
  supplierIdSchema,
  supplierInputSchema,
} from "./common";
import { deferredSchema } from "./deferred";

const selection = (productId: z.ZodString) => ({
  supplierId: supplierInputSchema,
  destination: destinationSchema,
  watch: z
    .union([
      z.literal("all"),
      z.strictObject({
        category: canonicalPathSegmentSchema.describe(
          "A category id from list_categories. Watches that category and its subcategories."
        ),
      }),
      z.strictObject({ canonicalProductId: productId }),
    ])
    .describe(
      '"all", one category, or one product (all variants/providers until edited).'
    ),
});

export const preparePriceAlert = {
  title: "Prepare a price alert",
  description:
    "Prepare a link to watch product prices and shipping costs for one supplier and destination. The seller reviews the selection and signs up on the site. Never ask for an email address.",
  inputSchema: deferredSchema(() => z.strictObject(selection(canonicalProductInputSchema))),
  outputSchema: deferredSchema(() => publicResult({
    ...selection(canonicalProductIdSchema),
    supplierId: supplierIdSchema,
    status: z.literal("ready_to_review"),
    subscribed: z.literal(false),
    url: z
      .url()
      .describe(
        "Give this link to the seller to review the selection and sign up."
      ),
  })),
  cacheSeconds: 600,
};
