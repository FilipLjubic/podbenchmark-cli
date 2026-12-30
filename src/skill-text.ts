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
description: Compare print-on-demand (POD) supplier prices, backup suppliers, catalog audits, holiday cutoffs, Printify providers, plan break-evens, related POD seller tools and dated seller review signals with the podbenchmark CLI (${formatSupplierList("or")}).
---

${originComment(origin)}

# POD Benchmark

Compare the same print-on-demand product across suppliers from the terminal, with prices from [POD Benchmark](https://podbenchmark.com). Prices are supplier quotes checked on the dates in each answer, before sales tax.

Run commands as \`npx podbenchmark <command>\`. Output is JSON when run by an agent; add \`--json\` to be sure.

## Flow: search, then options, then compare

1. \`npx podbenchmark search "bella canvas 3001" --json\` finds products. Use a \`canonicalProductId\` from the result.
2. \`npx podbenchmark options bella-canvas-3001 --json\` lists the product's fields (usually size and color) and their values. Not every size and color combine; narrow with one choice (\`options bella-canvas-3001 --color vintage-black\`) or words (\`options bella-canvas-3001 m black\`) to see what pairs with it.
3. \`npx podbenchmark compare bella-canvas-3001 --size m --color black --to US --json\` compares every supplier for that size and color. Only pass fields the product lists (never \`print\` or embroidery; each offer's \`facts\` name the print method).

\`compare\` starts with \`decision\`: \`answer\` names the supplier to use, the backup, why, and what to watch for; \`start\` and \`backup\` carry the links. Give the seller that answer with its links. The prices behind it follow.

For many products or countries, don't loop: \`npx podbenchmark audit --file items.json --to US,GB,DE --json\` prices up to 600 product and country pairs in one call, each with what the seller's supplier costs now and the cheapest one, in that country's currency. \`items.json\` is a list such as \`[{"id":"SKU-1","canonicalProductId":"bella-canvas-3001","choices":{"size":"M","color":"Black"},"currentSupplier":"printful"}]\`. To price a whole shop for a margin, add \`--margin 35 --on shopify --shop-in US\`: each product and country then has the price to charge, what is kept, a backup and a link under \`pricing\`, and \`"sellingPriceByDestination":{"US":27}\` on an item says if today's price reaches it. An item can have \`query\` with the product's name instead of an id. For every size and color of one product, use \`price-list\`.

Never guess a size or color. Take values from \`options\`. If a value is rejected, the error lists the valid ones.

## Seller context (only when the seller said it)

- \`--current printful\`: the supplier they use now; it is pinned first and every row shows the difference.
- \`--sell-for 24 --on etsy --shop-in US\`: what they charge and where they sell; rows show what they keep per sale after delivered cost and platform fees. \`--on\` is etsy, shopify, woocommerce or tiktok-shop.
- \`npx podbenchmark price bella-canvas-3001 --size m --color black --margin 30 --on etsy\`: the price to charge with each supplier to keep 30%.
- \`--provider "Monster Digital"\`: the Printify print provider they named; Printify is priced there, or the answer says we have no price for it. \`--supplier printify\` lists every print provider.
- A pasted supplier link works as the product: \`compare https://printify.com/app/products/...\`.

## All 20 capabilities

- Discovery and specs: \`search <words>\`, \`categories [words]\`, \`product <id>\` (specs, print methods, FAQs, similar products and dated \`sellerSignals\` quality/review summaries when available).
- Configurations and pricing: \`options <id>\`, \`compare <id>\`, \`price <id>\`, \`price-list <id> --supplier gelato --to CA --sell-for 44.99 --on etsy\` (every size and color at once, with ids for one supplier), \`matrix <id> --select size=m,color=black --select size=l,color=black --to US,GB\` (\`compare_options\`).
- Design fit: \`fit <id> --color Black --size L --size XL --width 30 --height 40 --unit cm\`, or \`--pixel-width 4500 --pixel-height 5400\` alone (\`check_design_fit\`), for the file size to export, print-area fit, DPI and stock.
- Supplier intelligence: \`suppliers\` (\`--sort reviews\` for the best reviewed first), \`supplier <id>\` (facts, \`--locations\`, \`--providers\`, and \`--signals\` for dated non-verbatim seller reviews and operating signals), \`supplier <id> --prices --vs <other>\` (\`get_supplier_prices\`), \`guide <what you sell> --on etsy\` (\`supplier_guide\`).
- Printify providers: \`printify-providers --to US --provider <id> --category t-shirts --technology dtg --no-choice --sort score|cheapest|delivery|in_stock --limit <n>\` (\`compare_printify_providers\`) compares performance scores, in-stock and cheapest shares, Printify Choice routing caveats, quality notes, held providers and retired aliases.
- Plan break-even: \`plan-breakeven <supplier> --to US --currency USD --billing monthly|annual --fee <monthly> --item <id-or-query>:<monthlyOrders>[:k=v,k2=v2]\` or \`--file <path>\` / stdin JSON (\`calculate_plan_breakeven\`) shows plan fee, savings/order, net monthly benefit, break-even orders/mo, spend unlock thresholds and recommendation.
- What to sell: \`what-to-sell [product] --to US --on etsy --personalized|--finished\` (\`what_to_sell\`) gives product ideas for one country from what buyers bought last month, with the usual price, what the seller keeps and a supplier. Leave out \`[product]\` for ideas, or pass a broad category like \`mugs\` or \`hoodies\` rather than a blank model name.
- Related seller tools: \`seller-tools --category <cat> --channel <ch> --query <words> --billing monthly|annual --monthly-orders <n> --profit-per-order <usd> --no-calculators\` (\`find_seller_tools\`) finds POD seller software (storefronts, Etsy SEO/research, mockups, design, bulk listing automation) and free calculators, with verified pricing, caveats, and optional stack break-even.
- Switching and resilience: \`fallback <id> --from <supplier> --to US,GB --choice size=m --similar\` (\`find_fallback_supplier\`) and \`audit --item <id-or-url-or-query> --from <supplier> --to US,GB\` or \`--file <path>\` (\`audit_catalog\`).
- Deadlines and alerts: \`deadlines --to GB --season christmas-2026 --target-date 2026-12-20\` (\`check_order_deadlines\`) for published holiday cutoffs, closures and lag caveats; \`alerts <supplier> --product <id> --to GB\` (\`prepare_price_alert\`) returns a signup link so the seller enters their own email.
- Global flags: \`--to US|GB|CA|AU\` or an EU country such as \`FR\`, \`--currency USD|EUR|GBP|CAD|AUD\`, \`--limit\`, \`--offset\`, \`--schema\` (every field and value of a command, one line each; \`--schema --full\` for the JSON Schema), \`--dry-run\` (show the request without calling the API).

## Reading results

- \`null\` or "-" means unknown, never 0. Do not treat a missing price as free or as the cheapest.
- Product + shipping excludes duty and sales tax. Cheapest and gaps add any duty the supplier bills the seller; duty the buyer pays on delivery is left out. Show duty separately: established (including zero), one labelled estimate, or unverified. Profit may deduct known or estimated duty; retain its qualification. Estimated/unverified duty and conditional design/setup prices do not support best-profit or gap claims in either profit mode.
- Printify is a marketplace: a row can say "via" a print provider, and Printify Choice is a routing program rather than a fixed facility.
- Exit codes: 0 ok, 1 bad flags or option values, 2 nothing to compare (unknown product, unresolved link), 3 service unreachable or rate limited (the error says how long to wait).
- Link the full comparison on podbenchmark.com (\`product.url\` or \`url\` in results) when you answer the seller. Do not invent figures the output does not contain.
`;
