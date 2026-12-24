---
name: seller-decisions
description: Choose the right POD Benchmark tool for deciding what to sell, fallback suppliers, catalog audits, holiday order deadlines, supplier quality signals, breakeven profit checks, and related POD seller software. Use when a seller asks what to sell or whether a product is worth selling, needs a backup supplier, wants to compare a whole SKU list, asks whether orders will arrive before a holiday, checks supplier reliability signals, asks for breakeven price or ROAS, or asks which related POD seller tools (storefronts, Etsy SEO, mockups, design, automation, free calculators) fit their shop.
---

# Seller decision workflows

Pick the narrowest tool that answers the seller's actual decision. Do not chain
extra calls when one tool already returns the needed facts.

All workflows work over the `podbenchmark` MCP server or the CLI (`npx podbenchmark`).
Supported buyer destinations are `US`, `GB`, `CA`, `AU` and every EU country (`DE`,
`FR`, `NL` and so on).

When the seller wants a product made and listed, not only an answer, use the
`launch-product` skill.

## 1. Backup and fallback suppliers

Use `find_fallback_supplier` when a seller faces a stockout, price hike, or outage
and needs backups for their `currentSupplier` across 1 to 5 destinations.

- Pass `canonicalProductId`, `supplierUrl`, or `query` when the product is known.
  Omit all three only when comparing supplier-level fallback coverage.
- `similarBlanks` lists up to three similar products to swap to, including one from
  the seller's own supplier when it sells one. Their `costDelta` is against what the
  seller pays now. Never present one as the same product. Pass
  `includeSimilarBlanks: false` when the seller wants the exact product only.
- When a typed name matches several products, the first caveat names the one used.
- Report cost and delivery deltas per destination, optional artwork fit status,
  and dated quality risk summaries. If a backup has no quote for a destination,
  mark it unavailable rather than zero.

CLI: `npx podbenchmark fallback <product> --from <supplier> --to US,GB --choice size=m --choice color=black --similar --json`.

### Similar products to swap to

Use `search_products` with `similarTo` set to a product the seller already offers.

- `suppliers: ["<their supplier>"]` keeps them where they are. Leave it out to look
  everywhere.
- `sort: "cheapest"` finds a cheaper swap, `minWeightOz` a heavier one, and `query`
  a variation such as `zip` or `kids`.
- Compare each `startingPrice` with the one on the returned `similarTo` product, and
  say what differs (`similarity.differences`). Suggest two or three, not the list.

### What else to sell

Use `search_products` with `sellAlongside` set to a product the seller already offers
when they ask what to add to their shop. It returns one product per type, best fit
first, with the reason in `alongside`.

- `suppliers: ["<their supplier>"]` returns only what that supplier sells and prices.
- Suggest two or three. Say they are suggestions, not sales data.
- `startingPrice` is for that product ordered on its own. In one order with the
  first product, shipping may be lower at some suppliers. Never state a combined total.

## 2. Multi-SKU catalog audits

Use `audit_catalog` when a seller gives 2 to 25 products (or a SKU list with
monthly volumes) and wants to know whether to stay on one supplier or split by
region.

- Pass `monthlyUnitsByDestination` only when the seller provided real volumes.
- Keep separate currency summaries distinct. Do not add USD and GBP totals together.
- Highlight `singleSupplierBest` vs `regionalSplitBest` and `splitAdvantageMonthly`,
  then call out the top switches (`topSwitches`).
- Unknown duty or missing quotes stay excluded from winning claims. State
  `skippedOrUnknownPairs` so the seller sees coverage limits.

CLI: `npx podbenchmark audit --file catalog.json --from <supplier> --to US,GB --json`.

## 3. Holiday deadlines and closures

Use `check_order_deadlines` when a seller asks about Christmas, Valentine's Day,
Lunar New Year, factory closures, or whether an order placed on a given date can
arrive by `targetDate`.

- Keep `officialCutoffs` (published dates) separate from `arrivalEstimates`
  (normal delivery-window arithmetic, never a holiday guarantee).
- Always mention relevant `closures` and `lagCaveats` (observed label-before-handoff
  warnings) when present.
- Name `notPublishedSuppliers` plainly instead of guessing dates for suppliers
  that have not published cutoffs.

CLI: `npx podbenchmark deadlines --to GB --season christmas-2026 --target-date 2026-12-20 --json`.

## 4. Supplier quality and operating signals

For "which suppliers do sellers rate best", call `list_suppliers` with
`sort: "reviews"`. It returns our verdict per supplier (mostly positive, mixed,
frequent complaints), best first. State the verdict and its main complaint in
words; there is no numeric score to quote.

Use `get_supplier` with `include: ["seller_signals"]` when a seller asks about
real-world reliability, wash durability, handoff lag, reprints, or Printify
provider reputation. Add `"facts"`, `"locations"`, or `"providers"` only when
those sections are also needed. Call `get_product` when checking synthesized
product-level blank reviews (`qualitySignals`, such as fit, fabric feel, and
wash durability on blanks like Bella+Canvas 3001 or Gildan 5000).

- Report `evidenceLane`, `sampleSize`, observed date range, and `recencyBucket`.
- Note `retiredAlias` if a legacy provider name was retired.
- Report `gaps` explicitly when evidence is thin or missing. Do not invent ratings.

CLI: `npx podbenchmark supplier <id> --signals --json`.

## 5. Profit, breakeven price, and ROAS

Use `compare_product` in profit mode only when the seller gives `sellingPrice` or
`targetMargin` (never both), plus `salesChannel` and `shopLocation` if known.

- Surface `profit.breakevenPrice` (zero-profit floor after supplier cost, fees,
  and deducted duty) and `profit.breakevenRoas` (selling price divided by profit
  before ad spend; `null` when profit is zero or negative).
- When `profit.setupFeeExcluded` is `true`, repeat `profit.separateSetupFeeNote`
  so one-time setup or digitisation fees stay separate from per-order profit.
- Treat `null` costs, fees, or duty as unknown, never zero. When `dutyStatus` is
  `estimated` or `unknown`, keep the qualification visible and avoid unqualified
  best-profit claims.
- Always link the returned POD Benchmark URL so the seller can inspect the live
  comparison.

## 6. Printify providers and paid plan break-even

- Use `compare_printify_providers` when a seller asks which Printify print
  provider to pick by destination, score, stock share, or delivery speed. Always
  surface the routing caveat for Printify Choice (`printify:99`) and note
  retired aliases (`awkward-styles`, `dream-junction`, `mylocker`).
- Use `calculate_plan_breakeven` when a seller asks whether Printify Premium,
  Printful Growth, Gelato+, or CustomCat Pro pays off for their monthly order
  mix. Keep unknown fees or unverified duty items as `unknown`, never zero.

## 7. Related POD seller tools and software stack

Use `find_seller_tools` to find POD seller software (storefronts, Etsy
SEO/research, mockups, graphic design, bulk listing automation, and free POD
Benchmark calculators) with pricing, fit, and caveats.

- Filter with `category` (`storefront`, `etsy-research`, `mockups`, `design`,
  `automation`, `calculator`), `channel` (`etsy`, `shopify`, `woocommerce`,
  `tiktok-shop`, `multi-channel`), or keyword `query`.
- Pass `billing` (`monthly` or `annual`), `monthlyOrders`, and `profitPerOrder`
  when the seller asks whether a software stack pays off. Omit `profitPerOrder`
  rather than guessing; break-even stays `null` without it.
- Keep `null` pricing as unknown (never zero). Share `affiliateDisclosure`
  verbatim whenever it is non-null, and do not mention affiliate relationships
  when `affiliateDisclosure` is `null`.

CLI: `npx podbenchmark seller-tools --channel etsy --billing annual --monthly-orders 100 --profit-per-order 8 --json`.

## 8. What to sell

Use `what_to_sell` when a seller asks what to sell, what sells in a country, or
whether one product is worth it. `destination` is where the buyers are.

- Give `answer` first, then ask `askNext.question` and nothing else. Call again
  with what they say; don't collect a list of details up front.
- `boughtAtLeast` is a minimum from the listings we read on Amazon. Keep "at
  least", and never call it the whole market.
- Suggest original designs on the returned `themes`. Never copy a listing or use
  a brand, film, band, team or celebrity.
- When they pick a product, continue with the `launch-product` skill: one supplier,
  then prices, file and draft for that supplier.

CLI: `npx podbenchmark what-to-sell --to DE --json`.
