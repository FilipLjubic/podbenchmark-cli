export const NO_BLANK_COLOR_OPTION_KIND = "no-blank-color-option";
export const NO_BLANK_COLOR_OPTION_NORMALIZED_VALUE =
  `color:${NO_BLANK_COLOR_OPTION_KIND}`;

/**
 * A supplier-proven absent color choice is matching evidence, not a color a seller
 * picks: where the color control is optional it takes no part in an option's identity.
 */
export function isAbsentColorChoice(value: {
  field: string;
  normalizedValue: string | null;
}): boolean {
  return (
    value.field === "color" &&
    value.normalizedValue === NO_BLANK_COLOR_OPTION_NORMALIZED_VALUE
  );
}
