import { describe, expect, test } from "bun:test";
import { deliveredGaps } from "./compare";

type Offer = Parameters<typeof deliveredGaps>[1][number];

function offer(_provider: string, delivered: number, duty: number | null): Offer {
  return {
    duty,
    delivered,
    currency: "EUR",
    available: true,
    comparable: true,
    cheapest: false,
    isYourSupplier: false,
    versusYours: null,
  };
}

const supplierMode = {
  currency: "EUR",
  yourSupplier: null,
  providerMode: true,
} as const;

describe("compare --supplier: the lowest print provider", () => {
  test("names no lowest while an unknown duty could undercut it", () => {
    const result = deliveredGaps(supplierMode, [
      offer("EU provider", 16, 0),
      offer("US provider", 14, null),
    ]);
    expect(result.rows.map(row => row.best)).toEqual([false, false]);
    expect(result.rows.map(row => row.gap)).not.toContain("lowest");
  });

  test("ranks providers on product + shipping + billed duty", () => {
    const result = deliveredGaps(supplierMode, [
      offer("US provider", 14, 3),
      offer("EU provider", 16, 0),
    ]);
    expect(result.rows.map(row => row.best)).toEqual([false, true]);
    expect(result.rows[0]?.gap).toBe("+€1.00");
    expect(result.rows[1]?.gap).toBe("lowest");
  });

  test("still names the lowest when every unknown duty sits above it", () => {
    const result = deliveredGaps(supplierMode, [
      offer("EU provider", 16, 0),
      offer("US provider", 18, null),
    ]);
    expect(result.rows.map(row => row.best)).toEqual([true, false]);
  });
});
