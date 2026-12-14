import { describe, expect, test } from "bun:test";

const MAIN = new URL("../src/main.ts", import.meta.url).pathname;

async function run(args: readonly string[]) {
  const child = Bun.spawn(["bun", MAIN, ...args], {
    env: { ...process.env, NO_COLOR: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

describe("podbenchmark parse errors", () => {
  test("print the usage error alone, with no blank help line", async () => {
    const { stdout, stderr, exitCode } = await run(["compare", "--bogus"]);
    expect(exitCode).toBe(1);
    expect(stdout.startsWith("{")).toBe(true);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(stderr).toBe(
      "error: Unrecognized flag: --bogus\nRun podbenchmark compare --help for the flags.\n"
    );
  });

  test("name an unknown command", async () => {
    const { stdout, stderr, exitCode } = await run(["frobnicate"]);
    expect(exitCode).toBe(1);
    expect(stdout.startsWith("{")).toBe(true);
    expect(stderr).toBe(
      'error: Unknown command "frobnicate".\nRun podbenchmark --help for the flags.\n'
    );
  });
});

describe("podbenchmark --version", () => {
  test("prints the version on one line", async () => {
    const { stdout, exitCode } = await run(["--version"]);
    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/^podbenchmark v\d+\.\d+\.\d+\n$/);
  });
});

describe("fit", () => {
  test("sends the upright dimensions and only complete method and placement pairs", async () => {
    const { stdout, exitCode }=await run(["fit","gildan-64000","--width","30","--height","40","--unit","cm","--size","L","--method","dtg","--placement","front","--to","GB","--dry-run"]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({body:{canonicalProductId:"gildan-64000",destination:"GB",design:{width:30,height:40,unit:"cm"},print:{method:"dtg",placement:"front"},sizes:["L"]}});
    expect((await run(["fit","gildan-64000","--method","dtg","--dry-run"])).exitCode).toBe(1);
    expect((await run(["fit","gildan-64000","--width","30","--dry-run"])).exitCode).toBe(1);
  });
});

describe("alerts", () => {
  test("prepares a product watch without email", async () => {
    const { stdout, exitCode } = await run([
      "alerts",
      "printful",
      "--product",
      "gildan-5000",
      "--to",
      "GB",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      body: {
        supplierId: "printful",
        destination: "GB",
        watch: { canonicalProductId: "gildan-5000" },
      },
    });
  });

  test("rejects a product and category together", async () => {
    const { exitCode } = await run([
      "alerts",
      "printful",
      "--product",
      "gildan-5000",
      "--category",
      "t-shirts",
      "--dry-run",
    ]);
    expect(exitCode).toBe(1);
  });
});
