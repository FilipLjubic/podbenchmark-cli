import type { z } from "zod";
import { TARGET_DESTINATIONS, type Destination } from "../kernel/enums";
import { isObjectValue } from "../kernel/primitives";
import { isTextValue } from "../kernel/text";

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
export const isCoveredMarket = isTarget;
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

let regionNames: Intl.DisplayNames | undefined;
function regionName(code: string): string | undefined {
  regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
  return regionNames.of(code);
}
export const countryName = (code: PublicCountry): string =>
  regionName(code) ?? code;

/** A country as it reads mid-sentence: "the United States", "Canada". */
export const countryInSentence = (code: PublicCountry): string =>
  `${["US", "GB", "NL"].includes(code) ? "the " : ""}${countryName(code)}`;

/** Any world country code as it reads mid-sentence, such as "Turkey" or "the United States". */
export function worldCountryInSentence(code: string): string {
  const covered = readCountry(code);
  if (covered) return countryInSentence(covered);
  const name = regionName(code) ?? code;
  return `${["AE", "BS", "DO", "PH"].includes(code) ? "the " : ""}${name}`;
}

const countryKey = (value: string) => value
  .normalize("NFD")
  .replace(/\p{M}/gu, "")
  .toLowerCase()
  .replace(/[\s.,’'&_-]+/g, "");

let codesByName: Map<string, PublicCountry> | null = null;
function codeForName(name: string): PublicCountry | null {
  codesByName ??= new Map([
    ...PUBLIC_COUNTRIES.map(
      code => [countryKey(countryName(code)), code] as const
    ),
    ...Object.entries(ALIASES).map(([name, code]) => [countryKey(name), code] as const),
  ]);
  return codesByName.get(name) ?? null;
}

/** A two-letter code or an English country name, as the country we answer for. */
export function readCountry(value: string): PublicCountry | null {
  const text = countryKey(value);
  const code = text.toUpperCase();
  if (isTarget(code) || isNeighborCountry(code)) return code;
  return codeForName(text);
}

const WITHDRAWN_OR_NOT_ONE_COUNTRY = new Set(
  "AN BU CS DD DY EU EZ FX HV NH QO RH SU TP UK UN VD XA XB YD YU ZR ZZ".split(
    " "
  )
);
const WORLD_ALIASES = {
  china: "CN",
  turkey: "TR",
  turkiye: "TR",
  myanmar: "MM",
  burma: "MM",
} as const;

let worldCodesByName: Map<string, string> | null = null;
function worldCodes(): Map<string, string> {
  if (worldCodesByName) return worldCodesByName;
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  worldCodesByName = new Map([
    ...letters.flatMap(first =>
      letters.flatMap(second => {
        const code = first + second;
        const name = regionName(code);
        return name && name !== code && !WITHDRAWN_OR_NOT_ONE_COUNTRY.has(code)
          ? [[countryKey(name), code] as const, [code.toLowerCase(), code] as const]
          : [];
      })
    ),
    ...Object.entries(WORLD_ALIASES),
  ]);
  return worldCodesByName;
}

/** Any country's two-letter code, from its code or English name. */
export function readWorldCountry(value: string): string {
  const known = readCountry(value);
  if (known) return known;
  return worldCodes().get(countryKey(value)) ?? "";
}

/** The market whose collected prices answer for a country. */
export const pricedMarket = (country: PublicCountry): Destination =>
  isNeighborCountry(country) ? "DE" : country;

export type AskedCountries = {
  /** Every country to ship to, as asked, without repeats. */
  destinations: readonly PublicCountry[];
  shopLocation: PublicCountry | null;
};

type JsonValue = z.core.util.JSONType;
type SentFields = { [field: string]: JsonValue };

const isSentFields = (value: JsonValue): value is SentFields =>
  isObjectValue(value) && !Array.isArray(value);

function readSentBody(body: string): SentFields {
  try {
    const sent: JsonValue = JSON.parse(body);
    return isSentFields(sent) ? sent : {};
  } catch {
    return {};
  }
}

const askedCountry = (value: JsonValue | undefined): PublicCountry | null =>
  isTextValue(value) ? readCountry(value) : null;

/** The countries in a tool's JSON body, which parsing maps to the market that prices them. */
export function readAskedCountries(body: string): AskedCountries {
  const { destination, destinations, selections, shopLocation } =
    readSentBody(body);
  const named = [
    destination,
    ...(Array.isArray(destinations) ? destinations : []),
    ...(Array.isArray(selections) && selections.every(isSentFields)
      ? selections.map(selection => selection.destination)
      : []),
  ];
  return {
    destinations: [...new Set(named.flatMap(sent => askedCountry(sent) ?? []))],
    shopLocation: askedCountry(shopLocation),
  };
}
