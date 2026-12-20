import type { SlpRefreshSchedulerStatus } from "../../../../../shared/src/slp/slp-social.types.js";
import {
  REFRESH_SCHEDULE_VERSION as SLP_REFRESH_SCHEDULE_VERSION,
  dueRefreshTimes as dueSlpRefreshTimes,
  generateRefreshTimes as generateSlpRefreshTimes,
  localScheduleDate,
  localScheduleTimezone,
  nextRefreshTime as nextSlpRefreshTime,
  type PersistedRefreshSchedule as PersistedSlpRefreshSchedule,
  type RandomSource,
} from "@social-kit/refresh-schedule";

export {
  markRefreshAttempt as markSlpRefreshAttempt,
  markRefreshFailure as markSlpRefreshFailure,
  markRefreshSuccess as markSlpRefreshSuccess,
  parsePersistedRefreshSchedule as parsePersistedSlpRefreshSchedule,
} from "@social-kit/refresh-schedule";
export { dueSlpRefreshTimes, type PersistedSlpRefreshSchedule };

export function reconcileSlpRefreshSchedule(
  current: PersistedSlpRefreshSchedule | null,
  refreshesPerDay: number,
  at: Date,
  random: RandomSource = Math.random,
): PersistedSlpRefreshSchedule {
  const count = Math.max(0, Math.min(24, Math.floor(refreshesPerDay)));
  const scheduleDate = localScheduleDate(at);
  const timezone = localScheduleTimezone();
  if (
    current &&
    current.scheduleDate === scheduleDate &&
    current.timezone === timezone &&
    current.refreshesPerDay === count &&
    current.scheduledTimes.length === count
  ) {
    return current;
  }

  const sameLocalDay = current?.scheduleDate === scheduleDate && current.timezone === timezone;
  const scheduledTimes = generateSlpRefreshTimes(at, count, random);
  const preservedCompletedCount = sameLocalDay ? Math.min(current?.completedTimes.length ?? 0, count) : 0;
  return {
    version: SLP_REFRESH_SCHEDULE_VERSION,
    scheduleDate,
    timezone,
    refreshesPerDay: count,
    scheduledTimes,
    completedTimes: scheduledTimes.slice(0, preservedCompletedCount),
    successfulRefreshes: sameLocalDay ? Math.min(current?.successfulRefreshes ?? 0, preservedCompletedCount) : 0,
    failureAttempts: 0,
    nextAttemptAt: null,
    lastAutomaticRefreshAt: current?.lastAutomaticRefreshAt ?? null,
    lastAttemptAt: sameLocalDay ? (current?.lastAttemptAt ?? null) : null,
    lastError: null,
  };
}

export function slpRefreshSchedulerStatus(schedule: PersistedSlpRefreshSchedule, at: Date): SlpRefreshSchedulerStatus {
  const nextRefreshAt = nextSlpRefreshTime(schedule);
  const retryAt = schedule.nextAttemptAt ? Date.parse(schedule.nextAttemptAt) : null;
  const due = dueSlpRefreshTimes(schedule, at).length > 0;
  const state: SlpRefreshSchedulerStatus["state"] =
    schedule.refreshesPerDay === 0
      ? "disabled"
      : schedule.lastError && retryAt !== null && retryAt > at.getTime()
        ? "retrying"
        : due
          ? "due"
          : nextRefreshAt
            ? "scheduled"
            : "completed";
  return {
    state,
    scheduleDate: schedule.scheduleDate,
    timezone: schedule.timezone,
    refreshesPerDay: schedule.refreshesPerDay,
    scheduledTimes: schedule.scheduledTimes,
    completedTimes: schedule.completedTimes,
    completedSlots: schedule.completedTimes.length,
    successfulRefreshes: schedule.successfulRefreshes,
    skippedSlots: Math.max(0, schedule.completedTimes.length - schedule.successfulRefreshes),
    nextRefreshAt,
    nextAttemptAt: schedule.nextAttemptAt,
    lastAutomaticRefreshAt: schedule.lastAutomaticRefreshAt,
    lastAttemptAt: schedule.lastAttemptAt,
    lastError: schedule.lastError,
  };
}
