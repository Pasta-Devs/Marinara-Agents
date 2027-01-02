// Otome Hearth #1936: love interests' optional intimacy preferences and the protagonist's own role.
// - Only an adult NSFW story (Heat Fade or Explicit, kept only behind the 18+ confirmation) writes or reads either; an
//   SFW story's prompts never carry them, even when a bible kept its block from before Heat was lowered.
// - A new NSFW bible is asked for the block; an older one gains it only through the Cast's explicit action, which writes
//   that block alone (1 call), keeps everything else, and is never repeated. The run view says only that it exists.
// - Scenes and banner stories get the block beside the scene card, told to draw on it only now and then.
// - #3222: how each of them is when intimate is part of the block. An NSFW story whose bibles do not say it gains it in
//   one call before its next scene, the protagonist too; a text the player wrote or emptied is never asked for again.
// - #2570: the protagonist's own tastes, from their bible, follow the PROTAGONIST block of the same prompts under NSFW
//   Heat only, and never reach Home's line packs.
import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import {
  defaultContent,
  enforceContent,
  normalizeContent,
  type ContentSettings,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  bannerPlanMessages,
  bibleMessages,
  cgWriterMessages,
  chatReplyMessages,
  goodnightMessages,
  groupChatMessages,
  linePackMessages,
  otomeContentContract,
  playerBibleMessages,
  protagonistIntimacyLine,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { createHandle } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  chapterId,
  playerId,
  runDocTarget,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import {
  BibleSchema,
  INTIMACY_ITEMS_MAX,
  normalizeUnit,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { readRun } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { growthChanges } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/growth.ts";
import { checkBible } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/bible.ts";
import { fakePlayerBible, isWhenIntimateCall } from "./fixtures/otome-forge-fakes.ts";
import { KAI, MIR, bible, beatReply, json, planReply, storyWorld } from "./fixtures/otome-forge-story.ts";

const text = (messages: CapabilityLanguageModelMessage[]) => messages.map((message) => message.content).join("\n");
const nsfw = (changes: Partial<ContentSettings> = {}): ContentSettings => ({
  ...defaultContent(),
  heat: "fade",
  ...changes,
});
const INTIMACY = {
  preferences: ["PREF-MARK: being praised", "slow teasing"],
  attractions: ["ATTR-MARK: strong hands"],
};
/** More than the handful: a reply or edit that overshoots is trimmed to INTIMACY_ITEMS_MAX, never refused. */
const OVERSHOOT = Array.from({ length: 6 }, (_, index) => `extra taste ${index + 1}`);
const isIntimacy = (messages: CapabilityLanguageModelMessage[]) =>
  text(messages).includes("their own tastes in sex and intimacy");

/** The run routes on a fake router (GET and POST), answering like Fastify. */
function runRoutes(t: Awaited<ReturnType<typeof storyWorld>>, runKey: string) {
  const routes = new Map<string, (request: unknown, reply: unknown) => unknown>();
  registerRunRoutes(
    {
      get: (path: string, handler: never) => routes.set(`GET ${path}`, handler),
      post: (path: string, handler: never) => routes.set(`POST ${path}`, handler),
    } as never,
    { ...t.deps, handle: createHandle(t.runtime.logger) },
  );
  return async (method: "GET" | "POST", path: string, body: object = {}, params: Record<string, string> = {}) => {
    let status = 200;
    let payload: unknown;
    const reply = {
      status(code: number) {
        status = code;
        return reply;
      },
      send(value: unknown) {
        payload = value;
        return reply;
      },
    };
    const fields = { timeZone: "UTC", debugMode: true };
    const result = await routes.get(`${method} ${path}`)!(
      {
        method,
        url: path,
        body: method === "POST" ? { ...fields, ...body } : undefined,
        params: { run: runKey, ...params },
        query: method === "GET" ? { ...fields, ...body } : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
}

test("the protagonist's role is an NSFW-only, optional preference, never the love interests'", () => {
  assert.equal(normalizeContent({ ...nsfw(), mcRole: "dom" }).mcRole, "dom");
  assert.equal(normalizeContent({ ...nsfw(), mcRole: "brat" }).mcRole, undefined, "only Sub, Dom or Switch");
  assert.equal(normalizeContent(nsfw()).mcRole, undefined, "unspecified by default");
  assert.equal(enforceContent(nsfw({ mcRole: "sub" }), true).mcRole, "sub");
  assert.equal(enforceContent(nsfw({ mcRole: "sub" }), false).mcRole, undefined, "withdrawing 18+ drops it");
  assert.equal(enforceContent({ ...defaultContent(), mcRole: "sub" }, true).mcRole, undefined, "SFW Heat drops it");

  const world = { content: nsfw({ mcRole: "switch" }) } as never;
  const scene = otomeContentContract({ world, lis: [{ name: "Kai" }], kind: "scene" });
  assert.match(scene, /the protagonist is a switch, leading or yielding as the moment asks/);
  assert.match(scene, /never a rule for every scene, and never what a love interest must be/);
  // Dark romance alone is NSFW but no Heat: no role, and an SFW contract never carries one.
  const dark = { content: { ...defaultContent(), darkness: "dark", mcRole: "switch" } } as never;
  assert.doesNotMatch(otomeContentContract({ world: dark, lis: [], kind: "scene" }), /switch/);
  assert.doesNotMatch(otomeContentContract({ world, lis: [], kind: "home" }), /switch/);
});

test("a new bible is asked for intimacy only in an NSFW story, and checkBible keeps or drops it", async () => {
  const t = await storyWorld({ runKey: "r-intim-aaaaaa", content: nsfw() });
  const world = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  const unit = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
  const player = { personaId: "", name: "Ines", pronouns: unit.pronouns, traits: [], goal: "" } as never;
  const ask = (content: ContentSettings) =>
    text(bibleMessages({ world: { ...world, content }, player, member: { unit }, others: [] }));
  assert.match(ask(nsfw()), /"intimacy": \{"preferences": \[""\], "attractions": \[""\], "whenIntimate": ""\}\n\}/);
  assert.match(ask(nsfw()), /kinks and tastes, named plainly\)\. attractions: 2 to 4/);
  assert.doesNotMatch(ask(nsfw()), /non-graphic|never described|with consent/, "it sets no limits of its own");
  assert.match(ask(nsfw()), /whenIntimate: two or three sentences on how they are during sex and intimacy/);
  assert.doesNotMatch(ask(defaultContent()), /intimacy|intimate/i, "an SFW story never asks");
  const askPlayer = (content: ContentSettings) =>
    text(playerBibleMessages({ world: { ...world, content }, player, source: "persona", persona: "Ines, a keeper." }));
  assert.match(askPlayer(nsfw()), /whenIntimate: two or three sentences on how they are during sex and intimacy/);
  assert.doesNotMatch(askPlayer(defaultContent()), /whenIntimate/);

  const written = bible({ intimacy: { preferences: ["  being praised  ", ""], attractions: [] } });
  const kept = checkBible(written, { intimacy: true });
  assert.ok(typeof kept !== "string");
  assert.deepEqual(kept.intimacy, { preferences: ["being praised"], attractions: [] });
  const dropped = checkBible(written, { intimacy: false });
  assert.ok(typeof dropped !== "string");
  assert.equal(dropped.intimacy, undefined);
  const empty = checkBible(bible({ intimacy: { preferences: [" "], attractions: [] } }), { intimacy: true });
  assert.ok(typeof empty !== "string" && empty.intimacy === undefined, "nothing usable is no block");
  // #3222: an edit that empties how they are when intimate keeps it empty; a reply that leaves it empty wrote nothing.
  const emptied = bible({ intimacy: { preferences: ["teasing"], attractions: [], whenIntimate: " " } });
  for (const reply of [false, true]) {
    const checked = checkBible(emptied, { intimacy: true, reply });
    assert.ok(typeof checked !== "string");
    assert.equal(checked.intimacy!.whenIntimate, reply ? undefined : "");
  }

  // The bible step's schema lets an overshoot through, and checkBible trims it to the handful.
  const many = bible({
    intimacy: { preferences: ["first", ...OVERSHOOT, "last"], attractions: [...OVERSHOOT, "7th"] },
  });
  assert.ok(BibleSchema.safeParse(many).success, "an overshoot is not refused");
  const trimmed = checkBible(many, { intimacy: true });
  assert.ok(typeof trimmed !== "string");
  assert.deepEqual(trimmed.intimacy!.preferences, ["first", ...OVERSHOOT.slice(0, INTIMACY_ITEMS_MAX - 1)]);
  assert.equal(trimmed.intimacy!.attractions.length, INTIMACY_ITEMS_MAX);
});

test("an older bible gains only its intimacy block, once, on request; the run view never shows its text", async () => {
  const runKey = "r-intim-bbbbbb";
  let calls = 0;
  const replies = Array.from({ length: 30 }, () => (messages: CapabilityLanguageModelMessage[]) => {
    if (isIntimacy(messages)) {
      calls += 1;
      return json({ intimacy: { ...INTIMACY, preferences: [...INTIMACY.preferences, ...OVERSHOOT] } });
    }
    return messages.some((message) => message.content.includes("chapter planner"))
      ? json(planReply())
      : json(beatReply());
  });
  const t = await storyWorld({ runKey, replies });
  const call = runRoutes(t, runKey);
  const before = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
  // The reply overshoots; the block is trimmed to the handful.
  const FILLED = {
    ...INTIMACY,
    preferences: [...INTIMACY.preferences, ...OVERSHOOT].slice(0, INTIMACY_ITEMS_MAX),
  };

  // An SFW story never writes one.
  const refused = await call("POST", "/runs/:run/lis/:li/intimacy", {}, { li: KAI });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "conflict");
  assert.equal(calls, 0);

  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: nsfw(),
  }));
  const filled = await call("POST", "/runs/:run/lis/:li/intimacy", {}, { li: KAI });
  assert.equal(filled.status, 200, JSON.stringify(filled.body));
  assert.deepEqual(filled.body, { intimacy: true }, "the response carries no text either");
  assert.equal(calls, 1);
  const after = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
  assert.deepEqual(after.bible!.intimacy, FILLED);
  const { intimacy: _added, ...rest } = after.bible!;
  assert.deepEqual(rest, before.bible, "every other bible field is kept");
  assert.equal(after.bibleEdited, before.bibleEdited);
  const prompt = text(t.calls.find((entry) => isIntimacy(entry.messages))!.messages);
  assert.match(prompt, /Every other part of the bible stays as it is/);

  // Never twice: a second press reads the block back with no call.
  assert.equal((await call("POST", "/runs/:run/lis/:li/intimacy", {}, { li: KAI })).status, 200);
  assert.equal(calls, 1);

  // The run view says the block exists, and nothing of what is in it.
  const view = (await call("GET", "/runs/:run")).body.view;
  const kai = view.lis.find((li: { id: string }) => li.id === KAI);
  assert.equal(kai.intimacy, true);
  assert.ok(!JSON.stringify(view).includes("PREF-MARK"));

  // An edit that does not carry the block keeps it.
  const { intimacy: _block, ...edited } = after.bible!;
  const saved = await call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...edited, role: "Harbour pilot" } },
    { li: KAI },
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual((await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.bible!.intimacy, FILLED);

  // Back to SFW: an edit cannot add or change the block, and the one written before is kept as it was.
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: defaultContent(),
  }));
  const sneaked = { ...edited, intimacy: { preferences: ["SNEAKED"], attractions: [] } };
  assert.equal((await call("POST", "/runs/:run/lis/:li/bible", { bible: sneaked }, { li: KAI })).status, 200);
  assert.deepEqual((await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.bible!.intimacy, FILLED);
  const mir = (await t.store.readDoc(unitId(t.runId, MIR), normalizeUnit))!;
  const fresh = { ...mir.bible!, intimacy: { preferences: ["SNEAKED"], attractions: [] } };
  assert.equal((await call("POST", "/runs/:run/lis/:li/bible", { bible: fresh }, { li: MIR })).status, 200);
  assert.equal((await t.store.readDoc(unitId(t.runId, MIR), normalizeUnit))!.bible!.intimacy, undefined);

  // NSFW again: an edit that empties both lists clears the block, and the cast offers to add it again.
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: nsfw(),
  }));
  const blank = { ...edited, intimacy: { preferences: [" "], attractions: [] } };
  const cleared = await call("POST", "/runs/:run/lis/:li/bible", { bible: blank }, { li: KAI });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
  assert.equal(cleared.body.bible.intimacy, undefined, "the edit is not undone");
  assert.equal((await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.bible!.intimacy, undefined);
  const cleanView = (await call("GET", "/runs/:run")).body.view;
  assert.equal(cleanView.lis.find((li: { id: string }) => li.id === KAI).intimacy, undefined);
});

test("scenes draw on the block now and then in an NSFW story; an SFW story's prompts never carry it", async () => {
  for (const content of [nsfw(), defaultContent()]) {
    const runKey = content.heat === "sfw" ? "r-intim-sfw000" : "r-intim-nsfw00";
    const replies = Array.from(
      { length: 30 },
      () => (messages: CapabilityLanguageModelMessage[]) =>
        messages.some((message) => message.content.includes("chapter planner")) ? json(planReply()) : json(beatReply()),
    );
    const t = await storyWorld({ runKey, replies, content });
    // A block kept from before Heat was lowered must not reach an SFW story's prompts.
    await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
      ...unit,
      bible: { ...unit.bible!, intimacy: INTIMACY },
    }));
    assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
    assert.equal(
      (await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" })).status,
      200,
    );
    const plan = text(t.calls[0]!.messages);
    const scene = text(t.calls.find((entry) => text(entry.messages).includes("Narrate node 1 of"))!.messages);
    const run = (await readRun(t.store, t.runId))!;
    const banner = (kind: "memories" | "his-wardrobe") =>
      text(
        bannerPlanMessages({
          ...run,
          kind,
          featured: run.units.find((unit) => unit.id === KAI)!,
          earlierTitles: [],
          memory: "",
        }),
      );
    // A wardrobe banner plans looks only: never their tastes (its Snapshots share the call).
    assert.ok(!banner("his-wardrobe").includes("PREF-MARK"));
    if (content.heat === "sfw") {
      for (const prompt of [plan, scene, banner("memories")]) {
        assert.ok(!prompt.includes("PREF-MARK") && !/intimacy/i.test(prompt));
      }
    } else {
      assert.ok(banner("memories").includes("Kai's tastes in sex and intimacy:"), "a Character Story may draw on it");
      assert.match(
        scene,
        /Kai's tastes in sex and intimacy: into PREF-MARK: being praised; slow teasing; drawn to ATTR-MARK: strong hands\. When a scene turns intimate, Kai acts on them, steering the scene toward them, one or two at a time and different ones from scene to scene, within the content contract; Kai can want other things too\./,
      );
      assert.ok(plan.includes("Kai's tastes in sex and intimacy:"), "planners get it as its own line");
      assert.ok(!plan.includes('"intimacy":'), "never inside the bible's JSON");
    }
  }
});

test("#2570: the protagonist's own tastes follow the PROTAGONIST block under NSFW Heat only, never a Home line pack", async () => {
  const OWN = { preferences: ["MC-PREF: being praised"], attractions: ["MC-ATTR: steady hands"] };
  const line =
    "Ines's own tastes in sex and intimacy: into MC-PREF: being praised; drawn to MC-ATTR: steady hands. When a scene turns intimate, they show in what Ines wants, asks for and enjoys, within the content contract; Ines can want other things too.";
  for (const content of [nsfw(), defaultContent()]) {
    const runKey = content.heat === "sfw" ? "r-mctaste-sfw000" : "r-mctaste-nsfw00";
    const replies = Array.from(
      { length: 30 },
      () => (messages: CapabilityLanguageModelMessage[]) =>
        messages.some((message) => message.content.includes("chapter planner")) ? json(planReply()) : json(beatReply()),
    );
    const t = await storyWorld({ runKey, replies, content });
    // A block kept from before Heat was lowered must not reach an SFW story's prompts.
    await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
      ...player,
      bible: fakePlayerBible({ intimacy: OWN }),
    }));
    assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
    assert.equal(
      (await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" })).status,
      200,
    );
    const plan = text(t.calls[0]!.messages);
    const scene = text(t.calls.find((entry) => text(entry.messages).includes("Narrate node 1 of"))!.messages);
    const run = (await readRun(t.store, t.runId))!;
    const kai = run.units.find((unit) => unit.id === KAI)!;
    const banner = (kind: "memories" | "his-wardrobe") =>
      text(bannerPlanMessages({ ...run, kind, featured: kai, earlierTitles: [], memory: "" }));
    const pack = text(linePackMessages({ world: run.world, player: run.player, unit: kai, stage: 1, withFixed: true }));
    assert.ok(!pack.includes("MC-PREF"), "Home's line packs never carry the protagonist's tastes");
    assert.ok(!banner("his-wardrobe").includes("MC-PREF"), "a wardrobe banner plans looks only");
    if (content.heat === "sfw") {
      assert.equal(protagonistIntimacyLine(run.world, run.player), "");
      for (const prompt of [plan, scene, banner("memories")]) assert.ok(!prompt.includes("MC-PREF"));
    } else {
      assert.equal(protagonistIntimacyLine(run.world, run.player), line);
      // Once, right after the protagonist's block, which ends with the bible's instruction sentences.
      for (const prompt of [plan, scene]) {
        assert.equal(prompt.split(line).length, 2, "once");
        assert.ok(prompt.includes(`to fit the persona.\n${line}\n`), "right after the PROTAGONIST block");
      }
      assert.ok(banner("memories").includes(`\n${line}\n`), "a Character Story may draw on it");
      assert.ok(!plan.includes('"intimacy":'), "never inside any JSON");
      // No tastes written, no line.
      assert.equal(protagonistIntimacyLine(run.world, { name: "Ines", bible: fakePlayerBible() }), "");
      assert.equal(protagonistIntimacyLine(run.world, { name: "Ines" }), "");
    }
  }
});

const WHEN = { [KAI]: "WHEN-KAI: quiet, slow, always watching her face", [MIR]: "WHEN-MIR: loud and laughing." };
const WHEN_INES = "WHEN-INES: shy, lets others lead.";

/** A story whose bibles do not say how anyone is when intimate (but for `given`), answering that call with `reply`. */
async function unsaidStory(
  runKey: string,
  reply: (messages: CapabilityLanguageModelMessage[]) => string,
  { content = nsfw(), given = {} }: { content?: ContentSettings; given?: Record<string, string> } = {},
) {
  const replies = Array.from({ length: 40 }, () => (messages: CapabilityLanguageModelMessage[]) => {
    if (isWhenIntimateCall(messages)) return reply(messages);
    return messages.some((message) => message.content.includes("chapter planner"))
      ? json(planReply())
      : json(beatReply());
  });
  const t = await storyWorld({ runKey, replies, content });
  for (const li of [KAI, MIR]) {
    await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, li)), normalizeUnit, (unit) => {
      const { intimacy: _emptied, ...rest } = unit.bible!;
      return {
        ...unit,
        bible: given[li] === undefined ? rest : { ...rest, intimacy: { ...INTIMACY, whenIntimate: given[li] } },
      };
    });
  }
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    bible: fakePlayerBible({ intimacy: { preferences: ["being praised"], attractions: [] } }),
  }));
  const asked = () => t.calls.filter((entry) => isWhenIntimateCall(entry.messages));
  const beat = (i: number) => t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: String(i) });
  const unit = async (li: string) => (await t.store.readDoc(unitId(t.runId, li), normalizeUnit))!.bible!;
  const ines = async () => (await t.store.readDoc(playerId(t.runId), normalizePlayer))!.bible!;
  const scene = () => text(t.calls.find((entry) => text(entry.messages).includes("Narrate node 1 of"))!.messages);
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  return { ...t, asked, beat, unit, ines, scene };
}
const whenReply = (entries: Record<string, string>) =>
  json({ characters: Object.entries(entries).map(([id, whenIntimate]) => ({ id, whenIntimate })) });

test("#3222: an older NSFW story gains how everyone is when intimate in one call, before its next scene", async () => {
  const t = await unsaidStory("r-when-aaaaaa", () => whenReply({ ...WHEN, protagonist: WHEN_INES }));
  const before = { kai: await t.unit(KAI), ines: await t.ines() };
  assert.equal(t.asked().length, 0, "nothing is asked before a scene is written");
  assert.equal((await t.beat(0)).status, 200);
  assert.equal(t.asked().length, 1);
  const prompt = text(t.asked()[0]!.messages);
  for (const id of [KAI, MIR, "protagonist"]) assert.ok(prompt.includes(`id ${id}: `), id);
  assert.ok(!prompt.includes('"identityLine"'), "the drawing fields are left out");

  // Only that text is added: someone with no tastes written has none afterwards either.
  assert.deepEqual(await t.unit(KAI), {
    ...before.kai,
    intimacy: { preferences: [], attractions: [], whenIntimate: WHEN[KAI] },
  });
  assert.deepEqual(await t.ines(), { ...before.ines, intimacy: { ...before.ines.intimacy!, whenIntimate: WHEN_INES } });

  // The very scene it was asked for is written with it.
  const scene = t.scene();
  assert.ok(
    scene.includes(`How Kai is during sex and intimacy: ${WHEN[KAI]}. Every intimate scene shows it, in new ways.`),
  );
  assert.ok(
    scene.includes(`How Ines is during sex and intimacy: ${WHEN_INES} Every intimate scene shows it, in new ways.\n`),
  );
  assert.ok(!scene.includes("Kai's tastes in sex and intimacy"), "no tastes, no line for them");

  await t.settle();
  assert.equal((await t.beat(1)).status < 500, true);
  await t.settle();
  assert.equal(t.asked().length, 1, "never asked again");
});

test("#3222: a text the player wrote or emptied stays, and an SFW story is never asked for one", async () => {
  const t = await unsaidStory("r-when-bbbbbb", () => whenReply({ protagonist: WHEN_INES }), {
    given: { [KAI]: "MINE: hers alone.", [MIR]: "" },
  });
  assert.equal((await t.beat(0)).status, 200);
  assert.equal(t.asked().length, 1);
  const prompt = text(t.asked()[0]!.messages);
  assert.ok(!prompt.includes(`id ${KAI}: `) && !prompt.includes(`id ${MIR}: `), "only who it is missing for");
  assert.deepEqual((await t.unit(KAI)).intimacy, { ...INTIMACY, whenIntimate: "MINE: hers alone." });
  assert.deepEqual((await t.unit(MIR)).intimacy, { ...INTIMACY, whenIntimate: "" });
  const scene = t.scene();
  assert.match(scene, /How Kai is during sex and intimacy: MINE: hers alone\. Every intimate/);
  assert.match(scene, /Kai's tastes in sex and intimacy: into PREF-MARK/);

  const sfw = await unsaidStory("r-when-sfw000", () => whenReply({ ...WHEN }), { content: defaultContent() });
  assert.equal((await sfw.beat(0)).status, 200);
  assert.equal(sfw.asked().length, 0);
  assert.ok(!/during sex and intimacy/.test(sfw.scene()));
});

test("#3222: a call that fails never holds up the story, and is asked again only in another chapter", async () => {
  const t = await unsaidStory("r-when-cccccc", () => "not JSON");
  assert.equal((await t.beat(0)).status, 200);
  const first = t.asked().length;
  assert.ok(first >= 1 && first <= 2, "one call and at most its repair turn");
  assert.equal((await t.unit(KAI)).intimacy, undefined);
  await t.settle();
  await t.beat(1);
  await t.settle();
  assert.equal(t.asked().length, first, "not before every scene of the chapter");

  // A save that fails after another went through: the scene still sends what was saved.
  const half = await unsaidStory("r-when-hhhhhh", () => whenReply({ ...WHEN, protagonist: WHEN_INES }));
  const update = half.store.updateDoc.bind(half.store);
  half.store.updateDoc = (async (target: { id: string }, ...rest: unknown[]) => {
    if (target.id === unitId(half.runId, MIR)) throw new Error("disk full");
    return (update as (...args: unknown[]) => unknown)(target, ...rest);
  }) as never;
  assert.equal((await half.beat(0)).status, 200);
  assert.ok(half.scene().includes("WHEN-KAI") && !half.scene().includes("WHEN-MIR"));

  // The repair turn's reply is taken as far as it goes: whoever it names gains it, the others are asked for later.
  const partly = await unsaidStory("r-when-dddddd", () => whenReply({ [KAI]: WHEN[KAI]! }));
  assert.equal((await partly.beat(0)).status, 200);
  assert.equal(partly.asked().length, 2);
  assert.equal((await partly.unit(KAI)).intimacy!.whenIntimate, WHEN[KAI]);
  assert.equal((await partly.unit(MIR)).intimacy, undefined);
});

test("#3222: adding tastes keeps how they are when intimate, and an edit or a grown bible that leaves it out does too", async () => {
  const runKey = "r-when-eeeeee";
  const t = await storyWorld({ runKey, content: nsfw(), replies: [json({ intimacy: INTIMACY })] });
  const set = (whenIntimate: string) =>
    t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
      ...unit,
      bible: { ...unit.bible!, intimacy: { preferences: [], attractions: [], whenIntimate } },
    }));
  await set("KEPT: gentle.");
  const call = runRoutes(t, runKey);
  const kai = async () => (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.bible!;
  const offered = async () =>
    (await call("GET", "/runs/:run")).body.view.lis.find((li: { id: string }) => li.id === KAI).intimacy;
  assert.equal(await offered(), undefined, "the cast still offers to add the tastes");
  assert.equal((await call("POST", "/runs/:run/lis/:li/intimacy", {}, { li: KAI })).status, 200);
  assert.deepEqual((await kai()).intimacy, { ...INTIMACY, whenIntimate: "KEPT: gentle." });
  assert.equal(await offered(), true);

  // A page opened before it was written sends the tastes alone; a new text or an emptied one is the player's.
  const save = (intimacy: object) =>
    call("POST", "/runs/:run/lis/:li/bible", { bible: { ...bible(), intimacy } }, { li: KAI });
  for (const [sent, kept] of [
    [{ preferences: ["new"], attractions: [] }, "KEPT: gentle."],
    [{ preferences: ["new"], attractions: [], whenIntimate: "Mine." }, "Mine."],
    [{ preferences: ["new"], attractions: [], whenIntimate: "" }, ""],
  ] as const) {
    assert.equal((await save(sent)).status, 200);
    assert.deepEqual((await kai()).intimacy, { preferences: ["new"], attractions: [], whenIntimate: kept });
  }

  await set("KEPT: gentle.");
  const run = (await readRun(t.store, t.runId))!;
  const grown = (intimacy: object) => {
    const changes = growthChanges(
      { characters: [{ id: KAI, changed: true, bible: { intimacy } }] },
      { world: run.world, units: run.units, player: run.player },
    );
    assert.ok(typeof changes !== "string", String(changes));
    return (changes[0]!.after as { intimacy: object }).intimacy;
  };
  assert.deepEqual(grown({ preferences: ["bolder"], attractions: [] }), {
    preferences: ["bolder"],
    attractions: [],
    whenIntimate: "KEPT: gentle.",
  });
  assert.deepEqual(grown({ preferences: [], attractions: [], whenIntimate: "Surer now." }), {
    preferences: [],
    attractions: [],
    whenIntimate: "Surer now.",
  });
});

test("#3222: a chapter begun before it was written sends it too, whichever chapter it was written in", async () => {
  const t = await unsaidStory("r-when-ffffff", () => whenReply({ ...WHEN, protagonist: WHEN_INES }));
  assert.equal((await t.beat(0)).status, 200);
  await t.settle();
  const cards = async () => (await t.store.readDoc(chapterId(t.runId, "main-1"), normalizeChapter))!.cards!;
  assert.ok((await cards()).includes("WHEN-KAI"));
  // Another chapter's fill changes only the bible; the cards this one keeps (#2710) still say what they said.
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    bible: { ...unit.bible!, intimacy: { ...unit.bible!.intimacy!, whenIntimate: "REWRITTEN-KAI: bolder." } },
  }));
  const before = t.calls.length;
  const again = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", { rewrite: true }, { key: "main-1", i: "0" });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  const scene = text(t.calls.slice(before).flatMap((entry) => entry.messages));
  assert.ok(scene.includes("REWRITTEN-KAI") && !scene.includes("WHEN-KAI"));
  assert.ok((await cards()).includes("REWRITTEN-KAI"));
});

test("#3222: Messages, the group chat and Goodnight carry it with the tastes under NSFW Heat only", async () => {
  const t = await storyWorld({ runKey: "r-when-gggggg", content: nsfw() });
  const run = (await readRun(t.store, t.runId))!;
  const kai = {
    ...run.units.find((unit) => unit.id === KAI)!,
    bible: bible({ intimacy: { ...INTIMACY, whenIntimate: WHEN[KAI] } }),
  };
  const player = { ...run.player, bible: fakePlayerBible({ intimacy: { ...INTIMACY, whenIntimate: WHEN_INES } }) };
  const liState = run.state.lis[KAI]!;
  const prompts = (content: ContentSettings) => {
    const world = { ...run.world, content };
    const chat = { world, player, tail: [], memories: [], story: "" };
    return {
      messages: text(chatReplyMessages({ ...chat, unit: kai, liState })),
      group: text(groupChatMessages({ ...chat, members: [{ unit: kai, liState, stickers: [] }], yours: [] })),
      goodnight: text(
        goodnightMessages({
          world,
          player,
          unit: kai,
          liState,
          today: { weekday: "Monday", hour: 22, special: [] },
          recalled: "",
          offscreen: "",
          recent: [],
        }),
      ),
    };
  };
  const open = prompts(nsfw());
  for (const [where, prompt] of Object.entries(open)) {
    assert.equal(prompt.split(`How Kai is during sex and intimacy: ${WHEN[KAI]}`).length, 2, where);
    assert.equal(prompt.split("Kai's tastes in sex and intimacy: into PREF-MARK").length, 2, where);
  }
  // The player writes their own messages, so only Goodnight, which they never speak in, says how they are.
  assert.ok(open.goodnight.includes(`How Ines is during sex and intimacy: ${WHEN_INES}`));
  assert.ok(!open.messages.includes("WHEN-INES") && !open.group.includes("WHEN-INES"));
  for (const prompt of Object.values(prompts(defaultContent()))) {
    assert.doesNotMatch(prompt, /during sex and intimacy|tastes in sex|WHEN-/);
  }
});

test("#3225: on NovelAI, an explicit picture's writer knows what each person usually wears, for the others' negatives alone", async () => {
  const t = await storyWorld({ runKey: "r-worn-aaaaaa", content: nsfw({ heat: "explicit" }) });
  const { world } = (await readRun(t.store, t.runId))!;
  const person = (name: string, outfitLine: string) => ({
    name,
    identityLine: `${name}-HAIR`,
    outfitLine,
    presentation: "person" as const,
  });
  const write = (people: ReturnType<typeof person>[], { explicit = true, captions = true } = {}) =>
    cgWriterMessages({
      world: { ...world, images: { ...world.images, rating: "explicit" } },
      style: { tagged: true, captions: true } as never,
      people: people as never,
      lines: ["They kiss."],
      at: 0,
      explicit,
      captions,
    }).map((message) => message.content);
  const two = [person("Ines", "grey coat"), person("Kai", "silver earring, brass loupe")];
  const [system, user] = write(two);
  assert.match(system!, /\(hair, eyes, clothing, accessories\) that must not show on this person/);
  assert.match(
    user!,
    /THE PEOPLE IN THE FRAME\nInes: Ines-HAIR\nKai: Kai-HAIR\n\nWHAT EACH OF THEM USUALLY WEARS \(only for the others' "negativePrompt"; never draw it from here\)\nInes: grey coat\nKai: silver earring, brass loupe\n/,
  );
  // Their clothes are beside their look already when the moment is not explicit, and without captions nobody has a list.
  for (const prompt of [
    write(two, { explicit: false })[1]!,
    write(two, { captions: false })[1]!,
    write([two[1]!])[1]!,
  ]) {
    assert.ok(!prompt.includes("USUALLY WEARS"));
  }
});
