// ──────────────────────────────────────────────
// Otome Hearth: the protagonist's own bible (#2570): its checks, and the one call that writes it
// ──────────────────────────────────────────────
// Until it exists, prompts carry the persona's text (S/prompts.ts aboutLine); once it does, it replaces that text and
// no persona is read for the story any more (S/setup/cast.ts). It is written from the protagonist's persona, or from
// the quiz and the sheet a new protagonist was made with (SH/mc-quiz.ts):
//   - with the other bibles of a new story: the forge's `player-bible` step (S/setup/forge.ts), which runs first, so
//     the world plan and the love interests' bibles are written knowing the protagonist;
//   - for a story that has none, on request: POST /runs/:run/player/bible (S/routes/player.ts), which gives the call
//     the story's world instead of the bare premise.
// PlayerBibleSchema (S/schemas/player.ts) checks the shape; checkPlayerBible checks what needs the whole bible. It is
// generateJson's `normalize`, so a failure there sends the one repair turn and then fails the call, and the editor
// route runs it on every edit. A protagonist is always an adult. The kinks the player typed and the intimacy block
// exist only under NSFW Heat (SH/content.ts intimacyOpen): an SFW story sends neither and keeps neither.
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import type {
  Player,
  PlayerBible,
  PlayerCreation,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen } from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  MIN_AGE,
  PLAYER_BIBLE_LINE_MAX,
  PLAYER_BIBLE_LISTS,
  PLAYER_BIBLE_TEXT_MAX,
  cleanPlayerBible,
  playerBibleProblem,
  type PlayerBibleList,
} from "../../../../../client/src/features/otome-forge/shared/player-bible.js";
import { generateJson, type GenerationDeps } from "../generation.js";
import { OtomeForgeError } from "../http.js";
import { playerId, runDocTarget, worldId } from "../ids.js";
import { playerBibleMessages } from "../prompts.js";
import { PlayerBibleSchema, normalizePlayer } from "../schemas/player.js";
import { normalizeIntimacy } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";
import { withPersonaStoryAbout } from "./cast.js";

export interface PlayerBibleContext {
  /** False in a story that may not have intimacy preferences: any that were written are dropped. */
  intimacy?: boolean;
  /** The age the player set for a new protagonist: the bible carries exactly it. */
  age?: number;
  /** A model's reply: a list longer than it may be is cut to its most lines; an edit that long is refused. */
  reply?: boolean;
}

const LIST_PATHS: Partial<Record<PlayerBibleList, string>> = { tics: "voice.tics" };

/** The bible as it is saved, or the reason it is refused (a string the model is shown). */
export function checkPlayerBible(
  bible: PlayerBible,
  { intimacy = true, age, reply = false }: PlayerBibleContext = {},
): PlayerBible | string {
  const cut = (list: PlayerBibleList, lines: string[]) => (reply ? lines.slice(0, PLAYER_BIBLE_LISTS[list][1]) : lines);
  const trimmed = cleanPlayerBible(bible);
  const { intimacy: written, ...clean }: PlayerBible = {
    ...trimmed,
    ...(age === undefined ? {} : { age }),
    temperament: cut("temperament", trimmed.temperament),
    traumas: cut("traumas", trimmed.traumas),
    fears: cut("fears", trimmed.fears),
    strengths: cut("strengths", trimmed.strengths),
    flaws: cut("flaws", trimmed.flaws),
    likes: cut("likes", trimmed.likes),
    dislikes: cut("dislikes", trimmed.dislikes),
    voice: {
      ...trimmed.voice,
      tics: cut("tics", trimmed.voice.tics),
    },
  };
  const problem = playerBibleProblem(clean);
  if (problem === "age") return `age must be a whole number, ${MIN_AGE} or older; the protagonist is an adult`;
  if (problem === "tooLong") {
    return `a text is too long: description, appearance, personality and backstory hold at most ${PLAYER_BIBLE_TEXT_MAX} characters each, every other text ${PLAYER_BIBLE_LINE_MAX}`;
  }
  if (problem) {
    const [fewest, most] = PLAYER_BIBLE_LISTS[problem];
    return `${LIST_PATHS[problem] ?? problem} must hold ${fewest} to ${most} non-blank lines`;
  }
  // Intimacy is optional: kept trimmed where the story may have it, dropped where it may not, or when nothing is left.
  const kept = intimacy && written ? normalizeIntimacy(written) : null;
  return { ...clean, ...(kept && typeof kept !== "string" ? { intimacy: kept } : {}) };
}

export interface PlayerBibleDeps extends GenerationDeps {
  runtime: GenerationDeps["runtime"] & Pick<CapabilityRuntimeHost, "resources">;
  store: OtomeStore;
}

/** What a bible is written from, when the request brings it (the forge reads what POST /runs stored instead). */
export interface PlayerBibleFrom {
  source: "persona" | "quiz";
  /** A new name the quiz gives the protagonist, saved with the bible; absent, they keep the one they have. */
  name?: string;
  creation?: PlayerCreation;
}

const notFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");

/**
 * Writes the protagonist's bible (1 call on the Planning connection) and saves it with the look it gives them; the
 * player document as saved. `from` is what the request gave; without it, what the story was set up with (`origin`,
 * `creation`), which is let go once the bible is saved. 409 `conflict` when they already have one, 400 for a persona
 * bible when they have no persona.
 */
export async function writePlayerBible(
  deps: PlayerBibleDeps,
  runId: string,
  { debugMode, signal, from }: { debugMode: boolean; signal?: AbortSignal; from?: PlayerBibleFrom },
): Promise<Player> {
  const [world, player] = await Promise.all([
    deps.store.readDoc(worldId(runId), normalizeWorld),
    deps.store.readDoc(playerId(runId), normalizePlayer),
  ]);
  if (!world || !player) throw notFound();
  if (player.bible) throw new OtomeForgeError(409, "The protagonist already has a bible.", "conflict");
  const source = from?.source ?? player.origin ?? "persona";
  const given = (from ? from.creation : player.creation) ?? {};
  const open = intimacyOpen(world.content);
  // The kinks field is NSFW Heat's alone: a story whose Heat is SFW now sends none, whatever was typed before.
  const { kinks, ...answers } = given;
  const creation: PlayerCreation = { ...answers, ...(open && kinks?.trim() ? { kinks: kinks.trim() } : {}) };
  const persona = source === "persona" ? ((await withPersonaStoryAbout(deps.runtime, player)).about?.trim() ?? "") : "";
  const name = source === "quiz" ? from?.name?.trim() : undefined;
  if (source === "persona" && !persona && !player.personaId) {
    throw new OtomeForgeError(400, "This protagonist has no persona to write a bible from.", "bad-request");
  }
  const { value } = await generateJson(deps, {
    runId,
    job: "structured",
    label: "player-bible",
    messages: playerBibleMessages({ world, player: name ? { ...player, name } : player, source, persona, creation }),
    schema: PlayerBibleSchema,
    normalize: (bible) =>
      checkPlayerBible(bible, {
        intimacy: open,
        reply: true,
        ...(source === "quiz" && creation.age ? { age: creation.age } : {}),
      }),
    maxTokens: 4000,
    debugMode,
    lane: "foreground",
    signal,
  });
  signal?.throwIfAborted();
  const saved = await deps.store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) => {
    // Another write that landed meanwhile wins, and nothing else changes.
    if (current.bible) return current;
    const { creation: _creation, ...rest } = current;
    return {
      ...rest,
      ...(source === "quiz" ? { origin: "quiz" as const } : {}),
      ...(name ? { name } : {}),
      bible: value,
      bibleEdited: false,
      // Their look is the bible's from here on; an uploaded or painted picture stays the picture.
      look: { ...value.look },
    };
  });
  if (!saved) throw notFound();
  return saved;
}

/**
 * Saves the bible `write` makes of the one the protagonist has, and their look with it: the next paint and every image
 * prompt read the look from the player document. `edited` marks the player's own edit (POST
 * /runs/:run/player/bible/edit); the story's own change (#2689, S/story/growth.ts) leaves the mark as it was. The
 * player document as saved, or null when there is none; 404 `not-found` while they have no bible.
 */
export function savePlayerBible(
  store: Pick<OtomeStore, "updateDoc">,
  runId: string,
  write: (current: PlayerBible) => PlayerBible,
  { edited }: { edited: boolean },
): Promise<Player | null> {
  return store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) => {
    if (!current.bible) throw new OtomeForgeError(404, "The protagonist has no bible yet.", "not-found");
    const bible = write(current.bible);
    return { ...current, bible, ...(edited ? { bibleEdited: true } : {}), look: { ...bible.look } };
  });
}
