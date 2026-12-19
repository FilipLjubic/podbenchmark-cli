import type { z } from "zod";
import { auditCatalogTool } from "./catalog-audit";
import { checkOrderDeadlinesTool } from "./deadlines";
import { checkDesignFit } from "./design-fit";
import { findFallbackSupplierTool } from "./fallback";
import { calculatePlanBreakevenTool } from "./plan-breakeven";
import { preparePriceAlert } from "./price-alert";
import { comparePrintifyProvidersTool } from "./printify-providers";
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
      "Find POD products to compare across suppliers by type, brand, model, category, supplier, audience, spec, or weight. Returns ids and starting delivered price; use compare_product for exact option totals. Default destination: US.",
    inputSchema: searchProductsInputSchema,
    outputSchema: searchProductsOutputSchema,
    cacheSeconds: 600,
  },
  list_categories: {
    title: "List product categories",
    description:
      "Browse product categories or find a category id for search_products. Returns counts and starting delivered price per destination (default US). Pass parent for subcategories.",
    inputSchema: listCategoriesInputSchema,
    outputSchema: listCategoriesOutputSchema,
    cacheSeconds: 3600,
  },
  get_product: {
    title: "Read a product's details",
    description:
      "Read curated specs, fabric, fit, print methods, FAQs, and similar products for one product id. Specs describe the product, not every supplier's options. Use compare_product for prices.",
    inputSchema: getProductInputSchema,
    outputSchema: getProductOutputSchema,
    cacheSeconds: 3600,
  },
  get_product_options: {
    title: "Find product configurations",
    description:
      "List supported sizes, colors, and optionKeys for a product, destination, and currency. Use before compare_product when the seller names a specific size or color.",
    inputSchema: getProductOptionsInputSchema,
    outputSchema: getProductOptionsOutputSchema,
    cacheSeconds: 600,
  },
  compare_product: {
    title: "Compare print-on-demand suppliers",
    description:
      "Compare suppliers for one product, option, destination, and currency: product, shipping, billed duty, total, delivery, and optional profit. Default: base tier and usual option. Use compare_options for multiple options or destinations.",
    inputSchema: compareProductInputSchema,
    outputSchema: compareProductOutputSchema,
    cacheSeconds: 300,
  },
  compare_options: {
    title: "Compare several configurations across suppliers",
    description:
      "Compare several sizes, colors, or destinations of one product in one matrix of totals, delivery days, row cheapest, and closest substitutions. Default tier: base. Use compare_product for one option with seller context or profit.",
    inputSchema: compareOptionsInputSchema,
    outputSchema: compareOptionsOutputSchema,
    cacheSeconds: 300,
  },
  check_design_fit: {
    ...checkDesignFit,
    description:
      "Compare upright print areas across suppliers, providers, and sizes for one product and color. Omit design to browse areas; include design for fit, resolution, scaling, stock, and single-placement price.",
  },
  prepare_price_alert: preparePriceAlert,
  resolve_supplier_link: {
    title: "Find the product behind a supplier link",
    description:
      "Resolve a supplier product URL to its POD Benchmark product id and color choices for compare_product. Never opens the URL.",
    inputSchema: resolveSupplierLinkInputSchema,
    outputSchema: resolveSupplierLinkOutputSchema,
    cacheSeconds: 3600,
  },
  list_suppliers: {
    title: "List suppliers",
    description:
      "List covered POD suppliers with id, name, type (direct or marketplace), website, and profile link. Use to find supplierId values for get_supplier, get_supplier_prices, or compare_product.",
    inputSchema: listSuppliersInputSchema,
    outputSchema: listSuppliersOutputSchema,
    cacheSeconds: 3600,
  },
  get_supplier: {
    title: "Read a supplier's facts",
    description:
      "Read one supplier's facts (plans, fees, branding, support, refunds), printing locations, marketplace providers, or dated quality signals. Choose sections via include (default: facts).",
    inputSchema: getSupplierInputSchema,
    outputSchema: getSupplierOutputSchema,
    cacheSeconds: 3600,
  },
  get_supplier_prices: {
    title: "Where a supplier is cheapest",
    description:
      "See where one supplier is cheapest overall, by category, or against one rival using usual options delivered to destination (default US). Includes billed duty; unknown duty excluded. Use compare_product for one product.",
    inputSchema: getSupplierPricesInputSchema,
    outputSchema: getSupplierPricesOutputSchema,
    cacheSeconds: 3600,
  },
  supplier_guide: {
    title: "Which suppliers fit a shop",
    description:
      "Match suppliers to a product type (default t-shirts), buyer destination (default US), shop, platform, branding, and free-start needs. Returns dated reasons, sources, and example price range.",
    inputSchema: supplierGuideInputSchema,
    outputSchema: supplierGuideOutputSchema,
    cacheSeconds: 1800,
  },
  find_fallback_supplier: findFallbackSupplierTool,
  audit_catalog: auditCatalogTool,
  check_order_deadlines: checkOrderDeadlinesTool,
  compare_printify_providers: comparePrintifyProvidersTool,
  calculate_plan_breakeven: calculatePlanBreakevenTool,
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
export * from "./suppliers";
