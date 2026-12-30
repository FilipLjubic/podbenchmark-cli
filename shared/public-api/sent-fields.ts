import { z } from "zod";
import {
  isBooleanValue,
  isNumberValue,
  isObjectValue,
} from "../kernel/primitives";
import { isTextValue } from "../kernel/text";
import { booleanInput, decimalInput } from "./input-values";
import type { SentValue } from "./input-errors";

type SentObject = { [field: string]: SentValue };
type RawFields<Value> = Readonly<Record<string, Value>>;

function inputOf(schema: z.core.$ZodType | undefined): z.core.$ZodType | undefined {
  if (schema instanceof z.ZodDefault || schema instanceof z.ZodOptional || schema instanceof z.ZodCatch)
    return inputOf(schema.unwrap());
  if (schema instanceof z.ZodPipe && schema.in instanceof z.ZodType)
    return inputOf(schema.in);
  return schema;
}

function fieldSchema(schema: z.core.$ZodType | undefined, key: string): z.core.$ZodType | undefined {
  const input = inputOf(schema);
  if (input instanceof z.ZodObject && Object.hasOwn(input.shape, key))
    return input.shape[key];
  if (input instanceof z.ZodRecord) return input.valueType;
  if (input instanceof z.ZodUnion) {
    for (const option of input.options) {
      const field = fieldSchema(option, key);
      if (field) return field;
    }
  }
  return undefined;
}

function itemSchema(schema: z.core.$ZodType | undefined): z.core.$ZodType | undefined {
  const input = inputOf(schema);
  return input instanceof z.ZodArray ? input.element : undefined;
}

const choiceKey = (text: string) => text.toLowerCase().replace(/[\s._-]+/g, "");

function textInput(schema: z.core.$ZodType, raw: string): string | number | boolean {
  const text = raw.trim();
  const input = inputOf(schema);
  if (input instanceof z.ZodNumber) return decimalInput(text);
  if (input instanceof z.ZodBoolean) return booleanInput(text);
  if (input instanceof z.ZodEnum) {
    const key = choiceKey(text);
    const matches = input.options.filter(isTextValue).filter(option => choiceKey(option) === key);
    if (matches.length === 1) return matches[0] ?? text;
  }
  return text;
}

function isPlainObject(value: unknown): value is RawFields<unknown> {
  if (!isObjectValue(value) || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwnEnumerableKey(value: SentObject): boolean {
  for (const key in value) {
    if (Object.hasOwn(value, key)) return true;
  }
  return false;
}

function isBlank(value: SentValue): boolean {
  if (value === null || value === undefined || value === "") return true;
  if (!isObjectValue(value) || Array.isArray(value)) return false;
  return !hasOwnEnumerableKey(value);
}

function setField(target: SentObject, name: string, value: SentValue): void {
  if (name === "__proto__") {
    Object.defineProperty(target, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return;
  }
  target[name] = value;
}

function stripObjectFields<Value>(
  fields: RawFields<Value>,
  active: Set<unknown> | null,
  schema?: z.core.$ZodType
) {
  const seen = active ?? new Set<unknown>();
  seen.add(fields);
  const out: SentObject = {};
  for (const name in fields) {
    if (!Object.hasOwn(fields, name)) continue;
    const cleaned = normalizeSentValue(fields[name], seen, fieldSchema(schema, name));
    if (!isBlank(cleaned)) setField(out, name, cleaned);
  }
  seen.delete(fields);
  return out;
}

function normalizeSentValue(
  value: unknown,
  active: Set<unknown> | null,
  schema?: z.core.$ZodType
): SentValue {
  if (value === null || value === undefined) return value;
  if (isTextValue(value)) return schema ? textInput(schema, value) : value;
  if (isBooleanValue(value)) return value;
  if (isNumberValue(value)) {
    return schema || Number.isFinite(value) || Number.isNaN(value) ? value : undefined;
  }
  if (!isObjectValue(value)) return undefined;

  if (active?.has(value)) return undefined;
  if (Array.isArray(value)) {
    const seen = active ?? new Set<unknown>();
    seen.add(value);
    const item = itemSchema(schema);
    const out = new Array<SentValue>(value.length);
    for (let i = 0; i < value.length; i += 1) {
      out[i] = normalizeSentValue(value[i], seen, item);
    }
    seen.delete(value);
    return out;
  }
  if (!isPlainObject(value)) return undefined;
  return stripObjectFields(value, active, schema);
}

/**
 * The fields a caller really sent, at every level. Models and no-code clients
 * fill the ones they don't use with "", null or {}, which counts as not sent.
 */
export function sentFields<Value>(
  fields: Readonly<Record<string, Value>>
): Record<string, SentValue> {
  return stripObjectFields(fields, null);
}

/** Checks a tool call's fields; `sent` is what the schema was given. */
export function parseToolFields<Input extends z.ZodType, Value>(
  schema: Input,
  fields: Readonly<Record<string, Value>>
) {
  const sent = stripObjectFields(fields, null, schema);
  return { ...schema.safeParse(sent), sent };
}
