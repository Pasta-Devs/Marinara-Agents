import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import * as refreshSchedule from "@social-kit/refresh-schedule";
import {
  dueNoodleRefreshTimes,
  exponentialNoodleRefreshRetryDelayMs,
  markNoodleRefreshAttempt,
  markNoodleRefreshFailure,
  markNoodleRefreshSuccess,
  parsePersistedNoodleRefreshSchedule,
  reconcileNoodleRefreshSchedule,
  type PersistedNoodleRefreshSchedule,
} from "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-refresh-schedule";

const failedAt = new Date("2026-08-26T23:55:00.000Z");
const retryAt = new Date("2026-08-27T00:35:00.000Z");
const failed: PersistedNoodleRefreshSchedule = {
  version: 1,
  scheduleDate: "2026-08-26",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "local",
  refreshesPerDay: 2,
  scheduledTimes: ["2026-08-26T08:00:00.000Z", "2026-08-26T20:00:00.000Z"],
  completedTimes: [],
  successfulRefreshes: 0,
  failureAttempts: 4,
  nextAttemptAt: retryAt.toISOString(),
  lastAutomaticRefreshAt: null,
  lastAttemptAt: failedAt.toISOString(),
  lastError: "Provider unavailable",
};

const restored = parsePersistedNoodleRefreshSchedule(JSON.parse(JSON.stringify(failed)));
assert.ok(restored);
const nextDay = reconcileNoodleRefreshSchedule(restored, 2, new Date("2026-08-27T00:05:00.000Z"), () => 0.5);
assert.equal(nextDay.failureAttempts, 4, "restart reconciliation must preserve consecutive failures");
assert.equal(nextDay.nextAttemptAt, retryAt.toISOString(), "restart reconciliation must preserve the retry time");
assert.equal(nextDay.lastError, "Provider unavailable");

assert.deepEqual(
  [0, 1, 2, 3, 4, 20].map(exponentialNoodleRefreshRetryDelayMs),
  [5, 10, 20, 40, 60, 60].map((minutes) => minutes * 60_000),
  "provider retry delay must increase exponentially and stop at one hour",
);
const repeatedFailure = markNoodleRefreshFailure(
  nextDay,
  "Provider still unavailable",
  retryAt,
  exponentialNoodleRefreshRetryDelayMs(nextDay.failureAttempts),
);
assert.equal(repeatedFailure.failureAttempts, 5);
assert.equal(repeatedFailure.nextAttemptAt, "2026-08-27T01:35:00.000Z");

const disabled = reconcileNoodleRefreshSchedule(repeatedFailure, 0, retryAt, () => 0.5);
assert.equal(disabled.failureAttempts, 0);
assert.equal(disabled.nextAttemptAt, null);
assert.equal(disabled.lastError, null);
const staleDisabled = reconcileNoodleRefreshSchedule(
  { ...disabled, ...repeatedFailure, refreshesPerDay: 0, scheduledTimes: [] },
  0,
  retryAt,
);
assert.equal(staleDisabled.failureAttempts, 0, "an existing disabled schedule must clear stale failures");
assert.equal(staleDisabled.nextAttemptAt, null);
assert.equal(staleDisabled.lastError, null);

const succeeded = markNoodleRefreshSuccess(repeatedFailure, [], retryAt);
assert.equal(succeeded.failureAttempts, 0);
assert.equal(succeeded.nextAttemptAt, null);
assert.equal(succeeded.lastError, null);

async function main() {
  const schedulerSource = await readFile(
    new URL(
      "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-refresh-scheduler.service.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(schedulerSource, /await active\?\.catch\(\(\) => \{\}\)/u, "scheduler shutdown must await active work");

  // The scheduler as written calls the /refresh route's handler directly, with the automatic-refresh header and a
  // JSON body, and keeps the answer's status: a 409 waits the busy delay, a 200 completes the due time.
  const asModule = (source: string) =>
    stripTypeScriptTypes(source)
      .replace(/^import [\s\S]*?;\n/gmu, "")
      .replace(/^export /gmu, "");
  const scheduler = asModule(schedulerSource);
  const dueSchedule = () => {
    const due = new Date(Date.now() - 60_000).toISOString();
    const schedule: PersistedNoodleRefreshSchedule = {
      ...failed,
      scheduleDate: refreshSchedule.localScheduleDate(new Date()),
      refreshesPerDay: 1,
      scheduledTimes: [due],
      failureAttempts: 0,
      nextAttemptAt: null,
      lastError: null,
    };
    return { due, schedule };
  };
  // What the scheduler imports, with storage that keeps one schedule and the given timers.
  const schedulerGlobals = (
    store: { schedule: PersistedNoodleRefreshSchedule },
    timers: Pick<typeof globalThis, "setTimeout" | "clearTimeout">,
  ) => ({
    Request,
    ...timers,
    logger: { info() {}, warn() {}, debug() {}, error() {} },
    createNoodleStorage: () => ({
      getSettings: async () => ({ refreshesPerDay: 1, generationConnectionId: "connection" }),
      ensureRefreshSchedule: async () => store.schedule,
      saveRefreshSchedule: async (schedule: PersistedNoodleRefreshSchedule) => {
        store.schedule = schedule;
      },
    }),
    AUTOMATIC_GENERATION_HEADER: "x-marinara-automatic-generation",
    dueNoodleRefreshTimes,
    exponentialNoodleRefreshRetryDelayMs,
    markNoodleRefreshAttempt,
    markNoodleRefreshFailure,
    markNoodleRefreshSuccess,
    NOODLE_SCHEDULER_BUSY_RETRY_MS: refreshSchedule.SCHEDULER_BUSY_RETRY_MS,
    NOODLE_SCHEDULER_CONFIGURATION_RETRY_MS: refreshSchedule.SCHEDULER_CONFIGURATION_RETRY_MS,
    NOODLE_SCHEDULER_CONFIGURATION_STATUS_CODES: refreshSchedule.SCHEDULER_CONFIGURATION_STATUS_CODES,
    NOODLE_SCHEDULER_INITIAL_DELAY_MS: refreshSchedule.SCHEDULER_INITIAL_DELAY_MS,
    NOODLE_SCHEDULER_MAX_POLL_MS: refreshSchedule.SCHEDULER_MAX_POLL_MS,
    nextNoodleSchedulerPollDelayMs: refreshSchedule.nextSchedulerPollDelayMs,
  });
  const runOnce = async (answer: Response) => {
    const { due, schedule } = dueSchedule();
    const store = { schedule };
    const requests: Request[] = [];
    const timers: Array<() => void> = [];
    const fakeTimers = {
      setTimeout: (callback: () => void) => {
        timers.push(callback);
        return { unref() {} };
      },
      clearTimeout() {},
    } as unknown as Pick<typeof globalThis, "setTimeout" | "clearTimeout">;
    const { startNoodleRefreshScheduler } = runInNewContext(
      `${scheduler}\n({ startNoodleRefreshScheduler });`,
      schedulerGlobals(store, fakeTimers),
    );
    // Only the storage: the scheduler stops through Noodle's cleanup, not through a hook on the web server.
    const running = startNoodleRefreshScheduler({ db: {} }, (request: Request) => {
      requests.push(request);
      return answer;
    });
    assert.equal(timers.length, 1, "the scheduler must schedule its first poll");
    timers[0]!();
    await running.stop();
    assert.equal(timers.length, 1, "a stopped scheduler must not schedule another poll");
    assert.equal(requests.length, 1);
    const [request] = requests;
    assert.equal(request!.method, "POST");
    assert.equal(new URL(request!.url).pathname, "/api/noodle/refresh");
    assert.equal(request!.headers.get("x-marinara-automatic-generation"), "1");
    assert.deepEqual(await request!.json(), { mode: "public" });
    return { stored: store.schedule, due };
  };

  const busyAt = Date.now();
  const busy = await runOnce(
    Response.json({ error: "A Noodle timeline refresh is already running." }, { status: 409 }),
  );
  assert.equal(busy.stored.lastError, "A Noodle timeline refresh is already running.");
  assert.deepEqual(busy.stored.completedTimes, []);
  const busyRetry = Date.parse(busy.stored.nextAttemptAt ?? "") - busyAt;
  assert.ok(
    busyRetry >= refreshSchedule.SCHEDULER_BUSY_RETRY_MS && busyRetry < refreshSchedule.SCHEDULER_BUSY_RETRY_MS + 5_000,
    "a refresh that is already running must wait the busy delay, not the provider backoff",
  );
  const done = await runOnce(Response.json({ bootstrap: {} }));
  assert.deepEqual(done.stored.completedTimes, [done.due]);
  assert.equal(done.stored.lastError, null);

  // Noodle's server entry as written: a scheduled refresh reaches the /refresh route's handler, and turning Noodle off
  // leaves no poll waiting.
  const entrySource = await readFile(
    new URL("../packages/noodle/src/engine/packages/server/src/services/noodle/server-entry.ts", import.meta.url),
    "utf8",
  );
  const waiting = new Set<{ run: () => void }>();
  const entryTimers = {
    setTimeout: (run: () => void) => {
      const handle = { run, unref() {} };
      waiting.add(handle);
      return handle;
    },
    clearTimeout: (handle: { run: () => void }) => waiting.delete(handle),
  } as unknown as Pick<typeof globalThis, "setTimeout" | "clearTimeout">;
  const routeCalls: Array<{ method: string; path: string; params: unknown; body: unknown }> = [];
  const { activate, selfCheck } = runInNewContext(
    `${scheduler}\n${asModule(entrySource)}\n({ activate, selfCheck });`,
    {
      ...schedulerGlobals({ schedule: dueSchedule().schedule }, entryTimers),
      noodleRoutes: () => [
        {
          method: "POST",
          path: "/refresh",
          async handler(request: Request, context: { params: unknown }) {
            routeCalls.push({
              method: request.method,
              path: new URL(request.url).pathname,
              params: structuredClone(context.params),
              body: await request.json(),
            });
            return Response.json({ bootstrap: {} });
          },
        },
      ],
      bindNoodleMedia: () => () => {},
      buildRecentSocialMediaActivityBlock: async () => null,
    },
  );
  const deactivate = await activate({
    app: { db: {} },
    api: { registerRoutes: async () => () => {}, media: {}, registerService: () => () => {} },
  });
  await selfCheck();
  assert.equal(waiting.size, 1, "activation must schedule the first poll");
  const [first] = waiting;
  waiting.delete(first!);
  first!.run();
  for (let turn = 0; turn < 50 && waiting.size === 0; turn += 1) await new Promise((done) => setImmediate(done));
  assert.deepEqual(routeCalls, [{ method: "POST", path: "/api/noodle/refresh", params: {}, body: { mode: "public" } }]);
  assert.equal(waiting.size, 1, "the scheduler must wait for its next poll");
  await deactivate();
  assert.equal(waiting.size, 0, "turning Noodle off must stop its refresh scheduler");
  await assert.rejects(selfCheck(), /did not activate/u);

  console.info("Noodle durable refresh backoff regressions passed.");
}

void main();
