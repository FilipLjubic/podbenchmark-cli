import { compareUtf8Bytes } from "./canonical-order.ts";
import { isBooleanValue, isNumberValue, isObjectValue } from "./primitives.ts";
import { sha256Hex } from "./sha256.ts";
import { isTextValue } from "./text.ts";

/** The JSON data an authority fingerprint accepts. */
export type StrictJsonValue =
  | null
  | boolean
  | number
  | string
  | StrictJsonArray
  | StrictJsonObject;

/** An ordered JSON array. */
export type StrictJsonArray = readonly StrictJsonValue[];

/** A JSON object; key order never affects its encoding. */
export type StrictJsonObject = { readonly [key: string]: StrictJsonValue };

/**
 * Names what a fingerprint covers. `domain` separates contracts that could
 * otherwise hash equal bases; bump `version` whenever the basis or its meaning
 * changes, so values minted under the old contract can never match.
 */
export type FingerprintContract = {
  readonly domain: string;
  readonly version: number;
};

/** A value strict canonical JSON cannot encode exactly, with its JSON path. */
export class StrictJsonError extends Error {
  readonly path: string;

  constructor(path: string, problem: string) {
    super(`Strict JSON rejects ${problem} at ${path}.`);
    this.name = "StrictJsonError";
    this.path = path;
  }
}

const DOMAIN_PATTERN = "[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*";
const DOMAIN = new RegExp(`^${DOMAIN_PATTERN}$`);

/**
 * `<domain>@<version>:sha256:<64 lowercase hex>`. Use it to admit persisted
 * authority fingerprints; compare the whole token, never a prefix.
 */
export const AUTHORITY_FINGERPRINT_PATTERN = new RegExp(
  `^(${DOMAIN_PATTERN})@([1-9][0-9]*):sha256:([0-9a-f]{64})$`
);

type PathSegment = string | number;

function formatPath(segments: readonly PathSegment[]): string {
  let path = "$";
  for (const segment of segments) {
    path += isNumberValue(segment)
      ? `[${segment}]`
      : `.${JSON.stringify(segment)}`;
  }
  return path;
}

function rejectAt(path: PathSegment[], problem: string): never {
  throw new StrictJsonError(formatPath(path), problem);
}

function describeNonJson(value: StrictJsonValue): string {
  const tag = Object.prototype.toString.call(value).slice(8, -1);
  switch (tag) {
    case "Undefined":
      return "undefined";
    case "BigInt":
      return "a bigint";
    case "Symbol":
      return "a symbol";
    default:
      return tag.endsWith("Function") ? "a function" : `a ${tag}`;
  }
}

function describeInstance(container: StrictJsonArray | StrictJsonObject): string {
  const name = Object.getPrototypeOf(container)?.constructor?.name;
  return isTextValue(name) && name.length > 0
    ? `a ${name} instance`
    : "an object with a custom prototype";
}

function isStrictJsonArray(
  value: StrictJsonArray | StrictJsonObject
): value is StrictJsonArray {
  return Array.isArray(value);
}

function readOwnMember(
  container: StrictJsonArray | StrictJsonObject,
  key: PathSegment,
  path: PathSegment[]
): StrictJsonValue {
  const descriptor = Object.getOwnPropertyDescriptor(container, key);
  if (descriptor === undefined) return rejectAt([...path, key], "an array hole");
  if (!("value" in descriptor)) {
    return rejectAt([...path, key], "an accessor property");
  }
  if (!descriptor.enumerable) {
    return rejectAt([...path, key], "a non-enumerable property");
  }
  return descriptor.value;
}

const UNESCAPED_TEXT = /^[ !#-[\]-~]*$/;

function encodeText(value: string): string {
  return UNESCAPED_TEXT.test(value) ? `"${value}"` : JSON.stringify(value);
}

function encodeNative(value: StrictJsonValue): string {
  return isTextValue(value) ? encodeText(value) : JSON.stringify(value);
}

function encodeArrayUnlessNative(
  value: StrictJsonArray,
  ancestors: (StrictJsonArray | StrictJsonObject)[],
  path: PathSegment[]
): string | null {
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    rejectAt(path, describeInstance(value));
  }
  if (Reflect.ownKeys(value).length !== value.length + 1) {
    rejectAt(path, "a sparse array or an array with extra properties");
  }
  let encoded = "";
  for (let index = 0; index < value.length; index += 1) {
    const element = readOwnMember(value, index, path);
    let reordered: string | null = null;
    if (!isTextValue(element)) {
      path.push(index);
      reordered = encodeValueUnlessNative(element, ancestors, path);
      path.pop();
    }
    if (encoded !== "") {
      encoded += `,${reordered ?? encodeNative(element)}`;
    } else if (reordered !== null) {
      const before = JSON.stringify(value.slice(0, index)).slice(0, -1);
      encoded = `${before}${index > 0 ? "," : ""}${reordered}`;
    }
  }
  return encoded === "" ? null : `${encoded}]`;
}

function isUtf8Ordered(keys: readonly string[]): boolean {
  let previous = "";
  for (const key of keys) {
    if (compareUtf8Bytes(previous, key) > 0) return false;
    previous = key;
  }
  return true;
}

function encodeObjectUnlessNative(
  value: StrictJsonObject,
  ancestors: (StrictJsonArray | StrictJsonObject)[],
  path: PathSegment[]
): string | null {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    rejectAt(path, describeInstance(value));
  }
  const keys: string[] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (!isTextValue(key)) rejectAt(path, "a symbol-keyed property");
    keys.push(key);
  }
  let isNative = isUtf8Ordered(keys);
  if (!isNative) keys.sort(compareUtf8Bytes);
  const members: [string, StrictJsonValue, string | null][] = [];
  for (const key of keys) {
    const member = readOwnMember(value, key, path);
    path.push(key);
    const reordered = encodeValueUnlessNative(member, ancestors, path);
    path.pop();
    if (reordered !== null) isNative = false;
    members.push([key, member, reordered]);
  }
  if (isNative) return null;
  let encoded = "{";
  let separator = "";
  for (const [key, member, reordered] of members) {
    encoded += `${separator}${encodeText(key)}:${reordered ?? encodeNative(member)}`;
    separator = ",";
  }
  return `${encoded}}`;
}

function encodeValueUnlessNative(
  value: StrictJsonValue,
  ancestors: (StrictJsonArray | StrictJsonObject)[],
  path: PathSegment[]
): string | null {
  if (value === null || isTextValue(value) || isBooleanValue(value)) return null;
  if (isNumberValue(value)) {
    if (!Number.isFinite(value)) rejectAt(path, `the number ${value}`);
    return null;
  }
  if (!isObjectValue(value)) return rejectAt(path, describeNonJson(value));
  if (ancestors.includes(value)) rejectAt(path, "a cycle");
  ancestors.push(value);
  const reordered = isStrictJsonArray(value)
    ? encodeArrayUnlessNative(value, ancestors, path)
    : encodeObjectUnlessNative(value, ancestors, path);
  ancestors.pop();
  return reordered;
}

/**
 * Canonical JSON for authority: object keys in UTF-8 byte order (PostgreSQL
 * `COLLATE "C"`), no whitespace, ECMAScript number and string encoding (as
 * RFC 8785, so `-0` encodes as `0`), and array order kept. Throws
 * `StrictJsonError` instead of dropping or coercing anything `JSON.stringify`
 * would: `undefined`, functions, symbols, bigints, non-finite numbers, holes,
 * accessors, non-enumerable or symbol keys, class instances (dates, maps,
 * sets) and cycles. Shared, acyclic references encode once per occurrence.
 * Sort set-like collections before passing them; arrays are ordered data.
 */
export function strictCanonicalJson(value: StrictJsonValue): string {
  return encodeValueUnlessNative(value, [], []) ?? encodeNative(value);
}

function contractHeader(contract: FingerprintContract): string {
  if (!DOMAIN.test(contract.domain)) {
    throw new Error(
      `Fingerprint domain ${JSON.stringify(contract.domain)} must be lowercase words joined by "-" or ".".`
    );
  }
  if (!Number.isSafeInteger(contract.version) || contract.version < 1) {
    throw new Error(
      `Fingerprint ${contract.domain} version must be a positive integer.`
    );
  }
  return `${contract.domain}@${contract.version}`;
}

/**
 * Full SHA-256 of the contract header and the value's strict canonical JSON,
 * as 64 lowercase hex digits: for file names and other places that carry the
 * contract elsewhere. Prefer `authorityFingerprint` when the value is stored.
 */
export function authorityDigest(
  contract: FingerprintContract,
  value: StrictJsonValue
): string {
  return sha256Hex(
    `${contractHeader(contract)}\n${strictCanonicalJson(value)}`
  );
}

/**
 * The authority fingerprint of `value` under `contract`:
 * `<domain>@<version>:sha256:<digest>`. Equal semantic input gives an equal
 * token; a different domain, version or basis gives a different one.
 */
export function authorityFingerprint(
  contract: FingerprintContract,
  value: StrictJsonValue
): string {
  const header = contractHeader(contract);
  return fingerprintToken(header, strictCanonicalJson(value));
}

/**
 * The token `authorityFingerprint` gives the value whose strict canonical JSON
 * is `canonicalJson`. The text is trusted, not checked: pass only output of
 * `strictCanonicalJson`, or `JSON.stringify` of plain data the caller has just
 * built with its keys in UTF-8 byte order and every leaf already checked.
 */
export function authorityFingerprintOfCanonicalJson(
  contract: FingerprintContract,
  canonicalJson: string
): string {
  return fingerprintToken(contractHeader(contract), canonicalJson);
}

function fingerprintToken(header: string, canonicalJson: string): string {
  return `${header}:sha256:${sha256Hex(`${header}\n${canonicalJson}`)}`;
}

/**
 * Reads a stored token's contract. Null for anything that is not a complete
 * authority fingerprint, including legacy short hashes; callers decide whether
 * a different domain or version is a mismatch or a named legacy path.
 */
export function parseAuthorityFingerprint(
  token: string
): { domain: string; version: number; digest: string } | null {
  const [, domain, versionText, digest] =
    AUTHORITY_FINGERPRINT_PATTERN.exec(token) ?? [];
  if (domain === undefined || digest === undefined) return null;
  const version = Number(versionText);
  if (!Number.isSafeInteger(version)) return null;
  return { domain, version, digest };
}
