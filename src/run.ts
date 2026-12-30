import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, Layer } from "effect";
import {
  CliConfig,
  CliError,
  CliOutput,
  Command,
  GlobalFlag,
} from "effect/cli";
import { bodyForExit, EXIT, machineOutput } from "./failure";
import { makeFormatter } from "./help";
import { root } from "./root";
import { readTerminal } from "./terminal";

export const COMMAND_LOADERS = {
  search: () => import("./commands/search").then(m => m.searchCommand),
  categories: () => import("./commands/catalog").then(m => m.categoriesCommand),
  product: () => import("./commands/catalog").then(m => m.productCommand),
  options: () => import("./commands/options").then(m => m.optionsCommand),
  fit: () => import("./commands/fit").then(m => m.fitCommand),
  compare: () => import("./commands/compare").then(m => m.compareCommand),
  "price-list": () =>
    import("./commands/price-list").then(m => m.priceListCommand),
  matrix: () => import("./commands/matrix").then(m => m.matrixCommand),
  price: () => import("./commands/compare").then(m => m.priceCommand),
  fallback: () => import("./commands/fallback").then(m => m.fallbackCommand),
  audit: () => import("./commands/audit").then(m => m.auditCommand),
  deadlines: () => import("./commands/deadlines").then(m => m.deadlinesCommand),
  "printify-providers": () =>
    import("./commands/printify-providers").then(
      m => m.printifyProvidersCommand
    ),
  "plan-breakeven": () =>
    import("./commands/plan-breakeven").then(m => m.planBreakevenCommand),
  "seller-tools": () =>
    import("./commands/seller-tools").then(m => m.sellerToolsCommand),
  "what-to-sell": () =>
    import("./commands/what-to-sell").then(m => m.whatToSellCommand),
  suppliers: () => import("./commands/suppliers").then(m => m.suppliersCommand),
  supplier: () => import("./commands/suppliers").then(m => m.supplierCommand),
  guide: () => import("./commands/suppliers").then(m => m.guideCommand),
  alerts: () => import("./commands/suppliers").then(m => m.alertsCommand),
  config: () => import("./commands/config").then(m => m.configCommand),
  skills: () => import("./commands/skills").then(m => m.skillsCommand),
} as const;

type CommandName = keyof typeof COMMAND_LOADERS;
type LoadedSubcommand = Awaited<
  ReturnType<(typeof COMMAND_LOADERS)[CommandName]>
>;

const isCommandName = (value: string): value is CommandName =>
  Object.hasOwn(COMMAND_LOADERS, value);

async function loadSubcommands(
  requested: string | undefined
): Promise<readonly LoadedSubcommand[]> {
  if (requested !== undefined && isCommandName(requested)) {
    return [await COMMAND_LOADERS[requested]()];
  }
  const [
    search,
    catalog,
    options,
    fit,
    compare,
    priceList,
    matrix,
    fallback,
    audit,
    deadlines,
    printifyProviders,
    planBreakeven,
    sellerTools,
    whatToSell,
    suppliers,
    config,
    skills,
  ] = await Promise.all([
    import("./commands/search"),
    import("./commands/catalog"),
    import("./commands/options"),
    import("./commands/fit"),
    import("./commands/compare"),
    import("./commands/price-list"),
    import("./commands/matrix"),
    import("./commands/fallback"),
    import("./commands/audit"),
    import("./commands/deadlines"),
    import("./commands/printify-providers"),
    import("./commands/plan-breakeven"),
    import("./commands/seller-tools"),
    import("./commands/what-to-sell"),
    import("./commands/suppliers"),
    import("./commands/config"),
    import("./commands/skills"),
  ]);
  return [
    search.searchCommand,
    catalog.categoriesCommand,
    catalog.productCommand,
    options.optionsCommand,
    fit.fitCommand,
    compare.compareCommand,
    priceList.priceListCommand,
    matrix.matrixCommand,
    compare.priceCommand,
    fallback.fallbackCommand,
    audit.auditCommand,
    deadlines.deadlinesCommand,
    printifyProviders.printifyProvidersCommand,
    planBreakeven.planBreakevenCommand,
    sellerTools.sellerToolsCommand,
    whatToSell.whatToSellCommand,
    suppliers.suppliersCommand,
    suppliers.supplierCommand,
    suppliers.guideCommand,
    suppliers.alertsCommand,
    config.configCommand,
    skills.skillsCommand,
  ];
}

export async function answerSchema(argv: readonly string[]) {
  const { answerSchemaRequest } = await import("./schema");
  return answerSchemaRequest(argv);
}

export async function runCli(
  argv: readonly string[],
  requested: string | undefined,
  version: string,
  knownCommands: ReadonlySet<string>
): Promise<void> {
  const subcommands = await loadSubcommands(requested);
  const commandConsole: Console.Console = globalThis.console;
  const cli = root.pipe(
    Command.withSubcommands(subcommands),
    Command.provideSync(Console.Console, commandConsole)
  );
  const parseErrorConsole = Layer.succeed(Console.Console, {
    ...commandConsole,
    log: (...args: readonly unknown[]) => {
      if (args.length === 1 && args[0] === "") return;
      commandConsole.log(...args);
    },
  });
  const terminal = readTerminal(process.env, process.stdout, process.stderr);
  const layer = Layer.mergeAll(
    NodeServices.layer,
    CliOutput.layer(makeFormatter(terminal, argv, knownCommands)),
    CliConfig.layer({ builtIns: [GlobalFlag.Help, GlobalFlag.Version] }),
    parseErrorConsole
  );
  Command.runWith(cli, { version })(argv).pipe(
    Effect.catch(error =>
      Effect.sync(() => {
        if (!CliError.isCliError(error)) {
          const message = `Something went wrong. ${String(error)}`;
          if (machineOutput(argv, terminal))
            process.stdout.write(
              `${JSON.stringify(bodyForExit(EXIT.usage, message), null, 2)}\n`
            );
          process.stderr.write(`error: ${message}\n`);
        }
        process.exitCode = 1;
      })
    ),
    Effect.provide(layer),
    NodeRuntime.runMain
  );
}
