/**
 * The launched suppliers: the ones in this list. Other suppliers may hold
 * scraped data but stay invisible to site queries, build artifacts and the
 * release gates until their id is added here (see `launchedSupplierSql`).
 * Lists of "all suppliers" derive from this one, and per-supplier decisions are
 * typed `Record<SupplierId, …>`, so launching a supplier makes the typecheck
 * name each decision still to make. `bun run supplier:rollout` reports the
 * rest: profile copy, pair pages, seeded facts and option links.
 */
export const SUPPLIER_IDS = [
  "apliiq",
  "artelo",
  "merchone",
  "customcat",
  "fourthwall",
  "gelato",
  "inkthreadable",
  "lumaprints",
  "podbase",
  "podpartner",
  "printful",
  "printify",
  "printkk",
  "printshrimp",
  "prodigi",
  "subliminator",
  "printseekers",
  "merchize",
  "printmelon",
  "twofifteen",
  "tapstitch",
  "promio",
  "teemill",
  "yoycol",
  "jetprint",
  "dreamship",
  "papello",
  "contrado",
  "teelaunch",
  "theprintspace",
  "gearment",
  "shirtigo",
  "gooten",
  "tpop",
  "finerworks",
  "artofwhere",
  "shineon",
  "printoteca",
  "burgerprints",
] as const;

const CANDIDATE_SUPPLIER_IDS = [
  "snuggle",
  "fuel",
  "ninjapod",
  "simpleprint",
  "printsage",
  "tshirtgang",
  "printegy",
  "gearlaunch",
  "ecomerch",
  "duplium",
  "ogo",
  "aop",
  "artsycouture",
  "ownprint",
  "printedsimply",
  "printeers",
  "printedmint",
  "shirtee",
  "printdoors",
  "interestprint",
  "artsadd",
  "peaprint",
  "mia",
  "inkedjoy",
  "scalablepress",
  "printdropper",
  "kincustom",
  "printy6",
  "lulu",
  "oneprint",
  "candlebuilders",
  "instafreshener",
  "marketprint",
  "muzefab",
  "styriashirts",
  "sellfy",
  "bookvault",
  "pixels",
  "digitalondemand",
  "printrove",
  "treatpod",
  "makeplayingcards",
  "dubow",
  "taylor",
  "backstoryprints",
  "neatopod",
  "jumbodtg",
  "casestry",
  "digitalab",
  "universalpod",
  "picthegift",
  "printops",
  "printway",
  "woyc",
  "decoplate",
  "hoplix",
  "bonfire",
] as const;
type CandidateSupplierId = (typeof CANDIDATE_SUPPLIER_IDS)[number];
export type IngestionSupplierId = SupplierId | CandidateSupplierId;

export type SupplierId = (typeof SUPPLIER_IDS)[number];

/** Every supplier the scraper pipeline ingests, launched or candidate. */
export const INGESTION_SUPPLIER_IDS = [
  ...SUPPLIER_IDS,
  ...CANDIDATE_SUPPLIER_IDS,
] as const satisfies readonly IngestionSupplierId[];

const supplierIds: ReadonlySet<string> = new Set(SUPPLIER_IDS);

export function isSupplierId(value: string): value is SupplierId {
  return supplierIds.has(value);
}

export const SUPPLIER_NAMES = {
  printkk: "PrintKK",
  subliminator: "Subliminator",
  jetprint: "JetPrint",
  printseekers: "Printseekers",
  tapstitch: "Tapstitch",
  papello: "Papello",
  theprintspace: "theprintspace",
  printshrimp: "PrintShrimp",
  shineon: "ShineOn",
  podpartner: "PODpartner",
  printmelon: "Print Melon",
  lumaprints: "Lumaprints",
  podbase: "Podbase",
  printsage: "PrintSage",
  fuel: "Fuel",
  dreamship: "Dreamship",
  merchize: "Merchize",
  gearment: "Gearment",
  artofwhere: "Art of Where",
  teelaunch: "Teelaunch",
  ogo: "OGO",
  peaprint: "Peaprint",
  yoycol: "Yoycol",
  shirtee: "Shirtee.Cloud",
  snuggle: "Snuggle Partners",
  artsycouture: "Artsy Couture",
  twofifteen: "Two Fifteen",
  printoteca: "Printoteca",
  interestprint: "InterestPrint",
  finerworks: "FinerWorks",
  artsadd: "ArtsAdd",
  duplium: "Duplium",
  shirtigo: "Shirtigo",
  contrado: "Contrado",
  gooten: "Gooten",
  printedmint: "Printed Mint",
  gearlaunch: "GearLaunch",
  printeers: "Printeers",
  teemill: "Teemill",
  mia: "M.i.A Merchandise",
  simpleprint: "SimplePrint",
  inkedjoy: "Inkedjoy",
  tpop: "TPOP",
  scalablepress: "Scalable Press",
  ecomerch: "Eco Merch",
  printdoors: "PrintDoors",
  tshirtgang: "T-Shirt Gang",
  printdropper: "PrintDropper",
  aop: "AOP+",
  promio: "Promio",
  kincustom: "Kin Custom",
  burgerprints: "BurgerPrints",
  printy6: "Printy6",
  printegy: "Printegy",
  printedsimply: "PrintedSimply",
  ownprint: "Ownprint",
  lulu: "Lulu",
  ninjapod: "NinjaPOD",
  oneprint: "OnePrint",
  candlebuilders: "Candle Builders",
  instafreshener: "Instafreshener",
  marketprint: "MarketPrint",
  muzefab: "Muzefab",
  styriashirts: "Styria Shirts",
  sellfy: "Sellfy",
  bookvault: "Bookvault",
  pixels: "Pixels",
  digitalondemand: "Digital On Demand",
  printrove: "Printrove",
  treatpod: "Treat Pod",
  makeplayingcards: "MakePlayingCards",
  dubow: "Dubow Textile",
  taylor: "Taylor OnDemand",
  backstoryprints: "Backstory Prints",
  neatopod: "NeatoPOD",
  jumbodtg: "JumboDTG",
  casestry: "Casestry",
  digitalab: "Digitalab",
  universalpod: "Universal POD UK",
  picthegift: "Pic The Gift",
  printops: "PrintOps",
  printway: "Printway",
  woyc: "WOYC On-Demand",
  decoplate: "DecoPlate",
  hoplix: "Hoplix",
  bonfire: "Bonfire",
  apliiq: "Apliiq",
  artelo: "Artelo",
  merchone: "merchOne",
  customcat: "CustomCat",
  fourthwall: "Fourthwall",
  gelato: "Gelato",
  inkthreadable: "Inkthreadable",
  printful: "Printful",
  printify: "Printify",
  prodigi: "Prodigi",
} as const satisfies Record<IngestionSupplierId, string>;

/** The most-searched names lead copy that lists every supplier. */
export const LEADING_SUPPLIER_IDS = [
  "printify",
  "printful",
  "gelato",
  "prodigi",
] as const satisfies readonly SupplierId[];

/** Every supplier in copy order: the most-searched first, then A–Z. */
export const SUPPLIER_IDS_IN_COPY_ORDER: readonly SupplierId[] = [
  ...LEADING_SUPPLIER_IDS,
  ...SUPPLIER_IDS.filter(
    id => !LEADING_SUPPLIER_IDS.some(leading => leading === id)
  ).sort((left, right) =>
    compareCopyNames(SUPPLIER_NAMES[left], SUPPLIER_NAMES[right])
  ),
];

function compareCopyNames(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** "Printify, Printful, … and Inkthreadable", or ids for command help. */
export function formatSupplierList(
  conjunction: "and" | "or",
  form: "names" | "ids" = "names"
): string {
  const items = SUPPLIER_IDS_IN_COPY_ORDER.map(id =>
    form === "names" ? SUPPLIER_NAMES[id] : id
  );
  return `${items.slice(0, -1).join(", ")} ${conjunction} ${items.at(-1)}`;
}
