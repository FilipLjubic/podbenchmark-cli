import { z } from "zod";
import { SUPPLIER_IDS } from "../kernel/suppliers";
import { isObjectValue } from "../kernel/primitives";
import { isTextValue } from "../kernel/text";

type Issue = z.core.$ZodIssue;

let listFormat: Intl.ListFormat | undefined;
function listed(values: readonly string[]): string {
  listFormat ??= new Intl.ListFormat("en-GB", { type: "disjunction" });
  return listFormat.format(values);
}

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

function supplierProblem(value: SentValue): string {
  const name = isTextValue(value) ? value.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  const matches = SUPPLIER_IDS.filter(id => {
    if (Math.abs(id.length - name.length) > 1) return false;
    let at = 0;
    while (at < name.length && name[at] === id[at]) at++;
    return name.slice(at + 1) === id.slice(at + 1) ||
      name.slice(at + 1) === id.slice(at) || name.slice(at) === id.slice(at + 1);
  });
  const suggestion = matches.length ? ` Did you mean ${listed(matches)}?` : "";
  const reason = value === undefined ? " is required." : `: ${shown(value)} is not accepted.`;
  return `${reason}${suggestion} Use list_suppliers to find a supplier ID.`;
}

function problem(issue: Issue, input: SentValue): string {
  const value = valueAt(input, issue.path);
  const allowed = [...new Set(allowedValues(issue))];
  const field = issue.path.at(-1);
  if (field === "canonicalProductId" || field === "sellAlongside" || field === "similarTo")
    return " needs a product ID. Use search_products with the brand and model, then copy the ID it returns.";
  if (field === "country" && issue.code === "invalid_format")
    return " needs a country name or a two-letter code such as US or GB.";
  if (allowed.length === SUPPLIER_IDS.length && SUPPLIER_IDS.every(id => allowed.includes(id)))
    return supplierProblem(value);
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

const UNKNOWN_KEY_HINTS = new Map<string, readonly string[]>([
  ["product", ["canonicalProductId"]],
  ["canonicalid", ["canonicalProductId"]],
  ["productid", ["canonicalProductId"]],
  ["destination", ["destinations"]],
  ["supplier", ["suppliers", "supplierId", "currentSupplier"]],
  ["supplierid", ["suppliers", "supplier", "currentSupplier"]],
  ["size", ["sizes", "choices"]],
  ["color", ["colors", "choices"]],
  ["colour", ["colors", "choices"]],
]);

function keyHints(
  keys: readonly string[],
  fields: readonly string[] | undefined
): string {
  if (!fields?.length) return "";
  const available = new Set(fields);
  const hints: string[] = [];
  for (const key of keys) {
    const candidates = UNKNOWN_KEY_HINTS.get(key.toLowerCase());
    const target = candidates?.find(
      candidate => candidate !== key && available.has(candidate)
    );
    if (target) hints.push(`${target} instead of ${shown(key)}`);
  }
  return hints.length > 0 ? ` Use ${listed(hints)}.` : "";
}

/**
 * What is wrong with a request and what to send instead, from the issue itself:
 * the Worker build carries no zod language file, so `issue.message` is only
 * "Invalid input" there.
 */
export function describeInputIssues(
  error: Pick<z.ZodError, "issues">,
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
        const keys = issue.keys.slice(0, 5);
        const hint = where ? "" : keyHints(keys, options.fields);
        const takes =
          options.fields?.length && !where ? ` This takes ${listed(options.fields)}.` : "";
        return `Unknown field ${keys.map(shown).join(", ")}${where}.${hint}${takes}`;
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
