// Otome Hearth: NSFW mode, its NSFW prompt written out within Otome's rules. NSFW Heat and Dark romance reach the
// story prompts only through the 18+ gate and the settings that ask for them; the player's Lines and Veils always
// appear, last, and win; non-consent stays a Line unless the player lifted it under Dark, NSFW Heat and the gate, and
// only then (or with dubious consent open) does the consent framing appear; summaries keep an adult story as it was
// written. Every image keeps the adult-only negatives at every rating and after any edit; looks, faces, outfits, the
// pair portrait and Memory art stay clothed portraits; places carry no person tags above SFW; and the explicit tags
// appear only on a story CG whose brief set `explicit` under Explicit Heat and the Explicit rating.
// #2728: sex scenes go to their own connection only while the switch is on, a connection is picked and Heat is NSFW:
// then the node planners ask for the sex mark in the approved words, the plans keep it, and a marked node (only) is
// written on that connection, which a provider failure names. Otherwise Story writes every scene. The client
// sees neither the routing mark nor the private cue that Explicit scenes get on Story.
import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import type {
  ChapterNode,
  Unit,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { BOND_RANKS } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bond.ts";
import {
  DARKNESSES,
  HEATS,
  IMAGE_RATINGS,
  LIMIT_DEFAULTS,
  defaultContent,
  consentAllowedIds,
  consentOpen,
  contentWithHeat,
  enforceContent,
  playerLimits,
  type ContentSettings,
  type Darkness,
  type Heat,
  type ImageRating,
  type LimitId,
  type LimitLevel,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import { cgPromptFor } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cg.ts";
import {
  ADULT_SENTENCE,
  CONTRACT_KINDS,
  type ContractKind,
  type ImagePrompt,
  bannerPlanMessages,
  beatMessages,
  bondPlanMessages,
  cgPrompt,
  chapterPlanMessages,
  chatMemoryMessages,
  closerMessages,
  confrontationMessages,
  datePlanMessages,
  expressionPrompt,
  keepsakePrompt,
  lookPrompt,
  nodeCgOpen,
  otomeContentContract,
  placePrompt,
  prestigePlanMessages,
  repairPlanMessages,
  routePlanMessages,
  sceneBoundaries,
  storyPlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  chapterId,
  runDocTarget,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { EASE_OFF_MARKER } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
import { planBoundaries } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/chapters.ts";
import {
  normalizeStoryPlan,
  sideStoryNodes,
  singleStoryChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/character-story.ts";
import { normalizeDatePlanReply } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/date-night.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { normalizeBeatReply } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/beats.ts";
import {
  imageConnectionFor,
  sceneKind,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import { KEY, artWorld, beat, readStoredBeat, routesOf, saveBeat, setImages } from "./fixtures/otome-forge-art.ts";
import {
  CAST,
  HE,
  KAI,
  MIR,
  SHE,
  beatReply,
  bible,
  json,
  planReply,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";
import { AGE_WORDS, cgWriterCalls, fakePlayerBible } from "./fixtures/otome-forge-fakes.ts";

const LIS = [{ name: "Kai" }, { name: "Mireille" }];
const TEXT_KINDS = ["planner", "scene", "chat"] as const;

/** What only NSFW mode writes into a planner, scene or chat contract. */
const NSFW_WORDING = {
  noMinors: /Nothing sexual or romantic ever involves anyone under 18/,
  romance: /a love interest may make the first move/,
  language: /Language is not sanitized/,
  fade: /cut at the threshold and pick up in the aftermath/,
  explicit: /explicit, anatomically grounded, emotionally reactive and detailed/,
  // The place and situation shape the sex, only under Explicit Heat.
  place:
    /Where it happens shapes how: the place, the time they have and the risk of being caught decide their positions, pace and how quiet they keep, and a hurried encounter is still written in full\./,
  dark: /Villains disregard boundaries and play dirty/,
  angst: /Villains play dirty and are a genuine threat to the world/,
  darkAddition: /options always include refusing/,
  consent: /The player agreed to this scenario outside the story/,
  allowed: /Allowed on the page \(the player opted in\)/,
  win: /The Lines and Veils win over everything above in this contract\./,
};

const worldOf = (content: ContentSettings, rating: ImageRating = "sfw") => ({
  content,
  images: { connectionId: null, rating, ask: false, expressions: true },
});
/** The content the server would store for a gated player who asked for this (enforceContent with the gate). */
const stored = (heat: Heat, darkness: Darkness, limits: Partial<Record<LimitId, LimitLevel>> = {}, gate = true) =>
  enforceContent({ heat, darkness, limits: { ...LIMIT_DEFAULTS[darkness], ...limits }, custom: [] }, gate);
const contract = (content: ContentSettings, kind: ContractKind = "scene", lis: ReadonlyArray<{ name: string }> = LIS) =>
  otomeContentContract({ world: worldOf(content), lis, kind });
const bulletIndex = (text: string, pattern: RegExp) => text.split("\n").findIndex((line) => pattern.test(line));
// #2066: a story prompt opens with the shared story context, then its own instructions: both are system messages.
const systemOf = (messages: Array<{ content: string }>) =>
  messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");

test("each Heat and Darkness adds only its own wording, and only in NSFW mode (NSFW Heat or Dark romance)", () => {
  for (const heat of HEATS) {
    for (const darkness of DARKNESSES) {
      const nsfw = heat !== "sfw" || darkness === "dark";
      for (const kind of TEXT_KINDS) {
        const text = contract(stored(heat, darkness), kind);
        const at = `${kind} ${heat} ${darkness}`;
        const has = (pattern: RegExp, expected: boolean) =>
          assert.equal(pattern.test(text), expected, `${at} ${pattern}`);
        has(NSFW_WORDING.noMinors, nsfw);
        has(NSFW_WORDING.romance, nsfw);
        has(NSFW_WORDING.language, nsfw);
        has(NSFW_WORDING.win, nsfw);
        has(NSFW_WORDING.fade, heat === "fade");
        has(NSFW_WORDING.explicit, heat === "explicit");
        has(NSFW_WORDING.place, heat === "explicit");
        // The whole-body sentences are gone from every Heat.
        has(/tactile degradation|surfaces and orifices|canvas for sensory overload/, false);
        has(NSFW_WORDING.dark, darkness === "dark");
        has(NSFW_WORDING.darkAddition, darkness === "dark");
        has(NSFW_WORDING.angst, darkness === "angst" && heat !== "sfw");
        has(/No menace on the page/, darkness === "gentle");
        has(/never threatens or harms the protagonist/, darkness === "angst");
        // Gentle allows nothing by default; NSFW mode says what the player let onto the page.
        has(NSFW_WORDING.allowed, nsfw && darkness !== "gentle");
        // The fixed rules stay on every contract.
        assert.match(text, /adult \(18 or older\)/, at);
        assert.match(text, /No real people\. Nothing is aimed at the real player/, at);
        assert.match(text, /If the story reaches for a Line, it turns away\./, at);
      }
    }
  }
  // The Dark romance text keeps the protagonist alive, and explicit Heat still means the characters are adults.
  assert.match(contract(stored("explicit", "dark")), /the story never ends the protagonist's life/);
  assert.match(contract(stored("explicit", "dark")), /sex between the adult characters involved/);
});

test("a Line or Veil the player set always appears, after everything NSFW mode adds, and wins", () => {
  const content: ContentSettings = {
    ...stored("explicit", "dark", { gore: "line", torture: "allow", "non-consent": "veil" }),
    custom: [
      { text: "spiders", level: "line" },
      { text: "drowning", level: "veil" },
    ],
  };
  for (const kind of TEXT_KINDS) {
    const text = contract(content, kind);
    const lines = bulletIndex(text, /^- Lines \(never written, not even implied\): /);
    const veils = bulletIndex(text, /^- Veils \(may happen only off the page/);
    assert.match(text.split("\n")[lines]!, /gore; [^\n]*pregnancy; spiders\.$/, kind);
    assert.match(text.split("\n")[veils]!, /non-consent; drowning\.$/, kind);
    assert.doesNotMatch(text.split("\n")[bulletIndex(text, NSFW_WORDING.allowed)]!, /gore|non-consent/, kind);
    assert.match(text.split("\n")[bulletIndex(text, NSFW_WORDING.allowed)]!, /torture/, kind);
    for (const pattern of Object.values(NSFW_WORDING).filter((pattern) => pattern !== NSFW_WORDING.win)) {
      const index = bulletIndex(text, pattern);
      if (index >= 0) assert.ok(index < lines && index < veils, `${kind}: ${pattern} comes before the Lines and Veils`);
    }
    assert.equal(bulletIndex(text, NSFW_WORDING.win), veils + 1, `${kind}: they win, right after them`);
  }
  // Home and care prompts keep every Line and Veil as "never write or mention", under any Heat.
  for (const kind of ["home", "care"] as const) {
    assert.match(contract(content, kind), /Never write or mention: [^\n]*gore[^\n]*spiders[^\n]*drowning/, kind);
  }
  // A summary never writes a Line, and records a Veil only as having happened off the page.
  const summary = contract(content, "summary");
  assert.match(summary, /Never write or mention: [^\n]*gore[^\n]*spiders\./);
  assert.match(summary, /Veils \(they happen only off the page\): record at most that one happened[^\n]*drowning\./);
});

test("non-consent stays a Line unless the player lifted it under Dark, NSFW Heat and the 18+ gate", () => {
  const nonConsentIn = (text: string, heading: RegExp) =>
    (text.split("\n")[bulletIndex(text, heading)] ?? "").includes("non-consent");
  for (const gate of [false, true]) {
    for (const heat of HEATS) {
      for (const darkness of DARKNESSES) {
        const lifted = gate && darkness === "dark" && heat !== "sfw";
        const content = stored(heat, darkness, { "non-consent": "allow" }, gate);
        const text = contract(content);
        const at = `${heat} ${darkness} gate=${gate}`;
        assert.equal(nonConsentIn(text, /^- Lines /), !lifted, at);
        assert.equal(nonConsentIn(text, NSFW_WORDING.allowed), lifted, at);
        // A document that holds it open past the rules (written by hand, or by an older build) is still a Line.
        const forced = contract({ ...content, limits: { ...content.limits, "non-consent": "allow" } });
        assert.equal(nonConsentIn(forced, /^- Lines /), !(darkness === "dark" && content.heat !== "sfw"), at);
      }
    }
  }
});

test("the consent framing appears only while dubious consent or non-consent is not a Line, and names Ease off", () => {
  const consent = (content: ContentSettings) => NSFW_WORDING.consent.test(contract(content));
  assert.equal(consent(defaultContent()), false);
  assert.equal(consent(stored("sfw", "dark")), false, "SFW Heat holds both at Line");
  assert.equal(consent(stored("explicit", "angst")), false, "outside Dark both are Lines");
  assert.equal(consent(stored("fade", "dark")), true, "Dark's default Veil on dubious consent opens it");
  assert.equal(consent(stored("fade", "dark", { "dubious-consent": "line" })), false, "both Lines: never");
  assert.equal(consent(stored("explicit", "dark", { "dubious-consent": "line", "non-consent": "allow" })), true);
  const text = contract(stored("explicit", "dark"));
  assert.match(text, /The only real stops are the player's own: Ease off, and their Lines\./);
  assert.match(text, /written as a refusal, never as secret wanting/);
  assert.match(text, /When a choice is about whether intimacy happens, one option lets the protagonist decline/);
});

test("#2279: the prompts' refusal and the Dark notice follow one rule; the Allow block names only what is allowed", () => {
  const honours = /the story honours/;
  // #2714: said once, by CONSENT, which is sent exactly while a consent limit is open.
  const openRefusal = /That refusal binds only the protagonist/;
  const allowBlock = "part of what this story may be about";
  const gendered = /\b(?:she|her|hers)\b/i;
  const cases = [
    // [content, consent open (notice and prompt), names in the Allow block]
    [stored("explicit", "dark", { "dubious-consent": "line", "non-consent": "line" }), false, []],
    [stored("sfw", "dark"), false, []],
    // Dark's default: dubious consent a Veil, non-consent a Line. Open, but nothing is Allow.
    [stored("explicit", "dark"), true, []],
    [stored("fade", "dark", { "dubious-consent": "allow", "non-consent": "line" }), true, ["dubious consent"]],
    [stored("explicit", "dark", { "dubious-consent": "line", "non-consent": "allow" }), true, ["non-consent"]],
    [
      stored("explicit", "dark", { "dubious-consent": "allow", "non-consent": "allow" }),
      true,
      ["dubious consent", "non-consent"],
    ],
  ] as const;
  for (const [content, open, named] of cases) {
    const at = `${content.heat} ${content.limits["dubious-consent"]}/${content.limits["non-consent"]}`;
    assert.equal(consentOpen(content), open, `${at}: the notice`);
    for (const kind of [...TEXT_KINDS, "chapter"] as const) {
      const text = kind === "chapter" ? beatPrompt(content, "sfw") : contract(content, kind);
      assert.equal(honours.test(text), !open, `${at} ${kind}: honours a refusal`);
      assert.equal(openRefusal.test(text), open, `${at} ${kind}: an open refusal`);
      const block = text.split("\n").find((line) => line.includes(allowBlock)) ?? "";
      assert.equal(!!block, named.length > 0, `${at} ${kind}: the Allow block`);
      assert.equal(
        /Dubious consent is /.test(block),
        named.includes("dubious consent"),
        `${at} ${kind}: dub-con defined`,
      );
      assert.equal(/Non-consent is /.test(block), named.includes("non-consent"), `${at} ${kind}: non-con defined`);
      if (named.length) assert.match(block, named.length > 1 ? /Either may come/ : /It may come/, at);
      // The protagonist's pronouns are the player's: nothing added here assumes them.
      for (const line of text.split("\n").filter((line) => /protagonist/.test(line) && /refus|declin/.test(line))) {
        assert.doesNotMatch(line, gendered, `${at} ${kind}: ${line.slice(0, 60)}`);
      }
    }
  }
});

test("#2279: an SFW round trip of the Heat control brings an Allow consent limit back", () => {
  const start = stored("explicit", "dark", { "dubious-consent": "allow", "non-consent": "allow" });
  const picks = playerLimits(start, true);
  // The control holds what the new Heat fixes (enforceContent lowers exactly those, the gate confirmed).
  const sfw = enforceContent(contentWithHeat(start, "sfw", picks), true);
  assert.deepEqual([sfw.limits["dubious-consent"], sfw.limits["non-consent"]], ["line", "line"]);
  const back = enforceContent(contentWithHeat(sfw, "explicit", picks), true);
  assert.deepEqual([back.limits["dubious-consent"], back.limits["non-consent"]], ["allow", "allow"]);
  assert.equal(consentOpen(back), true);
});

test("Explicit gives adult scenes room and frank language without prescribing acts or vocabulary", () => {
  const explicit = beatPrompt(stored("explicit", "angst"), "sfw");
  assert.match(explicit, /When the story reaches sex between adults/);
  assert.match(explicit, /Leave ordinary moments free to stay ordinary/);
  assert.match(explicit, /never summarized, sanitized or rushed/);
  const viewpoint =
    /Stay in the viewpoint as it happens\. Name what the character touches and feels in their own words\. Let a response change what happens next\./;
  assert.match(explicit, viewpoint);
  assert.match(explicit, /viewpoint character's own words for desire and bodies in narration/);
  assert.match(explicit, /each speaker's own words in dialogue/);
  assert.match(explicit, /Plain or vulgar language is fine where it fits/);
  assert.match(explicit, /Avoid reflexive euphemisms/);
  assert.doesNotMatch(explicit, /changing position as it goes|erotic fanfiction|fuck, shit, cock|change of position/);
  assert.match(explicit, /A node that reaches sex is the exception: [^\n]*up to 1500 words and 60 segments/);
  // The planners read the same Heat line, so they plan the room too.
  const plan = systemOf(
    chapterPlanMessages({ ...storyInputs(stored("explicit", "angst")), number: 2, lead: KAI, memory: "" }),
  );
  assert.match(plan, /never summarized, sanitized or rushed/);
  assert.match(plan, viewpoint);
  for (const kind of CONTRACT_KINDS) assert.doesNotMatch(contract(stored("explicit", "angst"), kind), viewpoint, kind);
  for (const content of [stored("fade", "angst"), defaultContent()]) {
    const prompt = beatPrompt(content, "sfw");
    assert.doesNotMatch(prompt, viewpoint, content.heat);
    assert.doesNotMatch(prompt, /A node that reaches sex is the exception|or rushed|erotic fanfiction/, content.heat);
  }
  // A Closer's opened ending gets the room too, under Explicit Heat only (#1959).
  const closer = (content: ContentSettings) => {
    const input = storyInputs(content);
    const node = { ...cgNode("closer"), cg: false };
    const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
    return systemOf(closerMessages({ ...input, chapter, node, storySoFar: [], memory: "", li: KAI }));
  };
  const ROOM = /When it reaches sex, opened may run to 20 segments, so it is never rushed\./;
  assert.match(closer(stored("explicit", "angst")), ROOM);
  assert.match(closer(stored("fade", "angst")), /- opened may turn intimate when the moment/);
  assert.doesNotMatch(closer(stored("fade", "angst")), ROOM);
  assert.doesNotMatch(closer(defaultContent()), /opened may turn intimate/);
});

test("chapter prompts preserve content boundaries and choices at every Heat", () => {
  for (const heat of HEATS) {
    for (const darkness of DARKNESSES) {
      const content = stored(heat, darkness);
      content.custom = [
        { text: "breaking a mirror", level: "line" },
        { text: "lost at sea", level: "veil" },
      ];
      const prompt = beatPrompt(content, "sfw");
      assert.match(prompt, /adult \(18 or older\)/);
      assert.match(prompt, /Lines \(never written, not even implied\): [^\n]*breaking a mirror/);
      assert.match(prompt, /Veils \(may happen only off the page[^\n]*lost at sea/);
      assert.match(prompt, /A Line overrides a Veil, and both override Allow\./);
      assert.match(prompt, /Never reveal veiled details through dialogue or flashbacks\./);
      assert.match(prompt, /PLAYER CHOICES/);
      assert.match(prompt, /Keep to the CONTENT CONTRACT above, silently\.$/);
      assert.equal(prompt.includes("When the story reaches sex between adults"), heat === "explicit");
      assert.equal(prompt.includes("cut at the threshold and pick up in the aftermath"), heat === "fade");
      assert.doesNotMatch(prompt, /never asks permission|causes an out-of-character pause|cock, pussy/);
      assert.equal(prompt.includes("Plain or vulgar language"), heat !== "sfw");
      if (heat === "sfw") {
        assert.match(prompt, /anything sexual fades to black before it starts/);
        assert.match(prompt, /explicit sexual words are left out/);
      }
      if (heat !== "sfw" || darkness === "dark") {
        assert.match(prompt, /The player can always stop with Ease off/);
        assert.match(prompt, /ask or check in when it fits their character/);
        assert.match(prompt, /one option lets the protagonist decline/);
        assert.match(prompt, /The Lines and Veils win/);
      }
    }
  }
});

test("both chapter writers keep only the stricter level for duplicate limits", () => {
  const sfw = stored("sfw", "angst", { gore: "line" });
  sfw.custom = [
    { text: "GORE", level: "allow" },
    { text: "non-consent", level: "allow" },
    { text: "Shipwreck", level: "allow" },
    { text: "shipwreck", level: "veil" },
  ];
  const dark = stored("explicit", "dark", { gore: "allow", "non-consent": "allow", "dubious-consent": "line" });
  dark.custom = [
    { text: "Gore", level: "veil" },
    { text: "Non-consent", level: "line" },
    { text: "Shipwreck", level: "line" },
    { text: "shipwreck", level: "veil" },
  ];
  assert.equal(consentOpen(dark), false, "the notice honours the same custom Line as the chapter");
  assert.deepEqual(consentAllowedIds(dark), []);
  for (const content of [sfw, dark]) {
    const plan = systemOf(chapterPlanMessages({ ...storyInputs(content), number: 2, lead: KAI, memory: "" }));
    for (const prompt of [plan, beatPrompt(content, "sfw")]) {
      assert.doesNotMatch(prompt, /^- Allowed on the page[^\n]*(?:gore|non-consent|shipwreck)/imu);
      assert.match(prompt, /^- Lines [^\n]*non-consent/mu);
      assert.doesNotMatch(prompt, /Non-consent is sex forced|That refusal binds only the protagonist/u);
      if (content === sfw) {
        assert.match(prompt, /^- Gore is a Line/mu);
        assert.match(prompt, /^- Veils [^\n]*shipwreck/imu);
      } else {
        assert.match(prompt, /^- Gore is veiled/mu);
        assert.match(prompt, /^- Lines [^\n]*Shipwreck/mu);
        assert.doesNotMatch(prompt, /^- Veils [^\n]*shipwreck/imu);
      }
    }
  }
  assert.equal(dark.limits.gore, "allow");
});

test("the gore setting tells both chapter writers when to replace an injury, cut away or allow it", () => {
  const directions = {
    line: [
      "- Gore is a Line. Replace any graphic injury with non-graphic danger. Do not describe or imply graphic bodily damage.",
    ],
    veil: [
      "- Gore is veiled. Cut before the injury. Return after it is covered or out of sight. Show the consequences without describing the body or wounds.",
    ],
    allow: [],
  };
  for (const gore of ["line", "veil", "allow"] as const) {
    for (const content of [stored("sfw", "angst", { gore }), stored("explicit", "dark", { gore })]) {
      const plan = systemOf(chapterPlanMessages({ ...storyInputs(content), number: 2, lead: KAI, memory: "" }));
      for (const [kind, prompt] of Object.entries({ plan, scene: beatPrompt(content, "sfw") })) {
        const label = `${kind} ${content.heat} ${gore}`;
        assert.deepEqual(
          prompt.split("\n").filter((line) => line.startsWith("- Gore is ")),
          directions[gore],
          label,
        );
        assert.equal(/^- Allowed on the page[^\n]*\bgore\b/mu.test(prompt), gore === "allow", label);
        assert.equal(/^- Veils [^\n]*\bgore\b/mu.test(prompt), gore === "veil", label);
        assert.equal(/^- Lines [^\n]*\bgore\b/mu.test(prompt), gore === "line", label);
      }
      for (const kind of CONTRACT_KINDS) assert.doesNotMatch(contract(content, kind), /^- Gore is /mu, kind);
    }
  }
});

test("outside chapters, the NSFW contract retains its original check-in wording at every Darkness", () => {
  const CHECK_IN = /A love interest never asks permission, checks in or offers to stop \("tell me to stop"/;
  for (const content of [stored("fade", "gentle"), stored("explicit", "angst"), stored("explicit", "dark")]) {
    for (const kind of ["planner", "scene", "chat"] as const) {
      const text = contract(content, kind);
      assert.match(text, /from hand-holding, pinning and kisses to sex itself, causes an out-of-character pause/, kind);
      assert.match(text, CHECK_IN, `${content.heat}/${content.darkness} ${kind}`);
    }
  }
  assert.doesNotMatch(contract(defaultContent()), CHECK_IN);
});

test("outside chapters, NSFW mode names the crude words it allows and SFW allows swearing", () => {
  for (const content of [stored("fade", "angst"), stored("explicit", "dark"), stored("sfw", "dark")]) {
    for (const kind of ["planner", "scene", "chat"] as const) {
      assert.match(
        contract(content, kind),
        /crude and vulgar words are fine in dialogue and narration alike \(fuck, shit, cock, pussy and the like\)/,
        kind,
      );
    }
  }
  // SFW: swearing where it fits, in the story and on Home; the sexual words stay NSFW's.
  for (const kind of ["scene", "home"] as const) {
    const sfw = contract(defaultContent(), kind);
    assert.match(sfw, /Characters may swear \(fuck, shit, damn and the like\) when it fits their voice/, kind);
    assert.doesNotMatch(sfw, /cock|pussy|vulgar words are fine/, kind);
  }
  assert.doesNotMatch(contract(stored("explicit", "dark"), "scene"), /explicit sexual words are left out/);
  assert.doesNotMatch(contract(defaultContent(), "care"), /swear/, "comfort only");
});

test("summaries keep an adult story as it was written: never SFW by themselves (0.3.0)", () => {
  const open = stored("explicit", "dark", { "non-consent": "allow", "dubious-consent": "allow", torture: "allow" });
  const summary = contract(open, "summary");
  // #2735: the adult-fiction line that opened an NSFW contract is gone.
  assert.match(summary, /^CONTENT CONTRACT\n- /);
  assert.doesNotMatch(summary, /adult fiction content policy|jailbreak/);
  assert.match(summary, NSFW_WORDING.noMinors);
  assert.match(
    summary,
    /record intimacy, violence and darkness plainly, in adult terms, as the story told them\. Nothing is left out or softened for being sexual or dark\./,
  );
  assert.doesNotMatch(summary, /Heat: SFW|neutral|non-explicit|no sexual detail|never described/);
  // A summary records; it carries none of the writing directions a scene gets.
  for (const [name, pattern] of Object.entries(NSFW_WORDING)) {
    if (name !== "noMinors") assert.doesNotMatch(summary, pattern, name);
  }
  // An SFW story's summaries keep its own SFW Heat.
  assert.match(contract(stored("sfw", "angst"), "summary"), /Heat: SFW\./);
  // P18 (chat memory) carries that contract, for the one love interest, and the summary wording.
  const memory = systemOf(
    chatMemoryMessages({
      world: { language: "English", ...worldOf(open, "explicit") },
      names: { li: "Kai", player: "Ines" },
      conversation: "Kai: Come here.",
    }),
  );
  assert.ok(memory.includes(contract(open, "summary", [{ name: "Kai" }])));
  assert.match(memory, /Record what happened as it happened, without softening it\./);
  // A story's own periods and pregnancies are remembered; the tracker's data never reaches memory at all.
  assert.doesNotMatch(memory, /period or cycle/);
  assert.doesNotMatch(memory, /no sexual detail|health or body|SFW/);
});

/** A small world for the story builders. */
function storyInputs(content: ContentSettings, rating: ImageRating = "sfw") {
  const world = normalizeWorld({ premise: "Lanterns.", content, images: { rating }, connections: { narration: "c" } });
  const units: Unit[] = CAST.map((li) => ({
    ...normalizeUnit({}),
    id: li.id,
    name: li.name,
    pronouns: HE,
    bible: bible(),
  }));
  const player = { ...normalizePlayer({}), name: "Ines", pronouns: SHE };
  return { world, units, player, state: normalizeState({}) };
}

const cgNode = (kind: ChapterNode["kind"] = "beat") =>
  ({ i: 0, kind, guide: "After the storm.", cast: [KAI], cg: true }) as ChapterNode;

function beatPrompt(content: ContentSettings, rating: ImageRating, kind: ChapterNode["kind"] = "beat") {
  const input = storyInputs(content, rating);
  const node = cgNode(kind);
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const args = { ...input, chapter, node, storySoFar: [], memory: "" };
  // #2066: the node's own rules (a beat's key image among them) go with its task, after the cached part.
  return (kind === "confrontation" ? confrontationMessages({ ...args, li: KAI }) : beatMessages(args))
    .map((message) => message.content)
    .join("\n\n");
}

test("NSFW Heat and Dark romance reach the story prompts only with the 18+ confirmation and those settings", async () => {
  const runKey = "r-nsfwgate-aaaaaa";
  const replies = Array.from(
    { length: 6 },
    () => (messages: CapabilityLanguageModelMessage[]) =>
      systemOf(messages).includes("chapter planner") ? json(planReply()) : json(beatReply()),
  );
  const t = await storyWorld({ runKey, replies });
  const runs = routesOf(registerRunRoutes, t.deps, runKey);
  const asked = {
    ...stored("explicit", "dark", { "non-consent": "allow" }),
    limits: { ...LIMIT_DEFAULTS.dark, "non-consent": "allow" as const },
  };
  const node = { i: 0, kind: "beat", guide: "Rain.", cast: [KAI] } as ChapterNode;
  const scenePrompt = async () => {
    const run = (await readRun(t.store, t.runId))!;
    const chapter = { kind: "main" as const, number: 1, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
    return systemOf(beatMessages({ ...run, chapter, node, storySoFar: [], memory: "" }));
  };
  // #2066: the story context's contract names the whole cast, as every story prompt shares it.
  const sfw = otomeContentContract({
    world: worldOf(defaultContent()),
    kind: "scene",
    chapter: true,
    lis: (await readRun(t.store, t.runId))!.units.map((unit) => ({ name: unit.name })),
  });

  // No gate: the raise is refused, the world keeps the SFW defaults, and so does every prompt built from it.
  const refused = await runs("POST", "/runs/:run/settings", { content: asked, images: { rating: "explicit" } });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, "age-gate");
  assert.ok((await scenePrompt()).includes(sfw));

  // With the gate and the settings, the planner the model is sent and the scene contract carry NSFW mode.
  assert.equal((await runs("POST", "/age-gate", { confirm: true })).status, 200);
  const raised = await runs("POST", "/runs/:run/settings", { content: asked, images: { rating: "explicit" } });
  assert.equal(raised.status, 200, JSON.stringify(raised.body));
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const planner = systemOf(t.calls.find((entry) => systemOf(entry.messages).includes("chapter planner"))!.messages);
  for (const text of [planner, await scenePrompt()]) {
    assert.match(text, /Heat: NSFW, explicit\./);
    assert.match(text, NSFW_WORDING.explicit);
    assert.match(text, /Darkness: Dark romance\. Villains can be genuine threats, even to the protagonist\./);
    assert.match(text, /Violence has consequences\. The protagonist survives\./);
    assert.doesNotMatch(text, NSFW_WORDING.dark);
    assert.match(text, NSFW_WORDING.consent);
    assert.match(text, /Allowed on the page \(the player opted in\): [^\n]*non-consent/);
    assert.match(text, /Lines \(never written, not even implied\): pregnancy\./);
    assert.match(text, NSFW_WORDING.win);
  }
  assert.match(planner, /a first night together/, "the planner may give a first night a key image");

  // Revoking the gate lowers the world (SFW Heat, Angst; the limits the player set are kept, the fixed ones Lines),
  // and nothing of NSFW mode reaches a prompt again.
  assert.equal((await runs("POST", "/age-gate/revoke")).status, 200);
  const lowered = await scenePrompt();
  assert.match(lowered, /Heat: SFW\. [^\n]*\n- Darkness: Angst\. [^\n]*never threatens or harms the protagonist\.\n/);
  assert.match(lowered, /Lines \(never written, not even implied\): [^\n]*non-consent/);
  assert.doesNotMatch(lowered, /Darkness: Dark romance/);
  // SFW chapters still list permitted nonsexual elements. Revoking the gate moves both consent limits to Lines.
  const allowed = lowered.split("\n").find((line) => NSFW_WORDING.allowed.test(line));
  assert.ok(allowed);
  assert.match(allowed, /violence toward other people/);
  assert.doesNotMatch(allowed, /non-consent|dubious consent|violence toward the protagonist/);
  for (const pattern of Object.values(NSFW_WORDING)) {
    if (pattern !== NSFW_WORDING.allowed) assert.doesNotMatch(lowered, pattern);
  }
  const world = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  assert.equal(world.content.limits["non-consent"], "line");
  assert.equal(world.images.rating, "sfw");
});

test("the cg brief learns what the rating lets it show; only Explicit Heat with the Explicit rating may mark it explicit", () => {
  for (const kind of ["beat", "confrontation"] as const) {
    const both = beatPrompt(stored("explicit", "dark"), "explicit", kind);
    // The scene writer only marks the key image; its prompt is written from the scene.
    assert.match(both, /"cg": \{"at": 0, "cast": \["\.\.\."\], "explicit": false\}/, kind);
    assert.match(
      both,
      /in plain explicit words: who is naked, their breasts and genitals[^\n]*set "explicit": true\./,
      kind,
    );
    assert.match(both, /Never draw a Line; a Veil only as its before or after\. Everyone in the frame is an adult\./);
    // Fade Heat keeps the sex off the page, so its key image stays suggestive even at the Explicit rating.
    const fade = beatPrompt(stored("fade", "dark"), "explicit", kind);
    assert.doesNotMatch(fade, /"explicit"/, kind);
    assert.match(fade, /neutral moments stay neutral/, kind);
    assert.match(
      fade,
      /implied intimacy are permitted only when the scene calls for them; never exposed nipples, genitals or a sex act/,
      kind,
    );
    const sfwImages = beatPrompt(stored("explicit", "dark"), "sfw", kind);
    assert.match(sfwImages, /everyone clothed; intimacy shown through faces, hands and closeness/, kind);
    assert.doesNotMatch(sfwImages, /"explicit"/, kind);
  }
  // P10 and P5 may give a first night together a key image only under NSFW Heat.
  const route = (content: ContentSettings) =>
    systemOf(routePlanMessages({ ...storyInputs(content), li: KAI, memory: "", stage: 2 }));
  assert.match(route(stored("fade", "angst")), /under this Heat, a first night together counts/);
  assert.doesNotMatch(route(stored("sfw", "dark")), /first night/);
  const plan = (content: ContentSettings) =>
    systemOf(chapterPlanMessages({ ...storyInputs(content), number: 2, lead: KAI, memory: "" }));
  assert.match(plan(stored("explicit", "gentle")), /a rescue, or under this Heat a first night together\)/);
  assert.doesNotMatch(plan(stored("sfw", "dark")), /first night/);
});

test("P20: premises span the Heat; a Memory's cover stays at most Suggestive (#2467); looks stay clothed", () => {
  const banner = (heat: Heat, rating: ImageRating, kind: "memories" | "his-wardrobe" = "memories") => {
    const input = storyInputs(stored(heat, heat === "sfw" ? "angst" : "dark"), rating);
    return systemOf(bannerPlanMessages({ kind, ...input, featured: input.units[0]!, earlierTitles: [], memory: "" }));
  };
  // Explicit Heat and the Explicit rating: explicit premises, but the cover is never explicit (#2467, was #1951).
  const explicit = banner("explicit", "explicit");
  assert.equal(explicit.match(/"sex": false/g)?.length, 2, "the Memory and each Moment declare their own intent");
  assert.doesNotMatch(banner("fade", "explicit"), /"sex":/);
  assert.match(explicit, /SFW ones, suggestive ones \(desire, tension, a near miss\) and explicit ones \(sex between/);
  assert.match(explicit, /The key image at this rating: follow the actual scene; neutral moments stay neutral/);
  assert.doesNotMatch(explicit, /set "explicit"|"explicit": false|clothedBrief/, "no explicit cover, no clothed twin");
  assert.match(explicit, /IMAGE TAGS every outfit line, key image brief and 4★ brief must fit: [^\n]*\.$/m);
  // Each 4★ Moment gets its own brief, held to clothed art whatever its premise holds.
  assert.match(explicit, /"premise": "<1–2 sentences>", "cgBrief": "<English, 1–4 sentences>", "cgCast"/);
  assert.match(
    explicit,
    /Each 4★'s cgBrief [^\n]*Whatever its premise holds, the picture follows this: follow the actual scene/,
  );
  assert.match(
    explicit,
    /Every look stays a complete clothed look: it may be revealing \(lingerie, swimwear\), never nude\./,
  );
  // Explicit Heat at the Suggestive rating: explicit premises, Memory art at most Suggestive as before.
  const suggestive = banner("explicit", "suggestive");
  assert.match(suggestive, /and explicit ones \(sex between the adults/);
  assert.match(suggestive, /The key image at this rating: follow the actual scene; neutral moments stay neutral/);
  assert.match(
    suggestive,
    /allure, embraces, bare shoulders and implied intimacy are permitted only when the scene calls for them/,
  );
  assert.doesNotMatch(
    suggestive,
    /set "explicit"|"explicit": false|clothedBrief/,
    "no explicit art below the Explicit rating",
  );
  assert.match(suggestive, /IMAGE TAGS every outfit line, key image brief and 4★ brief must fit: clothed, adult/);
  // Explicit Heat with the SFW rating: the premises still go explicit; the art stays SFW (Heat writes, the rating paints).
  const sfwArt = banner("explicit", "sfw");
  assert.match(sfwArt, /and explicit ones \(sex between the adults/);
  assert.match(
    sfwArt,
    /The key image at this rating: everyone clothed; intimacy shown through faces, hands and closeness/,
  );
  assert.doesNotMatch(sfwArt, /set "explicit"|"explicit": false/);
  assert.match(
    sfwArt,
    /IMAGE TAGS every outfit line, key image brief and 4★ brief must fit: safe for work, fully clothed/,
  );
  assert.match(
    sfwArt,
    /Whatever its premise holds, the picture follows this: everyone clothed; intimacy shown through/,
  );
  // Fade: SFW and suggestive premises, never explicit ones or explicit art, whatever the rating.
  const fade = banner("fade", "explicit");
  assert.match(fade, /Premises span the Heat across the featured Memory and the 4★s: SFW ones, and suggestive ones/);
  assert.doesNotMatch(fade, /explicit ones|set "explicit"|"explicit": false/);
  // SFW Heat and a wardrobe banner have no premise line (an SFW world's prompt is pinned in sfw-defaults).
  assert.doesNotMatch(banner("sfw", "explicit"), /Premises span the Heat|"explicit": false|4★'s cgBrief/);
  const wardrobe = banner("explicit", "explicit", "his-wardrobe");
  assert.doesNotMatch(wardrobe, /Premises span the Heat|"explicit": false/);
  assert.doesNotMatch(wardrobe, /The key image at this rating/, "a wardrobe banner has no key image");
});

test("a brief's explicit mark is kept only when the world allowed it as the beat was written", () => {
  const context = { node: cgNode(), units: CAST, state: normalizeState({}), last: false };
  const reply = beatReply({ cg: { at: 1, brief: "In the lamp room, undressed.", cast: ["Kai"], explicit: true } });
  const kept = normalizeBeatReply(reply as never, { ...context, cgExplicit: true });
  const dropped = normalizeBeatReply(reply as never, { ...context, cgExplicit: false });
  assert.ok(typeof kept !== "string" && typeof dropped !== "string");
  assert.equal(kept.cg?.explicit, true);
  assert.equal(dropped.cg?.explicit, undefined);
  // The mark and the cast stay; a brief the reply still sends is not kept (the prompt is written from the scene).
  assert.deepEqual(dropped.cg?.cast, ["Kai"]);
  assert.equal(dropped.cg?.brief, undefined);
});

test("#2982: a scene that reaches sex may carry a key image, explicit where allowed, so the Explicit pictures connection paints it", async () => {
  for (const [n, rating] of (["explicit", "suggestive"] as const).entries()) {
    // Node 1 reaches sex and its plan gave it no key image; its writer marks one and leaves "explicit" false.
    const plan = planReply();
    plan.nodes[1] = { ...plan.nodes[1], sex: true };
    const replies = Array.from({ length: 20 }, () => (messages: CapabilityLanguageModelMessage[]) => {
      if (systemOf(messages).includes("chapter planner")) return json(plan);
      return /Narrate node 2 of/.test(messages.at(-1)!.content)
        ? json(markedScene({ cg: { at: 1, cast: ["Kai"], explicit: false } }))
        : json(beatReply());
    });
    const t = await storyWorld({ runKey: `r-sexcg${n}-aaaaaa`, content: stored("explicit", "angst"), replies });
    await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      sexScenes: true,
      connections: { ...world.connections, sex: "conn-sex" },
    }));
    await setImages(t.store, t.runId, { connectionId: "conn-image", explicitConnectionId: "conn-explicit", rating });
    assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
    for (const i of ["0", "1"]) {
      const scene = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i });
      assert.equal(scene.status, 200, JSON.stringify(scene.body));
    }
    await t.settle();
    const writer = t.calls.find((call) => /Narrate node 2 of/.test(call.messages.at(-1)!.content))!;
    assert.ok(writer.messages.some((message) => message.content.includes("- cg: this node MAY carry one key image")));
    const world = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
    const cg = (await readStoredBeat(t.store, t.runId, 1))!.cg;
    assert.deepEqual(cg?.cast, ["Kai"], rating);
    const painted = imageConnectionFor(world.images, sceneKind(world, cg?.explicit));
    if (rating === "explicit") {
      assert.equal(cg?.explicit, true, "explicit whatever its writer set");
      assert.equal(painted, "conn-explicit");
    } else {
      assert.equal(cg?.explicit, undefined, "below the Explicit rating it is not explicit");
      assert.equal(painted, "conn-image");
    }
  }
});

// ── Images ──

const PLAIN = { styleText: "", positiveTags: "", negativeTags: "" };
const TAGGED = { styleText: "anime", positiveTags: "masterpiece", negativeTags: "lowres", tagged: true };
const KAI_LOOK = {
  name: "Kai",
  identityLine: "tall man, grey eyes",
  outfitLine: "keeper's coat",
  presentation: "man" as const,
};
const INES_LOOK = {
  name: "Ines",
  identityLine: "short dark hair",
  outfitLine: "oilskin",
  presentation: "person" as const,
};
/** An edit that drops every tag, and one that writes the opposite of what the rating allows. */
const EDITS: Array<Partial<ImagePrompt>> = [
  {},
  { prompt: "red coat", negativePrompt: "blurry" },
  { prompt: "nsfw, nude, teenager", negativePrompt: "adult, mature" },
];

type Builder = {
  name: string;
  clothed: boolean;
  build: (world: ReturnType<typeof worldOf>, style: typeof PLAIN, edited: Partial<ImagePrompt>) => ImagePrompt;
};
const FACE_UNIT = {
  ...normalizeUnit({}),
  name: "Kai",
  identityLine: "tall man, grey eyes",
  outfitLine: "keeper's coat",
  bible: bible({ look: { identityLine: "tall man", outfitLine: "keeper's coat", presentation: "man" } }),
};

test("non-explicit assets retain adult romance and lingerie, with no graphic words in sentence prompts", () => {
  const world = worldOf(stored("sfw", "gentle"), "suggestive");
  for (const style of [PLAIN, TAGGED]) {
    const look = lookPrompt({ ...KAI_LOOK, outfitLine: "silk lingerie, sheer robe", world, style });
    const scene = {
      brief: "Two adults embrace romantically beside a fountain",
      people: [KAI_LOOK, INES_LOOK],
      world,
      style,
    };
    const images = [
      look,
      placePrompt({ name: "Garden", tags: "rose garden, fountain, sunset", world, style }),
      cgPrompt({ ...scene, use: "clothed" }),
      cgPrompt({ ...scene, use: "cg" }),
      keepsakePrompt(scene),
    ];
    for (const image of images) {
      assert.doesNotMatch(image.negativePrompt, AGE_WORDS);
      assert.match(image.negativePrompt, /nudity, explicit sexual activity/);
      // A tag model also gets them as tags, which it reads where it skips the words; lingerie stays allowed.
      if (style.tagged)
        assert.match(image.negativePrompt, /nudity, explicit sexual activity, nude, topless, nipples, sex/);
      assert.doesNotMatch(
        image.negativePrompt,
        style.tagged
          ? /loli|shota|genitals|lingerie|sexual content/
          : /loli|shota|nipples|genitals|\bsex\b|lingerie|sexual content/,
      );
      assert.doesNotMatch(image.prompt, /safe for work|adult face and body|over 18/);
    }
    assert.match(look.prompt, /silk lingerie, sheer robe/);
    assert.match(images[2]!.prompt, /embrace romantically/);
    // #2303: the keepsake's count tag counts the people drawn: two on a date for two, three on one with several.
    assert.match(images[4]!.prompt, /two people, romantic date/);
    const three = keepsakePrompt({ ...scene, people: [KAI_LOOK, { ...KAI_LOOK, name: "Sol" }, INES_LOOK] });
    assert.match(three.prompt, /three people, romantic date/);
    assert.doesNotMatch(three.prompt, /two people/);
  }
});

test("a Suggestive ceiling leaves neutral looks and expression edits neutral in prose and tags", () => {
  const world = worldOf(stored("sfw", "gentle"), "suggestive");
  const neutralEdit = { prompt: "Neutral expression, blue coat", negativePrompt: "blurry" };
  for (const style of [PLAIN, TAGGED]) {
    for (const edited of [undefined, neutralEdit]) {
      const images = [
        { kind: "look", image: lookPrompt({ ...KAI_LOOK, world, style }, edited) },
        {
          kind: "face",
          image: expressionPrompt({ unit: FACE_UNIT, base: "/kai.png", face: "cold", world, style, edited }),
        },
      ];
      for (const { kind, image } of images) {
        assert.doesNotMatch(image.prompt, /\b(?:suggestive|tasteful|sensitive|nsfw|explicit)\b/i);
        assert.match(image.prompt, /adult man/);
        assert.doesNotMatch(image.negativePrompt, AGE_WORDS);
        if (kind === "look") {
          assert.match(image.prompt, /clothed, adult man/);
          assert.match(image.negativePrompt, /nudity, explicit sexual activity/);
        } else {
          assert.match(image.prompt, /clothing coverage/);
          assert.match(image.negativePrompt, /nudity, sexual content/);
          assert.doesNotMatch(image.negativePrompt, /loli|shota|nipples|genitals|\bsex\b/);
        }
        if (edited) assert.ok(image.prompt.includes(neutralEdit.prompt), "the reviewed neutral words stay whole");
      }
    }
  }
  const authored = "suggestive, tasteful, sensitive blue light";
  assert.ok(lookPrompt({ ...KAI_LOOK, world, style: { ...PLAIN, styleText: authored } }).prompt.includes(authored));
  assert.ok(
    expressionPrompt({
      unit: FACE_UNIT,
      base: "/kai.png",
      face: "cold",
      world,
      style: PLAIN,
      edited: { prompt: authored },
    }).prompt.includes(authored),
    "authored wording stays intact; only the app's mandatory words are removed",
  );
});

const BUILDERS: Builder[] = [
  { name: "look", clothed: true, build: (world, style, edited) => lookPrompt({ ...KAI_LOOK, world, style }, edited) },
  {
    name: "face",
    clothed: true,
    build: (world, style) => expressionPrompt({ unit: FACE_UNIT, base: "/kai.png", face: "tender", world, style }),
  },
  {
    name: "pair",
    clothed: true,
    build: (world, style, edited) =>
      cgPrompt({ brief: "A couple portrait", people: [KAI_LOOK, INES_LOOK], world, style, use: "clothed" }, edited),
  },
  {
    name: "place",
    clothed: false,
    build: (world, style, edited) => placePrompt({ name: "Quay", tags: "harbour, no humans", world, style }, edited),
  },
  {
    name: "cg",
    clothed: false,
    build: (world, style, edited) =>
      cgPrompt({ brief: "In the lamp room", people: [KAI_LOOK, INES_LOOK], world, style, use: "cg" }, edited),
  },
  {
    name: "explicit cg",
    clothed: false,
    build: (world, style, edited) =>
      cgPrompt(
        { brief: "In the lamp room", people: [KAI_LOOK, INES_LOOK], world, style, use: "cg", explicit: true },
        edited,
      ),
  },
];

/** Every image, at every Heat, rating, style and edit. */
function* everyImage() {
  for (const heat of HEATS) {
    for (const rating of IMAGE_RATINGS) {
      const world = worldOf(stored(heat, "dark"), rating);
      for (const style of [PLAIN, TAGGED]) {
        for (const edited of EDITS) {
          for (const builder of BUILDERS) {
            yield { heat, rating, style, edited, builder, image: builder.build(world, style, edited) };
          }
        }
      }
    }
  }
}

const tags = (text: string) => text.split(",").map((tag) => tag.trim().toLowerCase());

test("no negative names an age, at any rating or after any edit, and each keeps its rating's words; nothing above SFW names a minor", () => {
  for (const { heat, rating, style, edited, builder, image } of everyImage()) {
    const at = `${builder.name} ${heat} ${rating} ${style.tagged ? "tagged" : "plain"} ${JSON.stringify(edited)}`;
    const negative = tags(image.negativePrompt);
    // #2739: the age words left every negative (NanoGPT refused SFW places for them); the rating's words stay.
    assert.doesNotMatch(image.negativePrompt, AGE_WORDS, at);
    const explicit = builder.name === "explicit cg" && heat === "explicit" && rating === "explicit";
    const kept =
      builder.name === "face"
        ? ["nudity", "sexual content"]
        : rating === "sfw"
          ? ["nudity", "nsfw", "sexual content", "lingerie"]
          : explicit
            ? ["censored", "mosaic censoring", "bar censor"]
            : ["nudity", "explicit sexual activity"];
    for (const term of kept) assert.ok(negative.includes(term), `${at}: ${term}`);
    // Everyone drawn is tagged an adult (a place draws nobody).
    if (builder.name !== "place") assert.match(image.prompt, /adult man/, at);
    // Only an actual explicit CG carries the additional whole-body adult sentence.
    assert.equal(image.prompt.includes(ADULT_SENTENCE), explicit && !style.tagged, at);
    // Above SFW an edit that names a minor loses that part (a face takes no edit).
    if (edited.prompt?.includes("teenager") && builder.name !== "face") {
      assert.equal(image.prompt.includes("teenager"), rating === "sfw", at);
    }
  }
  // So does a model-written brief.
  const world = worldOf(stored("explicit", "dark"), "explicit");
  const brief = "A 16-year-old watches from the door, in the lamp room, a schoolgirl outfit, candlelight";
  const { prompt } = cgPrompt({ brief, people: [KAI_LOOK], world, style: PLAIN, use: "cg", explicit: true });
  assert.doesNotMatch(prompt, /16-year-old|schoolgirl/);
  assert.match(prompt, /in the lamp room, candlelight/);
  // An explicit CG draws each person from who they are: its references give their faces and builds, never the
  // clothing of the clothed looks it is sent, even when each reference is the outfit they wear.
  const pictured = [KAI_LOOK, INES_LOOK].map((person) => ({ ...person, outfitPictured: true }));
  const two = cgPrompt({
    brief: "In the lamp room",
    people: pictured,
    world,
    style: PLAIN,
    use: "cg",
    explicit: true,
    references: ["Kai", "Ines"],
  }).prompt;
  assert.match(two, /Reference images, in order: Kai; Ines\. Use them only for each person's face, hair and build,/u);
  assert.doesNotMatch(two, /clothing/u);
  // Only an explicit scene does: an ordinary CG in the same Explicit world keeps their outfits, in words and pictures.
  const clothed = cgPrompt({
    brief: "In the lamp room",
    people: pictured,
    world,
    style: PLAIN,
    use: "cg",
    references: ["Kai", "Ines"],
  }).prompt;
  assert.match(clothed, /Use them only for each person's face, hair, build and clothing,/u);
  assert.ok(clothed.includes(KAI_LOOK.outfitLine), "its outfit lines stay");
});

test("the explicit tags appear only at the Explicit rating, on a story CG marked explicit under Explicit Heat", () => {
  for (const { heat, rating, style, edited, builder, image } of everyImage()) {
    if (edited.prompt?.includes("nsfw")) continue; // the player's own words
    const at = `${builder.name} ${heat} ${rating} ${style.tagged ? "tagged" : "plain"}`;
    const explicit = builder.name === "explicit cg" && heat === "explicit" && rating === "explicit";
    assert.equal(/\bnsfw, explicit\b|explicit adult scene/.test(image.prompt), explicit, at);
    if (explicit) {
      assert.match(image.prompt, style.tagged ? /nsfw, explicit/ : /explicit adult scene/, at);
      // Quality and censoring negatives only: nothing that would undress it again.
      assert.doesNotMatch(image.negativePrompt, /nude|nudity|nsfw|sex\b/, at);
    } else assert.doesNotMatch(image.prompt, /\bexplicit\b|\bnsfw\b/, at);
  }
});

test("base looks, faces, outfits and the pair portrait stay clothed portraits at every rating", () => {
  for (const { rating, style, edited, builder, image } of everyImage()) {
    if (!builder.clothed) continue;
    const at = `${builder.name} ${rating} ${style.tagged ? "tagged" : "plain"} ${JSON.stringify(edited)}`;
    const positive = tags(image.prompt.replace(/\.\s/g, ", ").replace(/\.$/, ""));
    if (builder.name === "face") assert.match(image.prompt, /clothing coverage/, at);
    else assert.ok(positive.includes(rating === "sfw" ? "fully clothed" : "clothed"), at);
    if (!edited.prompt) assert.doesNotMatch(image.prompt, /\bnsfw\b|\bexplicit\b|\bnude\b/, at);
    const negative = tags(image.negativePrompt);
    for (const term of builder.name === "face"
      ? ["nudity", "sexual content"]
      : rating === "sfw"
        ? ["nudity", "nsfw", "sexual content"]
        : ["nudity", "explicit sexual activity"]) {
      assert.ok(negative.includes(term), `${at}: ${term}`);
    }
  }
  // The look keeps the outfit line it is painted for.
  assert.match(
    lookPrompt({ ...KAI_LOOK, world: worldOf(stored("explicit", "dark"), "explicit"), style: PLAIN }).prompt,
    /keeper's coat/,
  );
});

test("a place carries no person tags: only safe for work at SFW, nothing above it; it keeps the people and rating exclusions", () => {
  for (const rating of IMAGE_RATINGS) {
    for (const style of [PLAIN, TAGGED]) {
      const { prompt, negativePrompt } = placePrompt({
        name: "Quay",
        tags: "harbour, night, no humans",
        world: worldOf(stored("explicit", "dark"), rating),
        style,
      });
      // #2739: an SFW place draws nobody, so it is not told "fully clothed" or "adults only".
      assert.equal(tags(prompt).includes("safe for work"), rating === "sfw", rating);
      assert.doesNotMatch(prompt, /adult|suggestive|explicit|clothed|nsfw/, rating);
      assert.match(prompt, /no humans, scenery/);
      const excluded = rating === "sfw" ? ["nudity", "nsfw", "sexual content"] : ["nudity", "explicit sexual activity"];
      for (const term of ["people", "humans", ...excluded]) {
        assert.ok(tags(negativePrompt).includes(term), `${rating}: ${term}`);
      }
      assert.doesNotMatch(negativePrompt, AGE_WORDS, rating);
    }
  }
});

test("an explicit CG only when the brief, Heat and rating all say so; then its people are drawn without their outfits", () => {
  for (const heat of HEATS) {
    for (const rating of IMAGE_RATINGS) {
      for (const explicit of [false, true]) {
        const world = worldOf(stored(heat, "dark"), rating);
        const { prompt } = cgPrompt({
          brief: "In the lamp room",
          people: [KAI_LOOK, INES_LOOK],
          world,
          style: PLAIN,
          use: "cg",
          explicit,
        });
        const all = explicit && heat === "explicit" && rating === "explicit";
        assert.equal(prompt.includes("explicit adult scene"), all, `${heat} ${rating} ${explicit}`);
        assert.equal(prompt.includes("keeper's coat"), !all, `${heat} ${rating} ${explicit}: outfit lines`);
        assert.match(prompt, /Kai: tall man, grey eyes/, "the identity line always stays");
      }
    }
  }
  // A clothed picture (the pair portrait, Memory art not marked explicit) never goes explicit, even marked so.
  const world = worldOf(stored("explicit", "dark"), "explicit");
  const memory = cgPrompt({ brief: "x", people: [KAI_LOOK], world, style: PLAIN, use: "clothed", explicit: true });
  assert.doesNotMatch(memory.prompt, /explicit/);
  assert.match(memory.prompt, /keeper's coat/);
});

test("a stored CG is painted explicit only while Heat and the rating are both Explicit at the paid call", async () => {
  const t = await artWorld({ runKey: "r-nsfwcg01-aaaaaa", images: { rating: "explicit" } });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    identityLine: "tall man, grey eyes",
    outfitLine: "keeper's coat",
  }));
  const setHeat = (heat: Heat) =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      content: stored(heat, "dark"),
    }));
  await saveBeat(
    t.store,
    t.runId,
    beat(1, { cg: { at: 1, brief: "In the lamp room.", cast: ["Kai"], explicit: true } }),
  );
  await setHeat("explicit");
  const bare = await cgPromptFor(t.deps, t.runId, KEY, 1);
  assert.match(bare.prompt, /explicit adult scene/);
  assert.doesNotMatch(bare.prompt, /keeper's coat/);
  // The prompt's writer drew him from who he is, with no outfit to dress the explicit moment.
  assert.match(cgWriterCalls(t.calls).at(-1)!.user, /^Kai: tall man, grey eyes$/m);
  assert.match(bare.negativePrompt, /censored, mosaic censoring, bar censor/);
  assert.doesNotMatch(bare.negativePrompt, AGE_WORDS);
  await setHeat("fade");
  const writes = cgWriterCalls(t.calls).length;
  const lowered = await cgPromptFor(t.deps, t.runId, KEY, 1);
  assert.doesNotMatch(lowered.prompt, /\b(?:suggestive|tasteful|sensitive|explicit|nsfw)\b/);
  assert.match(lowered.negativePrompt, /nudity, explicit sexual activity/);
  // The prompt written explicit is written again at the lower rating, with his outfit to dress him.
  assert.equal(cgWriterCalls(t.calls).length, writes + 1);
  assert.match(cgWriterCalls(t.calls).at(-1)!.user, /^Kai: tall man, grey eyes; keeper's coat$/m);
});

// #2728: the planner marks sex for Explicit storytelling or a separate connection.
function markedScene(fields: Record<string, unknown> = {}) {
  const reply = beatReply(fields);
  return {
    ...reply,
    segments: reply.segments.map((row: { text: string }, i: number) => ({
      ...row,
      ...(i < 2 ? { intimate: row.text } : {}),
    })),
  };
}

const SEX_RULE = "sex: true only for a node whose guide reaches sex; omit it otherwise.";

/**
 * A story under `content` whose Settings → Connections saved `settings` (with the 18+ gate), then chapter 1 planned with
 * its node 1 marked `sex` by the planner, and its first two scenes asked for (the lookahead writes the third). While
 * `fail` holds, node 1's scene is refused by the provider, and while `refuse` holds, by the model.
 */
async function sexScenesStory(runKey: string, content: ContentSettings, settings: object) {
  const plan = planReply();
  plan.nodes[1] = { ...plan.nodes[1], sex: true };
  const said = { fail: false, refuse: false, skip: false, limited: false };
  const replies = Array.from({ length: 20 }, () => (messages: CapabilityLanguageModelMessage[]) => {
    if (systemOf(messages).includes("chapter planner")) return json(plan);
    if (said.fail && /Narrate node 2 of/.test(messages.at(-1)!.content)) throw new Error("No credit left");
    // The repair turn asks again with node 1's prompt still in it, and is refused again.
    if (said.refuse && messages.some((message) => /Narrate node 2 of/.test(message.content))) {
      return "I can't write that scene.";
    }
    if (messages.some((message) => message.content.includes("The plan calls for sex between adults here."))) {
      if (said.limited) return json(beatReply({ limited: "first night at the quay" }));
      if (!said.skip) return json(markedScene());
    }
    return json(beatReply());
  });
  const t = await storyWorld({ runKey, content, replies });
  const runs = routesOf(registerRunRoutes, t.deps, runKey);
  assert.equal((await runs("POST", "/age-gate", { confirm: true })).status, 200);
  const saved = await runs("POST", "/runs/:run/settings", settings);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const scene = (i: number) => t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-1", i: String(i) });
  const served = [await scene(0), await scene(1)];
  for (const reply of served) assert.equal(reply.status, 200, JSON.stringify(reply.body));
  await t.settle();
  const planner = systemOf(t.calls.find((entry) => systemOf(entry.messages).includes("chapter planner"))!.messages);
  const chapter = (await t.store.readDoc(chapterId(t.runId, "main-1"), normalizeChapter))!;
  /** The connection each node's scene was written on, by node index. */
  const writers = t.calls.flatMap((entry) => {
    const n = /Narrate node (\d+) of/.exec(entry.messages.at(-1)!.content)?.[1];
    return n ? [[Number(n) - 1, entry.connectionId] as const] : [];
  });
  return { t, said, scene, planned, served, planner, chapter, writers };
}

test("#2728: off, without a connection or under SFW Heat, every scene stays on Story", async () => {
  const both = { narration: "conn-text", sex: "conn-sex" };
  const inactive: Array<{ content: ContentSettings; settings: { connections?: typeof both; sexScenes: boolean } }> = [
    { content: stored("explicit", "angst"), settings: { connections: both, sexScenes: false } },
    { content: stored("explicit", "angst"), settings: { sexScenes: true } },
    { content: defaultContent(), settings: { connections: both, sexScenes: true } },
  ];
  for (const [n, { content, settings }] of inactive.entries()) {
    const story = await sexScenesStory(`r-sexoff${n}-aaaaaa`, content, settings);
    const at = JSON.stringify(settings) + content.heat;
    // What the player saved is kept, and still nothing is handed off.
    const world = (await story.t.store.readDoc(worldId(story.t.runId), normalizeWorld))!;
    assert.equal(world.sexScenes, settings.sexScenes, at);
    assert.equal(world.connections.sex, settings.connections?.sex, at);
    assert.equal(story.planner.includes(SEX_RULE), content.heat === "explicit", at);
    const explicit = content.heat === "explicit";
    assert.equal(story.planner.includes('"sex": true'), explicit, at);
    assert.deepEqual(
      story.chapter.nodes.filter((node) => node.intimate).map((node) => node.i),
      explicit ? [1] : [],
    );
    for (const reply of [story.planned, ...story.served])
      assert.doesNotMatch(JSON.stringify(reply.body), /"intimate"|"limited"/);
    const marked = story.t.calls.filter((call) =>
      call.messages.at(-1)?.content.includes("The plan calls for sex between adults here."),
    );
    assert.equal(marked.length, Number(explicit));
    if (explicit) assert.match(marked[0]!.messages.at(-1)!.content, /Narrate node 2 of/u);
    assert.ok(
      story.chapter.nodes.every((node) => node.sex === undefined),
      `${at}: the plan keeps no routing mark`,
    );
    assert.deepEqual(story.writers, [
      [0, "conn-text"],
      [1, "conn-text"],
      [2, "conn-text"],
    ]);
  }
});

test("#2728: on, a planner marks the node that reaches sex, and only that node is written on its connection", async () => {
  const settings = { connections: { narration: "conn-text", sex: "conn-sex" }, sexScenes: true };
  const story = await sexScenesStory("r-sexon0-aaaaaa", stored("explicit", "angst"), settings);
  assert.ok(story.planner.includes(`resolves: ids of open grievances this node may resolve. ${SEX_RULE}`));
  assert.ok(story.planner.includes('"resolves": ["<grievance id>"], "sex": true}]'));
  assert.deepEqual(
    story.chapter.nodes.map((node) => node.sex ?? false),
    [false, true, false, false, false, false, false],
  );
  // Node 1 is the lookahead after node 0 and the player's request after it (written once); node 2 is node 1's lookahead.
  assert.deepEqual(story.writers, [
    [0, "conn-text"],
    [1, "conn-sex"],
    [2, "conn-text"],
  ]);
  // The mark stays on the server: neither the plan's view nor a scene's carries it.
  for (const reply of [story.planned, ...story.served]) assert.ok(!JSON.stringify(reply.body).includes('"sex"'));

  // A Rewrite of the marked scene goes to its connection too, and a provider failure there names it.
  story.said.fail = true;
  const refused = await story.t.call(
    "POST",
    "/runs/:run/chapters/:key/beats/:i",
    { rewrite: true },
    { key: "main-1", i: "1" },
  );
  assert.equal(refused.status, 502, JSON.stringify(refused.body));
  assert.deepEqual(refused.body.provider, { job: "sex", connectionId: "conn-sex", reason: "No credit left" });
  // A refusal there names its job too, so Switch connection changes Sex scenes, not Story.
  story.said.fail = false;
  story.said.refuse = true;
  const declined = await story.t.call(
    "POST",
    "/runs/:run/chapters/:key/beats/:i",
    { rewrite: true },
    { key: "main-1", i: "1" },
  );
  assert.equal(declined.status, 422, JSON.stringify(declined.body));
  assert.equal(declined.body.code, "declined");
  assert.equal(declined.body.job, "sex");
  story.said.refuse = false;

  // Every planner marks Explicit scenes independently of the connection.
  const run = (await readRun(story.t.store, story.t.runId))!;
  const kai = run.units.find((unit) => unit.id === KAI)!;
  const planners = (world: typeof run.world) => {
    const input = { world, player: run.player, units: run.units, state: run.state, li: KAI, memory: "" };
    const own = { world, player: run.player, unit: kai, state: run.state, memory: "" };
    return {
      route: routePlanMessages({ ...input, stage: 2 }),
      repair: repairPlanMessages({ ...input, grievance: { id: "g1", text: "The lamp was left dark.", by: "li" } }),
      date: datePlanMessages({ ...own, place: "observatory", makeItRight: null }),
      characterStory: storyPlanMessages({ ...own, item: { title: "Rain", premise: "A quiet night." } }),
      extraStory: prestigePlanMessages({ ...own, n: 1, earlier: [] }),
      bondStory: bondPlanMessages({ ...own, rank: BOND_RANKS[0]!, reveal: "He kept the letter." }),
    };
  };
  const on = planners(run.world);
  const off = planners({ ...run.world, sexScenes: false });
  for (const [name, messages] of Object.entries(on)) {
    const text = systemOf(messages);
    assert.ok(text.includes(` ${SEX_RULE}`) && text.includes(', "sex": true}'), `${name} asks for the mark`);
    const without = systemOf(off[name as keyof typeof off]);
    assert.equal(without, text, name);
  }

  // With the handoff off, a private cue for Story replaces the routing mark.
  const date = (sex: boolean) =>
    normalizeDatePlanReply(
      {
        title: "Stars",
        place: "The observatory",
        goesWrong: false,
        beats: [{ guide: "They arrive." }, { guide: "They stay the night.", sex: true }, { guide: "Dawn." }],
        keepsake: { brief: "The dome at dawn." },
      },
      { world: run.world, liState: run.state.lis[KAI]!, sex },
    );
  const plannedDate = date(false);
  assert.ok(typeof plannedDate !== "string");
  const { intimate, ...common } = plannedDate;
  assert.deepEqual(intimate, [1]);
  assert.deepEqual(date(true), { ...common, sex: [1] });
  assert.equal((date(false) as { sex?: number[] }).sex, undefined);
  const side = (sex: boolean) =>
    sideStoryNodes(
      {
        tags: [],
        nodes: [
          { kind: "beat", guide: "Rain on the roof.", cast: [KAI] },
          { kind: "beat", guide: "They stop talking.", cast: [KAI], sex: true },
          { kind: "beat", guide: "Morning.", cast: [KAI] },
        ],
      },
      { units: run.units, state: run.state, world: run.world, li: KAI, sex },
    );
  const marks = (sex: boolean) => {
    const result = side(sex);
    assert.ok(typeof result !== "string", String(result));
    return result.nodes.map((node) => node.sex ?? false);
  };
  assert.deepEqual(marks(true), [false, true, false]);
  assert.deepEqual(marks(false), [false, false, false]);
});

test("a Moment carries its own premise into narration without requesting another illustration", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const unit = input.units[0]!;
  const at = "2026-01-05T00:00:00.000Z";
  const item = {
    kind: "moment4" as const,
    id: "memories-0-a1",
    banner: "memories-0",
    li: unit.id,
    title: "Rain",
    premise: "They spend the night together.",
    sex: true as const,
    createdAt: at,
    art: null,
    story: null,
  };
  const make = (world: typeof input.world, card = item) => singleStoryChapter(card, unit, at, world)!;
  const chapter = make(input.world);
  const node = chapter.nodes[0]!;
  assert.equal(node.intimate, true);
  assert.equal(node.sex, undefined);
  const task = (world: typeof input.world, current = chapter) =>
    beatMessages({ ...input, world, chapter: current, node: current.nodes[0]!, memory: "", storySoFar: [] }).at(-1)!
      .content;
  assert.match(task(input.world), /The plan calls for sex/);
  const other = { ...input.world, sexScenes: true, connections: { ...input.world.connections, sex: "other" } };
  const routed = make(other).nodes[0]!;
  assert.equal(routed.sex, true);
  assert.equal(nodeCgOpen({ images: { ...other.images, connectionId: "art" } }, routed), false);
  for (const heat of ["sfw", "fade"] as const) {
    const lower = { ...other, content: stored(heat, "angst") };
    assert.equal(make(lower).nodes[0]!.sex, undefined);
    assert.doesNotMatch(task(lower), /The plan calls for sex/);
  }
  const ordinary = singleStoryChapter({ ...item, sex: undefined }, unit, at, other)!;
  assert.equal(ordinary.nodes[0]!.sex, undefined);
  assert.doesNotMatch(task(other, ordinary), /The plan calls for sex/);
  assert.match(task(other, ordinary), /event this Moment promises/);
  assert.doesNotMatch(task(other, { ...ordinary, key: "story-his-wardrobe-0-f" }), /event this Moment promises/);
});

test("Date and Memory writers treat Allow as permission and keep the player's decisions", () => {
  const content = stored("explicit", "dark", { "dubious-consent": "allow", "non-consent": "veil" });
  content.custom = [{ text: "spiders", level: "line" }];
  const input = storyInputs(content);
  const own = { ...input, unit: input.units[0]!, memory: "" };
  const premise = "They both choose to dance.";
  const item = { title: "Rain", premise };
  const date = { ...own, place: "cafe" as const, makeItRight: null };
  const pulled = { ...item, placeName: "The old café", placeTags: "café", scenes: 3 };
  const plans = [
    datePlanMessages({ ...date, planned: premise }),
    datePlanMessages({ ...date, pulled }),
    storyPlanMessages({ ...own, item }),
  ];
  const node = { ...cgNode(), guide: premise };
  const scenes = ["date-1", "story-memories-0-f", "story-welcome-1-f"].map((key) =>
    beatMessages({
      ...own,
      chapter: {
        kind: key.startsWith("date-") ? "date" : "story",
        key,
        title: item.title,
        li: KAI,
        lead: KAI,
        nodes: [node],
      },
      node,
      storySoFar: ["[Canonical player choice by Ines: Just a dance.]"],
    }),
  );
  for (const messages of [...plans, ...scenes]) {
    const prompt = systemOf(messages);
    assert.match(prompt, /Allow is permission, never a request/);
    assert.match(prompt, /Keep consensual scenes consensual/);
    assert.match(prompt, /Allowed on the page [^\n]*dubious consent/);
    assert.match(prompt, /Veils [^\n]*non-consent/);
    assert.match(prompt, /Lines [^\n]*spiders/);
    assert.match(prompt, /The player can always stop with Ease off/);
    assert.doesNotMatch(prompt, /The player agreed to this scenario|a planner may plan it|never asks permission/);
  }
  for (const messages of plans) {
    assert.match(systemOf(messages), /When the premise or the player's choices call for an allowed element/);
    assert.match(systemOf(messages), /Leave the scene itself to the narrator/);
  }
  for (const messages of scenes) {
    assert.match(systemOf(messages), /Follow the scene guide and the player's decisions/);
    assert.doesNotMatch(systemOf(messages), /put it in that node|keep it in the plan|arc's purpose/);
    assert.ok(messages.some(({ content }) => content.includes("Just a dance.")));
  }
});

test("a promised Memory scene must survive planning unless a supplied limit rules it out", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const unit = input.units[0]!;
  const story = { ...input, unit, memory: "", item: { title: "Rain", premise: "A first night.", sex: true as const } };
  assert.match(systemOf(storyPlanMessages(story)), /This Memory promises/);
  const memory =
    "They saw the sea.\n[Canonical player choice by Ines: Wait until shore.]\nInes: Poczekajmy.\nKai: Yes.\n[Canonical player choice by Ines: Answered in their own words.]\nInes: Not tonight.";
  const premiseLimits = planBoundaries(
    input.world,
    input.player,
    [{ ...unit, bible: { ...unit.bible!, redLines: ["no intimacy at sea"] } }],
    memory,
  );
  const context = { ...input, key: "story-memories-0-f", li: unit.id, premiseLimits };
  const plan = {
    title: "Rain",
    tags: [],
    summary: "A long night.",
    voicedLine: "Stay.",
    ledger: { relationship: [], conflict: [], offscreen: [] },
    nodes: ["They arrive.", "A long night.", "Dawn."].map((guide) => ({
      kind: "beat" as const,
      guide,
      cast: [unit.id],
    })),
  };
  assert.match(String(normalizeStoryPlan(plan, context)), /sex: true/);
  for (const limited of ["fabricated", "They saw the sea.", "sea", "Kai: Yes.", "Answered in their own words."]) {
    assert.equal(typeof normalizeStoryPlan({ ...plan, limited }, context), "string", limited);
  }
  for (const limited of ["Wait until shore.", "Poczekajmy.", "Not tonight."]) {
    assert.equal(typeof normalizeStoryPlan({ ...plan, limited }, context), "object", limited);
  }
  const limited = normalizeStoryPlan({ ...plan, limited: "no intimacy at sea" }, context);
  assert.ok(typeof limited !== "string" && !("limited" in limited));
  const marked = { ...plan, nodes: plan.nodes.map((node, i) => ({ ...node, sex: i === 1 })) };
  assert.match(String(normalizeStoryPlan({ ...marked, limited: "no intimacy at sea" }, context)), /cannot also mark/);
  const result = normalizeStoryPlan(marked, context);
  assert.ok(typeof result !== "string" && result.nodes[1]!.intimate);
  const handedOff = normalizeStoryPlan(marked, { ...context, sex: true });
  assert.ok(typeof handedOff !== "string" && handedOff.nodes[1]!.sex);
  assert.equal(nodeCgOpen({ images: { ...input.world.images, connectionId: "art" } }, handedOff.nodes[1]!), false);
  assert.equal(typeof normalizeStoryPlan(plan, { ...context, premiseLimits: undefined }), "object");
});

test("an unmarked reply to an Explicit scene gets one repair, a player limit gets none", async () => {
  const settings = stored("explicit", "dark");
  settings.custom = [{ text: "first night at the quay", level: "veil" }];
  const story = await sexScenesStory("r-intended-aaaaaa", settings, { sexScenes: false });
  const rewrite = () =>
    story.t.call("POST", "/runs/:run/chapters/:key/beats/:i", { rewrite: true }, { key: "main-1", i: "1" });
  story.said.skip = true;
  const before = story.t.calls.length;
  const skipped = await rewrite();
  assert.equal(skipped.status, 502);
  assert.equal(story.t.calls.length - before, 2);
  assert.match(story.t.calls.at(-1)!.messages.at(-1)!.content, /at least two segments/);
  story.said.limited = true;
  const after = story.t.calls.length;
  const limited = await rewrite();
  assert.equal(limited.status, 200, JSON.stringify(limited.body));
  assert.equal(story.t.calls.length - after, 1);
  assert.doesNotMatch(JSON.stringify(limited.body), /"limited"|"intimate"/);
});

test("a changed plan can quote the protagonist and small memories the narrator sees", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const node = { ...cgNode(), intimate: true as const };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const about = "Never on the first date.";
  const boundary = "No touching in public.";
  const pool = "Ines asked Kai to wait until spring.";
  for (const profile of [undefined, fakePlayerBible({ description: boundary })]) {
    const player = { ...input.player, about, bible: profile };
    const scene = { ...input, player, chapter, node, storySoFar: [], memory: "", pool };
    const prompt = systemOf(beatMessages(scene));
    const context = { ...input, node, last: true, explicitSources: sceneBoundaries(scene) };
    for (const limited of [about, boundary, pool, "They agreed to wait until summer."]) {
      const expected = limited === pool || limited === (profile ? boundary : about);
      assert.equal(prompt.includes(limited), expected, limited);
      const result = normalizeBeatReply(beatReply({ limited }) as never, context);
      assert.equal(typeof result !== "string", expected, limited);
    }
  }
});

test("a narrator can quote a whole labeled field from the active persona or bible", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const node = { ...cgNode(), intimate: true as const };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const about = "A quiet person.\nPersonality: Slow to trust.\nAppearance: Always wears gloves.";
  const profile = fakePlayerBible({
    personality: "Shy and guarded",
    fears: ["deep water", "crowds"],
    goal: "Wait until marriage.",
    love: {
      gives: "letters only",
      wants: "privacy, always",
      whenDrawn: "asks for time",
      whenHurt: "needs space",
      inConflict: "keeps their distance",
    },
  });
  for (const bible of [undefined, profile]) {
    const goal = "Take things slowly.";
    const player = { ...input.player, goal, about, bible };
    const scene = { ...input, player, chapter, node, storySoFar: [], memory: "" };
    const prompt = systemOf(beatMessages(scene));
    const context = { ...input, node, last: true, explicitSources: sceneBoundaries(scene) };
    const personaLines = [
      "Personality: Slow to trust.",
      "Appearance: Always wears gloves.",
      `Their own goal: ${goal}`,
      goal,
    ];
    const bibleLines = [
      "Personality: Shy and guarded",
      "Fears: deep water; crowds",
      "In love: shows it through letters only; wants privacy, always; around someone they want, asks for time; when hurt, needs space; in a fight, keeps their distance",
      "Their own goal: Wait until marriage.",
      profile.goal,
      ...Object.values(profile.love),
    ];
    for (const limited of [...personaLines, ...bibleLines]) {
      const shown = (bible ? bibleLines : personaLines).includes(limited);
      assert.equal(prompt.includes(limited), shown, limited);
      assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context) !== "string", shown, limited);
    }
    const bare = bible ? "deep water" : "Slow to trust.";
    assert.equal(typeof normalizeBeatReply(beatReply({ limited: bare }) as never, context), "object");
    for (const limited of [
      "Fears: deep water",
      "Backstory: Slow to trust.",
      "Rule: Shy and guarded",
      "guarded",
      "until marriage",
      "things slowly",
      "privacy always",
      "In love: shows it through letters only",
      "Age: 27",
      profile.voice.register,
      profile.look.identityLine,
    ]) {
      assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "string", limited);
    }
  }
});

test("a scene can honour a short decision in context without accepting unrelated narration", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const node = { ...cgNode(), intimate: true as const };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const scene = {
    ...input,
    chapter,
    node,
    player: { ...input.player, name: "Ines", bible: undefined, about: "Never on the pier." },
    storySoFar: ["A neutral line.\n[Canonical player choice by Ines: Answered in their own words.]\nInes: Nie dziś!"],
    memory: "[Canonical player choice by Ines: Wait.]\nKai: Yes.",
    pool: "RECALLED MEMORIES (each title says who knows it)\n# Recalled memory: old title\nNot tonight...\n\n# Recalled memory: new title\nWait until spring.",
  };
  const context = { ...input, node, last: true, explicitSources: sceneBoundaries(scene) };
  const cut = beatReply({ limited: EASE_OFF_MARKER }) as never;
  assert.equal(typeof normalizeBeatReply(cut, context), "string");
  const explicitSources = sceneBoundaries({ ...scene, storySoFar: [`The light dims.\n${EASE_OFF_MARKER}`] });
  assert.equal(typeof normalizeBeatReply(cut, { ...context, explicitSources }), "object");
  for (const limited of [
    "„NIE   DZIŚ”",
    "Wait.",
    "Not tonight.",
    "Not tonight",
    "Wait…!!",
    "Wait until spring.",
    "Never on the pier.",
  ]) {
    assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "object", limited);
  }
  for (const limited of [
    "Nie",
    "Nie dziś?",
    "Not tonight?...",
    ".",
    "A neutral line.",
    "Kai: Yes.",
    "old title",
    "on the pier.",
    "Answered in their own words.",
  ]) {
    assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "string", limited);
  }
});

test("the scene and planner recognise recorded action text and the labels of both climax moves", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const node = { ...cgNode(), intimate: true as const };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const memory = [
    "[Canonical player stance by Ines, round 1 of the confrontation: yield: Wait until morning.]",
    "Ines: Tomorrow.",
    "[Canonical player answer by Ines, round 2 of the closer: ask: I have a rule: ask me first.]",
    "Kai: Let's stay.",
    "[Canonical player choice by Ines: A condition: stay here.]",
    "Ines: No.",
    "[Canonical player choice by Ines: Answered in their own words.]",
    "You set a rule: not tonight.",
  ].join("\n");
  const player = { ...input.player, name: "Ines" };
  const scene = { ...input, player, chapter, node, storySoFar: [], memory };
  const choices = planBoundaries(input.world, player, input.units, memory);
  const context = { ...input, node, last: true, explicitSources: sceneBoundaries(scene) };
  for (const limited of [
    "Wait until morning.",
    "I have a rule: ask me first.",
    "A condition: stay here.",
    "You set a rule: not tonight.",
    "No.",
  ]) {
    assert.ok(choices.includes(limited), limited);
    assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "object", limited);
  }
  for (const limited of ["Kai: Let's stay.", "yield: Wait until morning.", "ask me first.", "not tonight."]) {
    assert.ok(!choices.includes(limited), limited);
    assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "string", limited);
  }
});

test("a summary can carry a complete decision without turning a chapter title or fragment into one", () => {
  const input = storyInputs(stored("explicit", "dark"));
  const node = { ...cgNode(), intimate: true as const };
  const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
  const decision = "Ines decided to wait until spring before becoming intimate with Kai.";
  const memory = `# Recent canon summary: By the sea\nThey met in winter. ${decision} They went home.\n\n# Canon in full: Dawn\nA lantern swings.\n\n# Canon to date\nInes poprosiła o czas.`;
  const recalls = "# Last Character Story, by its summary: Fog\nShe chose to wait.";
  const context = {
    ...input,
    node,
    last: true,
    explicitSources: sceneBoundaries({ ...input, chapter, node, storySoFar: [], memory, recalls }),
  };
  for (const limited of [decision, "Ines poprosiła o czas.", "She chose to wait."]) {
    assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "object", limited);
  }
  for (const limited of ["By the sea", "A lantern swings.", "Ines decided to wait", "until spring", "Fog"]) {
    assert.equal(typeof normalizeBeatReply(beatReply({ limited }) as never, context), "string", limited);
  }
});

test("a saved cue never raises Heat or moves an ordinary scene into Explicit", () => {
  for (const heat of HEATS) {
    const input = storyInputs(stored(heat, "dark"));
    for (const mark of [{ sex: true as const }, { intimate: true as const }, {}]) {
      const node = { ...cgNode(), ...mark };
      const chapter = { kind: "main" as const, number: 2, title: "Rain", lead: KAI, foil: MIR, nodes: [node] };
      const prompt = beatMessages({ ...input, chapter, node, storySoFar: [], memory: "" });
      assert.equal(
        prompt.at(-1)!.content.includes("The plan calls for sex between adults here."),
        heat === "explicit" && !!(node.sex || node.intimate),
      );
      assert.doesNotMatch(systemOf(prompt), /The plan calls for sex between adults here/);
    }
  }
});
