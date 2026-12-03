// Otome Forge's scene card (M1): a secret not yet revealed never reaches a prompt, only its tells do; a revealed one is
// something the protagonist knows; every list keeps at most 3 items and the card fits its token budget, in any
// script. The writing rules carry the knowledge boundary only for prompts that write story. Tells are a few possible
// signs among others, and the writing rules forbid reusing one, or a sentence, within a chapter. 0.49.3 (#2521): the
// bible prompts ask for small tics. 0.49.4: the voice rule says how people's lives make them speak, and that a clever
// person still talks in everyday words. 0.54.2 (#2577): no bible holds sample lines, and one saved with them sends none.
import assert from "node:assert/strict";
import test from "node:test";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import type { Bible } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  SCENE_CARD_MAX_TOKENS,
  SPOKEN_LINE_RULE,
  aboutLine,
  bibleBlock,
  bibleMessages,
  careCard,
  friendBibleMessages,
  friendsBlock,
  linePackMessages,
  otomeSceneCard,
  otomeWritingRules,
  playerBibleMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  normalizeState,
  remapLearnedTells,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  normalizeBible,
  normalizeUnit,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { fakePlayerBible } from "./fixtures/otome-forge-fakes.ts";
import { friendBible } from "./fixtures/otome-forge-story.ts";

const THEY = { subject: "they", object: "them", possessive: "their" };

function bible(changes: Partial<Bible> = {}): Bible {
  return {
    ...normalizeBible({})!,
    age: 31,
    pronouns: THEY,
    role: "Lighthouse keeper",
    want: "to keep the harbour lights burning",
    moralCode: "Debts are paid in full",
    redLines: ["never lies to a child", "never leaves a ship to drown", "never sells a friend", "never begs"],
    mask: {
      presents: "Dry, unbothered, always busy",
      tells: ["polishes clean glass", "counts the bells", "won't sit", "hums"],
    },
    voice: {
      ...normalizeBible({})!.voice,
      register: "Clipped and dry",
      never: ["says sorry", "raises their voice", "uses a pet name", "swears"],
      careLanguage: "Fixes things without being asked",
      angerStyle: "Goes very quiet",
      jealousyStyle: "Becomes extremely polite",
    },
    secrets: [
      {
        id: "drowned-light",
        truth: "TRUTH-STAGE-FOUR: they let the north light go dark the night the Arden sank.",
        tells: ["flinches at the north bell", "never looks at the Arden's memorial"],
        revealAt: { stage: 4 },
      },
      {
        id: "brother",
        truth: "TRUTH-STAGE-TWO: the smuggler Vey is their brother.",
        tells: ["knows Vey's boat by its sound"],
        revealAt: { stage: 2 },
      },
    ],
    arc: { ...normalizeBible({})!.arc, "1": { wantsFromHer: "to be left alone, and not quite" } },
    ...changes,
  };
}

const unit = (changes: Partial<Bible> = {}) => ({ name: "Sol", pronouns: THEY, bible: bible(changes) });

test("an unrevealed secret shows only as its tells; a revealed one is what the protagonist knows", () => {
  const first = otomeSceneCard(unit(), { stage: 1 });
  assert.doesNotMatch(first, /TRUTH-STAGE/);
  assert.match(
    first,
    /Hidden \(never state it; it may show only in hints, such as these tells\): flinches at the north bell; never looks at the Arden's memorial; knows Vey's boat by its sound\./,
  );
  assert.doesNotMatch(first, /The protagonist knows/);
  assert.match(first, /^Sol \(they\/them\) — stage 1 \(Mask\)\. Mask 90 \/ self 10\./);
  assert.match(
    first,
    /Wants from the protagonist now: to be left alone, and not quite\. Own want, besides the protagonist: to keep the harbour lights burning\./,
  );

  const second = otomeSceneCard(unit(), { stage: 2 });
  assert.match(second, /The protagonist knows: TRUTH-STAGE-TWO/);
  assert.doesNotMatch(second, /TRUTH-STAGE-FOUR/);
  assert.match(second, /flinches at the north bell/);
  assert.doesNotMatch(second, /knows Vey's boat/);

  const wound = otomeSceneCard(unit(), { stage: 4 });
  assert.match(wound, /The mask breaks/);
  assert.match(wound, /TRUTH-STAGE-FOUR/);
  assert.doesNotMatch(wound, /Hidden/);
});

test("the card names a love interest's darkness after their red lines, and leaves it out when there is none (#2054)", () => {
  const dark = otomeSceneCard(
    unit({ darkness: { kinds: ["cruelty for its own sake", "experiments on the living"] } }),
    {
      stage: 1,
    },
  );
  assert.match(dark, /Red lines: [^\n]*\. Darkness: cruelty for its own sake; experiments on the living\./);
  // A card cut to fit loses the darkness before the red lines it kept before (CodeRabbit on #2055).
  assert.ok(dark.indexOf("Red lines: ") < dark.indexOf("Darkness: "));
  assert.doesNotMatch(otomeSceneCard(unit(), { stage: 1 }), /Darkness: /, "an empty list adds nothing");
});

test("every list keeps at most 3 items", () => {
  const card = otomeSceneCard(unit(), { stage: 1 });
  assert.match(card, /Never: says sorry; raises their voice; uses a pet name\./);
  assert.doesNotMatch(card, /swears/);
  assert.match(card, /Red lines: never lies to a child; never leaves a ship to drown; never sells a friend\./);
  assert.doesNotMatch(card, /never begs/);
  assert.doesNotMatch(card, /hums/);
});

test("the card fits its token budget, in Latin and CJK text, and never leaks a truth while shrinking", () => {
  const long = (word: string) => Array.from({ length: 80 }, () => word).join(" ");
  for (const word of ["harbour", "灯台守の秘密"]) {
    const card = otomeSceneCard(
      unit({
        want: long(word),
        moralCode: long(word),
        redLines: [long(word), long(word), long(word)],
        mask: { presents: long(word), tells: [long(word), long(word), long(word)] },
        voice: {
          register: long(word),
          tics: [],
          never: [long(word), long(word), long(word)],
          careLanguage: long(word),
          angerStyle: long(word),
          jealousyStyle: long(word),
        },
      }),
      { stage: 3 },
    );
    assert.ok(estimateTextTokens(card) <= SCENE_CARD_MAX_TOKENS, `${word}: ${estimateTextTokens(card)} tokens`);
    assert.doesNotMatch(card, /TRUTH-STAGE-FOUR/);
    assert.match(card, /^Sol \(they\/them\) — stage 3 \(Pull\)/);
  }
  // A plain bible fits without shrinking anything.
  const plain = otomeSceneCard(unit(), { stage: 1 });
  assert.doesNotMatch(plain, /…/);
  assert.ok(estimateTextTokens(plain) <= SCENE_CARD_MAX_TOKENS);
});

test("a love interest whose bible is still being written gets only a name line; the stage is clamped", () => {
  assert.equal(otomeSceneCard({ name: "Sol", pronouns: THEY, bible: null }, { stage: 1 }), "Sol (they/them).");
  assert.match(otomeSceneCard(unit(), { stage: 9 }), /stage 6 \(Bond\)\. Earned, character-consistent change\./);
  assert.match(otomeSceneCard(unit(), { stage: 0 }), /stage 1 \(Mask\)/);
});

test("an edited bible moves the learned tells with their text, never onto a tell that was not read", () => {
  const before = bible().mask.tells;
  const presents = bible().mask.presents;
  const learnedLine = (card: string) => card.split("\n").find((line) => line.startsWith("The protagonist has learned"));
  const cardFor = (tells: string[], tellsLearned: number[]) =>
    otomeSceneCard(unit({ mask: { presents, tells } }), { stage: 1, tellsLearned });

  // Tell 0 was read, then deleted: index 0 now holds another tell, and the card must not call that one out.
  const deleted = before.slice(1);
  assert.deepEqual(remapLearnedTells([0], before, deleted), []);
  assert.equal(learnedLine(cardFor(deleted, remapLearnedTells([0], before, deleted))), undefined);
  // A tell that was reworded is not the one that was read.
  const reworded = ["polishes clean glass", "counts the steps", "won't sit", "hums"];
  assert.deepEqual(remapLearnedTells([1], before, reworded), []);
  // Reordered, the learned tell is the same one at its new place.
  const reversed = [...before].reverse();
  assert.deepEqual(remapLearnedTells([0, 2], before, reversed), [3, 1]);
  assert.match(learnedLine(cardFor(reversed, [3, 1]))!, /: polishes clean glass; won't sit\.$/u);
  assert.doesNotMatch(learnedLine(cardFor(reversed, [3, 1]))!, /hums|counts the bells/u);
  // Appending a tell after the learned ones changes nothing.
  const appended = [...before, "taps the rail"];
  assert.deepEqual(remapLearnedTells([0, 2], before, appended), [0, 2]);
  assert.equal(learnedLine(cardFor(appended, [0, 2])), learnedLine(cardFor(before, [0, 2])));
});

test("writing rules: story prompts get the knowledge boundary first, planners never; banned phrases are listed", () => {
  const story = otomeWritingRules({ story: true });
  const planner = otomeWritingRules({ story: false });
  assert.ok(story.startsWith(forgeKnowledgeBoundary));
  assert.ok(!planner.includes(forgeKnowledgeBoundary));
  for (const rules of [story, planner]) {
    assert.ok(rules.includes("All characters, player included, can change; for better, or worse."));
    assert.match(rules, /earned and consistent with established identity and canonical character cards/);
    assert.match(rules, /not automatic redemption or a replacement personality/);
    assert.doesNotMatch(rules, /softens toward the protagonist, not toward the world/);
    assert.match(rules, /I'll always protect you/);
    assert.match(rules, /practiced ease/);
  }
});

test("the writing rules carry the maintainer's lines on narration and echoing, word for word", () => {
  // The maintainer's (2026-11-15), added to every story prompt's and planner's WRITING RULES as written. 0.36.4
  // (#2384): they removed the spoken-dialogue line (fragments, dodged questions); its "Speech uses everyday words."
  // lives in the scene prompts' dialogue instructions (otome-forge-beats pins it there).
  for (const story of [true, false]) {
    const rules = otomeWritingRules({ story });
    assert.ok(rules.includes("\n- Narration should show what happens, not what doesn’t.\n"));
    assert.doesNotMatch(rules, /Dialogue must be realistic|fragments, abandoned sentences/u);
    assert.ok(rules.includes("\n- Ban echoing and parroting in any form.\n"));
  }
});

test("0.36.9: the writing rules ask every prompt not to fall into patterns, with no example to copy", () => {
  for (const story of [true, false]) {
    const rules = otomeWritingRules({ story });
    assert.ok(
      rules.includes(
        "\n- Never fall into patterns: lines of the same kind (narration, speech, thoughts, messages) never keep opening or running the same way, and scenes or replies never keep the same build. Vary how each one starts and is built, across what you write now and what was written before.\n",
      ),
    );
    assert.doesNotMatch(rules, /My (chest|stomach|heart)/u, "the rule names no pattern a model could copy");
  }
});

test("0.38.2: the writing rules balance subtext and allow jokes by rewording lines, with no example", () => {
  // The maintainer's ask: Claude models wrote every line as coded subtext. They kept the hat, and the fix rewords lines
  // already there instead of adding rules (the prompt is long already). The plain-words line stays as it was: "the
  // reader always knows where they are…" would make models say too much.
  for (const story of [true, false]) {
    const rules = otomeWritingRules({ story });
    assert.ok(rules.includes("\n- Put on your I-Have-Good-Theory-Of-Mind Hat.\n"), "the hat stays word for word");
    assert.ok(
      rules.includes(
        "\n- Now and then a face may contradict the words it speaks, but most of what people say, behind a mask or not, means what it says.\n",
      ),
    );
    assert.ok(
      !rules.includes("\n- A face may contradict the words it speaks.\n"),
      "the old line is reworded, not kept",
    );
    // 2026-11-23: narration in whole sentences, in the order things happen, and a protagonist who may be silly or wrong.
    // #2513: whole sentences are narration's alone, so the line no longer asks speech for them.
    assert.ok(rules.includes("\n- Write in plain, everyday words: say what happens and what it means without ornate"));
    assert.ok(
      rules.includes(
        " and let a character stay ordinary if they are ordinary. Narration runs in whole sentences, in the order things happen.\n",
      ),
    );
    assert.doesNotMatch(rules, /everyday words and whole sentences/u, "never whole sentences for every line");
    assert.ok(
      rules.includes(
        "The protagonist is just as human: they can be silly, clumsy with words, flustered or plain wrong",
      ),
    );
    assert.doesNotMatch(rules, /always knows where they are/u, "no line asks the model to spell everything out");
    // 0.49.4: "anyone may joke when it fits them" is back, beside the maintainer's chatter sentence from 0.49.3.
    assert.ok(rules.includes("and anyone may joke when it fits them."), "jokes are allowed");
    assert.ok(
      rules.includes("Leave room for ordinary chatter, affection, small complaints, and imperfect jokes;"),
      "chatter is allowed",
    );
    assert.doesNotMatch(rules, /What\?/u, "no example reaction a model could copy");
  }
  assert.ok(SPOKEN_LINE_RULE.includes("; it can be a single word or a few sentences, whatever they would really say."));
});

test("0.49.4: voices sound like people again, a clever one in everyday words, and a bible's tics are small habits", () => {
  // 0.49.3 (#2521): in a story set up on 2026-11-23 each love interest's bible had a tic that numbers his points and an
  // angry sample that counts things off, so both men kept tallying and sounded alike; the maintainer's own paragraph
  // replaced the voice rule. 0.49.4 (2026-11-29): in play that paragraph made the protagonist, the friends, the minor
  // characters and the narration technical and robotic, the love interests too. The maintainer approved this rule: the
  // old first sentence, the paragraph's chatter sentence, one sentence on clever people, then the protagonist's.
  const VOICE =
    "- People speak the way their life taught them: a common man sounds like one, a scholar like one, a sharper like one, each with their own words, rhythm and education, never the same polished voice for all of them, and anyone may joke when it fits them. Leave room for ordinary chatter, affection, small complaints, and imperfect jokes; every line needn’t convey information, advance the scene, or sound clever. A clever person still talks like anyone else, in everyday words: what they know shows in what they talk about, not in how they say it. The protagonist is just as human: they can be silly, clumsy with words, flustered or plain wrong, and the choices they are offered are plain too, not riddles, and not always the sensible one.";
  for (const story of [true, false]) {
    const rules = otomeWritingRules({ story });
    assert.ok(rules.includes(`\n${VOICE}\n`), "the voice rule and the protagonist's sentence are one rule");
    assert.doesNotMatch(
      rules,
      /assume shared context|orderly turns|what they notice|syntax, clarity|sounding like a robot|cadence, vocabulary/u,
      "0.49.3's sentences that made lines technical are gone",
    );
  }
  // The clause 0.49.3 moved out is back in the spoken-line rule.
  assert.equal(
    SPOKEN_LINE_RULE,
    "A spoken line is what that person would really say at that moment, to the people there, about what is happening, so the reader always understands what they mean; it can be a single word or a few sentences, whatever they would really say. Speech uses everyday words and is said on the spot, never composed like a speech or an argument, and a conversation runs as it does between real people: they react to what was just said, chat about small things or say something silly, and lines may follow one another with no narration between them.",
  );
  // A new bible: a tic is a small habit of word or sound, never a way of building a line. The voice line names no habit
  // and quotes no line (the maintainer: a model fixates on an example).
  const world = normalizeWorld({ setting: "A harbour city lit by lanterns." });
  const player = normalizePlayer({ name: "Ines" });
  const member = { unit: { ...normalizeUnit({}), id: "li-kai-ab12", name: "Kai", pronouns: THEY } };
  const voiceLines = (messages: Array<{ content: string }>) =>
    messages[0]!.content.split("\n").filter((line) => line.startsWith("- voice.register:"));
  const EXAMPLE = /["“”‘]|such as|for example|e\.g\./u;
  for (const [kind, lines] of Object.entries({
    "love interest": voiceLines(bibleMessages({ world, player, member, others: [] })),
    friend: voiceLines(friendBibleMessages({ world, player, member, lis: [], scenes: "" })),
  })) {
    assert.equal(lines.length, 1, kind);
    const line = lines[0]!;
    assert.ok(line.includes(" tics: small verbal habits of word or sound, never a way of building a line."), kind);
    assert.doesNotMatch(line, EXAMPLE, `${kind}: no example to copy`);
  }
  for (const text of [VOICE, SPOKEN_LINE_RULE]) assert.doesNotMatch(text, EXAMPLE, "no quoted line to copy");
});

test("0.54.2 (#2577): no bible asks for sample lines, and one saved with them still reads but sends none", () => {
  // The maintainer's call (2026-12-02): exact lines in a character's voice made the model repeat them and fall into
  // patterns. Every other voice field stays.
  const world = normalizeWorld({ setting: "A harbour city lit by lanterns." });
  const asked = [
    bibleMessages({
      world,
      player: normalizePlayer({ name: "Ines" }),
      member: { unit: { ...normalizeUnit({}), id: "li-kai-ab12", name: "Kai", pronouns: THEY } },
      others: [],
    }),
    friendBibleMessages({
      world,
      player: normalizePlayer({ name: "Ines" }),
      member: { unit: { ...normalizeUnit({}), id: "li-kaveh-ab12", name: "Kaveh", pronouns: THEY } },
      lis: [],
      scenes: "",
    }),
    playerBibleMessages({ world, player: normalizePlayer({ name: "Ines" }), source: "persona", persona: "A pilot." }),
  ];
  for (const messages of asked) assert.doesNotMatch(messages[0]!.content, /samples/u);

  // Bibles saved before 0.54.2, each with its sample lines (a protagonist's were required then).
  const SAMPLE = /SAMPLE-/u;
  const kai = normalizeUnit({
    id: "li-kai-ab12",
    name: "Kai",
    pronouns: THEY,
    bible: {
      ...bible(),
      voice: { ...bible().voice, samples: { guarded: "SAMPLE-G", tender: "SAMPLE-T", angry: "SAMPLE-A" } },
    },
  });
  const kaveh = normalizeUnit({
    id: "li-kaveh-ab12",
    name: "Kaveh",
    pronouns: THEY,
    friend: {
      ...friendBible(),
      voice: { ...friendBible().voice, samples: { warm: "SAMPLE-W", teasing: "SAMPLE-T", worried: "SAMPLE-R" } },
    },
  });
  const player = normalizePlayer({
    name: "Ines",
    bible: { ...fakePlayerBible(), voice: { ...fakePlayerBible().voice, samples: ["SAMPLE-MC"] } },
  });
  // Each still reads, every other voice field kept; the lines are gone as it is read.
  assert.deepEqual(kai.bible?.voice, bible().voice);
  assert.deepEqual(kaveh.friend?.voice, friendBible().voice);
  assert.deepEqual(player.bible?.voice, fakePlayerBible().voice);
  for (const read of [kai, kaveh, player]) assert.doesNotMatch(JSON.stringify(read), /SAMPLE-|samples/u);

  // So no prompt that reads them carries one: the protagonist's block, his card, care card, Home lines and full bible
  // for the planners, and the friends' block.
  const state = normalizeState({ lis: { [kai.id]: {} } });
  for (const prompt of [
    aboutLine(player),
    otomeSceneCard(kai, { stage: 3 }),
    careCard(kai),
    JSON.stringify(linePackMessages({ world, player, unit: kai, stage: 1, withFixed: true })),
    bibleBlock(kai, state, [kai.id], world),
    friendsBlock([{ unit: kaveh, level: 2 }], [kai]),
  ]) {
    assert.doesNotMatch(prompt, SAMPLE);
  }
});

test("tells are a few possible signs among others, and the writing rules ask for variety without repeats", () => {
  // The maintainer's (2026-11-10): love interests showed only their bible's tells, often in the same words within a
  // chapter. The card names them as some signs among others, and every story prompt's writing rules forbid reusing one.
  const card = otomeSceneCard(unit(), { stage: 1 });
  assert.match(card, /Tells \(a few possible signs among others; let one slip now and then, never explain it\): /);
  assert.match(card, /Hidden \(never state it; it may show only in hints, such as these tells\): /);
  assert.doesNotMatch(card, /only as these tells/);
  assert.doesNotMatch(card, /…/, "the longer labels still fit without shrinking");
  for (const story of [true, false]) {
    assert.match(
      otomeWritingRules({ story }),
      // #2513: a showy manner of speaking is one of them, never every line.
      /- A love interest's tells, tics, habits and flourishes of speech are a few possible signs among many, never all they do: show one only now and then, among other, fresh reactions, and never reuse the same one, or a sentence already written, within a chapter\./,
    );
  }
});
