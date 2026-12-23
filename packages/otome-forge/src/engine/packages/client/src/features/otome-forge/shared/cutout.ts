// Both the gallery and the temporary Wardrobe preview get PNGs from the same cleanup endpoint.
type Raster = { width: number; height: number; rgba: Uint8Array | Uint8ClampedArray };

/** A successful cleanup can leave just a few specks, or a head with the entire outfit missing (#3081). */
export function usableCutout(cut: Raster, source?: Raster | null): boolean {
  const { width, height, rgba } = cut;
  if (source && (source.width !== width || source.height !== height)) return false;
  let visible = 0;
  let clear = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i]! >= 32) visible++;
    else clear++;
  }
  // Leave room for small and deliberately translucent figures, but reject dust and an intact opaque backdrop.
  if (visible < width * height * 0.01 || clear < width * height * 0.0025) return false;
  if (!source) return true;

  // Only estimate the figure on a flat, bright chroma backdrop. Transparent art and scenes have no reliable key.
  const pixels = source.rgba;
  const r = pixels[0]!,
    g = pixels[1]!,
    b = pixels[2]!;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 120) return true;
  const distance = (i: number) =>
    Math.max(Math.abs(pixels[i]! - r), Math.abs(pixels[i + 1]! - g), Math.abs(pixels[i + 2]! - b));
  for (const i of [0, (width - 1) * 4, (height - 1) * width * 4, pixels.length - 4])
    if (pixels[i + 3]! < 245 || distance(i) > 24) return true;

  // Ignore edge blends. If even half the clearly different foreground disappeared, show the original instead.
  let subject = 0;
  let kept = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 245 || distance(i) < 80) continue;
    subject++;
    if (rgba[i + 3]! >= 32) kept++;
  }
  return !subject || kept * 2 > subject;
}
