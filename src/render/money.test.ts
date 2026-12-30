import { describe, expect, test } from "bun:test";
import { money, readableDate, readableDateRange, signedMoney } from "./money";

test("invalid dates never reach the date formatter", () => {
  expect(readableDate("bad")).toBe("-");
  expect(readableDateRange("2026-99-42", "2026-09-10")).toBe("-");
  expect(readableDateRange("2026-09-10", "bad")).toBe("-");
  expect(readableDateRange("2026-09-10", "2026-09-10")).toBe("Sep 10, 2026");
  expect(readableDateRange("2026-09-10", "2026-09-12")).toBe(
    "Sep 10 – Sep 12, 2026"
  );
  expect(readableDateRange("2026-12-31", "2027-01-01")).toBe(
    "Dec 31, 2026 – Jan 1, 2027"
  );
});

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD"] as const;

const intl = new Map(
  CURRENCIES.map(currency => [
    currency,
    new Intl.NumberFormat("en-US", { style: "currency", currency }),
  ])
);

function mismatches(
  values: Iterable<number>,
  currencies: Iterable<readonly [string, Intl.NumberFormat]> = intl
): string[] {
  const found: string[] = [];
  for (const amount of values)
    for (const [currency, format] of currencies)
      if (money(amount, currency) !== format.format(amount))
        found.push(`${currency} ${amount}: ${money(amount, currency)}`);
  return found;
}

function* amounts(from: number, to: number, stepsPerUnit: number) {
  for (let step = from * stepsPerUnit; step <= to * stepsPerUnit; step += 1)
    yield step / stepsPerUnit;
}

function* halfCentNeighbours() {
  for (const amount of [0.005, 0.015, 1.005, 4.485, 99.995, 999.985, 999.995])
    for (const nudge of [0, 1e-13, 5e-13, 1e-12, 1e-11, 1e-9, 1e-7]) {
      yield amount - nudge;
      yield amount + nudge;
    }
}

describe("money", () => {
  test.each([
    [0, 200],
    [200, 400],
    [400, 600],
    [600, 800],
    [800, 1001],
  ])("matches Intl on every tenth of a cent from %d to %d", (from, to) => {
    const dollars = [...intl].filter(([currency]) => currency === "USD");
    expect(mismatches(amounts(from, to, 1000), dollars)).toEqual([]);
  });

  test("matches Intl on every cent through 1,001 in each currency", () => {
    expect(mismatches(amounts(0, 1001, 100))).toEqual([]);
  });

  test("matches Intl on both sides of a half cent", () => {
    expect(mismatches(halfCentNeighbours())).toEqual([]);
  });

  test("never prints a thousand without its separator", () => {
    expect(money(999.995 - 5e-13, "USD")).toBe("$999.99");
    expect(money(999.995, "USD")).toBe("$1,000.00");
  });

  test("matches Intl on zero, negative and non-finite amounts", () => {
    expect(mismatches([0, -0, -0.001, -4.2, NaN, Infinity, -Infinity])).toEqual(
      []
    );
  });

  test("rejects an Object.prototype name as a currency", () => {
    for (const name of ["toString", "constructor", "__proto__"])
      expect(() => money(1, name)).toThrow(RangeError);
  });

  test("keeps an unknown amount unknown", () => {
    expect(money(null, "USD")).toBe("-");
    expect(signedMoney(undefined, "USD")).toBe("-");
  });
});
