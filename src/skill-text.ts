import { formatSupplierList } from "shared/kernel/suppliers";
import { VERSION } from "./api";

export const SKILL_NAME = "podbenchmark";
/** Present in every file this CLI writes, so it never overwrites someone else's. */
export const SKILL_MARKER = "Installed by the podbenchmark CLI";
/** Present in the copy published in the public repo (skills.sh, `npx skills add`). */
export const PUBLISHED_SKILL_MARKER = "Published by POD Benchmark";
/** Skill files the CLI may replace: ones it wrote, or the published copy. */
export const OWNED_SKILL_MARKERS = [SKILL_MARKER, PUBLISHED_SKILL_MARKER] as const;

/**
 * `cli`: written by `podbenchmark skills add`.
 * `published`: the repo copy that `npx skills add FilipLjubic/podbenchmark-cli` installs.
 */
export type SkillOrigin = "cli" | "published";

const originComment = (origin: SkillOrigin) =>
  origin === "cli"
    ? `<!-- ${SKILL_MARKER} v${VERSION} (npx podbenchmark skills add). Run it again to update this file. -->`
    : `<!-- ${PUBLISHED_SKILL_MARKER} for podbenchmark v${VERSION}. Update with npx skills update, or npx podbenchmark skills add. -->`;

export const skillText = (origin: SkillOrigin = "cli") => `---
name: ${SKILL_NAME}
description: Compare print-on-demand (POD) supplier prices, backup suppliers, catalog audits, holiday cutoffs, Printify providers, plan break-evens and dated seller review signals with the podbenchmark CLI (${formatSupplierList("or")}).
---

${originComment(origin)}

# POD Benchmark

Compare the same print-on-demand product across suppliers from the terminal, with prices from [POD Benchmark](https://podbenchmark.com). Prices are supplier quotes checked on the dates in each answer, before sales tax.

Run commands as \`npx podbenchmark <command>\`. Output is JSON when run by an agent; add \`--json\` to be sure.

## Flow: search, then options, then compare

1. \`npx podbenchmark search "bella canvas 3001" --json\` finds products. Use a \`canonicalProductId\` from the result.
2. \`npx podbenchmark options bella-canvas-3001 --json\` lists the product's fields (size, color...) and their values. Narrow with words or flags: \`options bella-canvas-3001 m black\`.
3. \`npx podbenchmark compare bella-canvas-3001 --size m --color black --to US --json\` compares every supplier for that configuration.

Never guess a size or color. Take values from \`options\`. If a value is rejected, the error lists the valid ones.

## Seller context (only when the seller said it)

- \`--current printful\`: the supplier they use now; it is pinned first and every row shows the difference.
- \`--sell-for 24 --on etsy --shop-in US\`: what they charge and where they sell; rows show what they keep per sale after delivered cost and platform fees. \`--on\` is etsy, shopify, woocommerce or tiktok-shop.
- \`npx podbenchmark price bella-canvas-3001 --size m --color black --margin 30 --on etsy\`: the price to charge with each supplier to keep 30%.
- A pasted supplier link works as the product: \`compare https://printify.com/app/products/...\`.

## All 18 capabilities

- Discovery and specs: \`search <words>\`, \`categories [words]\`, \`product <id>\` (specs, print methods, FAQs, similar products and dated \`sellerSignals\` quality/review summaries when available).
- Configurations and pricing: \`options <id>\`, \`compare <id>\`, \`price <id>\`, \`matrix <id> --select size=m,color=black --select size=l,color=black --to US,GB\` (\`compare_options\`).
- Design fit: \`fit <id> --color Black --size L --width 30 --height 40 --unit cm\` (\`check_design_fit\`) for print-area fit, DPI, scaling warnings and stock.
- Supplier intelligence: \`suppliers\`, \`supplier <id>\` (facts, \`--locations\`, \`--providers\`, and \`--signals\` for dated non-verbatim seller reviews and operating signals), \`supplier <id> --prices --vs <other>\` (\`get_supplier_prices\`), \`guide <type> --on etsy\` (\`supplier_guide\`).
- Printify providers: \`printify-providers --to US --provider <id> --category t-shirts --technology dtg --no-choice --sort score|cheapest|delivery|in_stock --limit <n>\` (\`compare_printify_providers\`) compares performance scores, in-stock and cheapest shares, Printify Choice routing caveats, quality notes, held providers and retired aliases.
- Plan break-even: \`plan-breakeven <supplier> --to US --currency USD --billing monthly|annual --item <id-or-query>:<monthlyOrders>[:k=v,k2=v2]\` or \`--file <path>\` / stdin JSON (\`calculate_plan_breakeven\`) shows plan fee, savings/order, net monthly benefit, break-even orders/mo, spend unlock thresholds and recommendation.
- Switching and resilience: \`fallback <id> --from <supplier> --to US,GB --choice size=m --similar\` (\`find_fallback_supplier\`) and \`audit --item <id-or-url-or-query> --from <supplier> --to US,GB\` or \`--file <path>\` (\`audit_catalog\`).
- Deadlines and alerts: \`deadlines --to GB --season christmas-2026 --target-date 2026-12-20\` (\`check_order_deadlines\`) for published holiday cutoffs, closures and lag caveats; \`alerts <supplier> --product <id> --to GB\` (\`prepare_price_alert\`) returns a signup link so the seller enters their own email.
- Global flags: \`--to US|GB|DE|CA|AU\`, \`--currency USD|EUR|GBP|CAD|AUD\`, \`--limit\`, \`--offset\`, \`--schema\` (exact JSON Schema for any command), \`--dry-run\` (show the request without calling the API).

## Reading results

- \`null\` or "-" means unknown, never 0. Do not treat a missing price as free or as the cheapest.
- Product + shipping excludes duty and sales tax. Cheapest and gaps add any duty the supplier bills the seller; duty the buyer pays on delivery is left out. Show duty separately: established (including zero), one labelled estimate, or unverified. Profit may deduct known or estimated duty; retain its qualification. Estimated/unverified duty and conditional design/setup prices do not support best-profit or gap claims in either profit mode.
- Printify is a marketplace: a row can say "via" a print provider, and Printify Choice is a routing program rather than a fixed facility.
- Exit codes: 0 ok, 1 bad flags or option values, 2 nothing to compare (unknown product, unresolved link), 3 service unreachable or rate limited (120 requests per minute; the error says how long to wait).
- Link the full comparison on podbenchmark.com (\`product.url\` or \`url\` in results) when you answer the seller. Do not invent figures the output does not contain.
`;
