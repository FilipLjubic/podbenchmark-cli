import type { z } from "zod";
import type { JsonValue } from "./failure";

type Issue = z.core.$ZodIssue;

function unknownFields(issues: readonly Issue[]): [PropertyKey[], string][] {
  return issues.flatMap(issue => {
    if (issue.code === "unrecognized_keys")
      return issue.keys.map((key): [PropertyKey[], string] => [
        issue.path,
        key,
      ]);
    if (issue.code !== "invalid_union") return [];
    return issue.errors.flatMap(branch =>
      branch.every(({ code }) => code === "unrecognized_keys")
        ? unknownFields(branch).map(([path, key]): [PropertyKey[], string] => [
            [...issue.path, ...path],
            key,
          ])
        : []
    );
  });
}

function without(
  value: JsonValue,
  path: readonly PropertyKey[],
  field: string
): JsonValue {
  const [head, ...rest] = path;
  if (Array.isArray(value))
    return value.map((entry, index) =>
      index === head ? without(entry, rest, field) : entry
    );
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      if (head === undefined) return key === field ? [] : [[key, entry]];
      return [[key, key === head ? without(entry, rest, field) : entry]];
    })
  );
}

/**
 * Reads an answer from a service that may be newer than this CLI: fields added
 * since this version was published are ignored instead of refused.
 */
export function parseKnown<S extends z.ZodType>(schema: S, reply: JsonValue) {
  let known = reply;
  let parsed = schema.safeParse(known);
  while (!parsed.success) {
    const extra = unknownFields(parsed.error.issues);
    if (extra.length === 0) break;
    known = extra.reduce((value, [path, key]) => without(value, path, key), known);
    parsed = schema.safeParse(known);
  }
  return parsed;
}
