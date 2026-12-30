import type { RepresentativeOptionTypicalValuePreference } from "../options/representative-option-policy";

type Preferences = readonly RepresentativeOptionTypicalValuePreference[];

const WALL_ART: Preferences = [
  {
    field: "size",
    kind: "closest-typical-area",
    typicalSize: "wall-art:dim:3048x4064",
  },
];

const APPAREL: Preferences = [
  {
    field: "size",
    kind: "closest-typical-size",
    typicalSizes: [
      "apparel:adult:m",
      "apparel:adult-tall:lt",
      "apparel:youth:ym",
      "apparel:youth:8y",
      "apparel:toddler:3t",
      "apparel:baby:12m",
    ],
  },
  {
    field: "color",
    kind: "preferred-values",
    normalizedValues: ["black", "white"],
  },
];

/** The representative policies' typical values, kept apart so the picker does not load every policy. */
export const TYPICAL_CHOICE_PREFERENCES_BY_CATEGORY: ReadonlyMap<
  string,
  Preferences
> = new Map([
  ["acrylic-prints", WALL_ART],
  ["canvas-prints", WALL_ART],
  ["framed-prints", WALL_ART],
  ["metal-prints", WALL_ART],
  ["photo-tiles", WALL_ART],
  ["posters", WALL_ART],
  ["wall-art", WALL_ART],
  ["wood-prints", WALL_ART],
  ["baseball-caps", APPAREL],
  ["beanies", APPAREL],
  ["bodysuits", APPAREL],
  ["bucket-hats", APPAREL],
  ["crop-tops", APPAREL],
  ["dad-hats", APPAREL],
  ["hoodies", APPAREL],
  ["jackets", APPAREL],
  ["long-sleeve-shirts", APPAREL],
  ["polo-shirts", APPAREL],
  ["quarter-zips", APPAREL],
  ["snapbacks", APPAREL],
  ["sweatshirts", APPAREL],
  ["t-shirts", APPAREL],
  ["tank-tops", APPAREL],
  ["trucker-hats", APPAREL],
]);
