// ──────────────────────────────────────────────
// Otome Forge: the Caring message (plan M6 "Server", §1.9 privacy invariants)
// ──────────────────────────────────────────────
// POST .../care-note answers a Caring message press with one note from a love interest. A request that carries the
// client's single care line sends it to the model (P27). The tracker's mode, in the browser, is the only switch: with
// "Keep it off the model", or the tracker off, the browser sends no request and picks a comfort line itself
// (C/components/CaringMessage.tsx), and no debug setting holds a line back (#2586, the maintainer's decision of
// 2026-12-02). A request with no line (this client sends none), with no bible yet, or whose P27 fails is answered with
// one of his pre-written comfort lines (unit.lines.fixed.comfort, written for every love interest as generic rough-day
// comfort), or null when those do not exist yet, so the client shows a catalog comfort line.
//
// Nothing about a care note is written: no document, memory, ledger or note history, and no background job (a missing
// comfort pool is not queued from here, since that would write his unit). The note is never logged, and Otome writes
// no log line of its own about a care request, not even a failure (a line naming it would date a cycle day); its route
// silences the Engine's request lines too (S/routes/care.ts, with the limits it names). What the server's debug
// logging adds is not held back any more: with DEBUG_AGENTS on, or a debug log level, Otome's prompt log writes the
// prompt with the line redacted, and the Engine's providers log the request in full, the care line included. The
// Engine's Debug mode switch alone logs neither, since the call asks for no debug logging (debugMode: false). A pool
// line that sounds medical is never used. Two presses at once each get a note of their own; nothing is written, so
// there is nothing to race (the client joins a press already in flight).
import { randomInt } from "node:crypto";
import type { LiId, Player, Unit, World } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { sentenceCount, wordCount } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { generateJson, runForeground, type GenerationDeps } from "../generation.js";
import { OtomeForgeError } from "../http.js";
import { QUESTION_MARK } from "../home/replies.js";
import { readRun } from "../schemas/state.js";
import type { OtomeStore } from "../store.js";
import { careNoteMessages } from "../prompts.js";
import {
  CARE_NOTE_SENTENCES_MAX,
  CARE_NOTE_WORDS_MAX,
  CareNoteReplySchema,
  allowedCareLines,
  soundsMedical,
  type CareNoteReply,
} from "./care-line.js";

/** What the reply itself needs: forty words. */
export const CARE_NOTE_MAX_TOKENS = 300;

/** POST /runs/:run/care-note → this. `note` null: his comfort lines are not written yet; show a catalog one. */
export interface CareNoteResult {
  note: string | null;
  source: "model" | "pool";
}

const clean = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“”'‘’「『]+|["“”'‘’」』]+$/gu, "")
    .trim();

/** P27's checks: the word and sentence limits, no question, nothing medical. */
export function checkCareNote(reply: CareNoteReply): CareNoteReply | string {
  const note = clean(reply.note);
  if (!note) return "note is empty";
  if (wordCount(note) > CARE_NOTE_WORDS_MAX) return `note must be ${CARE_NOTE_WORDS_MAX} words or fewer`;
  if (sentenceCount(note) > CARE_NOTE_SENTENCES_MAX) {
    return `note must be at most ${CARE_NOTE_SENTENCES_MAX} sentences`;
  }
  if (QUESTION_MARK.test(note)) return "the note must not ask a question";
  if (soundsMedical(note)) {
    return "the note must comfort only: no medical advice, medication, or guesses about the body";
  }
  return { note };
}

/**
 * A random one of his comfort lines, or null while his fixed lines are not written (or none of them keeps the comfort
 * rule: P15's prompt asks for that, and a line that prescribes or diagnoses is never sent as care).
 */
export function poolNote(unit: Pick<Unit, "lines">): string | null {
  const pool = (unit.lines?.fixed?.comfort ?? []).filter((line) => line.trim() && !soundsMedical(line));
  return pool.length ? pool[randomInt(pool.length)]! : null;
}

export interface CareNoteInput {
  runId: string;
  world: Pick<World, "content" | "images" | "language" | "setting" | "premise">;
  player: Pick<Player, "name" | "pronouns">;
  unit: Pick<Unit, "name" | "pronouns" | "bible">;
  careLine: string;
}

/**
 * P27 on the run's chat connection. It asks for no debug logging (`debugMode: false`), so the Engine's Debug mode
 * switch alone logs nothing of it, and where Otome's prompt log is written (DEBUG_AGENTS, a debug log level) it shows
 * `[cycle state redacted]` instead of the line. The Engine's providers log the request as sent under those two, the
 * line included. Throws generateJson's 503, 422 and 502.
 */
export async function writeCareNote(deps: GenerationDeps, input: CareNoteInput): Promise<string> {
  const { value } = await generateJson(deps, {
    runId: input.runId,
    job: "chat",
    label: "care-note",
    messages: careNoteMessages(input),
    schema: CareNoteReplySchema,
    normalize: checkCareNote,
    maxTokens: CARE_NOTE_MAX_TOKENS,
    debugMode: false,
    lane: "foreground",
    redact: [input.careLine],
  });
  return value.note;
}

export interface CareNoteDeps extends GenerationDeps {
  store: Pick<OtomeStore, "readDoc" | "listRun">;
}

const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");

/**
 * The Caring message from `li`. A `careLine` that is not exactly one of the protagonist's templates is a 400; an
 * unknown run or love interest is a 404. A valid one goes to P27 whenever he has a bible, whatever debug setting is on.
 */
export async function serveCareNote(
  deps: CareNoteDeps,
  runId: string,
  li: LiId,
  careLine?: string,
): Promise<CareNoteResult> {
  const run = await readRun(deps.store, runId);
  if (!run) throw new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
  const unit = run.units.find((entry) => entry.id === li);
  if (!unit || !run.state.lis[li]) throw liNotFound();
  if (careLine !== undefined && !allowedCareLines(run.player).has(careLine)) {
    throw new OtomeForgeError(400, "Invalid request: careLine is not one of the care line templates.", "bad-request");
  }
  const pool = (): CareNoteResult => ({ note: poolNote(unit), source: "pool" });
  if (careLine === undefined || !unit.bible) return pool();
  return runForeground(runId, async () => {
    try {
      const note = await writeCareNote(deps, { runId, world: run.world, player: run.player, unit, careLine });
      return { note, source: "model" };
    } catch {
      // Silent on purpose: the button shows only on a day the tracker marks, so a timestamped log line would date one
      // (and a provider's error may quote what it was sent). The answer's `source: "pool"` already says what happened.
      return pool();
    }
  });
}
