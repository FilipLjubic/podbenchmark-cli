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
import { money, supplierName } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import {
  looseRecordSchema,
  parseDestinations,
  readJsonInput,
} from "../wave1-input";

const auditOk = PUBLIC_TOOLS.audit_catalog.outputSchema.options[0];
type AuditOutput = z.output<typeof auditOk>;
type AuditItemRaw = z.input<typeof auditCatalogItemInputSchema>;

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

const auditFileSchema = z.object({
  items: z.array(auditCatalogItemInputSchema),
  destinations: z.array(z.string()).optional(),
  currentSupplier: z.string().optional(),
  currency: z.string().optional(),
  pricingTier: z.string().optional(),
  salesChannel: z.string().optional(),
  shopLocation: z.string().optional(),
});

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
    plan: optionalText("plan", "Pricing plan: base, tier1 or tier2."),
    on: optionalText("on", "Sales channel: etsy, shopify, woocommerce or tiktok-shop."),
    shopIn: optionalText("shop-in", "Shop country code."),
  },
  config =>
    withSession(
      session =>
        Effect.gen(function* () {
          const filePath = Option.getOrUndefined(config.file);
          const jsonPayload = yield* readJsonInput(
            filePath,
            config.item.length === 0
          );
          const flagItems = yield* Effect.forEach(config.item, parseItemFlag);

          let fileItems: AuditItemRaw[] = [];
          let fileFields: Partial<z.infer<typeof auditFileSchema>> = {};
          if (jsonPayload !== undefined) {
            if (Array.isArray(jsonPayload)) {
              fileItems = yield* Effect.forEach(jsonPayload, item => {
                const parsedItem = looseRecordSchema.safeParse(item);
                return parseInput(
                  auditCatalogItemInputSchema,
                  parsedItem.success ? parsedItem.data : {}
                );
              });
            } else {
              const parsedFile = auditFileSchema.safeParse(jsonPayload);
              if (!parsedFile.success) {
                return yield* usageFailure(
                  `Invalid audit JSON: ${parsedFile.error.issues[0]?.message ?? "expected an items array or object with items."}`
                );
              }
              fileItems = parsedFile.data.items;
              fileFields = parsedFile.data;
            }
          }

          const items = [...fileItems, ...flagItems];
          if (items.length === 0) {
            return yield* usageFailure(
              "audit needs at least one product via --file, stdin JSON, or --item.",
              "Example: npx podbenchmark audit --item bella-canvas-3001 --from printful --to US,GB"
            );
          }

          const settings = yield* session.settings({
            current: Option.getOrUndefined(config.from),
            on: Option.getOrUndefined(config.on),
            shopIn: Option.getOrUndefined(config.shopIn),
          });
          const destinations =
            session.globals.to !== undefined
              ? yield* parseDestinations(
                  session.globals.to,
                  session.destination
                )
              : fileFields.destinations && fileFields.destinations.length > 0
                ? yield* parseDestinations(
                    fileFields.destinations.join(","),
                    session.destination
                  )
                : [session.destination];

          const currency = session.currencyExplicit
            ? session.currency
            : fileFields.currency;
          const currentSupplier = Option.isSome(config.from)
            ? settings.values.current
            : (fileFields.currentSupplier ?? settings.values.current);
          const salesChannel = Option.isSome(config.on)
            ? settings.values.on
            : (fileFields.salesChannel ?? settings.values.on);
          const shopLocation = Option.isSome(config.shopIn)
            ? settings.values.shopIn
            : (fileFields.shopLocation ?? settings.values.shopIn);

          const input = yield* parseInput(
            PUBLIC_TOOLS.audit_catalog.inputSchema,
            {
              items,
              destinations,
              currentSupplier,
              currency,
              pricingTier:
                Option.getOrUndefined(config.plan) ?? fileFields.pricingTier,
              salesChannel,
              shopLocation,
            }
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
    "Audit up to 25 products across destinations against your current supplier for per-SKU savings and split routing."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark audit --item bella-canvas-3001 --item gildan-5000 --from printful --to US,GB",
    },
    {
      command: "podbenchmark audit --file catalog.json --currency USD",
    },
  ])
);

function renderAudit(session: Session, data: AuditOutput): string {
  const { style } = session;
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
