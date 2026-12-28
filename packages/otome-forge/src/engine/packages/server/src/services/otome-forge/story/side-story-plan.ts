// Otome Hearth: the stories the Story screen plans in the background (#3107)
// A route or repair chapter, an extra, bond or friend's story and the epilogue are planned in a lane of their own
// (S/generation.ts sideStoryLane), so Messages, the games and the scenes go on meanwhile. The finale is planned in the
// main chapters' lane and saved the same way. The player is free while one is written, so what the plan was allowed by may be gone when it is
// done: a reply can open a grievance, and Settings can change the content. It is checked again right before the save.
import type { World } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { sexHandoff } from "../../../../../client/src/features/otome-forge/shared/content.js";
import { saveBackgroundPlan, sideStoryLane } from "../generation.js";
import { conflict, locked, runNotFound } from "../http.js";
import { readRun, type RunDocuments } from "../schemas/state.js";
import type { OtomeStore } from "../store.js";

export interface SideStoryOptions {
  debugMode: boolean;
  signal?: AbortSignal;
  /** Planned while the player goes on, in the side stories' lane; otherwise in the run's foreground queue. */
  background?: boolean;
}

/** The queue a story is planned in. */
export const laneOf = (runId: string, { background }: Pick<SideStoryOptions, "background">) =>
  background ? sideStoryLane(runId) : runId;

/**
 * Refuses a story planned in the background from `planned` when the run has moved on: 404 once it is deleted, 409
 * `locked` once it has ended, 409 `conflict` when its content settings changed. `check` is the story's own gate.
 */
export async function assertStillOpen(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  planned: World,
  check?: (run: RunDocuments) => void,
): Promise<void> {
  const run = await readRun(store, runId);
  if (!run) throw runNotFound();
  if (run.state.ended) throw locked("This story has ended.");
  if (
    JSON.stringify(run.world.content) !== JSON.stringify(planned.content) ||
    sexHandoff(run.world) !== sexHandoff(planned)
  ) {
    throw conflict("Content settings changed while the story was being planned.");
  }
  check?.(run);
}

/** Saves a planned story: at once, or for one planned in the background, in the run's queue once it is still open. */
export function saveSideStory<T>(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  { background, signal }: Pick<SideStoryOptions, "background" | "signal">,
  planned: World,
  check: ((run: RunDocuments) => void) | undefined,
  save: () => Promise<T>,
): Promise<T> {
  if (!background) return save();
  return saveBackgroundPlan(runId, signal, async () => {
    await assertStillOpen(store, runId, planned, check);
    return save();
  });
}
