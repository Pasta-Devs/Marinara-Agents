// Readers for values of unknown shape: stored settings and rows, request bodies, model answers. Packages import them as
// `@helper-kit/readers` instead of keeping their own copies, and ESLint warns on a package declaration of one of these
// names. The module imports nothing and uses only globals both the browser and Node have, so any bundle can carry it.

/** Whether `value` is an object that is neither null nor an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** `value` when it is a string, else `fallback` ("" when omitted). */
export function readString(value: unknown): string;
export function readString<F>(value: unknown, fallback: F): string | F;
export function readString(value: unknown, fallback: unknown = ""): unknown {
  return typeof value === "string" ? value : fallback;
}

/** `value` when it is a finite number, else `fallback` (null when omitted). A numeric string is not a number. */
export function readNumber(value: unknown): number | null;
export function readNumber<F>(value: unknown, fallback: F): number | F;
export function readNumber(value: unknown, fallback: unknown = null): unknown {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** The value the JSON text `value` holds, or null when `value` is not a string or not JSON. */
export function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** A record as it is, or the record a stored JSON string holds. Anything else reads as an empty record. */
export function parseRecord(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  const parsed = parseJson(value);
  return isRecord(parsed) ? parsed : {};
}

/** The non-empty strings of an array, or of the array a stored JSON string holds. Anything else reads as []. */
export function parseStringArray(value: unknown): string[] {
  const list = Array.isArray(value) ? value : parseJson(value);
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
}
