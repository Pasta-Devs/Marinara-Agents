// Otome Hearth: the Bibles file (#2925), shared by Your cast's Export Bibles and a new story's setup
// One JSON file with every love interest's bible, the protagonist's and (0.83.0) every friend's, each with their
// portrait as a data URL (a PNG, JPEG or WebP of at most PLAYER_AVATAR_MAX_BYTES, as an uploaded picture). Only who
// they are travels: affection, memories, chapters and everything else the story holds stay in it. A bible's `web` (a
// friend's `onLis`) names the love interests by their place in the file (bibleFileKey), since ids belong to the story
// that made them and two of them may share a name; a new story gives each row to the love interest taken from that
// place (a row for a place nobody was taken from is dropped), or, for a row keyed by name, to the love interest of that
// name (S/setup/bible.ts checkBible). The server reads a file strictly (S/setup/bible-file.ts), and never its friends:
// a story's friends join it one per arc. bibleFileProblem only lets setup say what is wrong with a file before it is
// sent.
import { isRecord } from "@helper-kit/readers";
import type { Bible, LiId, Paint, PlayerBible, Pronouns, RunView } from "./api-types";
import { intimacyOpen } from "./content";
import type { FriendBible } from "./friends";

export const BIBLE_FILE_FORMAT = "otome-hearth-bibles";
/**
 * Raised only when the file's shape changes; a file from a newer version is refused, never half read. A part an older
 * reader drops unread does not raise it: `friends` (0.83.0) is one.
 */
export const BIBLE_FILE_VERSION = 1;
/** The longest name the file gives someone (a card's name may be longer than one typed at setup). */
export const BIBLE_FILE_NAME_MAX = 200;
export const BIBLE_FILE_TITLE_MAX = 200;
/**
 * The largest file setup reads: eleven people's portraits (five love interests, five friends and the protagonist) at
 * the upload cap (about 2.8 MB each as data URLs) and their bibles fit under it.
 */
export const BIBLE_FILE_BYTES_MAX = 40 * 1024 * 1024;

/** One person in the file: their name and pronouns as the story had them, their bible, and their portrait. */
export interface BibleFilePerson<B> {
  name: string;
  pronouns: Pronouns;
  bible: B;
  /** A data URL; absent when they had none or it could not be read. */
  portrait?: string;
}

export interface BibleFile {
  format: typeof BIBLE_FILE_FORMAT;
  version: typeof BIBLE_FILE_VERSION;
  /** The story it was saved from, shown when it is imported. */
  title?: string;
  /** Absent for a story whose protagonist has no bible (one made before 0.54.0 that never wrote it). */
  player?: BibleFilePerson<PlayerBible>;
  lis: BibleFilePerson<Bible>[];
  /** Her friends who have a bible, in the order they joined; absent when none has, or from a file before 0.83.0. */
  friends?: BibleFilePerson<FriendBible>[];
}

/** The key a file's `web` names its love interest at `index` of `lis` by: "#1" is the first. */
export const bibleFileKey = (index: number) => `#${index + 1}`;
/** Whether a `web` key is a place in a Bibles file ("#1"), which is never read as a name. */
export const isBibleFileKey = (key: string) => /^#\d+$/u.test(key);

/**
 * A love interest's bible as the file keeps it: `web` keyed by the other love interests' places in the file (`cast`,
 * the story's love interest ids in the file's order; a row for someone not in the story is left out), and the intimacy
 * block only when the story shows it (`intimacy`), as the protagonist's own view does.
 */
export function portableBible(bible: Bible, cast: readonly string[], intimacy: boolean): Bible {
  const { intimacy: tastes, ...rest } = bible;
  return { ...rest, web: byPlace(bible.web, cast), ...(intimacy && tastes ? { intimacy: tastes } : {}) };
}

/** Rows keyed by the story's love interest ids, keyed by their places in the file instead; anyone else's left out. */
function byPlace<R>(rows: Record<string, R>, cast: readonly string[]): Record<string, R> {
  const placed: Record<string, R> = {};
  for (const [id, row] of Object.entries(rows)) {
    const index = cast.indexOf(id);
    if (index >= 0) placed[bibleFileKey(index)] = row;
  }
  return placed;
}

/** What Export Bibles reads: a bible, null when it is not written yet, and a portrait's data URL, null when unread. */
export interface BibleFileReads {
  liBible: (id: LiId) => Promise<Bible | null>;
  friendBible: (id: LiId) => Promise<FriendBible | null>;
  dataUrl: (url: string) => Promise<string | null>;
}

/**
 * Export Bibles' file for the story `view` shows: every love interest (one with no bible yet fails it), the protagonist
 * once they have a bible, and every friend who has one (one who has not is left out), each with their base look's
 * picture (never a cut-out), else their portrait, when it could be read. `missing` counts the pictures that could not.
 */
export async function makeBibleFile(
  view: Pick<RunView, "world" | "player" | "lis" | "friends">,
  read: BibleFileReads,
): Promise<{ file: BibleFile; missing: number }> {
  const cast = view.lis.map((li) => li.id);
  let missing = 0;
  const person = async <B>(who: { name: string; pronouns: Pronouns; portrait?: string; art?: Paint }, bible: B) => {
    const url = (who.art?.state === "ready" ? who.art.url : undefined) || who.portrait;
    const portrait = url ? await read.dataUrl(url) : null;
    if (url && !portrait) missing += 1;
    return { name: who.name, pronouns: who.pronouns, bible, ...(portrait ? { portrait } : {}) };
  };
  const intimacy = intimacyOpen(view.world.content);
  const lis = await Promise.all(
    view.lis.map(async (li) => {
      const bible = await read.liBible(li.id);
      if (!bible) throw new Error(`${li.name} has no bible yet`);
      return person(li, portableBible(bible, cast, intimacy));
    }),
  );
  const friends = (
    await Promise.all(
      (view.friends ?? []).map(async (friend) => {
        const bible = await read.friendBible(friend.id);
        return bible ? [await person(friend, { ...bible, onLis: byPlace(bible.onLis, cast) })] : [];
      }),
    )
  ).flat();
  const { player } = view;
  const title = view.world.title.trim().slice(0, BIBLE_FILE_TITLE_MAX);
  const file: BibleFile = {
    format: BIBLE_FILE_FORMAT,
    version: BIBLE_FILE_VERSION,
    ...(title ? { title } : {}),
    ...(player.bible ? { player: await person(player, player.bible) } : {}),
    lis,
    ...(friends.length ? { friends } : {}),
  };
  return { file, missing };
}

/** Why a parsed file cannot be read here, before it is sent: not a Bibles file, or one from a newer Otome Hearth. */
export function bibleFileProblem(value: unknown): "notBibles" | "newer" | null {
  if (!isRecord(value) || value.format !== BIBLE_FILE_FORMAT || typeof value.version !== "number") return "notBibles";
  return value.version > BIBLE_FILE_VERSION ? "newer" : null;
}

/** `otome-hearth-bibles-<title>.json`, the title cut to plain file-name characters. */
export function bibleFileName(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${BIBLE_FILE_FORMAT}${slug ? `-${slug}` : ""}.json`;
}
