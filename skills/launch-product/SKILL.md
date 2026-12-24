---
name: launch-product
description: Take a print-on-demand seller from an idea or a finished design to a listing that is ready to publish, with one supplier, a price that makes money in every size, the right file size and a draft to check. Use when a seller says launch my product, help me start print on demand, turn this design into a product, create my first listing, or take me from idea to Etsy or Shopify.
---

# Launch a product

Done means: one product, one supplier, one price per size the seller agreed to, a
file that fits, and a draft (or a checklist to build it) that only needs their yes
to go live.

## Rules that hold all the way

- **One supplier, start to finish.** Each tool answers for whoever is best at that
  one question. Once you settle on a supplier, pass it to every later call, and
  name only it and one backup. Change supplier only if a check fails, and say why.
- **Ask little.** Put the basics you're missing in one short message (buyers'
  country, shop country, sales channel, and size, color, price or file if they have
  them). After that, one question at a time, only when the answer changes the next step.
  "You pick" means pick, say what you picked in one line, and go on.
- **Every number comes from a tool.** To try another price or size, call again.
  Unknown prices, VAT, stock or file sizes stay unknown, and never count as zero.
- **Three stops need the seller's yes:** opening or connecting accounts, checking
  the draft, publishing. Never publish, pay or order without it.
- Keep each message short: the decision, the reason, the numbers that matter.

## 1. The product

You need where the buyers are, where the shop is based, and the sales channel.

- No product yet: `what_to_sell`, then let them choose.
- A design but no product: suggest the usual one for that type from
  `search_products`. Don't quiz them about fabrics.

## 2. The supplier

`compare_product` with the exact product, size, color, `salesChannel`,
`shopLocation`, and `sellingPrice` or `targetMargin: 30` if they have no price.

- Take the supplier its `answer` starts with, and its backup. If `nextStep` from
  `what_to_sell` told you to pass a `supplier` for this product, keep that one: the
  others may print it another way.
- Profit before VAT and profit after VAT don't compare. If the pick's VAT is
  unknown and the backup's is known, say so and give both numbers.
- Some sellers have Printify's own app connected here and want the draft built in it.
  That is their choice, and the checklist in step 7 works for every supplier.
  If they want that and Printify isn't the pick, compare both at the same `sellingPrice`: say what
  they keep with each, or only the cost with shipping if one profit is before VAT
  and the other after. Ask which matters more: the money or having it built for them.

## 3. Every size and color

`compare_options` with `suppliers: ["<the pick>"]`, `destinations: ["<country>"]`,
the sizes and the few colors they'll sell, `sellingPrice`, `salesChannel` and
`shopLocation`. On Printify, also pass one print `provider`, because a draft can only
use one. Large sizes often cost more, so check the least they keep, not only size M.
If one size earns too little, suggest a higher price for that size or leave it out,
and call again with the new price. Keep the product, print provider and variant ids
it returns.

## 4. The file

`check_design_fit` with `supplierId: "<the pick>"`, the color, all the `sizes`, and
`design.filePixels` if they have a file. Larger shirts need a larger file, so go by
the largest size. On Printify, also pass the same print
`provider`. Leave `print` out for a normal front print. For embroidery, pass
`print: {"method": "embroidery", "placement": "front"}`. If they asked for another side,
use the names the tool lists.

- Good enough: say so in one line. Too small: give the pixel size to export.
- No confirmed file size: say that, and have them check the supplier's own editor
  before the draft. Never borrow another supplier's size.
- No design yet: give the size to export, and a theme from `what_to_sell`. Original
  work only: no brands, films, bands, teams or celebrities.

## 5. Show the plan, then stop

One short table: size, price, cost with shipping, what they keep. Under it: the
supplier and backup, any one-time setup fee, file size, tax line, delivery days, what is still unknown, and
the list-by date if a season matters. Ask if they want to go ahead.

## 6. Accounts

Give the supplier's sign-up link from the tool answer first, with the
`affiliateDisclosure` it came with. Then they connect
their shop inside the supplier's dashboard, then the supplier's app here if there
is one. Creating accounts and typing passwords is theirs to do.

## 7. The draft

**If they chose to use Printify's own app:** create it as a draft, passing names and ids
together: product, print provider, sizes, colors, prices. Compare the cost it shows
with ours. If Printify's is higher, say by how much before they approve anything.

**Otherwise:** give a short checklist for the supplier's dashboard with the exact
product name, print provider, sizes, colors, price per size and file size.

Write the title, description and tags for them in the buyers' language. Use the
search phrases `what_to_sell` returned when there are any. On Etsy, they must name
the supplier as a production partner on the listing, and say in the description if
AI helped make the design.

Then stop. Ask them to check the mockup, the placement, the price of the largest
size and the text. Suggest one sample order before spending on ads.

## 8. Publish

After their yes, publish it through the app, or tell them which button does it.
Finish with the live link if you have it, and what they keep per sale.

## 9. Offer a weekly check

If this app can run something on a schedule, offer one task:

> Every Monday, check [product, color, sizes] from [supplier] to [country] at
> [price] on [channel], shop in [shop country], with POD Benchmark. Tell me only if I keep less than
> [amount], another supplier would save me more than [1] a sale, or a holiday order
> date is within 14 days.
