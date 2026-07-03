// Pure helpers for the memory-maintenance edge function.
//
// T12 (Phase 2 brief): these are the unit-testable parts of the edge function's
// own logic — input validation (UUID, date format) and dry-run resolution.
// The I/O wiring (HTTP handler, Supabase calls) lives in ./index.ts.
//
// Zero external imports: no fetch, no Supabase, no env. Safe to run with
// `deno test --no-config` without any flags.

/**
 * Strict UUID v4 validation: 8-4-4-4-12 hex digits.
 * Returns false for empty strings, partial UUIDs, or non-hex content.
 */
export function isValidUUID(s: unknown): boolean {
  if (typeof s !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
}

/**
 * Check whether a string parses as a valid date via the Date constructor.
 * Accepts: YYYY-MM-DD, full ISO-8601 timestamps, or any Date-parseable string.
 * Returns false for obviously garbage input (empty string, random letters, etc.)
 * without distinguishing specific formats — the Date constructor is lenient.
 */
export function isValidDate(s: unknown): boolean {
  if (typeof s !== "string") return false;
  const d = new Date(s.trim());
  return !Number.isNaN(d.getTime());
}

/**
 * Resolve the `date` field from the invoke body. Returns the date-portion
 * (YYYY-MM-DD) of a valid ISO string, or null when the input is absent or
 * invalid. Pure: same input always gives same output.
 */
export function resolveDate(dateRaw: unknown): string | null {
  if (typeof dateRaw !== "string") return null;
  const trimmed = dateRaw.trim();
  if (!trimmed) return null;
  if (!isValidDate(trimmed)) return null;
  // Slice to YYYY-MM-DD regardless of whether a full timestamp was passed.
  return trimmed.slice(0, 10);
}

/**
 * Resolve the dry_run flag from body + URL params.
 * Body flag wins over URL flag (both can coexist; body is the explicit call-sites).
 * URL param wins over absence of both.
 * Returns false when neither source provides a true-ish value.
 */
export function resolveDryRun(body: unknown, urlDryRun: string | null): boolean {
  if (body === true) return true;
  if (urlDryRun === "1" || urlDryRun === "true") return true;
  return false;
}

/**
 * Validate the invoke body. Returns an error string on the first validation
 * failure, or null if the body is well-formed enough to proceed.
 *
 * The function does NOT check whether the user actually exists — that check
 * belongs in RLS / the write path, not in the invoke validator.
 */
export function validateInvokeBody(body: unknown): string | null {
  if (body === null || body === undefined) return "body must not be null";
  if (typeof body !== "object") return "body must be an object";
  const b = body as Record<string, unknown>;

  const userId = typeof b.user_id === "string" ? b.user_id.trim() : "";
  if (!userId) return "missing user_id";
  if (!isValidUUID(userId)) return "user_id must be a UUID";

  // date is optional — if absent or invalid we default to today.
  return null;
}

/**
 * Extract the URL dry_run param from a Request URL string.
 * Returns null when the param is absent or has no value.
 */
export function getUrlDryRun(reqUrl: string): string | null {
  try {
    const url = new URL(reqUrl);
    return url.searchParams.get("dry_run");
  } catch {
    return null;
  }
}