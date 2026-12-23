import { crc32, deflateSync } from "node:zlib";

/** A full-body look on a green matte, its clean silhouette, or an unusable cleanup result. */
export function lookPng(clean: boolean | "specks" | "empty" | "faint" | "head"): Buffer {
  const width = 32;
  const height = 48;
  const rows = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = y * (1 + width * 4) + 1 + x * 4;
      if (clean === "empty" || clean === "specks") {
        if (clean === "specks" && ((x === 0 && y === 0) || (x === width - 1 && y === height - 1)))
          rows[offset + 3] = 255;
        continue;
      }
      if (clean === "head" && y >= 11) continue;
      const subject =
        (y < 11 && x >= 10 && x < 22) ||
        (y >= 11 && y < 30 && x >= 7 && x < 25) ||
        (y >= 15 && y < 29 && x >= 3 && x < 29) ||
        (y >= 30 && ((x >= 8 && x < 14) || (x >= 18 && x < 24)));
      rows.set(subject ? [90, 80, 160, clean === "faint" ? 1 : 255] : [0, 255, 0, clean ? 0 : 255], offset);
    }
  }
  const chunk = (kind: string, bytes: Buffer) => {
    const name = Buffer.from(kind);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(bytes.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
    return Buffer.concat([size, name, bytes, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
