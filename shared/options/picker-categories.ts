export const CANVAS_PRINT_PICKER_CATEGORIES = ["canvas-prints"] as const;

export const POSTER_PICKER_CATEGORIES = ["posters"] as const;

export const OTHER_WALL_ART_PICKER_CATEGORIES = [
  "framed-prints",
  "photo-tiles",
  "wall-art",
  "wood-prints",
] as const;

export const PANEL_PRINT_PICKER_CATEGORIES = [
  "acrylic-prints",
  "metal-prints",
] as const;

export const WALL_ART_PICKER_CATEGORIES = [
  ...CANVAS_PRINT_PICKER_CATEGORIES,
  ...POSTER_PICKER_CATEGORIES,
  ...PANEL_PRINT_PICKER_CATEGORIES,
  ...OTHER_WALL_ART_PICKER_CATEGORIES,
] as const;

export const T_SHIRT_PICKER_CATEGORIES = [
  "long-sleeve-shirts",
  "t-shirts",
] as const;

export const BRANDED_APPAREL_PICKER_CATEGORIES = [
  "baseball-caps",
  "beanies",
  "bodysuits",
  "bucket-hats",
  "crop-tops",
  "dad-hats",
  "hoodies",
  "jackets",
  "polo-shirts",
  "quarter-zips",
  "snapbacks",
  "sweatshirts",
  "tank-tops",
  "trucker-hats",
] as const;

export const HEADWEAR_MATCHING_CATEGORIES = [
  "baseball-caps",
  "snapbacks",
  "trucker-hats",
] as const;
