import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import type { CostSheet } from "shared/public-api/cost-sheet";
import {
  costSheetAnswer,
  isPriceList,
} from "shared/public-api/cost-sheet-answer";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { parseInput } from "../input";
import { present, withSession } from "../session";
import { parseDestinations, parseKeyValuePairs } from "../wave1-input";
import { parseAmount } from "./compare";

const priceListOk = PUBLIC_TOOLS.compare_options.outputSchema.options[0];

const some = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);
const many = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));
const orNone = (values: readonly string[]) =>
  values.length > 0 ? values : undefined;

function withIdsInJson(sheet: CostSheet): CostSheet {
  const { create } = sheet;
  if (!create?.products) return sheet;
  const { products: _products, note, ...rest } = create;
  const where = "Add --json for the product and variant ids.";
  return {
    ...sheet,
    create: { ...rest, note: [note, where].filter(Boolean).join(" ") },
  };
}

export const priceListCommand = Command.make(
  "price-list",
  {
    product: Argument.String("product").pipe(
      Argument.withDescription("Product id from search.")
    ),
    supplier: many(
      "supplier",
      "Only this supplier; repeat for more. One supplier also returns its product and variant ids."
    ),
    size: many("size", "Only this size; repeat for more (default: every size)."),
    color: many(
      "color",
      "Only this color; repeat for more (default: every color)."
    ),
    choice: many("choice", "Another choice as key=value, such as finish=matte."),
    provider: some("provider", "The print provider to price, by name or id."),
    sellFor: some("sell-for", "What your customer pays per item."),
    on: some("on", "Where you sell: etsy, shopify, woocommerce or tiktok-shop."),
    shopIn: some(
      "shop-in",
      "The country your shop is in (default: the first destination)."
    ),
    plan: some("plan", "Pricing plan: base (standard), tier1 or tier2."),
  },
  config =>
    withSession(
      session =>
        Effect.gen(function* () {
          const settings = yield* session.settings({
            on: Option.getOrUndefined(config.on),
            shopIn: Option.getOrUndefined(config.shopIn),
          });
          const destinations = yield* parseDestinations(
            session.globals.to,
            session.destination
          );
          const sellingPrice = Option.isSome(config.sellFor)
            ? yield* parseAmount("--sell-for", config.sellFor.value)
            : undefined;
          const choices = yield* parseKeyValuePairs(config.choice, "--choice");
          const { on, shopIn } = settings.values;
          const input = yield* parseInput(
            PUBLIC_TOOLS.compare_options.inputSchema,
            {
              canonicalProductId: config.product,
              destinations,
              sizes: orNone(config.size),
              colors: orNone(config.color),
              choices: Object.keys(choices).length > 0 ? choices : undefined,
              suppliers: orNone(config.supplier.map(id => id.toLowerCase())),
              provider: Option.getOrUndefined(config.provider),
              currency: session.currencyExplicit ? session.currency : undefined,
              pricingTier: Option.getOrUndefined(config.plan),
              ...(sellingPrice !== undefined && {
                sellingPrice,
                salesChannel: on,
                shopLocation: shopIn ?? (on ? session.destination : undefined),
              }),
            }
          );
          const reply = yield* session.api.call("compare_options", input);
          yield* present(session, reply, priceListOk, data =>
            isPriceList(data)
              ? costSheetAnswer(
                  { ...data, sheets: data.sheets.map(withIdsInJson) },
                  Number.POSITIVE_INFINITY
                ).text
              : data.product.url
          );
        }),
      { multiTo: true }
    )
).pipe(
  Command.withDescription(
    "Every size and color of one product with its price, and what you keep."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark price-list rabbit-skins-3321 --supplier gelato --to CA --sell-for 44.99 --on etsy",
    },
    {
      command:
        "podbenchmark price-list bella-canvas-3001 --size S --size 2XL --color Black --to US,GB",
    },
  ])
);
