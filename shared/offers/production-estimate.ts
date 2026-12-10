import { createClosedStringLookup } from "../kernel/closed-string-lookup";
import type { IngestionSupplierId } from "../kernel/suppliers";

/** A sourced production window ending at dispatch, independent of delivery. */
export type ProductionEstimate = {
  readonly minDays: number;
  readonly maxDays: number;
  readonly unit: "working-days";
};

type ProductionEstimateColumns = {
  readonly minDays: number | null | undefined;
  readonly maxDays: number | null | undefined;
};

type ProductionEstimateReader = (
  columns: ProductionEstimateColumns
) => ProductionEstimate | null;

const readWorkingDaysProductionEstimate: ProductionEstimateReader = ({
  minDays,
  maxDays,
}) => {
  if (
    minDays === null ||
    minDays === undefined ||
    maxDays === null ||
    maxDays === undefined ||
    !Number.isFinite(minDays) ||
    !Number.isFinite(maxDays) ||
    minDays < 0 ||
    maxDays < minDays
  ) {
    return null;
  }
  return { minDays, maxDays, unit: "working-days" };
};

const PRODUCTION_ESTIMATE_READERS = {
  aop: null,
  apliiq: null,
  artelo: null,
  artofwhere: null,
  artsadd: null,
  artsycouture: null,
  backstoryprints: null,
  bonfire: null,
  bookvault: null,
  burgerprints: null,
  candlebuilders: null,
  casestry: null,
  contrado: null,
  customcat: null,
  decoplate: null,
  digitalab: null,
  digitalondemand: null,
  dreamship: readWorkingDaysProductionEstimate,
  dubow: null,
  duplium: null,
  ecomerch: null,
  finerworks: readWorkingDaysProductionEstimate,
  fourthwall: null,
  fuel: null,
  gearlaunch: null,
  gearment: readWorkingDaysProductionEstimate,
  gelato: null,
  gooten: readWorkingDaysProductionEstimate,
  hoplix: null,
  inkedjoy: null,
  instafreshener: null,
  inkthreadable: readWorkingDaysProductionEstimate,
  interestprint: null,
  jetprint: null,
  jumbodtg: null,
  kincustom: null,
  lumaprints: readWorkingDaysProductionEstimate,
  makeplayingcards: null,
  marketprint: null,
  merchize: readWorkingDaysProductionEstimate,
  merchone: null,
  mia: null,
  muzefab: null,
  neatopod: null,
  ninjapod: null,
  ogo: null,
  oneprint: null,
  papello: null,
  peaprint: null,
  picthegift: null,
  pixels: null,
  podbase: null,
  podpartner: readWorkingDaysProductionEstimate,
  lulu: null,
  ownprint: readWorkingDaysProductionEstimate,
  printdoors: null,
  printdropper: null,
  printedmint: null,
  printedsimply: null,
  printeers: null,
  printegy: null,
  printful: null,
  printify: null,
  printkk: null,
  printmelon: readWorkingDaysProductionEstimate,
  printops: null,
  printoteca: readWorkingDaysProductionEstimate,
  printrove: null,
  printsage: null,
  printseekers: null,
  printshrimp: readWorkingDaysProductionEstimate,
  printway: null,
  printy6: null,
  prodigi: null,
  promio: null,
  scalablepress: null,
  sellfy: null,
  shineon: null,
  shirtee: null,
  shirtigo: null,
  simpleprint: null,
  snuggle: null,
  styriashirts: readWorkingDaysProductionEstimate,
  subliminator: readWorkingDaysProductionEstimate,
  tapstitch: null,
  taylor: null,
  teelaunch: null,
  teemill: null,
  theprintspace: readWorkingDaysProductionEstimate,
  tpop: null,
  treatpod: null,
  tshirtgang: null,
  twofifteen: null,
  universalpod: null,
  woyc: null,
  yoycol: readWorkingDaysProductionEstimate,
} as const satisfies Readonly<
  Record<IngestionSupplierId, ProductionEstimateReader | null>
>;

const readEstimateFor = createClosedStringLookup(PRODUCTION_ESTIMATE_READERS);

export function resolveProductionEstimate(input: {
  readonly supplierId: string;
  readonly productionDaysMin: number | null | undefined;
  readonly productionDaysMax: number | null | undefined;
}): ProductionEstimate | null {
  const read = readEstimateFor(input.supplierId);
  return read
    ? read({
        minDays: input.productionDaysMin,
        maxDays: input.productionDaysMax,
      })
    : null;
}
