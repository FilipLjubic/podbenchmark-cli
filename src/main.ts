import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer } from "effect";
import {
  CliConfig,
  CliError,
  CliOutput,
  Command,
  GlobalFlag,
} from "effect/cli";
import { VERSION } from "./api";
import { auditCommand } from "./commands/audit";
import { categoriesCommand, productCommand } from "./commands/catalog";
import { compareCommand, priceCommand } from "./commands/compare";
import { configCommand } from "./commands/config";
import { deadlinesCommand } from "./commands/deadlines";
import { fallbackCommand } from "./commands/fallback";
import { fitCommand } from "./commands/fit";
import { matrixCommand } from "./commands/matrix";
import { optionsCommand } from "./commands/options";
import { planBreakevenCommand } from "./commands/plan-breakeven";
import { priceListCommand } from "./commands/price-list";
import { printifyProvidersCommand } from "./commands/printify-providers";
import { searchCommand } from "./commands/search";
import { sellerToolsCommand } from "./commands/seller-tools";
import { whatToSellCommand } from "./commands/what-to-sell";
import { skillsCommand } from "./commands/skills";
import {
  alertsCommand,
  guideCommand,
  supplierCommand,
  suppliersCommand,
} from "./commands/suppliers";
import { makeFormatter } from "./help";
import { root } from "./root";
import { answerSchemaRequest } from "./schema";
import { readTerminal } from "./terminal";
import { bodyForExit, EXIT, machineOutput } from "./failure";

const commandConsole: Console.Console = globalThis.console;

const cli = root.pipe(
  Command.withSubcommands([
    searchCommand,
    categoriesCommand,
    productCommand,
    optionsCommand,
    fitCommand,
    compareCommand,
    priceListCommand,
    matrixCommand,
    priceCommand,
    fallbackCommand,
    auditCommand,
    deadlinesCommand,
    printifyProvidersCommand,
    planBreakevenCommand,
    sellerToolsCommand,
    whatToSellCommand,
    suppliersCommand,
    supplierCommand,
    guideCommand,
    alertsCommand,
    configCommand,
    skillsCommand,
  ]),
  Command.provideSync(Console.Console, commandConsole)
);

const parseErrorConsole = Layer.succeed(Console.Console, {
  ...commandConsole,
  log: (...args: readonly unknown[]) => {
    if (args.length === 1 && args[0] === "") return;
    commandConsole.log(...args);
  },
});

const KNOWN_COMMANDS: ReadonlySet<string> = new Set([
  "search",
  "categories",
  "product",
  "options",
  "fit",
  "compare",
  "price-list",
  "matrix",
  "price",
  "fallback",
  "audit",
  "deadlines",
  "printify-providers",
  "plan-breakeven",
  "seller-tools",
  "what-to-sell",
  "suppliers",
  "supplier",
  "guide",
  "alerts",
  "config",
  "skills",
  "config set",
  "config show",
  "config reset",
  "skills add",
]);
const GROUP_COMMANDS = new Set(["config", "skills"]);

function withDefaultHelp(args: readonly string[]) {
  const words = args.filter(token => !token.startsWith("-"));
  const first = words[0];
  const needsHelp =
    args.length === 0 ||
    (words.length === 1 && first !== undefined && GROUP_COMMANDS.has(first));
  return needsHelp ? [...args, "--help"] : [...args];
}

const argv = withDefaultHelp(process.argv.slice(2));
const terminal = readTerminal(process.env, process.stdout, process.stderr);

const schema = answerSchemaRequest(argv);
if (schema.kind === "print") {
  process.stdout.write(`${schema.text}\n`);
} else if (schema.kind === "unsupported") {
  process.stderr.write(
    `error: ${schema.command} has no input schema; it does not call the API.\n`
  );
  process.exitCode = 1;
} else {
  const layer = Layer.mergeAll(
    NodeServices.layer,
    CliOutput.layer(makeFormatter(terminal, argv, KNOWN_COMMANDS)),
    CliConfig.layer({ builtIns: [GlobalFlag.Help, GlobalFlag.Version] }),
    parseErrorConsole
  );
  Command.runWith(cli, { version: VERSION })(argv).pipe(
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
