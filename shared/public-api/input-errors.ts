import { z } from "zod";
import { isObjectValue } from "../kernel/primitives";
import { isTextValue } from "../kernel/text";

type Issue = z.core.$ZodIssue;

const listFormat = new Intl.ListFormat("en-GB", { type: "disjunction" });
const listed = (values: readonly string[]) => listFormat.format(values);

const TYPE_WORDS = new Map([
  ["number", "a number"],
  ["int", "a whole number"],
  ["string", "text"],
  ["boolean", "true or false"],
  ["array", "a list"],
  ["object", "an object"],
  ["record", "an object"],
]);
const typeWords = (expected: string) => TYPE_WORDS.get(expected) ?? expected;

const DEFAULT_MESSAGE =
  /^(?:Invalid|Too (?:big|small)|Unrecognized key|Expected)/;

export type SentValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | SentValue[]
  | { [field: string]: SentValue };

/** Reads whatever a caller sent, for `describeInputIssues`. */
export const sentValueSchema: z.ZodType<SentValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.nan(),
    z.boolean(),
    z.null(),
    z.undefined(),
    z.array(sentValueSchema),
    z.record(z.string(), sentValueSchema),
  ]).catch(undefined)
);

function valueAt(input: SentValue, path: readonly PropertyKey[]): SentValue {
  let value = input;
  for (const key of path) {
    if (!isObjectValue(value)) return undefined;
    value = new Map(Object.entries(value)).get(String(key));
  }
  return value;
}

function shown(value: SentValue): string {
  const text = JSON.stringify(value) ?? "This value";
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

function allowedValues(issue: Issue): string[] {
  if (issue.code === "invalid_value") return issue.values.map(String);
  if (issue.code === "invalid_union")
    return issue.errors.flatMap(branch => branch.flatMap(allowedValues));
  if (issue.code === "invalid_key") return issue.issues.flatMap(allowedValues);
  return [];
}

function overLimit(
  issue: Extract<Issue, { code: "too_big" }>,
  value: SentValue
): string {
  if (Array.isArray(value))
    return `: ${value.length} sent, the most in one call is ${issue.maximum}. Send the rest in another call.`;
  if (isTextValue(value))
    return `: ${value.length} characters, the most is ${issue.maximum}.`;
  return issue.inclusive === false
    ? `: ${shown(value)} is too high. It must be below ${issue.maximum}.`
    : `: ${shown(value)} is too high. The most is ${issue.maximum}.`;
}

function underLimit(
  issue: Extract<Issue, { code: "too_small" }>,
  value: SentValue
): string {
  if (Array.isArray(value)) return `: send at least ${issue.minimum}.`;
  if (isTextValue(value))
    return `: ${value.length} characters, the least is ${issue.minimum}.`;
  return issue.inclusive === false
    ? `: ${shown(value)} is too low. It must be above ${issue.minimum}.`
    : `: ${shown(value)} is too low. The least is ${issue.minimum}.`;
}

function problem(issue: Issue, input: SentValue): string {
  const value = valueAt(input, issue.path);
  const allowed = [...new Set(allowedValues(issue))];
  const use = allowed.length > 0 ? ` Use ${listed(allowed)}.` : "";
  if (issue.code === "invalid_key")
    return `: ${shown(String(issue.path.at(-1)))} is not accepted.${use}`;
  if (value === undefined && issue.code !== "custom")
    return issue.code === "invalid_type"
      ? ` is required (${typeWords(issue.expected)}).`
      : ` is required.${use}`;
  if (issue.code === "too_big") return overLimit(issue, value);
  if (issue.code === "too_small") return underLimit(issue, value);
  if (issue.code === "invalid_type")
    return `: ${shown(value)} is not ${typeWords(issue.expected)}.`;
  return `: ${shown(value)} is not accepted.${use}`;
}

/** The top-level field names an input schema takes. */
export function inputFieldNames(schema: z.ZodType): readonly string[] {
  if (schema instanceof z.ZodObject) return Object.keys(schema.shape);
  if (schema instanceof z.ZodPipe && schema.in instanceof z.ZodType)
    return inputFieldNames(
      schema.in instanceof z.ZodTransform && schema.out instanceof z.ZodType
        ? schema.out
        : schema.in
    );
  return [];
}

/**
 * What is wrong with a request and what to send instead, from the issue itself:
 * the Worker build carries no zod language file, so `issue.message` is only
 * "Invalid input" there.
 */
export function describeInputIssues(
  error: z.ZodError,
  input: SentValue,
  options: {
    fields?: readonly string[];
    name?: (path: readonly PropertyKey[]) => string;
  } = {}
): string {
  const name = options.name ?? (path => path.map(String).join("."));
  return error.issues
    .slice(0, 5)
    .map(issue => {
      if (issue.code === "unrecognized_keys") {
        const where = issue.path.length ? ` in ${name(issue.path)}` : "";
        const takes =
          options.fields?.length && !where ? ` This takes ${listed(options.fields)}.` : "";
        return `Unknown field ${issue.keys.map(key => `"${key}"`).join(", ")}${where}.${takes}`;
      }
      if (issue.code === "custom" || !DEFAULT_MESSAGE.test(issue.message))
        return issue.path.length
          ? `${name(issue.path)}: ${issue.message}`
          : issue.message;
      const path = issue.code === "invalid_key" ? issue.path.slice(0, -1) : issue.path;
      return path.length ? `${name(path)}${problem(issue, input)}` : "The request must be a JSON object.";
    })
    .join(" ");
}
