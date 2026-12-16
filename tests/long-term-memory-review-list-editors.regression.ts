// Focused regression for the Review keyword add box: what typed text adds, and when it is refused.
import assert from "node:assert/strict";
import { parseKeywordInput } from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/review/keyword-input.ts";

assert.deepEqual(parseKeywordInput("lighthouse, key ,", []), { add: ["lighthouse", "key"] });
assert.deepEqual(parseKeywordInput("Lighthouse, harbor", ["lighthouse"]), { add: ["harbor"] }, "a repeat is not added");
assert.deepEqual(parseKeywordInput("a, a", []), { add: ["a"] }, "a repeat in one entry is added once");
assert.deepEqual(parseKeywordInput("   ", ["a"]), { add: [] }, "blank text adds nothing");
assert.deepEqual(parseKeywordInput("x".repeat(81), []), { error: "tooLong" });
assert.deepEqual(parseKeywordInput("x".repeat(80), []), { add: ["x".repeat(80)] });

const thirty = Array.from({ length: 30 }, (_, index) => `keyword-${index}`);
assert.deepEqual(parseKeywordInput("one-more", thirty), { error: "limit" });
assert.deepEqual(parseKeywordInput("keyword-3", thirty), { add: [] }, "a repeat at the limit is fine");
assert.deepEqual(parseKeywordInput("one-more", thirty.slice(1)), { add: ["one-more"] });

console.log("long-term-memory review list editors regression OK");
