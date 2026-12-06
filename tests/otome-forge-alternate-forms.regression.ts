// Otome Hearth #2646: alternative forms for love interests (bible generation + editor toggle, always offered in
// chapterWardrobe alongside Underwear, keepLikeness true vs false art/expressions/CGs, and spoiler protection in the
// Wardrobe until first story appearance or manual reveal).
import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import {
  altFormItemId,
  parseAltFormItemId,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/alternate-form.ts";
import type {
  Chapter,
  ImageSettings,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { bibleProblem } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bible.ts";
import { costumeItemId } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/costumes.ts";
import {
  BASE_LOOK,
  SCENE_LOOKS,
  SCENE_OFFERED_MAX,
  type LookView,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wardrobe.ts";
import {
  collectionOf,
  isItemId,
  type Item,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import { cgSubjects } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cg.ts";
import type {
  ImageRequest,
  PortraitRequest,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import type {
  OtomeReply,
  RouteDeps,
  RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  beatId,
  chapterId,
  itemId,
  runDocTarget,
  stateId,
  unitId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { syncAlternateFormItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/alternate-form.ts";
import {
  bibleMessages,
  expressionPrompt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { registerItemRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/items.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { registerStoryRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/story.ts";
import { registerWardrobeRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/wardrobe.ts";
import {
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  normalizeBeat,
  normalizeChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import {
  BibleReplySchema,
  normalizeUnit,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { checkBible } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/bible.ts";
import { chapterWardrobe } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/scene-looks.ts";
import { fakeImages, setImages, until } from "./fixtures/otome-forge-art.ts";
import {
  KAI,
  MIR,
  at,
  beatReply,
  confrontationReply,
  isConfrontationPrompt,
  json,
  planReply,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";

type Messages = CapabilityLanguageModelMessage[];
const whole = (messages: Messages) => messages.map((message) => message.content).join("\n\n");
const isPlanner = (messages: Messages) =>
  messages.some((message) => message.role === "system" && message.content.includes("chapter planner"));
const nodeOf = (messages: Messages) => Number(/Narrate node (\d+) of/.exec(messages.at(-1)!.content)?.[1] ?? 0) - 1;

function altRoutes(deps: RouteDeps, runKey: string) {
  const handlers = new Map<string, RouteHandler>();
  const router = {
    get: (path: string, handler: RouteHandler) => void handlers.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => void handlers.set(`POST ${path}`, handler),
  };
  registerRunRoutes(router, deps);
  registerWardrobeRoutes(router, deps);
  registerItemRoutes(router, deps);
  registerStoryRoutes(router, deps);
  return async (
    method: "GET" | "POST",
    path: string,
    body: object = {},
    params: Record<string, string> = {},
    query: Record<string, string> = {},
  ) => {
    const handler = handlers.get(`${method} ${path}`);
    assert.ok(handler, `no route ${method} ${path}`);
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(code) {
        status = code;
        return reply;
      },
      send(data) {
        payload = data;
        return reply;
      },
    };
    const result = await handler(
      {
        method,
        url: path,
        body: method === "POST" ? { debugMode: true, ...body } : undefined,
        params: { run: runKey, ...params },
        query,
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
}

async function altWorld(
  runKey: string,
  {
    images: settings,
    replies,
  }: { images?: Partial<ImageSettings>; replies?: Parameters<typeof storyWorld>[0]["replies"] } = {},
) {
  const t = await storyWorld({ runKey, replies });
  if (settings) await setImages(t.store, t.runId, { connectionId: "conn-image", ...settings });
  const fake = fakeImages();
  const outfitCalls: PortraitRequest[] = [];
  const imageCalls: ImageRequest[] = [];
  const deletedGalleryIds: string[] = [];
  const deps: RouteDeps = {
    ...t.deps,
    images: {
      ...fake.images,
      async generateOutfit(request) {
        outfitCalls.push(request);
        return fake.images.generatePortrait(request);
      },
      async generateImage(request) {
        imageCalls.push(request);
        return fake.images.generateImage(request);
      },
      async deleteGalleryImage(id) {
        deletedGalleryIds.push(id);
        return true;
      },
    },
  };
  const call = altRoutes(deps, runKey);
  const readAltItem = (li: string) => t.store.readDoc(itemId(t.runId, altFormItemId(li)), normalizeItem);
  const unit = async (li: string) => (await t.store.readDoc(unitId(t.runId, li), normalizeUnit))!;
  const settle = async () => {
    for (let round = 0; round < 50; round += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      await runForeground(t.runId, async () => undefined);
    }
  };
  return { ...t, ...fake, deps, call, readAltItem, unit, settle, outfitCalls, imageCalls, deletedGalleryIds };
}

test("#2646: alternate form ids, P3 bible schema/checkBible, and bibleProblem validation", async () => {
  const id = altFormItemId(KAI);
  assert.equal(id, `alt-form-${KAI}`);
  assert.equal(parseAltFormItemId(id), KAI);
  assert.equal(parseAltFormItemId("his-wardrobe-0-f"), null);
  assert.equal(isItemId(id), true);
  assert.equal(collectionOf(id), "wardrobe");

  const t = await altWorld("r-altschema-aaaaaa");
  const kai = await t.unit(KAI);
  const baseBible = kai.bible!;

  // P3 bible prompt asks for hasAlternateForm and alternateForm.
  const run = (await readRun(t.store, t.runId))!;
  const promptText = whole(bibleMessages({ world: run.world, player: run.player, member: { unit: kai }, others: [] }));
  assert.ok(promptText.includes('"hasAlternateForm": false'));
  assert.ok(promptText.includes("keepLikeness"));

  // hasAlternateForm: false drops alternateForm cleanly.
  const noAltReply = BibleReplySchema.parse({ ...baseBible, hasAlternateForm: false, alternateForm: null });
  const checkedNoAlt = checkBible(noAltReply);
  assert.ok(typeof checkedNoAlt !== "string");
  assert.equal(checkedNoAlt.alternateForm, undefined);

  // hasAlternateForm: true without details asks for repair.
  const missingAlt = BibleReplySchema.parse({ ...baseBible, hasAlternateForm: true });
  assert.equal(typeof checkBible(missingAlt), "string");

  // hasAlternateForm: true with valid alternateForm keeps trimmed fields and strips hasAlternateForm.
  const withAltReply = BibleReplySchema.parse({
    ...baseBible,
    hasAlternateForm: true,
    alternateForm: {
      name: "  Plague Doctor Disguise  ",
      visualDescription: "  beaked dark mask, hooded cloak, leather gloves  ",
      keepLikeness: true,
    },
  });
  const checkedWithAlt = checkBible(withAltReply);
  assert.ok(typeof checkedWithAlt !== "string");
  assert.deepEqual(checkedWithAlt.alternateForm, {
    name: "Plague Doctor Disguise",
    visualDescription: "beaked dark mask, hooded cloak, leather gloves",
    keepLikeness: true,
  });
  assert.equal("hasAlternateForm" in checkedWithAlt, false);

  // bibleProblem catches an enabled alternateForm with blank name or visualDescription.
  assert.equal(
    bibleProblem({ ...baseBible, alternateForm: { name: "   ", visualDescription: "wolf", keepLikeness: false } }),
    "alternateForm",
  );
  assert.equal(
    bibleProblem({ ...baseBible, alternateForm: { name: "Wolf", visualDescription: "", keepLikeness: false } }),
    "alternateForm",
  );
  assert.equal(
    bibleProblem({
      ...baseBible,
      alternateForm: { name: "Wolf", visualDescription: "giant silver wolf", keepLikeness: false },
    }),
    null,
  );
});

test("#2646: toggling alternate form in an existing story bible creates, paints (keepLikeness true/false), repaints on edit, and removes on toggle off", async () => {
  const t = await altWorld("r-altedit-aaaaaa", { images: {} });
  const kai = await t.unit(KAI);
  const portrait = "/api/global-gallery/file/kai-base.png";
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (current) => ({
    ...current,
    portrait,
    identityLine: "tall man, silver hair, amber eyes",
    outfitLine: "dark coat",
  }));

  // 1. Toggle ON with keepLikeness: true (disguise) -> starts revealed and paints via generateOutfit with likeness.
  const disguise = {
    name: "Masked Disguise",
    visualDescription: "porcelain half-mask, long black cloak, dark hood",
    keepLikeness: true,
  };
  const saved1 = await t.call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...kai.bible!, alternateForm: disguise } },
    { li: KAI },
  );
  assert.equal(saved1.status, 200, JSON.stringify(saved1.body));
  await until(async () => (await t.readAltItem(KAI))?.art?.state === "ready", "disguise painted");
  assert.equal(t.outfitCalls.length, 1, "keepLikeness: true paints via generateOutfit");
  assert.equal(t.imageCalls.length, 0, "did not bypass generateOutfit");
  assert.equal(t.outfitCalls[0]!.unit.portrait, portrait, "base portrait sent as likeness reference");
  assert.ok(t.outfitCalls[0]!.prompt.includes("tall man, silver hair, amber eyes"), "includes base identityLine");
  assert.ok(t.outfitCalls[0]!.prompt.includes("porcelain half-mask"), "includes disguise description");

  const item1 = (await t.readAltItem(KAI))!;
  assert.equal(item1.spoilered, undefined, "manually enabled alternate form starts revealed");
  const ward1 = await t.call("GET", "/runs/:run/wardrobe");
  const altCard1 = (ward1.body.him[KAI] as LookView[]).find((look) => look.id === altFormItemId(KAI));
  assert.ok(altCard1);
  assert.equal(altCard1.name, "Masked Disguise");
  assert.equal(altCard1.alternateForm, true);
  assert.equal(altCard1.spoilered, undefined);
  assert.equal(altCard1.wearable, true);

  // 2. Rename ONLY -> updates item and unit.outfits without repainting.
  const renamed = await t.call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...kai.bible!, alternateForm: { ...disguise, name: "Harbinger Disguise" } } },
    { li: KAI },
  );
  assert.equal(renamed.status, 200);
  await t.settle();
  assert.equal(t.outfitCalls.length, 1, "name-only edit does not repaint");
  assert.equal(t.imageCalls.length, 0);
  assert.equal((await t.unit(KAI)).outfits.find((o) => o.id === altFormItemId(KAI))?.name, "Harbinger Disguise");

  // 3. Switch to keepLikeness: false (werewolf) -> repaints via generateImage with NO likeness reference or base identityLine.
  const wolf = {
    name: "Werewolf Form",
    visualDescription: "massive silver-furred werewolf, glowing amber eyes, torn cloak scraps",
    keepLikeness: false,
  };
  const saved2 = await t.call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...kai.bible!, alternateForm: wolf } },
    { li: KAI },
  );
  assert.equal(saved2.status, 200);
  await until(
    async () => t.imageCalls.length === 1 && (await t.readAltItem(KAI))?.art?.state === "ready",
    "wolf painted",
  );
  assert.equal(t.outfitCalls.length, 1, "keepLikeness: false did not call generateOutfit");
  assert.equal(t.imageCalls.length, 1, "keepLikeness: false painted via generateImage without likeness");
  assert.equal(t.imageCalls[0]!.referenceImages, undefined, "no likeness reference attached");
  assert.ok(!t.imageCalls[0]!.prompt.includes("tall man, silver hair"), "no base human identityLine");
  assert.ok(!t.imageCalls[0]!.prompt.includes("If a reference picture"), "no likeness reference note");
  assert.ok(t.imageCalls[0]!.prompt.includes("massive silver-furred werewolf"));

  // Wear the werewolf form, then verify expressions & CGs respect keepLikeness: false.
  const worn = await t.call("POST", "/runs/:run/wardrobe/wear", { owner: KAI, look: altFormItemId(KAI) });
  assert.equal(worn.status, 200);
  const wolfUnit = await t.unit(KAI);
  const wolfOutfit = wolfUnit.outfits.find((o) => o.id === altFormItemId(KAI))!;
  assert.equal(wolfOutfit.keepLikeness, false);

  const run = (await readRun(t.store, t.runId))!;
  const expr = expressionPrompt({
    unit: wolfUnit,
    base: wolfOutfit.url,
    face: "angry",
    world: run.world,
    style: { styleText: "", positiveTags: "", negativeTags: "" },
  });
  assert.ok(
    !expr.prompt.includes("tall man, silver hair"),
    "expression edit on non-likeness form omits base identityLine",
  );

  const subjects = cgSubjects([KAI], [wolfUnit], run.player);
  assert.equal(subjects[0]!.person.identityLine, "", "CG on non-likeness form omits base identityLine");
  assert.equal(subjects[0]!.likeness?.cardId, undefined, "CG on non-likeness form omits card fallback");

  // 4. Toggle OFF -> removes item, removes from owned & unit.outfits, and resets wornOutfit back to base.
  const { alternateForm: _off, ...bibleWithoutAlt } = kai.bible!;
  const savedOff = await t.call("POST", "/runs/:run/lis/:li/bible", { bible: bibleWithoutAlt }, { li: KAI });
  assert.equal(savedOff.status, 200);
  assert.equal(await t.readAltItem(KAI), null, "alternate form item document deleted");
  assert.equal((await t.state()).owned.items.includes(altFormItemId(KAI)), false);
  const afterOff = await t.unit(KAI);
  assert.equal(afterOff.wornOutfit, undefined, "wornOutfit resets to base when alternate form is turned off");
  assert.equal(
    afterOff.outfits.some((o) => o.id === altFormItemId(KAI)),
    false,
  );
  assert.ok(t.deletedGalleryIds.length >= 1, "old gallery image released");
});

test("#2646: AI-created alternate forms start spoilered in Wardrobe, stay offered in chapterWardrobe, and unspoiler on first scene appearance or manual reveal", async () => {
  const t = await altWorld("r-altspoiler-aaaaaa", {
    replies: Array.from({ length: 40 }, () => (messages: Messages) => {
      if (isPlanner(messages)) return json(planReply());
      if (isConfrontationPrompt(messages)) return json(confrontationReply());
      // Kai shifts into his alternate form in node 0 (copying the prompt tag to test stripping too).
      return json(beatReply(nodeOf(messages) === 0 ? { wear: { Kai: "Doctor Disguise (alternate form)" } } : {}));
    }),
  });

  // Create spoilered AI-generated alternate forms for Kai and Mireille, both painted.
  await syncAlternateFormItem(
    t.deps,
    t.runId,
    KAI,
    { name: "Doctor Disguise", visualDescription: "plague mask, dark coat", keepLikeness: true },
    { revealed: false, paint: false },
  );
  await syncAlternateFormItem(
    t.deps,
    t.runId,
    MIR,
    { name: "Shadow Form", visualDescription: "cloaked silhouette, glowing violet eyes", keepLikeness: false },
    { revealed: false, paint: false },
  );
  for (const [li, url] of [
    [KAI, "/api/global-gallery/file/kai-alt.png"],
    [MIR, "/api/global-gallery/file/mir-alt.png"],
  ] as const) {
    await t.store.updateDoc(runDocTarget("item", itemId(t.runId, altFormItemId(li))), normalizeItem, (current) => ({
      ...current,
      art: { state: "ready", at, url, ref: `global-gallery:${li}-alt` },
    }));
  }

  // Wardrobe conceals spoilered forms completely and blocks wearing/prompting them.
  const wardBefore = await t.call("GET", "/runs/:run/wardrobe");
  const kaiCardBefore = (wardBefore.body.him[KAI] as LookView[]).find((look) => look.id === altFormItemId(KAI))!;
  assert.equal(kaiCardBefore.spoilered, true);
  assert.equal(kaiCardBefore.alternateForm, true);
  assert.equal(kaiCardBefore.wearable, false);
  assert.equal(kaiCardBefore.name, "", "spoilered name is not leaked");
  assert.equal(kaiCardBefore.description, undefined, "spoilered visualDescription is not leaked");
  assert.equal(kaiCardBefore.url, undefined, "spoilered artwork URL is not leaked");
  assert.equal(kaiCardBefore.item?.title, "", "spoilered item title is not leaked");

  assert.equal(
    (await t.call("POST", "/runs/:run/wardrobe/wear", { owner: KAI, look: altFormItemId(KAI) })).status,
    409,
  );
  assert.equal(
    (await t.call("POST", "/runs/:run/items/:item/art/prompt", {}, { item: altFormItemId(KAI) })).status,
    409,
  );
  assert.equal((await t.call("POST", "/runs/:run/items/:item/open", {}, { item: altFormItemId(KAI) })).status, 409);

  // Even while spoilered, chapterWardrobe attaches both Underwear and Alternate Form alongside full random slots.
  const extraLooks: Item[] = [
    ...["l1", "l2", "l3"].map((slot, n) => ({
      id: `his-wardrobe-0-${slot}`,
      kind: "his-look3" as const,
      banner: "his-wardrobe-0",
      li: KAI,
      title: `Coat ${n}`,
      look: { name: `Coat ${n}`, outfitLine: "coat" },
      art: { state: "ready" as const, at, url: `/api/global-gallery/file/c${n}.png` },
      story: null,
      createdAt: at,
    })),
    ...["a1", "a2", "a3"].map((slot, n) => ({
      id: `his-wardrobe-1-${slot}`,
      kind: "his-look4" as const,
      banner: "his-wardrobe-1",
      li: KAI,
      title: `Shirt ${n}`,
      look: { name: `Shirt ${n}`, outfitLine: "shirt" },
      art: { state: "ready" as const, at, url: `/api/global-gallery/file/s${n}.png` },
      story: null,
      createdAt: at,
    })),
    {
      id: "his-wardrobe-1-f",
      kind: "his-look5",
      banner: "his-wardrobe-1",
      li: KAI,
      title: "Gala",
      look: { name: "Gala", outfitLine: "tuxedo" },
      art: { state: "ready", at, url: "/api/global-gallery/file/gala.png" },
      story: null,
      createdAt: at,
    },
    {
      id: costumeItemId("underwear", KAI),
      kind: "his-look4",
      banner: "shop",
      li: KAI,
      title: "Briefs",
      look: { name: "Briefs", outfitLine: "briefs" },
      art: { state: "ready", at, url: "/api/global-gallery/file/briefs.png" },
      story: null,
      createdAt: at,
    },
  ];
  for (const item of extraLooks) {
    await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, item.id)), normalizeItem, () => item);
  }
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, items: [...state.owned.items, ...extraLooks.map((item) => item.id)] },
  }));
  const testChapter: Chapter = {
    key: "main-99",
    kind: "main",
    number: 99,
    title: "Test",
    nodes: [{ i: 0, kind: "beat", guide: "Node 0.", cast: [KAI] }],
    createdAt: at,
    connectionId: "conn-1",
    model: "m",
  };
  await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, "main-99")), normalizeChapter, () => testChapter);
  const picked = await chapterWardrobe(t.deps, t.runId, testChapter, (await readRun(t.store, t.runId))!, {
    underway: false,
  });
  assert.equal(picked.offered[KAI]!.length, SCENE_OFFERED_MAX, "everyday + 3/2/1 + underwear + alternate form");
  assert.ok(picked.offered[KAI]!.includes(altFormItemId(KAI)), "alternate form always included");
  assert.ok(picked.offered[KAI]!.includes(costumeItemId("underwear", KAI)), "underwear always included");
  assert.equal(
    picked.offered[KAI]!.filter((id) => id.startsWith("his-wardrobe-1-a")).length,
    SCENE_LOOKS[4],
    "alternate form takes none of the random 4★ slots",
  );
  // Remove scratch chapter so POST /chapters/next can plan main-1 cleanly.
  await t.store.removeDoc(chapterId(t.runId, "main-99"));

  // Now play main-1 node 0 where Kai switches into "Doctor Disguise (alternate form)".
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  const beatResp = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" });
  assert.equal(beatResp.status, 200, JSON.stringify(beatResp.body));
  await t.settle();

  // Prompt tagged it `(alternate form)` and beat.wear matched it cleanly.
  const scenePrompt = whole(
    t.calls.filter((call) => !isPlanner(call.messages) && nodeOf(call.messages) === 0).at(-1)!.messages,
  );
  assert.ok(scenePrompt.includes('"Doctor Disguise" (alternate form)'), "prompt tags alternate form");
  const savedBeat = (await t.store.readDoc(beatId(t.runId, "main-1", 0), normalizeBeat))!;
  assert.deepEqual(savedBeat.wear, { [KAI]: altFormItemId(KAI) });

  // Serving that beat automatically revealed Kai's alternate form in the Wardrobe, while Mireille's stays spoilered!
  const wardAfterBeat = await t.call("GET", "/runs/:run/wardrobe");
  const kaiCardAfter = (wardAfterBeat.body.him[KAI] as LookView[]).find((look) => look.id === altFormItemId(KAI))!;
  assert.equal(kaiCardAfter.spoilered, undefined, "auto-revealed once shown in story");
  assert.equal(kaiCardAfter.name, "Doctor Disguise");
  assert.equal(kaiCardAfter.wearable, true);
  assert.equal(kaiCardAfter.url, "/api/global-gallery/file/kai-alt.png");

  const mirCardStillSpoilered = (wardAfterBeat.body.him[MIR] as LookView[]).find(
    (look) => look.id === altFormItemId(MIR),
  )!;
  assert.equal(mirCardStillSpoilered.spoilered, true, "unseen alternate form stays spoilered");

  // Manual Reveal spoiler button unspoilers Mireille's alternate form.
  const revealed = await t.call("POST", "/runs/:run/wardrobe/reveal", { look: altFormItemId(MIR) });
  assert.equal(revealed.status, 200, JSON.stringify(revealed.body));
  const mirCardAfter = (revealed.body.wardrobe.him[MIR] as LookView[]).find((look) => look.id === altFormItemId(MIR))!;
  assert.equal(mirCardAfter.spoilered, undefined);
  assert.equal(mirCardAfter.name, "Shadow Form");
  assert.equal(mirCardAfter.wearable, true);
  assert.equal(
    (await t.call("POST", "/runs/:run/wardrobe/wear", { owner: MIR, look: altFormItemId(MIR) })).status,
    200,
  );
});
