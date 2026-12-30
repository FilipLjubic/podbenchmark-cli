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

interface Unwanted {
  fields: Set<string>;
  children: Map<PropertyKey, Unwanted>;
}

const unwanted = (): Unwanted => ({ fields: new Set(), children: new Map() });

function unwantedTree(extra: readonly [PropertyKey[], string][]): Unwanted {
  const tree = unwanted();
  for (const [path, field] of extra) {
    let node = tree;
    for (const step of path) {
      let child = node.children.get(step);
      if (child === undefined) {
        child = unwanted();
        node.children.set(step, child);
      }
      node = child;
    }
    node.fields.add(field);
  }
  return tree;
}

function without(value: JsonValue, { fields, children }: Unwanted): JsonValue {
  if (Array.isArray(value))
    return value.map((entry, index) => {
      const child = children.get(index);
      return child ? without(entry, child) : entry;
    });
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      if (fields.has(key)) return [];
      const child = children.get(key);
      return [[key, child ? without(entry, child) : entry]];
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
    known = without(known, unwantedTree(extra));
    parsed = schema.safeParse(known);
  }
  return parsed;
}
