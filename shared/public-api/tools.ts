import type { z } from "zod";
import { auditCatalogTool } from "./catalog-audit";
import { checkOrderDeadlinesTool } from "./deadlines";
import { checkDesignFit } from "./design-fit";
import { findFallbackSupplierTool } from "./fallback";
import { calculatePlanBreakevenTool } from "./plan-breakeven";
import { preparePriceAlert } from "./price-alert";
import { comparePrintifyProvidersTool } from "./printify-providers";
import { findSellerToolsTool } from "./seller-tools";
import { whatToSellTool } from "./what-to-sell";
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

/**
 * Every public capability. MCP registers each entry as a tool; the CLI maps
 * commands onto the same names; the site serves each at
 * `/api/v1/tools/<name>`. One input and output contract per capability.
 */
export const PUBLIC_TOOLS = {
  search_products: {
    title: "Search POD Benchmark products",
    description:
      "Search products by type, brand, category, supplier, audience, spec or weight. similarTo finds swaps, sellAlongside add-ons. Returns ids and starting prices; compare_product has totals.",
    inputSchema: searchProductsInputSchema,
    outputSchema: searchProductsOutputSchema,
    cacheSeconds: 600,
  },
  list_categories: {
    title: "List product categories",
    description:
      "List category ids for search_products, with counts and starting prices. Pass parent for subcategories.",
    inputSchema: listCategoriesInputSchema,
    outputSchema: listCategoriesOutputSchema,
    cacheSeconds: 3600,
  },
  get_product: {
    title: "Read a product's details",
    description:
      "Read specs, fabric, fit, print methods, FAQs, and similar products for a product id. Use compare_product for prices.",
    inputSchema: getProductInputSchema,
    outputSchema: getProductOutputSchema,
    cacheSeconds: 3600,
  },
  get_product_options: {
    title: "Find product configurations",
    description:
      "List a product's sizes, colors, and optionKeys. Needed only when compare_product does not recognize a choice or the seller asks what exists.",
    inputSchema: getProductOptionsInputSchema,
    outputSchema: getProductOptionsOutputSchema,
    cacheSeconds: 600,
  },
  compare_product: {
    title: "Compare print-on-demand suppliers",
    description:
      "Pick a supplier and a backup for one product: delivered cost, days, reviews, profit and a link for each, with VAT and import warnings. Pass choices like size M, color Black; use compare_options to check several sizes or colors at once.",
    inputSchema: compareProductInputSchema,
    outputSchema: compareProductOutputSchema,
    cacheSeconds: 300,
  },
  compare_options: {
    title: "Full price list for one product",
    description:
      "Every size and color of a product priced in one call: a cost sheet, full price list or size chart with prices, for the suppliers and countries you name, with what the seller keeps and the ids to create it.",
    inputSchema: compareOptionsInputSchema,
    outputSchema: compareOptionsOutputSchema,
    cacheSeconds: 300,
  },
  check_design_fit: {
    ...checkDesignFit,
    description:
      "Compare upright print areas by supplier, provider, and size. Omit design to browse; include design for fit, DPI, scaling, stock, and price.",
  },
  prepare_price_alert: {
    ...preparePriceAlert,
    description:
      "Prepare a price/shipping watch link for one supplier and destination. The seller signs up on site; never ask for an email.",
  },
  resolve_supplier_link: {
    title: "Find the product behind a supplier link",
    description:
      "Map a supplier product URL to its product id and color choices for compare_product. Never opens the URL.",
    inputSchema: resolveSupplierLinkInputSchema,
    outputSchema: resolveSupplierLinkOutputSchema,
    cacheSeconds: 3600,
  },
  list_suppliers: {
    title: "List suppliers",
    description:
      "List POD suppliers with id, website, profile link, and our verdict from recent seller reviews. Use sort `reviews` for which suppliers sellers rate best.",
    inputSchema: listSuppliersInputSchema,
    outputSchema: listSuppliersOutputSchema,
    cacheSeconds: 3600,
  },
  get_supplier: {
    title: "Read a supplier's facts",
    description:
      "Supplier tax, EU printing, moving listings, AI access, plans, fees, reviews, printers.",
    inputSchema: getSupplierInputSchema,
    outputSchema: getSupplierOutputSchema,
    cacheSeconds: 3600,
  },
  get_supplier_prices: {
    title: "Where a supplier is cheapest",
    description:
      "See where a supplier is cheapest overall, by category, or vs one rival (default US). Billed duty included; unknown excluded.",
    inputSchema: getSupplierPricesInputSchema,
    outputSchema: getSupplierPricesOutputSchema,
    cacheSeconds: 3600,
  },
  supplier_guide: {
    title: "Pick a supplier and a backup",
    description:
      "One supplier and one backup for everything a seller makes, by destination and shop, with cost, days, reviews and sign-up links. Repeat `answer` to the seller.",
    inputSchema: supplierGuideInputSchema,
    outputSchema: supplierGuideOutputSchema,
    cacheSeconds: 1800,
  },
  find_fallback_supplier: findFallbackSupplierTool,
  audit_catalog: {
    ...auditCatalogTool,
    description:
      "Price a whole shop in one call, up to 600 product-country pairs. With targetMargin: the price to charge, what is kept, a backup and links per SKU and country. Else savings against your supplier.",
  },
  check_order_deadlines: {
    ...checkOrderDeadlinesTool,
    description:
      "Check holiday order cutoffs, Lunar New Year closures, arrival estimates, and observed lag notes for a destination.",
  },
  compare_printify_providers: {
    ...comparePrintifyProvidersTool,
    description:
      "Compare Printify providers by score, shipping, delivery, stock, cheapest share, and quality notes. Flags Printify Choice and retired aliases.",
  },
  calculate_plan_breakeven: {
    ...calculatePlanBreakevenTool,
    description:
      "Check if a supplier's paid plan pays off for your monthly mix using live totals, verified fees, annual billing, and break-even orders.",
  },
  find_seller_tools: findSellerToolsTool,
  what_to_sell: whatToSellTool,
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
export * from "./catalog-audit";
export * from "./comparison";
export * from "./deadlines";
export * from "./fallback";
export * from "./plan-breakeven";
export * from "./printify-providers";
export * from "./seller-tools";
export * from "./suppliers";
export * from "./what-to-sell";
