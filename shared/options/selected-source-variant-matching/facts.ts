import { compareUtf8Bytes, utf8ByteLength } from "../../kernel/canonical-order.ts";
import { readUnknownRecord, type UnknownRecord } from "../../schemas/record";
import { required } from "../../kernel/required.ts";
import { isBooleanValue, isNumberValue } from "../../kernel/primitives";
import { isTextValue, readNonBlankString } from "../../kernel/text";
import { createNormalizedVariantSizeValue } from "../../sizing/variant-size-normalization";
import type {
  SelectedSourceVariantFactState,
  SelectedSourceVariantProfileFact,
} from "./types";

export const MAX_SELECTED_SOURCE_PROFILE_ROWS_PER_PROFILE = 1_000;
export const MAX_SELECTED_SOURCE_PROFILE_BYTES_PER_PROFILE = 1_048_576;

type SelectedSourceProfileBudgetRow = {
  id: string;
  variantProfileId: string;
  field: string;
  valueJson: unknown;
  normalizedValue: string | null;
  numericValue: number | null;
  originScope: string | null;
  normalizationStatus: string | null;
  source: string | null;
  evidencePath: string | null;
  confidence: number | null;
};

const ROW_BUDGET_TEXT_ENCODER = new TextEncoder();

/** Exact consumer-side row projection used by runtime and QA byte budgets. */
export function selectedSourceProfileValueRowBudgetBytes(
  row: SelectedSourceProfileBudgetRow
): number {
  const serialized = JSON.stringify({
    id: row.id,
    variantProfileId: row.variantProfileId,
    field: row.field,
    valueJson: row.valueJson,
    normalizedValue: row.normalizedValue,
    numericValue: row.numericValue,
    originScope: row.originScope,
    normalizationStatus: row.normalizationStatus,
    source: row.source,
    evidencePath: row.evidencePath,
    confidence: row.confidence,
  });
  return ROW_BUDGET_TEXT_ENCODER.encode(serialized).byteLength;
}

const SELECTED_SOURCE_PROFILE_FACT_FIELD_ALIASES = [
  { policyField: "deviceFit", profileField: "size" },
  { policyField: "pageCount", profileField: "pages" },
] as const;

function isRawProfileFactScalar(
  value: unknown
): value is string | number | boolean {
  return isTextValue(value) || isNumberValue(value) || isBooleanValue(value);
}

function readRawProfileFactValue(value: unknown): string | null {
  return isRawProfileFactScalar(value) ? String(value) : null;
}

export function selectedSourceProfileValueRowToFact(row: {
  field: string;
  valueJson: unknown;
  normalizedValue: string | null;
  numericValue: number | null;
  originScope: string | null;
  normalizationStatus: string | null;
  source: string | null;
  evidencePath: string | null;
  confidence: number | null;
}): SelectedSourceVariantProfileFact {
  return markSelectedSourceProfileFactJsonTrusted({
    field: row.field,
    normalizedValue: row.normalizedValue,
    rawValue: readRawProfileFactValue(row.valueJson),
    state:
      row.normalizationStatus === "absent"
        ? "absent"
        : row.normalizedValue
          ? "ready"
          : "unnormalized",
    originScope: row.originScope,
    normalizationStatus: row.normalizationStatus,
    valueJson: row.valueJson,
    numericValue: row.numericValue,
    source: row.source,
    evidencePath: row.evidencePath,
    confidence: row.confidence,
  });
}

function selectedSourceVariantFactSignatureProjection(
  fact: SelectedSourceVariantProfileFact
) {
  return {
    field: fact.field,
    normalizedValue: readNonBlankString(fact.normalizedValue),
    rawValue: readNonBlankString(fact.rawValue),
    state: fact.state ?? inferFactState(fact),
    originScope: readNonBlankString(fact.originScope),
    normalizationStatus: readNonBlankString(fact.normalizationStatus),
    sourceAxisKey: readNonBlankString(fact.sourceAxisKey),
    valueJson: fact.valueJson ?? null,
    numericValue: fact.numericValue ?? null,
    source: readNonBlankString(fact.source),
    evidencePath: readNonBlankString(fact.evidencePath),
    confidence: fact.confidence ?? null,
  };
}

/** Apply the full signature's aggregate guards without retaining its JSON text. */
export function assertSelectedSourceVariantFactsSignatureValid(
  facts: readonly SelectedSourceVariantProfileFact[],
  cache?: SelectedSourceFactSignatureCache
): void {
  if (cache && tryValidateCachedFactsFast(facts, cache)) {
    return;
  }
  readSelectedSourceVariantFactMetrics(facts, cache);
}

function tryValidateCachedFactsFast(
  facts: readonly SelectedSourceVariantProfileFact[],
  cache: SelectedSourceFactSignatureCache
): boolean {
  const length = facts.length;
  if (length > CANONICAL_JSON_MAX_CONTAINER_ENTRIES) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded array limit."
    );
  }
  let nodes = 1;
  let keys = 0;
  let bytes = length === 0 ? 2 : length + 1;
  let firstContainer: object | null = null;
  let secondContainer: object | null = null;
  let extraContainers: Set<object> | null = null;
  for (let index = 0; index < length; index += 1) {
    if (!(index in facts)) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded array limit."
      );
    }
    const fact = facts[index];
    if (!fact) return false;
    const entry = readRetainedFactMetrics(fact, cache);
    if (!entry) return false;
    for (const container of entry.containers) {
      if (container === firstContainer || container === secondContainer) {
        throw new Error(
          "Selected-source canonical JSON contains a cycle or shared object."
        );
      }
      if (firstContainer === null) {
        firstContainer = container;
      } else if (secondContainer === null) {
        secondContainer = container;
      } else {
        if (extraContainers === null) {
          extraContainers = new Set([firstContainer, secondContainer]);
        }
        if (extraContainers.has(container)) {
          throw new Error(
            "Selected-source canonical JSON contains a cycle or shared object."
          );
        }
        extraContainers.add(container);
      }
    }
    keys += entry.keys;
    if (keys > CANONICAL_JSON_MAX_KEYS) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded key limit."
      );
    }
    nodes += entry.nodes;
    if (nodes > CANONICAL_JSON_MAX_NODES) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded node limit."
      );
    }
    bytes += entry.bytes;
    if (bytes > CANONICAL_JSON_MAX_BYTES) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded byte limit."
      );
    }
  }
  return true;
}

export function buildSelectedSourceVariantFactsSignature(
  facts: readonly SelectedSourceVariantProfileFact[],
  cache?: SelectedSourceFactSignatureCache
): string {
  const metrics = readSelectedSourceVariantFactMetrics(facts, cache);
  metrics.sort((left, right) => compareUtf8Bytes(left.signature, right.signature));
  return `[${metrics.map(entry => entry.signature).join(",")}]`;
}

/**
 * One fact's canonical signature plus the traversal boundaries it contributes
 * to its profile. Rendering a fact is the expensive part of a profile
 * signature, and profile-scope planning revisits the same fact objects across
 * sources, targets and passes, so each object renders once.
 */
type SelectedSourceFactSignatureMetrics = {
  signature: string;
  nodes: number;
  keys: number;
  bytes: number;
  /** Containers visited inside this fact's value JSON, in traversal order. */
  containers: readonly object[];
  /** The fact instance whose value JSON `containers` describes. */
  ownerFact: SelectedSourceVariantProfileFact;
};

const jsonTrustedFacts = new WeakSet<SelectedSourceVariantProfileFact>();

function markSelectedSourceProfileFactJsonTrusted<T extends SelectedSourceVariantProfileFact>(
  fact: T
): T {
  jsonTrustedFacts.add(fact);
  return fact;
}

export function isTrustedSelectedSourceFact(
  fact: SelectedSourceVariantProfileFact
): boolean {
  return jsonTrustedFacts.has(fact);
}

/**
 * Per-evaluator memo for immutable fact snapshots. Callers without such a
 * contract pass no cache, so a mutated fact is always re-rendered.
 */
type SelectedSourceFactSignatureCache = {
  byFact: WeakMap<
    SelectedSourceVariantProfileFact,
    SelectedSourceFactSignatureMetrics
  >;
  /** The latest trusted fact rendered for each shared value object. */
  byValueJson: WeakMap<object, SelectedSourceFactSignatureMetrics>;
  /** Equal trusted evidence rendered once, however many profiles carry it. */
  byContent: Map<string, SelectedSourceFactSignatureMetrics>;
};

export function createSelectedSourceFactSignatureCache(): SelectedSourceFactSignatureCache {
  return {
    byFact: new WeakMap(),
    byValueJson: new WeakMap(),
    byContent: new Map(),
  };
}

/** Canonical signature for one fact, rendered once per cache and fact object. */
export function selectedSourceVariantFactSignature(
  fact: SelectedSourceVariantProfileFact,
  cache?: SelectedSourceFactSignatureCache
): string {
  return selectedSourceVariantFactMetrics(fact, cache).signature;
}

/** Whether two facts sharing one value object state the same evidence. */
export function restatesSelectedSourceFact(
  left: SelectedSourceVariantProfileFact,
  right: SelectedSourceVariantProfileFact
): boolean {
  return (
    left.normalizedValue === right.normalizedValue &&
    left.evidencePath === right.evidencePath &&
    left.field === right.field &&
    left.rawValue === right.rawValue &&
    left.state === right.state &&
    left.originScope === right.originScope &&
    left.normalizationStatus === right.normalizationStatus &&
    left.sourceAxisKey === right.sourceAxisKey &&
    left.numericValue === right.numericValue &&
    left.source === right.source &&
    left.confidence === right.confidence
  );
}

function readRetainedFactMetrics(
  fact: SelectedSourceVariantProfileFact,
  cache: SelectedSourceFactSignatureCache | undefined
): SelectedSourceFactSignatureMetrics | undefined {
  if (!cache) return undefined;
  const cached = cache.byFact.get(fact);
  if (cached) return cached;
  const { valueJson } = fact;
  if (!isCanonicalJsonContainer(valueJson) || !jsonTrustedFacts.has(fact)) {
    return undefined;
  }
  const restated = cache.byValueJson.get(valueJson);
  if (!restated || !restatesSelectedSourceFact(restated.ownerFact, fact)) {
    return undefined;
  }
  cache.byFact.set(fact, restated);
  return restated;
}

function retainFactMetrics(
  fact: SelectedSourceVariantProfileFact,
  metrics: SelectedSourceFactSignatureMetrics,
  cache: SelectedSourceFactSignatureCache | undefined
): void {
  if (!cache) return;
  cache.byFact.set(fact, metrics);
  if (isCanonicalJsonContainer(fact.valueJson) && jsonTrustedFacts.has(fact)) {
    cache.byValueJson.set(fact.valueJson, metrics);
  }
}

function selectedSourceVariantFactMetrics(
  fact: SelectedSourceVariantProfileFact,
  cache: SelectedSourceFactSignatureCache | undefined
): SelectedSourceFactSignatureMetrics {
  const cached = readRetainedFactMetrics(fact, cache);
  if (cached) return cached;
  const metrics = selectedSourceVariantFactMetricsForProjection(
    fact,
    selectedSourceVariantFactSignatureProjection(fact),
    cache
  );
  retainFactMetrics(fact, metrics, cache);
  return metrics;
}

const EMPTY_CONTAINERS: readonly object[] = [];
const TRUSTED_CONTAINER_SIGNATURE_CACHE_LIMIT = 16_384;
const trustedContainerFactSignatureCache = new Map<
  string,
  { signature: string; nodes: number; keys: number; bytes: number }
>();

function collectProjectionContainers(
  projection: SignatureFactProjection
): readonly object[] {
  const root = projection.valueJson;
  if (!isCanonicalJsonContainer(root)) return EMPTY_CONTAINERS;
  const out: object[] = [];
  const stack: object[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    out.push(current);
    if (Array.isArray(current)) {
      for (let index = current.length - 1; index >= 0; index -= 1) {
        const entry = current[index];
        if (isCanonicalJsonContainer(entry)) stack.push(entry);
      }
      continue;
    }
    const entries = Object.values(current);
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (isCanonicalJsonContainer(entry)) stack.push(entry);
    }
  }
  return out;
}

function renderPrimitiveSelectedSourceVariantFact(
  projection: SignatureFactProjection,
  ownerFact: SelectedSourceVariantProfileFact
): SelectedSourceFactSignatureMetrics {
  const signature =
    `{"confidence":${readCanonicalScalarToken(projection.confidence)}` +
    `,"evidencePath":${readCanonicalScalarToken(projection.evidencePath)}` +
    `,"field":${readCanonicalScalarToken(projection.field)}` +
    `,"normalizationStatus":${readCanonicalScalarToken(projection.normalizationStatus)}` +
    `,"normalizedValue":${readCanonicalScalarToken(projection.normalizedValue)}` +
    `,"numericValue":${readCanonicalScalarToken(projection.numericValue)}` +
    `,"originScope":${readCanonicalScalarToken(projection.originScope)}` +
    `,"rawValue":${readCanonicalScalarToken(projection.rawValue)}` +
    `,"source":${readCanonicalScalarToken(projection.source)}` +
    `,"sourceAxisKey":${readCanonicalScalarToken(projection.sourceAxisKey)}` +
    `,"state":${readCanonicalScalarToken(projection.state)}` +
    `,"valueJson":${readCanonicalScalarToken(projection.valueJson)}}`;
  const bytes = utf8ByteLength(signature);
  if (bytes > CANONICAL_JSON_MAX_BYTES) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded byte limit."
    );
  }
  return {
    signature,
    nodes: 13,
    keys: 12,
    bytes,
    containers: EMPTY_CONTAINERS,
    ownerFact,
  };
}

function selectedSourceVariantFactMetricsForProjection(
  fact: SelectedSourceVariantProfileFact,
  projection: SignatureFactProjection,
  cache: SelectedSourceFactSignatureCache | undefined
): SelectedSourceFactSignatureMetrics {
  if (!isCanonicalJsonContainer(projection.valueJson)) {
    return renderPrimitiveSelectedSourceVariantFact(projection, fact);
  }
  if (cache && jsonTrustedFacts.has(fact)) {
    const key = JSON.stringify(projection);
    if (key !== undefined) {
      const cached = cache.byContent.get(key);
      if (cached) {
        if (cached.ownerFact === fact) return cached;
        return {
          ...cached,
          ownerFact: fact,
          containers: collectProjectionContainers(projection),
        };
      }
      const sharedCached = trustedContainerFactSignatureCache.get(key);
      if (sharedCached) {
        const metrics: SelectedSourceFactSignatureMetrics = {
          ...sharedCached,
          containers: collectProjectionContainers(projection),
          ownerFact: fact,
        };
        cache.byContent.set(key, metrics);
        return metrics;
      }
      const metrics = renderSelectedSourceVariantFact(projection, fact);
      cache.byContent.set(key, metrics);
      if (trustedContainerFactSignatureCache.size >= TRUSTED_CONTAINER_SIGNATURE_CACHE_LIMIT) {
        trustedContainerFactSignatureCache.clear();
      }
      trustedContainerFactSignatureCache.set(key, {
        signature: metrics.signature,
        nodes: metrics.nodes,
        keys: metrics.keys,
        bytes: metrics.bytes,
      });
      return metrics;
    }
  }
  return renderSelectedSourceVariantFact(projection, fact);
}

function isDenseArray(value: readonly unknown[]): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (!(i in value)) return false;
  }
  return true;
}

function readSelectedSourceVariantFactMetrics(
  facts: readonly SelectedSourceVariantProfileFact[],
  cache: SelectedSourceFactSignatureCache | undefined
): SelectedSourceFactSignatureMetrics[] {
  if (
    facts.length > CANONICAL_JSON_MAX_CONTAINER_ENTRIES ||
    !isDenseArray(facts)
  ) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded array limit."
    );
  }
  const projections = facts.map(fact =>
    readRetainedFactMetrics(fact, cache)
      ? null
      : selectedSourceVariantFactSignatureProjection(fact)
  );
  const metrics: SelectedSourceFactSignatureMetrics[] = [];
  const containers = new Set<object>();
  let nodes = 1;
  let keys = 0;
  let bytes = facts.length === 0 ? 2 : facts.length + 1;
  for (const [index, fact] of facts.entries()) {
    const entry = selectedSourceVariantFactMetricsFromProjection(
      fact,
      projections[index] ?? null,
      cache
    );
    for (const container of entry.containers) {
      if (containers.has(container)) {
        throw new Error(
          "Selected-source canonical JSON contains a cycle or shared object."
        );
      }
      containers.add(container);
    }
    keys += entry.keys;
    if (keys > CANONICAL_JSON_MAX_KEYS) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded key limit."
      );
    }
    nodes += entry.nodes;
    if (nodes > CANONICAL_JSON_MAX_NODES) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded node limit."
      );
    }
    bytes += entry.bytes;
    if (bytes > CANONICAL_JSON_MAX_BYTES) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded byte limit."
      );
    }
    metrics.push(entry);
  }
  return metrics;
}

function selectedSourceVariantFactMetricsFromProjection(
  fact: SelectedSourceVariantProfileFact,
  projection: SignatureFactProjection | null,
  cache: SelectedSourceFactSignatureCache | undefined
): SelectedSourceFactSignatureMetrics {
  const cached = cache?.byFact.get(fact);
  if (cached) return cached;
  const metrics = selectedSourceVariantFactMetricsForProjection(
    fact,
    required(projection, "a signature projection for an uncached fact"),
    cache
  );
  retainFactMetrics(fact, metrics, cache);
  return metrics;
}

type CanonicalFactRenderState = {
  nodes: number;
  keys: number;
  chars: number;
};

function pushCanonicalFactChunk(
  state: CanonicalFactRenderState,
  chunks: string[],
  chunk: string
): void {
  state.chars += chunk.length;
  if (state.chars > CANONICAL_JSON_MAX_BYTES) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded byte limit."
    );
  }
  chunks.push(chunk);
}

function renderSelectedSourceVariantFact(
  projection: SignatureFactProjection,
  ownerFact: SelectedSourceVariantProfileFact
): SelectedSourceFactSignatureMetrics {
  const prefix =
    `{"confidence":${readCanonicalScalarToken(projection.confidence)}` +
    `,"evidencePath":${readCanonicalScalarToken(projection.evidencePath)}` +
    `,"field":${readCanonicalScalarToken(projection.field)}` +
    `,"normalizationStatus":${readCanonicalScalarToken(projection.normalizationStatus)}` +
    `,"normalizedValue":${readCanonicalScalarToken(projection.normalizedValue)}` +
    `,"numericValue":${readCanonicalScalarToken(projection.numericValue)}` +
    `,"originScope":${readCanonicalScalarToken(projection.originScope)}` +
    `,"rawValue":${readCanonicalScalarToken(projection.rawValue)}` +
    `,"source":${readCanonicalScalarToken(projection.source)}` +
    `,"sourceAxisKey":${readCanonicalScalarToken(projection.sourceAxisKey)}` +
    `,"state":${readCanonicalScalarToken(projection.state)}` +
    `,"valueJson":`;
  const chunks: string[] = [prefix];
  const containers: object[] = [];
  const seen = new Set<object>();
  const state: CanonicalFactRenderState = {
    nodes: 12,
    keys: SIGNATURE_FACT_LAYOUT.length,
    chars: prefix.length,
  };
  if (state.chars > CANONICAL_JSON_MAX_BYTES) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded byte limit."
    );
  }
  readCanonicalJsonValueChunks(
    projection.valueJson,
    2,
    state,
    chunks,
    seen,
    containers
  );
  pushCanonicalFactChunk(state, chunks, "}");
  const signature = chunks.join("");
  return {
    signature,
    nodes: state.nodes,
    keys: state.keys,
    bytes: ROW_BUDGET_TEXT_ENCODER.encode(signature).byteLength,
    containers,
    ownerFact,
  };
}

function readPlainObjectOwnValues(
  value: UnknownRecord,
  state: CanonicalFactRenderState
): { readonly entries: string[]; readonly values: unknown[] } {
  const entries = Object.getOwnPropertyNames(value);
  if (entries.length > 1) entries.sort(compareUtf8Bytes);
  state.keys += entries.length;
  if (
    entries.length > CANONICAL_JSON_MAX_CONTAINER_ENTRIES ||
    state.keys > CANONICAL_JSON_MAX_KEYS
  ) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded key limit."
    );
  }
  const values = new Array<unknown>(entries.length);
  for (let i = 0; i < entries.length; i += 1) {
    const key = required(entries[i], "an entry below the entry count");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) {
      throw new Error(
        "Selected-source canonical JSON cannot evaluate accessors."
      );
    }
    values[i] = descriptor.value;
  }
  return { entries, values };
}

function readCanonicalJsonValueChunks(
  value: unknown,
  depth: number,
  state: CanonicalFactRenderState,
  chunks: string[],
  seen: Set<object>,
  containers: object[]
): void {
  state.nodes += 1;
  if (state.nodes > CANONICAL_JSON_MAX_NODES) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded node limit."
    );
  }
  if (depth > CANONICAL_JSON_MAX_DEPTH) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded depth limit."
    );
  }
  if (!isCanonicalJsonContainer(value)) {
    pushCanonicalFactChunk(state, chunks, readCanonicalScalarToken(value));
    return;
  }
  if (seen.has(value)) {
    throw new Error(
      "Selected-source canonical JSON contains a cycle or shared object."
    );
  }
  seen.add(value);
  containers.push(value);
  if (Array.isArray(value)) {
    if (
      value.length > CANONICAL_JSON_MAX_CONTAINER_ENTRIES ||
      !isDenseArray(value)
    ) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded array limit."
      );
    }
    pushCanonicalFactChunk(state, chunks, "[");
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) chunks.push(",");
      readCanonicalJsonValueChunks(
        value[index],
        depth + 1,
        state,
        chunks,
        seen,
        containers
      );
    }
    pushCanonicalFactChunk(state, chunks, "]");
    return;
  }
  const record = readUnknownRecord(value);
  if (!record) {
    throw new Error(
      "Selected-source canonical JSON contains a non-plain object."
    );
  }
  const { entries, values } = readPlainObjectOwnValues(record, state);
  pushCanonicalFactChunk(state, chunks, "{");
  for (let index = 0; index < entries.length; index += 1) {
    const key = required(entries[index], "an entry below the entry count");
    if (index > 0) chunks.push(",");
    pushCanonicalFactChunk(state, chunks, JSON.stringify(key));
    chunks.push(":");
    readCanonicalJsonValueChunks(
      values[index],
      depth + 1,
      state,
      chunks,
      seen,
      containers
    );
  }
  pushCanonicalFactChunk(state, chunks, "}");
}

export function buildSelectedSourceVariantSemanticFactsSignature(
  facts: readonly SelectedSourceVariantProfileFact[]
): string {
  const signatureFacts = facts.map(fact => ({
    field: fact.field,
    normalizedValue: readNonBlankString(fact.normalizedValue),
    rawValue: readNonBlankString(fact.rawValue),
    state: fact.state ?? inferFactState(fact),
    originScope: readNonBlankString(fact.originScope),
    normalizationStatus: readNonBlankString(fact.normalizationStatus),
    sourceAxisKey: readNonBlankString(fact.sourceAxisKey),
    valueJson: fact.valueJson ?? null,
    numericValue: fact.numericValue ?? null,
  }));
  const keyedFacts = signatureFacts.map(fact => ({
    fact,
    key: normalizeCanonicalJsonText(fact),
  }));
  keyedFacts.sort((left, right) => compareUtf8Bytes(left.key, right.key));
  return normalizeCanonicalJsonText(keyedFacts.map(entry => entry.fact));
}

export function expandSelectedSourceVariantProfileFactQueryFields(
  fields: readonly string[]
): string[] {
  const expanded = new Set(fields);
  for (const alias of SELECTED_SOURCE_PROFILE_FACT_FIELD_ALIASES) {
    if (expanded.has(alias.policyField)) {
      expanded.add(alias.profileField);
    }
  }
  return [...expanded].sort(compareUtf8Bytes);
}

export function selectedSourcePolicyFieldForProfileField(input: {
  profileField: string;
  policyFields: readonly string[];
}): string | null {
  if (input.policyFields.includes(input.profileField)) {
    return input.profileField;
  }
  return (
    SELECTED_SOURCE_PROFILE_FACT_FIELD_ALIASES.find(
      alias =>
        alias.profileField === input.profileField &&
        input.policyFields.includes(alias.policyField)
    )?.policyField ?? null
  );
}

export function selectedSourceProfileFactsForPolicyFields(input: {
  fact: SelectedSourceVariantProfileFact;
  fields: readonly string[];
}): SelectedSourceVariantProfileFact[] {
  const policyField = selectedSourcePolicyFieldForProfileField({
    profileField: input.fact.field,
    policyFields: input.fields,
  });
  if (policyField === "quantity" && input.fact.field === "quantity") {
    return [normalizeOrderedQuantityFact(input.fact)];
  }

  if (policyField === input.fact.field) {
    return [input.fact];
  }

  if (
    policyField === "deviceFit" &&
    input.fact.field === "size"
  ) {
    const normalizedDeviceFit = readNonBlankString(input.fact.normalizedValue)?.startsWith("device-fit:")
      ? readNonBlankString(input.fact.normalizedValue)
      : normalizeRawDeviceFitSizeFact(input.fact);
    if (!normalizedDeviceFit) return [];
    return [
      markSelectedSourceProfileFactJsonTrusted({
        ...input.fact,
        field: "deviceFit",
        state: "ready",
        normalizedValue: normalizedDeviceFit,
        normalizationStatus: input.fact.normalizationStatus === "unknown"
          ? "legacy-derived"
          : input.fact.normalizationStatus,
      }),
    ];
  }

  if (policyField === "pageCount" && input.fact.field === "pages") {
    const count = normalizedPageCountFactValue(input.fact);
    if (count === null) {
      return [
        markSelectedSourceProfileFactJsonTrusted({
          ...input.fact,
          field: "pageCount",
          state: "unnormalized",
          normalizedValue: null,
          numericValue: null,
          normalizationStatus: "unknown",
          valueJson: {
            raw:
              input.fact.valueJson ??
              input.fact.rawValue ??
              input.fact.normalizedValue,
            count: null,
            unitKind: "pages",
          },
        }),
      ];
    }
    const structuredValue = structuredPageCountFactValue(input.fact, count);
    return [
      markSelectedSourceProfileFactJsonTrusted({
        ...input.fact,
        field: "pageCount",
        state: "ready",
        normalizedValue: `page-count:${count}`,
        numericValue: count,
        valueJson: structuredValue,
      }),
    ];
  }

  return [];
}

export function factState(
  fact: SelectedSourceVariantProfileFact | null
): SelectedSourceVariantFactState | "missing" {
  if (!fact) return "missing";
  return fact.state ?? inferFactState(fact);
}

export function inferFactState(
  fact: SelectedSourceVariantProfileFact
): SelectedSourceVariantFactState {
  if (readNonBlankString(fact.normalizationStatus) === "absent") {
    return "absent";
  }
  if (readNonBlankString(fact.normalizedValue)) return "ready";
  return "unnormalized";
}

export function normalizedFactValue(
  fact: SelectedSourceVariantProfileFact | null
): string | null {
  return readNonBlankString(fact?.normalizedValue);
}

export function normalizedNumericFactValue(
  value: number | string | null | undefined
): string | null {
  if (value === null || value === undefined) return null;
  const normalized = String(value).trim();
  if (!normalized) return null;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? String(numeric) : null;
}

function parsePositiveIntegerPageCount(value: unknown): number | null {
  if (isNumberValue(value)) {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (!isTextValue(value)) return null;
  const match = value
    .trim()
    .match(/^(\d+)(?:\s+pages?(?:\s*\(\s*\d+\s+sheets?\s*\))?)?$/i);
  if (!match) return null;
  const count = Number(match[1]);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

function normalizedPageCountToken(value: string | null | undefined): number | null {
  const normalized = readNonBlankString(value);
  if (!normalized) return null;
  return parsePositiveIntegerPageCount(
    normalized.match(/^page-count:(\d+)$/i)?.[1] ?? null
  );
}

function normalizedPageCountFactValue(
  fact: SelectedSourceVariantProfileFact
): number | null {
  const candidates = [
    parsePositiveIntegerPageCount(fact.numericValue),
    parsePositiveIntegerPageCount(readPageCountJsonValue(fact.valueJson)),
    normalizedPageCountToken(fact.normalizedValue),
    parsePositiveIntegerPageCount(fact.rawValue),
  ].filter((value): value is number => value !== null);
  const distinct = [...new Set(candidates)];
  return distinct.length === 1 ? (distinct[0] ?? null) : null;
}

function structuredPageCountFactValue(
  fact: SelectedSourceVariantProfileFact,
  count: number
) {
  const record = readUnknownRecord(fact.valueJson);
  return {
    ...(record ?? {}),
    raw:
      record && "raw" in record
        ? record.raw
        : fact.valueJson ?? fact.rawValue ?? fact.normalizedValue ?? count,
    count,
    unitKind: "pages",
  };
}

function readPageCountJsonScalar(value: unknown): number | string | null {
  return isNumberValue(value) || isTextValue(value) ? value : null;
}

function readPageCountJsonValue(value: unknown): number | string | null {
  const scalar = readPageCountJsonScalar(value);
  if (scalar !== null) return scalar;

  const record = readUnknownRecord(value);
  if (!record) return null;

  for (const candidate of [record.count, record.pages, record.pageCount]) {
    if (candidate === undefined) continue;
    return readPageCountJsonScalar(candidate);
  }
  return null;
}

const normalizedOrderedQuantityFacts = new WeakMap<
  SelectedSourceVariantProfileFact,
  SelectedSourceVariantProfileFact
>();

function normalizeOrderedQuantityFact(
  fact: SelectedSourceVariantProfileFact
): SelectedSourceVariantProfileFact {
  let normalized = normalizedOrderedQuantityFacts.get(fact);
  if (!normalized) {
    normalized = buildNormalizedOrderedQuantityFact(fact);
    normalizedOrderedQuantityFacts.set(fact, normalized);
  }
  return normalized;
}

function buildNormalizedOrderedQuantityFact(
  fact: SelectedSourceVariantProfileFact
): SelectedSourceVariantProfileFact {
  const count = normalizedNumericFactValue(
    fact.numericValue ?? readPageCountJsonValue(fact.valueJson)
  );
  if (!count) return fact;
  const unitKind = normalizedOrderedQuantityUnitKind(fact) ?? "print-run";
  return markSelectedSourceProfileFactJsonTrusted({
    ...fact,
    state: "ready",
    normalizedValue: `quantity:${unitKind}:${count}`,
    numericValue: fact.numericValue ?? Number(count),
    valueJson: {
      raw: fact.valueJson ?? fact.rawValue ?? fact.normalizedValue,
      count: Number(count),
      unitKind,
    },
  });
}

function readOrderedQuantityKind(value: unknown): string | null {
  const record = readUnknownRecord(value);
  if (!record) return null;

  for (const candidate of [
    record.unitKind,
    record.countUnit,
    record.quantityKind,
  ]) {
    if (candidate === undefined) continue;
    if (!isTextValue(candidate)) return null;
    return candidate.trim() || null;
  }
  return null;
}

function normalizedOrderedQuantityUnitKind(
  fact: SelectedSourceVariantProfileFact
): string | null {
  const rawKind = readOrderedQuantityKind(fact.valueJson);
  if (rawKind) {
    return rawKind.toLowerCase();
  }
  const normalized = readNonBlankString(fact.normalizedValue);
  const match = normalized?.match(/^quantity:([^:]+):/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function normalizeRawDeviceFitSizeFact(
  fact: SelectedSourceVariantProfileFact
): string | null {
  const rawValue =
    typeof fact.valueJson === "string"
      ? fact.valueJson
      : readNonBlankString(fact.rawValue);
  return rawValue
    ? createNormalizedVariantSizeValue("phone-cases", rawValue)
    : null;
}

type SignatureFactProjection = ReturnType<typeof selectedSourceVariantFactSignatureProjection>;

const SIGNATURE_FACT_KEYS = [
  "confidence",
  "evidencePath",
  "field",
  "normalizationStatus",
  "normalizedValue",
  "numericValue",
  "originScope",
  "rawValue",
  "source",
  "sourceAxisKey",
  "state",
  "valueJson",
] satisfies readonly (keyof SignatureFactProjection)[];
const SIGNATURE_FACT_LAYOUT = [...SIGNATURE_FACT_KEYS]
  .sort(compareUtf8Bytes)
  .map(key => ({ key, token: JSON.stringify(key) }));

type CanonicalJsonWork =
  | { kind: "value"; value: unknown; depth: number }
  | { kind: "fact"; value: SignatureFactProjection; depth: number }
  | { kind: "profile"; value: readonly SignatureFactProjection[]; depth: number }
  | { kind: "token"; value: string };

const CANONICAL_JSON_MAX_DEPTH = 64;
const CANONICAL_JSON_MAX_NODES = 100_000;
const CANONICAL_JSON_MAX_KEYS = 100_000;
const CANONICAL_JSON_MAX_CONTAINER_ENTRIES = 10_000;
const CANONICAL_JSON_MAX_BYTES = 16 * 1024 * 1024;

function isCanonicalJsonContainer(value: unknown): value is object {
  return value !== null && typeof value === "object";
}

function readCanonicalScalarToken(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new Error("Selected-source canonical JSON contains a non-JSON value.");
  }
  return serialized;
}

function enqueueCanonicalJsonArrayWork(
  work: CanonicalJsonWork[],
  candidate: readonly unknown[],
  depth: number,
  projections?: readonly SignatureFactProjection[],
): void {
  if (
    candidate.length > CANONICAL_JSON_MAX_CONTAINER_ENTRIES ||
    Object.keys(candidate).length !== candidate.length
  ) {
    throw new Error(
      "Selected-source canonical JSON exceeds the bounded array limit."
    );
  }
  work.push({ kind: "token", value: "]" });
  for (let index = candidate.length - 1; index >= 0; index -= 1) {
    const projection = projections?.[index];
    work.push(projection
      ? { kind: "fact", value: projection, depth: depth + 1 }
      : { kind: "value", value: candidate[index], depth: depth + 1 });
    if (index > 0) work.push({ kind: "token", value: "," });
  }
  work.push({ kind: "token", value: "[" });
}

/**
 * Decode any JSON-compatible value into canonical JSON text: keys sorted by
 * UTF-8 byte order under bounded traversal, throwing on cycles, accessors, or
 * non-JSON values. This is the shape-agnostic serialization boundary, so
 * callers may pass unparsed supplier JSON.
 */
export function normalizeCanonicalJsonText(value: unknown): string {
  return renderCanonicalJsonWork({ kind: "value", value, depth: 0 });
}

function renderCanonicalJsonWork(initial: CanonicalJsonWork): string {
  const chunks: string[] = [];
  readCanonicalJsonWork(initial, token => chunks.push(token));
  return chunks.join("");
}

function readCanonicalJsonWork(
  initial: CanonicalJsonWork,
  emit?: (token: string) => void
): void {
  const work: CanonicalJsonWork[] = [initial];
  const seen = new WeakSet<object>();
  let nodes = 0;
  let keys = 0;
  let bytes = 0;
  const append = (token: string): void => {
    bytes += utf8ByteLength(token);
    if (bytes > CANONICAL_JSON_MAX_BYTES) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded byte limit."
      );
    }
    emit?.(token);
  };

  for (let item = work.pop(); item !== undefined; item = work.pop()) {
    if (item.kind === "token") {
      append(item.value);
      continue;
    }
    nodes += 1;
    if (nodes > CANONICAL_JSON_MAX_NODES) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded node limit."
      );
    }
    if (item.depth > CANONICAL_JSON_MAX_DEPTH) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded depth limit."
      );
    }
    if (item.kind === "profile") {
      enqueueCanonicalJsonArrayWork(work, item.value, item.depth, item.value);
      continue;
    }
    if (item.kind === "fact") {
      keys += SIGNATURE_FACT_LAYOUT.length;
      if (keys > CANONICAL_JSON_MAX_KEYS) {
        throw new Error("Selected-source canonical JSON exceeds the bounded key limit.");
      }
      work.push({ kind: "token", value: "}" });
      const projection: Readonly<Record<string, unknown>> = item.value;
      for (let index = SIGNATURE_FACT_LAYOUT.length - 1; index >= 0; index--) {
        const { key, token } = required(SIGNATURE_FACT_LAYOUT[index], "a signature fact layout entry");
        work.push({ kind: "value", value: projection[key], depth: item.depth + 1 });
        work.push({ kind: "token", value: ":" });
        work.push({ kind: "token", value: token });
        if (index > 0) work.push({ kind: "token", value: "," });
      }
      work.push({ kind: "token", value: "{" });
      continue;
    }
    const candidate = item.value;
    if (!isCanonicalJsonContainer(candidate)) {
      append(readCanonicalScalarToken(candidate));
      continue;
    }
    if (seen.has(candidate)) {
      throw new Error(
        "Selected-source canonical JSON contains a cycle or shared object."
      );
    }
    seen.add(candidate);
    if (Array.isArray(candidate)) {
      enqueueCanonicalJsonArrayWork(work, candidate, item.depth);
      continue;
    }
    const prototype = Object.getPrototypeOf(candidate);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(
        "Selected-source canonical JSON contains a non-plain object."
      );
    }
    const descriptors = Object.getOwnPropertyDescriptors(candidate);
    const entries = Object.keys(descriptors).sort(compareUtf8Bytes);
    keys += entries.length;
    if (
      entries.length > CANONICAL_JSON_MAX_CONTAINER_ENTRIES ||
      keys > CANONICAL_JSON_MAX_KEYS
    ) {
      throw new Error(
        "Selected-source canonical JSON exceeds the bounded key limit."
      );
    }
    work.push({ kind: "token", value: "}" });
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const key = required(entries[index], "an entry below the entry count");
      const descriptor = required(descriptors[key], "a property descriptor for an own key");
      if (!("value" in descriptor)) {
        throw new Error(
          "Selected-source canonical JSON cannot evaluate accessors."
        );
      }
      work.push({
        kind: "value",
        value: descriptor.value,
        depth: item.depth + 1,
      });
      work.push({ kind: "token", value: ":" });
      work.push({ kind: "token", value: JSON.stringify(key) });
      if (index > 0) work.push({ kind: "token", value: "," });
    }
    work.push({ kind: "token", value: "{" });
  }
}
