// Otome Hearth (#1955): what the protagonist knows, an existing world's canon, minor characters and time to rest.
// - Every prompt that writes story or a love interest's words, and the bible, says the protagonist knows only what the
//   story has shown them (never a card or a bible), and that an existing world's canon holds.
// - The world plan (P2) names an existing world as it is; the Surprise me premise stays original.
// - The chapter planner (P5) gives minor characters parts and lets a node go without any love interest; P5, P10 and P11
//   let time pass, with rest or sleep. A route or repair chapter keeps its love interest in every node.
// - The world the player chose holds. Only the arc and chapter planners read the premise, for
//   its genre, era and technology alone; the world plan keeps them; every other prompt sends what staging sent.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type {
  ChapterNode,
  Unit,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  PLACE_FRAMING,
  appearanceLine,
  arcPlanMessages,
  bannerPlanMessages,
  beatMessages,
  betweenYou,
  bibleMessages,
  bondPlanMessages,
  chapterPlanMessages,
  chatReplyMessages,
  closerMessages,
  confrontationMessages,
  datePlanMessages,
  groupChatMessages,
  noteMessages,
  noticedMessages,
  premiseMessages,
  prestigePlanMessages,
  repairPlanMessages,
  routePlanMessages,
  sharedState,
  stageGoal,
  storyPlanMessages,
  worldPlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  knownPast,
  learningCheck,
  pastFacts,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/knowledge.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  defaultLiState,
  normalizeState,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { CAST, HE, KAI, MIR, SHE, at, bible } from "./fixtures/otome-forge-story.ts";
import { fakePlayerBible } from "./fixtures/otome-forge-fakes.ts";
import { BOND_RANKS } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bond.ts";
import { levelFloor } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";

const text = (messages: Array<{ content: string }>) => messages.map((message) => message.content).join("\n");

const KNOWS = "The protagonist knows only what the story has shown them and what their own persona would know.";
const CARD = "A card or bible is for writing a character, never what the protagonist knows:";
const UNTIL = "Until then the protagonist does not understand them, and nobody talks to the protagonist as if they do.";
const CANON = "When the story is set in an existing world from a game, book, film or show, keep to its canon:";
const OTHERS =
  "- The world has other people, important ones too: give named characters (friends, family, rivals, superiors, officials, locals) real parts";
/** The planners introduce major characters, canon ones in an existing world, as future love interests or antagonists. */
const MAJOR =
  "Introduce major characters with depth, so they can become love interests or antagonists later; in an existing world, its canon characters tied to the love interests.";
const ALONE = "a node may be theirs alone or with others (cast [])";
const TIME =
  "- Time passes as in a life: the protagonist is human, resting, sleeping, washing and seeing to the small needs of a day or night in passing.";

function inputs() {
  const world = normalizeWorld({
    title: "The Lantern Court",
    premise: "In Teyvat, the lanterns of Liyue Harbor go dark one by one.",
    setting: "Liyue Harbor in Teyvat, where the Qixing rule and the lanterns must never go out.",
    mystery: { question: "Who puts out the lanterns?", truth: "The harbour master.", pieces: {} },
    connections: { narration: "conn-text" },
  });
  const units: Unit[] = CAST.map((li) => ({
    ...normalizeUnit({}),
    id: li.id,
    name: li.name,
    pronouns: HE,
    bible: bible({ look: { identityLine: "tall man", outfitLine: "keeper's coat", presentation: "man" } }),
  }));
  const player = { ...normalizePlayer({}), name: "Ines", pronouns: SHE };
  const state = normalizeState({ lis: Object.fromEntries(CAST.map((li) => [li.id, defaultLiState()])) });
  return { world, units, player, state };
}

test("every prompt that writes story or a love interest's words knows only what the story has shown the protagonist", () => {
  const input = inputs();
  const { world, units, player, state } = input;
  const kai = units.find((unit) => unit.id === KAI)!;
  const node = { i: 0, kind: "beat" as const, guide: "Kai speaks of the harbour's old wards.", cast: [KAI] };
  const prompts: Record<string, string> = {
    scene: text(
      beatMessages({
        ...input,
        chapter: { kind: "main", number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] },
        node,
        storySoFar: [],
        memory: "",
      }),
    ),
    chapterPlan: text(chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" })),
    note: text(
      noteMessages({
        world,
        player,
        unit: kai,
        liState: state.lis[KAI]!,
        today: { weekday: "Wednesday", hour: 9, special: [] },
        recalled: "",
        offscreen: "",
        recent: [],
        curt: false,
      }),
    ),
    chat: text(
      chatReplyMessages({
        world,
        player,
        unit: kai,
        liState: state.lis[KAI]!,
        tail: [{ id: "m-1", who: "player", text: "Are you awake?", at }],
        memories: [],
        story: "",
        offscreen: "",
      }),
    ),
    banner: text(bannerPlanMessages({ kind: "memories", ...input, featured: kai, earlierTitles: [], memory: "" })),
    bible: text(bibleMessages({ world, player, member: { unit: kai }, others: [] })),
  };
  for (const [kind, prompt] of Object.entries(prompts)) {
    for (const rule of [KNOWS, CARD, UNTIL, CANON]) assert.ok(prompt.includes(rule), `${kind}: ${rule}`);
  }
});

test("a love interest may be genuinely evil, a story may have real villains, and a moral code may be none (#2054)", () => {
  const input = inputs();
  const { world, units, player } = input;
  const kai = units.find((unit) => unit.id === KAI)!;
  const node = { i: 0, kind: "beat" as const, guide: "Kai speaks of the harbour's old wards.", cast: [KAI] };
  const EVIL =
    "- A love interest may be genuinely evil, a monster or a villain, as dark as this story's Darkness allows: taming them is the point, so never soften them before the story earns it.";
  const bibleText = text(bibleMessages({ world, player, member: { unit: kai }, others: [] }));
  const prompts: Record<string, string> = {
    bible: bibleText,
    scene: text(
      beatMessages({
        ...input,
        chapter: { kind: "main", number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] },
        node,
        storySoFar: [],
        memory: "",
      }),
    ),
    chapterPlan: text(chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" })),
  };
  for (const [kind, prompt] of Object.entries(prompts)) assert.ok(prompt.includes(EVIL), kind);
  const plan = text(worldPlanMessages({ world, player, cast: units.map((unit) => ({ unit })) }));
  assert.ok(!/nobody is simply a villain/u.test(plan), "the world plan may have real villains");
  assert.ok(
    bibleText.includes(
      "- moralCode: the code they live by, true to who they are: firm for a good person, far looser for a bad one, or none at all. redLines: what that code forbids them, if anything ([] when nothing does).",
    ),
  );
  assert.ok(!/from their own integrity/u.test(bibleText));
  // The shared rule the bible also receives must not ask for red lines a love interest without a code does not have.
  assert.ok(bibleText.includes("the love interest keeps whatever red lines they have."));
  assert.ok(!bibleText.includes("the love interest keeps their red lines"));
  // The mask may hide a monster, and the bible keeps the card's darkness as dark as the story's Darkness allows. The
  // scene card shows darkness at every stage, so it holds what they are, never a secret's events (#2055).
  assert.ok(
    bibleText.includes("mask.presents: the face they show, which may hide something kinder or something worse;"),
  );
  assert.ok(
    bibleText.includes(
      "darkness.kinds: the kinds of darkness in them, as dark as the card or archetype makes them within this story's Darkness, never softened: what they are (cruelty, a hunger for control), never a secret's events, which belong in secrets.",
    ),
  );
  // Love alone does not make a monster good, but they may grow into a better partner as affection grows.
  const LOVE =
    "Falling for the protagonist does not make a monster good or secretly kind at once; as affection grows and they come to know the protagonist, they may become a better partner to them, in their own way.";
  for (const [kind, prompt] of Object.entries(prompts)) assert.ok(prompt.includes(LOVE), `${kind}: love rule`);
  // Every planner reads the monster as a monster, not a human inside one.
  assert.ok(prompts.chapterPlan!.includes("each is a human, even if a monster,"));
  for (const prompt of Object.values(prompts)) assert.ok(!prompt.includes("even if inside a monster"));
});

test("the world plan names an existing world as it is; the Surprise me premise stays original", () => {
  const { world, units, player } = inputs();
  const plan = text(worldPlanMessages({ world, player, cast: units.map((unit) => ({ unit })) }));
  assert.match(
    plan,
    /- setting: [^\n]*When the premise or a love interest's card sets the story in an existing world from a game, book, film or show \(such as Teyvat from Genshin Impact\), the setting is that world, named as it is, with its canon intact; only this story's situation is new\./,
  );
  assert.match(
    plan,
    /- In an existing world, the mystery, the pieces and the web fit its canon: [^\n]*never contradict it\./,
  );
  // The truth a story is built on makes sense once told, in its field, not a new rule.
  assert.match(
    plan,
    /mystery\.truth: the full hidden answer, 2 to 4 sentences, in plain cause and effect that makes sense once told\./,
  );
  // The premise writer keeps real people out, and no longer bans existing media.
  const premise = text(premiseMessages("English"));
  assert.match(premise, /- No real people\./);
  assert.ok(!/existing books, films, games/.test(premise), "existing media is no longer banned");
  assert.ok(!premise.includes(CANON));
});

test("P5 gives other characters, major ones too, real parts and nodes without a love interest; P5, P10 and P11 let the protagonist rest", () => {
  const input = inputs();
  const arc = { ...input, li: KAI, memory: "" };
  const chapter = text(chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" }));
  const route = text(routePlanMessages({ ...arc, stage: 2 }));
  const repair = text(
    repairPlanMessages({ ...arc, grievance: { id: "g1", text: "The lamp was left dark.", by: "li" } }),
  );
  assert.ok(chapter.includes(OTHERS) && chapter.includes(ALONE), "a main chapter");
  assert.ok(chapter.includes(MAJOR), "a main chapter introduces major characters");
  for (const [kind, prompt] of Object.entries({ chapter, route, repair })) {
    assert.ok(prompt.includes(TIME), `${kind} lets time pass`);
    assert.match(prompt, /give a node, or part of one, to rest: settling down, sleep, waking up\./, kind);
  }
  // A route or repair chapter is that love interest's own: they stay in every node.
  for (const [kind, prompt] of Object.entries({ route, repair })) {
    assert.ok(!prompt.includes(ALONE), `${kind} never plans a node without its love interest`);
    assert.match(prompt, /Kai is in every node/, kind);
  }
});

test("chapter planners and narrators share the rules for return visits and earlier accounts (#3069)", () => {
  const memory = "Kai told Ines at the quay that he chose to leave the lamp unlit.";
  const evidence = '[Chapter 1] Kai said "I left the wick dry on purpose."';
  const input = { ...inputs(), memory };
  const plan = chapterPlanMessages({ ...input, number: 2, lead: KAI });
  const scene = (kind: ChapterNode["kind"]) => {
    const node = { i: 0, kind, guide: "They reach the quay.", cast: [KAI] };
    const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
    return { ...input, chapter, node, storySoFar: [], li: KAI, evidence };
  };
  const writers = [
    beatMessages(scene("beat")),
    confrontationMessages(scene("confrontation")),
    closerMessages(scene("closer")),
  ];
  for (const prompt of writers) {
    assert.equal(prompt[0]!.content, plan[0]!.content, "a stable story context");
    assert.ok(!text(prompt.slice(0, -1)).includes(evidence), "no private quote in the shared chapter");
    assert.ok(prompt.at(-1)!.content.includes(evidence), "the quote goes with this scene's task");
    assert.ok(!prompt.at(-1)!.cacheBreakpoint);
  }
  const date = datePlanMessages({ ...input, unit: input.units[0]!, place: "observatory", makeItRight: null });
  for (const prompt of [plan, ...writers, date]) {
    assert.match(text(prompt), /familiar place.*first visit/u);
    assert.match(text(prompt), /who said what, including reasons, negations and timing/u);
    assert.equal(text(prompt).split(memory).length, 2, "one copy of the memory");
  }
});

test("#3123: a scene hears the names of the rooms where it opens, in the part of the prompt that is never cached", () => {
  const input = inputs();
  const places = Object.fromEntries(
    ["Winter Palace, Ballroom", "Winter Palace, Kitchen", "Harbour"].map((name) => [
      name,
      { name, tags: "chandeliers, marble floor" },
    ]),
  );
  const world = { ...input.world, places };
  const prompts = (kind: ChapterNode["kind"], place?: string) => {
    const node = { i: 0, kind, guide: "They arrive.", cast: [KAI], ...(place ? { place } : {}) };
    const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
    return { ...input, world, memory: "", chapter, node, storySoFar: [], li: KAI };
  };
  for (const [kind, messages] of [
    ["beat", beatMessages],
    ["confrontation", confrontationMessages],
    ["closer", closerMessages],
  ] as const) {
    const near = messages(prompts(kind, "The Winter Palace, the ballroom"));
    const task = near.at(-1)!;
    assert.match(
      task.content,
      /It opens here: The Winter Palace, the ballroom\n[^\n]*there: Winter Palace, Kitchen\./u,
    );
    assert.ok(!task.cacheBreakpoint);
    assert.ok(!text(near.slice(0, -1)).includes("Winter Palace"), kind);
    assert.doesNotMatch(text(near), /Harbour|chandeliers/u, "no other location, and names only");
    // Nothing is said where the story has no other room, or the plan names no place.
    for (const place of ["Glass Bridge", undefined])
      assert.doesNotMatch(text(messages(prompts(kind, place))), /Other places the story has been to/u);
  }
});

test("private knowledge follows a sentence across bible edits, never its position or a different story (#3069)", () => {
  const fact = "I nearly drowned.";
  const bible = fakePlayerBible({ backstory: fact + " I grew up inland.", traumas: [fact], fears: [] });
  const unit = { name: "Kai" };
  const id = pastFacts({ bible })[0]!.id;
  const state = { learned: [{ fact: id, proof: id, via: "told" as const, ref: "main-1", at }] };
  assert.equal(knownPast({ bible }, unit, {}), "");
  assert.equal(pastFacts({ bible }).length, 2, "one fact can appear in more than one field");
  assert.ok(knownPast({ bible }, unit, state).includes(fact));
  const edited = { ...bible, traumas: [], backstory: "I grew up inland. " + fact };
  assert.ok(knownPast({ bible: edited }, unit, state).includes(fact));
  const long = {
    ...edited,
    backstory: Array.from({ length: 8 }, (_, i) => "Line " + i + " " + "ink ".repeat(110) + ".").join(" "),
  };
  const full = { learned: pastFacts({ bible: long }).map(({ id }) => ({ ...state.learned[0]!, fact: id })) };
  const reminder = knownPast({ bible: long }, unit, full);
  assert.match(reminder, /Backstory #8/u);
  assert.ok(reminder.length < 1300);
  // #3146: a long sentence is a fact like any other.
  const saga = `I kept the lamp ${"through one more storm ".repeat(40)}SAGA-END.`;
  assert.ok(pastFacts({ bible: { ...edited, backstory: saga } }).some(({ text }) => text === saga));
  assert.equal(knownPast({ bible: { ...edited, backstory: "I grew up inland. I love swimming." } }, unit, state), "");
  assert.equal(knownPast({}, unit, state), "");
});

test("a denial, a partial mention or an unrelated passage cannot disclose a bible fact (#3069)", () => {
  const { player, units } = inputs();
  player.bible = fakePlayerBible({ backstory: "I nearly drowned at 8.", traumas: [], fears: ["Tarantulas"] });
  const lines = [
    "I never nearly drowned at 8.",
    "I nearly drowned.",
    "I nearly drowned at 18.",
    "I nearly drowned at 8.",
  ];
  const quotes = lines.map((line) => player.name + ": " + line);
  const source = {
    id: "main-1",
    kind: "chapter" as const,
    order: 1,
    title: "Lake",
    content: quotes.join("\n"),
    witnesses: lines.map((text) => ({ speaker: player.name, fromPlayer: true, text, listeners: [KAI] })),
  };
  assert.equal(learningCheck(source, quotes.slice(0, 3).join("\n"), player, units), undefined);
  const check = learningCheck(source, source.content, player, units)!;
  assert.deepEqual(check.privateBackground.facts, [["nearly", "drowned", "8"]]);
  const reports = quotes.map((quote) => ({ li: KAI, via: "told", quote, fact: 1 }));
  assert.deepEqual(check.verified(reports.slice(0, 3)), []);
  assert.equal(check.verified(reports).length, 1);
});

function privatePast() {
  const input = { ...inputs(), memory: "" };
  const { player, units, state } = input;
  player.bible = fakePlayerBible();
  const facts = pastFacts(player);
  const lines = units.map((unit, i) => {
    const liState = state.lis[unit.id]!;
    liState.learned = [{ fact: facts[i]!.id, proof: facts[i]!.id, via: i ? "learned" : "told", ref: "main-1", at }];
    const line = knownPast(player, unit, liState);
    assert.ok(line.includes(unit.name), "each fact is attributed to its own reader");
    for (const [j, fact] of facts.entries()) {
      assert.equal(line.includes(fact.text), i === j, "learning one fact leaves the others private");
    }
    return line;
  });
  const check = (messages: ReturnType<typeof beatMessages>, ...readers: string[]) => {
    for (const [i, line] of lines.entries()) {
      assert.equal(text(messages).split(line).length - 1, Number(readers.includes(units[i]!.id)), units[i]!.name);
    }
  };
  return { input, check, kai: units.find((unit) => unit.id === KAI)!, mir: units.find((unit) => unit.id === MIR)! };
}

test("private knowledge in all three scene tasks follows only the current cast, never a retelling (#3069)", () => {
  const { input, check } = privatePast();
  const node = { i: 0, kind: "beat" as const, guide: "The lanterns flare.", cast: [KAI, MIR] };
  const next = { ...node, i: 1, cast: [KAI] };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node, next] };
  const scene = { ...input, chapter, node, storySoFar: [], li: KAI };
  const writers = { beat: beatMessages, confrontation: confrontationMessages, closer: closerMessages };
  for (const kind of ["beat", "confrontation", "closer"] as const) {
    const write = (current: ChapterNode) => writers[kind]({ ...scene, node: { ...current, kind } });
    const together = write(node);
    const alone = write(next);
    check(together, KAI, MIR);
    check(alone, KAI);
    check(together.slice(0, -1));
    assert.ok(!together.at(-1)!.cacheBreakpoint);
    check(write({ ...node, cast: [] }));
  }
  const hisSide = {
    arc: 1,
    ref: "main-1",
    moment: "truth" as const,
    stage: 2,
    trust: 0,
    tension: 0,
    open: [],
    rupture: null,
    at,
  };
  check(beatMessages({ ...scene, chapter: { ...chapter, kind: "story", li: KAI, hisSide } }));
});

test("only each planner's leads and private correspondents get their knowledge of the protagonist (#3069)", () => {
  const { input, check, kai, mir } = privatePast();
  const { state, units } = input;
  const owner = { ...input, unit: kai, li: KAI, liState: state.lis[KAI]! };
  assert.ok(!("learned" in sharedState(owner.liState)), "shared state omits private knowledge");
  check(chapterPlanMessages({ ...input, number: 2, lead: KAI }), KAI);
  check(chapterPlanMessages({ ...input, number: 2, lead: "" }));
  check(routePlanMessages({ ...owner, stage: 2 }), KAI);
  check(repairPlanMessages({ ...owner, grievance: { id: "g1", text: "Left in the dark.", by: "li" } }), KAI);
  check(storyPlanMessages({ ...owner, item: { title: "Rain", premise: "A quiet night." } }), KAI);
  check(bondPlanMessages({ ...owner, rank: BOND_RANKS[0]!, reveal: "The lamp is his." }), KAI);
  check(datePlanMessages({ ...owner, place: "observatory", makeItRight: null, others: [mir] }), KAI, MIR);
  check(bannerPlanMessages({ ...input, kind: "memories", featured: kai, earlierTitles: [] }));
  const chat = { ...owner, tail: [], memories: [], story: "" };
  const reply = chatReplyMessages(chat);
  check(reply, KAI);
  check(reply.slice(0, -1));
  const members = units.map((unit) => ({ unit, liState: state.lis[unit.id]!, stickers: [] }));
  check(groupChatMessages({ ...chat, members, yours: [] }));
  check(
    noteMessages({
      ...owner,
      today: { weekday: "Wednesday", hour: 9, special: [] },
      recalled: "",
      offscreen: "",
      recent: [],
      curt: false,
    }),
    KAI,
  );
});

test("every scene writer asks the protagonist to sit with what matters to them, in thought", () => {
  const input = inputs();
  const THOUGHTS =
    /The protagonist may think freely\. When something matters to them here or at the end of the previous node, give them time to think it over in their own voice\. Let their private hopes, fears or humour come through before moving on\./;
  const node = { i: 0, kind: "beat" as const, guide: "The morning after.", cast: [KAI] };
  const fight = { i: 0, kind: "confrontation" as const, guide: "It comes out.", cast: [KAI] };
  const close = { ...fight, kind: "closer" as const };
  const chapter = (nodes: Array<typeof node | typeof fight | typeof close>) =>
    ({ kind: "main", number: 2, title: "Rain", lead: KAI, foil: MIR, nodes }) as const;
  const prompts = {
    scene: beatMessages({ ...input, chapter: chapter([node]), node, storySoFar: [], memory: "" }),
    confrontation: confrontationMessages({
      ...input,
      chapter: chapter([fight]),
      node: fight,
      storySoFar: [],
      memory: "",
      li: KAI,
    }),
    closer: closerMessages({ ...input, chapter: chapter([close]), node: close, storySoFar: [], memory: "", li: KAI }),
  };
  // In each writer's own instructions, after the story context and (#2710) the chapter part they share (#2066).
  for (const [kind, messages] of Object.entries(prompts)) assert.match(messages[2]!.content, THOUGHTS, kind);
});

test("a slow burn through stage 4, a confession when earned in stage 5, and in stage 6 if not yet (#1960, 0.7.5)", () => {
  const kai = { name: "Kai" };
  const at = (stage: number) => betweenYou(kai, { ...defaultLiState(), stage });
  const SLOW = /Slow burn: Kai does not confess what they feel for the protagonist, and neither does the protagonist/;
  // Desire is not feeling: the burn holds back the words, never what the content contract allows.
  const DESIRE = /Desire is not feeling: they may still act on desire, out of lust or to get what they want/;
  // It holds back love, not attraction: flirting and wanting them out loud are open, a kiss waits for stage 5.
  const ATTRACTION =
    /holds back love, not attraction: Kai may flirt, tease, and say outright that they find the protagonist attractive/;
  const KISS_LATER = /A kiss given out of feeling waits for stage 5\./;
  const MAY =
    /The slow burn may break: Kai may kiss the protagonist, and when a scene has earned it, Kai may confess what they feel/;
  for (const stage of [1, 2, 3, 4]) {
    assert.match(at(stage), SLOW, `stage ${stage}`);
    assert.match(at(stage), ATTRACTION, `stage ${stage}`);
    assert.match(at(stage), KISS_LATER, `stage ${stage}`);
    assert.match(at(stage), DESIRE, `stage ${stage}`);
    assert.doesNotMatch(at(stage), MAY);
  }
  assert.match(at(5), MAY);
  assert.doesNotMatch(at(5), SLOW);
  assert.doesNotMatch(at(5), KISS_LATER);
  // A pending route chapter caps the level in prompts as it does on the Story screen.
  assert.match(at(1), /Affection level 1 of 20: how drawn Kai is to the protagonist\./);
  assert.match(
    betweenYou(kai, { ...defaultLiState(), stage: 5, points: levelFloor(9) }),
    /Affection level 9 of 20: how drawn Kai is to the protagonist\. The higher it is, the more it shows/,
  );
  assert.match(betweenYou(kai, { ...defaultLiState(), points: 1_000_000 }), /Affection level 3 of 20/);
  assert.match(betweenYou(kai, { ...defaultLiState(), stage: 5, points: 1_000_000 }), /Affection level 10 of 20/);
  // Stage 6: if not said yet, it must be; Ease off can end the finale before the words, so it never claims they were.
  assert.match(
    at(6),
    /If the story has not yet shown Kai saying what they feel, Kai says it in words at the first moment/,
  );
  assert.doesNotMatch(at(6), SLOW);
  assert.doesNotMatch(at(6), /has been said/);
  assert.match(
    stageGoal(6, "Kai"),
    /Kai chooses the protagonist and, if they never have, says in words what they feel/,
  );
  // Every prompt about a love interest carries it beside their card: a scene, the planner, a Home note.
  const input = inputs();
  const node = { i: 0, kind: "beat" as const, guide: "Late in the lamp room.", cast: [KAI] };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const scene = beatMessages({ ...input, chapter, node, storySoFar: [], memory: "" });
  assert.match(text(scene), SLOW);
  assert.match(text(chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" })), SLOW);
});

test("the story describes a love interest from their current Image appearance and the look the scene dresses them in (#1965, #2509)", () => {
  const input = inputs();
  const kai = input.units.find((unit) => unit.id === KAI)!;
  // The bible's look says one mask; the player fixed it in Image appearance. A Wardrobe look is worn.
  kai.bible = { ...kai.bible!, look: { ...kai.bible!.look, identityLine: "OLD-MASK: a plain white mask" } };
  kai.identityLine = "NEW-MASK: a crow-beaked half mask over the eyes, cyan hair";
  kai.outfits = [
    { id: "his-wardrobe-0-a1", name: "Harbour Night", outfitLine: "WORN: navy greatcoat", url: "/x.png", at },
  ];
  kai.wornOutfit = "his-wardrobe-0-a1";
  const node = { i: 0, kind: "beat" as const, guide: "Kai turns to face you.", cast: [KAI] };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  // The scene writer is handed him dressed in the scene's look (S/story/scene-looks.ts dressed), here the worn one.
  const scene = text(beatMessages({ ...input, chapter, node, storySoFar: [], memory: "" }));
  const plan = text(chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" }));
  for (const [kind, prompt] of Object.entries({ scene, plan })) {
    assert.match(
      prompt,
      /How Kai looks now \(English image tags; describe them from this[^)]*\): NEW-MASK: a crow-beaked/,
      kind,
    );
    assert.doesNotMatch(prompt, /OLD-MASK/, `${kind}: the bible's old look never reaches the story`);
  }
  assert.match(scene, /NEW-MASK[^\n]*; wearing WORN: navy greatcoat\./);
  // #2509: the planners see his everyday look, his own route's (bibleBlock) and another's (othersBlock) alike; what he
  // wears at home never reaches them.
  const others = text(routePlanMessages({ ...input, li: MIR, memory: "", stage: 2 }));
  for (const [kind, prompt] of Object.entries({ plan, others })) {
    assert.match(prompt, new RegExp(`NEW-MASK[^\\n]*; wearing ${kai.bible!.look.outfitLine}\\.`), kind);
    assert.doesNotMatch(prompt, /WORN/, kind);
  }
  // With no edit, the bible's look is used, in their everyday clothes.
  const plain = { ...kai, identityLine: "", outfitLine: "", wornOutfit: undefined };
  assert.equal(
    appearanceLine(plain),
    `How Kai looks now (English image tags; describe them from this, in the story's language, whenever their looks come up): OLD-MASK: a plain white mask; wearing ${plain.bible!.look.outfitLine}.`,
  );
});

test("a scene knows what the protagonist wears in it, as it does a love interest, without their appearance twice (#2509)", () => {
  const input = inputs();
  // The persona's Appearance rides in its story fields; the image identity line is that same text.
  const appearance = "PERSONA-LOOK: short black hair, freckles";
  input.player = {
    ...input.player,
    about: `A lantern-keeper's apprentice.\nAppearance: ${appearance}`,
    look: { identityLine: appearance, outfitLine: "EVERYDAY: grey apprentice smock" },
    outfits: [{ id: "my-wardrobe-0-a1", name: "Festival Night", outfitLine: "WORN: red qipao", url: "/x.png", at }],
    wornOutfit: "my-wardrobe-0-a1",
  };
  const node = { i: 0, kind: "beat" as const, guide: "Kai turns to face you.", cast: [KAI] };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const prompts = () => ({
    scene: text(beatMessages({ ...input, chapter, node, storySoFar: [], memory: "" })),
    plan: text(chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" })),
  });
  const count = (prompt: string, part: string) => prompt.split(part).length - 1;
  // The scene writer is handed her dressed in the scene's look; it goes after the cached story context, which a scene
  // that changes her look must not change, so the plan (sharing that context) has none.
  let { scene, plan } = prompts();
  assert.match(
    scene,
    /\nWHAT THEY WEAR\nHow Ines looks now \(English image tags; describe them from this[^)]*\): wearing WORN: red qipao\.\n/,
  );
  assert.doesNotMatch(scene, /EVERYDAY/, "the look she wears replaces the everyday outfit");
  assert.doesNotMatch(plan, /How Ines looks now|WORN|EVERYDAY/, "the plan never gets her look");
  for (const [kind, prompt] of Object.entries({ scene, plan })) {
    assert.equal(count(prompt, appearance), 1, `${kind}: the persona's appearance is sent once`);
  }
  const cached = (prompt: ReturnType<typeof beatMessages>) => prompt[0]!.content;
  assert.equal(
    cached(beatMessages({ ...input, chapter, node, storySoFar: [], memory: "" })),
    cached(
      beatMessages({
        ...input,
        player: { ...input.player, wornOutfit: undefined },
        chapter,
        node,
        storySoFar: [],
        memory: "",
      }),
    ),
    "her look never changes the cached story context",
  );
  // In their base look, the everyday outfit.
  input.player = { ...input.player, wornOutfit: undefined };
  ({ scene, plan } = prompts());
  assert.match(scene, /\nHow Ines looks now \([^)]*\): wearing EVERYDAY: grey apprentice smock\.\n/);
  assert.equal(count(scene, appearance), 1, "the persona's appearance is sent once");
  // P19 is about the look itself: it is named once, as THE LOOK.
  input.player = { ...input.player, wornOutfit: "my-wardrobe-0-a1" };
  const kai = input.units.find((unit) => unit.id === KAI)!;
  const look = { name: "Festival Night", outfitLine: "WORN: red qipao" };
  const noticed = text(noticedMessages({ ...input, unit: kai, look }));
  assert.equal(count(noticed, "WORN: red qipao"), 1, "P19 names the look once");
  assert.doesNotMatch(noticed, /How Ines looks now/);
});

// What every prompt but the planners and the world plan sent on staging (e01922d19), for build() below with the premise:
// sha256 of the messages as JSON. A change to one of them is a change to a prompt the world limits keep as it was; a
// release that changes one on purpose (as moving the date plan's WHAT THEY WEAR into protagonistBlock did) retakes it.
// The canon writing rule now names an existing world's characters, so these prompts' bytes moved.
// betweenYou's slow burn holds back love, not attraction, and carries the affection level, so every prompt with a love
// interest's card moved (the bible, which has none, did not).
// A chapter's last scene hands an open decision to the player, and no scene assumes a choice never made.
// betweenYou's affection line reads "of 20" (the bond ranks), so every prompt with a love interest's card moved
// again; the bible has no card and kept its bytes.
// The writing rules add lines on narration, spoken dialogue and echoing, so every prompt that carries them moved.
// The writing rules no longer ask for what the protagonist feels in their body, so every prompt that carries
// them moved.
// #2384: the writing rules drop the dialogue rule (fragments, dodged questions), and scenes, Confrontations
// and Closers ask for spoken lines in its place, so every prompt that carries them moved.
// The writing rules ask not to fall into patterns, so every prompt that carries them moved.
// The writing rules, the spoken-line rule and the pacing line are reworded for plainer speech, narration and
// plot, so every prompt that carries them moved.
// #2425: P12's composure line gives each stance its situation, and its disclosure field loses its example.
// The story context names the central mystery, and the affection line asks for tension, then smaller intimate scenes
// past level 10, so every prompt with a love interest's card moved (the bible, which has none, did not).
// Spoken lines run like real conversation, narration goes in whole sentences in order, the protagonist may be silly or
// wrong, faces contradict words only now and then, and the built-in sentence patterns are banned in narration only, so
// every prompt with them moved.
// #2513: whole sentences are narration's alone, speech is said on the spot, two stiff patterns are banned everywhere
// and flourishes of speech join the tells, so every prompt with the writing rules or the spoken-line rule moved.
// #2521: the writing rules' voice line is a paragraph on distinct, natural voices, and the spoken-line rule loses the
// clause it covers, so every prompt with the writing rules or the spoken-line rule moved. The bible's voice field also
// asks for small tics and samples said on the spot.
// The voice line is back to how people's lives make them speak, with a sentence on clever people, and the spoken-line
// rule gets its clause back, so the same prompts moved again.
// The scene writers write no cg brief (a key image's prompt is written from the scene): the cg line and shape
// lose it and the language line asks for "tags in English" only, so the scenes, the confrontation and the closer moved.
// #2577: the bible asks for no sample lines (its shape and its voice field lose them), so the bible moved, and the
// date plan's full bible lost its empty `samples`, so the date plan moved; nothing else did.
// #2629: the writing rules say an open grievance shows in how its holder treats the other, the scenes' choice effects
// ask for options that can hurt a love interest, and the confrontation's walkout and the closer's shut say the hurt
// lasts until it is mended, so every prompt here moved.
// #2710: the scene writers lose the saved places list and gain the cached chapter part (recalls, cards, looks), so the
// scenes, the call scene, the confrontation and the closer moved; nothing else did.
// #2714: the scene writers' expression line no longer repeats the writing rule on faces, so the same four moved again.
// #2720: the writing rules gain a line on people's motives, so every prompt here moved.
// #2726: the affection line says it never caps a scene and the intimacy choice rule is reworded, so every prompt here
// but the bible moved.
// #2735: story prompts open with the writer's role and the content contract's school-role sentence allows a university
// student, and the bible allows a university student, so every prompt here moved.
// The four chapter writers share the revised content limits. Only scenes and calls get the beat narrator's pacing.
const STAGING_OTHERS: Record<string, string> = {
  scene: "fb13b1012ae6026e",
  callScene: "24fc21e9a134460a",
  confrontation: "acf8bd81fad8cc8f",
  closer: "3a74761a249d8ceb",
  // #2646: P3 gained hasAlternateForm / alternateForm for disguises and transformations.
  // #2651: P3 softened wound stakes ("scaled to the premise's tone").
  bible: "14c50d82accccda3",
  // #2156: P17's one exception to "no meeting the story must keep", his invitation to clear the air.
  // P17 is cached: the same words, its user part split before the thread now, so both digests moved.
  // P17's HARD RULES gained the no-echo line and the plain-texting line, so both moved again.
  // #2394: P17's HARD RULES gained the chat-habits line (capitals, emoji and so on), so both moved again.
  // #2424: P17 gained the hurt field (beside "messages"), its no-story-effect line names the hurt, and its one
  // exception names his date invitations too, so both moved again.
  // #2504: P17 in his own thread gained the [note: …] line (and [selfie: …] with scene art), so both moved again.
  chat: "fbc3b337400b910c",
  daily: "393433aceb8d6626",
  // P16 lost its rule against mentioning the protagonist being away, its only change.
  note: "69f0e81dcaf5c71d",
  // Retaken when the outfit and world fixes shipped together: the date plan lost its WHAT THEY WEAR block (now in
  // protagonistBlock), its only change from staging; it still never reads the premise (above).
  datePlan: "22a4bc23fbe8b4d3",
};

test("only the arc and chapter planners read the premise, for its world alone; the world plan keeps it (0.8.7)", () => {
  // Players saw a world drift to a period look: the premise reached no planner and the world plan never kept its era.
  // The limits: the premise goes only to the arc and chapter planners, and the outfit and place tags name no era;
  // every other prompt sends what it sent.
  const base = inputs();
  const PREMISE =
    "PREMISE-MARK: a glass tower in a modern city, where a night-shift analyst finds a file that should not exist.";
  const SETTING = "SETTING-MARK: a modern city of glass towers, late trains and phones that never sleep.";
  // Read for the world alone, never for its events (its opening is P2's openingSituation); an au extra story leaves it.
  const LINE = `The player's premise, read only for its genre, era and technology, which the story keeps: ${PREMISE}`;
  const EXTRA = `The player's premise, read only for its genre, era and technology, which an extra story keeps unless its kind is au (an au imagines another world on purpose): ${PREMISE}`;
  const build = (premise: string) => {
    const world = { ...base.world, premise, setting: SETTING };
    const input = { ...base, world };
    const { units, player, state } = input;
    const kai = units.find((unit) => unit.id === KAI)!;
    const scene = (node: ChapterNode) =>
      beatMessages({
        ...input,
        chapter: { kind: "main", number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] },
        node,
        storySoFar: [],
        memory: "",
      });
    const node = (kind: ChapterNode["kind"]) =>
      ({ i: 0, kind, guide: "Kai waits by the window.", cast: [KAI], cg: true }) as ChapterNode;
    const climax = (kind: "confrontation" | "closer") => ({
      ...input,
      chapter: { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node(kind)] },
      node: node(kind),
      storySoFar: [],
      memory: "",
      li: KAI,
    });
    const chat = (first: boolean) =>
      chatReplyMessages({
        world,
        player,
        unit: kai,
        liState: state.lis[KAI]!,
        tail: first ? [] : [{ id: "m-1", who: "player", text: "Are you awake?", at }],
        memories: [],
        story: "",
        first,
      });
    const arc = { ...input, li: KAI, memory: "" };
    return {
      planners: {
        arcPlan: arcPlanMessages({ ...input, memory: "", previous: [], chapters: [], number: 1, from: 1 }),
        chapterPlan: chapterPlanMessages({ ...input, number: 2, lead: KAI, memory: "" }),
        routePlan: routePlanMessages({ ...arc, stage: 2 }),
        repairPlan: repairPlanMessages({ ...arc, grievance: { id: "g1", text: "The lamp was left dark.", by: "li" } }),
        characterStoryPlan: storyPlanMessages({
          ...input,
          unit: kai,
          item: { title: "Rain", premise: "A quiet night." },
          memory: "",
        }),
        extraStoryPlan: prestigePlanMessages({ ...input, unit: kai, n: 1, earlier: [], memory: "" }),
      },
      others: {
        scene: scene(node("beat")),
        callScene: scene({ ...node("moment"), moment: "call" }),
        confrontation: confrontationMessages(climax("confrontation")),
        closer: closerMessages(climax("closer")),
        bible: bibleMessages({ world, player, member: { unit: kai }, others: [] }),
        chat: chat(false),
        daily: chat(true),
        note: noteMessages({
          world,
          player,
          unit: kai,
          liState: state.lis[KAI]!,
          today: { weekday: "Wednesday", hour: 9, special: [] },
          recalled: "",
          offscreen: "",
          recent: [],
          curt: false,
        }),
        datePlan: datePlanMessages({ ...input, unit: kai, place: "observatory", makeItRight: null, memory: "" }),
      },
      worldPlan: worldPlanMessages({ world, player, cast: units.map((unit) => ({ unit })) }),
    };
  };
  const withPremise = build(PREMISE);
  const without = build("");

  // The planners read the premise once, right after the setting, and only that line is new.
  for (const [kind, messages] of Object.entries(withPremise.planners)) {
    const prompt = text(messages);
    const line = kind === "extraStoryPlan" ? EXTRA : LINE;
    assert.equal(prompt.split(line).length - 1, 1, `${kind} reads the premise once`);
    assert.equal(prompt.split(PREMISE).length - 1, 1, `${kind}: in that line alone`);
    assert.ok(prompt.includes(SETTING), `${kind} keeps the setting`);
    const bare = text(without.planners[kind as keyof typeof withPremise.planners]);
    // P5 opens its own part with the line and a blank, P10 and P11 (the same cached layout) with the line;
    // the others put it on the line after the setting.
    const own = kind === "chapterPlan" || kind === "routePlan" || kind === "repairPlan";
    const added = kind === "chapterPlan" ? `${line}\n\n` : `${line}\n`;
    assert.equal(prompt.replace(added, ""), bare, `${kind}: only the line is new`);
    if (own) assert.ok(messages.at(-1)!.content.startsWith(added), `${kind}: its own part opens with it`);
    else assert.ok(prompt.includes(`WORLD\n${SETTING}\n${line}\n`), `${kind}: after the setting`);
  }
  // The extra story still offers its au, and P21 and the extra story plan a call as P5, P10 and P11 do.
  assert.ok(text(withPremise.planners.extraStoryPlan).includes("- au: a mini alternate universe they imagine"));
  for (const kind of ["characterStoryPlan", "extraStoryPlan"] as const) {
    const prompt = text(withPremise.planners[kind]);
    assert.ok(prompt.includes("call (a call from afar, only voices)"), kind);
    assert.ok(!prompt.includes("a phone call"), kind);
  }
  // P5's story context is the scenes' cached prefix: the premise stays out of it, in the plan's own part.
  const [context, , ...own] = withPremise.planners.chapterPlan;
  assert.equal(context!.content, withPremise.others.scene[0]!.content, "P5 and the scene share the story context");
  assert.ok(!context!.content.includes(PREMISE), "the shared story context carries no premise");
  assert.ok(own.at(-1)!.content.startsWith(`${LINE}\n\n`), "P5's own part opens with the premise");
  assert.deepEqual(
    build(PREMISE).planners.chapterPlan,
    withPremise.planners.chapterPlan,
    "the same bytes on every call",
  );

  // Every other prompt never reads the premise, and sends exactly what it sent on staging.
  for (const [kind, messages] of Object.entries(withPremise.others)) {
    assert.ok(!text(messages).includes("PREMISE-MARK"), `${kind} never reads the premise`);
    assert.deepEqual(messages, without.others[kind as keyof typeof withPremise.others], `${kind} is unchanged`);
  }
  const digest = (messages: unknown) =>
    createHash("sha256").update(JSON.stringify(messages)).digest("hex").slice(0, 16);
  assert.deepEqual(
    Object.fromEntries(Object.entries(withPremise.others).map(([kind, messages]) => [kind, digest(messages)])),
    STAGING_OTHERS,
    "every other prompt is staging's",
  );

  // The world plan keeps the premise's era and technology, and an existing world its canon.
  const plan = text(withPremise.worldPlan);
  assert.ok(
    plan.includes(
      "- setting: 2 to 4 sentences: the world and where in it the story starts, its era and technology level as the premise sets them, its order, and what makes it strange or dangerous.",
    ),
  );
  assert.ok(
    plan.includes(
      "- Keep the premise's genre, era and technology: never move the story to another period, and never add a technology or aesthetic its world does not have (in an existing world, its canon decides).",
    ),
  );

  // The outfit and place tag specs name no era: the bible's look, the scene's and the climaxes' place tags and the
  // place image framing stay as they were on staging.
  assert.ok(
    text(withPremise.others.bible).includes(
      "- look: English only, visual-only comma-separated tags. identityLine: face, hair, eyes, build, skin, marks, with adult features. outfitLine: their everyday clothing in this world. presentation: how to draw them, man, woman or person.",
    ),
  );
  assert.ok(
    text(withPremise.others.scene).includes(
      'tags: the same place as 4-8 short comma-separated English tags for an image model, with "no humans". place on a segment:',
    ),
  );
  for (const kind of ["confrontation", "closer"] as const) {
    assert.ok(
      text(withPremise.others[kind]).includes(
        '); tags: 4-8 short comma-separated English tags for an image model, with "no humans".',
      ),
      kind,
    );
  }
  assert.equal(PLACE_FRAMING, "scenery, no humans, wide establishing shot, detailed background, atmospheric lighting");

  // No prompt, and nothing the server ships, names a period aesthetic; the premise box's example names none either.
  const every = [
    ...Object.values(withPremise.planners),
    ...Object.values(withPremise.others),
    withPremise.worldPlan,
    premiseMessages("English"),
  ].map(text);
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = readFileSync(join(root, "packages/otome-forge/server.mjs"), "utf8");
  for (const prompt of [...every, server]) assert.doesNotMatch(prompt, /steampunk|clockwork/iu);
  const en = JSON.parse(
    readFileSync(
      join(root, "packages/otome-forge/src/engine/packages/client/src/features/otome-forge/locales/en.json"),
      "utf8",
    ),
  ) as Record<string, string>;
  assert.ok(en["ui.otomeForge.setup.premisePlaceholder"], "the placeholder is still there");
  assert.doesNotMatch(en["ui.otomeForge.setup.premisePlaceholder"]!, /clockwork/iu);
  assert.doesNotMatch(readFileSync(join(root, "packages/otome-forge/client.js"), "utf8"), /clockwork/iu);
});

test("chapterPlanMessages omits central mystery wording when centralMystery is false (#2651)", () => {
  const input = inputs();
  const cozyWorld = { ...input.world, centralMystery: false, mystery: { question: "", truth: "", pieces: {} } };
  const sampleArc = {
    number: 1,
    kind: "story" as const,
    label: "Autumn at the Bakery",
    from: 1,
    endsAt: 4,
    goal: "Keep the bakery open through the storm.",
    plan: [
      { n: 1, purpose: "Chapter 1 opens." },
      { n: 2, purpose: "Chapter 2 deepens." },
      { n: 3, purpose: "Chapter 3 builds." },
      { n: 4, purpose: "Chapter 4 resolves." },
    ],
    reveals: [],
    endsWith: { n: 4, what: "The street fair opens." },
    antagonist: null,
  };
  const withArc = text(
    chapterPlanMessages({ ...input, world: cozyWorld, number: 2, lead: KAI, memory: "", arc: sampleArc }),
  );
  const withoutArc = text(
    chapterPlanMessages({ ...input, world: cozyWorld, number: 2, lead: KAI, memory: "", arc: null }),
  );
  const finale = text(
    chapterPlanMessages({
      ...input,
      world: cozyWorld,
      number: 4,
      lead: KAI,
      memory: "",
      arc: sampleArc,
      finale: { truth: "" },
    }),
  );
  for (const [label, prompt] of Object.entries({ withArc, withoutArc, finale })) {
    assert.doesNotMatch(prompt, /central mystery|nothing of the mystery/iu, label);
  }
  assert.match(finale, /any grievance that stands\) and ends happily/u);
  const mysteryFinale = text(
    chapterPlanMessages({
      ...input,
      number: 4,
      lead: KAI,
      memory: "",
      arc: sampleArc,
      finale: { truth: "" },
    }),
  );
  assert.match(mysteryFinale, /any grievance that stands, the central mystery\) and ends happily/u);
  const finaleNode = { i: 0, kind: "beat" as const, guide: "Evening at the harbour.", cast: [KAI] };
  const finaleChapter = {
    kind: "main" as const,
    number: 4,
    title: "Finale",
    lead: KAI,
    foil: MIR,
    ending: "finale" as const,
    nodes: [finaleNode],
  };
  const cozyFinaleScene = text(
    beatMessages({ ...input, world: cozyWorld, chapter: finaleChapter, node: finaleNode, storySoFar: [], memory: "" }),
  );
  assert.doesNotMatch(cozyFinaleScene, /central mystery/iu);
  assert.match(
    cozyFinaleScene,
    /Settle what is still open \(any grievance that stands, the arc in progress\) and give the story its happy ending/u,
  );
  const mysteryFinaleScene = text(
    beatMessages({ ...input, chapter: finaleChapter, node: finaleNode, storySoFar: [], memory: "" }),
  );
  assert.match(
    mysteryFinaleScene,
    /Settle what is still open \(the central mystery, any grievance that stands, the arc in progress\) and give the story its happy ending/u,
  );
});
