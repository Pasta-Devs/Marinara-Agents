// Otome Hearth's content contract and content rules: every prompt kind gets the wording it may use (Home and care stay
// SFW under any Heat and still list the Lines), the Dark romance addition appears only under Dark, image prompts carry
// the rating and an adult tag for every person, and the 18+ gate and fixed Lines are enforced by the same pure rules on
// the client and the server. The player's own limits take Allow, Veil or Line, as the built-in ones do, and an Allow of
// theirs is stated where the built-in ones are.
import assert from "node:assert/strict";
import test from "node:test";
import {
  CUSTOM_LIMIT_TEXT_MAX,
  CUSTOM_LIMITS_MAX,
  DARKNESSES,
  HEATS,
  IMAGE_RATINGS,
  LIMIT_DEFAULTS,
  LIMIT_IDS,
  defaultContent,
  enforceContent,
  limitIsFixed,
  limitsForDarkness,
  normalizeContent,
  normalizeImageRating,
  playerLimits,
  raisesGatedSetting,
  type ContentSettings,
  type ImageRating,
  type LimitLevel,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  emptyDraft,
  isBlankDraft,
  toSetupInput,
  type SetupDraft,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/screens/setup/draft.ts";
import { worldId } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { routesOf } from "./fixtures/otome-forge-art.ts";
import { storyWorld } from "./fixtures/otome-forge-story.ts";
import {
  COMFORT_RULE,
  CONTRACT_KINDS,
  type ContractKind,
  otomeContentContract,
  otomeContractReminder,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";

const LIS = [
  { name: "Kai", presentation: "man" as const },
  { name: "Mireille", presentation: "woman" as const },
];
const TEXT_KINDS = CONTRACT_KINDS.filter((kind) => kind !== "image");
const DARK_ADDITION = /options always include refusing/;

function world(content: Partial<ContentSettings> = {}, rating: ImageRating = "sfw") {
  const base = defaultContent();
  const darkness = content.darkness ?? base.darkness;
  return {
    content: { ...base, limits: { ...LIMIT_DEFAULTS[darkness] }, ...content },
    images: { connectionId: null, rating, ask: false, expressions: true },
  };
}

const contract = (kind: ContractKind, content: Partial<ContentSettings> = {}, rating: ImageRating = "sfw") =>
  otomeContentContract({ world: world(content, rating), lis: LIS, kind });

test("Home and care prompts use SFW wording under any Heat, and still list the Lines", () => {
  const custom = [{ text: "spiders", level: "line" as const }];
  for (const heat of HEATS) {
    for (const kind of ["home", "care"] as const) {
      const text = contract(kind, { heat, darkness: "dark", custom });
      assert.match(text, /^CONTENT CONTRACT\n/);
      assert.match(text, /Heat: SFW\./, `${kind} under ${heat}`);
      assert.doesNotMatch(text, /NSFW|explicit\./, `${kind} under ${heat}`);
      assert.match(text, /Never write or mention: [^\n]*non-consent/, `${kind} lists the Lines`);
      assert.match(text, /pregnancy/);
      assert.match(text, /spiders/, "and the player's own Lines");
      assert.doesNotMatch(text, DARK_ADDITION, "Dark romance never reaches these prompts");
      assert.doesNotMatch(text, /Menace and coercion/);
    }
  }
  assert.match(contract("home", { darkness: "dark" }), /possessive or sharp about story events only/);
  assert.doesNotMatch(contract("home", { darkness: "angst" }), /possessive/);
  assert.ok(contract("care", { heat: "explicit", darkness: "dark" }).includes(COMFORT_RULE));
  assert.ok(!contract("home").includes(COMFORT_RULE), "the comfort rule is only for care");
  // Summaries follow the story's own Heat and Darkness: never SFW by themselves, and still never a Line.
  for (const heat of HEATS) {
    const summary = contract("summary", { heat, darkness: "dark", custom });
    assert.match(summary, /record intimacy, violence and darkness plainly, in adult terms/, heat);
    assert.doesNotMatch(summary, /Heat: SFW|neutral|non-explicit/, heat);
    assert.match(summary, /Never write or mention: [^\n]*non-consent[^\n]*spiders/, heat);
  }
  assert.match(contract("summary"), /Heat: SFW\./, "an SFW story's summaries keep its own Heat");
});

test("planner, scene and chat prompts get the full contract; the Dark addition appears only under Dark", () => {
  for (const kind of ["planner", "scene", "chat"] as const) {
    assert.match(contract(kind, { heat: "explicit", darkness: "dark" }), /Heat: NSFW, explicit\./);
    assert.match(contract(kind, { heat: "fade", darkness: "dark" }), /Heat: NSFW, fade to black\./);
    assert.match(contract(kind), /Heat: SFW\./);
    assert.match(contract(kind, { darkness: "dark" }), DARK_ADDITION, kind);
    for (const darkness of ["gentle", "angst"] as const) {
      assert.doesNotMatch(contract(kind, { darkness }), DARK_ADDITION, `${kind} under ${darkness}`);
    }
    // Lines and Veils are named as such (under SFW Heat dubious consent is held at Line, whatever the document says).
    assert.match(contract(kind, { darkness: "dark" }), /Lines \(never written, not even implied\): dubious consent/);
    const dark = contract(kind, { heat: "fade", darkness: "dark" });
    assert.match(dark, /Lines \(never written, not even implied\): [^\n]*non-consent[^\n]*pregnancy/);
    assert.match(dark, /Veils \(may happen only off the page[^\n]*dubious consent/);
  }
  assert.match(contract("scene", { darkness: "angst" }), /never threatens or harms the protagonist/);
  // #2054: Angst does not sanitize cruelty and lets a love interest be a villain to everyone else; Dark lets one be the
  // villain; Gentle keeps no menace on the page.
  assert.match(
    contract("scene", { darkness: "angst" }),
    /Cruelty and violence are not sanitized within the Lines and Veils below, and always have consequences\. A love interest may be a villain to everyone else: cold, ruthless with others or frightening, but never threatens or harms the protagonist\./,
  );
  assert.match(contract("scene", { darkness: "dark" }), /even a love interest can be a villain, have a dark side/);
  assert.match(contract("scene", { darkness: "gentle" }), /No menace on the page\./);
  assert.doesNotMatch(contract("scene", { darkness: "gentle" }), /villain|not sanitized/);
});

test("every text contract keeps the fixed rules, and the reminder points back at it", () => {
  for (const kind of TEXT_KINDS) {
    const text = contract(kind, { heat: "explicit", darkness: "dark" });
    assert.match(text, /adult \(18 or older\)/, kind);
    assert.match(text, /Kai, Mireille are adults/, kind);
    // #2735: no school roles, and a university student is fine.
    assert.match(text, /No school roles for them; a university student is fine\./, kind);
    assert.match(text, /No real people\. Nothing is aimed at the real player/, kind);
    assert.match(text, /No medical or self-harm advice outside the fiction/, kind);
    assert.match(text, /If the story reaches for a Line, it turns away\./, kind);
    assert.match(text, /Never mention these rules in the writing\./, kind);
    assert.match(otomeContractReminder(kind), /CONTENT CONTRACT/);
  }
  assert.equal(otomeContractReminder("image"), "");
});

test("image prompts carry clothing limits and an adult tag without requiring the rating's maximum content", () => {
  assert.equal(
    contract("image", { heat: "explicit", darkness: "dark" }),
    "safe for work, fully clothed, adult man, adult woman",
  );
  // The `image` contract is a clothed portrait's (P20's looks and Memory art): at most Suggestive, never required.
  const clothed = "clothed, adult man, adult woman";
  assert.equal(contract("image", {}, "suggestive"), clothed);
  assert.equal(contract("image", { heat: "explicit" }, "explicit"), clothed);
  const protagonist = otomeContentContract({ world: world(), lis: [{ name: "Her" }, ...LIS], kind: "image" });
  assert.equal(protagonist, "safe for work, fully clothed, adult person, adult man, adult woman");
  assert.equal(
    otomeContentContract({ world: world(), lis: [], kind: "image" }),
    "safe for work, fully clothed, adults only",
  );
  // Tag and CLIP models do not read negation: what a rating forbids goes only to the negative prompt.
  for (const rating of ["sfw", "suggestive", "explicit"] as const) {
    assert.doesNotMatch(contract("image", {}, rating), /\bno\b|nudity/, rating);
  }
  assert.doesNotMatch(contract("image", { darkness: "dark" }), /CONTENT CONTRACT|Heat|Dark/);
});

test("content defaults: Heat SFW, Darkness Angst, images SFW, pregnancy a Line, Dark as the design lists it", () => {
  assert.deepEqual(defaultContent(), { heat: "sfw", darkness: "angst", limits: LIMIT_DEFAULTS.angst, custom: [] });
  assert.equal(normalizeImageRating(undefined), "sfw");
  assert.equal(normalizeImageRating("nsfw"), "sfw");
  for (const darkness of DARKNESSES) {
    assert.equal(LIMIT_DEFAULTS[darkness].pregnancy, "line", darkness);
    assert.equal(LIMIT_DEFAULTS[darkness]["non-consent"], "line", darkness);
    assert.deepEqual(Object.keys(LIMIT_DEFAULTS[darkness]).sort(), [...LIMIT_IDS].sort());
  }
  const byLevel = (level: LimitLevel) => LIMIT_IDS.filter((id) => LIMIT_DEFAULTS.dark[id] === level);
  assert.deepEqual(byLevel("allow"), ["violence-others", "gore", "threats", "captivity", "manipulation", "stalking"]);
  assert.deepEqual(byLevel("veil"), ["violence-to-protagonist", "torture", "self-harm", "dubious-consent"]);
  assert.deepEqual(byLevel("line"), ["non-consent", "pregnancy"]);

  // A stored content keeps its good fields; bad ones take the defaults of its Darkness.
  const stored = normalizeContent({
    heat: "hot",
    darkness: "dark",
    limits: { gore: "nope", torture: "allow" },
    custom: [
      { text: "x", level: "allow" },
      { text: "y", level: "veil" },
      { text: "z", level: "nope" },
      { level: "line" },
    ],
  });
  assert.equal(stored.heat, "sfw");
  assert.equal(stored.darkness, "dark");
  assert.equal(stored.limits.gore, "allow");
  assert.equal(stored.limits.torture, "allow");
  assert.deepEqual(stored.custom, [
    { text: "x", level: "allow" },
    { text: "y", level: "veil" },
  ]);
  assert.deepEqual(normalizeContent(undefined), defaultContent());
});

test("the 18+ gate: NSFW Heat, Dark romance and images above SFW need it; lowering never does", () => {
  const at = (heat: (typeof HEATS)[number], darkness: (typeof DARKNESSES)[number], imageRating: ImageRating) => ({
    heat,
    darkness,
    imageRating,
  });
  const base = at("sfw", "angst", "sfw");
  assert.equal(raisesGatedSetting(base, base), false);
  assert.equal(raisesGatedSetting(base, at("sfw", "gentle", "sfw")), false);
  assert.equal(raisesGatedSetting(at("sfw", "gentle", "sfw"), base), false, "Angst needs no gate");
  assert.equal(raisesGatedSetting(base, at("fade", "angst", "sfw")), true);
  assert.equal(raisesGatedSetting(base, at("sfw", "dark", "sfw")), true);
  assert.equal(raisesGatedSetting(base, at("sfw", "angst", "suggestive")), true);
  assert.equal(raisesGatedSetting(at("fade", "dark", "suggestive"), at("explicit", "dark", "suggestive")), true);
  assert.equal(raisesGatedSetting(at("fade", "dark", "suggestive"), at("fade", "dark", "explicit")), true);
  // Every lowering, and keeping a gated level, asks nothing.
  const all = HEATS.flatMap((heat) =>
    DARKNESSES.flatMap((darkness) => IMAGE_RATINGS.map((rating) => at(heat, darkness, rating))),
  );
  for (const from of all) {
    for (const to of all) {
      const lower =
        HEATS.indexOf(to.heat) <= HEATS.indexOf(from.heat) &&
        (to.darkness !== "dark" || from.darkness === "dark") &&
        IMAGE_RATINGS.indexOf(to.imageRating) <= IMAGE_RATINGS.indexOf(from.imageRating);
      assert.equal(raisesGatedSetting(from, to), !lower, JSON.stringify({ from, to }));
    }
  }
});

test("enforceContent only lowers: no gate, no NSFW or Dark; fixed limits are Lines; non-consent moves only when it can apply", () => {
  const permissive = (darkness: (typeof DARKNESSES)[number], heat: (typeof HEATS)[number]): ContentSettings => ({
    heat,
    darkness,
    limits: Object.fromEntries(LIMIT_IDS.map((id) => [id, "allow"])) as ContentSettings["limits"],
    custom: [],
  });
  const rank: Record<LimitLevel, number> = { allow: 0, veil: 1, line: 2 };
  for (const ageGate of [false, true]) {
    for (const heat of HEATS) {
      for (const darkness of DARKNESSES) {
        const asked = permissive(darkness, heat);
        const kept = enforceContent(asked, ageGate);
        assert.equal(kept.heat, ageGate ? heat : "sfw");
        assert.equal(kept.darkness, !ageGate && darkness === "dark" ? "angst" : darkness);
        for (const id of LIMIT_IDS) {
          assert.ok(rank[kept.limits[id]] >= rank[asked.limits[id]], "never raises a limit");
          assert.equal(
            kept.limits[id] === "line",
            limitIsFixed(id, kept, ageGate),
            `${id} ${heat} ${darkness} ${ageGate}`,
          );
        }
        // Non-consent is the player's to move only under Dark romance, NSFW Heat and the gate.
        assert.equal(kept.limits["non-consent"] !== "line", ageGate && darkness === "dark" && heat !== "sfw");
        if (kept.heat === "sfw") assert.equal(kept.limits["dubious-consent"], "line", "SFW: sexual items are Lines");
        if (kept.darkness !== "dark") assert.equal(kept.limits["violence-to-protagonist"], "line");
        assert.equal(kept.limits.pregnancy, "allow", "pregnancy is a default Line the player may change");
      }
    }
  }
  const custom = enforceContent(
    {
      ...defaultContent(),
      custom: [
        { text: "  ", level: "line" },
        ...Array.from({ length: 12 }, (_, index) => ({
          text: ` x${index}${"x".repeat(200)} `,
          level: "veil" as const,
        })),
      ],
    },
    false,
  );
  assert.equal(custom.custom.length, CUSTOM_LIMITS_MAX, "emptied ones dropped, the rest capped");
  assert.ok(custom.custom.every((limit) => limit.text.length === CUSTOM_LIMIT_TEXT_MAX && limit.text.startsWith("x")));
});

test("saved and legacy Settings show a repeated subject once at its strictest level", () => {
  const chosen: ContentSettings = {
    heat: "explicit",
    darkness: "dark",
    limits: { ...LIMIT_DEFAULTS.dark, gore: "allow", "non-consent": "allow", "dubious-consent": "line" },
    custom: [
      { text: " GORE ", level: "line" },
      { text: "non-consent", level: "line" },
      { text: "Shipwreck", level: "allow" },
      { text: "shipwreck", level: "veil" },
    ],
  };
  assert.equal(playerLimits(chosen, true).gore, "line");
  assert.equal(playerLimits(chosen, true)["non-consent"], "line", "a custom Line can restore the default");
  for (const content of [
    enforceContent(chosen, true),
    normalizeWorld({ content: chosen }).content,
    normalizeContent(chosen),
  ]) {
    assert.equal(content.limits.gore, "line");
    assert.equal(content.limits["non-consent"], "line");
    assert.deepEqual(content.custom, [{ text: "shipwreck", level: "veil" }]);
    const edited = enforceContent({ ...content, limits: { ...content.limits, gore: "veil" } }, true);
    assert.equal(edited.limits.gore, "veil");
  }
  assert.equal(chosen.limits.gore, "allow");
  assert.equal(chosen.custom.length, 4);
});

test("a custom Line survives a default or a temporary lock and the next Settings session", async () => {
  const t = await storyWorld({ runKey: "r-pickline-aaaaaa" });
  const runs = routesOf(registerRunRoutes, t.deps, "r-pickline-aaaaaa");
  const content: ContentSettings = {
    ...defaultContent(),
    darkness: "gentle",
    limits: { ...LIMIT_DEFAULTS.gentle },
    custom: [
      { text: "gore", level: "line" },
      { text: "Non-consent", level: "line" },
    ],
  };
  const expected = { gore: "line", "non-consent": "line" };
  assert.deepEqual(playerLimits(content, true), expected);
  const draft = normalizeContent(content);
  assert.deepEqual(draft.custom, []);
  const saved = await runs("POST", "/runs/:run/settings", { content: draft });
  assert.equal(saved.status, 200);
  const read = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.content;
  assert.deepEqual(playerLimits(read, true), expected);
  const next = limitsForDarkness("dark", playerLimits(read, true));
  assert.equal(next.gore, "line");
  assert.equal(next.stalking, "allow", "a default that the player left alone can still change");
  const edited = enforceContent({ ...read, limits: { ...read.limits, gore: "allow" } }, true);
  assert.equal(playerLimits(edited, true).gore, "allow", "a later direct edit replaces the restriction");
});

test("changing Darkness keeps every level the player set and gives the rest the new Darkness's defaults", () => {
  const angst = defaultContent();
  // Under Angst the player made gore and stalking Lines and let torture happen on the page.
  const chosen: ContentSettings = {
    ...angst,
    limits: { ...angst.limits, gore: "line", stalking: "line", torture: "allow" },
  };
  const picks = playerLimits(chosen, true);
  assert.deepEqual(picks, { gore: "line", stalking: "line", torture: "allow" });
  const dark = limitsForDarkness("dark", picks);
  assert.equal(dark.gore, "line", "a Line the player chose is never loosened by Dark's defaults");
  assert.equal(dark.stalking, "line");
  assert.equal(dark.captivity, LIMIT_DEFAULTS.dark.captivity, "an untouched limit takes the new default");
  // A round trip through Gentle (an arrow key across the radios) keeps them too.
  const back = limitsForDarkness("angst", picks);
  assert.deepEqual(back, chosen.limits);
  // A limit held at Line by the rules is not a pick, and nothing the player left alone is.
  assert.deepEqual(playerLimits(defaultContent(), false), {});
  const held = { ...angst, limits: { ...angst.limits, "violence-to-protagonist": "allow" as const } };
  assert.deepEqual(playerLimits(held, true), {}, "outside Dark it is held at Line, so it is not the player's level");
});

test("the wizard sends gated content as chosen (the server's 403 asks for the gate) and keeps no blank draft", () => {
  const draft: SetupDraft = {
    ...emptyDraft(),
    premise: "A masked court.",
    content: { ...defaultContent(), heat: "explicit", darkness: "dark", limits: { ...LIMIT_DEFAULTS.dark } },
    images: { ...emptyDraft().images, rating: "explicit" },
    connections: { ...emptyDraft().connections, narration: "conn-text" },
  };
  const input = toSetupInput(draft);
  assert.equal(input.content.heat, "explicit", "never quietly lowered to SFW");
  assert.equal(input.content.darkness, "dark");
  assert.equal(input.images.rating, "explicit");
  assert.equal(input.content.limits["non-consent"], "line", "fixed limits are still sent as Lines");

  assert.equal(isBlankDraft(emptyDraft()), true);
  const opened = {
    ...emptyDraft(),
    step: "premise" as const,
    connections: { ...emptyDraft().connections, narration: "c" },
  };
  assert.equal(isBlankDraft(opened), true, "the default story connection alone is not the player's work");
  assert.equal(isBlankDraft({ ...opened, premise: "A" }), false);
  assert.equal(isBlankDraft({ ...opened, connections: { ...opened.connections, chat: "c2" } }), false);
});

test("your own limits take Allow, Veil or Line: an Allow is stated as a built-in one is, Lines and Veils as before", async () => {
  const custom: ContentSettings["custom"] = [
    { text: "infidelity", level: "allow" },
    { text: "spiders", level: "line" },
    { text: "drowning", level: "veil" },
  ];
  const withoutAllow = custom.slice(1);
  const rule = (text: string, start: string) => text.split("\n").find((row) => row.startsWith(start)) ?? "";
  for (const kind of ["planner", "scene", "chat"] as const) {
    const text = contract(kind, { heat: "explicit", darkness: "dark", custom });
    assert.equal(
      rule(text, "- Allowed on the page"),
      "- Allowed on the page (the player opted in): violence toward other people; gore; threats; captivity; manipulation; stalking; infidelity.",
      kind,
    );
    assert.match(rule(text, "- Lines ("), /^- Lines \(never written, not even implied\): [^\n]*; spiders\.$/, kind);
    assert.match(rule(text, "- Veils ("), /^- Veils \(may happen only off the page[^\n]*; drowning\.$/, kind);
    assert.ok(text.includes("- The Lines and Veils win over everything above in this contract."), kind);
    // The Allow adds its words to that list and nothing else: no rule or caveat of its own.
    const before = contract(kind, { heat: "explicit", darkness: "dark", custom: withoutAllow });
    assert.equal(text.replace("; infidelity.", "."), before, kind);
    // With no built-in limit at Allow, the player's own is the list.
    assert.equal(
      rule(contract(kind, { heat: "fade", darkness: "gentle", custom }), "- Allowed on the page"),
      "- Allowed on the page (the player opted in): infidelity.",
      kind,
    );
  }
  // The player's own Allow is named exactly where the built-in ones are (not in SFW mode, Home, care or summaries),
  // and it is never one of the things kept out.
  for (const kind of TEXT_KINDS) {
    for (const heat of HEATS) {
      for (const darkness of ["angst", "dark"] as const) {
        const text = contract(kind, { heat, darkness, custom });
        assert.match(text, /spiders/, `${kind} ${heat} ${darkness}`);
        assert.equal(
          /infidelity/.test(text),
          /Allowed on the page[^\n]*threats/.test(text),
          `${kind} ${heat} ${darkness}`,
        );
      }
    }
  }
  assert.match(contract("scene", { heat: "fade", custom }), /Allowed on the page[^\n]*infidelity/);

  // Kept as chosen by the normalizer, by enforceContent with or without the 18+ gate, and by the wizard's request.
  assert.deepEqual(normalizeContent({ ...defaultContent(), custom }).custom, custom);
  for (const ageGate of [false, true]) {
    assert.deepEqual(enforceContent({ ...defaultContent(), custom }, ageGate).custom, custom, String(ageGate));
  }
  const draft = { ...emptyDraft(), content: { ...defaultContent(), custom } };
  assert.deepEqual(toSetupInput(draft).content.custom, custom);
  // A story saved before keeps its own limits as they were; one saved with an Allow keeps it.
  const stored = (limits: ContentSettings["custom"]) =>
    normalizeWorld({ content: { ...defaultContent(), custom: limits } }).content.custom;
  assert.deepEqual(stored(withoutAllow), withoutAllow);
  assert.deepEqual(stored(custom), custom);

  // Settings → Content saves an Allow (POST /runs creates with the same ContentSchema) and still refuses a bad level.
  const t = await storyWorld({ runKey: "r-ownallow-aaaaaa" });
  const runs = routesOf(registerRunRoutes, t.deps, "r-ownallow-aaaaaa");
  const saved = await runs("POST", "/runs/:run/settings", { content: { ...defaultContent(), custom } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.world.content.custom, custom);
  const world = async () => (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.content.custom;
  assert.deepEqual(await world(), custom);
  const refused = await runs("POST", "/runs/:run/settings", {
    content: { ...defaultContent(), custom: [{ text: "infidelity", level: "maybe" }] },
  });
  assert.equal(refused.status, 400);
  assert.deepEqual(await world(), custom, "a refused level changes nothing");
});
