// ──────────────────────────────────────────────
// Otome Hearth: the Hearth's server side (#2542): who is at home, her pieces and her room, the letter that waits, and
// a home scene's start
// ──────────────────────────────────────────────
// Her home is `state.hearth` (SH/hearth.ts HearthState), absent until something of it is saved: hearthOf reads the
// starter room in its place. Nothing here calls a model or paints an image.
// - Guests (hearthGuests): every love interest at HEARTH_UNLOCK_LEVEL, by the level the run view gives him
//   (S/schemas/state.ts levelIn), in cast order; the first one unlocks the Hearth. While his grievance with her stands
//   (#2156, SH/dates.ts heldAgainst) he is still listed, `held`, and nothing at home is done with him: he is not the
//   one at home, cooks nothing, leaves no letter and spends no time there (assertGuest answers 409 `locked`), as his
//   dates wait.
// - Pieces: the starter set, and each piece bought, read from the banner it was written with (piecesById reads those
//   banners by id, never a list). shownDesign is the room as it can be shown: a wallpaper or a placed piece that is no
//   longer hers, or no longer fits, falls back to the starter wallpaper or leaves its spot empty.
// - saveDesign is one revision-checked write of the state: the whole design, checked against what she owns as the
//   write finds it (SH/hearth.ts designProblem: 400), and who is at home (assertGuest). A guest change carries no
//   design, and the stored one stays as it is: a design sent with the guest could be applied after a later Decorate
//   save and put the older room back.
// - The letter that waits (waitingLetter) is derived, never stored: at most one a local day, only while the story has
//   not ended, from the guest (not held) who left one least recently, cast order breaking ties. It is written, and
//   paid for, only when it is opened (S/hearth/letters.ts).
// - startVisit makes a home scene with no model call: the chapter `story-home-<li>-<n>` (S/items/character-story.ts
//   homeStoryChapter) from what she asked for and the room as it is decorated, saved and then registered in
//   `chapters[key]` with the visit counted, in one revision-checked write of the state. One scene with him is open at
//   a time: asking again while it is unread answers that one, `resumed`. It runs in the run's serial foreground section
//   (S/generation.ts runForeground), as the run's other writers do, so one request's scene write, registration and
//   cleanup never overlap another's: no cleanup removes a scene another request registered under the same key. The
//   scene is written when the reader opens it, as any Character Story's, pays its beat like one, and is his own
//   private chapter (S/story/canon.ts).
// - Memory (#2572): what happens at home is his to remember. A home scene is a memory source as any Character Story
//   is, summarized into the story's timeline once it is read. An opened letter (S/hearth/letters.ts
//   letterMemorySources) and a finished Cook together round (S/minigames/cook.ts cookMemorySources) are each a `chat`
//   source only he recalls, titled with his name as it is now (guestNames).
import type { LiId, RunState, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { heldAgainst } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import {
  HEARTH_SPOTS,
  SPOT_SHAPES,
  STARTER_PIECES,
  bannerOfPiece,
  defaultHearth,
  designPieces,
  designProblem,
  homeSceneOf,
  isHearthGuest,
  isStarterPiece,
  letterId,
  starterDesign,
  type HearthDesign,
  type HearthDesignInput,
  type HearthGuestView,
  type HearthLetter,
  type HearthMood,
  type HearthState,
  type HearthVisitResult,
  type HomePiece,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { runForeground } from "../generation.js";
import { OtomeForgeError } from "../http.js";
import { bannerId, chapterId, runDocTarget, stateId, unitId } from "../ids.js";
import { homeStoryChapter } from "../items/character-story.js";
import { assertNotHeld } from "../minigames/date-night.js";
import { levelIn, normalizeState, readRun } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeBanner } from "../schemas/wish.js";
import type { OtomeStore } from "../store.js";
import { readBanners } from "../wish/banners.js";

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");
const locked = (message: string) => new OtomeForgeError(409, message, "locked");
const stateTarget = (runId: string) => runDocTarget("state", stateId(runId));

/** Her home as the state has it, or the starter room while nothing of it is saved. */
export const hearthOf = (state: Pick<RunState, "hearth">): HearthState => state.hearth ?? defaultHearth();

// ── Guests ──

/** Every guest, in cast order (see the header). */
export function hearthGuests(state: Pick<RunState, "lis" | "chapters">): HearthGuestView[] {
  return Object.keys(state.lis)
    .filter((li) => isHearthGuest(levelIn(state, li)))
    .map((li) => (heldAgainst(state.lis[li]) ? { li, held: true as const } : { li }));
}

/** True once a love interest stands at the level that opens the Hearth. */
export const hearthUnlocked = (state: Pick<RunState, "lis" | "chapters">) =>
  Object.keys(state.lis).some((li) => isHearthGuest(levelIn(state, li)));

/** 409 `locked` before the Hearth is unlocked. */
export function assertUnlocked(state: Pick<RunState, "lis" | "chapters">): void {
  if (!hearthUnlocked(state)) throw locked("Your Hearth is not unlocked yet.");
}

/** 409 `locked` once the story has ended (the routes' guard, S/routes/ended.ts, for a write that began before it did). */
export function assertNotEnded(state: Pick<RunState, "ended">): void {
  if (state.ended) throw locked("This story has ended. It still opens to look at.");
}

/**
 * A love interest she can be with at home now, or why not: 404 for one the run does not have, 409 `locked` below the
 * level that makes him a guest and while his grievance with her stands.
 */
export function assertGuest(state: Pick<RunState, "lis" | "chapters">, li: LiId): void {
  if (!state.lis[li]) throw liNotFound();
  if (!isHearthGuest(levelIn(state, li))) throw locked("They are not at home with you yet.");
  assertNotHeld(state, li);
}

/** Who is at home: her choice while she can be with him, else the first guest she can be with; null for none. */
export function guestAtHome(state: Pick<RunState, "lis" | "chapters" | "hearth">): LiId | null {
  const free = hearthGuests(state).flatMap((guest) => (guest.held ? [] : [guest.li]));
  const chosen = hearthOf(state).guest;
  return chosen && free.includes(chosen) ? chosen : (free[0] ?? null);
}

/**
 * The names of these love interests, as her home's memories are titled with them (a letter and a Cook together round
 * keep no name): only those the run still has, so one who left the story has none.
 */
export async function guestNames(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state: Pick<RunState, "lis">,
  lis: Iterable<LiId>,
): Promise<Map<LiId, string>> {
  const names = new Map<LiId, string>();
  for (const li of new Set(lis)) {
    if (!state.lis[li]) continue;
    names.set(li, (await store.readDoc(unitId(runId, li), normalizeUnit))?.name || "a love interest");
  }
  return names;
}

// ── Pieces and the room ──

/** The pieces these ids name, in their order: a starter piece, or a banner's (read from its banner); others are left out. */
export async function piecesById(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  ids: readonly string[],
): Promise<HomePiece[]> {
  const pieces = await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const starter = STARTER_PIECES.find((piece) => piece.id === id);
      if (starter) return starter;
      const key = bannerOfPiece(id);
      const banner = key ? await store.readDoc(bannerId(runId, key), normalizeBanner) : null;
      return banner?.home?.id === id ? banner.home : undefined;
    }),
  );
  return pieces.filter((piece): piece is HomePiece => !!piece);
}

/** Every piece she owns: the starter set, then what she bought, in the order bought. */
export const ownedPieces = (store: Pick<OtomeStore, "readDoc">, runId: string, hearth: Pick<HearthState, "owned">) =>
  piecesById(store, runId, [...STARTER_PIECES.map((piece) => piece.id), ...hearth.owned]);

/**
 * Every banner's piece, the newest rotation's first: what the Shop sells (S/routes/shop.ts).
 * ponytail: lists every banner of the run, as the Wish view does; the ceiling is a few hundred banners (years of
 * two-week rotations), and the upgrade path is the pieces kept in a document of their own.
 */
export async function bannerPieces(store: Pick<OtomeStore, "listRun">, runId: string): Promise<HomePiece[]> {
  return (await readBanners(store, runId)).flatMap((banner) => (banner.home ? [banner.home] : [])).reverse();
}

/** The room as it can be shown from the pieces she owns (see the header). */
export function shownDesign(hearth: HearthDesign, pieces: readonly HomePiece[]): HearthDesign {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const placed: HearthDesign["placed"] = {};
  const seen = new Set<string>();
  for (const spot of HEARTH_SPOTS) {
    const piece = byId.get(hearth.placed[spot] ?? "");
    if (!piece || piece.kind !== "furniture" || seen.has(piece.id)) continue;
    if (!(SPOT_SHAPES[spot] as readonly string[]).includes(piece.shape)) continue;
    placed[spot] = piece.id;
    seen.add(piece.id);
  }
  const wallpaper = byId.get(hearth.wallpaper)?.kind === "wallpaper" ? hearth.wallpaper : starterDesign().wallpaper;
  return { wallpaper, placed };
}

/** POST /runs/:run/hearth/design: see the header. Resolves the state as saved. */
export async function saveDesign(
  deps: { store: OtomeStore },
  runId: string,
  input: HearthDesignInput,
): Promise<RunState> {
  // No design (a guest change): the stored one stays as it is, and nothing of it is checked or written.
  const design: HearthDesign | null =
    input.wallpaper !== undefined && input.placed ? { wallpaper: input.wallpaper, placed: input.placed } : null;
  // The pieces the design names, read once; whether each is hers is checked against the state the write finds.
  const named = design
    ? await piecesById(deps.store, runId, [
        design.wallpaper,
        ...Object.values(design.placed).filter((id): id is string => typeof id === "string"),
      ])
    : [];
  const saved = await deps.store.updateDoc(stateTarget(runId), normalizeState, (current) => {
    assertNotEnded(current);
    assertUnlocked(current);
    const { guest: was, ...hearth } = hearthOf(current);
    const mine = named.filter((piece) => isStarterPiece(piece.id) || hearth.owned.includes(piece.id));
    const problem = design ? designProblem(design, mine) : null;
    if (problem) throw new OtomeForgeError(400, problem, "bad-request");
    if (input.guest) assertGuest(current, input.guest);
    const guest = input.guest === undefined ? was : (input.guest ?? undefined);
    return { ...current, hearth: { ...hearth, ...design, ...(guest ? { guest } : {}) } };
  });
  if (!saved) throw runNotFound();
  return saved;
}

// ── The letter that waits ──

/** The letter waiting on the local day `today`, unopened and unwritten, or null (see the header). */
export function waitingLetter(
  state: Pick<RunState, "lis" | "chapters" | "hearth" | "ended">,
  today: string,
): HearthLetter | null {
  if (state.ended) return null;
  const { letters } = hearthOf(state);
  // One a day at most: none while a letter of today, or of a later day (the time zone changed), is kept.
  if (letters.some((letter) => letter.day >= today)) return null;
  const writers = hearthGuests(state).flatMap((guest) => (guest.held ? [] : [guest.li]));
  if (!writers.length) return null;
  const last = (li: LiId) =>
    letters.reduce((day, letter) => (letter.li === li && letter.day > day ? letter.day : day), "");
  const li = writers.reduce((best, candidate) => (last(candidate) < last(best) ? candidate : best));
  return { id: letterId(today), li, day: today };
}

// ── Spend time ──

/** The home scenes started and not read to their end, oldest first. */
export function openHomeScenes(state: Pick<RunState, "chapters">): Array<{ key: string; li: LiId; n: number }> {
  return Object.entries(state.chapters)
    .flatMap(([key, progress]) => {
      const scene = homeSceneOf(key);
      return scene && !progress.completed ? [{ key, ...scene }] : [];
    })
    .sort((a, b) => a.n - b.n);
}

/** POST /runs/:run/hearth/visit {li, mood}: see the header. */
export function startVisit(
  deps: { store: OtomeStore },
  runId: string,
  li: LiId,
  mood: HearthMood,
): Promise<HearthVisitResult> {
  return runForeground(runId, () => visit(deps, runId, li, mood));
}

/** startVisit's work, inside the run's foreground section: it reads the run there, behind any earlier visit. */
async function visit(
  deps: { store: OtomeStore },
  runId: string,
  li: LiId,
  mood: HearthMood,
): Promise<HearthVisitResult> {
  const { store } = deps;
  const run = await readRun(store, runId);
  if (!run) throw runNotFound();
  assertNotEnded(run.state);
  assertGuest(run.state, li);
  const unit: Unit | undefined = run.units.find((entry) => entry.id === li && entry.bible);
  if (!unit) throw liNotFound();
  const openWith = (state: Pick<RunState, "chapters">) => openHomeScenes(state).find((scene) => scene.li === li);
  const open = openWith(run.state);
  if (open) return { key: open.key, resumed: true };

  const hearth = hearthOf(run.state);
  const pieces = await ownedPieces(store, runId, hearth);
  const { wallpaper, furniture } = designPieces(shownDesign(hearth, pieces), pieces);
  const n = hearth.visits + 1;
  const chapter = homeStoryChapter(
    unit,
    mood,
    n,
    { wallpaper: wallpaper?.name ?? "", furniture: furniture.map((piece) => piece.name) },
    new Date().toISOString(),
  );
  const { key } = chapter;
  const registeredNow = async () => !!(await store.readDoc(stateId(runId), normalizeState))?.chapters[key];
  // A scene of this number saved and never registered (a request that stopped between the two) is replaced; one
  // another process registered meanwhile is kept.
  await store.mutateDoc(runDocTarget("chapter", chapterId(runId, key)), normalizeChapter, async (current) =>
    current && (await registeredNow()) ? current : chapter,
  );
  // Set by the write that was saved (updateDoc applies the change again after a stale revision).
  let registered = false;
  let state: RunState | null;
  try {
    state = await store.updateDoc(stateTarget(runId), normalizeState, (current) => {
      registered = false;
      if (current.chapters[key] || openWith(current)) return current;
      assertNotEnded(current);
      assertGuest(current, li);
      registered = true;
      const now = hearthOf(current);
      return {
        ...current,
        hearth: { ...now, visits: Math.max(now.visits, n) },
        chapters: { ...current.chapters, [key]: { beatsRead: 0, completed: null, applied: [] } },
      };
    });
  } catch (error) {
    // Refused: the scene goes too, unless another process has registered it meanwhile.
    if (!(await registeredNow())) await store.removeDoc(chapterId(runId, key));
    throw error;
  }
  if (!state) {
    // The run was deleted meanwhile: its scene goes too, rather than outlive the run.
    await store.removeDoc(chapterId(runId, key));
    throw runNotFound();
  }
  if (state.chapters[key]) return { key, resumed: !registered };
  // Another process opened a scene with him first: that one is the scene, and this one goes.
  await store.removeDoc(chapterId(runId, key));
  const other = openWith(state);
  if (!other) throw new OtomeForgeError(409, "Your Hearth changed while this was saved. Try again.", "conflict");
  return { key: other.key, resumed: true };
}
