import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CLI_SHARED_FLAGS } from "shared/cli/shared-flags";
import pkg from "../package.json";
import { root } from "./root";
import {
  formatRootHelp,
  KNOWN_COMMANDS,
  ROOT_DESCRIPTION,
  ROOT_EXAMPLES,
  ROOT_HELP_COMMANDS,
} from "./root-help";
import { COMMAND_LOADERS } from "./run";

const CLI_DIR = resolve(import.meta.dir, "..");
const REPO_ROOT = resolve(CLI_DIR, "../..");
const MAIN_PATH = resolve(import.meta.dir, "main.ts");
const DIST_DIR = resolve(CLI_DIR, "dist");
const DIST_ENTRY = resolve(DIST_DIR, "podbenchmark.mjs");

function cleanEnv(extra: Record<string, string> = {}) {
  return {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    NO_COLOR: "1",
    ...extra,
  };
}

function runCliProcess(
  command: string,
  entry: string,
  args: readonly string[],
  extraEnv: Record<string, string> = {}
) {
  return Bun.spawnSync([command, entry, ...args], {
    cwd: REPO_ROOT,
    env: cleanEnv(extraEnv),
    stdout: "pipe",
    stderr: "pipe",
  });
}

describe("CLI fast-path root help and packaging parity", () => {
  test("ROOT_HELP_COMMANDS matches run.ts COMMAND_LOADERS and loaded command metadata verbatim", async () => {
    const loaderNames = Object.keys(COMMAND_LOADERS).sort();
    const helpNames = ROOT_HELP_COMMANDS.map(entry => entry.name).sort();
    expect(helpNames).toEqual(loaderNames);
    expect(KNOWN_COMMANDS.has("what-to-sell")).toBe(true);

    const loaded = await Promise.all(
      Object.entries(COMMAND_LOADERS).map(async ([name, load]) => [
        name,
        await load(),
      ] as const)
    );
    const byName = new Map(loaded);

    for (const entry of ROOT_HELP_COMMANDS) {
      const command = byName.get(entry.name);
      expect(command).toBeDefined();
      expect(command?.name).toBe(entry.name);
      expect(command?.description).toBe(entry.description);
      for (const group of command?.subcommands ?? []) {
        for (const sub of group.commands) {
          expect(KNOWN_COMMANDS.has(`${entry.name} ${sub.name}`)).toBe(true);
        }
      }
    }
  });

  test("ROOT_DESCRIPTION and ROOT_EXAMPLES match root.ts verbatim", () => {
    expect(ROOT_DESCRIPTION).toBe(root.description);
    expect(ROOT_EXAMPLES).toEqual(root.examples);
  });

  test("formatRootHelp includes version, every command, every shared flag, and agent notes only for agents", () => {
    const plain = formatRootHelp(
      {
        stdoutIsTty: false,
        stderrIsTty: false,
        columns: 100,
        color: false,
        colorErr: false,
        agent: null,
      },
      pkg.version
    );
    expect(plain).toContain(`podbenchmark v${pkg.version}`);
    expect(plain).not.toContain("AGENTS:");
    for (const entry of ROOT_HELP_COMMANDS) {
      expect(plain).toContain(entry.name);
      expect(plain).toContain(entry.description);
    }
    for (const flag of Object.values(CLI_SHARED_FLAGS)) {
      expect(plain).toContain(`--${flag.name}`);
      expect(plain).toContain(flag.description);
    }

    const forAgent = formatRootHelp(
      {
        stdoutIsTty: false,
        stderrIsTty: false,
        columns: 100,
        color: false,
        colorErr: false,
        agent: { id: "claude-code", name: "Claude Code" },
      },
      pkg.version
    );
    expect(forAgent.startsWith("AGENTS:\n")).toBe(true);
  });

  test("main.ts handles --version, -v, --help, -h, no-args, and compare --help", () => {
    for (const flag of ["--version", "-v"]) {
      const result = runCliProcess(process.execPath, MAIN_PATH, [flag]);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toBe(`podbenchmark v${pkg.version}\n`);
    }

    for (const args of [[], ["--help"], ["-h"]] as const) {
      const result = runCliProcess(process.execPath, MAIN_PATH, args);
      expect(result.exitCode).toBe(0);
      const output = result.stdout.toString();
      expect(output).toContain(`podbenchmark v${pkg.version}`);
      expect(output).toContain("what-to-sell");
      expect(output).toContain("--to");
    }

    const agentHelp = runCliProcess(process.execPath, MAIN_PATH, ["--help"], {
      CLAUDECODE: "1",
    });
    expect(agentHelp.exitCode).toBe(0);
    expect(agentHelp.stdout.toString()).toContain("AGENTS:");

    const compareHelp = runCliProcess(process.execPath, MAIN_PATH, [
      "compare",
      "--help",
    ]);
    expect(compareHelp.exitCode).toBe(0);
    expect(compareHelp.stdout.toString()).toContain("compare");
    expect(compareHelp.stdout.toString()).toContain("--size");
  });

  test.skipIf(!existsSync(DIST_ENTRY))(
    "built dist keeps a tiny 2-file entry without effect or zod",
    () => {
      expect(readdirSync(DIST_DIR).sort()).toEqual([
        "podbenchmark.mjs",
        "run.mjs",
      ]);
      const entrySource = readFileSync(DIST_ENTRY, "utf8");
      expect(entrySource).toContain("./run.mjs");
      expect(entrySource).not.toContain("~effect/");
      expect(entrySource).not.toContain("ZodError");
      expect(entrySource.length).toBeLessThan(16_384);

      const versionRun = runCliProcess("node", DIST_ENTRY, ["--version"]);
      expect(versionRun.exitCode).toBe(0);
      expect(versionRun.stdout.toString()).toBe(
        `podbenchmark v${pkg.version}\n`
      );

      const helpRun = runCliProcess("node", DIST_ENTRY, ["--help"]);
      expect(helpRun.exitCode).toBe(0);
      expect(helpRun.stdout.toString()).toContain("what-to-sell");

      const compareRun = runCliProcess("node", DIST_ENTRY, [
        "compare",
        "--help",
      ]);
      expect(compareRun.exitCode).toBe(0);
      expect(compareRun.stdout.toString()).toContain("--size");
    }
  );
});
