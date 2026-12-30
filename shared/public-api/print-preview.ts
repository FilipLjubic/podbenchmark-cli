import { z } from "zod";
import { publicResult } from "./common";
import { deferredSchema, once } from "./deferred";

export const PRINT_PREVIEW_IMAGE_PATH = "/api/v1/print-preview.png";

export type PrintPreviewCompareParam = "single" | "vs-file" | "ab";
export type PrintPreviewViewParam = "wall" | "angle" | "glare" | "macro";

export interface PrintSimulatorUrlParams {
  product?: string;
  finish?: string;
  method?: string;
  tone?: string;
  frame?: string;
  mat?: string;
  glazing?: string;
  wrapDepth?: 19 | 38;
  edgeWrap?: string;
  mount?: string;
  light?: string;
  angle?: number;
  size?: string;
  compare?: PrintPreviewCompareParam;
  finishB?: string;
  methodB?: string;
  split?: number;
  view?: PrintPreviewViewParam;
  sample?: string;
}

function setParam(
  params: URLSearchParams,
  key: string,
  value: string | number | undefined
) {
  if (value === undefined || value === "") return;
  params.set(key, String(value));
}

export function buildPrintSimulatorUrl(
  origin: string,
  state: PrintSimulatorUrlParams
): string {
  const url = new URL("/tools/print-simulator", origin);
  const p = url.searchParams;
  setParam(p, "product", state.product);
  setParam(p, "finish", state.finish);
  setParam(p, "method", state.method);
  setParam(p, "tone", state.tone);
  setParam(p, "frame", state.frame);
  setParam(p, "mat", state.mat);
  setParam(p, "glazing", state.glazing);
  setParam(p, "wrapDepth", state.wrapDepth);
  setParam(p, "edgeWrap", state.edgeWrap);
  setParam(p, "mount", state.mount);
  setParam(p, "light", state.light);
  setParam(p, "angle", state.angle);
  setParam(p, "size", state.size);
  setParam(p, "compare", state.compare);
  setParam(p, "finishB", state.finishB);
  setParam(p, "methodB", state.methodB);
  setParam(p, "split", state.split);
  setParam(p, "view", state.view);
  setParam(p, "sample", state.sample);
  return url.toString();
}

export function buildPrintPreviewImageUrl(
  origin: string,
  state: PrintSimulatorUrlParams & { artworkUrl?: string }
): string {
  const url = new URL(PRINT_PREVIEW_IMAGE_PATH, origin);
  const p = url.searchParams;
  setParam(p, "product", state.product);
  setParam(p, "finish", state.finish);
  setParam(p, "method", state.method);
  setParam(p, "tone", state.tone);
  setParam(p, "frame", state.frame);
  setParam(p, "mat", state.mat);
  setParam(p, "glazing", state.glazing);
  setParam(p, "wrapDepth", state.wrapDepth);
  setParam(p, "edgeWrap", state.edgeWrap);
  setParam(p, "mount", state.mount);
  setParam(p, "light", state.light);
  setParam(p, "angle", state.angle);
  setParam(p, "size", state.size);
  setParam(p, "compare", state.compare);
  setParam(p, "finishB", state.finishB);
  setParam(p, "methodB", state.methodB);
  setParam(p, "split", state.split);
  setParam(p, "view", state.view);
  setParam(p, "sample", state.sample);
  setParam(p, "artworkUrl", state.artworkUrl);
  return url.toString();
}

const previewInputSchema = once(() =>
  z.strictObject({
    product: z.string().optional(),
    finish: z.string().optional(),
    method: z.string().optional(),
    paperTone: z.string().optional(),
    frame: z.string().optional(),
    mat: z.string().optional(),
    glazing: z.string().optional(),
    wrapDepthMm: z.number().int().optional(),
    edgeWrap: z.string().optional(),
    acrylicMount: z.string().optional(),
    light: z.string().optional(),
    lightAngle: z.number().int().min(-90).max(90).optional(),
    size: z.string().optional(),
    view: z.string().optional(),
    compare: z.string().optional(),
    compareFinish: z.string().optional(),
    compareMethod: z.string().optional(),
    split: z.number().min(0.05).max(0.95).optional(),
    sampleDesign: z.string().optional(),
    artworkUrl: z.string().optional(),
  })
);

const previewImageSchema = once(() =>
  z.strictObject({
    mimeType: z.literal("image/png"),
    data: z.string(),
    width: z.int().positive(),
    height: z.int().positive(),
  })
);

export const previewWallArtTool = {
  title: "Preview wall art print",
  description:
    "Render a wall art optical preview image (no image gen) for coatings, frames, canvas, acrylic, metal, wood, and A/B splits.",
  inputSchema: deferredSchema(previewInputSchema),
  outputSchema: deferredSchema(() =>
    publicResult({
      answer: z.string(),
      product: z.string(),
      productLabel: z.string(),
      finish: z.string(),
      finishLabel: z.string(),
      method: z.string(),
      methodLabel: z.string(),
      light: z.string(),
      lightAngle: z.number().int(),
      view: z.enum(["wall", "angle", "glare", "macro"]),
      compare: z.enum(["single", "vs-file", "ab"]),
      compareFinish: z.string().nullable(),
      compareFinishLabel: z.string().nullable(),
      compareMethod: z.string().nullable(),
      compareMethodLabel: z.string().nullable(),
      split: z.number(),
      size: z.string(),
      sampleDesign: z.string().nullable(),
      printWidthIn: z.number(),
      printHeightIn: z.number(),
      effectiveDpi: z.number().int(),
      artworkSource: z.string(),
      colorSpaceNote: z.string(),
      observations: z.array(z.string()),
      previewImageUrl: z.url(),
      interactiveUrl: z.url(),
      comparePricesUrl: z.url(),
      image: previewImageSchema().optional(),
    })
  ),
  cacheSeconds: 300,
};

export type PreviewWallArtInput = z.input<
  typeof previewWallArtTool.inputSchema
>;
export type PreviewWallArtOutput = z.output<
  typeof previewWallArtTool.outputSchema
>;
