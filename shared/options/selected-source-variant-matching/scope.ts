import type { SelectedSourceVariantMatchingPolicy } from "./types";

export function scopeSelectedSourceVariantMatchingPolicy(input: {
  policy: SelectedSourceVariantMatchingPolicy;
  fields: readonly string[] | undefined;
}): SelectedSourceVariantMatchingPolicy | null {
  if (input.fields === undefined) {
    return input.policy;
  }

  const requestedFields = new Set<string>();
  for (const rawField of input.fields) {
    const field = rawField.trim();
    if (!field || requestedFields.has(field)) {
      return null;
    }
    requestedFields.add(field);
  }
  if (requestedFields.size === 0) {
    return null;
  }

  const fields = input.policy.fields.flatMap(fieldPolicy => {
    if (!requestedFields.has(fieldPolicy.field)) {
      return [];
    }
    if (fieldPolicy.role === "unsupported") {
      return [];
    }
    return [{ ...fieldPolicy, role: "required" as const }];
  });
  if (fields.length !== requestedFields.size) {
    return null;
  }

  const scopeKey = fields.map(field => field.field).join(",");
  return {
    ...input.policy,
    version: `${input.policy.version}+selected-fields(${scopeKey})`,
    fields,
  };
}

const optionScopedPolicies = new WeakMap<
  SelectedSourceVariantMatchingPolicy,
  Map<string, SelectedSourceVariantMatchingPolicy>
>();

/**
 * The policy one picker option is matched under: for a policy that ignores
 * unpicked conditional fields, drops each conditional field the option does
 * not carry. Without this, whichever supplier's profile serves as the
 * option's reference made every hidden detail it states (CustomCat's edge
 * treatment, its "no blank colour" colour) a requirement for every other
 * supplier, which then read as unresolved. An `onlyWhenPicked` field becomes
 * cosmetic instead, so silence is ignored and a stated difference still shows.
 */
export function scopeSelectedSourcePolicyToOption(
  policy: SelectedSourceVariantMatchingPolicy,
  optionFields: readonly string[]
): SelectedSourceVariantMatchingPolicy {
  if (
    !policy.ignoreUnpickedConditionalFields &&
    !policy.fields.some(field => field.onlyWhenPicked)
  ) {
    return policy;
  }
  const picked = new Set(optionFields);
  const pickedKey = [...picked].sort().join(",");
  let byPickedKey = optionScopedPolicies.get(policy);
  const cached = byPickedKey?.get(pickedKey);
  if (cached) return cached;

  const fields = policy.fields.flatMap(field => {
    if (field.role !== "conditional" || picked.has(field.field)) return [field];
    if (policy.ignoreUnpickedConditionalFields) return [];
    return [
      field.onlyWhenPicked ? { ...field, role: "cosmetic" as const } : field,
    ];
  });
  const scoped: SelectedSourceVariantMatchingPolicy =
    fields.length === policy.fields.length &&
    fields.every((field, index) => field === policy.fields[index])
      ? policy
      : { ...policy, version: `${policy.version}+picked(${pickedKey})`, fields };
  if (!byPickedKey) {
    byPickedKey = new Map();
    optionScopedPolicies.set(policy, byPickedKey);
  }
  byPickedKey.set(pickedKey, scoped);
  return scoped;
}
