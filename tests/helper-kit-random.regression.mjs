// The helper kit's random numbers and bytes keep node:crypto's ranges and output shapes, and every result is equally
// likely.
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomHex, randomInt } from "../sources/helper-kit/random.ts";

test("randomInt stays within [0, max)", () => {
  for (const max of [1, 2, 3, 36, 2 ** 32 + 1, 2 ** 48 - 1]) {
    for (let draw = 0; draw < 2000; draw += 1) {
      const value = randomInt(max);
      assert.ok(Number.isSafeInteger(value) && value >= 0 && value < max, `${value} for max ${max}`);
    }
  }
});

test("randomInt draws every value equally often", () => {
  const counts = new Array(36).fill(0);
  const perValue = 1000;
  for (let draw = 0; draw < counts.length * perValue; draw += 1) counts[randomInt(counts.length)] += 1;
  for (const count of counts) assert.ok(Math.abs(count - perValue) < perValue / 5, `${count} of ${perValue}`);

  // 3 * 2 ** 46 does not divide the 48-bit draw, so a plain remainder would give the first third twice the others' share.
  const max = 3 * 2 ** 46;
  const thirds = [0, 0, 0];
  const perThird = 3000;
  for (let draw = 0; draw < 3 * perThird; draw += 1) thirds[Math.floor(randomInt(max) / 2 ** 46)] += 1;
  for (const count of thirds) assert.ok(Math.abs(count - perThird) < perThird / 10, `${count} of ${perThird}`);
});

test("randomInt refuses a max that is not a whole number from 1 to 2 ** 48 - 1", () => {
  for (const max of [0, -1, 1.5, Number.NaN, Infinity, 2 ** 48, 2 ** 53, "3", undefined, null]) {
    assert.throws(() => randomInt(max), RangeError, String(max));
  }
});

test("randomHex gives two lowercase hex characters a byte", () => {
  for (const byteCount of [0, 1, 4, 32]) assert.match(randomHex(byteCount), new RegExp(`^[0-9a-f]{${byteCount * 2}}$`));
  assert.equal(new Set(randomHex(4096)).size, 16);
  assert.notEqual(randomHex(16), randomHex(16));
});
