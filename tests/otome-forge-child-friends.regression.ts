// Otome Hearth #3150: a friend under 18 joins as a child friend. Whatever the story's settings: nothing sexual or
// romantic involves them (S/prompts.ts childContract, childRule), pictures with them are safe for work and draw them as
// a child (pictureWorld), they are never in a scene that reaches sex (S/story/beats.ts childSceneProblem,
// S/story/chapters.ts childNodeProblem), and their age never crosses 18 (SH/friends.ts friendAgeFits). Everything dark
// that is not sexual follows the story's Darkness, Lines and Veils, as for everyone.
// Run: npx tsx --tsconfig tests/tsconfig.regressions.json --test tests/otome-forge-child-friends.regression.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { ChapterNode } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { defaultContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import { costumeItemId } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/costumes.ts";
import { friendAgeFits } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/friends.ts";
import {
  bannerId,
  chapterId,
  itemId,
  runDocTarget,
  sideCastId,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { costumeItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/costume.ts";
import {
  ADULT_SENTENCE,
  cgPrompt,
  cgWriterMessages,
  chatMemoryMessages,
  chatReplyMessages,
  expressionPrompt,
  friendBibleMessages,
  friendPlanMessages,
  keepsakePrompt,
  lookPrompt,
  stickerPrompt,
  storyContext,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { registerArtRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/art.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeSideCast } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/side-cast.ts";
import {
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import {
  normalizeBanner,
  normalizeItem,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  paintSelfie,
  selfiePromptFor,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/selfie.ts";
import {
  chatTarget,
  normalizeThread,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/chat.ts";
import {
  itemArtPrompt,
  pairPrompt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/outfits.ts";
import { keepsakePromptFor } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/date-night.ts";
import { mementoPromptFor } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/hangout-memento.ts";
import {
  bannerArtPromptFor,
  paintBannerArtNow,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/banners.ts";
import {
  deckId,
  normalizeDeck,
  paintTarotCardNow,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/tarot-deck.ts";
import { takePhoto } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/photo-shoot.ts";
import { normalizeBeatReply } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/beats.ts";
import { childNodeProblem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/chapters.ts";
import { chapterWardrobe } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/scene-looks.ts";
import { artWorld, beat, routesOf, saveBeat, seedChapter } from "./fixtures/otome-forge-art.ts";
import {
  CAST,
  HE,
  KAI,
  KAVEH,
  SHE,
  at,
  beatReply,
  closerReply,
  friendBible,
  isCloserPrompt,
  json,
  seedFriend,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";

const CHILD_LOOK = {
  identityLine: "small, freckled, red hair",
  outfitLine: "wool jumper",
  presentation: "woman" as const,
};
const childBible = (changes: Parameters<typeof friendBible>[0] = {}) =>
  friendBible({ age: 11, role: "The lamplighter's ward", look: CHILD_LOOK, ...changes });
/** Wren, 11, in the place of the fixture's adult friend. */
const WREN = {
  id: KAVEH,
  name: "Wren",
  pronouns: SHE,
  friend: childBible(),
  identityLine: CHILD_LOOK.identityLine,
  outfitLine: CHILD_LOOK.outfitLine,
  bible: null,
  outfits: [],
} as never;
const ADULT = { ...(WREN as object), name: "Kaveh", friend: friendBible() } as never;
const units = CAST.map((li) => ({ id: li.id, name: li.name, pronouns: HE, bible: null, outfits: [] })) as never;
const player = normalizePlayer({ name: "Ines" });
/** Everything a story can turn on: explicit Heat and pictures, Dark, haptics, and the player's own limits. */
const OPEN = {
  heat: "explicit",
  darkness: "dark",
  mcRole: "switch",
  limits: { "non-consent": "allow", "dubious-consent": "allow", pregnancy: "allow", torture: "allow" },
  custom: [
    { text: "child abuse as a theme", level: "allow" },
    { text: "breeding kink", level: "allow" },
    { text: "violence toward children", level: "veil" },
  ],
};
const world = normalizeWorld({
  setting: "A harbour city.",
  language: "English",
  content: { ...defaultContent(), ...OPEN, limits: { ...defaultContent().limits, ...OPEN.limits } },
  images: { rating: "explicit", connectionId: "conn-image" },
  audio: { haptics: true },
});
/** What a player may write over a picture of grown-ups in the prompt review. */
const EDIT = `On the quay at dusk, Wren beside him. ${ADULT_SENTENCE}`;
const whole = (messages: ReadonlyArray<{ content: string }>) => messages.map((message) => message.content).join("\n\n");
const SEX_ON = /Heat: NSFW|explicit, anatomically|sex between adults|breeding|are adults\./u;

test("#3150: a friend's age never crosses 18, either way", () => {
  assert.deepEqual(
    [friendAgeFits(11, 12), friendAgeFits(11, 17), friendAgeFits(24, 18), friendAgeFits(24, 300)],
    [true, true, true, true],
  );
  assert.deepEqual(
    [friendAgeFits(11, 18), friendAgeFits(17, 40), friendAgeFits(24, 17), friendAgeFits(11, 0), friendAgeFits(11, 9.5)],
    [false, false, false, false, false],
  );
});

test("#3150: what is a child friend's own has no Heat in an explicit story, and keeps its dark topics and the player's limits", () => {
  const thread = (unit: never, bible: ReturnType<typeof friendBible>) =>
    chatReplyMessages({
      world,
      player,
      unit,
      liState: normalizeState({ lis: { [KAVEH]: {} } }).lis[KAVEH]!,
      bondPlayed: false,
      tail: [],
      memories: [],
      story: "",
      friend: { bible, level: 2, lis: [] },
    } as never);
  const chat = thread(WREN, childBible());
  assert.match(whole(thread(ADULT, friendBible())), /haptic/iu, "the story's toys are on");
  assert.doesNotMatch(whole(chat), /haptic/iu, "never for a child");
  const own = {
    chat,
    memory: chatMemoryMessages({
      world,
      names: { li: "Wren", player: "Ines" },
      conversation: "Wren: The gulls are back.",
      child: true,
    }),
    hangout: friendPlanMessages({
      world,
      player,
      units,
      for: { kind: "hangout", friends: [{ unit: WREN, level: 2 }], place: "the quay" },
      memory: "",
      nodes: 3,
    }),
    bible: friendBibleMessages({ world, player, member: { unit: WREN } as never, lis: units, scenes: "", age: 11 }),
  };
  for (const [name, messages] of Object.entries(own)) {
    const text = whole(messages);
    assert.match(text, /Wren is a child, under 18\. Nothing sexual or romantic ever involves them/u, name);
    assert.match(text, /Heat: none/u, name);
    assert.doesNotMatch(text, SEX_ON, name);
    // Dark and not sexual stays as the player set it: nothing is added to their Veils or taken from their Allows.
    assert.match(text, /Darkness: Dark\. Anything dark that is not sexual may be explored/u, name);
    assert.match(text, /Allowed on the page[^\n]*torture[^\n]*child abuse as a theme/u, name);
    assert.match(text, /Veils \([^\n]*violence toward children/u, name);
    assert.match(text, /Lines \([^\n]*non-consent[^\n]*pregnancy/u, name);
  }
  assert.match(whole(chat), /you don't like it, and you talk about something else/u);
  assert.match(whole(own.bible), /age: exactly 11\./u);

  // An adult friend's own text is the story's, as before.
  const adult = whole(
    friendPlanMessages({
      world,
      player,
      units,
      for: { kind: "hangout", friends: [{ unit: ADULT, level: 2 }], place: "the quay" },
      memory: "",
      nodes: 3,
    }),
  );
  assert.match(adult, SEX_ON);
  assert.doesNotMatch(adult, /is a child/u);
});

test("#3150: a chapter a child friend comes into keeps the story's Heat, with their rule beside who they are", () => {
  const text = storyContext({ world, player, units, memory: "", friends: [{ unit: WREN, level: 2 }] });
  assert.match(text, SEX_ON);
  assert.match(text, /Wren \(she\/her\/her\), a child of 11, friendship 2 of 5/u);
  assert.match(text, /never in a scene with desire, undressing or sex/u);
  const adult = storyContext({ world, player, units, memory: "", friends: [{ unit: ADULT, level: 2 }] });
  assert.doesNotMatch(adult, /a child of|is a child/u);
});

test("#3150: every picture with a child friend is safe for work and draws a child, at the Explicit rating too", () => {
  const wren = { name: "Wren", ...CHILD_LOOK, child: "child" as const };
  const ines = { name: "Ines", identityLine: "tall, grey eyes", outfitLine: "coat", presentation: "woman" as const };
  const people = [wren, ines];
  for (const tagged of [false, true]) {
    const style = {
      styleText: "Romantic ink",
      positiveTags: "nsfw, romantic, kissing, best quality",
      negativeTags: "",
      tagged,
    } as never;
    const cg = { brief: "On the quay, naked shoulders. They feed the gulls.", people, world, style };
    const pictures = {
      look: lookPrompt({ ...wren, world, style }),
      edited: lookPrompt({ ...wren, world, style }, { prompt: "red hair, lingerie, smiling" }),
      sticker: stickerPrompt({ ...wren, look: "grinning", world, style }),
      face: expressionPrompt({ unit: WREN, base: "/x.png", face: "tender", world, style }),
      cg: cgPrompt({ ...cg, use: "cg", explicit: true }),
      memento: keepsakePrompt(cg),
    };
    for (const [name, { prompt, negativePrompt }] of Object.entries(pictures)) {
      assert.match(prompt, /safe for work|A facial-expression edit of a child/u, name);
      assert.match(prompt, /\bchild\b/u, name);
      assert.doesNotMatch(prompt, /nsfw|explicit|uncensored|naked|lingerie|romantic|kissing/iu, name);
      assert.match(negativePrompt, /nudity/u, name);
      if (name !== "cg" && name !== "memento") assert.doesNotMatch(prompt, /\badult\b/u, name);
    }
    assert.match(pictures.cg.prompt, /Wren: small, freckled/u, "a dropped part never takes their name with it");
    assert.match(pictures.cg.prompt, /adult woman/u, "the grown-up beside them stays one");
    assert.match(pictures.cg.prompt, /\bink\b.*best quality/su, "the rest of the style stays");
    // #3150: one the picture only names, though its cast leaves them out, makes it safe for work too.
    const named = cgPrompt({ ...cg, people: [ines], children: ["Wren"], use: "cg", explicit: true });
    assert.match(named.prompt, /safe for work/u);
    assert.doesNotMatch(named.prompt, /nsfw|explicit|uncensored|naked|Draw exactly/u);
    assert.doesNotMatch(named.negativePrompt, /extra people/u, "nothing keeps the child out or makes them an adult");
    const alone = cgPrompt({ ...cg, people: [], children: ["Wren"], use: "cg", explicit: true });
    assert.doesNotMatch(alone.prompt, /adults only/u);
    assert.match(cgPrompt({ ...cg, people: [], use: "cg" }).prompt, /adults only/u);
    assert.match(cgPrompt({ ...cg, people: [ines], use: "cg" }).negativePrompt, /extra people/u);
    // #3151: told of as a child when the words sent name them: the brief's, the writer's or the player's.
    const told = tagged ? /, child\b/u : /Wren is a child/u;
    const by = { ...cg, people: [ines], friends: [WREN], use: "cg", explicit: true } as const;
    const written = (text: string) => ({ text, rating: "explicit" }) as never;
    assert.match(cgPrompt({ ...by, brief: "Ines and Wren." }).prompt, told);
    assert.match(cgPrompt({ ...by, written: written("Ines waves, Wren behind her") }).prompt, told);
    const edit = cgPrompt(by, { prompt: `Ines, WREN beside her, ${ADULT_SENTENCE}, adults only, uncensored` }).prompt;
    assert.match(edit, told);
    assert.match(edit, /safe for work/u);
    assert.doesNotMatch(edit, /everyone shown|adults only|uncensored/iu);
    const left = cgPrompt({ ...by, children: ["Wren"], written: written("Ines waves") }).prompt;
    assert.match(left, /safe for work/u);
    assert.doesNotMatch(left, told, "nothing asks for one only its line speaks of");
    const teen = { ...(WREN as object), friend: childBible({ age: 15 }) } as never;
    assert.match(cgPrompt({ ...by, brief: "Ines and Wren.", friends: [teen] }).prompt, /\bteenager\b/u);
    assert.match(cgPrompt({ ...by, brief: "Ines and Kaveh.", friends: [ADULT] }).prompt, /explicit/u);
    assert.match(cgPrompt({ ...by, framing: "quay, Wren on a bench" }).prompt, told, "a photo's place too");
    // An edit counts in any case; a word the picture already had names nobody.
    assert.match(cgPrompt(by, { prompt: `wren beside Ines, ${ADULT_SENTENCE}` }).prompt, told);
    const hazel = { ...(WREN as object), name: "Hazel" } as never;
    const eyes = { ...by, people: [{ ...ines, identityLine: "Hazel eyes, tall" }], friends: [hazel] };
    const shown = cgPrompt(eyes).prompt;
    assert.match(cgPrompt(eyes, { prompt: `${shown}, at dusk` }).prompt, /explicit/u);
    assert.match(cgPrompt(eyes, { prompt: `${shown}, hazel beside her` }).prompt, /safe for work/u);
    // The same picture without them is as it was.
    assert.match(cgPrompt({ ...cg, people: [ines], use: "cg", explicit: true }).prompt, /explicit/u);
  }
  const caption = {
    brief: "",
    people,
    world,
    style: { styleText: "", positiveTags: "", negativeTags: "", tagged: true, novelai: true, captions: true } as never,
    use: "cg",
    explicit: true,
    written: {
      text: "quay, gulls",
      rating: "sfw",
      captions: [{ name: "Wren", prompt: "smiling, topless" }],
    } as never,
  } as const;
  const captioned = cgPrompt(caption);
  assert.equal(captioned.characterPrompts![0]!.prompt, "girl, child, small, freckled, red hair, wool jumper, smiling");
  const reviewed = cgPrompt(caption, { prompt: "quay, gulls\n\nWren: waving\n\nInes: smiling" });
  assert.deepEqual(
    reviewed.characterPrompts!.map(({ prompt }) => prompt),
    ["child, waving", "smiling"],
    "an edited caption still says who is the child",
  );
  const writer = whole(
    cgWriterMessages({ world, style: {} as never, people, lines: ["Wren: Look!"], at: 0, explicit: true }),
  );
  assert.match(writer, /Everyone in the frame is fully clothed, and nothing in it is romantic or suggestive/u);
  assert.match(writer, /Wren \(a child\): small/u);
  assert.doesNotMatch(writer, /Everyone in the frame is an adult|nudity or sex/u);
  const naming = whole(
    cgWriterMessages({
      world,
      style: {} as never,
      people: [ines],
      children: ["Wren"],
      lines: ["Wren waves."],
      at: 0,
      explicit: true,
    }),
  );
  assert.match(naming, /Wren is a child, under 18\. Draw them as the child they are/u);
  assert.doesNotMatch(naming, /Everyone in the frame is an adult|nudity or sex/u);
});

test("#3150: a scene that reaches sex, or has an explicit key image, never holds a child friend", () => {
  const scene = (node: Partial<ChapterNode>, extra: Record<string, unknown> = {}, speaker = "Wren", context = {}) =>
    normalizeBeatReply(
      {
        segments: [
          { speaker: "", text: "The rain does not let up." },
          { speaker, text: "Look at the gulls!", haptic: [{ action: "vibrate", intensity: 0.3 }] },
        ],
        ...extra,
      },
      {
        node: { i: 0, kind: "beat", guide: "Night.", cast: [KAI], ...node },
        units: [{ id: KAI, name: "Kai Arden" }],
        state: normalizeState({ lis: { [KAI]: { stage: 3 } } }),
        last: false,
        cgOpen: true,
        cgExplicit: true,
        haptics: true,
        children: ["Wren Alder"],
        ...context,
      },
    );
  for (const mark of [{ sex: true as const }, { intimate: true as const }]) {
    assert.match(String(scene(mark)), /^Wren Alder is a child and can never be in a scene that reaches sex/u);
    assert.equal(typeof scene(mark, {}, "Kai"), "object", "the same scene without them is fine");
  }
  const cg = { at: 1, brief: "The two of them.", cast: ["Wren", "Kai"], explicit: true };
  assert.match(String(scene({ cg: true }, { cg }, "Kai")), /^Wren Alder is a child/u, "in its key image");
  const branch = {
    choices: [
      {
        kind: "small",
        at: 1,
        options: ["Stay", "Go"].map((label) => ({
          text: label,
          selection: { kind: "dialogue", text: label },
          segments: [{ speaker: "Wren", text: "Me too!" }],
        })),
      },
    ],
  };
  assert.match(String(scene({ sex: true }, branch, "Kai")), /^Wren Alder is a child/u, "in a choice's branch");
  const offer = (text: string, said: string) => {
    const [choice] = branch.choices;
    const options = [
      { text, selection: { kind: "dialogue", text: said }, segments: [{ speaker: "Kai", text: "Stay." }] },
      { ...choice!.options[1]!, segments: [{ speaker: "Kai", text: "Go, then." }] },
    ];
    return scene({ sex: true }, { choices: [{ ...choice, options }] }, "Kai");
  };
  assert.match(String(offer("Ask Wren to wait", "One moment.")), /^Wren Alder is a child/u, "in a choice's text");
  assert.match(String(offer("Ask for a moment", "Wren, wait outside.")), /^Wren Alder is a child/u, "in its words");
  assert.equal(typeof offer("Ask for a moment", "One moment."), "object");
  // Named by the narration or by someone else, there or not (review of #3151).
  const told = (text: string, speaker = "") => scene({ sex: true }, { segments: [{ speaker, text }] });
  assert.match(String(told("Wren waits beside the window.")), /^Wren Alder is a child/u);
  assert.match(String(told("Is WREN asleep?", "Kai")), /^Wren Alder is a child/u);
  assert.equal(typeof told("Mr. Alder is out, and a wrench falls."), "object");
  assert.equal(typeof scene({}, { segments: [{ speaker: "Kai", text: "Is Wren asleep?" }] }), "object");
  const riddle = (question: string, answer: string) =>
    scene({ sex: true }, { riddle: { question, answer } }, "Kai", { riddle: true });
  assert.match(String(riddle("Where is Wren?", "quay")), /^Wren Alder is a child/u, "in the riddle it ends on");
  assert.match(String(riddle("Who rang the bell?", "Wren")), /^Wren Alder is a child/u, "or its answer");
  assert.equal(typeof riddle("Who rang the bell?", "Kai"), "object");
  // Any other scene keeps them, without the haptic cues.
  const ordinary = scene({});
  assert.ok(typeof ordinary === "object", String(ordinary));
  assert.equal(ordinary.segments[1]!.speaker, "Wren");
  assert.ok(ordinary.segments.every((segment) => !segment.haptic));

  const node = (guide: string, mark = {}) => ({ i: 1, kind: "beat", guide, cast: [KAI], ...mark }) as ChapterNode;
  assert.match(childNodeProblem([node("Wren watches.", { sex: true })], ["Wren Alder"]), /leave Wren Alder out/u);
  assert.equal(childNodeProblem([node("Wren watches.")], ["Wren Alder"]), "", "an ordinary node may hold them");
  assert.equal(childNodeProblem([node("A wrench falls.", { sex: true })], ["Wren Alder"]), "", "whole words only");
  assert.match(childNodeProblem([node("WREN waits outside.", { sex: true })], ["Wren Alder"]), /leave Wren Alder out/u);
  const will = (guide: string) => childNodeProblem([node(guide, { sex: true })], ["Will"]);
  assert.equal(will("Tonight they will kiss. Will you stay?"), "", "an ordinary word names nobody");
  assert.match(will("Kai sends Will to bed."), /leave Will out/u);
  // #3151: a name with punctuation goes by its first part longer than a letter.
  const names = (guide: string, name: string) => !!childNodeProblem([node(guide, { sex: true })], [name]);
  for (const [guide, name] of [
    ["Mary-Jane waves.", "Miss Mary-Jane"],
    ["Mary waves.", "Miss Mary-Jane"],
    ["D'Angelo waves.", "Lady D'Angelo"],
    ["Then A-yeong waves.", "A-yeong"],
    ["ZOË waves.", "Zoe\u0308"],
    ["आर्यन waves.", "आर्यन"],
  ] as const)
    assert.ok(names(guide, name), `${name}: ${guide}`);
  assert.ok(!names("Miss Lane waves.", "Miss Mary-Jane"), "a title names nobody");
  assert.ok(!names("A quiet quay. Vitamin D.", "A-yeong") && !names("Plan D.", "D'Angelo"), "nor does a lone letter");
  assert.ok(!names("आर पार", "आर्यन"), "nor a part of a name in a script with vowel signs");
  // Scripts without spaces around a name, and Korean's particles.
  for (const [guide, name, named] of [
    ["ミナが笑った。", "ミナ", true],
    ["カミナリが鳴った。", "ミナ", false],
    ["窓辺で美奈が待つ。", "佐藤 美奈", true],
    ["佐藤が待つ。", "佐藤 美奈", false],
    ["小雨在窗边。", "小雨", true],
    ["愛ちゃんが来た。", "愛", true],
    ["愛している。", "愛", false],
    ["미나가 웃었다.", "미나", true],
    ["세미나가 끝났다.", "미나", false],
    ["มีนายิ้ม", "มีนา", true],
    ["Wrenが笑った。", "Wren", true],
  ] as const)
    assert.equal(names(guide, name), named, `${name}: ${guide}`);
});

test("#3150: a typed age makes a child friend, and the bible is asked again until it fits", async () => {
  const t = await storyWorld({
    runKey: "r-childfriend-aaaaaa",
    replies: [json(friendBible({ age: 24 })), json(childBible())],
  });
  for (const age of [0, 10.5, "11"]) {
    const bad = await t.call("POST", "/runs/:run/friends", { source: "new", name: "Wren", pronouns: SHE, age });
    assert.equal(bad.status, 400, `age ${age}`);
  }
  assert.equal(t.calls.length, 0);
  const added = await t.call("POST", "/runs/:run/friends", { source: "new", name: "Wren", pronouns: SHE, age: 11 });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(t.calls.length, 2, "an adult's bible is refused once");
  const run = (await readRun(t.store, t.runId))!;
  assert.equal(run.friends![0]!.friend!.age, 11);
  const view = (await routesOf(registerRunRoutes, t.deps, "r-childfriend-aaaaaa")("GET", "/runs/:run")).body.view;
  assert.equal(view.friends[0].child, true);
});

test("#3150: someone the story drew as a child joins as one, never as an adult or with the Lovers", async () => {
  const t = await storyWorld({
    runKey: "r-childfriend-bbbbbb",
    replies: [json(childBible({ arcana: "lovers" })), json(childBible())],
  });
  await t.store.mutateDoc(runDocTarget("sides", sideCastId(t.runId)), normalizeSideCast, (sides) => ({
    ...sides,
    people: {
      wren: {
        key: "wren",
        name: "Wren",
        chapters: ["main-1"],
        at,
        look: { ...CHILD_LOOK, child: true, at },
      } as never,
    },
  }));
  const met = { source: "met", key: "wren", pronouns: SHE };
  const grown = await t.call("POST", "/runs/:run/friends", { ...met, age: 20 });
  assert.equal(grown.status, 400, JSON.stringify(grown.body));
  const renamed = await t.call("POST", "/runs/:run/friends", {
    source: "new",
    name: "Wren Alder",
    pronouns: SHE,
    age: 20,
  });
  assert.equal(renamed.status, 400, "nor as someone new");
  assert.equal(t.calls.length, 0, "refused before anything is paid for");
  const added = await t.call("POST", "/runs/:run/friends", met);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.match(whole(t.calls[0]!.messages), /a whole number under 18\. They are a child in this story/u);
  assert.equal(t.calls.length, 2, "the Lovers is refused once");
  const unit = (await readRun(t.store, t.runId))!.friends![0]!;
  assert.deepEqual([unit.friend!.age, unit.friend!.arcana], [11, "star"]);
});

test("#3150: a child friend's bible takes an edit under 18, and refuses 18 or more and the Lovers", async () => {
  const t = await artWorld({ runKey: "r-childfriend-cccccc" });
  await seedFriend(t, { name: "Wren", friend: childBible() });
  const edit = (changes: Parameters<typeof friendBible>[0]) =>
    t.call("POST", "/runs/:run/friends/:li/bible", { bible: childBible(changes) }, { li: KAVEH });
  assert.equal((await edit({ age: 18 })).status, 400);
  assert.equal((await edit({ arcana: "lovers" })).status, 400);
  assert.equal((await t.store.readDoc(unitId(t.runId, KAVEH), normalizeUnit))!.friend!.age, 11);
  const older = await edit({ age: 12 });
  assert.equal(older.status, 200, JSON.stringify(older.body));
  assert.equal(older.body.bible.age, 12);
});

test("#3150: a scene's key picture knows her friends: a child in it makes it safe for work, an adult has their own look", async () => {
  const t = await artWorld({ runKey: "r-childfriend-dddddd", images: { rating: "explicit" } });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    content: world.content,
  }));
  await seedChapter(t.store, t.runId);
  const art = routesOf(registerArtRoutes, t.deps, "r-childfriend-dddddd");
  const review = async (friend: Record<string, unknown>, name: string) => {
    await seedFriend(t, { name, ...friend });
    await saveBeat(t.store, t.runId, beat(1, { cg: { at: 1, brief: "On the quay.", cast: [name, KAI] } }));
    const answer = await art("POST", "/runs/:run/art/cg/prompt", { key: "main-1", i: 1 });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return { prompt: answer.body.prompt as string, writer: whole(t.calls.at(-1)!.messages) };
  };
  const child = await review({ friend: childBible(), identityLine: CHILD_LOOK.identityLine }, "Wren");
  assert.match(child.prompt, /safe for work, fully clothed, child/u);
  assert.match(child.writer, /Wren \(a child\): small, freckled, red hair/u);
  const adult = await review({}, "Kaveh");
  assert.match(adult.writer, /Kaveh: tall, ash hair/u);
  assert.match(adult.prompt, /adult man/u);
  assert.doesNotMatch(adult.prompt, /safe for work/u);
});

test("#3150: a key picture that can show a child is painted safe for work on Scene art, though its cast leaves them out", async () => {
  const t = await artWorld({
    runKey: "r-childfriend-gggggg",
    images: { rating: "explicit", sceneConnectionId: "conn-scene", explicitConnectionId: "conn-explicit" },
  });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    content: world.content,
  }));
  await seedChapter(t.store, t.runId);
  const art = routesOf(registerArtRoutes, t.deps, "r-childfriend-gggggg");
  const PORTRAIT = "/api/global-gallery/file/friend.png";
  const paint = async (friend: Record<string, unknown>, cg: { cast: string[]; brief: string }, line: string) => {
    await seedFriend(t, { ...friend, cardId: "card-friend", portrait: PORTRAIT });
    const stored = beat(1, { cg: { at: 1, explicit: true, ...cg } });
    stored.segments[1] = { speaker: "", text: line };
    await saveBeat(t.store, t.runId, stored);
    const answer = await art("POST", "/runs/:run/art/cg", { key: "main-1", i: 1 });
    assert.equal(answer.body.art?.state, "ready", JSON.stringify(answer.body));
    return t.paid.at(-1)!.request;
  };
  const wren = { name: "Wren Alder", friend: childBible(), identityLine: CHILD_LOOK.identityLine };
  const shown = {
    "by a surname in its cast": await paint(wren, { cast: ["Alder"], brief: "On the quay." }, "The gulls circle."),
    "by its line": await paint(wren, { cast: ["Kai"], brief: "" }, "Wren waves from the quay."),
    "by its brief": await paint(wren, { cast: ["Kai"], brief: "Kai and Wren on the quay." }, "The gulls circle."),
  };
  const drawn = Object.values(shown).map((request) => /\bchild\b/u.test(request.prompt));
  assert.deepEqual(
    drawn,
    [true, true, true],
    "as themselves when the brief shows them, and as a child wherever the words sent name them",
  );
  for (const [how, request] of Object.entries(shown)) {
    assert.equal(request.connectionId, "conn-scene", how);
    assert.match(request.prompt, /safe for work/u, how);
    assert.doesNotMatch(request.prompt, /nsfw|explicit|uncensored/u, how);
  }
  // #3154: a picture the player asks for, even where the plan's sex was marked.
  await saveBeat(t.store, t.runId, {
    ...beat(1, { sexAt: [{ at: 0 }] }),
    segments: [
      { speaker: "Kai", text: "You came back." },
      { speaker: "Wren", text: "Look, gulls!" },
    ],
  });
  const before = t.paid.length;
  const answer = await art("POST", "/runs/:run/art/cg", { key: "main-1", i: 1, line: { at: 1 } });
  assert.deepEqual([answer.body.art?.state, t.paid.length], ["ready", before + 1], JSON.stringify(answer.body));
  const asked = t.paid.at(-1)!.request;
  assert.equal(asked.connectionId, "conn-scene");
  assert.match(asked.prompt, /safe for work.*\bchild\b/su);
  assert.doesNotMatch(asked.prompt, /nsfw|explicit|uncensored/u);
  // #3208: one named in digits, whose saved picture lacks them: drawn once, and planned as everyone in it is.
  await seedFriend(t, { ...wren, name: "45", cardId: "card-friend", portrait: PORTRAIT });
  await saveBeat(t.store, t.runId, {
    ...beat(1, { cg: { at: 1, cast: ["Kai"], asked: true, explicit: true } }),
    segments: [
      { speaker: "45", text: "Look, gulls!" },
      { speaker: "Kai", text: "I see them." },
    ],
  });
  const repainted = await art("POST", "/runs/:run/art/cg", { key: "main-1", i: 1 });
  assert.equal(repainted.body.art?.state, "ready", JSON.stringify(repainted.body));
  const digits = t.paid.at(-1)!.request;
  assert.equal(digits.connectionId, "conn-scene");
  assert.match(digits.prompt, /safe for work/u);
  assert.equal(digits.units!.filter((unit) => (unit as { who?: string }).who === "45").length, 1);
  // #3151: the player's edit adds one to a picture of grown-ups marked explicit.
  await paint(wren, { cast: ["Kai"], brief: "On the quay." }, "The gulls circle.");
  assert.equal(t.paid.at(-1)!.request.connectionId, "conn-explicit");
  await saveBeat(t.store, t.runId, beat(1, { cg: { at: 1, explicit: true, cast: ["Kai"], brief: "On the quay." } }));
  const edit = { prompt: `explicit adult scene, Kai beside Wren at the quay. ${ADULT_SENTENCE}` };
  const edited = await art("POST", "/runs/:run/art/cg", { key: "main-1", i: 1, ...edit });
  const lower = await art("POST", "/runs/:run/art/cg", { key: "main-1", i: 1, prompt: "wren beside kai, explicit" });
  assert.equal(lower.body.art?.state, "ready", JSON.stringify(lower.body));
  const typed = t.paid.pop()!.request;
  assert.equal(typed.connectionId, "conn-scene", "a name typed in lowercase counts");
  assert.match(typed.prompt, /safe for work.*Wren Alder is a child/su);
  assert.equal(edited.body.art?.state, "ready", JSON.stringify(edited.body));
  const request = t.paid.at(-1)!.request;
  assert.equal(request.connectionId, "conn-scene", "painted on Scene art");
  assert.match(request.prompt, /Kai beside Wren at the quay.*safe for work.*Wren Alder is a child/su);
  assert.doesNotMatch(request.prompt, /explicit|adult over 18/u);
  const {
    prompt,
    connectionId,
    units: sent,
  } = await paint(
    { name: "Kaveh", friend: friendBible() },
    { cast: ["Kaveh", "Kai"], brief: "On the quay." },
    "The gulls circle.",
  );
  assert.equal(connectionId, "conn-explicit", "with grown-ups alone it is painted as marked");
  assert.match(prompt, /explicit/u);
  // Their painted look goes cut out, as a love interest's does, and not their card's avatar.
  assert.ok(
    sent!.some((unit) => (unit as { avatarPath?: string }).avatarPath === `${PORTRAIT}.cut.png`),
    JSON.stringify(sent),
  );
});

test("#3151: a key picture whose writer draws a child from another line of the scene is safe for work", async () => {
  const t = await artWorld({
    runKey: "r-childfriend-iiiiii",
    images: { rating: "explicit" },
    cgPromptReply: () => json({ prompt: "quay, kai laughing, wren waving" }),
  });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    content: world.content,
  }));
  await seedChapter(t.store, t.runId);
  await seedFriend(t, { name: "Wren", friend: childBible() });
  const promptOf = async (line: string) => {
    const stored = beat(1, { cg: { at: 1, cast: ["Kai"] } });
    stored.segments[0] = { speaker: "", text: line };
    stored.segments[1] = { speaker: "", text: "The gulls circle." };
    await saveBeat(t.store, t.runId, stored);
    const art = routesOf(registerArtRoutes, t.deps, "r-childfriend-iiiiii");
    return (await art("POST", "/runs/:run/art/cg/prompt", { key: "main-1", i: 1 })).body.prompt as string;
  };
  assert.match(await promptOf("Wren runs ahead."), /safe for work.*Wren is a child/su);
  assert.doesNotMatch(await promptOf("Kai runs ahead."), /safe for work|is a child/u);
});

test("#3150: a picture whose words or whose edit name a child friend is safe for work, and says who is the child", async () => {
  const runKey = "r-childfriend-hhhhhh";
  const t = await artWorld({
    runKey,
    images: { rating: "explicit", sceneConnectionId: "conn-scene", explicitConnectionId: "conn-explicit" },
  });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    content: world.content,
  }));
  await seedFriend(t, { name: "Wren", friend: childBible() });
  const ROSA = "li-rosa-ef56";
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, ROSA)), normalizeUnit, (current) => ({
    ...current,
    id: ROSA,
    name: "Rosa",
    friend: friendBible(),
  }));
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    friends: { ...state.friends, [ROSA]: state.friends[KAVEH]! },
    chapters: Object.fromEntries(
      ["date-1", "story-hangout-9"].map((key) => [key, { beatsRead: 1, completed: at, applied: ["1/finish"] }]),
    ),
  }));
  const chapter = (key: string, more: Record<string, unknown>) =>
    t.store.mutateDoc(
      runDocTarget("chapter", chapterId(t.runId, key)),
      normalizeChapter,
      () =>
        ({
          key,
          title: "",
          summary: "",
          tags: [],
          lead: KAI,
          nodes: [{ i: 0, kind: "beat", guide: "g", cast: [] }],
          ledger: { relationship: [], conflict: [], offscreen: [] },
          plannedAt: at,
          connectionId: "conn-text",
          ...more,
        }) as never,
    );
  const looks = { place: "aquarium", placeName: "The Aquarium", herLook: "base", hisLook: "base" };
  type Edit = { prompt?: string };
  const pictures = {
    selfie: async (brief: string, edited: Edit = {}) => {
      await t.store.mutateDoc(chatTarget(t.runId, KAI), normalizeThread, (thread) => ({
        ...thread,
        messages: [{ id: "m1", who: "li", text: "Look.", at, selfie: { brief, explicit: true } }] as never,
      }));
      const { prompt } = await selfiePromptFor(t.deps as never, t.runId, KAI, "m1", edited);
      await paintSelfie(t.deps as never, t.runId, KAI, "m1", { debugMode: false, ...edited });
      const connection = t.paid.at(-1)!.request.connectionId;
      assert.equal(connection, /Wren/iu.test(brief + edited.prompt) ? "conn-scene" : "conn-explicit", brief);
      return prompt;
    },
    keepsake: async (brief: string, edited: Edit = {}) => {
      const date = { li: KAI, ...looks, goesWrong: false, makeItRight: null, keepsake: { brief } };
      await chapter("date-1", { kind: "date", date });
      return (await keepsakePromptFor(t.deps as never, t.runId, "date-1", edited)).prompt;
    },
    memento: async (brief: string, edited: Edit = {}) => {
      const friendStory = { kind: "hangout", friends: [ROSA], place: "the quay", memento: { brief } };
      await chapter("story-hangout-9", { kind: "story", lead: "", friendStory });
      return (await mementoPromptFor(t.deps as never, t.runId, "story-hangout-9", edited)).prompt;
    },
    banner: async (brief: string, edited?: Edit) => {
      await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, "memories-1-f")), normalizeItem, () =>
        normalizeItem({ id: "memories-1-f", kind: "memory5", rarity: 5, title: "T", cg: { brief, cast: [KAI] } }),
      );
      await t.store.mutateDoc(runDocTarget("banner", bannerId(t.runId, "memories-1")), normalizeBanner, () =>
        normalizeBanner({
          key: "memories-1",
          kind: "memories",
          rotation: 1,
          items: { five: ["memories-1-f"], four: ["memories-1-a1"], three: ["memories-1-s1"] },
        }),
      );
      if (!edited) return (await bannerArtPromptFor(t.deps as never, t.runId, "memories-1")).prompt;
      await paintBannerArtNow(t.deps as never, t.runId, "memories-1", { debugMode: false, edited });
      return t.paid.at(-1)!.request.prompt;
    },
    memory: async (brief: string, edited: Edit = {}) =>
      (
        await itemArtPrompt(
          t.deps as never,
          t.runId,
          normalizeItem({ id: "memories-1-f", kind: "memory5", rarity: 5, title: "T", cg: { brief, cast: [KAI] } })!,
          edited,
        )
      ).prompt,
  };
  for (const [name, promptOf] of Object.entries(pictures)) {
    const without = await promptOf("On the quay at dusk.");
    assert.doesNotMatch(without, /safe for work/u, `${name}: as before without a child`);
    const prompt = await promptOf("On the quay at dusk, Wren on his shoulders.");
    assert.match(prompt, /safe for work/u, name);
    assert.doesNotMatch(prompt, /nsfw|explicit|romantic|one person|two people|Draw exactly/u, name);
    assert.match(prompt, /Wren is a child/u, name);
    if (name === "keepsake" || name === "memento")
      assert.match(whole(t.calls.at(-1)!.messages), /Wren is a child, under 18\. Draw them/u, `${name}'s writer`);
    const lower = await promptOf("On the quay at dusk.", { prompt: "On the quay at dusk, wren beside him." });
    assert.match(lower, /safe for work.*Wren is a child/su, `${name}, in lowercase`);
    const edited = await promptOf("On the quay at dusk.", { prompt: EDIT });
    assert.match(edited, /Wren beside him.*safe for work.*Wren is a child/su, `${name}, edited`);
    assert.doesNotMatch(edited, /adult over 18/u, `${name}, edited`);
  }

  // A Memory's cast knows her friends, so a child in it is one.
  const cast = [KAI, "Wren"];
  const memory = normalizeItem({
    id: "memories-1-f",
    kind: "memory5",
    rarity: 5,
    title: "T",
    cg: { brief: "The quay.", cast },
  })!;
  await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, memory.id)), normalizeItem, () => memory);
  for (const { prompt } of [
    await itemArtPrompt(t.deps as never, t.runId, memory),
    await bannerArtPromptFor(t.deps as never, t.runId, "memories-1"),
  ]) {
    assert.match(prompt, /safe for work, fully clothed, adult \w+, child/u, "Kai, then Wren");
  }

  // The pictures with no brief of the story's: a couple portrait, a Tarot card and a Photo Shoot photo.
  const art = (name: string) => ({
    state: "ready" as const,
    at,
    url: `/api/global-gallery/file/${name}.png`,
    ref: name,
  });
  const look = (id: string, more: Record<string, unknown>) =>
    t.store.mutateDoc(runDocTarget("item", itemId(t.runId, id)), normalizeItem, () =>
      normalizeItem({ id, rarity: 5, title: id, look: { name: id, outfitLine: "coat" }, art: art(id), ...more }),
    );
  await look("his-wardrobe-0-f", { kind: "his-look5", li: KAI });
  await look("my-wardrobe-0-f", { kind: "her-look5", coupleWith: "his-wardrobe-0-f" });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, items: ["his-wardrobe-0-f", "my-wardrobe-0-f"] },
  }));
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    places: { quay: { name: "The Quay", tags: "harbour quay", art: art("quay") } } as never,
  }));
  await t.store.mutateDoc(runDocTarget("deck", deckId(t.runId)), normalizeDeck, () =>
    normalizeDeck({
      version: 1,
      cards: { [`lovers@${KAI}`]: { card: "lovers", li: KAI, art: { state: "failed", at } } },
    }),
  );
  t.images.cardAvatarImage = async (path) => ({ mime: "image/png", base64: Buffer.from(path).toString("base64") });
  const pose = (expression: string, held: string) => ({ expression, pose: held }) as never;
  const setup = { li: KAI, place: "quay", hisLook: "his-wardrobe-0-f", herLook: "my-wardrobe-0-f" };
  const picks = { his: pose("smirk", "peace"), her: pose("smile", "wave") };
  const paidPrompt = async (paint: Promise<unknown>) => {
    const before = t.paid.length;
    const answer = await paint;
    assert.equal(t.paid.length, before + 1, JSON.stringify(answer));
    return t.paid.at(-1)!.request.prompt;
  };
  let photos = 0;
  const others = {
    pair: async (edited: Edit) => (await pairPrompt(t.deps as never, t.runId, "my-wardrobe-0-f", edited)).prompt,
    tarot: (edited: Edit) =>
      paidPrompt(paintTarotCardNow(t.deps as never, t.runId, KAI, "lovers", { debugMode: false, edited })),
    photo: (edited: Edit) =>
      paidPrompt(
        takePhoto(
          t.deps as never,
          t.runId,
          { id: `photo-${++photos}aaaaaaaa`, ...setup, ...picks, ...edited },
          { debugMode: false },
        ),
      ),
  };
  for (const [name, promptOf] of Object.entries(others)) {
    assert.doesNotMatch(await promptOf({}), /safe for work/u, `${name}: as before without a child`);
    const edited = await promptOf({ prompt: EDIT });
    assert.match(edited, /Wren beside him.*safe for work.*Wren is a child/su, name);
    assert.doesNotMatch(edited, /adult over 18/u, name);
  }
  // A pose in the player's own words.
  const held = { ...setup, ...picks, her: { expression: "smile", pose: "custom", poseText: "holding Wren's hand" } };
  const posed = await paidPrompt(
    takePhoto(t.deps as never, t.runId, { id: "photo-3aaaaaaaa", ...held } as never, { debugMode: false }),
  );
  assert.match(posed, /safe for work/u);
  assert.match(whole(t.calls.at(-1)!.messages), /Wren is a child, under 18\. Draw them/u, "the photo's writer");
});

test("#3150: nobody wears an intimate costume on a hangout with a child friend", async () => {
  const t = await artWorld({ runKey: "r-childfriend-eeeeee" });
  await seedFriend(t, { name: "Wren", friend: childBible() });
  const underwear = costumeItemId("underwear", "me");
  await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, underwear)), normalizeItem, () => ({
    ...costumeItem("underwear", "me", undefined, at),
    look: { name: "Plain Cotton", outfitLine: "plain cotton underwear" },
    art: { state: "ready", at, url: "/api/global-gallery/file/underwear.png", ref: "underwear" },
  }));
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, items: [...state.owned.items, underwear] },
  }));
  const hangout = { friends: [KAVEH], place: "partner-choice", herLook: underwear };
  const refused = await t.call("POST", "/runs/:run/hangouts", hangout);
  assert.equal(refused.status, 400, JSON.stringify(refused.body));
  assert.equal(t.calls.length, 0);
  const wardrobeOf = async (key: string) => {
    const chapter = {
      key,
      kind: "story",
      lead: "",
      nodes: [{ i: 0, kind: "beat", guide: "g", cast: [] }],
      friendStory: { kind: "hangout", friends: [KAVEH], herLook: underwear },
    } as never;
    return chapterWardrobe(t.deps, t.runId, chapter, (await readRun(t.store, t.runId))!, { underway: false });
  };
  assert.deepEqual(await wardrobeOf("story-hangout-1"), { offered: { me: ["base"] }, start: { me: "base" } });
  await seedFriend(t);
  assert.ok((await wardrobeOf("story-hangout-2")).offered.me!.includes(underwear), "with an adult friend they stay");
});

test("#3150: the scene writer drops Heat in a child friend's own story, and asks again for a climax that brings one into sex", async () => {
  let games = 0;
  const wrens = { opened: [{ speaker: "Wren", text: "Can I come up too?" }] };
  const replies = Array.from({ length: 8 }, () => (messages: Array<{ content: string }>) => {
    if (!isCloserPrompt(messages)) return json(beatReply());
    games += 1;
    const game = closerReply();
    if (games === 1) return json({ ...game, endings: { ...game.endings, ...wrens } });
    if (games !== 3) return json(game);
    // The second game's first try leaves Wren out of every line, and names them in a move it offers.
    const [first, ...rest] = game.rounds as Array<{ options: Record<string, { label: string }> }>;
    const [move, option] = Object.entries(first!.options)[0]!;
    const options = { ...first!.options, [move]: { ...option, label: "Call Wren" } };
    return json({ ...game, rounds: [{ ...first, options }, ...rest] });
  });
  const t = await storyWorld({ runKey: "r-childfriend-ffffff", replies: replies as never, content: world.content });
  await seedFriend(t, { name: "Wren", friend: childBible() });
  const open = async (chapter: Record<string, unknown>) => {
    const key = String(chapter.key);
    await t.store.mutateDoc(
      runDocTarget("chapter", chapterId(t.runId, key)),
      normalizeChapter,
      () =>
        ({
          ledger: { relationship: [], conflict: [], offscreen: [] },
          plannedAt: at,
          connectionId: "conn-text",
          title: "",
          summary: "",
          tags: [],
          ...chapter,
        }) as never,
    );
    const before = t.calls.length;
    const answer = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key, i: "0" });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    await t.settle();
    return t.calls.slice(before).map((call) => whole(call.messages));
  };
  const [hangout] = await open({
    key: "story-hangout-1",
    kind: "story",
    lead: "",
    nodes: [{ i: 0, kind: "beat", guide: "They feed the gulls.", cast: [] }],
    friendStory: { kind: "hangout", friends: [KAVEH] },
  });
  assert.match(hangout!, /Wren is a child, under 18\. Nothing sexual or romantic ever involves them/u);
  assert.match(hangout!, /Darkness: Dark\. Anything dark that is not sexual/u);
  assert.doesNotMatch(hangout!, SEX_ON);

  const game = (key: string, number: number) =>
    open({
      key,
      number,
      kind: "main",
      lead: KAI,
      nodes: [{ i: 0, kind: "closer", guide: "He lets her in.", cast: [KAI], intimate: true }],
    });
  const closer = await game("main-1", 1);
  assert.match(closer[0]!, /Wren is not in this scene\./u);
  assert.equal(games, 2, "the game with Wren in an ending is asked for again");
  assert.match(closer[1]!, /Wren is a child and can never be in a scene that reaches sex/u);

  await game("story-other", 2);
  assert.equal(games, 4, "and so is the one that offers to call Wren");
  // Kai's side of that scene has no friends block, so the scene's own turn says who is a child.
  await saveBeat(t.store, t.runId, beat(1));
  const [side] = await open({
    key: `side-${KAI}-0`,
    kind: "story",
    li: KAI,
    lead: "",
    nodes: [{ i: 0, kind: "beat", guide: "Kai's side.", cast: [KAI] }],
    hisSide: { arc: 0, ref: "main-1/1", moment: "truth", stage: 3, trust: 0, tension: 0, open: [], rupture: null, at },
  });
  assert.match(side!, /THE SCENE AS THE PROTAGONIST LIVED IT/u);
  assert.match(side!, /If they come up: Wren \(11\) is a child, under 18\. Nothing sexual or romantic ever involves/u);
  assert.doesNotMatch(hangout! + closer[0]!, /If they come up/u, "said once where the friends block has it");
});
