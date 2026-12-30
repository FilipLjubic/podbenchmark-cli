import type { JsonTraversalValue } from "../schemas/json";
import { readUnknownRecord } from "../schemas/record";
import { getProfileFactCardinalityPolicy } from "./profile-fact-cardinality";
import type { SelectedSourceVariantProfileFact } from "./selected-source-variant-matching";

type SelectedProfileFactResolution =
  | {
      state: "resolved";
      value: unknown;
      fact: SelectedSourceVariantProfileFact;
    }
  | {
      state: "missing" | "incomplete" | "conflicting";
      value: undefined;
      fact: null;
    }
  | {
      state: "product-invariant";
      value: unknown;
      fact: null;
    };

export function resolveSelectedProfileFact(input: {
  field: string;
  productValue: unknown;
  facts: readonly SelectedSourceVariantProfileFact[];
}): SelectedProfileFactResolution {
  const cardinality = getProfileFactCardinalityPolicy(input.field).cardinality;
  if (cardinality === "product-invariant") {
    return {
      state: "product-invariant",
      value: input.productValue,
      fact: null,
    };
  }

  if (cardinality === "unresolved") {
    return { state: "incomplete", value: undefined, fact: null };
  }

  let matchedAny = false;
  let firstReadyFact: SelectedSourceVariantProfileFact | null = null;
  let firstReadyValue: unknown = undefined;
  let firstReadyKey: string | null = null;

  for (let i = 0; i < input.facts.length; i += 1) {
    const fact = input.facts[i];
    if (!fact || fact.field !== input.field) continue;
    matchedAny = true;
    const state = fact.state ?? (fact.normalizedValue ? "ready" : "unnormalized");
    if (state !== "ready") continue;
    const value = selectedProfileFactValue(fact);
    if (value === undefined) continue;
    if (firstReadyFact === null) {
      firstReadyFact = fact;
      firstReadyValue = value;
      continue;
    }
    if (value === firstReadyValue && isSelectedProfileFactScalar(value)) {
      firstReadyFact = fact;
      continue;
    }
    firstReadyKey ??= readStableFactValue(firstReadyValue);
    const key = readStableFactValue(value);
    if (key !== firstReadyKey) {
      return { state: "conflicting", value: undefined, fact: null };
    }
    firstReadyFact = fact;
    firstReadyValue = value;
  }

  if (!matchedAny) {
    return { state: "missing", value: undefined, fact: null };
  }
  if (firstReadyFact === null) {
    return { state: "incomplete", value: undefined, fact: null };
  }
  return { state: "resolved", value: firstReadyValue, fact: firstReadyFact };
}

function isSelectedProfileFactScalar(
  value: unknown
): value is string | number | boolean {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function selectedProfileFactValue(
  fact: SelectedSourceVariantProfileFact
  // eslint-disable-next-line podbenchmark/no-unknown-returns -- valueJson is heterogeneous by design; the caller narrows the fact value it requested
): unknown {
  if (isSelectedProfileFactScalar(fact.valueJson)) {
    return fact.valueJson;
  }
  const valueJson = readUnknownRecord(fact.valueJson);
  if (valueJson) {
    for (const key of ["value", "raw", "count", "style", "model"]) {
      const value = valueJson[key];
      if (isSelectedProfileFactScalar(value)) {
        return value;
      }
    }
  }
  return fact.normalizedValue ?? fact.rawValue ?? undefined;
}

export function readStableFactValue(value: unknown): string {
  if (value === null) return "null";
  if (isSelectedProfileFactScalar(value)) {
    return JSON.stringify(value) ?? "null";
  }
  if (!Array.isArray(value) && !readUnknownRecord(value)) return "unsupported";
  return JSON.stringify(value, (_key, item: JsonTraversalValue) => {
    const record = readUnknownRecord(item);
    if (!record) return item;
    return Object.fromEntries(
      Object.keys(record).sort().map(key => [key, record[key]])
    );
  });
}
