// Random numbers and bytes from the Web Crypto API, for code that would otherwise import them from node:crypto.
// Packages import them as `@helper-kit/random`. The module imports nothing and uses only globals both the browser and
// Node have, so any bundle can carry it.

const DRAW_RANGE = 2 ** 48;

/**
 * A uniform integer from 0 up to, not including, `max`, as node:crypto's `randomInt(max)` gives. `max` must be a safe
 * integer from 1 to 2 ** 48 - 1, Node's range; anything else throws a RangeError (Node throws a TypeError for a value
 * that is not a safe integer).
 */
export function randomInt(max: number): number {
  if (!Number.isSafeInteger(max) || max < 1 || max >= DRAW_RANGE) {
    throw new RangeError(`randomInt needs a whole number from 1 to 2 ** 48 - 1, not ${String(max)}.`);
  }
  // A 48-bit draw at or above the largest multiple of `max` is drawn again, so every result is equally likely.
  const limit = DRAW_RANGE - (DRAW_RANGE % max);
  const words = new Uint32Array(2);
  for (;;) {
    globalThis.crypto.getRandomValues(words);
    const draw = (words[0]! & 0xffff) * 2 ** 32 + words[1]!;
    if (draw < limit) return draw % max;
  }
}

/**
 * `byteCount` random bytes as lowercase hex, two characters a byte, as node:crypto's
 * `randomBytes(byteCount).toString("hex")` gives.
 * ponytail: getRandomValues fills at most 65,536 bytes a call and throws above that; the upgrade path is filling the
 * array in chunks.
 */
export function randomHex(byteCount: number): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(byteCount));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
