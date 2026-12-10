import { effectiveEmbroidery } from "./pricing-context";
import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "../market/fx/types";
import {
  EXISTING_SUPPLIER_DESIGN_BASIS,
  INCLUDED_SUPPLIER_DIGITISATION_BASIS,
  isConditionalSupplierPricingContext,
  isEmbroideryPricingMethod,
  isUnqualifiedPricingContextEligible,
} from "./pricing-context";

export {
  EXISTING_SUPPLIER_DESIGN_BASIS,
  INCLUDED_SUPPLIER_DIGITISATION_BASIS,
  isConditionalSupplierPricingContext,
  isEmbroideryPricingMethod,
};

const nonBlank = z.string().min(1).max(200).refine(value => value.trim().length > 0);
const evidenceText = z.string().min(1).max(600).refine(value => value.trim().length > 0);
const conditionsSchema = z.array(evidenceText).max(12);

const setupFeeSchema = z.strictObject({
  kind: z
    .enum(["standard", "text-only", "image", "adjustment", "back-or-side", "setup"])
    .describe(
      "What the fee is for: standard, text-only, image, adjustment, back-or-side or setup."
    ),
  amount: z.number().finite().nonnegative().describe("The fee amount in its own currency."),
  currency: z
    .enum(SUPPORTED_CURRENCIES)
    .describe("Original supplier currency; never converted along with the unit price."),
  taxBasis: z
    .enum(["ex-vat", "unknown"])
    .describe("Whether the fee is quoted before VAT (ex-vat) or unclear."),
  scope: z
    .enum(["per-design", "per-design-and-area", "per-order", "per-unit", "unknown"])
    .describe(
      "What the fee applies to: per design, per design and area, per order, per unit or unknown."
    ),
  source: evidenceText.describe("What the supplier states about this fee."),
  conditions: conditionsSchema.describe("What must hold for this fee to apply."),
});

const newDesignSetupSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("listed").describe("The supplier lists a setup charge."),
    fees: z
      .array(setupFeeSchema)
      .min(1)
      .max(8)
      .describe("The setup fees the supplier lists."),
    applicability: z
      .enum(["design-dependent", "selected"])
      .describe(
        "design-dependent when the fee depends on the artwork, selected when one fee applies to this order."
      ),
    application: z
      .literal("not-modelled")
      .describe(
        "Always not-modelled: the charge is disclosed but never added to a total."
      ),
    includedInDeliveredTotal: z
      .literal(false)
      .describe("Always false: setup charges stay outside the delivered total."),
  }).refine(setup => setup.applicability !== "selected" || setup.fees.length === 1,
    "A selected setup charge must identify exactly one applicable fee."),
  z.strictObject({
    status: z
      .literal("included")
      .describe("Digitisation is included, so there is no setup charge."),
    source: evidenceText.describe("What the supplier states about the inclusion."),
    conditions: conditionsSchema.describe("What must hold for the inclusion."),
  }),
  z.strictObject({
    status: z
      .literal("unknown")
      .describe("Whether a setup charge applies could not be established."),
    reason: evidenceText.describe("Why the setup charge is unknown."),
    source: evidenceText.optional().describe("What the supplier states, when it says anything."),
  }),
]);

const physicalSelectionSchema = z.strictObject({
  kind: z
    .enum(["sku-option", "standard-configuration"])
    .describe(
      "sku-option changes the unit price; standard-configuration is a fixed default."
    ),
  axisId: nonBlank.describe("The option field's id, such as size."),
  valueId: nonBlank.describe("The chosen value's id."),
  axisLabel: nonBlank.describe("The option field as shown, such as Size."),
  valueLabel: nonBlank.describe("The chosen value as shown, such as Adult M."),
});

export const supplierPricingContextSchema = z
  .strictObject({
    basis: z
      .enum([EXISTING_SUPPLIER_DESIGN_BASIS, INCLUDED_SUPPLIER_DIGITISATION_BASIS])
      .describe(
        "What the price assumes: an existing design the seller already has, or included digitisation."
      ),
    policyId: nonBlank.describe("Which pricing policy this context follows."),
    policyVersion: nonBlank.describe("The version of that pricing policy."),
    source: evidenceText.describe(
      "What the supplier states about this price, in its own words."
    ),
    recurringConditions: conditionsSchema.describe(
      "What must remain true for this recurring unit price."
    ),
    newDesignSetup: newDesignSetupSchema.describe(
      "How a new design's setup is charged, or that it is included."
    ),
    physicalSelections: z
      .array(physicalSelectionSchema)
      .max(8)
      .describe("The supplier options this price was quoted for."),
  })
  .refine(
    context =>
      new Set(context.physicalSelections.map(selection => selection.axisId))
        .size === context.physicalSelections.length,
    "Each physical selection axis may appear once."
  )
  .refine(context => context.basis !== EXISTING_SUPPLIER_DESIGN_BASIS || context.recurringConditions.length > 0,
    "An existing-design price must state its reuse conditions.")
  .refine(context => context.basis !== INCLUDED_SUPPLIER_DIGITISATION_BASIS || context.newDesignSetup.status === "included",
    "An included basis needs confirmed digitisation inclusion.");

export type SupplierPricingContext = z.infer<typeof supplierPricingContextSchema>;

type SupplierPricingContextRead =
  | { readonly status: "absent" }
  | { readonly status: "valid"; readonly context: SupplierPricingContext }
  | { readonly status: "invalid" };

/** Validate a stored or transported context; null and undefined mean none. */
export function readSupplierPricingContext(
  value: unknown
): SupplierPricingContextRead {
  if (value === null || value === undefined) return { status: "absent" };
  const parsed = supplierPricingContextSchema.safeParse(value);
  return parsed.success
    ? { status: "valid", context: parsed.data }
    : { status: "invalid" };
}

/** A method total needs its own valid, unconditional context for embroidery. */
export function readUnqualifiedPricingContextEligible(
  value: unknown,
  printTechnology?: string | null,
  printMethod?: string | null
): boolean {
  const context = readSupplierPricingContext(value);
  if (context.status === "invalid") return false;
  return isUnqualifiedPricingContextEligible(
    context.status === "valid" ? context.context : null,
    printTechnology, printMethod
  );
}

/**
 * Build the context a variant stores at `data.requiredCharges.pricingContext`.
 * Throws on a value the readers would reject, so a writer cannot persist one.
 */
export function buildSupplierPricingContext(
  input: SupplierPricingContext
): SupplierPricingContext {
  return supplierPricingContextSchema.parse(input);
}

const chargeCompletenessSchema = z.object({
  requiredCharges: z
    .object({
      complete: z.boolean(),
      pricingContext: z.unknown().optional(),
    })
    .optional(),
});

const servableChargesSchema = z.looseObject({ pricingContext: z.unknown().optional() });

export function servableRequiredChargesJson(json: string): string {
  const parsed = servableChargesSchema.safeParse(JSON.parse(json));
  if (!parsed.success || readSupplierPricingContext(parsed.data.pricingContext).status !== "invalid") return json;
  return JSON.stringify({ ...parsed.data, complete: false });
}

/** Read the context at its persisted owner without borrowing another offer's. */
export function readRequiredSupplierPricingContext(data: unknown): SupplierPricingContextRead {
  if (data === null || data === undefined) return { status: "absent" };
  const parsed = chargeCompletenessSchema.safeParse(data);
  return parsed.success
    ? readSupplierPricingContext(parsed.data.requiredCharges?.pricingContext)
    : { status: "invalid" };
}

export function readRequiredSupplierChargesComplete(
  data: unknown,
  printTechnology: string | null | undefined,
  printMethod: string | null | undefined
): boolean {
  const needsContext = effectiveEmbroidery(printTechnology, printMethod);
  if (data === null || data === undefined) return !needsContext;
  const parsed = chargeCompletenessSchema.safeParse(data);
  if (!parsed.success) return false;
  const charges = parsed.data.requiredCharges;
  if (charges === undefined) return !needsContext;
  if (charges.complete === false) return false;
  const read = readSupplierPricingContext(charges.pricingContext);
  if (read.status === "invalid") return false;
  return !needsContext || read.status === "valid";
}

/** Numeric aggregates cannot repeat a supplier-specific recurring condition. */
export function readUnconditionalSupplierChargesComplete(
  data: unknown,
  printTechnology?: string | null,
  printMethod?: string | null
): boolean {
  if (!readRequiredSupplierChargesComplete(data, printTechnology, printMethod)) return false;
  const context = readRequiredSupplierPricingContext(data);
  return context.status === "absent" ||
    (context.status === "valid" && !isConditionalSupplierPricingContext(context.context));
}
