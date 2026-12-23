import type { CompareOptionsOutput } from "./comparison";
import type { CostSheet, CostSheetIds } from "./cost-sheet";
import { countryInSentence } from "./countries";

type PriceList = Extract<CompareOptionsOutput, { ok: true }> & {
  sheets: CostSheet[];
};
type SheetLine = CostSheet["lines"][number];

const IDS_LEFT_OUT =
  "The list of ids is too long to show here. Ask for fewer sizes or colors to get them.";

const byteLength = (text: string) => new TextEncoder().encode(text).byteLength;

const sentence = (text: string) => (/[.!?]$/u.test(text) ? text : `${text}.`);

const KEEP_WORDS = {
  small_business: " after VAT as a small business",
  vat_registered: " after VAT",
  marketplace_collects: " after VAT",
  before_vat: " before VAT",
} as const;

function keepText(
  { keep, keepBasis, keepIfVatRegistered: registered, total }: SheetLine,
  money: (value: number) => string
): string {
  if (keep === null) return "";
  const unknown =
    total === null
      ? `${keepBasis === "before_vat" ? " and" : " before"} the unknown part`
      : "";
  return [
    `, you ${keep < 0 ? "lose" : "keep"} ${money(Math.abs(keep))}`,
    keepBasis && KEEP_WORDS[keepBasis],
    registered !== undefined &&
      ` (${registered < 0 ? "lose " : ""}${money(Math.abs(registered))} if VAT-registered)`,
    unknown,
  ]
    .filter(Boolean)
    .join("");
}

function lineText(line: SheetLine, currency: string): string {
  const format = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  });
  const money = (value: number) => format.format(value);
  const { price, shipping, duty, total } = line;
  const parts = [
    price === null ? "price unknown" : `${money(price)} product`,
    shipping === null ? "shipping unknown" : `${money(shipping)} shipping`,
    ...(duty === null
      ? ["duty unknown"]
      : duty > 0
        ? [`${money(duty)} duty`]
        : []),
  ];
  const sum =
    total === null
      ? parts.join(" + ")
      : `${money(total)} (${parts.join(" + ")})`;
  const at = line.provider ? ` at ${line.provider}` : "";
  return `- ${line.options}${at}: ${sum}${keepText(line, money)}`;
}

function deliveryText({ deliveryDaysMin, deliveryDaysMax }: CostSheet) {
  const days = [
    ...new Set([deliveryDaysMin, deliveryDaysMax].flatMap(day => day ?? [])),
  ];
  return days.length > 0 ? `Delivery ${days.join(" to ")} days.` : "";
}

function idText(product: CostSheetIds): string {
  const named = (label: string, value: { id?: string; name: string | null }) =>
    [label, value.id, value.name && `(${value.name})`]
      .filter(Boolean)
      .join(" ");
  const { blueprint, printProvider, print } = product;
  const about = [
    blueprint && named("blueprint", blueprint),
    printProvider && named("print provider", printProvider),
    product.product && named("product", product.product),
    print && ["print", print.method, print.position].filter(Boolean).join(" "),
  ].filter(Boolean);
  return [
    `Ids: ${about.join(", ")}.`,
    `Variant ids in the order ${product.sizes.join(", ")}:`,
    ...Object.entries(product.variantIds).map(
      ([color, ids]) => `${color}: ${ids.map(id => id ?? "none").join(", ")}`
    ),
  ].join("\n");
}

function sheetText(sheet: CostSheet, withIds: boolean): string {
  const maker = [
    sheet.supplier,
    sheet.provider &&
      `print provider ${sheet.provider}${sheet.otherProviders > 0 ? ` (${sheet.otherProviders} more make it)` : ""}`,
  ]
    .filter(Boolean)
    .join(", ");
  const { create } = sheet;
  return [
    [
      `${maker}, to ${countryInSentence(sheet.country ?? sheet.destination)}, in ${sheet.currency}.`,
      deliveryText(sheet),
    ]
      .filter(Boolean)
      .join(" "),
    ...sheet.lines.map(line => lineText(line, sheet.currency)),
    ...sheet.leftOut.map(sentence),
    ...sheet.notes.map(sentence),
    create?.firstStep ?? (sheet.link && `${sheet.supplier}: ${sheet.link}`),
    ...(withIds
      ? (create?.products?.map(idText) ?? [])
      : create?.products
        ? [IDS_LEFT_OUT]
        : []),
    create?.note,
  ]
    .filter(Boolean)
    .join("\n");
}

function withoutIds(sheet: CostSheet): CostSheet {
  const { create } = sheet;
  if (!create?.products) return sheet;
  const { products: _products, note, ...rest } = create;
  return {
    ...sheet,
    create: { ...rest, note: [note, IDS_LEFT_OUT].filter(Boolean).join(" ") },
  };
}

/** A price list as an assistant reads it: every price once, then what is missing. */
export function costSheetAnswer(result: PriceList, maxBytes: number) {
  const text = (withIds: boolean) =>
    [
      `${result.product.name}: every price once, with the sizes and colors it covers.`,
      ...result.sheets.map(sheet => sheetText(sheet, withIds)),
      ...new Set(result.sheets.map(sheet => sheet.importWarning)),
      ...new Set(result.sheets.map(sheet => sheet.profitBasis)),
      result.sheets.length > 1 ? null : result.sheets[0]?.url,
      result.sheets.length > 1 ? result.product.url : null,
      result.affiliateDisclosure,
    ]
      .filter(Boolean)
      .join("\n\n");
  const full = text(true);
  return byteLength(full) <= maxBytes
    ? { structured: result, text: full }
    : {
        structured: { ...result, sheets: result.sheets.map(withoutIds) },
        text: text(false),
      };
}

export const isPriceList = (
  result: CompareOptionsOutput
): result is PriceList => result.ok && result.sheets !== undefined;
