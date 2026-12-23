// Player-planned dates and hangouts each have one slot per run. Only the resulting chapter survives a restart.
import { z } from "zod";
import type { BackgroundPlan } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { conflict, errorReply, parseBody, runParam, type OtomeRouter, type RouteDeps } from "../http.js";
import { cancellableSave } from "../story/beats.js";

const CancelPlan = z.object({ id: z.string().min(1).max(64) });
let serial = 0;

export function registerBackgroundPlans(
  router: OtomeRouter,
  deps: RouteDeps,
  cancelPath: string,
  plans: Map<string, BackgroundPlan & { inviteMessage?: string }>,
  lane: (runId: string) => string,
) {
  router.post(
    cancelPath,
    deps.handle(async (request) => {
      const { id } = parseBody(CancelPlan, request.body);
      const { runId } = runParam(request);
      const current = plans.get(runId);
      if (current?.state === "planning" && current.id === id) deps.cancellation?.cancel(lane(runId));
      return { ok: true };
    }),
  );
  return (runId: string, cast: string[], start: (signal?: AbortSignal) => Promise<unknown>, inviteMessage?: string) => {
    if (plans.get(runId)?.state === "planning") throw conflict("A plan is already in progress.");
    const plan: BackgroundPlan = { id: `${Date.now()}-${++serial}`, cast, state: "planning" };
    plans.set(runId, plan);
    let stop: AbortSignal | undefined;
    void cancellableSave(deps, lane(runId), (signal) => {
      stop = signal;
      return start(signal);
    })
      .catch((error: unknown) => {
        if (plans.get(runId) === plan && !stop?.aborted) {
          // A provider error can echo private instructions. Keep only the localized code.
          plans.set(runId, {
            ...plan,
            state: "failed",
            code: errorReply(error).body.code,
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
