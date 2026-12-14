import type { z } from "zod";
import { checkDesignFit } from "./design-fit";
import { preparePriceAlert } from "./price-alert";
import { TARGET_DESTINATIONS } from "../kernel/enums";
import { formatSupplierList } from "../kernel/suppliers";
import {
  getProductInputSchema,
  getProductOutputSchema,
  listCategoriesInputSchema,
  listCategoriesOutputSchema,
  resolveSupplierLinkInputSchema,
  resolveSupplierLinkOutputSchema,
  searchProductsInputSchema,
  searchProductsOutputSchema,
} from "./catalog";
import {
  compareOptionsInputSchema,
  compareOptionsOutputSchema,
  compareProductInputSchema,
  compareProductOutputSchema,
  getProductOptionsInputSchema,
  getProductOptionsOutputSchema,
} from "./comparison";
import {
  getSupplierInputSchema,
  getSupplierOutputSchema,
  getSupplierPricesInputSchema,
  getSupplierPricesOutputSchema,
  listSuppliersInputSchema,
  listSuppliersOutputSchema,
  supplierGuideInputSchema,
  supplierGuideOutputSchema,
} from "./suppliers";

const SUPPLIERS = formatSupplierList("and");
const DESTINATIONS = `Supported destinations: ${TARGET_DESTINATIONS.join(", ")}.`;

/**
 * Every public capability. MCP registers each entry as a tool; the CLI maps
 * commands onto the same names; the site serves each at
 * `/api/v1/tools/<name>`. One input and output contract per capability.
 */
export const PUBLIC_TOOLS = {
  search_products: {
    title: "Search POD Benchmark products",
    description: `Use this when a seller wants to find a print-on-demand (POD) product to compare across suppliers such as ${SUPPLIERS}. Search by product type such as T-shirt, hoodie or mug, or by brand and model such as Bella+Canvas 3001 or Gildan 5000, and filter by category, brand, supplier, audience, specs (fit, material, eco and more) or weight. Returns product ids, a starting delivered price for the destination and optional filter counts; compare a specific size or colour with compare_product. ${DESTINATIONS}`,
    inputSchema: searchProductsInputSchema,
    outputSchema: searchProductsOutputSchema,
    cacheSeconds: 600,
  },
  list_categories: {
    title: "List product categories",
    description:
      "Use this when a seller wants to browse what POD Benchmark compares, or needs a category id to narrow search_products. Returns each category's id, name, parent, product count, supplier count and starting delivered price for the destination. Pass parent to list subcategories.",
    inputSchema: listCategoriesInputSchema,
    outputSchema: listCategoriesOutputSchema,
    cacheSeconds: 3600,
  },
  get_product: {
    title: "Read a product's details",
    description:
      "Use this when a seller asks about a product's specs, fabric, fit, print methods or what is similar to it. Returns curated product facts and similar products with what they share and how they differ. Specs describe the product; they do not promise every supplier offers every option.",
    inputSchema: getProductInputSchema,
    outputSchema: getProductOutputSchema,
    cacheSeconds: 3600,
  },
  get_product_options: {
    title: "Find product configurations",
    description: `Use this when a seller wants supplier pricing for a specific print-on-demand product size or color, such as an adult M black T-shirt or an 11 oz mug. Lists the product's fields and supported configurations for the destination and currency; narrow with words or choices. Pass a returned key as optionKey, or its choices, to compare_product. Search products first to obtain canonicalProductId. ${DESTINATIONS}`,
    inputSchema: getProductOptionsInputSchema,
    outputSchema: getProductOptionsOutputSchema,
    cacheSeconds: 600,
  },
  compare_product: {
    title: "Compare print-on-demand suppliers",
    description: `Use this when a seller asks which print-on-demand (POD) supplier costs less for a product, wants a Printify vs Printful comparison, or needs product prices, shipping, delivered totals or delivery times. Compares ${SUPPLIERS} for one product and configuration, destination and currency. Search products first; for a specific size or color pass choices or an optionKey from get_product_options, otherwise it uses the product's usual configuration and returns its label. To compare several sizes, colors or destinations of one product, call compare_options once instead of calling this repeatedly. Totals are product + shipping; rankings add any duty the supplier bills; unknown costs stay null; similar products stay separate; affiliate links never change rankings. pricingTier base is standard pricing; use paid plans only when asked. supplier lists one supplier's every product and print provider for the choice. Seller context, only when the seller already said it: yourSupplier pins their current supplier first with the difference per sale; sellingPrice or targetMargin with salesChannel and shopLocation applies approved platform fees. When the seller mentions any of these, call again with them instead of estimating profit yourself; if salesChannel or shopLocation is missing, the result lists what to ask. Profit is an estimate before tax. Supplier-billed duty is separate: established, zero, a bounded estimate or unverified. Profit deducts established duty or a converted estimate; unverified duty or an unconverted native estimate leaves profit before that charge. Show one estimated duty amount (the converted upper endpoint, or the native one marked not converted), never a min–max range. Estimated or unverified duty and conditional design/setup prices never support a winner, gap or best-profit claim. VAT, sales tax and customer-paid import charges are excluded or marked unknown. ${DESTINATIONS} Not for ordering, store integrations, print-quality rankings or other destinations.`,
    inputSchema: compareProductInputSchema,
    outputSchema: compareProductOutputSchema,
    cacheSeconds: 300,
  },
  compare_options: {
    title: "Compare several configurations across suppliers",
    description: `Use this when a seller compares more than one size, color or destination of the same product across suppliers, such as four poster sizes in Germany and the US, or asks whether they can sell the same sizes everywhere. One call returns one matrix: a row per selection (configuration, destination and currency), a column per supplier, and in each cell the total (product + shipping + supplier-billed duty), delivery days, whether it is the row's cheapest, and any closest size or color a supplier substitutes. Name each row with label when the seller has their own size names. Each row has its own currency and podbenchmark.com url; share those so the seller can check sources. Unknown totals stay null. For one configuration with seller context such as yourSupplier or a selling price, use compare_product. ${DESTINATIONS}`,
    inputSchema: compareOptionsInputSchema,
    outputSchema: compareOptionsOutputSchema,
    cacheSeconds: 300,
  },
  check_design_fit: checkDesignFit,
  prepare_price_alert: preparePriceAlert,
  resolve_supplier_link: {
    title: "Find the product behind a supplier link",
    description:
      `Use this when a seller pastes a supplier product link (${formatSupplierList("or")}). Returns the matching POD Benchmark product and any colour the link selects, ready for compare_product with yourSupplier set to that supplier. It never opens the link.`,
    inputSchema: resolveSupplierLinkInputSchema,
    outputSchema: resolveSupplierLinkOutputSchema,
    cacheSeconds: 3600,
  },
  list_suppliers: {
    title: "List suppliers",
    description:
      "Use this when a seller asks which print-on-demand suppliers POD Benchmark covers, or needs a supplier id for get_supplier, get_supplier_prices or compare_product. Returns each supplier's id, name, whether it prints orders itself or routes them to print providers, its website and its POD Benchmark profile. Filter by name with query.",
    inputSchema: listSuppliersInputSchema,
    outputSchema: listSuppliersOutputSchema,
    cacheSeconds: 3600,
  },
  get_supplier: {
    title: "Read a supplier's facts",
    description:
      "Use this when a seller asks how a supplier works: plans and monthly fees, custom branding, who handles checkout, support and refunds, where it prints, or which print providers a marketplace uses. Choose what to return with include: facts (plans, fees, branding, who handles checkout, support and refunds), locations (where it reports printing) or providers (a marketplace's print providers). Facts carry their verification date and sources. Production locations are what the supplier reports, not a promise that a given product ships from there.",
    inputSchema: getSupplierInputSchema,
    outputSchema: getSupplierOutputSchema,
    cacheSeconds: 3600,
  },
  get_supplier_prices: {
    title: "Where a supplier is cheapest",
    description:
      "Use this when a seller asks how a supplier's prices compare overall, by category, or against one other supplier: how many products it is cheapest on, where it costs more, and by how much. Uses each product's usual configuration delivered to the destination. Prices include product, shipping and any import duty the supplier bills the seller on top. Products with unknown billed duty are left out of the counts. checkedAt is when that supplier's prices were last checked. For one product's prices, use compare_product.",
    inputSchema: getSupplierPricesInputSchema,
    outputSchema: getSupplierPricesOutputSchema,
    cacheSeconds: 3600,
  },
  supplier_guide: {
    title: "Which suppliers fit a shop",
    description:
      "Use this when a seller is choosing a supplier for a product type (t-shirts, hoodies, mugs, wall art, stickers or phone cases) and their shop: where buyers are, the platform, whether they need custom branding, want to start free, or want to choose their print provider. Returns suppliers that fit, that need a check, and that don't, each with dated reasons and sources, plus a delivered price range for an example product. No AI ranking.",
    inputSchema: supplierGuideInputSchema,
    outputSchema: supplierGuideOutputSchema,
    cacheSeconds: 1800,
  },
} as const;

export type PublicToolName = keyof typeof PUBLIC_TOOLS;
export const PUBLIC_TOOL_NAMES: readonly PublicToolName[] =
  Object.keys(PUBLIC_TOOLS).filter(isPublicToolName);
export type PublicToolInput<Name extends PublicToolName> = z.input<
  (typeof PUBLIC_TOOLS)[Name]["inputSchema"]
>;
/** Validated arguments for any tool, as sent to `/api/v1/tools/<name>`. */
export type PublicToolArguments = {
  [Name in PublicToolName]: z.output<
    (typeof PUBLIC_TOOLS)[Name]["inputSchema"]
  >;
}[PublicToolName];
export const PUBLIC_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function isPublicToolName(value: string): value is PublicToolName {
  return Object.hasOwn(PUBLIC_TOOLS, value);
}

export * from "./common";
export * from "./catalog";
export * from "./comparison";
export * from "./suppliers";
