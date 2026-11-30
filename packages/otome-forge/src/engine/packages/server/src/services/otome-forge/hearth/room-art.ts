// ──────────────────────────────────────────────
// Otome Hearth: her painted room (#2542)
// ──────────────────────────────────────────────
// With an image connection the room can be painted: ONE paid image (S/prompts.ts hearthRoomPrompt: a place with nobody
// in it, from the wallpaper and the furniture placed), on the connection that paints backgrounds, at a scene's size.
// Without one, or before its first paint, the client draws the room from each piece's shape and colours. The record is
// `state.hearth.art`, with the rules for paid work (S/art/paint.ts):
// - Only a tap paints it (POST .../hearth/art: Paint, Retry, or Repaint once the room was redecorated). The tap is the
//   consent Ask before painting waits for, and it carries the prompt as the player reviewed it; no read and no change
//   of the design ever paints.
// - A reviewed prompt belongs to the design it was written for: POST .../hearth/art/prompt answers that design's
//   fingerprint with the prompt, and the tap sends it back with the edited text (`reviewed`). A room redecorated since
//   is a 409 `conflict` before the record is claimed, so nothing is paid; one redecorated while the paint waited its
//   turn fails the paint as it is prepared, before the image is asked for. A tap without a fingerprint paints the room
//   as it is.
// - The record is saved pending before the paid call. The room is read and its prompt built once the paint's turn
//   comes (paintRecord's `prepare`), and the record is read again after that, right before the paid call (still the
//   one this paint marked, the connection unchanged, the story not ended), so a story that ends while the room is
//   prepared is never paid for. The image is saved only onto that record. A tap while it paints waits for that paint,
//   so no tap pays twice. A failure is kept beside the picture it would have replaced, and waits for a tap.
// - `art.design` is the fingerprint (SH/hearth.ts designFingerprint) of the design the picture was painted from, so
//   the view can say whether it still shows the room (`current`). A repaint keeps the old picture until the new one is
//   saved, then lets its gallery image go.
import type { RunState } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  designFingerprint,
  designPieces,
  type HearthArtView,
  type HearthDesign,
  type HearthState,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { imageConnectionFor, worldStyle } from "../art/image-client.js";
import type { ItemArtDeps } from "../art/outfits.js";
import {
  imagesOf,
  paintRecord,
  paintView,
  releaseReplacedImage,
  repainting,
  tapPaint,
  updateIfChanged,
  withKeptPicture,
  type PaintCheck,
  type PaintOwner,
} from "../art/paint.js";
import { OtomeForgeError } from "../http.js";
import { runDocTarget, stateId, worldId } from "../ids.js";
import { type ImagePrompt, SCENE_SIZE, hearthRoomPrompt } from "../prompts.js";
import { normalizeState, readRun } from "../schemas/state.js";
import { normalizeWorld } from "../schemas/world.js";
import { assertNotEnded, assertUnlocked, hearthOf, ownedPieces, shownDesign } from "./hearth.js";

/** The live-paint owner of her painted room. */
export const ROOM_OWNER: PaintOwner = "hearth:room";
/** Names the paint's prompt override and its gallery file. */
const ROOM_NAME = "Hearth";

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const stateTarget = (runId: string) => runDocTarget("state", stateId(runId));
const activeOf = (deps: ItemArtDeps) => () => !deps.art || deps.art.active();

/** The painted room as the client sees it (a pending one nothing paints here reads as stopped), or null before any. */
export function roomArtView(
  runId: string,
  hearth: Pick<HearthState, "art">,
  design: HearthDesign,
): HearthArtView | null {
  const art = paintView(runId, ROOM_OWNER, hearth.art);
  if (!art) return null;
  const { design: painted, ...paint } = art as NonNullable<HearthState["art"]>;
  return { ...paint, current: !!paint.url && painted === designFingerprint(design) };
}

/** The prompt and the fingerprint of the room as it is decorated now, from the documents as they stand. */
async function buildRoom(deps: ItemArtDeps, runId: string, edited: Partial<ImagePrompt> = {}) {
  const run = await readRun(deps.store, runId);
  if (!run) throw runNotFound();
  const hearth = hearthOf(run.state);
  const pieces = await ownedPieces(deps.store, runId, hearth);
  const design = shownDesign(hearth, pieces);
  const { wallpaper, furniture } = designPieces(design, pieces);
  const style = await worldStyle(imagesOf(deps), run.world.images, "background");
  const prompt = hearthRoomPrompt(
    { wallpaper: wallpaper?.tags ?? "", furniture: furniture.map((piece) => piece.tags), world: run.world, style },
    edited,
  );
  return { ...prompt, design, state: run.state };
}

/**
 * POST .../hearth/art/prompt: what the room's paid call would send (the review dialog shows and edits it), and the
 * fingerprint of the design it was written for, which the tap sends back with the edited prompt.
 */
export async function roomArtPrompt(deps: ItemArtDeps, runId: string): Promise<ImagePrompt & { design: string }> {
  const { prompt, negativePrompt, design, state } = await buildRoom(deps, runId);
  assertUnlocked(state);
  return { prompt, negativePrompt, design: designFingerprint(design) };
}

/** 409 `conflict` when the prompt was reviewed for a design (`reviewed`, its fingerprint) the room no longer has. */
function assertReviewed(reviewed: string | undefined, design: HearthDesign): void {
  if (reviewed !== undefined && reviewed !== designFingerprint(design))
    throw new OtomeForgeError(409, "Your room changed since this prompt was reviewed. Review it again.", "conflict");
}

/** What a tap carries: the prompt as the player edited it, and the fingerprint of the design it was reviewed for. */
interface RoomPaintOptions {
  debugMode: boolean;
  edited?: Partial<ImagePrompt>;
  reviewed?: string;
}

/** Paints the room its caller marked pending at `at`; resolves the record as left. */
function paintRoom(
  deps: ItemArtDeps,
  runId: string,
  at: string,
  connectionId: string,
  { debugMode, edited, reviewed }: RoomPaintOptions,
) {
  const ours = (state: RunState | null) => state?.hearth?.art?.state === "pending" && state.hearth.art.at === at;
  const images = imagesOf(deps);
  /** The room as `prepare` built it: the prompt the paid call sends, and the design the picture is painted from. */
  let built: Awaited<ReturnType<typeof buildRoom>> | undefined;
  return paintRecord(deps, {
    connectionId,
    label: "the Hearth's room",
    active: activeOf(deps),
    async check(): Promise<PaintCheck> {
      const [state, world] = await Promise.all([
        deps.store.readDoc(stateId(runId), normalizeState),
        deps.store.readDoc(worldId(runId), normalizeWorld),
      ]);
      if (!world || !ours(state)) return "gone";
      // The story ended while this paint waited its turn: nothing is paid for after the end.
      if (state?.ended) return "stopped";
      return imageConnectionFor(world.images, "background") === connectionId ? "paint" : "stopped";
    },
    // Built once the paint's turn comes, so the room, the rating and the style are the ones in force then, and before
    // the paid call's own check: a story that ends, or a connection that changes, while the room is read and its style
    // fetched still stops the paint unpaid (paintRecord checks again).
    async prepare() {
      const room = await buildRoom(deps, runId, edited);
      // The tap checked it; the room may have been redecorated while this paint waited its turn.
      assertReviewed(reviewed, room.design);
      built = room;
    },
    async paint() {
      if (!built) throw new Error("The room was not prepared.");
      const image = await images.generateImage({
        connectionId,
        name: ROOM_NAME,
        prompt: built.prompt,
        negativePrompt: built.negativePrompt,
        ...SCENE_SIZE,
        debugMode,
      });
      return images.uploadToGallery({ image, name: ROOM_NAME, prompt: built.prompt });
    },
    async save(art) {
      let replaced: HearthState["art"];
      const result = await updateIfChanged(deps.store, stateTarget(runId), normalizeState, (current) => {
        if (!ours(current) || !current.hearth) return undefined;
        replaced = current.hearth.art;
        // A picture kept beside a failure still shows the design it was painted from.
        const design = art.state === "ready" && built ? designFingerprint(built.design) : replaced?.design;
        return {
          ...current,
          hearth: { ...current.hearth, art: { ...withKeptPicture(art, replaced), ...(design ? { design } : {}) } },
        };
      });
      if (!result?.changed) return false;
      const saved = result.value.hearth?.art;
      if (saved?.state === "ready") await releaseReplacedImage(deps, replaced, saved);
      return true;
    },
  });
}

/**
 * POST /runs/:run/hearth/art: the tap that paints the room now (Paint, Retry or Repaint). Waits for the paint and
 * resolves the record as left; a tap while it paints waits for that paint. 409 `locked` before the Hearth is unlocked
 * or once the story has ended, 409 `conflict` for a prompt reviewed for a design the room no longer has, 503
 * `no-connection` without an image connection.
 */
export async function paintRoomNow(
  deps: ItemArtDeps,
  runId: string,
  options: RoomPaintOptions,
): Promise<HearthArtView | null> {
  const shown = async () => {
    const state = await deps.store.readDoc(stateId(runId), normalizeState);
    if (!state) throw runNotFound();
    const hearth = hearthOf(state);
    return roomArtView(runId, hearth, shownDesign(hearth, await ownedPieces(deps.store, runId, hearth)));
  };
  return tapPaint(
    runId,
    async () => ROOM_OWNER,
    async () => {
      const art = await shown();
      return { value: art, art: art ?? undefined };
    },
    async () => {
      const [state, world] = await Promise.all([
        deps.store.readDoc(stateId(runId), normalizeState),
        deps.store.readDoc(worldId(runId), normalizeWorld),
      ]);
      if (!state || !world) throw runNotFound();
      assertNotEnded(state);
      assertUnlocked(state);
      if (options.reviewed !== undefined) {
        const hearth = hearthOf(state);
        assertReviewed(options.reviewed, shownDesign(hearth, await ownedPieces(deps.store, runId, hearth)));
      }
      const connectionId = imageConnectionFor(world.images, "background");
      if (!connectionId) throw new OtomeForgeError(503, "This world has no image connection.", "no-connection");
      const at = new Date().toISOString();
      const claim = await updateIfChanged(deps.store, stateTarget(runId), normalizeState, (current) => {
        const hearth = hearthOf(current);
        return { ...current, hearth: { ...hearth, art: { ...hearth.art, ...repainting(hearth.art, at) } } };
      });
      if (!claim) throw runNotFound();
      await paintRoom(deps, runId, at, connectionId, options);
      return shown();
    },
  );
}
