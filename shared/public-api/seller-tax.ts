import { z } from "zod";
import { once } from "./deferred";

export const sellerTaxSchema = once(() => z
  .strictObject({
    text: z.string().describe("Tell the seller this."),
    askAccountant: z.boolean(),
    source: z.url(),
  })
  .describe("The one tax point that matters for this seller."));
export type SellerTax = z.infer<ReturnType<typeof sellerTaxSchema>>;
