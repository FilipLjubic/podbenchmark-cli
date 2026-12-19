import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { z } from "zod";
import {
  PRINTIFY_PROVIDER_SORT_KEYS,
  PUBLIC_TOOLS,
} from "shared/public-api/tools";
import { parseInput } from "../input";
import { DESTINATION_NAMES, money, readableDay } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import { formatDayRange } from "../wave1-input";

const printifyProvidersOk =
  PUBLIC_TOOLS.compare_printify_providers.outputSchema.options[0];
type PrintifyProvidersOutput = z.output<typeof printifyProvidersOk>;

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

export const printifyProvidersCommand = Command.make(
  "printify-providers",
  {
    provider: repeatedText(
      "provider",
      "Filter to a specific Printify provider id or name (repeatable, up to 10)."
    ),
    category: optionalText(
      "category",
      "Filter to a product category slug such as t-shirts or hoodies."
    ),
    technology: optionalText(
      "technology",
      "Filter to a print technology such as dtg, embroidery or sublimation."
    ),
    noChoice: Flag.Boolean("no-choice").pipe(
      Flag.withDescription("Exclude the Printify Choice routing program."),
      Flag.withDefault(false)
    ),
    sort: optionalText(
      "sort",
      `Sort order: ${PRINTIFY_PROVIDER_SORT_KEYS.join(", ")} (default score).`
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const input = yield* parseInput(
          PUBLIC_TOOLS.compare_printify_providers.inputSchema,
          {
            destination: session.destination,
            providerIds:
              config.provider.length > 0 ? [...config.provider] : undefined,
            category: Option.getOrUndefined(config.category),
            technology: Option.getOrUndefined(config.technology),
            includeChoice: !config.noChoice,
            sortBy: Option.getOrUndefined(config.sort),
            limit: session.globals.limit,
          }
        );
        const reply = yield* session.api.call(
          "compare_printify_providers",
          input
        );
        yield* present(session, reply, printifyProvidersOk, data =>
          renderPrintifyProviders(session, data)
        );
      })
    )
).pipe(
  Command.withDescription(
    "Compare Printify print providers by performance score, shipping, delivery days, stock, cheapest share, quality notes and retired aliases."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark printify-providers --to US --category t-shirts --sort cheapest",
    },
    {
      command:
        "podbenchmark printify-providers --to GB --provider monster-digital --provider swiftpod --no-choice",
    },
  ])
);

function formatShare(share: number | null): string {
  if (share === null) return "-";
  return `${Math.round(share * 100)}%`;
}

function formatScore(score: PrintifyProvidersOutput["providers"][number]["score"]): string {
  if (!score) return "-";
  const value = Number.isInteger(score.overall)
    ? `${score.overall}.0`
    : score.overall.toFixed(1);
  return `${value}/10`;
}

function renderPrintifyProviders(
  session: Session,
  data: PrintifyProvidersOutput
): string {
  const { style } = session;
  const checked = readableDay(data.checkedAt);
  const lines = [
    style.bold(
      `Printify providers for ${DESTINATION_NAMES[data.destination]}${checked ? ` (checked ${checked})` : ""}`
    ),
  ];

  if (data.providers.length === 0) {
    lines.push("", "No Printify providers matched.");
  } else {
    lines.push(
      "",
      renderTable(
        [
          { header: "PROVIDER", maxWidth: 30 },
          { header: "COUNTRY" },
          { header: "SCORE", align: "right" },
          { header: "STOCK", align: "right" },
          { header: "CHEAPEST", align: "right" },
          { header: "SHIPPING", align: "right" },
          { header: "DELIVERY" },
          { header: "STATUS" },
        ],
        data.providers.map(provider => {
          const name = provider.isRoutingProgram
            ? `${provider.name} (routing)`
            : provider.name;
          const shipping =
            provider.shipping !== null && provider.currency !== null
              ? money(provider.shipping, provider.currency)
              : "-";
          const delivery = provider.deliveryDays
            ? formatDayRange(
                provider.deliveryDays.min,
                provider.deliveryDays.max
              )
            : "-";
          return {
            cells: [
              name,
              provider.country ?? "-",
              formatScore(provider.score),
              formatShare(provider.inStockShare),
              formatShare(provider.cheapestShare),
              shipping,
              delivery,
              provider.status,
            ],
          };
        }),
        style.dim
      )
    );

    const anyScored = data.providers.some(provider => provider.score !== null);
    if (anyScored) {
      lines.push(
        style.dim("Scores: Printify Performance Score (0-10).")
      );
    }

    const withQualityNotes = data.providers.filter(
      provider => provider.qualityNotes.length > 0
    );
    if (withQualityNotes.length > 0) {
      lines.push("", style.bold("Quality notes"));
      for (const provider of withQualityNotes) {
        lines.push(`  ${provider.name}: ${provider.qualityNotes.join(" ")}`);
      }
    }
  }

  if (data.retiredAliases.length > 0) {
    lines.push("", style.bold("Retired aliases"));
    for (const alias of data.retiredAliases) {
      const replacement = alias.replacementProviderId
        ? ` -> ${alias.replacementProviderId}`
        : "";
      lines.push(
        `  ${alias.requested} (${alias.legacyName}, retired${replacement}): ${alias.note}`
      );
    }
  }

  if (data.heldProviders.length > 0) {
    lines.push("", style.bold("Held providers"));
    for (const held of data.heldProviders) {
      lines.push(`  ${held.name} (${held.providerId}): ${held.reason}`);
    }
  }

  const hasRoutingProgram = data.providers.some(
    provider => provider.isRoutingProgram
  );
  if (hasRoutingProgram) {
    lines.push(
      "",
      style.dim(
        "Routing note: Printify Choice is a routing program, not a fixed facility."
      )
    );
  }

  if (data.caveats.length > 0) {
    lines.push(
      ...(hasRoutingProgram ? [] : [""]),
      ...data.caveats.map(note => style.dim(`Note: ${note}`))
    );
  }

  lines.push("", data.url);
  return lines.join("\n");
}
