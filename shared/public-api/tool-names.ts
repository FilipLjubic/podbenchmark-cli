/**
 * Every public tool, in the order the API and MCP list them. Apart from the
 * tools themselves so a request can check a name without loading any schema.
 */
export const PUBLIC_TOOL_NAMES = [
  "search_products",
  "list_categories",
  "get_product",
  "get_product_options",
  "compare_product",
  "compare_options",
  "check_design_fit",
  "preview_wall_art",
  "prepare_price_alert",
  "resolve_supplier_link",
  "list_suppliers",
  "get_supplier",
  "get_supplier_prices",
  "supplier_guide",
  "find_fallback_supplier",
  "audit_catalog",
  "check_order_deadlines",
  "compare_printify_providers",
  "calculate_plan_breakeven",
  "find_seller_tools",
  "what_to_sell",
] as const;

export type PublicToolName = (typeof PUBLIC_TOOL_NAMES)[number];

const KNOWN_NAMES: ReadonlySet<string> = new Set(PUBLIC_TOOL_NAMES);

export function isPublicToolName(value: string): value is PublicToolName {
  return KNOWN_NAMES.has(value);
}
