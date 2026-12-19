// Otome Hearth: banners (S/wish/banners.ts, S/wish/prompts.ts, S/routes/wish.ts). The 14-day rotation is created
// only on Wish open (a read creates nothing), once even under concurrent opens, featuring the love interest featured
// least recently; past banners stay as Echoes; a pull succeeds with a model that throws if called; P20 keeps the
// knowledge boundary and only shared canon; banner art paints once under the image settings (Ask before painting,
// prompt review, no connection); a kind that fails is reported and retried on the next open; a Cancel stops the open; a
// run deleted meanwhile gets nothing back; owned Snapshots are private memory sources of their love interest. #2627:
// with one love interest, His Wardrobe's 4★s are more looks for him; a larger cast's prompt keeps its words.
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createForgeStoryCancellation } from "@forge-kit/story-cancel-server.mjs";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import type { Unit } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import * as wish from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import {
  OWED_POLL_FOR_MS,
  OWED_POLL_MS,
  owedWelcomePoll,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/wish-poll.ts";
import {
  addOutfit,
  itemArtPrompt,
  paintItemNow,
  queueItemArt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/outfits.ts";
import { paintSlot } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import {
  bannerId,
  itemId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { createOtomeMemory } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/memory.ts";
import { readMemorySources } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/sources.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import {
  normalizeBanner,
  normalizeItem,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { enforceContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  bannerPlanMessages,
  memoryArtBrief,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  paintBannerArtNow,
  readBanner,
  readItem,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/banners.ts";
import {
  WelcomePlanSchema,
  normalizeBannerPlan,
  normalizeWelcomePlan,
  type BannerPlan,
  type WelcomePlan,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/replies.ts";
import { pullWish } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/pull.ts";
import { setImages, until } from "./fixtures/otome-forge-art.ts";
import { AGE_WORDS } from "./fixtures/otome-forge-fakes.ts";
import { bible } from "./fixtures/otome-forge-story.ts";
import {
  KAI,
  MIR,
  SOL,
  ageWorld,
  bannerHistory,
  bannerReply,
  rotationPlan,
  rotationReplies,
  welcomeReply,
  wishRoutes,
  wishWorld,
} from "./fixtures/otome-forge-wish.ts";

const NO_IMAGES = { connectionId: null };
/** Lets every paint queued on the fixture's image connection finish. */
const paintsDone = () => paintSlot("conn-image", async () => undefined);

test("a rotation is floor(days since the world was created / 14), with its first and last day", () => {
  assert.equal(wish.rotationOf("2026-10-01", "2026-10-01"), 0);
  assert.equal(wish.rotationOf("2026-10-01", "2026-10-14"), 0);
  assert.equal(wish.rotationOf("2026-10-01", "2026-10-15"), 1);
  assert.equal(wish.rotationOf("2026-10-01", "2026-12-23"), 5);
  assert.equal(wish.rotationOf("2026-10-01", "2026-12-24"), 6);
  assert.equal(wish.rotationOf("2026-10-01", "2026-09-01"), 0, "a clock behind the creation day stays on the first");
  assert.equal(wish.rotationOf("", "2026-10-15"), 0);
  assert.deepEqual(wish.rotationWindow("2026-10-01", 1), { startsDay: "2026-10-15", endsDay: "2026-10-28" });
  assert.deepEqual(wish.parseBannerKey("his-wardrobe-12"), { kind: "his-wardrobe", rotation: 12 });
  assert.equal(wish.parseBannerKey("his-wardrobe-01"), null);
  assert.ok(wish.isItemId("my-wardrobe-3-s6"));
  assert.ok(!wish.isItemId("my-wardrobe-3-s7"));
  // #2303: the Dates banner and a wardrobe banner's 3★ looks; a wardrobe look stays in the Wardrobe, a date in the Album.
  assert.deepEqual(wish.parseBannerKey("dates-4"), { kind: "dates", rotation: 4 });
  assert.ok(wish.isItemId("dates-4-f") && wish.isItemId("his-wardrobe-2-l3") && !wish.isItemId("his-wardrobe-2-l4"));
  assert.equal(wish.bannerKeyOfItem("my-wardrobe-2-l1"), "my-wardrobe-2");
  assert.deepEqual(["his-wardrobe-2-l1", "my-wardrobe-2-s1", "dates-2-f", "dates-2-a1"].map(wish.collectionOf), [
    "wardrobe",
    "album",
    "album",
    "album",
  ]);
});

test("#2584: a welcome banner is live for its own 14 days and while it is the newest, and its items take the new slots", () => {
  assert.equal(wish.welcomeBannerKey(2), "welcome-2");
  assert.deepEqual(wish.parseBannerKey("welcome-2"), { kind: "welcome", rotation: 2 });
  assert.deepEqual(wish.welcomeWindow("2026-12-02"), { startsDay: "2026-12-02", endsDay: "2026-12-15" });
  // Its number is a story arc's: the fortnight's number never makes it an Echo, only its last day or a newer one.
  const welcome = { kind: "welcome" as const, rotation: 2, endsDay: "2026-12-15" };
  assert.equal(wish.bannerIsEcho(welcome, 40, "2026-12-15", 2), false, "its last day");
  assert.equal(wish.bannerIsEcho(welcome, 40, "2026-12-16", 2), true, "the day after");
  assert.equal(wish.bannerIsEcho(welcome, 0, "2026-12-03", 3), true, "a newer welcome banner is written");
  assert.equal(wish.newestWelcome([welcome, { kind: "welcome", rotation: 3 }, { kind: "memories", rotation: 9 }]), 3);
  assert.equal(wish.newestWelcome([{ kind: "dates", rotation: 4 }]), 0);
  // A rotation's banner is an Echo by its number alone, as before.
  const memories = { kind: "memories" as const, rotation: 1, endsDay: "2026-12-15" };
  assert.equal(wish.bannerIsEcho(memories, 1, "2027-01-01"), false);
  assert.equal(wish.bannerIsEcho(memories, 2, "2026-12-01"), true);

  // The second 5★ takes slot f2; the looks go to the Wardrobe, the rest to the Album.
  const slots = ["f", "f2", "a1", "a2", "l1", "l2", "s1", "s2"].map((slot) => `welcome-2-${slot}`);
  assert.ok(slots.every(wish.isItemId));
  assert.ok(!wish.isItemId("welcome-2-f3"));
  assert.deepEqual([...new Set(slots.map(wish.bannerKeyOfItem))], ["welcome-2"]);
  assert.deepEqual(slots.map(wish.collectionOf), [
    "album",
    "wardrobe",
    "album",
    "wardrobe",
    "wardrobe",
    "wardrobe",
    "album",
    "album",
  ]);
  // A rotation's own slots answer as before.
  assert.deepEqual(["memories-2-a2", "dates-2-a2", "his-wardrobe-2-a2"].map(wish.collectionOf), [
    "album",
    "album",
    "wardrobe",
  ]);
  assert.equal(wish.bannerKeyOfItem("memories-2-f"), "memories-2");
});

test("#2584: an open Wish reads its view again while a welcome banner is owed, for ten minutes, until it is written", () => {
  const owed = { welcome: { owed: [KAI], creating: false } };
  // Its own job may start and land at any time: read again, counted from when this screen first saw it owed.
  assert.deepEqual(owedWelcomePoll(owed, null, 1_000), { ms: OWED_POLL_MS, since: 1_000 });
  assert.deepEqual(owedWelcomePoll(owed, 1_000, OWED_POLL_FOR_MS), { ms: OWED_POLL_MS, since: 1_000 });
  // A job that never runs: the reads stop, and the tab still offers to write it.
  assert.deepEqual(owedWelcomePoll(owed, 1_000, 1_000 + OWED_POLL_FOR_MS), { ms: false, since: 1_000 });
  // Being written (painting reads it again then), written, or none owed: no owed reads, and the count starts afresh.
  const none = { ms: false, since: null };
  assert.deepEqual(owedWelcomePoll({ welcome: { owed: [KAI], creating: true } }, 1_000, 5_000), none);
  assert.deepEqual(owedWelcomePoll({ welcome: { owed: [], creating: false } }, 1_000, 5_000), none);
  assert.deepEqual(owedWelcomePoll({}, 1_000, 5_000), none);
  assert.deepEqual(owedWelcomePoll(undefined, null, 5_000), none);
});

test("#3013: a read creates nothing and two concurrent Wish opens share one Planning call for all four banners", async () => {
  const t = await wishWorld({ runKey: "r-m4bann01-aaaaaa", images: NO_IMAGES, replies: rotationReplies() });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-story", structured: "conn-plan" },
  }));
  const read = await t.call("GET", "/runs/:run/wish");
  assert.equal(read.status, 200);
  assert.deepEqual(read.body.banners, []);
  assert.deepEqual(read.body.missing, ["memories", "his-wardrobe", "my-wardrobe", "dates"]);
  assert.equal(read.body.creating, false);
  assert.equal(t.calls.length, 0, "a read never calls a model");
  assert.equal((await t.store.listRun("banner", t.runId)).length, 0);

  const [first, second] = await Promise.all([
    t.call("POST", "/runs/:run/wish/open"),
    t.call("POST", "/runs/:run/wish/open"),
  ]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body.failed, []);
  assert.deepEqual(second.body.wish.banners, first.body.wish.banners);
  assert.deepEqual(
    t.calls.map((call) => call.connectionId),
    ["conn-plan"],
  );
  assert.ok(t.logs.some((entry) => entry.level === "debugOverride" && entry.args[0] === "banner-plan/rotation-0"));
  for (const kind of wish.ROTATION_KINDS) {
    assert.equal((await readBanner(t.store, t.runId, `${kind}-0`))?.connectionId, "conn-plan");
  }
  const view = first.body.wish as wish.WishView;
  assert.deepEqual(
    view.banners.map((banner) => [banner.key, banner.featuredLi, banner.echo]),
    [
      ["memories-0", KAI, false],
      ["his-wardrobe-0", KAI, false],
      ["my-wardrobe-0", KAI, false],
      ["dates-0", KAI, false],
    ],
  );
  assert.deepEqual(view.missing, []);
  // #2303: a wardrobe banner's 3★ items are its three looks (the featured love interest's on His Wardrobe, hers on
  // My Wardrobe), then three Snapshots.
  const his = view.banners[1]!;
  assert.deepEqual(
    his.three.map((item) => [item.id, item.kind, item.li]),
    [
      ["his-wardrobe-0-l1", "his-look3", KAI],
      ["his-wardrobe-0-l2", "his-look3", KAI],
      ["his-wardrobe-0-l3", "his-look3", KAI],
      ["his-wardrobe-0-s1", "snapshot3", KAI],
      ["his-wardrobe-0-s2", "snapshot3", MIR],
      ["his-wardrobe-0-s3", "snapshot3", SOL],
    ],
  );
  assert.deepEqual(
    view.banners[2]!.three.slice(0, 3).map((item) => [item.kind, item.li, item.look?.name]),
    [
      ["her-look3", null, "Everyday 1"],
      ["her-look3", null, "Everyday 2"],
      ["her-look3", null, "Everyday 3"],
    ],
  );
  // #2303: a date is no one's (the player takes whoever they like), with its place and its scenes, 4–6 for the 5★
  // and 1–3 for each 4★.
  const dates = view.banners[3]!;
  assert.deepEqual(
    [dates.five, ...dates.four].map((item) => [item.kind, item.li, item.place?.name, item.scenes]),
    [
      ["date5", null, "The Regatta Pier", 5],
      ["date4", null, "Night Market", 1],
      ["date4", null, "Old Observatory", 2],
      ["date4", null, "Tide Pools", 3],
    ],
  );
  assert.equal(dates.five.premise?.startsWith("The harbour races paper lanterns"), true);
  assert.deepEqual((await readItem(t.store, t.runId, "dates-0-f"))?.place, {
    name: "The Regatta Pier",
    tags: "the regatta pier, evening, lanterns, no people",
  });
  assert.deepEqual(view.pity.memories, { fiveIn: 60, fourIn: 10 });
  const memories = view.banners[0]!;
  assert.equal(memories.title, "Lantern Vigil");
  assert.deepEqual(
    [memories.five.id, memories.four.map((item) => item.id), memories.three.map((item) => item.id)],
    [
      "memories-0-f",
      ["memories-0-a1", "memories-0-a2", "memories-0-a3"],
      ["memories-0-s1", "memories-0-s2", "memories-0-s3", "memories-0-s4", "memories-0-s5", "memories-0-s6"],
    ],
  );
  assert.deepEqual([memories.five.rarity, memories.four[0]!.rarity, memories.three[0]!.rarity], [5, 4, 3]);
  assert.equal(memories.three[0]!.text, undefined, "a Snapshot's text shows only once owned");
  assert.equal("cg" in memories.five, false, "the key image brief never leaves the server");
  assert.equal(memories.art, null, "without an image connection the banner shows its gradient");

  // Stored: the Memory's brief with the featured love interest first; her look pairs with his 5★ look.
  const five = (await readItem(t.store, t.runId, "memories-0-f"))!;
  assert.deepEqual(five.cg?.cast, ["Kai", "Ines"]);
  assert.equal(five.story, null);
  const hers = (await readItem(t.store, t.runId, "my-wardrobe-0-f"))!;
  assert.equal(hers.kind, "her-look5");
  assert.equal(hers.coupleWith, "his-wardrobe-0-f");
  assert.deepEqual(hers.look, { name: "Lantern Silk", outfitLine: "deep blue silk dress, silver lantern earrings" });
  const theirs = view.banners[1]!.four.map((item) => item.li);
  assert.ok(
    theirs.every((li) => li !== KAI),
    "His Wardrobe's 4★s are the other love interests' looks",
  );
  assert.ok(view.banners[2]!.four.every((item) => item.kind === "her-look4" && item.li === null));

  // Both wardrobes are planned together, before either look has a title.
  const prompt = t.calls[0]!.messages.map((message) => message.content).join("\n");
  for (const kind of wish.ROTATION_KINDS) assert.ok(prompt.includes(`"${kind}"`), kind);
  assert.match(prompt, /"my-wardrobe": [^\n]*pairs with [^\n]*"his-wardrobe"/);
  assert.match(prompt, /DATES: each date is one the player plays with love interests of their choosing/);
  assert.match(prompt, /never name or assume who that is/);
  assert.match(
    prompt,
    /^[^:\n]*\bhis-wardrobe\b[^:\n]*:[^\n]*Exactly 3 entries in "four", 3 in "looks" and 3 in "snapshots"/m,
  );
  // Opening again once they exist calls no model.
  const again = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(again.body.failed, []);
  assert.equal(t.calls.length, 1);
});

test("a Memories banner's art prompt follows the Image style with a comma, as a wardrobe banner's and a repaint's do", async () => {
  // A Memories banner is a CG (S/prompts.ts cgPrompt): its sentences run on with spaces, which once ran the style into
  // the first one ("soft watercolor At the lamp.").
  const promptOf = async (runKey: string, style: string, banner: string) => {
    const t = await wishWorld({
      runKey,
      images: { ask: true, style },
      replies: rotationReplies(),
    });
    assert.equal((await t.call("POST", "/runs/:run/wish/open")).status, 200);
    await paintsDone();
    const { status, body } = await t.call("POST", "/runs/:run/wish/art/prompt", { banner });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(t.paid.length, 0, "reading a prompt paints nothing");
    return body.prompt as string;
  };
  for (const [n, banner] of ["memories-0", "his-wardrobe-0"].entries()) {
    const prompt = await promptOf(`r-bstyle0${n}-aaaaaa`, "soft watercolor", banner);
    assert.match(prompt, /^soft watercolor, [^,\s]/u, `${banner}: ${prompt}`);
  }
  // A style that ends with its own comma keeps one.
  const ended = await promptOf("r-bstyle02-aaaaaa", "soft watercolor, ", "memories-0");
  assert.match(ended, /^soft watercolor, [^,\s]/u, ended);
});

test("every banner stores a Snapshot's optional English illustration brief without painting unowned rewards", async () => {
  const kinds = ["memories", "his-wardrobe", "my-wardrobe", "dates"] as const;
  const brief = `A quiet shared cup of tea beside the lantern.\nKeep the authored spacing  here. ${"Evening light and the quiet room. ".repeat(150)}FINAL ILLUSTRATION DETAIL.`;
  assert.ok(brief.length > 4000);
  const plans = rotationPlan();
  for (const plan of Object.values(plans)) {
    plan.snapshots = plan.snapshots.map((snapshot) => ({
      ...snapshot,
      cgBrief: ` \n${brief}\n `,
      cgCast: ["Kai", "Mireille", "Sol", "Ines"],
    }));
  }
  const t = await wishWorld({ runKey: "r-snapplan-aaaaaa", images: NO_IMAGES, replies: [JSON.stringify(plans)] });
  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  for (const kind of kinds) {
    const snapshot = (await readItem(t.store, t.runId, `${kind}-0-s1`))!;
    assert.equal(snapshot.kind, "snapshot3", "the Memories banner has the same three-star Snapshot kind");
    assert.equal(
      snapshot.cg?.brief,
      brief,
      "Snapshot planner briefs are trimmed at the edges, never shortened or rewritten",
    );
    assert.deepEqual(snapshot.cg?.cast, ["Kai", "Ines"], "the private picture includes only its LI and protagonist");
    assert.equal(snapshot.art, null);
    const banner = opened.body.wish.banners.find((entry: wish.BannerView) => entry.kind === kind);
    assert.equal(banner.three[0].text, undefined, "unowned vignette text remains private");
    assert.equal("cg" in banner.three[0], false, "the private image brief stays on the server");
  }
  assert.deepEqual(t.paid, [], "planning and listing Snapshot rewards do not paint their pictures");
  assert.equal(t.calls.length, 1, "the rotation plan includes every Snapshot brief");
  await setImages(t.store, t.runId, { connectionId: "conn-image" });
  for (const kind of kinds) {
    // #2303: a wardrobe banner's 3★ items are its three looks, then its Snapshots: 0.99 picks the last of them.
    const pulled = await pullWish(t.deps, t.runId, { banner: `${kind}-0`, count: 1, random: () => 0.99 });
    assert.equal(pulled.results[0]!.item.kind, "snapshot3");
    assert.equal(pulled.results[0]!.item.art, null);
  }
  await t.call("GET", "/runs/:run/wish");
  assert.deepEqual(t.paid, [], "wishes and list reads do not paint even with image generation enabled");
  assert.equal(t.calls.length, 1);
});

test("only Explicit Heat saves story intent for Memories, Moments and Dates, privately and apart from their pictures", async () => {
  const plan = rotationPlan();
  for (const banner of Object.values(plan)) {
    Object.assign(banner.featured, { sex: true });
    banner.four.forEach((entry, i) => Object.assign(entry, { sex: [true, "true", 1][i], cgBrief: "At the pier." }));
    Object.assign(banner.snapshots[0]!, { sex: true });
  }
  for (const heat of ["explicit", "fade", "sfw"] as const) {
    const t = await wishWorld({ runKey: `r-wish${heat}-aaaaaa`, images: NO_IMAGES, replies: [JSON.stringify(plan)] });
    await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      content: enforceContent({ ...world.content, heat }, true),
    }));
    const { body } = await t.call("POST", "/runs/:run/wish/open");
    assert.deepEqual(body.failed, []);
    assert.equal(t.calls.length, 1);
    const marked: string[] = [];
    for (const banner of (body.wish as wish.WishView).banners) {
      for (const view of [banner.five, ...banner.four, ...banner.three]) {
        assert.ok(!("sex" in view));
        const item = await readItem(t.store, t.runId, view.id);
        assert.ok(item);
        if (item.sex) marked.push(item.id);
        assert.equal(item.cg?.explicit, undefined);
      }
    }
    assert.deepEqual(
      marked,
      heat === "explicit" ? ["memories-0-f", "memories-0-a1", "dates-0-f", "dates-0-a1"] : [],
      heat,
    );
  }
  assert.equal(normalizeItem({ kind: "date5", sex: "true" }).sex, undefined);
  assert.equal(normalizeItem({ kind: "snapshot3", sex: true }).sex, undefined);
});

test("a Memory's cover is never explicit (#2467): the plan keeps no mark, and an older mark paints its clothed brief", async () => {
  const kai = { id: KAI, name: "Kai" } as Unit;
  const cast = [kai, { id: MIR, name: "Mireille" } as Unit, { id: SOL, name: "Sol" } as Unit];
  // Above SFW Heat each 4★ Moment carries its own brief, so an explicit premise never reaches its picture.
  const marked = (explicit: unknown, briefs = true) => {
    const reply = bannerReply("memories");
    const four = reply.four.map((entry) => ({
      ...entry,
      premise: "EXPLICIT-PREMISE: they end the night in bed together.",
      ...(briefs ? { cgBrief: "MOMENT-BRIEF: the quay at dusk, walking under the lanterns.", cgCast: ["Ines"] } : {}),
    }));
    const featured = {
      ...reply.featured,
      cgBrief: "PLAIN-BRIEF: the lamp room at night, the great lens behind them.",
      clothedBrief: "CLOTHED-BRIEF: the lamp room just after, both of them wrapped in one blanket.",
      explicit,
    };
    return { ...reply, featured, four };
  };
  // A reply that still marks its cover explicit keeps no mark and no twin: the cover is painted from its brief.
  const cg = (normalizeBannerPlan(marked(true), { kind: "memories", units: cast, featured: kai }) as BannerPlan)
    .featured.cg!;
  assert.equal("explicit" in cg, false);
  assert.equal("clothed" in cg, false);
  assert.match(cg.brief, /^PLAIN-BRIEF/);
  // An item planned before 0.46.1 with the mark paints its clothed twin, or its title without one.
  assert.equal(memoryArtBrief({ brief: "EXPLICIT", explicit: true, clothed: "CLOTHED" }, "Lantern Vigil"), "CLOTHED");
  assert.equal(memoryArtBrief({ brief: "EXPLICIT", explicit: true }, "Lantern Vigil"), "Lantern Vigil");
  assert.equal(memoryArtBrief({ brief: "PLAIN" }, "Lantern Vigil"), "PLAIN");
  const moments = (briefs: boolean, required: boolean) =>
    normalizeBannerPlan(marked(true, briefs), {
      kind: "memories",
      units: cast,
      featured: kai,
      playerName: "Ines",
      moments: required,
    });
  assert.equal(moments(false, true), "four[0].cgBrief is missing", "required above SFW Heat");
  assert.equal(typeof moments(false, false), "object", "not asked for under SFW Heat");
  // The Moment's own love interest, and the protagonist when its cast names them.
  assert.deepEqual((moments(true, true) as BannerPlan).four[0]!.cg, {
    brief: "MOMENT-BRIEF: the quay at dusk, walking under the lanterns.",
    cast: ["Mireille", "Ines"],
  });

  // Under Explicit Heat and the Explicit rating the banner art, the cover's item art and a Moment's all stay clothed,
  // and an older item marked explicit paints its clothed twin.
  const runKey = "r-m4bann40-aaaaaa";
  const replies = [JSON.stringify({ ...rotationPlan(), memories: marked(true) })];
  const t = await wishWorld({ runKey, images: { rating: "explicit", ask: true }, replies });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: enforceContent({ ...world.content, heat: "explicit" }, true),
  }));
  await setImages(t.store, t.runId, { rating: "explicit" });
  await t.call("POST", "/runs/:run/wish/open");
  const memories = ((await t.call("GET", "/runs/:run/wish")).body as wish.WishView).banners[0]!;
  assert.equal(memories.kind, "memories");
  await t.call("POST", "/runs/:run/wish/art", { banner: memories.key });
  await paintsDone();
  const banner = t.paid.find((call) => call.method === "generateBannerArt")!.request;
  await t.store.updateDoc(runDocTarget("item", itemId(t.runId, memories.five.id)), normalizeItem, (item) => ({
    ...item,
    cg: {
      ...item.cg!,
      brief: "EXPLICIT-BRIEF: undressed by the great lens.",
      explicit: true,
      clothed: "CLOTHED-BRIEF",
    },
  }));
  const older = await itemArtPrompt(t.deps, t.runId, (await readItem(t.store, t.runId, memories.five.id))!);
  const moment = await itemArtPrompt(t.deps, t.runId, (await readItem(t.store, t.runId, memories.four[0]!.id))!);
  for (const [prompt, brief] of [
    [banner.prompt, /PLAIN-BRIEF/],
    [older.prompt, /CLOTHED-BRIEF/],
    [moment.prompt, /MOMENT-BRIEF/],
  ] as const) {
    assert.match(prompt, brief);
    assert.doesNotMatch(prompt, /explicit adult scene|nsfw|EXPLICIT-BRIEF|EXPLICIT-PREMISE/);
    assert.match(prompt, /\bclothed\b/);
  }
  assert.match(banner.negativePrompt, /nudity, explicit sexual activity/);
  assert.doesNotMatch(banner.negativePrompt, AGE_WORDS);
});

test("a Snapshot planned without a title is named by its first words, or its first characters when it has no spaces", () => {
  // The fixture plans every slot over the whole cast, so the cast it names is the one given.
  const kai = { id: KAI, name: "Kai" } as Unit;
  const cast = [kai, { id: MIR, name: "Mireille" } as Unit, { id: SOL, name: "Sol" } as Unit];
  const plan = (text: string) => {
    const reply = bannerReply("memories");
    const untitled = { ...reply, snapshots: reply.snapshots.map(() => ({ li: KAI, text })) };
    const planned = normalizeBannerPlan(untitled, { kind: "memories", units: cast, featured: kai });
    assert.equal(typeof planned, "object", String(planned));
    return (planned as BannerPlan).snapshots[0]!.title;
  };
  assert.equal(plan("The lamp hums while they share a late tea, neither saying much."), "The lamp hums while they…");
  const unspaced = "灯台の灯りがゆっくり回るあいだ、二人は黙ってお茶を飲み、どちらも本心を口にしなかった。".repeat(4);
  assert.equal(plan(unspaced), `${[...unspaced].slice(0, 12).join("")}…`, "a short label, not the whole text");
});

test("#2584: a welcome plan is held to its sizes, names what is missing, and all of it is the newcomer's", () => {
  const wren = { id: "li-wren-ab12", name: "Wren" } as Unit;
  const read = (reply: Record<string, unknown>) => {
    const parsed = WelcomePlanSchema.safeParse(reply);
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
    return normalizeWelcomePlan(parsed.data, { featured: wren, playerName: "Ines" });
  };
  const reply = welcomeReply({ li: KAI });
  const plan = read({
    ...reply,
    looks: [...reply.looks, ...reply.looks],
    snapshots: [...reply.snapshots, ...reply.snapshots],
  }) as WelcomePlan;
  assert.equal(typeof plan, "object", String(plan));
  assert.deepEqual([plan.looks.length, plan.snapshots.length], [2, 2], "what is past its sizes is dropped");
  assert.deepEqual(
    plan.snapshots.map((entry) => entry.li),
    [wren.id, wren.id],
    "the reply gave them to Kai",
  );
  assert.deepEqual(plan.featured.cg.cast, ["Wren", "Ines"], "the newcomer first in their Memory's key image");
  assert.deepEqual(
    [plan.featured.title, plan.look5.title, plan.moment.title, plan.look4.title],
    ["First Light", "Ferry Coat", "The Spare Key", "Market Day"],
  );
  // Validation names what is missing.
  assert.equal(read({ ...reply, looks: reply.looks.slice(0, 1) }), '"looks" needs 2 entries');
  assert.equal(read({ ...reply, snapshots: [] }), '"snapshots" needs 2 entries');
  assert.equal(read({ ...reply, featured: { ...reply.featured, premise: " " } }), "featured.premise is missing");
  assert.equal(read({ ...reply, featured: { ...reply.featured, cgBrief: undefined } }), "featured.cgBrief is missing");
  assert.equal(read({ ...reply, moment: { title: "The Spare Key" } }), "moment.premise is missing");
  // A required text that is only whitespace passes the schema but is missing all the same; one with spaces around it
  // reads, and a Snapshot may still leave out its `li`.
  const blankOutfit = { ...reply.look5, look: { ...reply.look5.look, outfitLine: " " } };
  assert.equal(read({ ...reply, look5: blankOutfit }), "look5.look.outfitLine is missing");
  assert.equal(
    read({ ...reply, looks: [reply.looks[0], { ...reply.looks[1]!, title: "\n" }] }),
    "looks[1].title is missing",
  );
  assert.equal(
    read({ ...reply, snapshots: [reply.snapshots[0], { ...reply.snapshots[1]!, text: " " }] }),
    "snapshots[1].text is missing",
  );
  const padded = read({
    ...welcomeReply(),
    look5: { ...reply.look5, look: { ...reply.look5.look, outfitLine: "  long grey coat " } },
  }) as WelcomePlan;
  assert.equal(typeof padded, "object", String(padded));
  assert.equal(padded.look5.look.outfitLine, "long grey coat");
  assert.deepEqual(
    padded.snapshots.map((entry) => entry.li),
    [wren.id, wren.id],
  );
});

test("#2303: a date's scene count is held to its rarity's range, and one left out or null takes the middle", () => {
  const kai = { id: KAI, name: "Kai" } as Unit;
  const cast = [kai, { id: MIR, name: "Mireille" } as Unit, { id: SOL, name: "Sol" } as Unit];
  const counts = (scenes: unknown) => {
    const reply = bannerReply("dates");
    const asked = {
      ...reply,
      featured: { ...reply.featured, scenes },
      four: reply.four.map((entry) => ({ ...entry, scenes })),
    };
    const planned = normalizeBannerPlan(asked as never, { kind: "dates", units: cast, featured: kai });
    assert.equal(typeof planned, "object", String(planned));
    const plan = planned as BannerPlan;
    return [plan.featured.scenes, ...plan.four.map((entry) => entry.scenes)];
  };
  assert.deepEqual(counts(null), [5, 2, 2, 2]);
  assert.deepEqual(counts(undefined), [5, 2, 2, 2]);
  assert.deepEqual(counts(0), [4, 1, 1, 1]);
  assert.deepEqual(counts(9), [6, 3, 3, 3]);
});

test("P20 keeps the knowledge boundary, the contracts and only what the whole cast may know", async () => {
  const t = await wishWorld({ runKey: "r-m4bann02-bbbbbb", images: NO_IMAGES, replies: rotationReplies() });
  // A grievance from Kai's own route chapter (private) and one from a main chapter (shared).
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: {
      ...state.lis,
      [KAI]: {
        ...state.lis[KAI]!,
        // At stage 4 the protagonist knows his secret (learned in his own route): no one else's Snapshot may.
        stage: 4,
        grievances: [
          {
            id: "g-private",
            li: KAI,
            by: "li",
            text: "PRIVATE-GRIEVANCE",
            severity: "minor",
            opened: `route-${KAI}-2/1`,
            status: "open",
          },
          {
            id: "g-shared",
            li: KAI,
            by: "li",
            text: "SHARED-GRIEVANCE",
            severity: "minor",
            opened: "main-1/2",
            status: "open",
          },
        ],
      },
    },
  }));
  await t.call("POST", "/runs/:run/wish/open");
  assert.equal(t.calls.length, 1);
  for (const call of t.calls) {
    const [system, user] = call.messages;
    assert.ok(system!.content.includes(forgeKnowledgeBoundary), "the knowledge boundary is in the system message");
    assert.match(system!.content, /CONTENT CONTRACT \(titles, premises and looks\)/);
    assert.match(system!.content, /CONTENT CONTRACT FOR SNAPSHOTS/);
    assert.match(system!.content, /IMAGE TAGS every outfit line and key image brief must fit: safe for work/);
    const text = `${system!.content}\n${user!.content}`;
    assert.doesNotMatch(text, /HIDDEN-TRUTH|MYSTERY-TRUTH/, "no secret, learned or not, and no mystery truth");
    assert.match(user!.content, /stage 4 \(Wound\)/);
    assert.doesNotMatch(text, /PRIVATE-GRIEVANCE/, "no love interest's own chapter");
    assert.match(user!.content, /SHARED-GRIEVANCE/);
    assert.match(user!.content, /Keep to the CONTENT CONTRACT above, silently\.$/);
    assert.equal(call.options?.temperature, undefined, "the connection's own temperature, never one of Otome's");
  }
});

test("#2627: His Wardrobe's 4★s are more looks for the only love interest; a larger cast's are the others'", () => {
  const units = [KAI, MIR, SOL].map((id) => ({ ...normalizeUnit({}), id, name: id, bible: bible() }));
  const system = (cast: typeof units) =>
    bannerPlanMessages({
      kind: "his-wardrobe",
      world: normalizeWorld({}),
      player: normalizePlayer({}),
      units: cast,
      state: normalizeState(undefined),
      featured: cast[0]!,
      earlierTitles: [],
      memory: "",
    })[0]!.content;
  const four = (text: string) => /each 4★ is [^;]*;/u.exec(text)?.[0];
  assert.equal(four(system(units.slice(0, 1))), "each 4★ is another complete look for the featured love interest;");
  // The reply shape asks for the id the line above means: his own with one love interest, another's otherwise.
  assert.match(system(units.slice(0, 1)), /"four": \[\{"li": "<the featured love interest's id>"/u);
  assert.doesNotMatch(system(units.slice(0, 1)), /another love interest's id/u);
  for (const cast of [units.slice(0, 2), units]) {
    assert.equal(four(system(cast)), "each 4★ is a complete look for one of the other love interests;");
    assert.match(system(cast), /"four": \[\{"li": "<another love interest's id>"/u);
  }
});

test("a pull succeeds with a model that throws if called, and an Echo pulls on the same pity", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann03-cccccc",
    images: NO_IMAGES,
    replies: [...rotationReplies(), new Error("a pull must never call a model")],
  });
  await t.call("POST", "/runs/:run/wish/open");
  const pulled = await t.call("POST", "/runs/:run/wish/pull", { banner: "memories-0", count: 10 });
  assert.equal(pulled.status, 200, JSON.stringify(pulled.body));
  assert.equal(pulled.body.results.length, 10);
  assert.equal(t.calls.length, 1);

  // Fourteen days on: rotation 1 opens with Mireille (featured least recently) and rotation 0 waits in Echoes.
  await ageWorld(t, 15);
  const stale = await t.call("GET", "/runs/:run/wish");
  assert.deepEqual(stale.body.missing, ["memories", "his-wardrobe", "my-wardrobe", "dates"], "not created by a read");
  assert.equal(stale.body.echoes.length, 4);
  assert.equal(t.calls.length, 1);
  const echo = await t.call("POST", "/runs/:run/wish/pull", { banner: "his-wardrobe-0", count: 1 });
  assert.equal(echo.status, 200, "an Echo is pullable");
  assert.equal(t.calls.length, 1);
});

test("a view reads the clock once: the midnight a rotation ends never lists a banner as live and as an Echo", async () => {
  const midnight = Date.parse("2026-10-19T00:00:00.000Z");
  // The world is created October 5th, so rotation 1 starts at `midnight`.
  let clock = () => Date.parse("2026-10-05T09:00:00.000Z");
  mock.method(Date, "now", () => clock());
  try {
    const t = await wishWorld({ runKey: "r-m4bann22-vvvvvv", images: NO_IMAGES, replies: rotationReplies() });
    assert.deepEqual((await t.call("POST", "/runs/:run/wish/open")).body.failed, []);
    // The view's first read is the last millisecond of rotation 0; every later one is past midnight.
    let reads = 0;
    clock = () => (reads++ ? midnight : midnight - 1);
    const view = (await t.call("GET", "/runs/:run/wish")).body as wish.WishView;
    assert.deepEqual(view.rotation, { number: 0, startsDay: "2026-10-05", endsDay: "2026-10-18" });
    assert.deepEqual(
      view.banners.map((banner) => banner.key),
      ["memories-0", "his-wardrobe-0", "my-wardrobe-0", "dates-0"],
    );
    assert.deepEqual(view.echoes, []);
    assert.deepEqual(view.missing, []);
  } finally {
    mock.restoreAll();
  }
});

function holdFirstReply(t: Awaited<ReturnType<typeof wishWorld>>) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const resolve = t.runtime.languageModels.resolveForRequest;
  t.runtime.languageModels.resolveForRequest = async (request) => {
    const model = await resolve(request);
    return {
      ...model,
      chatComplete: async (messages, options) => {
        const reply = await model.chatComplete(messages, options);
        if (t.calls.length === 1) await gate;
        return reply;
      },
    };
  };
  return release;
}

test("#3013: a slow second open shares a failed rotation even when its banner read finishes last", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann34-dddddd",
    images: NO_IMAGES,
    replies: ["bad reply", ...rotationReplies()],
  });
  const reply = holdFirstReply(t);
  const first = t.call("POST", "/runs/:run/wish/open");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(t.calls.length, 1);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const list = t.store.listRun.bind(t.store);
  t.store.listRun = async (kind, runId) => {
    if (kind === "banner") await gate;
    return list(kind, runId);
  };
  const second = t.call("POST", "/runs/:run/wish/open");
  await new Promise((resolve) => setImmediate(resolve));
  t.store.listRun = list;
  reply();
  const before = await first;
  release();
  const after = await second;
  assert.equal(t.calls.length, 1);
  assert.equal(before.body.failed.length, 4);
  assert.deepEqual(after.body.failed, before.body.failed);
});

test("#3013: overlapping opens across midnight each plan their own rotation", async (ctx) => {
  const midnight = Date.parse("2026-10-19T00:00:00.000Z");
  let now = Date.parse("2026-10-05T09:00:00.000Z");
  ctx.mock.method(Date, "now", () => now);
  const t = await wishWorld({
    runKey: "r-m4bann33-cccccc",
    images: NO_IMAGES,
    replies: [...rotationReplies(KAI), ...rotationReplies(MIR, " II")],
  });
  const release = holdFirstReply(t);
  now = midnight - 1;
  const first = t.call("POST", "/runs/:run/wish/open");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(t.calls.length, 1);
  now = midnight;
  const next = t.call("POST", "/runs/:run/wish/open");
  // Let the new open reach the foreground queue before the previous rotation's reply arrives.
  await new Promise((resolve) => setImmediate(resolve));
  release();
  const [before, after] = await Promise.all([first, next]);
  assert.deepEqual([before.body.failed, after.body.failed], [[], []]);
  assert.equal(t.calls.length, 2);
  const view = after.body.wish as wish.WishView;
  assert.deepEqual(view.missing, []);
  assert.deepEqual(
    view.banners.map((banner) => banner.key),
    ["memories-1", "his-wardrobe-1", "my-wardrobe-1", "dates-1"],
  );
  assert.deepEqual(
    view.echoes.map((banner) => banner.key),
    ["dates-0", "my-wardrobe-0", "his-wardrobe-0", "memories-0"],
  );
});

test("the next rotation features whoever was featured least recently, and My Wardrobe pairs with His Wardrobe", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann04-dddddd",
    images: NO_IMAGES,
    replies: [...rotationReplies(KAI), ...rotationReplies(MIR, " II"), ...rotationReplies(SOL, " III")],
  });
  await t.call("POST", "/runs/:run/wish/open");
  await ageWorld(t, 15);
  const second = (await t.call("POST", "/runs/:run/wish/open")).body.wish as wish.WishView;
  assert.deepEqual(
    second.banners.map((banner) => [banner.key, banner.featuredLi]),
    [
      ["memories-1", MIR],
      ["his-wardrobe-1", MIR],
      ["my-wardrobe-1", MIR],
      ["dates-1", MIR],
    ],
  );
  assert.deepEqual(
    second.echoes.map((banner) => [banner.key, banner.echo]),
    [
      ["dates-0", true],
      ["my-wardrobe-0", true],
      ["his-wardrobe-0", true],
      ["memories-0", true],
    ],
  );
  assert.equal((await readItem(t.store, t.runId, "my-wardrobe-1-f"))?.coupleWith, "his-wardrobe-1-f");
  // P20 hears the earlier titles of its kind, so it does not repeat them.
  const user = t.calls[1]!.messages[1]!.content;
  assert.deepEqual(bannerHistory(user, "memories"), ["Lantern Vigil"]);
  assert.deepEqual(bannerHistory(user, "dates"), ["Lantern Regatta"]);
  await ageWorld(t, 29);
  const third = (await t.call("POST", "/runs/:run/wish/open")).body.wish as wish.WishView;
  assert.deepEqual(
    third.banners.map((banner) => banner.featuredLi),
    [SOL, SOL, SOL, SOL],
  );
  assert.equal(third.echoes.length, 8);
});

test("#3013: a reply cut off at the output limit offers a connection change without a paid repair", async () => {
  const t = await wishWorld({
    runKey: "r-lowlimit-zzzzzz",
    images: NO_IMAGES,
    replies: [{ content: rotationReplies()[0]!, finishReason: "length" }],
  });
  const result = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual([result.status, result.body.code, result.body.job], [413, "capacity", "structured"]);
  assert.equal(t.calls.length, 1);
  assert.equal((await t.store.listRun("banner", t.runId)).length, 0);
});

test("#3013: a malformed rotation makes no repair call, and only reopening Wish tries again", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann31-aaaaaa",
    images: NO_IMAGES,
    replies: ["this is not the JSON you asked for", ...rotationReplies()],
  });
  const [opened, concurrent] = await Promise.all([
    t.call("POST", "/runs/:run/wish/open"),
    t.call("POST", "/runs/:run/wish/open"),
  ]);
  assert.equal(opened.status, 200);
  assert.deepEqual(concurrent.body.failed, opened.body.failed, "concurrent opens share the failure");
  assert.deepEqual(
    opened.body.failed,
    wish.ROTATION_KINDS.map((kind) => ({ kind, code: "bad-format" })),
  );
  assert.deepEqual(opened.body.wish.missing, wish.ROTATION_KINDS);
  assert.equal((await t.store.listRun("item", t.runId)).length, 0);
  assert.deepEqual(
    t.calls.map((call) => call.connectionId),
    ["conn-text"],
    "Planning falls back to Story when unset",
  );
  const retried = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(retried.body.failed, []);
  assert.deepEqual(retried.body.wish.missing, []);
  assert.equal(t.calls.length, 2);
});

test("#3013: only missing kinds are retried and My Wardrobe pairs with the saved His Wardrobe look", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann05-eeeeee",
    images: NO_IMAGES,
    replies: [
      JSON.stringify({ ...rotationPlan(), "his-wardrobe": null }),
      JSON.stringify({
        "his-wardrobe": bannerReply("his-wardrobe"),
        "my-wardrobe": { ...bannerReply("my-wardrobe"), looks: [] },
      }),
      JSON.stringify({
        "my-wardrobe": bannerReply("my-wardrobe"),
        dates: bannerReply("dates", { tag: " unsolicited rewrite" }),
      }),
    ],
  });
  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.equal(opened.status, 200);
  assert.deepEqual(opened.body.failed, [
    { kind: "his-wardrobe", code: "bad-format" },
    { kind: "my-wardrobe", code: "bad-format" },
  ]);
  assert.deepEqual(
    opened.body.wish.banners.map((banner: { key: string }) => banner.key),
    ["memories-0", "dates-0"],
  );
  assert.deepEqual(opened.body.wish.missing, ["his-wardrobe", "my-wardrobe"]);
  assert.equal(t.calls.length, 1, "an invalid kind does not trigger a repair call");
  const retried = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(retried.body.failed, [{ kind: "my-wardrobe", code: "bad-format" }]);
  assert.deepEqual(retried.body.wish.missing, ["my-wardrobe"]);
  assert.equal(t.calls.length, 2);
  const wardrobes = t.calls[1]!.messages.map((message) => message.content).join("\n");
  assert.match(wardrobes, /"his-wardrobe"/);
  assert.match(wardrobes, /"my-wardrobe"/);
  assert.doesNotMatch(wardrobes, /"memories"|"dates"/);
  const mine = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(mine.body.failed, []);
  assert.deepEqual(mine.body.wish.missing, []);
  assert.deepEqual(
    mine.body.wish.banners.filter((banner: wish.BannerView) => banner.kind === "memories" || banner.kind === "dates"),
    opened.body.wish.banners,
    "a retry keeps the original plans even when the model also returns an unrequested kind",
  );
  assert.equal(t.calls.length, 3);
  const singleton = t.calls[2]!.messages.map((message) => message.content).join("\n");
  assert.match(singleton, /"my-wardrobe"/);
  assert.doesNotMatch(singleton, /"memories"|"dates"|"his-wardrobe"/);
  assert.match(singleton, /THIS PAIRS WITH: "Harbour Night"/);
  assert.match(singleton, /navy greatcoat, brass buttons, white gloves/);
  assert.equal((await readItem(t.store, t.runId, "my-wardrobe-0-f"))?.coupleWith, "his-wardrobe-0-f");
});

test("#3013: a His Wardrobe save conflict skips only the pair and still saves Dates", async () => {
  const t = await wishWorld({ runKey: "r-m4bann34-dddddd", images: NO_IMAGES, replies: rotationReplies() });
  // Lose the create race and every remaining revision check on the featured look.
  const id = itemId(t.runId, "his-wardrobe-0-f");
  t.fake.raceCreate(id, {});
  for (let attempt = 1; attempt < 4; attempt += 1) t.fake.interfere(id);
  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.equal(opened.status, 200);
  assert.deepEqual(opened.body.failed, [
    { kind: "his-wardrobe", code: "conflict" },
    { kind: "my-wardrobe", code: "conflict" },
  ]);
  assert.deepEqual(
    opened.body.wish.banners.map((banner: wish.BannerView) => banner.key),
    ["memories-0", "dates-0"],
  );
  assert.deepEqual(opened.body.wish.missing, ["his-wardrobe", "my-wardrobe"]);
  assert.equal(await readItem(t.store, t.runId, "my-wardrobe-0-f"), null);
  assert.equal(t.calls.length, 1);
});

test("#3013: a missing partner look blocks My Wardrobe without blocking Dates or spending a call on an impossible pair", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann32-bbbbbb",
    images: NO_IMAGES,
    replies: [
      JSON.stringify({ memories: bannerReply("memories"), "his-wardrobe": bannerReply("his-wardrobe") }),
      JSON.stringify({ dates: bannerReply("dates") }),
    ],
  });
  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.wish.missing, ["my-wardrobe", "dates"]);
  await t.store.updateDoc(runDocTarget("item", itemId(t.runId, "his-wardrobe-0-f")), normalizeItem, (item) => ({
    ...item,
    look: undefined,
  }));
  const partial = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(partial.body.failed, [{ kind: "my-wardrobe", code: "conflict" }]);
  assert.deepEqual(partial.body.wish.missing, ["my-wardrobe"]);
  assert.equal(t.calls.length, 2);
  const prompt = t.calls[1]!.messages.map((message) => message.content).join("\n");
  assert.match(prompt, /"dates"/);
  assert.doesNotMatch(prompt, /"my-wardrobe"/);
  const blocked = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(blocked.body.failed, partial.body.failed);
  assert.equal(t.calls.length, 2);
});

test("Wish reports a missing connection for every kind and returns a provider error without retrying", async () => {
  // Without a connection the open says so for every kind and writes nothing.
  const u = await wishWorld({ runKey: "r-m4bann06-ffffff", images: NO_IMAGES });
  await u.store.updateDoc(runDocTarget("world", worldId(u.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "" },
  }));
  const none = await u.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(
    none.body.failed.map((entry: { code: string }) => entry.code),
    ["no-connection", "no-connection", "no-connection", "no-connection"],
  );
  assert.equal((await u.store.listRun("item", u.runId)).length, 0);

  // #2594: a provider's refusal is the open's answer, with its reason, and nothing after it is asked for.
  const said = "Anthropic API error 400: Your credit balance is too low to access the Anthropic API.";
  const v = await wishWorld({
    runKey: "r-m4bann0p-pppppp",
    images: NO_IMAGES,
    replies: [new Error(said)],
  });
  const refused = await v.call("POST", "/runs/:run/wish/open");
  assert.deepEqual([refused.status, refused.body.code, refused.body.provider?.reason], [502, "provider", said]);
  assert.equal(v.calls.length, 1);
});

test("a run deleted while its banner is written gets nothing back", async () => {
  const t: Awaited<ReturnType<typeof wishWorld>> = await wishWorld({
    runKey: "r-m4bann07-gggggg",
    images: NO_IMAGES,
    replies: [
      () => {
        // The player deletes the story while P20 writes: the world is gone before anything is saved.
        void t.fake.documents.remove("otome-forge", worldId(t.runId), t.fake.rows.get(worldId(t.runId))!.revision);
        return JSON.stringify(rotationPlan());
      },
    ],
  });
  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.deepEqual([opened.status, opened.body.code], [404, "not-found"]);
  assert.equal((await t.store.listRun("banner", t.runId)).length, 0);
  assert.equal((await t.store.listRun("item", t.runId)).length, 0);
});

test("a Cancel while banners are written stops the open, and the banners not written yet make no call", async () => {
  const cancellation = createForgeStoryCancellation();
  const t = await wishWorld({
    runKey: "r-m4bann13-mmmmmm",
    images: NO_IMAGES,
    replies: [
      () => {
        // The player taps Cancel while P20 writes the rotation.
        cancellation.cancel(t.runId);
        return JSON.stringify(rotationPlan());
      },
    ],
  });
  const call = wishRoutes({ ...t.deps, cancellation }, "r-m4bann13-mmmmmm");
  const opened = await call("POST", "/runs/:run/wish/open");
  assert.deepEqual([opened.status, opened.body.code], [409, "conflict"]);
  assert.equal(t.calls.length, 1);
  assert.equal((await t.store.listRun("banner", t.runId)).length, 0);
  assert.equal((await call("GET", "/runs/:run/wish")).body.creating, false);
});

test("banner art paints once, in the background, or waits for its tap under Ask before painting and prompt review", async () => {
  const t = await wishWorld({ runKey: "r-m4bann08-hhhhhh", replies: rotationReplies() });
  const opened = await t.call("POST", "/runs/:run/wish/open");
  // Each banner's art started painting as it was created (the fake paints at once, so the first may be done).
  assert.ok(
    opened.body.wish.banners.every((banner: wish.BannerView) => ["pending", "ready"].includes(banner.art!.state)),
  );
  await paintsDone();
  assert.deepEqual(
    t.paid.map((call) => [call.method, call.request.width, call.request.height]),
    [
      // Wardrobe banners paint first so Memories can wear their 5★ looks.
      ["generatePortrait", 832, 1216],
      ["generatePortrait", 832, 1216],
      ["generateBannerArt", 768, 1344],
      // #2303: the Dates banner's art is its 5★ date's place, painted as a scene's place is, with nobody in it.
      ["generateImage", 768, 1344],
    ],
  );
  assert.match(t.paid[0]!.request.prompt, /navy greatcoat, brass buttons/);
  assert.match(t.paid[1]!.request.prompt, /deep blue silk dress/);
  const memoryArt = t.paid[2]!.request;
  assert.match(memoryArt.prompt, /rain on the glass/i);
  assert.match(memoryArt.prompt, /navy greatcoat, brass buttons/);
  assert.match(memoryArt.prompt, /deep blue silk dress/);
  assert.match(memoryArt.prompt, /safe for work/);
  assert.match(memoryArt.negativePrompt, /nudity, nsfw, sexual content, lingerie/);
  assert.doesNotMatch(memoryArt.negativePrompt, AGE_WORDS);
  assert.match(t.paid[3]!.request.prompt, /the regatta pier, evening, lanterns, no people/);
  assert.doesNotMatch(t.paid[3]!.request.prompt, /fully clothed|adults only/, "#2739: a place is only safe for work");
  assert.equal(t.paid[3]!.request.units, undefined, "a place has no likeness to send");
  const view = (await t.call("GET", "/runs/:run/wish")).body as wish.WishView;
  assert.deepEqual(
    view.banners.map((banner) => banner.art?.state),
    ["ready", "ready", "ready", "ready"],
  );
  // Each banner's art is its featured item's own picture, so the item's first open finds it painted; others have none.
  for (const banner of view.banners) {
    // The view shows a look banner's art as its free cut-out once it is ready; the item keeps the painted original.
    const stored = (await readItem(t.store, t.runId, banner.five.id))?.art;
    assert.deepEqual({ ...stored, url: undefined }, { ...banner.art, url: undefined });
    assert.ok([stored?.url, `${stored?.url}.cut.png`].includes(banner.art?.url), banner.kind);
    assert.equal(banner.five.art?.url, banner.art?.url);
    assert.equal((await readItem(t.store, t.runId, banner.four[0]!.id))?.art, null);
  }
  // A tap on ready art repaints it (see the repaint test below); it is still ready when it answers.
  assert.equal((await t.call("POST", "/runs/:run/wish/art", { banner: "memories-0" })).body.art.state, "ready");
  assert.equal(t.paid.length, 5);

  // Ask before painting: nothing paints by itself; two taps at once pay once.
  const u = await wishWorld({ runKey: "r-m4bann09-iiiiii", images: { ask: true }, replies: rotationReplies() });
  const asked = await u.call("POST", "/runs/:run/wish/open");
  assert.deepEqual(
    asked.body.wish.banners.map((banner: wish.BannerView) => banner.art?.state),
    ["waiting-consent", "waiting-consent", "waiting-consent", "waiting-consent"],
  );
  await paintsDone();
  assert.equal(u.paid.length, 0);
  const prompt = await u.call("POST", "/runs/:run/wish/art/prompt", { banner: "his-wardrobe-0" });
  assert.match(prompt.body.prompt, /navy greatcoat/);
  const [one, two] = await Promise.all([
    u.call("POST", "/runs/:run/wish/art", { banner: "his-wardrobe-0", prompt: "my own words" }),
    u.call("POST", "/runs/:run/wish/art", { banner: "his-wardrobe-0" }),
  ]);
  assert.equal(one.body.art.state, "ready");
  assert.deepEqual(two.body.art, one.body.art);
  assert.equal(u.paid.length, 1);
  assert.match(u.paid[0]!.request.prompt, /^my own words, safe for work/, "an edited prompt keeps its rating tags");
  assert.equal((await readItem(u.store, u.runId, "his-wardrobe-0-f"))?.art?.url, one.body.art.url);
  // An item whose own claim is still waiting takes the banner's painted art, so that claim never pays.
  const claimed = { state: "waiting-consent" as const, at: "2026-10-28T11:00:00.000Z" };
  await u.store.updateDoc(runDocTarget("item", itemId(u.runId, "memories-0-f")), normalizeItem, (item) => ({
    ...item,
    art: claimed,
  }));
  const memoryArt0 = (await u.call("POST", "/runs/:run/wish/art", { banner: "memories-0" })).body.art;
  assert.equal(memoryArt0.state, "ready");
  assert.deepEqual((await readItem(u.store, u.runId, "memories-0-f"))?.art, memoryArt0);

  // Reviewing image prompts holds them too; without a connection a tap is a 503.
  const v = await wishWorld({ runKey: "r-m4bann10-jjjjjj", replies: rotationReplies() });
  const reviewed = await v.call("POST", "/runs/:run/wish/open", { reviewImagePrompts: true });
  assert.ok(reviewed.body.wish.banners.every((banner: wish.BannerView) => banner.art?.state === "waiting-consent"));
  await paintsDone();
  assert.equal(v.paid.length, 0);
  await setImages(v.store, v.runId, { connectionId: null });
  const tap = await v.call("POST", "/runs/:run/wish/art", { banner: "memories-0" });
  assert.deepEqual([tap.status, tap.body.code], [503, "no-connection"]);
  assert.equal((await v.call("POST", "/runs/:run/wish/art", { banner: "memories-9" })).status, 404);
});

test("a featured 5★ and its banner share one picture: whichever paints first is the other's, paid once", async () => {
  const own = (t: { store: typeof u.store; runId: string }, id: string) =>
    t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
      ...state,
      owned: { items: [...state.owned.items, id] },
    }));
  const item = async (t: { store: typeof u.store; runId: string }, id: string) =>
    (await readItem(t.store, t.runId, id))!;
  // The banner's art is still painting (the lane is held) when the 5★ is won and opened, and its art tapped.
  const u = await wishWorld({ runKey: "r-m4bann13-mmmmmm", replies: rotationReplies() });
  let open = () => {};
  const held = paintSlot("conn-image", () => new Promise<void>((resolve) => (open = resolve)));
  await u.call("POST", "/runs/:run/wish/open");
  await own(u, "memories-0-f");
  const queued = await queueItemArt(u.deps, u.runId, await item(u, "memories-0-f"), { debugMode: false });
  assert.equal(queued?.state, "pending", "the open shows the banner's paint as its own");
  assert.equal((await item(u, "memories-0-f")).art, null, "and claims nothing");
  const tap = paintItemNow(u.deps, u.runId, "memories-0-f", { debugMode: false });
  open();
  await held;
  const tapped = await tap;
  await paintsDone();
  assert.equal(u.paid.length, 4, "one paid image per banner, none more for the item");
  const banner = (await u.call("GET", "/runs/:run/wish")).body.banners[0] as wish.BannerView;
  assert.deepEqual([tapped?.url, (await item(u, "memories-0-f")).art?.url], [banner.art?.url, banner.art?.url]);

  // Ask before painting: the 5★'s own tap paints first, and its banner then has that picture (a banner tap pays nothing).
  const v = await wishWorld({ runKey: "r-m4bann14-nnnnnn", images: { ask: true }, replies: rotationReplies() });
  await v.call("POST", "/runs/:run/wish/open");
  await own(v, "memories-0-f");
  await queueItemArt(v.deps, v.runId, await item(v, "memories-0-f"), { debugMode: false });
  const cg = await paintItemNow(v.deps, v.runId, "memories-0-f", { debugMode: false });
  assert.equal(cg?.state, "ready");
  // A tap on a painted banner repaints it. Its featured 5★ held that same picture, so the item follows the new
  // one rather than keeping the image the repaint replaced, which then leaves the gallery.
  const again = await v.call("POST", "/runs/:run/wish/art", { banner: "memories-0" });
  assert.equal(again.body.art.state, "ready");
  assert.notEqual(again.body.art.ref, cg?.ref);
  assert.equal(v.paid.filter((call) => call.method === "generateBannerArt").length, 2, "one more paid picture");
  const shared = (await item(v, "memories-0-f"))!;
  assert.deepEqual([shared.art?.url, shared.art?.ref], [again.body.art.url, again.body.art.ref]);
  assert.deepEqual(v.deleted, [cg!.ref!.slice("global-gallery:".length)]);
});

test("a banner tap and its 5★'s open that both claimed pay once: whichever paints shares it inside the lane", async () => {
  const u = await wishWorld({ runKey: "r-m4bann16-pppppp", images: { ask: true }, replies: rotationReplies() });
  await u.call("POST", "/runs/:run/wish/open");
  await u.store.updateDoc(runDocTarget("state", stateId(u.runId)), normalizeState, (state) => ({
    ...state,
    owned: { items: [...state.owned.items, "memories-0-f"] },
  }));
  await setImages(u.store, u.runId, { ask: false });
  const five = (await readItem(u.store, u.runId, "memories-0-f"))!;
  // Gated reads: the tap reads its banner and finds no live item paint; then the open (whose banner check came
  // first) claims and queues; then the tap claims and queues behind it.
  const gate = () => {
    let open = () => {};
    return { wait: new Promise<void>((resolve) => (open = resolve)), open: () => open() };
  };
  const [bannerRead, itemWorld, tapWorld] = [gate(), gate(), gate()];
  let bannerReads = 0;
  let worldReads = 0;
  const store = Object.create(u.store) as typeof u.store;
  store.readDoc = async (id, normalize) => {
    if (id === bannerId(u.runId, "memories-0") && ++bannerReads === 1) await bannerRead.wait;
    if (id === worldId(u.runId)) await [itemWorld, tapWorld][worldReads++]?.wait;
    return u.store.readDoc(id, normalize);
  };
  const deps = { ...u.deps, store };
  let release = () => {};
  const held = paintSlot("conn-image", () => new Promise<void>((resolve) => (release = resolve)));
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  const tap = paintBannerArtNow(deps, u.runId, "memories-0", { debugMode: false });
  const queued = queueItemArt(deps, u.runId, five, { debugMode: false });
  await tick();
  bannerRead.open();
  await tick();
  itemWorld.open();
  assert.equal((await queued)?.state, "pending");
  tapWorld.open();
  await until(async () => (await readBanner(u.store, u.runId, "memories-0"))?.art?.state === "pending", "the claim");
  release();
  await held;
  const tapped = await tap;
  await paintsDone();
  const banner = await readBanner(u.store, u.runId, "memories-0");
  assert.equal(u.paid.filter((call) => call.method === "generateBannerArt").length, 1, "one paid picture");
  assert.deepEqual(u.deleted, [], "and none thrown away");
  assert.equal(tapped?.state, "ready");
  assert.equal(banner?.art?.url, (await readItem(u.store, u.runId, "memories-0-f"))?.art?.url);
});

test("#2584: a welcome banner's art is its Memory's key image, shared with that item and not with its 5★ look", async () => {
  // Ask before painting: every banner's art waits for its tap, so the only paid image here is the welcome banner's.
  const t = await wishWorld({ runKey: "r-m4bann21-uuuuuu", images: { ask: true }, replies: rotationReplies() });
  await t.call("POST", "/runs/:run/wish/open");
  const item = async (id: string) => (await readItem(t.store, t.runId, id))!;
  const write = (id: string, from: wish.Item) =>
    t.store.mutateDoc(runDocTarget("item", itemId(t.runId, id)), normalizeItem, () => ({
      ...from,
      id,
      banner: "welcome-2",
      li: KAI,
    }));
  await write("welcome-2-f", await item("memories-0-f"));
  await write("welcome-2-f2", await item("his-wardrobe-0-f"));
  const memories = (await readBanner(t.store, t.runId, "memories-0"))!;
  await t.store.mutateDoc(runDocTarget("banner", bannerId(t.runId, "welcome-2")), normalizeBanner, () => ({
    ...memories,
    key: "welcome-2",
    kind: "welcome" as const,
    rotation: 2,
    featuredLi: KAI,
    items: { five: ["welcome-2-f", "welcome-2-f2"], four: ["welcome-2-a1"], three: ["welcome-2-s1"] },
  }));
  const painted = await t.call("POST", "/runs/:run/wish/art", { banner: "welcome-2" });
  assert.equal(painted.body.art.state, "ready", JSON.stringify(painted.body));
  // A key image, as a Memories banner's art is: never a look on its wearer, though the banner holds a 5★ look too.
  assert.deepEqual(
    t.paid.map((call) => call.method),
    ["generateBannerArt"],
  );
  assert.match(t.paid[0]!.request.prompt, /rain on the glass/i);
  assert.equal((await item("welcome-2-f")).art?.url, painted.body.art.url, "the Memory takes the banner's picture");
  assert.equal((await item("welcome-2-f2")).art, null, "the look keeps its own, still to be painted");
});

test("a teardown stops banner art still waiting for its paid call", async () => {
  let active = true;
  const t = await wishWorld({ runKey: "r-m4bann11-kkkkkk", replies: rotationReplies() });
  const call = wishRoutes(t.deps, "r-m4bann11-kkkkkk", () => active);
  // Hold the lane so the banner paints queue behind it, then tear down.
  let open = () => {};
  const held = paintSlot("conn-image", () => new Promise<void>((resolve) => (open = resolve)));
  await call("POST", "/runs/:run/wish/open");
  active = false;
  open();
  await held;
  await paintsDone();
  assert.equal(t.paid.length, 0);
  const view = (await call("GET", "/runs/:run/wish")).body as wish.WishView;
  assert.deepEqual(
    view.banners.map((banner) => banner.art?.state),
    ["stopped", "stopped", "stopped", "stopped"],
  );
});

test("owned Snapshots are private memory of their love interest, in the order they were won", async () => {
  const t = await wishWorld({ runKey: "r-m4bann12-llllll", images: NO_IMAGES, replies: rotationReplies() });
  await t.call("POST", "/runs/:run/wish/open");
  // 0.5 misses every 5★ and 4★: ten Snapshots in a row (the 10th is the 4★ guarantee), all drawn by the same index.
  await pullWish(t.deps, t.runId, { banner: "memories-0", count: 10, random: () => 0.5 });
  const state = (await t.store.readDoc(stateId(t.runId), normalizeState))!;
  const owned = state.owned.items.filter((id) => /-s\d$/.test(id));
  assert.ok(owned.length >= 1);
  const sources = (await readMemorySources(t.store, t.runId)).filter((source) => owned.includes(source.id));
  assert.equal(sources.length, owned.length);
  for (const source of sources) {
    const item = normalizeItem(t.fake.rows.get(itemId(t.runId, source.id))!.data);
    assert.equal(source.kind, "chat");
    assert.deepEqual(source.audience, [item.li]);
    assert.match(source.title, /own Snapshot .*\(private: only .* and the protagonist know it\)/);
    assert.equal(source.content, item.text);
  }
  // #2571: recalled, each says where it falls among the main chapters (none is done here).
  const memory = createOtomeMemory({ runtime: t.deps.runtime, store: t.store });
  try {
    for (const source of sources) {
      const { recalls = [] } = await memory.recall({ runId: t.runId, job: "chat", reader: source.audience![0]! });
      const snapshot = recalls.find((item) => item.id === source.id);
      assert.deepEqual(
        [snapshot?.tag, snapshot?.title],
        ["[Before chapter 1 ended]", `[Before chapter 1 ended] ${source.title}`],
      );
    }
  } finally {
    memory.dispose();
  }
  // Banners and items go with the run when it is deleted (RUN_DOC_KINDS).
  assert.ok(normalizeBanner(t.fake.rows.get(bannerId(t.runId, "memories-0"))!.data).key);
});

test("a tap on a painted banner repaints it, and its featured 5★ follows the picture it now shows", async () => {
  // Its own connection, so the lane it waits on is nobody else's (the suite's shared one may still be held).
  const connectionId = "conn-repaint-banner";
  // Deletes answer as the Engine does: a picture a stored document still holds is refused (409), as on a real run.
  const t = await wishWorld({
    runKey: "r-m4bann17-qqqqqq",
    images: { connectionId },
    replies: rotationReplies(),
    engineDeletes: true,
  });
  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  await paintSlot(connectionId, async () => undefined);
  const shown = (await t.call("GET", "/runs/:run/wish")).body as wish.WishView;
  const banner = shown.banners[0]!;
  const before = banner.art!;
  assert.equal(before.state, "ready");
  const five = banner.five.id;
  assert.deepEqual((await readItem(t.store, t.runId, five))?.art, before, "the item holds the same picture");
  const paid = t.paid.length;

  const again = await t.call("POST", "/runs/:run/wish/art", { banner: banner.key });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.art.state, "ready");
  assert.notEqual(again.body.art.ref, before.ref, "a new picture, not the same one returned");
  assert.equal(t.paid.length, paid + 1, "a repaint costs one image");
  // The banner and its 5★ share one picture: the item moves to the new one with it, so neither keeps the replaced image.
  assert.deepEqual(
    [(await readItem(t.store, t.runId, five))?.art?.url, (await readItem(t.store, t.runId, five))?.art?.ref],
    [again.body.art.url, again.body.art.ref],
  );
  assert.deepEqual(t.deleted, [before.ref!.slice("global-gallery:".length)], "the replaced image leaves the gallery");
  // The picture it painted over is gone from both, so nothing points at it any more.
  assert.notEqual((await readBanner(t.store, t.runId, banner.key))?.art?.ref, before.ref);

  // A wardrobe banner's 5★ is a look: once it is in his wardrobe (its open put it there), a repaint of the banner moves
  // that entry too, so wearing it shows the new picture rather than the one the repaint replaced.
  const lookId = shown.banners.find((entry) => entry.kind === "his-wardrobe")!.five.id;
  const look = (await readItem(t.store, t.runId, lookId))!;
  assert.equal(look.art?.state, "ready");
  await addOutfit(t.deps, t.runId, look);
  const worn = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.outfits.find(
    (entry) => entry.id === lookId,
  );
  assert.ok(worn, "the painted look is in his wardrobe");
  const repaintedLook = await t.call("POST", "/runs/:run/wish/art", { banner: shown.banners[1]!.key });
  assert.equal(repaintedLook.body.art.state, "ready");
  const afterLook = (await readItem(t.store, t.runId, lookId))!;
  assert.deepEqual([afterLook.art?.url, afterLook.art?.ref], [repaintedLook.body.art.url, repaintedLook.body.art.ref]);
  const wornNow = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.outfits.find(
    (entry) => entry.id === lookId,
  );
  assert.deepEqual([wornNow?.url, wornNow?.ref], [afterLook.art?.url, afterLook.art?.ref], "worn from the new picture");
});

test("a banner tap made while its 5★ paints adopts the shared picture instead of painting it again", async () => {
  const u = await wishWorld({ runKey: "r-m4bann18-rrrrrr", replies: rotationReplies() });
  await u.call("POST", "/runs/:run/wish/open");
  await paintsDone();
  await u.store.updateDoc(runDocTarget("state", stateId(u.runId)), normalizeState, (state) => ({
    ...state,
    owned: { items: [...state.owned.items, "memories-0-f"] },
  }));
  const five = "memories-0-f";
  // Neither painted yet: the 5★'s own tap paints first, and the banner tap is made while that paint is in the lane.
  await u.store.updateDoc(runDocTarget("banner", bannerId(u.runId, "memories-0")), normalizeBanner, (banner) => ({
    ...banner,
    art: undefined,
  }));
  await u.store.updateDoc(runDocTarget("item", itemId(u.runId, five)), normalizeItem, (item) => ({
    ...item,
    art: null,
  }));
  let open = () => {};
  const held = paintSlot("conn-image", () => new Promise<void>((resolve) => (open = resolve)));
  const before = u.paid.filter((call) => call.method === "generateBannerArt").length;
  const itemPainting = paintItemNow(u.deps, u.runId, five, { debugMode: false });
  // The 5★'s paint must own its slot before the banner tap looks, or the tap's wait finds nothing to wait for.
  await until(async () => (await readItem(u.store, u.runId, five))?.art?.state === "pending", "the 5★'s claim");
  await new Promise((resolve) => setTimeout(resolve, 5));
  const tap = paintBannerArtNow(u.deps, u.runId, "memories-0", { debugMode: false });
  await new Promise((resolve) => setTimeout(resolve, 5));
  open();
  await held;
  const painted = await itemPainting;
  const tapped = await tap;
  await paintsDone();
  // One picture, shared: the item's paint is the banner's, so the banner tap pays nothing more.
  assert.equal(u.paid.filter((call) => call.method === "generateBannerArt").length, before + 1, "no second picture");
  assert.equal(tapped?.state, "ready");
  assert.deepEqual([tapped?.url, tapped?.ref], [painted?.url, painted?.ref], "the item's picture became the banner's");
  assert.deepEqual((await readItem(u.store, u.runId, five))?.art?.ref, tapped?.ref);
});

test("a banner repaint whose wardrobe write fails still saves its picture and warns", async () => {
  const t = await wishWorld({
    runKey: "r-m4bann19-ssssss",
    images: { connectionId: "conn-fail-outfit" },
    replies: rotationReplies(),
  });
  await t.call("POST", "/runs/:run/wish/open");
  await paintSlot("conn-fail-outfit", async () => undefined);
  const shown = (await t.call("GET", "/runs/:run/wish")).body as wish.WishView;
  const wardrobe = shown.banners.find((banner) => banner.kind === "his-wardrobe")!;
  assert.equal(wardrobe.art?.state, "ready");
  const before = wardrobe.art!.ref;
  // The look is already in his wardrobe, so the repaint has an entry to move.
  await addOutfit(t.deps, t.runId, (await readItem(t.store, t.runId, wardrobe.five.id))!);
  // The wearer's own document refuses every write, as a store failure does mid-repaint.
  const store = Object.create(t.store) as typeof t.store;
  store.updateDoc = async (id, normalize, change) => {
    if (String((id as { id?: unknown }).id ?? id).includes(":unit:")) throw new Error("storage is read-only");
    return t.store.updateDoc(id, normalize, change);
  };
  const deps = { ...t.deps, store };
  const paid = t.paid.length;
  const repainted = await paintBannerArtNow(deps, t.runId, wardrobe.key, { debugMode: false });
  await paintsDone();
  // The banner holds its new picture and the replaced one is released; the wardrobe write is what was lost, and it warned.
  assert.equal(repainted?.state, "ready");
  assert.notEqual(repainted?.ref, before);
  assert.equal(t.paid.length, paid + 1);
  assert.ok(
    t.logs.some((entry) => entry.level === "warn" && String(entry.message).includes("wardrobe")),
    "the lost wardrobe write is warned about",
  );
  assert.deepEqual(t.deleted, [before!.slice("global-gallery:".length)], "the replaced image still leaves the gallery");
});

test("a 5★ Memory banner paints LI and protagonist in the banner's 5★ outfits instead of their currently worn looks", async () => {
  const connectionId = "conn-banner-5star-outfits";
  const t = await wishWorld({
    runKey: "r-m4bann23-wwwwww",
    images: { connectionId },
    replies: rotationReplies(),
  });
  const wornHisUrl = "/api/global-gallery/file/kai-worn-pajamas.png";
  const wornHerUrl = "/api/global-gallery/file/ines-worn-apron.png";
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    outfits: [
      ...unit.outfits,
      {
        id: "his-worn-custom",
        name: "Striped Pajamas",
        outfitLine: "striped flannel pajamas, wool slippers",
        url: wornHisUrl,
        at: "2026-10-01T00:00:00.000Z",
      },
    ],
    wornOutfit: "his-worn-custom",
    cutouts: {
      ...unit.cutouts,
      [wornHisUrl]: { state: "ready", at: "2026-10-01T00:00:00.000Z", url: `${wornHisUrl}.cut.png` },
    },
  }));
  await t.store.updateDoc(runDocTarget("player", `${t.runId}:player`), normalizePlayer, (player) => ({
    ...player,
    outfits: [
      ...player.outfits,
      {
        id: "her-worn-custom",
        name: "Kitchen Apron",
        outfitLine: "checkered kitchen apron, rolled sleeves",
        url: wornHerUrl,
        at: "2026-10-01T00:00:00.000Z",
      },
    ],
    wornOutfit: "her-worn-custom",
    cutouts: {
      ...player.cutouts,
      [wornHerUrl]: { state: "ready", at: "2026-10-01T00:00:00.000Z", url: `${wornHerUrl}.cut.png` },
    },
  }));

  const opened = await t.call("POST", "/runs/:run/wish/open");
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  await paintSlot(connectionId, async () => undefined);

  const hisLook = (await readItem(t.store, t.runId, "his-wardrobe-0-f"))!;
  const herLook = (await readItem(t.store, t.runId, "my-wardrobe-0-f"))!;
  assert.equal(hisLook.art?.state, "ready");
  assert.equal(herLook.art?.state, "ready");

  const memoryCall = t.paid.find((call) => call.method === "generateBannerArt")!;
  assert.ok(memoryCall, "the 5★ Memory banner painted");
  assert.match(memoryCall.request.prompt, /navy greatcoat, brass buttons, white gloves/);
  assert.match(memoryCall.request.prompt, /deep blue silk dress, silver lantern earrings/);
  assert.doesNotMatch(memoryCall.request.prompt, /striped flannel pajamas|checkered kitchen apron/);
  const refPaths = (memoryCall.request.units as Array<{ avatarPath?: string }>).map((unit) => unit.avatarPath);
  assert.deepEqual(
    refPaths,
    [`${hisLook.art!.url}.cut.png`, `${herLook.art!.url}.cut.png`],
    "uses the rotation's painted 5★ outfit cut-outs as references, not the currently worn home outfits",
  );
  // Prompt preview and item art prompt agree with the painted banner art.
  const reviewed = await t.call("POST", "/runs/:run/wish/art/prompt", { banner: "memories-0" });
  assert.equal(reviewed.status, 200);
  assert.match(reviewed.body.prompt, /navy greatcoat, brass buttons, white gloves/);
  assert.match(reviewed.body.prompt, /deep blue silk dress, silver lantern earrings/);
  assert.doesNotMatch(reviewed.body.prompt, /striped flannel pajamas|checkered kitchen apron/);
  const itemReviewed = await itemArtPrompt(t.deps, t.runId, (await readItem(t.store, t.runId, "memories-0-f"))!);
  assert.match(itemReviewed.prompt, /navy greatcoat, brass buttons, white gloves/);
  assert.match(itemReviewed.prompt, /deep blue silk dress, silver lantern earrings/);
  assert.doesNotMatch(itemReviewed.prompt, /striped flannel pajamas|checkered kitchen apron/);

  // Even while the 5★ wardrobe looks are unpainted (Ask before painting), the Memory banner still describes the 5★
  // outfits in text and sends likeness avatars instead of the worn home outfits.
  const u = await wishWorld({
    runKey: "r-m4bann24-xxxxxx",
    images: { ask: true, connectionId: "conn-banner-5star-ask" },
    replies: rotationReplies(),
  });
  await u.store.updateDoc(runDocTarget("unit", unitId(u.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    outfits: [
      ...unit.outfits,
      {
        id: "his-worn-custom",
        name: "Striped Pajamas",
        outfitLine: "striped flannel pajamas, wool slippers",
        url: wornHisUrl,
        at: "2026-10-01T00:00:00.000Z",
      },
    ],
    wornOutfit: "his-worn-custom",
    cutouts: {
      ...unit.cutouts,
      [wornHisUrl]: { state: "ready", at: "2026-10-01T00:00:00.000Z", url: `${wornHisUrl}.cut.png` },
    },
  }));
  await u.store.updateDoc(runDocTarget("player", `${u.runId}:player`), normalizePlayer, (player) => ({
    ...player,
    outfits: [
      ...player.outfits,
      {
        id: "her-worn-custom",
        name: "Kitchen Apron",
        outfitLine: "checkered kitchen apron, rolled sleeves",
        url: wornHerUrl,
        at: "2026-10-01T00:00:00.000Z",
      },
    ],
    wornOutfit: "her-worn-custom",
    cutouts: {
      ...player.cutouts,
      [wornHerUrl]: { state: "ready", at: "2026-10-01T00:00:00.000Z", url: `${wornHerUrl}.cut.png` },
    },
  }));
  assert.equal((await u.call("POST", "/runs/:run/wish/open")).status, 200);
  const paintedUnpaired = await u.call("POST", "/runs/:run/wish/art", { banner: "memories-0" });
  assert.equal(paintedUnpaired.body.art.state, "ready");
  const askCall = u.paid.find((call) => call.method === "generateBannerArt")!;
  assert.match(askCall.request.prompt, /navy greatcoat, brass buttons, white gloves/);
  assert.match(askCall.request.prompt, /deep blue silk dress, silver lantern earrings/);
  assert.doesNotMatch(askCall.request.prompt, /striped flannel pajamas|checkered kitchen apron/);
  assert.ok(
    (askCall.request.units as Array<{ avatarPath?: string; avatarOnly?: boolean }>).every(
      (unit) => !unit.avatarPath && unit.avatarOnly === true,
    ),
    "unpainted 5★ looks fall back to likeness avatars rather than sending the worn home outfit cut-outs",
  );

  // Welcome banner: its 5★ Memory dresses the featured newcomer in the welcome banner's 5★ look (f2).
  const item = async (id: string) => (await readItem(u.store, u.runId, id))!;
  const writeWelcomeItem = (id: string, from: wish.Item) =>
    u.store.mutateDoc(runDocTarget("item", itemId(u.runId, id)), normalizeItem, () => ({
      ...from,
      id,
      banner: "welcome-2",
      li: KAI,
      art: null,
    }));
  await writeWelcomeItem("welcome-2-f", await item("memories-0-f"));
  await writeWelcomeItem("welcome-2-f2", {
    ...(await item("his-wardrobe-0-f")),
    look: { name: "Ferry Coat", outfitLine: "long grey travelling coat, brass clasp, worn boots" },
  });
  const baseBanner = (await readBanner(u.store, u.runId, "memories-0"))!;
  await u.store.mutateDoc(runDocTarget("banner", bannerId(u.runId, "welcome-2")), normalizeBanner, () => ({
    ...baseBanner,
    key: "welcome-2",
    kind: "welcome" as const,
    rotation: 2,
    featuredLi: KAI,
    art: { state: "waiting-consent", at: baseBanner.createdAt },
    items: { five: ["welcome-2-f", "welcome-2-f2"], four: ["welcome-2-a1"], three: ["welcome-2-s1"] },
  }));
  const welcomePrompt = await u.call("POST", "/runs/:run/wish/art/prompt", { banner: "welcome-2" });
  assert.equal(welcomePrompt.status, 200);
  assert.match(welcomePrompt.body.prompt, /long grey travelling coat, brass clasp, worn boots/);
  assert.doesNotMatch(welcomePrompt.body.prompt, /striped flannel pajamas/);
});
