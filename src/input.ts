import { Effect } from "effect";
import { z } from "zod";
import { describeInputIssues, sentValueSchema } from "shared/public-api/input-errors";
import { usageFailure } from "./failure";

const FIELD_FLAGS: Readonly<Record<string, string>> = {
  destination: "--to",
  destinations: "--to",
  currency: "--currency",
  limit: "--limit",
  offset: "--offset",
  sellingPrice: "--sell-for",
  targetMargin: "--margin",
  salesChannel: "--on",
  shopLocation: "--shop-in",
  pricingTier: "--plan",
  yourSupplier: "--current",
  currentSupplier: "--from",
  currentProvider: "--current-provider",
  supplierUrl: "--url",
  supplier: "--supplier",
  suppliers: "--supplier",
  supplierId: "<supplier>",
  supplierIds: "--supplier",
  providerIds: "--provider",
  technology: "--technology",
  includeChoice: "--no-choice",
  sortBy: "--sort",
  billingCycle: "--billing",
  versus: "--vs",
  within: "--within",
  sort: "--sort",
  category: "--category",
  brands: "--brand",
  audiences: "--for",
  minWeightOz: "--weight",
  maxWeightOz: "--weight",
  optionKey: "--option",
  similarLimit: "--similar",
  includeSimilarBlanks: "--similar",
  season: "--season",
  targetDate: "--target-date",
  orderDate: "--order-date",
  productGroup: "--product-group",
  items: "--file/--item",
  selections: "--select/--file",
  sizes: "--size",
  colors: "--color",
  country: "--country",
  provider: "--provider",
  choices: "--size, --color and other options",
  productType: "<product-type>",
  canonicalProductId: "<product>",
  needsCustomBranding: "--branding",
  wantsFreeStart: "--free-start",
  wantsToChooseProvider: "--choose-provider",
};

const MESSAGE_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ["sellingPrice", "--sell-for"],
  ["targetMargin", "--margin"],
  ["optionKey", "--option"],
  ["choices", "the size/color flags"],
  ["minWeightOz", "the --weight minimum"],
  ["maxWeightOz", "the --weight maximum"],
];

const rename = (message: string) =>
  MESSAGE_FIELDS.reduce(
    (text, [field, flag]) => text.replaceAll(field, flag),
    message
  );

export const flagName = (path: readonly PropertyKey[]) => {
  const [head, ...rest] = path.map(String);
  const flag = head === undefined ? undefined : FIELD_FLAGS[head];
  return flag ? [flag, ...rest].join(" ") : path.map(String).join(".");
};

const namedCountry = z.string().optional().catch(undefined);
const namedCountriesSchema = z.object({
  destination: namedCountry,
  shopLocation: namedCountry,
  destinations: z.array(z.string()).optional().catch(undefined),
  selections: z
    .array(z.object({ destination: namedCountry }))
    .optional()
    .catch(undefined),
});
const selectionsSchema = z.object({
  selections: z.array(z.looseObject({})).optional(),
});

function countriesBeforeGermanPricing(raw: object, parsed: object) {
  const { selections, ...named } = namedCountriesSchema.parse(raw);
  const priced = selectionsSchema.parse(parsed).selections;
  return {
    ...Object.fromEntries(
      Object.entries(named).filter(([, value]) => value !== undefined)
    ),
    ...(selections &&
      priced && {
        selections: priced.map((selection, index) => ({
          ...selection,
          ...selections[index],
        })),
      }),
  };
}

/** Checks the request against the API's own schema before anything is sent. */
export function parseInput<S extends z.ZodType<object>>(schema: S, raw: object) {
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? Effect.succeed(
        Object.assign(parsed.data, countriesBeforeGermanPricing(raw, parsed.data))
      )
    : Effect.fail(
        usageFailure(
          rename(describeInputIssues(parsed.error, sentValueSchema.parse(raw), {
              name: flagName,
            }))
        )
      );
}
