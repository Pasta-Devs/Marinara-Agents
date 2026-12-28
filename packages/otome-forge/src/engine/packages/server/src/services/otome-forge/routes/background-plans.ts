// Background plans: dates and hangouts, and (#3107) the Story screen's side stories, each have one slot per run. Only the
// resulting chapter survives a restart.
import { z } from "zod";
import type {
  BackgroundPlan,
  Chapter,
  LiId,
  SideStoryKind,
  WindowPlan,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import type { PlannedOpen } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import { sideStoryLane } from "../generation.js";
import {
  conflict,
  debugModeOf,
  errorReply,
  parseBody,
  runNotFound,
  runParam,
  type OtomeRequest,
  type OtomeRouter,
  type RouteDeps,
} from "../http.js";
import { chapterId } from "../ids.js";
import { toChapterView } from "../schemas/story.js";
import { cancellable, cancellableSave } from "../story/beats.js";
import type { SideStoryOptions } from "../story/side-story-plan.js";

/**
 * #3107: a window's id for its request, the same when it sends it again after a lost answer. Its Cancel can name the
 * plan by it before the answer does.
 */
export const PLAN_ASK = z.string().min(1).max(40).optional();
const CancelPlan = z.union([z.object({ id: z.string().min(1).max(64) }), z.object({ ask: PLAN_ASK.unwrap() })]);
const PlanSideStory = z.object({ background: z.boolean().optional(), ask: PLAN_ASK });
let serial = 0;
/**
 * Cancelled requests: one that arrives after its Cancel begins no plan.
 * ponytail: the newest few of this process. Ceiling: a request still on its way after that many more Cancels, or after a
 * restart, which cuts its connection. Upgrade path: a list per run, kept with it.
 */
const cancelledAsks = new Set<string>();
const CANCELLED_ASKS_MAX = 50;

type PlanSlots = Map<string, BackgroundPlan | WindowPlan>;

/** What a slot remembers of the plan beside its state: a hangout's invitation, or (#3107) which window asked for it. */
interface PlanAbout {
  inviteMessage?: string;
  /** A window that may still be open when the plan ends: the slot keeps the route's failure or the saved chapter. */
  window?: ({ kind: SideStoryKind } | { open: PlannedOpen }) & { ask?: string };
}

/** The plan the request `ask` names began already, when it is sent again. One that failed is planned again. */
export function planOfAsk(plans: PlanSlots, runId: string, ask?: string) {
  const current = plans.get(runId);
  return ask && current && "ask" in current && current.ask === ask && current.state !== "failed" ? current : null;
}

/** Starts plans in the run's slot. `start` answers with the saved chapter's key when a window waits for it. */
function backgroundPlans(deps: RouteDeps, plans: PlanSlots, lane: (runId: string) => string) {
  return (
    runId: string,
    cast: LiId[],
    start: (signal?: AbortSignal) => Promise<unknown>,
    { inviteMessage, window }: PlanAbout = {},
  ) => {
    if (window?.ask && cancelledAsks.has(window.ask)) throw conflict("This plan was cancelled.");
    const again = planOfAsk(plans, runId, window?.ask);
    if (again) return { plan: again };
    if (plans.get(runId)?.state === "planning") throw conflict("A plan is already in progress.");
    const about = { id: `${Date.now()}-${++serial}`, cast, ...window };
    const plan: BackgroundPlan = { ...about, state: "planning" };
    plans.set(runId, plan);
    let stop: AbortSignal | undefined;
    void cancellableSave(deps, lane(runId), (signal) => {
      stop = signal;
      return start(signal);
    })
      .then((key) => {
        if (window && plans.get(runId) === plan) plans.set(runId, { ...about, state: "ready", key: key as string });
      })
      .catch((error: unknown) => {
        if (plans.get(runId) === plan && !stop?.aborted) {
          const reply = errorReply(error);
          // A provider error can echo private instructions. Keep only the localized code, unless the plan holds no words
          // of the player's (#3107): its window then says why the provider failed, as it did while it waited.
          plans.set(runId, {
            ...about,
            state: "failed",
            code: reply.body.code,
            ...(window ? reply : {}),
            ...(inviteMessage ? { inviteMessage } : {}),
          });
        }
      })
      .finally(() => {
        if (plans.get(runId) === plan) plans.delete(runId);
      });
    return { plan };
  };
}

export function registerBackgroundPlans(
  router: OtomeRouter,
  deps: RouteDeps,
  cancelPath: string,
  plans: PlanSlots,
  lane: (runId: string) => string,
) {
  router.post(
    cancelPath,
    deps.handle(async (request) => {
      const named = parseBody(CancelPlan, request.body);
      const { runId } = runParam(request);
      const current = plans.get(runId);
      const currentAsk = current && "ask" in current ? current.ask : undefined;
      const hit = "id" in named ? current?.id === named.id : currentAsk === named.ask;
      const ask = "ask" in named ? named.ask : hit && currentAsk;
      if (ask) {
        cancelledAsks.add(ask);
        if (cancelledAsks.size > CANCELLED_ASKS_MAX) cancelledAsks.delete([...cancelledAsks][0]!);
      }
      if (current && hit) {
        if (current.state === "planning") deps.cancellation?.cancel(lane(runId));
        // #3107: a failure the player has seen and closed.
        else if (current.state === "failed") plans.delete(runId);
      }
      return { ok: true };
    }),
  );
  return backgroundPlans(deps, plans, lane);
}

/** #3107: the side stories' slots (S/routes/arcs.ts registers their Cancel). */
export const sideStoriesOf = (deps: RouteDeps) => (deps.sideStories ??= new Map());

/**
 * #3107: answers a request for a side story (`li` is whose it is, "" for the ending). With `background` it is planned
 * while the player goes on: the answer is the plan, and GET /story says how it went. Without, the request waits for the
 * chapter in the run's queue, as an older client asks.
 */
export function sideStoryPlanner(deps: RouteDeps) {
  const begin = backgroundPlans(deps, sideStoriesOf(deps), sideStoryLane);
  return async (
    request: OtomeRequest,
    kind: SideStoryKind,
    li: LiId,
    plan: (runId: string, options: SideStoryOptions) => Promise<Chapter>,
  ) => {
    const { background, ask } = parseBody(PlanSideStory, request.body);
    const { runId } = runParam(request);
    const debugMode = debugModeOf(request);
    if (!background) {
      const chapter = await cancellable(deps, runId, (signal) => plan(runId, { debugMode, signal }));
      return { chapter: toChapterView(chapter) };
    }
    const start = async (signal?: AbortSignal) => {
      const { key } = await plan(runId, { debugMode, signal, background });
      if (sideStoriesOf(deps).has(runId)) return key;
      // A delete clears the slot before sweeping the chapters, even if a create is already landing.
      await deps.store.removeDoc(chapterId(runId, key));
      throw runNotFound();
    };
    return begin(runId, li ? [li] : [], start, { window: { kind, ask } });
  };
}
