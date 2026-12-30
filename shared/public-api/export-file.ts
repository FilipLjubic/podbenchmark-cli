import { z } from "zod";
import { once } from "./deferred";

/** The file to export for one supplier option, in the numbers the supplier states. */
export const exportFileSchema = once(() => z.strictObject({
  widthPx: z.int().positive(),
  heightPx: z.int().positive(),
  dpi: z
    .number()
    .positive()
    .nullable()
    .describe("The DPI these pixels are for; null when not stated."),
  minDpi: z
    .number()
    .positive()
    .nullable()
    .describe("The supplier's minimum; null when not confirmed."),
  printSize: z
    .string()
    .nullable()
    .describe("The physical size of this file, bleed or wrap included."),
  note: z.string().nullable(),
}));
