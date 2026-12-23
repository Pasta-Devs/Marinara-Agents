// Otome Hearth: Home cut-outs
// A look is painted full body on a chroma backdrop, so Home can lift him out of it: cutOut(url) reads the image
// over loopback, sends it to the Engine's POST /api/sprites/cleanup (the repaired built-in matte when advertised,
// legacy auto otherwise), and keeps the result in the Global Gallery. The record lives on the unit or player,
// `unit.cutouts[url]`, with the paint record's states:
//   none      the next Home read queues it (his worn look and its ready faces, lazily)
//   pending   saved before cleanup; an existing derivative remains visible until the replacement succeeds
//   ready     `url` is the cut-out, `ref` its gallery reference (a deleted run takes it along)
//   failed    never tried again by the same cleanup revision: Home pans over the uncut look instead
// A newer Engine cleanup revision rebuilds an obsolete derivative from the retained original, without paid painting.
// A recurring side character's sprite is cut out the same way, its record kept on that person in `${R}:sides`
// (owner `side:<record key>`, S/art/side-sprites.ts).
// Cut-outs cost no model or image call. They run one at a time in this process, outside the background lane (which
// takes a model connection's admission slot). Those a view queues for its lists (the Wardrobe's, Wish's) wait behind
// the ones Home and the reader stand on stage, and are not what the run view or a scene polls for.
// ponytail: a cut-out of a look or (#2299) a sticker that was repainted stays until the run is deleted; the upgrade path
// is pruning it with the expressions kit's stale sets.
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import type { Cutout, LiId, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { usableCutout } from "../../../../../client/src/features/otome-forge/shared/cutout.js";
import { isEngineAvatar } from "../../../../../client/src/features/otome-forge/shared/engine-art.js";
import { playerId, runDocTarget, sideCastId, unitId } from "../ids.js";
import { normalizePlayer } from "../schemas/player.js";
import { normalizeSideCast } from "../schemas/side-cast.js";
import { readyCutout } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import type { OtomeStore } from "../store.js";
import { galleryRef, loopbackBaseUrl, withEngineLocalAuth, type PaintedImage } from "./image-client.js";
import { readRgba } from "./on-matte.js";

/** The Engine's own cleanup settings for a sprite sheet (sprites.routes.ts uses 35 for its cells). */
export const CUTOUT_STRENGTH = 35;
/** How long one loopback request may take. Cut-outs run one at a time, so a stalled cleanup would hold every later one. */
export const CUTOUT_TIMEOUT_MS = 120_000;
const ERROR_MAX = 300;

export interface CutoutClient {
  /** Optional on older hosts and test clients: only an advertised newer revision invalidates a cached derivative. */
  cleanupRevision?(): Promise<number | undefined>;
  /** The Engine-served image at `url` cut out of its background and saved to the gallery. Throws; never retries. */
  cutOut(url: string): Promise<PaintedImage & { cleanupRevision?: number }>;
  deleteGalleryImage(id: string): Promise<boolean>;
}

type Fetch = typeof fetch;

const SOURCE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);
const readRevision = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;

/** The loopback client: read, clean up, upload. */
export function createCutoutClient({
  baseUrl = loopbackBaseUrl(),
  fetch: injectedFetch = globalThis.fetch,
  timeoutMs = CUTOUT_TIMEOUT_MS,
}: { baseUrl?: string; fetch?: Fetch; timeoutMs?: number } = {}): CutoutClient {
  const fetchImpl = withEngineLocalAuth(injectedFetch);
  // A timeout throws inside cutOut, which records the cut-out as failed (Home pans over the uncut look instead).
  const timeout = () => AbortSignal.timeout(timeoutMs);
  async function json(path: string, init: RequestInit): Promise<unknown> {
    const response = await fetchImpl(`${baseUrl}${path}`, { ...init, signal: timeout() });
    if (!response.ok) throw new Error(`engine ${path} -> ${response.status}`);
    return response.json();
  }

  let revision: Promise<number | undefined> | undefined;
  return {
    cleanupRevision() {
      // The Engine restarts when its implementation changes. One small status read per process keeps older hosts
      // compatible and avoids rebuilding old cut-outs with the same implementation that damaged them.
      if (!revision) {
        const pending = (async () => {
          const response = await fetchImpl(`${baseUrl}/api/sprites/cleanup/status`, {
            signal: AbortSignal.timeout(Math.min(timeoutMs, 2000)),
          });
          if (response.status === 404) return undefined;
          if (!response.ok) throw new Error(`cleanup status -> ${response.status}`);
          const status = (await response.json()) as { cleanupRevision?: unknown } | null;
          return readRevision(status?.cleanupRevision);
        })();
        revision = pending;
        void pending.catch(() => {
          if (revision === pending) revision = undefined;
        });
      }
      return revision.catch(() => undefined);
    },
    async cutOut(url) {
      if (!url.startsWith("/")) throw new Error("only an image the Engine serves can be cut out");
      const availableRevision = await this.cleanupRevision?.();
      // Our generated looks have a controlled flat matte. Use its preservation repair instead of AI segmentation,
      // but only after the host advertises it; older hosts retain their existing cleanup behavior.
      const engine = availableRevision !== undefined && availableRevision >= 2 ? "builtin" : "auto";
      const source = await fetchImpl(`${baseUrl}${url}`, { signal: timeout() });
      const mime = (source.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!source.ok || !SOURCE_TYPES.has(mime)) throw new Error(`could not read ${url.slice(0, 80)}`);
      const original = Buffer.from(await source.arrayBuffer());
      const base64 = original.toString("base64");
      const cleaned = (await json("/api/sprites/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cells: [{ expression: "cut", base64: `data:${mime};base64,${base64}` }],
          cleanupStrength: CUTOUT_STRENGTH,
          engine,
        }),
      })) as { cells?: Array<{ base64?: unknown }>; cleanupRevision?: unknown } | null;
      const out = cleaned?.cells?.[0]?.base64;
      if (typeof out !== "string" || !out) throw new Error("the cleanup returned no image");
      const png = Buffer.from(out.replace(/^data:[^,]*,/, ""), "base64");
      const cut = readRgba(png);
      // Already transparent sprites can come back byte for byte. Let other requests run before decoding a second PNG.
      let before = null;
      if (cut && mime === "image/png" && !original.equals(png)) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        before = readRgba(original, true);
      }
      if (!cut || !usableCutout(cut, before)) throw new Error("sprite cleanup returned an unusable cut-out");
      // ponytail: repeats image-client's gallery upload (its uploadToGallery is internal); the upgrade path is the
      // image client exposing uploadToGallery.
      const form = new FormData();
      form.append("prompt", "Otome Hearth cut-out");
      form.append("provider", "sprite-cleanup");
      form.append("model", engine);
      form.append("width", String(cut.width));
      form.append("height", String(cut.height));
      form.append("file", new Blob([png], { type: "image/png" }), "cutout.png");
      const saved = (await json("/api/global-gallery/upload", { method: "POST", body: form })) as {
        id?: unknown;
        url?: unknown;
      } | null;
      const id = typeof saved?.id === "string" ? saved.id : "";
      const savedUrl = typeof saved?.url === "string" ? saved.url : "";
      if (!id || !savedUrl) throw new Error("gallery upload returned no image");
      // The response advertises the host's revision even when auto used AI segmentation.
      const cleanupRevision = engine === "builtin" ? readRevision(cleaned?.cleanupRevision) : undefined;
      return { id, url: savedUrl, ...(cleanupRevision ? { cleanupRevision } : {}) };
    },

    async deleteGalleryImage(id) {
      try {
        return (await fetchImpl(`${baseUrl}/api/global-gallery/${encodeURIComponent(id)}`, { method: "DELETE" })).ok;
      } catch {
        return false;
      }
    },
  };
}

let defaultClient: CutoutClient | null = null;
const clientOf = (deps: CutoutDeps) => deps.cutouts ?? (defaultClient ??= createCutoutClient());

export interface CutoutDeps {
  runtime: Pick<CapabilityRuntimeHost, "logger">;
  store: Pick<OtomeStore, "updateDoc">;
  /** The loopback client by default; tests pass a fake. */
  cutouts?: CutoutClient;
}

/**
 * Love interests, the protagonist and side characters (`side:<record key>`) share cleanup; each keeps derivatives in
 * its own existing document.
 */
type CutoutOwner = LiId | "player" | `side:${string}`;

// One at a time, each once

const live = new Set<string>();
// A transient refresh failure keeps the previous cut-out. Retry after an Engine restart instead of every Home poll.
// Number completions so a Wardrobe snapshot can tell if its old image changed while the view was loading.
const refreshAttempts = new Map<string, number>();
let completed = 0;
let chain: Promise<void> = Promise.resolve();
const liveKey = (runId: string, li: LiId, url: string) => `${runId}|${li}|${url}`;
// A view's cut-outs: `quiet` until Home or the reader asks for one too; `waiting` joins `chain` one at a time, so what
// Home and the reader queue meanwhile goes first.
const quiet = new Set<string>();
const waiting = new Map<string, () => Promise<void>>();
// When each queued cut-out settles, so a scene paint waits for its own and not for every one queued (cutoutsFor).
const settled = new Map<string, Promise<void>>();
/** Runs `job` after everything queued so far, and records when it settles. */
function enqueue(key: string, job: () => Promise<void>): Promise<void> {
  const done = chain.then(job);
  settled.set(key, done);
  chain = done;
  return done;
}
let draining = false;
function drainWaiting(): void {
  const [next] = waiting;
  draining = !!next;
  if (!next) return;
  waiting.delete(next[0]);
  void enqueue(next[0], next[1]).then(drainWaiting);
}
/** Home or the reader wants one a view queued: it counts as pending, and goes ahead of the view's others. */
function hurry(key: string): void {
  if (!quiet.delete(key)) return;
  const job = waiting.get(key);
  if (!job) return;
  waiting.delete(key);
  void enqueue(key, job);
}

export type CutoutState = "ready" | "pending" | "uncut";

/** How Home shows `url` of this unit: its cut-out, one on the way, or the uncut look (with a slow pan). */
export function cutoutView(
  runId: string,
  unit: Pick<Unit, "id" | "cutouts">,
  url: string,
): { state: CutoutState; cutout?: string } {
  // #2147: a card or persona avatar is shown as the player made it, never cut out.
  if (isEngineAvatar(url)) return { state: "uncut" };
  const record = unit.cutouts[url];
  if (record?.state === "ready" && record.url) return { state: "ready", cutout: record.url };
  if (!record) return { state: "pending" };
  return record.state === "pending" && live.has(liveKey(runId, unit.id, url))
    ? { state: "pending", ...(record.url ? { cutout: record.url } : {}) }
    : record.url
      ? { state: "ready", cutout: record.url }
      : { state: "uncut" };
}

/**
 * Free work still owned by this process, including a replacement whose old pixels remain visible meanwhile; a view's
 * own (quiet) ones aside.
 */
export const cutoutsPending = (runId: string, units: Array<Pick<Unit, "id" | "cutouts">>) =>
  units.some((unit) =>
    Object.keys(unit.cutouts).some(
      (url) => !quiet.has(liveKey(runId, unit.id, url)) && cutoutView(runId, unit, url).state === "pending",
    ),
  );

/** Saves `record` for `url` unless `only` says it may not replace what is there; false when nothing was saved. */
async function save(
  deps: CutoutDeps,
  runId: string,
  li: CutoutOwner,
  url: string,
  record: Cutout,
  only: (current: Cutout | undefined) => boolean,
): Promise<boolean> {
  let saved = false;
  const update = <P extends { cutouts?: Record<string, Cutout> }>(current: P): P => {
    saved = only(current.cutouts?.[url]);
    return saved ? { ...current, cutouts: { ...current.cutouts, [url]: record } } : current;
  };
  const side = li.startsWith("side:") ? li.slice("side:".length) : null;
  const unit =
    li === "player"
      ? await deps.store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, update)
      : side !== null
        ? await deps.store.updateDoc(runDocTarget("sides", sideCastId(runId)), normalizeSideCast, (current) => {
            const person = current.people[side];
            if (!person) {
              saved = false;
              return current;
            }
            return { ...current, people: { ...current.people, [side]: update(person) } };
          })
        : await deps.store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, update);
  return !!unit && saved;
}

const needsCutout = (current: Cutout | undefined, revision: number | undefined) =>
  !current || (revision !== undefined && (current.cleanupRevision ?? 0) < revision);

async function cutOne(deps: CutoutDeps, runId: string, li: CutoutOwner, url: string, revision?: number): Promise<void> {
  // Claimed in the document first: a record already there (another request's, or one left by a restart) wins.
  const at = new Date().toISOString();
  let previous: Cutout | undefined;
  const pending: Cutout = { state: "pending", at };
  const claimed = await save(deps, runId, li, url, pending, (now) => {
    if (!needsCutout(now, revision)) return false;
    previous = now;
    // Keep the replaced derivative referenced until a successful replacement; a failed attempt keeps it for run deletion.
    if (now?.url) pending.url = now.url;
    if (now?.ref) pending.ref = now.ref;
    if (now?.previousRefs) pending.previousRefs = now.previousRefs;
    if (now?.cleanupRevision) pending.cleanupRevision = now.cleanupRevision;
    return true;
  });
  if (!claimed) return;
  const isOurs = (current: Cutout | undefined) => current?.state === "pending" && current.at === at;
  const client = clientOf(deps);
  let image: PaintedImage & { cleanupRevision?: number };
  try {
    image = await client.cutOut(url);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_MAX);
    deps.runtime.logger.warn("[otome-forge] a cut-out failed; keeping the previous image when available: %s", message);
    await save(
      deps,
      runId,
      li,
      url,
      previous?.url ? { ...previous, state: "ready", error: message } : { ...pending, state: "failed", error: message },
      isOurs,
    );
    return;
  }
  const cleanupRevision = image.cleanupRevision;
  const ready: Cutout = {
    state: "ready",
    at: new Date().toISOString(),
    url: image.url,
    ...(image.id ? { ref: galleryRef(image.id) } : {}),
    ...(cleanupRevision ? { cleanupRevision } : {}),
  };
  const previousRefs = [
    ...new Set([...(previous?.previousRefs ?? []), ...(previous?.ref ? [previous.ref] : [])]),
  ].filter((ref) => ref !== ready.ref);
  if (previousRefs.length) ready.previousRefs = previousRefs;
  let kept = false;
  try {
    kept = await save(deps, runId, li, url, ready, isOurs);
  } finally {
    // A run deleted meanwhile (or a record replaced), or a save that failed, keeps nothing: the new gallery image goes.
    if (!kept && image.id) await client.deleteGalleryImage(image.id);
  }
}

/**
 * Reads the host's cached cleanup revision, then queues missing or obsolete derivatives, one at a time. Returns a
 * view of the unit with queued cut-outs pending so Home and the reader poll until their replacement is saved.
 * A list view queues them behind everything else and keeps them out of cutoutsPending.
 */
export async function queueCutouts<T extends Pick<Unit, "id" | "cutouts">>(
  deps: CutoutDeps,
  runId: string,
  unit: T,
  urls: string[],
  view?: { started: number; refreshing: boolean },
): Promise<T> {
  if (!urls.some(Boolean)) return unit;
  const revision = await clientOf(deps).cleanupRevision?.();
  const cutouts = { ...unit.cutouts };
  for (const url of new Set(urls)) {
    const key = liveKey(runId, unit.id, url);
    if (!view) hurry(key);
    if (!url || isEngineAvatar(url) || !needsCutout(unit.cutouts[url], revision)) continue;
    const refreshKey = `${key}|${revision}`;
    const finished = refreshAttempts.get(refreshKey);
    if (unit.cutouts[url] && finished !== undefined && !live.has(key)) {
      if (view && unit.cutouts[url]?.url && finished > view.started) view.refreshing = true;
      continue;
    }
    // A saved image has no browser preview. Poll while it is being replaced, even on a quiet queue.
    if (view && unit.cutouts[url]?.url) view.refreshing = true;
    // The response must show pending while an obsolete cached image is replaced, so Home and the reader keep polling.
    cutouts[url] = { ...unit.cutouts[url], state: "pending", at: unit.cutouts[url]?.at ?? "" };
    if (live.has(key)) continue;
    live.add(key);
    const job = () =>
      cutOne(deps, runId, unit.id, url, revision)
        .catch((error: unknown) => deps.runtime.logger.error(error, "Otome Hearth could not save a cut-out"))
        .finally(() => {
          refreshAttempts.set(refreshKey, ++completed);
          live.delete(key);
          quiet.delete(key);
          settled.delete(key);
        });
    if (!view) {
      void enqueue(key, job);
      continue;
    }
    quiet.add(key);
    waiting.set(key, job);
    if (!draining) drainWaiting();
  }
  return { ...unit, cutouts };
}

/**
 * The saved cut-outs of a view that lists many looks (the Wardrobe and Wish): `ready` is the cut-out of `url` once there
 * is one (readyCutout), and `queue` queues every image asked about, behind Home's and the reader's, so a missing one is
 * cut out in the background and a later read shows it. The client cleans the rest in the browser meanwhile.
 */
export function viewCutouts(deps: CutoutDeps, runId: string) {
  const view = { started: completed, refreshing: false };
  const asked = new Map<Pick<Unit, "id" | "cutouts">, string[]>();
  return {
    ready(owner: Pick<Unit, "id" | "cutouts">, url: string): string | undefined {
      asked.set(owner, [...(asked.get(owner) ?? []), url]);
      return readyCutout(owner, url);
    },
    async queue() {
      await Promise.all([...asked].map(([owner, urls]) => queueCutouts(deps, runId, owner, urls, view)));
      return view.refreshing;
    },
  };
}

/**
 * Resolves once the cut-outs queued for these images of this owner have settled, and only those (with whatever runs
 * ahead of them, one at a time): a scene paint waits for its people's outfits (art/cg.ts outfitCutouts).
 */
export async function cutoutsFor(runId: string, owner: LiId | "player", urls: readonly string[]): Promise<void> {
  await Promise.all(urls.map((url) => settled.get(liveKey(runId, owner as LiId, url))));
}

/** Resolves once every cut-out queued so far, a view's waiting ones included, has settled (tests). */
export async function cutoutsSettled(): Promise<void> {
  for (let seen = chain; ; seen = chain) {
    await seen;
    if (seen === chain) return;
  }
}
