/**
 * The value a Map holds for `key`, made and stored by `create` the first time
 * the key is asked for. It replaces `if (!map.has(key)) map.set(key, ...)`
 * followed by `map.get(key)!`, where the assertion stood in for a check the
 * compiler could not see. Stored values must not be `undefined`: that reads as
 * "not there yet" and is made again.
 */
export function getOrCreate<Key, Value extends NonNullable<unknown> | null>(
  map: Map<Key, Value>,
  key: Key,
  create: () => NoInfer<Value>
): Value {
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const created = create();
  map.set(key, created);
  return created;
}
