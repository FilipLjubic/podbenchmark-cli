import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { parseAmount } from "./commands/compare";
import { parseWeightRange } from "./commands/search";
import {
  formatDayRange,
  mergeRequest,
  parseDestinations,
  parseKeyValuePairs,
} from "./wave1-input";

describe("command input", () => {
  test("keeps the first occurrence of each destination after resolving aliases", () => {
    expect(
      Effect.runSync(parseDestinations(" , uk,US, GB, ,croatia,usa ", "DE"))
    ).toEqual(["GB", "US", "HR"]);
    expect(Effect.runSync(parseDestinations(undefined, "DE"))).toEqual(["DE"]);
    expect(Effect.runSync(parseDestinations("  ", "CA"))).toEqual(["CA"]);
  });

  test("rejects empty lists and invalid destinations even after valid ones", () => {
    for (const raw of [", ,", "US,ZZ"]) {
      expect(
        Effect.runSync(Effect.flip(parseDestinations(raw, "US")))
      ).toMatchObject({
        exitCode: 1,
        message: expect.stringContaining("--to"),
      });
    }
  });

  test("splits on the first equals sign and lets the last choice win", () => {
    expect(
      Effect.runSync(
        parseKeyValuePairs(["size=M", " size = L ", "label=a=b"], "--select")
      )
    ).toEqual({ size: "L", label: "a=b" });
    for (const raw of ["size", "=M", " =M", "size= "]) {
      expect(
        Effect.runSync(Effect.flip(parseKeyValuePairs([raw], "--select")))
          .message
      ).toContain("--select");
    }
  });

  test("only defined fields override earlier settings", () => {
    expect(
      mergeRequest(
        { price: 24, count: 10, plan: "base", enabled: true },
        { price: 0, count: undefined, plan: null },
        { price: undefined, enabled: false }
      )
    ).toEqual({ price: 0, count: 10, plan: null, enabled: false });
  });

  test("distinguishes a missing estimate from a single day or range", () => {
    expect(formatDayRange(null, null)).toBe("-");
    expect(formatDayRange(null, 4)).toBe("4d");
    expect(formatDayRange(2, null)).toBe("2d");
    expect(formatDayRange(2, 2)).toBe("2d");
    expect(formatDayRange(2, 6)).toBe("2-6d");
  });

  test("requires a number after a currency prefix and preserves zero", () => {
    for (const raw of ["abc", "$", "", "  ", "$ ,", "24x"]) {
      expect(
        Effect.runSync(Effect.flip(parseAmount("--sell-for", raw))).message
      ).toEndWith("is not a number.");
    }
    expect(Effect.runSync(parseAmount("--sell-for", "$1,024.50"))).toBe(1024.5);
    expect(Effect.runSync(parseAmount("--margin", "0"))).toBe(0);
  });

  test("requires a dash between two weights and preserves open bounds", () => {
    expect(
      Effect.runSync(Effect.flip(parseWeightRange("4 8"))).message
    ).toContain("--weight");
    expect(Effect.runSync(parseWeightRange("4.5"))).toEqual({
      minWeightOz: 4.5,
      maxWeightOz: 4.5,
    });
    expect(Effect.runSync(parseWeightRange("4 - 8"))).toEqual({
      minWeightOz: 4,
      maxWeightOz: 8,
    });
    expect(Effect.runSync(parseWeightRange("4-"))).toEqual({ minWeightOz: 4 });
    expect(Effect.runSync(parseWeightRange("-8"))).toEqual({ maxWeightOz: 8 });
  });
});
