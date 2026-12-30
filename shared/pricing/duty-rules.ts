import { convertAmount } from "../market/fx/convert";
import { SUPPORTED_CURRENCIES } from "../market/fx/types";
import { readUnknownRecord } from "../schemas/record";
import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import type { Currency, FxContext } from "../market/fx/types";

/**
 * Seller-billed duty: a charge the supplier bills the seller on top of
 * `productPrice` and `shippingPrice`. It is stored apart in
 * `ProductVariant.dutyPrice` (offer currency): `0` when the rules know none
 * applies, `null` when a charge may apply but cannot be established.
 */
export type DutyOutcome = "charged" | "not_applicable" | "estimated" | "unknown";

/** Inclusive native amount bounds, derived from compatible rounded quotes. */
export type SupplierDutyEstimate = {
	min: number;
	max: number;
	currency: Currency;
	basis: "line_net_x_compatible_product_rate";
};

/** Native evidence survives even when independent duty FX is unavailable. */
export type SupplierDutyEstimateProjection = {
	native: SupplierDutyEstimate;
	converted: { min: number; max: number; currency: Currency } | null;
};

/** The two amounts of an estimate, whatever rule they come from. */
export type SupplierDutyEstimateAmounts = {
	native: { min: number; max: number; currency: Currency };
	converted: { min: number; max: number; currency: Currency } | null;
};

const DUTY_CURRENCIES: ReadonlySet<string> = new Set(SUPPORTED_CURRENCIES);

function isDutyCurrency(value: unknown): value is Currency {
	return (
		typeof value === "string" &&
		DUTY_CURRENCIES.has(value)
	);
}

/** A non-negative amount that is a whole number of minor units. */
export function isMinorUnitAmount(value: unknown): value is number {
	return typeof value === "number"
		&& Number.isFinite(value)
		&& value >= 0
		&& Number.isSafeInteger(Math.round(value * 100))
		&& Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
	const own = Object.keys(record);
	return own.length === keys.length && keys.every(key => own.includes(key));
}

function readDutyRange(value: unknown): { min: number; max: number; currency: Currency } | null {
	const record = readUnknownRecord(value);
	if (!record || !hasExactKeys(record, ["min", "max", "currency"])) return null;
	return readDutyBounds(record);
}

function readDutyBounds({ min, max, currency }: Record<string, unknown>): { min: number; max: number; currency: Currency } | null {
	if (!isMinorUnitAmount(min) || !isMinorUnitAmount(max) || !isDutyCurrency(currency) || min > max) return null;
	return { min, max, currency };
}

export function readSupplierDutyEstimate(value: unknown): SupplierDutyEstimate | null {
	const record = readUnknownRecord(value);
	if (!record || !hasExactKeys(record, ["min", "max", "currency", "basis"])) return null;
	if (record.basis !== "line_net_x_compatible_product_rate") return null;
	const range = readDutyBounds(record);
	return range && range.min < range.max ? { ...range, basis: "line_net_x_compatible_product_rate" } : null;
}

/** An exact scalar always takes precedence over an incompatible stored estimate. */
export function readStoredSupplierDutyEstimate(data: unknown, dutyPrice: number | null): SupplierDutyEstimate | null {
	if (dutyPrice !== null) return null;
	const duty = readUnknownRecord(readUnknownRecord(data)?.duty);
	return duty?.outcome === "estimated" ? readSupplierDutyEstimate(duty.estimate) : null;
}

export function readSupplierDutyEstimateProjection(value: unknown): SupplierDutyEstimateProjection | null {
	const record = readUnknownRecord(value);
	if (!record || !hasExactKeys(record, ["native", "converted"])) return null;
	const native = readSupplierDutyEstimate(record.native);
	if (!native) return null;
	if (record.converted === null) return { native, converted: null };
	const converted = readDutyRange(record.converted);
	return converted ? { native, converted } : null;
}

/** Convert each endpoint using duty FX, never a supplier's goods-price policy. */
export function projectSupplierDutyEstimate(
	estimate: SupplierDutyEstimate | null | undefined,
	targetCurrency: Currency,
	fxContext: FxContext | null,
): SupplierDutyEstimateProjection | null {
	const native = readSupplierDutyEstimate(estimate);
	if (!native) return null;
	if (native.currency === targetCurrency) return { native, converted: { min: native.min, max: native.max, currency: targetCurrency } };
	const result: SupplierDutyEstimateProjection = { native, converted: null };
	if (!fxContext || !isDutyCurrency(targetCurrency)) return result;
	const fromRate = native.currency === "EUR" ? 1 : fxContext.rates[native.currency];
	const toRate = targetCurrency === "EUR" ? 1 : fxContext.rates[targetCurrency];
	if (!Number.isFinite(fromRate) || !Number.isFinite(toRate) || fromRate <= 0 || toRate <= 0) return result;
	const min = convertAmount(native.min, native.currency, targetCurrency, fxContext).amount;
	const max = convertAmount(native.max, native.currency, targetCurrency, fxContext).amount;
	result.converted = readDutyBounds({ min, max, currency: targetCurrency });
	return result;
}

const dutyFormats = new Map<Currency, Intl.NumberFormat>();

export function formatDutyAmount(amount: number, currency: Currency): string {
	let format = dutyFormats.get(currency);
	if (!format) {
		format = new Intl.NumberFormat(currency === "USD" ? "en-US" : "en-GB", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
		dutyFormats.set(currency, format);
	}
	return format.format(amount);
}

/** Show one estimate matching the amount used for profit; keep bounds in evidence. */
export function formatSupplierDutyEstimate(estimate: SupplierDutyEstimateAmounts): string {
	const range = estimate.converted ?? estimate.native;
	const formatted = formatDutyAmount(range.max, range.currency);
	return `${formatted}${estimate.converted ? "" : " (not converted)"}`;
}

export function describeSupplierDuty(input: {
	duty: number | null;
	currency: Currency;
	dutyEstimate?: SupplierDutyEstimateProjection | null;
}): string {
	if (input.duty !== null) return `Duty ${formatDutyAmount(input.duty, input.currency)} (separate)`;
	const estimate = input.dutyEstimate ?? null;
	return estimate ? `Estimated duty ${formatSupplierDutyEstimate(estimate)} (separate)` : "Duty unverified (separate)";
}

/** Rule inputs and results, stored verbatim in the offer evidence as `duty`. */
type SellerDutyEvidenceBase = {
	ruleId: string;
	ruleVersion: string;
	reason: string;
	originCountry: string | null;
	destination: string;
	/**
	 * The reviewed source a documented outcome rests on: an evidence id from
	 * `shared/pricing/tax-treatment.ts`, e.g. `fourthwall-tax`.
	 */
	evidenceId?: string;
	/** The supplier's own charge, in the currency its rule is written in. */
	source?: { amount: number; currency: Currency; basis: string };
	/** Customs fees the supplier bills with the duty, each in its own currency. */
	fees?: readonly { amount: number; currency: Currency; basis: string }[];
	/** Comparison scope; this is not the seller's actual customs declaration. */
	assumptions?: readonly string[];
	/** Supplier-price feasibility guard, not a declared retail value. */
	threshold?: {
		limit: number;
		currency: Currency;
		goodsValue: number;
		goodsValueEur: number | null;
		basis: "supplier-price-guard";
	};
	/** How the source amount became the offer currency. */
	conversion?: {
		from: Currency;
		to: Currency;
		rate: number;
		rateDate: string;
		fxPolicyVersion: string;
		fxProvider: string;
		fxSnapshotId: string | null;
	};
	/** How each fee in another currency became the offer currency. */
	feeConversions?: readonly NonNullable<SellerDutyEvidenceBase["conversion"]>[];
};

export type SellerDutyEvidence = SellerDutyEvidenceBase & (
	| { outcome: Exclude<DutyOutcome, "estimated">; estimate?: never }
	| { outcome: "estimated"; estimate: SupplierDutyEstimate; source?: never }
);

export type DutyAssessment = {
	/** Offer-currency amount: `0` when known none, `null` when unknown. */
	dutyPrice: number | null;
	evidence: SellerDutyEvidence;
};

export type DutyFxEnvironment = {
	context: FxContext;
	snapshotId?: string | null;
};

export const EU_MEMBER_COUNTRIES: ReadonlySet<string> = new Set([
	"AT",
	"BE",
	"BG",
	"HR",
	"CY",
	"CZ",
	"DK",
	"EE",
	"FI",
	"FR",
	"DE",
	"GR",
	"HU",
	"IE",
	"IT",
	"LV",
	"LT",
	"LU",
	"MT",
	"NL",
	"PL",
	"PT",
	"RO",
	"SK",
	"SI",
	"ES",
	"SE",
]);

/** Normalizes a fulfillment country to ISO 3166-1 alpha-2, or null if unusable. */
export function normalizeOriginCountry(
	value: string | null | undefined,
): string | null {
	const code = value?.trim().toUpperCase();
	if (!code || !/^[A-Z]{2}$/.test(code)) return null;
	return code === "UK" ? "GB" : code;
}

const roundCents = (value: number): number => Math.round(value * 100) / 100;

function convertDuty(
	amount: number,
	from: Currency,
	to: Currency,
	fx: DutyFxEnvironment | null,
): {
	amount: number;
	conversion: NonNullable<SellerDutyEvidence["conversion"]> | null;
} | null {
	if (from === to) return { amount, conversion: null };
	if (!fx) return null;
	try {
		const result = convertAmount(amount, from, to, fx.context);
		return {
			amount: result.amount,
			conversion: {
				from,
				to,
				rate: result.effectiveRate,
				rateDate: fx.context.rateDate,
				fxPolicyVersion: fx.context.policyVersion,
				fxProvider: fx.context.providerName,
				fxSnapshotId: fx.snapshotId ?? null,
			},
		};
	} catch {
		return null;
	}
}

/**
 * Destinations that levy no customs duty on a low-value consignment of
 * ordinary goods, as their customs authorities publish it (read 2026-12-09):
 * - GB: no Customs Duty on non-excise goods worth £135 or less
 *   (https://www.gov.uk/goods-sent-from-abroad/tax-and-duty). Northern
 *   Ireland's "at risk" rule is out of scope.
 * - AU: goods of AUD 1,000 or less generally pay no duties, taxes or charges
 *   at the border; GST is charged at the point of sale
 *   (https://www.abf.gov.au/buying-online/buying-online).
 *
 * A duty the destination does not levy is one no supplier can bill, so the
 * seller-billed duty is none whoever ships it. Like the Printify EU rule, this
 * is the comparison scenario of one item; the supplier price is only a guard
 * that rules out goods already worth more than the limit.
 */
export const LOW_VALUE_DUTY_RELIEF = {
	GB: {
		limit: 135,
		currency: "GBP",
		evidenceId: "gov-uk-low-value-goods",
		assumptions: ["one_item", "great_britain_address", "declared_value_at_most_gbp_135"],
	},
	AU: {
		limit: 1000,
		currency: "AUD",
		evidenceId: "abf-low-value-imports",
		assumptions: ["one_item", "declared_value_at_most_aud_1000"],
	},
} as const satisfies Record<string, { limit: number; currency: Currency; evidenceId: string; assumptions: readonly string[] }>;

export type LowValueDutyRelief = (typeof LOW_VALUE_DUTY_RELIEF)[keyof typeof LOW_VALUE_DUTY_RELIEF];

const lowValueDutyReliefFor = createClosedStringLookup<LowValueDutyRelief>(LOW_VALUE_DUTY_RELIEF);

/** An offer's own goods price, the guard the low-value relief checks. */
export type DutyGoodsValue = {
	amount: number;
	currency: Currency;
	fx: DutyFxEnvironment | null;
};

/** The destination's published relief for this one item, or null when none applies or the price cannot be compared. */
export function findLowValueDutyRelief(
	destination: string,
	goods: DutyGoodsValue | null | undefined,
): LowValueDutyRelief | null {
	return compareWithLowValueLimit(destination, goods) === "within" ? (lowValueDutyReliefFor(destination) ?? null) : null;
}

/** Whether this one item is within the destination's low-value limit; null when it has none or the price cannot be compared. */
export function compareWithLowValueLimit(
	destination: string,
	goods: DutyGoodsValue | null | undefined,
): "within" | "over" | null {
	const relief = lowValueDutyReliefFor(destination);
	if (!goods || !relief) return null;
	const converted = convertDuty(goods.amount, goods.currency, relief.currency, goods.fx);
	if (!converted) return null;
	return converted.amount <= relief.limit ? "within" : "over";
}

/**
 * Printify bills EU deliveries from outside the EU a temporary customs duty:
 * EUR 3 per commodity code per parcel, on parcels under EUR 150, since
 * 2026-07-01 (https://printify.com/blog/eu-customs-duty/, modified 2026-10-05).
 * A comparison prices one item, so one parcel and one commodity code.
 *
 * A second fee of EUR 2 per commodity code applies since 2026-11-01. Printify
 * pays it itself through the end of 2026 and says it will add it to shipping
 * prices in early 2027 without naming the day (same page, read 2026-12-23), so
 * it reaches our totals through the shipping price.
 */
export const PRINTIFY_EU_IMPORT_DUTY = {
	ruleId: "printify-eu-import-duty",
	ruleVersion: "2026-07-01",
	currency: "EUR",
	perCommodityCode: 3,
	perParcel: 0,
	parcelValueLimit: 150,
} as const;

/**
 * PrintKK collects the EU's transitional customs duty in advance at checkout
 * on items shipped to the EU from outside it: EUR 3 per customs-classified
 * item under EUR 150 intrinsic value, declared through PrintKK's own IOSS, from
 * 2026-07-01 to 2028-06-30. Full tariff rates apply after that
 * (https://www.printkk.com/help/billing-taxes/1821347686071095071, read
 * 2026-12-10). A comparison prices one item.
 */
export const PRINTKK_EU_IMPORT_DUTY = {
	ruleId: "printkk-eu-import-duty",
	ruleVersion: "2026-07-01",
	currency: "EUR",
	perItem: 3,
	itemValueLimit: 150,
	lastDay: "2028-06-30",
} as const;

/**
 * Subliminator bills orders to the EU two separate customs lines, in USD
 * (https://help.subliminator.com/en/articles/15634416, updated 2026-10-29,
 * read 2026-12-10): the EU import duty, EUR 3 per product type on orders with
 * a customs value up to EUR 150, converted at the billing day's rate, from
 * 2026-07-01 until 2028; and the EU customs handling fee, a flat USD 2.50 per
 * order placed from 2026-11-01. It says the customer pays nothing at delivery.
 * A comparison prices one item, so one product type and one order.
 *
 * Over EUR 150 Subliminator drops the EUR 3 but does not say who pays the
 * ordinary duty, so that stays unknown. The flat-rate end date is the EU
 * regulation's, as PrintKK states it.
 */
export const SUBLIMINATOR_EU_IMPORT_DUTY = {
	ruleId: "subliminator-eu-import-duty",
	ruleVersion: "2026-11-01",
	currency: "EUR",
	perProductType: 3,
	orderValueLimit: 150,
	lastDay: "2028-06-30",
	handlingFee: { amount: 2.5, currency: "USD", firstDay: "2026-11-01" },
} as const;

/**
 * Yoycol bills orders to the EU from its China factory EUR 5 per distinct
 * customs code in one fulfillment order: EUR 3 import duty (since 2026-07-01)
 * plus a EUR 2 clearance fee (since 2026-11-01), on orders under EUR 150. Its
 * own example prices one T-shirt at EUR 5 and a tee with a mug at EUR 10
 * (https://www.yoycol.com/helpcenter/10/288, read 2026-12-23). VAT is billed
 * apart. A comparison prices one item, so one customs code.
 *
 * The flat-rate end date is the EU regulation's, as PrintKK states it.
 */
export const YOYCOL_EU_IMPORT_DUTY = {
	ruleId: "yoycol-eu-import-duty",
	ruleVersion: "2026-11-01",
	currency: "EUR",
	dutyPerCustomsCode: 3,
	clearancePerCustomsCode: 2,
	orderValueLimit: 150,
	firstDay: "2026-11-01",
	lastDay: "2028-06-30",
} as const;

type DutyCharge = { amount: number; currency: Currency };

type FlatEuImportDuty = {
	ruleId: string;
	ruleVersion: string;
	amount: number;
	valueLimit: number;
	firstDay: string | null;
	lastDay: string | null;
	basis: string;
	assumptions: readonly string[];
	fee: (DutyCharge & { basis: string }) | null;
};

const FLAT_EU_IMPORT_DUTIES = {
	printify: {
		ruleId: PRINTIFY_EU_IMPORT_DUTY.ruleId,
		ruleVersion: PRINTIFY_EU_IMPORT_DUTY.ruleVersion,
		amount: PRINTIFY_EU_IMPORT_DUTY.perCommodityCode + PRINTIFY_EU_IMPORT_DUTY.perParcel,
		valueLimit: PRINTIFY_EU_IMPORT_DUTY.parcelValueLimit,
		firstDay: null,
		lastDay: null,
		basis: "per_commodity_code_per_parcel",
		assumptions: ["one_item", "one_parcel", "one_commodity_code", "declared_value_below_eur_150"],
		fee: null,
	},
	printkk: {
		ruleId: PRINTKK_EU_IMPORT_DUTY.ruleId,
		ruleVersion: PRINTKK_EU_IMPORT_DUTY.ruleVersion,
		amount: PRINTKK_EU_IMPORT_DUTY.perItem,
		valueLimit: PRINTKK_EU_IMPORT_DUTY.itemValueLimit,
		firstDay: null,
		lastDay: PRINTKK_EU_IMPORT_DUTY.lastDay,
		basis: "per_customs_item",
		assumptions: ["one_item", "declared_value_below_eur_150", "supplier_ioss"],
		fee: null,
	},
	subliminator: {
		ruleId: SUBLIMINATOR_EU_IMPORT_DUTY.ruleId,
		ruleVersion: SUBLIMINATOR_EU_IMPORT_DUTY.ruleVersion,
		amount: SUBLIMINATOR_EU_IMPORT_DUTY.perProductType,
		valueLimit: SUBLIMINATOR_EU_IMPORT_DUTY.orderValueLimit,
		firstDay: SUBLIMINATOR_EU_IMPORT_DUTY.handlingFee.firstDay,
		lastDay: SUBLIMINATOR_EU_IMPORT_DUTY.lastDay,
		basis: "per_product_type_per_order",
		assumptions: ["one_item", "one_product_type", "one_order", "customs_value_below_eur_150"],
		fee: {
			amount: SUBLIMINATOR_EU_IMPORT_DUTY.handlingFee.amount,
			currency: SUBLIMINATOR_EU_IMPORT_DUTY.handlingFee.currency,
			basis: "eu_customs_handling_fee_per_order",
		},
	},
	yoycol: {
		ruleId: YOYCOL_EU_IMPORT_DUTY.ruleId,
		ruleVersion: YOYCOL_EU_IMPORT_DUTY.ruleVersion,
		amount: YOYCOL_EU_IMPORT_DUTY.dutyPerCustomsCode + YOYCOL_EU_IMPORT_DUTY.clearancePerCustomsCode,
		valueLimit: YOYCOL_EU_IMPORT_DUTY.orderValueLimit,
		firstDay: YOYCOL_EU_IMPORT_DUTY.firstDay,
		lastDay: YOYCOL_EU_IMPORT_DUTY.lastDay,
		basis: "duty_and_clearance_per_customs_code",
		assumptions: ["one_item", "one_customs_code", "one_order", "declared_value_below_eur_150"],
		fee: null,
	},
} as const satisfies Record<string, FlatEuImportDuty>;

const flatEuImportDutyFor = createClosedStringLookup<FlatEuImportDuty>(FLAT_EU_IMPORT_DUTIES);

function fixedSupplierDutyCharges(input: {
	supplierId: string;
	destination: string;
	dutyPrice: number | null;
}): readonly DutyCharge[] | null {
	if (input.dutyPrice === null || input.dutyPrice <= 0) return null;
	const rule = flatEuImportDutyFor(input.supplierId);
	if (!rule || !EU_MEMBER_COUNTRIES.has(input.destination)) return null;
	const duty: DutyCharge = { amount: rule.amount, currency: "EUR" };
	return rule.fee ? [duty, { amount: rule.fee.amount, currency: rule.fee.currency }] : [duty];
}

/**
 * True when two stored duties are the same charge, even if our conversion of a
 * fixed foreign-currency charge moved with the exchange rate.
 */
export function isSameSupplierDuty(input: {
	supplierId: string;
	destination: string;
	before: number | null;
	after: number | null;
}): boolean {
	if (input.before === input.after) return true;
	const before = fixedSupplierDutyCharges({ ...input, dutyPrice: input.before });
	const after = fixedSupplierDutyCharges({ ...input, dutyPrice: input.after });
	return before !== null && after !== null && JSON.stringify(before) === JSON.stringify(after);
}

/** Catalog conversion policies price goods, not an independently billed levy. */
export function convertSupplierDutyPrice(input: {
	supplierId: string;
	destination: string;
	dutyPrice: number | null;
	sourceCurrency: Currency;
	targetCurrency: Currency;
	fxContext: FxContext | null;
}): number | null {
	if (input.dutyPrice === null || input.dutyPrice === 0) return input.dutyPrice;
	const fx = input.fxContext ? { context: input.fxContext } : null;
	const fixed = fixedSupplierDutyCharges(input);
	if (fixed) {
		const converted = fixed.map(charge => convertDuty(charge.amount, charge.currency, input.targetCurrency, fx));
		if (converted.every(charge => charge !== null)) {
			return roundCents(converted.reduce((sum, charge) => sum + charge.amount, 0));
		}
		return input.sourceCurrency === input.targetCurrency ? input.dutyPrice : null;
	}
	if (input.sourceCurrency === input.targetCurrency) return input.dutyPrice;
	return convertDuty(input.dutyPrice, input.sourceCurrency, input.targetCurrency, fx)?.amount ?? null;
}

/**
 * The flat duty needs three facts: the real fulfillment country (the UK is
 * outside the EU; a broad "Europe" region is not enough), whether the goods
 * stay under the parcel limit, and a EUR conversion of the charge. Any it
 * cannot establish leaves the duty unknown rather than zero. The caller must
 * explicitly opt into the low-value comparison scenario: supplier cost alone
 * never proves an actual parcel's declared value.
 */
export function assessPrintifyEuImportDuty(input: {
	originCountry: string | null | undefined;
	destination: string;
	/** Explicit scenario: one item/parcel/code with declared value below EUR 150. */
	assumeLowValueParcel: boolean;
	/** Supplier price is a conservative guard; it does not prove declared value. */
	goodsPrice: number;
	currency: Currency;
	fx: DutyFxEnvironment | null;
}): DutyAssessment {
	return assessFlatEuImportDuty(FLAT_EU_IMPORT_DUTIES.printify, input);
}

/** PrintKK's advance EU duty for one item; the same guards as Printify's rule. */
export function assessPrintkkEuImportDuty(input: {
	originCountry: string | null | undefined;
	destination: string;
	goodsPrice: number;
	currency: Currency;
	fx: DutyFxEnvironment | null;
	/** When the quote was observed; the flat amount ends after `lastDay`. */
	observedAt: Date;
}): DutyAssessment {
	return assessFlatEuImportDuty(FLAT_EU_IMPORT_DUTIES.printkk, { ...input, assumeLowValueParcel: true });
}

/** Subliminator's EU duty plus its handling fee for one item; the same guards. */
export function assessSubliminatorEuImportDuty(input: {
	originCountry: string | null | undefined;
	destination: string;
	goodsPrice: number;
	currency: Currency;
	fx: DutyFxEnvironment | null;
	/** When the quote was observed; the fee starts and the flat duty ends on set days. */
	observedAt: Date;
}): DutyAssessment {
	return assessFlatEuImportDuty(FLAT_EU_IMPORT_DUTIES.subliminator, { ...input, assumeLowValueParcel: true });
}

/** Yoycol's EU duty and clearance fee for one item; the same guards. */
export function assessYoycolEuImportDuty(input: {
	originCountry: string | null | undefined;
	destination: string;
	goodsPrice: number;
	currency: Currency;
	fx: DutyFxEnvironment | null;
	/** When the quote was observed; the clearance fee starts and the flat duty ends on set days. */
	observedAt: Date;
}): DutyAssessment {
	return assessFlatEuImportDuty(FLAT_EU_IMPORT_DUTIES.yoycol, { ...input, assumeLowValueParcel: true });
}

function flatRatePeriodGap(rule: FlatEuImportDuty, observedAt: Date | undefined): string | null {
	const observedDay = observedAt?.toISOString().slice(0, 10) ?? null;
	if (rule.lastDay !== null && (observedDay === null || observedDay > rule.lastDay)) return "flat_rate_period_ended";
	if (rule.firstDay !== null && (observedDay === null || observedDay < rule.firstDay)) return "before_rule_version";
	return null;
}

function convertFlatRateFee(
	fee: FlatEuImportDuty["fee"],
	currency: Currency,
	fx: DutyFxEnvironment | null,
): { amount: number; evidence: Pick<SellerDutyEvidenceBase, "fees" | "feeConversions"> } | null {
	if (!fee) return { amount: 0, evidence: {} };
	const converted = convertDuty(fee.amount, fee.currency, currency, fx);
	if (!converted) return null;
	const evidence: Pick<SellerDutyEvidenceBase, "fees" | "feeConversions"> = {
		fees: [{ amount: fee.amount, currency: fee.currency, basis: fee.basis }],
	};
	if (converted.conversion) evidence.feeConversions = [converted.conversion];
	return { amount: converted.amount, evidence };
}

function assessFlatEuImportDuty(
	rule: FlatEuImportDuty,
	input: {
		originCountry: string | null | undefined;
		destination: string;
		assumeLowValueParcel: boolean;
		goodsPrice: number;
		currency: Currency;
		fx: DutyFxEnvironment | null;
		observedAt?: Date;
	},
): DutyAssessment {
	const originCountry = normalizeOriginCountry(input.originCountry);
	const base = {
		ruleId: rule.ruleId,
		ruleVersion: rule.ruleVersion,
		originCountry,
		destination: input.destination,
	};
	const finish = (
		dutyPrice: number | null,
		outcome: Exclude<DutyOutcome, "estimated">,
		reason: string,
		extra: Partial<SellerDutyEvidenceBase> = {},
	): DutyAssessment => ({
		dutyPrice,
		evidence: { ...base, outcome, reason, ...extra },
	});

	if (!EU_MEMBER_COUNTRIES.has(input.destination)) {
		return finish(0, "not_applicable", "destination_outside_eu");
	}
	if (!originCountry) return finish(null, "unknown", "origin_unknown");
	if (EU_MEMBER_COUNTRIES.has(originCountry)) {
		return finish(0, "not_applicable", "origin_in_eu");
	}
	const outsidePeriod = flatRatePeriodGap(rule, input.observedAt);
	if (outsidePeriod) return finish(null, "unknown", outsidePeriod);

	if (!input.assumeLowValueParcel) return finish(null, "unknown", "declared_value_unknown");
	const goodsEur = convertDuty(input.goodsPrice, input.currency, "EUR", input.fx);
	if (!goodsEur) return finish(null, "unknown", "fx_unavailable");
	const threshold = {
		limit: rule.valueLimit,
		currency: "EUR" as const,
		goodsValue: input.goodsPrice,
		goodsValueEur: roundCents(goodsEur.amount),
		basis: "supplier-price-guard" as const,
	};
	if (goodsEur.amount >= rule.valueLimit) {
		return finish(null, "unknown", "parcel_value_over_limit", { threshold });
	}

	const charge = convertDuty(rule.amount, "EUR", input.currency, input.fx);
	const fee = convertFlatRateFee(rule.fee, input.currency, input.fx);
	if (!charge || !fee) return finish(null, "unknown", "fx_unavailable", { threshold });
	const evidence: Partial<SellerDutyEvidence> = {
		assumptions: rule.assumptions,
		threshold,
		source: {
			amount: rule.amount,
			currency: "EUR",
			basis: rule.basis,
		},
		...fee.evidence,
	};
	if (charge.conversion) evidence.conversion = charge.conversion;
	return finish(roundCents(charge.amount + fee.amount), "charged", "non_eu_origin_to_eu", evidence);
}
