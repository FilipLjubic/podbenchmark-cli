import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { JsonValue } from "./failure";
import { parseKnown } from "./known-fields";

const reply = z.strictObject({
  offers: z.array(
    z.union([
      z.strictObject({ priced: z.literal(true), cost: z.number() }),
      z.strictObject({ priced: z.literal(false), reason: z.string() }),
    ])
  ),
});

describe("parseKnown", () => {
  test("ignores new fields only where they appear and preserves the wire reply", () => {
    const input = {
      extra: true,
      offers: [
        { priced: true, cost: 0, reason: "sale" },
        { priced: false, reason: "out of stock", cost: null },
      ],
    };
    expect(parseKnown(reply, input)).toEqual({
      success: true,
      data: {
        offers: [
          { priced: true, cost: 0 },
          { priced: false, reason: "out of stock" },
        ],
      },
    });
    expect(input.offers[0]?.reason).toBe("sale");
    expect(input.offers[1]?.cost).toBeNull();
    expect(input.extra).toBe(true);
  });

  test("rejects wrong types and missing required fields despite extra data", () => {
    const invalid: JsonValue[] = [
      { priced: true, cost: "10" },
      { priced: true, reason: "missing" },
      { priced: false, cost: 0 },
    ];
    for (const offer of invalid) {
      expect(parseKnown(reply, { offers: [offer], extra: true }).success).toBe(
        false
      );
    }
  });

  test("retains schema transformations when reading an older response", () => {
    const schema = z.strictObject({ name: z.string().trim() });
    expect(parseKnown(schema, { name: " Tee " })).toEqual({
      success: true,
      data: { name: "Tee" },
    });
  });
});
