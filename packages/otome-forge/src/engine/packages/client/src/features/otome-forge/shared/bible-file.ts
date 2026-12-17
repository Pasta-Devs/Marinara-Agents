// Otome Hearth: the Bibles file (#2925), shared by Your cast's Export Bibles and a new story's setup
// One JSON file with every love interest's bible and the protagonist's, each with their portrait as a data URL (a PNG,
// JPEG or WebP of at most PLAYER_AVATAR_MAX_BYTES, as an uploaded picture). Only who they are travels: affection,
// memories, chapters and everything else the story holds stay in it. A bible's `web` names the other love interests
// by their place in the file (bibleFileKey), since ids belong to the story that made them and two of them may share a
// name; a new story gives each row to the love interest taken from that place (a row for a place nobody was taken
// from is dropped), or, for a row keyed by name, to the love interest of that name (S/setup/bible.ts checkBible). The server reads a file strictly (S/setup/bible-file.ts);
// bibleFileProblem only lets setup say what is wrong with a file before it is sent.
import { isRecord } from "@helper-kit/readers";
import type { Bible, PlayerBible, Pronouns } from "./api-types";

export const BIBLE_FILE_FORMAT = "otome-hearth-bibles";
/** Raised only when the file's shape changes; a file from a newer version is refused, never half read. */
export const BIBLE_FILE_VERSION = 1;
/** The longest name the file gives someone (a card's name may be longer than one typed at setup). */
export const BIBLE_FILE_NAME_MAX = 200;
export const BIBLE_FILE_TITLE_MAX = 200;
/**
 * The largest file setup reads: six people's portraits at the upload cap (about 2.8 MB each as data URLs) and their
 * bibles fit well under it.
 */
export const BIBLE_FILE_BYTES_MAX = 24 * 1024 * 1024;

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
  const web: Bible["web"] = {};
  for (const [id, row] of Object.entries(bible.web)) {
    const index = cast.indexOf(id);
    if (index >= 0) web[bibleFileKey(index)] = row;
  }
  const { intimacy: tastes, ...rest } = bible;
  return { ...rest, web, ...(intimacy && tastes ? { intimacy: tastes } : {}) };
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
