import { z } from "zod";

export const sellerTaxSchema = z
  .strictObject({
    text: z.string().describe("Tell the seller this."),
    askAccountant: z.boolean(),
    source: z.url(),
  })
  .describe("The one tax point that matters for this seller.");
export type SellerTax = z.infer<typeof sellerTaxSchema>;
