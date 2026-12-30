import type { Destination } from "../kernel/enums";
import { convertAmount } from "../market/fx/convert";
import type { Currency, FxContext } from "../market/fx/types";

/**
 * A temporary charge a supplier adds once per order on top of its published
 * shipping rate. Stored shipping prices never hold it, so it starts and ends
 * with its dates: `startsOn` and `endsOn` are both charged, as UTC days.
 */
export type DatedHolidayCharge = {
  readonly supplierId: string;
  readonly destination: Destination;
  readonly amount: number;
  readonly currency: Currency;
  readonly startsOn: string;
  readonly endsOn: string;
  /** Shipping sources whose amount already holds the charge, such as a live basket. */
  readonly includedInShippingSources?: readonly string[];
};

/** The charge inside an offer's `shippingPrice`, in that offer's currency. */
export type HolidayCharge = {
  readonly amount: number;
  readonly currency: Currency;
  readonly endsOn: string;
};

// WARNING: each stored rate was checked against the supplier's rate card without the charge on 2026-12-23; a new shipping source that includes it must be listed in includedInShippingSources.
export const HOLIDAY_CHARGES: readonly DatedHolidayCharge[] = [
  { supplierId: "printful", destination: "US", amount: 0.4, currency: "USD", startsOn: "2026-10-15", endsOn: "2027-01-17" },
  { supplierId: "printify", destination: "US", amount: 0.4, currency: "USD", startsOn: "2026-10-15", endsOn: "2027-01-17" },
  { supplierId: "gelato", destination: "US", amount: 0.4, currency: "USD", startsOn: "2026-10-16", endsOn: "2027-01-17" },
  { supplierId: "gelato", destination: "CA", amount: 0.4, currency: "CAD", startsOn: "2026-10-16", endsOn: "2027-01-17" },
  { supplierId: "gelato", destination: "GB", amount: 0.2, currency: "GBP", startsOn: "2026-11-01", endsOn: "2026-12-31" },
  { supplierId: "gelato", destination: "DE", amount: 0.3, currency: "EUR", startsOn: "2026-11-01", endsOn: "2026-12-31" },
];

const runsOn = (charge: DatedHolidayCharge, on: Date) => {
  const day = on.toISOString().slice(0, 10);
  return charge.startsOn <= day && day <= charge.endsOn;
};

/** Every charge in force that day. */
export function holidayChargesOn(on: Date): readonly DatedHolidayCharge[] {
  return HOLIDAY_CHARGES.filter(charge => runsOn(charge, on));
}

const DAY_MS = 86_400_000;

/**
 * The first moment after `readAt` when a charge starts or ends. A price read at
 * `readAt` can be wrong from then on, so no cache may serve it any longer.
 */
export function nextHolidayChargeChange(readAt: number): number {
  return Math.min(
    ...HOLIDAY_CHARGES.flatMap(({ startsOn, endsOn }) => [
      Date.parse(startsOn),
      Date.parse(endsOn) + DAY_MS,
    ]).filter(change => change > readAt)
  );
}

export function activeHolidayCharge(
  input: {
    readonly supplierId: string;
    readonly destination: string;
    readonly shippingSource?: string | null;
    readonly on: Date;
  },
  charges: readonly DatedHolidayCharge[] = HOLIDAY_CHARGES
): DatedHolidayCharge | null {
  const charge = charges.find(
    candidate =>
      candidate.supplierId === input.supplierId &&
      candidate.destination === input.destination &&
      runsOn(candidate, input.on)
  );
  if (!charge) return null;
  return input.shippingSource &&
    charge.includedInShippingSources?.includes(input.shippingSource)
    ? null
    : charge;
}

export type ChargedShipping = {
  shippingPrice: number | null;
  holidayCharge?: HolidayCharge;
};

/**
 * Stored first-item shipping raised by the charge in force that day. A charge
 * that applies but cannot be converted leaves the shipping unknown.
 */
export function addHolidayCharge(
  input: Parameters<typeof activeHolidayCharge>[0] & {
    readonly shippingPrice: number | null;
    /** The currency `shippingPrice` is in. */
    readonly currency: Currency;
    readonly fxContext: FxContext | null;
  },
  charges: readonly DatedHolidayCharge[] = HOLIDAY_CHARGES
): ChargedShipping {
  const { currency, fxContext, shippingPrice } = input;
  const charge = activeHolidayCharge(input, charges);
  if (shippingPrice === null || !charge) return { shippingPrice };
  let amount = charge.amount;
  if (charge.currency !== currency) {
    if (!fxContext) return { shippingPrice: null };
    try {
      amount = convertAmount(amount, charge.currency, currency, fxContext).amount;
    } catch {
      return { shippingPrice: null };
    }
  }
  return {
    shippingPrice: Math.round((shippingPrice + amount) * 100) / 100,
    holidayCharge: { amount, currency, endsOn: charge.endsOn },
  };
}

/** A stored delivered total raised the same way; null when the charge cannot be converted. */
export function addHolidayChargeToTotal(
  input: Omit<Parameters<typeof addHolidayCharge>[0], "shippingPrice"> & {
    readonly total: number;
  },
  charges?: readonly DatedHolidayCharge[]
): number | null {
  return addHolidayCharge({ ...input, shippingPrice: input.total }, charges)
    .shippingPrice;
}

/** A saved offer with its charge taken out again once the charge has ended. */
export function withoutEndedHolidayCharge<
  Offer extends {
    shippingPrice: number;
    deliveredTotal: number;
    holidayCharge?: HolidayCharge;
  },
>(offer: Offer, on: Date): Offer {
  const { holidayCharge } = offer;
  if (!holidayCharge || on.toISOString().slice(0, 10) <= holidayCharge.endsOn)
    return offer;
  const without = (amount: number) =>
    Math.round((amount - holidayCharge.amount) * 100) / 100;
  return {
    ...offer,
    holidayCharge: undefined,
    shippingPrice: without(offer.shippingPrice),
    deliveredTotal: without(offer.deliveredTotal),
  };
}

/** Whether today's charge for this route needs an exchange rate to reach `currency`. */
export function holidayChargeNeedsFx(
  input: Parameters<typeof activeHolidayCharge>[0] & { readonly currency: Currency }
): boolean {
  const charge = activeHolidayCharge(input);
  return charge !== null && charge.currency !== input.currency;
}

const amountFormats = new Map<Currency, Intl.NumberFormat>();

function formatAmount({ amount, currency }: HolidayCharge): string {
  let format = amountFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("en-US", { style: "currency", currency });
    amountFormats.set(currency, format);
  }
  return format.format(amount);
}

let lastDayFormat: Intl.DateTimeFormat | undefined;

function formatLastDay(endsOn: string): string {
  lastDayFormat ??= new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return lastDayFormat.format(new Date(endsOn));
}

/** "includes Printful’s $0.40 holiday charge until 17 January" */
export function describeHolidayCharge(
  supplierName: string,
  charge: HolidayCharge
): string {
  return `includes ${supplierName}’s ${formatAmount(charge)} holiday charge until ${formatLastDay(charge.endsOn)}`;
}
