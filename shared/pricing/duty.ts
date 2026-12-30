import { z } from "zod";
import { isMinorUnitAmount } from "./duty-rules";
import { SUPPORTED_CURRENCIES } from "../market/fx/types";
import { once } from "../public-api/deferred";

export * from "./duty-rules";

const supplierDutyEstimateProjection = once(() => {
	const DutyCurrencySchema = z.enum(SUPPORTED_CURRENCIES);
	const DutyAmountSchema = z.number().finite().nonnegative().refine(
		isMinorUnitAmount,
		"Duty amounts must be safe minor-unit values",
	);
	const DutyRangeFields = {
		min: DutyAmountSchema.describe(
			"Lowest amount in this duty range, in this currency.",
		),
		max: DutyAmountSchema.describe(
			"Highest amount in this duty range, in this currency.",
		),
		currency: DutyCurrencySchema.describe("The currency of these duty amounts."),
	};
	const DutyRangeSchema = z.strictObject(DutyRangeFields).refine(range => range.min <= range.max);

	const supplierDutyEstimateSchema = z.strictObject({
		...DutyRangeFields,
		basis: z
			.literal("line_net_x_compatible_product_rate")
			.describe(
				"How the estimate was derived: the line's net price times the supplier's per-product duty rate.",
			),
	}).refine(range => range.min < range.max);

	return z.strictObject({
		native: supplierDutyEstimateSchema.describe(
			"The duty estimate in the supplier's own currency.",
		),
		converted: DutyRangeSchema.nullable().describe(
			"The same estimate in the response currency; null when it could not be converted.",
		),
	});
});

export const supplierDutyEstimateProjectionSchema = /* @__PURE__ */ z.lazy(
	supplierDutyEstimateProjection,
);
