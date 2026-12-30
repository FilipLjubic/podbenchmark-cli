import { CLI_SHARED_FLAGS } from "shared/cli/shared-flags";
import { makeStyle } from "./style";
import type { Terminal } from "./terminal";

const AGENT_NOTES = [
  "Use --json (it is on automatically here) and read the fields; null means unknown, never 0.",
  "Flow: search → options → compare. Take option values from `options`; never guess a size or color.",
  "`--schema` lists the fields of any command; `--schema --full` is the complete JSON Schema.",
  "`skills add` installs these instructions for your agent.",
] as const;

export const agentBlock = (terminal: Terminal) => {
  if (!terminal.agent) return "";
  const style = makeStyle(terminal.color);
  return `${style.bold("AGENTS:")}\n${AGENT_NOTES.map(note => `  ${note}`).join("\n")}\n\n`;
};

export const ROOT_DESCRIPTION =
  "Compare print-on-demand supplier prices: product cost, shipping and delivered total, by size, color and destination.";

export const ROOT_EXAMPLES = [
  {
    command: "podbenchmark search bella canvas 3001",
    description: "1. Find the product",
  },
  {
    command: "podbenchmark options bella-canvas-3001 m black",
    description: "2. See the exact size and color values",
  },
  {
    command:
      "podbenchmark compare bella-canvas-3001 --size m --color black --to US",
    description: "3. Compare suppliers",
  },
  {
    command: "podbenchmark skills add",
    description: "Teach your coding agent these steps",
  },
] as const;

export const ROOT_HELP_COMMANDS = [
  {
    name: "search",
    description:
      "Find products by type, brand or model, with the lowest delivered price for a destination.",
  },
  {
    name: "categories",
    description:
      "Browse product categories with product counts and starting prices.",
  },
  {
    name: "product",
    description: "Read a product's specs, print methods and similar products.",
  },
  {
    name: "options",
    description:
      "List the sizes, colors and other choices a product comes in, and the exact values to pass to `compare`.",
  },
  {
    name: "fit",
    description:
      "Get the file size to export at each supplier, and check whether your file or printed size fits.",
  },
  {
    name: "compare",
    description:
      "Compare suppliers for one product in one size and color: product cost, shipping, delivered total and delivery time.",
  },
  {
    name: "price-list",
    description:
      "Every size and color of one product with its price, and what you keep.",
  },
  {
    name: "matrix",
    description:
      "Compare several sizes, colors or destinations of one product in one matrix.",
  },
  {
    name: "price",
    description:
      "Find the price to charge with each supplier to keep a target margin after delivered cost and platform fees.",
  },
  {
    name: "fallback",
    description:
      "Find backup POD suppliers across 1 to 5 destinations with cost and delivery deltas, artwork fit, similar blanks and switching risks.",
  },
  {
    name: "audit",
    description:
      "Price a whole shop across countries in one call: the price to charge for your margin, or what each product saves against your current supplier.",
  },
  {
    name: "deadlines",
    description:
      "Check holiday order cutoffs, Lunar New Year closures, arrival feasibility and handoff-lag notes.",
  },
  {
    name: "printify-providers",
    description:
      "Compare Printify print providers by performance score, shipping, delivery days, stock, cheapest share, quality notes and retired aliases.",
  },
  {
    name: "plan-breakeven",
    description:
      "Calculate whether a supplier's paid plan pays for itself across your monthly product mix, including fees, savings/order, breakeven orders/mo and spend unlock thresholds.",
  },
  {
    name: "seller-tools",
    description:
      "Find related POD seller software (storefronts, Etsy SEO, mockups, design, bulk automation) and free POD Benchmark calculators with pricing, caveats, and optional stack cost.",
  },
  {
    name: "what-to-sell",
    description:
      "Product ideas for one country from what buyers bought last month, with the usual price, what you keep and a supplier.",
  },
  {
    name: "suppliers",
    description: "List the suppliers POD Benchmark compares.",
  },
  {
    name: "supplier",
    description:
      "How a supplier works (plans, fees, branding, where it prints), or with --prices where it is cheapest.",
  },
  {
    name: "guide",
    description:
      "One supplier to start with and one backup for what you sell, then the rest that fit your shop.",
  },
  {
    name: "alerts",
    description: "Prepare a price alert link for a supplier, category or product.",
  },
  {
    name: "config",
    description:
      "Save defaults so you do not repeat --to, --current, --on and --shop-in.",
  },
  {
    name: "skills",
    description: "Install podbenchmark instructions for AI coding agents.",
  },
] as const;

const GROUP_SUBCOMMANDS = [
  "config set",
  "config show",
  "config reset",
  "skills add",
] as const;

export const KNOWN_COMMANDS: ReadonlySet<string> = new Set([
  ...ROOT_HELP_COMMANDS.map(entry => entry.name),
  ...GROUP_SUBCOMMANDS,
]);

const GLOBAL_FLAG_LINES = [
  {
    label: `--${CLI_SHARED_FLAGS.to.name} <string>`,
    description: CLI_SHARED_FLAGS.to.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.currency.name} <string>`,
    description: CLI_SHARED_FLAGS.currency.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.json.name}`,
    description: CLI_SHARED_FLAGS.json.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.table.name}`,
    description: CLI_SHARED_FLAGS.table.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.schema.name}`,
    description: CLI_SHARED_FLAGS.schema.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.dryRun.name}`,
    description: CLI_SHARED_FLAGS.dryRun.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.limit.name} <integer>`,
    description: CLI_SHARED_FLAGS.limit.description,
  },
  {
    label: `--${CLI_SHARED_FLAGS.offset.name} <integer>`,
    description: CLI_SHARED_FLAGS.offset.description,
  },
  {
    label: "-h, --help",
    description: "Show help information.",
  },
  {
    label: "-v, --version",
    description: "Show version information.",
  },
] as const;

export function formatRootHelp(terminal: Terminal, version: string): string {
  const style = makeStyle(terminal.color);
  const commandWidth = Math.max(
    ...ROOT_HELP_COMMANDS.map(entry => entry.name.length)
  );
  const flagWidth = Math.max(...GLOBAL_FLAG_LINES.map(flag => flag.label.length));

  const lines = [
    `${agentBlock(terminal)}${style.bold(`podbenchmark v${version}`)}`,
    "",
    style.bold("USAGE"),
    "  podbenchmark [flags] <subcommand>",
    "",
    style.bold("DESCRIPTION"),
    `  ${ROOT_DESCRIPTION}`,
    "",
    style.bold("SUBCOMMANDS"),
    ...ROOT_HELP_COMMANDS.map(
      entry =>
        `  ${style.cyan(entry.name.padEnd(commandWidth))}  ${entry.description}`
    ),
    "",
    style.bold("GLOBAL FLAGS"),
    ...GLOBAL_FLAG_LINES.map(
      flag =>
        `  ${style.cyan(flag.label.padEnd(flagWidth))}  ${flag.description}`
    ),
    "",
    style.bold("EXAMPLES"),
    ...ROOT_EXAMPLES.map(
      example => `  ${example.command}\n    ${style.dim(example.description)}`
    ),
  ];

  return `${lines.join("\n")}\n`;
}
