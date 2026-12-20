import type { NoodleRefreshSchedulerStatus } from "@marinara-engine/shared";
import {
  REFRESH_SCHEDULE_VERSION as NOODLE_REFRESH_SCHEDULE_VERSION,
  dueRefreshTimes as dueNoodleRefreshTimes,
  generateRefreshTimes as generateNoodleRefreshTimes,
  localScheduleDate,
  localScheduleTimezone,
  nextRefreshTime as nextNoodleRefreshTime,
  type PersistedRefreshSchedule as PersistedNoodleRefreshSchedule,
  type RandomSource,
} from "@social-kit/refresh-schedule";

export {
  markRefreshAttempt as markNoodleRefreshAttempt,
  markRefreshFailure as markNoodleRefreshFailure,
  markRefreshSuccess as markNoodleRefreshSuccess,
  parsePersistedRefreshSchedule as parsePersistedNoodleRefreshSchedule,
} from "@social-kit/refresh-schedule";
export { dueNoodleRefreshTimes, type PersistedNoodleRefreshSchedule };

const NOODLE_REFRESH_FAILURE_BASE_RETRY_MS = 5 * 60_000;
const NOODLE_REFRESH_FAILURE_MAX_RETRY_MS = 60 * 60_000;

export function reconcileNoodleRefreshSchedule(
  current: PersistedNoodleRefreshSchedule | null,
  refreshesPerDay: number,
  at: Date,
  random: RandomSource = Math.random,
): PersistedNoodleRefreshSchedule {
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
    return count === 0 ? clearNoodleRefreshFailure(current) : current;
  }

  const sameLocalDay = current?.scheduleDate === scheduleDate && current.timezone === timezone;
  const scheduledTimes = generateNoodleRefreshTimes(at, count, random);
  const preservedCompletedCount = sameLocalDay ? Math.min(current?.completedTimes.length ?? 0, count) : 0;
  const failure = count === 0 ? null : current;
  return {
    version: NOODLE_REFRESH_SCHEDULE_VERSION,
    scheduleDate,
    timezone,
    refreshesPerDay: count,
    scheduledTimes,
    completedTimes: scheduledTimes.slice(0, preservedCompletedCount),
    successfulRefreshes: sameLocalDay ? Math.min(current?.successfulRefreshes ?? 0, preservedCompletedCount) : 0,
    failureAttempts: failure?.failureAttempts ?? 0,
    nextAttemptAt: failure?.nextAttemptAt ?? null,
    lastAutomaticRefreshAt: current?.lastAutomaticRefreshAt ?? null,
    lastAttemptAt: failure?.lastAttemptAt ?? null,
    lastError: failure?.lastError ?? null,
  };
}

function localClockTime(value: string): string {
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function rescheduleNoodleRefreshTime(
  schedule: PersistedNoodleRefreshSchedule,
  scheduledTime: string,
  time: string,
  at: Date,
): PersistedNoodleRefreshSchedule {
  if (!schedule.scheduledTimes.includes(scheduledTime)) {
    throw new Error("That automatic refresh slot no longer exists.");
  }
  if (schedule.completedTimes.includes(scheduledTime)) {
    throw new Error("Completed automatic refresh slots cannot be rescheduled.");
  }
  const timeMatch = /^(\d{2}):(\d{2})$/u.exec(time);
  if (!timeMatch) throw new Error("Choose a valid time.");
  if (schedule.scheduledTimes.some((candidate) => candidate !== scheduledTime && localClockTime(candidate) === time)) {
    throw new Error("Another automatic refresh is already planned for that time.");
  }

  const dateParts = schedule.scheduleDate.split("-").map(Number);
  const year = dateParts[0];
  const month = dateParts[1];
  const day = dateParts[2];
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (
    !year ||
    !month ||
    !day ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    throw new Error("Choose a valid time.");
  }
  const replacement = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (localScheduleDate(replacement) !== schedule.scheduleDate) {
    throw new Error("That time is not available on today's local schedule.");
  }
  if (replacement.getTime() <= at.getTime()) {
    throw new Error("Choose a future time for the planned refresh.");
  }

  return {
    ...schedule,
    scheduledTimes: schedule.scheduledTimes
      .map((candidate) => (candidate === scheduledTime ? replacement.toISOString() : candidate))
      .sort(),
  };
}

export function exponentialNoodleRefreshRetryDelayMs(failureAttempts: number): number {
  return Math.min(
    NOODLE_REFRESH_FAILURE_MAX_RETRY_MS,
    NOODLE_REFRESH_FAILURE_BASE_RETRY_MS * 2 ** Math.max(0, failureAttempts),
  );
}

export function clearNoodleRefreshFailure(schedule: PersistedNoodleRefreshSchedule): PersistedNoodleRefreshSchedule {
  return {
    ...schedule,
    failureAttempts: 0,
    nextAttemptAt: null,
    lastError: null,
  };
}

export function noodleRefreshSchedulerStatus(
  schedule: PersistedNoodleRefreshSchedule,
  at: Date,
): NoodleRefreshSchedulerStatus {
  const nextRefreshAt = nextNoodleRefreshTime(schedule);
  const retryAt = schedule.nextAttemptAt ? Date.parse(schedule.nextAttemptAt) : null;
  const due = dueNoodleRefreshTimes(schedule, at).length > 0;
  const state: NoodleRefreshSchedulerStatus["state"] =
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
