import assert from "node:assert/strict";

/**
 * What a small window's prompt keeps of each of `texts`, in the prompt's order, after checking that it is the `whole`
 * prompt but for their ends (or, with `keep` "end", their beginnings).
 *
 * @param {string} whole
 * @param {string} small
 * @param {readonly string[]} texts
 * @param {"start" | "end"} [keep]
 * @returns {string[]}
 */
export function keptTexts(whole, small, texts, keep = "start") {
  const found = texts.map((text) => ({ text, at: whole.indexOf(text) })).sort((a, b) => a.at - b.at);
  let read = 0;
  let at = 0;
  return found.map(({ text, at: start }, index) => {
    assert.ok(start >= read, `the whole prompt carries ${text.slice(0, 20)}`);
    const before = whole.slice(read, start);
    assert.equal(small.slice(at, at + before.length), before, "nothing else changes");
    read = start + text.length;
    at += before.length;
    const after = whole.slice(read, found[index + 1]?.at);
    const end = after ? small.indexOf(after, at) : small.length;
    const kept = small.slice(at, end);
    assert.ok(end >= at && (keep === "start" ? text.startsWith(kept) : text.endsWith(kept)), "only that end goes");
    at = end;
    if (index === found.length - 1) assert.equal(small.slice(at), after, "nothing else changes");
    return kept;
  });
}
