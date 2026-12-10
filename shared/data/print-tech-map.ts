/**
 * Print technology aliases for normalization.
 *
 * Maps supplier-specific technique names to canonical print technology names.
 * Used during scraping to ensure consistent technology identification.
 *
 * Format: "supplier_term" → "canonical"
 */
export const PRINT_TECH_ALIASES = {
	DTG: "dtg",
	dtg: "dtg",
	"direct to garment": "dtg",
	"direct-to-garment": "dtg",
	"Direct to garment": "dtg",
	"Direct to garment (DTG)": "dtg",

	"uv-dtf": "uv-dtf",
	"UV-DTF": "uv-dtf",
	"UV DTF": "uv-dtf",
	"uv dtf": "uv-dtf",

	DTF: "dtf",
	dtf: "dtf",
	DTFILM: "dtf",
	DTFX: "dtf",
	"direct to film": "dtf",
	"direct-to-film": "dtf",
	dtflex: "dtf",

	"4 0 dtf": "dtf",
	"0 4 dtf": "dtf",
	"4 4 dtf": "dtf",
	"4 0 lg": "dtg",
	"0 4 lg": "dtg",
	"4 4 lg": "dtg",
	"4 lg 4": "dtg",
	"4 lg 4 lg": "dtg",
	"chstl dtf": "dtf",
	"chstl emb": "embroidery",
	"chstc emb": "embroidery",
	"chstlg emb": "embroidery",
	"4 0 emb": "embroidery",
	"0 4 emb": "embroidery",
	"4 4 emb": "embroidery",
	"left emb": "embroidery",
	"right emb": "embroidery",
	"backlg emb": "embroidery",
	"Front left": "embroidery",
	"4-0": "dtg",
	"0-4": "dtg",
	"4-4": "dtg",

	SUBLIMATION: "sublimation",
	sublimation: "sublimation",
	"dye sublimation": "sublimation",
	"dye-sublimation": "sublimation",
	"Dye sublimation": "sublimation",
	"Sublimation print": "sublimation",

	EMBROIDERY: "embroidery",
	embroidery: "embroidery",
	embroidered: "embroidery",

	"SCREEN-PRINT": "screen-print",
	"screen print": "screen-print",
	"screen-print": "screen-print",
	screenprint: "screen-print",
	"screen printing": "screen-print",
	"screen-printing": "screen-print",
	screenprinting: "screen-print",
	screen: "screen-print",

	UV: "uv-print",
	"UV-PRINT": "uv-print",
	"uv print": "uv-print",
	"uv-print": "uv-print",
	"uv printing": "uv-print",
	"uv-direct": "uv-print",
	"PHONE-CASE": "uv-print",
	"UV-CYLINDER": "uv-print",
	"Direct UV digital printing": "uv-print",

	"puff-print": "puff-print",
	"glitter-print": "glitter-print",
	"metallic-print": "metallic-print",
	LASER_ETCHED: "laser-etched",
	"laser-etched": "laser-etched",
	UVgel: "uvgel",
	uvgel: "uvgel",

	"LASER-ENGRAVE": "laser-engrave",
	"laser engrave": "laser-engrave",
	"laser-engrave": "laser-engrave",
	"laser engraving": "laser-engrave",
	"laser-engraving": "laser-engrave",
	engraved: "laser-engrave",
	engraving: "laser-engrave",

	"CUT-SEW": "cut-sew",
	"cut-sew": "cut-sew",
	"cut & sew": "cut-sew",
	"cut and sew": "cut-sew",

	giclee: "giclee",
	giclée: "giclee",
	"gicl-e": "giclee",
	"Giclée": "giclee",
	"fine art print": "giclee",
	"Aqueous inks": "giclee",

	STICKER: "vinyl-print",
	"vinyl print": "vinyl-print",
	"vinyl-print": "vinyl-print",

	"toner-based-digital-press": "toner-based-digital-press",
	"toner-based digital press": "toner-based-digital-press",
	"DIGITAL-PRINT": "digital-print",
	"digital print": "digital-print",
	"digital-print": "digital-print",
	"digital printing": "digital-print",
	"digital-printing": "digital-print",
	"Digital print": "digital-print",
	"Digital press": "digital-print",
	"Direct digital printing": "digital-print",
	"HP Indigo digital print": "digital-print",
	inkjet: "digital-print",
	"Eco Solvent": "digital-print",
	"eco-solvent": "digital-print",
	"Solvent inkjet": "digital-print",
	"Latex inkjet": "digital-print",
	"Latex inks": "digital-print",
	DIGITAL: "digital-print",
	PRINTED: "digital-print",
	POSTCARD: "digital-print",
	DIE_CUT_PUZZLE: "digital-print",

	WEAVING: "weaving",
	weaving: "weaving",

	digisoft: "digisoft",
	DIGISOFT: "digisoft",

	MUG: "sublimation",

	"Heat transfer": "heat-transfer",
	"heat transfer": "heat-transfer",
	"heat transfers": "heat-transfer",
	"heat-transfers": "heat-transfer",
	"heat press": "heat-transfer",
	"heat-press": "heat-transfer",
	"heat pressing": "heat-transfer",
	htv: "htv",
	HTV: "htv",
	"heat-transfer vinyl": "htv",
	"heat transfer vinyl": "htv",

	"Silver halide": "photo-print",
	"C-type": "photo-print",
	"c-type": "photo-print",
	"C-type, Silver halide": "photo-print",
	"c-type, silver halide": "photo-print",
} satisfies Record<string, string>;

/**
 * Canonical print technology names.
 * These are the "correct" values we normalize to.
 */
export const CANONICAL_PRINT_TECHS = [
	"dtg",
	"dtf",
	"sublimation",
	"embroidery",
	"screen-print",
	"uv-print",
	"uv-dtf",
	"laser-engrave",
	"cut-sew",
	"giclee",
	"vinyl-print",
	"digital-print",
	"digisoft",
	"heat-transfer",
	"htv",
	"photo-print",
] as const;

export type CanonicalPrintTech = (typeof CANONICAL_PRINT_TECHS)[number];

export const PRINT_DECORATION_AREAS = [
	"front",
	"back",
	"front-back",
	"chest",
	"pocket",
	"sleeve",
	"neck",
	"other",
	"unstated",
] as const;

export type PrintDecorationArea = (typeof PRINT_DECORATION_AREAS)[number];
