---
name: seller-decisions
description: Choose the right POD Benchmark tool for fallback suppliers, catalog audits, holiday order deadlines, supplier quality signals, and breakeven profit checks. Use when a seller needs a backup supplier, wants to compare a whole SKU list, asks whether orders will arrive before a holiday, checks supplier reliability signals, or asks for breakeven price or ROAS.
---

# Seller decision workflows

Pick the narrowest tool that answers the seller's actual decision. Do not chain
extra calls when one tool already returns the needed facts.

All workflows work over the `podbenchmark` MCP server or the CLI (`npx podbenchmark`).
Supported buyer destinations are `US`, `GB`, `DE` (EU proxy), `CA`, and `AU`.

## 1. Backup and fallback suppliers

Use `find_fallback_supplier` when a seller faces a stockout, price hike, or outage
and needs backups for their `currentSupplier` across 1 to 5 destinations.

- Pass `canonicalProductId`, `supplierUrl`, or `query` when the product is known.
  Omit all three only when comparing supplier-level fallback coverage.
- Set `includeSimilarBlanks: true` only when the seller is open to switching blanks.
  Keep similar blanks clearly separated from exact product matches.
- Report cost and delivery deltas per destination, optional artwork fit status,
  and dated quality risk summaries. If a backup has no quote for a destination,
  mark it unavailable rather than zero.

CLI: `npx podbenchmark fallback <product> --from <supplier> --to US,GB --choice size=m --choice color=black --similar --json`.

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
