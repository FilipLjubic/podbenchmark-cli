import { readUnknownRecord } from "./record";
import type { SupplierId } from "../kernel/suppliers";
import type { SupplierOptionLinkTarget } from "./supplier-option-link";

export const SUPPLIER_OPTION_LINK_SELECTIONS = [
  "color",
  "size",
  "print-method",
  "provider",
  "orientation",
  "sku",
] as const;

/** The suppliers whose option links are reviewed; a subset of `SUPPLIER_IDS`. */
export const SUPPLIER_OPTION_LINK_SUPPLIER_IDS = [
  "customcat",
  "fourthwall",
  "gelato",
  "printful",
  "printify",
  "prodigi",
] as const satisfies readonly SupplierId[];

export const SUPPLIER_OPTION_LINK_MARKET_CONTEXTS = [
  "none",
  "gelato-editor",
] as const;

export const SUPPLIER_OPTION_LINK_MAX_URL_LENGTH = 2048;

export type SupplierOptionLinkSelection =
  (typeof SUPPLIER_OPTION_LINK_SELECTIONS)[number];

const SUPPLIER_HOSTS = {
  customcat: ["customcat.com", "www.customcat.com"],
  fourthwall: [
    "products.fourthwall.com",
    "fourthwall.com",
    "www.fourthwall.com",
  ],
  gelato: ["dashboard.gelato.com"],
  printful: ["printful.com", "www.printful.com"],
  printify: ["printify.com", "www.printify.com"],
  prodigi: ["dashboard.prodigi.com"],
} satisfies Record<
  (typeof SUPPLIER_OPTION_LINK_SUPPLIER_IDS)[number],
  readonly string[]
>;

const SUPPLIER_HOSTS_BY_ID = new Map<string, readonly string[]>(
  Object.entries(SUPPLIER_HOSTS)
);

const SUPPLIER_HOST_SETS = {
  customcat: new Set<string>(SUPPLIER_HOSTS.customcat),
  fourthwall: new Set<string>(SUPPLIER_HOSTS.fourthwall),
  gelato: new Set<string>(SUPPLIER_HOSTS.gelato),
  printful: new Set<string>(SUPPLIER_HOSTS.printful),
  printify: new Set<string>(SUPPLIER_HOSTS.printify),
  prodigi: new Set<string>(SUPPLIER_HOSTS.prodigi),
} satisfies Record<
  (typeof SUPPLIER_OPTION_LINK_SUPPLIER_IDS)[number],
  ReadonlySet<string>
>;

const SUPPLIER_ID_SET = new Set<string>(SUPPLIER_OPTION_LINK_SUPPLIER_IDS);
const SELECTION_SET = new Set<string>(SUPPLIER_OPTION_LINK_SELECTIONS);
const MARKET_CONTEXT_SET = new Set<string>(SUPPLIER_OPTION_LINK_MARKET_CONTEXTS);
const EMPTY_HOSTNAMES: readonly string[] = [];

/** The official hosts a supplier's option links open on; none for unreviewed suppliers. */
export function supplierOptionLinkHostnames(
  supplierId: string
): readonly string[] {
  return SUPPLIER_HOSTS_BY_ID.get(supplierId) ?? EMPTY_HOSTNAMES;
}

const GELATO_EDITOR_PATH = "/catalogue/print-file-editor;";

function isSupplierOptionLinkSupplierId(
  candidate: unknown
): candidate is (typeof SUPPLIER_OPTION_LINK_SUPPLIER_IDS)[number] {
  return typeof candidate === "string" && SUPPLIER_ID_SET.has(candidate);
}

function isSupplierOptionLinkSelection(
  candidate: unknown
): candidate is SupplierOptionLinkSelection {
  return typeof candidate === "string" && SELECTION_SET.has(candidate);
}

function isSupplierOptionLinkMarketContext(
  candidate: unknown
): candidate is (typeof SUPPLIER_OPTION_LINK_MARKET_CONTEXTS)[number] {
  return typeof candidate === "string" && MARKET_CONTEXT_SET.has(candidate);
}

/** Why a URL is not an official supplier destination, or null when it is. */
export function supplierOptionLinkUrlIssue(
  supplierId: SupplierOptionLinkTarget["supplierId"],
  marketContext: SupplierOptionLinkTarget["marketContext"],
  value: string
): "url" | "marketContext" | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "url";
  }
  const allowedHosts = SUPPLIER_HOST_SETS[supplierId];
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !allowedHosts.has(url.hostname)
  )
    return "url";
  if (
    marketContext === "gelato-editor" &&
    (supplierId !== "gelato" || !url.pathname.startsWith(GELATO_EDITOR_PATH))
  )
    return "marketContext";
  return null;
}

/* eslint-disable podbenchmark/no-runtime-typeof -- The link is checked before it becomes an href, in browser bundles that ship no schema library; this reader proves every field of the contract itself. */
/** Invalid or absent targeting always leaves the existing product-page fallback. */
export function readSupplierOptionLinkTarget(
  value: unknown,
  supplierId?: string
): SupplierOptionLinkTarget | null {
  const record = readUnknownRecord(value);
  if (!record) return null;
  const { version, url, selected, requiresLogin, marketContext } = record;
  const linkSupplier = record.supplierId;
  if (
    version !== 1 ||
    !isSupplierOptionLinkSupplierId(linkSupplier) ||
    (supplierId !== undefined && linkSupplier !== supplierId) ||
    typeof url !== "string" ||
    url.length > SUPPLIER_OPTION_LINK_MAX_URL_LENGTH ||
    !Array.isArray(selected) ||
    typeof requiresLogin !== "boolean" ||
    !isSupplierOptionLinkMarketContext(marketContext)
  )
    return null;
  const choices: SupplierOptionLinkSelection[] = [];
  for (const item of selected) {
    if (!isSupplierOptionLinkSelection(item)) return null;
    choices.push(item);
  }
  if (choices.length === 0) return null;
  if (supplierOptionLinkUrlIssue(linkSupplier, marketContext, url) !== null)
    return null;
  return {
    version,
    supplierId: linkSupplier,
    url,
    selected: choices,
    requiresLogin,
    marketContext,
  };
}
/* eslint-enable podbenchmark/no-runtime-typeof */
