import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import type { z } from "zod";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { parseInput } from "../input";
import { money } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";

const sellerToolsOk = PUBLIC_TOOLS.find_seller_tools.outputSchema.options[0];
type SellerToolsOutput = z.output<typeof sellerToolsOk>;

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

export const sellerToolsCommand = Command.make(
  "seller-tools",
  {
    category: optionalText(
      "category",
      "Tool category: storefront, etsy-research, mockups, design, automation, or calculator."
    ),
    channel: optionalText(
      "channel",
      "Sales channel: etsy, shopify, woocommerce, tiktok-shop, or multi-channel."
    ),
    query: optionalText(
      "query",
      "What you need, in your own words."
    ),
    billing: optionalText(
      "billing",
      "Billing cycle for stack estimate: monthly or annual (default monthly)."
    ),
    "monthly-orders": Flag.Int("monthly-orders").pipe(
      Flag.withDescription(
        "Estimated monthly orders (1-100000) to include a stack cost estimate."
      ),
      Flag.optional
    ),
    "profit-per-order": Flag.Finite("profit-per-order").pipe(
      Flag.withDescription(
        "Net USD profit per order before software costs to compute break-even orders."
      ),
      Flag.optional
    ),
    "no-calculators": Flag.Boolean("no-calculators").pipe(
      Flag.withDescription("Exclude free POD Benchmark calculators."),
      Flag.withDefault(false)
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const input = yield* parseInput(
          PUBLIC_TOOLS.find_seller_tools.inputSchema,
          {
            category: Option.getOrUndefined(config.category),
            channel: Option.getOrUndefined(config.channel),
            query: Option.getOrUndefined(config.query),
            billing: Option.getOrUndefined(config.billing) ?? "monthly",
            monthlyOrders: Option.getOrUndefined(config["monthly-orders"]),
            profitPerOrder: Option.getOrUndefined(config["profit-per-order"]),
            includeFreeCalculators: !config["no-calculators"],
            limit: session.globals.limit ?? 12,
          }
        );
        const reply = yield* session.api.call("find_seller_tools", input);
        yield* present(session, reply, sellerToolsOk, data =>
          renderSellerTools(session, data)
        );
      })
    )
).pipe(
  Command.withDescription(
    "Find related POD seller software (storefronts, Etsy SEO, mockups, design, bulk automation) and free POD Benchmark calculators with pricing, caveats, and optional stack cost."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark seller-tools --channel etsy --billing annual --monthly-orders 100 --profit-per-order 8",
    },
    {
      command:
        "podbenchmark seller-tools --category etsy-research --no-calculators",
    },
  ])
);

function renderSellerTools(session: Session, data: SellerToolsOutput): string {
  const { style } = session;
  const lines = [
    style.bold(`Related POD seller tools (checked ${data.checkedAt})`),
  ];

  if (data.note) lines.push("", data.note);

  if (data.tools.length === 0) {
    if (!data.note) lines.push("", "No seller tools matched those filters.");
  } else {
    lines.push(
      "",
      renderTable(
        [
          { header: "TOOL", maxWidth: 26 },
          { header: "CATEGORY" },
          { header: "MONTHLY", align: "right" },
          { header: "ANNUAL/MO", align: "right" },
          { header: "FREE TIER" },
          { header: "URL" },
        ],
        data.tools.map(tool => ({
          cells: [
            tool.name,
            tool.category,
            money(tool.startingMonthlyUsd, "USD"),
            money(tool.startingAnnualMonthlyUsd, "USD"),
            tool.freeTier ? "yes" : "no",
            tool.url,
          ],
        })),
        style.dim
      )
    );
  }

  if (data.stackEstimate) {
    const stack = data.stackEstimate;
    lines.push(
      "",
      style.bold(`Stack estimate (${stack.billing} billing)`),
      `  Fixed cost: ${money(stack.monthlyFixedUsd, "USD")}/mo (${money(stack.annualFixedUsd, "USD")}/yr)`,
      `  Break-even: ${stack.breakevenOrdersPerMonth !== null ? `${stack.breakevenOrdersPerMonth} orders/mo` : "-"}`,
      `  Net annual after stack: ${money(stack.netAnnualAfterStackUsd, "USD")}`,
      `  ${style.dim(stack.note)}`
    );
  }

  if (data.affiliateDisclosure) {
    lines.push("", style.dim(data.affiliateDisclosure));
  }

  return lines.join("\n");
}
