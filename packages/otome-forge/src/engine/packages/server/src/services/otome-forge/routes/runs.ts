// Otome Hearth: the 18+ gate, runs and their settings, bibles and accents
// POST /age-gate {confirm:true}            → {ageGate}
// POST /age-gate/revoke                    → {ageGate:null}; every world drops to SFW Heat, Angst at most, SFW images
//                                             and videos, and (#2570) lets go of the kinks a bible not written yet was waiting for
// POST /runs {setup}                      → {run, view: RunView}; #2570: the protagonist comes from an Engine persona
//                                             or is made new with the quiz and the sheet (no persona; an uploaded
//                                             picture becomes their look), and the forge writes their bible first;
//                                             their kinks are kept only under NSFW Heat;
//                                             writes the run's documents and starts the forge (with
//                                             an image connection, the cast's looks paint by themselves unless Ask
//                                             before painting or prompt review holds them); #2424: `setup` may set
//                                             Settings → Connections' dailyMessages, groupSquabbles and dateInvites,
//                                             and #2448 Settings → Audio's voices and music (`audio`); the
//                                             state is written `gated`, so the view's `locked` keeps Wish and Games
//                                             locked in the menu until they open (S/schemas/state.ts runLocks);
//                                             #2637: `setup.lorebookIds` are the Engine lorebooks the story uses;
//                                             #2925: love interests and a protagonist with `source: "bible"` come from
//                                             `setup.bibles`, a Bibles file read again whole (S/setup/bible-file.ts):
//                                             their bibles are written already (no call) and their portraits are
//                                             their looks (no paint)
// GET  /runs/:run                          → {view: RunView}; with the stickers the player has (#2044), whose owed
//                                             sets and paints it queues in the background, as it queues the love
//                                             interests' missing personality quiz answers (#2174), long-term recall's
//                                             indexing of chapter summaries not indexed yet, records the side
//                                             characters of scenes read before 0.20.0 (once) and, with Side
//                                             character sprites on, tends their looks and sprites (S/story/side-cast.ts);
//                                             someone new mid-story gets his forge steps (setup/forge.ts forgeCast);
//                                             the love interests', her friends' and the protagonist's looks and faces
//                                             are cut out of their backdrops in the background (S/art/cutout.ts);
//                                             #2583: it gives the Underwear that is owed (S/items/costume.ts
//                                             ensureUnderwear: the protagonist's at once, a love interest's at
//                                             affection level 5), which the next read's view counts as new
// POST /runs/:run/activate                 → {index}
// POST /runs/:run/delete {confirmTitle}    → {index}; removes every `${R}:*` document, the run's gallery images and its
//                                             animated scenes' films (S/art/film.ts)
// POST /runs/:run/settings {content?, images?, videos?, connections?, language?, lorebookIds?, dailyMessages?,
//      groupSquabbles?, dateInvites?, memoryTokens?, sexScenes?}
//      → {world: WorldView}; with an image connection, each paint step the world lacks is added, waiting for the tap.
//      #2637: lorebookIds replaces the Engine lorebooks the story uses ([] for none; past 100, the first 100), from the
//      next prompt on.
//      dailyMessages and groupSquabbles are 0–24 and dateInvites 0–7 (Settings → Connections, S/phone/daily.ts,
//      S/phone/group.ts, S/phone/invite.ts). #2571: memoryTokens is the memory size, one of 10000, 15000, 20000, 25000
//      and 30000 (SH/memory.ts; anything else is a 400); another one than the story had queues the memory upkeep, so
//      a timeline past a smaller size is condensed now (S/memory/memory.ts condenseSaved), and one that failed to be
//      is no longer owed once the size is raised back. A new
//      `connections.embeddings` (Memory recall embeddings) must name a connection with an embedding model (400
//      `no-embeddings`), and rebuilds long-term recall's index with it (S/memory/recall-index.ts). Turning
//      images.sideSprites on starts the qualifying side characters' looks and sprites in the background. #2570: a save
//      that leaves Heat SFW lets go of the kinks a bible not written yet was waiting for. #2728: sexScenes hands the
//      scenes that reach sex to `connections.sex`, under NSFW Heat only (SH/content.ts sexHandoff). #3169: `videos` are
//      the animated scenes' settings, each field on its own; `explicitConnectionId` "" goes back to `connectionId`.
// GET  /runs/:run/lis/:li/bible?spoilers=1 → {bible}
// POST /runs/:run/lis/:li/bible {bible}    → {bible}
// POST /runs/:run/lis/:li/intimacy          → {intimacy: true}; writes his missing intimacy block only (1 call;
//                                             adult NSFW stories, #1936), keeping the rest of the bible
// POST /runs/:run/lis/:li/appearance {identityLine} → {identityLine}; image-only, never paints
// POST /runs/:run/lis/:li/accent {accent}  → {accent}
// POST /runs/:run/lis/:li/card {cardId}    → {cardId}; null unlinks, keeping the same love interest. 409 `conflict` for
//                                             a card another love interest or friend has
// #2475: appearance, accent and card take her friends (`state.friends`) as they take the love interests; a friend's
// bible has its own routes (S/routes/friends.ts).
//
// The server never trusts the client with content. The gate is read from the index on each write: raising Heat or the
// image rating, or picking Dark romance, needs it (403 `age-gate`), lowering never does, and every stored content goes
// through enforceContent, so a limit that cannot apply is always a Line.
import { z } from "zod";
import type {
  PlayerCreation,
  Presentation,
  RunView,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { bibleFileKey } from "../../../../../client/src/features/otome-forge/shared/bible-file.js";
import { LIS_MAX, LIS_MIN } from "../../../../../client/src/features/otome-forge/shared/cast.js";
import {
  MC_NAME_MAX,
  normalizeMcQuiz,
  normalizeMcSheet,
} from "../../../../../client/src/features/otome-forge/shared/mc-quiz.js";
import { ARCHETYPE_IDS } from "../../../../../client/src/features/otome-forge/shared/archetypes.js";
import { OWN_BANNED_PHRASES_MAX } from "../../../../../client/src/features/otome-forge/shared/banned-phrases.js";
import { DAILY_MESSAGES_MAX, DATE_INVITES_MAX } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { MEMORY_TOKENS_DEFAULT, isMemoryTokens } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { normalizeOtomeAudio } from "../../../../../client/src/features/otome-forge/shared/audio.js";
import { isEngineArt } from "../../../../../client/src/features/otome-forge/shared/engine-art.js";
import {
  DEFAULT_IMAGE_RATING,
  IMAGE_RATINGS,
  IMAGE_STYLE_MAX,
  contentNeedsAgeGate,
  enforceContent,
  imageRatingNeedsAgeGate,
  intimacyOpen,
  raisesGatedSetting,
  defaultVideos,
  FILM_SECONDS_MAX,
  FILM_SECONDS_MIN,
} from "../../../../../client/src/features/otome-forge/shared/content.js";
import { removeRunFilms, stopFilms } from "../art/film.js";
import { galleryRefIds } from "../art/image-client.js";
import { facesView } from "../art/expressions.js";
import { imagesOf, livePaints, paintView, updateIfChanged } from "../art/paint.js";
import { withPlaceViews } from "../art/places.js";
import { runContentWrite, runForeground, sideStoryLane } from "../generation.js";
import { datePlanLane } from "../minigames/date-night.js";
import { hangoutPlanLane } from "../story/friend-stories.js";
import { ensureQuizScores } from "../minigames/quiz.js";
import { ensureClearAirScenes } from "../phone/upset.js";
import { embeddingHost } from "../memory/recall-index.js";
import {
  OtomeForgeError,
  debugModeOf,
  liParam,
  parseBody,
  reviewModeOf,
  runParam,
  type RegisterRoutes,
  runNotFound,
  liNotFound,
  badRequest,
  conflict,
} from "../http.js";
import {
  PROLOGUE_KEY,
  INDEX_ID,
  INDEX_TARGET,
  RUN_DOC_KINDS,
  newLiId,
  newRunKey,
  playerId,
  runDocTarget,
  runIdOf,
  stateId,
  unitId,
  worldId,
} from "../ids.js";
import { PronounsSchema, field } from "../schemas/common.js";
import { normalizeIndex } from "../schemas/index.js";
import {
  KinksSchema,
  McQuizSchema,
  McSheetSchema,
  PLAYER_GOAL_MAX,
  PLAYER_TRAITS_MAX,
  PlayerAgeSchema,
  normalizePlayer,
} from "../schemas/player.js";
import {
  defaultLiState,
  normalizeState,
  readCastUnits,
  readRun,
  runLocks,
  toRunView,
  type RunDocuments,
  stageArtUrls,
} from "../schemas/state.js";
import { ACCENT_PATTERN, BibleSchema, LI_NOTES_MAX, intimacyAfter, normalizeUnit } from "../schemas/unit.js";
import { ensureFinaleRewards } from "../story/friend-rewards.js";
import {
  ConnectionsSchema,
  ContentSchema,
  DEFAULT_LANGUAGE,
  LANGUAGE_MAX,
  LorebookIdsSchema,
  normalizeConnections,
  normalizeWorld,
  toWorldView,
} from "../schemas/world.js";
import { checkBible, saveBible } from "../setup/bible.js";
import { filePortrait, readBibleFile, saveLiPortrait } from "../setup/bible-file.js";
import {
  VOICE_GENDER,
  forgeCast,
  initialForge,
  settleForge,
  startForge,
  withEngineSteps,
  withPaintSteps,
} from "../setup/forge.js";
import { checkPlayerBible } from "../setup/player-bible.js";
import { personaStoryAbout, readCard, readPersona, withPersonaStoryAbout } from "../setup/cast.js";
import type { OtomeStore } from "../store.js";
import { cutoutsPending, queueCutouts } from "../art/cutout.js";
import { ensureEngineLooks, forgetEngineLook } from "../art/engine-art.js";
import { PLAYER_AVATAR_URL_MAX, readPlayerAvatar, savePlayerAvatar } from "../art/player-avatar.js";
import { PLAYER_STICKER_OWNER } from "../../../../../client/src/features/otome-forge/shared/stickers.js";
import { ensureStickerSets, stickerArtUrls, stickerBook, stickersComing } from "../art/stickers.js";
import { fillIntimacy } from "../intimacy.js";
import { ensureAlternateForms, queueAlternateFormArt, syncAlternateFormItem } from "../items/alternate-form.js";
import { ensureUnderwear } from "../items/costume.js";
import { cancellable } from "../story/beats.js";
import { backfillSideCast, tendSideCast } from "../story/side-cast.js";
import { runEnded } from "./ended.js";

const NoFields = z.object({});
const ID_MAX = 200;
const SetupLiSchema = z.union([
  z.object({ source: z.literal("card"), cardId: z.string().min(1).max(ID_MAX), pronouns: PronounsSchema }),
  z.object({
    source: z.literal("archetype"),
    archetype: z.enum(ARCHETYPE_IDS),
    name: z.string().min(1).max(80),
    pronouns: PronounsSchema,
    notes: z.string().max(LI_NOTES_MAX).optional(),
  }),
  // #2925: the love interest at `index` of `setup.bibles`.
  z.object({
    source: z.literal("bible"),
    index: z
      .number()
      .int()
      .min(0)
      .max(LIS_MAX - 1),
    pronouns: PronounsSchema,
  }),
]);
const ImageStyleSchema = z
  .string()
  .max(IMAGE_STYLE_MAX)
  .transform((style) => style.trim());
const ProtagonistFields = {
  pronouns: PronounsSchema,
  traits: z.array(z.string().max(80)).max(PLAYER_TRAITS_MAX),
  goal: z.string().max(PLAYER_GOAL_MAX),
  // #2570: "Kinks and turn-ons", for either kind of protagonist; kept only under NSFW Heat.
  kinks: KinksSchema.optional(),
};
/** #2570: from an Engine persona (an absent `source`, as an older client sends it), or made new with the quiz. */
const SetupProtagonistSchema = z.union([
  z.object({
    source: z.literal("persona").optional(),
    personaId: z.string().min(1).max(ID_MAX),
    ...ProtagonistFields,
  }),
  z.object({
    source: z.literal("quiz"),
    name: z.string().max(MC_NAME_MAX),
    age: PlayerAgeSchema.optional(),
    quiz: McQuizSchema,
    sheet: McSheetSchema,
    avatar: z.string().max(PLAYER_AVATAR_URL_MAX).optional(),
    ...ProtagonistFields,
  }),
  // #2925: the protagonist of `setup.bibles`, their bible written already.
  z.object({ source: z.literal("bible"), ...ProtagonistFields }),
]);
const SetupBody = z.object({
  setup: z.object({
    title: z.string().max(200).optional(),
    premise: z.string().max(2000),
    centralMystery: z.boolean().optional(),
    language: z.string().min(1).max(LANGUAGE_MAX),
    // The player wrote it: no cap.
    writingStyle: z.string().optional(),
    bannedPhrases: z.string().max(OWN_BANNED_PHRASES_MAX).optional(),
    lorebookIds: LorebookIdsSchema.optional(),
    protagonist: SetupProtagonistSchema,
    lis: z.array(SetupLiSchema).min(LIS_MIN).max(LIS_MAX),
    content: ContentSchema,
    images: z.object({
      connectionId: z.string().min(1).max(ID_MAX).nullable(),
      rating: z.enum(IMAGE_RATINGS),
      ask: z.boolean(),
      expressions: z.boolean(),
      styleProfileId: z.string().max(200).optional(),
      style: ImageStyleSchema.optional(),
    }),
    connections: ConnectionsSchema,
    // #2424: Settings → Connections' numbers, asked at setup.
    dailyMessages: z.number().int().min(0).max(DAILY_MESSAGES_MAX).optional(),
    groupSquabbles: z.number().int().min(0).max(DAILY_MESSAGES_MAX).optional(),
    dateInvites: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
    // #2448: Settings → Audio's voices and music; the kit bounds and defaults each field, as POST /runs/:run/audio/settings.
    audio: z.record(z.string(), z.unknown()).optional(),
    // #2925: a Bibles file, read whole by readBibleFile.
    bibles: z.unknown().optional(),
  }),
});
const AgeGateBody = z.object({ confirm: z.literal(true) });
const DeleteBody = z.object({ confirmTitle: z.string().max(400) });
const SettingsBody = z.object({
  content: ContentSchema.optional(),
  images: z
    .object({
      connectionId: z.string().min(1).max(200).nullable().optional(),
      // The backgrounds' and scene art's own connections; "" goes back to the image connection. #2923: explicit
      // pictures' own; "" goes back to scene art's.
      backgroundConnectionId: z.string().max(200).optional(),
      sceneConnectionId: z.string().max(200).optional(),
      explicitConnectionId: z.string().max(200).optional(),
      rating: z.enum(IMAGE_RATINGS).optional(),
      ask: z.boolean().optional(),
      expressions: z.boolean().optional(),
      styleProfileId: z.string().max(200).optional(),
      style: ImageStyleSchema.optional(),
      sideSprites: z.boolean().optional(),
      nameKnownCharacters: z.boolean().optional(),
      library: z.boolean().optional(),
    })
    .optional(),
  videos: z
    .object({
      enabled: z.boolean().optional(),
      connectionId: z.string().min(1).max(200).nullable().optional(),
      explicitConnectionId: z.string().max(200).optional(),
      rating: z.enum(IMAGE_RATINGS).optional(),
      maxSeconds: z.number().int().min(FILM_SECONDS_MIN).max(FILM_SECONDS_MAX).optional(),
      style: ImageStyleSchema.optional(),
      endPicture: z.boolean().optional(),
    })
    .optional(),
  connections: ConnectionsSchema.optional(),
  language: z.string().min(1).max(LANGUAGE_MAX).optional(),
  writingStyle: z.string().optional(),
  bannedPhrases: z.string().max(OWN_BANNED_PHRASES_MAX).optional(),
  lorebookIds: LorebookIdsSchema.optional(),
  dailyMessages: z.number().int().min(0).max(DAILY_MESSAGES_MAX).optional(),
  groupSquabbles: z.number().int().min(0).max(DAILY_MESSAGES_MAX).optional(),
  dateInvites: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
  friendMessages: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
  friendInvites: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
  // #2571: the memory size, one of SH/memory.ts's five.
  memoryTokens: z.number().refine(isMemoryTokens, "must be 10000, 15000, 20000, 25000 or 30000").optional(),
  sexScenes: z.boolean().optional(),
});
const BibleBody = z.object({ bible: BibleSchema });
const AppearanceBody = z.object({ identityLine: z.string() });
const AccentBody = z.object({
  accent: z.string().regex(ACCENT_PATTERN),
  /** Which picker chose it (client lib/accent.ts ACCENT_SAMPLER_VERSION), so a newer one picks again. */
  sampler: z.number().int().min(0).optional(),
});
const CardLinkBody = z.object({ cardId: z.string().trim().min(1).max(ID_MAX).nullable() });

/** A love interest or (#2475) one of her friends: who Your cast's card link and appearance take. */
const castMember = (run: RunDocuments, id: string) =>
  [...run.units, ...(run.friends ?? [])].find((unit) => unit.id === id);
const ageGateNeeded = () => new OtomeForgeError(403, "Confirm the 18+ gate before raising this setting.", "age-gate");

const readIndex = async (store: Pick<OtomeStore, "readDoc">) =>
  (await store.readDoc(INDEX_ID, normalizeIndex)) ?? normalizeIndex(undefined);

/**
 * Each love interest's and friend's Repaint expressions as facesView says it now, for `run`'s faces; `before`
 * holds the paints that were live when they began to be read (livePaints).
 */
const castFaces = (
  runId: string,
  { units, friends = [] }: Pick<RunDocuments, "units" | "friends">,
  before: ReadonlySet<string> = new Set(),
) => new Map([...units, ...friends].map((unit) => [unit.id, facesView(runId, unit, before.has(`faces:${unit.id}`))]));

/**
 * The run as the client sees it: a look's or a place's paint left pending by a restart reads as `stopped`. Each
 * love interest and friend whose Repaint expressions paints, stopped or failed says so (`facesPaint`, facesView), as
 * `faces` says it at the read the run's faces came from. `locks` is what the menu keeps locked (runLocks).
 */
function runView(
  runKey: string,
  runId: string,
  run: RunDocuments,
  locks: RunView["locked"],
  faces = castFaces(runId, run),
) {
  const { world, player, units, state, friends = [] } = run;
  const shown = player.art ? { ...player, art: paintView(runId, "player", player.art) } : player;
  const viewed = (unit: Unit) => (unit.art ? { ...unit, art: paintView(runId, `li:${unit.id}`, unit.art) } : unit);
  const view = toRunView(runKey, withPlaceViews(runId, world), shown, units.map(viewed), state, friends.map(viewed));
  const withFaces = <T extends { id: string }>(member: T): T => {
    const facesPaint = faces.get(member.id);
    return facesPaint ? { ...member, facesPaint } : member;
  };
  return {
    ...view,
    lis: view.lis.map(withFaces),
    ...(view.friends ? { friends: view.friends.map(withFaces) } : {}),
    ...(locks ? { locked: locks } : {}),
  };
}

export const registerRunRoutes: RegisterRoutes = (router, deps) => {
  const { runtime, store, handle } = deps;

  /**
   * Keep the selected persona's four authored story fields current, including saves which only kept Description.
   * A missing persona retains this protagonist's last saved copy; no other persona is substituted.
   */
  const withPersonaAbout = async (run: RunDocuments, runId: string): Promise<RunDocuments> => {
    // #2570: their own bible replaced the persona's text, so none is read or kept current.
    if (run.player.bible) return run;
    const about = (await withPersonaStoryAbout(runtime, run.player)).about ?? "";
    if (run.player.about === about) return run;
    const player = await store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) =>
      current.personaId === run.player.personaId ? { ...current, about } : current,
    );
    return player ? { ...run, player } : run;
  };

  /**
   * #2570: the kinks typed for a bible the forge has not written yet (its `player-bible` step failed and waits for
   * Retry) are let go once the story's Heat is SFW, as POST /runs never keeps them under SFW Heat. The player document
   * is written only when it held some.
   */
  const dropKinks = (runId: string) =>
    updateIfChanged(store, runDocTarget("player", playerId(runId)), normalizePlayer, (player) => {
      if (!player.creation?.kinks) return undefined;
      const { kinks: _kinks, ...creation } = player.creation;
      const { creation: _creation, ...rest } = player;
      return Object.keys(creation).length ? { ...rest, creation } : rest;
    });

  /**
   * #2147: in a story with no image connection, owners with no look yet take their Engine art; someone new mid-story gets
   * his forge steps (forgeCast); and each paint step of an owner in Engine art is done (a connection added in Settings
   * since, too). The forge is saved only when a step changed.
   */
  const withEngineLooks = async (
    read: RunDocuments,
    runId: string,
    mode: { debugMode: boolean; review: boolean },
  ): Promise<RunDocuments> => {
    // #2458: her friends are painted, or wear their Engine art, as the love interests are; they stay in `friends`.
    const castCount = read.units.length;
    const everyone = await ensureEngineLooks(
      deps,
      runId,
      { ...read, units: [...read.units, ...(read.friends ?? [])] },
      read.world.images.ask,
      !!read.world.images.connectionId,
    );
    const world = await forgeCast(deps, runId, everyone, mode);
    const looks = {
      ...everyone,
      units: everyone.units.slice(0, castCount),
      friends: everyone.units.slice(castCount),
    };
    const run = world === looks.world ? looks : { ...looks, world };
    // #2680: a love interest who took his card's sprites after a failed paint gets his alternate form (#2646) painted, as
    // a painted look does (setup/forge.ts paintWithStep); his art is no longer failed on the next read. #2459: not in an
    // ended story.
    if (!read.state.ended) {
      for (const [index, unit] of looks.units.entries()) {
        if (read.units[index]!.art?.state !== "failed" || !isEngineArt(unit.art?.url)) continue;
        void queueAlternateFormArt(deps, runId, unit.id, mode).catch((error: unknown) =>
          runtime.logger.warn(
            "[otome-forge] alternate form paint for %s stopped: %s",
            unit.id,
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
    }
    if (withEngineSteps(run.world.forge, everyone) === run.world.forge) return run;
    const saved = await updateIfChanged(store, runDocTarget("world", worldId(runId)), normalizeWorld, (current) => {
      const forge = withEngineSteps(current.forge, everyone);
      return forge === current.forge ? undefined : { ...current, forge };
    });
    return saved ? { ...run, world: saved.value } : run;
  };

  router.post(
    "/runs",
    handle(async (request) => {
      const { setup } = parseBody(SetupBody, request.body);
      const premise = setup.premise.trim();
      if (!premise) throw badRequest("A story needs a premise.");
      const cardIds = setup.lis.flatMap((li) => (li.source === "card" ? [li.cardId] : []));
      if (new Set(cardIds).size !== cardIds.length)
        throw badRequest("Each character card is one love interest at most.");
      const ageGate = (await readIndex(store)).ageGate !== null;
      if (!ageGate && (contentNeedsAgeGate(setup.content) || imageRatingNeedsAgeGate(setup.images.rating))) {
        throw ageGateNeeded();
      }
      const content = enforceContent(setup.content, ageGate);
      // #2925: the Bibles file the `bible` picks come from, checked whole again; each of its love interests is one
      // love interest at most.
      const { protagonist } = setup;
      const bibles = setup.bibles === undefined ? null : readBibleFile(setup.bibles);
      const filed = setup.lis.flatMap((li) => (li.source === "bible" ? [li.index] : []));
      if ((filed.length || protagonist.source === "bible") && !bibles) throw badRequest("No bibles file was sent.");
      if (new Set(filed).size !== filed.length) throw badRequest("Each bibles file love interest is one at most.");
      if (bibles && filed.some((index) => !bibles.lis[index])) throw badRequest("No such bibles file love interest.");
      if (protagonist.source === "bible" && !bibles?.player) throw badRequest("The bibles file has no protagonist.");
      const fromFile = protagonist.source === "bible" ? bibles!.player! : null;
      // #2570: a protagonist made new has no persona: their name is the player's, and their picture may be uploaded.
      const made = protagonist.source === "quiz" ? protagonist : null;
      const personaId = protagonist.source === "quiz" || protagonist.source === "bible" ? "" : protagonist.personaId;
      const persona = personaId ? await readPersona(runtime, personaId) : null;
      if (!made && !fromFile && !persona?.name) throw badRequest("That persona is not available.");
      const playerName = fromFile ? fromFile.name : made ? made.name.trim() : (persona?.name ?? "");
      if (!playerName) throw badRequest("The protagonist needs a name.");
      const picture = made?.avatar ? readPlayerAvatar(made.avatar) : fromFile ? filePortrait(fromFile) : null;
      const names = await Promise.all(
        setup.lis.map(async (li) =>
          li.source === "card"
            ? ((await readCard(runtime, li.cardId))?.name ?? "")
            : li.source === "bible"
              ? bibles!.lis[li.index]!.name
              : li.name.trim(),
        ),
      );
      if (names.some((name) => !name)) throw badRequest("A love interest's card is not available or has no name.");

      const runKey = newRunKey();
      const runId = runIdOf(runKey);
      const at = new Date().toISOString();
      const liIds: string[] = [];
      for (const name of names) liIds.push(newLiId(name, liIds));
      // #2925: each filed love interest's bible as this story keeps it, with the pronouns picked for him, his ties to
      // the others moved to their ids (by their place in the file, or by name), and his intimacy block only under NSFW
      // Heat; and the picture he brings. All read before anything is written.
      const filedBibles = setup.lis.map((li, index) => {
        if (li.source !== "bible") return null;
        const others = liIds.flatMap((id, other) => {
          if (other === index) return [];
          const pick = setup.lis[other]!;
          return [{ id, name: names[other]!, ...(pick.source === "bible" ? { key: bibleFileKey(pick.index) } : {}) }];
        });
        const bible = checkBible(bibles!.lis[li.index]!.bible, {
          pronouns: li.pronouns,
          others,
          intimacy: intimacyOpen(content),
        });
        if (typeof bible === "string") throw badRequest(`${names[index]}'s bible: ${bible}`);
        return { bible, picture: filePortrait(bibles!.lis[li.index]!) };
      });
      const playerBible = fromFile ? checkPlayerBible(fromFile.bible, { intimacy: intimacyOpen(content) }) : null;
      if (typeof playerBible === "string") throw badRequest(`${playerName}'s bible: ${playerBible}`);
      // The world goes last: GET /runs/:run finds the run only once every other document exists.
      const units: Unit[] = [];
      for (const [index, li] of setup.lis.entries()) {
        const id = liIds[index]!;
        const bible = filedBibles[index]?.bible;
        const created = await store.mutateDoc(runDocTarget("unit", unitId(runId, id)), normalizeUnit, (unit) => ({
          ...unit,
          id,
          name: names[index]!,
          pronouns: li.pronouns,
          // #2925: a filed love interest has no card here, so he reads as an original one with no archetype.
          source: li.source === "card" ? ("card" as const) : ("archetype" as const),
          ...(li.source === "card"
            ? { cardId: li.cardId }
            : li.source === "archetype"
              ? { archetype: li.archetype, ...(li.notes?.trim() ? { notes: li.notes.trim() } : {}) }
              : {}),
          ...(bible
            ? {
                bible,
                bibleEdited: false,
                identityLine: bible.look.identityLine,
                outfitLine: bible.look.outfitLine,
                voiceGender: VOICE_GENDER[bible.look.presentation],
              }
            : {}),
          createdAt: at,
        }));
        units.push(created);
      }
      // #2925: a filed portrait is his look, as an uploaded picture is the protagonist's; one the gallery would not keep
      // never stops the story from being made (his look is then painted, or waits for the tap, as anyone's).
      const picturedLis: string[] = [];
      for (const [index, filed] of filedBibles.entries()) {
        if (!filed?.picture) continue;
        try {
          units[index] = await saveLiPortrait(deps, runId, liIds[index]!, filed.picture);
          picturedLis.push(liIds[index]!);
        } catch (error) {
          runtime.logger.warn(
            "[otome-forge] %s's portrait from the bibles file was not kept: %s",
            liIds[index],
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      const presentation: Presentation =
        protagonist.pronouns.subject === "he" ? "man" : protagonist.pronouns.subject === "she" ? "woman" : "person";
      // #2570: what the forge's `player-bible` step writes the bible from. The kinks field is NSFW Heat's alone, and a
      // protagonist from a Bibles file has their bible already.
      const kinks = intimacyOpen(content) && !playerBible ? (protagonist.kinks?.trim() ?? "") : "";
      const creation: PlayerCreation = {
        ...(made
          ? {
              ...(made.age ? { age: made.age } : {}),
              quiz: normalizeMcQuiz(made.quiz),
              sheet: normalizeMcSheet(made.sheet),
            }
          : {}),
        ...(kinks ? { kinks } : {}),
      };
      let player = await store.mutateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (player) => ({
        ...player,
        personaId,
        name: playerName,
        ...(persona ? { about: personaStoryAbout(persona) } : {}),
        pronouns: protagonist.pronouns,
        traits: protagonist.traits.map((trait) => trait.trim()).filter(Boolean),
        goal: protagonist.goal.trim(),
        // #2925: a protagonist from a Bibles file has no persona, as one made new has none, and their bible's look.
        look: playerBible ? { ...playerBible.look } : { ...player.look, presentation },
        ...(made || playerBible ? { origin: "quiz" as const } : {}),
        ...(playerBible ? { bible: playerBible, bibleEdited: false } : {}),
        ...(Object.keys(creation).length ? { creation } : {}),
      }));
      // An uploaded picture is their look. One the gallery would not keep never stops the story from being made: it
      // can be uploaded again from Your cast.
      // ponytail: the client learns of a picture that was not kept only from the view's missing portrait; the upgrade
      // path is a `warnings` list beside `view`.
      let pictured = false;
      if (picture) {
        try {
          player = await savePlayerAvatar(deps, runId, picture);
          pictured = true;
        } catch (error) {
          runtime.logger.warn(
            "[otome-forge] The protagonist's picture was not kept: %s",
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      // #2147: a story with no image connection shows the Engine's art; with one, everyone is painted.
      const paints = setup.images.connectionId !== null;
      await ensureEngineLooks(deps, runId, { player, units }, setup.images.ask, paints);
      await store.mutateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => ({
        ...state,
        lis: Object.fromEntries(liIds.map((id) => [id, defaultLiState()])),
        // A story begun from here on opens with Wish and Games locked in the menu (runLocks).
        gated: true as const,
        // #3227: every chapter's summary records a wedding or a child, so there is nothing earlier to look for.
        familyRead: true as const,
      }));
      const world = await store.mutateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (current) => ({
        ...current,
        title: setup.title?.trim() ?? "",
        premise,
        ...(setup.centralMystery === false ? { centralMystery: false } : {}),
        language: setup.language.trim() || DEFAULT_LANGUAGE,
        ...(setup.writingStyle?.trim() ? { writingStyle: setup.writingStyle.trim() } : {}),
        ...(setup.bannedPhrases?.trim() ? { bannedPhrases: setup.bannedPhrases.trim() } : {}),
        ...(setup.lorebookIds?.length ? { lorebookIds: setup.lorebookIds } : {}),
        createdAt: at,
        content,
        images: { ...current.images, ...setup.images },
        connections: normalizeConnections(setup.connections),
        forge: initialForge(liIds, paints, paints && !setup.images.ask && !reviewModeOf(request), {
          playerBible: true,
          playerPictured: pictured,
          written: liIds.filter((_, index) => !!filedBibles[index]),
          pictured: picturedLis,
        }),
        // Absent or 0 stays off, as a story set up before #2424 has them.
        ...(setup.dailyMessages ? { dailyMessages: setup.dailyMessages } : {}),
        ...(setup.groupSquabbles ? { groupSquabbles: setup.groupSquabbles } : {}),
        ...(setup.dateInvites ? { dateInvites: setup.dateInvites } : {}),
        // The prologue is written with the voices and cues chosen here.
        ...(setup.audio ? { audio: { ...current.audio, ...normalizeOtomeAudio(setup.audio) } } : {}),
      }));
      await store.mutateDoc(INDEX_TARGET, normalizeIndex, (index) => ({
        ...index,
        runs: [...index.runs, { runKey, title: world.title, createdAt: at, lastPlayedAt: at }],
        activeRun: runKey,
      }));
      // #2925: a filed bible's alternate form joins the Wardrobe hidden, as a forged one does, and paints at once when
      // his portrait came with him. It exists before the forge starts, so a portrait painted there finds it and queues
      // its paint once ready (S/setup/forge.ts).
      for (const [index, filed] of filedBibles.entries()) {
        const form = filed?.bible.alternateForm;
        if (!form) continue;
        await syncAlternateFormItem(deps, runId, liIds[index]!, form, {
          revealed: false,
          paint: paints && picturedLis.includes(liIds[index]!),
          debugMode: debugModeOf(request),
          review: reviewModeOf(request),
        }).catch((error: unknown) =>
          runtime.logger.warn(
            "[otome-forge] %s's alternate form was not kept: %s",
            liIds[index],
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
      startForge(deps, runId, { debugMode: debugModeOf(request) });
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      return { run: runKey, view: runView(runKey, runId, run, await runLocks(store, runId, run.state)) };
    }),
  );

  router.post(
    "/age-gate",
    handle(async (request) => {
      parseBody(AgeGateBody, request.body);
      const at = new Date().toISOString();
      const index = await store.mutateDoc(INDEX_TARGET, normalizeIndex, (current) => ({
        ...current,
        ageGate: current.ageGate ?? { confirmedAt: at },
      }));
      return { ageGate: index.ageGate };
    }),
  );

  router.post(
    "/age-gate/revoke",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const index = await store.mutateDoc(INDEX_TARGET, normalizeIndex, (current) => ({ ...current, ageGate: null }));
      // A world that cannot be written never keeps the ones after it at the gated level; the request still fails, so
      // the player sees it and can revoke again (which lowers every world again).
      const failed: string[] = [];
      for (const run of index.runs) {
        try {
          const runId = runIdOf(run.runKey);
          await runContentWrite(runId, () =>
            store.updateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (world) => ({
              ...world,
              content: enforceContent(world.content, false),
              images: { ...world.images, rating: DEFAULT_IMAGE_RATING },
              ...(world.videos ? { videos: { ...world.videos, rating: DEFAULT_IMAGE_RATING } } : {}),
            })),
          );
          await dropKinks(runId);
        } catch (error) {
          runtime.logger.error(error, "Otome Hearth could not lower %s after the 18+ gate was revoked", run.runKey);
          failed.push(run.runKey);
        }
      }
      if (failed.length) {
        throw new OtomeForgeError(500, `The 18+ gate was revoked, but ${failed.length} world(s) were not lowered.`);
      }
      return { ageGate: null };
    }),
  );

  router.get(
    "/runs/:run",
    handle(async (request) => {
      const { runKey, runId } = runParam(request);
      // A forge step left running or pending by a restart reads as failed, with Retry.
      await settleForge(deps, runId);
      // Repaint expressions as it stood while these faces were read: one that lands during the read or the awaits
      // below is not `stopped` beside the faces from before it.
      const liveBefore = livePaints(runId);
      // Capture before the read so a plan completing during this request still refreshes the player's look and gifts.
      const datePlanning = deps.datePlans?.get(runId)?.state === "planning";
      const hangoutPlanning = deps.hangoutPlans?.get(runId)?.state === "planning";
      const read = await readRun(store, runId);
      if (!read) throw runNotFound();
      const faces = castFaces(runId, read, liveBefore);
      // #2303: an invitation to clear the air accepted before its scene existed gets that scene, once (no model call).
      await ensureClearAirScenes(store, runId, read.state);
      // #2459: an ended story starts no background work.
      const ended = !!read.state.ended;
      // #2174: the love interests' personality quiz answers, once, in the background (a story from before the quiz
      // gets them here, by its first chapter-planning wait); nothing here waits for them.
      if (!ended)
        void ensureQuizScores(deps, runId, read, { debugMode: debugModeOf(request) }).catch((error: unknown) =>
          deps.runtime.logger.warn(
            "[otome-forge] The quiz's answers were not queued: %s",
            error instanceof Error ? error.message : String(error),
          ),
        );
      // Long-term recall: chapter summaries not indexed yet (a story from before it, too), in the background.
      if (!ended)
        void deps.recall
          ?.ensure(runId, { open: true })
          .catch((error: unknown) =>
            deps.runtime.logger.warn(
              "[otome-forge] The recall index was not queued: %s",
              error instanceof Error ? error.message : String(error),
            ),
          );
      // The side characters of scenes read before they were recorded, once; then, with Side character
      // sprites on, what the recurring ones are owed. Neither is waited for.
      const sideMode = { debugMode: debugModeOf(request), review: reviewModeOf(request) };
      if (!ended) void backfillSideCast(deps, runId).then(() => tendSideCast(deps, runId, sideMode));
      // #2458: a friend's rank-5 finale gives her their look and their card, once (no model call; the card paints).
      if (!ended) await ensureFinaleRewards(deps, runId, read, sideMode);
      // #2583: Underwear is given, once each: the protagonist's at once, a love interest's at affection level 5 (no
      // model call and no paint; the next read's dot shows it). #2646: alternate forms from bibles likewise.
      if (!ended) await ensureUnderwear(deps, runId, read);
      if (!ended) await ensureAlternateForms(deps, runId, read);
      const run = await withPersonaAbout(await withEngineLooks(read, runId, sideMode), runId);
      // Each image he stands on stage in, and each painted sticker (#2044), is cut out of its backdrop in the
      // background, once (free: the Engine's sprite cleanup); the view shows the cut-out from the read after it is ready.
      const units = await Promise.all(
        run.units.map((unit) =>
          queueCutouts(deps, runId, unit, [...stageArtUrls(run.world, unit), ...stickerArtUrls(run, unit.id)]),
        ),
      );
      // #2475: her friends' looks and faces too, so no view shows a friend on the painted matte; #2477: and stickers.
      const friends = await Promise.all(
        (run.friends ?? []).map((unit) =>
          queueCutouts(deps, runId, unit, [...stageArtUrls(run.world, unit), ...stickerArtUrls(run, unit.id)]),
        ),
      );
      const queuedPlayer = await queueCutouts(deps, runId, { id: "player", cutouts: run.player.cutouts ?? {} }, [
        ...[run.player.portrait, run.player.outfits.find((outfit) => outfit.id === run.player.wornOutfit)?.url].filter(
          (url): url is string => !!url,
        ),
        ...stickerArtUrls(run, PLAYER_STICKER_OWNER),
      ]);
      const player = { ...run.player, cutouts: queuedPlayer.cutouts };
      const shown = { ...run, units, player, friends };
      // #2044: every read designs the sets and paints the stickers owed so far (a level reached since, or the levels a
      // story in progress had already reached), in the background; nothing here waits for them.
      const debugMode = debugModeOf(request);
      const designing = !ended && ensureStickerSets(deps, runId, shown, { debugMode });
      const painting = !ended && !!deps.art?.queueStickers;
      if (!ended) void deps.art?.queueStickers?.(runId, { debugMode, review: reviewModeOf(request) });
      return {
        view: {
          ...runView(runKey, runId, shown, await runLocks(store, runId, shown.state), faces),
          ...(datePlanning ? { datePlanning: true as const } : {}),
          ...(hangoutPlanning ? { hangoutPlanning: true as const } : {}),
          ...(cutoutsPending(runId, [...units, ...friends, queuedPlayer]) ? { cutoutsPending: true as const } : {}),
          stickers: stickerBook(runId, shown),
          ...(designing || (painting && stickersComing(runId, shown)) ? { stickersPending: true as const } : {}),
          prologue: !!run.state.chapters[PROLOGUE_KEY]?.completed,
        },
      };
    }),
  );

  router.post(
    "/runs/:run/activate",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const { runKey } = runParam(request);
      const at = new Date().toISOString();
      const index = await store.updateDoc(INDEX_TARGET, normalizeIndex, (current) => {
        if (!current.runs.some((run) => run.runKey === runKey)) throw runNotFound();
        return {
          ...current,
          activeRun: runKey,
          runs: current.runs.map((run) => (run.runKey === runKey ? { ...run, lastPlayedAt: at } : run)),
        };
      });
      if (!index) throw runNotFound();
      return { index };
    }),
  );

  router.post(
    "/runs/:run/delete",
    handle(async (request) => {
      const { confirmTitle } = parseBody(DeleteBody, request.body);
      const { runKey, runId } = runParam(request);
      // At once, even while the forge works: its writes all go through updateDoc, so a step that ends after this
      // finds its document gone and stops instead of bringing the run back.
      const [index, world] = await Promise.all([readIndex(store), store.readDoc(worldId(runId), normalizeWorld)]);
      const entry = index.runs.find((run) => run.runKey === runKey);
      if (!entry && !world) throw runNotFound();
      // The picker lists the index's title, so that is the one the player types.
      if (confirmTitle.trim() !== (entry?.title ?? world?.title ?? "").trim()) {
        throw badRequest("The title typed to confirm the delete does not match.");
      }
      // Its story writes, memory upkeep and films stop; anything they still save is refused or removed with the rest.
      stopFilms(runId);
      deps.cancellation?.cancel(runId);
      deps.cancellation?.cancel(datePlanLane(runId));
      deps.datePlans?.delete(runId);
      deps.cancellation?.cancel(hangoutPlanLane(runId));
      deps.hangoutPlans?.delete(runId);
      deps.cancellation?.cancel(sideStoryLane(runId));
      deps.sideStories?.delete(runId);
      deps.memory?.invalidate(runId);
      deps.recall?.invalidate(runId);
      // A document's images go as soon as it does (taken from the revision that went), so a sweep that stops part-way
      // (a storage error, a conflict, a restart) has already let go of the images of what it removed, and what stays
      // keeps its own for the next delete. The Engine refuses an image a document still refers to, so one shared with
      // a later document is deleted when that one goes.
      // ponytail: a restart between a document's removal and its images' deletion orphans that one document's images;
      // the upgrade path is noting the ids in the index entry before the sweep.
      const kept = new Set<string>();
      for (const kind of RUN_DOC_KINDS) {
        for (const document of await store.listRun(kind, runId)) {
          for (const id of galleryRefIds(await store.takeDoc(document.id, (data) => data))) {
            const deleted = await imagesOf(deps)
              .deleteGalleryImage(id)
              .catch(() => false);
            if (deleted) kept.delete(id);
            else kept.add(id);
          }
        }
      }
      if (kept.size)
        runtime.logger.warn(
          "[otome-forge] Deleted run %s kept %d gallery images it could not delete",
          runKey,
          kept.size,
        );
      // The index lets go of it last, so a delete that stopped part-way (or a restart in the middle, or a film
      // that could not be removed) leaves it listed, and the picker's next delete finishes it.
      await removeRunFilms(deps, runId);
      const next = await store.mutateDoc(INDEX_TARGET, normalizeIndex, (current) => ({
        ...current,
        runs: current.runs.filter((run) => run.runKey !== runKey),
        activeRun: current.activeRun === runKey ? null : current.activeRun,
      }));
      return { index: next };
    }),
  );

  router.post(
    "/runs/:run/settings",
    handle(async (request) => {
      const body = parseBody(SettingsBody, request.body);
      const { runId } = runParam(request);
      // Memory recall embeddings: a connection chosen now must have an embedding model this Engine can use.
      const embeddings = body.connections ? (normalizeConnections(body.connections).embeddings ?? null) : undefined;
      const before = embeddings === undefined ? null : await store.readDoc(worldId(runId), normalizeWorld);
      const newEmbeddings = !!before && embeddings !== (before.connections.embeddings ?? null);
      if (newEmbeddings && embeddings && !(await embeddingHost(runtime, embeddings).catch(() => null))) {
        throw new OtomeForgeError(
          400,
          "That connection has no embedding model Otome can use: choose one with an embedding model, or Built-in.",
          "no-embeddings",
        );
      }
      const at = new Date().toISOString();
      // #2147: whose look is Engine art, so the paint steps a connection adds are done for them (S/setup/forge.ts).
      const cast = {
        player: (await store.readDoc(playerId(runId), normalizePlayer)) ?? {},
        units: await readCastUnits(store, runId),
      };
      let sideSpritesOn = false;
      // The embedding choice this write replaced, read inside the write itself (it may run again on a newer revision),
      // so a concurrent save between the check above and this write still rebuilds the index when it should.
      let replaced: string | null = null;
      // #2571: whether this write changed the memory size, read inside the write as `replaced` is; #2614: lowered it.
      let memoryChanged = false;
      let memoryLowered = false;
      let settledEngineLis: string[] = [];
      const applySettings = (current: World, ageGate: boolean): World => {
        replaced = current.connections.embeddings ?? null;
        memoryChanged =
          body.memoryTokens !== undefined && body.memoryTokens !== (current.memoryTokens ?? MEMORY_TOKENS_DEFAULT);
        memoryLowered =
          body.memoryTokens !== undefined && body.memoryTokens < (current.memoryTokens ?? MEMORY_TOKENS_DEFAULT);
        const content = body.content ?? current.content;
        const images = { ...current.images, ...body.images };
        if (!images.backgroundConnectionId) delete images.backgroundConnectionId;
        if (!images.sceneConnectionId) delete images.sceneConnectionId;
        if (!images.explicitConnectionId) delete images.explicitConnectionId;
        // Turning faces on again allows one more attempt at a set that failed or stopped before (the kit's rule).
        if (images.expressions && !current.images.expressions) images.expressionsSince = at;
        sideSpritesOn = !!images.sideSprites && !current.images.sideSprites;
        const videos = body.videos ? { ...defaultVideos(), ...current.videos, ...body.videos } : current.videos;
        if (videos && !videos.explicitConnectionId) delete videos.explicitConnectionId;
        const from = {
          ...current.content,
          imageRating: current.images.rating,
          videoRating: current.videos?.rating,
        };
        const to = { ...content, imageRating: images.rating, videoRating: videos?.rating };
        if (!ageGate && raisesGatedSetting(from, to)) throw ageGateNeeded();
        const nextForge = images.connectionId ? withEngineSteps(withPaintSteps(current.forge), cast) : current.forge;
        settledEngineLis = images.connectionId
          ? nextForge.steps
              .filter(
                (step) =>
                  step.id.startsWith("paint:") &&
                  step.id !== "paint:player" &&
                  step.state === "done" &&
                  current.forge.steps.find((prev) => prev.id === step.id)?.state !== "done",
              )
              .map((step) => step.id.slice("paint:".length))
          : [];
        return {
          ...current,
          language: body.language?.trim() || current.language,
          writingStyle: body.writingStyle !== undefined ? body.writingStyle.trim() : current.writingStyle,
          bannedPhrases: body.bannedPhrases !== undefined ? body.bannedPhrases.trim() : current.bannedPhrases,
          ...(body.lorebookIds !== undefined ? { lorebookIds: body.lorebookIds } : {}),
          ...(body.dailyMessages !== undefined ? { dailyMessages: body.dailyMessages } : {}),
          ...(body.groupSquabbles !== undefined ? { groupSquabbles: body.groupSquabbles } : {}),
          ...(body.dateInvites !== undefined ? { dateInvites: body.dateInvites } : {}),
          ...(body.friendMessages !== undefined ? { friendMessages: body.friendMessages } : {}),
          ...(body.friendInvites !== undefined ? { friendInvites: body.friendInvites } : {}),
          ...(body.memoryTokens !== undefined ? { memoryTokens: body.memoryTokens } : {}),
          ...(body.sexScenes !== undefined ? { sexScenes: body.sexScenes } : {}),
          connections: body.connections ? normalizeConnections(body.connections) : current.connections,
          content: enforceContent(content, ageGate),
          images: { ...images, rating: ageGate ? images.rating : DEFAULT_IMAGE_RATING },
          ...(videos ? { videos: { ...videos, rating: ageGate ? videos.rating : DEFAULT_IMAGE_RATING } } : {}),
          // A world made without images that gains a connection gets its paint steps, waiting for the tap.
          forge: nextForge,
        };
      };
      const world = await runContentWrite(runId, async () => {
        const ageGate = (await readIndex(store)).ageGate !== null;
        return store.updateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (current) =>
          applySettings(current, ageGate),
        );
      });
      if (!world) throw runNotFound();
      if (!intimacyOpen(world.content)) await dropKinks(runId);
      // #2459: an ended story's settings are kept, but start no painting nor indexing.
      const ended = await runEnded(store, runId);
      // #2646: when enabling images settles an Engine-art love interest's portrait step as done (#2925: or one whose
      // portrait came from a Bibles file), queue their alternate form.
      if (!ended && settledEngineLis.length) {
        const mode = { debugMode: debugModeOf(request), review: reviewModeOf(request) };
        for (const li of settledEngineLis) {
          void queueAlternateFormArt(deps, runId, li, mode).catch((error: unknown) =>
            runtime.logger.warn(
              "[otome-forge] alternate form paint for %s stopped: %s",
              li,
              error instanceof Error ? error.message : String(error),
            ),
          );
        }
      }
      // Side character sprites turned on: the recurring ones' looks and sprites start in the background.
      if (sideSpritesOn && !ended) {
        void tendSideCast(deps, runId, { debugMode: debugModeOf(request), review: reviewModeOf(request) });
      }
      // Another embedding model, as this write saved it: the recall index is built again with it, in the background.
      if (!ended && embeddings !== undefined && (world.connections.embeddings ?? null) !== replaced) {
        void deps.recall
          ?.ensure(runId)
          .catch((error: unknown) =>
            runtime.logger.warn(
              "[otome-forge] The recall index was not queued: %s",
              error instanceof Error ? error.message : String(error),
            ),
          );
      }
      // #2571: a smaller memory size takes effect now: the upkeep condenses a timeline past it, with no new chapter to
      // wait for; #2614, as the player's own request (`retry`, foreground admission), so it starts at once instead of
      // waiting for the connection to be idle. A larger one owes no call, but its upkeep (in the background) clears a
      // condensing that failed at the smaller size (status `error`), which would otherwise keep its banner until Retry
      // or the next chapter.
      if (memoryChanged && !ended) {
        void Promise.resolve(
          deps.memory?.maintain({ runId, debugMode: debugModeOf(request), retry: memoryLowered }),
        ).catch((error: unknown) =>
          runtime.logger.warn(
            "[otome-forge] The memory upkeep was not queued: %s",
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
      return { world: toWorldView(withPlaceViews(runId, world)) };
    }),
  );

  router.post(
    "/runs/:run/lis/:li/card",
    handle(async (request) => {
      const { cardId } = parseBody(CardLinkBody, request.body);
      const { runId } = runParam(request);
      const li = liParam(request);
      // The shared run lane keeps two simultaneous links from claiming the same card.
      return runForeground(runId, async () => {
        const run = await readRun(store, runId);
        if (!run) throw runNotFound();
        if (!castMember(run, li)) throw liNotFound();
        if (cardId) {
          if (
            /[\\/\u0000-\u001f\u007f]/u.test(cardId) ||
            cardId.includes("..") ||
            !(await readCard(runtime, cardId))?.name.trim()
          ) {
            throw badRequest("That character card is not available.");
          }
          if ([...run.units, ...(run.friends ?? [])].some((unit) => unit.id !== li && unit.cardId === cardId)) {
            throw conflict("That card is linked to another love interest or friend.");
          }
        }
        const unit = await store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => {
          const next = { ...current };
          if (cardId) next.cardId = cardId;
          else delete next.cardId;
          return next;
        });
        if (!unit) throw liNotFound();
        // #2147: a love interest or friend with no look yet takes the newly linked card's Engine art on the next read.
        forgetEngineLook(runId, `li:${li}`);
        return { cardId: unit.cardId ?? null };
      });
    }),
  );

  router.post(
    "/runs/:run/lis/:li/appearance",
    handle(async (request) => {
      const { identityLine } = parseBody(AppearanceBody, request.body);
      const { runId } = runParam(request);
      const li = liParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      if (!castMember(run, li)) throw liNotFound();
      const unit = await store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => ({
        ...current,
        identityLine: identityLine.trim() ? identityLine : "",
      }));
      if (!unit) throw liNotFound();
      return {
        identityLine: unit.identityLine || unit.bible?.look.identityLine || unit.friend?.look.identityLine || "",
      };
    }),
  );

  router.get(
    "/runs/:run/lis/:li/bible",
    handle(async (request) => {
      const { runId } = runParam(request);
      const li = liParam(request);
      // The bible is the hidden story: the client asks for it only behind its "Show spoilers" gate.
      const spoilers = field(request.query, "spoilers");
      if (spoilers !== "1" && spoilers !== "true") {
        throw badRequest("A bible is a spoiler: ask for it with spoilers=1.");
      }
      const unit = await store.readDoc(unitId(runId, li), normalizeUnit);
      if (!unit) throw liNotFound();
      return { bible: unit.bible };
    }),
  );

  router.post(
    "/runs/:run/lis/:li/intimacy",
    handle(async (request) => {
      parseBody(z.object({}), request.body);
      const { runId } = runParam(request);
      const li = liParam(request);
      const debugMode = debugModeOf(request);
      await cancellable(deps, runId, (signal) => fillIntimacy(deps, runId, li, { debugMode, signal }));
      // The run view says only that the block exists; its text stays in the spoiler-gated bible.
      return { intimacy: true };
    }),
  );

  router.post(
    "/runs/:run/lis/:li/bible",
    handle(async (request) => {
      const body = parseBody(BibleBody, request.body);
      const { runId } = runParam(request);
      const li = liParam(request);
      const others = (await readCastUnits(store, runId)).filter((unit) => unit.id !== li);
      // The player is the authority on an edit: no `pronouns` here, so the ones they set are kept. An SFW story takes no
      // intimacy block from an edit (#1936); one written before Heat was lowered is kept below.
      const world = await store.readDoc(worldId(runId), normalizeWorld);
      const open = !!world && intimacyOpen(world.content);
      const bible = checkBible(body.bible, { others, intimacy: open });
      if (typeof bible === "string") throw badRequest(`Invalid bible: ${bible}`);
      // In an NSFW story, an edit that sends the block with nothing left in it clears it (checkBible drops an empty
      // one, which alone would read as an edit that never carried it).
      const cleared = open && body.bible.intimacy !== undefined && !bible.intimacy;
      // His pronouns and look live on the unit too, the tells he has learned follow the edit, and his alternate form's
      // item is synced, and its sprite queued or repainted when the edit enabled or changed it (#2646): S/setup/bible.ts.
      const unit = await saveBible(
        deps,
        runId,
        li,
        // An edit that does not carry his intimacy block (#1936), or any edit in an SFW story, keeps the one he has.
        (current) => intimacyAfter(bible, current.intimacy, cleared),
        { debugMode: debugModeOf(request), review: reviewModeOf(request) },
      );
      if (!unit) throw liNotFound();
      return { bible: unit.bible };
    }),
  );

  router.post(
    "/runs/:run/lis/:li/accent",
    handle(async (request) => {
      const { accent, sampler } = parseBody(AccentBody, request.body);
      const { runId } = runParam(request);
      const li = liParam(request);
      const unit = await store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => ({
        ...current,
        accent: accent.toUpperCase(),
        ...(sampler === undefined ? {} : { accentSampler: sampler }),
      }));
      if (!unit) throw liNotFound();
      return { accent: unit.accent, ...(unit.accentSampler ? { sampler: unit.accentSampler } : {}) };
    }),
  );
};
