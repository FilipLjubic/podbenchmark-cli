import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAIN = new URL("../src/main.ts", import.meta.url).pathname;

async function run(
  args: readonly string[],
  stdinText?: string,
  extraEnv?: Readonly<Record<string, string>>
) {
  const child = Bun.spawn(["bun", MAIN, ...args], {
    env: { ...process.env, NO_COLOR: "1", ...extraEnv },
    stdin: stdinText === undefined ? "ignore" : new TextEncoder().encode(stdinText),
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

describe("fallback", () => {
  test("builds find_fallback_supplier payload for product, multi-destination, choices, and --similar", async () => {
    const { stdout, exitCode } = await run([
      "fallback",
      "bella-canvas-3001",
      "--from",
      "printful",
      "--to",
      "US,GB",
      "--choice",
      "size=m",
      "--choice",
      "color=black",
      "--similar",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/find_fallback_supplier",
      body: {
        canonicalProductId: "bella-canvas-3001",
        currentSupplier: "printful",
        destinations: ["US", "GB"],
        choices: { size: "m", color: "black" },
        includeSimilarBlanks: true,
        includeQualityRisks: true,
        pricingTier: "base",
        limit: 5,
      },
    });
  });

  test("leaves similar products to the service and says where the seller sells", async () => {
    const plain = await run(
      ["fallback", "bella-canvas-3001", "--from", "printful", "--dry-run"],
      undefined,
      { PODBENCHMARK_ON: "shopify" }
    );
    const { body } = JSON.parse(plain.stdout);
    expect(body).not.toHaveProperty("includeSimilarBlanks");
    expect(body.salesChannel).toBe("shopify");
    const flagged = await run(
      ["fallback", "bella-canvas-3001", "--from", "printful", "--on", "etsy", "--dry-run"],
      undefined,
      { PODBENCHMARK_ON: "shopify" }
    );
    expect(JSON.parse(flagged.stdout).body.salesChannel).toBe("etsy");
  });

  test("supports --url and --query and validates --from and destinations", async () => {
    const byUrl = await run([
      "fallback",
      "--url",
      "https://printify.com/app/products/12/bella-canvas/unisex-jersey-short-sleeve-tee",
      "--from",
      "printify",
      "--to",
      "DE",
      "--dry-run",
    ]);
    expect(byUrl.exitCode).toBe(0);
    expect(JSON.parse(byUrl.stdout)).toMatchObject({
      body: {
        supplierUrl:
          "https://printify.com/app/products/12/bella-canvas/unisex-jersey-short-sleeve-tee",
        currentSupplier: "printify",
        destinations: ["DE"],
        currency: "EUR",
      },
    });

    const byQuery = await run([
      "fallback",
      "--query",
      "gildan 5000",
      "--from",
      "printful",
      "--to",
      "US",
      "--dry-run",
    ]);
    expect(byQuery.exitCode).toBe(0);
    expect(JSON.parse(byQuery.stdout)).toMatchObject({
      body: { query: "gildan 5000", currentSupplier: "printful" },
    });

    expect(
      (
        await run([
          "fallback",
          "bella-canvas-3001",
          "--to",
          "US",
          "--dry-run",
        ])
      ).exitCode
    ).toBe(1);

    expect(
      (
        await run([
          "fallback",
          "bella-canvas-3001",
          "--from",
          "printful",
          "--to",
          "US,JP",
          "--dry-run",
        ])
      ).exitCode
    ).toBe(1);
  });
});

describe("audit", () => {
  test("accepts repeatable --item flags with multi-destination and currency", async () => {
    const { stdout, exitCode } = await run([
      "audit",
      "--item",
      "bella-canvas-3001",
      "--item",
      "https://printify.com/app/products/12/bella-canvas/unisex-jersey-short-sleeve-tee",
      "--item",
      "11 oz ceramic mug",
      "--from",
      "printful",
      "--to",
      "US,GB",
      "--currency",
      "USD",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/audit_catalog",
      body: {
        items: [
          { canonicalProductId: "bella-canvas-3001" },
          {
            supplierUrl:
              "https://printify.com/app/products/12/bella-canvas/unisex-jersey-short-sleeve-tee",
          },
          { query: "11 oz ceramic mug" },
        ],
        destinations: ["US", "GB"],
        currentSupplier: "printful",
        currency: "USD",
        pricingTier: "base",
      },
    });
  });

  test("accepts --file JSON and stdin JSON, and rejects empty input", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pod-cli-audit-"));
    try {
      const file = join(dir, "catalog.json");
      writeFileSync(
        file,
        JSON.stringify({
          items: [
            {
              id: "tee-1",
              canonicalProductId: "bella-canvas-3001",
              monthlyUnitsByDestination: { US: 100, GB: 40 },
            },
          ],
          destinations: ["US", "GB"],
          currentSupplier: "printful",
        })
      );
      const fromFile = await run(["audit", "--file", file, "--dry-run"]);
      expect(fromFile.exitCode).toBe(0);
      expect(JSON.parse(fromFile.stdout)).toMatchObject({
        body: {
          items: [
            {
              id: "tee-1",
              canonicalProductId: "bella-canvas-3001",
              monthlyUnitsByDestination: { US: 100, GB: 40 },
            },
          ],
          destinations: ["US", "GB"],
          currentSupplier: "printful",
        },
      });

      const fromStdin = await run(
        ["audit", "--file", "-", "--to", "DE", "--dry-run"],
        JSON.stringify([{ canonicalProductId: "gildan-5000" }])
      );
      expect(fromStdin.exitCode).toBe(0);
      expect(JSON.parse(fromStdin.stdout)).toMatchObject({
        body: {
          items: [{ canonicalProductId: "gildan-5000" }],
          destinations: ["DE"],
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    expect((await run(["audit", "--dry-run"])).exitCode).toBe(1);
  });
});

describe("deadlines", () => {
  test("builds check_order_deadlines payload", async () => {
    const { stdout, exitCode } = await run([
      "deadlines",
      "--to",
      "GB",
      "--season",
      "christmas-2026",
      "--target-date",
      "2026-12-20",
      "--order-date",
      "2026-12-01",
      "--product-group",
      "apparel",
      "--supplier",
      "printful",
      "--supplier",
      "gelato",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/check_order_deadlines",
      body: {
        destination: "GB",
        season: "christmas-2026",
        targetDate: "2026-12-20",
        orderDate: "2026-12-01",
        productGroup: "apparel",
        supplierIds: ["printful", "gelato"],
        includeObservedLag: true,
      },
    });
  });
});

describe("EU countries", () => {
  const sent = async (args: readonly string[]) => {
    const { stdout, stderr } = await run([...args, "--dry-run"]);
    expect(stderr).toBe("");
    return JSON.parse(stdout).body;
  };

  test("sends the country asked for, priced in euros", async () => {
    const [compare, fallback, matrix] = await Promise.all([
      sent(["compare", "bella-canvas-3001", "--to", "croatia", "--sell-for", "25", "--on", "etsy", "--shop-in", "pl"]),
      sent(["fallback", "bella-canvas-3001", "--from", "printful", "--to", "FR"]),
      sent(["matrix", "bella-canvas-3001", "--select", "size=m", "--to", "IT,US"]),
    ]);
    expect(compare).toMatchObject({
      destination: "HR",
      currency: "EUR",
      shopLocation: "PL",
    });
    expect(fallback).toMatchObject({ destinations: ["FR"], currency: "EUR" });
    expect(matrix.selections).toMatchObject([
      { destination: "IT", currency: "EUR" },
      { destination: "US", currency: "USD" },
    ]);
  });

  test("says which countries work when one doesn't", async () => {
    const { stdout } = await run(["compare", "bella-canvas-3001", "--to", "JP"]);
    expect(JSON.parse(stdout).error.message).toBe(
      '--to "JP" is not one of US, GB, CA, AU or an EU country such as DE or FR.'
    );
  });
});

describe("matrix", () => {
  test("expands --select across --to destinations and preserves explicit overrides", async () => {
    const expanded = await run([
      "matrix",
      "bella-canvas-3001",
      "--select",
      "size=m,color=black",
      "--select",
      "size=l,color=black",
      "--to",
      "US,GB",
      "--dry-run",
    ]);
    expect(expanded.exitCode).toBe(0);
    expect(JSON.parse(expanded.stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/compare_options",
      body: {
        canonicalProductId: "bella-canvas-3001",
        pricingTier: "base",
        selections: [
          {
            destination: "US",
            currency: "USD",
            choices: { size: "m", color: "black" },
          },
          {
            destination: "GB",
            currency: "GBP",
            choices: { size: "m", color: "black" },
          },
          {
            destination: "US",
            currency: "USD",
            choices: { size: "l", color: "black" },
          },
          {
            destination: "GB",
            currency: "GBP",
            choices: { size: "l", color: "black" },
          },
        ],
      },
    });

    const explicit = await run([
      "matrix",
      "bella-canvas-3001",
      "--select",
      "to=DE,currency=EUR,label=EU-M,size=m,color=black",
      "--plan",
      "tier1",
      "--dry-run",
    ]);
    expect(explicit.exitCode).toBe(0);
    expect(JSON.parse(explicit.stdout)).toMatchObject({
      body: {
        canonicalProductId: "bella-canvas-3001",
        pricingTier: "tier1",
        selections: [
          {
            destination: "DE",
            currency: "EUR",
            label: "EU-M",
            choices: { size: "m", color: "black" },
          },
        ],
      },
    });
  });
});

describe("a request in a file", () => {
  const sent = async (
    args: readonly string[],
    body: object,
    env?: Record<string, string>
  ) => {
    const { stdout, exitCode } = await run(
      [...args, "--file", "-", "--dry-run"],
      JSON.stringify(body),
      env
    );
    return { exitCode, ...JSON.parse(stdout) };
  };
  const requests = [
    {
      args: ["audit"],
      body: {
        items: [{ id: "tee", canonicalProductId: "gildan-5000" }],
        destinations: ["GB"],
        currency: "EUR",
        currentSupplier: "printful",
        pricingTier: "tier1",
        targetMargin: 35,
        salesChannel: "shopify",
        shopLocation: "US",
      },
    },
    {
      args: ["plan-breakeven", "printify"],
      body: {
        destination: "GB",
        currency: "EUR",
        billingCycle: "annual",
        customMonthlyFee: 19,
        items: [{ canonicalProductId: "gildan-5000", monthlyOrders: 40 }],
      },
    },
    {
      args: ["matrix", "gildan-5000"],
      body: {
        selections: [
          { destination: "GB", currency: "EUR", choices: { size: "m" }, label: "M" },
        ],
        suppliers: ["printful"],
        pricingTier: "tier1",
      },
    },
  ];

  test.each(requests)("$args sends every field, whatever is saved", async ({ args, body }) => {
    const request = await sent(args, body, {
      PODBENCHMARK_TO: "CA",
      PODBENCHMARK_CURRENCY: "CAD",
      PODBENCHMARK_ON: "etsy",
      PODBENCHMARK_SHOP_IN: "CA",
      PODBENCHMARK_CURRENT: "gelato",
    });
    expect(request.body).toMatchObject(body);
  });

  test.each(requests)("$args names a field the service doesn't have", async ({ args, body }) => {
    const request = await sent(args, { ...body, margn: 35 });
    expect(request.exitCode).toBe(1);
    expect(request.error.message).toContain('"margn"');
  });

  test("a flag wins over the file, and blank fields count as left out", async () => {
    const { args, body } = requests[0]!;
    const request = await sent(
      [...args, "--margin", "20", "--to", "US", "--on", "etsy"],
      { ...body, currency: "", currentSupplier: null }
    );
    expect(request.body).toMatchObject({
      targetMargin: 20,
      destinations: ["US"],
      salesChannel: "etsy",
    });
    expect(request.body).not.toHaveProperty("currency");
    expect(request.body).not.toHaveProperty("currentSupplier");
  });
});

describe("price-list", () => {
  test("asks for every size and color in one request", async () => {
    const all = await run([
      "price-list",
      "rabbit-skins-3321",
      "--supplier",
      "Gelato",
      "--to",
      "CA",
      "--sell-for",
      "44.99",
      "--on",
      "etsy",
      "--dry-run",
    ]);
    expect(all.exitCode).toBe(0);
    expect(JSON.parse(all.stdout)).toEqual({
      method: "POST",
      url: "https://podbenchmark.com/api/v1/tools/compare_options",
      body: {
        canonicalProductId: "rabbit-skins-3321",
        destinations: ["CA"],
        suppliers: ["gelato"],
        sellingPrice: 44.99,
        salesChannel: "etsy",
        shopLocation: "CA",
        pricingTier: "base",
      },
    });
  });

  test("needs a currency when one selling price covers several countries", async () => {
    const mixed = await run([
      "price-list",
      "bella-canvas-3001",
      "--to",
      "US,GB",
      "--sell-for",
      "25",
      "--dry-run",
    ]);
    expect(mixed.exitCode).toBe(1);
    expect(mixed.stdout).toContain("--currency");
  });
});

describe("supplier --signals", () => {
  test("requests seller_signals alone and combined with facts", async () => {
    const signalsOnly = await run([
      "supplier",
      "printify",
      "--signals",
      "--dry-run",
    ]);
    expect(signalsOnly.exitCode).toBe(0);
    expect(JSON.parse(signalsOnly.stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/get_supplier",
      body: {
        supplierId: "printify",
        include: ["seller_signals"],
      },
    });

    const combined = await run([
      "supplier",
      "printify",
      "--facts",
      "--signals",
      "--dry-run",
    ]);
    expect(combined.exitCode).toBe(0);
    expect(JSON.parse(combined.stdout)).toMatchObject({
      body: {
        supplierId: "printify",
        include: ["facts", "seller_signals"],
      },
    });
  });
});

describe("command --schema", () => {
  test("lists Wave 1 and Wave 2 commands and prints individual tool schemas", async () => {
    const all = await run(["--schema"]);
    expect(all.exitCode).toBe(0);
    const parsed = JSON.parse(all.stdout) as Record<string, { tool: string }>;
    expect(parsed.fallback?.tool).toBe("find_fallback_supplier");
    expect(parsed.audit?.tool).toBe("audit_catalog");
    expect(parsed.deadlines?.tool).toBe("check_order_deadlines");
    expect(parsed.matrix?.tool).toBe("compare_options");
    expect(parsed["printify-providers"]?.tool).toBe("compare_printify_providers");
    expect(parsed["plan-breakeven"]?.tool).toBe("calculate_plan_breakeven");

    await Promise.all(
      (
        [
          ["fallback", "find_fallback_supplier"],
          ["audit", "audit_catalog"],
          ["deadlines", "check_order_deadlines"],
          ["matrix", "compare_options"],
          ["printify-providers", "compare_printify_providers"],
          ["plan-breakeven", "calculate_plan_breakeven"],
        ] as const
      ).map(async ([cmd, tool]) => {
        const single = await run([cmd, "--schema"]);
        expect(single.exitCode).toBe(0);
        expect(JSON.parse(single.stdout)).toMatchObject({ command: cmd, tool });
      })
    );
  });

  test("fits an agent's window and says how each field is set", async () => {
    const [all, single, full] = await Promise.all([
      run(["--schema"]),
      run(["compare", "--schema"]),
      run(["compare", "--schema", "--full"]),
    ]);
    expect(all.stdout.length).toBeLessThan(8_000);
    expect(single.stdout.length).toBeLessThan(8_000);
    const { input, output } = JSON.parse(single.stdout) as {
      input: Record<string, string>;
      output: Record<string, string>;
    };
    expect(input["destination"]).toStartWith("--to; required;");
    expect(input["currency"]).toStartWith("--currency; USD|EUR|GBP|AUD|CAD.");
    expect(output["decision"]).toStartWith("{ answer, start, backup }.");
    expect(JSON.parse(full.stdout)).toMatchObject({
      input: { type: "object", required: expect.any(Array) },
    });
  });
});

describe("printify-providers", () => {
  test("builds compare_printify_providers payload from flags and rejects invalid sort", async () => {
    const { stdout, exitCode } = await run([
      "printify-providers",
      "--to",
      "GB",
      "--provider",
      "monster-digital",
      "--provider",
      "swiftpod",
      "--category",
      "t-shirts",
      "--technology",
      "dtg",
      "--no-choice",
      "--sort",
      "cheapest",
      "--limit",
      "5",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/compare_printify_providers",
      body: {
        destination: "GB",
        providerIds: ["monster-digital", "swiftpod"],
        category: "t-shirts",
        technology: "dtg",
        includeChoice: false,
        sortBy: "cheapest",
        limit: 5,
      },
    });

    expect(
      (await run(["printify-providers", "--sort", "bogus", "--dry-run"])).exitCode
    ).toBe(1);
  });

  test("renders terminal table and raw JSON against a real local server", async () => {
    const received: Array<{ path: string; body: unknown }> = [];
    const payload = {
      ok: true,
      answer: "On Printify, pick Monster Digital.",
      destination: "US",
      checkedAt: "2026-12-19T12:00:00Z",
      addedAfterThisVersion: true,
      providers: [
        {
          addedAfterThisVersion: { nested: true },
          providerId: "printify-choice",
          slug: "printify-choice",
          name: "Printify Choice",
          country: "US",
          isRoutingProgram: true,
          score: {
            overall: 9.1,
            quality: 9.2,
            productionSpeed: 9.0,
            samplesAndShipping: 9.1,
            scoreDate: "2026-12-01",
            sourceAttribution: "Printify Performance Score (0-10)",
          },
          status: "ships",
          products: 140,
          offers: 2800,
          inStockShare: 0.96,
          shipping: 4.95,
          currency: "USD",
          productionDays: { min: 1, max: 3 },
          deliveryDays: { min: 3, max: 7 },
          cheapestShare: 0.42,
          topRivals: [],
          brandingTags: ["neck-label"],
          technologies: ["dtg"],
          qualityNotes: ["Auto-routes across top-rated US facilities."],
        },
        {
          providerId: "monster-digital",
          slug: "monster-digital",
          name: "Monster Digital",
          country: "US",
          isRoutingProgram: false,
          score: {
            overall: 8.8,
            quality: 8.9,
            productionSpeed: 8.7,
            samplesAndShipping: 8.6,
            scoreDate: "2026-12-01",
            sourceAttribution: "Printify Performance Score (0-10)",
          },
          status: "ships",
          products: 95,
          offers: 1900,
          inStockShare: 0.92,
          shipping: 4.75,
          currency: "USD",
          productionDays: { min: 2, max: 4 },
          deliveryDays: { min: 4, max: 8 },
          cheapestShare: 0.31,
          topRivals: [],
          brandingTags: [],
          technologies: ["dtg"],
          qualityNotes: ["Consistent DTG white-underbase on dark tees."],
        },
      ],
      retiredAliases: [
        {
          requested: "my-locker",
          aliasSlug: "my-locker",
          legacyName: "MyLocker",
          status: "retired",
          replacementProviderId: "colorway",
          note: "Rebranded to Colorway in Printify catalog.",
        },
      ],
      heldProviders: [
        {
          providerId: "awkward-styles",
          name: "Awkward Styles",
          reason: "Temporary fulfillment pause under review.",
          observedAt: "2026-12-10",
          sourceUrl: "https://podbenchmark.com/suppliers/printify",
        },
      ],
      url: "https://podbenchmark.com/suppliers/printify",
      caveats: [
        "Printify Choice routes orders dynamically; final printer may vary by stock.",
      ],
    };

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        const body: unknown = await req.json();
        received.push({ path: url.pathname, body });
        return new Response(JSON.stringify(payload), {
          headers: { "content-type": "application/json" },
        });
      },
    });
    try {
      const origin = server.url.origin;
      const table = await run(
        ["printify-providers", "--to", "US", "--table"],
        undefined,
        { PODBENCHMARK_API_URL: origin }
      );
      expect(table.exitCode).toBe(0);
      expect(table.stdout).toContain("On Printify, pick Monster Digital.");
      expect(table.stdout).toContain("Printify Choice");
      expect(table.stdout).toContain("routing");
      expect(table.stdout).toContain("9.1/10");
      expect(table.stdout).toContain("96%");
      expect(table.stdout).toContain("42%");
      expect(table.stdout).toContain("Monster Digital");
      expect(table.stdout).toContain("Consistent DTG white-underbase on dark tees.");
      expect(table.stdout).toContain("MyLocker");
      expect(table.stdout).toContain("colorway");
      expect(table.stdout).toContain("Printify Choice routes orders dynamically");
      expect(table.stdout).toContain("Awkward Styles");

      const json = await run(
        ["printify-providers", "--to", "US", "--json"],
        undefined,
        { PODBENCHMARK_API_URL: origin }
      );
      expect(json.exitCode).toBe(0);
      expect(JSON.parse(json.stdout)).toEqual(payload);

      expect(received[0]?.path).toBe("/api/v1/tools/compare_printify_providers");
      expect(received[0]?.body).toMatchObject({
        destination: "US",
        includeChoice: true,
        sortBy: "score",
      });
    } finally {
      server.stop(true);
    }
  });
});

describe("plan-breakeven", () => {
  test("builds calculate_plan_breakeven payload from --item flags and validates inputs", async () => {
    const { stdout, exitCode } = await run([
      "plan-breakeven",
      "printify",
      "--to",
      "GB",
      "--currency",
      "GBP",
      "--billing",
      "annual",
      "--item",
      "bella-canvas-3001:120:size=m,color=black",
      "--item",
      "gildan 5000:40",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/calculate_plan_breakeven",
      body: {
        supplierId: "printify",
        destination: "GB",
        currency: "GBP",
        billingCycle: "annual",
        items: [
          {
            canonicalProductId: "bella-canvas-3001",
            monthlyOrders: 120,
            choices: { size: "m", color: "black" },
          },
          {
            query: "gildan 5000",
            monthlyOrders: 40,
          },
        ],
      },
    });

    expect((await run(["plan-breakeven", "printify", "--dry-run"])).exitCode).toBe(1);
    expect(
      (await run(["plan-breakeven", "printify", "--item", "bella-canvas-3001", "--dry-run"])).exitCode
    ).toBe(1);
    expect(
      (await run(["plan-breakeven", "printify", "--item", "bella-canvas-3001:0", "--dry-run"])).exitCode
    ).toBe(1);
    expect(
      (await run(["plan-breakeven", "printify", "--item", "bella-canvas-3001:10", "--billing", "weekly", "--dry-run"])).exitCode
    ).toBe(1);
  });

  test("accepts --file JSON and stdin JSON", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pod-cli-plan-"));
    try {
      const file = join(dir, "mix.json");
      writeFileSync(
        file,
        JSON.stringify({
          billingCycle: "annual",
          items: [
            {
              canonicalProductId: "bella-canvas-3001",
              monthlyOrders: 80,
              choices: { size: "l", color: "white" },
            },
          ],
        })
      );
      const fromFile = await run([
        "plan-breakeven",
        "printful",
        "--file",
        file,
        "--dry-run",
      ]);
      expect(fromFile.exitCode).toBe(0);
      expect(JSON.parse(fromFile.stdout)).toMatchObject({
        body: {
          supplierId: "printful",
          billingCycle: "annual",
          items: [
            {
              canonicalProductId: "bella-canvas-3001",
              monthlyOrders: 80,
              choices: { size: "l", color: "white" },
            },
          ],
        },
      });

      const fromStdin = await run(
        ["plan-breakeven", "printify", "--file", "-", "--to", "DE", "--dry-run"],
        JSON.stringify([{ query: "11 oz mug", monthlyOrders: 25 }])
      );
      expect(fromStdin.exitCode).toBe(0);
      expect(JSON.parse(fromStdin.stdout)).toMatchObject({
        body: {
          supplierId: "printify",
          destination: "DE",
          billingCycle: "monthly",
          items: [{ query: "11 oz mug", monthlyOrders: 25 }],
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("renders terminal table and raw JSON against a real local server", async () => {
    const received: Array<{ path: string; body: unknown }> = [];
    const payload = {
      ok: true,
      supplierId: "printify",
      supplierName: "Printify",
      destination: "US",
      currency: "USD",
      billingCycle: "annual",
      plans: [
        {
          planId: "printify-premium",
          planName: "Printify Premium",
          tier: "tier1",
          monthlyTotal: 1600,
          monthlyFee: 24.99,
          feeCurrency: "USD",
          feeSource: "https://printify.com/pricing/",
          feeVerifiedAt: "2026-12-01",
          spendUnlockThreshold: null,
          totalMonthlyOrders: 100,
          comparableMonthlyOrders: 100,
          unpricedItems: 0,
          weightedSavingsPerOrder: 2.15,
          grossMonthlySavings: 215.0,
          netMonthlyBenefit: 190.01,
          annualNetBenefit: 2280.12,
          breakevenOrdersPerMonth: 12,
          recommendation: "worth_it",
          note: "Pays for itself at 12 orders/mo.",
        },
        {
          planId: "printify-enterprise",
          planName: "Printify Enterprise",
          tier: "tier2",
          monthlyTotal: 1600,
          monthlyFee: 99.0,
          feeCurrency: "USD",
          feeSource: "https://printify.com/pricing/",
          feeVerifiedAt: "2026-12-01",
          spendUnlockThreshold: {
            amount: 10000,
            currency: "USD",
            period: "annual",
            note: "Requires $10k annual spend to unlock custom pricing.",
          },
          totalMonthlyOrders: 100,
          comparableMonthlyOrders: 100,
          unpricedItems: 0,
          weightedSavingsPerOrder: 0.5,
          grossMonthlySavings: 50.0,
          netMonthlyBenefit: -49.0,
          annualNetBenefit: -588.0,
          breakevenOrdersPerMonth: 198,
          recommendation: "not_yet",
          note: "Wait until monthly volume reaches 198 orders.",
        },
      ],
      itemBreakdown: [
        {
          query: null,
          canonicalProductId: "bella-canvas-3001",
          productName: "Bella+Canvas 3001",
          optionLabel: "Adult M / Black",
          monthlyOrders: 100,
          baseBilledTotal: 16.24,
          tier1BilledTotal: 14.09,
          tier2BilledTotal: 15.74,
          tier1SavingsPerOrder: 2.15,
          tier2SavingsPerOrder: 0.5,
          dutyOutcome: "not_applicable",
          comparable: true,
          note: null,
        },
      ],
      url: "https://podbenchmark.com/suppliers/printify",
      checkedAt: "2026-12-19T12:00:00Z",
      answer: "Take Printify Premium.",
      link: null,
      affiliateDisclosure: null,
      sellerFeedback: null,
      caveats: ["Excludes sales tax and promotional discounts."],
    };

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        const body: unknown = await req.json();
        received.push({ path: url.pathname, body });
        return new Response(JSON.stringify(payload), {
          headers: { "content-type": "application/json" },
        });
      },
    });
    try {
      const origin = server.url.origin;
      const table = await run(
        [
          "plan-breakeven",
          "printify",
          "--to",
          "US",
          "--billing",
          "annual",
          "--item",
          "bella-canvas-3001:100",
          "--table",
        ],
        undefined,
        { PODBENCHMARK_API_URL: origin }
      );
      expect(table.exitCode).toBe(0);
      expect(table.stdout).toContain("Take Printify Premium.");
      expect(table.stdout).toContain("Printify Premium");
      expect(table.stdout).toContain("$24.99");
      expect(table.stdout).toContain("$2.15");
      expect(table.stdout).toContain("+$190.01");
      expect(table.stdout).toContain("12/mo");
      expect(table.stdout).toContain("worth it");
      expect(table.stdout).toContain("$10,000.00/annual");
      expect(table.stdout).toContain("not yet");
      expect(table.stdout).toContain("Bella+Canvas 3001");

      const json = await run(
        [
          "plan-breakeven",
          "printify",
          "--to",
          "US",
          "--billing",
          "annual",
          "--item",
          "bella-canvas-3001:100",
          "--json",
        ],
        undefined,
        { PODBENCHMARK_API_URL: origin }
      );
      expect(json.exitCode).toBe(0);
      expect(JSON.parse(json.stdout)).toEqual(payload);

      expect(received[0]?.path).toBe("/api/v1/tools/calculate_plan_breakeven");
      expect(received[0]?.body).toMatchObject({
        supplierId: "printify",
        destination: "US",
        billingCycle: "annual",
      });
    } finally {
      server.stop(true);
    }
  });
});

describe("seller-tools", () => {
  test("builds find_seller_tools request payload on --dry-run", async () => {
    const { stdout, exitCode } = await run([
      "seller-tools",
      "--category",
      "etsy-research",
      "--channel",
      "etsy",
      "--query",
      "seo",
      "--billing",
      "annual",
      "--monthly-orders",
      "100",
      "--profit-per-order",
      "8",
      "--no-calculators",
      "--limit",
      "5",
      "--dry-run",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      body: {
        category: "etsy-research",
        channel: "etsy",
        query: "seo",
        billing: "annual",
        monthlyOrders: 100,
        profitPerOrder: 8,
        includeFreeCalculators: false,
        limit: 5,
      },
    });
  });

  test("renders table and JSON against a real local HTTP server", async () => {
    const received: Array<{ path: string; body: unknown }> = [];
    const payload = {
      ok: true,
      checkedAt: "2026-12-20",
      filters: {
        category: "etsy-research",
        channel: "etsy",
        query: null,
        billing: "annual",
        includeFreeCalculators: false,
        limit: 12,
      },
      tools: [
        {
          id: "everbee",
          name: "EverBee",
          category: "etsy-research",
          channels: ["etsy"],
          summary: "Etsy product research and analytics.",
          bestFor: "Validating niches",
          freeTier: true,
          startingMonthlyUsd: 39,
          startingAnnualMonthlyUsd: 24.99,
          pricingNotes: "Growth $39/mo ($24.99/mo annual).",
          caveats: ["Modeled revenue estimates."],
          url: "https://www.everbee.io/pricing",
          isAffiliate: false,
        },
      ],
      stackEstimate: {
        billing: "annual",
        includedToolIds: ["everbee"],
        monthlyFixedUsd: 24.99,
        annualFixedUsd: 299.88,
        breakevenOrdersPerMonth: 4,
        netAnnualAfterStackUsd: 9300.12,
        note: "Sums starting annual USD prices for: everbee.",
      },
      affiliateDisclosure: null,
      detailsUrl: "https://podbenchmark.com/tools/etsy-fee-calculator",
    };

    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        const body: unknown = await req.json();
        received.push({ path: url.pathname, body });
        return new Response(JSON.stringify(payload), {
          headers: { "content-type": "application/json" },
        });
      },
    });
    try {
      const origin = server.url.origin;
      const table = await run(
        [
          "seller-tools",
          "--category",
          "etsy-research",
          "--channel",
          "etsy",
          "--billing",
          "annual",
          "--monthly-orders",
          "100",
          "--profit-per-order",
          "8",
          "--no-calculators",
          "--table",
        ],
        undefined,
        { PODBENCHMARK_API_URL: origin }
      );
      expect(table.exitCode).toBe(0);
      expect(table.stdout).toContain("EverBee");
      expect(table.stdout).toContain("$24.99");
      expect(table.stdout).toContain("4 orders/mo");
      expect(table.stdout).toContain("$9,300.12");

      const json = await run(
        ["seller-tools", "--category", "etsy-research", "--json"],
        undefined,
        { PODBENCHMARK_API_URL: origin }
      );
      expect(json.exitCode).toBe(0);
      expect(JSON.parse(json.stdout)).toEqual(payload);

      expect(received[0]?.path).toBe("/api/v1/tools/find_seller_tools");
      expect(received[0]?.body).toMatchObject({
        category: "etsy-research",
        channel: "etsy",
        billing: "annual",
        monthlyOrders: 100,
        profitPerOrder: 8,
        includeFreeCalculators: false,
      });
    } finally {
      server.stop(true);
    }
  });
});

describe("what-to-sell", () => {
  test("asks for ideas, or for one product with what the seller said", async () => {
    const ideas = await run(["what-to-sell", "--to", "DE", "--dry-run"]);
    expect(ideas.exitCode).toBe(0);
    const { body } = JSON.parse(ideas.stdout);
    expect(body).toMatchObject({ destination: "DE", limit: 3 });
    expect(body).not.toHaveProperty("personalized");

    const mugs = await run([
      "what-to-sell",
      "mugs",
      "--to",
      "GB",
      "--on",
      "shopify",
      "--finished",
      "--dry-run",
    ]);
    expect(JSON.parse(mugs.stdout).body).toMatchObject({
      destination: "GB",
      productType: "mugs",
      salesChannel: "shopify",
      personalized: false,
    });
  });
});

describe("search", () => {
  test("starts from a product the seller has", async () => {
    const similar = await run([
      "search",
      "--similar-to",
      "bella-canvas-3001",
      "--dry-run",
    ]);
    expect(similar.exitCode).toBe(0);
    expect(JSON.parse(similar.stdout).body).toMatchObject({
      similarTo: "bella-canvas-3001",
    });
    const alongside = await run([
      "search",
      "--alongside",
      "bella-canvas-3001",
      "--dry-run",
    ]);
    expect(alongside.exitCode).toBe(0);
    expect(JSON.parse(alongside.stdout).body).toMatchObject({
      sellAlongside: "bella-canvas-3001",
    });
  });
});

describe("compare", () => {
  test("asks for the print provider the seller named", async () => {
    const { stdout, exitCode } = await run([
      "compare",
      "comfort-colors-1717",
      "--size",
      "l",
      "--supplier",
      "printify",
      "--provider",
      "Monster Digital",
      "--dry-run",
      "--json",
    ]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      body: { supplier: "printify", provider: "Monster Digital" },
    });
  });

  test("sends where the seller sells and lives without a selling price", async () => {
    const body = async (args: readonly string[], env?: Record<string, string>) =>
      JSON.parse(
        (await run(["compare", "gildan-5000", ...args, "--dry-run"], undefined, env))
          .stdout
      ).body;
    expect(await body(["--on", "shopify", "--shop-in", "DE"])).toMatchObject({
      salesChannel: "shopify",
      shopLocation: "DE",
    });
    expect(
      await body([], { PODBENCHMARK_ON: "etsy", PODBENCHMARK_SHOP_IN: "FR" })
    ).toMatchObject({ salesChannel: "etsy", shopLocation: "FR" });
    expect(await body(["--on", "shopify"])).not.toHaveProperty("shopLocation");
  });
});

describe("supplier --prices", () => {
  const prices = {
    ok: true,
    status: "unavailable",
  };

  test("answers an EU country with Germany's prices and says so", async () => {
    const asked: unknown[] = [];
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        asked.push(await request.json());
        return Response.json(prices);
      },
    });
    try {
      const env = { PODBENCHMARK_API_URL: server.url.origin };
      const { stdout, exitCode } = await run(
        ["supplier", "printful", "--prices", "--to", "FR", "--json"],
        undefined,
        env
      );
      expect(exitCode).toBe(0);
      expect(asked).toEqual([
        expect.objectContaining({ destination: "DE", currency: "EUR" }),
      ]);
      expect(JSON.parse(stdout).countryNote.note).toBe(
        "These are Germany's prices; we have none for France."
      );
      const german = await run(
        ["supplier", "printful", "--prices", "--to", "DE", "--json"],
        undefined,
        env
      );
      expect(JSON.parse(german.stdout)).toEqual(prices);
    } finally {
      server.stop(true);
    }
  });

  test("a price-only flag asks for prices", async () => {
    const { stdout } = await run([
      "supplier", "printful", "--vs", "printify", "--dry-run",
    ]);
    expect(JSON.parse(stdout)).toMatchObject({
      url: "https://podbenchmark.com/api/v1/tools/get_supplier_prices",
      body: { versus: "printify" },
    });
  });
});
