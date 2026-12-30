/**
 * The public API's error contract without its Zod schemas, so the Worker's
 * edge can refuse a call or answer from cache without loading them.
 */
export const PUBLIC_ERROR_CODES = [
  "invalid_input",
  "not_found",
  "product_not_found",
  "invalid_option",
  "comparison_unavailable",
  "unavailable",
  "rate_limited",
] as const;
export type PublicErrorCode = (typeof PUBLIC_ERROR_CODES)[number];

export type PublicError = {
  ok: false;
  error: { code: PublicErrorCode; message: string; retryable: boolean };
};

/** Any tool's result as a client reads it: success with fields, or an error. */
export type PublicToolResult =
  | { ok: true; [field: string]: unknown }
  | PublicError;

/** HTTP status for each error code; clients read the body, not the status. */
export const PUBLIC_ERROR_STATUS: Record<PublicErrorCode, number> = {
  invalid_input: 400,
  not_found: 404,
  product_not_found: 404,
  invalid_option: 422,
  comparison_unavailable: 503,
  unavailable: 503,
  rate_limited: 429,
};

export function publicError(
  code: PublicErrorCode,
  message: string
): PublicError {
  return {
    ok: false,
    error: {
      code,
      message,
      retryable:
        code === "comparison_unavailable" ||
        code === "unavailable" ||
        code === "rate_limited",
    },
  };
}
