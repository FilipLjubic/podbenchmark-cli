import { z } from "zod";

const blankSchema = z.union([z.null(), z.literal(""), z.strictObject({})]);

/**
 * The fields a caller really sent. Models and no-code clients fill the ones
 * they don't use with "", null or {}, which counts as not sent.
 */
export function sentFields<Value>(
  fields: Readonly<Record<string, Value>>
): Record<string, Value> {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([, field]) => !blankSchema.safeParse(field).success
    )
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
