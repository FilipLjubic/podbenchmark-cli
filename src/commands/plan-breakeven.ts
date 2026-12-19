import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { z } from "zod";
import { canonicalProductIdSchema } from "shared/public-api/common";
import { PUBLIC_TOOLS } from "shared/public-api/tools";
import { usageFailure, type CliFailure } from "../failure";
import { parseInput } from "../input";
import { DESTINATION_NAMES, money, signedMoney } from "../render/money";
import { renderTable } from "../render/table";
import { present, withSession, type Session } from "../session";
import {
  looseRecordSchema,
  parseKeyValuePairs,
  readJsonInput,
} from "../wave1-input";

const planBreakevenOk =
  PUBLIC_TOOLS.calculate_plan_breakeven.outputSchema.options[0];
type PlanBreakevenOutput = z.output<typeof planBreakevenOk>;

const planBreakevenItemSchema =
  PUBLIC_TOOLS.calculate_plan_breakeven.inputSchema.shape.items.element;
type PlanBreakevenItemRaw = z.input<typeof planBreakevenItemSchema>;

const planBreakevenFileSchema = z.object({
  supplierId: z.string().optional(),
  destination: z.string().optional(),
  currency: z.string().optional(),
  billingCycle: z.enum(["monthly", "annual"]).optional(),
  customMonthlyFee: z.number().positive().max(100_000).optional(),
  items: z.array(planBreakevenItemSchema),
});

const optionalText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

const repeatedText = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.atLeast(0));

function parseItemFlag(
  entry: string
): Effect.Effect<PlanBreakevenItemRaw, CliFailure> {
  const trimmed = entry.trim();
  if (trimmed.startsWith("{")) {
    return Effect.try({
      try: (): unknown => JSON.parse(trimmed),
      catch: () => usageFailure(`--item JSON is invalid: ${entry}`),
    }).pipe(
      Effect.flatMap(value => {
        const parsed = looseRecordSchema.safeParse(value);
        return parseInput(
          planBreakevenItemSchema,
          parsed.success ? parsed.data : {}
        );
      })
    );
  }

  const firstColon = trimmed.indexOf(":");
  if (firstColon <= 0) {
    return Effect.fail(
      usageFailure(
        `--item ${JSON.stringify(entry)} must be formatted as <id-or-query>:<monthlyOrders>[:k=v,k2=v2].`
      )
    );
  }
  const target = trimmed.slice(0, firstColon).trim();
  const rest = trimmed.slice(firstColon + 1);
  if (!target) {
    return Effect.fail(
      usageFailure(
        `--item ${JSON.stringify(entry)} needs a product id or search query before the first colon.`
      )
    );
  }

  const secondColon = rest.indexOf(":");
  const ordersRaw = (secondColon === -1 ? rest : rest.slice(0, secondColon)).trim();
  const choicesRaw =
    secondColon === -1 ? "" : rest.slice(secondColon + 1).trim();

  if (!/^\d+$/.test(ordersRaw)) {
    return Effect.fail(
      usageFailure(
        `--item ${JSON.stringify(entry)} needs a positive whole number for monthlyOrders.`
      )
    );
  }
  const monthlyOrders = Number.parseInt(ordersRaw, 10);
  if (!Number.isSafeInteger(monthlyOrders) || monthlyOrders < 1) {
    return Effect.fail(
      usageFailure(
        `--item ${JSON.stringify(entry)} needs monthlyOrders >= 1.`
      )
    );
  }

  const targetField =
    canonicalProductIdSchema.safeParse(target).success &&
    target.includes("-") &&
    !/\s/.test(target)
      ? { canonicalProductId: target }
      : { query: target };

  if (choicesRaw === "") {
    return parseInput(planBreakevenItemSchema, {
      ...targetField,
      monthlyOrders,
    });
  }

  const pairs = choicesRaw
    .split(",")
    .map(part => part.trim())
    .filter(part => part !== "");
  return parseKeyValuePairs(pairs, "--item choices").pipe(
    Effect.flatMap(choices =>
      parseInput(planBreakevenItemSchema, {
        ...targetField,
        monthlyOrders,
        choices,
      })
    )
  );
}

export const planBreakevenCommand = Command.make(
  "plan-breakeven",
  {
    supplier: Argument.String("supplier").pipe(
      Argument.withDescription("Supplier id such as printify or printful.")
    ),
    billing: optionalText(
      "billing",
      "Plan billing cycle: monthly or annual (default monthly)."
    ),
    item: repeatedText(
      "item",
      "Monthly mix entry as <id-or-query>:<monthlyOrders>[:k=v,k2=v2] or JSON (repeatable)."
    ),
    file: optionalText(
      "file",
      "JSON file path (or - for stdin) with items array or full request object."
    ),
  },
  config =>
    withSession(session =>
      Effect.gen(function* () {
        const filePath = Option.getOrUndefined(config.file);
        const jsonPayload = yield* readJsonInput(
          filePath,
          config.item.length === 0
        );
        const flagItems = yield* Effect.forEach(config.item, parseItemFlag);

        let fileItems: PlanBreakevenItemRaw[] = [];
        let fileFields: Partial<z.infer<typeof planBreakevenFileSchema>> = {};
        if (jsonPayload !== undefined) {
          if (Array.isArray(jsonPayload)) {
            fileItems = yield* Effect.forEach(jsonPayload, item => {
              const parsed = looseRecordSchema.safeParse(item);
              return parseInput(
                planBreakevenItemSchema,
                parsed.success ? parsed.data : {}
              );
            });
          } else {
            const parsed = planBreakevenFileSchema.safeParse(jsonPayload);
            if (!parsed.success) {
              return yield* usageFailure(
                `Invalid plan-breakeven JSON: ${parsed.error.issues[0]?.message ?? "expected an items array or object with items."}`
              );
            }
            fileItems = parsed.data.items;
            fileFields = parsed.data;
          }
        }

        const items = [...fileItems, ...flagItems];
        if (items.length === 0) {
          return yield* usageFailure(
            "plan-breakeven needs at least one product via --item, --file or stdin JSON.",
            "Example: npx podbenchmark plan-breakeven printify --to US --item bella-canvas-3001:100:size=m,color=black"
          );
        }

        const destination = session.destinationExplicit
          ? session.destination
          : (fileFields.destination ?? session.destination);
        const currency = session.currencyExplicit
          ? session.currency
          : fileFields.currency;
        const billingCycle =
          Option.getOrUndefined(config.billing) ??
          fileFields.billingCycle ??
          "monthly";

        const input = yield* parseInput(
          PUBLIC_TOOLS.calculate_plan_breakeven.inputSchema,
          {
            supplierId: config.supplier.toLowerCase(),
            destination,
            currency,
            billingCycle,
            customMonthlyFee: fileFields.customMonthlyFee,
            items,
          }
        );
        const reply = yield* session.api.call(
          "calculate_plan_breakeven",
          input
        );
        yield* present(session, reply, planBreakevenOk, data =>
          renderPlanBreakeven(session, data)
        );
      })
    )
).pipe(
  Command.withDescription(
    "Calculate whether a supplier's paid plan pays for itself across your monthly product mix, including fees, savings/order, breakeven orders/mo and spend unlock thresholds."
  ),
  Command.withExamples([
    {
      command:
        "podbenchmark plan-breakeven printify --to US --billing annual --item bella-canvas-3001:100:size=m,color=black",
    },
    {
      command: "podbenchmark plan-breakeven printful --to GB --file mix.json",
    },
  ])
);

const RECOMMENDATION_LABELS = {
  worth_it: "worth it",
  not_yet: "not yet",
  unknown: "unknown",
} as const;

function renderPlanBreakeven(
  session: Session,
  data: PlanBreakevenOutput
): string {
  const { style } = session;
  const lines = [
    style.bold(
      `Plan break-even: ${data.supplierName} for ${DESTINATION_NAMES[data.destination]} (${data.currency}, ${data.billingCycle} billing)`
    ),
  ];

  if (data.plans.length === 0) {
    lines.push("", "No paid plans returned for this supplier.");
  } else {
    lines.push(
      "",
      renderTable(
        [
          { header: "PLAN", maxWidth: 26 },
          { header: "FEE/MO", align: "right" },
          { header: "SAVE/ORDER", align: "right" },
          { header: "NET/MO", align: "right" },
          { header: "BREAKEVEN", align: "right" },
          { header: "VERDICT" },
        ],
        data.plans.map(plan => ({
          cells: [
            plan.planName,
            plan.monthlyFee !== null
              ? money(plan.monthlyFee, plan.feeCurrency ?? data.currency)
              : "-",
            plan.weightedSavingsPerOrder !== null
              ? money(plan.weightedSavingsPerOrder, data.currency)
              : "-",
            plan.netMonthlyBenefit !== null
              ? signedMoney(plan.netMonthlyBenefit, data.currency)
              : "-",
            plan.breakevenOrdersPerMonth !== null
              ? `${plan.breakevenOrdersPerMonth}/mo`
              : "-",
            RECOMMENDATION_LABELS[plan.recommendation],
          ],
        })),
        style.dim
      )
    );

    const thresholds = data.plans.filter(
      plan => plan.spendUnlockThreshold !== null
    );
    if (thresholds.length > 0) {
      lines.push("", style.bold("Spend unlock thresholds"));
      for (const plan of thresholds) {
        const threshold = plan.spendUnlockThreshold;
        if (!threshold) continue;
        lines.push(
          `  ${plan.planName}: ${money(threshold.amount, threshold.currency)}/${threshold.period} - ${threshold.note}`
        );
      }
    }

    const planNotes = data.plans.filter(plan => plan.note !== "");
    if (planNotes.length > 0) {
      lines.push("", style.bold("Plan notes"));
      for (const plan of planNotes) {
        lines.push(`  ${plan.planName}: ${plan.note}`);
      }
    }
  }

  if (data.itemBreakdown.length > 0) {
    lines.push(
      "",
      style.bold("Item breakdown"),
      renderTable(
        [
          { header: "ITEM", maxWidth: 28 },
          { header: "ORDERS", align: "right" },
          { header: "BASE", align: "right" },
          { header: "TIER 1", align: "right" },
          { header: "TIER 2", align: "right" },
          { header: "T1 SAVE", align: "right" },
          { header: "T2 SAVE", align: "right" },
          { header: "DUTY" },
        ],
        data.itemBreakdown.map(item => ({
          cells: [
            item.productName ?? item.canonicalProductId ?? item.query ?? "-",
            String(item.monthlyOrders),
            money(item.baseBilledTotal, data.currency),
            money(item.tier1BilledTotal, data.currency),
            money(item.tier2BilledTotal, data.currency),
            money(item.tier1SavingsPerOrder, data.currency),
            money(item.tier2SavingsPerOrder, data.currency),
            item.dutyOutcome ?? "-",
          ],
        })),
        style.dim
      )
    );
  }

  if (data.caveats.length > 0) {
    lines.push("", ...data.caveats.map(note => style.dim(`Note: ${note}`)));
  }

  lines.push("", data.url);
  return lines.join("\n");
}
