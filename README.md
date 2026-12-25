# podbenchmark

[![POD Benchmark MCP server](https://glama.ai/mcp/connectors/com.podbenchmark/podbenchmark/badges/score.svg)](https://glama.ai/mcp/connectors/com.podbenchmark/podbenchmark)

Compare the same print-on-demand product across suppliers from your terminal or an AI agent. Pick the exact size, color and print you sell, plus where your buyers live (the US, UK, Germany, Canada or Australia), to get product cost, shipping, delivered total and delivery time for that configuration. When a supplier doesn't carry that exact product, close alternatives are listed separately. Checks prices and shipping across Printify, Printful, Gelato, Prodigi, Apliiq, Art of Where, Artelo, BurgerPrints, Contrado, CustomCat, Dreamship, FinerWorks, Fourthwall, Gearment, Gooten, Inkthreadable, JetPrint, Lumaprints, Merchize, PODpartner, Papello, Podbase, Print Melon, PrintKK, PrintShrimp, Printoteca, Printseekers, Promio, ShineOn, Shirtigo, Subliminator, TPOP, Tapstitch, Teelaunch, Teemill, Two Fifteen, Yoycol, merchOne and theprintspace. Built for sellers, developers and AI agents.

```sh
npx podbenchmark compare bella-canvas-3001 --size m --color black --to US
```

Prices come from [POD Benchmark](https://podbenchmark.com), which checks each supplier's price and shipping for the destination you pick. Full interactive comparison: <https://podbenchmark.com>.

merchOne size-band prices are reference-only and excluded from lowest-price picks, savings and profit.

## Install

```sh
npx podbenchmark          # run without installing
npm i -g podbenchmark     # or install the `podbenchmark` command
```

Needs Node.js 22 or newer. No other dependencies.

## Find a product, pick a size and color, compare

Three steps. Each step prints what to run next.

```sh
$ podbenchmark search "bella canvas 3001"

Products for “bella canvas 3001” · 9 found · delivered to the US in USD

ID                     PRODUCT                                                FROM  SUPPLIERS
bella-canvas-3001      Bella+Canvas 3001 Unisex Jersey Short Sleeve Tee     $12.25   14 of 18
bella-canvas-3001t     Bella+Canvas 3001T Toddler Short Sleeve Tee          $11.95    9 of 10
bella-canvas-3001y     Bella+Canvas 3001Y Youth Jersey Short Sleeve Tee     $12.45    9 of 11
…
FROM is the lowest delivered price (product + shipping) for the usual size and color. Compare a specific one with `compare`.

next: npx podbenchmark options bella-canvas-3001
```

`options` lists the sizes, colors and other choices a product comes in. Add words or flags to narrow the list:

```sh
$ podbenchmark options bella-canvas-3001 m black

bella-canvas-3001 · choices for United States in USD · 5 matching combinations

size    m
color   black, black-heather, oxblood-black, solid-black-blend, vintage-black

Opens on  Adult M · Black

SIZE  COLOR              SUPPLIERS
m     black                     16
m     black-heather              7
m     oxblood-black              6
m     solid-black-blend          3
m     vintage-black             11

next: npx podbenchmark compare bella-canvas-3001 --size m --color black --to US
```

```sh
$ podbenchmark compare bella-canvas-3001 --size m --color black --to US

Bella+Canvas 3001 · Adult M · Black · delivered to the US in USD

Start with Merchize: it has the lowest total among suppliers with enough recent reviews. It costs
$14.89 with shipping and arrives in 4 to 8 days; reviews are mostly positive. Open it:
https://podbenchmark.com/go/merchize/bella-canvas-3001?via=api&size=m&color=black Print Melon is
$2.44 cheaper but has too few recent reviews to judge, so sample it first:
https://podbenchmark.com/go/printmelon/bella-canvas-3001?via=api&size=m&color=black
…

SUPPLIER                      PRODUCT  SHIPPING  PRODUCT + SHIPPING  ARRIVES    VS CHEAPEST
Print Melon                     $7.50     $4.95              $12.45  7–10 days     cheapest
BurgerPrints via Breva          $8.50     $5.80              $14.30  -               +$1.85
merchOne                       $10.37     $4.45              $14.82  7 days          +$2.37
Merchize                        $8.99     $5.90              $14.89  4–8 days        +$2.44
Gearment                        $9.50     $5.99              $15.49  3–8 days        +$3.04
Fourthwall                     $11.75     $4.29              $16.04  8–11 days       +$3.59
…

Product + shipping excludes duty and sales tax; duty is shown separately. Cheapest and price gaps add any duty the supplier bills.
Prices checked Dec 20 – Dec 21, 2026.
We may earn a commission if you sign up or purchase through an affiliate link. This does not affect prices or rankings.

Full comparison  https://podbenchmark.com/t-shirts/bella-canvas-3001?destination=US&currency=USD&configuration=size%3Dapparel%253Aadult%253Am%26color%3Dblack
```

Every picker on the site has a flag with the same name: `--size`, `--color`, `--capacity`, `--page-count`, `--device-fit`… (`podbenchmark compare --help` lists them all). `--option <key>` takes an exact key from `options --json`.

Start from a supplier link instead of an id. The CLI finds the product and what the link selects (color, size, Printify print provider), and treats that supplier as yours:

```sh
podbenchmark compare https://printify.com/app/products/12/bella-canvas/unisex-jersey-short-sleeve-tee
```

Links from every supplier we compare work, including the ones in our own answers. If a link opens a page with many products, or the product isn't one we compare, the CLI says so; pass the product id with `--current <supplier>` instead.

Other destinations and currencies:

```sh
podbenchmark compare bella-canvas-3001 --size m --color black --to GB             # prices in GBP
podbenchmark compare bella-canvas-3001 --size m --color black --to DE --currency USD
```

Destinations: `US`, `GB`, `CA`, `AU` and every EU country, such as `DE` or `FR`. EU countries are priced from Germany. Currencies: `USD`, `EUR`, `GBP`, `CAD`, `AUD`. The currency defaults to the destination's own.

## Will a design fit?

```sh
podbenchmark fit gildan-64000 --color Black --size L --width 30 --height 40 --unit cm --to US
```

Omit the dimensions to browse print areas. Add `--pixel-width` and
`--pixel-height` to check a file's resolution. Physical room, automatic
resizing and stock are separate checks. One print costs the standard product
price plus shipping before duty and tax. With `--also`, the result lists
known placement conflicts and leaves the combined price open.

## What you keep per sale

Say who you use today, what you charge and where you sell. The table switches to what you keep after product + shipping, deducted duty and platform fees, with your current supplier first:

```sh
$ podbenchmark compare bella-canvas-3001 --size m --color black \
    --current printful --sell-for 24 --on etsy

Bella+Canvas 3001 · Adult M · Black · delivered to the US in USD
selling at $24.00 on Etsy · your supplier: Printful

Merchize is the best alternative to Printful, $2.38 less. It costs $14.89 with shipping and arrives
in 4 to 8 days; reviews are mostly positive. Open it:
https://podbenchmark.com/go/merchize/bella-canvas-3001?via=api&size=m&color=black Print Melon is
$2.44 cheaper but has too few recent reviews to judge, so sample it first:
https://podbenchmark.com/go/printmelon/bella-canvas-3001?via=api&size=m&color=black
…

SUPPLIER                      PRODUCT + SHIPPING  YOU KEEP  VS PRINTFUL
Printful (yours)                          $17.27     $4.00            -
───────────────────────────────────────────────────────────────────────
Print Melon                               $12.45     $8.82       +$4.82
BurgerPrints via Breva                    $14.30     $6.97       +$2.97
merchOne                                  $14.82     $6.45       +$2.45
Merchize                                  $14.89     $6.38       +$2.38
Gearment                                  $15.49     $5.78       +$1.78
Fourthwall                                $16.04     $5.23       +$1.23
…

You keep = $24.00 − (product + shipping) − deducted duty − $2.73 Etsy fees (Transaction fee $1.56 + Etsy Payments percentage $0.72 + Etsy Payments fixed charge $0.25 + Listing renewal $0.20). Before tax.
Etsy fees checked Dec 19, 2026.
Product + shipping excludes duty and sales tax; duty is shown separately. Cheapest and price gaps add any duty the supplier bills.
Prices checked Dec 20 – Dec 21, 2026.
We may earn a commission if you sign up or purchase through an affiliate link. This does not affect prices or rankings.
```

| Flag | Meaning |
| --- | --- |
| `--current <supplier>` | The supplier you use now: `printify`, `printful`, `gelato`, `prodigi`, `customcat`, `fourthwall`, `inkthreadable` or `apliiq`. |
| `--sell-for <price>` | What your customer pays per item, in the chosen currency. |
| `--on <channel>` | `etsy`, `shopify`, `woocommerce` or `tiktok-shop`. |
| `--shop-in <country>` | The country your shop is in. Defaults to the destination when you give a price and a channel. |
| `--plan <plan>` | `base` (standard prices, the default), `tier1` or `tier2` (paid plans). |
| `--supplier <supplier>` | Only that supplier, with each of its products and print providers as extra rows. |
| `--provider <name>` | The Printify print provider you use, such as `"Monster Digital"`. Printify is priced there, or the answer says we have no price for it. |
| `--similar` | Also list similar products, shown separately because they are not the same blank. |

### The price to charge

`price` turns it around: give the share of each sale you want to keep and see what to charge with each supplier.

```sh
$ podbenchmark price bella-canvas-3001 --size m --color black --margin 30 --on etsy --current printful

Bella+Canvas 3001 · Adult M · Black · delivered to the US in USD
target margin 30% on Etsy · your supplier: Printful

Merchize is the best alternative to Printful, $2.38 less. It costs $14.89 with shipping and arrives
in 4 to 8 days; reviews are mostly positive. Open it:
https://podbenchmark.com/go/merchize/bella-canvas-3001?via=api&size=m&color=black Print Melon is
$2.44 cheaper but has too few recent reviews to judge, so sample it first:
https://podbenchmark.com/go/printmelon/bella-canvas-3001?via=api&size=m&color=black
…

SUPPLIER                      PRODUCT + SHIPPING   FEES  CHARGE  YOU KEEP   VS PRINTFUL
Printful (yours)                          $17.27  $3.26  $29.50     $8.97             -
───────────────────────────────────────────────────────────────────────────────────────
Print Melon                               $12.45  $2.50  $21.50     $6.55   $8.00 lower
BurgerPrints via Breva                    $14.30  $2.78  $24.50     $7.42   $5.00 lower
merchOne                                  $14.82  $2.88  $25.50     $7.80   $4.00 lower
Merchize                                  $14.89  $2.88  $25.50     $7.73   $4.00 lower
Gearment                                  $15.49  $2.97  $26.50     $8.04   $3.00 lower
Fourthwall                                $16.04  $3.07  $27.50     $8.39   $2.00 lower
…

Charge = the price that leaves you 30% of the sale after product + shipping, deducted duty and Etsy fees. Before tax.
Etsy fees checked Dec 19, 2026.
Product + shipping excludes duty and sales tax; duty is shown separately. Cheapest and price gaps add any duty the supplier bills.
Prices checked Dec 20 – Dec 21, 2026.
We may earn a commission if you sign up or purchase through an affiliate link. This does not affect prices or rankings.
```

## Suppliers and guides

```sh
podbenchmark alerts printful --to GB                    # watch the whole supplier
podbenchmark alerts printify --category t-shirts        # watch a category and its subcategories
podbenchmark alerts printful --product gildan-5000      # watch one product and choose versions on the form
podbenchmark suppliers                                  # the suppliers compared
podbenchmark supplier printful                          # plans, fees, branding, who handles support and refunds
podbenchmark supplier printify --locations --country US # where it reports printing
podbenchmark supplier printify --providers              # a marketplace's print providers
podbenchmark supplier printify --signals                # dated quality and operating signals
podbenchmark supplier printify --prices --vs printful   # how many products each is cheapest for, and by how much
podbenchmark guide mugs --on etsy                       # one supplier to start with, one backup, then the rest
podbenchmark fallback bella-canvas-3001 --from printful --to US,GB --choice size=m --choice color=black
podbenchmark audit --item bella-canvas-3001 --item gildan-5000 --from printful --to US,GB
podbenchmark audit --file items.json --to US,GB,DE --margin 35 --on shopify --shop-in US
podbenchmark deadlines --to GB --season christmas-2026 --target-date 2026-12-20
podbenchmark price-list rabbit-skins-3321 --supplier gelato --to CA --sell-for 44.99 --on etsy
podbenchmark matrix bella-canvas-3001 --select size=m,color=black --select size=l,color=black --to US,GB
podbenchmark printify-providers --to US --category t-shirts --sort cheapest
podbenchmark plan-breakeven printify --to US --billing annual --item bella-canvas-3001:100:size=m,color=black
podbenchmark seller-tools --channel etsy --billing annual --monthly-orders 100 --profit-per-order 8
podbenchmark what-to-sell --to DE                      # product ideas for buyers in Germany
```

`alerts` returns a link to review your choices and sign up. Enter your email on the site.

- `fallback` finds backup suppliers across 1 to 5 destinations from a product id, `--url` or `--query`, with `--from`, `--on`, `--choice key=val` and optional artwork dimensions. Similar products appear when there is no good backup; `--similar` always lists them.
- `audit` compares a whole shop (up to 600 product and country pairs a call) against `--from` (via `--file <path>`, stdin JSON with `--file -` or repeated `--item` flags) and weighs one supplier against regional split routing. Add `--margin 35 --on shopify --shop-in US` to get the price to charge, what you keep, a backup and a link for each product and country; `sellingPriceByDestination` on an item checks the price you charge now.
- `deadlines` checks published holiday cutoffs, Lunar New Year closures, normal arrival estimates (`--target-date`) and handoff-lag caveats.
- `price-list` prices every size and color of a product at once: each different price, what you keep, and what the supplier does not make. Narrow it with repeated `--supplier`, `--size` and `--color`. With one supplier it also lists the product and variant ids.
- A JSON file for `audit`, `matrix` or `plan-breakeven` takes every field `--schema` lists. A flag wins over the file, and the file wins over your saved settings.
- `matrix` puts multiple configurations or destinations in one table (`--select key=val,key=val` or `--file`).
- `printify-providers` ranks Printify print providers by performance score, in-stock and cheapest shares, delivery days, quality notes, held providers, retired aliases and Printify Choice routing (`--provider`, `--category`, `--technology`, `--no-choice`, `--sort score|cheapest|delivery|in_stock`, `--limit`).
- `plan-breakeven` checks whether a paid plan pays for itself across your monthly mix (`--billing monthly|annual`, repeated `--item <id-or-query>:<monthlyOrders>[:k=v,k2=v2]`, or `--file <path>` / stdin JSON), with the plan fee, savings per order, net monthly benefit, break-even monthly orders, spend unlock thresholds and a recommendation.
- `what-to-sell` gives product ideas for one country: what people bought on Amazon last month at a price that pays for print on demand, what you'd keep, and a supplier. Name a product (`what-to-sell mugs --to GB`) to check just that one. `--personalized` or `--finished` and `--on` narrow it down.
- `seller-tools` finds POD seller tools (storefronts, Etsy SEO/research, mockups, design, bulk automation) and free calculators, with verified pricing, caveats, and optional stack break-even (`--category`, `--channel`, `--query`, `--billing`, `--monthly-orders`, `--profit-per-order`, `--no-calculators`, `--limit`).

`guide` takes what you sell (`mugs`, `"posters, tote bags"` or a product id), `--on` with `wix`, `squarespace` and `big-cartel` besides the usual platforms, plus `--branding`, `--free-start` and `--choose-provider`. `supplier --prices` takes `--category`, `--within 1` (or `5%`) for what counts as near-cheapest, `--search` and `--plan`. We collect EU prices in Germany, so other EU countries get Germany's.

Also: `podbenchmark categories [words]`, `podbenchmark product <id>` (specs, print methods, similar products), and `--facets` on `search` to count brands, suppliers, audiences and specs in the results. Filter `search` with `--category`, `--brand`, `--supplier`, `--for` (unisex, mens, womens, kids), `--fit`, `--material`, `--eco`, `--neckline`, `--sleeve`, `--construction`, `--label`, `--capacity`, `--fabric`, `--weight 4-8`, `--priced` and `--sort cheapest|priciest|most-suppliers|name`. Repeat a filter flag to accept several values.

Every list command takes `--limit` and `--offset`.

## Defaults

Save what you would otherwise repeat on every command:

```sh
podbenchmark config set --to GB --current printful --on etsy --shop-in GB
podbenchmark config show
podbenchmark config reset
```

Precedence, highest first: flag, environment variable, saved config, built-in default.

| Setting | Flag | Environment variable |
| --- | --- | --- |
| Destination | `--to` | `PODBENCHMARK_TO` |
| Currency | `--currency` | `PODBENCHMARK_CURRENCY` |
| Your supplier | `--current` | `PODBENCHMARK_CURRENT` |
| Sales channel | `--on` | `PODBENCHMARK_ON` |
| Shop country | `--shop-in` | `PODBENCHMARK_SHOP_IN` |

The config is a small JSON file at `$XDG_CONFIG_HOME/podbenchmark/config.json` (default `~/.config/podbenchmark/config.json`). `PODBENCHMARK_API_URL` points the CLI at a different server.

## For scripts and AI agents

Output is a table when you are at a terminal. It is JSON, exactly as the service returns it, when:

- you pass `--json`,
- stdout is not a terminal (a pipe or a file), or
- an agent harness is detected (Claude Code, Codex, Cursor, OpenCode, Gemini CLI, Amp, Augment, Qwen Code, Pi, Copilot, Warp, or `AI_AGENT=<name>`).

`--table` forces the tables back. When an agent is detected the CLI also sends its name in an `X-Podbenchmark-Agent` header so usage by agents can be counted; it sends `X-Podbenchmark-Client: cli/<version>` always, and nothing else about you.

```sh
podbenchmark compare bella-canvas-3001 --size m --color black --json | jq -r '.decision.answer[]'   # the supplier, the backup and why
podbenchmark compare bella-canvas-3001 --size m --color black --json | jq '.suppliers[].offer | {supplier, delivered}'
podbenchmark compare bella-canvas-3001 --schema        # every field and value, one line each; no request
podbenchmark compare bella-canvas-3001 --schema --full # the complete JSON Schema
podbenchmark compare bella-canvas-3001 --size m --dry-run   # the request that would be sent; no request
```

In JSON, a missing price is `null`, never `0`. Treat `null` as unknown.

### Teach your agent

```sh
podbenchmark skills add                    # the agent you are in, else every one installed here
podbenchmark skills add --agent claude     # claude, codex, opencode, cursor or all
podbenchmark skills add --agent all --project   # write into this repository instead of your home folder
```

This writes a `podbenchmark` skill (a `SKILL.md`) to each agent's skills folder and prints every path:

| Agent | Personal | With `--project` |
| --- | --- | --- |
| Claude Code | `~/.claude/skills/podbenchmark/` | `.claude/skills/podbenchmark/` |
| Codex | `~/.agents/skills/podbenchmark/` | `.agents/skills/podbenchmark/` |
| OpenCode | `~/.config/opencode/skills/podbenchmark/` | `.opencode/skills/podbenchmark/` |
| Cursor | `~/.cursor/skills/podbenchmark/` | `.cursor/skills/podbenchmark/` |

Running it again updates the file. It never replaces a `SKILL.md` that it did not write unless you pass `--force`.

The same skill is on [skills.sh](https://skills.sh/FilipLjubic/podbenchmark-cli), for any agent the `skills` installer supports:

```sh
npx skills add FilipLjubic/podbenchmark-cli
```

In Manus, open Skills, choose Add, then Import from GitHub, and paste `https://github.com/FilipLjubic/podbenchmark-cli`.

No skill folder? Paste this into your agent instead:

> Use `npx podbenchmark` to compare print-on-demand supplier prices. Flow: `search <words> --json` to find a product id, `options <id> --json` to see the exact size and color values (never guess them), then `compare <id> --size <value> --color <value> --to <US|GB|CA|AU or an EU country> --json`. Add `--current <supplier> --sell-for <price> --on <etsy|shopify|woocommerce|tiktok-shop>` only when the seller said so. `null` means unknown, never 0. Link `product.url` from the result when you answer. `--schema` shows every field.

### Install the plugin (Claude Code, Codex)

The plugin bundles the MCP server below with the agent skills: the CLI guide and seller workflows such as `launch-product` (from an idea or a design to a listing ready to publish) and `supplier-by-region` (which supplier should fulfil each product in each country).

```sh
# Claude Code
/plugin marketplace add FilipLjubic/podbenchmark-cli
/plugin install podbenchmark@podbenchmark
# Codex
codex plugin marketplace add FilipLjubic/podbenchmark-cli
codex plugin add podbenchmark@podbenchmark
```

MCP clients that support the Skills extension can also read the same skills from the server.

### Use it as an MCP server

The same tools are available to MCP clients over streamable HTTP at `https://podbenchmark.com/api/mcp`, with no key or sign-in:

```json
{
  "mcpServers": {
    "podbenchmark": {
      "type": "streamable-http",
      "url": "https://podbenchmark.com/api/mcp"
    }
  }
}
```

Claude Code: `claude mcp add --transport http podbenchmark https://podbenchmark.com/api/mcp`. Codex: `codex mcp add podbenchmark --url https://podbenchmark.com/api/mcp`. Manus: open Connectors, add a custom MCP server, and paste the URL. Cursor: install it from [cursor.directory](https://cursor.directory/plugins), or add the server to `~/.cursor/mcp.json` with the config above.

On an [EmDash](https://emdashcms.com) site, [`@podbenchmark.com/podbenchmark`](https://plugins.emdashcms.com/plugins/@podbenchmark.com/podbenchmark) can still be installed from the registry if previously published; its source was retired from this repository.

## HTTP API

The CLI, the MCP server and the Make app call the same public API. It needs no account or key.

- `POST https://podbenchmark.com/api/v1/tools/<tool>` with the tool's input as a JSON body.
- `GET https://podbenchmark.com/api/v1/tools` lists every tool with its input and output as JSON Schema.

```sh
curl -X POST https://podbenchmark.com/api/v1/tools/compare_product \
  -H 'content-type: application/json' \
  -d '{"canonicalProductId": "bella-canvas-3001", "destination": "GB", "currency": "GBP", "choices": {"size": "m", "color": "black"}}'
```

| Tool | Answers |
| --- | --- |
| `search_products` | Products by words, category, brand, supplier, audience and specs, with a starting delivered price. Pages with `limit` (up to 500) and `offset`; `nextOffset` is `null` on the last page. |
| `list_categories` | Categories with product counts and starting prices. Pages like `search_products`, with `limit` up to 100. |
| `get_product` | A product's specs, print methods, questions and similar products. |
| `get_product_options` | The sizes, colors and other choices a product comes in, as options with a `key` and `choices`. Pages with `limit` (up to 500) and `offset`. |
| `compare_product` | Every supplier's product cost, shipping, delivered total and delivery days for one option (`optionKey` or `choices`). Add `sellingPrice` or `targetMargin` with `salesChannel` and `shopLocation` for what you keep, breakeven price and breakeven ROAS. |
| `compare_options` | Every size and color of one product with its price and what you keep, or a few exact versions side by side. |
| `check_design_fit` | The file size to export at each supplier, whether your file is big enough, print-area fit, stock and single-placement price. |
| `prepare_price_alert` | Signup link to watch a supplier, category or product for price changes. |
| `resolve_supplier_link` | The product behind a supplier's product link. |
| `list_suppliers` | Suppliers we compare, with recent seller feedback. |
| `get_supplier` | Tax on a supplier's invoices, EU printing, moving live listings, AI agent access, plans, fees, branding, recent seller feedback, print locations, print providers and dated `seller_signals`. `--about tax` gives every checked detail on one topic. |
| `get_supplier_prices` | Where a supplier is cheapest, overall, by category or against one other supplier. |
| `supplier_guide` | One supplier to start with and one backup for what you sell and your shop, then the rest that fit, cheapest first. |
| `find_fallback_supplier` | Backup suppliers across 1 to 5 destinations with cost and delivery differences, optional artwork fit, similar blanks and switching risks. |
| `audit_catalog` | Compares a whole shop against your current supplier, with per-SKU savings and single-supplier vs regional split routing. |
| `check_order_deadlines` | Published holiday cutoffs, Lunar New Year closures, normal arrival estimates and observed handoff-lag caveats. |
| `compare_printify_providers` | Printify print providers by score, shipping, delivery days, in-stock and cheapest shares, quality notes, held providers, retired aliases and Printify Choice routing. |
| `calculate_plan_breakeven` | Whether a paid plan pays for itself on a monthly product mix: plan fees, savings per order, net monthly benefit, break-even monthly orders, spend unlock thresholds and recommendation. |
| `what_to_sell` | Product ideas for one country from what buyers bought last month, with the usual price, what you keep, a supplier and a backup, plus popular products that don't pay. |
| `find_seller_tools` | Related POD seller software (storefronts, Etsy SEO/research, mockups, design, bulk automation) and free calculators, with pricing, caveats, and optional stack break-even. |

Every answer is `{"ok": true, …}`, or `{"ok": false, "error": {"code", "message", "retryable"}}` with an HTTP error status: `invalid_input` (400), `invalid_option` (422), `not_found` or `product_not_found` (404), `rate_limited` (429, with `Retry-After`) and `unavailable` (503). An optional field sent as `null`, `""` or `{}` counts as not sent. Each client can make 120 requests a minute.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. Unknown prices still exit 0; they show as `-` (or `null` in JSON). |
| `1` | Bad command, flags or option values (for example `--to JP`, or a size the product does not come in; the error lists the valid ones). |
| `2` | Nothing to compare: unknown product, a supplier link that could not be matched, or no supplier offers. |
| `3` | The service could not be reached, did not answer within 30 seconds, is unavailable, or rate-limited you (the message says how long to wait). |

With `--json` (or when piped), failures print the error as JSON on stdout (`{"ok": false, "error": {"code", "message", "retryable"}}`) and use the same exit codes. If the service cannot be reached at all, the code is `network`. The CLI retries once, after a short pause, on a network error or a 5xx answer, and never retries a 4xx.

## About the numbers

- Prices are supplier quotes checked on the dates shown (`Prices checked …`), in the destination's currency, before sales tax. Delivered is product plus shipping. Cheapest and price gaps add any duty the supplier bills; duty the buyer pays on delivery is left out. Supplier-billed duty is shown separately: an established amount (including zero), one labelled estimate, or unverified. Profit deducts established duty or a converted estimate and retains its qualification. Estimated/unverified duty and conditional design/setup prices do not establish a best-profit winner or gap, including in target-margin mode.
- A price we do not have shows as `-`. It is never counted as zero and never as the cheapest.
- Printify is a marketplace: each row shows the print provider it would route the order to ("via Printify Choice"). Use `--supplier printify` to see every provider.
- A product a supplier does not list for your destination or size is not in the table.
- Profit figures use platform fee research with its check date (`Etsy fees checked …`), as an estimate before tax.
- Some supplier links earn us a commission, in the advice above a table and in JSON (`link` and `actionUrl`). Tables print the disclosure under the prices, and JSON has it as `affiliateDisclosure`. It never changes a price or a ranking.
- Rate limit: 120 requests per minute per IP address. When you hit it the CLI tells you how many seconds to wait.

## Links

- Website and full comparison: <https://podbenchmark.com>
- This tool's page: <https://podbenchmark.com/tools/cli>
- MCP endpoint for AI assistants: <https://podbenchmark.com/api/mcp>
- Source code: <https://github.com/FilipLjubic/podbenchmark-cli>
- Questions or corrections: <https://podbenchmark.com/about>

MIT licensed.
