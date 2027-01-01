// Otome Hearth: paid paints and their records
// A look is painted only after an explicit tap (the forge's consent or the art route). Its record follows GF's rules
// for paid work: `pending` is saved before the paid call, a failure is saved as `failed` and is never repainted
// without another tap, and a `pending` record with no live owner in this process (the server restarted mid-paint) is
// shown as `stopped` (paintView, which every view of the run, its world, a beat and its scene applies). The previous
// portrait stays until a new one is saved, then its gallery image is deleted.
//
// Places, story CGs and expressions are painted the same way, through one lane per image connection (paintSlot): one
// paid image at a time, taps and scene art ahead of background faces. paintRecord is the shared lifecycle of a scene
// paint: right before the paid call it checks the record is still the one this paint marked pending, and it saves the
// result only onto that record, so a rewritten beat, a deleted run or a setting turned off never receives (or pays for)
// an image meant for something else; an image nothing keeps is deleted from the gallery again.
// Your cast's taps (Repaint, Repaint expressions, a reviewed Paint the cast) answer once their record is pending
// (answerOnceStarted), and the paint goes on in the background, whether the player stays or leaves.
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import type {
  LiId,
  Paint,
  Player,
  Presentation,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { providerReason } from "../generation.js";
import { runNotFound, liNotFound, conflict, busy, noConnection } from "../http.js";
import { isLiId, playerId, runDocTarget, unitId, worldId } from "../ids.js";
import { normalizePlayer } from "../schemas/player.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import { readPersona } from "../setup/cast.js";
import type { DocTarget, Normalize, OtomeStore } from "../store.js";
import {
  GALLERY_REF_PREFIX,
  galleryRef,
  imageClientFor,
  ImageProviderError,
  type ImageClient,
  type ImageSubject,
  worldStyle,
  type PaintedImage,
} from "./image-client.js";
import { cutLikeness } from "./cg.js";
import type { FilmFiles } from "./film.js";
import { type ChildTag, childTag, type ImagePrompt, LOOK_SIZE, lookPrompt } from "../prompts.js";

/** Whose look: the protagonist, or `li:<li id>`. */
export type LookOwner = "player" | `li:${LiId}`;

export interface ArtDeps {
  runtime: Pick<
    CapabilityRuntimeHost,
    "languageModels" | "json" | "logger" | "isDebugAgentsEnabled" | "integrations" | "resources"
  >;
  store: OtomeStore;
  /** The loopback client by default; tests pass a fake. */
  images?: ImageClient;
  /** #3169: the package's own folder (Capability API 1.866), which holds the films of animated scenes. */
  files?: FilmFiles;
}

const ERROR_MAX = 300;

export const imagesOf = (deps: ArtDeps) => deps.images ?? imageClientFor(deps.runtime);

export function parseLookOwner(value: unknown): LookOwner | null {
  if (value === "player") return "player";
  return typeof value === "string" && value.startsWith("li:") && isLiId(value.slice(3)) ? (value as LookOwner) : null;
}

// Live paints in this process

/**
 * Whose paint: a look (`player`, `li:<id>`), a place (`place:<key>`), a story CG (`cg:<key>/<i>@<written at>`),
 * (S/art/outfits.ts) an item's art (`item:<item id>`) or a couple set's pair portrait (`item:<her look's id>/pair`),
 * (#2044, S/art/stickers.ts) a chat sticker (`sticker:<sticker id>`), (#2087, S/minigames/photo-shoot.ts) a Photo
 * Shoot photo (`photo:<photo id>`), (#2138, S/art/figurine.ts) a love interest's Shop figurine (`figurine:<li id>`),
 * (#2151, S/art/tarot-deck.ts) a card of the Tarot deck (`tarot:<deckKey>`), (S/art/side-sprites.ts) a
 * recurring side character's sprite (`side:<record key>`), (S/art/kittens.ts) a Kitty Cards kitten
 * (`kitten:<player or li id>`), (S/art/expressions.ts) the faces Repaint expressions paints (`faces:<li id>`),
 * (#2542, S/hearth) her painted room (`hearth:room`) or a letter's drawing (`hearth:<letter id>`),
 * (S/minigames/pinball-table.ts) Pinball's painted table (`pinball:table`), or (#3169, S/art/film.ts) an animated
 * scene's film (`film:<key>/<i>@<written at>`).
 */
export type PaintOwner =
  | LookOwner
  | `place:${string}`
  | `cg:${string}`
  | `film:${string}`
  | `item:${string}`
  | `sticker:${string}`
  | `photo:${string}`
  | `figurine:${string}`
  | `tarot:${string}`
  | `side:${string}`
  | `kitten:${string}`
  | `faces:${string}`
  | `hearth:${string}`
  | `pinball:${string}`;

/** A live paint; `threw` once a tap's paint ended in a throw (a refusal), for the taps that waited on it. */
const live = new Map<string, { settled: Promise<void>; settle: () => void; threw?: boolean }>();
const liveKey = (runId: string, owner: PaintOwner) => `${runId}|${owner}`;

export function paintIsLive(runId: string, owner: PaintOwner): boolean {
  return live.has(liveKey(runId, owner));
}

/** The owners whose paint is live in run `runId` now, so a read can tell what was painting when it began. */
export function livePaints(runId: string): Set<string> {
  const prefix = `${runId}|`;
  return new Set([...live.keys()].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length)));
}

/** Marks the owner's paint live in this process and returns its release, or null while another one is. */
export function startPaint(runId: string, owner: PaintOwner): (() => void) | null {
  const key = liveKey(runId, owner);
  if (live.has(key)) return null;
  let settle = () => {};
  const settled = new Promise<void>((resolve) => (settle = resolve));
  const entry = { settled, settle };
  live.set(key, entry);
  return () => {
    if (live.get(key) === entry) live.delete(key);
    settle();
  };
}

/** Resolves once the owner's live paint, if there is one, has ended. */
export function paintSettled(runId: string, owner: PaintOwner): Promise<void> {
  return live.get(liveKey(runId, owner))?.settled ?? Promise.resolve();
}

/**
 * A tap's paint, as the owner's only live paint in this process. A tap that finds another paint live waits for it:
 * when that one left the record ready or failed, the tap answers with it, so no tap pays twice; when it painted
 * nothing (an automatic pass that only looked, or left it waiting), the tap goes ahead itself. `after` learns whether
 * the paint it waited on was a tap's that threw (#2299): a repaint can then tell a record that tap left untouched, which
 * is no answer to it, from one it painted.
 */
export async function tapPaint<T>(
  runId: string,
  owner: () => Promise<PaintOwner>,
  after: (waited: { threw: boolean }) => Promise<{ value: T; art?: Paint }>,
  paint: () => Promise<T>,
): Promise<T> {
  for (;;) {
    const current = await owner();
    const release = startPaint(runId, current);
    if (release) {
      try {
        return await paint();
      } catch (error) {
        // Marked before the release below wakes the taps waiting on it.
        const entry = live.get(liveKey(runId, current));
        if (entry) entry.threw = true;
        throw error;
      } finally {
        release();
      }
    }
    const waited = live.get(liveKey(runId, current));
    await (waited?.settled ?? Promise.resolve());
    const left = await after({ threw: !!waited?.threw });
    if (left.art?.state === "ready" || left.art?.state === "failed") return left.value;
  }
}

/**
 * A tap's paint, answered once it has started: `paint` calls `started` with its record once that is pending,
 * and the answer is that record while the paint goes on. What `paint` throws before then is the answer, as it was; what
 * it throws after is logged.
 */
export function answerOnceStarted(
  deps: Pick<ArtDeps, "runtime">,
  what: string,
  paint: (started: (record: Paint) => void) => Promise<Paint>,
): Promise<Paint> {
  return new Promise<Paint>((resolve, reject) => {
    let started = false;
    paint((record) => {
      started = true;
      resolve(record);
    }).then(resolve, (error: unknown) => {
      if (!started) return reject(error);
      deps.runtime.logger.warn(
        "[otome-forge] painting %s stopped: %s",
        what,
        error instanceof Error ? error.message : String(error),
      );
    });
  });
}

/** Claims the owner's look for one paint (a 409 `busy` while another runs) and returns the release. */
export function claimPaint(runId: string, owner: PaintOwner): () => void {
  const release = startPaint(runId, owner);
  if (!release) throw busy("This look is already being painted.");
  return release;
}

/** The record as the client should see it: `pending` with no live owner here is `stopped`. */
export function paintView<T extends Pick<Paint, "state">>(
  runId: string,
  owner: PaintOwner,
  paint: T | undefined,
): T | undefined {
  return paint?.state === "pending" && !paintIsLive(runId, owner) ? { ...paint, state: "stopped" } : paint;
}

// One paid image at a time per image connection

/** `high`: taps and scene art (places, CGs); `low`: background faces, which wait for every `high` paint. */
export type PaintLane = "high" | "low";

interface Lanes {
  busy: boolean;
  high: Array<() => void>;
  low: Array<() => void>;
}

const lanes = new Map<string, Lanes>();

function nextPaint(connectionId: string, queue: Lanes) {
  if (queue.busy) return;
  const start = queue.high.shift() ?? queue.low.shift();
  if (!start) {
    if (lanes.get(connectionId) === queue) lanes.delete(connectionId);
    return;
  }
  queue.busy = true;
  start();
}

/**
 * Runs `task` once every earlier paint on the connection has finished: one paid image at a time, `high` before `low`.
 * A task must not wait on another paintSlot of the same connection, or both wait forever. One whose `signal` is aborted
 * before its turn leaves the queue and runs at once: it pays for nothing any more, it only settles its record.
 */
export function paintSlot<T>(
  connectionId: string,
  task: () => Promise<T>,
  lane: PaintLane = "high",
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) return task();
  let queue = lanes.get(connectionId);
  if (!queue) {
    queue = { busy: false, high: [], low: [] };
    lanes.set(connectionId, queue);
  }
  const lanesOf = queue;
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      void Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          lanesOf.busy = false;
          nextPaint(connectionId, lanesOf);
        });
    };
    lanesOf[lane].push(start);
    signal?.addEventListener(
      "abort",
      () => {
        const waiting = lanesOf[lane].indexOf(start);
        if (waiting < 0) return;
        lanesOf[lane].splice(waiting, 1);
        void task().then(resolve, reject);
      },
      { once: true },
    );
    nextPaint(connectionId, lanesOf);
  });
}

// Repainting a picture that is already there

/** A paint record's picture, or an Album entry's (a couple set's pair portrait is kept as one). */
type Picture = Pick<Paint, "url" | "ref">;

/**
 * The record an explicit repaint starts on: pending, keeping the picture it showed, so it is still on screen
 * while the new one paints and still there if it fails, as a base look's portrait stays until its new one is saved.
 * Only a tap starts one: every automatic paint leaves a ready record alone (places.ts automatic, cg.ts startBeatCg,
 * outfits.ts queueItemArt, tarot-deck.ts claimDeckCards).
 */
export function repainting(art: Paint | null | undefined, at: string): Paint {
  return { ...art, state: "pending", at, error: undefined, connection: undefined };
}

/** The record a paint settles on: its new picture, or the one it replaced kept beside a failure. */
export function withKeptPicture(art: Paint, replaced: Paint | null | undefined): Paint {
  if (art.state === "ready" || !replaced?.url) return art;
  return { ...art, url: replaced.url, ...(replaced.ref ? { ref: replaced.ref } : {}) };
}

/** True when two records show the same picture (a banner and its featured 5★ share one). */
export function samePicture(a: Picture | null | undefined, b: Picture | null | undefined): boolean {
  return !!a && !!b && ((!!a.ref && a.ref === b.ref) || (!!a.url && a.url === b.url));
}

/**
 * Deletes the gallery image a repaint replaced, once its new picture is saved. Only a `global-gallery:` image is ever
 * deleted; one a document still holds is refused by the Engine and simply kept.
 */
export async function releaseReplacedImage(
  deps: ArtDeps,
  replaced: Picture | null | undefined,
  saved: Picture | null | undefined,
): Promise<void> {
  const ref = replaced?.ref;
  if (!ref?.startsWith(GALLERY_REF_PREFIX) || ref === saved?.ref) return;
  await imagesOf(deps)
    .deleteGalleryImage(ref.slice(GALLERY_REF_PREFIX.length))
    .catch(() => false);
}

// Writes that may change nothing

const UNCHANGED = Symbol("unchanged");

/**
 * updateDoc that writes nothing when `change` returns undefined. Resolves the document as saved (`changed`) or as it
 * stands, or null when it does not exist.
 */
export async function updateIfChanged<T>(
  store: Pick<OtomeStore, "updateDoc">,
  target: DocTarget,
  normalize: Normalize<T>,
  change: (current: T) => T | undefined,
): Promise<{ value: T; changed: boolean } | null> {
  let kept: T | undefined;
  try {
    const saved = await store.updateDoc(target, normalize, (current) => {
      const next = change(current);
      if (next !== undefined) return next;
      kept = current;
      throw UNCHANGED;
    });
    return saved === null ? null : { value: saved, changed: true };
  } catch (error) {
    if (error === UNCHANGED) return { value: kept as T, changed: false };
    throw error;
  }
}

// A scene paint's record

/** What the record says right before the paid call: paint now, or stop (and how to leave the record). */
export type PaintCheck = "paint" | "stopped" | "waiting-consent" | "gone";

export interface PaintRecordJob {
  connectionId: string;
  /** For the log: what is painted (a place key, a beat). Never the prompt. */
  label: string;
  /** Re-reads the record: still the one this paint marked pending, the run and connection unchanged, consent still given. */
  check: () => Promise<PaintCheck>;
  /**
   * Unpaid work the paid call needs that takes a while (a key image's prompt writer, S/art/cg.ts), done once
   * `check` passes; `check` then runs again, so the paid call still follows the check right before it. A failure is
   * saved as a failed paint.
   */
  prepare?: () => Promise<void>;
  /**
   * The paid call; it uploads to the gallery too. "stopped" instead pays for nothing: what it read right before paying
   * no longer matches what `check` passed (S/art/cg.ts: the connection a key image's prompt was built for).
   */
  paint: () => Promise<PaintedImage | "stopped">;
  /** Writes `art` onto the record only while it is still the one this paint marked pending; true when it did. */
  save: (art: Paint) => Promise<boolean>;
  /** False once the art service is torn down: nothing more is paid for. */
  active?: () => boolean;
  /** The connection's lane: `high` by default; background stickers (S/art/stickers.ts) wait in `low`, as faces do. */
  lane?: PaintLane;
  /** #3169: stops it: aborted while it waits for its turn, it settles its record at once (`check` says "stopped"). */
  signal?: AbortSignal;
  /** What makes it, for the message of a call that never answers, and how long that may take: an image by default. */
  service?: { name: string; deadlineMs: number };
  /** Removes a result no record keeps: its gallery image by default. */
  discard?: (made: PaintedImage) => Promise<unknown>;
}

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, ERROR_MAX);

/**
 * The longest one paid image may take before it counts as failed. A call that never answers held its connection's
 * queue, so every place and key image behind it said "painting" for good; at this point it is saved as failed, with
 * Retry, and the next paint starts. Generous, because a slow model or a busy local server can take minutes.
 */
export const PAINT_DEADLINE_MS = 10 * 60_000;

/**
 * `task`, or a rejection once `ms` pass first. The task itself is not stopped: a result that arrives after the
 * deadline goes to `onLate`, so a late image can be deleted instead of left in the gallery.
 */
export function withDeadline<T>(
  task: () => Promise<T>,
  ms: number,
  what: string,
  onLate?: (value: T) => unknown,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const running = task();
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error(`${what} took longer than ${Math.round(ms / 60_000)} minutes`));
    }, ms);
  });
  void running.then(
    (value) => {
      if (expired) void Promise.resolve(onLate?.(value)).catch(() => undefined);
    },
    () => undefined,
  );
  return Promise.race([running, late]).finally(() => clearTimeout(timer));
}

/**
 * One paid image for a record its caller has just marked pending, in the job's lane (`high` unless it names one).
 * Resolves the record as left: `ready`, `failed` (never repainted without a tap), `stopped` or `waiting-consent`
 * (nothing was paid for), or null when the record is gone. An image that could not be saved onto its record is deleted
 * from the gallery.
 */
export function paintRecord(deps: ArtDeps, job: PaintRecordJob): Promise<Paint | null> {
  const images = imagesOf(deps);
  const service = job.service ?? { name: "The image service", deadlineMs: PAINT_DEADLINE_MS };
  const discard =
    job.discard ?? (async (image: PaintedImage) => (image.id ? await images.deleteGalleryImage(image.id) : undefined));
  const paint = async (): Promise<Paint | null> => {
    const checked = async () => (job.active && !job.active() ? "stopped" : await job.check());
    const leave = async (check: Exclude<PaintCheck, "paint">): Promise<Paint | null> => {
      if (check === "gone") return null;
      const left: Paint = { state: check, at: new Date().toISOString() };
      return (await job.save(left)) ? left : null;
    };
    const fail = async (error: unknown): Promise<Paint | null> => {
      const message = failure(error);
      deps.runtime.logger.warn("[otome-forge] painting %s failed: %s", job.label, message);
      const failed: Paint = { state: "failed", at: new Date().toISOString(), error: message };
      return (await job.save(failed)) ? failed : null;
    };
    let check = await checked();
    if (check !== "paint") return leave(check);
    if (job.prepare) {
      try {
        await job.prepare();
      } catch (error) {
        return fail(error);
      }
      // What was checked may have changed while it prepared (a rewrite, Ask, the connection): checked again.
      check = await checked();
      if (check !== "paint") return leave(check);
    }
    let image: PaintedImage | "stopped";
    try {
      image = await withDeadline(job.paint, service.deadlineMs, service.name, (late) =>
        late === "stopped" ? undefined : discard(late),
      );
    } catch (error) {
      return fail(error);
    }
    if (image === "stopped") return leave(image);
    const ref = image.id ? galleryRef(image.id) : undefined;
    const ready: Paint = { state: "ready", at: new Date().toISOString(), url: image.url, ...(ref ? { ref } : {}) };
    let kept = false;
    try {
      kept = await job.save(ready);
    } finally {
      // The record was replaced, its beat rewritten or its run deleted while this painted: nothing refers to it.
      if (!kept) await discard(image);
    }
    return kept ? ready : null;
  };
  return paintSlot(job.connectionId, paint, job.lane, job.signal);
}

// Whose look, and how it reads

export interface LookSubject {
  name: string;
  identityLine: string;
  outfitLine: string;
  presentation: Presentation;
  image: ImageSubject;
  /** #3150: a child friend. */
  child?: ChildTag;
}

/**
 * The current persona's selected appearance, including empty, with the action's separate clothing. Only an
 * unavailable persona keeps its previously saved identity; no description is invented for a missing Appearance.
 * #2570: a protagonist with their own bible is painted from the bible's look (saved on `look` with it), and no persona
 * is read.
 */
async function ensurePlayerLook(deps: ArtDeps, runId: string, player: Player): Promise<Player["look"]> {
  if (player.bible) return { ...player.look, identityLine: player.bible.look.identityLine };
  const persona = await readPersona(deps.runtime, player.personaId).catch(() => null);
  if (persona) {
    const look = { ...player.look, identityLine: persona.appearance };
    if (look.identityLine !== player.look.identityLine) {
      await deps.store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) => ({
        ...current,
        look: { ...current.look, identityLine: persona.appearance },
      }));
    }
    return look;
  }
  return player.look;
}

/** Whose look `owner` names, with the protagonist's current authored image appearance. */
export async function readSubject(
  deps: ArtDeps,
  runId: string,
  _world: World,
  owner: LookOwner,
  _debugMode: boolean,
): Promise<LookSubject> {
  if (owner === "player") {
    const player = await deps.store.readDoc(playerId(runId), normalizePlayer);
    if (!player) throw runNotFound();
    const look = await ensurePlayerLook(deps, runId, player);
    return {
      name: player.name || "Protagonist",
      ...look,
      image: {
        kind: "character",
        personaId: player.personaId,
        ...(player.portrait ? { portrait: player.portrait } : {}),
      },
    };
  }
  const li = owner.slice(3);
  const unit = await deps.store.readDoc(unitId(runId, li), normalizeUnit);
  if (!unit) throw liNotFound();
  // #2458: a friend's look is in their friend bible.
  const look = unit.bible?.look ?? unit.friend?.look;
  if (!look) throw conflict(`${unit.name}'s bible is not written yet.`);
  const child = childTag(unit);
  return {
    name: unit.name,
    identityLine: unit.identityLine || look.identityLine,
    outfitLine: unit.outfitLine || look.outfitLine,
    presentation: look.presentation,
    image: {
      kind: "character",
      ...(unit.cardId ? { cardId: unit.cardId } : {}),
      ...(unit.portrait ? { portrait: unit.portrait } : {}),
      outfits: unit.outfits,
    },
    ...(child ? { child } : {}),
  };
}

/** The look prompt the paint would send (the review dialog shows it), with `edited` text kept and made safe. */
export async function lookPromptFor(
  deps: ArtDeps,
  runId: string,
  owner: LookOwner,
  edited: Partial<ImagePrompt>,
  debugMode: boolean,
): Promise<ImagePrompt & { world: World; subject: LookSubject }> {
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
  if (!world) throw runNotFound();
  const subject = await readSubject(deps, runId, world, owner, debugMode);
  const style = await worldStyle(imagesOf(deps), world.images);
  return { ...lookPrompt({ ...subject, world, style, matte: true }, edited), world, subject };
}

// The record

/** Saves the owner's paint record (and, on success, the portrait); returns the portrait ref it replaced. */
async function savePaint(
  deps: ArtDeps,
  runId: string,
  owner: LookOwner,
  art: Paint,
  portrait?: { portrait: string; portraitRef?: string },
): Promise<string | undefined> {
  let replaced: string | undefined;
  const apply = <T extends { art?: Paint; portrait?: string; portraitRef?: string }>(current: T): T => {
    replaced = portrait ? current.portraitRef : undefined;
    if (!portrait) return { ...current, art };
    const { portraitRef: _old, ...rest } = current;
    return {
      ...rest,
      art,
      portrait: portrait.portrait,
      ...(portrait.portraitRef ? { portraitRef: portrait.portraitRef } : {}),
    } as T;
  };
  const saved =
    owner === "player"
      ? await deps.store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, apply)
      : await deps.store.updateDoc(runDocTarget("unit", unitId(runId, owner.slice(3))), normalizeUnit, apply);
  // The run was deleted meanwhile: nothing is brought back.
  if (!saved) throw runNotFound();
  return replaced;
}

export type PaintClaimedOptions = Partial<ImagePrompt> & {
  debugMode: boolean;
  /** Told the record once it is saved pending, right before the paid call (answerOnceStarted). */
  started?: (record: Paint) => void;
};

/**
 * Paints the owner's look once, for a caller holding `claimPaint`. Problems found before the paid call (no image
 * connection, no such run, no bible yet) throw; a failed paint is saved and returned as `failed`. #2594: one the image
 * connection refused (ImageProviderError) keeps that connection and the provider's reason (`provider`, cut short as
 * S/generation.ts cuts a text call's) for the player to read; anything else that failed keeps only its English detail.
 */
export async function paintClaimed(
  deps: ArtDeps,
  runId: string,
  owner: LookOwner,
  { prompt, negativePrompt, debugMode, started }: PaintClaimedOptions,
): Promise<Paint> {
  const built = await lookPromptFor(deps, runId, owner, { prompt, negativePrompt }, debugMode);
  const connectionId = built.world.images.connectionId;
  if (!connectionId) throw noConnection();
  const pending: Paint = { state: "pending", at: new Date().toISOString() };
  await savePaint(deps, runId, owner, pending);
  started?.(pending);
  const images = imagesOf(deps);
  let image: PaintedImage;
  try {
    image = await images.generatePortrait({
      connectionId,
      name: built.subject.name,
      unit: await cutLikeness(deps, runId, owner === "player" ? owner : owner.slice(3), built.subject.image),
      prompt: built.prompt,
      negativePrompt: built.negativePrompt,
      ...LOOK_SIZE,
      debugMode,
    });
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_MAX);
    deps.runtime.logger.warn("[otome-forge] painting %s failed: %s", owner, message);
    const failed: Paint = {
      state: "failed",
      at: new Date().toISOString(),
      error: message,
      ...(error instanceof ImageProviderError
        ? { provider: { job: "image" as const, connectionId, reason: providerReason(error.reason) } }
        : {}),
    };
    await savePaint(deps, runId, owner, failed);
    return failed;
  }
  const ref = image.id ? galleryRef(image.id) : undefined;
  const paint: Paint = { state: "ready", at: new Date().toISOString(), url: image.url, ...(ref ? { ref } : {}) };
  let replaced: string | undefined;
  try {
    replaced = await savePaint(deps, runId, owner, paint, { portrait: image.url, portraitRef: ref });
  } catch (error) {
    // Nothing refers to the new image: remove it rather than leave it in the gallery. The record stays pending,
    // which reads as stopped once this paint releases its claim.
    if (image.id) await images.deleteGalleryImage(image.id);
    throw error;
  }
  if (replaced?.startsWith(GALLERY_REF_PREFIX) && replaced !== ref) {
    await images.deleteGalleryImage(replaced.slice(GALLERY_REF_PREFIX.length));
  }
  return paint;
}
