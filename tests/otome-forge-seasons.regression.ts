// Otome Forge 0.6.5: seasonal banners (SH/wish.ts rotationSeason, S/wish/prompts.ts, S/wish/banners.ts). A month's
// first rotation, the one that starts on day 1–14, carries that month's theme on its three banners: P20 is told the
// month and theme (a world without the holiday takes its own version of it), the banner keeps it as `season`, and its
// view shows it, as an Echo too. The theme's earlier banners of the kind are named even once they are past the last
// twelve, so next year's October is not this year's again. Any other rotation's P20 prompt is byte for byte the one it
// was before: its digests were taken from the 0.6.3 builder before seasons were written, with 0.6.17's one change: the
// story is headed "THE STORY SO FAR", no longer "(what everyone knows)", since its overview now tells every love
// interest's own chapters too, titled private (#2039); and 0.6.22's (#2054): the shared writing rules say a love interest
// may be genuinely evil, that taming them is the point, that they keep whatever red lines they have, and that love does
// not make a monster good at once; Angst no longer sanitizes cruelty.
// 0.6.25 (#2061): the maintainer's own edit of the shared writing rules.
// 0.36.3: the shared writing rules no longer ask for what the protagonist feels in their body.
// 0.36.4 (#2384): the shared writing rules drop the dialogue rule (fragments, dodged questions).
// 0.36.9: the writing rules ask not to fall into patterns, so every prompt that carries them moved.
// 0.38.2: the writing rules and the pacing line are reworded for plainer speech, narration and plot, so every prompt
// that carries them moved.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { mock } from "node:test";
import type { Unit } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  LIMIT_DEFAULTS,
  defaultContent,
  type ContentSettings,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import * as wish from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import {
  bannerId,
  itemId,
  runDocTarget,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import {
  normalizeBanner,
  normalizeItem,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { readBanner } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/banners.ts";
import { bannerPlanMessages } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { CAST, HE, SHE, bible } from "./fixtures/otome-forge-story.ts";
import { KAI, MIR, SOL, rotationReplies, wishWorld } from "./fixtures/otome-forge-wish.ts";

/** Each month, its season and the cue P20 reads (Northern Hemisphere). */
const MONTHS: Array<[month: number, season: wish.Season, cue: string]> = [
  [1, "new-year", "January's seasonal banner. Theme: New Year, fresh starts in winter."],
  [2, "valentines-day", "February's seasonal banner. Theme: Valentine's Day."],
  [3, "white-day", "March's seasonal banner. Theme: White Day, the first days of spring."],
  [4, "cherry-blossoms", "April's seasonal banner. Theme: cherry blossoms, spring."],
  [5, "gardens-in-bloom", "May's seasonal banner. Theme: flowers and gardens in bloom."],
  [6, "june-bride", "June's seasonal banner. Theme: June bride, early summer."],
  [7, "summer-festival", "July's seasonal banner. Theme: summer festival, the beach."],
  [8, "summer-nights", "August's seasonal banner. Theme: summer nights, fireworks."],
  [9, "harvest-moon", "September's seasonal banner. Theme: harvest moon, moon festival."],
  [10, "halloween", "October's seasonal banner. Theme: Halloween."],
  [11, "autumn", "November's seasonal banner. Theme: autumn."],
  [12, "christmas", "December's seasonal banner. Theme: Christmas."],
];
const day = (year: number, month: number, date: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;

test("each month's first rotation carries that month's theme, and one that starts later in the month none", () => {
  assert.deepEqual(
    MONTHS.map(([, season]) => season),
    [...wish.SEASONS],
  );
  for (const [month, season] of MONTHS) {
    for (const date of [1, 7, 14])
      assert.equal(wish.rotationSeason(day(2027, month, date)), season, day(2027, month, date));
    for (const date of [15, 22, 28])
      assert.equal(wish.rotationSeason(day(2027, month, date)), null, day(2027, month, date));
  }
});

test("day 14 is the last seasonal start of a month and day 15 the first that is not", () => {
  assert.equal(wish.rotationSeason("2026-10-14"), "halloween");
  assert.equal(wish.rotationSeason("2026-10-15"), null);
  assert.equal(wish.rotationSeason("2026-10-31"), null);
  assert.equal(wish.rotationSeason("2026-11-01"), "autumn");
  assert.equal(wish.rotationSeason("2026-12-31"), null);
  assert.equal(wish.rotationSeason("2027-01-01"), "new-year");
  assert.equal(wish.rotationSeason("2028-02-14"), "valentines-day");
  assert.equal(wish.rotationSeason("2028-02-29"), null);
  for (const notADay of ["", "soon", "2026-10", "2026-10-5", "2026-13-01", "2026-02-30", "2026-10-00"]) {
    assert.equal(wish.rotationSeason(notADay), null, notADay);
  }
});

test("from any creation day, a story's rotations carry exactly one seasonal start a month, in that month's theme", () => {
  /** The month after `month` ("YYYY-MM"). */
  const next = (month: string) => wish.addDays(`${month}-01`, 31).slice(0, 7);
  // Fourteen creation days in a row (every offset a rotation can have from a month's start) and a leap day.
  const created = [...Array.from({ length: 14 }, (_, i) => wish.addDays("2026-10-18", i)), "2028-02-29"];
  for (const createdDay of created) {
    const rotations = 30; // 420 days: more than a year
    const starts = Array.from(
      { length: rotations },
      (_, rotation) => wish.rotationWindow(createdDay, rotation).startsDay,
    );
    const seasonal = starts.flatMap((startsDay) => {
      const season = wish.rotationSeason(startsDay);
      return season ? [{ month: startsDay.slice(0, 7), season }] : [];
    });
    // Every whole month the rotations span (after the first one's month, before the last one's): exactly one, in its
    // own month's theme. The first month has none when the story began after the 14th.
    let whole = 0;
    for (let month = next(starts[0]!.slice(0, 7)); month < starts.at(-1)!.slice(0, 7); month = next(month)) {
      const found = seasonal.filter((entry) => entry.month === month);
      assert.deepEqual(
        found.map((entry) => entry.season),
        [wish.SEASONS[Number(month.slice(5)) - 1]],
        `${createdDay}: ${month}`,
      );
      whole += 1;
    }
    assert.ok(whole >= 12, `${createdDay} spans a whole year (${whole} months)`);
    assert.equal(
      new Set(seasonal.map((entry) => entry.month)).size,
      seasonal.length,
      `${createdDay}: never two a month`,
    );
  }
});

// ── P20 ──

function planInput(kind: wish.BannerKind, content: ContentSettings = defaultContent()) {
  const world = normalizeWorld({
    title: "The Lantern Court",
    premise: "Someone is putting out the harbour's lanterns.",
    setting: "A harbour city lit by lanterns that must never go out.",
    content,
    connections: { narration: "conn-text" },
  });
  const units: Unit[] = CAST.map((li) => ({
    ...normalizeUnit({}),
    id: li.id,
    name: li.name,
    pronouns: HE,
    bible: bible(),
  }));
  return {
    kind,
    world,
    player: { ...normalizePlayer({}), name: "Ines", pronouns: SHE },
    units,
    state: normalizeState({}),
    featured: units[0]!,
    ...(kind === "my-wardrobe" ? { partnerLook: { name: "Tide", outfitLine: "navy coat", title: "Tide" } } : {}),
    earlierTitles: ["Lantern Vigil"],
    memory: "The lanterns on the quay went dark.",
  };
}

const digest = (messages: Array<{ role: string; content: string }>) =>
  createHash("sha256")
    .update(messages.map((message) => `${message.role}:${message.content}`).join("\n\u0000\n"))
    .digest("hex")
    .slice(0, 16);

/** Taken from the 0.6.3 builder, before seasons; 0.18.1's canon writing rule ("characters") moved them. */
// 2026-11-10: betweenYou's slow burn holds back love, not attraction, and carries the affection level, so these moved.
// 0.23.0: the affection line reads "of 20" (the bond ranks), so these moved again.
// 0.26.0: the writing rules ask for plain prose and dialogue in each speaker's own register, so these moved again.
// 0.33.3: the writing rules add the maintainer's lines on narration, spoken dialogue and echoing, so these moved.
// 2026-11-14 (#2303): the wardrobe banners ask for three 3★ looks and three Snapshots, so theirs moved; Memories is
// unchanged, and the Dates banner's is new.
// 2026-11-23: the affection line asks for tension, then smaller intimate scenes past level 10, so these moved.
// 2026-11-23 (dialogue): spoken lines run like real conversation, narration goes in whole sentences in order, the
// protagonist may be silly or wrong, faces contradict words only now and then, and the built-in sentence patterns are
// banned in narration only, so every prompt with them moved.
// 2026-11-27 (#2513): whole sentences are narration's alone, speech is said on the spot, two stiff patterns are banned
// everywhere and flourishes of speech join the tells, so every prompt with the writing rules or the spoken-line rule moved.
// 2026-11-28 (#2521): the writing rules' voice line is the maintainer's paragraph on distinct, natural voices, and the
// spoken-line rule loses the clause it covers, so every prompt with the writing rules or the spoken-line rule moved.
// 2026-11-29 (0.49.4): the voice line is back to how people's lives make them speak, with a sentence on clever people,
// and the spoken-line rule gets its clause back, so the same prompts moved again.
// #2542: every banner's plan also writes one piece for her home (the `home` field and its rule: a wallpaper on
// Memories, a furniture piece on the others), so all four moved.
// 2026-12-05 (0.58.3, #2629): the writing rules say an open grievance shows in how its holder treats the other, so all
// four moved.
// 2026-12-11 (0.73.2, #2720): the writing rules gain the maintainer's line on people's motives, so all four moved.
// 2026-12-12 (0.74.2, #2726): the affection line says it never caps a scene, so all four moved.
// 2026-12-12 (0.76.0, #2735): story prompts open with the writer's role and the content contract's school-role sentence allows a university student, so all four moved.
const BEFORE_SEASONS: Record<wish.RotationKind, string> = {
  memories: "0f2e97609eabcd9c",
  "his-wardrobe": "f3d8d82d44d7ffd4",
  "my-wardrobe": "64c6bd900d217a31",
  dates: "34ef6a5110e31628",
};

test("#2584: the welcome banner's P20 carries its own paragraph, shape and task, and none of a rotation's own lines", () => {
  // As S/wish/banners.ts asks for it: no earlier titles, no partner look, no season.
  const messages = (content?: ContentSettings) =>
    bannerPlanMessages({ ...planInput("welcome", content), earlierTitles: [] });
  const [system, user] = messages();
  const has = (text: string) => assert.ok(system!.content.includes(text), text);
  has(
    "WELCOME: a small banner that celebrates Kai joining the story as a new love interest; everything on it is Kai's. The 5★s are a Memory of Kai (a key image, a 3–5 scene Character Story and one voiced line, all written later from your premise) and a complete new look for Kai; the 4★s are a one-scene Moment with Kai and another complete look for Kai; each of the 2 3★ looks is an everyday look for Kai.",
  );
  has(
    '{"featured": {"title": "<title>", "premise": "<2–3 sentences>", "cgBrief": "<English, 1–4 sentences>", "cgCast": [',
  );
  has('"moment": {"title": "<title>", "premise": "<1–2 sentences>"}, "look4": {"title": "<title>", "look": ');
  has('- Exactly 2 entries in "looks" and 2 in "snapshots". Use the love interest ids given below for "li".');
  has(
    "- Snapshots: 2–3 sentences each, a small everyday moment between one love interest and the protagonist, in the third person. Every one is with Kai. Each one stays within what that love interest has seen or been told.",
  );
  has("IMAGE TAGS every outfit line and key image brief must fit: ");
  assert.match(user!.content, /\n\nPlan the welcome banner for Kai\. Keep to the CONTENT CONTRACT above, silently\.$/);
  assert.doesNotMatch(user!.content, /EARLIER BANNERS|SEASON:|LOOK THIS PAIRS WITH/);
  // No piece for her home, no 4★ list, no spread across the cast; and at any Heat, no Heat span and no 4★ brief.
  for (const heat of ["sfw", "fade", "explicit"] as const) {
    const [rules] = messages({ ...defaultContent(), heat });
    assert.doesNotMatch(
      rules!.content,
      /- home:|"home"|"four"|Spread them across the cast|Premises span the Heat|Each 4★'s cgBrief|4★ brief/,
      heat,
    );
  }
});

test("a rotation that is not seasonal sends the P20 prompt it sent before seasons", () => {
  for (const kind of wish.ROTATION_KINDS) {
    assert.equal(digest(bannerPlanMessages(planInput(kind))), BEFORE_SEASONS[kind], kind);
    assert.equal(digest(bannerPlanMessages({ ...planInput(kind), season: null })), BEFORE_SEASONS[kind], kind);
  }
});

test("a seasonal rotation's P20 plans every item on the month's theme, in the world's own version of it", () => {
  const explicit: ContentSettings = { ...defaultContent(), heat: "explicit", limits: { ...LIMIT_DEFAULTS.angst } };
  for (const content of [defaultContent(), explicit]) {
    for (const kind of wish.ROTATION_KINDS) {
      const plain = bannerPlanMessages(planInput(kind, content));
      const seasonal = bannerPlanMessages({
        ...planInput(kind, content),
        season: { id: "halloween", earlierTitles: ["Masks on the Quay"] },
      });
      const user = seasonal[1]!.content;
      assert.ok(user.includes("SEASON: this rotation is October's seasonal banner. Theme: Halloween."), kind);
      assert.ok(user.includes("Every title, premise, look and Snapshot follows the theme."), kind);
      assert.ok(
        user.includes(
          "A story set in the real world has the holiday or custom itself; a world without it has its own version (a winter festival of gifts and lights in place of Christmas, a night of masks and spirits in place of Halloween).",
        ),
        kind,
      );
      // Last October's banner is named however far back it is; the last twelve are listed as before.
      assert.ok(user.includes("EARLIER OCTOBER BANNERS OF THIS KIND (do not repeat): Masks on the Quay"), kind);
      assert.ok(user.includes("EARLIER BANNERS OF THIS KIND (do not repeat): Lantern Vigil"), kind);
      assert.ok(user.endsWith(plain[1]!.content.split("\n\n").at(-1)!), "the task stays last");
      // The rules, the Heat and the content contracts are the ones every banner gets: the season adds no rule of its own.
      assert.equal(seasonal[0]!.content, plain[0]!.content, `${kind}: the system message is unchanged`);
      assert.equal(user.replace(/\n\nSEASON: [^]*?(?=\n\nPlan the )/, ""), plain[1]!.content, kind);
    }
  }
  for (const [, season, cue] of MONTHS) {
    const [, user] = bannerPlanMessages({ ...planInput("memories"), season: { id: season, earlierTitles: [] } });
    assert.ok(user!.content.includes(cue), season);
    assert.doesNotMatch(user!.content, /EARLIER [A-Z]+ BANNERS OF THIS KIND/, "no earlier seasonal banners, no line");
  }
});

// ── Wish open ──

/** Sets the world's creation time. */
const createdOn = (t: Awaited<ReturnType<typeof wishWorld>>, createdAt: string) =>
  t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({ ...world, createdAt }));

/** A Memories banner of `rotation`, written straight into the store with its 5★ (all P20 reads of an earlier one). */
async function seedMemories(t: Awaited<ReturnType<typeof wishWorld>>, rotation: number, createdDay: string) {
  const key = wish.bannerKey("memories", rotation);
  const five = normalizeItem({ id: `${key}-f`, kind: "memory5", banner: key, li: KAI, title: `Seeded ${rotation}` });
  await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, five.id)), normalizeItem, () => five);
  await t.store.mutateDoc(runDocTarget("banner", bannerId(t.runId, key)), normalizeBanner, () =>
    normalizeBanner({
      key,
      kind: "memories",
      rotation,
      ...wish.rotationWindow(createdDay, rotation),
      featuredLi: KAI,
      items: {
        five: [five.id],
        four: [1, 2, 3].map((n) => `${key}-a${n}`),
        three: [1, 2, 3, 4, 5, 6].map((n) => `${key}-s${n}`),
      },
    }),
  );
}

test("Wish open plans a month's first rotation on its theme and keeps it; the next one that month is the planner's choice", async () => {
  let now = Date.parse("2026-10-05T12:00:00.000Z");
  mock.method(Date, "now", () => now);
  try {
    const t = await wishWorld({
      runKey: "r-m4seas01-aaaaaa",
      images: { connectionId: null },
      replies: [...rotationReplies(KAI), ...rotationReplies(MIR, " II"), ...rotationReplies(SOL, " III")],
    });
    await createdOn(t, "2026-10-05T09:00:00.000Z");
    const user = (call: number) => t.calls[call]!.messages[1]!.content as string;

    // Rotation 0 starts on October 5th: all four banners are Halloween's.
    const october = (await t.call("POST", "/runs/:run/wish/open")).body.wish as wish.WishView;
    assert.deepEqual(october.rotation, { number: 0, startsDay: "2026-10-05", endsDay: "2026-10-18" });
    assert.deepEqual(
      october.banners.map((banner) => [banner.key, banner.season]),
      [
        ["memories-0", "halloween"],
        ["his-wardrobe-0", "halloween"],
        ["my-wardrobe-0", "halloween"],
        ["dates-0", "halloween"],
      ],
    );
    assert.equal(t.calls.length, 4);
    for (const call of [0, 1, 2, 3]) {
      assert.ok(
        user(call).includes("SEASON: this rotation is October's seasonal banner. Theme: Halloween."),
        `${call}`,
      );
    }
    assert.equal((await readBanner(t.store, t.runId, "his-wardrobe-0"))?.season, "halloween", "the banner keeps it");

    // Rotation 1 starts on October 19th: the planner's own choice, and rotation 0 keeps its badge in Echoes.
    now = Date.parse("2026-10-19T12:00:00.000Z");
    const later = (await t.call("POST", "/runs/:run/wish/open")).body.wish as wish.WishView;
    assert.deepEqual(
      later.banners.map((banner) => [banner.key, "season" in banner]),
      [
        ["memories-1", false],
        ["his-wardrobe-1", false],
        ["my-wardrobe-1", false],
        ["dates-1", false],
      ],
    );
    assert.deepEqual(
      later.echoes.map((banner) => [banner.key, banner.season]),
      [
        ["dates-0", "halloween"],
        ["my-wardrobe-0", "halloween"],
        ["his-wardrobe-0", "halloween"],
        ["memories-0", "halloween"],
      ],
    );
    assert.equal(t.calls.length, 8);
    for (const call of [4, 5, 6, 7]) assert.doesNotMatch(user(call), /SEASON:|EARLIER [A-Z]+ BANNERS/, `${call}`);
    assert.equal((await readBanner(t.store, t.runId, "memories-1"))?.season, undefined);

    // A year on (rotation 26 starts on October 4th, 2027), twelve later Memories banners have pushed last October's
    // past the last twelve titles; it is still named as an earlier October banner, so the plan does not repeat it.
    for (let rotation = 2; rotation <= 13; rotation += 1) await seedMemories(t, rotation, "2026-10-05");
    now = Date.parse("2027-10-04T12:00:00.000Z");
    const nextYear = (await t.call("POST", "/runs/:run/wish/open")).body.wish as wish.WishView;
    assert.deepEqual(
      nextYear.banners.map((banner) => [banner.key, banner.season]),
      [
        ["memories-26", "halloween"],
        ["his-wardrobe-26", "halloween"],
        ["my-wardrobe-26", "halloween"],
        ["dates-26", "halloween"],
      ],
    );
    const memories = user(8);
    const earlier = memories.split("\n").find((line) => line.startsWith("EARLIER BANNERS OF THIS KIND"))!;
    assert.ok(!earlier.includes("Lantern Vigil"), "last October's title is past the last twelve");
    assert.ok(memories.includes("EARLIER OCTOBER BANNERS OF THIS KIND (do not repeat): Lantern Vigil\n"), memories);
    assert.ok(user(9).includes("EARLIER OCTOBER BANNERS OF THIS KIND (do not repeat): Harbour Night\n"));
    assert.ok(user(11).includes("EARLIER OCTOBER BANNERS OF THIS KIND (do not repeat): Lantern Regatta\n"));
  } finally {
    mock.restoreAll();
  }
});
