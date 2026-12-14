// ─────────────────────────────────────────────────────────────────────────────
// Procedural music prelude. Everything lives inside the built IIFE; the only
// side effect the package performs outside it is registering its music source.
//
// The package synthesizes its own soundtrack with Web Audio. It ships no audio
// files: a seeded generator turns the Music DJ's intent (or Game Mode's scene)
// into chords, bass, percussion and a sparse melody, and changes reach the
// running graph through short gain ramps instead of restarts.
// ─────────────────────────────────────────────────────────────────────────────
const PM = {};

/** Deterministic 32-bit string hash (FNV-1a). */
PM.hashStr = (value) => {
  let hash = 0x811c9dc5;
  const text = String(value);
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** mulberry32: a small deterministic PRNG returning [0, 1). */
PM.rng = (seed) => {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

PM.clamp = (value, minimum, maximum) => (value < minimum ? minimum : value > maximum ? maximum : value);

/** A number from a value the model wrote, or `fallback` when it is not finite. */
PM.number = (value, fallback) => {
  const number = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(number) ? number : fallback;
};

/** MIDI note to hertz, tuned to A4 = 440. */
PM.frequency = (note) => 440 * Math.pow(2, (note - 69) / 12);
