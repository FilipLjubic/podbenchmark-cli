import { z } from "zod";
import { sentValueSchema, type SentValue } from "./input-errors";

const blankSchema = z.union([
  z.null(),
  z.undefined(),
  z.literal(""),
  z.strictObject({}),
]);

function withoutBlanks(value: SentValue): SentValue {
  if (Array.isArray(value)) return value.map(withoutBlanks);
  return typeof value === "object" && value !== null
    ? sentFields(value)
    : value;
}

/**
 * The fields a caller really sent, at every level. Models and no-code clients
 * fill the ones they don't use with "", null or {}, which counts as not sent.
 */
export function sentFields<Value>(
  fields: Readonly<Record<string, Value>>
): Record<string, SentValue> {
  return Object.fromEntries(
    Object.entries(fields)
      .map(
        ([name, field]) =>
          [name, withoutBlanks(sentValueSchema.parse(field))] as const
      )
      .filter(([, field]) => !blankSchema.safeParse(field).success)
  );
}

/** Checks a tool call's fields; `sent` is what the schema was given. */
export function parseToolFields<Input extends z.ZodType, Value>(
  schema: Input,
  fields: Readonly<Record<string, Value>>
) {
  const sent = sentFields(fields);
  return { ...schema.safeParse(sent), sent };
}
