// Otome Hearth: the protagonist's own bible and picture (#2570)
// GET  /runs/:run/player/bible                → {bible}; 404 `not-found` while they have none. No spoiler gate: it is
//                                               the player's own character.
// POST /runs/:run/player/bible {source: "persona"} | {source: "quiz", name?, age?, quiz, sheet, kinks?}
//                                             → {bible}; for a story whose protagonist has no bible yet: writes it
//                                               (1 call) from their persona, or from the quiz and the sheet, with the
//                                               story's world. 409 `conflict` when they have one already, or while the
//                                               story's forge still has it to write (Retry its `player-bible` step);
//                                               400 for a persona bible when they have no persona. The story keeps
//                                               the protagonist's pronouns either way, and their name unless the quiz
//                                               gives a new one, which is saved with the bible.
// POST /runs/:run/player/bible/edit {bible}   → {bible}; the player's edit, its rules checked again (400), saved with
//                                               `bibleEdited`. 404 `not-found` while they have none. (The package's
//                                               router has GET and POST only, so this is no PUT.)
// POST /runs/:run/player/avatar {image}       → {player: PlayerView, forge}; `image` is a PNG, JPEG or WebP data URL
//                                               (400 for anything else, or one too large). It becomes their look and
//                                               the forge's `paint:player` step is done. 409 `busy` while their look
//                                               is being painted.
// POST /runs/:run/player/voice {voice: {silent: true} | {id, source} | null}
//                                             → {voice}; #3137: the voice that reads their lines, null for Automatic.
// The bible's intimacy block and the kinks the player types exist only under NSFW Heat: an SFW story neither reads,
// keeps nor shows them (a block written before Heat was lowered stays stored, as a love interest's does).
import { z } from "zod";
import type { PlayerBible } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen } from "../../../../../client/src/features/otome-forge/shared/content.js";
import { PLAYER_BIBLE_STEP } from "../../../../../client/src/features/otome-forge/shared/forge.js";
import {
  MC_NAME_MAX,
  normalizeMcQuiz,
  normalizeMcSheet,
} from "../../../../../client/src/features/otome-forge/shared/mc-quiz.js";
import { claimPaint } from "../art/paint.js";
import { PLAYER_AVATAR_URL_MAX, readPlayerAvatar, savePlayerAvatar } from "../art/player-avatar.js";
import { runForeground } from "../generation.js";
import {
  OtomeForgeError,
  debugModeOf,
  parseBody,
  runParam,
  type RegisterRoutes,
  runNotFound,
  badRequest,
  conflict,
} from "../http.js";
import { playerId, runDocTarget, worldId } from "../ids.js";
import {
  KinksSchema,
  McQuizSchema,
  McSheetSchema,
  PlayerAgeSchema,
  PlayerBibleSchema,
  PlayerVoiceSchema,
  normalizePlayer,
  toPlayerView,
} from "../schemas/player.js";
import { normalizeWorld } from "../schemas/world.js";
import { settlePlayerPaint } from "../setup/forge.js";
import { checkPlayerBible, savePlayerBible, writePlayerBible } from "../setup/player-bible.js";
import { cancellable } from "../story/beats.js";

const CreateBody = z.union([
  z.object({ source: z.literal("persona") }),
  z.object({
    source: z.literal("quiz"),
    name: z.string().max(MC_NAME_MAX).optional(),
    age: PlayerAgeSchema.optional(),
    quiz: McQuizSchema,
    sheet: McSheetSchema,
    kinks: KinksSchema.optional(),
  }),
]);
const EditBody = z.object({ bible: PlayerBibleSchema });
const AvatarBody = z.object({ image: z.string().min(1).max(PLAYER_AVATAR_URL_MAX) });
const VoiceBody = z.object({ voice: PlayerVoiceSchema.nullable() });

const noBible = () => new OtomeForgeError(404, "The protagonist has no bible yet.", "not-found");

export const registerPlayerRoutes: RegisterRoutes = (router, deps) => {
  const { store, handle } = deps;

  const readWorld = async (runId: string) => {
    const world = await store.readDoc(worldId(runId), normalizeWorld);
    if (!world) throw runNotFound();
    return world;
  };
  /** The bible as the client may see it: its intimacy block only under NSFW Heat. */
  const shown = (bible: PlayerBible, open: boolean): PlayerBible => {
    const { intimacy, ...rest } = bible;
    return open && intimacy ? bible : rest;
  };

  router.get(
    "/runs/:run/player/bible",
    handle(async (request) => {
      const { runId } = runParam(request);
      const world = await readWorld(runId);
      const bible = (await store.readDoc(playerId(runId), normalizePlayer))?.bible;
      if (!bible) throw noBible();
      return { bible: shown(bible, intimacyOpen(world.content)) };
    }),
  );

  router.post(
    "/runs/:run/player/bible",
    handle(async (request) => {
      const body = parseBody(CreateBody, request.body);
      const { runId } = runParam(request);
      const debugMode = debugModeOf(request);
      const from =
        body.source === "quiz"
          ? {
              source: body.source,
              ...(body.name?.trim() ? { name: body.name.trim() } : {}),
              creation: {
                ...(body.age ? { age: body.age } : {}),
                quiz: normalizeMcQuiz(body.quiz),
                sheet: normalizeMcSheet(body.sheet),
                ...(body.kinks?.trim() ? { kinks: body.kinks } : {}),
              },
            }
          : { source: body.source };
      // In the run's queue, so a second tap waits for the first and then finds the bible it wrote (409).
      const player = await cancellable(deps, runId, (signal) =>
        runForeground(runId, async () => {
          const world = await readWorld(runId);
          const step = world.forge.steps.find((candidate) => candidate.id === PLAYER_BIBLE_STEP);
          if (step && step.state !== "done") {
            throw conflict("This story's forge writes the bible: retry its step.");
          }
          return writePlayerBible(deps, runId, { debugMode, signal, from });
        }),
      );
      const world = await readWorld(runId);
      return { bible: player.bible ? shown(player.bible, intimacyOpen(world.content)) : null };
    }),
  );

  router.post(
    "/runs/:run/player/bible/edit",
    handle(async (request) => {
      const body = parseBody(EditBody, request.body);
      const { runId } = runParam(request);
      // An SFW story takes no intimacy block from an edit; one written before Heat was lowered is kept below.
      const open = intimacyOpen((await readWorld(runId)).content);
      const bible = checkPlayerBible(body.bible, { intimacy: open });
      if (typeof bible === "string") throw badRequest(`Invalid bible: ${bible}`);
      // In an NSFW story, an edit that sends the block with nothing left in it clears it (checkPlayerBible drops an
      // empty one, which alone would read as an edit that never carried it).
      const cleared = open && body.bible.intimacy !== undefined && !bible.intimacy;
      // Their look is the bible's: the next paint and every image prompt read it from the player document
      // (S/setup/player-bible.ts).
      const player = await savePlayerBible(
        store,
        runId,
        // An edit that does not carry the intimacy block, or any edit in an SFW story, keeps the one they have.
        (current) =>
          bible.intimacy || cleared || !current.intimacy ? bible : { ...bible, intimacy: current.intimacy },
        { edited: true },
      );
      if (!player?.bible) throw runNotFound();
      // Heat as it is now, read after the write as the create's answer reads it: Settings may have changed it meanwhile.
      return { bible: shown(player.bible, intimacyOpen((await readWorld(runId)).content)) };
    }),
  );

  router.post(
    "/runs/:run/player/voice",
    handle(async (request) => {
      const { voice } = parseBody(VoiceBody, request.body);
      const { runId } = runParam(request);
      const player = await store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) => {
        const { ttsVoice: _before, ...rest } = current;
        return voice ? { ...rest, ttsVoice: voice } : rest;
      });
      if (!player) throw runNotFound();
      return { voice: player.ttsVoice ?? null };
    }),
  );

  router.post(
    "/runs/:run/player/avatar",
    handle(async (request) => {
      const { image } = parseBody(AvatarBody, request.body);
      const { runId } = runParam(request);
      const picture = readPlayerAvatar(image);
      // As a paint of their look, so it never races one: a paint in progress keeps the look until it has ended.
      const release = claimPaint(runId, "player");
      try {
        await readWorld(runId);
        const player = await savePlayerAvatar(deps, runId, picture);
        const world = await settlePlayerPaint(deps, runId);
        return { player: toPlayerView(player, world.content), forge: world.forge };
      } finally {
        release();
      }
    }),
  );
};
