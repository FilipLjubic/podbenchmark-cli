import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { z } from "zod";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { usageFailure } from "../failure";
import { parseInput } from "../input";
import { money, supplierName } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import { currencyFor } from "../settings";
import {
  formatDayRange,
  parseDestinations,
  parseKeyValuePairs,
} from "../wave1-input";

const fallbackOk = PUBLIC_TOOLS.find_fallback_supplier.outputSchema.options[0];
type FallbackOutput = z.output<typeof fallbackOk>;

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

export const fallbackCommand = Command.make(
  "fallback",
  {
    product: Argument.String("product").pipe(
      Argument.withDescription("Optional product id from search."),
      Argument.optional
    ),
    url: optionalText("url", "Supplier product URL to match without fetching."),
    query: optionalText(
      "query",
      "Product search text when the product id is unknown."
    ),
    from: optionalText(
      "from",
      "Current supplier id you need backup options for."
    ),
    currentProvider: optionalText(
      "current-provider",
      "Current print provider name or id for a marketplace."
    ),
    choice: repeatedText(
      "choice",
      "Configuration pair as key=val (repeatable, e.g. --choice size=m)."
    ),
    option: optionalText("option", "Exact option key from options."),
    plan: optionalText("plan", "Pricing plan: base, tier1 or tier2."),
    on: optionalText(
      "on",
      "Where you sell: etsy, shopify, woocommerce or tiktok-shop."
    ),
    similar: Flag.Boolean("similar").pipe(
      Flag.withDescription(
        "Always list similar products (default: only when no good backup exists)."
      ),
      Flag.withDefault(false)
    ),
    noRisks: Flag.Boolean("no-risks").pipe(
      Flag.withDescription("Omit dated quality risk summaries."),
      Flag.withDefault(false)
    ),
    width: Flag.Finite("width").pipe(
      Flag.withDescription("Artwork width in the selected unit."),
      Flag.optional
    ),
    height: Flag.Finite("height").pipe(
      Flag.withDescription("Artwork height in the selected unit."),
      Flag.optional
    ),
    unit: optionalText("unit", "Artwork unit: in, cm or mm (default cm)."),
    pixelWidth: Flag.Int("pixel-width").pipe(
      Flag.withDescription("Original artwork file width in pixels."),
      Flag.optional
    ),
    pixelHeight: Flag.Int("pixel-height").pipe(
      Flag.withDescription("Original artwork file height in pixels."),
      Flag.optional
    ),
    method: optionalText("method", "Artwork print method, such as dtg."),
    placement: optionalText("placement", "Artwork placement, such as front."),
  },
  config =>
    withSession(
      session =>
        Effect.gen(function* () {
          const settings = yield* session.settings({
            current: Option.getOrUndefined(config.from),
            on: Option.getOrUndefined(config.on),
          });
          const currentSupplier = settings.values.current;
          if (!currentSupplier) {
            return yield* usageFailure(
              "fallback needs --from <supplier> (or a saved current supplier in config).",
              "Example: npx podbenchmark fallback bella-canvas-3001 --from printful --to US,GB"
            );
          }
          const destinations = yield* parseDestinations(
            session.globals.to,
            session.destination
          );
          const choices =
            config.choice.length > 0
              ? yield* parseKeyValuePairs(config.choice, "--choice")
              : undefined;
          const optionKey = Option.getOrUndefined(config.option);
          if (choices && optionKey !== undefined) {
            return yield* usageFailure(
              "Use --option or --choice, not both."
            );
          }
          const width = Option.getOrUndefined(config.width);
          const height = Option.getOrUndefined(config.height);
          const pixelWidth = Option.getOrUndefined(config.pixelWidth);
          const pixelHeight = Option.getOrUndefined(config.pixelHeight);
          const unit = Option.getOrUndefined(config.unit);
          const method = Option.getOrUndefined(config.method);
          const placement = Option.getOrUndefined(config.placement);
          const hasDesign =
            width !== undefined ||
            height !== undefined ||
            pixelWidth !== undefined ||
            pixelHeight !== undefined ||
            unit !== undefined ||
            method !== undefined ||
            placement !== undefined;
          const design = hasDesign
            ? {
                width,
                height,
                unit: unit ?? "cm",
                ...(pixelWidth !== undefined || pixelHeight !== undefined
                  ? { filePixels: { width: pixelWidth, height: pixelHeight } }
                  : {}),
                ...(method !== undefined ? { method } : {}),
                ...(placement !== undefined ? { placement } : {}),
              }
            : undefined;
          const currency = session.currencyExplicit
            ? session.currency
            : destinations.length === 1 && destinations[0]
              ? currencyFor(destinations[0])
              : undefined;
          const input = yield* parseInput(
            PUBLIC_TOOLS.find_fallback_supplier.inputSchema,
            {
              canonicalProductId: Option.getOrUndefined(config.product),
              supplierUrl: Option.getOrUndefined(config.url),
              query: Option.getOrUndefined(config.query),
              currentSupplier,
              currentProvider: Option.getOrUndefined(config.currentProvider),
              destinations,
              currency,
              choices,
              optionKey,
              pricingTier: Option.getOrUndefined(config.plan),
              design,
              salesChannel: settings.values.on,
              includeSimilarBlanks: config.similar || undefined,
              includeQualityRisks: !config.noRisks,
              limit: session.globals.limit,
            }
          );
          const reply = yield* session.api.call(
            "find_fallback_supplier",
            input
          );
          yield* present(session, reply, fallbackOk, data =>
            renderFallback(session, data)
          );
        }),
      { multiTo: true }
    )
).pipe(
  Command.withDescription(
    "Find backup POD suppliers across 1 to 5 destinations with cost and delivery deltas, artwork fit, similar blanks and switching risks."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark fallback bella-canvas-3001 --from printful --to US,GB --choice size=m --choice color=black",
    },
    {
      command:
        "podbenchmark fallback --query 'gildan 5000' --from printify --to US --similar",
    },
  ])
);

function formatDelta(amount: number | null, currency: string): string {
  if (amount === null) return "-";
  const sign = amount > 0 ? "+" : "";
  return `${sign}${money(amount, currency)}`;
}

function renderFallback(session: Session, data: FallbackOutput): string {
  const { style } = session;
  const heading = data.product
    ? `${data.product.name}${data.product.optionLabel ? ` (${data.product.optionLabel})` : ""}`
    : `Supplier fallback for ${data.currentSupplier.name}`;
  const lines = [style.bold(heading)];
  const currentSummary = data.currentSupplier.destinations
    .map(row =>
      `${row.destination}: ${row.available ? money(row.billedTotal ?? row.delivered, row.currency) : "unavailable"} (${formatDayRange(row.deliveryDaysMin, row.deliveryDaysMax)})`
    )
    .join(" | ");
  lines.push(
    `Current: ${data.currentSupplier.name}${data.currentSupplier.provider ? ` via ${data.currentSupplier.provider}` : ""} | ${currentSummary}`
  );

  if (data.backups.length === 0) {
    lines.push("", "No backup suppliers matched.");
  } else {
    const destCount = data.currentSupplier.destinations.length;
    lines.push(
      "",
      renderTable(
        [
          { header: "SUPPLIER" },
          { header: "COVERED", align: "right" },
          { header: "BY DESTINATION" },
          { header: "FIT" },
          { header: "RISKS", align: "right" },
        ],
        data.backups.map(candidate => {
          const perDest = candidate.byDestination
            .map(row => {
              if (!row.available) return `${row.destination}: n/a`;
              const total = money(row.billedTotal ?? row.delivered, row.currency);
              const delta =
                row.costDelta !== null
                  ? ` (${formatDelta(row.costDelta, row.currency)})`
                  : "";
              return `${row.destination}: ${total}${delta}`;
            })
            .join(", ");
          const label = candidate.provider
            ? `${candidate.supplierName} via ${candidate.provider}`
            : candidate.supplierName;
          return {
            cells: [
              label,
              `${candidate.coverageCount}/${destCount}`,
              perDest,
              candidate.designFit?.status ?? "-",
              String(candidate.qualitySignals.length),
            ],
          };
        }),
        style.dim
      )
    );
  }

  if (data.similarBlanks.length > 0) {
    lines.push("", style.bold("Similar blanks (separate from exact matches)"));
    for (const blank of data.similarBlanks) {
      const top = blank.backups[0];
      lines.push(
        `  ${blank.name} (${blank.similarity})${top ? ` | top backup: ${supplierName(top.supplierId)}` : ""}`
      );
      if (blank.differences.length > 0) {
        lines.push(style.dim(`    Differs: ${blank.differences.join("; ")}`));
      }
    }
  }

  if (data.caveats.length > 0) {
    lines.push("", ...data.caveats.map(note => style.dim(`Note: ${note}`)));
  }
  lines.push("", data.url);
  return lines.join("\n");
}
