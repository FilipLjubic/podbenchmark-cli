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

const moneyFormats = new Map<string, Intl.NumberFormat>();

function moneyFormat(currency: string): Intl.NumberFormat {
  let format = moneyFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("en-US", { style: "currency", currency });
    moneyFormats.set(currency, format);
  }
  return format;
}

function lineText(line: SheetLine, currency: string): string {
  const format = moneyFormat(currency);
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

const NAMES_SHOWN = 3;
const LONG_LIST = 12;

function shortOptions(options: string): string {
  const [, listed = "", tail = ""] =
    /^(.*?)((?:, where sold)?(?: \(except .*)?)$/su.exec(options) ?? [];
  const names = listed.split(", ");
  return names.length > LONG_LIST
    ? `${names.slice(0, NAMES_SHOWN).join(", ")}, and ${names.length - NAMES_SHOWN} more${tail}`
    : options;
}

const withShortLists = (sheet: CostSheet): CostSheet => ({
  ...sheet,
  lines: sheet.lines.map(line => ({
    ...line,
    options: shortOptions(line.options),
  })),
});

function withFirstLines(sheet: CostSheet, count: number): CostSheet {
  const left = sheet.lines.length - count;
  return left > 0
    ? {
        ...sheet,
        lines: sheet.lines.slice(0, count),
        leftOut: [
          ...sheet.leftOut,
          `${left} more ${left === 1 ? "price" : "prices"} left out to fit.`,
        ],
      }
    : sheet;
}

const countryOf = (sheet: CostSheet) => sheet.country ?? sheet.destination;

function mostThatFits<Built>(
  max: number,
  build: (count: number) => Built,
  fits: (built: Built) => boolean
): Built {
  let best = build(1);
  let low = 2;
  let high = max;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const built = build(middle);
    if (fits(built)) {
      best = built;
      low = middle + 1;
    } else high = middle - 1;
  }
  return best;
}

function shortenedNotice(all: readonly CostSheet[], kept: readonly CostSheet[]) {
  const keyOf = (sheet: CostSheet) => `${countryOf(sheet)} ${sheet.supplierId}`;
  const keptKeys = new Set(kept.map(keyOf));
  const cut = new Set(
    all
      .filter(sheet => !keptKeys.has(keyOf(sheet)))
      .map(({ supplier }) => supplier)
  );
  const linesIn = (sheets: readonly CostSheet[]) =>
    sheets.reduce((sum, { lines }) => sum + lines.length, 0);
  const somewhere =
    new Set(all.map(countryOf)).size > 1 ? " in at least one country" : "";
  const [example] = kept;
  return [
    linesIn(kept) === linesIn(all)
      ? `Shortened to fit: every price is here, but long lists of colors stop after ${NAMES_SHOWN}.`
      : "Shortened to fit: each supplier's lowest prices are here, and long lists of colors are cut.",
    cut.size > 0 &&
      `Suppliers left out${somewhere} to fit: ${[...cut].join(", ")}.`,
    `For the rest, ask again with \`sizes\`, \`colors\` or \`suppliers\`${example ? `, such as suppliers: ["${example.supplierId}"]` : ""}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

function answerText(result: PriceList, withIds: boolean, notice?: string) {
  const { sheets, product, affiliateDisclosure } = result;
  return [
    `${product.name}: ${notice ? "prices" : "every price once"}, with the sizes and colors ${notice ? "each" : "it"} covers.`,
    notice,
    ...sheets.map(sheet => sheetText(sheet, withIds)),
    ...new Set(sheets.map(sheet => sheet.importWarning)),
    ...new Set(sheets.map(sheet => sheet.profitBasis)),
    sheets.length > 1 ? product.url : sheets[0]?.url,
    affiliateDisclosure,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * A price list as an assistant reads it: every price once, then what is
 * missing. One too long for `maxBytes` loses its ids, then the ends of its
 * color lists, then each supplier's higher prices, then the last suppliers of
 * each country, and says what to ask for to get them.
 */
export function costSheetAnswer(result: PriceList, maxBytes: number) {
  const { countryNote, sheets } = result;
  const room =
    maxBytes - (countryNote ? byteLength(`${countryNote.note}\n\n`) : 0);
  const fits = ({ text }: { text: string }) => byteLength(text) <= room;

  const full = { structured: result, text: answerText(result, true) };
  if (fits(full)) return full;
  const plain = sheets.map(withoutIds);
  const noIds = {
    structured: { ...result, sheets: plain },
    text: answerText(result, false),
  };
  if (fits(noIds)) return noIds;

  const shortened = (kept: CostSheet[]) => {
    const notice = shortenedNotice(plain, kept);
    const structured = {
      ...result,
      sheets: kept,
      priceContext: `${result.priceContext} ${notice}`,
    };
    return { structured, text: answerText(structured, false, notice) };
  };
  const short = plain.map(withShortLists);
  const everyPrice = shortened(short);
  if (fits(everyPrice)) return everyPrice;
  const byLines = mostThatFits(
    Math.max(...short.map(({ lines }) => lines.length)),
    count => shortened(short.map(sheet => withFirstLines(sheet, count))),
    fits
  );
  if (fits(byLines)) return byLines;
  const countries = [...Map.groupBy(short, countryOf).values()];
  return mostThatFits(
    Math.max(...countries.map(ofCountry => ofCountry.length)),
    count =>
      shortened(
        countries.flatMap(ofCountry =>
          ofCountry.slice(0, count).map(sheet => withFirstLines(sheet, 1))
        )
      ),
    fits
  );
}

export const isPriceList = (
  result: CompareOptionsOutput
): result is PriceList => result.ok && result.sheets !== undefined;
