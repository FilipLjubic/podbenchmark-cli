import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { z } from "zod";
import {
  auditCatalogItemInputSchema,
  PUBLIC_TOOLS,
} from "shared/public-api/tools";
import { canonicalProductIdSchema } from "shared/public-api/common";
import { usageFailure } from "../failure";
import { parseInput } from "../input";
import { parseAmount } from "./compare";
import { money, supplierName } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import {
  mergeRequest,
  parseDestinations,
  readRequestFile,
} from "../wave1-input";

const auditOk = PUBLIC_TOOLS.audit_catalog.outputSchema.options[0];
type AuditOutput = z.output<typeof auditOk>;
type AuditItemRaw = z.input<typeof auditCatalogItemInputSchema>;

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

function parseItemFlag(entry: string): Effect.Effect<AuditItemRaw, ReturnType<typeof usageFailure>> {
  const trimmed = entry.trim();
  if (trimmed.startsWith("{")) {
    return Effect.try({
      try: (): unknown => JSON.parse(trimmed),
      catch: () => usageFailure(`--item JSON is invalid: ${entry}`),
    }).pipe(Effect.flatMap(value => parseInput(auditCatalogItemInputSchema, value && typeof value === "object" ? value : {})));
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return Effect.succeed({ supplierUrl: trimmed });
  }
  if (
    canonicalProductIdSchema.safeParse(trimmed).success &&
    trimmed.includes("-") &&
    !/\s/.test(trimmed)
  ) {
    return Effect.succeed({ canonicalProductId: trimmed });
  }
  return Effect.succeed({ query: trimmed });
}

export const auditCommand = Command.make(
  "audit",
  {
    file: optionalText(
      "file",
      "JSON file path (or - for stdin) with items array or full audit request."
    ),
    item: repeatedText(
      "item",
      "Product id, supplier URL, search text, or JSON item object (repeatable)."
    ),
    from: optionalText(
      "from",
      "Current supplier id used as baseline across items."
    ),
    margin: optionalText(
      "margin",
      "The share of each sale to keep, in percent, such as 35. Gives the price to charge. Needs --on and --shop-in."
    ),
    plan: optionalText("plan", "Pricing plan: base, tier1 or tier2."),
    on: optionalText("on", "Sales channel: etsy, shopify, woocommerce or tiktok-shop."),
    shopIn: optionalText("shop-in", "Shop country code."),
  },
  config =>
    withSession(
      session =>
        Effect.gen(function* () {
          const file = yield* readRequestFile(
            Option.getOrUndefined(config.file),
            config.item.length === 0,
            "items"
          );
          const flagItems = yield* Effect.forEach(config.item, parseItemFlag);
          const items = [...file.list, ...flagItems];
          if (items.length === 0) {
            return yield* usageFailure(
              "audit needs at least one product via --file, stdin JSON, or --item.",
              "Example: npx podbenchmark audit --item bella-canvas-3001 --from printful --to US,GB"
            );
          }

          const { values } = yield* session.settings({
            current: Option.getOrUndefined(config.from),
            on: Option.getOrUndefined(config.on),
            shopIn: Option.getOrUndefined(config.shopIn),
          });
          const { globals } = session;
          const input = yield* parseInput(
            PUBLIC_TOOLS.audit_catalog.inputSchema,
            mergeRequest(
              {
                destinations: [session.destination],
                currency: session.currencyExplicit
                  ? session.currency
                  : undefined,
                currentSupplier: values.current,
                salesChannel: values.on,
                shopLocation: values.shopIn,
              },
              file.fields,
              {
                items,
                destinations:
                  globals.to === undefined
                    ? undefined
                    : yield* parseDestinations(globals.to, session.destination),
                currency:
                  globals.currency === undefined ? undefined : session.currency,
                currentSupplier: Option.isSome(config.from)
                  ? values.current
                  : undefined,
                pricingTier: Option.getOrUndefined(config.plan),
                salesChannel: Option.isSome(config.on) ? values.on : undefined,
                shopLocation: Option.isSome(config.shopIn)
                  ? values.shopIn
                  : undefined,
                targetMargin: Option.isSome(config.margin)
                  ? yield* parseAmount("--margin", config.margin.value)
                  : undefined,
              }
            )
          );
          const reply = yield* session.api.call("audit_catalog", input);
          yield* present(session, reply, auditOk, data =>
            renderAudit(session, data)
          );
        }),
      { multiTo: true }
    )
).pipe(
  Command.withDescription(
    "Price a whole shop across countries in one call: the price to charge for your margin, or what each product saves against your current supplier."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark audit --item bella-canvas-3001 --item gildan-5000 --from printful --to US,GB",
    },
    {
      command:
        "podbenchmark audit --file items.json --to US,GB,DE --margin 35 --on shopify --shop-in US",
    },
  ])
);

type AuditRow = AuditOutput["items"][number]["byDestination"][number];

function priceCells(
  id: string,
  { destination, currency, pricing }: AuditRow,
  forMargin: boolean
): string[] {
  const { pick, backup, currentPrice, note } = pricing ?? {};
  const now = pick?.atCurrentPrice;
  const vat = pick?.vat && (pick.vat.status === "after_vat" ? " after VAT" : " before VAT");
  const backupFigure = backup && (forMargin ? backup.sellingPrice : backup.keep);
  return [
    id,
    destination,
    pick?.supplier ?? note ?? "No selling price given",
    money(pick?.cost ?? null, currency),
    money(pick?.sellingPrice ?? null, currency),
    pick ? `${money(pick.keep, currency)}${vat ?? ""}` : "-",
    now && currentPrice != null
      ? `${money(currentPrice, currency)} keeps ${Math.round(now.margin * 1000) / 10}%${now.reachesTarget ? "" : ", too low"}`
      : "-",
    backup ? `${backup.supplier} ${money(backupFigure ?? null, currency)}` : "-",
    pick?.link ?? "",
  ];
}

function renderPrices(
  { style }: Session,
  { items, pricing }: AuditOutput & { pricing: NonNullable<AuditOutput["pricing"]> }
): string {
  const forMargin = pricing.targetMargin !== null;
  const unpriced = items.filter(item => item.status !== "resolved");
  return [
    ...pricing.answer,
    "",
    renderTable(
      [
        { header: "ID" },
        { header: "TO" },
        { header: "SUPPLIER" },
        { header: "COST", align: "right" },
        { header: forMargin ? "CHARGE" : "PRICE", align: "right" },
        { header: "KEEP", align: "right" },
        { header: "NOW" },
        { header: "BACKUP" },
        { header: "LINK" },
      ],
      items
        .filter(item => item.status === "resolved")
        .flatMap(item =>
          item.byDestination.map(row => ({
            cells: priceCells(item.id, row, forMargin),
          }))
        ),
      style.dim
    ),
    ...(unpriced.length > 0
      ? [
          "",
          style.bold("Not priced"),
          ...unpriced.map(item => `  ${item.id}: ${item.note ?? item.status}`),
        ]
      : []),
  ].join("\n");
}

function renderAudit(session: Session, data: AuditOutput): string {
  const { style } = session;
  if (data.pricing)
    return renderPrices(session, { ...data, pricing: data.pricing });
  const { summary } = data;
  const lines = [
    style.bold(
      `Catalog audit: ${summary.resolvedItems}/${data.limits.requestedItems} resolved, ${summary.comparablePairs} comparable pairs, ${summary.skippedOrUnknownPairs} skipped/unknown`
    ),
  ];

  for (const cur of summary.byCurrency) {
    lines.push("", style.bold(`Summary (${cur.currency})`));
    if (cur.singleSupplierBest) {
      lines.push(
        `  Single supplier best: ${supplierName(cur.singleSupplierBest.supplierId)} (${cur.singleSupplierBest.coveredPairs} pairs, monthly cost ${money(cur.singleSupplierBest.totalMonthlyCost, cur.currency)}, savings ${money(cur.singleSupplierBest.monthlySavingsVsCurrent, cur.currency)})`
      );
    }
    const splitSummary = cur.regionalSplitBest.byDestination
      .map(
        row =>
          `${row.destination}: ${row.supplierId ? supplierName(row.supplierId) : "n/a"}`
      )
      .join(", ");
    lines.push(
      `  Regional split best: ${splitSummary} (monthly savings ${money(cur.regionalSplitBest.totalMonthlySavingsVsCurrent, cur.currency)})`
    );
    if (cur.splitAdvantageMonthly !== null) {
      lines.push(
        `  Split advantage vs single: ${money(cur.splitAdvantageMonthly, cur.currency)}/mo`
      );
    }
  }

  if (summary.topSwitches.length > 0) {
    lines.push(
      "",
      style.bold("Top switches"),
      renderTable(
        [
          { header: "ITEM" },
          { header: "DEST" },
          { header: "SWITCH" },
          { header: "SAVE/UNIT", align: "right" },
          { header: "SAVE/MO", align: "right" },
        ],
        summary.topSwitches.map(row => ({
          cells: [
            row.itemId,
            row.destination,
            `${supplierName(row.fromSupplier)} -> ${supplierName(row.toSupplier)}`,
            money(row.savingsPerUnit, row.currency),
            money(row.monthlySavings, row.currency),
          ],
        })),
        style.dim
      )
    );
  }

  lines.push(
    "",
    style.bold("Items"),
    renderTable(
      [
        { header: "ID" },
        { header: "STATUS" },
        { header: "PRODUCT", maxWidth: 28 },
        { header: "DESTINATIONS" },
      ],
      data.items.map(item => ({
        cells: [
          item.id,
          item.status,
          item.productName ?? item.canonicalProductId ?? "-",
          item.byDestination
            .map(row =>
              row.bestSupplierId
                ? `${row.destination}: ${supplierName(row.bestSupplierId)} ${money(row.bestSupplierTotal, row.currency)}`
                : `${row.destination}: n/a`
            )
            .join(", "),
        ],
      })),
      style.dim
    ),
    "",
    data.url
  );
  return lines.join("\n");
}
