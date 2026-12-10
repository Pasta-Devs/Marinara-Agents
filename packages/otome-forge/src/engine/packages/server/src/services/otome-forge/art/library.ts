// ──────────────────────────────────────────────
// Otome Hearth: places from the player's own backgrounds (#2712). With Settings → Images "Use my backgrounds"
// (world.images.library) on, a place a beat names for the first time takes the background in the Engine's library (the
// player's and Game Assets', as chooseBackground offers them) closest to it in meaning, and nothing is painted. The
// story's embedding model (the recall index's: the built-in one unless the story chose a connection) compares the
// place's name and tags with each background's file name and tags. Without one, when it fails, or when it has not
// answered within MEMORY_QUERY_MS, the background sharing the most words with the place is taken instead, so a beat is
// never held up. An empty or unreadable library leaves the place as a story without images does: it is not painted.
// ponytail: the backgrounds' vectors are kept in this process only (by model, url and text, VECTORS_MAX at most), so
// after a restart the first new place embeds the library again and, past the wait, is matched by words. The upgrade
// path is a stored index like the recall index's.
// ──────────────────────────────────────────────
import type { World } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { chapterScore, embedAll, embedBatches, embeddingHost, queryDeadline } from "../memory/recall-index.js";
import { imagesOf, type ArtDeps } from "./paint.js";

type Background = { url: string; filename: string; tags: string[] };

const VECTORS_MAX = 5_000;
const vectors = new Map<string, Float32Array>();

const backgroundText = ({ filename, tags }: Background) =>
  [filename.replace(/\.[a-z0-9]+$/iu, "").replace(/[_\-.]+/gu, " "), ...tags].join(", ");

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/\p{L}[\p{L}\p{N}]*/gu) ?? []);

/** The background sharing the most words with the place; the library's first on a tie with none. */
function byWords(place: string, backgrounds: Background[]): string {
  const wanted = wordsOf(place);
  let best = { url: backgrounds[0]!.url, shared: 0 };
  for (const background of backgrounds) {
    let shared = 0;
    for (const word of wordsOf(backgroundText(background))) if (wanted.has(word)) shared += 1;
    if (shared > best.shared) best = { url: background.url, shared };
  }
  return best.url;
}

/** Each place's closest background by meaning, in order; null when the story has no embedding model or it failed. */
async function byMeaning(
  deps: ArtDeps,
  connectionId: string | null,
  places: string[],
  backgrounds: Background[],
): Promise<string[] | null> {
  const host = await embeddingHost(deps.runtime, connectionId);
  if (!host) return null;
  const texts = backgrounds.map(backgroundText);
  const keyOf = (index: number) => `${connectionId ?? ""}\n${backgrounds[index]!.url}\n${texts[index]}`;
  let missing = texts.flatMap((text, index) => (vectors.has(keyOf(index)) ? [] : [{ index, text }]));
  if (vectors.size + missing.length > VECTORS_MAX) {
    // Cleared whole, so the library's own vectors are embedded again with the rest and every background can win.
    vectors.clear();
    missing = texts.map((text, index) => ({ index, text }));
  }
  for (const batch of embedBatches(missing)) {
    const units = await embedAll(
      host,
      batch.map((piece) => piece.text),
      "document",
    );
    if (!units) return null;
    batch.forEach((piece, at) => vectors.set(keyOf(piece.index), units[at]!));
  }
  const queries = await embedAll(host, places, "query");
  if (!queries) return null;
  return queries.map((query) => {
    let best = { url: backgrounds[0]!.url, score: -2 };
    backgrounds.forEach((background, index) => {
      const vector = vectors.get(keyOf(index));
      const score = vector ? chapterScore(query, [vector]) : -2;
      if (score > best.score) best = { url: background.url, score };
    });
    return best.url;
  });
}

/** Each place's background from the library, by key; empty when the library is empty or cannot be read. */
export async function libraryMatches(
  deps: ArtDeps,
  world: Pick<World, "connections">,
  places: ReadonlyArray<{ key: string; name: string; tags: string }>,
): Promise<Map<string, string>> {
  const matches = new Map<string, string>();
  if (!places.length) return matches;
  const backgrounds = await (imagesOf(deps).backgrounds?.() ?? Promise.resolve([])).catch((error: unknown) => {
    deps.runtime.logger.warn(
      "[otome-forge] background library not read: %s",
      error instanceof Error ? error.message : String(error),
    );
    return [];
  });
  if (!backgrounds.length) return matches;
  const texts = places.map((place) => [place.name, place.tags].filter(Boolean).join(", "));
  const choosing = byMeaning(deps, world.connections.embeddings ?? null, texts, backgrounds).catch(() => null);
  const chosen = await queryDeadline().by(choosing.then((urls) => urls ?? []));
  places.forEach((place, index) => matches.set(place.key, chosen[index] ?? byWords(texts[index]!, backgrounds)));
  return matches;
}
