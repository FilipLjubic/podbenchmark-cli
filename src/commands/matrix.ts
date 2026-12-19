import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { z } from "zod";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { usageFailure, type CliFailure } from "../failure";
import { parseInput } from "../input";
import { money } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import { DESTINATION_CURRENCY } from "../settings";
import {
  looseRecordSchema,
  parseDestinations,
  parseKeyValuePairs,
  readJsonInput,
} from "../wave1-input";

const matrixOk = PUBLIC_TOOLS.compare_options.outputSchema.options[0];
type MatrixOutput = z.output<typeof matrixOk>;

type RawSelection = {
  destination?: string;
  currency?: string;
  optionKey?: string;
  choices?: Record<string, string>;
  label?: string;
};

const selectionFileItemSchema = z.object({
  destination: z.string().optional(),
  currency: z.string().optional(),
  optionKey: z.string().optional(),
  choices: z.record(z.string(), z.string()).optional(),
  label: z.string().optional(),
});

const matrixFileSchema = z.object({
  canonicalProductId: z.string().optional(),
  selections: z.array(selectionFileItemSchema),
  pricingTier: z.string().optional(),
});

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

function parseSelectionFlag(
  entry: string
): Effect.Effect<RawSelection, CliFailure> {
  const trimmed = entry.trim();
  if (trimmed.startsWith("{")) {
    return Effect.try({
      try: (): unknown => JSON.parse(trimmed),
      catch: () => usageFailure(`--select JSON is invalid: ${entry}`),
    }).pipe(
      Effect.flatMap(value => {
        const parsed = selectionFileItemSchema.safeParse(value);
        return parsed.success
          ? Effect.succeed(parsed.data)
          : Effect.fail(
              usageFailure(
                `--select JSON is invalid: ${parsed.error.issues[0]?.message ?? "bad selection"}`
              )
            );
      })
    );
  }
  const parts = trimmed.split(",").filter(part => part.trim() !== "");
  return parseKeyValuePairs(parts, "--select").pipe(
    Effect.map(pairs => {
      let destination: string | undefined;
      let currency: string | undefined;
      let optionKey: string | undefined;
      let label: string | undefined;
      const choices: Record<string, string> = {};
      for (const [key, value] of Object.entries(pairs)) {
        if (key === "to" || key === "destination") destination = value.toUpperCase();
        else if (key === "currency") currency = value.toUpperCase();
        else if (key === "option" || key === "optionKey") optionKey = value;
        else if (key === "label") label = value;
        else choices[key] = value;
      }
      return {
        ...(destination ? { destination } : {}),
        ...(currency ? { currency } : {}),
        ...(optionKey ? { optionKey } : {}),
        ...(label ? { label } : {}),
        ...(Object.keys(choices).length > 0 ? { choices } : {}),
      };
    })
  );
}

export const matrixCommand = Command.make(
  "matrix",
  {
    product: Argument.String("product").pipe(
      Argument.withDescription("Product id from search.")
    ),
    select: repeatedText(
      "select",
      "Selection as key=val,key=val (optionally with to=, currency=, option=, label=) or JSON."
    ),
    file: optionalText(
      "file",
      "JSON file path (or - for stdin) with selections array or full compare_options body."
    ),
    plan: optionalText("plan", "Pricing plan: base, tier1 or tier2."),
  },
  config =>
    withSession(
      session =>
        Effect.gen(function* () {
          const filePath = Option.getOrUndefined(config.file);
          const jsonPayload = yield* readJsonInput(filePath, false);
          let fileSelections: RawSelection[] = [];
          let filePlan: string | undefined;
          if (jsonPayload !== undefined) {
            if (Array.isArray(jsonPayload)) {
              for (const item of jsonPayload) {
                const parsed = selectionFileItemSchema.safeParse(
                  looseRecordSchema.safeParse(item).success ? item : {}
                );
                if (!parsed.success) {
                  return yield* usageFailure(
                    `Invalid selection JSON: ${parsed.error.issues[0]?.message ?? "bad item"}`
                  );
                }
                fileSelections.push(parsed.data);
              }
            } else {
              const parsed = matrixFileSchema.safeParse(jsonPayload);
              if (!parsed.success) {
                return yield* usageFailure(
                  `Invalid matrix JSON: ${parsed.error.issues[0]?.message ?? "expected selections array"}`
                );
              }
              fileSelections = parsed.data.selections;
              filePlan = parsed.data.pricingTier;
            }
          }

          const flagSelections = yield* Effect.forEach(
            config.select,
            parseSelectionFlag
          );
          const rawSelections = [...fileSelections, ...flagSelections];
          if (rawSelections.length === 0) {
            return yield* usageFailure(
              "matrix needs at least one --select entry or --file.",
              "Example: npx podbenchmark matrix bella-canvas-3001 --select size=m,color=black --select size=l,color=black --to US,GB"
            );
          }

          const destinations = yield* parseDestinations(
            session.globals.to,
            session.destination
          );
          const selections = rawSelections.flatMap(sel => {
            if (sel.destination !== undefined) {
              const dest = sel.destination.toUpperCase();
              const defaultCur = Object.entries(DESTINATION_CURRENCY).find(
                ([code]) => code === dest
              )?.[1];
              return [
                {
                  destination: dest,
                  currency:
                    sel.currency ??
                    (session.currencyExplicit
                      ? session.currency
                      : (defaultCur ?? session.currency)),
                  ...(sel.optionKey ? { optionKey: sel.optionKey } : {}),
                  ...(sel.choices ? { choices: sel.choices } : {}),
                  ...(sel.label ? { label: sel.label } : {}),
                },
              ];
            }
            return destinations.map(destination => ({
              destination,
              currency:
                sel.currency ??
                (session.currencyExplicit
                  ? session.currency
                  : DESTINATION_CURRENCY[destination]),
              ...(sel.optionKey ? { optionKey: sel.optionKey } : {}),
              ...(sel.choices ? { choices: sel.choices } : {}),
              ...(sel.label ? { label: sel.label } : {}),
            }));
          });

          const input = yield* parseInput(
            PUBLIC_TOOLS.compare_options.inputSchema,
            {
              canonicalProductId: config.product,
              selections,
              pricingTier: Option.getOrUndefined(config.plan) ?? filePlan,
            }
          );
          const reply = yield* session.api.call("compare_options", input);
          yield* present(session, reply, matrixOk, data =>
            renderMatrix(session, data)
          );
        }),
      { multiTo: true }
    )
).pipe(
  Command.withDescription(
    "Compare several sizes, colors or destinations of one product in one matrix."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark matrix bella-canvas-3001 --select size=m,color=black --select size=l,color=black --to US,GB",
    },
    {
      command:
        "podbenchmark matrix bella-canvas-3001 --select to=DE,currency=EUR,label=EU-M,size=m,color=black",
    },
  ])
);

function renderMatrix(session: Session, data: MatrixOutput): string {
  const { style } = session;
  const lines = [
    style.bold(`${data.product.name} (${data.pricingTier} tier)`),
    "",
    renderTable(
      [
        { header: "ROW", maxWidth: 26 },
        { header: "DEST" },
        ...data.suppliers.map(supplier => ({
          header: supplier.name.toUpperCase(),
          align: "right" as const,
        })),
      ],
      data.rows.map(row => ({
        cells: [
          row.label,
          row.destination,
          ...data.suppliers.map((_, idx) => {
            const cell = row.cells[idx];
            if (!cell || !cell.available) return "-";
            const amount = money(cell.total ?? cell.delivered, row.currency);
            return cell.cheapest ? `${amount}*` : amount;
          }),
        ],
      })),
      style.dim
    ),
  ];

  const errors = data.rows.filter(row => row.error !== null);
  if (errors.length > 0) {
    lines.push(
      "",
      ...errors.map(row => style.dim(`${row.label} (${row.destination}): ${row.error}`))
    );
  }
  lines.push("", style.dim(`* lowest total in row. ${data.priceContext}`), data.product.url);
  return lines.join("\n");
}
