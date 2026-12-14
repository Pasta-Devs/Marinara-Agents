// Regenerates store/banners/procedural-music.webp (2400x900 store banner).
// Deterministic art: a night sky over an equalizer skyline and a wave line,
// drawn at 600x225 and upscaled x4 for the store's pixel-art look. WebP needs
// Chromium's canvas, so unlike cover.mjs this one launches the Playwright
// browser. Run manually: node packages/procedural-music/build/banner.mjs
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { Raster } from "./png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "../../../store/banners/procedural-music.webp");

const W = 600;
const H = 225;
const SCALE = 4;
const FLOOR = H - 18;
const art = new Raster(W, H);

const rng = (() => {
  let a = 0x0b5eed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

const mix = (from, to, t) => {
  const channel = (shift) => Math.round(from[shift] + (to[shift] - from[shift]) * t);
  return `#${channel(0).toString(16).padStart(2, "0")}${channel(1).toString(16).padStart(2, "0")}${channel(2).toString(16).padStart(2, "0")}`;
};
const hex = (value) => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];

// Night gradient, warmer toward the horizon.
const top = hex("#0d0a18");
const horizon = hex("#2b2140");
for (let y = 0; y < H; y++) {
  const t = Math.min(1, y / (H * 0.75));
  const color = mix(top, horizon, t * t);
  for (let x = 0; x < W; x++) art.px(x, y, color);
}

// Stars, denser high up.
for (let star = 0; star < 220; star++) {
  const x = Math.floor(rng() * W);
  const y = Math.floor(rng() * H * 0.62);
  const roll = rng();
  art.px(x, y, roll < 0.12 ? "#f1e9ff" : roll < 0.4 ? "#c7b8ff" : "#5b4f86");
}

// Sound rings behind the middle: concentric circles fading into the sky.
const rings = [
  [128, 96, 132, 0.05],
  [128, 96, 108, 0.08],
  [128, 96, 84, 0.12],
];
for (const [cx, cy, radius, t] of rings) {
  const color = mix(top, hex("#7c5cff"), t);
  for (let angle = 0; angle < 360; angle += 0.4) {
    const rad = (angle * Math.PI) / 180;
    art.px(Math.round(cx + Math.cos(rad) * radius), Math.round(cy + Math.sin(rad) * radius * 0.72), color);
  }
}

// Equalizer skyline: 46 bars of varying height, tallest left of center.
const barColors = ["#3a2a66", "#7c5cff", "#9d7bff", "#c4a5ff"];
for (let index = 0; index < 46; index++) {
  const x = 8 + index * 13;
  const wave = Math.sin(index * 0.55) * 0.45 + Math.sin(index * 0.17 + 1.4) * 0.35;
  const height = Math.round(26 + (wave + 1) * 44 + rng() * 18);
  for (let y = FLOOR - height; y < FLOOR; y++) {
    const t = (y - (FLOOR - height)) / height;
    const color = t < 0.08 ? "#f1e9ff" : barColors[1 + Math.min(2, Math.floor(t * 2.6))];
    art.rect(x, y, 8, 1, color);
  }
}

// A wave line riding through the bars.
for (let x = 0; x < W; x++) {
  const y = Math.round(
    86 + Math.sin((x / W) * Math.PI * 4.2) * 26 + Math.sin(x / 11.3 + 0.8) * 5 + Math.sin(x / 3.7) * 1.4,
  );
  art.px(x, y, "#ffd166");
  art.px(x, y + 1, "#4a3d1e");
}

// Floor and frame.
art.rect(0, FLOOR, W, 2, "#150f26");
art.rect(0, FLOOR + 2, W, 1, "#3a2a66");
art.rect(0, 0, W, 3, "#0d0a18");
art.rect(0, H - 3, W, 3, "#0d0a18");
art.rect(0, 0, 3, H, "#0d0a18");
art.rect(W - 3, 0, 3, H, "#0d0a18");

// Upscale x4 and encode as WebP with Chromium's canvas.
const big = new Raster(W * SCALE, H * SCALE);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const color = `#${art.data[i].toString(16).padStart(2, "0")}${art.data[i + 1].toString(16).padStart(2, "0")}${art.data[i + 2].toString(16).padStart(2, "0")}`;
    big.rect(x * SCALE, y * SCALE, SCALE, SCALE, color);
  }
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(
    async ({ base64, width, height }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.85);
    },
    { base64: big.toPng().toString("base64"), width: big.w, height: big.h },
  );
  await writeFile(outPath, Buffer.from(dataUrl.split(",")[1], "base64"));
} finally {
  await browser.close();
}
console.log(`wrote ${outPath}`);
