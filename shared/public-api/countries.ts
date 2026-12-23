import { z } from "zod";
import { TARGET_DESTINATIONS, type Destination } from "../kernel/enums";

/** EU member countries. Germany is the one we collect prices for. */
export const EU_COUNTRIES = [
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK",
] as const;
export type EuCountry = (typeof EU_COUNTRIES)[number];
/** An EU country we price from the German quote. */
export type NeighborCountry = Exclude<EuCountry, "DE">;
export type PublicCountry = Destination | NeighborCountry;

/** Every country a seller can name, the collected markets first. */
export const PUBLIC_COUNTRIES = [
  ...TARGET_DESTINATIONS,
  ...EU_COUNTRIES.filter(isNeighborCountry),
] as const;

const isTarget = (code: string): code is Destination =>
  TARGET_DESTINATIONS.some(target => target === code);
export function isNeighborCountry(code: string): code is NeighborCountry {
  return code !== "DE" && EU_COUNTRIES.some(country => country === code);
}

const ALIASES = {
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  usa: "US",
  "united states of america": "US",
  el: "GR",
  "czech republic": "CZ",
  holland: "NL",
  "the netherlands": "NL",
  "republic of ireland": "IE",
} as const satisfies Record<string, PublicCountry>;

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (code: PublicCountry): string =>
  regionNames.of(code) ?? code;

/** A country as it reads mid-sentence: "the United States", "Canada". */
export const countryInSentence = (code: PublicCountry): string =>
  `${["US", "GB", "NL"].includes(code) ? "the " : ""}${countryName(code)}`;

let codesByName: Map<string, PublicCountry> | null = null;
function codeForName(name: string): PublicCountry | null {
  codesByName ??= new Map([
    ...PUBLIC_COUNTRIES.map(
      code => [countryName(code).toLowerCase(), code] as const
    ),
    ...Object.entries(ALIASES),
  ]);
  return codesByName.get(name) ?? null;
}

/** A two-letter code or an English country name, as the country we answer for. */
export function readCountry(value: string): PublicCountry | null {
  const text = value.trim();
  const code = text.toUpperCase();
  if (isTarget(code) || isNeighborCountry(code)) return code;
  return codeForName(text.toLowerCase());
}

/** The market whose collected prices answer for a country. */
export const pricedMarket = (country: PublicCountry): Destination =>
  isNeighborCountry(country) ? "DE" : country;

export type AskedCountries = {
  /** Every country to ship to, as asked, without repeats. */
  destinations: readonly PublicCountry[];
  shopLocation: PublicCountry | null;
};

const askedCountrySchema = z
  .string()
  .transform(readCountry)
  .nullable()
  .catch(null);
const askedCountriesSchema = z.preprocess(
  (body, context) => {
    try {
      return JSON.parse(String(body));
    } catch {
      context.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  },
  z.object({
    destination: askedCountrySchema,
    shopLocation: askedCountrySchema,
    destinations: z.array(askedCountrySchema).catch([]),
    selections: z
      .array(z.object({ destination: askedCountrySchema }))
      .catch([]),
  })
);

/** The countries in a tool's JSON body, which parsing maps to the market that prices them. */
export function readAskedCountries(body: string): AskedCountries {
  const asked = askedCountriesSchema.safeParse(body).data;
  if (!asked) return { destinations: [], shopLocation: null };
  const named = [
    asked.destination,
    ...asked.destinations,
    ...asked.selections.map(selection => selection.destination),
  ];
  return {
    destinations: [...new Set(named.flatMap(country => country ?? []))],
    shopLocation: asked.shopLocation,
  };
}
