import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { z } from "zod";
import {
  ORDER_DEADLINE_SEASONS,
  PUBLIC_TOOLS,
} from "shared/public-api/tools";
import { parseInput } from "../input";
import { DESTINATION_NAMES, supplierName } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import { formatDayRange } from "../wave1-input";

const deadlinesOk = PUBLIC_TOOLS.check_order_deadlines.outputSchema.options[0];
type DeadlinesOutput = z.output<typeof deadlinesOk>;

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

export const deadlinesCommand = Command.make(
  "deadlines",
  {
    season: optionalText(
      "season",
      `Holiday season: ${ORDER_DEADLINE_SEASONS.join(", ")}.`
    ),
    targetDate: optionalText(
      "target-date",
      "Arrival target date in YYYY-MM-DD."
    ),
    orderDate: optionalText(
      "order-date",
      "Order placement date in YYYY-MM-DD (defaults to today UTC)."
    ),
    productGroup: optionalText(
      "product-group",
      "Product group such as apparel, wall-art or mugs."
    ),
    supplier: repeatedText(
      "supplier",
      "Only check this supplier id (repeatable)."
    ),
    noLag: Flag.Boolean("no-lag").pipe(
      Flag.withDescription("Omit observed handoff-lag caveats."),
      Flag.withDefault(false)
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const input = yield* parseInput(
          PUBLIC_TOOLS.check_order_deadlines.inputSchema,
          {
            destination: session.destination,
            season: Option.getOrUndefined(config.season),
            targetDate: Option.getOrUndefined(config.targetDate),
            orderDate: Option.getOrUndefined(config.orderDate),
            productGroup: Option.getOrUndefined(config.productGroup),
            supplierIds:
              config.supplier.length > 0
                ? config.supplier.map(id => id.toLowerCase())
                : undefined,
            includeObservedLag: !config.noLag,
          }
        );
        const reply = yield* session.api.call("check_order_deadlines", input);
        yield* present(session, reply, deadlinesOk, data =>
          renderDeadlines(session, data)
        );
      })
    )
).pipe(
  Command.withDescription(
    "Check holiday order cutoffs, Lunar New Year closures, arrival feasibility and handoff-lag notes."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark deadlines --to GB --season christmas-2026 --target-date 2026-12-20",
    },
    {
      command:
        "podbenchmark deadlines --to US --product-group apparel --supplier printful --supplier gelato",
    },
  ])
);

function renderDeadlines(session: Session, data: DeadlinesOutput): string {
  const { style } = session;
  const lines = [
    style.bold(
      `Order deadlines: ${data.season} for ${DESTINATION_NAMES[data.destination]} (order date ${data.orderDate}${data.targetDate ? `, target arrival ${data.targetDate}` : ""})`
    ),
  ];

  if (data.officialCutoffs.length > 0) {
    lines.push(
      "",
      style.bold("Published cutoffs"),
      renderTable(
        [
          { header: "SUPPLIER" },
          { header: "GROUP" },
          { header: "METHOD" },
          { header: "ORDER BY" },
          { header: "STATUS" },
          { header: "DAYS", align: "right" },
          { header: "NOTE", maxWidth: 32 },
        ],
        data.officialCutoffs.map(row => ({
          cells: [
            row.supplierName,
            row.productGroup,
            row.shippingMethod,
            row.orderByDate ?? "-",
            row.status,
            row.daysRemaining === null ? "-" : String(row.daysRemaining),
            row.regionNote ?? "-",
          ],
        })),
        style.dim
      )
    );
  }

  if (data.closures.length > 0) {
    lines.push(
      "",
      style.bold("Holiday closures"),
      renderTable(
        [
          { header: "SUPPLIER" },
          { header: "FROM" },
          { header: "TO" },
          { header: "IMPACT", maxWidth: 44 },
        ],
        data.closures.map(row => ({
          cells: [
            row.supplierName,
            row.closedFrom ?? "-",
            row.closedTo ?? "-",
            row.impactNote,
          ],
        })),
        style.dim
      )
    );
  }

  if (data.arrivalEstimates.length > 0) {
    lines.push(
      "",
      style.bold("Arrival estimates (normal delivery window, not holiday guarantee)"),
      renderTable(
        [
          { header: "SUPPLIER" },
          { header: "DELIVERY" },
          { header: "LATEST ORDER" },
          { header: "FEASIBLE" },
        ],
        data.arrivalEstimates.map(row => ({
          cells: [
            supplierName(row.supplierId),
            formatDayRange(row.deliveryDaysMin, row.deliveryDaysMax),
            row.latestOrderDateEstimate ?? "-",
            row.feasible,
          ],
        })),
        style.dim
      )
    );
  }

  if (data.lagCaveats.length > 0) {
    lines.push("", style.bold("Observed handoff-lag caveats"));
    for (const caveat of data.lagCaveats) {
      lines.push(
        `  ${supplierName(caveat.supplierId)}: ${caveat.note} (${caveat.source})`
      );
    }
  }

  if (data.notPublishedSuppliers.length > 0) {
    lines.push(
      "",
      style.dim(
        `No published cutoff: ${data.notPublishedSuppliers.map(supplierName).join(", ")}`
      )
    );
  }

  lines.push("", data.url);
  return lines.join("\n");
}
