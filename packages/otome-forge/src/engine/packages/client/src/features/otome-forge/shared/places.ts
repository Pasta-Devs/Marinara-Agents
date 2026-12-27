import type { PlaceArt } from "./api-types.js";

const slug = (name: string) =>
  name
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

/** Compare whole parts without dropping the building, rearranging words or shortening long names. */
export function placePartsKey(name: string): string | undefined {
  const parts = name.normalize("NFKC").split(/[,،、]/u);
  if (parts.length < 2) return undefined;
  const keys = parts.map(slug);
  return keys.every(Boolean) ? keys.sort().join(",") : undefined;
}

/** Keep the original world.places key. Only look for a reordered name when there is no exact record. */
export function placeKey(name: string, places?: Record<string, PlaceArt>): string {
  const key = slug(name).slice(0, 80).replace(/-+$/, "") || "place";
  if (!places || Object.hasOwn(places, key)) return key;
  const parts = placePartsKey(name);
  if (!parts) return key;
  // Older saves can have several orderings. Prefer one with a picture, just as the reader does.
  let fallback: string | undefined;
  for (const [saved, place] of Object.entries(places)) {
    if (placePartsKey(place.name) !== parts) continue;
    if (place.art?.url) return saved;
    fallback ??= saved;
  }
  return fallback ?? key;
}

export function samePlace(a: string, b: string): boolean {
  if (placeKey(a) === placeKey(b)) return true;
  const parts = placePartsKey(a);
  return !!parts && parts === placePartsKey(b);
}
