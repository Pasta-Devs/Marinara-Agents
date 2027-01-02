// Otome Hearth #2646: alternative forms for love interests (bible generation + editor toggle, always offered in
// chapterWardrobe alongside Underwear, keepLikeness true vs false art/expressions/CGs, and spoiler protection in the
// Wardrobe until first story appearance or manual reveal).
import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import { playerPortraitUrl } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/accent.ts";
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
  cgPrompt,
  expressionPrompt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { readChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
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

  // hasAlternateForm: false drops even a valid non-null alternateForm cleanly (#11).
  const validAlt = {
    name: "  Plague Doctor Disguise  ",
    visualDescription: "  beaked dark mask, hooded cloak, leather gloves  ",
    keepLikeness: true,
  };
  const noAltReply = BibleReplySchema.parse({ ...baseBible, hasAlternateForm: false, alternateForm: validAlt });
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
    alternateForm: validAlt,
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
    cardId: "card-kai-1",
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
  assert.ok(
    !t.outfitCalls[0]!.prompt.includes("tall man, silver hair, amber eyes"),
    "omits conflicting base identityLine when a likeness reference is attached so the model does not draw two figures",
  );
  assert.ok(t.outfitCalls[0]!.prompt.includes("porcelain half-mask"), "includes disguise description");
  assert.ok(t.outfitCalls[0]!.prompt.includes("solo, single character"), "enforces a single figure in positive prompt");
  assert.ok(
    t.outfitCalls[0]!.prompt.includes("Draw only one single figure of Kai in this alternate form"),
    "instructs image model not to draw a side-by-side comparison with the reference look",
  );
  assert.ok(
    t.outfitCalls[0]!.negativePrompt.includes("side by side") &&
      t.outfitCalls[0]!.negativePrompt.includes("two people"),
    "adds anti-comparison negatives for alternate forms",
  );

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
  assert.ok(
    t.imageCalls[0]!.prompt.includes("solo, single character") &&
      t.imageCalls[0]!.prompt.includes("Draw only one single figure in this alternate form"),
    "keepLikeness: false still enforces a single figure",
  );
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

  // Compare CG subjects with keepLikeness: true vs keepLikeness: false (real cardId + portrait present, #3 & #12).
  const likenessUnit = {
    ...wolfUnit,
    outfits: wolfUnit.outfits.map((o) => (o.id === altFormItemId(KAI) ? { ...o, keepLikeness: true } : o)),
  };
  const likenessSubjects = cgSubjects([KAI], [likenessUnit], run.player);
  assert.equal(likenessSubjects[0]!.likeness?.cardId, "card-kai-1", "keepLikeness: true retains cardId");
  assert.ok(likenessSubjects[0]!.person.identityLine.includes("tall man, silver hair"));

  const subjects = cgSubjects([KAI], [wolfUnit], run.player);
  assert.equal(subjects[0]!.image?.cardId, undefined, "CG on non-likeness form omits image.cardId");
  assert.equal(subjects[0]!.image?.portrait, undefined, "CG on non-likeness form omits image.portrait");
  assert.equal(subjects[0]!.likeness?.cardId, undefined, "CG on non-likeness form omits card fallback");
  assert.equal(
    subjects[0]!.person.identityLine,
    wolf.visualDescription,
    "non-likeness form places visualDescription in identityLine so explicit CGs keep anatomy",
  );
  assert.equal(subjects[0]!.person.outfitLine, "", "non-likeness form does not duplicate description in outfitLine");
  const explicitCg = cgPrompt({
    brief: "An intimate embrace under moonlight.",
    people: subjects.map((subject) => subject.person),
    world: {
      ...run.world,
      content: { ...run.world.content, heat: "explicit" },
      images: { ...run.world.images, rating: "explicit" },
    },
    style: { styleText: "", positiveTags: "", negativeTags: "" },
    use: "cg",
    explicit: true,
  });
  assert.ok(
    explicitCg.prompt.includes("massive silver-furred werewolf"),
    "explicit CG preserves non-likeness form anatomy",
  );

  // 3b. Editing description while images are disconnected records owed repaint (waiting-consent with old picture kept, #4).
  await setImages(t.store, t.runId, { connectionId: null });
  const updatedWolf = { ...wolf, visualDescription: "giant obsidian werewolf, crimson eyes" };
  const savedOffline = await t.call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...kai.bible!, alternateForm: updatedWolf } },
    { li: KAI },
  );
  assert.equal(savedOffline.status, 200);
  const offlineItem = (await t.readAltItem(KAI))!;
  assert.equal(offlineItem.art?.state, "waiting-consent", "owed repaint recorded while disconnected");
  assert.ok(offlineItem.art?.url, "previous picture kept on screen while disconnected");
  // Reconnecting and saving again (even without changing text) resumes the owed repaint.
  await setImages(t.store, t.runId, { connectionId: "conn-image" });
  const savedReconnected = await t.call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...kai.bible!, alternateForm: updatedWolf } },
    { li: KAI },
  );
  assert.equal(savedReconnected.status, 200);
  await until(
    async () => t.imageCalls.length === 2 && (await t.readAltItem(KAI))?.art?.state === "ready",
    "owed repaint resumed after reconnect",
  );
  assert.ok(t.imageCalls[1]!.prompt.includes("giant obsidian werewolf"));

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
    images: { ask: true },
    replies: Array.from({ length: 40 }, () => (messages: Messages) => {
      if (isPlanner(messages)) return json(planReply());
      if (isConfrontationPrompt(messages)) return json(confrontationReply());
      // Node 0 has no transformation; node 1 (written ahead by lookahead!) shifts Kai into "everyday (alternate form)"
      // to verify BOTH lookahead non-reveal (#13) AND tagged alternate-form disambiguation (#10).
      return json(beatReply(nodeOf(messages) === 1 ? { wear: { Kai: "everyday (alternate form)" } } : {}));
    }),
  });

  // Create spoilered AI-generated alternate forms for Kai (named "everyday" to test tag disambiguation) and Mireille.
  const kaiAlt = { name: "everyday", visualDescription: "plague mask, dark coat", keepLikeness: true };
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (current) => ({
    ...current,
    bible: current.bible ? { ...current.bible, alternateForm: kaiAlt } : current.bible,
  }));
  await syncAlternateFormItem(t.deps, t.runId, KAI, kaiAlt, { revealed: false, paint: true });
  await syncAlternateFormItem(
    t.deps,
    t.runId,
    MIR,
    { name: "Shadow Form", visualDescription: "cloaked silhouette, glowing violet eyes", keepLikeness: false },
    { revealed: false, paint: false },
  );
  // Under Ask before painting, Kai's spoilered form waits for consent and can be painted spoiler-safely (#2).
  assert.equal((await t.readAltItem(KAI))?.art?.state, "waiting-consent");
  assert.equal(
    (await t.call("POST", "/runs/:run/items/:item/art", { prompt: "spoiler peek" }, { item: altFormItemId(KAI) }))
      .status,
    409,
    "edited prompt still blocked while spoilered",
  );
  const consentPaint = await t.call("POST", "/runs/:run/items/:item/art", {}, { item: altFormItemId(KAI) });
  assert.equal(consentPaint.status, 200, "spoiler-safe paint consent succeeds");
  assert.equal(consentPaint.body.art.state, "ready");
  assert.equal(consentPaint.body.art.url, undefined, "masked paint response never leaks URL before reveal");

  // Unrelated bible edit (e.g. changing age) preserves spoilered flag on Kai's AI-generated form (#7).
  const kaiBeforeEdit = await t.unit(KAI);
  const unrelatedSave = await t.call(
    "POST",
    "/runs/:run/lis/:li/bible",
    { bible: { ...kaiBeforeEdit.bible!, age: kaiBeforeEdit.bible!.age + 1 } },
    { li: KAI },
  );
  assert.equal(unrelatedSave.status, 200);
  assert.equal((await t.readAltItem(KAI))?.spoilered, true, "unrelated bible edit preserves spoilered");

  await t.store.updateDoc(runDocTarget("item", itemId(t.runId, altFormItemId(MIR))), normalizeItem, (current) => ({
    ...current,
    art: { state: "ready", at, url: "/api/global-gallery/file/mir-alt.png", ref: `global-gallery:${MIR}-alt` },
  }));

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
      id: "his-wardrobe-2-f",
      kind: "his-look5",
      banner: "his-wardrobe-2",
      li: KAI,
      title: "Home Robe",
      look: { name: "Home Robe", outfitLine: "robe" },
      art: { state: "ready", at, url: "/api/global-gallery/file/robe.png" },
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
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    outfits: [...unit.outfits, { id: "his-wardrobe-2-f", name: "Home Robe", outfitLine: "robe", url: "/r.png", at }],
    wornOutfit: "his-wardrobe-2-f",
  }));
  const testChapter: Chapter = {
    key: "main-99",
    kind: "main",
    number: 99,
    title: "Test",
    lead: KAI,
    ledger: {},
    plannedAt: at,
    nodes: [{ i: 0, kind: "beat", guide: "Node 0.", cast: [KAI] }],
    connectionId: "conn-1",
    model: "m",
  };
  await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, "main-99")), normalizeChapter, () => testChapter);
  const picked = await chapterWardrobe(t.deps, t.runId, testChapter, (await readRun(t.store, t.runId))!, {
    underway: false,
  });
  const storedChapter = await readChapter(t.store, t.runId, "main-99");
  assert.ok(storedChapter?.wardrobe, "wardrobe persisted and survived normalizeChapter (#14)");
  assert.deepEqual(storedChapter.wardrobe, picked);
  assert.equal(
    storedChapter.wardrobe.offered[KAI]!.length,
    SCENE_OFFERED_MAX,
    "everyday + 3/2/1 + the look worn at home + underwear + alternate form",
  );
  assert.ok(storedChapter.wardrobe.offered[KAI]!.includes(altFormItemId(KAI)), "alternate form always included");
  assert.ok(
    storedChapter.wardrobe.offered[KAI]!.includes(costumeItemId("underwear", KAI)),
    "underwear always included",
  );
  assert.equal(
    storedChapter.wardrobe.offered[KAI]!.filter((id) => id.startsWith("his-wardrobe-1-a")).length,
    SCENE_LOOKS[4],
    "alternate form takes none of the random 4★ slots",
  );
  // Remove scratch chapter so POST /chapters/next can plan main-1 cleanly.
  await t.store.removeDoc(chapterId(t.runId, "main-99"));

  // Serve node 0 -> triggers lookahead for node 1 (where Kai transforms into "everyday (alternate form)").
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  const beat0Resp = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" });
  assert.equal(beat0Resp.status, 200, JSON.stringify(beat0Resp.body));
  await until(
    async () => !!(await t.store.readDoc(beatId(t.runId, "main-1", 1), normalizeBeat)),
    "lookahead wrote node 1",
  );
  await t.settle();

  // Lookahead already wrote node 1 with beat.wear = alt-form-kai, yet Kai's card MUST remain spoilered until served (#13)!
  const savedBeat1 = (await t.store.readDoc(beatId(t.runId, "main-1", 1), normalizeBeat))!;
  assert.deepEqual(
    savedBeat1.wear,
    { [KAI]: altFormItemId(KAI) },
    "tagged 'everyday (alternate form)' resolved to alt form, not BASE_LOOK (#10)",
  );
  const wardAfterLookahead = await t.call("GET", "/runs/:run/wardrobe");
  const kaiCardDuringLookahead = (wardAfterLookahead.body.him[KAI] as LookView[]).find(
    (look) => look.id === altFormItemId(KAI),
  )!;
  assert.equal(kaiCardDuringLookahead.spoilered, true, "lookahead beat does NOT reveal spoiler before it is served");

  // Prompt tagged it `(alternate form)`.
  const scenePrompt = whole(
    t.calls.filter((call) => !isPlanner(call.messages) && nodeOf(call.messages) === 1).at(-1)!.messages,
  );
  assert.ok(scenePrompt.includes('"everyday" (alternate form)'), "prompt tags alternate form");

  // Now finish node 0 and serve node 1 -> automatically reveals Kai's alternate form in the Wardrobe!
  await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 2 }, { key: "main-1", i: "0" });
  const beat1Resp = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "1" });
  assert.equal(beat1Resp.status, 200, JSON.stringify(beat1Resp.body));
  const wardAfterBeat = await t.call("GET", "/runs/:run/wardrobe");
  const kaiCardAfter = (wardAfterBeat.body.him[KAI] as LookView[]).find((look) => look.id === altFormItemId(KAI))!;
  assert.equal(kaiCardAfter.spoilered, undefined, "auto-revealed once node 1 is actually served");
  assert.equal(kaiCardAfter.name, "everyday");
  assert.equal(kaiCardAfter.wearable, true);
  assert.ok(kaiCardAfter.url);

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

test("playerPortraitUrl prefers the ready transparent cut-out over the raw chroma-matte portrait", () => {
  const raw = "/api/global-gallery/file/mc-matte.png";
  const cut = "/api/global-gallery/file/mc-cutout.png";
  assert.equal(playerPortraitUrl({}), undefined);
  assert.equal(playerPortraitUrl({ portrait: raw }), raw);
  assert.equal(playerPortraitUrl({ portrait: raw, cutouts: { [raw]: {} } }), raw);
  assert.equal(playerPortraitUrl({ portrait: raw, cutouts: { [raw]: { url: cut } } }), cut);
});
