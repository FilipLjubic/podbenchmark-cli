export const VARIANT_PICKER_DIMENSIONS = [
  "trimConfiguration",
  "envelopeColor",
  "animalType",
  "hardwareFinish",
  "bundleOption",
  "storageBagColor",
  "shipmentPresentation",
  "shadeRingIncluded",
  "leashIncluded",
  "strawKit",
  "ribbonIncluded",
  "ribbonOption",
  "tasselColor",
  "borderColor",
  "size",
  "capacity",
  "quantity",
  "pageCount",
  "pageStyle",
  "deviceFit",
  "scent",
  "embroideryFoam",
  "shape",
  "color",
  "finish",
  "decorativeFrameIncluded",
  "frameMaterial",
  "frameProfile",
  "matIncluded",
  "hangingPinsIncluded",
  "frameAssemblyIncluded",
  "canvasStretchAllowance",
  "canvasBorderStyle",
  "backboardIncluded",
  "electricalConfiguration",
  "material",
  "hangingHardware",
  "mountType",
  "standIncluded",
  "fillIncluded",
  "lidIncluded",
  "edgeTreatment",
  "paperType",
  "materialOption",
  "mugStyle",
  "closure",
  "construction",
  "fit",
  "liningOption",
  "decorForm",
  "lampStyle",
  "designStyle",
  "thicknessType",
  "canvasThicknessType",
  "substrateWeightGsm",
  "thicknessMm",
  "wrapDepthMm",
  "printSides",
  "printMethod",
  "printTechnology",
  "printType",
  "printPosition",
] as const;

export type VariantPickerDimension = (typeof VARIANT_PICKER_DIMENSIONS)[number];

const VARIANT_PICKER_DIMENSION_SET = new Set<string>(VARIANT_PICKER_DIMENSIONS);

export type VariantPickerControl =
  | "select"
  | "segmented"
  | "toggle"
  | "swatch"
  | "none";

type VariantPickerFieldUi = {
  label: string;
  control: VariantPickerControl;
};

export const VARIANT_PICKER_FIELD_UI: Record<
  VariantPickerDimension,
  VariantPickerFieldUi
> = {
  trimConfiguration: { label: "Trim", control: "select" },
  envelopeColor: { label: "Envelope color", control: "select" },
  animalType: { label: "Animal", control: "select" },
  hardwareFinish: { label: "Hardware finish", control: "select" },
  bundleOption: { label: "Bundle", control: "select" },
  storageBagColor: { label: "Storage bag color", control: "select" },
  shipmentPresentation: { label: "Shipping format", control: "select" },
  shadeRingIncluded: { label: "Shade ring", control: "toggle" },
  leashIncluded: { label: "Leash", control: "toggle" },
  strawKit: { label: "Straw kit", control: "select" },
  ribbonIncluded: { label: "Ribbon", control: "toggle" },
  ribbonOption: { label: "Ribbon", control: "select" },
  tasselColor: { label: "Tassel color", control: "select" },
  borderColor: { label: "Border color", control: "select" },
  size: { label: "Size", control: "select" },
  capacity: { label: "Capacity", control: "select" },
  quantity: { label: "Quantity", control: "select" },
  pageCount: { label: "Page count", control: "select" },
  pageStyle: { label: "Page style", control: "select" },
  deviceFit: { label: "Device fit", control: "select" },
  scent: { label: "Scent", control: "select" },
  embroideryFoam: { label: "3D foam embroidery", control: "select" },
  shape: { label: "Shape", control: "select" },
  color: { label: "Color", control: "swatch" },
  finish: { label: "Finish", control: "segmented" },
  decorativeFrameIncluded: { label: "Frame", control: "none" },
  frameMaterial: { label: "Frame material", control: "none" },
  frameProfile: { label: "Frame style", control: "select" },
  matIncluded: { label: "Mat", control: "toggle" },
  hangingPinsIncluded: { label: "Hanging pins", control: "toggle" },
  frameAssemblyIncluded: { label: "Frame assembly", control: "toggle" },
  canvasStretchAllowance: { label: "Canvas allowance", control: "select" },
  canvasBorderStyle: { label: "Canvas border", control: "select" },
  backboardIncluded: { label: "Backboard", control: "toggle" },
  electricalConfiguration: { label: "Plug and voltage", control: "select" },
  material: { label: "Material", control: "none" },
  hangingHardware: { label: "Hanging hardware", control: "select" },
  mountType: { label: "Mount", control: "select" },
  standIncluded: { label: "Stand", control: "toggle" },
  fillIncluded: { label: "Fill", control: "toggle" },
  lidIncluded: { label: "Lid", control: "toggle" },
  edgeTreatment: { label: "Edge", control: "select" },
  paperType: { label: "Paper", control: "select" },
  materialOption: { label: "Material option", control: "select" },
  mugStyle: { label: "Style", control: "select" },
  closure: { label: "Closure", control: "select" },
  construction: { label: "Construction", control: "select" },
  fit: { label: "Fit", control: "select" },
  liningOption: { label: "Lining", control: "select" },
  decorForm: { label: "Form", control: "select" },
  lampStyle: { label: "Light style", control: "select" },
  designStyle: { label: "Design", control: "select" },
  thicknessType: { label: "Thickness", control: "select" },
  canvasThicknessType: { label: "Canvas thickness", control: "none" },
  substrateWeightGsm: { label: "Substrate weight", control: "none" },
  thicknessMm: { label: "Thickness", control: "select" },
  wrapDepthMm: { label: "Canvas depth", control: "select" },
  printSides: { label: "Printed sides", control: "select" },
  printMethod: { label: "Print method", control: "none" },
  printTechnology: { label: "Print technology", control: "none" },
  printType: { label: "Print type", control: "select" },
  printPosition: { label: "Print position", control: "none" },
};

export function getVariantPickerFieldUi(
  dimension: string
): VariantPickerFieldUi {
  return isVariantPickerDimension(dimension)
    ? VARIANT_PICKER_FIELD_UI[dimension]
    : {
        label: humanizeDimension(dimension),
        control: "select",
      };
}

export function isVariantPickerDimension(
  dimension: string
): dimension is VariantPickerDimension {
  return VARIANT_PICKER_DIMENSION_SET.has(dimension);
}

function humanizeDimension(value: string): string {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/^./, char => char.toUpperCase());
}
