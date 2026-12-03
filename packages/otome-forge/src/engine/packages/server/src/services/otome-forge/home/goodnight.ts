// ──────────────────────────────────────────────
// Otome Hearth: Goodnight (#2587): the love interest on Home talks the protagonist to sleep
// ──────────────────────────────────────────────
// `${R}:goodnight:${dayKey}:${li}` (kind "goodnight", one of RUN_DOC_KINDS, so deleting the run sweeps it) holds one
// love interest's goodnight for one local day: the request's time zone names the day (forgeDayKey), as the note of
// the day's does (S/home/note.ts), so it turns over at the player's own midnight.
// - The gates (serveGoodnight, on every request, for a night already written too): 404 for a run or a love interest
//   that is not there; 409 `locked` below affection level GOODNIGHT_LEVEL with him (the level the run view gives him,
//   S/schemas/state.ts levelIn) and while a rupture stands between them.
// - One a night for each love interest: the day's first request writes it with ONE model call (S/prompts.ts
//   goodnightMessages) on the narration job, so on the story's scene connection, and every later request that day
//   reads the same one back. There is no writing another. Writes go through the run's foreground queue
//   (readOrGenerate), which reads again inside the queue, so requests that arrive together make one call and one
//   document. A failed call (generateJson's 503, 413, 422 or 502) saves nothing, and the next request calls again. A
//   night written for a run deleted meanwhile is removed again, tried twice; one that stays fails the request and is
//   logged, since no later sweep would find it.
// - What the model is shown is what the note of the day is shown (his card and what stands between them as his own
//   reader may know them, S/prompts.ts ownView; one thing he may know from his own recall; his latest off-screen line;
//   today), the gists of his last RECENT_GOODNIGHTS nights so he does not repeat himself, and, with the story's
//   haptics on, the connected toys. How it is written follows the story's settings as they stand then (S/prompts.ts
//   goodnightMode): with voices on it is written to be listened to (`listen`), and only then with Emotion cues and
//   Sound cues; haptic cues need the story's haptics alone. How close it gets is the scene contract's and the
//   relationship lines', as in a scene: nothing here gates or rates it.
// - The reply becomes Segments (normalizeGoodnightReply; SH/goodnight.ts has the two shapes): a spoken line in his
//   name, without its cues, and a sound line for a bracketed cue that stands alone. The brackets are read with the
//   scenes' own patterns (S/story/beats.ts). Only he speaks: a line the reply gives to someone else or marks a thought
//   is left out, and so is a line with nothing left once its brackets are gone, unless the voice performs it.
// - It is not a scene of the story: nothing in the run's state, ledgers, story memory or Album changes because of it,
//   and it gives no affection. Only this document is written.
// ponytail: every night is kept, as every note of the day is, though only the day's own is served and the newest
// RECENT_GOODNIGHTS are read for their gists; the ceiling is listRun's (S/store.ts). The upgrade path is removing a
// love interest's nights past RECENT_GOODNIGHTS as a new one is saved.
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import { z, type ZodType } from "zod";
import type { LiId, RunState, Segment } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  GOODNIGHT_LEVEL,
  GOODNIGHT_LINES_MAX,
  GOODNIGHT_WORDS,
  GOODNIGHT_WORDS_MAX,
  GOODNIGHT_WORDS_MIN,
  RECENT_GOODNIGHTS,
  goodnightOpen,
  type GoodnightView,
} from "../../../../../client/src/features/otome-forge/shared/goodnight.js";
import { normalizeHapticCues } from "../../../../../client/src/features/otome-forge/shared/haptics.js";
import { sameName } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import { wordCount } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { generateJson, readOrGenerate } from "../generation.js";
import type { OtomeHaptics } from "../haptics.js";
import { OtomeForgeError } from "../http.js";
import { goodnightId, isDayKey, runDocTarget, stateId, worldId } from "../ids.js";
import { goodnightMessages, goodnightMode, ownView } from "../prompts.js";
import { clipText, levelIn, normalizeState, readRun } from "../schemas/state.js";
import { SegmentSchema } from "../schemas/story.js";
import { normalizeWorld } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";
import { SOUND_CUES, soundCue, withoutCues } from "../story/beats.js";
import { type NoteDeps, noteDay, recalledLine } from "./note.js";

/**
 * What the reply itself needs, as a scene's: up to GOODNIGHT_WORDS_MAX words of lines in any language, with their
 * cues, sound lines and haptic objects. generateJson raises it to the package's floor and adds the reasoning headroom.
 */
export const GOODNIGHT_MAX_TOKENS = 6000;
const TITLE_MAX = 60;
const GIST_MAX = 200;
/** A line's text, as a stored Segment keeps it (S/schemas/story.ts SegmentSchema). */
const LINE_TEXT_MAX = 4000;
/** Fewer spoken lines than this is no goodnight (the whole of it in one line, or a refusal in a line or two). */
const SPOKEN_LINES_MIN = 3;
/** The spoken words past which a reply is sent back: the prompt's most, and a quarter for a model that counts loosely. */
const WORDS_KEPT = GOODNIGHT_WORDS_MAX * 1.25;
/**
 * Thai, Lao, Khmer and Burmese put no spaces between words, so wordCount (SH/home.ts) counts a phrase of them as one
 * word. A night in them is held to GOODNIGHT_WORDS_MIN in characters instead, three to a word (their words run three
 * to four), so a whole night in them is never sent back as short.
 */
const UNSPACED_WORDS = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// ── The stored night ──

/** A stored goodnight: what the client plays or shows, what his later nights are told of it, and who wrote it. */
export interface Goodnight extends GoodnightView {
  /** What he did that night, in one short sentence: his later goodnights list it, so he does not repeat himself. */
  gist: string;
  at: string;
  connectionId: string;
  model: string;
}

const GoodnightSchema: ZodType<Goodnight> = z.object({
  li: z.string(),
  dayKey: z.string(),
  title: z.string().min(1).max(TITLE_MAX),
  gist: z.string().min(1).max(GIST_MAX),
  listen: z.boolean(),
  lines: z.array(SegmentSchema).min(1).max(GOODNIGHT_LINES_MAX),
  at: z.string(),
  connectionId: z.string(),
  model: z.string(),
});

/** A stored goodnight, or null for none (a missing or damaged document). */
export function normalizeGoodnight(data: unknown): Goodnight | null {
  const parsed = GoodnightSchema.safeParse(data);
  return parsed.success && isDayKey(parsed.data.dayKey) ? parsed.data : null;
}

/** The night as the client gets it: no gist, and no connection. */
export const toGoodnightView = ({ li, dayKey, title, listen, lines }: Goodnight): GoodnightView => ({
  li,
  dayKey,
  title,
  listen,
  lines,
});

/** The gists of his goodnights before `dayKey`, newest first, at most RECENT_GOODNIGHTS. */
export async function recentGoodnights(
  store: Pick<OtomeStore, "listRun">,
  runId: string,
  li: LiId,
  dayKey: string,
): Promise<string[]> {
  return (await store.listRun("goodnight", runId))
    .map((record) => normalizeGoodnight(record.data))
    .filter((night): night is Goodnight => !!night && night.li === li && night.dayKey < dayKey)
    .sort((a, b) => b.dayKey.localeCompare(a.dayKey))
    .slice(0, RECENT_GOODNIGHTS)
    .map((night) => night.gist);
}

// ── The reply ──

export interface GoodnightReply {
  /** Anything parses, so an odd title, gist or line never costs a repair turn; normalizeGoodnightReply reads them. */
  title?: unknown;
  gist?: unknown;
  lines: unknown[];
}

export const GoodnightReplySchema: ZodType<GoodnightReply> = z.object({
  title: z.unknown().optional(),
  gist: z.unknown().optional(),
  lines: z.array(z.unknown()),
});

/** How a reply's lines are read: his name, and how the night was asked for (S/prompts.ts goodnightMode). */
export interface GoodnightReading {
  /** The love interest's exact name: the speaker of every spoken line. */
  name: string;
  /** Emotion cues: a spoken line with a bracketed cue keeps the line as written for the voice model (`voiced`). */
  cues: boolean;
  /** Sound cues: a bracketed cue that stands alone is a sound line. */
  sounds: boolean;
  /** The story's haptics: a line keeps its `haptic` cues. */
  haptics: boolean;
}

/** Text on one line, at most `max` UTF-16 units; "" for anything that is not text. */
const oneLine = (value: unknown, max: number) =>
  typeof value === "string" ? clipText(value.replace(/\s+/gu, " ").trim(), max) : "";

/**
 * One written line as its Segments, in order (see normalizeGoodnightReply). Every bracket is read at a sound cue's
 * length (S/story/beats.ts SOUND_CUES), so a line shown never keeps one. A part with nothing left is dropped: a line
 * that was only brackets too, but for the one the voice performs (Emotion cues on), which is shown as "…".
 */
function lineSegments(written: string, { name, cues, sounds }: GoodnightReading): Segment[] {
  const sound = (words: string): Segment[] => (words ? [{ speaker: "", text: "…", sound: words }] : []);
  const found = sounds ? [...written.matchAll(SOUND_CUES.each)] : [];
  if (sounds && !cues) {
    // Every bracket is a sound: the line is cut at each one.
    const spoken = (text: string): Segment[] => (text ? [{ speaker: name, text }] : []);
    const parts: Segment[] = [];
    let at = 0;
    for (const cue of found) {
      const end = (cue.index ?? 0) + cue[0].length;
      // The words before a cue are read with it, so withoutCues keeps or drops the punctuation that follows it.
      parts.push(...spoken(withoutCues(written.slice(at, end), true)), ...sound(soundCue(cue[0])));
      at = end;
    }
    return [...parts, ...spoken(withoutCues(written.slice(at), true))];
  }
  // With Emotion cues on too, only a line that is one cue and nothing else is a sound; the rest are delivery cues.
  if (found.length === 1 && !withoutCues(written, true)) return sound(soundCue(written));
  // #2610: with Emotion cues on, they are delivery cues, so a closing one leaves the mark it stands for.
  const text = withoutCues(written, true, cues);
  const cued = cues && SOUND_CUES.first.test(written);
  // A line that was only brackets stays a line only with Emotion cues on, where the voice performs it (as in a
  // scene). With them off it has nothing to show or say: a window of "…" in his name is no goodnight.
  if (!text && !cued) return [];
  return [{ speaker: name, text: text || "…", ...(cued ? { voiced: written } : {}) }];
}

/**
 * The reply as a night's title, gist and lines, or the reason it is sent back (generateJson's one repair turn names
 * it). Pure.
 * - title and gist: on one line, cut to their lengths. A missing gist is the title; a missing title is sent back.
 * - lines: each `text` on one line; an empty one is dropped. A line may be bare text instead of `{"text": …}`.
 * - Only he speaks: the shape asked for has no `speaker` and no `thought`, so a line that names another speaker
 *   (SH/faces.ts sameName, as a scene's speakers are matched) or is marked a thought is left out, never said as his.
 * - Sound cues on: a line that is nothing but ONE bracketed cue is a sound line (`sound`: the cue's words).
 * - Every other line is spoken, in `reading.name`: its text without brackets, and with Emotion cues on a line that
 *   has a cue also keeps the line as written (`voiced`). With Sound cues on and Emotion cues off, a cue inside a
 *   spoken line is a sound written inline: the line is cut there into spoken, sound and spoken parts. A line with
 *   nothing left once its brackets are gone is dropped, unless Emotion cues are on: then the voice performs it, and
 *   it is shown as "…".
 * - haptics on: a line's `haptic` cues (SH/haptics.ts normalizeHapticCues) stay on it, on its first part when it was
 *   cut; off, never.
 * - Sent back: no spoken line, fewer than SPOKEN_LINES_MIN (only a line with words counts as one, never a "…") or
 *   spoken words short of GOODNIGHT_WORDS_MIN (in characters for UNSPACED_WORDS' scripts), more than
 *   GOODNIGHT_LINES_MAX lines, or spoken words past WORDS_KEPT.
 *   A night short of GOODNIGHT_WORDS but past its least is kept.
 */
export function normalizeGoodnightReply(
  reply: GoodnightReply,
  reading: GoodnightReading,
): Pick<Goodnight, "title" | "gist" | "lines"> | string {
  const title = oneLine(reply.title, TITLE_MAX);
  if (!title) return "title is empty";
  const lines: Segment[] = [];
  for (const entry of reply.lines) {
    const source = (typeof entry === "string" ? { text: entry } : (entry ?? {})) as Record<string, unknown>;
    // A scene's keys, which the model may add unasked: another speaker's line or a thought is not his to say.
    const speaker = oneLine(source.speaker, LINE_TEXT_MAX);
    if ((speaker && !sameName(speaker, reading.name)) || source.thought === true || source.thought === "true") continue;
    const written = oneLine(source.text, LINE_TEXT_MAX);
    if (!written) continue;
    const [first, ...rest] = lineSegments(written, reading);
    if (!first) continue;
    const haptic = reading.haptics ? normalizeHapticCues(source.haptic) : [];
    lines.push(haptic.length ? { ...first, haptic } : first, ...rest);
  }
  // What he says is the lines with words: a "…" left of a line that was all cues is not one of them.
  const spoken = lines.filter((line) => line.speaker && wordCount(line.text) > 0);
  if (!spoken.length) return `lines must hold what ${reading.name} says`;
  const said = spoken.map((line) => line.text).join(" ");
  const words = wordCount(said);
  const short = UNSPACED_WORDS.test(said) ? said.length < GOODNIGHT_WORDS_MIN * 3 : words < GOODNIGHT_WORDS_MIN;
  if (spoken.length < SPOKEN_LINES_MIN || short) {
    return `lines must hold the whole goodnight, a sentence or a few to a line, about ${GOODNIGHT_WORDS} words in all`;
  }
  if (lines.length > GOODNIGHT_LINES_MAX) return `lines must hold at most ${GOODNIGHT_LINES_MAX} lines`;
  if (words > WORDS_KEPT) {
    return `the lines must be about ${GOODNIGHT_WORDS} words in all and never more than ${GOODNIGHT_WORDS_MAX.toLocaleString("en-US")}`;
  }
  return { title, gist: oneLine(reply.gist, GIST_MAX) || title, lines };
}

// ── Tonight's goodnight ──

export interface GoodnightDeps extends NoteDeps {
  /** The toys (S/haptics.ts), whose connected list the prompt names with haptics on; without it none is named. */
  haptics?: Pick<OtomeHaptics, "devicesText">;
}

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");
const locked = (message: string) => new OtomeForgeError(409, message, "locked");

/**
 * A love interest who gives a goodnight now, or why not: 404 for one the run does not have, 409 `locked` below
 * GOODNIGHT_LEVEL with him and while a rupture stands between them (the message says which).
 */
export function assertGoodnightOpen(state: Pick<RunState, "lis" | "chapters">, li: LiId): void {
  const liState = state.lis[li];
  if (!liState) throw liNotFound();
  if (!goodnightOpen(levelIn(state, li))) {
    throw locked(`Their goodnight opens at affection level ${GOODNIGHT_LEVEL} with them.`);
  }
  if (liState.rupture) throw locked("They give no goodnight while a rupture stands between you.");
}

/**
 * Tonight's goodnight from `li`: the stored one, or it is written now (once, whoever asks first). The day and
 * everything the prompt is told about it come from one instant, `now`, taken before the request waits in the queue.
 * 404 for an unknown run or love interest; 409 `locked` below GOODNIGHT_LEVEL with him or while a rupture stands, for
 * a night already written too; 409 `conflict` while his bible is still being written; generateJson's 503, 413, 422
 * and 502 otherwise, which save nothing.
 */
export async function serveGoodnight(
  deps: GoodnightDeps,
  runId: string,
  li: LiId,
  { debugMode, now = Date.now(), dayKey = forgeDayKey(now) }: { debugMode: boolean; now?: number; dayKey?: string },
): Promise<Goodnight> {
  const id = goodnightId(runId, dayKey, li);
  const read = async () => {
    const [night, state] = await Promise.all([
      deps.store.readDoc(id, normalizeGoodnight),
      deps.store.readDoc(stateId(runId), normalizeState),
    ]);
    if (!state) throw runNotFound();
    assertGoodnightOpen(state, li);
    return night;
  };
  return readOrGenerate(runId, read, async () => {
    const run = await readRun(deps.store, runId);
    if (!run) throw runNotFound();
    const unit = run.units.find((entry) => entry.id === li);
    if (!unit) throw liNotFound();
    assertGoodnightOpen(run.state, li);
    if (!unit.bible) throw new OtomeForgeError(409, `${unit.name}'s bible is not written yet.`, "conflict");
    const { liState, offscreen, bondPlayed } = ownView(run.state, li);
    const [recalled, recent] = await Promise.all([
      recalledLine(deps.memory, runId, unit, debugMode),
      recentGoodnights(deps.store, runId, li, dayKey),
    ]);
    const mode = goodnightMode(run.world);
    const reading: GoodnightReading = { name: unit.name, ...mode };
    const { value, connectionId, model } = await generateJson(deps, {
      runId,
      // A scene's job, so it is written on the story's scene connection.
      job: "narration",
      label: `goodnight/${li}`,
      messages: goodnightMessages({
        world: run.world,
        player: run.player,
        unit,
        liState,
        bondPlayed,
        today: noteDay(unit, run.world, now),
        recalled,
        offscreen,
        recent,
        ...(mode.haptics ? { toys: deps.haptics?.devicesText() ?? "" } : {}),
      }),
      schema: GoodnightReplySchema,
      normalize: (reply) => {
        const night = normalizeGoodnightReply(reply, reading);
        return typeof night === "string" ? night : reply;
      },
      maxTokens: GOODNIGHT_MAX_TOKENS,
      debugMode,
      lane: "foreground",
    });
    const written = normalizeGoodnightReply(value, reading) as Exclude<
      ReturnType<typeof normalizeGoodnightReply>,
      string
    >;
    const night: Goodnight = {
      li,
      dayKey,
      ...written,
      listen: mode.listen,
      at: new Date().toISOString(),
      connectionId,
      model,
    };
    // One a night: a night already there (another process's) is kept and returned.
    const saved = await deps.store.mutateDoc(
      runDocTarget("goodnight", id),
      normalizeGoodnight,
      (current) => current ?? night,
    );
    // The run's delete sweeps its documents after it removes the world; a night saved after the sweep goes too. Its
    // removal is tried twice; a night that still stays is logged and fails the request, never answered as a plain
    // 404: no later sweep would find it.
    if (!(await deps.store.readDoc(worldId(runId), normalizeWorld))) {
      await deps.store
        .removeDoc(id)
        .catch(() => deps.store.removeDoc(id))
        .catch((error: unknown) => {
          deps.runtime.logger.warn("[otome-forge] A goodnight saved after its story was deleted stays: %s", id);
          throw error;
        });
      throw runNotFound();
    }
    return saved ?? night;
  });
}
