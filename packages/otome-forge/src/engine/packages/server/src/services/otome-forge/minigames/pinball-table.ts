// ──────────────────────────────────────────────
// Otome Hearth: Pinball's painted table (0.65.0), optional, in the story's own look
// ──────────────────────────────────────────────
// Without it the table is drawn in Otome Hearth's own look (C/screens/dates/Pinball.tsx). With an image connection the
// player may paint a backdrop for it: ONE paid image (S/prompts.ts pinballTablePrompt: a place with nobody in it, made
// from the English tags of the places the story has been), on the connection that paints backgrounds, at a scene's
// size; the table's bumpers, lanes and flippers are drawn over it. The record is `state.pinball.table`, with the rules
// for paid work (S/art/paint.ts), as her painted room's (S/hearth/room-art.ts):
// - Only a tap paints it (POST .../pinball/table: Paint, Retry or Repaint). The tap is the consent Ask before painting
//   waits for, and it carries the prompt as the player reviewed it (POST .../pinball/table/prompt).
// - The record is saved pending before the paid call and read again right before it (still the one this paint marked,
//   the connection unchanged, the story not ended); the image is saved only onto that record. A tap while it paints
//   waits for that paint, so no tap pays twice. A failure is kept beside the picture it would have replaced, and waits
//   for a tap. A repaint keeps the old picture until the new one is saved, then lets its gallery image go.
import type { Paint, RunState, World } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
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
import { assertNotEnded } from "../hearth/hearth.js";
import { OtomeForgeError } from "../http.js";
import { runDocTarget, stateId, worldId } from "../ids.js";
import { type ImagePrompt, SCENE_SIZE, pinballTablePrompt } from "../prompts.js";
import { normalizeState, readRun } from "../schemas/state.js";
import { normalizeWorld } from "../schemas/world.js";
import { pinballOf } from "./pinball.js";

/** The live-paint owner of the painted table. */
export const TABLE_OWNER: PaintOwner = "pinball:table";
/** Names the paint's prompt override and its gallery file. */
const TABLE_NAME = "Pinball table";
/** How many of the story's places theme the table: the first ones it went to, with tags. */
const TABLE_PLACES = 2;

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const stateTarget = (runId: string) => runDocTarget("state", stateId(runId));
const activeOf = (deps: ItemArtDeps) => () => !deps.art || deps.art.active();

/** The painted table as the client sees it (a pending one nothing paints here reads as stopped), or null before any. */
export function tableView(runId: string, state: Pick<RunState, "pinball">): Paint | null {
  return paintView(runId, TABLE_OWNER, pinballOf(state).table) ?? null;
}

/** The English tags of the story's first places that have them, which theme the table. */
export const tablePlaces = (world: Pick<World, "places">): string[] =>
  Object.values(world.places)
    .map((place) => place.tags.trim())
    .filter(Boolean)
    .slice(0, TABLE_PLACES);

/** The prompt the table's paid call sends, from the documents as they stand, with `edited` text kept and made safe. */
export async function tablePromptFor(
  deps: ItemArtDeps,
  runId: string,
  edited: Partial<ImagePrompt> = {},
): Promise<ImagePrompt> {
  const run = await readRun(deps.store, runId);
  if (!run) throw runNotFound();
  const style = await worldStyle(imagesOf(deps), run.world.images, "background");
  return pinballTablePrompt({ places: tablePlaces(run.world), world: run.world, style }, edited);
}

/** Paints the table its caller marked pending at `at`; resolves the record as left. */
function paintTable(
  deps: ItemArtDeps,
  runId: string,
  at: string,
  connectionId: string,
  { debugMode, edited }: { debugMode: boolean; edited?: Partial<ImagePrompt> },
) {
  const ours = (state: RunState | null) => {
    const table = state ? pinballOf(state).table : undefined;
    return table?.state === "pending" && table.at === at;
  };
  const images = imagesOf(deps);
  let built: ImagePrompt | undefined;
  return paintRecord(deps, {
    connectionId,
    label: "the Pinball table",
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
    // Built once the paint's turn comes, so the places, the rating and the style are the ones in force then.
    async prepare() {
      built = await tablePromptFor(deps, runId, edited);
    },
    async paint() {
      if (!built) throw new Error("The table was not prepared.");
      const image = await images.generateImage({
        connectionId,
        name: TABLE_NAME,
        prompt: built.prompt,
        negativePrompt: built.negativePrompt,
        ...SCENE_SIZE,
        debugMode,
      });
      return images.uploadToGallery({ image, name: TABLE_NAME, prompt: built.prompt });
    },
    async save(art) {
      let replaced: Paint | undefined;
      const result = await updateIfChanged(deps.store, stateTarget(runId), normalizeState, (current) => {
        // Nothing changes in a story that has ended, even when its paint was asked for before the end.
        if (!ours(current) || current.ended) return undefined;
        const pinball = pinballOf(current);
        replaced = pinball.table;
        return { ...current, pinball: { ...pinball, table: withKeptPicture(art, replaced) } };
      });
      if (!result?.changed) return false;
      const saved = result.value.pinball?.table;
      if (saved?.state === "ready") await releaseReplacedImage(deps, replaced, saved);
      return true;
    },
  });
}

/**
 * POST /runs/:run/pinball/table: the tap that paints the table now (Paint, Retry or Repaint). Waits for the paint and
 * resolves the record as left; a tap while it paints waits for that paint. 409 `locked` once the story has ended, 503
 * `no-connection` without an image connection.
 */
export async function paintTableNow(
  deps: ItemArtDeps,
  runId: string,
  options: { debugMode: boolean; edited?: Partial<ImagePrompt> },
): Promise<Paint | null> {
  const shown = async () => {
    const state = await deps.store.readDoc(stateId(runId), normalizeState);
    if (!state) throw runNotFound();
    return tableView(runId, state);
  };
  return tapPaint(
    runId,
    async () => TABLE_OWNER,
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
      const connectionId = imageConnectionFor(world.images, "background");
      if (!connectionId) throw new OtomeForgeError(503, "This world has no image connection.", "no-connection");
      const at = new Date().toISOString();
      const claim = await updateIfChanged(deps.store, stateTarget(runId), normalizeState, (current) => {
        const pinball = pinballOf(current);
        return { ...current, pinball: { ...pinball, table: repainting(pinball.table, at) } };
      });
      if (!claim) throw runNotFound();
      await paintTable(deps, runId, at, connectionId, options);
      return shown();
    },
  );
}
