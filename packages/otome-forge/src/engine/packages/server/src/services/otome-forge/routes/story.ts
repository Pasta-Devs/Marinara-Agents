// Otome Hearth: the story routes
// GET  /runs/:run/story                                        → StoryView
// POST /runs/:run/arcs {choice, newcomer?, survey?}            → {arc: StoryArcView}: the next arc, once the last has ended
//                                                                 (#1983: breathing room, the story goes on, or
//                                                                 someone new arrives; `survey`, the player's
//                                                                 ratings and answers about the arc just finished,
//                                                                 goes to the arc planner alone and is never stored;
//                                                                 #2689: before the plan, one call writes what the arc
//                                                                 just ended changed in the cast into their bibles,
//                                                                 once for that arc: S/story/growth.ts)
// POST /runs/:run/prologue                                     → {chapter: ChapterView}: the prologue, made once
//                                                                 with no model call (its scene is a beat like any)
// POST /runs/:run/chapters/next {lead, reviewImagePrompts?}    → {chapter: ChapterView}; #2584: once the chapter that
//                                                                 brings an arc's newcomer in is planned, their welcome
//                                                                 banner is written by itself, with no tap: a job of
//                                                                 the background lane, behind the player's own calls
//                                                                 (S/wish/banners.ts startWelcomeBanner)
// GET  /runs/:run/chapters/:key                                → ChapterDetail
// POST /runs/:run/chapters/:key/answers {answers}              → {chapter: ChapterView}: #2503, the player's answers to
//                                                                 its plan's questions about the protagonist, one per
//                                                                 question in order, with no model call; 409 `conflict`
//                                                                 once they are answered or the chapter is finished
// POST /runs/:run/chapters/:key/beats/:i {rewrite?, rewrites?, reviewImagePrompts?} → {beat, confrontation?:
//                                                                 ConfrontationView}; then the next node is queued (a
//                                                                 confrontation node carries its stance game;
//                                                                 S/routes/arcs.ts takes its stances). #3083: a rewrite
//                                                                 names the version it replaces (`rewrites`), so one
//                                                                 sent again answers with the scene that replaced it
// POST /runs/:run/chapters/:key/beats/:i/choose {choice, option, own?} → {beat: BeatView, remembered, rememberedBy,
//                                                                 affection} (#2046: how far the pick moved each love
//                                                                 interest's affection points); option "own" with
//                                                                 own {kind, text} answers a chapter's closing
//                                                                 decision in the player's own words (#2146)
// POST /runs/:run/chapters/:key/beats/:i/read {segment}        → ReadResult {grants, starlight, chapterDone}
// POST /runs/:run/chapters/:key/beats/:i/ease-off {segment}    → {beat: BeatView, veilSuggestions} & ReadResult
// POST /runs/:run/chapters/:key/beats/:i/lines {rewrites, lines} → {beat: BeatView}: #2924, the player's words and
//                                                                 speakers for lines of a scene they have read (SH/
//                                                                 api-types.ts LineEdit), with no model call (S/story/
//                                                                 beats.ts editLines)
// POST /runs/:run/veil {limits}                                → {world: WorldView}; only ever lowers allow → veil
// POST /runs/:run/cancel {plan?}                               → {ok}; stops the run's story writing, or with plan
//                                                                 true the next arc's or main chapter's plan alone
// POST /runs/:run/favorites {text, ref, li?, voiced?, keep?}   → {favorites}; keeps the line (keep: false lets it go),
//                                                                 so sending it twice changes nothing
// GET  /runs/:run/who-said-what                                → WhoSaidWhatView (#2041, S/minigames/who-said-what.ts):
//                                                                 no model call, no write
// Writing a plan or a beat may fail with 503 `no-connection`, 422 `declined` (nothing is written) or 502
// `bad-format`; a Cancel while it runs is a 409 `conflict`. #2982: the next arc's and main chapter's plans run in the
// run's plan lane with a Cancel of their own, and go on when their request is lost (the Engine never stops a route's
// work when its client goes): GET /story says one is running, or why it failed; a beat of a route chapter while a rupture stands is a 409
// `locked`. Hidden parts (node guides, the ledger, effects, trust and tension, a confrontation's composure and the
// endings not reached) never leave the server.
import { z } from "zod";
import type { Beat, BeatView, Favorite } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  LINE_TEXT_MAX,
  OWN_ANSWER_MAX,
  OWN_OPTION,
  QUESTION_ANSWER_MAX,
  QUESTIONS_MAX,
} from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { LIMIT_IDS } from "../../../../../client/src/features/otome-forge/shared/content.js";
import { SURVEY_ANSWER_MAX } from "../../../../../client/src/features/otome-forge/shared/survey.js";
import {
  debugModeOf,
  parseBody,
  reviewModeOf,
  runParam,
  type OtomeRequest,
  type RegisterRoutes,
  runNotFound,
  liNotFound,
  notFound,
  badRequest,
  conflict,
} from "../http.js";
import { planLane, runContentWrite } from "../generation.js";
import { chapterId, isChapterKey, isLiId, runDocTarget, stateId, worldId } from "../ids.js";
import { STATE_LIMITS, keepNewest, normalizeState } from "../schemas/state.js";
import { cgView } from "../art/cg.js";
import { withPlaceViews } from "../art/places.js";
import { normalizeChapter, toBeatView, toChapterView } from "../schemas/story.js";
import { toConfrontationView } from "../story/confrontation.js";
import { normalizeWorld, toWorldView } from "../schemas/world.js";
import { cancellable, chooseOption, easeOff, editLines, readTo, serveBeat } from "../story/beats.js";
import { chapterDetail, planNextChapter, startArc, storyView } from "../story/chapters.js";
import { ARC_CHOICES, toArcView } from "../schemas/story-arc.js";
import { ensurePrologue } from "../story/prologue.js";
import { introduceLoveInterest } from "../story/introduce.js";
import { whoSaidWhat } from "../minigames/who-said-what.js";
import { startWelcomeBanner } from "../wish/banners.js";

// Only an explicit null chooses "No one". A missing or malformed lead must not spend a planning call.
const NextBody = z.object({ lead: z.string().min(1).max(80).nullable() });
const SurveyRating = z.number().int().min(1).max(5).optional();
const SurveyAnswer = z.string().trim().max(SURVEY_ANSWER_MAX).optional();
const ArcBody = z.object({
  choice: z.enum(ARC_CHOICES),
  /** Who arrives, when the choice is "newcomer". */
  newcomer: z
    .union([
      z.object({
        source: z.literal("card"),
        cardId: z.string().min(1).max(200),
        pronouns: z.object({
          subject: z.string().min(1).max(20),
          object: z.string().min(1).max(20),
          possessive: z.string().min(1).max(20),
        }),
      }),
      z.object({
        source: z.literal("archetype"),
        archetype: z.string().min(1).max(80),
        name: z.string().min(1).max(80),
        pronouns: z.object({
          subject: z.string().min(1).max(20),
          object: z.string().min(1).max(20),
          possessive: z.string().min(1).max(20),
        }),
        notes: z.string().max(500).optional(),
      }),
    ])
    .optional(),
  /**
   * The survey of the arc just finished (SH/survey.ts), every rating and answer optional and any other key
   * dropped. What the story does not ask is dropped where the prompt is written (S/prompts.ts arcPlanMessages).
   */
  survey: z
    .object({
      story: SurveyRating,
      characters: SurveyRating,
      plot: SurveyRating,
      romance: SurveyRating,
      sex: SurveyRating,
      dark: SurveyRating,
      liked: SurveyAnswer,
      disliked: SurveyAnswer,
      wants: SurveyAnswer,
      wantsSex: SurveyAnswer,
      wantsDark: SurveyAnswer,
    })
    .optional(),
});
const AnswersBody = z.object({
  answers: z.array(z.string().trim().min(1).max(QUESTION_ANSWER_MAX)).min(1).max(QUESTIONS_MAX),
});
const BeatBody = z.object({
  rewrite: z.boolean().optional(),
  /** The version of the scene a rewrite replaces (Beat.rewrites); absent, every request rewrites. */
  rewrites: z.number().int().min(0).max(10_000).optional(),
  /** #3093: the reader's id for this ask, the same each time it sends it again (S/story/beats.ts keepFailure). */
  ask: z.string().min(1).max(40).optional(),
});
const ChooseBody = z.object({
  choice: z.string().min(1).max(40),
  option: z.string().min(1).max(40),
  /** #2146: what the player says or does in their own words, with option OWN_OPTION alone. */
  own: z.object({ kind: z.enum(["dialogue", "action"]), text: z.string().max(OWN_ANSWER_MAX) }).optional(),
});
const SegmentBody = z.object({ segment: z.number().int().min(0).max(10_000) });
const LinesBody = z.object({
  /** The version of the scene the lines were read in (Beat.rewrites). */
  rewrites: z.number().int().min(0).max(10_000),
  lines: z
    .array(
      z.object({
        choice: z.string().min(1).max(40).optional(),
        option: z.string().min(1).max(40).optional(),
        at: z.number().int().min(0).max(1_000),
        speaker: z.string().trim().max(200),
        text: z.string().trim().min(1).max(LINE_TEXT_MAX),
        thought: z.boolean(),
      }),
    )
    .min(1)
    .max(200),
});
const VeilBody = z.object({ limits: z.array(z.enum(LIMIT_IDS)).max(LIMIT_IDS.length) });
const FavoriteBody = z.object({
  text: z.string().min(1).max(2000),
  ref: z.string().min(1).max(200),
  li: z.string().max(80).optional(),
  /** The line with its Emotion cues (Segment.voiced), so the favourite replays the clip the reader voiced. */
  voiced: z.string().min(1).max(4000).optional(),
  /** False lets the line go; absent or true keeps it. */
  keep: z.boolean().optional(),
});
const NoFields = z.object({});
const CancelBody = z.object({ plan: z.boolean().optional() });

const param = (request: OtomeRequest, name: string) => {
  const params = request.params;
  return params && typeof params === "object" ? (params as Record<string, unknown>)[name] : undefined;
};

/** The `:key` and `:i` params, or a 404 (a malformed one names no chapter or beat). */
export function beatParams(request: OtomeRequest): { key: string; i: number } {
  const key = param(request, "key");
  const index = Number(param(request, "i"));
  if (!isChapterKey(key)) throw notFound("chapter");
  if (!Number.isInteger(index) || index < 0 || index > 99) throw notFound("beat");
  return { key, i: index };
}

/** The beat as the client sees it, its CG's paint left pending by a restart reading as `stopped` (S/art/cg.ts). */
function beatView(runId: string, beat: Beat): BeatView {
  const cg = cgView(runId, beat);
  return { ...toBeatView(beat), ...(cg ? { cg } : {}) };
}

export const registerStoryRoutes: RegisterRoutes = (router, deps) => {
  const { store, handle } = deps;

  router.get(
    "/runs/:run/story",
    handle(async (request) => {
      const { runId } = runParam(request);
      // Captured before the reads, so a story planned during them is read once more.
      const sideStory = deps.sideStories?.get(runId);
      return { ...(await storyView(deps, runId)), ...(sideStory ? { sideStory } : {}) };
    }),
  );

  router.get(
    "/runs/:run/who-said-what",
    handle(async (request) => whoSaidWhat(deps, runParam(request).runId)),
  );

  router.post(
    "/runs/:run/arcs",
    handle(async (request) => {
      const body = parseBody(ArcBody, request.body);
      const { runId } = runParam(request);
      const debugMode = debugModeOf(request);
      // A malformed choice is refused before anything is read or written.
      if (body.choice === "newcomer" && !body.newcomer) {
        throw badRequest("Say who arrives, or choose another way on.");
      }
      // Someone arriving belongs to the newcomer choice alone: a body that names one for breathing room or the story
      // going on would write a love interest the arc never introduces.
      if (body.choice !== "newcomer" && body.newcomer) {
        throw badRequest("Only the newcomer choice brings someone in.");
      }
      let arrival: { id: string; name: string } | null = null;
      const arc = await startArc(deps, runId, body.choice, {
        debugMode,
        ...(body.survey ? { survey: body.survey } : {}),
        // Written only once every gate has passed, so a refused choice leaves no half-arrived love interest.
        ...(body.choice === "newcomer" && body.newcomer
          ? {
              arrive: async () => {
                arrival = await introduceLoveInterest(deps, runId, body.newcomer!);
                return arrival;
              },
            }
          : {}),
      });
      return { arc: toArcView(arc, 0), ...(arrival ? { li: (arrival as { id: string }).id } : {}) };
    }),
  );

  router.post(
    "/runs/:run/prologue",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const { runId } = runParam(request);
      return { chapter: toChapterView(await ensurePrologue(deps, runId)) };
    }),
  );

  router.post(
    "/runs/:run/chapters/next",
    handle(async (request) => {
      const { lead } = parseBody(NextBody, request.body);
      const { runId } = runParam(request);
      if (lead !== null && !isLiId(lead)) throw liNotFound();
      const debugMode = debugModeOf(request);
      const chapter = await cancellable(deps, planLane(runId), (signal) =>
        planNextChapter(deps, runId, lead ?? "", { debugMode, signal }),
      );
      // #2584: a newcomer's welcome banner, queued here on the background lane: its call is never waited for, and the
      // chapter's first scene never waits behind it. After teardown nothing more is paid for (its art).
      if (chapter.number != null) {
        await startWelcomeBanner(deps, runId, chapter.number, {
          debugMode,
          review: reviewModeOf(request),
          active: () => !deps.art || deps.art.active(),
        });
      }
      return { chapter: toChapterView(chapter) };
    }),
  );

  router.get(
    "/runs/:run/chapters/:key",
    handle(async (request) => {
      const { runId } = runParam(request);
      const key = param(request, "key");
      if (!isChapterKey(key)) throw notFound("chapter");
      return chapterDetail(deps, runId, key);
    }),
  );

  router.post(
    "/runs/:run/chapters/:key/answers",
    handle(async (request) => {
      const { answers } = parseBody(AnswersBody, request.body);
      const { runId } = runParam(request);
      const key = param(request, "key");
      if (!isChapterKey(key)) throw notFound("chapter");
      const state = await store.readDoc(stateId(runId), normalizeState);
      if (state?.chapters[key]?.completed) throw conflict("This chapter is finished.");
      const answeredAt = new Date().toISOString();
      const chapter = await store.updateDoc(
        runDocTarget("chapter", chapterId(runId, key)),
        normalizeChapter,
        (current) => {
          if (!current) return current;
          const questions = current.questions ?? [];
          if (!questions.some((entry) => !entry.answer)) {
            throw conflict("This chapter has no questions waiting.");
          }
          if (answers.length !== questions.length) {
            throw badRequest("Answer each of the chapter's questions.");
          }
          return {
            ...current,
            questions: questions.map((entry, n) => ({ ...entry, answer: answers[n]!, answeredAt })),
          };
        },
      );
      if (!chapter) throw notFound("chapter");
      return { chapter: toChapterView(chapter) };
    }),
  );

  router.post(
    "/runs/:run/chapters/:key/beats/:i",
    handle(async (request) => {
      const { rewrite, rewrites, ask } = parseBody(BeatBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatParams(request);
      const beat = await serveBeat(deps, runId, key, i, {
        rewrite,
        rewrites,
        ask,
        debugMode: debugModeOf(request),
        review: reviewModeOf(request),
      });
      const confrontation = toConfrontationView(beat);
      return { beat: beatView(runId, beat), ...(confrontation ? { confrontation } : {}) };
    }),
  );

  router.post(
    "/runs/:run/chapters/:key/beats/:i/choose",
    handle(async (request) => {
      const { choice, option, own } = parseBody(ChooseBody, request.body);
      if ((option === OWN_OPTION) !== !!own) {
        throw badRequest(`Only the option "${OWN_OPTION}" takes your own words, and it needs them.`);
      }
      const { runId } = runParam(request);
      const { key, i } = beatParams(request);
      const { beat, remembered, rememberedBy, affection } = await chooseOption(
        deps,
        runId,
        key,
        i,
        choice,
        option,
        own,
      );
      return { beat: beatView(runId, beat), remembered, rememberedBy, affection };
    }),
  );

  router.post(
    "/runs/:run/chapters/:key/beats/:i/read",
    handle(async (request) => {
      const { segment } = parseBody(SegmentBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatParams(request);
      return readTo(deps, runId, key, i, segment, {
        debugMode: debugModeOf(request),
        review: reviewModeOf(request),
      });
    }),
  );

  router.post(
    "/runs/:run/chapters/:key/beats/:i/ease-off",
    handle(async (request) => {
      const { segment } = parseBody(SegmentBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatParams(request);
      const { beat, ...rest } = await easeOff(deps, runId, key, i, segment, {
        debugMode: debugModeOf(request),
        review: reviewModeOf(request),
      });
      return { beat: beatView(runId, beat), ...rest };
    }),
  );

  router.post(
    "/runs/:run/chapters/:key/beats/:i/lines",
    handle(async (request) => {
      const { rewrites, lines } = parseBody(LinesBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatParams(request);
      return { beat: beatView(runId, await editLines(deps, runId, key, i, rewrites, lines)) };
    }),
  );

  router.post(
    "/runs/:run/veil",
    handle(async (request) => {
      const { limits } = parseBody(VeilBody, request.body);
      const { runId } = runParam(request);
      // Only lowers: an allowed limit becomes a Veil, and nothing else changes, so the 18+ gate never applies.
      const world = await runContentWrite(runId, () =>
        store.updateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (current) => {
          const next = { ...current.content.limits };
          for (const id of limits) if (next[id] === "allow") next[id] = "veil";
          return { ...current, content: { ...current.content, limits: next } };
        }),
      );
      if (!world) throw runNotFound();
      return { world: toWorldView(withPlaceViews(runId, world)) };
    }),
  );

  router.post(
    "/runs/:run/cancel",
    handle(async (request) => {
      const { plan } = parseBody(CancelBody, request.body);
      const { runId } = runParam(request);
      deps.cancellation?.cancel(plan ? planLane(runId) : runId);
      return { ok: true };
    }),
  );

  router.post(
    "/runs/:run/favorites",
    handle(async (request) => {
      const { text, ref, li, voiced, keep = true } = parseBody(FavoriteBody, request.body);
      const { runId } = runParam(request);
      const at = new Date().toISOString();
      const state = await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
        if (li && !current.lis[li]) throw liNotFound();
        const starred = current.favorites.some((favorite) => favorite.ref === ref);
        if (starred === keep) return current;
        const favorite: Favorite = { at, text, ref, ...(li ? { li } : {}), ...(voiced ? { voiced } : {}) };
        return {
          ...current,
          favorites: keep
            ? keepNewest([...current.favorites, favorite], STATE_LIMITS.favorites)
            : current.favorites.filter((entry) => entry.ref !== ref),
        };
      });
      if (!state) throw runNotFound();
      return { favorites: state.favorites };
    }),
  );
};
