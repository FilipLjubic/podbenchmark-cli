import type { z } from "zod";
import { auditCatalogTool } from "./catalog-audit";
import { checkOrderDeadlinesTool } from "./deadlines";
import { checkDesignFit } from "./design-fit";
import { findFallbackSupplierTool } from "./fallback";
import { calculatePlanBreakevenTool } from "./plan-breakeven";
import { preparePriceAlert } from "./price-alert";
import { previewWallArtTool } from "./print-preview";
import { comparePrintifyProvidersTool } from "./printify-providers";
import { findSellerToolsTool } from "./seller-tools";
import type { PublicToolName } from "./tool-names";
import { whatToSellTool } from "./what-to-sell";
import {
  getProductTool,
  listCategoriesTool,
  resolveSupplierLinkTool,
  searchProductsTool,
} from "./catalog";
import {
  compareOptionsTool,
  compareProductTool,
  getProductOptionsTool,
} from "./comparison";
import {
  getSupplierPricesTool,
  getSupplierTool,
  listSuppliersTool,
  supplierGuideTool,
} from "./suppliers";

/**
 * Every public capability. MCP registers each entry as a tool; the CLI maps
 * commands onto the same names; the site serves each at
 * `/api/v1/tools/<name>`. One input and output contract per capability.
 */
export const PUBLIC_TOOLS = {
  search_products: searchProductsTool,
  list_categories: listCategoriesTool,
  get_product: getProductTool,
  get_product_options: getProductOptionsTool,
  compare_product: compareProductTool,
  compare_options: compareOptionsTool,
  check_design_fit: {
    ...checkDesignFit,
    description:
      "Upright print areas by supplier, provider, size. Add design for fit, DPI, stock, price.",
  },
  preview_wall_art: previewWallArtTool,
  prepare_price_alert: {
    ...preparePriceAlert,
    description:
      "Price/shipping alert link for one supplier and country. Seller signs up on site; never ask for email.",
  },
  resolve_supplier_link: resolveSupplierLinkTool,
  list_suppliers: listSuppliersTool,
  get_supplier: getSupplierTool,
  get_supplier_prices: getSupplierPricesTool,
  supplier_guide: supplierGuideTool,
  find_fallback_supplier: findFallbackSupplierTool,
  audit_catalog: {
    ...auditCatalogTool,
    description:
      "Price up to 600 SKU-country pairs. targetMargin: charge, profit, backup, links; else savings vs current supplier.",
  },
  check_order_deadlines: {
    ...checkOrderDeadlinesTool,
    description:
      "Holiday/LNY cutoffs, closures, ETA, and lag notes by country.",
  },
  compare_printify_providers: {
    ...comparePrintifyProvidersTool,
    description:
      "Compare Printify providers: score, shipping, ETA, stock, notes, Choice/retired.",
  },
  calculate_plan_breakeven: {
    ...calculatePlanBreakevenTool,
    description:
      "Check if a supplier paid plan pays off: live totals, fees, annual, break-even.",
  },
  find_seller_tools: findSellerToolsTool,
  what_to_sell: whatToSellTool,
} as const satisfies Record<PublicToolName, object>;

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

export * from "./common";
export * from "./catalog";
export * from "./catalog-audit";
export * from "./comparison";
export * from "./deadlines";
export * from "./fallback";
export * from "./plan-breakeven";
export * from "./print-preview";
export * from "./printify-providers";
export * from "./seller-tools";
export * from "./suppliers";
export * from "./tool-names";
export * from "./what-to-sell";
