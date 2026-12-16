// The automatic refresh schedule Noodle and Slurp store for each day, and how often their schedulers poll it.

export const REFRESH_SCHEDULE_VERSION = 1 as const;

export interface PersistedRefreshSchedule {
  version: typeof REFRESH_SCHEDULE_VERSION;
  scheduleDate: string;
  timezone: string;
  refreshesPerDay: number;
  scheduledTimes: string[];
  completedTimes: string[];
  successfulRefreshes: number;
  failureAttempts: number;
  nextAttemptAt: string | null;
  lastAutomaticRefreshAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
}

export type RandomSource = () => number;

export const SCHEDULER_INITIAL_DELAY_MS = 20_000;
export const SCHEDULER_MAX_POLL_MS = 60_000;
// Nothing is scheduled while automatic refresh is off, so the poll only needs to notice that the
// setting changed. A minute-by-minute wake for that costs battery on phone installs for nothing.
export const SCHEDULER_DISABLED_POLL_MS = 15 * 60_000;
export const SCHEDULER_CONFIGURATION_RETRY_MS = 15 * 60_000;
export const SCHEDULER_BUSY_RETRY_MS = 60_000;
export const SCHEDULER_CONFIGURATION_STATUS_CODES = new Set([400, 401, 403, 404, 405, 410, 422]);

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

function nullableIsoTimestamp(value: unknown): string | null {
  return isIsoTimestamp(value) ? value : null;
}

function integerInRange(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

function normalizedRandom(random: RandomSource): number {
  const value = random();
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(0.999_999, Math.max(0, value));
}

export function localScheduleDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function localScheduleTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "local";
}

export function generateRefreshTimes(
  date: Date,
  refreshesPerDay: number,
  random: RandomSource = Math.random,
): string[] {
  const count = Math.max(0, Math.min(24, Math.floor(refreshesPerDay)));
  if (count === 0) return [];

  const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  const windowSize = (dayEnd - dayStart) / count;

  return Array.from({ length: count }, (_, index) => {
    const windowStart = dayStart + windowSize * index;
    // Keep each refresh away from the exact window boundaries. This still feels
    // organic while preventing adjacent slots from clustering around one instant.
    const positionWithinWindow = 0.15 + normalizedRandom(random) * 0.7;
    return new Date(windowStart + windowSize * positionWithinWindow).toISOString();
  });
}

export function parsePersistedRefreshSchedule(value: unknown): PersistedRefreshSchedule | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== REFRESH_SCHEDULE_VERSION) return null;
  if (typeof record.scheduleDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(record.scheduleDate)) return null;
  if (typeof record.timezone !== "string" || !record.timezone) return null;
  const refreshesPerDay = integerInRange(record.refreshesPerDay, 0, 24);
  const successfulRefreshes = integerInRange(record.successfulRefreshes, 0, 24);
  const failureAttempts = integerInRange(record.failureAttempts, 0, 10_000);
  if (refreshesPerDay === null || successfulRefreshes === null || failureAttempts === null) return null;
  if (!Array.isArray(record.scheduledTimes) || !record.scheduledTimes.every(isIsoTimestamp)) return null;
  if (!Array.isArray(record.completedTimes) || !record.completedTimes.every(isIsoTimestamp)) return null;

  const scheduledTimes = Array.from(new Set(record.scheduledTimes)).sort();
  const scheduledSet = new Set(scheduledTimes);
  const completedTimes = Array.from(new Set(record.completedTimes))
    .filter((time) => scheduledSet.has(time))
    .sort();
  if (scheduledTimes.length !== refreshesPerDay) return null;

  return {
    version: REFRESH_SCHEDULE_VERSION,
    scheduleDate: record.scheduleDate,
    timezone: record.timezone,
    refreshesPerDay,
    scheduledTimes,
    completedTimes,
    successfulRefreshes: Math.min(successfulRefreshes, completedTimes.length),
    failureAttempts,
    nextAttemptAt: nullableIsoTimestamp(record.nextAttemptAt),
    lastAutomaticRefreshAt: nullableIsoTimestamp(record.lastAutomaticRefreshAt),
    lastAttemptAt: nullableIsoTimestamp(record.lastAttemptAt),
    lastError: typeof record.lastError === "string" && record.lastError ? record.lastError.slice(0, 500) : null,
  };
}

export function dueRefreshTimes(schedule: PersistedRefreshSchedule, at: Date): string[] {
  const completed = new Set(schedule.completedTimes);
  const now = at.getTime();
  return schedule.scheduledTimes.filter((time) => !completed.has(time) && Date.parse(time) <= now);
}

export function nextRefreshTime(schedule: PersistedRefreshSchedule): string | null {
  const completed = new Set(schedule.completedTimes);
  return schedule.scheduledTimes.find((time) => !completed.has(time)) ?? null;
}

export function markRefreshAttempt(schedule: PersistedRefreshSchedule, at: Date): PersistedRefreshSchedule {
  return {
    ...schedule,
    lastAttemptAt: at.toISOString(),
    nextAttemptAt: null,
  };
}

export function markRefreshSuccess(
  schedule: PersistedRefreshSchedule,
  consumedTimes: string[],
  at: Date,
): PersistedRefreshSchedule {
  const scheduled = new Set(schedule.scheduledTimes);
  const alreadyCompleted = new Set(schedule.completedTimes);
  const matchedTimes = consumedTimes.filter((time) => scheduled.has(time));
  const fallbackTime = schedule.scheduledTimes.find((time) => !alreadyCompleted.has(time));
  const completedTimes = Array.from(
    new Set([
      ...schedule.completedTimes,
      ...matchedTimes,
      ...(matchedTimes.length === 0 && fallbackTime ? [fallbackTime] : []),
    ]),
  ).sort();
  return {
    ...schedule,
    completedTimes,
    successfulRefreshes: Math.min(schedule.refreshesPerDay, schedule.successfulRefreshes + 1),
    failureAttempts: 0,
    nextAttemptAt: null,
    lastAutomaticRefreshAt: at.toISOString(),
    lastAttemptAt: at.toISOString(),
    lastError: null,
  };
}

export function markRefreshFailure(
  schedule: PersistedRefreshSchedule,
  error: string,
  at: Date,
  retryDelayMs: number,
): PersistedRefreshSchedule {
  return {
    ...schedule,
    failureAttempts: schedule.failureAttempts + 1,
    nextAttemptAt: new Date(at.getTime() + Math.max(1_000, retryDelayMs)).toISOString(),
    lastAttemptAt: at.toISOString(),
    lastError: error.slice(0, 500),
  };
}

export function nextSchedulerPollDelayMs(schedule: PersistedRefreshSchedule, at: Date): number {
  if (schedule.refreshesPerDay === 0) return SCHEDULER_DISABLED_POLL_MS;
  const now = at.getTime();
  const retryAt = schedule.nextAttemptAt ? Date.parse(schedule.nextAttemptAt) : Number.NaN;
  if (Number.isFinite(retryAt) && retryAt > now) {
    return Math.max(1_000, Math.min(SCHEDULER_MAX_POLL_MS, retryAt - now));
  }
  const nextRefreshAt = nextRefreshTime(schedule);
  if (!nextRefreshAt) return SCHEDULER_MAX_POLL_MS;
  return Math.max(1_000, Math.min(SCHEDULER_MAX_POLL_MS, Date.parse(nextRefreshAt) - now));
}
