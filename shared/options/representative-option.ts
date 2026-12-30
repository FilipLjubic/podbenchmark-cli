import {
  authorityFingerprint,
  authorityFingerprintOfCanonicalJson,
  strictCanonicalJson,
  type FingerprintContract,
  type StrictJsonValue,
} from "../kernel/authority-fingerprint.ts";
import { compareUtf8Bytes } from "../kernel/canonical-order.ts";
import { isBooleanValue } from "../kernel/primitives.ts";
import { isTextValue } from "../kernel/text.ts";
import { getRecordedFamilyRepresentativePolicy } from "./selected-configuration-family";
import {
  isCanonicalAudienceEvidenceBlocked,
  getRepresentativeOptionPolicy,
  representativePolicyForCanonical,
  hasOwnedSupplierSize,
  type RepresentativeOptionCategoryPolicy,
  type RepresentativeOptionTypicalValuePreference,
} from "./representative-option-policy";
import {
  compareRepresentativeStableKeys,
  createTypicalChoiceComparer,
} from "../quick-compare/typical-choice-rank";
import { TARGET_DESTINATIONS } from "../kernel/enums";

/**
 * Contract of every representative input fingerprint. Bump the version when
 * ranking semantics or the fingerprint basis change; earlier tokens then fail
 * verification instead of vouching for new evidence.
 */
export const REPRESENTATIVE_OPTION_FINGERPRINT_CONTRACT = {
  domain: "representative-option-input",
  version: 7,
} as const satisfies FingerprintContract;

export const REPRESENTATIVE_OPTION_STATUSES = [
  "selected",
  "single-supplier-selected",
  "no-shared-representative",
  "not-applicable",
  "evidence-blocked",
  "policy-not-ready",
] as const;

export type RepresentativeOptionStatus =
  (typeof REPRESENTATIVE_OPTION_STATUSES)[number];

export type RepresentativeOptionTupleValue = {
  field: string;
  normalizedValue: string;
};

export type RepresentativeOptionSupportInput = {
  supplierId: string;
  productId: string;
  variantProfileId: string;
  matchKind: "exact" | "equivalent";
  profileEvidenceComplete: boolean;
};

export type RepresentativeOptionCandidateInput = {
  stableKey: string;
  tuple: readonly RepresentativeOptionTupleValue[];
  support: readonly RepresentativeOptionSupportInput[];
  /**
   * Home markets where at least two suppliers sell this option. On a tie in
   * supplier coverage, an option compared in most home markets wins; past
   * that the typical choice does, and each market that cannot compare it
   * opens on its own market default.
   */
  marketCoverage?: number;
};

export type RepresentativeOptionCanonicalIdentity = {
  comparisonClass: string;
  brand: string | null;
  model: string | null;
  audienceAgeGroup?: string | null;
  audienceGenderFit?: string | null;
};

export type RepresentativeOptionCandidateEvidence = {
  stableKey: string;
  tuple: RepresentativeOptionTupleValue[];
  support: RepresentativeOptionSupportInput[];
  requiredAxesComplete: boolean;
  missingRequiredAxes: string[];
  undeclaredAxes: string[];
  exactSupplierIds: string[];
  equivalentSupplierIds: string[];
  coveredSupplierIds: string[];
  completeEvidenceSupplierIds: string[];
  incompleteEvidenceSupplierIds: string[];
  factors: {
    distinctSupplierCoverage: number;
    /**
     * Suppliers covering this option or a fuller one containing every value
     * it states (13" covers 13" / Beige). Quick Compare aligns those
     * suppliers on this option, so on a tie in exact coverage it decides.
     */
    compatibleSupplierCoverage: number;
    marketCoverage: number;
    supportingProfileCount: number;
    stableKey: string;
  };
  eligible: boolean;
  reasonCodes: string[];
};

export type RepresentativeOptionProfileInventory = {
  totalProfileCount: number;
  productCount: number;
  multiProfileProductCount: number;
};

export type RepresentativeOptionResult = {
  canonicalId: string;
  categorySlug: string;
  policyId: string;
  policyVersion: string;
  fingerprintCanonicalIdentity: RepresentativeOptionCanonicalIdentity | null;
  status: RepresentativeOptionStatus;
  selectedStableKey: string | null;
  selectedTuple: RepresentativeOptionTupleValue[] | null;
  candidates: RepresentativeOptionCandidateEvidence[];
  rankedEligibleOptionKeys?: string[];
  distinctMappedSupplierIds: string[];
  completeCandidateSupplierIds: string[];
  profileInventory: RepresentativeOptionProfileInventory;
  decisiveReasonCodes: string[];
  inputFingerprint: string;
};

type RepresentativeCandidateRankable = {
  stableKey: string;
  tuple: readonly RepresentativeOptionTupleValue[];
  requiredAxesComplete: boolean;
  hasUndeclaredAxes: boolean;
  hasExcludedCompleteEvidence: boolean;
  coveredSupplierIds: string[];
  factors: RepresentativeOptionCandidateEvidence["factors"];
  eligible: boolean;
};

export function deriveRepresentativeOption(input: {
  canonicalId: string;
  categorySlug: string;
  policy: RepresentativeOptionCategoryPolicy | null;
  mappedSupplierIds: readonly string[];
  candidates: readonly RepresentativeOptionCandidateInput[];
  canonicalIdentity?: RepresentativeOptionCanonicalIdentity;
  profileInventory?: RepresentativeOptionProfileInventory;
  includeCandidateDiagnostics?: boolean;
  includeInputFingerprint?: boolean;
}): RepresentativeOptionResult {
  const includeCandidateDiagnostics = input.includeCandidateDiagnostics === true;
  const includeInputFingerprint =
    input.includeInputFingerprint ?? includeCandidateDiagnostics;
  input = {
    ...input,
    policy: representativePolicyForCanonical(
      input.policy,
      input.canonicalIdentity
    ),
  };
  if (isCanonicalAudienceEvidenceBlocked(input.policy)) {
    input = { ...input, candidates: [] };
  }
  const policy = input.policy;
  const setup = readRepresentativeOptionSetup({
    ...input,
    includeInputFingerprint,
  });
  if (!policy) {
    return buildRepresentativeEmptyResult(setup, {
      reasonCode: "category-policy-missing",
      status: "policy-not-ready",
    });
  }

  if (policy.readiness.status !== "ready") {
    return buildRepresentativeEmptyResult(setup, {
      reasonCode: policy.readiness.reasonCode,
      status: policy.readiness.status,
    });
  }

  const evidenceCandidates = includeCandidateDiagnostics
    ? buildRepresentativeCandidates(input.candidates, policy)
    : undefined;
  const coreCandidates = includeCandidateDiagnostics
    ? undefined
    : buildRepresentativeCandidateCores(input.candidates, policy);

  if (
    policy.canonicalEligibility?.kind === "verified-branded-identity" &&
    !hasVerifiedBrandedIdentity(input.canonicalIdentity)
  ) {
    return buildRepresentativeEmptyResult(setup, {
      reasonCode: policy.canonicalEligibility.reasonCode,
      status: "evidence-blocked",
      candidates: evidenceCandidates ?? [],
    });
  }

  const ranked = evidenceCandidates ?? coreCandidates ?? [];
  const candidates = evidenceCandidates ?? [];
  const { completeCount, completeCandidateSupplierIds } =
    readCompleteRepresentativeCandidates(ranked, policy);

  if (ranked.length === 0) {
    return buildRepresentativeEmptyResult(setup, {
      ...resolveRepresentativeNoCandidatesOutcome(policy, setup.profileInventory),
      candidates,
      completeCandidateSupplierIds,
    });
  }

  if (completeCount === 0) {
    return buildRepresentativeEmptyResult(setup, {
      reasonCode: "complete-representative-profile-evidence-missing",
      status: "evidence-blocked",
      candidates,
      completeCandidateSupplierIds,
    });
  }

  const selected = ranked.find(candidate => candidate.eligible) ?? null;
  if (!selected) {
    return buildRepresentativeNoSharedResult(setup, {
      candidates,
      completeCandidateSupplierIds,
      hasCompleteExcludedCandidate: hasCompleteExcludedCandidateInRanked(
        ranked,
        evidenceCandidates,
        policy
      ),
    });
  }

  const rankedEligibleOptionKeys = ranked
    .filter(candidate => candidate.eligible)
    .map(candidate => candidate.stableKey);
  const selectedEvidence = evidenceCandidates?.find(
    candidate => candidate.eligible
  );
  const selectedTuple = selectedEvidence
    ? selectedEvidence.tuple
    : sortTuple(
        selected.tuple,
        new Map(policy.stableTupleOrder.map((field, index) => [field, index]))
      );

  return buildRepresentativeSelectedResult(setup, {
    selected,
    selectedTuple,
    ranked,
    candidates,
    rankedEligibleOptionKeys,
    completeCandidateSupplierIds,
    typicalValuePreferences: policy.typicalValuePreferences,
  });
}

function hasCompleteExcludedCandidateInRanked(
  ranked: readonly (
    | RepresentativeOptionCandidateEvidence
    | RepresentativeCandidateRankable
  )[],
  evidenceCandidates: readonly RepresentativeOptionCandidateEvidence[] | undefined,
  policy: RepresentativeOptionCategoryPolicy
): boolean {
  if (evidenceCandidates) {
    return hasExcludedCompleteEvidenceCandidate(evidenceCandidates, policy);
  }
  return ranked.some(
    candidate =>
      "hasExcludedCompleteEvidence" in candidate &&
      candidate.hasExcludedCompleteEvidence
  );
}

type RepresentativeOptionSetup = {
  readonly input: {
    canonicalId: string;
    categorySlug: string;
    canonicalIdentity?: RepresentativeOptionCanonicalIdentity;
  };
  readonly mappedSupplierIds: string[];
  readonly policyId: string;
  readonly policyVersion: string;
  readonly fingerprintCanonicalIdentity: RepresentativeOptionCanonicalIdentity | null;
  readonly profileInventory: RepresentativeOptionProfileInventory;
  readonly inputFingerprint: string;
};

function readRepresentativeOptionSetup(input: {
  canonicalId: string;
  categorySlug: string;
  policy: RepresentativeOptionCategoryPolicy | null;
  mappedSupplierIds: readonly string[];
  candidates: readonly RepresentativeOptionCandidateInput[];
  canonicalIdentity?: RepresentativeOptionCanonicalIdentity;
  profileInventory?: RepresentativeOptionProfileInventory;
  includeInputFingerprint: boolean;
}): RepresentativeOptionSetup {
  const mappedSupplierIds = uniqueSorted(input.mappedSupplierIds);
  const policyId = input.policy?.id ?? "unconfigured-representative-option";
  const policyVersion = input.policy?.version ?? "0";
  const fingerprintCanonicalIdentity = input.canonicalIdentity ?? null;
  const profileInventory = input.profileInventory ?? {
    totalProfileCount: 0,
    productCount: 0,
    multiProfileProductCount: 0,
  };
  const inputFingerprint = input.includeInputFingerprint
    ? buildFingerprint({
        canonicalId: input.canonicalId,
        categorySlug: input.categorySlug,
        policyId,
        policyVersion,
        stableTupleOrder: input.policy?.stableTupleOrder ?? [],
        canonicalIdentity: fingerprintCanonicalIdentity,
        profileInventory,
        mappedSupplierIds,
        candidates: input.candidates,
      })
    : "";

  return {
    input,
    mappedSupplierIds,
    policyId,
    policyVersion,
    fingerprintCanonicalIdentity,
    profileInventory,
    inputFingerprint,
  };
}

function buildRepresentativeEmptyResult(
  setup: RepresentativeOptionSetup,
  extras: {
    reasonCode: string;
    status: Extract<
      RepresentativeOptionStatus,
      "not-applicable" | "evidence-blocked" | "policy-not-ready"
    >;
    candidates?: RepresentativeOptionCandidateEvidence[];
    completeCandidateSupplierIds?: string[];
  }
): RepresentativeOptionResult {
  return emptyResult({
    input: setup.input,
    mappedSupplierIds: setup.mappedSupplierIds,
    policyId: setup.policyId,
    policyVersion: setup.policyVersion,
    inputFingerprint: setup.inputFingerprint,
    profileInventory: setup.profileInventory,
    reasonCode: extras.reasonCode,
    status: extras.status,
    candidates: extras.candidates,
    completeCandidateSupplierIds: extras.completeCandidateSupplierIds,
  });
}

type RepresentativeCandidatePolicyContext = {
  requiredAxisFields: readonly string[];
  declaredAxes: ReadonlySet<string>;
  stableTupleOrderIndex: ReadonlyMap<string, number>;
  implicitDefaultExclusions: RepresentativeOptionCategoryPolicy["implicitDefaultExclusions"];
  requireSupplierProductSize: boolean;
  minimumTupleAxisCount: number;
};

function readRepresentativeCandidatePolicyContext(
  policy: RepresentativeOptionCategoryPolicy
): RepresentativeCandidatePolicyContext {
  return {
    requiredAxisFields: policy.axes
      .filter(axis => axis.requirement === "required")
      .map(axis => axis.field),
    declaredAxes: new Set(policy.axes.map(axis => axis.field)),
    stableTupleOrderIndex: new Map(
      policy.stableTupleOrder.map((field, index) => [field, index])
    ),
    implicitDefaultExclusions: policy.implicitDefaultExclusions,
    requireSupplierProductSize: Boolean(policy.requireSupplierProductSize),
    minimumTupleAxisCount: policy.minimumTupleAxisCount ?? 1,
  };
}

type CoverageCandidate = {
  tuple: readonly RepresentativeOptionTupleValue[];
  coveredSupplierIds: readonly string[];
  factors: RepresentativeOptionCandidateEvidence["factors"];
};

type IndexedCoverage<T> = {
  readonly candidate: T;
  readonly keys: readonly number[];
  peers: IndexedCoverage<T>[] | null;
};

const TUPLE_NODE_RADIX = 0x4000000;

function createTupleKeyReader() {
  const keysByField = new Map<string, Map<string, number>>();
  const slots: { field: string; keys: Map<string, number> }[] = [];
  let keyCount = 0;
  const readFieldKeys = (field: string, position: number) => {
    const slot = slots[position];
    if (slot?.field === field) return slot.keys;
    let keys = keysByField.get(field);
    if (!keys) keysByField.set(field, (keys = new Map()));
    slots[position] = { field, keys };
    return keys;
  };
  return {
    readKeyCount: () => keyCount,
    readKeys(tuple: readonly RepresentativeOptionTupleValue[]): number[] {
      const keys: number[] = [];
      for (let position = 0; position < tuple.length; position += 1) {
        const entry = tuple[position];
        if (!entry) continue;
        const fieldKeys = readFieldKeys(entry.field, position);
        let key = fieldKeys.get(entry.normalizedValue);
        if (key === undefined) {
          key = keyCount += 1;
          fieldKeys.set(entry.normalizedValue, key);
        }
        let index = keys.length;
        while (index > 0 && (keys[index - 1] ?? 0) > key) index -= 1;
        if (index > 0 && keys[index - 1] === key) continue;
        if (index === keys.length) keys.push(key);
        else keys.splice(index, 0, key);
      }
      return keys;
    },
  };
}

function createTupleNodeReader(
  keyCount: number
): (keys: readonly number[]) => number {
  const radix = keyCount + 1;
  const nodeByEdge = new Map<number, number>();
  const step = (node: number, chunk: number): number => {
    const edge = node * TUPLE_NODE_RADIX + chunk;
    let next = nodeByEdge.get(edge);
    if (next === undefined) {
      next = nodeByEdge.size + 1;
      nodeByEdge.set(edge, next);
    }
    return next;
  };
  return keys => {
    let node = 0;
    let chunk = 0;
    for (const key of keys) {
      const extended = chunk * radix + key;
      if (extended < TUPLE_NODE_RADIX) {
        chunk = extended;
        continue;
      }
      node = step(node, chunk);
      chunk = key;
    }
    return chunk === 0 ? node : step(node, chunk);
  };
}

function indexCoverageCandidates<T extends CoverageCandidate>(
  candidates: readonly T[]
): IndexedCoverage<T>[] {
  const { readKeys, readKeyCount } = createTupleKeyReader();
  const indexed = candidates.map(
    (candidate): IndexedCoverage<T> => ({
      candidate,
      keys: readKeys(candidate.tuple),
      peers: null,
    })
  );
  const readNode = createTupleNodeReader(readKeyCount());
  const firstByNode: (IndexedCoverage<T> | undefined)[] = [];
  for (const entry of indexed) {
    const node = readNode(entry.keys);
    const first = firstByNode[node];
    if (!first) {
      firstByNode[node] = entry;
      continue;
    }
    first.peers ??= [first];
    first.peers.push(entry);
    entry.peers = first.peers;
  }
  return indexed;
}

function containsEveryKey(
  container: readonly number[],
  keys: readonly number[]
): boolean {
  let position = 0;
  for (const key of keys) {
    while (position < container.length && (container[position] ?? 0) < key) {
      position += 1;
    }
    if (container[position] !== key) return false;
    position += 1;
  }
  return true;
}

function createFullerCandidateReader<T>(
  indexed: readonly IndexedCoverage<T>[]
): (entry: IndexedCoverage<T>) => readonly IndexedCoverage<T>[] {
  const maxKeyCount = indexed.reduce(
    (count, entry) => Math.max(count, entry.keys.length),
    0
  );
  const containing = new Map<number, IndexedCoverage<T>[]>();
  let hasShorterEntry = false;
  for (const entry of indexed) {
    if (entry.keys.length === maxKeyCount) continue;
    hasShorterEntry = true;
    for (const key of entry.keys) containing.set(key, []);
  }
  if (!hasShorterEntry) return () => [];
  for (const entry of indexed) {
    for (const key of entry.keys) containing.get(key)?.push(entry);
  }
  return entry => {
    if (entry.keys.length === maxKeyCount) return [];
    let pool = indexed;
    for (const key of entry.keys) {
      const bucket = containing.get(key);
      if (bucket && bucket.length < pool.length) pool = bucket;
    }
    return pool.filter(
      other =>
        other.keys.length > entry.keys.length &&
        containsEveryKey(other.keys, entry.keys)
    );
  };
}

function withCompatibleSupplierCoverage<T extends CoverageCandidate>(
  candidates: readonly T[],
  mutateInPlace = false
): T[] {
  if (candidates.length <= 1) return [...candidates];
  const indexed = indexCoverageCandidates(candidates);
  const readFullerCandidates = createFullerCandidateReader(indexed);
  return indexed.map(entry => {
    const { candidate, peers } = entry;
    const fuller = readFullerCandidates(entry);
    if (peers === null && fuller.length === 0) return candidate;
    const suppliers = new Set<string>();
    for (const covering of [peers ?? [entry], fuller]) {
      for (const other of covering) {
        for (const id of other.candidate.coveredSupplierIds) suppliers.add(id);
      }
    }
    if (mutateInPlace) {
      candidate.factors.compatibleSupplierCoverage = suppliers.size;
      return candidate;
    }
    return {
      ...candidate,
      factors: {
        ...candidate.factors,
        compatibleSupplierCoverage: suppliers.size,
      },
    };
  });
}

function rankRepresentativeCandidates<
  T extends {
    stableKey: string;
    tuple: readonly RepresentativeOptionTupleValue[];
    coveredSupplierIds: readonly string[];
    factors: RepresentativeOptionCandidateEvidence["factors"];
    eligible: boolean;
  },
>(
  candidates: readonly T[],
  policy: RepresentativeOptionCategoryPolicy,
  mutateInPlace = false
): T[] {
  const covered = withCompatibleSupplierCoverage(candidates, mutateInPlace);
  if (covered.length <= 1) return covered;
  const compareTypicalChoices = createTypicalChoiceComparer(
    policy.typicalValuePreferences,
    covered.map(evidence => evidence.tuple)
  );
  return covered
    .map((evidence, position) => ({ evidence, position }))
    .sort(
      (left, right) =>
        compareCandidateEvidence(left.evidence, right.evidence) ||
        compareTypicalChoices(left.position, right.position) ||
        compareRepresentativeStableKeys(
          left.evidence.stableKey,
          right.evidence.stableKey
        )
    )
    .map(entry => entry.evidence);
}

function readLastTupleValue(
  tuple: readonly RepresentativeOptionTupleValue[],
  field: string
): string | undefined {
  for (let index = tuple.length - 1; index >= 0; index -= 1) {
    const entry = tuple[index];
    if (entry?.field === field) return entry.normalizedValue;
  }
  return undefined;
}

function buildRepresentativeCandidates(
  candidates: readonly RepresentativeOptionCandidateInput[],
  policy: RepresentativeOptionCategoryPolicy
): RepresentativeOptionCandidateEvidence[] {
  const context = readRepresentativeCandidatePolicyContext(policy);
  const readCompleteSupport = createCompleteSupportReader();
  return rankRepresentativeCandidates(
    candidates.map(candidate =>
      buildCandidateEvidence({ candidate, context, readCompleteSupport })
    ),
    policy
  );
}

function buildRepresentativeCandidateCores(
  candidates: readonly RepresentativeOptionCandidateInput[],
  policy: RepresentativeOptionCategoryPolicy
): RepresentativeCandidateRankable[] {
  const context = readRepresentativeCandidatePolicyContext(policy);
  const readCompleteSupport = createCompleteSupportReader();
  return rankRepresentativeCandidates(
    candidates.map(candidate =>
      buildCandidateCore({ candidate, context, readCompleteSupport })
    ),
    policy,
    true
  );
}

function readCompleteRepresentativeCandidates(
  candidates: readonly (
    | RepresentativeOptionCandidateEvidence
    | RepresentativeCandidateRankable
  )[],
  policy: RepresentativeOptionCategoryPolicy
): {
  completeCount: number;
  completeCandidateSupplierIds: string[];
} {
  const minimumTupleAxisCount = policy.minimumTupleAxisCount ?? 1;
  const supplierIds = new Set<string>();
  let completeCount = 0;
  for (const candidate of candidates) {
    const hasUndeclaredAxes =
      "hasUndeclaredAxes" in candidate
        ? candidate.hasUndeclaredAxes
        : candidate.undeclaredAxes.length > 0;
    const completeSuppliers =
      "completeEvidenceSupplierIds" in candidate
        ? candidate.completeEvidenceSupplierIds
        : candidate.coveredSupplierIds;
    if (
      candidate.requiredAxesComplete &&
      !hasUndeclaredAxes &&
      candidate.tuple.length >= minimumTupleAxisCount &&
      completeSuppliers.length > 0
    ) {
      completeCount += 1;
      for (const supplierId of completeSuppliers) {
        supplierIds.add(supplierId);
      }
    }
  }

  return {
    completeCount,
    completeCandidateSupplierIds: [...supplierIds].sort(compareDefaultLocale),
  };
}

function hasExcludedCompleteEvidenceCandidate(
  candidates: readonly RepresentativeOptionCandidateEvidence[],
  policy: RepresentativeOptionCategoryPolicy
): boolean {
  const exclusionReasonCodes = new Set(
    policy.implicitDefaultExclusions.map(exclusion => exclusion.reasonCode)
  );
  return candidates.some(
    candidate =>
      candidate.completeEvidenceSupplierIds.length > 0 &&
      candidate.reasonCodes.some(reasonCode =>
        exclusionReasonCodes.has(reasonCode)
      )
  );
}

function resolveRepresentativeNoCandidatesOutcome(
  policy: RepresentativeOptionCategoryPolicy,
  profileInventory: RepresentativeOptionProfileInventory
): { reasonCode: string; status: "not-applicable" | "evidence-blocked" } {
  const hasRequiredAxes = policy.axes.some(
    axis => axis.requirement === "required"
  );
  if (
    !hasRequiredAxes &&
    profileInventory.totalProfileCount > 0 &&
    profileInventory.multiProfileProductCount === 0
  ) {
    return {
      reasonCode: "no-selectable-profile-axis",
      status: "not-applicable",
    };
  }

  return profileInventory.totalProfileCount === 0
    ? { reasonCode: "active-profile-evidence-missing", status: "evidence-blocked",
      }
    : { reasonCode: "declared-axis-evidence-missing", status: "evidence-blocked",
      };
}

function buildRepresentativeNoSharedResult(
  setup: RepresentativeOptionSetup,
  input: {
    candidates: RepresentativeOptionCandidateEvidence[];
    completeCandidateSupplierIds: string[];
    hasCompleteExcludedCandidate: boolean;
  }
): RepresentativeOptionResult {
  return {
    canonicalId: setup.input.canonicalId,
    categorySlug: setup.input.categorySlug,
    policyId: setup.policyId,
    policyVersion: setup.policyVersion,
    fingerprintCanonicalIdentity: setup.fingerprintCanonicalIdentity,
    status: "no-shared-representative",
    selectedStableKey: null,
    selectedTuple: null,
    candidates: input.candidates,
    rankedEligibleOptionKeys: [],
    distinctMappedSupplierIds: setup.mappedSupplierIds,
    completeCandidateSupplierIds: input.completeCandidateSupplierIds,
    profileInventory: setup.profileInventory,
    decisiveReasonCodes: [
      input.hasCompleteExcludedCandidate
        ? "complete-candidates-excluded-from-implicit-default"
        : "no-eligible-representative-candidate",
    ],
    inputFingerprint: setup.inputFingerprint,
  };
}

function buildRepresentativeSelectedResult(
  setup: RepresentativeOptionSetup,
  input: {
    selected:
      | RepresentativeOptionCandidateEvidence
      | RepresentativeCandidateRankable;
    selectedTuple: RepresentativeOptionTupleValue[];
    ranked: readonly (
      | RepresentativeOptionCandidateEvidence
      | RepresentativeCandidateRankable
    )[];
    candidates: RepresentativeOptionCandidateEvidence[];
    rankedEligibleOptionKeys: string[];
    completeCandidateSupplierIds: string[];
    typicalValuePreferences:
      | readonly RepresentativeOptionTypicalValuePreference[]
      | undefined;
  }
): RepresentativeOptionResult {
  return {
    canonicalId: setup.input.canonicalId,
    categorySlug: setup.input.categorySlug,
    policyId: setup.policyId,
    policyVersion: setup.policyVersion,
    fingerprintCanonicalIdentity: setup.fingerprintCanonicalIdentity,
    status:
      setup.mappedSupplierIds.length <= 1
        ? "single-supplier-selected"
        : "selected",
    selectedStableKey: input.selected.stableKey,
    selectedTuple: input.selectedTuple,
    candidates: input.candidates,
    rankedEligibleOptionKeys: input.rankedEligibleOptionKeys,
    distinctMappedSupplierIds: setup.mappedSupplierIds,
    completeCandidateSupplierIds: input.completeCandidateSupplierIds,
    profileInventory: setup.profileInventory,
    decisiveReasonCodes: decisiveReasons(
      input.selected,
      input.ranked,
      input.typicalValuePreferences
    ),
    inputFingerprint: setup.inputFingerprint,
  };
}

/**
 * Recomputes the representative input fingerprint through its owning policy
 * and fingerprint constructor. Consumers can therefore validate transported
 * representative evidence without reproducing the fingerprint grammar.
 */
export function verifyRepresentativeOptionInputFingerprint(
  result: RepresentativeOptionResult
): boolean {
  if (!result.inputFingerprint) return false;
  const policy = representativePolicyForCanonical(
    result.policyId === "unconfigured-representative-option" &&
    result.policyVersion === "0"
      ? null
      : (getRecordedFamilyRepresentativePolicy(
          result.categorySlug,
          result.policyId
        ) ?? getRepresentativeOptionPolicy(result.categorySlug)), result.fingerprintCanonicalIdentity ?? undefined);
  const policyId = policy?.id ?? "unconfigured-representative-option";
  const policyVersion = policy?.version ?? "0";
  if (result.policyId !== policyId || result.policyVersion !== policyVersion) {
    return false;
  }

  const expected = deriveRepresentativeOption({
    canonicalId: result.canonicalId,
    categorySlug: result.categorySlug,
    policy,
    canonicalIdentity: result.fingerprintCanonicalIdentity ?? undefined,
    profileInventory: result.profileInventory,
    mappedSupplierIds: result.distinctMappedSupplierIds,
    candidates: result.candidates.map(candidate => ({
      stableKey: candidate.stableKey,
      tuple: candidate.tuple,
      support: candidate.support,
      marketCoverage: candidate.factors.marketCoverage,
    })),
    includeCandidateDiagnostics: true,
    includeInputFingerprint: true,
  });

  return (
    result.inputFingerprint === expected.inputFingerprint &&
    JSON.stringify(representativeOptionAuthorityPayload(result)) ===
      JSON.stringify(representativeOptionAuthorityPayload(expected))
  );
}

function representativeOptionAuthorityPayload(
  result: RepresentativeOptionResult
) {
  return {
    canonicalId: result.canonicalId,
    categorySlug: result.categorySlug,
    policyId: result.policyId,
    policyVersion: result.policyVersion,
    fingerprintCanonicalIdentity: result.fingerprintCanonicalIdentity,
    status: result.status,
    selectedStableKey: result.selectedStableKey,
    selectedTuple: result.selectedTuple,
    candidates: result.candidates.map(candidate => ({
      stableKey: candidate.stableKey,
      tuple: candidate.tuple,
      support: candidate.support.map(support => ({
        productId: support.productId,
        supplierId: support.supplierId,
        variantProfileId: support.variantProfileId,
        matchKind: support.matchKind,
        profileEvidenceComplete: support.profileEvidenceComplete,
      })),
      requiredAxesComplete: candidate.requiredAxesComplete,
      missingRequiredAxes: candidate.missingRequiredAxes,
      undeclaredAxes: candidate.undeclaredAxes,
      exactSupplierIds: candidate.exactSupplierIds,
      equivalentSupplierIds: candidate.equivalentSupplierIds,
      coveredSupplierIds: candidate.coveredSupplierIds,
      completeEvidenceSupplierIds: candidate.completeEvidenceSupplierIds,
      incompleteEvidenceSupplierIds: candidate.incompleteEvidenceSupplierIds,
      factors: candidate.factors,
      eligible: candidate.eligible,
      reasonCodes: candidate.reasonCodes,
    })),
    distinctMappedSupplierIds: result.distinctMappedSupplierIds,
    completeCandidateSupplierIds: result.completeCandidateSupplierIds,
    profileInventory: result.profileInventory,
    decisiveReasonCodes: result.decisiveReasonCodes,
    inputFingerprint: result.inputFingerprint,
  };
}

function emptyResult(input: {
  input: {
    canonicalId: string;
    categorySlug: string;
    canonicalIdentity?: RepresentativeOptionCanonicalIdentity;
  };
  mappedSupplierIds: string[];
  policyId: string;
  policyVersion: string;
  inputFingerprint: string;
  reasonCode: string;
  status: Extract<
    RepresentativeOptionStatus,
    "not-applicable" | "evidence-blocked" | "policy-not-ready"
  >;
  profileInventory: RepresentativeOptionProfileInventory;
  candidates?: RepresentativeOptionCandidateEvidence[];
  completeCandidateSupplierIds?: string[];
}): RepresentativeOptionResult {
  return {
    canonicalId: input.input.canonicalId,
    categorySlug: input.input.categorySlug,
    policyId: input.policyId,
    policyVersion: input.policyVersion,
    fingerprintCanonicalIdentity: input.input.canonicalIdentity ?? null,
    status: input.status,
    selectedStableKey: null,
    selectedTuple: null,
    candidates: input.candidates ?? [],
    rankedEligibleOptionKeys: [],
    distinctMappedSupplierIds: input.mappedSupplierIds,
    completeCandidateSupplierIds: input.completeCandidateSupplierIds ?? [],
    profileInventory: input.profileInventory,
    decisiveReasonCodes: [input.reasonCode],
    inputFingerprint: input.inputFingerprint,
  };
}

let defaultLocaleCollator: Intl.Collator | undefined;

function compareDefaultLocale(left: string, right: string): number {
  defaultLocaleCollator ??= new Intl.Collator();
  return defaultLocaleCollator.compare(left, right);
}

function readCandidateAxisFlags(
  tuple: readonly RepresentativeOptionTupleValue[],
  context: RepresentativeCandidatePolicyContext
): { hasUndeclaredAxes: boolean; requiredAxesComplete: boolean } {
  let hasUndeclaredAxes = false;
  for (const entry of tuple) {
    if (entry && !context.declaredAxes.has(entry.field)) {
      hasUndeclaredAxes = true;
      break;
    }
  }
  let requiredAxesComplete = true;
  for (const field of context.requiredAxisFields) {
    if (!readLastTupleValue(tuple, field)?.trim()) {
      requiredAxesComplete = false;
      break;
    }
  }
  return { hasUndeclaredAxes, requiredAxesComplete };
}

function isCandidateExcluded(
  tuple: readonly RepresentativeOptionTupleValue[],
  support: readonly RepresentativeOptionSupportInput[],
  context: RepresentativeCandidatePolicyContext
): boolean {
  for (const exclusion of context.implicitDefaultExclusions) {
    if (
      exclusion.normalizedValues.includes(
        readLastTupleValue(tuple, exclusion.field) ?? ""
      )
    ) {
      return true;
    }
  }
  if (!context.requireSupplierProductSize) return false;
  const size = readLastTupleValue(tuple, "size");
  return (
    support.length === 0 ||
    support.some(entry => !hasOwnedSupplierSize(size, entry.productId))
  );
}

type CompleteSupport = {
  coveredSupplierIds: string[];
  supportingProfileCount: number;
};

type SupplierSupportMark = { readonly supplierId: string; read: number };

type ProductSupportMark = {
  readonly supplier: SupplierSupportMark;
  readonly next: ProductSupportMark | undefined;
  read: number;
};

function createCompleteSupportReader(): (
  support: readonly RepresentativeOptionSupportInput[]
) => CompleteSupport {
  const markByProductId = new Map<string, ProductSupportMark>();
  const markBySupplierId = new Map<string, SupplierSupportMark>();
  let read = 0;
  const readProductMark = (
    supplierId: string,
    productId: string
  ): ProductSupportMark => {
    const first = markByProductId.get(productId);
    for (let mark = first; mark; mark = mark.next) {
      if (mark.supplier.supplierId === supplierId) return mark;
    }
    let supplier = markBySupplierId.get(supplierId);
    if (!supplier) {
      supplier = { supplierId, read: 0 };
      markBySupplierId.set(supplierId, supplier);
    }
    const mark: ProductSupportMark = { supplier, next: first, read: 0 };
    markByProductId.set(productId, mark);
    return mark;
  };
  return support => {
    read += 1;
    const coveredSupplierIds: string[] = [];
    let supportingProfileCount = 0;
    for (const entry of support) {
      if (!entry.profileEvidenceComplete) continue;
      const mark = readProductMark(entry.supplierId, entry.productId);
      if (mark.read === read) continue;
      mark.read = read;
      supportingProfileCount += 1;
      if (mark.supplier.read === read) continue;
      mark.supplier.read = read;
      coveredSupplierIds.push(entry.supplierId);
    }
    return { coveredSupplierIds, supportingProfileCount };
  };
}

function buildCandidateCore(input: {
  candidate: RepresentativeOptionCandidateInput;
  context: RepresentativeCandidatePolicyContext;
  readCompleteSupport: ReturnType<typeof createCompleteSupportReader>;
}): RepresentativeCandidateRankable {
  const context = input.context;
  const tuple = input.candidate.tuple;
  const { hasUndeclaredAxes, requiredAxesComplete } = readCandidateAxisFlags(
    tuple,
    context
  );
  const excluded = isCandidateExcluded(tuple, input.candidate.support, context);
  const { coveredSupplierIds, supportingProfileCount } =
    input.readCompleteSupport(input.candidate.support);
  const eligible =
    requiredAxesComplete &&
    !hasUndeclaredAxes &&
    tuple.length >= context.minimumTupleAxisCount &&
    !excluded &&
    coveredSupplierIds.length > 0;

  return {
    stableKey: input.candidate.stableKey,
    tuple,
    requiredAxesComplete,
    hasUndeclaredAxes,
    hasExcludedCompleteEvidence: excluded && coveredSupplierIds.length > 0,
    coveredSupplierIds,
    factors: {
      distinctSupplierCoverage: coveredSupplierIds.length,
      compatibleSupplierCoverage: coveredSupplierIds.length,
      marketCoverage: input.candidate.marketCoverage ?? 0,
      supportingProfileCount,
      stableKey: input.candidate.stableKey,
    },
    eligible,
  };
}

function buildCandidateEvidence(input: {
  candidate: RepresentativeOptionCandidateInput;
  context: RepresentativeCandidatePolicyContext;
  readCompleteSupport: ReturnType<typeof createCompleteSupportReader>;
}): RepresentativeOptionCandidateEvidence {
  const context = input.context;
  const tuple = input.candidate.tuple;
  const valuesByField = new Map<string, string>();
  const undeclaredAxes: string[] = [];
  for (let i = 0; i < tuple.length; i += 1) {
    const entry = tuple[i];
    if (!entry) continue;
    valuesByField.set(entry.field, entry.normalizedValue);
    if (!context.declaredAxes.has(entry.field)) {
      undeclaredAxes.push(entry.field);
    }
  }
  if (undeclaredAxes.length > 1) undeclaredAxes.sort(compareDefaultLocale);
  const missingRequiredAxes: string[] = [];
  for (let i = 0; i < context.requiredAxisFields.length; i += 1) {
    const field = context.requiredAxisFields[i];
    if (field !== undefined && !valuesByField.get(field)?.trim()) {
      missingRequiredAxes.push(field);
    }
  }
  const exclusionReasonCodes: string[] = [];
  for (let i = 0; i < context.implicitDefaultExclusions.length; i += 1) {
    const exclusion = context.implicitDefaultExclusions[i];
    if (!exclusion) continue;
    if (
      exclusion.normalizedValues.includes(
        valuesByField.get(exclusion.field) ?? ""
      )
    ) {
      exclusionReasonCodes.push(exclusion.reasonCode);
    }
  }
  if (
    context.requireSupplierProductSize &&
    (!input.candidate.support.length ||
      input.candidate.support.some(
        support => !hasOwnedSupplierSize(valuesByField.get("size"), support.productId)
      ))
  ) {
    exclusionReasonCodes.push("supplier-product-size-required");
  }
  const { supportingProfileCount } = input.readCompleteSupport(
    input.candidate.support
  );
  const {
    exactSupplierIds,
    equivalentSupplierIds,
    coveredSupplierIds,
    completeEvidenceSupplierIds,
    incompleteEvidenceSupplierIds,
  } = readSupplierCoverageGroups(readSupportCoverage(input.candidate.support));
  const requiredAxesComplete = missingRequiredAxes.length === 0;
  const minimumTupleAxisCount = context.minimumTupleAxisCount;
  const eligible = isRepresentativeCandidateEligible({
    requiredAxesComplete,
    undeclaredAxes,
    exclusionReasonCodes,
    coveredSupplierIds,
    tupleLength: tuple.length,
    minimumTupleAxisCount,
  });
  const reasonCodes = buildRepresentativeCandidateReasonCodes({
    requiredAxesComplete,
    undeclaredAxes,
    exclusionReasonCodes,
    incompleteEvidenceSupplierIds,
    coveredSupplierIds,
    tupleLength: tuple.length,
    minimumTupleAxisCount,
  });

  return {
    stableKey: input.candidate.stableKey,
    tuple: sortTuple(tuple, context.stableTupleOrderIndex),
    support: sortSupportEntries(input.candidate.support),
    requiredAxesComplete,
    missingRequiredAxes,
    undeclaredAxes,
    exactSupplierIds,
    equivalentSupplierIds,
    coveredSupplierIds,
    completeEvidenceSupplierIds,
    incompleteEvidenceSupplierIds,
    factors: {
      distinctSupplierCoverage: coveredSupplierIds.length,
      compatibleSupplierCoverage: coveredSupplierIds.length,
      marketCoverage: input.candidate.marketCoverage ?? 0,
      supportingProfileCount,
      stableKey: input.candidate.stableKey,
    },
    eligible,
    reasonCodes,
  };
}

type RepresentativeOptionSupportCoverage = {
  exact: boolean;
  equivalent: boolean;
  exactComplete: boolean;
  equivalentComplete: boolean;
};

function readSupportCoverage(
  support: readonly RepresentativeOptionSupportInput[]
): Map<string, RepresentativeOptionSupportCoverage> {
  const supportBySupplier = new Map<
    string,
    RepresentativeOptionSupportCoverage
  >();
  for (const entry of support) {
    let current = supportBySupplier.get(entry.supplierId);
    if (!current) {
      current = {
        exact: false,
        equivalent: false,
        exactComplete: false,
        equivalentComplete: false,
      };
      supportBySupplier.set(entry.supplierId, current);
    }
    if (entry.matchKind === "exact") {
      current.exact = true;
      if (entry.profileEvidenceComplete) current.exactComplete = true;
    } else {
      current.equivalent = true;
      if (entry.profileEvidenceComplete) current.equivalentComplete = true;
    }
  }
  return supportBySupplier;
}

function readSupplierCoverageGroups(
  supportBySupplier: Map<string, RepresentativeOptionSupportCoverage>
): {
  exactSupplierIds: string[];
  equivalentSupplierIds: string[];
  coveredSupplierIds: string[];
  completeEvidenceSupplierIds: string[];
  incompleteEvidenceSupplierIds: string[];
} {
  const exactSupplierIds: string[] = [];
  const equivalentSupplierIds: string[] = [];
  const incompleteEvidenceSupplierIds: string[] = [];
  for (const [supplierId, coverage] of supportBySupplier) {
    if (coverage.exactComplete) exactSupplierIds.push(supplierId);
    else if (coverage.equivalentComplete) {
      equivalentSupplierIds.push(supplierId);
    }
    if (
      (coverage.exact || coverage.equivalent) &&
      !coverage.exactComplete &&
      !coverage.equivalentComplete
    ) {
      incompleteEvidenceSupplierIds.push(supplierId);
    }
  }
  if (exactSupplierIds.length > 1) exactSupplierIds.sort(compareDefaultLocale);
  if (equivalentSupplierIds.length > 1) {
    equivalentSupplierIds.sort(compareDefaultLocale);
  }
  if (incompleteEvidenceSupplierIds.length > 1) {
    incompleteEvidenceSupplierIds.sort(compareDefaultLocale);
  }
  const coveredSupplierIds =
    equivalentSupplierIds.length === 0
      ? [...exactSupplierIds]
      : exactSupplierIds.length === 0
        ? [...equivalentSupplierIds]
        : uniqueSorted([...exactSupplierIds, ...equivalentSupplierIds]);

  return {
    exactSupplierIds,
    equivalentSupplierIds,
    coveredSupplierIds,
    completeEvidenceSupplierIds: [...coveredSupplierIds],
    incompleteEvidenceSupplierIds,
  };
}

function isRepresentativeCandidateEligible(input: {
  requiredAxesComplete: boolean;
  undeclaredAxes: readonly string[];
  exclusionReasonCodes: readonly string[];
  coveredSupplierIds: readonly string[];
  tupleLength: number;
  minimumTupleAxisCount: number;
}): boolean {
  return (
    input.requiredAxesComplete &&
    input.undeclaredAxes.length === 0 &&
    input.tupleLength >= input.minimumTupleAxisCount &&
    input.exclusionReasonCodes.length === 0 &&
    input.coveredSupplierIds.length > 0
  );
}

function buildRepresentativeCandidateReasonCodes(input: {
  requiredAxesComplete: boolean;
  undeclaredAxes: readonly string[];
  exclusionReasonCodes: readonly string[];
  incompleteEvidenceSupplierIds: readonly string[];
  coveredSupplierIds: readonly string[];
  tupleLength: number;
  minimumTupleAxisCount: number;
}): string[] {
  return [
    ...(input.requiredAxesComplete ? [] : ["required-axes-incomplete"]),
    ...(input.undeclaredAxes.length > 0 ? ["undeclared-comparison-axis"] : []),
    ...(input.tupleLength < input.minimumTupleAxisCount
      ? ["minimum-tuple-axes-incomplete"]
      : []),
    ...(input.incompleteEvidenceSupplierIds.length > 0
      ? ["profile-evidence-incomplete"]
      : []),
    ...(input.coveredSupplierIds.length === 0
      ? ["complete-profile-support-missing"]
      : []),
    ...input.exclusionReasonCodes,
  ];
}

const MOST_HOME_MARKETS = Math.floor(TARGET_DESTINATIONS.length / 2) + 1;

type RepresentativeFactorCarrier = {
  stableKey: string;
  tuple: readonly RepresentativeOptionTupleValue[];
  factors: RepresentativeOptionCandidateEvidence["factors"];
  eligible: boolean;
};

function isComparedInMostMarkets(
  candidate: Pick<RepresentativeFactorCarrier, "factors">
): boolean {
  return candidate.factors.marketCoverage >= MOST_HOME_MARKETS;
}

function compareCandidateEvidence(
  left: Pick<RepresentativeFactorCarrier, "eligible" | "factors">,
  right: Pick<RepresentativeFactorCarrier, "eligible" | "factors">
): number {
  if (left.eligible !== right.eligible) return left.eligible ? -1 : 1;
  return (
    right.factors.distinctSupplierCoverage -
      left.factors.distinctSupplierCoverage ||
    right.factors.compatibleSupplierCoverage -
      left.factors.compatibleSupplierCoverage ||
    Number(isComparedInMostMarkets(right)) -
      Number(isComparedInMostMarkets(left)) ||
    right.factors.supportingProfileCount -
      left.factors.supportingProfileCount
  );
}

function decisiveReasons(
  selected: RepresentativeFactorCarrier,
  rankedCandidates: readonly RepresentativeFactorCarrier[],
  typicalValuePreferences:
    | readonly RepresentativeOptionTypicalValuePreference[]
    | undefined
): string[] {
  const runnerUp = rankedCandidates.find(
    candidate =>
      candidate.eligible && candidate.stableKey !== selected.stableKey
  );
  if (!runnerUp) return ["only-eligible-candidate"];
  if (
    selected.factors.distinctSupplierCoverage !==
    runnerUp.factors.distinctSupplierCoverage
  ) {
    return ["highest-distinct-supplier-coverage"];
  }
  if (
    selected.factors.compatibleSupplierCoverage !==
    runnerUp.factors.compatibleSupplierCoverage
  ) {
    return ["highest-compatible-supplier-coverage"];
  }
  if (isComparedInMostMarkets(selected) !== isComparedInMostMarkets(runnerUp)) {
    return ["compared-in-most-markets"];
  }
  if (
    selected.factors.supportingProfileCount !==
    runnerUp.factors.supportingProfileCount
  ) {
    return ["highest-supporting-profile-count"];
  }
  if (
    createTypicalChoiceComparer(typicalValuePreferences, [
      selected.tuple,
      runnerUp.tuple,
    ])(0, 1) !== 0
  ) {
    return ["typical-choice-preference"];
  }
  return ["stable-key-tiebreak"];
}

type RepresentativeFingerprintCandidate = {
  readonly marketCoverage: number;
  readonly stableKey: string;
  readonly support: readonly (readonly [string, string, string, string, boolean])[];
  readonly tuple: readonly (readonly [string, string])[];
};

function compareFingerprintTuplePair(
  left: readonly [string, string],
  right: readonly [string, string]
): number {
  return (
    compareUtf8Bytes(left[0], right[0]) ||
    compareUtf8Bytes(left[1], right[1])
  );
}

function compareFingerprintSupportRow(
  left: readonly [string, string, string, string, boolean],
  right: readonly [string, string, string, string, boolean]
): number {
  return (
    compareUtf8Bytes(left[0], right[0]) ||
    compareUtf8Bytes(left[1], right[1]) ||
    compareUtf8Bytes(left[2], right[2]) ||
    compareUtf8Bytes(left[3], right[3]) ||
    (left[4] === right[4] ? 0 : left[4] ? 1 : -1)
  );
}

function compareFingerprintCandidates(
  left: RepresentativeFingerprintCandidate,
  right: RepresentativeFingerprintCandidate
): number {
  return (
    compareUtf8Bytes(left.stableKey, right.stableKey) ||
    compareUtf8Bytes(strictCanonicalJson(left), strictCanonicalJson(right))
  );
}

function fingerprintCanonicalIdentityBasis(
  identity: RepresentativeOptionCanonicalIdentity | null
): StrictJsonValue {
  if (identity === null) return null;
  return {
    comparisonClass: identity.comparisonClass,
    brand: identity.brand,
    model: identity.model,
    audienceAgeGroup: identity.audienceAgeGroup ?? null,
    audienceGenderFit: identity.audienceGenderFit ?? null,
  };
}

function buildFingerprint(input: {
  canonicalId: string;
  categorySlug: string;
  policyId: string;
  policyVersion: string;
  stableTupleOrder: readonly string[];
  canonicalIdentity: RepresentativeOptionCanonicalIdentity | null;
  profileInventory: RepresentativeOptionProfileInventory;
  mappedSupplierIds: readonly string[];
  candidates: readonly (
    | RepresentativeOptionCandidateInput
    | RepresentativeOptionCandidateEvidence
  )[];
}): string {
  const candidates = input.candidates
    .map(fingerprintCandidate)
    .sort(compareFingerprintCandidates);
  const identity = {
    canonicalId: input.canonicalId,
    categorySlug: input.categorySlug,
    policyId: input.policyId,
    policyVersion: input.policyVersion,
    stableTupleOrder: input.stableTupleOrder,
    canonicalIdentity: fingerprintCanonicalIdentityBasis(input.canonicalIdentity),
    profileInventory: {
      totalProfileCount: input.profileInventory.totalProfileCount,
      productCount: input.profileInventory.productCount,
      multiProfileProductCount: input.profileInventory.multiProfileProductCount,
    },
    mappedSupplierIds: [...new Set(input.mappedSupplierIds)].sort(
      compareUtf8Bytes
    ),
  };
  if (!candidates.every(hasOnlyJsonLeaves)) {
    return authorityFingerprint(REPRESENTATIVE_OPTION_FINGERPRINT_CONTRACT, {
      ...identity,
      candidates,
    });
  }
  const identityMembers = strictCanonicalJson(identity).slice(1);
  return authorityFingerprintOfCanonicalJson(
    REPRESENTATIVE_OPTION_FINGERPRINT_CONTRACT,
    `{"candidates":${JSON.stringify(candidates)},${identityMembers}`
  );
}

function fingerprintCandidate(
  candidate:
    | RepresentativeOptionCandidateInput
    | RepresentativeOptionCandidateEvidence
): RepresentativeFingerprintCandidate {
  const tuple = candidate.tuple
    .map(value => [value.field, value.normalizedValue] as const)
    .sort(compareFingerprintTuplePair);
  const marketCoverage = readCandidateMarketCoverage(candidate);
  const support = candidate.support
    .map(
      entry =>
        [
          entry.supplierId,
          entry.productId,
          entry.variantProfileId,
          entry.matchKind,
          entry.profileEvidenceComplete,
        ] as const
    )
    .sort(compareFingerprintSupportRow);
  return { marketCoverage, stableKey: candidate.stableKey, support, tuple };
}

function hasOnlyJsonLeaves(
  candidate: RepresentativeFingerprintCandidate
): boolean {
  if (
    !Number.isFinite(candidate.marketCoverage) ||
    !isTextValue(candidate.stableKey)
  ) {
    return false;
  }
  for (const row of candidate.support) {
    if (
      !isTextValue(row[0]) ||
      !isTextValue(row[1]) ||
      !isTextValue(row[2]) ||
      !isTextValue(row[3]) ||
      !isBooleanValue(row[4])
    ) {
      return false;
    }
  }
  for (const pair of candidate.tuple) {
    if (!isTextValue(pair[0]) || !isTextValue(pair[1])) return false;
  }
  return true;
}

function readCandidateMarketCoverage(
  candidate:
    | RepresentativeOptionCandidateInput
    | RepresentativeOptionCandidateEvidence
): number {
  return "factors" in candidate
    ? candidate.factors.marketCoverage
    : (candidate.marketCoverage ?? 0);
}

function hasVerifiedBrandedIdentity(
  identity: RepresentativeOptionCanonicalIdentity | undefined
): boolean {
  return Boolean(
    identity?.comparisonClass === "branded" &&
      identity.brand?.trim() &&
      identity.model?.trim()
  );
}

function sortTuple(
  tuple: readonly RepresentativeOptionTupleValue[],
  orderByField: ReadonlyMap<string, number>
): RepresentativeOptionTupleValue[] {
  if (tuple.length <= 1) return [...tuple];
  let alreadySorted = true;
  let prevOrder = orderByField.get(tuple[0]?.field ?? "") ?? Number.MAX_SAFE_INTEGER;
  let prevField = tuple[0]?.field ?? "";
  for (let i = 1; i < tuple.length; i += 1) {
    const field = tuple[i]?.field ?? "";
    const order = orderByField.get(field) ?? Number.MAX_SAFE_INTEGER;
    if (
      order < prevOrder ||
      (order === prevOrder && compareDefaultLocale(prevField, field) > 0)
    ) {
      alreadySorted = false;
      break;
    }
    prevOrder = order;
    prevField = field;
  }
  if (alreadySorted) return [...tuple];
  return [...tuple].sort((left, right) => {
    const orderDifference =
      (orderByField.get(left.field) ?? Number.MAX_SAFE_INTEGER) -
      (orderByField.get(right.field) ?? Number.MAX_SAFE_INTEGER);
    return orderDifference || compareDefaultLocale(left.field, right.field);
  });
}

function sortSupportEntries(
  support: readonly RepresentativeOptionSupportInput[]
): RepresentativeOptionSupportInput[] {
  if (support.length <= 1) return [...support];
  const keyed = support.map(entry => ({ entry, key: supportKey(entry) }));
  keyed.sort((left, right) => compareDefaultLocale(left.key, right.key));
  return keyed.map(item => item.entry);
}

function supportKey(support: RepresentativeOptionSupportInput): string {
  return `${support.supplierId}\u0000${support.productId}\u0000${support.variantProfileId}\u0000${support.matchKind}\u0000${support.profileEvidenceComplete ? "complete" : "incomplete"}`;
}

function uniqueSorted(values: readonly string[]): string[] {
  if (values.length <= 1) return [...values];
  return [...new Set(values)].sort(compareDefaultLocale);
}
