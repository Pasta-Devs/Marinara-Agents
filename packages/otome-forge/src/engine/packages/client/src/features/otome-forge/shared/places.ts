import type { PlaceArt } from "./api-types.js";

const slug = (name: string) =>
  name
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

/** Every order of a name's parts, as slugs. */
const orders = (parts: readonly string[]): string[] =>
  parts.length < 2
    ? [...parts]
    : parts.flatMap((part, at) => orders(parts.filter((_, other) => other !== at)).map((rest) => `${part}-${rest}`));

/**
 * The spellings that name one room: a leading "the" in a part, the order of the comma-separated parts and a missing
 * comma make no other room (#3105, #3123). "Opera House, Balcony", "The Balcony, the Opera House" and "Opera House
 * Balcony" share one; words in another order within a part do not. The first one is the same for each order.
 * ponytail: four parts or more match in the written and the sorted order only, so a long name never lists every order.
 */
export function roomKeys(name: string): string[] {
  const parts = name
    .normalize("NFKC")
    .split(/[,،、]/u)
    .map((part) => slug(part).replace(/^the-/u, ""))
    .filter(Boolean);
  const sorted = [...parts].sort();
  return parts.length > 3 ? [sorted.join("-"), parts.join("-")] : orders(sorted);
}

const sharesKey = (keys: readonly string[], name: string) => roomKeys(name).some((key) => keys.includes(key));

/** Keep the original world.places key. Only look for another spelling when there is no exact record. */
export function placeKey(name: string, places?: Record<string, PlaceArt>): string {
  const key = slug(name).slice(0, 80).replace(/-+$/, "") || "place";
  if (!places || Object.hasOwn(places, key)) return key;
  const keys = roomKeys(name);
  // Older saves can have several spellings. Prefer one with a picture, just as the reader does.
  let fallback: string | undefined;
  for (const [saved, place] of Object.entries(places)) {
    if (!sharesKey(keys, place.name)) continue;
    if (place.art?.url) return saved;
    fallback ??= saved;
  }
  return fallback ?? key;
}

export function samePlace(a: string, b: string): boolean {
  return placeKey(a) === placeKey(b) || sharesKey(roomKeys(a), b);
}

/** #3123: one place for each room, in the order given: the first spelling `keep` accepts, else the first. */
export function onePerRoom<T extends { name: string }>(places: readonly T[], keep?: (place: T) => boolean): T[] {
  const rooms: T[][] = [];
  const at = new Map<string, number>();
  for (const place of places) {
    const keys = roomKeys(place.name);
    // "Opera House, Balcony" also joins "Opera House Balcony" and "Balcony Opera House", which share no spelling.
    const found = [...new Set(keys.flatMap((key) => at.get(key) ?? []))].sort((a, b) => a - b);
    const [room = rooms.length, ...same] = found;
    (rooms[room] ??= []).push(...same.flatMap((other) => rooms[other]!.splice(0)), place);
    if (same.length) for (const [key, other] of at) if (same.includes(other)) at.set(key, room);
    for (const key of keys) at.set(key, room);
  }
  return rooms.flatMap((room) => room.find((place) => keep?.(place)) ?? room[0] ?? []);
}

/** The places of one location, or a place on its own (one entry in `places`, under its own name). */
export interface PlaceLocation<T> {
  key: string;
  name: string;
  places: T[];
}

/** What sets a location apart from a room in a name: "Mill, Loft", "Mill - Loft", "Mill: Loft" and "Mill (Loft)". */
const LOCATION_BREAK = /[,،、;؛:/|·()[\]]|\s[-–—]\s/u;

/** Looser than slug, for grouping only: an accent, a possessive or a leading English article makes no other location. */
const locationKey = (part: string) =>
  slug(
    part
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/['’]s(?!\p{L})/giu, ""),
  ).replace(/^(?:the|an?)-/u, "");

/** Every run of a key's first words: "opera-house-foyer" gives "opera", "opera-house" and "opera-house-foyer". */
const leadingRuns = (key: string) => key.split("-").map((_, at, words) => words.slice(0, at + 1).join("-"));

const countOf = (sets: ReadonlyArray<ReadonlySet<string>>) => {
  const counts = new Map<string, number>();
  for (const set of sets) for (const entry of set) counts.set(entry, (counts.get(entry) ?? 0) + 1);
  return counts;
};

/**
 * Groups places by the location their names share, in the order given (a location stands where its first place does).
 * A location is anything a name says on its own or as one of its parts, and a place can belong to each one that a part
 * of its name equals or starts with: "Opera House, Stage", "Balcony, Opera House" and "Opera House Foyer" all belong to
 * "Opera House". A story's names mostly keep one order, the location first or the room first, and the locations are on
 * the side that repeats itself more. A place goes to the location most other names have on that side, so "Old Mill,
 * Kitchen" joins the mill even when every house has a kitchen.
 * ponytail: names alone decide, so a place whose name shares nothing stays by itself, and a short name such as "The
 * Hill" takes in "Hill Chapel". The upgrade path is a location the writer names with each new place.
 */
export function placeLocations<T extends { key: string; name: string }>(places: readonly T[]): PlaceLocation<T>[] {
  const split = places.map((place) =>
    place.name
      .normalize("NFKC")
      .split(LOCATION_BREAK)
      .map((text) => ({ text: text.trim(), key: locationKey(text) }))
      .filter((part) => part.key),
  );
  const names = new Map<string, string>();
  for (const { key, text } of split.flat()) if (!names.has(key)) names.set(key, text);
  const inParts = split.filter((parts) => parts.length > 1);
  const kinds = (side: 0 | -1) => new Set(inParts.map((parts) => parts.at(side)!.key)).size;
  const side = kinds(-1) < kinds(0) ? -1 : 0;
  const mentions = split.map((parts) => {
    const runs = parts.map((part) => leadingRuns(part.key).filter((run) => names.has(run)));
    return { leading: new Set(runs.at(side)), all: new Set(runs.flat()) };
  });
  const leads = countOf(mentions.map((mention) => mention.leading));
  const totals = countOf(mentions.map((mention) => mention.all));

  const groups = new Map<string, T[]>();
  places.forEach((place, at) => {
    const { leading, all } = mentions[at]!;
    // First how many other names have it on the locations' side, then whether this one does, then how many mention it.
    let best: string | undefined;
    let top = 0;
    for (const run of all) {
      const total = totals.get(run)!;
      const own = leading.has(run) ? 1 : 0;
      const score = (((leads.get(run) ?? 0) - own) * 2 + own) * (places.length + 1) + total;
      if (total > 1 && score > top) [best, top] = [run, score];
    }
    // A location's key never starts with a space, so a place on its own can't meet one.
    const key = best ?? ` ${place.key}`;
    groups.set(key, [...(groups.get(key) ?? []), place]);
  });
  return [...groups].map(([key, members]) => {
    if (members.length === 1) return { key: ` ${members[0]!.key}`, name: members[0]!.name, places: members };
    const name = names.get(key)!.replace(/^(?:the|an?)\s+/iu, "");
    return { key, name: name.charAt(0).toLocaleUpperCase() + name.slice(1), places: members };
  });
}

/** How many rooms the scene writer is told of, at about ten tokens a name. */
const ROOMS_NEAR_MAX = 60;

/** #3123: the story's other rooms in the location of `place`, the newest first, so a return to one keeps its name. */
export function roomsNear(places: Record<string, PlaceArt>, place: string): string[] {
  const rooms = onePerRoom(Object.values(places).reverse(), (room) => !!room.art?.url);
  const others = rooms.filter((room) => !samePlace(room.name, place));
  // The saved spelling of the room it opens in can name the location where the plan's own does not.
  const here = { key: "", name: rooms.find((room) => samePlace(room.name, place))?.name ?? place };
  const location = placeLocations([here, ...others.map(({ name }) => ({ key: name, name }))])[0]!;
  return location.places.flatMap((room) => (room === here ? [] : [room.name])).slice(0, ROOMS_NEAR_MAX);
}
