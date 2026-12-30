import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { SALES_CHANNELS } from "shared/sales-channel-fees/channels";
import { usageFailure } from "../failure";
import { parseInput } from "../input";
import { present, withSession } from "../session";

const whatToSellOk = PUBLIC_TOOLS.what_to_sell.outputSchema.options[0];

const DEFAULT_IDEAS = 3;

export const whatToSellCommand = Command.make(
  "what-to-sell",
  {
    product: Argument.String("product").pipe(
      Argument.withDescription(
        "One kind of product to check, such as mugs. Leave out to get ideas."
      ),
      Argument.optional
    ),
    on: Flag.String("on").pipe(
      Flag.withDescription(
        "Where you sell: etsy (default), shopify, woocommerce or tiktok-shop."
      ),
      Flag.optional
    ),
    shopIn: Flag.String("shop-in").pipe(
      Flag.withDescription("The country your shop is in."),
      Flag.optional
    ),
    personalized: Flag.Boolean("personalized").pipe(
      Flag.withDescription("You'll add each buyer's name or photo."),
      Flag.withDefault(false)
    ),
    finished: Flag.Boolean("finished").pipe(
      Flag.withDescription("Finished designs only, no names or photos."),
      Flag.withDefault(false)
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        if (config.personalized && config.finished) {
          return yield* usageFailure("Choose either --personalized or --finished.");
        }
        const settings = yield* session.settings({
          shopIn: Option.getOrUndefined(config.shopIn),
        });
        const saved = SALES_CHANNELS.find(
          channel => channel === settings.values.on
        );
        const input = yield* parseInput(PUBLIC_TOOLS.what_to_sell.inputSchema, {
          destination: session.destination,
          productType: Option.getOrUndefined(config.product),
          salesChannel:
            Option.getOrUndefined(config.on)?.trim().toLowerCase() ?? saved,
          shopLocation: settings.values.shopIn,
          personalized: config.personalized
            ? true
            : config.finished
              ? false
              : undefined,
          limit: session.globals.limit ?? DEFAULT_IDEAS,
        });
        const reply = yield* session.api.call("what_to_sell", input);
        yield* present(session, reply, whatToSellOk, data => {
          const { style } = session;
          const next =
            data.askNext?.field === "personalized"
              ? "Add --personalized or --finished to narrow this down."
              : data.askNext
                ? "Add --on with where you sell to use its fees."
                : null;
          return [
            data.answer.replaceAll("\n", "\n\n"),
            ...[next, data.affiliateDisclosure].flatMap(line =>
              line ? ["", style.dim(line)] : []
            ),
          ].join("\n");
        });
      })
    )
).pipe(
  Command.withDescription(
    "Product ideas for one country from what buyers bought last month, with the usual price, what you keep and a supplier."
  ),
  Command.withExamples([
    { command: "podbenchmark what-to-sell --to DE" },
    { command: "podbenchmark what-to-sell mugs --to GB --on etsy" },
    { command: "podbenchmark what-to-sell --to US --finished" },
  ])
);
