// ──────────────────────────────────────────────
// Otome Hearth: the letters guests leave at her home, and their drawings (#2542)
// ──────────────────────────────────────────────
// At most one letter a local day waits at home (S/hearth/hearth.ts waitingLetter: who left it, and when none does). It
// is not written until she opens it:
// - openLetter (POST .../hearth/letters/open) writes today's waiting letter with ONE model call on the chat job
//   (S/prompts.ts letterMessages: the daily note's prompt with a letter's lines, under the chat contract for him, so it
//   follows the story's Heat as his Messages do), then keeps it in `state.hearth.letters` in one revision-checked
//   write. It runs in the run's foreground queue (readOrGenerate), which reads again first, so two opens at once write
//   it once, and the day's second open reads back the stored one. A failure (503 `no-connection`, 413 `capacity`, 422
//   `declined`, 502 `bad-format`) stores nothing, and the letter still waits. 404 when no letter waits today.
// - The reply's checks (checkLetter) cost a repair turn only for a letter that cannot be kept: empty, far past the
//   words asked for (the prompt asks for LETTER_WORDS; up to LETTER_WORDS_KEPT are kept as written, so a model that
//   counts loosely does not cost a second call), or an earlier letter again. It is given his card, one thing he may
//   know from his own recall, his latest off-screen line and his last RECENT_NOTES letters, as the note is
//   (S/home/note.ts).
// - With an image connection the reply also says what he drew (`drawing`, English tags). The drawing is ONE paid image
//   (S/prompts.ts hearthDrawingPrompt: a pencil sketch, with no style text), painted only on a tap (POST
//   .../hearth/letters/:id/drawing: the tap is the consent Ask before painting waits for, and carries the reviewed
//   prompt), by the rules for paid work (S/art/paint.ts): pending before the paid call, its prompt built once its turn
//   comes (paintRecord's `prepare`) and the record checked again after that, right before the paid call (a story that
//   ended meanwhile stops it unpaid), saved only onto its own record; a tap while it paints waits for that paint, a
//   ready one is answered as it is, and a failure waits for a tap. So no tap pays twice.
// - The state keeps the newest HEARTH_LETTERS_KEPT letters. One that leaves takes its drawing's gallery image with it.
// - #2572: letterMemorySources makes each kept letter a `chat` memory source with `audience: [li]`, titled private as a
//   Kitty Cards game is: only his own readers and scenes he is in recall it, never the shared overview. Its text is
//   the letter as kept, and what he drew with it. A letter that waits has no text and is no source; one that leaves
//   the state leaves his memory with it. Its text is his own words to her, and only its title says so: a prompt that
//   sends one memory without its title never takes a letter (S/memory/memory.ts `untitled`: the Home note, Read Him,
//   Read Me, and a new letter's own prompt, which lists his newest letters itself).
// - #2572: a letter kept is new canon for his memory, so openLetter queues the upkeep (as a finished Read Him set
//   does). A summary being written while the letter lands is not saved (the kit's rule for sources that change under
//   it), and without that upkeep nothing wrote it again until a later prompt's recall.
import type { ForgeMemorySource } from "@forge-kit/story-memory.mjs";
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import { z, type ZodType } from "zod";
import type { Paint, RunState } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  DRAWING_TAGS_MAX,
  HEARTH_LETTERS_KEPT,
  LETTER_TEXT_MAX,
  LETTER_WORDS,
  type HearthLetter,
  type HearthLetterView,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { RECENT_NOTES, wordCount } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { worldStyle } from "../art/image-client.js";
import type { ItemArtDeps } from "../art/outfits.js";
import {
  imagesOf,
  paintRecord,
  paintView,
  releaseReplacedImage,
  tapPaint,
  updateIfChanged,
  type PaintCheck,
  type PaintOwner,
} from "../art/paint.js";
import { generateJson, readOrGenerate } from "../generation.js";
import { type NoteDeps, noteDay, recalledLine } from "../home/note.js";
import { OtomeForgeError } from "../http.js";
import { runDocTarget, stateId, worldId } from "../ids.js";
import { orderOf } from "../minigames/claw.js";
import { type ImagePrompt, LOOK_SIZE, hearthDrawingPrompt, letterMessages, ownView } from "../prompts.js";
import { clipText, keepNewest, normalizeState, readRun } from "../schemas/state.js";
import { normalizeWorld } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";
import { assertNotEnded, assertUnlocked, guestNames, hearthOf, waitingLetter } from "./hearth.js";

export type LetterDeps = ItemArtDeps & Pick<NoteDeps, "memory">;

export const LETTER_MAX_TOKENS = 900;
/** A letter of up to this many words is kept as written (see the header); the prompt asks for LETTER_WORDS. */
export const LETTER_WORDS_KEPT = 200;
/** Names a drawing's prompt override and its gallery file. */
const DRAWING_NAME = "Drawing";

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const letterNotFound = () => new OtomeForgeError(404, "No such letter.", "not-found");
const stateTarget = (runId: string) => runDocTarget("state", stateId(runId));
const activeOf = (deps: ItemArtDeps) => () => !deps.art || deps.art.active();
/** A kept letter's memory source id (letterMemorySources), and whether a memory source is one. */
const LETTER_SOURCE = "letter:";
export const isLetterSource = (id: string) => id.startsWith(LETTER_SOURCE);

// ── The reply ──

export interface LetterReply {
  text: string;
  /** Anything parses, so a drawing that does not read never costs the letter a repair turn; checkLetter reads it. */
  drawing?: unknown;
}

export const LetterReplySchema: ZodType<LetterReply> = z.object({
  text: z.string().min(1).max(LETTER_TEXT_MAX),
  drawing: z.unknown().optional(),
});

/** A letter keeps its lines: spaces are collapsed within a line, and blank lines to one. */
const tidy = (text: string) =>
  text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The drawing's tags as kept: the reply's text, or its list of tags joined; "" for anything else. */
const drawingTags = (value: unknown) =>
  clipText(
    oneLine(
      typeof value === "string"
        ? value
        : Array.isArray(value)
          ? value.filter((tag) => typeof tag === "string").join(", ")
          : "",
    ),
    DRAWING_TAGS_MAX,
  );

/** The letter's checks (see the header). `recent` are his earlier letters; without `images` a drawing is left out. */
export function checkLetter(recent: readonly string[], images: boolean) {
  return (reply: LetterReply): LetterReply | string => {
    const text = tidy(reply.text);
    if (!text) return "text is empty";
    if (wordCount(text) > LETTER_WORDS_KEPT) return `text must be ${LETTER_WORDS.max} words or fewer`;
    const same = oneLine(text).toLocaleLowerCase();
    if (recent.some((other) => oneLine(other).toLocaleLowerCase() === same))
      return "the letter repeats an earlier letter";
    const drawing = images ? drawingTags(reply.drawing) : "";
    return { text, ...(drawing ? { drawing } : {}) };
  };
}

// ── Opening today's letter ──

/** POST /runs/:run/hearth/letters/open: today's letter, written by the day's first call and read back after. */
export async function openLetter(
  deps: LetterDeps,
  runId: string,
  { debugMode, now = Date.now() }: { debugMode: boolean; now?: number },
): Promise<HearthLetter> {
  const dayKey = forgeDayKey(now);
  const read = async () => {
    const state = await deps.store.readDoc(stateId(runId), normalizeState);
    return (state && hearthOf(state).letters.find((letter) => letter.day === dayKey)) || null;
  };
  return readOrGenerate(runId, read, async () => {
    const run = await readRun(deps.store, runId);
    if (!run) throw runNotFound();
    assertNotEnded(run.state);
    assertUnlocked(run.state);
    const waiting = waitingLetter(run.state, dayKey);
    if (!waiting) throw new OtomeForgeError(404, "No letter is waiting today.", "not-found");
    const unit = run.units.find((entry) => entry.id === waiting.li);
    if (!unit) throw new OtomeForgeError(404, "No such love interest.", "not-found");
    if (!unit.bible) throw new OtomeForgeError(409, `${unit.name}'s bible is not written yet.`, "conflict");
    const { liState, offscreen, bondPlayed } = ownView(run.state, unit.id);
    const recent = hearthOf(run.state)
      .letters.filter((letter) => letter.li === unit.id && !!letter.text)
      .reverse()
      .slice(0, RECENT_NOTES)
      .map((letter) => oneLine(letter.text ?? ""));
    const images = !!run.world.images.connectionId;
    const { value } = await generateJson(deps, {
      runId,
      job: "chat",
      label: "letter",
      messages: letterMessages({
        world: run.world,
        player: run.player,
        unit,
        liState,
        bondPlayed,
        today: noteDay(unit, run.world, now),
        recalled: await recalledLine(deps.memory, runId, unit, debugMode),
        offscreen,
        recent,
        images,
      }),
      schema: LetterReplySchema,
      normalize: checkLetter(recent, images),
      maxTokens: LETTER_MAX_TOKENS,
      debugMode,
      lane: "foreground",
    });
    const letter: HearthLetter = {
      ...waiting,
      text: value.text,
      opened: new Date().toISOString(),
      ...(typeof value.drawing === "string" && value.drawing ? { drawing: { tags: value.drawing } } : {}),
    };
    // Set by the write that was saved (updateDoc applies the change again after a stale revision).
    let dropped: HearthLetter[] = [];
    const saved = await deps.store.updateDoc(stateTarget(runId), normalizeState, (current) => {
      dropped = [];
      assertNotEnded(current);
      const hearth = hearthOf(current);
      // Another process kept today's first: that one is the day's letter.
      if (hearth.letters.some((kept) => kept.day >= dayKey)) return current;
      const letters = [...hearth.letters, letter];
      dropped = letters.slice(0, Math.max(0, letters.length - HEARTH_LETTERS_KEPT));
      return { ...current, hearth: { ...hearth, letters: keepNewest(letters, HEARTH_LETTERS_KEPT) } };
    });
    if (!saved) throw runNotFound();
    // #2572: a kept letter is new canon for his memory (see the header).
    void Promise.resolve(deps.memory?.maintain({ runId, debugMode })).catch(() => undefined);
    for (const old of dropped) await releaseReplacedImage(deps, old.drawing?.art, undefined);
    return hearthOf(saved).letters.find((kept) => kept.day === dayKey) ?? letter;
  });
}

// ── A letter's drawing ──

/** The live-paint owner of a letter's drawing. */
export const drawingOwner = (id: string): PaintOwner => `hearth:${id}`;

/** A letter as the client sees it: its drawing's paint (a pending one nothing paints here reads as stopped), no tags. */
export function toLetterView(runId: string, { drawing, ...letter }: HearthLetter): HearthLetterView {
  return {
    ...letter,
    ...(drawing ? { drawing: { art: paintView(runId, drawingOwner(letter.id), drawing.art) ?? null } } : {}),
  };
}

const letterIn = (state: RunState | null, id: string) =>
  state ? hearthOf(state).letters.find((letter) => letter.id === id) : undefined;

/** A kept letter that came with a drawing, or a 404. */
async function readDrawn(deps: Pick<ItemArtDeps, "store">, runId: string, id: string) {
  const state = await deps.store.readDoc(stateId(runId), normalizeState);
  if (!state) throw runNotFound();
  const letter = letterIn(state, id);
  if (!letter?.drawing) throw letterNotFound();
  return { state, letter, drawing: letter.drawing };
}

/** The prompt and the paid call for a letter's drawing, from the documents as they stand. */
async function buildDrawing(deps: ItemArtDeps, runId: string, id: string, edited: Partial<ImagePrompt> = {}) {
  const [world, { drawing }] = await Promise.all([
    deps.store.readDoc(worldId(runId), normalizeWorld),
    readDrawn(deps, runId, id),
  ]);
  if (!world) throw runNotFound();
  const images = imagesOf(deps);
  const style = await worldStyle(images, world.images);
  const prompt = hearthDrawingPrompt({ tags: drawing.tags, world, style }, edited);
  return {
    ...prompt,
    paint: async (connectionId: string, debugMode: boolean) => {
      const image = await images.generateImage({
        connectionId,
        name: DRAWING_NAME,
        prompt: prompt.prompt,
        negativePrompt: prompt.negativePrompt,
        ...LOOK_SIZE,
        debugMode,
      });
      return images.uploadToGallery({ image, name: DRAWING_NAME, prompt: prompt.prompt });
    },
  };
}

/** POST .../hearth/letters/:id/drawing/prompt: what the drawing's paid call would send (for the prompt review). */
export async function drawingPrompt(deps: ItemArtDeps, runId: string, id: string): Promise<ImagePrompt> {
  const { prompt, negativePrompt } = await buildDrawing(deps, runId, id);
  return { prompt, negativePrompt };
}

/** The letter `id` with its drawing's paint set by `change`, or undefined when `change` leaves it be. */
function withDrawingArt(
  state: RunState,
  id: string,
  change: (art: Paint | undefined) => Paint | undefined,
): RunState | undefined {
  const hearth = hearthOf(state);
  const letter = letterIn(state, id);
  const art = letter?.drawing ? change(letter.drawing.art) : undefined;
  if (!letter?.drawing || !art) return undefined;
  const drawn: HearthLetter = { ...letter, drawing: { ...letter.drawing, art } };
  return { ...state, hearth: { ...hearth, letters: hearth.letters.map((kept) => (kept.id === id ? drawn : kept)) } };
}

/** Paints the drawing its caller marked pending at `at`; resolves the record as left. */
function paintDrawing(
  deps: ItemArtDeps,
  runId: string,
  id: string,
  at: string,
  connectionId: string,
  { debugMode, edited }: { debugMode: boolean; edited?: Partial<ImagePrompt> },
) {
  const ours = (art: Paint | undefined) => art?.state === "pending" && art.at === at;
  /** The drawing as `prepare` built it: its prompt, and the paid call that sends it. */
  let built: Awaited<ReturnType<typeof buildDrawing>> | undefined;
  return paintRecord(deps, {
    connectionId,
    label: `the drawing of letter ${id}`,
    active: activeOf(deps),
    async check(): Promise<PaintCheck> {
      const [state, world] = await Promise.all([
        deps.store.readDoc(stateId(runId), normalizeState),
        deps.store.readDoc(worldId(runId), normalizeWorld),
      ]);
      if (!world || !ours(letterIn(state, id)?.drawing?.art)) return "gone";
      // The story ended while this paint waited its turn: nothing is paid for after the end.
      if (state?.ended) return "stopped";
      return world.images.connectionId === connectionId ? "paint" : "stopped";
    },
    // Built once the paint's turn comes, so the rating and the style profile are the ones in force then, and before
    // the paid call's own check: a story that ends while the letter is read and the style fetched still stops the
    // paint unpaid (paintRecord checks again).
    async prepare() {
      built = await buildDrawing(deps, runId, id, edited);
    },
    async paint() {
      if (!built) throw new Error("The drawing was not prepared.");
      return built.paint(connectionId, debugMode);
    },
    save: async (art) =>
      !!(
        await updateIfChanged(deps.store, stateTarget(runId), normalizeState, (current) =>
          withDrawingArt(current, id, (now) => (ours(now) ? art : undefined)),
        )
      )?.changed,
  });
}

/**
 * POST /runs/:run/hearth/letters/:id/drawing: the tap that paints a letter's drawing now (Paint or Retry). Waits for
 * the paint and resolves the letter as left; a ready drawing is answered as it is, and a tap while it paints waits for
 * that paint. 404 for no such letter or one without a drawing, 503 `no-connection` without an image connection.
 */
export async function paintDrawingNow(
  deps: ItemArtDeps,
  runId: string,
  id: string,
  options: { debugMode: boolean; edited?: Partial<ImagePrompt> },
): Promise<HearthLetterView> {
  const shown = async () => toLetterView(runId, (await readDrawn(deps, runId, id)).letter);
  return tapPaint(
    runId,
    async () => drawingOwner(id),
    async () => {
      const letter = await shown();
      return { value: letter, art: letter.drawing?.art ?? undefined };
    },
    async () => {
      const { state, drawing } = await readDrawn(deps, runId, id);
      if (drawing.art?.state === "ready") return shown();
      assertNotEnded(state);
      const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
      if (!world) throw runNotFound();
      const connectionId = world.images.connectionId;
      if (!connectionId) throw new OtomeForgeError(503, "This world has no image connection.", "no-connection");
      const at = new Date().toISOString();
      const claim = await updateIfChanged(deps.store, stateTarget(runId), normalizeState, (current) =>
        withDrawingArt(current, id, (now) => (now?.state === "ready" ? undefined : { state: "pending", at })),
      );
      if (!claim) throw runNotFound();
      if (claim.changed) await paintDrawing(deps, runId, id, at, connectionId, options);
      return shown();
    },
  );
}

// ── His private memory of each letter ──

/**
 * Each opened letter of a love interest the run still has, as a `chat` memory source only he recalls (see the header),
 * in story order by when it was opened (the day it was left, for one that kept no time).
 */
export async function letterMemorySources(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state: RunState,
): Promise<ForgeMemorySource[]> {
  const letters = hearthOf(state).letters.filter((letter) => letter.text?.trim());
  const names = await guestNames(
    store,
    runId,
    state,
    letters.map((letter) => letter.li),
  );
  return letters.flatMap((letter) => {
    const name = names.get(letter.li);
    if (!name) return [];
    const drawing = letter.drawing?.tags.trim();
    return [
      {
        id: `${LETTER_SOURCE}${letter.id}`,
        kind: "chat" as const,
        // Private, as a Kitty Cards game is titled: a scene with others in it recalls it as theirs alone.
        title: `A letter ${name} left at the protagonist's home (private: only ${name} and the protagonist know what it says)`,
        content: [letter.text!, drawing ? `${name} drew with it: ${drawing}` : ""].filter(Boolean).join("\n"),
        order: orderOf(state, letter.opened ?? letter.day),
        audience: [letter.li],
      },
    ];
  });
}
