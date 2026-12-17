// Otome Hearth: reading a Bibles file (#2925, SH/bible-file.ts) and keeping an imported love interest's portrait
// POST /bibles/read checks a file when setup imports it, and POST /runs checks the same file again whole, as the client
// sends it back (the server never trusts its copy). Anything wrong refuses the whole file with a 400 `bad-request`:
// - its format and version, exactly (a newer file is never half read);
// - one to LIS_MAX love interests and at most one protagonist, each with a name and pronouns;
// - each bible by its schema (BibleSchema, PlayerBibleSchema) and the checks an edit of it gets (checkBible,
//   checkPlayerBible): an adult, no school role, a Wound secret, the lists' sizes and the texts' caps;
// - each portrait as an uploaded picture is checked (S/art/player-avatar.ts): a PNG, JPEG or WebP by its own bytes, of
//   at most PLAYER_AVATAR_MAX_BYTES.
// Intimacy blocks are kept here; POST /runs drops them from a story whose Heat is not NSFW, as checkBible does.
// The file's friends (0.83.0) are never read: a story's friends join it one per arc. The schema does not name them, so
// they are dropped unread and unchecked, as Otome Hearth before 0.83.0 drops them too.
import { z } from "zod";
import type { LiId, Paint, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  BIBLE_FILE_FORMAT,
  BIBLE_FILE_NAME_MAX,
  BIBLE_FILE_TITLE_MAX,
  BIBLE_FILE_VERSION,
  type BibleFile,
} from "../../../../../client/src/features/otome-forge/shared/bible-file.js";
import { LIS_MAX, LIS_MIN } from "../../../../../client/src/features/otome-forge/shared/cast.js";
import { PLAYER_AVATAR_URL_MAX, readPlayerAvatar, type UploadedPicture } from "../art/player-avatar.js";
import { imagesOf, type ArtDeps } from "../art/paint.js";
import { galleryRef } from "../art/image-client.js";
import { badRequest, liNotFound, parseBody } from "../http.js";
import { runDocTarget, unitId } from "../ids.js";
import { PronounsSchema } from "../schemas/common.js";
import { PlayerBibleSchema } from "../schemas/player.js";
import { BibleSchema, normalizeUnit } from "../schemas/unit.js";
import { checkBible } from "./bible.js";
import { checkPlayerBible } from "./player-bible.js";

const person = <B extends z.ZodTypeAny>(bible: B) =>
  z.object({
    name: z.string().trim().min(1).max(BIBLE_FILE_NAME_MAX),
    pronouns: PronounsSchema,
    bible,
    portrait: z.string().max(PLAYER_AVATAR_URL_MAX).optional(),
  });

const BibleFileSchema = z.object({
  format: z.literal(BIBLE_FILE_FORMAT),
  version: z.literal(BIBLE_FILE_VERSION),
  title: z.string().max(BIBLE_FILE_TITLE_MAX).optional(),
  player: person(PlayerBibleSchema).optional(),
  lis: z.array(person(BibleSchema)).min(LIS_MIN).max(LIS_MAX),
});

/** A portrait the file carries, as the gallery keeps an upload; a 400 for anything an upload would not be. */
const portraitOf = (name: string, dataUrl: string): UploadedPicture => {
  try {
    return readPlayerAvatar(dataUrl);
  } catch {
    throw badRequest(`${name}'s portrait is not a PNG, JPEG or WebP picture small enough to keep.`);
  }
};

/** The file, every part of it checked; a 400 `bad-request` naming the first problem. */
export function readBibleFile(value: unknown): BibleFile {
  const file = parseBody(BibleFileSchema, value);
  const lis = file.lis.map((li) => {
    const bible = checkBible(li.bible, { pronouns: li.pronouns });
    if (typeof bible === "string") throw badRequest(`${li.name}'s bible: ${bible}`);
    if (li.portrait) portraitOf(li.name, li.portrait);
    return { ...li, bible };
  });
  let player: BibleFile["player"];
  if (file.player) {
    const bible = checkPlayerBible(file.player.bible);
    if (typeof bible === "string") throw badRequest(`${file.player.name}'s bible: ${bible}`);
    if (file.player.portrait) portraitOf(file.player.name, file.player.portrait);
    player = { ...file.player, bible };
  }
  return {
    format: BIBLE_FILE_FORMAT,
    version: BIBLE_FILE_VERSION,
    ...(file.title?.trim() ? { title: file.title.trim() } : {}),
    ...(player ? { player } : {}),
    lis,
  };
}

/** The picture a person of a checked file brings, or null for none. */
export const filePortrait = (entry: { name: string; portrait?: string }): UploadedPicture | null =>
  entry.portrait ? portraitOf(entry.name, entry.portrait) : null;

/**
 * Keeps an imported love interest's portrait in the gallery and makes it his look, as an uploaded picture is the
 * protagonist's (S/art/player-avatar.ts): `portrait`, `portraitRef` and a ready `art`. The unit as saved; a unit gone
 * meanwhile is a 404, and the picture nothing then refers to is removed again.
 */
export async function saveLiPortrait(deps: ArtDeps, runId: string, li: LiId, picture: UploadedPicture): Promise<Unit> {
  const images = imagesOf(deps);
  const saved = await images.uploadToGallery({ image: picture, name: li, prompt: "", provider: "upload" });
  const ref = galleryRef(saved.id);
  const art: Paint = { state: "ready", at: new Date().toISOString(), url: saved.url, ref };
  let unit: Unit | null = null;
  try {
    unit = await deps.store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => ({
      ...current,
      portrait: saved.url,
      portraitRef: ref,
      art,
    }));
  } finally {
    if (!unit) await images.deleteGalleryImage(saved.id).catch(() => false);
  }
  if (!unit) throw liNotFound();
  return unit;
}
