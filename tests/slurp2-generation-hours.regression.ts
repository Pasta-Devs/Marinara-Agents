import { slurp2Source } from "./slurp2-source";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  slpGenerationHoursOpen,
  slpGenerationHoursSchema,
} from "../packages/slurp2/src/engine/packages/shared/src/slp/slp-generation-hours.ts";
import {
  setSlpGenerationHours,
  slpAutomaticGenerationAllowed,
  withSlpAutomaticGeneration,
} from "../packages/slurp2/src/engine/packages/server/src/slp/base/model/slp-generation-hours.ts";
import { slpWithProviderRetry } from "../packages/slurp2/src/engine/packages/server/src/slp/base/model/slp-provider-retry.ts";
import { generateSlpImageWithRetry } from "../packages/slurp2/src/engine/packages/server/src/slp/base/media/slp-image-retry.ts";
import {
  runSlurpAutoPostPollOperations,
  slpCreatorResumePublishTime,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-autopost-poll.ts";
const overnight = { start: "22:00", end: "06:00" };
const morning = { start: "05:30", end: "07:00" };
const at = (hours: number, minutes = 0) => new Date(2026, 11, 1, hours, minutes);

test("settings validate and support overnight and overlapping ranges", () => {
  const hours = { enabled: true, ranges: [overnight, morning] };
  const saved = slpGenerationHoursSchema.parse(JSON.parse(JSON.stringify(hours)));
  assert.deepEqual(saved, hours);
  assert.equal(slpGenerationHoursOpen({ ...hours, enabled: false }, at(12)), true);
  for (const ranges of [
    [],
    Array.from({ length: 6 }, () => overnight),
    [{ start: "24:00", end: "06:00" }],
    [{ start: "06:00", end: "06:00" }],
  ]) {
    assert.equal(slpGenerationHoursSchema.safeParse({ enabled: true, ranges }).success, false);
  }
  assert.equal(slpGenerationHoursOpen(hours, at(21, 59)), false);
  assert.equal(slpGenerationHoursOpen(hours, at(22)), true);
  assert.equal(slpGenerationHoursOpen(hours, at(0)), true);
  assert.equal(slpGenerationHoursOpen(hours, at(6)), true);
  assert.equal(slpGenerationHoursOpen(hours, at(7)), false);
});

test("in-flight generation finishes and the next automatic text or image call waits", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(5, 59) });
  setSlpGenerationHours({ enabled: true, ranges: [overnight] });
  let textCalls = 0;
  let imageCalls = 0;
  const provider = slpWithProviderRetry({
    async chatComplete() {
      textCalls += 1;
      await Promise.resolve();
      t.mock.timers.setTime(at(6).getTime());
      return "written";
    },
  });
  const image = () => generateSlpImageWithRetry(async () => ++imageCalls);

  await withSlpAutomaticGeneration(async () => {
    assert.equal(await provider.chatComplete(), "written");
    assert.equal(slpAutomaticGenerationAllowed(), false);
    await assert.rejects(provider.chatComplete(), { name: "SlpGenerationHoursClosedError" });
    await assert.rejects(image(), { name: "SlpGenerationHoursClosedError" });
  });
  assert.equal(textCalls, 1);
  assert.equal(imageCalls, 0);
  assert.equal(await provider.chatComplete(), "written");
  assert.equal(await image(), 1);
});

test("a provider retry rechecks the window after waiting", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(5, 59) });
  setSlpGenerationHours({ enabled: true, ranges: [overnight] });
  let calls = 0;
  const provider = slpWithProviderRetry(
    {
      async chatComplete() {
        calls++;
        throw new Error("Too many requests");
      },
    },
    { delaysMs: [1], sleep: async () => t.mock.timers.setTime(at(6).getTime()) },
  );
  await withSlpAutomaticGeneration(async () => {
    await assert.rejects(provider.chatComplete(), { name: "SlpGenerationHoursClosedError" });
  });
  assert.equal(calls, 1);
});

test("closed hours leave publication running and only admit the next eligible reserve fill", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(12) });
  setSlpGenerationHours({ enabled: true, ranges: [overnight] });
  for (const mode of ["pre_generate", "on_demand"] as const) {
    t.mock.timers.setTime(at(12).getTime());
    let ready = 1;
    let pending = true;
    const run = () =>
      withSlpAutomaticGeneration(() =>
        runSlurpAutoPostPollOperations({
          reconcile: async () => {},
          publishDue: async () => {
            const published = ready;
            ready = 0;
            return published;
          },
          prepare: async () => {
            if (!slpAutomaticGenerationAllowed() || !pending) return "holding";
            pending = false;
            ready++;
            return "prepared";
          },
          generationMode: async () => mode,
        }),
      );
    assert.deepEqual(await run(), { published: 1, reserve: "holding" });
    t.mock.timers.setTime(at(22).getTime());
    assert.deepEqual(await run(), { published: 1, reserve: "prepared" });
    assert.deepEqual(await run(), { published: 0, reserve: "holding" });
  }
});

test("production reserve checks hours before preparation and preserves a due on-demand slot", () => {
  const operation = slurp2Source(
    "packages/slurp2/src/engine/packages/server/src/slp/features/feed/reserve/slp-reserve-operation.ts",
  );
  const storage = slurp2Source(
    "packages/slurp2/src/engine/packages/server/src/slp/data/feed/reserve/slp-reserve-storage-2.ts",
  );
  assert.match(
    operation,
    /autoPostGenerationMode === "pre_generate" && !slpAutomaticGenerationAllowed\(\)\) return "holding"/u,
  );
  assert.match(
    operation,
    /if \(!slpAutomaticGenerationAllowed\(\)\) return "holding";[\s\S]*?await generateCreatorPost/u,
  );
  assert.match(
    storage,
    /settings\.generationHours\.enabled && settings\.autoPostGenerationMode === "on_demand"[\s\S]*?\.slice\(1\)/u,
  );
  assert.match(
    operation,
    /expectedPublishAt: selectedPublishAt,\s*publishAt:\s*limitedOnDemand && Date\.parse\(selectedPublishAt\) <= staleBefore\(completedAt\)/u,
  );
});

test("overdue Creator posts respect night quiet at their replacement time", () => {
  assert.equal(slpCreatorResumePublishTime(at(22), true).getTime(), at(22).getTime());
  assert.equal(slpCreatorResumePublishTime(at(23), true).getTime(), new Date(2026, 11, 2, 7).getTime());
  assert.equal(slpCreatorResumePublishTime(at(2), true).getTime(), at(7).getTime());
  assert.equal(slpCreatorResumePublishTime(at(2), false).getTime(), at(2).getTime());
});
