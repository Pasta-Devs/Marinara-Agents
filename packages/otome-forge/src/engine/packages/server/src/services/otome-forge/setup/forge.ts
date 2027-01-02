// Otome Hearth: the forge job that turns a new world's setup into a playable world
// Steps: `player-bible` (#2570: the protagonist's own bible, S/setup/player-bible.ts; a world begun before 0.54.0 has
// no such step and forges as it always did), `world-plan`, then `bible:<li>` for each love interest, then (with an
// image connection) `paint:<li>` and `paint:player`. A new world paints them by itself once the text steps are
// through, unless Ask before painting or prompt review holds them for the player's consent; a world that gains its
// connection later always waits for it.
// After a love interest's look is painted here, his faces are queued next, in the high lane (art/expressions.ts; only
// while Expressions is on).
// A love interest who arrives mid-story (S/story/introduce.ts) gets his steps on the next read (forgeCast).
// - Text steps run on the foreground lane, in the run's serial queue (runForeground), while the player watches the
//   progress screen. Each re-reads its step inside the queue and runs only while it is still `pending`.
// - The phase is `ready` once the world plan and every bible are done; painting can still be running.
// - A failed step waits for its Retry and is never retried by itself. A failed world plan holds the bibles back, and
//   a failed protagonist's bible holds the world plan (and so everything after it): the plan and the love interests'
//   bibles are written knowing the protagonist.
// - Paints run one at a time in their own queue per run, so a slow image never holds up the story, and only once
//   their love interest's bible (or, for the protagonist, their own bible, else the world plan) is done
//   (SH/forge.ts forgePrerequisite). The art route's tap (startPaintWithStep) answers once its record is
//   pending and paints on in the background.
// - A step that reads `running` with no live owner in this process (the server restarted), or `pending` with no job
//   left to run it, is shown and stored as `failed` (error "stopped"), with Retry.
// A step's `error` is an OtomeErrorCode when the failure has one, "stopped" after a restart, else "failed"; the
// English detail goes to the logs, and a failed paint keeps it on its paint record. A `provider` failure (#2594) keeps
// its connection and the provider's reason on the step (`provider`), for the player to read; so does a look the image
// connection refused (S/art/paint.ts paintClaimed), whose paint record keeps them too.
// Once every bible is done, the personality quiz's love-interest answers are queued as one background call (#2174,
// S/minigames/quiz.ts); the story never waits for it, and the quiz asks again for whatever is still missing.
// #2680: a card love interest whose look fails to paint stands in his card's sprites from
// the next read (S/art/engine-art.ts), which makes his paint step done (withEngineSteps); paintWithStep forgets the
// owner's Engine look on a failure so that read looks at his card again.
import type {
  Bible,
  ForgeStatus,
  ForgeStep,
  LiId,
  Paint,
  Player,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { isEngineArt } from "../../../../../client/src/features/otome-forge/shared/engine-art.js";
import { PLAYER_BIBLE_STEP, forgePrerequisite } from "../../../../../client/src/features/otome-forge/shared/forge.js";
import {
  answerOnceStarted,
  claimPaint,
  paintClaimed,
  paintIsLive,
  type ArtDeps,
  type LookOwner,
  type PaintClaimedOptions,
} from "../art/paint.js";
import { forgetEngineLook } from "../art/engine-art.js";
import type { OtomeArt } from "../art/expressions.js";
import type { BackgroundQueue } from "../background-queue.js";
import { ensureQuiz } from "../minigames/quiz.js";
import { bibleMessages, worldPlanMessages } from "../prompts.js";
import { generateJson, runForeground } from "../generation.js";
import { OtomeForgeError, runNotFound, liNotFound, badRequest, conflict, noConnection } from "../http.js";
import { ID_PREFIX, INDEX_ID, INDEX_TARGET, playerId, runDocTarget, unitId, worldId } from "../ids.js";
import { normalizeIndex } from "../schemas/index.js";
import { readRun } from "../schemas/state.js";
import { normalizePlayer } from "../schemas/player.js";
import { BibleReplySchema, normalizeUnit } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import { queueAlternateFormArt, syncAlternateFormItem } from "../items/alternate-form.js";
import { checkBible } from "./bible.js";
import { writePlayerBible } from "./player-bible.js";
import { castOf, normalizeWorldPlan, withPersonaStoryAbout, WorldPlanSchema, type WorldPlan } from "./cast.js";
import { intimacyOpen } from "../../../../../client/src/features/otome-forge/shared/content.js";

/**
 * The background lane, when there is one, takes the personality quiz's answers once every bible is written; the art
 * service, when there is one, a painted love interest's faces.
 */
export type ForgeDeps = ArtDeps & {
  background?: BackgroundQueue;
  art?: Pick<OtomeArt, "queueExpressions"> & Partial<Pick<OtomeArt, "active">>;
};

const itemArtDeps = (deps: ForgeDeps) => ({
  ...deps,
  art: deps.art?.active ? { active: deps.art.active } : undefined,
});

export const WORLD_PLAN_STEP = "world-plan";
export { PLAYER_BIBLE_STEP };
export const PLAYER_PAINT_STEP = "paint:player";
export const bibleStepId = (li: LiId) => `bible:${li}`;
export const paintStepId = (owner: LookOwner) => (owner === "player" ? PLAYER_PAINT_STEP : `paint:${owner.slice(3)}`);

const STOPPED = "stopped";
const FAILED = "failed";

const isTextStep = (id: string) => id === WORLD_PLAN_STEP || id === PLAYER_BIBLE_STEP || id.startsWith("bible:");
function paintOwner(stepId: string): LookOwner | null {
  if (stepId === PLAYER_PAINT_STEP) return "player";
  return stepId.startsWith("paint:") ? (`li:${stepId.slice("paint:".length)}` as LookOwner) : null;
}

/** One paint step per love interest and the protagonist's: pending when `auto`, else waiting for the player's tap. */
function paintSteps(liIds: readonly LiId[], auto = false): ForgeStep[] {
  return [...liIds.map((li) => `li:${li}` as LookOwner), "player" as const].map((owner): ForgeStep => ({
    id: paintStepId(owner),
    state: auto ? "pending" : "waiting-consent",
    paid: true,
  }));
}

/**
 * The steps a new world starts with; the paint steps only when it has an image connection, pending when `auto` (neither
 * Ask before painting nor prompt review holds them), so the text job queues them once it is through. #2570:
 * `playerBible` puts the protagonist's bible first (POST /runs asks for it; without it the steps are an older world's),
 * and `playerPictured` settles the protagonist's paint for a picture the player uploaded, so nothing pays to paint
 * over it. #2925: love interests from a Bibles file come with their bible (`written`: his bible step is done, and costs
 * no call) and, when the file had one, their portrait (`pictured`: his paint step is done).
 */
export function initialForge(
  liIds: readonly LiId[],
  withImages: boolean,
  auto = false,
  {
    playerBible = false,
    playerPictured = false,
    written = [],
    pictured = [],
  }: { playerBible?: boolean; playerPictured?: boolean; written?: readonly LiId[]; pictured?: readonly LiId[] } = {},
): ForgeStatus {
  const painted = new Set([
    ...(playerPictured ? [PLAYER_PAINT_STEP] : []),
    ...pictured.map((li) => paintStepId(`li:${li}`)),
  ]);
  return {
    phase: "forging",
    steps: [
      ...(playerBible ? [{ id: PLAYER_BIBLE_STEP, state: "pending" } satisfies ForgeStep] : []),
      { id: WORLD_PLAN_STEP, state: "pending" },
      ...liIds.map((li): ForgeStep => ({ id: bibleStepId(li), state: written.includes(li) ? "done" : "pending" })),
      ...(withImages
        ? paintSteps(liIds, auto).map((step): ForgeStep => (painted.has(step.id) ? { ...step, state: "done" } : step))
        : []),
    ],
  };
}

/**
 * The forge with each missing paint step added, waiting for consent: a world made without images that gains an image
 * connection in Settings. Existing steps are kept as they are, so nothing is repainted and nothing paints untapped.
 */
export function withPaintSteps(forge: ForgeStatus): ForgeStatus {
  const liIds = forge.steps.filter((step) => step.id.startsWith("bible:")).map((step) => step.id.slice(6));
  const have = new Set(forge.steps.map((step) => step.id));
  const missing = paintSteps(liIds).filter((step) => !have.has(step.id));
  return missing.length ? { ...forge, steps: [...forge.steps, ...missing] } : forge;
}

/**
 * #2147: the forge with each paint step done that waits for consent or failed while its owner already wears Engine art
 * (S/art/engine-art.ts), so nothing offers to pay for it. A failed Repaint keeps its Engine portrait but leaves no url
 * on the record, so it stays failed, with Retry. #2570: so is the protagonist's step that waits for consent while they
 * have a ready picture: one the player uploaded (S/art/player-avatar.ts) before the world had an image connection;
 * #2925: and a love interest's, whose portrait came with him from a Bibles file (S/setup/bible-file.ts).
 */
export function withEngineSteps(
  forge: ForgeStatus,
  { player, units }: { player: Pick<Player, "art">; units: ReadonlyArray<Pick<Unit, "id" | "art">> },
): ForgeStatus {
  const engine = new Set([
    ...(isEngineArt(player.art?.url) ? [PLAYER_PAINT_STEP] : []),
    ...units.filter((unit) => isEngineArt(unit.art?.url)).map((unit) => paintStepId(`li:${unit.id}`)),
  ]);
  // ponytail: an uploaded picture is told only by its ready record beside a step still waiting for consent (a painted
  // look always leaves its step done); should a painted look ever wait there too, mark uploads on their documents.
  const ready = (art?: Paint) => art?.state === "ready" && !!art.url;
  const pictured = new Set([
    ...(ready(player.art) ? [PLAYER_PAINT_STEP] : []),
    ...units.filter((unit) => ready(unit.art)).map((unit) => paintStepId(`li:${unit.id}`)),
  ]);
  const settles = (step: ForgeStep) =>
    (engine.has(step.id) && (step.state === "waiting-consent" || step.state === "failed")) ||
    (pictured.has(step.id) && step.state === "waiting-consent");
  if (!forge.steps.some(settles)) return forge;
  return {
    ...forge,
    steps: forge.steps.map((step): ForgeStep => {
      if (!settles(step)) return step;
      const { error: _error, provider: _provider, ...rest } = step;
      return { ...rest, state: "done" };
    }),
  };
}

// Jobs and owners alive in this process

const textJobs = new Map<string, number>();
const paintJobs = new Map<string, number>();
const liveTextSteps = new Set<string>();
const paintLane = (runId: string) => `${runId}#paint`;

function schedule(
  deps: ForgeDeps,
  jobs: Map<string, number>,
  lane: string,
  runId: string,
  task: () => Promise<void>,
): void {
  jobs.set(runId, (jobs.get(runId) ?? 0) + 1);
  void runForeground(lane, task)
    .catch((error) =>
      // A run deleted mid-forge ends its job here: every write refuses to bring the run back.
      error instanceof OtomeForgeError && error.code === "not-found"
        ? deps.runtime.logger.info("[otome-forge] The forge job for %s ended: the run was deleted", runId)
        : deps.runtime.logger.error(error, "Otome Hearth: the forge job for %s stopped", runId),
    )
    .finally(() => {
      const left = (jobs.get(runId) ?? 1) - 1;
      if (left > 0) jobs.set(runId, left);
      else jobs.delete(runId);
    });
}

/**
 * Counts a job for the run before its step is stored as pending, so a concurrent settleForge never takes that step
 * for one whose job stopped. Release it once the real job is scheduled (or the write failed).
 */
function holdJob(jobs: Map<string, number>, runId: string): () => void {
  jobs.set(runId, (jobs.get(runId) ?? 0) + 1);
  return () => {
    const left = (jobs.get(runId) ?? 1) - 1;
    if (left > 0) jobs.set(runId, left);
    else jobs.delete(runId);
  };
}

/** Resolves once every forge job queued for the run so far has finished (tests, and anything that must wait). */
export async function forgeSettled(runId: string): Promise<void> {
  await runForeground(runId, async () => undefined);
  await runForeground(paintLane(runId), async () => undefined);
}

// The world document

const stepOf = (world: World, id: string) => world.forge.steps.find((step) => step.id === id);

/** The step `stepId` waits for is done, or it waits for none. */
function prerequisiteDone(world: World, stepId: string): boolean {
  const prerequisite = forgePrerequisite(stepId, world.forge);
  return !prerequisite || stepOf(world, prerequisite)?.state === "done";
}

/**
 * A paint step may run once its look exists: the love interest's bible, or (protagonist) their own bible, else the
 * world plan.
 */
function paintReady(world: World, stepId: string): boolean {
  return !!paintOwner(stepId) && prerequisiteDone(world, stepId);
}

function withStep(world: World, id: string, patch: Partial<ForgeStep>): World {
  return {
    ...world,
    forge: {
      ...world.forge,
      steps: world.forge.steps.map((step) => {
        if (step.id !== id) return step;
        const { error: _error, provider: _provider, ...rest } = step;
        return { ...rest, ...patch };
      }),
    },
  };
}

/** Changes the run's world and recomputes the phase; a deleted world stays deleted (404). */
async function updateWorld(deps: ForgeDeps, runId: string, change: (world: World) => World): Promise<World> {
  const world = await deps.store.updateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (current): World => {
    const next = change(current);
    const ready = next.forge.steps.filter((step) => isTextStep(step.id)).every((step) => step.state === "done");
    return { ...next, forge: { ...next.forge, phase: ready ? "ready" : "forging" } };
  });
  if (!world) throw runNotFound();
  return world;
}

const readWorld = (deps: ForgeDeps, runId: string) => deps.store.readDoc(worldId(runId), normalizeWorld);

const errorCode = (error: unknown) => (error instanceof OtomeForgeError && error.code) || FAILED;

/** A failed step: its code, and a provider failure's connection and reason (#2594). */
const failedStep = (error: unknown): Partial<ForgeStep> => ({
  state: "failed",
  error: errorCode(error),
  ...(error instanceof OtomeForgeError && error.provider ? { provider: error.provider } : {}),
});

/** The world with every stale step failed: running with no live owner, or pending with no job left to run it. */
function settled(world: World, runId: string): World {
  const textLive = textJobs.has(runId);
  const paintLive = paintJobs.has(runId);
  let changed = false;
  const steps = world.forge.steps.map((step): ForgeStep => {
    const owner = paintOwner(step.id);
    // A pending text step held back by the one before it (a failed world plan, a failed protagonist's bible) waits.
    const stale = isTextStep(step.id)
      ? (step.state === "running" && !liveTextSteps.has(`${runId}|${step.id}`)) ||
        (step.state === "pending" && !textLive && prerequisiteDone(world, step.id))
      : !!owner &&
        ((step.state === "running" && !paintIsLive(runId, owner)) ||
          (step.state === "pending" && !textLive && !paintLive && paintReady(world, step.id)));
    if (!stale) return step;
    changed = true;
    return { ...step, state: "failed", error: STOPPED };
  });
  return changed ? { ...world, forge: { ...world.forge, steps } } : world;
}

/**
 * The run's world with stale steps stored as failed (GET /runs/:run and the forge routes call this first), or null
 * when the run has no world.
 */
export async function settleForge(deps: ForgeDeps, runId: string): Promise<World | null> {
  const world = await readWorld(deps, runId);
  if (!world || settled(world, runId) === world) return world;
  return updateWorld(deps, runId, (current) => settled(current, runId));
}

// Text steps

/** Runs one text step if it is still pending: running, then `write` (which marks it done), or failed. */
async function runTextStep(deps: ForgeDeps, runId: string, stepId: string, write: () => Promise<void>) {
  const current = await readWorld(deps, runId);
  if (!current || stepOf(current, stepId)?.state !== "pending") return;
  const key = `${runId}|${stepId}`;
  liveTextSteps.add(key);
  try {
    let claimed = false;
    await updateWorld(deps, runId, (world) => {
      claimed = stepOf(world, stepId)?.state === "pending";
      return claimed ? withStep(world, stepId, { state: "running" }) : world;
    });
    if (!claimed) return;
    try {
      await write();
    } catch (error) {
      if (error instanceof OtomeForgeError) {
        deps.runtime.logger.warn("[otome-forge] forge step %s failed: %s", stepId, error.message);
      } else {
        deps.runtime.logger.error(error, "Otome Hearth: forge step %s failed", stepId);
      }
      await updateWorld(deps, runId, (world) => withStep(world, stepId, failedStep(error)));
    }
  } finally {
    liveTextSteps.delete(key);
  }
}

/** The run's love interests in setup order (the order of their bible steps). */
async function readCast(deps: ForgeDeps, runId: string) {
  const run = await readRun(deps.store, runId);
  if (!run) throw runNotFound();
  const order = run.world.forge.steps.filter((step) => step.id.startsWith("bible:")).map((step) => step.id.slice(6));
  const units = order.flatMap((li) => run.units.filter((unit) => unit.id === li));
  return { ...run, player: await withPersonaStoryAbout(deps.runtime, run.player), units };
}

async function writeWorldPlan(deps: ForgeDeps, runId: string, debugMode: boolean): Promise<void> {
  const { world, player, units } = await readCast(deps, runId);
  const cast = await castOf(deps.runtime, units);
  const centralMystery = world.centralMystery !== false;
  const { value } = await generateJson(deps, {
    runId,
    job: "structured",
    label: "world-plan",
    messages: worldPlanMessages({ world, player, cast }),
    schema: WorldPlanSchema,
    normalize: (reply) => {
      const plan = normalizeWorldPlan(reply, cast, { centralMystery });
      return typeof plan === "string" ? plan : reply;
    },
    maxTokens: 3000,
    debugMode,
    lane: "foreground",
  });
  const plan = normalizeWorldPlan(value, cast, { centralMystery }) as WorldPlan;
  await updateWorld(deps, runId, (current) =>
    withStep(
      {
        ...current,
        title: current.title.trim() || plan.title,
        setting: plan.setting,
        mystery: plan.mystery,
        web: plan.web,
        openingSituation: plan.openingSituation,
      },
      WORLD_PLAN_STEP,
      { state: "done" },
    ),
  );
  // A world started without a title takes the plan's, in the run list too.
  const runKey = runId.slice(ID_PREFIX.length);
  const index = await deps.store.readDoc(INDEX_ID, normalizeIndex);
  if (plan.title && index?.runs.some((run) => run.runKey === runKey && !run.title.trim())) {
    await deps.store.updateDoc(INDEX_TARGET, normalizeIndex, (current) => ({
      ...current,
      runs: current.runs.map((run) =>
        run.runKey === runKey && !run.title.trim() ? { ...run, title: plan.title } : run,
      ),
    }));
  }
}

/** The voice a love interest's look gives him until one is chosen. */
export const VOICE_GENDER = { man: "male", woman: "female", person: "" } as const;

async function writeBible(deps: ForgeDeps, runId: string, li: LiId, debugMode: boolean): Promise<void> {
  const { world, player, units } = await readCast(deps, runId);
  const unit = units.find((candidate) => candidate.id === li);
  if (!unit) throw liNotFound();
  const others = units.filter((candidate) => candidate.id !== li);
  const [member] = await castOf(deps.runtime, [unit], { includeExamples: true });
  const context = {
    pronouns: unit.pronouns,
    others: others.map(({ id, name }) => ({ id, name })),
    intimacy: intimacyOpen(world.content),
    reply: true,
  };
  const { value } = await generateJson(deps, {
    runId,
    job: "structured",
    label: `bible/${li}`,
    messages: bibleMessages({ world, player, member, others: others.map((other) => ({ unit: other })) }),
    trimmable: [member?.exampleDialogue ?? ""],
    schema: BibleReplySchema,
    normalize: (bible) => checkBible(bible, context),
    maxTokens: 5000,
    debugMode,
    lane: "foreground",
  });
  // checkBible already stripped hasAlternateForm and normalized alternateForm to Bible.
  const bible = value as Bible;
  const saved = await deps.store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => ({
    ...current,
    bible,
    bibleEdited: false,
    identityLine: bible.look.identityLine,
    outfitLine: bible.look.outfitLine,
    voiceGender: current.voiceGender || VOICE_GENDER[bible.look.presentation],
  }));
  if (!saved) throw liNotFound();
  // #2646: AI-generated alternate forms start spoilered in the Wardrobe and paint once his portrait is ready.
  if (bible.alternateForm) {
    await syncAlternateFormItem(itemArtDeps(deps), runId, li, bible.alternateForm, {
      revealed: false,
      paint: false,
      debugMode,
    });
  }
  await updateWorld(deps, runId, (current) => withStep(current, bibleStepId(li), { state: "done" }));
}

/**
 * #2570: the protagonist's bible, saved with the look it gives them, then its step is done. A bible already there (a
 * run of this step that stopped before it was marked) stands, and costs no second call.
 */
async function writePlayerBibleStep(deps: ForgeDeps, runId: string, debugMode: boolean): Promise<void> {
  const player = await deps.store.readDoc(playerId(runId), normalizePlayer);
  if (!player?.bible) await writePlayerBible(deps, runId, { debugMode });
  await updateWorld(deps, runId, (current) => withStep(current, PLAYER_BIBLE_STEP, { state: "done" }));
}

/** The text steps in order, each held back by a failed one before it; then, once every bible is done, the quiz. */
async function writeTextSteps(deps: ForgeDeps, runId: string, debugMode: boolean): Promise<void> {
  // #2570: first, where the world has the step (a world from before it has none, and this does nothing).
  await runTextStep(deps, runId, PLAYER_BIBLE_STEP, () => writePlayerBibleStep(deps, runId, debugMode));
  const begun = await readWorld(deps, runId);
  if (!begun || !prerequisiteDone(begun, WORLD_PLAN_STEP)) return;
  await runTextStep(deps, runId, WORLD_PLAN_STEP, () => writeWorldPlan(deps, runId, debugMode));
  const world = await readWorld(deps, runId);
  if (!world || stepOf(world, WORLD_PLAN_STEP)?.state !== "done") return;
  for (const step of world.forge.steps) {
    if (!step.id.startsWith("bible:") || step.state !== "pending") continue;
    const li = step.id.slice("bible:".length);
    await runTextStep(deps, runId, step.id, () => writeBible(deps, runId, li, debugMode));
  }
  const after = await readWorld(deps, runId);
  const bibles = after?.forge.steps.filter((step) => step.id.startsWith("bible:")) ?? [];
  if (bibles.length && bibles.every((step) => step.state === "done")) {
    void ensureQuiz(deps, runId, { debugMode }).catch((error: unknown) =>
      deps.runtime.logger.warn(
        "[otome-forge] The quiz's answers were not queued: %s",
        error instanceof Error ? error.message : String(error),
      ),
    );
  }
}

async function runTextSteps(deps: ForgeDeps, runId: string, debugMode: boolean): Promise<void> {
  if (!(await readWorld(deps, runId))) return;
  await writeTextSteps(deps, runId, debugMode);
  // Paints the player consented to while the text was being written, even when a later text step failed: #2570's
  // protagonist's look exists once their bible does, and a paint left pending with no job is failed as stopped.
  const after = await readWorld(deps, runId);
  if (after?.forge.steps.some((step) => step.state === "pending" && paintReady(after, step.id))) {
    schedulePaints(deps, runId, debugMode);
  }
}

function scheduleText(deps: ForgeDeps, runId: string, debugMode: boolean): void {
  schedule(deps, textJobs, runId, runId, () => runTextSteps(deps, runId, debugMode));
}

/** Starts a new world's text steps in the background (POST /runs calls this once the run's documents exist). */
export function startForge(deps: ForgeDeps, runId: string, { debugMode }: { debugMode: boolean }): void {
  scheduleText(deps, runId, debugMode);
}

// Paint steps

/**
 * Paints the owner's look after an explicit tap, keeping its forge step (when the world has one) in step: running,
 * then done or failed. A 409 `busy` while that look is already being painted.
 */
export async function paintWithStep(
  deps: ForgeDeps,
  runId: string,
  owner: LookOwner,
  options: PaintClaimedOptions & { review?: boolean },
): Promise<Paint> {
  const release = claimPaint(runId, owner);
  const stepId = paintStepId(owner);
  try {
    const world = await readWorld(deps, runId);
    if (!world) throw runNotFound();
    const hasStep = !!stepOf(world, stepId);
    const mark = (patch: Partial<ForgeStep>) =>
      hasStep ? updateWorld(deps, runId, (current) => withStep(current, stepId, patch)) : Promise.resolve(world);
    await mark({ state: "running" });
    let paint: Paint;
    try {
      paint = await paintClaimed(deps, runId, owner, options);
    } catch (error) {
      await mark(failedStep(error));
      throw error;
    }
    // #2594: a look the image connection refused says so on its step, as a text step's provider failure does.
    await mark(
      paint.state === "ready"
        ? { state: "done" }
        : paint.provider
          ? { state: "failed", error: "provider", provider: paint.provider }
          : { state: "failed", error: FAILED },
    );
    // #2680: the next read offers a card love interest his card's sprites, even when it read that card before.
    if (paint.state === "failed") forgetEngineLook(runId, owner);
    // #2646: once a love interest's portrait is ready, paint their alternate form if they have one.
    if (paint.state === "ready" && owner.startsWith("li:")) {
      void queueAlternateFormArt(itemArtDeps(deps), runId, owner.slice(3), {
        debugMode: options.debugMode,
        review: options.review,
      }).catch((error: unknown) =>
        deps.runtime.logger.warn(
          "[otome-forge] alternate form paint for %s stopped: %s",
          owner.slice(3),
          error instanceof Error ? error.message : String(error),
        ),
      );
    }
    return paint;
  } finally {
    release();
  }
}

/**
 * The art route's tap (Repaint, a reviewed Paint the cast): paintWithStep, answered with the record once it is
 * pending, while the paid paint goes on in the background (answerOnceStarted). Another paint of that look (409 `busy`),
 * no image connection or no bible yet is still the answer.
 */
export const startPaintWithStep = (
  deps: ForgeDeps,
  runId: string,
  owner: LookOwner,
  options: Omit<PaintClaimedOptions, "started"> & { review?: boolean },
): Promise<Paint> =>
  answerOnceStarted(deps, owner, (started) => paintWithStep(deps, runId, owner, { ...options, started }));

async function runPaintSteps(deps: ForgeDeps, runId: string, debugMode: boolean): Promise<void> {
  // Each step at most once per pass: one that could not even start stays pending for settleForge to fail.
  const tried = new Set<string>();
  for (;;) {
    const world = await readWorld(deps, runId);
    const next = world?.forge.steps.find(
      (step) => step.state === "pending" && !tried.has(step.id) && paintReady(world, step.id),
    );
    const owner = next && paintOwner(next.id);
    if (!next || !owner) return;
    tried.add(next.id);
    // #2147: an owner who took Engine art since the tap (S/art/engine-art.ts) is not painted by itself.
    const unit = owner === "player" ? null : await deps.store.readDoc(unitId(runId, owner.slice(3)), normalizeUnit);
    const art = owner === "player" ? (await deps.store.readDoc(playerId(runId), normalizePlayer))?.art : unit?.art;
    if (isEngineArt(art?.url)) {
      await updateWorld(deps, runId, (current) =>
        stepOf(current, next.id)?.state === "pending" ? withStep(current, next.id, { state: "done" }) : current,
      );
      if (owner.startsWith("li:")) {
        void queueAlternateFormArt(itemArtDeps(deps), runId, owner.slice(3), { debugMode }).catch((error: unknown) =>
          deps.runtime.logger.warn(
            "[otome-forge] alternate form paint for %s stopped: %s",
            owner.slice(3),
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
      continue;
    }
    try {
      const paint = await paintWithStep(deps, runId, owner, { debugMode });
      // His faces for the look just painted, as a change of look queues them (routes/wardrobe.ts), but in the high lane
      // (#2448), so they come right after his portrait rather than behind the scene art painted meanwhile.
      if (paint.state === "ready" && unit) {
        deps.art?.queueExpressions(
          runId,
          { segments: [{ speaker: unit.name, text: "…" }], choices: [] },
          { debugMode, lane: "high" },
        );
      }
    } catch (error) {
      // `busy`: a tap on the art route is painting this look already, and that paint owns the step.
      if (!(error instanceof OtomeForgeError && error.code === "busy")) {
        deps.runtime.logger.warn("[otome-forge] forge paint %s failed: %s", next.id, String(error));
      }
    }
  }
}

function schedulePaints(deps: ForgeDeps, runId: string, debugMode: boolean): void {
  schedule(deps, paintJobs, paintLane(runId), runId, () => runPaintSteps(deps, runId, debugMode));
}

/**
 * #2570: a picture the player uploaded is the protagonist's look (S/art/player-avatar.ts), so their paint step, where
 * the world has one that is not done, is done: nothing pays to paint over it. The world as saved.
 */
export async function settlePlayerPaint(deps: ForgeDeps, runId: string): Promise<World> {
  return updateWorld(deps, runId, (current) => {
    const step = stepOf(current, PLAYER_PAINT_STEP);
    return step && step.state !== "done" ? withStep(current, PLAYER_PAINT_STEP, { state: "done" }) : current;
  });
}

// Retry and consent (the forge routes)

/** Sends a failed step back to its queue. 404 for an unknown step, 409 `conflict` unless it failed. */
export async function retryForgeStep(
  deps: ForgeDeps,
  runId: string,
  stepId: string,
  { debugMode }: { debugMode: boolean },
): Promise<ForgeStatus> {
  const world = await settleForge(deps, runId);
  if (!world) throw runNotFound();
  const step = stepOf(world, stepId);
  if (!step) throw new OtomeForgeError(404, `No forge step ${stepId.slice(0, 80)}.`, "not-found");
  if (step.state !== "failed") throw conflict("Only a failed step can be retried.");
  const release = holdJob(isTextStep(stepId) ? textJobs : paintJobs, runId);
  try {
    const next = await updateWorld(deps, runId, (current) =>
      stepOf(current, stepId)?.state === "failed" ? withStep(current, stepId, { state: "pending" }) : current,
    );
    if (isTextStep(stepId)) scheduleText(deps, runId, debugMode);
    else schedulePaints(deps, runId, debugMode);
    return next.forge;
  } finally {
    release();
  }
}

/**
 * The player's consent to paint: each listed paint step that waits for it is queued, and paints once its look
 * exists. Steps in any other state are left alone, so a second tap never paints twice.
 */
export async function consentForge(
  deps: ForgeDeps,
  runId: string,
  stepIds: readonly string[],
  { debugMode }: { debugMode: boolean },
): Promise<ForgeStatus> {
  if (stepIds.some((id) => !paintOwner(id))) {
    throw badRequest("Only paint steps wait for consent.");
  }
  const world = await settleForge(deps, runId);
  if (!world) throw runNotFound();
  if (!world.images.connectionId) {
    throw noConnection();
  }
  const wanted = new Set(stepIds);
  const release = holdJob(paintJobs, runId);
  try {
    const next = await updateWorld(deps, runId, (current) => ({
      ...current,
      forge: {
        ...current.forge,
        steps: current.forge.steps.map((step) =>
          wanted.has(step.id) && step.state === "waiting-consent" ? { ...step, state: "pending" } : step,
        ),
      },
    }));
    schedulePaints(deps, runId, debugMode);
    return next.forge;
  } finally {
    release();
  }
}

/**
 * A love interest who joined mid-story (S/story/introduce.ts) gets the steps the cast was forged with, so Your cast can
 * paint him: a done `bible:<li>` and, with an image connection, `paint:<li>`. That one is done when he already has a look,
 * paints by itself unless Ask before painting or prompt review (`review`) holds it, and otherwise waits for the tap.
 * GET /runs/:run calls this, so someone who arrived before it gets theirs the next time the story opens. A world never
 * forged (no bible step) is left alone. Returns the world as saved.
 */
export async function forgeCast(
  deps: ForgeDeps,
  runId: string,
  run: { world: World; units: ReadonlyArray<Pick<Unit, "id" | "art">> },
  { debugMode, review }: { debugMode: boolean; review: boolean },
): Promise<World> {
  const newcomers = (world: World) =>
    world.forge.steps.some((step) => step.id.startsWith("bible:"))
      ? run.units.filter((unit) => !stepOf(world, bibleStepId(unit.id)))
      : [];
  if (!newcomers(run.world).length) return run.world;
  const release = holdJob(paintJobs, runId);
  try {
    let queued = false;
    const world = await updateWorld(deps, runId, (current) => {
      const { connectionId, ask } = current.images;
      const added = newcomers(current).flatMap((unit): ForgeStep[] => [
        { id: bibleStepId(unit.id), state: "done" },
        ...(connectionId
          ? [
              {
                id: paintStepId(`li:${unit.id}`),
                state: unit.art?.state === "ready" ? "done" : ask || review ? "waiting-consent" : "pending",
                paid: true,
              } satisfies ForgeStep,
            ]
          : []),
      ]);
      queued = added.some((step) => step.state === "pending");
      return added.length
        ? { ...current, forge: { ...current.forge, steps: [...current.forge.steps, ...added] } }
        : current;
    });
    if (queued) schedulePaints(deps, runId, debugMode);
    return world;
  } finally {
    release();
  }
}
