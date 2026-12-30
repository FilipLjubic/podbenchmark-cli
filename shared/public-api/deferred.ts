import type { z } from "zod";

/** Builds a value the first time it is asked for, then keeps it. */
/* @__NO_SIDE_EFFECTS__ */
export function once<Value>(build: () => Value): () => Value {
  let built: { readonly value: Value } | undefined;
  return () => (built ??= { value: build() }).value;
}

function hasKey<Value extends object>(
  value: Value,
  key: PropertyKey
): key is keyof Value {
  return key in value;
}

/**
 * A tool's schema, built the first time it is read. A request uses one tool,
 * and building the schemas of all of them was most of a cold Worker's start.
 * Never put one inside another schema: zod keeps descriptions by identity, and
 * this is not the schema it stands for. Share the `once` builder instead.
 */
/* @__NO_SIDE_EFFECTS__ */
export function deferredSchema<Schema extends z.ZodType>(
  build: () => Schema
): Schema {
  const schema = once(build);
  return new Proxy(Object.create(null), {
    get: (_target, key) => {
      const built = schema();
      return hasKey(built, key) ? built[key] : undefined;
    },
    has: (_target, key) => hasKey(schema(), key),
  });
}
