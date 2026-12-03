// ──────────────────────────────────────────────
// Otome Hearth: a picture the player uploads for the protagonist (#2570)
// ──────────────────────────────────────────────
// Sent as a data URL (the client downsizes it first), checked by its own bytes and its size, and kept in the Global
// Gallery like a painted look, so everything that reads the protagonist's portrait (the stage, the cut-out queue,
// scene art's references, deleting the run) treats it as one. It becomes their look: `portrait`, `portraitRef` and a
// ready `art`, and the picture it replaces is deleted once the new one is saved, as Repaint does (only ever a
// `global-gallery:` image, never an Engine file). The routes that take one are POST /runs (a new protagonist's) and
// POST /runs/:run/player/avatar (S/routes/player.ts), which also settles the forge's `paint:player` step.
import type { Player } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { PLAYER_AVATAR_MAX_BYTES } from "../../../../../client/src/features/otome-forge/shared/player-bible.js";
import { OtomeForgeError } from "../http.js";
import { playerId, runDocTarget } from "../ids.js";
import { normalizePlayer } from "../schemas/player.js";
import { galleryRef, uploadedImage } from "./image-client.js";
import { imagesOf, releaseReplacedImage, type ArtDeps } from "./paint.js";

/** The longest data URL a picture of PLAYER_AVATAR_MAX_BYTES makes, for the routes' body schemas. */
export const PLAYER_AVATAR_URL_MAX = Math.ceil((PLAYER_AVATAR_MAX_BYTES * 4) / 3) + 100;

export type UploadedPicture = NonNullable<ReturnType<typeof uploadedImage>>;

/** The uploaded picture, or a 400 when it is not a PNG, JPEG or WebP image small enough to keep. */
export function readPlayerAvatar(dataUrl: string): UploadedPicture {
  const picture = uploadedImage(dataUrl, PLAYER_AVATAR_MAX_BYTES);
  if (!picture) {
    throw new OtomeForgeError(
      400,
      `A picture must be a PNG, JPEG or WebP image of at most ${PLAYER_AVATAR_MAX_BYTES / (1024 * 1024)} MB.`,
      "bad-request",
    );
  }
  return picture;
}

/**
 * Keeps the picture in the gallery and makes it the protagonist's look; the player document as saved. A run deleted
 * meanwhile is a 404, and the picture nothing then refers to is removed again.
 */
export async function savePlayerAvatar(deps: ArtDeps, runId: string, picture: UploadedPicture): Promise<Player> {
  const images = imagesOf(deps);
  const saved = await images.uploadToGallery({ image: picture, name: "protagonist", prompt: "", provider: "upload" });
  const ref = galleryRef(saved.id);
  const at = new Date().toISOString();
  let replaced: string | undefined;
  let player: Player | null = null;
  try {
    player = await deps.store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) => {
      replaced = current.portraitRef;
      return { ...current, portrait: saved.url, portraitRef: ref, art: { state: "ready", at, url: saved.url, ref } };
    });
  } finally {
    if (!player) await images.deleteGalleryImage(saved.id).catch(() => false);
  }
  if (!player) throw new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
  await releaseReplacedImage(deps, { ref: replaced }, { ref });
  return player;
}
