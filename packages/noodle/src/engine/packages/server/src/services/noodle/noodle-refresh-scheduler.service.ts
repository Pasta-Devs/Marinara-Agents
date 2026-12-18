import type { FastifyInstance } from "fastify";
import { logger } from "../../lib/logger.js";
import { createNoodleStorage } from "../storage/noodle.storage.js";
import { AUTOMATIC_GENERATION_HEADER } from "../generation/connection-admission.js";
import {
  dueNoodleRefreshTimes,
  exponentialNoodleRefreshRetryDelayMs,
  markNoodleRefreshAttempt,
  markNoodleRefreshFailure,
  markNoodleRefreshSuccess,
  type PersistedNoodleRefreshSchedule,
} from "./noodle-refresh-schedule.js";
import {
  SCHEDULER_BUSY_RETRY_MS as NOODLE_SCHEDULER_BUSY_RETRY_MS,
  SCHEDULER_CONFIGURATION_RETRY_MS as NOODLE_SCHEDULER_CONFIGURATION_RETRY_MS,
  SCHEDULER_CONFIGURATION_STATUS_CODES as NOODLE_SCHEDULER_CONFIGURATION_STATUS_CODES,
  SCHEDULER_INITIAL_DELAY_MS as NOODLE_SCHEDULER_INITIAL_DELAY_MS,
  SCHEDULER_MAX_POLL_MS as NOODLE_SCHEDULER_MAX_POLL_MS,
  nextSchedulerPollDelayMs as nextNoodleSchedulerPollDelayMs,
} from "@social-kit/refresh-schedule";

function responseError(payload: string): string {
  try {
    const parsed = JSON.parse(payload) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error) return parsed.error;
  } catch {
    // Fall through to the raw payload.
  }
  return payload.trim().slice(0, 500) || "Automatic Noodle refresh failed";
}

export function noodleRefreshRetryDelayMs(statusCode: number, failureAttempts: number): number {
  if (statusCode === 409) return NOODLE_SCHEDULER_BUSY_RETRY_MS;
  if (NOODLE_SCHEDULER_CONFIGURATION_STATUS_CODES.has(statusCode)) {
    return NOODLE_SCHEDULER_CONFIGURATION_RETRY_MS;
  }
  return exponentialNoodleRefreshRetryDelayMs(failureAttempts);
}

/** `refresh` is the handler of Noodle's POST /api/noodle/refresh route, called directly. */
export function startNoodleRefreshScheduler(
  app: FastifyInstance,
  refresh: (request: Request) => Response | Promise<Response>,
) {
  const noodle = createNoodleStorage(app.db);
  let stopped = false;
  let polling = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active: Promise<void> | null = null;

  const scheduleNext = (delayMs: number) => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(
      () => {
        active = poll().finally(() => {
          active = null;
        });
      },
      Math.max(1_000, delayMs),
    );
    timer.unref?.();
  };

  const persistFailure = async (
    schedule: PersistedNoodleRefreshSchedule,
    error: string,
    statusCode: number,
    at: Date,
  ) => {
    const failed = markNoodleRefreshFailure(
      schedule,
      error,
      at,
      noodleRefreshRetryDelayMs(statusCode, schedule.failureAttempts),
    );
    await noodle.saveRefreshSchedule(failed);
    if (NOODLE_SCHEDULER_CONFIGURATION_STATUS_CODES.has(statusCode)) {
      logger.debug("[noodle-scheduler] Automatic refresh is waiting for valid configuration: %s", error);
    } else {
      logger.warn(
        "[noodle-scheduler] Automatic refresh failed with status %d; retrying at %s: %s",
        statusCode,
        failed.nextAttemptAt ?? "unknown",
        error,
      );
    }
    return failed;
  };

  const poll = async () => {
    if (stopped || polling) return;
    polling = true;
    let nextDelay = NOODLE_SCHEDULER_MAX_POLL_MS;
    try {
      const now = new Date();
      const settings = await noodle.getSettings();
      let schedule = await noodle.ensureRefreshSchedule(now, settings);
      const retryAt = schedule.nextAttemptAt ? Date.parse(schedule.nextAttemptAt) : Number.NaN;
      if (Number.isFinite(retryAt) && retryAt > now.getTime()) {
        nextDelay = nextNoodleSchedulerPollDelayMs(schedule, now);
        return;
      }

      const dueTimes = dueNoodleRefreshTimes(schedule, now);
      if (settings.refreshesPerDay === 0 || dueTimes.length === 0) {
        nextDelay = nextNoodleSchedulerPollDelayMs(schedule, now);
        return;
      }

      schedule = markNoodleRefreshAttempt(schedule, now);
      await noodle.saveRefreshSchedule(schedule);

      if (!settings.generationConnectionId) {
        schedule = await persistFailure(schedule, "Select a Noodle generation connection first.", 400, new Date());
        nextDelay = nextNoodleSchedulerPollDelayMs(schedule, new Date());
        return;
      }

      const response = await refresh(
        new Request("http://marinara.local/api/noodle/refresh", {
          method: "POST",
          headers: { "content-type": "application/json", [AUTOMATIC_GENERATION_HEADER]: "1" },
          body: JSON.stringify({ mode: "public" }),
        }),
      );
      const payload = await response.text();
      const completedAt = new Date();
      const latest = await noodle.ensureRefreshSchedule(completedAt);
      if (response.ok) {
        const latestDueTimes = dueNoodleRefreshTimes(latest, completedAt);
        const consumedTimes = dueTimes.filter((time) => latest.scheduledTimes.includes(time));
        const completed = markNoodleRefreshSuccess(
          latest,
          consumedTimes.length > 0 ? consumedTimes : latestDueTimes,
          completedAt,
        );
        await noodle.saveRefreshSchedule(completed);
        logger.info(
          "[noodle-scheduler] Automatic timeline refresh completed; consumed %d due slot%s",
          Math.max(consumedTimes.length, latestDueTimes.length),
          Math.max(consumedTimes.length, latestDueTimes.length) === 1 ? "" : "s",
        );
        nextDelay = nextNoodleSchedulerPollDelayMs(completed, completedAt);
        return;
      }

      const failed = await persistFailure(latest, responseError(payload), response.status, completedAt);
      nextDelay = nextNoodleSchedulerPollDelayMs(failed, completedAt);
    } catch (error) {
      const at = new Date();
      const message = error instanceof Error ? error.message : String(error);
      try {
        const schedule = await noodle.ensureRefreshSchedule(at);
        const failed = await persistFailure(schedule, message, 500, at);
        nextDelay = nextNoodleSchedulerPollDelayMs(failed, at);
      } catch (persistError) {
        logger.error(persistError, "[noodle-scheduler] Failed to persist scheduler failure state");
      }
    } finally {
      polling = false;
      scheduleNext(nextDelay);
    }
  };

  scheduleNext(NOODLE_SCHEDULER_INITIAL_DELAY_MS);
  app.addHook("onClose", async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
    await active?.catch(() => {});
  });

  logger.info("[noodle-scheduler] Automatic timeline refresh scheduler started");
  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      await active?.catch(() => {});
    },
  };
}
