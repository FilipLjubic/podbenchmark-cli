import { TARGET_DESTINATIONS } from "shared/kernel/enums";
import { z } from "zod";
import { deferredSchema, once } from "../public-api/deferred";

export const THEME_KEYS = [
  "name_or_photo",
  "mom",
  "dad",
  "grandparents",
  "baby_and_kids",
  "couples_and_weddings",
  "friends_and_sisters",
  "pets",
  "jobs",
  "sports_and_hobbies",
  "funny_sayings",
  "birthday",
  "christmas",
  "other_holidays",
  "faith",
  "patriotic",
  "memorial",
  "encouragement",
  "nature_and_animals",
  "art_and_patterns",
  "other",
] as const;
export type Theme = (typeof THEME_KEYS)[number];

/** What a design is about, in the words a seller reads. */
export const THEME_LABELS = {
  name_or_photo: "names and photos",
  mom: "moms",
  dad: "dads",
  grandparents: "grandparents",
  baby_and_kids: "babies and kids",
  couples_and_weddings: "couples and weddings",
  friends_and_sisters: "friends and siblings",
  pets: "dogs and cats",
  jobs: "jobs like nursing and teaching",
  sports_and_hobbies: "sports and hobbies",
  funny_sayings: "funny sayings",
  birthday: "birthdays",
  christmas: "Christmas",
  other_holidays: "other holidays",
  faith: "faith",
  patriotic: "flags and veterans",
  memorial: "remembering someone",
  encouragement: "encouragement",
  nature_and_animals: "nature and animals",
  art_and_patterns: "art and patterns",
  other: "other",
} satisfies Record<Theme, string>;

export const GIFT_SEASON_KEYS = [
  "valentines_day",
  "mothers_day",
  "fathers_day",
  "halloween",
  "christmas",
] as const;
export type GiftSeason = (typeof GIFT_SEASON_KEYS)[number];
export const GIFT_SEASONS = {
  valentines_day: "Valentine's Day",
  mothers_day: "Mother's Day",
  fathers_day: "Father's Day",
  halloween: "Halloween",
  christmas: "Christmas",
} satisfies Record<GiftSeason, string>;

const themeSchema = once(() => z.enum(THEME_KEYS));
const januaryToDecember = once(() =>
  z.array(z.number().nonnegative().nullable()).length(12)
);

const soldSchema = once(() =>
  z.strictObject({
    price: z.number().positive(),
    bought: z.number().int().positive(),
    theme: themeSchema(),
    personal: z.boolean(),
  })
);
export type SoldListing = z.output<ReturnType<typeof soldSchema>>;

const productEvidenceSchema = once(() =>
  z.strictObject({
    id: z.string(),
    name: z.string(),
    cost: z
      .strictObject({
        productId: z.string(),
        total: z.number().positive(),
        lowest: z.number().positive(),
        printMethod: z.literal("Embroidery").optional(),
      })
      .nullable(),
    sold: z.array(soldSchema()),
    etsyBestsellers: z.array(soldSchema().omit({ bought: true })),
    searches: z.array(
      z.strictObject({
        phrase: z.string(),
        monthly: z.number().int().positive(),
        theme: themeSchema(),
        personal: z.boolean(),
      })
    ),
    searchesByMonth: januaryToDecember().nullable(),
  })
);
export type ProductEvidence = z.output<ReturnType<typeof productEvidenceSchema>>;

const marketEvidenceSchema = once(() =>
  z.strictObject({
    products: z.array(productEvidenceSchema()),
    searchesBySeason: z.record(z.enum(GIFT_SEASON_KEYS), januaryToDecember()),
  })
);
export type MarketEvidence = z.output<ReturnType<typeof marketEvidenceSchema>>;

export const whatSellsSchema = /* @__PURE__ */ deferredSchema(() =>
  z.strictObject({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    checkedAt: z.iso.date(),
    markets: z.record(z.enum(TARGET_DESTINATIONS), marketEvidenceSchema()),
  })
);
export type WhatSells = z.output<typeof whatSellsSchema>;
