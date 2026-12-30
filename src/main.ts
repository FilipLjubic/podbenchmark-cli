import pkg from "../package.json";
import { formatRootHelp, KNOWN_COMMANDS } from "./root-help";
import { readTerminal } from "./terminal";

const GROUP_COMMANDS = new Set(["config", "skills"]);
const ROOT_VALUE_FLAGS = new Set(["--to", "--currency", "--limit", "--offset"]);

function withDefaultHelp(args: readonly string[]) {
  const tokens: string[] = [];
  const separator = args.indexOf("--");
  const end = separator === -1 ? args.length : separator;
  for (let i = 0; i < end; i++) {
    const token = args[i];
    if (token === undefined) break;
    if (ROOT_VALUE_FLAGS.has(token)) {
      i += 1;
      continue;
    }
    tokens.push(token);
  }
  const words = tokens.filter(token => !token.startsWith("-"));
  const command = words[0];
  const argv = [...args];
  if (command && GROUP_COMMANDS.has(command) && words.length === 1)
    argv.splice(end, 0, "--help");
  return { argv, command, tokens };
}

const rawArgs = process.argv.slice(2);
if (rawArgs.length === 1 && (rawArgs[0] === "--version" || rawArgs[0] === "-v")) {
  process.stdout.write(`podbenchmark v${pkg.version}\n`);
} else if (
  rawArgs.length === 0 ||
  (rawArgs.length === 1 && (rawArgs[0] === "--help" || rawArgs[0] === "-h"))
) {
  process.stdout.write(
    formatRootHelp(
      readTerminal(process.env, process.stdout, process.stderr),
      pkg.version
    )
  );
} else {
  const { argv, command, tokens } = withDefaultHelp(rawArgs);
  if (tokens.includes("--schema")) {
    const { answerSchema } = await import("./run");
    const schema = await answerSchema(tokens);
    if (schema.kind === "print") {
      process.stdout.write(`${schema.text}\n`);
    } else if (schema.kind !== "none") {
      if (schema.text) process.stdout.write(`${schema.text}\n`);
      process.stderr.write(`error: ${schema.message}\n`);
      process.exitCode = 1;
    }
  } else {
    const { runCli } = await import("./run");
    await runCli(argv, command, pkg.version, KNOWN_COMMANDS);
  }
}
