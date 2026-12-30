import { describe, expect, test } from "bun:test";
import { renderTable, truncate, wrapList } from "./table";

describe("truncate", () => {
  test("returns an empty string without room for an ellipsis", () => {
    for (const text of ["", "abc", "😀abc"]) {
      expect(truncate(text, 0)).toBe("");
      expect(truncate(text, -2)).toBe("");
    }
  });

  test("never splits a surrogate pair or shortens text that already fits", () => {
    expect(truncate("abc", 1)).toBe("…");
    expect(truncate("abc", 2)).toBe("a…");
    expect(truncate("😀ab", 2)).toBe("😀…");
    expect(truncate("😀a", 2)).toBe("😀a");
    expect(truncate("😀a", 1)).toBe("…");
  });
});

test("a table aligns amounts, truncates long cells and paints only finished lines", () => {
  expect(
    renderTable(
      [
        { header: "Item", maxWidth: 4 },
        { header: "USD", align: "right" },
      ],
      [
        { cells: ["Sweater", "9"], ruleAfter: true },
        { cells: ["Hat", "12"], paint: line => "[" + line + "]" },
      ]
    )
  ).toBe("Item  USD\nSwe…    9\n─────────\n[Hat    12]");
});

test("wrapping counts indentation and keeps long items whole", () => {
  expect(wrapList(["A", "B", "longer"], 6, ", ", "  ")).toBe(
    "  A, B,\n  longer"
  );
  expect(wrapList([], 1)).toBe("");
});
