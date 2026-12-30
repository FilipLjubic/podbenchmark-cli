import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import {
  countryName,
  pricedMarket,
  type PublicCountry,
} from "shared/public-api/countries";
import { usageFailure, type JsonValue } from "../failure";
import { parseInput } from "../input";
import {
  DESTINATION_NAMES,
  NPX,
  UNKNOWN,
  readableDay,
  money,
  supplierName,
} from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import { z } from "zod";
import { formatSupplierList } from "shared/kernel/suppliers";
import type { SellerAnswerTopic } from "shared/suppliers/seller-answer-topics";

const suppliersOk = PUBLIC_TOOLS.list_suppliers.outputSchema.options[0];
const supplierOk = PUBLIC_TOOLS.get_supplier.outputSchema.options[0];
const pricesOk = PUBLIC_TOOLS.get_supplier_prices.outputSchema.options[0];
const guideOk = PUBLIC_TOOLS.supplier_guide.outputSchema.options[0];

const answerSchema = z.record(z.string(), z.json());

const some = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

export const suppliersCommand = Command.make(
  "suppliers",
  {
    words: Argument.String("words").pipe(
      Argument.withDescription("Words to find a supplier."),
      Argument.variadic()
    ),
    sort: some("sort", "Order: name (default), or reviews for the best seller reviews first."),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const input = yield* parseInput(
          PUBLIC_TOOLS.list_suppliers.inputSchema,
          {
            query: config.words.join(" "),
            sort: Option.getOrUndefined(config.sort),
            limit: session.globals.limit,
            offset: session.globals.offset,
          }
        );
        const reply = yield* session.api.call("list_suppliers", input);
        yield* present(session, reply, suppliersOk, data => {
          const { style } = session;
          if (data.suppliers.length === 0)
            return "No supplier matches those words.";
          return [
            style.bold(`Suppliers · ${data.totalCount}`),
            "",
            renderTable(
              [
                { header: "ID" },
                { header: "NAME" },
                { header: "TYPE" },
                { header: "WEBSITE" },
              ],
              data.suppliers.map(supplier => ({
                cells: [
                  supplier.id,
                  supplier.name,
                  supplier.type ?? UNKNOWN,
                  supplier.website,
                ],
              })),
              style.dim
            ),
            "",
            style.dim(
              `next: ${NPX} supplier ${data.suppliers[0]?.id ?? "printful"}`
            ),
          ].join("\n");
        });
      })
    )
).pipe(Command.withDescription("List the suppliers POD Benchmark compares."));

function parseWithin(text: string) {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(%?)\s*$/.exec(text);
  if (!match) {
    return Effect.fail(
      usageFailure(
        `--within ${JSON.stringify(text)} is not an amount.`,
        "Use 1 for one dollar, or 5% for five percent."
      )
    );
  }
  const value = Number(match[1]);
  return Effect.succeed(
    match[2] === "%"
      ? ({ kind: "percent", percent: value } as const)
      : ({ kind: "amount", amount: value } as const)
  );
}

export const supplierCommand = Command.make(
  "supplier",
  {
    supplier: Argument.String("supplier").pipe(
      Argument.withDescription(
        `${formatSupplierList("or", "ids")}.`
      )
    ),
    facts: Flag.Boolean("facts").pipe(
      Flag.withDescription(
        "Plans, fees, branding and who handles what (the default)."
      ),
      Flag.withDefault(false)
    ),
    about: some(
      "about",
      "Every checked detail on one topic: tax, eu_production, moving_listings or agent_access."
    ),
    locations: Flag.Boolean("locations").pipe(
      Flag.withDescription("Where it reports printing."),
      Flag.withDefault(false)
    ),
    providers: Flag.Boolean("providers").pipe(
      Flag.withDescription("A marketplace's print providers."),
      Flag.withDefault(false)
    ),
    signals: Flag.Boolean("signals").pipe(
      Flag.withDescription(
        "Dated non-verbatim quality and operating signals."
      ),
      Flag.withDefault(false)
    ),
    country: some(
      "country",
      "Only production locations in this country, such as US."
    ),
    provider: some("provider", "Only this print provider."),
    prices: Flag.Boolean("prices").pipe(
      Flag.withDescription(
        "Show where this supplier is cheapest instead of its facts."
      ),
      Flag.withDefault(false)
    ),
    vs: some("vs", "With --prices: compare against this one supplier."),
    category: some("category", "With --prices: only this category."),
    within: some(
      "within",
      "With --prices: what counts as near-cheapest: 1 or 5%."
    ),
    search: some(
      "search",
      "With --prices: only products matching these words."
    ),
    plan: some("plan", "With --prices: base, tier1 or tier2."),
  },
  config =>
    withSession(session =>
      wantsPrices(config)
        ? pricesProgram(session, config)
        : factsProgram(session, config)
    )
).pipe(
  Command.withDescription(
    "How a supplier works (plans, fees, branding, where it prints), or with --prices where it is cheapest."
  ),
  Command.withExamples([
    { command: "podbenchmark supplier printful" },
    { command: "podbenchmark supplier printify --about tax" },
    { command: "podbenchmark supplier printify --locations --country US" },
    { command: "podbenchmark supplier printify --prices --vs printful" },
  ])
);

const wantsPrices = (config: SupplierConfig) =>
  config.prices ||
  [
    config.vs,
    config.category,
    config.within,
    config.search,
    config.plan,
  ].some(Option.isSome);

interface SupplierConfig {
  supplier: string;
  prices: boolean;
  facts: boolean;
  about: Option.Option<string>;
  locations: boolean;
  providers: boolean;
  signals: boolean;
  country: Option.Option<string>;
  provider: Option.Option<string>;
  vs: Option.Option<string>;
  category: Option.Option<string>;
  within: Option.Option<string>;
  search: Option.Option<string>;
  plan: Option.Option<string>;
}

function factsProgram(session: Session, config: SupplierConfig) {
  return Effect.gen(function* () {
    const include = [
      ...(config.facts ||
      (Option.isNone(config.about) &&
        !config.locations &&
        !config.providers &&
        !config.signals)
        ? ["facts"]
        : []),
      ...Option.toArray(config.about),
      ...(config.locations ? ["locations"] : []),
      ...(config.providers ? ["providers"] : []),
      ...(config.signals ? ["seller_signals"] : []),
    ];
    const input = yield* parseInput(PUBLIC_TOOLS.get_supplier.inputSchema, {
      supplierId: config.supplier.toLowerCase(),
      include,
      country: Option.getOrUndefined(config.country)?.toUpperCase(),
      provider: Option.getOrUndefined(config.provider),
      limit: session.globals.limit,
      offset: session.globals.offset,
    });
    const reply = yield* session.api.call("get_supplier", input);
    yield* present(session, reply, supplierOk, data =>
      renderSupplier(session, data)
    );
  });
}

type SupplierOutput = z.output<typeof supplierOk>;

const ANSWER_LABELS = {
  tax: "Tax",
  eu_production: "Prints in the EU",
  moving_listings: "Moving a live listing",
  agent_access: "AI assistants",
} as const satisfies Record<SellerAnswerTopic, string>;

function renderSupplier(session: Session, data: SupplierOutput) {
  const { style } = session;
  const lines = [
    style.bold(
      [data.supplier.name, data.supplier.type, data.supplier.website]
        .filter(Boolean)
        .join(" · ")
    ),
  ];
  if (data.signupUrl) lines.push(data.signupUrl);
  if (data.affiliateDisclosure) lines.push(style.dim(data.affiliateDisclosure));
  if (data.introduction) lines.push("", data.introduction);
  if (data.activeListingCount !== null) {
    lines.push("", `Active listings  ${data.activeListingCount}`);
  }
  if (data.summary.length > 0 && data.facts) {
    lines.push("");
    const width = Math.max(...data.summary.map(item => item.label.length));
    for (const item of data.summary) {
      lines.push(
        `${style.cyan(item.label.padEnd(width))}  ${item.value}${item.detail ? style.dim(` · ${item.detail}`) : ""}`
      );
    }
  }
  if (data.sellerAnswers) {
    const { answers, taxNote, warning } = data.sellerAnswers;
    if (warning)
      lines.push("", style.yellow(warning.text), style.dim(`  ${warning.source}`));
    lines.push("");
    for (const answer of answers) {
      lines.push(
        `${style.cyan(ANSWER_LABELS[answer.topic])}  ${answer.text}`,
        style.dim(
          `  ${answer.checked ? `checked ${readableDay(answer.checked)}` : UNKNOWN}${answer.source ? ` · ${answer.source}` : ""}`
        )
      );
      for (const detail of answer.details)
        lines.push(
          `  • ${detail.label}: ${detail.value}${detail.note ? style.dim(` · ${detail.note}`) : ""}`
        );
    }
    if (taxNote) lines.push(style.dim(taxNote));
  }
  if (data.facts) {
    lines.push(
      "",
      style.bold(
        `Facts (${data.facts.items.length} of ${data.facts.totalCount})`
      )
    );
    for (const fact of data.facts.items) {
      const checked = readableDay(fact.checked);
      lines.push(
        `• ${fact.title}${fact.text ? ` - ${fact.text}` : ""}`,
        style.dim(
          `  ${fact.status}${checked ? ` · verified ${checked}` : ""}${fact.source ? ` · ${fact.source}` : ""}`
        )
      );
    }
    if (data.facts.nextOffset !== null) {
      lines.push(style.dim(`More facts: --offset ${data.facts.nextOffset}`));
    }
  }
  if (data.locations) {
    const checked = readableDay(data.locations.checkedAt);
    lines.push(
      "",
      style.bold(
        `Where it reports printing (${data.locations.totalCount}${checked ? `, checked ${checked}` : ""})`
      ),
      data.locations.countries
        .map(country => `${country.countryName} ${country.locationCount}`)
        .join(" · ")
    );
    for (const place of data.locations.items) {
      lines.push(
        `  ${place.label}, ${place.countryCode}${place.provider ? style.dim(` · ${place.provider}`) : ""}`
      );
    }
    if (data.locations.nextOffset !== null) {
      lines.push(style.dim(`More: --offset ${data.locations.nextOffset}`));
    }
  }
  if (data.providers) {
    lines.push(
      "",
      style.bold(`Print providers (${data.providers.totalCount})`)
    );
    for (const provider of data.providers.items)
      lines.push(`  ${provider.name}  ${style.dim(`--provider ${provider.id}`)}`);
    if (data.providers.nextOffset !== null) {
      lines.push(style.dim(`More: --offset ${data.providers.nextOffset}`));
    }
  }
  if (data.sellerSignals) {
    const signals = data.sellerSignals;
    lines.push(
      "",
      style.bold(
        `Seller signals (${signals.items.length} of ${signals.totalCount})`
      )
    );
    if (signals.enabledLanes.length > 0) {
      lines.push(style.dim(`Lanes: ${signals.enabledLanes.join(", ")}`));
    }
    if (signals.retiredAlias) {
      lines.push(
        style.yellow(
          `Retired provider alias: ${signals.retiredAlias.legacyName} (${signals.retiredAlias.note})`
        )
      );
    }
    for (const entity of signals.items) {
      lines.push(
        `  ${entity.key} (checked ${entity.checkedOn})`
      );
      for (const item of entity.signals) {
        lines.push(
          `    - [${item.recencyBucket}/${item.stance}] ${item.dimension}: ${item.summary} (n=${item.sampleSize}, ${item.evidenceLane})`
        );
      }
      if (entity.gaps.length > 0) {
        lines.push(style.dim(`    Gaps: ${entity.gaps.join("; ")}`));
      }
    }
    if (signals.nextOffset !== null) {
      lines.push(style.dim(`More: --offset ${signals.nextOffset}`));
    }
  }
  lines.push(
    "",
    style.dim(`next: ${NPX} supplier ${data.supplier.id} --prices`)
  );
  return lines.join("\n");
}

function withPricedCountry(reply: JsonValue, asked: PublicCountry): JsonValue {
  const pricedFor = pricedMarket(asked);
  const answer = answerSchema.safeParse(reply);
  if (pricedFor === asked || !answer.success) return reply;
  return {
    ...answer.data,
    countryNote: {
      destination: asked,
      pricedFor,
      note: `These are ${countryName(pricedFor)}'s prices; we have none for ${countryName(asked)}.`,
    },
  };
}

function pricesProgram(session: Session, config: SupplierConfig) {
  return Effect.gen(function* () {
    const within = Option.isSome(config.within)
      ? yield* parseWithin(config.within.value)
      : undefined;
    const input = yield* parseInput(
      PUBLIC_TOOLS.get_supplier_prices.inputSchema,
      {
        supplierId: config.supplier.toLowerCase(),
        versus: Option.getOrUndefined(config.vs)?.toLowerCase(),
        category: Option.getOrUndefined(config.category),
        search: Option.getOrUndefined(config.search),
        within,
        pricingTier: Option.getOrUndefined(config.plan),
        destination: pricedMarket(session.destination),
        currency: session.currency,
        limit: session.globals.limit,
        offset: session.globals.offset,
      }
    );
    const reply = withPricedCountry(
      yield* session.api.call("get_supplier_prices", input),
      session.destination
    );
    yield* present(session, reply, pricesOk, data => {
      const { style } = session;
      const name = supplierName(config.supplier);
      const vs = Option.getOrUndefined(config.vs);
      const against = vs ? supplierName(vs) : "other suppliers";
      if (data.status === "unavailable" || !data.overview) {
        return "Price comparison is not available for this supplier right now.";
      }
      const tally = data.overview;
      const checked = readableDay(data.checkedAt);
      const lines = [
        style.bold(
          `${name} vs ${against} · delivered to ${DESTINATION_NAMES[data.destination]} in ${data.currency}${checked ? ` · checked ${checked}` : ""}`
        ),
        "",
        `Compared ${tally.compared} products at their usual size and color.`,
        `Cheapest for ${tally.cheapest}, tied on ${tally.tied}, cheaper elsewhere on ${tally.cheaperElsewhere}, within reach of the cheapest on ${tally.nearCheapest}.`,
        `Typical gap when cheapest ${money(tally.medianWinningGap, data.currency)}; typical gap when not ${money(tally.medianLosingGap, data.currency)}.`,
      ];
      if (data.categories.length > 0) {
        lines.push(
          "",
          renderTable(
            [
              { header: "CATEGORY", maxWidth: 28 },
              { header: "COMPARED", align: "right" },
              { header: "CHEAPEST", align: "right" },
              { header: "ELSEWHERE", align: "right" },
              { header: "NEAR", align: "right" },
            ],
            data.categories.map(category => ({
              cells: [
                category.name,
                String(category.compared),
                String(category.cheapest),
                String(category.cheaperElsewhere),
                String(category.nearCheapest),
              ],
            })),
            style.dim
          )
        );
      }
      const productTable = (title: string, list: typeof data.cheapest) => {
        if (list.items.length === 0) return [];
        return [
          "",
          style.bold(`${title} (${list.items.length} of ${list.totalCount})`),
          renderTable(
            [
              { header: "ID", maxWidth: 30 },
              { header: "DELIVERED", align: "right" },
              { header: "NEXT BEST", align: "right" },
              { header: "GAP", align: "right" },
              { header: "SUPPLIER" },
            ],
            list.items.map(item => ({
              cells: [
                item.canonicalProductId,
                money(item.delivered, data.currency),
                money(item.otherDelivered, data.currency),
                money(item.gap, data.currency),
                item.otherSupplier ?? UNKNOWN,
              ],
            })),
            style.dim
          ),
        ];
      };
      lines.push(...productTable("Where it is cheapest", data.cheapest));
      lines.push(...productTable("Where it costs more", data.cheaperElsewhere));
      return lines.join("\n");
    });
  });
}

export const guideCommand = Command.make(
  "guide",
  {
    type: Argument.String("product-type").pipe(
      Argument.withDescription(
        'What you sell, such as mugs or "posters, tote bags".'
      )
    ),
    on: some(
      "on",
      "Where you sell: etsy, shopify, woocommerce, tiktok-shop, wix, squarespace or big-cartel."
    ),
    shopIn: some("shop-in", "The country your shop is in."),
    branding: Flag.Boolean("branding").pipe(
      Flag.withDescription(
        "You need custom branding (packaging, inserts, labels)."
      ),
      Flag.withDefault(false)
    ),
    freeStart: Flag.Boolean("free-start").pipe(
      Flag.withDescription("You want to start without a monthly fee."),
      Flag.withDefault(false)
    ),
    chooseProvider: Flag.Boolean("choose-provider").pipe(
      Flag.withDescription("You want to choose your own print provider."),
      Flag.withDefault(false)
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const settings = yield* session.settings({
          shopIn: Option.getOrUndefined(config.shopIn),
        });
        const input = yield* parseInput(
          PUBLIC_TOOLS.supplier_guide.inputSchema,
          {
            productType: config.type,
            destination: session.destination,
            salesChannel:
              Option.getOrUndefined(config.on)?.trim().toLowerCase() ??
              settings.values.on,
            shopLocation: settings.values.shopIn,
            needsCustomBranding: config.branding,
            wantsFreeStart: config.freeStart,
            wantsToChooseProvider: config.chooseProvider,
            limit: session.globals.limit,
            offset: session.globals.offset,
          }
        );
        const reply = yield* session.api.call("supplier_guide", input);
        yield* present(session, reply, guideOk, data =>
          renderGuide(session, data)
        );
      })
    )
).pipe(
  Command.withDescription(
    "One supplier to start with and one backup for what you sell, then the rest that fit your shop."
  ),
  Command.withExamples([
    { command: "podbenchmark guide mugs --on etsy" },
    { command: 'podbenchmark guide "hoodies, tote bags" --on big-cartel --to GB' },
  ])
);

type GuideOutput = z.output<typeof guideOk>;

function renderGuide(session: Session, data: GuideOutput) {
  const { style } = session;
  const lines = [
    style.bold(
      `Suppliers for ${data.productType} · delivered to ${DESTINATION_NAMES[data.destination]}`
    ),
    data.answer,
  ];
  const picks = [
    { title: "Start", pick: data.start },
    { title: "Backup", pick: data.backup },
  ];
  for (const { title, pick } of picks) {
    if (!pick) continue;
    lines.push("", style.green(`${title}: ${pick.name}`));
    if (pick.signupUrl) lines.push(`  ${pick.signupUrl}`);
    for (const condition of pick.conditions) {
      const checked = readableDay(condition.checkedAt);
      lines.push(
        `  ${condition.status === "met" ? "✓" : "~"} ${condition.label}`,
        ...(condition.note ? [`    ${condition.note}`] : []),
        ...(checked || condition.source
          ? [
              style.dim(
                `    ${[checked ? `checked ${checked}` : null, condition.source].filter(Boolean).join(", ")}`
              ),
            ]
          : [])
      );
    }
  }
  const section = (title: string, list: typeof data.fits) => {
    if (list.items.length === 0) return;
    lines.push(
      "",
      renderTable(
        [
          { header: `${title} (${list.totalCount})` },
          { header: "TOTAL", align: "right" },
          { header: "DAYS", align: "right" },
          { header: "REVIEWS" },
          { header: "NOTE" },
        ],
        list.items.map(row => ({
          cells: [
            row.name,
            money(row.total, data.currency),
            row.daysMin === null && row.daysMax === null
              ? UNKNOWN
              : [...new Set([row.daysMin ?? "?", row.daysMax ?? "?"])].join(
                  "-"
                ),
            row.reviews?.replaceAll("_", " ") ?? UNKNOWN,
            row.note ?? "",
          ],
        })),
        style.dim
      )
    );
  };
  if (data.affiliateDisclosure)
    lines.push("", style.dim(data.affiliateDisclosure));
  section("Fits", data.fits);
  section("Needs a check", data.needsCheck);
  if (data.doesNotFitCount > 0)
    lines.push("", style.dim(`${data.doesNotFitCount} more do not fit.`));
  lines.push(
    "",
    style.dim(
      `next: ${NPX} compare ${data.products[0]?.canonicalProductId ?? "<product>"} --to ${data.destination}`
    )
  );
  return lines.join("\n");
}

export const alertsCommand = Command.make(
  "alerts",
  {
    supplier: Argument.String("supplier"),
    product: some(
      "product",
      "Product id from search. Includes all versions and providers."
    ),
    category: some(
      "category",
      "Category id from categories. Includes subcategories."
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const product = Option.getOrUndefined(config.product);
        const category = Option.getOrUndefined(config.category);
        if (product !== undefined && category !== undefined)
          return yield* Effect.fail(
            usageFailure("Choose either --product or --category.")
          );
        const tool = PUBLIC_TOOLS.prepare_price_alert;
        const input = yield* parseInput(tool.inputSchema, {
          supplierId: config.supplier,
          destination: session.destination,
          watch:
            product !== undefined
              ? { canonicalProductId: product }
              : category !== undefined
                ? { category }
                : "all",
        });
        const reply = yield* session.api.call("prepare_price_alert", input);
        yield* present(
          session,
          reply,
          tool.outputSchema.options[0],
          data =>
            `Review your choices and sign up for price alerts.\n${data.url}`
        );
      })
    )
).pipe(
  Command.withDescription(
    "Prepare a price alert link for a supplier, category or product."
  )
);
