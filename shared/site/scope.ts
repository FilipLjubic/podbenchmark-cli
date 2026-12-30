import type { Destination } from "../kernel/enums";
import type { Currency } from "../market/fx/types";
import { getDefaultCurrencyForDestination } from "../market/user-preferences";

export function siteMarket(input: {
  destination: Destination;
  currency?: Currency;
}) {
  return {
    destination: input.destination,
    currency:
      input.currency ?? getDefaultCurrencyForDestination(input.destination),
  };
}
export function sitePage<T>(
  items: readonly T[],
  input: { offset: number; limit: number }
) {
  const shown = items.slice(input.offset, input.offset + input.limit);
  const next = input.offset + shown.length;
  return {
    items: shown,
    totalCount: items.length,
    returnedCount: shown.length,
    offset: input.offset,
    nextOffset: next < items.length ? next : null,
    truncated: next < items.length,
  };
}
