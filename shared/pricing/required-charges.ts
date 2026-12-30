import { effectiveEmbroidery } from "./pricing-context";
import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "../market/fx/types";
import { once } from "../public-api/deferred";
import { readUnknownRecord } from "../schemas/record";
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

const supplierPricingContext = once(() => {
  const nonBlank = z.string().min(1).max(200).refine(value => value.trim().length > 0);
  const evidenceText = z.string().min(1).max(600).refine(value => value.trim().length > 0);
  const conditionsSchema = z.array(evidenceText).max(12);

  const setupFeeSchema = z.strictObject({
    kind: z
      .enum(["standard", "text-only", "image", "adjustment", "back-or-side", "setup"]),
    amount: z.number().finite().nonnegative(),
    currency: z
      .enum(SUPPORTED_CURRENCIES)
      .describe("The supplier's own currency."),
    taxBasis: z
      .enum(["ex-vat", "unknown"]),
    scope: z
      .enum(["per-design", "per-design-and-area", "per-order", "per-unit", "unknown"]),
    source: evidenceText.describe("What the supplier states about this fee."),
    conditions: conditionsSchema.describe("What must hold for this fee to apply."),
  });

  const newDesignSetupSchema = z.discriminatedUnion("status", [
    z.strictObject({
      status: z.literal("listed"),
      fees: z
        .array(setupFeeSchema)
        .min(1)
        .max(8),
      applicability: z
        .enum(["design-dependent", "selected"])
        .describe(
          "design-dependent: the fee depends on the artwork."
        ),
      application: z
        .literal("not-modelled"),
      includedInDeliveredTotal: z
        .literal(false)
        .describe("Setup is never in the total."),
    }).refine(setup => setup.applicability !== "selected" || setup.fees.length === 1,
      "A selected setup charge must identify exactly one applicable fee."),
    z.strictObject({
      status: z
        .literal("included"),
      source: evidenceText,
      conditions: conditionsSchema,
    }),
    z.strictObject({
      status: z
        .literal("unknown"),
      reason: evidenceText,
      source: evidenceText.optional(),
    }),
  ]);

  const physicalSelectionSchema = z.strictObject({
    kind: z
      .enum(["sku-option", "standard-configuration"])
      .describe(
        "sku-option changes the unit price; standard-configuration is a fixed default."
      ),
    axisId: nonBlank,
    valueId: nonBlank,
    axisLabel: nonBlank,
    valueLabel: nonBlank,
  });

  return z
    .strictObject({
      basis: z
        .enum([EXISTING_SUPPLIER_DESIGN_BASIS, INCLUDED_SUPPLIER_DIGITISATION_BASIS])
        .describe(
          "Whether the seller already has the design or digitisation is included."
        ),
      policyId: nonBlank,
      policyVersion: nonBlank,
      source: evidenceText.describe(
        "What the supplier says."
      ),
      recurringConditions: conditionsSchema.describe(
        "What must stay true for this price."
      ),
      newDesignSetup: newDesignSetupSchema.describe(
        "The cost of setting up a new design."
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
});

/** Built on first use. `z.lazy` keeps it a real schema, so other schemas can hold it. */
export const supplierPricingContextSchema = /* @__PURE__ */ z.lazy(
  supplierPricingContext
);

export type SupplierPricingContext = z.infer<ReturnType<typeof supplierPricingContext>>;

type SupplierPricingContextRead =
  | { readonly status: "absent" }
  | { readonly status: "valid"; readonly context: SupplierPricingContext }
  | { readonly status: "invalid" };

const ABSENT_CONTEXT = { status: "absent" } as const;

function matchesParsed<T>(value: unknown, parsed: T): value is T {
  if (value === parsed) return true;
  if (Array.isArray(value) && Array.isArray(parsed)) {
    return value.length === parsed.length &&
      parsed.every((item, index) => matchesParsed(value[index], item));
  }
  const fields = readUnknownRecord(value);
  const parsedFields = readUnknownRecord(parsed);
  if (fields === null || parsedFields === null) return false;
  let matched = 0;
  for (const key in fields) {
    if (!Object.hasOwn(parsedFields, key) || !matchesParsed(fields[key], parsedFields[key])) return false;
    matched += 1;
  }
  return matched === Object.keys(parsedFields).length;
}

let lastValidRead: Extract<SupplierPricingContextRead, { readonly status: "valid" }> | undefined;

/**
 * Validate a stored or transported context; null and undefined mean none.
 * Consecutive equal values share one parsed context, so treat it as read-only.
 */
export function readSupplierPricingContext(
  value: unknown
): SupplierPricingContextRead {
  if (value === null || value === undefined) return ABSENT_CONTEXT;
  if (lastValidRead && matchesParsed(value, lastValidRead.context)) return lastValidRead;
  const parsed = supplierPricingContext().safeParse(value);
  if (!parsed.success) return { status: "invalid" };
  lastValidRead = { status: "valid", context: parsed.data };
  return lastValidRead;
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
  return supplierPricingContext().parse(input);
}

const chargeCompleteness = once(() =>
  z.object({
    requiredCharges: z
      .object({
        complete: z.boolean(),
        pricingContext: z.unknown().optional(),
      })
      .optional(),
  })
);

const servableCharges = once(() => z.looseObject({ pricingContext: z.unknown().optional() }));

export function servableRequiredChargesJson(json: string): string {
  const parsed = servableCharges().safeParse(JSON.parse(json));
  if (!parsed.success || readSupplierPricingContext(parsed.data.pricingContext).status !== "invalid") return json;
  return JSON.stringify({ ...parsed.data, complete: false });
}

/** Read the context at its persisted owner without borrowing another offer's. */
export function readRequiredSupplierPricingContext(data: unknown): SupplierPricingContextRead {
  if (data === null || data === undefined) return { status: "absent" };
  const parsed = chargeCompleteness().safeParse(data);
  return parsed.success
    ? readSupplierPricingContext(parsed.data.requiredCharges?.pricingContext)
    : { status: "invalid" };
}

type CompleteChargesContextRead = Exclude<
  SupplierPricingContextRead,
  { readonly status: "invalid" }
>;

function readCompleteChargesContext(
  data: unknown,
  printTechnology: string | null | undefined,
  printMethod: string | null | undefined
): CompleteChargesContextRead | null {
  const absent = effectiveEmbroidery(printTechnology, printMethod)
    ? null
    : ABSENT_CONTEXT;
  if (data === null || data === undefined) return absent;
  const parsed = chargeCompleteness().safeParse(data);
  if (!parsed.success) return null;
  const charges = parsed.data.requiredCharges;
  if (charges === undefined) return absent;
  if (charges.complete === false) return null;
  const read = readSupplierPricingContext(charges.pricingContext);
  if (read.status === "invalid") return null;
  return read.status === "absent" ? absent : read;
}

export function readRequiredSupplierChargesComplete(
  data: unknown,
  printTechnology: string | null | undefined,
  printMethod: string | null | undefined
): boolean {
  return readCompleteChargesContext(data, printTechnology, printMethod) !== null;
}

/** Numeric aggregates cannot repeat a supplier-specific recurring condition. */
export function readUnconditionalSupplierChargesComplete(
  data: unknown,
  printTechnology?: string | null,
  printMethod?: string | null
): boolean {
  const read = readCompleteChargesContext(data, printTechnology, printMethod);
  return read !== null &&
    (read.status === "absent" || !isConditionalSupplierPricingContext(read.context));
}
