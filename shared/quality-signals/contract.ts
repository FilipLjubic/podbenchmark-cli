import { z } from "zod";

export const QUALITY_SIGNALS_ASSET_VERSION = 1 as const;

export const QUALITY_EVIDENCE_LANES = [
  "tested_by_podb",
  "creator_sample_opt_in",
  "first_party_seller",
  "community_reported",
  "supplier_policy_metric",
] as const;

export const QUALITY_GRAINS = [
  "blank",
  "supplier_product",
  "printify_provider",
  "supplier_ops",
] as const;

export const QUALITY_DIMENSIONS = [
  "wash_durability",
  "white_underbase",
  "color_mockup_accuracy",
  "placement_qc",
  "blank_fit_feel",
  "embroidery_quality",
  "packaging_damage",
  "handoff_lag",
  "stockout_sync",
  "support_reprints",
  "routing_surprise",
  "provider_performance",
] as const;

export const QUALITY_RECENCY_BUCKETS = [
  "current",
  "aging",
  "historical",
] as const;

export const QUALITY_STANCES = [
  "positive",
  "negative",
  "mixed",
  "observation",
] as const;

export const QUALITY_SOURCE_AVAILABILITIES = [
  "available",
  "deleted",
  "removed",
  "withdrawn",
] as const;

export const QUALITY_PROVIDER_STATUSES = ["active", "retired"] as const;

export const QUALITY_DENYLIST_DOMAINS = ["trustpilot.com"] as const;

export const QUALITY_PUBLIC_SYNTHESIS_DOMAINS = [
  "reddit.com",
  "apps.shopify.com",
  "youtube.com",
  "youtu.be",
] as const;

export const QUALITY_SIGNAL_ID_PATTERN = /^[a-z0-9][a-z0-9:._-]{2,119}$/;

const nonEmpty = z.string().trim().min(1);
const isoDateOrDatetime = z
  .string()
  .refine(
    value =>
      /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(
        value
      ) && !Number.isNaN(Date.parse(value)),
    "Expected an ISO date (YYYY-MM-DD) or ISO datetime"
  );

export const qualityEvidenceLaneSchema = z.enum(QUALITY_EVIDENCE_LANES);
export const qualityGrainSchema = z.enum(QUALITY_GRAINS);
export const qualityDimensionSchema = z.enum(QUALITY_DIMENSIONS);
export const qualityRecencyBucketSchema = z.enum(QUALITY_RECENCY_BUCKETS);
export const qualityStanceSchema = z.enum(QUALITY_STANCES);
export const qualitySourceAvailabilitySchema = z.enum(
  QUALITY_SOURCE_AVAILABILITIES
);
export const qualityProviderStatusSchema = z.enum(QUALITY_PROVIDER_STATUSES);

export const qualitySourceItemSchema = z.strictObject({
  id: nonEmpty,
  sourceLane: qualityEvidenceLaneSchema,
  sourceUrl: z.string().url().optional(),
  authorHash: nonEmpty.optional(),
  permissionRecordRef: nonEmpty.optional(),
  commercialLicenseRef: nonEmpty.optional(),
  availability: qualitySourceAvailabilitySchema,
  publishedAt: isoDateOrDatetime,
  observedAt: isoDateOrDatetime,
  rawExpiresAt: isoDateOrDatetime,
  fingerprint: nonEmpty,
});

export const qualityObservationConditionsSchema = z.strictObject({
  washCount: z.number().int().nonnegative().optional(),
  washTemp: nonEmpty.optional(),
  dryMethod: nonEmpty.optional(),
  worn: z.boolean().optional(),
  lightOrDark: z.enum(["light", "dark", "mixed"]).optional(),
  claimWindowDays: z.number().int().positive().optional(),
  sizeToleranceCm: z.number().positive().optional(),
  routingMode: z.enum(["named_provider", "routed_program"]).optional(),
  printMethod: nonEmpty.optional(),
  garmentColorClass: nonEmpty.optional(),
  destination: nonEmpty.optional(),
  productKind: nonEmpty.optional(),
  failure: nonEmpty.optional(),
});

export const qualityVisualFlagsSchema = z.strictObject({
  underbaseGrain: z.boolean().optional(),
  cracking: z.boolean().optional(),
  peeling: z.boolean().optional(),
  colorShift: z.boolean().optional(),
  crookedPlacement: z.boolean().optional(),
  puckering: z.boolean().optional(),
  looseThreads: z.boolean().optional(),
  glazingGlare: z.boolean().optional(),
  cornerDamage: z.boolean().optional(),
  packagingDamage: z.boolean().optional(),
});

export const qualityProviderMetricSchema = z.strictObject({
  scale: z.literal("0-10"),
  sourceAttribution: nonEmpty,
  genericScore: z.number().finite().min(0).max(10),
  quality: z.number().finite().min(0).max(10).nullable().optional(),
  productionSpeed: z.number().finite().min(0).max(10).nullable().optional(),
  samplesAndShipping: z.number().finite().min(0).max(10).nullable().optional(),
  courtesy: z.number().finite().min(0).max(10).nullable().optional(),
  isRoutingProgram: z.boolean().optional(),
  routingNote: nonEmpty.optional(),
  reviewThreshold: z.number().finite().min(0).max(10).optional(),
});

export const qualityObservationTupleSchema = z.strictObject({
  sourceItemId: nonEmpty,
  grain: qualityGrainSchema,
  canonicalId: nonEmpty.optional(),
  supplierId: nonEmpty.optional(),
  providerId: nonEmpty.optional(),
  providerStatus: qualityProviderStatusSchema.optional(),
  printMethod: nonEmpty.optional(),
  garmentColorClass: nonEmpty.optional(),
  destination: nonEmpty.optional(),
  dimension: qualityDimensionSchema,
  stance: qualityStanceSchema,
  conditions: qualityObservationConditionsSchema.default({}),
  visualFlags: qualityVisualFlagsSchema.optional(),
  metricValue: qualityProviderMetricSchema.optional(),
  observedYear: z.number().int().min(2005).max(2100),
});

export const publishedQualitySignalSchema = z.strictObject({
  id: z.string().regex(QUALITY_SIGNAL_ID_PATTERN),
  grain: qualityGrainSchema,
  supplierId: nonEmpty.optional(),
  providerId: nonEmpty.optional(),
  providerName: nonEmpty.optional(),
  providerStatus: qualityProviderStatusSchema.optional(),
  canonicalId: nonEmpty.optional(),
  dimension: qualityDimensionSchema,
  evidenceLane: qualityEvidenceLaneSchema,
  stance: qualityStanceSchema,
  summary: nonEmpty,
  sampleSize: z.number().int().min(1),
  observedFrom: isoDateOrDatetime,
  observedTo: isoDateOrDatetime,
  recencyBucket: qualityRecencyBucketSchema,
  metric: qualityProviderMetricSchema.optional(),
  conflictNote: nonEmpty.optional(),
});

export const publishedQualityEntitySchema = z.strictObject({
  key: nonEmpty,
  grain: qualityGrainSchema,
  supplierId: nonEmpty.optional(),
  providerId: nonEmpty.optional(),
  canonicalId: nonEmpty.optional(),
  signals: z.array(publishedQualitySignalSchema),
  gaps: z.array(nonEmpty),
  checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const retiredProviderAliasSchema = z.strictObject({
  supplierId: nonEmpty,
  aliasSlug: nonEmpty,
  legacyName: nonEmpty,
  status: z.literal("retired"),
  replacementProviderId: nonEmpty.optional(),
  note: nonEmpty,
});

export const qualitySignalsAssetSchema = z.strictObject({
  version: z.literal(QUALITY_SIGNALS_ASSET_VERSION),
  generatedAt: isoDateOrDatetime,
  enabledLanes: z.array(qualityEvidenceLaneSchema),
  entities: z.array(publishedQualityEntitySchema),
  retiredProviderAliases: z.array(retiredProviderAliasSchema),
});

export type QualityEvidenceLane = z.infer<typeof qualityEvidenceLaneSchema>;
export type QualityGrain = z.infer<typeof qualityGrainSchema>;
export type QualityDimension = z.infer<typeof qualityDimensionSchema>;
export type QualityRecencyBucket = z.infer<typeof qualityRecencyBucketSchema>;
export type QualityStance = z.infer<typeof qualityStanceSchema>;
export type QualitySourceAvailability = z.infer<
  typeof qualitySourceAvailabilitySchema
>;
export type QualityProviderStatus = z.infer<typeof qualityProviderStatusSchema>;
export type QualitySourceItem = z.infer<typeof qualitySourceItemSchema>;
export type QualityObservationConditions = z.infer<
  typeof qualityObservationConditionsSchema
>;
export type QualityVisualFlags = z.infer<typeof qualityVisualFlagsSchema>;
export type QualityProviderMetric = z.infer<typeof qualityProviderMetricSchema>;
export type QualityObservationTuple = z.infer<
  typeof qualityObservationTupleSchema
>;
export type PublishedQualitySignal = z.infer<
  typeof publishedQualitySignalSchema
>;
export type PublishedQualityEntity = z.infer<
  typeof publishedQualityEntitySchema
>;
export type RetiredProviderAlias = z.infer<typeof retiredProviderAliasSchema>;
export type QualitySignalsAsset = z.infer<typeof qualitySignalsAssetSchema>;

const MS_PER_DAY = 86_400_000;
const CURRENT_MAX_DAYS = 365;
const AGING_MAX_DAYS = 730;

export function computeRecencyBucket(
  observedTo: string,
  referenceDate: Date = new Date()
): QualityRecencyBucket {
  const observedMs = Date.parse(observedTo);
  const ageDays = (referenceDate.getTime() - observedMs) / MS_PER_DAY;
  if (ageDays <= CURRENT_MAX_DAYS) return "current";
  if (ageDays <= AGING_MAX_DAYS) return "aging";
  return "historical";
}
