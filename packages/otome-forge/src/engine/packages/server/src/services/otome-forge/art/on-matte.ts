// Otome Hearth: a see-through face reference laid on its look's matte (#2669)
// A face is an edit of his look that keeps the look's background, and its cut-out clears the backdrop colour it finds
// at the picture's border. An image model may return a look already cut out (GPT Image 2.5 did, for a Wardrobe
// costume); under its transparent pixels it keeps the dark backdrop it painted. An edit model that reads only the
// colours then paints the face on that backdrop, and the cut-out takes black for the matte: it leaves the glow as a
// half-transparent halo and clears his dark clothes. So a see-through reference goes to the edit laid on the look's
// flat chroma matte, as a look painted opaque already is.
// ponytail: reads only 8-bit, non-interlaced RGB, RGBA and grey-with-alpha PNGs, which is what image models and the Engine's
// cut-outs write; anything else (a palette PNG with a transparent colour, a 16-bit PNG, WebP or AVIF with alpha) is sent
// as it is. The upgrade path is the Engine flattening an edit's references itself, with sharp.
import { deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** The 8-bit RGBA pixels of a PNG this file reads, or null for any other picture. */
export function readRgba(png: Buffer, includeRgb = false): { width: number; height: number; rgba: Buffer } | null {
  if (png.length < 33 || !png.subarray(0, 8).equals(SIGNATURE) || png.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const [depth, colour, , , interlace] = png.subarray(24, 29);
  const channels = colour === 6 ? 4 : colour === 4 ? 2 : includeRgb && colour === 2 ? 3 : 0;
  if (depth !== 8 || !channels || interlace !== 0 || !width || !height) return null;
  // Bound both the decoded image and inflation before allocating from the file's dimensions.
  if (width * height > 4096 * 4096) return null;
  const parts: Buffer[] = [];
  let ended = false;
  for (let at = 8; at + 8 <= png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    if (at + 12 + length > png.length) return null;
    if (type === "IDAT" && length) parts.push(png.subarray(at + 8, at + 8 + length));
    if (type === "IEND") {
      ended = true;
      break;
    }
    at += 12 + length;
  }
  if (!ended || !parts.length) return null;
  const stride = width * channels;
  const expected = height * (stride + 1);
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: expected });
  if (raw.length !== expected) return null;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels]! : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const corner = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      } else if (filter !== 0) return null;
      pixels[y * stride + x] = (line[x]! + predicted) & 0xff;
    }
  }
  if (channels === 4) return { width, height, rgba: pixels };
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (channels === 3) {
      rgba[i * 4] = pixels[i * 3]!;
      rgba[i * 4 + 1] = pixels[i * 3 + 1]!;
      rgba[i * 4 + 2] = pixels[i * 3 + 2]!;
      rgba[i * 4 + 3] = 255;
      continue;
    }
    rgba.fill(pixels[i * 2]!, i * 4, i * 4 + 3);
    rgba[i * 4 + 3] = pixels[i * 2 + 1]!;
  }
  return { width, height, rgba };
}

/**
 * The reference `dataUrl` laid on the flat colour `hex` (as "FF00FF") when it is a PNG with any see-through pixel, as
 * an opaque PNG data URL; anything else comes back as it was.
 */
export function onMatte(dataUrl: string, hex: string): string {
  const match = /^data:image\/png;base64,(.+)$/u.exec(dataUrl);
  if (!match) return dataUrl;
  let picture: ReturnType<typeof readRgba>;
  try {
    picture = readRgba(Buffer.from(match[1]!, "base64"));
  } catch {
    return dataUrl;
  }
  if (!picture) return dataUrl;
  const { width, height, rgba } = picture;
  let seeThrough = false;
  for (let i = 3; i < rgba.length && !seeThrough; i += 4) seeThrough = rgba[i]! < 255;
  if (!seeThrough) return dataUrl;
  const matte = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const lines = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = y * (width * 3 + 1) + 1 + x * 3;
      const alpha = rgba[from + 3]! / 255;
      for (let c = 0; c < 3; c++) lines[to + c] = Math.round(rgba[from + c]! * alpha + matte[c]! * (1 - alpha));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const png = Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(lines)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}
