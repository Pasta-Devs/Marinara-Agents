// Otome Hearth #2570: the protagonist's own character bible.
// - A new protagonist is made with pick-one questions, trait statements (scored in code, with no model call) and a
//   free-text sheet; the model gets their English text, and the English catalog shows the same words.
// - The bible keeps its rules wherever it is written, saved or edited: an adult (18 or more), each list within its
//   size, each text within its cap. A stored bible that breaks one reads as none.
// - A story with no bible writes one on request, from the persona or from the quiz and the sheet, once; the bible opens
//   with no spoiler gate and an edit is checked again.
// - Kinks are one free-text field and the intimacy block is its result: both exist only under NSFW Heat.
// - An uploaded picture (PNG, JPEG or WebP, by its bytes) becomes the protagonist's look, and nothing pays to paint
//   over it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import type {
  ForgeStatus,
  PlayerBible,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { ARCHETYPE_IDS } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/archetypes.ts";
import {
  defaultContent,
  type ContentSettings,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  MC_PICKS,
  MC_SHEET_MAX,
  MC_STATEMENTS,
  MC_TRAITS,
  MC_TRAIT_POLES,
  normalizeMcQuiz,
  normalizeMcSheet,
  traitLeaning,
  traitScores,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/mc-quiz.ts";
import {
  PLAYER_AGE_MAX,
  PLAYER_AVATAR_MAX_BYTES,
  PLAYER_BIBLE_LINE_MAX,
  PLAYER_BIBLE_TEXT_MAX,
  playerBibleProblem,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/player-bible.ts";
import type { ImageClient } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import { claimPaint } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import type {
  OtomeReply,
  RouteDeps,
  RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  playerId,
  runDocTarget,
  runIdOf,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { playerBibleMessages } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { registerPlayerRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/player.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import {
  PlayerBibleSchema,
  normalizePlayer,
  toPlayerView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  forgeSettled,
  withEngineSteps,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/forge.ts";
import { checkPlayerBible } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/player-bible.ts";
import { fakePlayerBible } from "./fixtures/otome-forge-fakes.ts";
import { HE, SHE, at, json, storyWorld } from "./fixtures/otome-forge-story.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const text = (messages: CapabilityLanguageModelMessage[]) => messages.map((message) => message.content).join("\n");
const nsfw = (): ContentSettings => ({ ...defaultContent(), heat: "fade" });
const INTIMACY = { preferences: ["PREF-MARK: being praised", "  "], attractions: ["ATTR-MARK: steady hands"] };
const PERSONA = {
  id: "persona-ines",
  name: "Ines",
  description: "PERSONA-DESCRIPTION: she charts the harbour by night.",
  personality: "PERSONA-PERSONALITY: loyal, slow to forgive.",
  backstory: "PERSONA-BACKSTORY: her family kept the northern lighthouse.",
  appearance: "PERSONA-APPEARANCE: silver hair, a weathered blue coat.",
};
const QUIZ = {
  picks: { hurt: "quiet", gives: "acts" },
  statements: { social1: 5, social2: 1, social3: 1, social4: 5, trust1: 4 },
};
const SHEET = { backstory: "SHEET-BACKSTORY: grew up at sea.", speech: "SHEET-SPEECH: short and dry." };

/** The first bytes of each picture type, padded, as a data URL under `label`. */
function dataUrl(kind: "png" | "jpeg" | "webp" | "gif" | "text", label = `image/${kind}`, size = 64): string {
  const head = {
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    jpeg: [0xff, 0xd8, 0xff, 0xe0],
    webp: [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")],
    gif: [...Buffer.from("GIF89a")],
    text: [...Buffer.from("not a picture at all")],
  }[kind];
  const bytes = Buffer.alloc(Math.max(size, head.length));
  Buffer.from(head).copy(bytes);
  return `data:${label};base64,${bytes.toString("base64")}`;
}

/** A gallery that keeps what is uploaded and counts what is painted and deleted. */
function fakeGallery() {
  const uploaded: Array<{ mime: string; ext: string; provider?: string }> = [];
  const deleted: string[] = [];
  const paid: string[] = [];
  const images = {
    uploadToGallery: async ({ image, provider }: Parameters<ImageClient["uploadToGallery"]>[0]) => {
      uploaded.push({ mime: image.mime, ext: image.ext, provider });
      return { id: `up${uploaded.length}`, url: `/api/global-gallery/file/up${uploaded.length}${image.ext}` };
    },
    deleteGalleryImage: async (id: string) => (deleted.push(id), true),
    generatePortrait: async ({ name }: { name: string }) => {
      paid.push(name);
      return { id: `paint${paid.length}`, url: `/api/global-gallery/file/paint${paid.length}.png` };
    },
    styleProfile: async () => ({ styleText: "", positiveTags: "", negativeTags: "" }),
    characterCard: async () => null,
    personaAvatar: async () => "",
    cardAvatarImage: async () => null,
  } as unknown as ImageClient;
  return { images, uploaded, deleted, paid };
}

/** A forged story (a persona protagonist, no bible) with the run and player routes on a fake router. */
async function world(runKey: string, options: Partial<Parameters<typeof storyWorld>[0]> = {}) {
  const t = await storyWorld({ runKey, personas: [{ id: PERSONA.id, data: PERSONA }], ...options });
  const gallery = fakeGallery();
  const deps: RouteDeps = { ...t.deps, images: gallery.images };
  const routes = new Map<string, RouteHandler>();
  const router = {
    get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
  };
  registerRunRoutes(router, deps);
  registerPlayerRoutes(router, deps);
  const call = async (method: "GET" | "POST", path: string, body: object = {}, run: string | null = runKey) => {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path} is registered`);
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(code) {
        status = code;
        return reply;
      },
      send(value) {
        payload = value;
        return reply;
      },
    };
    const fields = { timeZone: "UTC", debugMode: true };
    const result = await handler(
      {
        method,
        url: path,
        body: method === "POST" ? { ...fields, ...body } : undefined,
        params: run ? { run } : {},
        query: method === "GET" ? { ...fields, ...body } : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
  const player = async () => (await t.store.readDoc(playerId(t.runId), normalizePlayer))!;
  const setPlayer = (change: (current: ReturnType<typeof normalizePlayer>) => ReturnType<typeof normalizePlayer>) =>
    t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, change);
  const setWorld = (change: (current: ReturnType<typeof normalizeWorld>) => ReturnType<typeof normalizeWorld>) =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, change);
  return { ...t, ...gallery, call, player, setPlayer, setWorld };
}

test("the quiz asks 12 pick-one questions and 24 statements in a mixed order, and the catalog shows the same words", () => {
  assert.deepEqual(
    MC_PICKS.map((pick) => pick.id),
    ["hurt", "gives", "wants", "drawn", "fight", "fear", "trust", "crisis", "first", "bond", "jealous", "comfort"],
  );
  for (const pick of MC_PICKS) assert.ok(pick.options.length === 4 || pick.options.length === 5, pick.id);
  assert.equal(MC_STATEMENTS.length, 24);
  for (const trait of MC_TRAITS) {
    const own = MC_STATEMENTS.filter((statement) => statement.trait === trait);
    assert.equal(own.length, 4, trait);
    assert.equal(own.filter((statement) => statement.toward === "second").length, 2, `${trait} leans both ways`);
  }
  MC_STATEMENTS.forEach((statement, index) => {
    assert.notEqual(statement.trait, MC_STATEMENTS[index + 1]?.trait, "never two of one trait in a row");
  });
  assert.equal(new Set(MC_STATEMENTS.map((statement) => statement.id)).size, 24);
  assert.equal(MC_TRAIT_POLES.social.first, "introverted");
  assert.equal(MC_TRAIT_POLES.social.second, "extraverted");

  // What the client shows is what the model is told: each catalog entry is its English text (typographic apostrophes
  // aside), so the two can never drift apart.
  const en = JSON.parse(
    readFileSync(
      join(root, "packages/otome-forge/src/engine/packages/client/src/features/otome-forge/locales/en.json"),
      "utf8",
    ),
  ) as Record<string, string>;
  const shown = (key: string) => en[key]?.replaceAll("’", "'");
  const keys: string[] = [];
  for (const pick of MC_PICKS) {
    assert.equal(shown(pick.key), pick.prompt, pick.key);
    keys.push(pick.key);
    for (const option of pick.options) {
      assert.equal(shown(option.key), option.text, option.key);
      keys.push(option.key);
    }
  }
  for (const statement of MC_STATEMENTS) {
    assert.equal(shown(statement.key), statement.text, statement.key);
    keys.push(statement.key);
  }
  for (const trait of MC_TRAITS) {
    const poles = MC_TRAIT_POLES[trait];
    assert.equal(shown(poles.firstKey)?.toLowerCase(), poles.first, poles.firstKey);
    assert.equal(shown(poles.secondKey)?.toLowerCase(), poles.second, poles.secondKey);
    keys.push(poles.firstKey, poles.secondKey);
  }
  assert.equal(new Set(keys).size, keys.length, "every key is its own");
  for (const key of keys) assert.match(key, /^ui\.otomeForge\.mcQuiz\.[A-Za-z0-9]+$/u);
});

test("traits are scored in code: the mean toward the second pole, null with nothing answered, and five leanings", () => {
  assert.deepEqual(traitScores({}), {
    social: null,
    trust: null,
    order: null,
    judgement: null,
    nerve: null,
    temper: null,
  });
  // Agreeing with a statement that leans to the first pole counts as 6 minus the answer.
  const scores = traitScores({ social1: 5, social2: 1, social3: 1, social4: 5, trust1: 5, trust2: 1, order1: 3 });
  assert.equal(scores.social, 1, "wholly introverted");
  assert.equal(scores.trust, 5, "wholly open");
  assert.equal(scores.order, 3);
  assert.equal(scores.nerve, null, "an unanswered trait has no score");
  assert.equal(traitScores({ nerve1: 4, nerve2: 3 }).nerve, 3.5, "the mean over the answered statements only");
  assert.equal(traitScores({ social1: 9 as never }).social, null, "an answer off the scale is no answer");
  assert.deepEqual([1, 2.2, 2.21, 2.8, 2.81, 3, 3.19, 3.2, 3.79, 3.8, 5].map(traitLeaning), [
    "strong-first",
    "strong-first",
    "first",
    "first",
    "balanced",
    "balanced",
    "balanced",
    "second",
    "second",
    "strong-second",
    "strong-second",
  ]);
  // An answer that names no question, or no answer of its question, is dropped; a sheet keeps only what was typed.
  assert.deepEqual(
    normalizeMcQuiz({
      picks: { hurt: "quiet", fear: "spiders", nope: "say" },
      statements: { social1: 2, social2: 0, made1: 3, trust1: 2.5 },
    }),
    { picks: { hurt: "quiet" }, statements: { social1: 2 } },
  );
  assert.deepEqual(normalizeMcQuiz("damaged"), { picks: {}, statements: {} });
  assert.deepEqual(normalizeMcSheet({ backstory: "  At sea. ", likes: "   ", unknown: "x", fears: 3 }), {
    backstory: "At sea.",
  });
});

test("the protagonist's bible keeps its rules: an adult, each list within its size, each text within its cap", () => {
  assert.equal(playerBibleProblem(fakePlayerBible()), null);
  assert.equal(playerBibleProblem(fakePlayerBible({ age: 17 })), "age");
  assert.equal(playerBibleProblem(fakePlayerBible({ age: 18 })), null);
  assert.equal(playerBibleProblem(fakePlayerBible({ age: 18.5 })), "age");
  assert.equal(playerBibleProblem(fakePlayerBible({ age: PLAYER_AGE_MAX })), null);
  assert.equal(playerBibleProblem(fakePlayerBible({ age: PLAYER_AGE_MAX + 1 })), "age");
  const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`);
  for (const [changes, problem] of [
    [{ temperament: lines(2) }, "temperament"],
    [{ temperament: [...lines(2), "  "] }, "temperament"],
    [{ temperament: lines(7) }, "temperament"],
    [{ traumas: lines(6) }, "traumas"],
    [{ fears: lines(6) }, "fears"],
    [{ strengths: [] }, "strengths"],
    [{ flaws: [] }, "flaws"],
    [{ likes: lines(9) }, "likes"],
    [{ dislikes: lines(9) }, "dislikes"],
    [{ voice: { register: "plain", tics: lines(6) } }, "tics"],
    [{ description: "x".repeat(PLAYER_BIBLE_TEXT_MAX + 1) }, "tooLong"],
    [{ goal: "x".repeat(PLAYER_BIBLE_LINE_MAX + 1) }, "tooLong"],
    [{ likes: ["x".repeat(PLAYER_BIBLE_LINE_MAX + 1)] }, "tooLong"],
  ] as const) {
    assert.equal(playerBibleProblem(fakePlayerBible(changes as Partial<PlayerBible>)), problem, problem);
  }
  assert.equal(playerBibleProblem(fakePlayerBible({ traumas: [], fears: [], likes: [], dislikes: [] })), null);
  // A sheet field kept whole in the player's own words fits the line it feeds: "How you talk" as the register, "Old
  // wounds" as one trauma. Neither the schema nor the rules refuse it, so the bible call never fails on it.
  const typed = "x".repeat(MC_SHEET_MAX);
  const whole = fakePlayerBible({ traumas: [typed], voice: { register: typed, tics: [] } });
  assert.equal(playerBibleProblem(whole), null);
  assert.equal(PlayerBibleSchema.safeParse(whole).success, true);
  assert.ok(typeof checkPlayerBible(whole, { reply: true }) !== "string");
  // Only the age is the adult rule: a backstory may tell of their school years.
  assert.equal(
    playerBibleProblem(fakePlayerBible({ backstory: "As a girl she was a student at the tide school." })),
    null,
  );

  // The server's checks: the schema refuses a minor outright, and checkPlayerBible names the broken rule.
  assert.equal(PlayerBibleSchema.safeParse(fakePlayerBible({ age: 17 })).success, false);
  assert.equal(PlayerBibleSchema.safeParse(fakePlayerBible()).success, true);
  assert.match(String(checkPlayerBible(fakePlayerBible({ age: 17 }))), /18 or older; the protagonist is an adult/);
  assert.match(String(checkPlayerBible(fakePlayerBible({ flaws: [" "] }))), /^flaws must hold 1 to 5 non-blank lines$/);
  assert.match(
    String(checkPlayerBible(fakePlayerBible({ voice: { register: "", tics: lines(6) } }))),
    /^voice\.tics must hold 0 to 5/,
  );
  // An edit with too many lines is refused; a model's reply that overshoots is cut to the most the list holds.
  assert.match(String(checkPlayerBible(fakePlayerBible({ likes: lines(9) }))), /^likes must hold 0 to 8/);
  const cut = checkPlayerBible(fakePlayerBible({ likes: lines(9), temperament: lines(8) }), { reply: true });
  assert.ok(typeof cut !== "string");
  assert.deepEqual([cut.likes.length, cut.temperament.length], [8, 6]);
  // The age the player set is the bible's, whatever the reply says.
  const aged = checkPlayerBible(fakePlayerBible({ age: 45 }), { age: 31 });
  assert.ok(typeof aged !== "string" && aged.age === 31);
  // Saved trimmed, blank lines dropped; the intimacy block only where the story may have it.
  const saved = checkPlayerBible(
    fakePlayerBible({ description: "  A cartographer.  ", fears: [" being left ", ""], intimacy: INTIMACY }),
    { intimacy: true },
  );
  assert.ok(typeof saved !== "string");
  assert.equal(saved.description, "A cartographer.");
  assert.deepEqual(saved.fears, ["being left"]);
  assert.deepEqual(saved.intimacy, {
    preferences: ["PREF-MARK: being praised"],
    attractions: [INTIMACY.attractions[0]],
  });
  const sfw = checkPlayerBible(fakePlayerBible({ intimacy: INTIMACY }), { intimacy: false });
  assert.ok(typeof sfw !== "string" && !("intimacy" in sfw), "an SFW story keeps no intimacy block");
});

test("a stored protagonist reads the new fields leniently: a damaged or under-age bible reads as none", () => {
  const stored = { personaId: "", name: "Ines", pronouns: SHE, traits: [], goal: "" };
  const plain = normalizePlayer(stored);
  for (const key of ["bible", "bibleEdited", "origin", "creation"]) {
    assert.ok(!(key in plain), `a story from before the bible gains no ${key}`);
  }
  const whole = normalizePlayer({ ...stored, bible: fakePlayerBible(), bibleEdited: true, origin: "quiz" });
  assert.deepEqual(whole.bible, fakePlayerBible());
  assert.deepEqual([whole.bibleEdited, whole.origin], [true, "quiz"]);
  const { voice: _voice, ...noVoice } = fakePlayerBible();
  for (const damaged of [
    fakePlayerBible({ age: 17 }),
    fakePlayerBible({ strengths: [] }),
    noVoice,
    "a bible",
    { age: 30 },
    null,
  ]) {
    const read = normalizePlayer({ ...stored, about: "PERSONA-TEXT", bible: damaged });
    assert.ok(!("bible" in read), "a bible that breaks a rule reads as none");
    assert.equal(read.about, "PERSONA-TEXT", "and everything else is kept");
  }
  // What the player typed for the bible call is kept part by part, and an under-age age is no age.
  assert.deepEqual(
    normalizePlayer({
      ...stored,
      creation: { age: 17, quiz: { picks: { hurt: "quiet", x: "y" }, statements: {} }, sheet: SHEET, kinks: " K " },
    }).creation,
    { quiz: { picks: { hurt: "quiet" }, statements: {} }, sheet: SHEET, kinks: "K" },
  );
  assert.ok(!("creation" in normalizePlayer({ ...stored, creation: { age: 12 } })));

  // The client never sees what was typed, and sees the intimacy block only while Heat is NSFW.
  const full = normalizePlayer({
    ...stored,
    bible: fakePlayerBible({ intimacy: { preferences: ["PREF"], attractions: [] } }),
    creation: { kinks: "KINKS-TEXT" },
  });
  const open = toPlayerView(full, nsfw());
  assert.ok(!("creation" in open));
  assert.deepEqual(open.bible?.intimacy, { preferences: ["PREF"], attractions: [] });
  const closed = toPlayerView(full, defaultContent());
  assert.ok(closed.bible && !("intimacy" in closed.bible) && !("creation" in closed));
  assert.doesNotMatch(JSON.stringify(closed), /KINKS-TEXT|PREF/u);
  assert.equal(toPlayerView(plain, defaultContent()).name, "Ines");
});

test("the bible call is written from the persona or the player's answers; kinks and intimacy only under NSFW Heat", async () => {
  const t = await world("r-mcprompt-aaaaaa");
  const story = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  const player = { name: "Ines", pronouns: SHE, traits: ["stubborn"], goal: "Find out why." };
  const ask = (input: Partial<Parameters<typeof playerBibleMessages>[0]>) =>
    playerBibleMessages({ world: story, player, source: "persona", ...input });

  const persona = ask({ persona: "PERSONA-TEXT" });
  assert.match(persona[0].content, /^You write the character bible of the protagonist of an otome game/u);
  assert.match(persona[0].content, /- Derive everything from THEIR PERSONA and never contradict it\./u);
  assert.match(persona[0].content, /- age: a whole number, 18 or older\. They are an adult, always\./u);
  assert.match(
    persona[0].content,
    /- Their pronouns are exactly \{"subject":"she","object":"her","possessive":"her"\}: never assume a gender/u,
  );
  assert.match(persona[0].content, /WRITING RULES[\s\S]*CONTENT CONTRACT/u);
  assert.match(persona[1].content, /^WORLD\nA harbour city lit by lanterns/u, "a story already begun gives its world");
  assert.match(
    persona[1].content,
    /THE PROTAGONIST\nInes \(she\/her\/her\)\nTraits: stubborn\nTheir own goal: Find out why\./u,
  );
  assert.match(persona[1].content, /THEIR PERSONA\nPERSONA-TEXT\n\nWrite Ines's bible now\./u);
  assert.doesNotMatch(text(persona), /THE PLAYER'S ANSWERS|KINKS|intimacy/u, "an SFW story asks for no intimacy");
  // A new story has only its premise yet.
  assert.match(ask({ world: { ...story, setting: "" } })[1].content, /^PREMISE\nSomeone is putting out the harbour/u);

  const creation = { age: 31, quiz: normalizeMcQuiz(QUIZ), sheet: SHEET, kinks: "KINKS-TEXT" };
  const quiz = ask({ source: "quiz", creation });
  assert.match(quiz[0].content, /- THE PLAYER'S ANSWERS are canon: never contradict them/u);
  assert.match(quiz[0].content, /- age: exactly 31\./u);
  assert.doesNotMatch(quiz[0].content, /THEIR PERSONA/u);
  for (const line of [
    "THE PLAYER'S ANSWERS",
    "introverted or extraverted: strongly introverted",
    "guarded or open: strongly open",
    '- "A night in with one person beats a party.": strongly agree',
    '- "I get restless when I have been alone too long.": strongly disagree',
    "- When someone hurts you, you… go quiet and pull back",
    "- You show love mostly through… doing things for them",
    "Age: 31",
    "Backstory: SHEET-BACKSTORY: grew up at sea.",
    "How they talk: SHEET-SPEECH: short and dry.",
  ]) {
    assert.ok(quiz[1].content.includes(`\n${line}\n`), line);
  }
  assert.doesNotMatch(quiz[1].content, /planned or spontaneous|Fears:/u, "what was left open is not sent");
  assert.doesNotMatch(text(quiz), /KINKS|intimacy/u, "under SFW Heat the kinks typed are never sent");
  assert.match(
    ask({ source: "quiz", creation: {} })[1].content,
    /THE PLAYER'S ANSWERS\n\(nothing: the player left every question open\)/u,
  );

  // NSFW Heat: the shape gains the intimacy block, and what the player typed leads it, in their own terms.
  const adult = { ...story, content: nsfw() };
  const hot = ask({ world: adult, source: "quiz", creation });
  assert.match(hot[0].content, /"intimacy": \{"preferences": \[""\], "attractions": \[""\], "whenIntimate": ""\}\n\}/u);
  assert.match(hot[0].content, /- intimacy: their own tastes in sex and intimacy\. preferences: 2 to 5 short labels/u);
  assert.match(hot[0].content, /- intimacy comes from KINKS AND TURN-ONS, in the player's own terms\./u);
  assert.match(hot[1].content, /\n\nKINKS AND TURN-ONS\nKINKS-TEXT\n\nWrite Ines's bible now\./u);
  const untold = ask({ world: adult, persona: "PERSONA-TEXT" });
  assert.match(untold[0].content, /- intimacy: their own tastes/u, "a persona's bible gets the block too");
  assert.doesNotMatch(text(untold), /KINKS AND TURN-ONS/u, "with nothing typed, no kinks rule and no block of them");
  for (const prompt of [persona, quiz, hot, untold]) {
    assert.doesNotMatch(text(prompt), /non-graphic|with consent|for example|e\.g\./iu, "no limits and no examples");
  }
});

test("a story with no bible writes one on request from the persona, with its world, and only once", async () => {
  const t = await world("r-mcbible-bbbbbb", {
    replies: [json(fakePlayerBible({ intimacy: INTIMACY, likes: Array.from({ length: 11 }, (_, i) => `like ${i}`) }))],
  });
  assert.deepEqual([(await t.call("GET", "/runs/:run/player/bible")).status], [404]);
  assert.equal((await t.call("POST", "/runs/:run/player/bible", { source: "elsewhere" })).status, 400);
  assert.equal(t.calls.length, 0);

  const written = await t.call("POST", "/runs/:run/player/bible", { source: "persona" });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(written.body.bible.goal, "MC-GOAL: learn who puts the lanterns out.");
  assert.equal(written.body.bible.likes.length, 8, "a reply's list that overshoots is cut, not refused");
  assert.ok(!("intimacy" in written.body.bible), "an SFW story keeps no intimacy block the model wrote anyway");
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].connectionId, "conn-text");
  const prompt = text(t.calls[0].messages);
  assert.match(prompt, /\nWORLD\nA harbour city lit by lanterns/u);
  for (const field of ["DESCRIPTION", "PERSONALITY", "BACKSTORY", "APPEARANCE"]) {
    assert.match(prompt, new RegExp(`THEIR PERSONA\\n[\\s\\S]*PERSONA-${field}`, "u"));
  }
  assert.deepEqual(
    t.logs.filter((entry) => entry.level === "debugOverride").map((entry) => entry.args[0]),
    ["player-bible"],
    "the prompt is logged in debug mode",
  );
  const player = await t.player();
  assert.equal(player.bibleEdited, false);
  assert.ok(!("intimacy" in player.bible!) && !("creation" in player) && !("origin" in player));
  assert.deepEqual(player.look, fakePlayerBible().look, "their look is the bible's from here on");

  // Once, and never over an existing bible.
  const again = await t.call("POST", "/runs/:run/player/bible", { source: "persona" });
  assert.deepEqual([again.status, again.body.code], [409, "conflict"]);
  assert.equal(t.calls.length, 1);
  const read = await t.call("GET", "/runs/:run/player/bible");
  assert.deepEqual(read.body.bible, player.bible, "no spoiler gate: it is the player's own character");
  const view = (await t.call("GET", "/runs/:run")).body.view;
  assert.deepEqual(view.player.bible, player.bible);

  // A story whose forge still has the bible to write is told to retry that step, and nothing is called.
  const forging = await world("r-mcforging-cccccc", { replies: [json(fakePlayerBible())] });
  await forging.setWorld((current) => ({
    ...current,
    forge: { phase: "forging", steps: [{ id: "player-bible", state: "failed", error: "bad-format" }] },
  }));
  const held = await forging.call("POST", "/runs/:run/player/bible", { source: "persona" });
  assert.deepEqual([held.status, held.body.code, forging.calls.length], [409, "conflict", 0]);
  // A protagonist with no persona and no saved persona text has nothing to write a persona bible from.
  const nobody = await world("r-mcnobody-dddddd", { replies: [json(fakePlayerBible())], personas: [] });
  await nobody.setPlayer((current) => ({ ...current, personaId: "" }));
  const refused = await nobody.call("POST", "/runs/:run/player/bible", { source: "persona" });
  assert.deepEqual([refused.status, refused.body.code, nobody.calls.length], [400, "bad-request", 0]);
});

test("the quiz writes an existing story's bible too: the player's age and name hold, and kinks reach only an NSFW story", async () => {
  const body = { source: "quiz", age: 31, quiz: QUIZ, sheet: SHEET, kinks: " KINKS-TEXT " };
  const sfw = await world("r-mcquizsfw-eeeeee", { replies: [json(fakePlayerBible({ age: 45, intimacy: INTIMACY }))] });
  assert.equal(
    (await sfw.call("POST", "/runs/:run/player/bible", { ...body, age: 17 })).status,
    400,
    "an adult, always",
  );
  assert.equal(
    (await sfw.call("POST", "/runs/:run/player/bible", { ...body, sheet: { backstory: "x".repeat(3001) } })).status,
    400,
  );
  assert.equal((await sfw.call("POST", "/runs/:run/player/bible", { ...body, name: "x".repeat(61) })).status, 400);
  assert.equal(sfw.calls.length, 0);
  // A name left blank keeps the one the story has.
  const plain = await sfw.call("POST", "/runs/:run/player/bible", { ...body, name: "   " });
  assert.equal(plain.status, 200, JSON.stringify(plain.body));
  assert.equal(plain.body.bible.age, 31, "the age the player set, whatever the reply says");
  const sfwPrompt = text(sfw.calls[0].messages);
  assert.match(sfwPrompt, /THE PLAYER'S ANSWERS\n[\s\S]*Backstory: SHEET-BACKSTORY/u);
  assert.doesNotMatch(sfwPrompt, /KINKS|PERSONA-DESCRIPTION|intimacy/u, "SFW Heat: no kinks, and no persona either");
  const kept = await sfw.player();
  assert.equal(kept.origin, "quiz");
  assert.equal(kept.name, "Ines", "the story keeps its protagonist's name");
  assert.ok(!("creation" in kept) && !("intimacy" in kept.bible!));
  assert.doesNotMatch(JSON.stringify(kept), /KINKS-TEXT/u, "under SFW Heat the kinks are never stored");

  const hot = await world("r-mcquizhot-ffffff", {
    content: nsfw(),
    replies: [json(fakePlayerBible({ intimacy: INTIMACY }))],
  });
  const adult = await hot.call("POST", "/runs/:run/player/bible", { ...body, name: "  Mara Quill  " });
  assert.equal(adult.status, 200, JSON.stringify(adult.body));
  assert.match(text(hot.calls[0].messages), /\nKINKS AND TURN-ONS\nKINKS-TEXT\n/u);
  // A new name the quiz gives is the one the bible is written for, and is saved with it.
  assert.match(text(hot.calls[0].messages), /\nTHE PROTAGONIST\nMara Quill \(/u);
  assert.doesNotMatch(text(hot.calls[0].messages), /Ines/u);
  assert.equal((await hot.player()).name, "Mara Quill");
  assert.deepEqual(adult.body.bible.intimacy, {
    preferences: ["PREF-MARK: being praised"],
    attractions: ["ATTR-MARK: steady hands"],
  });
  assert.ok(!("creation" in (await hot.player())), "what was typed is let go once the bible is saved");
  assert.match(JSON.stringify((await hot.call("GET", "/runs/:run")).body.view.player), /PREF-MARK/u);
  // Heat lowered: the block stays stored, as a love interest's does, and is shown nowhere.
  await hot.setWorld((current) => ({ ...current, content: defaultContent() }));
  assert.doesNotMatch(JSON.stringify((await hot.call("GET", "/runs/:run/player/bible")).body), /PREF-MARK/u);
  assert.doesNotMatch(JSON.stringify((await hot.call("GET", "/runs/:run")).body.view.player), /PREF-MARK/u);
  assert.match(JSON.stringify(await hot.player()), /PREF-MARK/u);
});

test("#3137: the voice picked for the protagonist is saved with them, checked, and kept by an edit of the bible", async () => {
  const t = await world("r-mcvoice-hhhhhh");
  await t.setPlayer((current) => ({ ...current, bible: fakePlayerBible() }));
  const save = (voice: unknown) => t.call("POST", "/runs/:run/player/voice", { voice });
  const shown = async () => (await t.call("GET", "/runs/:run")).body.view.player.ttsVoice;
  assert.equal(await shown(), undefined, "Automatic until the player picks one");
  const before = await t.player();

  const picked = { id: "voice-7", source: "tts-1" };
  const saved = await save({ id: " voice-7 ", source: "tts-1" });
  assert.deepEqual([saved.status, saved.body], [200, { voice: picked }]);
  assert.deepEqual(await shown(), picked);
  for (const bad of [
    { id: "", source: "tts-1" },
    { id: "voice-7" },
    { silent: false },
    { ...picked, silent: true },
    "x",
  ])
    assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await t.call("POST", "/runs/:run/player/voice", {})).status, 400, "a missing choice clears nothing");
  assert.deepEqual(await shown(), picked, "a refused choice changes nothing");

  assert.equal(
    (await t.call("POST", "/runs/:run/player/bible/edit", { bible: fakePlayerBible({ age: 34 }) })).status,
    200,
  );
  assert.deepEqual(await shown(), picked, "an edit of the bible keeps it");
  assert.deepEqual((await save({ silent: true })).body, { voice: { silent: true } });
  assert.deepEqual(await shown(), { silent: true });
  assert.deepEqual((await save(null)).body, { voice: null }, "back to Automatic");
  const after = await t.player();
  assert.ok(!("ttsVoice" in after), "and nothing of it stays");
  assert.deepEqual([after.name, after.personaId, after.outfits], [before.name, before.personaId, before.outfits]);
  assert.ok(!("ttsVoice" in normalizePlayer({ ...before, ttsVoice: { id: 7 } })), "a damaged one reads as Automatic");
});

test("an edit of the bible is checked again: an adult, the lists' sizes; it steers their look and keeps its intimacy", async () => {
  const t = await world("r-mcedit-gggggg", { content: nsfw() });
  const edit = (bible: unknown) => t.call("POST", "/runs/:run/player/bible/edit", { bible });
  const none = await edit(fakePlayerBible());
  assert.deepEqual([none.status, none.body.code], [404, "not-found"]);
  await t.setPlayer((current) => ({
    ...current,
    bible: fakePlayerBible({ intimacy: { preferences: ["PREF-MARK"], attractions: [] } }),
    bibleEdited: false,
  }));
  for (const [why, bible] of [
    ["a minor", fakePlayerBible({ age: 17 })],
    ["no flaw", fakePlayerBible({ flaws: ["  "] })],
    ["too many likes", fakePlayerBible({ likes: Array.from({ length: 9 }, (_, index) => `like ${index}`) })],
    ["no age", { ...fakePlayerBible(), age: undefined }],
  ] as const) {
    const refused = await edit(bible);
    assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"], why);
  }
  assert.equal((await t.player()).bibleEdited, false, "a refused edit saves nothing");

  const look = { identityLine: "long red hair", outfitLine: "a green cloak", presentation: "woman" as const };
  const saved = await edit(fakePlayerBible({ age: 34, fears: [" the dark ", ""], look }));
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual([saved.body.bible.age, saved.body.bible.fears], [34, ["the dark"]]);
  assert.deepEqual(saved.body.bible.intimacy, { preferences: ["PREF-MARK"], attractions: [] }, "kept: not in the edit");
  const player = await t.player();
  assert.equal(player.bibleEdited, true);
  assert.deepEqual(player.look, look, "the next paint and every image prompt read the edited look");
  // An edit that sends the block with nothing left in it clears it.
  const cleared = await edit(fakePlayerBible({ intimacy: { preferences: [" "], attractions: [] } }));
  assert.ok(!("intimacy" in cleared.body.bible) && !("intimacy" in (await t.player()).bible!));

  // Heat lowered to SFW while the edit is written (a Settings save in between): the answer reads Heat after the write,
  // as the create's does, so it carries no block.
  const updateDoc = t.store.updateDoc;
  t.store.updateDoc = (async (...args: Parameters<typeof updateDoc>) => {
    t.store.updateDoc = updateDoc;
    await t.setWorld((current) => ({ ...current, content: defaultContent() }));
    return updateDoc.apply(t.store, args);
  }) as typeof updateDoc;
  const late = await edit(fakePlayerBible({ intimacy: { preferences: ["LATE-MARK"], attractions: [] } }));
  assert.equal(late.status, 200, JSON.stringify(late.body));
  assert.doesNotMatch(JSON.stringify(late.body), /LATE-MARK/u);

  // An SFW story takes no intimacy block from an edit.
  await t.setWorld((current) => ({ ...current, content: defaultContent() }));
  const sfw = await edit(fakePlayerBible({ intimacy: { preferences: ["NEW-MARK"], attractions: [] } }));
  assert.equal(sfw.status, 200);
  assert.doesNotMatch(JSON.stringify([sfw.body, await t.player()]), /NEW-MARK/u);
});

test("an uploaded picture becomes the protagonist's look; anything but a PNG, JPEG or WebP is refused", async () => {
  const t = await world("r-mcavatar-hhhhhh");
  const upload = (image: unknown, run: string | null = "r-mcavatar-hhhhhh") =>
    t.call("POST", "/runs/:run/player/avatar", { image }, run);
  await t.setPlayer((current) => ({
    ...current,
    portrait: "/api/global-gallery/file/old.png",
    portraitRef: "global-gallery:old1",
    art: { state: "ready", at, url: "/api/global-gallery/file/old.png", ref: "global-gallery:old1" },
  }));
  const steps: ForgeStatus["steps"] = [
    { id: "world-plan", state: "done" },
    { id: "paint:player", state: "waiting-consent", paid: true },
  ];
  await t.setWorld((current) => ({
    ...current,
    images: { ...current.images, connectionId: "conn-image" },
    forge: { phase: "ready", steps },
  }));

  for (const [why, image] of [
    ["text labelled as a PNG", dataUrl("text", "image/png")],
    ["a GIF", dataUrl("gif")],
    ["no data URL", "https://example.test/picture.png"],
    ["nothing", ""],
    ["a picture too large", dataUrl("png", "image/png", PLAYER_AVATAR_MAX_BYTES + 1)],
    ["not a string", 7],
  ] as const) {
    const refused = await upload(image);
    assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"], why);
  }
  assert.deepEqual([t.uploaded.length, t.deleted.length], [0, 0], "a refused picture is never kept");
  assert.equal((await upload(dataUrl("png"), "r-nowhere-zzzzzz")).status, 404);
  // While their look is being painted, the paint keeps it.
  const release = claimPaint(t.runId, "player");
  const busy = await upload(dataUrl("png"));
  release();
  assert.deepEqual([busy.status, busy.body.code, t.uploaded.length], [409, "busy", 0]);

  // The bytes say what it is, whatever the label says.
  const kept = await upload(dataUrl("jpeg", "image/png"));
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.deepEqual(t.uploaded, [{ mime: "image/jpeg", ext: ".jpg", provider: "upload" }]);
  const url = "/api/global-gallery/file/up1.jpg";
  assert.equal(kept.body.player.portrait, url);
  assert.equal(kept.body.player.portraitRef, "global-gallery:up1");
  assert.deepEqual(kept.body.player.art, {
    state: "ready",
    at: kept.body.player.art.at,
    url,
    ref: "global-gallery:up1",
  });
  assert.deepEqual(t.deleted, ["old1"], "the gallery picture it replaced is deleted once the new one is saved");
  assert.deepEqual(
    kept.body.forge.steps.find((step: { id: string }) => step.id === "paint:player"),
    { id: "paint:player", state: "done", paid: true },
    "nothing offers to pay to paint over it",
  );
  assert.equal(t.paid.length, 0);
  for (const kind of ["png", "webp"] as const) assert.equal((await upload(dataUrl(kind))).status, 200, kind);
  assert.deepEqual(t.deleted, ["old1", "up1", "up2"]);

  // A world that gains its image connection after the upload: the step it adds for them is settled, never a failed one.
  const pictured = { player: { art: { state: "ready" as const, at, url } }, units: [] };
  const waiting: ForgeStatus = {
    phase: "ready",
    steps: [{ id: "paint:player", state: "waiting-consent", paid: true }],
  };
  assert.equal(withEngineSteps(waiting, pictured).steps[0].state, "done");
  const failed: ForgeStatus = { phase: "ready", steps: [{ id: "paint:player", state: "failed", error: "failed" }] };
  assert.equal(withEngineSteps(failed, pictured), failed, "a failed Repaint keeps its Retry");
  assert.equal(withEngineSteps(waiting, { player: {}, units: [] }), waiting, "no picture: it still waits for the tap");
});

test("POST /runs with a new protagonist's picture: it is their look from the start, and no paint is queued over it", async () => {
  const t = await world("r-mcnew-iiiiii");
  const setup = (protagonist: object) => ({
    setup: {
      premise: "A masked court where every vow binds.",
      language: "English",
      protagonist: {
        source: "quiz",
        name: "Wren",
        pronouns: SHE,
        traits: [],
        goal: "",
        quiz: QUIZ,
        sheet: SHEET,
        ...protagonist,
      },
      lis: ARCHETYPE_IDS.slice(0, 2).map((archetype, index) => ({
        source: "archetype",
        archetype,
        name: `Lord ${index + 1}`,
        pronouns: HE,
      })),
      content: defaultContent(),
      images: { connectionId: "conn-image", rating: "sfw", ask: false, expressions: true },
      connections: { narration: "conn-text" },
    },
  });
  const rows = () => [...t.fake.rows.keys()].sort();
  const before = rows();
  const refused = await t.call("POST", "/runs", setup({ avatar: dataUrl("gif") }), null);
  assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"]);
  assert.deepEqual(rows(), before, "a refused picture writes nothing");

  const created = await t.call("POST", "/runs", setup({ avatar: dataUrl("webp") }), null);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { view } = created.body;
  assert.equal(view.player.portrait, "/api/global-gallery/file/up1.webp");
  assert.equal(view.player.art.state, "ready");
  const states = Object.fromEntries(
    view.forge.steps.map((step: { id: string; state: string }) => [step.id.replace(/:li-.*/u, ""), step.state]),
  );
  assert.deepEqual(states, {
    "player-bible": "pending",
    "world-plan": "pending",
    bible: "pending",
    paint: "pending",
    "paint:player": "done",
  });
  await forgeSettled(runIdOf(created.body.run));
  assert.equal(t.paid.length, 0, "with no bible written, nothing was painted, and never the protagonist");
});
