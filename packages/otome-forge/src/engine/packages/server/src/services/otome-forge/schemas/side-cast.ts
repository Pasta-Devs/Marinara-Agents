// ──────────────────────────────────────────────
// Otome Hearth: the `${R}:sides` document (0.20.0), the story's side characters, read back into its full shape
// ──────────────────────────────────────────────
// One record per side character who spoke in a scene read to its end (S/story/side-cast.ts decides who), keyed by
// nameKey(name), the name's core words (S/names.ts), so "Lady Arlecchino" and "Arlecchino" are one person. A record keeps
// the distinct chapters they spoke in, the Engine card their name matches, their look once written (English image tags)
// and their sprite's paint and cut-out (S/art/side-sprites.ts). A damaged record or field is dropped on read; everyone
// whose record holds an image (a painted sprite or a cut-out: its gallery images go only with the story, and someone
// back is never painted twice) or is painting one (a paid paint is never thrown away: S/art/paint.ts paintRecord
// deletes an image whose record is gone), then the newest speakers up to SIDE_PEOPLE_MAX, and each one's newest
// SIDE_CHAPTERS_MAX chapters are kept. A sprite waiting for consent or failed has neither.
import { z, type ZodType } from "zod";
import type { Cutout, Paint, Presentation } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { isChapterKey } from "../ids.js";
import { nameKey } from "../names.js";
import { PaintSchema, isRecord, normalizeCutouts } from "./common.js";

/** The most side characters neither holding nor painting an image a story keeps beside those who are (the newest). */
export const SIDE_PEOPLE_MAX = 200;
/** The most chapters kept per side character (the newest); two different ones are all that qualifying needs. */
export const SIDE_CHAPTERS_MAX = 24;
export const SIDE_NAME_MAX = 120;
const LINE_MAX = 600;
/** A canon name with its work ("Name (Work)"). */
export const CANON_MAX = 200;

/** Their look, written once by the look call: English, visual-only tags, as a love interest's bible look is. */
export interface SideLook {
  identityLine: string;
  outfitLine: string;
  presentation: Presentation;
  /**
   * 0.50.0: a known character's name with their source work, as fans tag them ("" for anyone else); their sprite's
   * prompt names them by it. Absent on a look written before 0.50.0.
   */
  canon?: string;
  /**
   * 0.59.0: a child, whose sprite is painted safe for work whatever the story's rating (prompts.ts lookPrompt). Absent
   * on a look written before 0.59.0, which is written again on the next paint tap.
   */
  child?: boolean;
  at: string;
}

export interface SidePerson {
  /** nameKey(name): one key per person. */
  key: string;
  /** Their name as they last spoke under it. */
  name: string;
  /** The chapters they spoke in, each once, in the order first heard. */
  chapters: string[];
  /** Their voice as the beat gave it (Segment.gender): a card's sprite is drawn as this presentation. */
  voice?: "male" | "female";
  /** The Engine character card their name matches (S/story/side-cast.ts matchCard). */
  cardId?: string;
  /** Their look (not for a card, whose own Appearance stands in). */
  look?: SideLook;
  /** Their sprite's paint record (S/art/paint.ts rules). */
  art?: Paint;
  /** The sprite's free cut-out, keyed by the painted image's URL (S/art/cutout.ts). */
  cutouts?: Record<string, Cutout>;
  /** Gallery refs kept from a merged legacy record so run deletion still cleans them up. */
  previousRefs?: string[];
  /** When they last spoke in a scene read to its end. */
  at: string;
}

/** `${R}:sides` */
export interface SideCast {
  version: 1;
  /** Set once the scenes read before this record existed were recorded (on opening the story). */
  backfilled?: string;
  people: Record<string, SidePerson>;
}

const LookSchema: ZodType<SideLook> = z.object({
  identityLine: z.string().max(LINE_MAX),
  outfitLine: z.string().max(LINE_MAX),
  presentation: z.enum(["man", "woman", "person"]),
  canon: z.string().max(CANON_MAX).optional(),
  child: z.boolean().optional(),
  at: z.string(),
});

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Canonicalizes a stored side-character key under current name normalization rules. */
export const canonicalSideKey = (key: string) => {
  const canonical = nameKey(key);
  return canonical && canonical.length <= SIDE_NAME_MAX ? canonical : key;
};

const artRank = (art?: Paint) => {
  if (!art) return 0;
  if (art.state === "ready" && (art.url || art.ref)) return 4;
  if (art.state === "pending") return 3;
  if (art.url || art.ref) return 2;
  return 1;
};

function mergeCutouts(
  older?: Record<string, Cutout>,
  newer?: Record<string, Cutout>,
): Record<string, Cutout> | undefined {
  const urls = new Set([...Object.keys(older ?? {}), ...Object.keys(newer ?? {})]);
  if (!urls.size) return undefined;
  const merged: Record<string, Cutout> = {};
  for (const url of urls) {
    const a = newer?.[url];
    const b = older?.[url];
    if (!a || !b) {
      merged[url] = (a ?? b)!;
      continue;
    }
    const [winner, loser] =
      artRank(a) > artRank(b) || (artRank(a) === artRank(b) && a.at.localeCompare(b.at) >= 0) ? [a, b] : [b, a];
    const previousRefs = [
      ...new Set([
        ...(winner.previousRefs ?? []),
        ...(loser.previousRefs ?? []),
        ...(loser.ref && loser.ref !== winner.ref ? [loser.ref] : []),
      ]),
    ].filter((ref) => ref !== winner.ref);
    merged[url] = { ...winner, ...(previousRefs.length ? { previousRefs } : {}) };
  }
  return merged;
}

/** Merges two records that normalize to the same canonical key (`newer` has `newer.at >= older.at`). */
function mergeSidePeople(newer: SidePerson, older: SidePerson): SidePerson {
  const chapters = [...new Set([...older.chapters, ...newer.chapters])].slice(-SIDE_CHAPTERS_MAX);
  const voice = newer.voice ?? older.voice;
  const cardId = newer.cardId ?? older.cardId;
  const look =
    newer.look && older.look
      ? newer.look.at.localeCompare(older.look.at) >= 0
        ? newer.look
        : older.look
      : (newer.look ?? older.look);
  const [art, losingArt] =
    artRank(newer.art) > artRank(older.art) ||
    (artRank(newer.art) === artRank(older.art) && (newer.art?.at ?? "").localeCompare(older.art?.at ?? "") >= 0)
      ? [newer.art, older.art]
      : [older.art, newer.art];
  const cutouts = mergeCutouts(older.cutouts, newer.cutouts);
  const previousRefs = [
    ...new Set([
      ...(older.previousRefs ?? []),
      ...(newer.previousRefs ?? []),
      ...(losingArt?.ref && losingArt.ref !== art?.ref ? [losingArt.ref] : []),
    ]),
  ].filter((ref) => ref !== art?.ref);
  return {
    key: newer.key,
    name: newer.name,
    chapters,
    ...(voice ? { voice } : {}),
    ...(cardId ? { cardId } : {}),
    ...(look ? { look } : {}),
    ...(art ? { art } : {}),
    ...(cutouts ? { cutouts } : {}),
    ...(previousRefs.length ? { previousRefs } : {}),
    at: newer.at,
  };
}

function normalizePerson(key: string, raw: unknown): SidePerson | null {
  if (!isRecord(raw) || !key || key.length > SIDE_NAME_MAX) return null;
  const name = text(raw.name, SIDE_NAME_MAX);
  if (!name) return null;
  const chapters = [
    ...new Set((Array.isArray(raw.chapters) ? raw.chapters : []).filter((chapter) => isChapterKey(chapter))),
  ].slice(-SIDE_CHAPTERS_MAX);
  const look = LookSchema.safeParse(raw.look);
  const art = PaintSchema.safeParse(raw.art);
  const cutouts = normalizeCutouts(raw.cutouts);
  const cardId = text(raw.cardId, 200);
  const previousRefs = [
    ...new Set(
      (Array.isArray(raw.previousRefs) ? raw.previousRefs : []).filter(
        (ref): ref is string => typeof ref === "string" && !!ref.trim(),
      ),
    ),
  ].filter((ref) => ref !== (art.success ? art.data.ref : undefined));
  return {
    key: canonicalSideKey(key),
    name,
    chapters,
    ...(raw.voice === "male" || raw.voice === "female" ? { voice: raw.voice } : {}),
    ...(cardId ? { cardId } : {}),
    ...(look.success && look.data.identityLine.trim() ? { look: look.data } : {}),
    ...(art.success ? { art: art.data } : {}),
    ...(Object.keys(cutouts).length ? { cutouts } : {}),
    ...(previousRefs.length ? { previousRefs } : {}),
    at: typeof raw.at === "string" ? raw.at : "",
  };
}

/** The document as stored; anything damaged is dropped, record by record. */
export function normalizeSideCast(data: unknown): SideCast {
  const raw = isRecord(data) ? data : {};
  const parsed = Object.entries(isRecord(raw.people) ? raw.people : {})
    .flatMap(([key, person]) => normalizePerson(key, person) ?? [])
    .sort((a, b) => b.at.localeCompare(a.at));
  const merged = new Map<string, SidePerson>();
  for (const person of parsed) {
    const existing = merged.get(person.key);
    merged.set(person.key, existing ? mergeSidePeople(existing, person) : person);
  }
  const all = [...merged.values()];
  // ponytail: someone whose record holds or is painting an image is never dropped, so no paid image is orphaned or
  // thrown away; they grow only with images the player paid for. Upgrade path: an explicit prune that deletes their
  // images (as deletePhoto does).
  const owns = (person: SidePerson) =>
    !!person.art?.ref ||
    person.art?.state === "pending" ||
    !!person.previousRefs?.length ||
    Object.values(person.cutouts ?? {}).some((cutout) => !!cutout.ref);
  const painted = all.filter(owns);
  const people = [
    ...painted,
    ...all.filter((person) => !owns(person)).slice(0, Math.max(0, SIDE_PEOPLE_MAX - painted.length)),
  ];
  return {
    version: 1,
    ...(typeof raw.backfilled === "string" ? { backfilled: raw.backfilled } : {}),
    people: Object.fromEntries(people.map((person) => [person.key, person])),
  };
}

/**
 * Due a sprite: spoken in two different chapters, or matched to an Engine card at once. His side's retelling of a scene
 * (`side-<li>-<arc>`) is the same scene again, so it never makes someone recurring.
 */
export const qualifies = (person: Pick<SidePerson, "chapters" | "cardId">) =>
  !!person.cardId || person.chapters.filter((key) => !key.startsWith("side-")).length >= 2;
