// Regenerates artwork/agent-covers/procedural-music.png (512x512 catalog cover).
// Deterministic: draws a 64x64 equalizer-and-wave motif and upscales it x8 with
// nearest-neighbor. Run manually: node packages/procedural-music/build/cover.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Raster } from "./png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "../../../artwork/agent-covers/procedural-music.png");

const S = 64;
const SCALE = 8;
const art = new Raster(S, S);

const rng = (() => {
  let a = 0x0b5eed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

// Deep night gradient with a faint star field.
for (let y = 0; y < S; y++) {
  const t = y / (S - 1);
  const r = Math.round(18 + 26 * t);
  const g = Math.round(14 + 12 * t);
  const b = Math.round(40 + 48 * t);
  const hex = `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
  for (let x = 0; x < S; x++) art.px(x, y, hex);
}
for (let star = 0; star < 46; star++) {
  const x = Math.floor(rng() * S);
  const y = Math.floor(rng() * 26);
  art.px(x, y, rng() < 0.3 ? "#c7b8ff" : "#5b4f86");
}

// Equalizer bars rising from the floor, tallest in the middle.
const bars = [8, 14, 22, 30, 40, 48, 52, 44, 50, 40, 30, 24, 16, 10];
const barColors = ["#7c5cff", "#9d7bff", "#c4a5ff"];
for (let index = 0; index < bars.length; index++) {
  const x = 4 + index * 4;
  const height = bars[index];
  for (let y = S - 6 - height; y < S - 6; y++) {
    const color = y < S - 6 - height + 3 ? "#f1e9ff" : barColors[Math.min(2, Math.floor((y - (S - 6 - height)) / 8))];
    art.rect(x, y, 3, 1, color);
  }
}

// A soft wave line across the bars.
for (let x = 2; x < S - 2; x++) {
  const y = Math.round(32 + Math.sin((x / S) * Math.PI * 3) * 9 + Math.sin(x / 3.1) * 1.2);
  art.px(x, y, "#ffd166");
  art.px(x, y + 1, "#6b5a2a");
}

// Ground line and frame.
art.rect(0, S - 6, S, 1, "#2b2140");
art.rect(0, 0, S, 2, "#0d0a18");
art.rect(0, S - 2, S, 2, "#0d0a18");
art.rect(0, 0, 2, S, "#0d0a18");
art.rect(S - 2, 0, 2, S, "#0d0a18");

// Upscale x8.
const big = new Raster(S * SCALE, S * SCALE);
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const hex = `#${art.data[i].toString(16).padStart(2, "0")}${art.data[i + 1].toString(16).padStart(2, "0")}${art.data[i + 2].toString(16).padStart(2, "0")}`;
    big.rect(x * SCALE, y * SCALE, SCALE, SCALE, hex);
  }
}

writeFileSync(outPath, big.toPng());
console.log(`wrote ${outPath}`);
