import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import {
  playerId,
  runDocTarget,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  aboutLine,
  bannerPlanMessages,
  chatReplyMessages,
  groupChatMessages,
  protagonistBlock,
  protagonistEntry,
  sharedState,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  defaultLiState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  readPersona,
  withPersonaImageAppearance,
  withPersonaStoryAbout,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/cast.ts";
import { fakePlayerBible } from "./fixtures/otome-forge-fakes.ts";
import {
  HE,
  KAI,
  SHE,
  beatReply,
  bible as liBible,
  json,
  planReply,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";

const body = (messages: CapabilityLanguageModelMessage[]) => messages.map((message) => message.content).join("\n");
const authored = (version: string) => ({
  id: "persona-ines",
  name: "Ines",
  description: `${version}-DESCRIPTION ${"She charts the harbour by night. ".repeat(160)}${version}-DESCRIPTION-END`,
  personality: `${version}-PERSONALITY ${"She values loyalty over titles. ".repeat(120)}${version}-PERSONALITY-END`,
  backstory: `${version}-BACKSTORY ${"Her family kept the northern lighthouse. ".repeat(120)}${version}-BACKSTORY-END`,
  appearance: `${version}-APPEARANCE ${"Silver hair and a weathered blue coat. ".repeat(120)}${version}-APPEARANCE-END`,
  scenario: "OMIT-ROLEPLAY-SCENARIO",
  first_mes: "OMIT-GREETING",
  mes_example: "OMIT-EXAMPLE-DIALOGUE",
  creatorNotes: "OMIT-CREATOR-NOTES",
  imageAppearanceEnabled: "true",
  imageAppearance: "IMAGE-ONLY-OVERRIDE",
});

function assertFields(prompt: string, fields: ReturnType<typeof authored>) {
  for (const key of ["description", "personality", "backstory", "appearance"] as const)
    assert.ok(prompt.includes(fields[key]), `complete authored ${key} reaches the model`);
  assert.ok(!prompt.includes("OMIT-"), "roleplay and metadata fields stay out of story grounding");
  assert.ok(!prompt.includes("IMAGE-ONLY-OVERRIDE"), "an image override is not story appearance");
}

function assertPersonaVoice(prompt: string) {
  assert.match(
    prompt,
    /When authoring the protagonist's dialogue, thoughts, reactions, choice-option intents\/labels or performed choice selections/,
  );
  assert.match(prompt, /ground their voice, motives and behaviour in these fields/);
  assert.match(prompt, /Keep choice options meaningfully distinct and preserve the player's agency/);
  assert.match(prompt, /never override or rewrite an accepted choice to fit the persona/);
}

const replies = () =>
  Array.from(
    { length: 20 },
    () => (messages: CapabilityLanguageModelMessage[]) =>
      json(messages.some((message) => message.content.includes("chapter planner")) ? planReply() : beatReply()),
  );

test("an existing run sends all current persona fields to chapter and scene generation without a prior UI read", async () => {
  const fields = authored("CURRENT");
  const t = await storyWorld({
    runKey: "r-personacanon-aaaaaa",
    replies: replies(),
    personas: [{ id: fields.id, data: fields }],
  });
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    about: "OLD-SAVED-DESCRIPTION",
  }));
  const writingStyle = `STYLE-FIRST ${"Use concrete verbs and a measured rhythm. ".repeat(180)} STYLE-LAST`;
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    writingStyle,
  }));
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" })).status, 200);
  await t.settle();
  const plan = t.calls.find((call) => body(call.messages).includes("chapter planner"));
  const scene = t.calls.find((call) => body(call.messages).includes("Narrate node 1 of"));
  assert.ok(plan && scene, "the real chapter planner and scene writer ran");
  for (const call of [plan, scene]) {
    const prompt = body(call.messages);
    assertFields(prompt, fields);
    assert.ok(prompt.includes("Treat these authored fields as the protagonist's canon"));
    assertPersonaVoice(prompt);
    assert.ok(prompt.includes(writingStyle), "the complete writing instructions still reach both model calls");
    assert.ok(prompt.includes("the content contract still holds"));
    assert.match(prompt, /Heat: SFW\./);
    assert.match(prompt, /Lines \(never written, not even implied\):/);
    assert.ok(!prompt.includes("OLD-SAVED-DESCRIPTION"));
  }
  assert.match(body(plan.messages), /Every player choice explicitly recorded in the story so far is settled canon/);
  assert.match(body(scene.messages), /Each choice has exactly 2, 3 or 4 distinct options/);
  assert.match(body(scene.messages), /The selection text is the protagonist's performed line\/action/);
  assert.match(body(scene.messages), /Use "action" for physical actions, decisions or nonverbal responses/);
});

test("persona voice guidance is conditional on authored protagonist content and leaves an empty persona block empty", () => {
  assert.equal(aboutLine({}), "");
  assert.equal(aboutLine({ about: "   " }), "");
  assertPersonaVoice(aboutLine({ about: "She answers carefully and keeps her own counsel." }));
});

test("a scene re-reads persona facts edited after its chapter was planned", async () => {
  let fields = authored("BEFORE");
  const t = await storyWorld({ runKey: "r-personarefr-bbbbbb", replies: replies() });
  t.deps.runtime.resources.listPersonas = async () => [{ id: fields.id, data: fields }];
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  assertFields(body(t.calls[0]!.messages), fields);
  fields = authored("AFTER");
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" })).status, 200);
  await t.settle();
  const scene = t.calls.find((call) => body(call.messages).includes("Narrate node 1 of"));
  assert.ok(scene);
  assertFields(body(scene.messages), fields);
  assert.ok(!body(scene.messages).includes("BEFORE-BACKSTORY"));
});

test("story fields remain independent of image overrides and unavailable personas preserve the saved protagonist", async () => {
  const fields = authored("SEPARATE");
  const t = await storyWorld({ runKey: "r-personafall-cccccc", personas: [{ id: fields.id, data: fields }] });
  const player = (await t.store.readDoc(playerId(t.runId), normalizePlayer))!;
  const persona = await readPersona(t.deps.runtime, fields.id);
  assert.equal(persona?.appearance, fields.imageAppearance, "the existing image override still applies to images");
  assert.equal(persona?.authoredAppearance, fields.appearance);
  assertFields((await withPersonaStoryAbout(t.deps.runtime, player)).about!, fields);
  assert.equal((await withPersonaImageAppearance(t.deps.runtime, player)).look.identityLine, fields.imageAppearance);
  const saved = { ...player, about: "SAVED-OWN-PERSONA" };
  t.deps.runtime.resources.listPersonas = async () => [];
  assert.equal(await withPersonaStoryAbout(t.deps.runtime, saved), saved);
  t.deps.runtime.resources.listPersonas = async () => {
    throw new Error("persona resource unavailable");
  };
  assert.equal(await withPersonaStoryAbout(t.deps.runtime, saved), saved);
});

test("a persona handed over as a character card reads the same fields as the flat row (Marinara-Agents#2554)", async () => {
  const flat = authored("CARD");
  // The card Engine #10015 hands packages: persona values under extensions, a real boolean, `data` as JSON text.
  const card = {
    name: flat.name,
    description: flat.description,
    personality: flat.personality,
    scenario: flat.scenario,
    first_mes: flat.first_mes,
    mes_example: flat.mes_example,
    creator_notes: flat.creatorNotes,
    extensions: {
      backstory: flat.backstory,
      appearance: flat.appearance,
      imageAppearanceEnabled: true,
      imageAppearance: flat.imageAppearance,
    },
  };
  const runtime = (data: unknown) => ({
    resources: { listPersonas: async (ids?: string[]) => (ids ?? []).map((id) => ({ id, data })) },
  });
  const fromFlat = await readPersona(runtime(flat) as never, flat.id);
  assert.ok(fromFlat?.backstory, "the flat row still reads");
  assert.deepEqual(await readPersona(runtime(JSON.stringify(card)) as never, flat.id), fromFlat);
  assert.deepEqual(await readPersona(runtime(card) as never, flat.id), fromFlat);
  const off = { ...card, extensions: { ...card.extensions, imageAppearanceEnabled: false } };
  assert.equal((await readPersona(runtime(off) as never, flat.id))?.appearance, flat.appearance);
});

test("#2570: a protagonist with their own bible is grounded in it, and never in the persona too", async () => {
  const bible = fakePlayerBible({ intimacy: { preferences: ["TASTE-MARK"], attractions: [] } });
  // Without a bible, the persona's text, as it always was.
  const persona = aboutLine({ about: "PERSONA-TEXT" });
  const [head, canon] = persona.split("\n");
  assert.equal(head, "Who they are (their persona): PERSONA-TEXT");
  assert.match(canon!, /^Treat these authored fields as the protagonist's canon; .* to fit the persona\.$/u);
  // With one, its labeled lines, then the same instruction sentences word for word.
  assert.equal(
    aboutLine({ about: "PERSONA-TEXT", bible }),
    [
      "Who they are (their character bible):",
      "Age: 27",
      "Description: MC-DESCRIPTION: a cartographer who came back to the harbour she left.",
      "Appearance: MC-APPEARANCE: short dark hair, ink on her fingers.",
      "Personality: MC-PERSONALITY: dry, watchful, kinder than she lets on.",
      "Temperament: keeps to herself; slow to trust; plans every step",
      "Backstory: MC-BACKSTORY: raised by the lighthouse keeper's widow.",
      "Old wounds: the night the north light went dark",
      "Fears: being left behind",
      "The protagonist's backstory, old wounds and fears are private author context. Each character knows only what is marked as known to them or what they learned on the page. Never let them guess, hint at or disclose the rest, or treat a fact they already know as a new revelation.",
      "Strengths: patient",
      "Flaws: proud",
      "Likes: salt air",
      "Dislikes: crowds",
      "Their own goal: MC-GOAL: learn who puts the lanterns out.",
      "In love: shows it through small acts of care; wants to be chosen first; around someone they want, she finds reasons to stay near; when hurt, she goes quiet; in a fight, she turns cold and exact",
      "How they talk: plain and low; habits: hm",
      canon,
    ].join("\n"),
  );
  // Their look is image tags and their tastes are NSFW Heat's own line: neither rides in this text.
  assert.doesNotMatch(aboutLine({ bible }), /grey eyes|oilskin|TASTE-MARK/u);
  // A field with nothing to say leaves no line.
  const spare = aboutLine({
    bible: fakePlayerBible({
      backstory: "  ",
      traumas: [],
      fears: [],
      likes: [],
      dislikes: [],
      love: { gives: "", wants: "", whenDrawn: "", whenHurt: "", inConflict: "" },
      voice: { register: "", tics: [] },
    }),
  });
  assert.doesNotMatch(spare, /Backstory:|Old wounds:|Fears:|Likes:|Dislikes:|In love:|How they talk:/u);
  assert.doesNotMatch(spare, /private author context/u);

  // Every protagonist block: the bible carries their traits and goal, so the lines of their own are left out.
  const player = normalizePlayer({
    personaId: "persona-ines",
    name: "Ines",
    pronouns: SHE,
    traits: ["stubborn"],
    goal: "PLAYER-GOAL",
    about: "PERSONA-TEXT",
  });
  for (const block of [protagonistBlock(player), protagonistEntry(player)]) {
    assert.match(
      block,
      /\nTraits: stubborn\nTheir own goal: PLAYER-GOAL\nWho they are \(their persona\): PERSONA-TEXT\n/u,
    );
    assert.doesNotMatch(block, /character bible/u);
  }
  for (const block of [protagonistBlock({ ...player, bible }), protagonistEntry({ ...player, bible })]) {
    assert.doesNotMatch(block, /PERSONA-TEXT|their persona\)|Traits:|PLAYER-GOAL/u);
    assert.equal(block.split("Their own goal:").length, 2, "one goal: the bible's");
    assert.match(block, /^Ines \(she\/her\/her\)[^\n]*\nWho they are \(their character bible\):\nAge: 27\n/u);
    assertPersonaVoice(block);
  }
  // So do the Phone chats' own blocks (P17 one to one, P18 the group): no setup traits beside the bible.
  const world = normalizeWorld({ setting: "A harbour city.", language: "English" });
  const kai = normalizeUnit({ id: KAI, name: "Kai", pronouns: HE, source: "archetype", bible: liBible() });
  const chats = (who: typeof player) =>
    [
      chatReplyMessages({
        world,
        player: who,
        unit: kai,
        liState: defaultLiState(),
        tail: [],
        memories: [],
        story: "",
      }),
      groupChatMessages({
        world,
        player: who,
        members: [{ unit: kai, liState: sharedState(defaultLiState()), stickers: [] }],
        yours: [],
        tail: [],
        memories: [],
        story: "",
      }),
    ].map(body);
  for (const prompt of chats(player)) {
    assert.match(prompt, /\nTraits: stubborn\nWho they are \(their persona\): PERSONA-TEXT\n/u);
  }
  for (const prompt of chats({ ...player, bible })) {
    assert.doesNotMatch(prompt, /Traits:|PERSONA-TEXT|their persona\)/u);
    assert.match(prompt, /THE PROTAGONIST\nInes \([^\n]*\nWho they are \(their character bible\):\nAge: 27\n/u);
  }

  // A story in progress: the planner and the scene writer read the bible, and no persona is read at all.
  const fields = authored("CURRENT");
  const t = await storyWorld({
    runKey: "r-personabible-dddddd",
    replies: replies(),
    personas: [{ id: fields.id, data: fields }],
  });
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (stored) => ({
    ...stored,
    about: "OLD-SAVED-DESCRIPTION",
    bible,
  }));
  let reads = 0;
  const listPersonas = t.deps.runtime.resources.listPersonas;
  t.deps.runtime.resources.listPersonas = async (ids) => {
    reads += 1;
    return listPersonas(ids);
  };
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: "0" })).status, 200);
  await t.settle();
  const plan = t.calls.find((call) => body(call.messages).includes("chapter planner"));
  const scene = t.calls.find((call) => body(call.messages).includes("Narrate node 1 of"));
  assert.ok(plan && scene, "the real chapter planner and scene writer ran");
  for (const call of [plan, scene]) {
    const prompt = body(call.messages);
    assert.match(
      prompt,
      /PROTAGONIST\nInes [^\n]*\nWho they are \(their character bible\):\nAge: 27\nDescription: MC-DESCRIPTION/u,
    );
    assertPersonaVoice(prompt);
    assert.doesNotMatch(prompt, /CURRENT-|OLD-SAVED-DESCRIPTION|their persona\)/u);
  }
  assert.equal(reads, 0, "the bible replaced the persona's text: the persona is not read");
  // Images read the bible's look, not the persona's appearance or its image-only override.
  const stored = (await t.store.readDoc(playerId(t.runId), normalizePlayer))!;
  assert.equal((await withPersonaImageAppearance(t.deps.runtime, stored)).look.identityLine, bible.look.identityLine);
  assert.equal(await withPersonaStoryAbout(t.deps.runtime, stored), stored);
  assert.equal(reads, 0);

  // The banner planner's PROTAGONIST block: the bible's lines in place of the setup traits; without a bible, the
  // traits as before and no persona text.
  const run = (await readRun(t.store, t.runId))!;
  const bannerProtagonist = (who: typeof stored) => {
    const user = bannerPlanMessages({
      ...run,
      player: who,
      kind: "memories",
      featured: run.units[0]!,
      earlierTitles: [],
      memory: "",
    })[1]!.content;
    return user.slice(user.indexOf("PROTAGONIST:"), user.indexOf("\n\nTHE CAST"));
  };
  const { bible: _bible, ...noBible } = { ...stored, traits: ["stubborn"] };
  assert.match(
    bannerProtagonist(noBible),
    /^PROTAGONIST: Ines \(she\/her\/her\)\. Never assume a gender the pronouns do not state\.\nTraits: stubborn$/u,
  );
  const withBible = bannerProtagonist({ ...stored, traits: ["stubborn"] });
  assert.ok(withBible.includes(`\n${aboutLine({ bible })}`), "the bible, as every protagonist block has it");
  assert.doesNotMatch(withBible, /Traits:|OLD-SAVED-DESCRIPTION|their persona\)/u);
});
