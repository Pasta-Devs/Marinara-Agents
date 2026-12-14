import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packageFileBuffer, RULESET_FILE_FORMAT, rulesetArtifactName } from "../package-file.mjs";
import {
  RULESET_ASSET_PATH,
  assertRulesetAssetDocument,
  assertRulesetCapabilityApiKept,
  assertRulesetStartingGear,
  assertRulesetCatalogs,
  assertRulesetPackageContract,
  assertRulesetReferences,
  isRulesetCatalogAssetPath,
  isRulesetPackage,
  rulesetCatalogAssetPaths,
} from "../ruleset-package-checks.mjs";
import { assertSpellSlots, evaluateSheet } from "../ruleset-5e-sheet.mjs";
import { buildStartingGear } from "../ruleset-5e-starting-gear.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const packageRoot = join(repoRoot, "packages/ruleset-5e-2014");
const shippedManifest = JSON.parse(await readFile(join(packageRoot, "manifest.json"), "utf8"));
const shippedAsset = await readFile(join(packageRoot, RULESET_ASSET_PATH), "utf8");
// The save-trait conditions, kept on stat blocks.
const SAVE_TRAITS = [
  "turn_resistance",
  "turn_defiance",
  "dark_devotion",
  "brave",
  "duergar_resilience",
  "sure_footed",
  "kraken_freedom",
];

// The package as committed must satisfy the contract.
assert.equal(isRulesetPackage(shippedManifest), true);
assert.equal(assertRulesetPackageContract(shippedManifest), true);
const shippedDocument = assertRulesetAssetDocument(shippedAsset, shippedManifest.id);
// The checks below read the shipped document with the six catalogs that shipped inline until 0.186.0
// inline again (filled in once their files are read): every check reads a catalog's entries alike
// from either place, so the view is the same rules, and its tests keep editing entries in place.
const parsedAsset = structuredClone(shippedDocument);
// An object without the keys a deepEqual written before them leaves out.
const without = (value, ...keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
assert.equal(typeof parsedAsset.id, "string");

// An ordinary agent package is left alone: the contract reports "not a ruleset"
// rather than demanding ruleset metadata of it.
assert.equal(
  assertRulesetPackageContract({
    id: "quest",
    kind: ["agent"],
    entrypoints: { agents: "agents.json" },
    permissions: [],
    files: [{ path: "agents.json", sha256: "a".repeat(64), bytes: 10 }],
  }),
  false,
);

function rulesetManifest(overrides = {}) {
  return {
    schemaVersion: 2,
    capabilityApi: { major: 1, minor: 20 },
    id: "ruleset-test",
    kind: ["ruleset"],
    entrypoints: {},
    contributions: { assets: { paths: [RULESET_ASSET_PATH] } },
    files: [{ path: RULESET_ASSET_PATH, sha256: "b".repeat(64), bytes: 12 }],
    permissions: [],
    restartRequired: false,
    ...overrides,
  };
}

// A ruleset kind mixed with another kind would take the data-only branch and skip the Agent contract.
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ kind: ["ruleset", "agent"] })),
  /must declare "ruleset" as its only kind/u,
);

// (a) A ruleset that also declares an Agent entrypoint.
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ entrypoints: { agents: "agents.json" } })),
  /must not declare the agents entrypoint/u,
);
// The same rejection covers runtime code, which a data-only package cannot ship.
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ entrypoints: { server: "server.mjs" } })),
  /must not declare the server entrypoint/u,
);
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ entrypoints: { client: "client.js" } })),
  /must not declare the client entrypoint/u,
);
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ entrypoints: { knowledge: "knowledge.json" } })),
  /must not declare the knowledge entrypoint/u,
);

// (b) A ruleset whose ruleset.json is not listed in the declared assets.
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ contributions: {} })),
  /does not list ruleset\.json in contributions\.assets\.paths/u,
);
// Listed as an asset but never declared in files[], so it ships with no hash.
assert.throws(
  () =>
    assertRulesetPackageContract(
      rulesetManifest({ files: [{ path: "other.json", sha256: "c".repeat(64), bytes: 4 }] }),
    ),
  /must declare ruleset\.json in manifest\.files/u,
);

// (c) A non-ruleset package that lists ruleset.json.
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ kind: ["agent"], entrypoints: { agents: "agents.json" } })),
  /declares the reserved ruleset\.json asset but is not kind "ruleset"/u,
);

// The remaining data-only guarantees.
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ permissions: ["storage"] })),
  /must declare no permissions/u,
);
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ restartRequired: true })),
  /restartRequired must be false/u,
);
assert.throws(
  () => assertRulesetPackageContract(rulesetManifest({ schemaVersion: 1 })),
  /must use capability package manifest v2/u,
);
assert.throws(() => assertRulesetAssetDocument("{ not json", "ruleset-test"), /is not valid JSON/u);
assert.throws(() => assertRulesetAssetDocument("[]", "ruleset-test"), /must be a JSON object/u);

// A ruleset package never declares a lower Capability API than the catalog already ships it with.
assert.doesNotThrow(() => assertRulesetCapabilityApiKept(rulesetManifest(), undefined));
assert.doesNotThrow(() => assertRulesetCapabilityApiKept(rulesetManifest(), { major: 1, minor: 20 }));
assert.doesNotThrow(() =>
  assertRulesetCapabilityApiKept(rulesetManifest({ capabilityApi: { major: 2, minor: 0 } }), { major: 1, minor: 813 }),
);
assert.throws(
  () => assertRulesetCapabilityApiKept(rulesetManifest(), { major: 1, minor: 21 }),
  /ruleset-test declares Capability API 1\.20, below the 1\.21 the catalog already ships it with/u,
);

// ── Catalogs ──
//
// A catalog is the second reserved asset family a ruleset package may ship. Its file must be the one
// the ruleset names, declared and hash-pinned, and every name given to an entry must be one it holds.

assert.equal(isRulesetCatalogAssetPath("catalogs/spells.json"), true);
assert.equal(isRulesetCatalogAssetPath("catalogs/Spells.json"), false);
assert.equal(isRulesetCatalogAssetPath("catalogs/nested/spells.json"), false);
assert.equal(isRulesetCatalogAssetPath(RULESET_ASSET_PATH), false);

// The package as committed must satisfy the catalog contract too, entries and all.
const shippedCatalogPaths = rulesetCatalogAssetPaths(shippedManifest);
const shippedCatalogSources = new Map();
for (const catalogPath of shippedCatalogPaths)
  shippedCatalogSources.set(catalogPath, await readFile(join(packageRoot, catalogPath), "utf8"));
// The made-up casters, which the checks listing the SRD's own creatures leave out.
const MADE_CASTER =
  /^(pyromancer|cryomancer|necromancer|enchanter|support-priest|battle-priest|nature-priest)-(novice|adept|veteran|master|legendary)$/u;
const srdCatalogSources = new Map(
  [...shippedCatalogSources].map(([path, text]) => [
    path,
    path === "catalogs/creatures.json"
      ? JSON.stringify({
          ...JSON.parse(text),
          entries: JSON.parse(text).entries.filter((entry) => !MADE_CASTER.test(entry.id)),
        })
      : text,
  ]),
);
const shippedSummaries = assertRulesetCatalogs(shippedManifest, shippedDocument, shippedCatalogSources);
const INLINE_UNTIL_0187 = ["classes", "backgrounds", "languages", "tools", "fighting_styles", "weapons"];
// Since 0.187.0 every catalog ships as its own file, so ruleset.json holds headers only.
assert.deepEqual(
  shippedDocument.catalogs.filter((catalog) => catalog.entries !== undefined).map((catalog) => catalog.id),
  [],
);
for (const catalog of parsedAsset.catalogs) {
  if (!INLINE_UNTIL_0187.includes(catalog.id)) continue;
  catalog.entries = JSON.parse(shippedCatalogSources.get(catalog.asset)).entries;
  delete catalog.asset;
}
assert.ok(shippedSummaries.length > 0, "the shipped ruleset must declare at least one catalog");
assertSpellSlots(parsedAsset);
// The pact slot level follows the warlock level, with what is typed by hand as a floor.
const pactLevel = (fields) =>
  evaluateSheet(parsedAsset, { abilities: {}, skills: {}, saves: {}, bonuses: {}, fields, lists: {} }).derived(
    "pact_slot_level_now",
  );
assert.deepEqual(
  [pactLevel({ level_warlock: 1 }), pactLevel({ level_warlock: 5 }), pactLevel({ level_warlock: 20 })],
  [1, 3, 5],
);
assert.equal(pactLevel({ level_warlock: 1, pact_slot_level: 4 }), 4);
// Races (0.22.0): one entry a race or subrace, six rows at most, the speed and Dwarven Toughness in
// their columns, which the sheet's speed and hit points read; a race's speed wins over a typed one.
{
  const races = JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries;
  const byId = new Map(races.map((entry) => [entry.id, entry]));
  assert.equal(races.length, 13 + 10, "nine races, four subraces, ten draconic ancestries");
  const red = races.find((entry) => entry.id === "draconic-red");
  assert.deepEqual(red.filters, { parent: "dragonborn", race: ["Dragonborn"], subrace: "Red dragon ancestry" });
  assert.equal(
    red.rows[0].values.text,
    "Your breath weapon deals fire damage in a 15 ft. cone, and each creature in it makes a Dexterity saving throw. You have resistance to fire damage.",
  );
  assert.match(
    races.find((entry) => entry.id === "draconic-green").rows[0].values.text,
    /poison damage .* Constitution saving throw/u,
  );
  for (const entry of races) assert.ok(entry.rows.length <= 6, `${entry.id} writes ${entry.rows.length} rows`);
  const speedOf = (id) => byId.get(id).rows.find((row) => row.values.speed !== undefined)?.values.speed;
  assert.deepEqual(
    ["dwarf", "gnome", "halfling", "elf", "human", "dragonborn", "half-elf", "half-orc", "tiefling"].map(speedOf),
    [25, 25, 25, 30, 30, 30, 30, 30, 30],
  );
  assert.equal(speedOf("hill-dwarf"), undefined, "a subrace has no speed of its own");
  assert.equal(byId.get("hill-dwarf").rows.find((row) => row.values.hp_per_level)?.values.hp_per_level, 1);
  assert.deepEqual(byId.get("hill-dwarf").filters, {
    parent: "dwarf",
    race: ["Dwarf", "Hill Dwarf"],
    subrace: "Hill Dwarf",
  });
  assert.deepEqual(byId.get("halfling").filters.race, ["Halfling", "Lightfoot", "Lightfoot Halfling"]);
  assert.ok(
    !byId.get("dragonborn").rows.some((row) => row.list === "counters"),
    "the chosen ancestry owns the usable breath counter",
  );
  assert.ok(byId.get("dragonborn").rows.some((row) => /complete a short or long rest/u.test(row.values.text ?? "")));
  const sheet = (fields, lists) =>
    evaluateSheet(parsedAsset, { abilities: { con: 10 }, skills: {}, saves: {}, bonuses: {}, fields, lists });
  const rowsOf = (...ids) => ({
    features: ids.flatMap((id) =>
      byId
        .get(id)
        .rows.filter((row) => row.list === "features")
        .map((row) => row.values),
    ),
  });
  assert.equal(sheet({ speed: 40 }, rowsOf("dwarf")).derived("speed_total"), 25);
  assert.equal(sheet({ speed: 35 }, {}).derived("speed_total"), 35);
  assert.equal(sheet({ speed_bonus: 10 }, rowsOf("dwarf")).derived("speed_total"), 35);
  assert.equal(
    sheet({ level_fighter: 4 }, rowsOf("dwarf", "hill-dwarf")).derived("hp_max_total") -
      sheet({ level_fighter: 4 }, rowsOf("dwarf")).derived("hp_max_total"),
    4,
  );
  // The load's speed.
  assert.deepEqual(parsedAsset.combat.economy.movement, { derived: "speed_carrying" });
}
// Conditional level inputs (1.107) keep chosen and hand-entered classes visible.
{
  const classes = parsedAsset.sheet.fields.find((field) => field.id === "first_class").values.slice(1);
  const levels = parsedAsset.sheet.builder.steps.find((step) => step.id === "levels");
  const levelFields = [...classes, "other"].map((id) => `level_${id}`);
  assert.deepEqual(levels.shownWhen, {
    ...Object.fromEntries([...classes, "other"].map((id) => [`level_${id}`, { derived: `shows_level_${id}` }])),
    // Maximum hit points typed by hand only when they are not rolled; the class choices
    // have a step of their own.
    hp_max: { derived: "hp_is_by_hand" },
  });
  assert.deepEqual(levels.total, { fields: levelFields, max: 20 });
  const sheet = (fields) =>
    evaluateSheet(parsedAsset, { abilities: {}, skills: {}, saves: {}, bonuses: {}, fields, lists: {} });
  for (const id of classes) {
    assert.equal(sheet({}).derived(`shows_level_${id}`), 0, `${id} starts hidden`);
    for (const field of ["first_class", "second_class"]) {
      const selected = sheet({ [field]: id });
      assert.ok(selected.derived(`shows_level_${id}`) > 0, `${id} selected in ${field}`);
      assert.equal(selected.derived("shows_level_other"), 0, "Other hides after any class is chosen");
      for (const other of classes.filter((each) => each !== id))
        assert.equal(selected.derived(`shows_level_${other}`), 0, `${other} stays hidden`);
    }
    assert.ok(sheet({ [`level_${id}`]: 2 }).derived(`shows_level_${id}`) > 0, "hand-entered levels stay visible");
    assert.ok(
      sheet({ first_class: id === "wizard" ? "fighter" : "wizard", [`level_${id}`]: 2 }).derived(`shows_level_${id}`) >
        0,
      "changing the selected class preserves a populated level field",
    );
  }
  // A third class is picked in the builder, which sets its level to 1.
  const multiclass = sheet({ first_class: "fighter", second_class: "rogue", level_wizard: 1 });
  for (const id of ["fighter", "rogue", "wizard"]) assert.ok(multiclass.derived(`shows_level_${id}`) > 0);
  assert.equal(sheet({}).derived("shows_level_other"), 1, "Other is available before classes are chosen");
  assert.ok(sheet({ first_class: "wizard", level_other: 2 }).derived("shows_level_other") > 0);
  for (const value of parsedAsset.sheet.derived.filter((value) =>
    /^(level_is_|level_.*_none|level_no_classes|shows_level_)/u.test(value.id),
  )) {
    assert.equal(value.section, "identity");
    assert.deepEqual(value.hideWhen, { field: "unarmored_defense", in: ["none", "con", "wis", "mage_armor"] });
  }

  // The new helper values cross the old 240 limit: 1.111 allows up to 400.
  // Sacred Weapon's bonus since 0.250.0.
  // Arcane Hand's push since 0.275.0, and medium armor proficiency's two since 0.287.0.
  // 0.292.0: the wind instruments a piper may play.
  // And a rider's body and weight (0.295.0).
  // Witch Sight (0.300.0) and heavy armor proficiency's two (0.301.0).
  assert.equal(parsedAsset.sheet.derived.length, 456);
}

// The guided builder (0.23.0, 1.86): the steps, the classes' and the background's grants, the races'
// increases.
{
  // Beginner-safe (1.87): scores open on point buy; features and spells up to the character's level.
  const step = (id) => parsedAsset.sheet.builder.steps.find((each) => each.id === id);
  assert.equal(step("scores").default, "pointBuy");
  // A single coin reads as one (1.89): "1 gold piece", not "1 gold pieces".
  assert.deepEqual(
    parsedAsset.items.currencies[0].units.map((unit) => [unit.label, unit.one]),
    [
      ["copper pieces", "copper piece"],
      ["silver pieces", "silver piece"],
      ["electrum pieces", "electrum piece"],
      ["gold pieces", "gold piece"],
      ["platinum pieces", "platinum piece"],
    ],
  );
  assert.deepEqual(step("features").upTo, {
    filter: "level",
    value: { derived: "level" },
    per: { filter: "class_id", prefix: "level_" },
  });
  assert.deepEqual(step("spells").upTo, { filter: "level", value: { derived: "max_spell_level" } });
  const paladin = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.filter((entry) =>
    entry.filters.class_ids.includes("paladin"),
  );
  // 31, Command's Drop, Flee, Grovel and Halt picks (0.131.0, Drop 0.133.0), and Magic Circle's
  // creature kinds and its reversed circles (0.238.0); Command's Approach its own since 0.383.0.
  assert.equal(paladin.length, 47, "the SRD's Paladin Spells");
  assert.ok(["bless", "find-steed", "branding-smite"].every((id) => paladin.some((entry) => entry.id === id)));
  const scores = parsedAsset.sheet.builder.steps.find((step) => step.kind === "abilities").methods;
  assert.deepEqual(scores.pointBuy, {
    budget: 27,
    costs: [
      [8, 0],
      [9, 1],
      [10, 2],
      [11, 3],
      [12, 4],
      [13, 5],
      [14, 7],
      [15, 9],
    ],
  });
  assert.deepEqual(scores.standardArray, [15, 14, 13, 12, 10, 8]);
  assert.deepEqual(scores.roll, { count: 4, sides: 6, keep: 3 });
  const classes = new Map(
    parsedAsset.catalogs.find((catalog) => catalog.id === "classes").entries.map((entry) => [entry.id, entry]),
  );
  assert.equal(classes.size, 36, "twelve first classes, twelve second and twelve third");
  assert.deepEqual(classes.get("fighter").grants.trained.saves, ["str_save", "con_save"]);
  assert.equal(classes.get("rogue").grants.trained.choose[0].count, 4);
  assert.equal(classes.get("bard").grants.trained.choose[0].from.length, 18, "a bard chooses any three");
  assert.deepEqual(classes.get("wizard").grants.sets, {
    level_wizard: 1,
    first_class: "wizard",
    // And the Class text.
    class: "Wizard",
    hp_first_die: "d6",
    weapon_training: "simple",
    spellcasting_ability: "int",
  });
  assert.equal(classes.get("barbarian").grants.sets.unarmored_defense, "con");
  assert.equal(classes.get("monk").grants.sets.unarmored_defense, "wis");
  // Second classes (1.99): offered only while the prerequisites are met, no saves, only the
  // Multiclassing Proficiencies.
  const second = (id) => classes.get(`${id}-multiclass`);
  assert.deepEqual(second("fighter").offeredWhen, { derived: "mc_ok_fighter" });
  assert.equal(second("fighter").grants.trained, undefined, "no saving throws, no skills");
  assert.deepEqual(second("fighter").grants.sets, {
    level_fighter: 1,
    second_class: "fighter",
    weapon_training: "simple_martial",
  });
  assert.deepEqual(
    second("fighter").rows.map((row) => row.values.name),
    ["Light armor", "Medium armor", "Shields", "Simple weapons", "Martial weapons"],
  );
  assert.equal(second("rogue").grants.trained.choose[0].count, 1, "one skill, not the rogue's four");
  assert.deepEqual(second("rogue").grants.trained.choose[0].from, classes.get("rogue").grants.trained.choose[0].from);
  assert.deepEqual(second("bard").grants.entries, {
    choose: [{ catalog: "tools", count: 1, filters: { kind: "instrument" } }],
  });
  assert.equal(second("wizard").rows, undefined, "a wizard taken second gives its level only");
  const gate = (fields, abilities) =>
    evaluateSheet(parsedAsset, { abilities, skills: {}, saves: {}, bonuses: {}, fields, lists: {} });
  const base = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const ok = (first, abilities, into) =>
    gate({ first_class: first }, { ...base, ...abilities }).derived(`mc_ok_${into}`);
  assert.equal(ok("fighter", { str: 13, int: 13 }, "wizard"), 1, "a fighter with Str 13 and Int 13 may take wizard");
  assert.equal(ok("fighter", { dex: 13, int: 13 }, "wizard"), 1, "or with Dex 13");
  assert.equal(ok("fighter", { int: 13 }, "wizard"), 0, "not without the fighter's own minimum");
  assert.equal(ok("barbarian", { str: 13, wis: 12 }, "druid"), 0, "a druid needs Wisdom 13");
  assert.equal(ok("barbarian", { str: 13, wis: 13 }, "druid"), 1);
  assert.equal(ok("monk", { dex: 13, wis: 13, cha: 13 }, "monk"), 0, "never the first class again");
  assert.equal(ok("none", { str: 18 }, "barbarian"), 0, "never before a first class");
  assert.equal(ok("paladin", { str: 13, cha: 12, dex: 13 }, "rogue"), 0, "a paladin needs Charisma 13 too");
  // A third class: every class's prerequisites, never one already held.
  const third = classes.get("wizard-third-class");
  assert.deepEqual(third.offeredWhen, { derived: "mc3_ok_wizard" });
  assert.deepEqual(third.grants.sets, { level_wizard: 1 });
  const ok3 = (first, secondClass, abilities, into) =>
    gate({ first_class: first, second_class: secondClass }, { ...base, ...abilities }).derived(`mc3_ok_${into}`);
  assert.equal(ok3("fighter", "rogue", { str: 13, dex: 13, int: 13 }, "wizard"), 1);
  assert.equal(ok3("fighter", "rogue", { str: 13, int: 13 }, "wizard"), 0, "the rogue's Dexterity too");
  assert.equal(ok3("fighter", "none", { str: 13, dex: 13, int: 13 }, "wizard"), 0, "never before a second class");
  assert.equal(ok3("fighter", "wizard", { str: 13, int: 13 }, "wizard"), 0, "never a class already held");
  assert.equal(
    ok3("paladin", "rogue", { str: 13, cha: 12, dex: 13, int: 13 }, "wizard"),
    0,
    "the first's minimums too",
  );
  assert.equal(ok3("paladin", "rogue", { str: 13, cha: 13, dex: 13, int: 13 }, "wizard"), 1);
  assert.equal(ok3("wizard", "rogue", { int: 13, dex: 13 }, "fighter"), 1, "a fighter third by Dexterity");
  assert.equal(ok3("wizard", "cleric", { int: 13, wis: 13, str: 13 }, "fighter"), 1, "or by Strength");
  assert.equal(ok3("wizard", "cleric", { int: 13, wis: 13 }, "fighter"), 0, "a fighter needs one of them");
  assert.equal(ok3("wizard", "rogue", { int: 13, dex: 13 }, "rogue"), 0, "never the second class again");
  const races = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(races.get("half-elf").grants.abilities, {
    add: { cha: 2 },
    choose: [{ count: 2, amount: 1, except: ["cha"] }],
  });
  assert.deepEqual(races.get("elf").grants.trained, { skills: ["perception"] });
  assert.deepEqual(races.get("human").grants.abilities.add, { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 });
  const acolyte = parsedAsset.catalogs.find((catalog) => catalog.id === "backgrounds").entries[0];
  assert.deepEqual(acolyte.grants, {
    trained: { skills: ["insight", "religion"] },
    entries: {
      choose: [
        {
          catalog: "languages",
          count: 2,
          ids: parsedAsset.catalogs
            .find((catalog) => catalog.id === "languages")
            .entries.map((entry) => entry.id)
            .filter((id) => id !== "common"),
        },
      ],
    },
  });
}
// Spell counts and the monk's shortswords.
{
  const count = (fields, abilities = {}) =>
    evaluateSheet(parsedAsset, { abilities, skills: {}, saves: {}, bonuses: {}, fields, lists: {} });
  assert.equal(count({ level_bard: 10 }).derived("spells_known_bard"), 14);
  assert.equal(count({ level_ranger: 1 }).derived("spells_known_ranger"), 0, "a ranger knows none at 1st level");
  assert.equal(count({ level_wizard: 1 }).derived("cantrips_known_wizard"), 3);
  assert.equal(count({ level_cleric: 3 }, { wis: 16 }).derived("spells_prepared_cleric"), 6);
  assert.equal(count({ level_paladin: 5 }, { cha: 14 }).derived("spells_prepared_paladin"), 4, "2 + half of 5");
  assert.equal(
    count({ level_paladin: 1 }, { cha: 18 }).derived("spells_prepared_paladin"),
    0,
    "no spells before 2nd level",
  );
  assert.equal(count({ level_wizard: 1 }, { int: 6 }).derived("spells_prepared_wizard"), 1, "at least one");
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  assert.deepEqual(equipment.find((entry) => entry.id === "shortsword").item.attack.toHit.proficiency, {
    derived: "prof_shortsword",
  });
  assert.equal(
    parsedAsset.catalogs.find((catalog) => catalog.id === "classes").entries.find((entry) => entry.id === "monk").grants
      .sets.weapon_training,
    "simple_shortsword",
  );
  assert.equal(count({ weapon_training: "simple_shortsword" }).derived("prof_shortsword"), 1);
  // SRD 5.1 Multiclassing Proficiencies, Monk: "Simple weapons, shortswords", so a monk taken after a
  // simple-weapons class is proficient with shortswords too.
  assert.equal(count({ weapon_training: "simple", level_monk: 1 }).derived("prof_shortsword"), 1);
  assert.equal(count({ weapon_training: "simple", level_monk: 0 }).derived("prof_shortsword"), 0);
  assert.equal(count({ weapon_training: "simple" }).derived("prof_shortsword"), 0);
  assert.equal(
    count({ weapon_training: "simple_shortsword" }).derived("prof_named_weapons"),
    0,
    "no rapier for a monk",
  );
}
// Great Weapon Fighting (0.37.0, 1.98).
{
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  const damage = (id) => equipment.find((entry) => entry.id === id).item.attack.damage;
  assert.deepEqual(damage("greatsword").rerollUpTo, { listSum: { list: "features", column: "reroll_two_handed" } });
  assert.equal(damage("longbow").rerollUpTo, undefined, "a ranged weapon has none");
  const styles = parsedAsset.catalogs.find((each) => each.id === "fighting_styles").entries;
  const gwf = styles.find((style) => style.id === "great-weapon-fighting").rows[0].values;
  assert.equal(gwf.reroll_two_handed, 2, "the style's row rerolls up to 2");
}
// Dueling and Two-Weapon Fighting (0.36.0, 1.97).
{
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  const damage = (id) => equipment.find((entry) => entry.id === id).item.attack.damage;
  assert.deepEqual([damage("longsword").sheetBonus, damage("longsword").oneHanded], [{ derived: "dueling" }, true]);
  // A greatsword carries it too: it takes two hands, so the Engine never counts it one-handed.
  assert.equal(damage("greatsword").oneHanded, true);
  assert.deepEqual(
    damage("longbow").sheetBonus,
    { itemStat: { stat: "archery_damage", from: "worn", pick: "max" } },
    "a longbow reads Bracers of Archery, not Dueling",
  );
  assert.deepEqual(parsedAsset.combat.offHand.fullWhen, { listSum: { list: "features", column: "offhand_ability" } });
  // Weapons held are counted by the melee and ranged tags, so a staff (gear or a magic staff) counts.
  const magic = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  for (const item of [...equipment, ...magic].map((entry) => entry.item).filter((item) => item?.attack))
    assert.ok(
      (item.tags ?? []).filter((tag) => tag === "melee" || tag === "ranged").length === 1,
      "every weapon is tagged melee or ranged, never both",
    );
  const styles = parsedAsset.catalogs.find((each) => each.id === "fighting_styles").entries;
  const row = (id) => styles.find((style) => style.id === id).rows[0].values;
  const sheet = (lists) =>
    evaluateSheet(parsedAsset, { abilities: {}, skills: {}, saves: {}, bonuses: {}, fields: {}, lists });
  assert.equal(row("two-weapon-fighting").offhand_ability, 1);
  assert.equal(sheet({ features: [] }).derived("dueling"), 0);
}
// Archery (0.34.0, 1.95): every ranged weapon's to-hit reads the sheet's archery value.
{
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  const toHit = (id) => equipment.find((entry) => entry.id === id).item.attack.toHit;
  assert.deepEqual(toHit("longbow").sheetBonus, { listSum: { list: "features", column: "ranged_to_hit" } });
  assert.deepEqual(toHit("crossbow-light").sheetBonus, { listSum: { list: "features", column: "ranged_to_hit" } });
  assert.equal(toHit("dagger").sheetBonus, undefined, "a thrown dagger is a melee weapon");
  assert.equal(toHit("longsword").sheetBonus, undefined);
  const magic = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  const bow = magic.find((entry) => /longbow/u.test(entry.id) && entry.item?.attack?.toHit?.bonus === 1);
  assert.deepEqual(
    bow.item.attack.toHit.sheetBonus,
    { listSum: { list: "features", column: "ranged_to_hit" } },
    "a +1 longbow too",
  );
  const styles = parsedAsset.catalogs.find((each) => each.id === "fighting_styles").entries;
  const archeryRow = styles.find((style) => style.id === "archery").rows[0].values;
  assert.equal(archeryRow.ranged_to_hit, 2);
}
// Resistance to nonmagical attacks (0.41.0, 1.101): what gets past it, and what carries it.
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const byId = new Map(creatures.map((entry) => [entry.id, entry.creature]));
  const qualified = creatures.filter((entry) =>
    [...(entry.creature.resist ?? []), ...(entry.creature.immune ?? [])].some((each) => typeof each === "object"),
  );
  // And the lycanthropes' ten beast and hybrid forms.
  // And the imp's and quasit's six beast forms.
  assert.equal(qualified.length, 76, "every creature the SRD qualifies");
  for (const entry of creatures) {
    assert.ok(
      !(entry.creature.traits ?? []).some((each) => each.name === "Nonmagical attacks"),
      `${entry.id} has no stand-in trait`,
    );
  }
  const except = (id, key, type) =>
    byId.get(id)[key].find((each) => typeof each === "object" && each.type === type)?.except;
  assert.deepEqual(except("deva", "resist", "slashing"), ["magical"]);
  assert.ok(byId.get("deva").resist.includes("radiant"), "its plain resistance stays plain");
  assert.deepEqual(except("werewolf", "immune", "piercing"), ["magical", "silvered"]);
  assert.deepEqual(except("iron-golem", "immune", "bludgeoning"), ["magical", "adamantine"]);
  assert.deepEqual(
    byId.get("xorn").resist.map((each) => each.type),
    ["piercing", "slashing"],
    "as printed",
  );
  assert.deepEqual(byId.get("mummy").immune, ["necrotic", "poison"], "as printed");
  assert.deepEqual(byId.get("wight").immune, ["poison"], "the SRD's wight, not the source's");
  assert.deepEqual(
    byId.get("wight").resist.map((each) => each.type ?? each),
    ["necrotic", "bludgeoning", "piercing", "slashing"],
  );
  assert.deepEqual(
    byId.get("mummy").resist.map((each) => each.type),
    ["bludgeoning", "piercing", "slashing"],
  );
  const qualities = (id) => byId.get(id).actions.filter((action) => action.damage?.qualities?.includes("magical"));
  assert.ok(
    qualities("deva").some((action) => /mace/iu.test(action.name)),
    "the deva's mace is magical",
  );
  assert.equal(qualities("werewolf").length, 0, "a werewolf's bite is not");
  const damaging = spells.filter((entry) => entry.mechanics?.damageType);
  assert.ok(damaging.length > 60);
  for (const spell of damaging) assert.deepEqual(spell.mechanics.qualities, ["magical"], spell.id);
  // A hostile spell without damage is magic too, which a save "against magic" reads (1.134);
  // healing is magical healing (1.261); buffs and the spells a fight cannot resolve carry nothing.
  for (const spell of spells.filter((entry) => !entry.mechanics?.damageType)) {
    const resolves = ["debuff", "attack", "heal"].includes(spell.mechanics?.kind);
    assert.deepEqual(spell.mechanics?.qualities, resolves ? ["magical"] : undefined, spell.id);
  }
  assert.ok(parsedAsset.items.tags.some((tag) => tag.id === "adamantine"));
}
// Another amount with two hands or at half health (0.42.0, 1.102).
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const byId = new Map(creatures.map((entry) => [entry.id, entry.creature]));
  const action = (creature, name) =>
    byId.get(creature).actions.find((each) => new RegExp(`^${name}$`, "iu").test(each.name));
  assert.deepEqual(action("drider", "longsword").damage.alternatives, [{ when: "twoHanded", dice: "1d10", flat: 3 }]);
  assert.deepEqual(action("swarm-of-bats", "bites").damage.alternatives, [
    { when: { selfHealthAtMost: 0.5 }, dice: "1d4" },
  ]);
  assert.deepEqual(action("gladiator", "spear").damage.alternatives, [{ when: "twoHanded", dice: "2d8", flat: 4 }]);
  assert.equal(byId.get("gladiator").shield, true, "and its shield keeps its hands full");
  assert.equal(byId.get("drider").shield, undefined);
  assert.equal(
    action("druid", "quarterstaff")?.damage?.alternatives,
    undefined,
    "shillelagh's amount is not two hands'",
  );
  const carried = creatures
    .flatMap((entry) => entry.creature.actions ?? [])
    .filter((each) => each.damage?.alternatives);
  assert.ok(carried.length >= 25, `${carried.length} alternatives`);
  for (const each of carried) assert.equal(each.damage.alternatives.length, 1, each.id);
}
// Sizes and escape DCs (1.103).
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const races = JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries;
  const byId = new Map(creatures.map((entry) => [entry.id, entry.creature]));
  assert.deepEqual(
    parsedAsset.combat.sizes.order.map((size) => size.id),
    ["tiny", "small", "medium", "large", "huge", "gargantuan"],
  );
  assert.deepEqual(parsedAsset.combat.sizes.sheet, { field: "size" });
  for (const id of ["grapple", "shove_prone", "shove_away"]) {
    assert.equal(parsedAsset.combat.contests.find((contest) => contest.id === id).maxSizeAbove, 1, id);
  }
  for (const entry of creatures) assert.ok(entry.creature.size, `${entry.id} has a size`);
  assert.equal(byId.get("adult-red-dragon").size, "huge");
  assert.equal(byId.get("goblin").size, "small");
  const raceSize = (id) => races.find((entry) => entry.id === id)?.grants?.sets?.size;
  assert.equal(raceSize("halfling"), 2);
  assert.equal(raceSize("gnome"), 2);
  assert.equal(raceSize("dwarf"), 3);
  assert.equal(raceSize("hill-dwarf"), undefined, "a subrace keeps its race's");
  const sizeField = parsedAsset.sheet.fields.find((field) => field.id === "size");
  assert.equal(sizeField.default, 3, "Medium without a race");
  const bite = byId.get("crocodile").actions.find((action) => action.name === "Bite");
  // "Until this grapple ends, the target is restrained" is put on with the grab (1.202).
  assert.deepEqual(bite.applies, [
    { condition: "grappled", duration: "instant", escapeDc: 12 },
    { condition: "restrained", duration: "instant", endsWith: "grappled" },
  ]);
  const held = creatures
    .flatMap((entry) => entry.creature.actions)
    .filter((action) => (action.applies ?? []).some((each) => each.escapeDc));
  // The giant spider's and the ettercap's webs, broken with Strength (1.175).
  // Six grabs held by size (1.403), two engulfs and the water elemental's Whelm; the rug of smothering's
  // Smother (1.407), the mimic's Pseudopod and the chain devil's animated chain.
  assert.equal(
    held.length,
    40,
    "28 on-hit grabs, two legendary copies, two chosen grabs, two webs, two engulfs, a Whelm and Smother",
  );
  const giantFrog = byId.get("giant-frog");
  assert.ok(giantFrog.actions.some((action) => action.applies?.[0]?.escapeDc === 11));
  // "If the target is Medium or smaller" is a size the hold cannot ask.
  assert.ok(
    !byId.get("giant-spider")?.actions?.some((action) => action.applies?.some((each) => each.condition === "grappled")),
  );
}
// Ways of moving and flying height (1.113 and 1.114).
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const byId = new Map(creatures.map((entry) => [entry.id, entry.creature]));
  assert.deepEqual(parsedAsset.combat.economy.movementModes, {
    fly: { derived: "fly_speed_total" },
    swim: { derived: "swim_speed_total" },
    // The typed climb only: the slippers climb through a condition of their own.
    climb: { field: "climb_speed" },
  });
  for (const id of ["fly_speed", "swim_speed", "climb_speed"]) {
    assert.equal(parsedAsset.sheet.fields.find((field) => field.id === id)?.default, 0, `${id} is nought unless typed`);
  }
  assert.equal(parsedAsset.combat.elevation.levelHeight, 5);
  const red = byId.get("adult-red-dragon");
  assert.deepEqual([red.speed, red.speeds], [40, { climb: 40, fly: 80 }]);
  assert.deepEqual(
    [byId.get("hunter-shark").speed, byId.get("hunter-shark").speeds],
    [0, { swim: 40 }],
    "a shark cannot walk",
  );
  assert.deepEqual([byId.get("ghost").speeds, byId.get("ghost").hover], [{ fly: 40 }, true]);
  assert.equal(byId.get("griffon").hover, undefined, "a griffon has to keep flying");
  // And Arcane Hand's hand.
  // And Carpet of Flying's four carpets; a lycanthrope form.
  // And the Broom of Flying's broom, and the Feather Token's whip, and the Dancing Sword's four
  // swords, and the Feather Token's bird, and the ebony fly's giant fly.
  // And the imp's, quasit's and oni's forms.
  assert.equal(creatures.filter((entry) => entry.creature.speeds).length, 199);
  assert.equal(creatures.filter((entry) => entry.creature.hover).length, 18);
  for (const entry of creatures) {
    assert.ok(!(entry.creature.traits ?? []).some((trait) => trait.name === "Speed"), `${entry.id} has no Speed trait`);
    if (entry.creature.hover) assert.ok(entry.creature.speeds?.fly, `${entry.id} hovers with a fly speed`);
  }
}
// Exhaustion's fourth and sixth levels, and creatures immune to it (1.115).
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const levels = parsedAsset.combat.levels.filter((level) => level.track === "exhaustion");
  assert.deepEqual(
    levels.map((level) => level.at),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(levels.find((level) => level.at === 4).modifiers, [{ to: "health-max", times: 0.5 }]);
  assert.equal(levels.find((level) => level.at === 6).defeats, true);
  const immune = creatures.filter((entry) => entry.creature.conditionImmunities?.includes("exhaustion"));
  assert.ok(immune.length >= 20, `undead and constructs immune to exhaustion: ${immune.length}`);
  for (const id of ["skeleton", "iron-golem", "lich"]) {
    assert.ok(
      immune.some((entry) => entry.id === id),
      `${id} is immune to exhaustion`,
    );
  }
  for (const entry of creatures) {
    assert.ok(
      !(entry.creature.traits ?? []).some((trait) => /^Immune to exhaustion$/u.test(trait.name)),
      `${entry.id} has no stand-in trait`,
    );
  }
}
// Counterspell's reach, and Shield against Magic Missile (1.116 and 1.117).
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const spell = (id) => spells.find((entry) => entry.id === id)?.mechanics;
  assert.deepEqual(spell("counterspell").reaction, {
    on: "used",
    against: { catalogs: ["spells"] },
    cancels: true,
    upTo: "paid",
    above: { check: { abilityModFromField: "spellcasting_ability" }, dc: 10 },
  });
  assert.deepEqual(spell("shield").reaction, {
    on: "hit",
    also: [{ on: "aimed", against: { entries: ["spells/magic-missile"] } }],
  });
  assert.ok(
    spells.some((entry) => entry.id === "magic-missile"),
    "the entry Shield names exists",
  );
  const shielded = parsedAsset.combat.conditions.find((entry) => entry.condition === "shielded");
  assert.deepEqual(shielded.noDamageFrom, ["spells/magic-missile"]);
  const pact = parsedAsset.sheet.live.pools.find((pool) => pool.id === "pact_slots");
  assert.deepEqual(pact.level, { derived: "pact_slot_level_now" });
  assert.equal(parsedAsset.sheet.live.pools.find((pool) => pool.id === "slots_3").level, undefined, "its place says 3");
}
// A Parry against melee only, and Guiding Bolt on its caster's turns (1.118 and 1.119).
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const parries = creatures.flatMap((entry) => entry.creature.actions.filter((action) => action.name === "Parry"));
  assert.equal(parries.length, 7);
  for (const parry of parries) assert.deepEqual(parry.reaction, { on: "hit", blow: "melee", seesSource: true });
  assert.deepEqual(spells.find((entry) => entry.id === "guiding-bolt").mechanics.applies[0].duration, {
    rounds: 1,
    of: "source",
  });
  assert.deepEqual(parsedAsset.combat.conditions.find((entry) => entry.condition === "slowed").delays, {
    catalogs: ["spells"],
    budget: "action",
    chance: { sides: 20, atLeast: 11 },
  });
}
// Expertise in skills already proficient (0.48.0, 1.105).
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const expertise = features.filter((entry) => /expertise/u.test(entry.id));
  assert.deepEqual(
    expertise.map((entry) => [entry.id, entry.filters.level]),
    [
      ["bard-expertise", 3],
      ["bard-expertise-10", 10],
      ["rogue-expertise", 1],
      ["rogue-expertise-6", 6],
    ],
  );
  // A rogue's may double thieves' tools, the sheet's skill; a bard's names the eighteen skills.
  const eighteen = parsedAsset.sheet.skills.map((one) => one.id).filter((id) => id !== "thieves_tools");
  assert.equal(eighteen.length, 18);
  for (const entry of expertise) {
    assert.deepEqual(entry.grants.trained, {
      tier: "expertise",
      choose: [
        { what: "skills", count: 2, held: "proficient", ...(entry.id.startsWith("rogue") ? {} : { from: eighteen }) },
      ],
    });
  }
}
// Builder legality fixes.
{
  const steps = parsedAsset.sheet.builder.steps;
  assert.ok(!steps.find((step) => step.id === "levels").fields.includes("hp_first_die"));
  assert.ok(
    parsedAsset.sheet.fields.some((field) => field.id === "hp_first_die"),
    "the sheet keeps the hit die",
  );
  const subrace = steps.find((step) => step.id === "subrace");
  assert.equal(subrace.min, 1, "a race with subraces requires a pick");
  assert.deepEqual(subrace.within, { step: "race", filter: "parent" });

  const acolyte = parsedAsset.catalogs.find((catalog) => catalog.id === "backgrounds").entries[0];
  const languages = parsedAsset.catalogs.find((catalog) => catalog.id === "languages").entries;
  assert.deepEqual(
    acolyte.grants.entries.choose,
    [{ catalog: "languages", count: 2, ids: languages.map((entry) => entry.id).filter((id) => id !== "common") }],
    "the Acolyte chooses two languages from every standard and exotic language except Common",
  );

  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(features.find((entry) => entry.id === "circle-of-the-land-bonus-cantrip").grants, {
    entries: { choose: [{ catalog: "spells", count: 1, filters: { level: 0, classes: "Druid" } }] },
  });
  assert.ok(
    steps.some((step) => step.kind === "choices" && step.catalog === "spells"),
    "offers the bonus cantrip choice",
  );
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  assert.ok(spells.some((entry) => entry.filters.level === 0 && entry.filters.classes.includes("Druid")));
  assert.deepEqual(features.find((entry) => entry.id === "college-of-lore-bonus-proficiencies").grants, {
    trained: {
      choose: [
        {
          what: "skills",
          count: 3,
          from: parsedAsset.sheet.skills.map((one) => one.id).filter((id) => id !== "thieves_tools"),
        },
      ],
    },
  });
}
// Grappler in place of an improvement (1.94).
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const grapplers = features.filter((entry) => /grappler/u.test(entry.id));
  assert.equal(grapplers.length, 64, "one on its own and one per improvement");
  const alone = features.find((entry) => entry.id === "grappler");
  assert.deepEqual(alone.filters, { kind: "feat" });
  assert.match(alone.rows[0].values.text, /^Prerequisite: Strength 13 or higher\./u);
  // Its Strength 13 is checked (1.99 offeredWhen): every Grappler, alone or in an improvement's place.
  for (const grappler of grapplers) assert.deepEqual(grappler.offeredWhen, { derived: "mc_str_13" }, grappler.id);
  const strength = (str) =>
    evaluateSheet(parsedAsset, {
      abilities: { str, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: {},
      saves: {},
      bonuses: {},
      fields: {},
      lists: {},
    }).derived("mc_str_13");
  assert.equal(strength(12), 0, "not with Strength 12");
  assert.equal(strength(13), 1);
  for (const asi of features.filter((entry) => /ability-score-improvement/u.test(entry.id))) {
    const twin = features.find((entry) => entry.exclusive === asi.exclusive && entry.id !== asi.id);
    assert.ok(twin && /grappler/u.test(twin.id), `${asi.id} shares its group with a Grappler`);
    assert.equal(twin.filters.level, asi.filters.level);
  }
}
// Fighting styles (0.32.0): picks by class, and Defense on the Armor Class in armor.
{
  const styles = parsedAsset.catalogs.find((each) => each.id === "fighting_styles").entries;
  const of = (cls) => styles.filter((style) => style.filters.class_ids.includes(cls)).map((style) => style.id);
  assert.deepEqual(of("fighter"), [
    "archery",
    "defense",
    "dueling",
    "great-weapon-fighting",
    "protection",
    "two-weapon-fighting",
  ]);
  assert.deepEqual(of("paladin"), ["defense", "dueling", "great-weapon-fighting", "protection"]);
  assert.deepEqual(of("ranger"), ["archery", "defense", "dueling", "two-weapon-fighting"]);
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(features.find((entry) => entry.id === "champion-additional-fighting-style").grants, {
    entries: { choose: [{ catalog: "fighting_styles", count: 1, filters: { class_ids: "fighter" } }] },
  });
  const defenseRow = styles.find((style) => style.id === "defense").rows[0];
  const sheet = (lists) =>
    evaluateSheet(parsedAsset, { abilities: { dex: 12 }, skills: {}, saves: {}, bonuses: {}, fields: {}, lists });
  assert.equal(sheet({ features: [defenseRow.values] }).derived("fs_defense"), 0, "no armor, no Defense");
  assert.equal(
    sheet({ features: [] }).derived("armor_class"),
    sheet({ features: [defenseRow.values] }).derived("armor_class"),
  );
}
// Ability Score Improvement (1.93): one entry per level, +2 to one score or +1 to two.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const asi = features.filter((entry) => /ability-score-improvement/u.test(entry.id));
  assert.equal(asi.length, 63);
  const levelsOf = (cls) =>
    asi
      .filter((entry) => [entry.filters.class_id].flat()[0] === cls)
      .map((entry) => entry.filters.level)
      .sort((a, b) => a - b);
  assert.deepEqual(levelsOf("wizard"), [4, 8, 12, 16, 19]);
  assert.deepEqual(levelsOf("cleric"), [4, 8, 12, 16, 19], "the 19th from the feature's own text");
  assert.deepEqual(levelsOf("fighter"), [4, 6, 8, 12, 14, 16, 19]);
  assert.deepEqual(levelsOf("rogue"), [4, 8, 10, 12, 16, 19]);
  for (const entry of asi) {
    assert.deepEqual(entry.grants, { abilities: { choose: [{ count: 2, amount: 1, repeat: true, upTo: 20 }] } });
    assert.equal(entry.rows[0].values.name, entry.label);
  }
  assert.ok(features.some((entry) => entry.id === "fighter-ability-score-improvement" && entry.filters.level === 4));
  assert.equal(
    features.find((entry) => entry.id === "rogue-ability-score-improvement-10").label,
    "Ability Score Improvement (10th level)",
  );
}
// The tiefling's Infernal Legacy uses (0.30.0, 1.92): two scaled counters on one entry, by name.
{
  const races = JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries;
  const tiefling = races.find((entry) => entry.id === "tiefling");
  assert.ok(tiefling.rows.length <= 6);
  const counters = tiefling.rows.filter((row) => row.list === "counters");
  assert.deepEqual(
    counters.map((row) => [row.values.name, row.values.max, row.values.recharge, row.scaled.max.table]),
    [
      [
        "Hellish Rebuke (Infernal Legacy)",
        0,
        "long",
        [
          [1, 0],
          [3, 1],
        ],
      ],
      [
        "Darkness (Infernal Legacy)",
        0,
        "long",
        [
          [1, 0],
          [5, 1],
        ],
      ],
    ],
  );
  assert.deepEqual(counters[0].scaled.max.from, { derived: "level" });
  const speedRows = tiefling.rows.filter((row) => row.values.speed !== undefined);
  assert.deepEqual(
    speedRows.map((row) => [row.values.name.split(", ")[0], row.values.speed]),
    [["Speed", 30]],
  );
}
// Languages and tools to choose (0.29.0, 1.91).
{
  const catalog = (id) => parsedAsset.catalogs.find((each) => each.id === id);
  assert.equal(catalog("languages").entries.length, 16);
  assert.ok(!catalog("languages").entries.some((entry) => entry.id === "druidic"), "Druidic is the druids' own");
  assert.equal(catalog("tools").entries.length, 35);
  const kinds = {};
  for (const tool of catalog("tools").entries) kinds[tool.filters.kind] = (kinds[tool.filters.kind] ?? 0) + 1;
  assert.deepEqual(kinds, { artisan: 17, instrument: 10, gaming: 2, kit: 6 });
  const races = JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries;
  const raceChoice = (id) => races.find((entry) => entry.id === id).grants.entries?.choose;
  assert.deepEqual(raceChoice("dwarf"), [
    { catalog: "tools", count: 1, ids: ["smiths-tools", "brewers-supplies", "masons-tools"] },
  ]);
  for (const [race, spoken] of [
    ["human", ["common"]],
    ["half-elf", ["common", "elvish"]],
    ["high-elf", ["common", "elvish"]],
  ]) {
    const [choice] = raceChoice(race);
    assert.equal(choice.count, 1);
    assert.equal(choice.ids.length, 16 - spoken.length, `${race} chooses one it does not speak`);
    assert.ok(spoken.every((id) => !choice.ids.includes(id)));
  }
  assert.equal(raceChoice("elf"), undefined, "the elf's extra language is the high elf's");
  const classChoice = (id) => catalog("classes").entries.find((entry) => entry.id === id).grants.entries?.choose;
  assert.deepEqual(classChoice("bard"), [{ catalog: "tools", count: 3, filters: { kind: "instrument" } }]);
  assert.equal(classChoice("monk")[0].ids.length, 27, "17 artisan's tools and 10 instruments");
  assert.equal(classChoice("rogue"), undefined);
  assert.deepEqual(catalog("backgrounds").entries[0].grants.entries, {
    choose: [
      {
        catalog: "languages",
        count: 2,
        ids: catalog("languages")
          .entries.map((entry) => entry.id)
          .filter((id) => id !== "common"),
      },
    ],
  });
}
// Cantrips and spells to pick (0.28.0, 1.90): the builder's counts off the class tables.
{
  const sheet = (fields, abilities = {}) =>
    evaluateSheet(parsedAsset, { abilities, skills: {}, saves: {}, bonuses: {}, fields, lists: {} });
  const picks = (fields, abilities) => [
    sheet(fields, abilities).derived("builder_cantrips"),
    sheet(fields, abilities).derived("builder_spells"),
  ];
  // A wizard's spells go in the Spellbook step, counted by wizard_spellbook.
  assert.deepEqual(picks({ level_wizard: 1 }), [3, 0], "a 1st-level wizard: 3 cantrips, none at the Spells step");
  assert.deepEqual(picks({ level_wizard: 5 }), [4, 0]);
  assert.deepEqual(
    [1, 5].map((level) => sheet({ level_wizard: level }).derived("wizard_spellbook")),
    [6, 14],
    "6 in the spellbook, 14 at 5th level",
  );
  assert.deepEqual(picks({ level_bard: 1 }), [2, 4]);
  assert.deepEqual(picks({ level_cleric: 1 }, { wis: 16 }), [3, 4], "Wisdom 3 + level 1");
  assert.deepEqual(picks({ level_paladin: 1 }, { cha: 16 }), [0, 0], "a paladin prepares none at 1st");
  assert.deepEqual(picks({ level_paladin: 2 }, { cha: 16 }), [0, 4]);
  assert.deepEqual(picks({ level_fighter: 3 }), [0, 0]);
  const steps = parsedAsset.sheet.builder.steps;
  const step = (id) => steps.find((each) => each.id === id);
  assert.deepEqual(step("cantrips").countFrom, { derived: "builder_cantrips" });
  assert.deepEqual(step("cantrips").filters, { kind: "cantrip" });
  assert.deepEqual(step("spells").countFrom, { derived: "builder_spells" });
  assert.deepEqual(step("spells").filters, { kind: "spell" });
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  // A spell's special function (Dispel Evil and Good's) is neither, so the guided steps never offer it.
  assert.ok(
    spells.every(
      (entry) =>
        entry.filters.kind === (entry.filters.level === 0 ? "cantrip" : "spell") ||
        // And the flame a held Flame Blade or Produce Flame is used with, Sunbeam's later
        // lines, Compulsion's steering, seeing through a familiar's eyes
        // and Pact of the Chain's own copy of Find Familiar.
        (entry.filters.kind === "special function" &&
          (entry.id.startsWith("dispel-evil-and-good-") ||
            // And Wind Walk's way back and into the cloud again, and looking through
            // Mislead's and Project Image's double, and Magic Jar's possession and return.
            [
              "flame-blade-strike",
              "produce-flame-hurl",
              "sunbeam-line",
              "compulsion-direct",
              "find-familiar-see",
              "find-familiar-pact-of-the-chain",
              "wind-walk-revert",
              "wind-walk-recloud",
              "mislead-see",
              "project-image-see",
              "magic-jar-possess",
              "magic-jar-return",
            ].includes(entry.id))),
    ),
  );
}
// Racial spells (0.27.0): the high elf's wizard cantrip and the tiefling's thaumaturgy, cast with the
// race's own ability whatever the class casts with.
{
  const sheet = (fields, abilities = {}) =>
    evaluateSheet(parsedAsset, { abilities, skills: {}, saves: {}, bonuses: {}, fields, lists: {} });
  const elf = sheet(
    { racial_spell_ability: "int", spellcasting_ability: "wis", level_cleric: 5 },
    { int: 14, wis: 18 },
  );
  assert.equal(elf.derived("racial_spell_save_dc"), 13, "8 + proficiency 3 + Int 2");
  assert.equal(elf.derived("racial_spell_attack"), 5);
  assert.equal(elf.derived("spell_save_dc"), 15, "the cleric's own spells stay on Wisdom");
  const entries = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const races = entries("races");
  assert.deepEqual(races.find((entry) => entry.id === "high-elf").grants.sets, { racial_spell_ability: "int" });
  assert.deepEqual(races.find((entry) => entry.id === "tiefling").grants.sets, {
    racial_spell_ability: "cha",
    size: 3,
  });
  assert.equal(races.filter((entry) => entry.grants?.sets?.racial_spell_ability).length, 2);
  assert.deepEqual(
    races
      .filter((entry) => entry.grants?.sets?.size === 2)
      .map((entry) => entry.id)
      .sort(),
    ["gnome", "halfling"],
    "Small races set size 2",
  );
  assert.deepEqual(
    races
      .find((entry) => entry.id === "tiefling")
      .rows.filter((row) => row.list === "spells")
      .map((row) => row.values.name),
    ["Thaumaturgy"],
  );
  const offered = entries("spells").filter((entry) => entry.filters.race_ids);
  assert.equal(offered.length, 14, "the SRD's 14 wizard cantrips");
  assert.ok(offered.every((entry) => entry.filters.level === 0 && entry.filters.class_ids.includes("wizard")));
  assert.ok(offered.every((entry) => entry.filters.race_ids.join() === "high-elf"));
  const step = parsedAsset.sheet.builder.steps.find((each) => each.id === "racial_cantrip");
  assert.deepEqual(step.within, { step: "subrace", filter: "race_ids" });
  assert.equal(step.max, 1);
}

// The shipped starting gear: every class's and the Acolyte's, every item in the equipment catalog FILE.
assert.equal(assertRulesetStartingGear(shippedManifest, parsedAsset, shippedCatalogSources), 13);
{
  const gearWith = (edit) => {
    const document = structuredClone(parsedAsset);
    edit(
      document.items.startingGear.find((gear) => gear.id === "fighter"),
      document,
    );
    return document;
  };
  for (const [edit, refusal] of [
    [
      (gear) => (gear.choices[0].options[0].lines[0].item = "equipment/chain-mial"),
      /which that catalog does not hold/u,
    ],
    [
      (gear) => gear.choices[1].options[1].lines[0].oneOf.push("equipment/lance-of-ages"),
      /which that catalog does not hold/u,
    ],
    [(gear) => (gear.choices[0].options[0].lines[0].item = "weapons/longsword"), /which is no item catalog's entry/u],
    [
      (gear, document) => {
        gear.lines.push({ item: "equipment/torch" });
        const catalog = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json"));
        catalog.entries.find((entry) => entry.id === "torch").item.service = true;
        document.catalogs.find((each) => each.id === "equipment").entries = catalog.entries;
      },
      /a service, which is never carried/u,
    ],
  ]) {
    assert.throws(() => assertRulesetStartingGear(shippedManifest, gearWith(edit), shippedCatalogSources), refusal);
  }
  // The phrase parser on sentences written the SRD's way, so its rules are pinned without the fixtures.
  const item = (id, category = "gear", tags = []) => ({ id, item: { category, tags } });
  const equipment = [
    item("greataxe", "weapon", ["martial", "melee"]),
    item("longsword", "weapon", ["martial", "melee"]),
    item("dagger", "weapon", ["simple", "melee"]),
    item("mace", "weapon", ["simple", "melee"]),
    item("shortbow", "weapon", ["simple", "ranged"]),
    item("chain-mail", "armor", ["heavy_armor"]),
    item("shield", "shield"),
    item("quiver"),
    item("arrow-bow", "ammunition"),
    item("backpack"),
    item("rope-hempen-50-feet"),
    item("torch"),
    item("pouch"),
    item("book"),
    item("crystal"),
    item("orb"),
  ];
  const itemSets = new Map([
    [
      "explorers-pack",
      {
        desc: "Includes a backpack, and 10 torches. The pack also has 50 feet of hempen rope strapped to the side of it.",
        items: [],
      },
    ],
    ["arcane-focuses", { desc: "", items: ["srd_crystal", "srd_orb", "srd-2024_crystal"] }],
  ]);
  const build = (desc, acolyteText = "A prayer book, and a pouch containing 15 gp") =>
    buildStartingGear({
      classFeatures: [{ pk: "srd_fighter_equipment", desc, className: "Fighter" }],
      classNames: new Set(["fighter"]),
      acolyteText,
      itemSets,
      equipment,
    });
  const [fighter, acolyte] = build(
    [
      "You start with the following equipment, in addition to the equipment granted by your background:",
      "* (*a*) chain mail (if proficient) or (*b*) a shortbow and quiver of 20 arrows",
      "* (*a*) a martial weapon and a shield, (*b*) two martial weapons, or (*c*) any simple weapon",
      "* (*a*) An explorer\u2019s pack, two daggers, and an arcane focus",
    ].join("\n"),
  );
  assert.deepEqual(fighter.fits, { value: { field: "level_fighter" }, atLeast: 1 });
  assert.equal(fighter.group, "class");
  // A single "(a)" is no choice: its lines are the gear's own, a pack as what it holds.
  assert.deepEqual(fighter.lines, [
    { item: "equipment/backpack" },
    { item: "equipment/torch", count: 10 },
    { item: "equipment/rope-hempen-50-feet" },
    { item: "equipment/dagger", count: 2 },
    { oneOf: ["equipment/crystal", "equipment/orb"] },
  ]);
  assert.deepEqual(
    fighter.choices.map((choice) => [choice.label, choice.options.map((option) => option.label)]),
    [
      ["Choice 1", ["Chain mail (if proficient)", "A shortbow and quiver of 20 arrows"]],
      ["Choice 2", ["A martial weapon and a shield", "Two martial weapons", "Any simple weapon"]],
    ],
  );
  // Armor and a shield are put on; a quiver's 20 arrows are part of the phrase; "two" of a kind is two picks.
  assert.deepEqual(fighter.choices[0].options[0].lines, [{ item: "equipment/chain-mail", equip: true }]);
  // "(if proficient)" is offered only with the training.
  assert.deepEqual(fighter.choices[0].options[0].offeredWhen, { derived: "prof_heavy_armor" });
  assert.deepEqual(fighter.choices[0].options[1].lines, [
    { item: "equipment/shortbow", equip: true },
    { item: "equipment/quiver" },
    { item: "equipment/arrow-bow", count: 20 },
  ]);
  const martial = { oneOf: ["equipment/greataxe", "equipment/longsword"], equip: true };
  assert.deepEqual(fighter.choices[1].options[0].lines, [martial, { item: "equipment/shield", equip: true }]);
  assert.deepEqual(fighter.choices[1].options[1].lines, [martial, martial]);
  assert.deepEqual(fighter.choices[1].options[2].lines, [
    { oneOf: ["equipment/dagger", "equipment/mace", "equipment/shortbow"], equip: true },
  ]);
  assert.deepEqual(acolyte.lines, [
    { item: "equipment/book" },
    { item: "equipment/pouch" },
    { coins: "gp", count: 15 },
  ]);
  assert.equal(acolyte.group, "background");
  assert.equal(acolyte.fits, undefined);
  // An "or" in the background's sentence is a choice.
  assert.deepEqual(
    build("* A greataxe", "A prayer book or prayer wheel")[1].choices[0].options.map((option) => option.label),
    ["A prayer book", "Prayer wheel"],
  );
  // A phrase the table does not know, "any" of one item, and a class the sheet has no level of stop the build.
  assert.throws(() => build("* A lantern of seeing"), /no table entry for "A lantern of seeing"/u);
  assert.throws(() => build("* Any greataxe"), /says "any" of one item/u);
  assert.throws(
    () =>
      buildStartingGear({
        classFeatures: [{ pk: "srd_bard_equipment", desc: "* A dagger", className: "Bard" }],
        classNames: new Set(["fighter"]),
        acolyteText: "A prayer book",
        itemSets,
        equipment,
      }),
    /is for no class the sheet has a level of/u,
  );
  const none = structuredClone(parsedAsset);
  delete none.items.startingGear;
  assert.equal(assertRulesetStartingGear(shippedManifest, none), 0, "no gear");
}
for (const summary of shippedSummaries) {
  assert.ok(summary.entryCount > 0, `catalog ${summary.id} must ship entries`);
}
// Every declared catalog asset is hash-pinned with the bytes it actually has.
for (const catalogPath of shippedCatalogPaths) {
  const declared = shippedManifest.files.find((file) => file.path === catalogPath);
  const buffer = await readFile(join(packageRoot, catalogPath));
  assert.ok(declared, `${catalogPath} must be declared in manifest.files`);
  assert.equal(declared.sha256, createHash("sha256").update(buffer).digest("hex"));
  assert.equal(declared.bytes, buffer.byteLength);
}

// A catalog asset on a package that never claimed to be a ruleset.
assert.throws(
  () =>
    assertRulesetPackageContract(
      rulesetManifest({ kind: ["agent"], contributions: { assets: { paths: ["catalogs/spells.json"] } } }),
    ),
  /declares the reserved catalogs\/spells\.json asset but is not kind "ruleset"/u,
);
// A path inside the reserved family that does not have its shape is refused outright. It would
// otherwise be hashed and zipped like any asset while skipping every catalog check.
for (const malformed of ["catalogs/Spells.json", "catalogs/my-list.json", "catalogs/nested/spells.json"]) {
  assert.throws(
    () =>
      assertRulesetPackageContract(
        rulesetManifest({ contributions: { assets: { paths: [RULESET_ASSET_PATH, malformed] } } }),
      ),
    /is not a "catalogs\/<id>\.json" asset/u,
    malformed,
  );
}
const withCatalogAsset = (overrides = {}) =>
  rulesetManifest({
    contributions: { assets: { paths: [RULESET_ASSET_PATH, "catalogs/knacks.json"] } },
    files: [
      { path: RULESET_ASSET_PATH, sha256: "b".repeat(64), bytes: 12 },
      { path: "catalogs/knacks.json", sha256: "d".repeat(64), bytes: 40 },
    ],
    ...overrides,
  });
assert.doesNotThrow(() => assertRulesetPackageContract(withCatalogAsset()));
// Listed as an asset but never hash-pinned, so it would ship unverified.
assert.throws(
  () =>
    assertRulesetPackageContract(
      withCatalogAsset({ files: [{ path: RULESET_ASSET_PATH, sha256: "b".repeat(64), bytes: 12 }] }),
    ),
  /must declare catalogs\/knacks\.json in manifest\.files/u,
);

// The document side. A tiny ruleset stands in for the shipped one so each
// rejection is provoked by exactly one difference.
const testDocument = (catalogs) => ({
  id: "test",
  version: 1,
  name: "Test",
  sheet: { lists: [{ id: "knacks", columns: [{ id: "name" }, { id: "notes" }] }] },
  catalogs,
});
const knack = { id: "road-sense", label: "Road Sense", rows: [{ list: "knacks", values: { name: "Road Sense" } }] };
const inlineCatalog = { id: "knacks", label: "Knacks", feeds: ["knacks"], entries: [knack] };
const inlineManifest = rulesetManifest();

assert.deepEqual(assertRulesetCatalogs(inlineManifest, testDocument([inlineCatalog])), [
  { id: "knacks", entryCount: 1, bytes: null },
]);
// A ruleset with no catalogs at all is untouched.
assert.deepEqual(assertRulesetCatalogs(rulesetManifest(), testDocument(undefined)), []);

// The asset side. The path is derived from the catalog's id, so a file cannot
// belong to another catalog and an orphan file cannot ride along unread.
const assetCatalog = { id: "knacks", label: "Knacks", feeds: ["knacks"], asset: "catalogs/knacks.json" };
const assetDocument = testDocument([assetCatalog]);
const assetManifest = withCatalogAsset();
const catalogFile = (overrides = {}) =>
  new Map([
    ["catalogs/knacks.json", JSON.stringify({ schemaVersion: 1, catalog: "knacks", entries: [knack], ...overrides })],
  ]);

assert.deepEqual(assertRulesetCatalogs(assetManifest, assetDocument, catalogFile()), [
  { id: "knacks", entryCount: 1, bytes: catalogFile().get("catalogs/knacks.json").length },
]);
assert.throws(
  () => assertRulesetCatalogs(assetManifest, testDocument([{ ...assetCatalog, asset: "catalogs/tricks.json" }])),
  /must name "catalogs\/knacks\.json"/u,
);
assert.throws(
  () => assertRulesetCatalogs(inlineManifest, assetDocument),
  /is not declared in contributions\.assets\.paths/u,
);
assert.throws(
  () => assertRulesetCatalogs(assetManifest, assetDocument, new Map()),
  /missing the catalogs\/knacks\.json/u,
);
assert.throws(
  () => assertRulesetCatalogs(assetManifest, assetDocument, catalogFile({ catalog: "tricks" })),
  /names catalog "tricks", not "knacks"/u,
);
assert.throws(
  () => assertRulesetCatalogs(assetManifest, assetDocument, new Map([["catalogs/knacks.json", "{ not json"]])),
  /is not valid JSON/u,
);
// A declared asset no catalog names would be hashed and shipped but never read.
assert.throws(
  () => assertRulesetCatalogs(assetManifest, testDocument([inlineCatalog]), catalogFile()),
  /declares catalogs\/knacks\.json but no catalog in ruleset\.json names it/u,
);
// A name for an entry, as "<catalog>/<entry>" or { catalog, ids }, must be one that catalog holds, read
// from its file too. A name whose catalog this ruleset does not have is left alone.
{
  const naming = (ref, ids = ["road-sense"]) => ({ ...assetDocument, note: ref, grants: { catalog: "knacks", ids } });
  assert.equal(assertRulesetReferences(assetManifest, naming("knacks/road-sense"), catalogFile()), 2);
  assert.equal(assertRulesetReferences(assetManifest, naming("spells/fire-bolt"), catalogFile()), 1);
  assert.throws(
    () => assertRulesetReferences(assetManifest, naming("knacks/road-sence"), catalogFile()),
    /ruleset\.json\.note names "knacks\/road-sence", which that catalog does not hold/u,
  );
  assert.throws(
    () => assertRulesetReferences(assetManifest, naming("knacks/road-sense", ["trail-lore"]), catalogFile()),
    /ruleset\.json\.grants\.ids names "knacks\/trail-lore"/u,
  );
  assert.throws(
    () =>
      assertRulesetReferences(
        assetManifest,
        assetDocument,
        catalogFile({ entries: [{ ...knack, needs: "knacks/trail-lore" }] }),
      ),
    /catalogs\/knacks\.json\.entries\.0\.needs names "knacks\/trail-lore"/u,
  );
  // Every name the shipped package gives resolves.
  assert.ok(assertRulesetReferences(shippedManifest, shippedDocument, shippedCatalogSources) > 0);
}

// The threat scale is what an opponent NOBODY WROTE is pulled onto, so a higher rating may never
// allow less than a lower one: a Game Master's own rating 12 monster would otherwise be clamped to
// what the two SRD creatures of that rating happen to print, which is a dagger and a spell list.
// The build makes every cap and floor a running maximum; this is what stops that quietly coming
// undone. The numbers themselves stay the SRD creatures' own.
{
  const tiers = parsedAsset.combat.threat.tiers;
  assert.ok(tiers.length > 20, "the shipped scale must cover the SRD's challenge ratings");
  // And a floor is never above the cap it sits under, or the band would be empty.
  for (const tier of tiers) {
    assert.ok(tier.health[0] <= tier.health[1], `${tier.id} health floor is above its cap`);
    assert.ok(tier.damagePerRound[0] <= tier.damagePerRound[1], `${tier.id} damage floor is above its cap`);
  }
}

const combatSheet = {
  fields: [
    { id: "ac", label: "Armor Class", type: "number" },
    { id: "speed", label: "Speed", type: "number" },
    { id: "mood", label: "Mood", type: "text" },
  ],
  derived: [{ id: "initiative", label: "Initiative" }],
  abilities: [{ id: "str", label: "Strength" }],
  skills: [],
  saves: [{ id: "str_save", label: "Strength save" }],
  lists: [
    {
      id: "attacks",
      label: "Attacks",
      columns: [
        { id: "name", label: "Name", type: "text" },
        { id: "ability", label: "Ability", type: "enum", values: ["str"] },
        { id: "proficient", label: "Proficient", type: "boolean" },
        { id: "bonus", label: "Bonus", type: "number" },
        { id: "damage", label: "Damage", type: "dice" },
        { id: "damage_type", label: "Damage type", type: "text" },
      ],
    },
    {
      id: "spells",
      label: "Spells",
      columns: [
        { id: "name", label: "Name", type: "text" },
        { id: "level", label: "Level", type: "number" },
        { id: "prepared", label: "Prepared", type: "boolean" },
      ],
    },
  ],
  live: {
    pools: [{ id: "hp" }, { id: "stress", start: "empty" }],
    tracks: [{ id: "wins" }, { id: "losses" }],
    text: [{ id: "concentration" }],
    conditions: [{ id: "prone" }, { id: "stunned" }],
  },
};
const combatBlock = {
  kind: "attack-vs-defense",
  health: { pool: "hp" },
  defense: { field: "ac" },
  initiative: { dice: { count: 1, sides: 20 }, modifier: { derived: "initiative" } },
  attackRoll: { dice: { count: 1, sides: 20 }, advantage: true, naturals: { max: "critical", min: "miss" } },
  economy: {
    budgets: [
      { id: "action", label: "Action", per: "turn", count: 1 },
      { id: "bonus", label: "Bonus action", per: "turn", count: 1 },
    ],
    movement: { field: "speed" },
  },
  attacks: [
    {
      list: "attacks",
      budget: "action",
      name: "name",
      toHit: { ability: { column: "ability" }, proficiency: { column: "proficient" }, bonus: { column: "bonus" } },
      damage: { dice: { column: "damage" }, ability: { column: "ability" }, type: { column: "damage_type" } },
    },
  ],
  abilities: [{ list: "spells", onlyWhen: "prepared", alwaysWhen: { column: "level", equals: 0 }, budget: "action" }],
  standard: ["dodge", "help"],
  conditions: [{ condition: "prone", effects: ["own-attacks-disadvantage"] }],
  concentration: { text: "concentration", save: "str_save", floor: 10, fromDamage: 0.5 },
  dying: { kind: "saves", successes: "wins", failures: "losses", dice: { count: 1, sides: 20 }, succeedAt: 10 },
  damageTypes: ["fire", "cold"],
  threat: {
    tiers: [
      { id: "low", label: "Low", health: [1, 10], defense: 12, toHit: 3, damagePerRound: [1, 4], saveDifficulty: 11 },
    ],
  },
};
const combatDocument = (combat) => ({ id: "test", version: 1, name: "Test", sheet: combatSheet, combat });

// Multiclass spellcasting (0.56.0, 1.108): each spell's class supplies its ability.
{
  const source = parsedAsset.combat.abilities.find((each) => each.list === "spells");
  assert.equal(source.byColumn.column, "class");
  for (const [name, ability] of Object.entries({
    wizard: "int",
    cleric: "wis",
    druid: "wis",
    ranger: "wis",
    bard: "cha",
    paladin: "cha",
    sorcerer: "cha",
    warlock: "cha",
  })) {
    assert.deepEqual(source.byColumn.values[name], {
      toHit: { derived: `spell_attack_${ability}` },
      saveDifficulty: { derived: `spell_save_dc_${ability}` },
    });
  }
  assert.equal(source.byColumn.values.any, undefined);
  assert.deepEqual(source.toHit, { derived: "spell_attack" });
  assert.deepEqual(source.saveDifficulty, { derived: "spell_save_dc" });
  const columns = parsedAsset.sheet.lists.find((list) => list.id === "spells").columns;
  assert.deepEqual(
    columns.slice(0, 2).map((column) => column.id),
    ["name", "class"],
  );
  assert.equal(columns[1].default, "any");
  assert.deepEqual(columns[1].values, [
    "any",
    "bard",
    "cleric",
    "druid",
    "paladin",
    "ranger",
    "sorcerer",
    "warlock",
    "wizard",
  ]);
  const sheet = evaluateSheet(parsedAsset, {
    abilities: { int: 18, wis: 16, cha: 12 },
    skills: {},
    saves: {},
    bonuses: {},
    lists: {},
    fields: { level_cleric: 2, level_wizard: 3, spellcasting_ability: "cha", spell_attack_extra: 2, spell_dc_extra: 1 },
  });
  for (const [ability, modifier] of [
    ["int", 4],
    ["wis", 3],
    ["cha", 1],
  ]) {
    for (const kind of ["spell_attack", "spell_save_dc"]) {
      const value = parsedAsset.sheet.derived.find((each) => each.id === `${kind}_${ability}`);
      assert.ok(value);
      assert.equal(value.section, "spellcasting");
      assert.deepEqual(value.hideWhen, { field: "spellcasting_ability", equals: "none" });
    }
    assert.equal(sheet.derived(`spell_attack_${ability}`), 3 + modifier + 2);
    assert.equal(sheet.derived(`spell_save_dc_${ability}`), 8 + 3 + modifier + 1);
  }
  const fixture = combatDocument(structuredClone(combatBlock));
  fixture.sheet = structuredClone(combatSheet);
  fixture.sheet.lists[1].columns.push({ id: "class", type: "enum", values: ["any", "wizard", "cleric"] });
  const byColumn = {
    column: "class",
    values: { wizard: { toHit: { const: 5 } }, cleric: { saveDifficulty: { const: 14 } } },
  };
  fixture.combat.abilities[0].byColumn = byColumn;

  // 1.109: the starting-gear step offers only the kits the character fits.
  const equipmentStep = parsedAsset.sheet.builder.steps.find((step) => step.id === "equipment");
  assert.equal(equipmentStep.kind, "startingGear");
  assert.equal(equipmentStep.strict, true);

  // 1.130: the Cantrips and Spells steps stamp each row's Class from the class pick that offered it.
  for (const id of ["cantrips", "spells"]) {
    assert.deepEqual(parsedAsset.sheet.builder.steps.find((step) => step.id === id).stamp, {
      class: { fromWithin: "spell_class" },
      // A picked spell comes prepared.
      ...(id === "spells" ? { prepared: true } : {}),
    });
  }
  const classesCatalog = parsedAsset.catalogs.find((catalog) => catalog.id === "classes");
  const spellClass = (id) => classesCatalog.entries.find((entry) => entry.id === id)?.filters?.spell_class;
  assert.equal(spellClass("wizard"), "wizard");
  assert.equal(spellClass("cleric-multiclass"), "cleric");
  assert.equal(spellClass("warlock-third-class"), "warlock");
  assert.equal(spellClass("fighter"), undefined);
}

// The ancient dragons' 10-foot-wide lines (0.55.0, 1.128).
{
  const entries = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const wide = entries.flatMap((entry) =>
    entry.creature.actions.filter((action) => action.area?.width).map((action) => [entry.id, action.area]),
  );
  assert.deepEqual(
    wide.map(([id]) => id),
    [
      "ancient-black-dragon",
      "ancient-blue-dragon",
      "ancient-brass-dragon",
      "ancient-bronze-dragon",
      "ancient-copper-dragon",
    ],
  );
  assert.deepEqual(wide[1][1], { shape: "line", size: 120, width: 10 });
}

// Healing Touch (1.121): printed dice and daily uses, without an attack roll.
{
  const entries = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  // Five, with the unicorn's Heal Self, a legendary action on itself.
  assert.equal(entries.flatMap((entry) => entry.creature.actions).filter((action) => action.heal).length, 5);
  assert.deepEqual(
    entries.find((entry) => entry.id === "unicorn").creature.actions.find((action) => action.id === "heal_self"),
    {
      id: "heal_self",
      name: "Heal Self",
      budget: "action",
      self: true,
      heal: { dice: "2d8", flat: 2 },
      qualities: ["magical"],
      signature: { cost: 3 },
    },
  );
  for (const [id, dice, flat, count] of [
    ["deva", "4d8", 2, 3],
    ["planetar", "6d8", 3, 4],
    ["solar", "8d8", 4, 4],
    ["unicorn", "2d8", 2, 3],
  ]) {
    const action = entries
      .find((entry) => entry.id === id)
      .creature.actions.find((action) => action.id === "healing_touch");
    assert.deepEqual(
      action,
      {
        id: "healing_touch",
        name: "Healing Touch",
        budget: "action",
        heal: { dice, flat },
        // Its cures (1.261): "freed from any curse, disease, poison, blindness, or deafness", or the
        // unicorn's "removes all diseases and neutralizes all poisons".
        ends: {
          conditions:
            id === "unicorn" ? ["disease", "poisoned"] : ["curse", "disease", "poisoned", "blinded", "deafened"],
        },
        targets: "ally",
        uses: { per: "day", count },
        // "The target magically regains" (1.262): magical healing.
        qualities: ["magical"],
      },
      id,
    );
  }
}

// ── Items (Capability API 1.49) ──
//
// An item catalog writes no rows: each entry carries an item, named in the ruleset's `items` block.

const itemDocument = (edit = () => {}, header = {}) => {
  const document = {
    id: "test",
    version: 1,
    name: "Test",
    sheet: combatSheet,
    items: { categories: [{ id: "weapon", label: "Weapon" }] },
    catalogs: [
      {
        id: "gear",
        label: "Gear",
        holds: "items",
        entries: [{ id: "club", label: "Club", item: { category: "weapon" } }],
        ...header,
      },
    ],
  };
  edit(document);
  return document;
};
const itemManifest = rulesetManifest();
assert.deepEqual(
  assertRulesetCatalogs(itemManifest, itemDocument()).map((summary) => summary.entryCount),
  [1],
  "an item entry writes no rows, and the catalog checks let it",
);

// ── The shipped equipment (P1-1) ──
//
// The SRD 5.1 equipment tables as items, pinned to what the SRD prints, so a converter change that
// moves a number is caught here rather than at somebody's table.
{
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  const byId = new Map(equipment.map((entry) => [entry.id, entry.item]));
  const counts = {};
  for (const item of byId.values()) counts[item.category] = (counts[item.category] ?? 0) + 1;
  assert.deepEqual(counts, {
    gear: 93,
    tool: 35,
    weapon: 37,
    armor: 12,
    ammunition: 4,
    shield: 1,
    poison: 15,
    material: 43,
  });
  // No trade goods, vehicles or poisons, and the fixture's second, free Acid is not the SRD's.
  for (const id of ["cow", "galley", "wagon", "acid"]) assert.equal(byId.has(id), false, id);
  // Armor: base, Dexterity, Strength and Stealth as the Armor table prints them.
  const armor = (id) => byId.get(id);
  assert.deepEqual(armor("plate-armor").stats, { weight: 65, ac_base: 18, dex_cap: 0, dex_floor: 0 });
  assert.deepEqual(armor("plate-armor").requires, [
    { value: { derived: "armor_speed_strength" }, atLeast: 15, otherwise: { modifiers: [{ to: "speed", flat: -10 }] } },
    // Worn without its training.
    { value: { derived: "heavy_armor_levels" }, atLeast: 1, otherwise: { keepsOn: ["armor_untrained"] } },
  ]);
  assert.deepEqual(armor("half-plate").stats, { weight: 40, ac_base: 15, dex_cap: 2 });
  assert.deepEqual(armor("half-plate").slots, { body: 1 }, "armor is worn on the body, one suit at a time");
  assert.deepEqual(armor("studded-leather-armor").stats, { weight: 13, ac_base: 12 });
  assert.deepEqual(
    equipment.filter((entry) => entry.item.worn?.effects?.includes("own-checks-disadvantage")).map((entry) => entry.id),
    ["chain-mail", "half-plate", "padded-armor", "plate-armor", "ring-mail", "scale-mail", "splint-armor"],
    "the SRD's seven armors that give disadvantage on Stealth",
  );
  for (const id of ["chain-mail", "splint-armor"])
    assert.equal(armor(id).requires[0].atLeast, id === "chain-mail" ? 13 : 15);
  assert.deepEqual(byId.get("shield"), {
    category: "shield",
    rarity: "common",
    slots: { hands: 1 },
    requires: [{ value: { derived: "shield_levels" }, atLeast: 1, otherwise: { keepsOn: ["armor_untrained"] } }],
    tags: ["mundane"],
    stats: { weight: 6, ac_bonus: 2, unarmored_ac_bonus: 0 },
    cost: { amount: 10, unit: "gp" },
  });
  // Weapons: the attack a held weapon makes.
  assert.deepEqual(byId.get("rapier").attack, {
    budget: "action",
    toHit: { abilities: ["str", "dex"], proficiency: { derived: "prof_named_weapons" } },
    damage: {
      dice: "1d8",
      abilities: ["str", "dex"],
      type: "piercing",
      sheetBonus: { derived: "dueling" },
      oneHanded: true,
      rerollUpTo: { listSum: { list: "features", column: "reroll_two_handed" } },
    },
    reach: 5,
    strikes: { derived: "attacks_per_action_total" },
  });
  assert.deepEqual(byId.get("longbow").attack.ammo, { tag: "arrow", recover: 0.5 });
  assert.deepEqual(byId.get("longbow").slots, { hands: 2 });
  assert.equal(byId.get("crossbow-light").attack.strikes, undefined, "a weapon that loads fires once");
  assert.equal(byId.get("dagger").attack.offHand, true);
  assert.equal(byId.get("handaxe").attack.offHand, true);
  assert.equal(byId.get("crossbow-hand").attack.offHand, undefined, "a light ranged weapon is no off-hand strike");
  assert.deepEqual(byId.get("longbow").attack.toHit.abilities, ["dex"], "a ranged weapon rolls Dexterity");
  assert.deepEqual(byId.get("longbow").attack.damage.abilities, ["dex"]);
  assert.deepEqual(byId.get("dagger").attack.range, { normal: 20, long: 60 });
  assert.deepEqual(byId.get("longsword").attack.versatile, { dice: "1d10" });
  assert.equal(byId.get("glaive").attack.reach, 10);
  // The SRD prints the shortsword piercing where the fixture says slashing, for the item and the row.
  assert.equal(byId.get("shortsword").attack.damage.type, "piercing");
  assert.equal(
    parsedAsset.catalogs.find((catalog) => catalog.id === "weapons").entries.find((entry) => entry.id === "shortsword")
      .rows[0].values.damage_type,
    "piercing",
  );
  assert.equal(byId.get("greataxe").attack.toHit.proficiency.derived, "prof_martial_weapons");
  assert.equal(byId.get("club").attack.toHit.proficiency.derived, "prof_simple_weapons");
  assert.deepEqual(byId.get("lance").slots, { hands: 2 }, "the lance on foot");
  // The blowgun deals its flat 1 and the net only restrains (1.511).
  assert.deepEqual(byId.get("blowgun").attack.damage, { bonus: 1, abilities: ["dex"], type: "piercing" });
  assert.deepEqual(byId.get("net").attack.damage, {});
  // Weights and costs: the SRD's own, the fixture's three missing weights put back.
  assert.equal(byId.get("greatsword").stats.weight, 6);
  assert.equal(byId.get("rod").stats.weight, 2);
  assert.equal(byId.get("blanket").stats.weight, 3);
  assert.deepEqual(byId.get("arrow-bow").cost, { amount: 5, unit: "cp" });
  assert.deepEqual(byId.get("paper-one-sheet").cost, { amount: 2, unit: "sp" });
  assert.deepEqual(byId.get("spyglass").cost, { amount: 1000, unit: "gp" });
  // Metal-headed, for what corrodes metal.
  assert.deepEqual(byId.get("arrow-bow").tags, ["arrow", "metal", "mundane"]);
  // Spellcasting focuses, from the SRD's own lists of them.
  const focus = (tag) => equipment.filter((entry) => entry.item.tags?.includes(tag)).map((entry) => entry.id);
  assert.deepEqual(focus("arcane_focus"), ["crystal", "orb", "rod", "staff", "wand"]);
  assert.deepEqual(focus("druidic_focus"), ["sprig-of-mistletoe", "totem", "wooden-staff", "yew-wand"]);
  assert.deepEqual(focus("holy_symbol"), ["amulet", "emblem", "reliquary"]);
  // Coins weigh fifty to the pound, at the SRD's exchange.
  assert.deepEqual(
    parsedAsset.items.currencies.map((family) => [family.perWeight, family.units.map((unit) => [unit.id, unit.value])]),
    [
      [
        50,
        [
          ["cp", 1],
          ["sp", 10],
          ["ep", 50],
          ["gp", 100],
          ["pp", 1000],
        ],
      ],
    ],
  );
  // Armor Class reads what is worn, and Sneak Attack names held weapons.
  assert.deepEqual(parsedAsset.combat.defense, { derived: "armor_class" });
  assert.deepEqual(parsedAsset.combat.offHand, {
    budget: "bonus",
    ability: "penalty-only",
    fullWhen: { listSum: { list: "features", column: "offhand_ability" } },
  });
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(features.find((entry) => entry.id === "rogue-sneak-attack").mechanics.rider.weapons, {
    tags: ["finesse", "ranged"],
  });
}

// ── The shipped potions, scrolls and consumables (P1-2) ──
{
  const magic = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  const byId = new Map(magic.map((entry) => [entry.id, entry.item]));
  const potions = magic.filter((entry) => entry.item.category === "potion");
  const scrolls = magic.filter((entry) => entry.item.category === "scroll");
  assert.equal(potions.length, 38, "the SRD potions and ten resistance choices");
  // Nor a plain entry holding only a spell's choices: each choice has its own scroll.
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.filter(
    (entry) => entry.filters.kind !== "special function" && !(entry.variants && !entry.mechanics),
  );
  assert.equal(scrolls.length, spells.length, "a scroll of every spell");
  // Healing, read off the SRD's table by each potion's name.
  assert.deepEqual(
    ["potion-of-healing", "potion-of-greater-healing", "potion-of-superior-healing", "potion-of-supreme-healing"].map(
      (id) => [byId.get(id).rarity, byId.get(id).use.amount.dice],
    ),
    [
      ["common", "2d4+2"],
      ["uncommon", "4d4+4"],
      ["rare", "8d4+8"],
      ["very_rare", "10d4+20"],
    ],
  );
  assert.deepEqual(byId.get("potion-of-heroism").use.temporary, { flat: 10 });
  assert.deepEqual(byId.get("potion-of-heroism").use.applies, [{ condition: "blessed", duration: { rounds: 600 } }]);
  assert.deepEqual(byId.get("potion-of-speed").use.applies, [{ condition: "hasted", duration: { rounds: 10 } }]);
  assert.deepEqual(byId.get("potion-of-flying").use.applies, [
    { condition: "potion_flying", duration: { rounds: 600 } },
  ]);
  for (const potion of potions) assert.equal(potion.item.use?.consumes ?? true, true, `${potion.id} is drunk once`);
  // Scrolls: the SRD's table by level, the spell's own mechanics, and a reading check above level 0.
  const fireball = byId.get("spell-scroll-fireball");
  assert.equal(fireball.rarity, "uncommon");
  assert.deepEqual(
    [fireball.use.saveDifficulty, fireball.use.amount, fireball.use.damageType, fireball.use.consumes],
    [15, { dice: "8d6" }, "fire", true],
  );
  assert.deepEqual(fireball.use.gate, {
    check: { value: { abilityModFromField: "spellcasting_ability" } },
    difficulty: 13,
    unless: { value: { derived: "slots_3" }, atLeast: 1 },
  });
  assert.deepEqual(
    [byId.get("spell-scroll-fire-bolt").use.toHit, byId.get("spell-scroll-fire-bolt").use.gate],
    [{ bonus: 5 }, undefined],
    "a cantrip: the scroll's +5 and no check",
  );
  assert.equal(byId.get("spell-scroll-wish").rarity, "legendary");
  assert.deepEqual(
    [
      byId.get("spell-scroll-magic-missile").use.gate.difficulty,
      byId.get("spell-scroll-magic-missile").use.gate.unless,
    ],
    [11, { value: { derived: "slots_1" }, atLeast: 1 }],
    "a 1st-level scroll asks for a 1st-level slot",
  );
  assert.deepEqual(byId.get("spell-scroll-bless").use.applies, [{ condition: "blessed", duration: { rounds: 10 } }]);
  assert.deepEqual(
    [byId.get("potion-of-healing").use.kind, byId.get("potion-of-healing").use.targets],
    ["heal", "ally"],
    "a potion heals whoever drinks it, the drinker or somebody fed it",
  );
  assert.equal(byId.get("spell-scroll-knock").use, undefined, "a utility spell's scroll is text");
  assert.equal(byId.get("spell-scroll-healing-word").use.budget, "action", "a scroll is read with an action");
  // A reaction's scroll is read as its reaction.
  assert.equal(byId.get("spell-scroll-shield").use.budget, "reaction", "a reaction's scroll is read with a reaction");
  for (const scroll of scrolls) {
    if (scroll.item.use && scroll.item.use.budget !== "reaction") {
      // Concentration rides along (Capability API 1.174), checked with 0.73.0.
      for (const key of ["cost", "perCostStep", "scales", "reaction"]) {
        assert.equal(scroll.item.use[key], undefined, `${scroll.id} carries no ${key}`);
      }
    }
  }
  // The thrown consumables, and the poisons as items.
  const equipment = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  assert.deepEqual(without(equipment.get("acid-vial").use, "title"), {
    kind: "attack",
    budget: "action",
    range: 20,
    attackRoll: true,
    toHit: { abilities: ["dex"] },
    amount: { dice: "2d6" },
    damageType: "acid",
    consumes: true,
  });
  assert.deepEqual(
    [equipment.get("alchemists-fire-flask").use.amount, equipment.get("alchemists-fire-flask").use.damageType],
    // Its 1d4 burns as each of its target's turns starts (alchemists_fire), not on the hit.
    [{ flat: 0 }, "fire"],
  );
  assert.deepEqual(
    equipment.get("holy-water-flask").use.plus,
    [{ dice: "2d6", type: "radiant", targetIs: { types: ["fiend", "undead"] } }],
    "holy water harms only fiends and undead (0.67.0)",
  );
  assert.equal([...equipment.values()].filter((item) => item.category === "poison").length, 15);
}

// ── The shipped magic arms, armor and wondrous items (P1-3a) ──
{
  const magic = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  const byId = new Map(magic.map((entry) => [entry.id, entry.item]));
  const counts = {};
  for (const item of byId.values()) counts[item.category] = (counts[item.category] ?? 0) + 1;
  assert.deepEqual(counts, {
    potion: 38,
    // 0.164.0: one more, Produce Flame held, as Enlarge/Reduce has its Reduce; 0.191.0: Plane Shift (Banish); 0.237.0: Glyph of Warding's cold, fire, lightning and thunder runes;
    // 0.238.0: Magic Circle's eleven more; 0.239.0: Symbol's five; 0.240.0: its Fear and Hopelessness;
    // 0.242.0: Bestow Curse's ability scores and Hallow's Extradimensional Interference; 0.244.0: Bestow
    // Curse one scroll again.
    // And Antipathy/Sympathy on an object (0.246.0), a scroll of each; Forcecage's box (0.284.0); True
    // Polymorph's object choices (0.296.0); Alter Self's Natural Weapons (0.297.0); Wish's menu (0.368.0, 0.369.0).
    scroll: 418,
    // The Rod of Lordly Might's three forms (0.270.0).
    // The Berserker Axe's three axes (0.431.0).
    weapon: 220,
    // Armor +1/+2/+3 for the twelve armors and the three typed Armors of Vulnerability (0.431.0).
    armor: 205,
    // Shield +1/+2/+3 (0.431.0).
    shield: 7,
    // The Rings of Elemental Command, each with its elemental slain (0.323.0).
    ring: 40,
    rod: 6,
    staff: 12,
    wand: 15,
    // Bag of Tricks' rust and tan bags (0.266.0); Carpet of Flying's three larger carpets (0.295.0); the
    // Feather Token's whip (0.325.0), two more ivory goats (0.327.0) and Goodberry's berry (0.335.0); the Feather Token's bird (0.352.0); Creation's object (0.369.0).
    // And the Ioun Stone of Fortitude (0.431.0).
    wondrous: 167,
    // An arrow of slaying for each creature type (0.301.0); Ammunition +1/+2/+3 of four kinds (0.431.0).
    ammunition: 27,
  });
  // The fixture files mithral half plate as a weapon and the potion of fire giant strength as wondrous.
  for (const entry of magic) {
    // A shield's training (0.317.0) is no armor's number.
    if (
      entry.item.requires?.some((one) => one.value.derived !== "shield_levels") ||
      entry.item.stats?.ac_base !== undefined
    ) {
      assert.equal(entry.item.category, "armor", `${entry.id} has armor's numbers`);
    }
  }
  assert.equal(byId.get("potion-of-fire-giant-strength").category, "potion");
  assert.equal(byId.get("flame-tongue-longsword").attack.toHit.bonus, undefined, "a flame tongue's fire is its text");
  // Armor and shields start from the SRD's own.
  assert.deepEqual(byId.get("dwarven-plate").stats, { weight: 65, ac_base: 18, dex_cap: 0, dex_floor: 0, ac_bonus: 2 });
  assert.equal(byId.get("dwarven-plate").requires[0].atLeast, 15);
  assert.deepEqual(
    [byId.get("mithral-armor-plate").requires, byId.get("mithral-armor-plate").worn],
    // Its training still asked.
    [
      [{ value: { derived: "heavy_armor_levels" }, atLeast: 1, otherwise: { keepsOn: ["armor_untrained"] } }],
      undefined,
    ],
    "mithral: no Strength requirement and no Stealth disadvantage",
  );
  assert.deepEqual(byId.get("animated-shield").stats, { weight: 6, ac_bonus: 2, unarmored_ac_bonus: 0 });
  assert.deepEqual(byId.get("animated-shield").slots, { hands: 1 });
  // Worn numbers, read off each item's sentence.
  assert.deepEqual(
    [byId.get("ring-of-protection").stats.ac_bonus, byId.get("ring-of-protection").worn],
    [1, { modifiers: [{ to: "saves", flat: 1 }] }],
  );
  assert.equal(byId.get("bracers-of-defense").stats.unarmored_ac_bonus, 2);
  assert.equal(byId.get("bracers-of-defense").stats.ac_bonus, undefined, "never in armor");
  // "+2 bonus to AC if you are wearing no armor and using no shield": a shield gives the bonus as 0
  // and the sheet reads the lowest one worn, so a shield takes it away and two pairs give +2.
  const derived = new Map(parsedAsset.sheet.derived.map((value) => [value.id, value]));
  assert.ok(
    derived
      .get("ac_unarmored")
      .of.some(
        (ref) =>
          JSON.stringify(ref) ===
          JSON.stringify({ itemStat: { stat: "unarmored_ac_bonus", from: "worn", pick: "min" } }),
      ),
  );
  const shield = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries.find(
    (entry) => entry.id === "shield",
  );
  assert.equal(shield.item.stats.unarmored_ac_bonus, 0, "a shield cancels bracers");
  assert.equal(byId.get("animated-shield").stats.unarmored_ac_bonus, 0, "and so does a magic shield");
  // Hit points from the class levels at the SRD's fixed values: the largest die's highest face
  // at 1st level, its average after, Constitution once a level, at least 1; a typed number wins.
  {
    const hp = (fields, con) =>
      evaluateSheet(parsedAsset, { abilities: { con }, skills: {}, saves: {}, bonuses: {}, fields, lists: {} }).derived(
        "hp_max_total",
      );
    assert.equal(hp({ level_fighter: 5 }, 15), 44, "10 + 2, then four times 6 + 2");
    assert.equal(hp({ level_wizard: 5 }, 14), 32, "6 + 2, then four times 4 + 2");
    assert.equal(hp({ level_barbarian: 1 }, 16), 15, "12 + 3");
    assert.equal(hp({ level_fighter: 1, level_wizard: 1 }, 10), 14, "the d10 first, then 4");
    assert.equal(hp({ level_other: 3, hit_die: "d10" }, 12), 25, "the Other class die");
    assert.equal(hp({}, 6), 1, "never below 1");
    assert.equal(hp({ level_fighter: 5, hp_max: 30 }, 15), 30, "rolled low, typed by hand");
    assert.equal(hp({ level_fighter: 20 }, 20), 224);
    // The method: Average ignores a typed number, Rolled reads the Hit point rolls, By hand the typed one.
    const withRolls = (fields, con, rolls) =>
      evaluateSheet(parsedAsset, {
        abilities: { con },
        skills: {},
        saves: {},
        bonuses: {},
        fields,
        lists: { hp_rolls: rolls.map((roll) => ({ roll })) },
      }).derived("hp_max_total");
    assert.equal(hp({ level_fighter: 5, hp_max: 30, hp_method: "average" }, 15), 44, "Average ignores the typed 30");
    assert.equal(
      withRolls({ level_fighter: 5, hp_method: "rolled" }, 15, [3, 10, 1, 7]),
      10 + 21 + 10,
      "10, the rolls, Con",
    );
    assert.equal(withRolls({ level_fighter: 5, hp_method: "rolled" }, 4, []), 1, "rolled never below 1");
    assert.equal(
      withRolls({ level_fighter: 5, hp_method: "auto" }, 15, [1, 1, 1, 1]),
      44,
      "only Rolled reads the rolls",
    );
    assert.equal(hp({ level_fighter: 5, hp_max: 30, hp_method: "by_hand" }, 15), 30);
    assert.equal(hp({ level_fighter: 5, hp_method: "by_hand" }, 15), 1, "by hand with nothing typed is 1");
    // The first class's die where it is not the largest: a Wizard 5 / Fighter 1 who began as a wizard.
    assert.equal(hp({ level_wizard: 5, level_fighter: 1 }, 10), 30, "the largest die by default");
    assert.equal(hp({ level_wizard: 5, level_fighter: 1, hp_first_die: "d6" }, 10), 28, "6 + 4 x 4 + 6");
    // Rolls still to make: one row for each level after 1st.
    const left = (rows) =>
      evaluateSheet(parsedAsset, {
        abilities: { con: 10 },
        skills: {},
        saves: {},
        bonuses: {},
        fields: { level_fighter: 5, hp_method: "rolled" },
        lists: { hp_rolls: rows.map((roll) => ({ roll, counts: 1 })) },
      }).derived("hp_rolls_left");
    assert.deepEqual([left([]), left([5, 5, 5, 5]), left([5, 5, 5, 5, 5])], [4, 0, -1]);
    // The Engine holds an invented creature's hit points through the one field in the pool's sum.
    const total = parsedAsset.sheet.derived.find((value) => value.id === "hp_max_total");
    assert.equal(total.op, "sum");
    assert.deepEqual(
      total.of.filter((ref) => ref.field !== undefined),
      [{ field: "hp_max" }],
    );
    const pool = parsedAsset.sheet.live.pools.find((each) => each.id === "hp");
    assert.deepEqual(pool.max, { derived: "hp_max_total" });
    assert.equal(parsedAsset.sheet.fields.find((field) => field.id === "hp_max").default, 0, "0 means worked out");
  }
  // Extra Attack from the class levels, the highest of them (never a sum), over the typed floor; and
  // every weapon and the attack list read that, not the typed field.
  assert.deepEqual(derived.get("extra_attack_fighter").table, [
    [0, 1],
    [5, 2],
    [11, 3],
    [20, 4],
  ]);
  assert.deepEqual(
    derived.get("extra_attack_martial_level").of,
    ["barbarian", "monk", "paladin", "ranger"].map((cls) => ({ field: `level_${cls}` })),
  );
  assert.deepEqual(derived.get("extra_attack_martial").table, [
    [0, 1],
    [5, 2],
  ]);
  assert.deepEqual(derived.get("attacks_per_action_total"), {
    ...derived.get("attacks_per_action_total"),
    op: "max",
    of: [{ field: "attacks_per_action" }, { derived: "extra_attack_fighter" }, { derived: "extra_attack_martial" }],
  });
  assert.deepEqual(parsedAsset.combat.attacks[0].strikes, { derived: "attacks_per_action_total" });
  assert.ok(
    !JSON.stringify(parsedAsset.combat).includes('"field":"attacks_per_action"'),
    "nothing reads the typed field directly",
  );
  assert.deepEqual(byId.get("gauntlets-of-ogre-power").worn.abilities, { str: { set: 19 } });
  assert.deepEqual(byId.get("headband-of-intellect").worn.abilities, { int: { set: 19 } });
  assert.deepEqual(
    ["hill", "stone", "frost", "fire", "cloud", "storm"].map(
      (giant) => byId.get(`belt-of-${giant}-giant-strength`).worn.abilities.str.set,
    ),
    [21, 23, 23, 25, 27, 29],
  );
  assert.deepEqual(byId.get("stone-of-good-luck-luckstone").worn.modifiers, [
    { to: "saves", flat: 1 },
    { to: "checks", flat: 1 },
  ]);
  assert.deepEqual(byId.get("boots-of-elvenkind").worn, { effects: ["own-checks-advantage"], skills: ["stealth"] });
  assert.equal(byId.get("boots-of-elvenkind").binds, undefined, "no attunement");
  assert.deepEqual(byId.get("ring-of-warmth").worn.resist, ["cold"]);
  assert.deepEqual(byId.get("frost-brand-longsword").worn.resist, ["fire"]);
  assert.equal(byId.get("dragon-scale-mail").worn.resist, undefined, "the kind of dragon decides, which is text");
  assert.deepEqual(byId.get("brooch-of-shielding").worn.resist, ["force"]);
  assert.equal(byId.get("ioun-stone-protection").stats.ac_bonus, 1, "while it orbits your head");
  // Numbers that are not the wearer's, always: none of them.
  assert.equal(byId.get("defender-longsword").stats.ac_bonus, undefined, "a defender moves its +3, never adds to it");
  assert.equal(byId.get("vorpal-sword-longsword").worn, undefined, "a vorpal sword ignores its target's resistance");
  assert.deepEqual(
    [byId.get("rod-of-alertness").stats.ac_bonus, byId.get("rod-of-alertness").worn.modifiers],
    [undefined, undefined],
    "the rod's aura is planted first and shared",
  );
  assert.equal(byId.get("arrow-catching-shield").stats.ac_bonus, 2, "its +2 is only against ranged attacks");
  assert.equal(byId.get("ring-of-elemental-command").worn, undefined, "earned by slaying an elemental");
  // The helm resists fire while worn, its gems' light kept on.
  // Only while a ruby, and its light while any gem, is left.
  assert.deepEqual(
    byId.get("helm-of-brilliance").worn,
    {
      resist: ["fire"],
      keepsOn: ["brilliance_radiance"],
      whileLeft: [
        { keys: ["resist"], uses: "Wall of Fire (ruby)" },
        { keys: ["keepsOn"], charges: true },
      ],
    },
    "fire resistance while worn",
  );
  assert.deepEqual(byId.get("periapt-of-proof-against-poison").worn.immune, ["poison"]);
  assert.equal(byId.get("dragon-scale-mail").stats.ac_bonus, 1, "+1 to AC beside a clause about dragons");
  // Attunement, its restriction, and curses.
  // Its class read off the sheet.
  assert.deepEqual(byId.get("holy-avenger-longsword").binds, {
    restriction: "Requires Attunement by a Paladin",
    needs: [{ value: { field: "level_paladin" }, atLeast: 1 }],
  });
  for (const id of ["armor-of-vulnerability", "demon-armor", "shield-of-missile-attraction"]) {
    assert.equal(byId.get(id).binds.cursed, true, `${id} is cursed`);
  }
  assert.equal(byId.get("ring-of-protection").slots.worn, 1, "a ring is worn");
  assert.deepEqual(byId.get("boots-of-elvenkind").slots, { worn: 1 }, "boots without attunement are worn in a slot");
  assert.equal(byId.get("bag-of-holding").slots, undefined, "a bag is carried");
  // Wands that cast one spell: a charge a cast at the wand's DC, seven charges, back at dawn, a d20 on the last.
  const fireballs = byId.get("wand-of-fireballs");
  assert.deepEqual(fireballs.charges, {
    max: 7,
    recharge: { rests: ["long"], amount: { dice: "1d6+1" } },
    breaksOn: { die: 20, atMost: 1 },
  });
  assert.deepEqual(
    [fireballs.use.charges, fireballs.use.saveDifficulty, fireballs.use.amount, fireballs.stack],
    [1, 15, { dice: "8d6" }, 1],
  );
  assert.equal(byId.get("wand-of-magic-missiles").use.autoHit, true);
  assert.equal(byId.get("wand-of-lightning-bolts").use.area.shape, "line");
  assert.deepEqual(
    magic.filter((entry) => entry.item.charges).map((entry) => entry.id),
    [
      "armor-of-invulnerability",
      "bag-of-tricks",
      "bag-of-tricks-rust",
      "bag-of-tricks-tan",
      // The boots, the robe's stars, the ointment's doses and the fan count theirs.
      "boots-of-speed",
      // The elemental vessels, the silver horn and the djinni's ring call creatures.
      "bowl-of-commanding-water-elementals",
      "brazier-of-commanding-fire-elementals",
      "cape-of-the-mountebank",
      "censer-of-controlling-air-elementals",
      "circlet-of-blasting",
      // The cube's faces.
      "cube-of-force",
      // The Dagger of Venom's coating.
      "dagger-of-venom",
      // The dust's pinches, the gem's, the ring's stars and the robe's flashes.
      "dust-of-dryness",
      "efreeti-bottle",
      // These lenses, and the helm and the Wand of Polymorph below, cast.
      "eyes-of-charming",
      "figurine-of-wondrous-power-bronze-griffon",
      // The ebony fly's.
      "figurine-of-wondrous-power-ebony-fly",
      "figurine-of-wondrous-power-golden-lions",
      // The ivory goats call theirs.
      "figurine-of-wondrous-power-ivory-goat-of-terror",
      "figurine-of-wondrous-power-ivory-goat-of-traveling",
      "figurine-of-wondrous-power-ivory-goats",
      "figurine-of-wondrous-power-marble-elephant",
      "figurine-of-wondrous-power-obsidian-steed",
      "figurine-of-wondrous-power-onyx-dog",
      "figurine-of-wondrous-power-serpentine-owl",
      "figurine-of-wondrous-power-silver-raven",
      "gem-of-brightness",
      "gem-of-seeing",
      "hammer-of-thunderbolts",
      // The Helm of Brilliance's gems and the Helm of Telepathy's Suggestion.
      "helm-of-brilliance",
      "helm-of-telepathy",
      "helm-of-teleportation",
      // The brass, bronze and iron horns call theirs.
      "horn-of-valhalla-brass",
      "horn-of-valhalla-bronze",
      "horn-of-valhalla-iron",
      "horn-of-valhalla-silver",
      "ioun-stone-absorption",
      "ioun-stone-greater-absorption",
      // Once a dawn.
      "iron-bands-of-binding",
      "javelin-of-lightning",
      // The mace's Terror and the plate's etherealness.
      "mace-of-terror",
      // The necklace's beads.
      "necklace-of-fireballs",
      "nine-lives-stealer-greatsword",
      "nine-lives-stealer-longsword",
      "nine-lives-stealer-rapier",
      "nine-lives-stealer-shortsword",
      "oathbow",
      // Once a dawn.
      "pearl-of-power",
      // The haunting pipes; the sewers' pipes call their swarms.
      "pipes-of-haunting",
      "pipes-of-the-sewers",
      "plate-armor-of-etherealness",
      "restorative-ointment",
      // The elemental rings' spells and the Ring of Animal Influence's.
      "ring-of-air-elemental-command",
      "ring-of-air-elemental-command-elemental-slain",
      "ring-of-animal-influence",
      "ring-of-djinni-summoning",
      "ring-of-earth-elemental-command",
      "ring-of-earth-elemental-command-elemental-slain",
      "ring-of-evasion",
      "ring-of-fire-elemental-command",
      "ring-of-fire-elemental-command-elemental-slain",
      "ring-of-shooting-stars",
      "ring-of-the-ram",
      // Its wishes.
      "ring-of-three-wishes",
      "ring-of-water-elemental-command",
      "ring-of-water-elemental-command-elemental-slain",
      "robe-of-scintillating-colors",
      "robe-of-stars",
      "rod-of-absorption",
      "rod-of-lordly-might",
      // Once a dawn.
      "rod-of-rulership",
      // The Scarab of Protection's charges.
      "scarab-of-protection",
      "staff-of-charming",
      "staff-of-fire",
      "staff-of-frost",
      "staff-of-healing",
      "staff-of-power",
      "staff-of-striking",
      "staff-of-swarming-insects",
      "staff-of-the-magi",
      "staff-of-the-woodlands",
      "staff-of-thunder-and-lightning",
      "staff-of-withering",
      "stone-of-controlling-earth-elementals",
      // The talismans' fissures.
      "talisman-of-pure-good",
      "talisman-of-ultimate-evil",
      // Its Dominate Beast.
      "trident-of-fish-command",
      "wand-of-binding",
      "wand-of-fear",
      "wand-of-fireballs",
      "wand-of-lightning-bolts",
      "wand-of-magic-missiles",
      "wand-of-paralysis",
      "wand-of-polymorph",
      "wand-of-web",
      "wand-of-wonder",
      "wind-fan",
      "wings-of-flying",
    ],
    "charges only where a use, a slay, a mode or a hit spends them",
  );
  // A staff wielded as a magic quarterstaff is one, with its bonus.
  assert.deepEqual(
    ["staff-of-striking", "staff-of-power", "staff-of-withering"].map((id) => byId.get(id).attack?.toHit.bonus ?? null),
    [3, 2, null],
  );
  assert.equal(byId.get("staff-of-fire").attack, undefined, "a staff that is not a quarterstaff");
  // A magic quarterstaff is made of the quarterstaff, not of the druid's staff that is one too.
  assert.ok(!byId.get("quarterstaff-1").tags.includes("druidic_focus"), "a +1 quarterstaff is no focus");
}

// SRD item effects use existing Engine primitives, with unsupported effects left as text.
{
  const entries = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  const items = new Map(entries.map((entry) => [entry.id, entry.item]));
  const damageTypes = [
    "acid",
    "cold",
    "fire",
    "force",
    "lightning",
    "necrotic",
    "poison",
    "psychic",
    "radiant",
    "thunder",
  ];
  const armorKinds = [
    "leather",
    "padded",
    "studded-leather",
    "hide",
    "chain-shirt",
    "scale-mail",
    "half-plate",
    "breastplate",
    "ring-mail",
    "chain-mail",
    "splint",
    "plate",
  ];
  for (const type of damageTypes) {
    assert.deepEqual(items.get(`ring-of-resistance-${type}`).worn.resist, [type]);
    for (const armor of armorKinds) {
      const original = items.get(`armor-of-resistance-${armor}`);
      const variant = items.get(`armor-of-resistance-${armor}-${type}`);
      assert.deepEqual(variant.worn.resist, [type]);
      assert.deepEqual(variant.stats, original.stats, "a resistance variant keeps the armor's AC and weight");
      assert.deepEqual(variant.binds, original.binds);
      assert.deepEqual(variant.slots, original.slots);
    }
  }
  for (const [dragon, type] of Object.entries({
    black: "acid",
    blue: "lightning",
    brass: "fire",
    bronze: "lightning",
    copper: "acid",
    gold: "fire",
    green: "poison",
    red: "fire",
    silver: "cold",
    white: "cold",
  }))
    assert.deepEqual(items.get(`dragon-scale-mail-${dragon}`).worn.resist, [type]);
  assert.equal(items.get("ring-of-resistance").worn, undefined, "a GM's undecided ring never resists every type");
  assert.equal(items.get("potion-of-resistance").use, undefined, "NEEDS ENGINE: typed condition resistance");

  for (const bonus of [1, 2, 3]) {
    const wand = items.get(`wand-of-the-war-mage-${bonus}`);
    assert.equal(wand.stats.spell_attack_bonus, bonus);
    assert.equal(wand.stats.spell_dc_bonus, undefined, "War Mage never raises a save DC");
    assert.deepEqual(wand.slots, { hands: 1 });
  }
  const robe = items.get("robe-of-the-archmagi");
  assert.equal(robe.stats.spell_attack_bonus, 2);
  assert.equal(robe.stats.spell_dc_bonus, 2);
  for (const staff of ["staff-of-power", "staff-of-the-magi", "staff-of-the-woodlands"])
    assert.equal(items.get(staff).stats.spell_attack_bonus, 2);
  assert.equal(items.get("staff-of-power").stats.ac_bonus, 2);
  assert.deepEqual(items.get("staff-of-power").worn.modifiers, [{ to: "saves", flat: 2 }]);
  assert.equal(items.get("staff-of-power").stats.spell_dc_bonus, undefined);

  // Substitute Engine itemStat reads into the existing sheet evaluator, which otherwise deliberately
  // reads an empty inventory. Prove all callers (generic/class/racial spells and movement) see the stats.
  const withWorn = (ids, fields = {}) => {
    const document = structuredClone(parsedAsset);
    const selected = ids.map((id) => items.get(id));
    const replace = (value) => {
      if (!value || typeof value !== "object") return value;
      if (value.itemStat) {
        const ref = value.itemStat;
        const values = selected.map((item) => item.stats?.[ref.stat]).filter((value) => value !== undefined);
        return {
          const:
            ref.pick === "sum"
              ? values.reduce((sum, value) => sum + value, 0)
              : values.length
                ? Math.max(...values)
                : (ref.default ?? 0),
        };
      }
      return Array.isArray(value)
        ? value.map(replace)
        : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, replace(child)]));
    };
    document.sheet.derived = replace(document.sheet.derived);
    return evaluateSheet(document, {
      skills: {},
      saves: {},
      bonuses: {},
      lists: {},
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      fields: { spellcasting_ability: "int", racial_spell_ability: "int", ...fields },
    });
  };
  const blank = withWorn([]);
  const dressed = withWorn(["robe-of-the-archmagi", "wand-of-the-war-mage-3"]);
  for (const id of ["spell_attack", "spell_attack_int", "spell_attack_wis", "spell_attack_cha", "racial_spell_attack"])
    assert.equal(dressed.derived(id) - blank.derived(id), 5, id);
  for (const id of [
    "spell_save_dc",
    "spell_save_dc_int",
    "spell_save_dc_wis",
    "spell_save_dc_cha",
    "racial_spell_save_dc",
  ])
    assert.equal(dressed.derived(id) - blank.derived(id), 2, id);
  assert.equal(withWorn(["winged-boots"], { speed: 35 }).derived("fly_speed_total"), 35);
  assert.equal(withWorn(["winged-boots"], { speed: 25, fly_speed: 60 }).derived("fly_speed_total"), 60);
  assert.equal(withWorn(["slippers-of-spider-climbing"], { speed: 35 }).derived("climb_speed_total"), 35);
  assert.equal(withWorn(["ring-of-swimming"]).derived("swim_speed_total"), 40);
  assert.equal(withWorn(["cloak-of-the-manta-ray", "ring-of-swimming"]).derived("swim_speed_total"), 60);
  for (const mode of ["fly", "swim", "climb"]) {
    assert.equal(blank.derived(`${mode}_speed_total`), 0, "taking the item off removes its speed");
    assert.deepEqual(
      parsedAsset.combat.economy.movementModes[mode],
      mode === "climb" ? { field: "climb_speed" } : { derived: `${mode}_speed_total` },
    );
  }

  const circlet = items.get("circlet-of-blasting");
  assert.deepEqual(circlet.charges, { max: 1, recharge: { rests: ["long"], amount: { flat: 1 } } });
  assert.deepEqual(
    [circlet.use.charges, circlet.use.attackRoll, circlet.use.toHit, circlet.use.amount, circlet.use.targetCount],
    [1, true, { bonus: 5 }, { dice: "2d6" }, 3],
  );
  const paralysis = items.get("wand-of-paralysis");
  assert.deepEqual(paralysis.charges, {
    max: 7,
    recharge: { rests: ["long"], amount: { dice: "1d6+1" } },
    breaksOn: { die: 20, atMost: 1 },
  });
  assert.equal(paralysis.use.charges, 1);
  assert.equal(paralysis.use.range, 60);
  assert.equal(paralysis.use.saveDifficulty, 15);
  assert.deepEqual(paralysis.use.save, { save: "con_save", onSuccess: "negates" });
  assert.deepEqual(paralysis.use.applies, [
    { condition: "paralyzed", duration: { rounds: 10 }, saveEnds: { save: "con_save", at: "turn-end" } },
  ]);
  const bead = items.get("necklace-of-fireballs-bead");
  assert.deepEqual(
    [bead.use.consumes, bead.use.range, bead.use.saveDifficulty, bead.use.amount, bead.use.area],
    [true, 60, 15, { dice: "8d6" }, { shape: "burst", size: 20 }],
  );
  assert.equal(bead.slots, undefined, "a detached bead is used from the bag");
  // Its 1d6 + 3 beads are rolled as it is found (1.573), never a fixed count.
  assert.deepEqual(
    items.get("necklace-of-fireballs").charges,
    { max: 9, rolled: "1d6+3" },
    "never invent a fixed count for 1d6 + 3 beads",
  );
  const power = items.get("staff-of-power");
  assert.deepEqual(power.charges, {
    max: 20,
    recharge: { rests: ["long"], amount: { dice: "2d8+4" } },
    breaksOn: {
      die: 20,
      atMost: 1,
      becomes: "magic_items/quarterstaff-2",
      regains: { atLeast: 20, amount: { dice: "1d8+2" } },
    },
  });
  assert.deepEqual(
    [power.use.charges, power.use.autoHit, power.use.amount, power.use.targetCount],
    [1, true, { dice: "1d4+1" }, 3],
  );
  assert.equal(power.use.save, undefined);
  const lightning = items.get("staff-of-thunder-and-lightning");
  assert.deepEqual(lightning.charges, { max: 1, recharge: { rests: ["long"], amount: { flat: 1 } } });
  assert.deepEqual(
    [lightning.use.charges, lightning.use.amount, lightning.use.area, lightning.use.saveDifficulty, lightning.use.save],
    [1, { dice: "9d6" }, { shape: "line", size: 120 }, 17, { save: "dex_save", onSuccess: "half" }],
  );

  const bracers = items.get("bracers-of-archery");
  assert.equal(bracers.stats.archery_damage, 2);
  assert.equal(bracers.stats.archery_training, 1);
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  for (const entry of [...equipment, ...entries].filter((entry) => entry.item.attack)) {
    const ref = entry.item.attack.damage.sheetBonus?.itemStat;
    const bow = entry.item.attack.ammo?.tag === "arrow";
    assert.equal(ref?.stat === "archery_damage", bow, entry.id);
    if (bow)
      assert.deepEqual(entry.item.attack.toHit.proficiency, {
        derived: entry.item.attack.range.normal === 150 ? "prof_longbow" : "prof_shortbow",
      });
  }
  for (const bow of ["longbow", "shortbow"]) {
    assert.equal(withWorn(["bracers-of-archery"], { weapon_training: "none" }).derived(`prof_${bow}`), 1);
    assert.equal(withWorn([], { weapon_training: "none" }).derived(`prof_${bow}`), 0);
  }
  for (const id of [
    "belt-of-dwarvenkind",
    "ioun-stone-agility",
    "ioun-stone-insight",
    "ioun-stone-intellect",
    "ioun-stone-leadership",
    "ioun-stone-strength",
  ])
    // A capped add (1.313).
    assert.equal(Object.values(items.get(id).worn?.abilities ?? {})[0]?.max, 20, "a +2 to at most 20");
  for (const id of [
    "ring-of-feather-falling",
    // The Dust of Sneezing and Choking chokes. The Elemental Gem calls its elemental, and the Trident of Fish
    // Command dominates.
    // The Broom of Flying flies.
  ])
    assert.equal(items.get(id).use, undefined, `${id} needs unsupported Engine keys`);
  // The Wand of Fear has its Cone of Fear (1.264); its Command waits on a use menu.
  assert.equal(items.get("wand-of-fear").use.charges, 2);
  // The Wand of Web casts Web at DC 15 (1.175).
  assert.equal(items.get("wand-of-web").use.zone.terrain.difficult, true);
}

// ── Prices and loot (P1-4) ──
{
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  const price = (id) => magic.get(id).cost;
  // By rarity and use (Sane Magical Prices' approach, the package's numbers): fighting 1,500 gp at
  // uncommon and four times a step up, helping 0.4 of that, game-changing four times; creatures by their
  // XP; a tenth for what is used up, times its pieces; scrolls doubling from 25 gp; plus what it is
  // made of. The potion of healing keeps the SRD's 50 gp.
  assert.deepEqual(
    [
      "potion-of-healing",
      "potion-of-greater-healing",
      "potion-of-climbing",
      "spell-scroll-fire-bolt",
      "spell-scroll-magic-missile",
      "spell-scroll-fireball",
      "spell-scroll-meteor-swarm",
      "ring-of-protection",
      "longsword-1",
      "dwarven-plate",
      "arrow-of-slaying",
      "wand-of-fireballs",
      "bag-of-holding",
      "broom-of-flying",
      "cubic-gate",
      "horn-of-valhalla-silver",
      "figurine-of-wondrous-power-onyx-dog",
      "necklace-of-fireballs",
      "staff-of-power",
    ].map((id) => price(id)?.amount),
    [50, 150, 50, 25, 50, 200, 12800, 6000, 1515, 25500, 2400, 6000, 600, 6000, 384000, 15750, 2400, 4200, 24000],
  );
  // The hand lists: an item whose fight is only in its text fights, a wand that only finds helps.
  assert.deepEqual(
    [
      "ring-of-the-ram",
      "potion-of-invisibility",
      "wand-of-secrets",
      "staff-of-charming",
      "belt-of-dwarvenkind",
      "talisman-of-the-sphere",
      "candle-of-invocation",
      "elemental-gem",
    ].map((id) => price(id)?.amount),
    [6000, 2400, 600, 2400, 6000, 96000, 9600, 900],
  );
  // Never for sale: an artifact, a wish (the deck of many things aside), the efreeti bottle, a cursed
  // item with nothing to pass for, and the shield guardian's amulet, which is no SRD item.
  const unpriced = [...magic].filter(([, item]) => !item.cost).map(([id]) => id);
  assert.deepEqual(unpriced, [
    // The cursed Berserker Axe.
    "berserker-axe-battleaxe",
    "berserker-axe-greataxe",
    "berserker-axe-handaxe",
    // Creation's object and Goodberry's berry, only ever made by the spell.
    "created-object",
    "demon-armor",
    "efreeti-bottle",
    "goodberry",
    "luck-blade-greatsword",
    "luck-blade-longsword",
    "luck-blade-rapier",
    "luck-blade-shortsword",
    "orb-of-dragonkind",
    "ring-of-three-wishes",
    // The Rod of Lordly Might's forms, only ever the rod itself.
    "rod-of-lordly-might-battleaxe",
    "rod-of-lordly-might-flame-tongue",
    "rod-of-lordly-might-spear",
    "shield-guardian-amulet",
    "spell-scroll-wish",
    // And its menu's scrolls.
    ...[
      "heal",
      "immunity",
      ...[
        "acid",
        "bludgeoning",
        "cold",
        "fire",
        "force",
        "lightning",
        "necrotic",
        "piercing",
        "poison",
        "psychic",
        "radiant",
        "slashing",
        "thunder",
      ].map((type) => `resistance-${type}`),
    ].map((id) => `spell-scroll-wish-${id}`),
  ]);
  // Wild chance: priced, with the warning an honest seller gives. Fakes: what each passes for, at what it
  // is truly worth, always below the price of what it passes for.
  assert.deepEqual(
    ["deck-of-many-things", "wand-of-wonder", "bag-of-beans"].map((id) => [
      price(id)?.amount,
      Boolean(magic.get(id).risky),
    ]),
    [
      [38400, true],
      [6000, true],
      [1920, true],
    ],
  );
  for (const [id, target] of [
    ["bag-of-devouring", "bag-of-holding"],
    ["dust-of-sneezing-and-choking", "dust-of-disappearance"],
    ["potion-of-poison", "potion-of-healing"],
    ["armor-of-vulnerability", "armor-of-resistance-plate"],
    ["shield-of-missile-attraction", "arrow-catching-shield"],
  ]) {
    assert.equal(magic.get(id).passesFor, `magic_items/${target}`);
    assert.ok(price(id).amount < price(target).amount, `${id} is worth less than ${target}`);
  }
  // Every magic item is tagged magical, and ordinary gear is common.
  for (const [id, item] of magic) assert.ok(item.tags?.includes("magical"), `${id} is magical`);
  for (const entry of JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries) {
    assert.equal(entry.item.rarity, "common", `${entry.id} is common`);
  }
  // Four tables by challenge, each line finding something to drop.
  const items = [
    ...magic.values(),
    ...JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries.map((e) => e.item),
  ];
  const matches = (filter) =>
    items.filter(
      (item) =>
        (filter.rarity === undefined || item.rarity === filter.rarity) &&
        (filter.category === undefined || item.category === filter.category) &&
        (filter.tag === undefined || item.tags?.includes(filter.tag)),
    ).length;
  const tables = parsedAsset.items.lootTables;
  assert.deepEqual(
    tables.map((table) => table.id),
    [
      "treasure_low",
      "treasure_mid",
      "treasure_high",
      "treasure_epic",
      "smiths_odd_lot",
      "dealers_odd_lot",
      "fences_odd_lot",
    ],
  );
  // Every item a table names is one of the package's, and the fence's lot names only fakes.
  for (const table of tables) {
    for (const line of table.entries) {
      if (line.item) assert.ok(magic.has(line.item.replace(/^magic_items\//u, "")), `${table.id} names ${line.item}`);
    }
  }
  for (const line of tables.find((table) => table.id === "fences_odd_lot").entries) {
    if (line.item) assert.ok(magic.get(line.item.replace(/^magic_items\//u, "")).passesFor, `${line.item} is a fake`);
  }
  for (const table of tables) {
    for (const line of table.entries) {
      if (line.filter) assert.ok(matches(line.filter) > 0, `${table.id} ${JSON.stringify(line.filter)} finds nothing`);
    }
  }
  // Who carries what: a creature that can use money, by its challenge.
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const carries = (id) => creatures.find((entry) => entry.id === id).creature.loot;
  assert.deepEqual(
    [
      "goblin",
      "gladiator",
      "mage",
      "adult-red-dragon",
      "lich",
      "wolf",
      "zombie",
      "ogre",
      "gelatinous-cube",
      "djinni",
    ].map(carries),
    [
      "treasure_low",
      "treasure_mid",
      "treasure_mid",
      "treasure_epic",
      "treasure_epic",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ],
  );
}

// ── The 5e market (P1-5) ──
{
  const market = parsedAsset.items.market;
  assert.deepEqual(
    market.prices.map((level) => [level.id, level.times, level.default ?? false]),
    [
      ["cheap", 0.75, false],
      ["fair", 1, true],
      ["dear", 1.5, false],
    ],
  );
  assert.deepEqual(
    market.places.map((place) => [place.id, place.purse.amount, place.purse.unit]),
    [
      ["hamlet", 20, "gp"],
      ["village", 100, "gp"],
      ["town", 1000, "gp"],
      ["city", 10000, "gp"],
    ],
  );
  assert.equal(market.buyBack, 0.5);
  assert.deepEqual(
    market.sellers.map((seller) => [
      seller.id,
      seller.place ?? "hamlet",
      seller.stock?.table ?? null,
      seller.honest ?? true,
    ]),
    [
      ["general_store", "hamlet", null, true],
      ["smith", "village", "smiths_odd_lot", true],
      ["temple", "village", null, true],
      ["herbalist", "village", null, true],
      ["alchemist", "town", null, true],
      ["scribe", "town", null, true],
      ["magic_dealer", "city", "dealers_odd_lot", true],
      ["fence", "town", "fences_odd_lot", false],
      ["jeweler", "town", null, true],
    ],
  );
  // Common magic from a town, uncommon from a city a few a day; nothing rarer on any shelf.
  assert.deepEqual(market.sold, [
    { filter: { rarity: "common", tag: "magical" }, place: "town" },
    { filter: { rarity: "uncommon" }, place: "city", limited: "1d2" },
  ]);
  for (const seller of market.sellers) {
    for (const filter of seller.sells) {
      assert.ok(
        !["rare", "very_rare", "legendary", "artifact"].includes(filter.rarity),
        `${seller.id} sells ${filter.rarity}`,
      );
    }
  }
  // Every piece of equipment is mundane, so the smith and the store sell no magic.
  const equipment = JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries;
  for (const entry of equipment) assert.ok(entry.item.tags.includes("mundane"), `${entry.id} is mundane`);
  const magic = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  for (const entry of magic) assert.ok(!entry.item.tags?.includes("mundane"), `${entry.id} is not`);
  // Ordinary gear is common too, so a rule about common MAGIC says magical: no place rule holds back
  // a piece of equipment (it is sold anywhere), and the magic dealer sells none of it.
  const picks = (filter, item) =>
    (filter.rarity === undefined || item.rarity === filter.rarity) &&
    (filter.category === undefined || item.category === filter.category) &&
    (filter.tag === undefined || item.tags?.includes(filter.tag));
  const dealer = market.sellers.find((seller) => seller.id === "magic_dealer");
  for (const { id, item } of equipment) {
    assert.equal(item.rarity, "common", `${id} is common`);
    assert.ok(!market.sold.some((rule) => picks(rule.filter, item)), `${id} is sold anywhere`);
    assert.ok(!dealer.sells.some((filter) => picks(filter, item)), `${id} is not the magic dealer's`);
  }
  assert.ok(magic.some(({ item }) => item.rarity === "common" && picks(market.sold[0].filter, item)));
}
// And the ice devil's wall since 0.342.0 (1.728).
const RULESET_AREA_SHAPES_FOR_TEST = ["burst", "cone", "line", "wall"];
// And the package as committed is one of them.
assert.ok(parsedAsset.combat.distance, "the shipped block must declare what one cell is worth");
// And the shipped bestiary never writes one.
{
  const bestiary = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json"));
  assert.ok(
    bestiary.entries.every((entry) => entry.creature.actions.every((action) => !(action.sequence && action.area))),
    "no shipped multiattack carries a shape of its own",
  );
}
// Spiritual Weapon lasts ten rounds and spends the declared bonus action (1.122).
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  assert.deepEqual(spells.find((entry) => entry.id === "spiritual-weapon").mechanics.summons, {
    budget: "bonus",
    rounds: 10,
    move: 20,
    reach: 5,
  });
}

// Feather Fall answers a fall and lands the faller safely (0.53.0, 1.124).
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const featherFall = spells.find((entry) => entry.id === "feather-fall").mechanics;
  assert.deepEqual(featherFall.reaction, { on: "falls" });
  assert.equal(featherFall.targets, "ally");
  assert.deepEqual(featherFall.applies, [{ condition: "feather_fall", duration: { rounds: 10 } }]);
  assert.equal(parsedAsset.combat.conditions.find((entry) => entry.condition === "feather_fall").fallsSafely, true);
}

// Sneak Attack's adjacent-ally branch holds only without disadvantage (0.54.0, 1.126).
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const sneak = features.find((entry) => entry.id === "rogue-sneak-attack").mechanics.rider;
  assert.deepEqual(sneak.when, ["advantage", "ally-adjacent-no-disadvantage"]);
}

// Charm endings and damage saves (0.54.0, 1.125), with the old charm combat behavior preserved.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const spell = (id) => spells.find((entry) => entry.id === id).mechanics;
  const condition = (id) => parsedAsset.combat.conditions.find((entry) => entry.condition === id);
  const charmed = condition("charmed");
  for (const [id, extra] of [
    // Each counted as charmed (dominated since 0.312.0, the rest since 0.430.0).
    ["charmed_by_person", { endsWhen: ["harmed-by-source-side"], countsAs: ["charmed"] }],
    ["dominated", { saveWhenDamaged: true, controls: true, countsAs: ["charmed"] }],
    ["hypnotized", { endsWhen: ["damaged"], shakeOff: { budget: "action", reach: 5 }, countsAs: ["charmed"] }],
    ["charmed_by_creature", { endsWhen: ["harmed-by-source-side"], countsAs: ["charmed"] }],
  ]) {
    assert.deepEqual(condition(id), { ...charmed, condition: id, ...extra }, id);
    assert.ok(
      parsedAsset.sheet.live.conditions.some((entry) => entry.id === id && entry.label),
      id,
    );
  }
  assert.ok(parsedAsset.combat.economy.budgets.some((entry) => entry.id === condition("hypnotized").shakeOff.budget));
  assert.deepEqual(spell("charm-person").applies, [{ condition: "charmed_by_person", duration: { rounds: 600 } }]);
  for (const id of ["dominate-person", "dominate-beast", "dominate-monster"]) {
    // With advantage when fought since 0.309.0.
    assert.deepEqual(spell(id).save, { save: "wis_save", onSuccess: "negates", advantageIfFought: true }, id);
    assert.deepEqual(
      spell(id).applies,
      [
        {
          condition: "dominated",
          duration: { rounds: id === "dominate-monster" ? 600 : 10 },
          saveEnds: { save: "wis_save", at: "damaged" },
        },
      ],
      id,
    );
  }
  assert.deepEqual(spell("hypnotic-pattern").applies, [
    { condition: "hypnotized", duration: { rounds: 10 } },
    { condition: "incapacitated", duration: { rounds: 10 }, endsWith: "hypnotized" },
  ]);
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  assert.deepEqual(
    creatures.flatMap((entry) =>
      entry.creature.actions
        .filter((action) => action.applies?.some((one) => one.condition === "charmed_by_creature"))
        .map((action) => [entry.id, action.id]),
    ),
    [
      ["dryad", "fey_charm"],
      ["vampire", "charm"],
      ["vampire-bat-form", "charm"],
    ],
  );
  // The aboleth enslaves (enslaved) and the succubus's Charm is a domination of humanoids.
  for (const [id, action, condition] of [
    ["aboleth", "enslave", "enslaved"],
    ["succubusincubus", "charm", "dominated"],
  ]) {
    assert.equal(
      creatures.find((entry) => entry.id === id).creature.actions.find((entry) => entry.id === action).applies[0]
        .condition,
      condition,
      id,
    );
  }

  // The harpy's song lures: charmed and drawn in, as harpy_lured.
  assert.equal(
    creatures.find((entry) => entry.id === "harpy").creature.actions.find((entry) => entry.id === "luring_song")
      .applies[0].condition,
    "harpy_lured",
  );
}

// Hearing eligibility (1.127), on shipped entries and on both inline and asset catalogs.
{
  assert.deepEqual(parsedAsset.combat.conditions.find((entry) => entry.condition === "deafened").lacks, ["hearing"]);
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  assert.deepEqual(
    spells.filter((entry) => entry.mechanics?.needs).map((entry) => [entry.id, entry.mechanics?.needs]),
    // Hypnotic Pattern is seen.
    [
      "compulsion",
      "divine-word",
      "enthrall",
      "hypnotic-pattern",
      "mass-suggestion",
      "suggestion",
      "vicious-mockery",
    ].map((id) => [id, id === "hypnotic-pattern" ? ["sight"] : ["hearing"]]),
  );
  for (const id of ["command-approach", "power-word-kill", "power-word-stun", "shatter", "message", "tongues"]) {
    assert.equal(spells.find((entry) => entry.id === id).mechanics.needs, undefined, id);
  }
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  assert.deepEqual(
    creatures.flatMap((entry) =>
      entry.creature.actions.filter((action) => action.needs).map((action) => [entry.id, action.id, action.needs]),
    ),
    [
      // The androsphinx's three roars, each heard.
      ["androsphinx", "roar_1", ["hearing"]],
      ["androsphinx", "roar_2", ["hearing"]],
      ["androsphinx", "roar_3", ["hearing"]],
      ["chain-devil", "unnerving_mask", ["sight"]],
      ["cloaker", "moan", ["hearing"]],
      // The gazes and charms that need the target's sight.
      ["dryad", "fey_charm", ["sight"]],
      // The bursts: "each creature within 60 feet of the ghost that can see it".
      ["ghost", "horrifying_visage", ["sight"]],
      ["harpy", "luring_song", ["hearing"]],
      ["mummy", "dreadful_glare", ["sight"]],
      ["mummy-lord", "dreadful_glare", ["sight"]],
      ["mummy-lord", "attack_dreadful_glare", ["sight"]],
      ["mummy-lord", "blasphemous_word", ["hearing"]],
      ["nalfeshnee", "horror_nimbus", ["sight"]],
      // The sea hag's Death Glare: "If the target can see the hag".
      ["sea-hag", "death_glare", ["sight"]],
      ["solar", "blinding_gaze", ["sight"]],
      ["vampire", "charm", ["sight"]],
      ["vampire-bat-form", "charm", ["sight"]],
      ["vrock", "stunning_screech", ["hearing"]],
    ],
  );
}
// The shipped casters: every one a sheet, and every spell row one of the package's own spells.
{
  const bestiary = JSON.parse(srdCatalogSources.get("catalogs/creatures.json"));
  const casters = bestiary.entries.filter((entry) => entry.creature.sheet?.lists?.spells);
  assert.equal(casters.length, 12, "the twelve slot casters of the SRD are sheets");
  // SRD 5.1 prints the Priest's Religion as +4 where the fixture says +5: Intelligence 13 and a 5th
  // level proficiency of 3 make exactly 4, so the corrected sheet carries no bonus there.
  const priest = casters.find((entry) => entry.id === "priest").creature.sheet;
  assert.equal(priest.skills.religion, "proficient");
  assert.equal(priest.bonuses.religion, undefined, "the Priest's Religion is the printed +4");
  for (const entry of casters) {
    assert.ok(entry.creature.sheet.lists.spells.length > 0, `${entry.id} prepares spells`);
    assert.ok(
      entry.creature.sheet.lists.spells.every((row) => row._catalog?.startsWith("spells/")),
      `${entry.id}'s spells are the package's own`,
    );
  }
}

// Creature spell menus use catalog ids, printed daily counts and explicit casting levels (1.123).
{
  const bestiary = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json"));
  const casting = (id) => bestiary.entries.find((entry) => entry.id === id).creature.spellcasting;
  const spell = (id, name) => casting(id).spells.find((entry) => entry.entry === `spells/${name}`);
  // And the oni in its humanoid form.
  assert.equal(bestiary.entries.filter((entry) => entry.creature.spellcasting).length, 27);
  // A slot caster casts its slots from its sheet; its menu holds only what it casts at will outside them.
  assert.equal(casting("lich"), undefined, "the lich casts from its sheet");
  assert.deepEqual(spell("green-hag", "vicious-mockery"), { entry: "spells/vicious-mockery" });
  // The coven's spells spend its shared slots, at the coven's DC 13.
  assert.deepEqual(spell("green-hag", "hold-person"), {
    entry: "spells/hold-person",
    level: 2,
    coven: true,
    saveDifficulty: 13,
  });
  assert.deepEqual(spell("green-hag", "scrying"), {
    entry: "spells/scrying",
    level: 5,
    coven: true,
    saveDifficulty: 13,
  });
  for (const id of ["green-hag", "night-hag", "sea-hag"]) {
    assert.deepEqual(casting(id).coven, { id: "hag_coven", size: 3, within: 30 });
    assert.equal(casting(id).spells.filter((entry) => entry.coven).length, 11);
    assert.ok(spell(id, "eyebite")?.coven, 'the source\'s "eye bite" is Eyebite');
    // The existing eight-trait cap already leaves the night hag's coven prose out.
    if (id !== "night-hag") {
      assert.ok(
        bestiary.entries
          .find((entry) => entry.id === id)
          .creature.traits.some((trait) => trait.name === "Shared Spellcasting (Coven Only)"),
      );
    }
  }
  assert.equal(casting("green-hag").saveDifficulty, 12, "the printed innate DC takes precedence");
  assert.equal(casting("green-hag").toHit, 5, "the coven supplies the missing spell attack bonus");
  assert.equal(casting("sea-hag").saveDifficulty, 13, "a coven-only hag uses its Intelligence formula");
  // A spell carries the components its trait needs where they differ (1.181), read apart here.
  const bare = (entry) => entry && Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "components"));
  for (const [id, name] of [
    ["dust-mephit", "sleep"],
    ["ice-mephit", "fog-cloud"],
    ["magma-mephit", "heat-metal"],
    ["steam-mephit", "blur"],
  ]) {
    assert.deepEqual(bare(spell(id, name)), { entry: `spells/${name}`, uses: { per: "day", count: 1 } });
  }
  assert.deepEqual(bare(spell("lamia", "geas")), { entry: "spells/geas", uses: { per: "day", count: 1 } });
  assert.deepEqual(bare(spell("deep-gnome-svirfneblin", "nondetection")), { entry: "spells/nondetection" });
  assert.equal(spell("archmage", "mage-armor"), undefined, "the archmage's slots are its sheet's");
  assert.deepEqual(bare(spell("archmage", "disguise-self")), { entry: "spells/disguise-self" });
  // 0.84.0: Dispel Evil and Good rolls no attack, so the planetar's spells need no attack bonus at all.
  assert.equal(casting("planetar").toHit, undefined, "no spell of the planetar's rolls an attack");
}
// And the package as committed ships both on the same actions.
{
  const bestiary = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json"));
  const shaped = bestiary.entries.flatMap((entry) => entry.creature.actions.filter((action) => action.area));
  assert.ok(shaped.length > 50, "the shipped bestiary must carry the shapes the SRD prints");
  assert.ok(
    shaped.every((action) => RULESET_AREA_SHAPES_FOR_TEST.includes(action.area.shape)),
    "every shipped creature area is one of the shapes the Engine draws",
  );
  assert.ok(
    shaped.every((action) => action.targetCount !== undefined),
    "and keeps the count a fight with no board reads",
  );
}

// The published artifact must be reproducible: the same manifest and asset bytes
// have to produce the same zip, or every rebuild would churn the catalog's sha256
// and the Engine would see an "update" that changed nothing.
const assetBuffer = await readFile(join(packageRoot, RULESET_ASSET_PATH));
// Every declared asset rides the ruleset file in declaration order, catalogs included; never a zip.
// Translations ride it too, read as they are committed.
const fileEntries = await Promise.all(
  shippedManifest.contributions.assets.paths.map(async (path) => ({
    path,
    data:
      path === RULESET_ASSET_PATH
        ? assetBuffer
        : shippedCatalogSources.has(path)
          ? Buffer.from(shippedCatalogSources.get(path))
          : await readFile(join(packageRoot, path)),
  })),
);
const digest = (buffer) => createHash("sha256").update(buffer).digest("hex");
const first = packageFileBuffer(RULESET_FILE_FORMAT, shippedManifest, fileEntries);
const second = packageFileBuffer(RULESET_FILE_FORMAT, shippedManifest, fileEntries);
assert.equal(digest(first), digest(second), "a rebuilt ruleset artifact must be byte-identical");
assert.ok(first.subarray(0, 48).toString("utf8").startsWith('{"format":"marinara-ruleset","version":1,'));

// And it must be the artifact actually committed for this package.
const committedArtifact = await readFile(
  join(repoRoot, "artifacts", rulesetArtifactName(shippedManifest.id, shippedManifest.version)),
);
assert.equal(digest(first), digest(committedArtifact), "the committed artifact must match a fresh build");

// The declared hash and size must describe the committed asset bytes.
const declaredAsset = shippedManifest.files.find((file) => file.path === RULESET_ASSET_PATH);
assert.equal(declaredAsset.sha256, digest(assetBuffer));
assert.equal(declaredAsset.bytes, assetBuffer.byteLength);

console.log("ruleset package contract: OK");

// The SRD's multiclassing tables, read for the builder's second class (no sheet change yet).
{
  const { multiclassData } = await import("../ruleset-5e-builder-data.mjs");
  const classNames = [
    "Barbarian",
    "Bard",
    "Cleric",
    "Druid",
    "Fighter",
    "Monk",
    "Paladin",
    "Ranger",
    "Rogue",
    "Sorcerer",
    "Warlock",
    "Wizard",
  ];
  const table = (head, rows) =>
    `x\n\n| Class | ${head} |\n|---|---|\n${rows.map(([a, b]) => `| ${a} | ${b} |`).join("\n")}`;
  const prereq = classNames.map((name) => [
    name,
    name === "Fighter" ? "Strength 13 or Dexterity 13" : name === "Monk" ? "Dexterity 13 and Wisdom 13" : "Charisma 13",
  ]);
  const gains = classNames.map((name) => [
    name,
    name === "Rogue" ? "Light armor, one skill from the class's skill list, thieves' tools" : "-",
  ]);
  const rules = (gainRows = gains) => [
    { pk: "srd_multiclassing_prerequistes", fields: { desc: table("Ability Score Minimum", prereq) } },
    { pk: "srd_multiclassing_proficiencies", fields: { desc: table("Proficiencies Gained", gainRows) } },
  ];
  const classes = new Map(classNames.map((name) => [name, { armor: "Light armor", skills: { from: ["stealth"] } }]));
  const read = multiclassData(rules(), classes);
  assert.deepEqual(read.get("Fighter").prerequisites, { any: ["str", "dex"] });
  assert.deepEqual(read.get("Monk").prerequisites, { all: ["dex", "wis"] });
  assert.deepEqual(read.get("Rogue").gains, {
    armor: ["light"],
    weapons: [],
    tools: ["thieves-tools"],
    skills: ["class"],
  });
  assert.throws(
    () => multiclassData(rules(gains.map(([name]) => [name, name === "Bard" ? "Heavy armor" : "-"])), classes),
    /Bard gains "Heavy armor", not read/u,
  );
}

// Resolve limits only with the existing sheet/catalog vocabulary.
{
  const catalog = (name) => JSON.parse(shippedCatalogSources.get(`catalogs/${name}.json`)).entries;
  const races = new Map(catalog("races").map((entry) => [entry.id, entry]));
  const creatures = new Map(catalog("creatures").map((entry) => [entry.id, entry.creature]));
  const evaluated = (fields = {}, abilities = {}, lists = {}, bonuses = {}) =>
    evaluateSheet(parsedAsset, { fields, abilities, lists, bonuses, skills: {}, saves: {} });

  // 1. The armor speed requirement exempts the dwarf, including magic copies, and nothing else.
  const dwarfRows = races
    .get("dwarf")
    .rows.filter((row) => row.list === "features")
    .map((row) => row.values);
  const dwarf = evaluated({}, { str: 8 }, { features: dwarfRows });
  assert.equal(dwarf.derived("armor_speed_strength"), 15);
  assert.equal(dwarf.derived("speed_total"), 25);
  assert.equal(evaluated({}, { str: 8 }).derived("armor_speed_strength"), 8);
  assert.equal(evaluated({}, { str: 18 }, { features: dwarfRows }).derived("armor_speed_strength"), 18);
  // Training is its own requirement.
  const strength = (one) => one.value.derived === "armor_speed_strength";
  const armor = [...catalog("equipment"), ...catalog("magic_items")].filter((entry) =>
    entry.item.requires?.some(strength),
  );
  assert.ok(armor.length > 10, "mundane and magic heavy armor use the same root requirement");
  for (const entry of armor) {
    for (const requirement of entry.item.requires.filter(strength)) {
      assert.deepEqual(requirement.value, { derived: "armor_speed_strength" });
      assert.ok(dwarf.derived(requirement.value.derived) >= requirement.atLeast, entry.id);
      const ordinary = evaluated({}, { str: requirement.atLeast - 1 });
      assert.ok(ordinary.derived(requirement.value.derived) < requirement.atLeast);
      assert.deepEqual(requirement.otherwise, { modifiers: [{ to: "speed", flat: -10 }] });
    }
  }
  const plate = catalog("equipment").find((entry) => entry.id === "plate-armor").item;
  assert.deepEqual(plate.worn, { effects: ["own-checks-disadvantage"], skills: ["stealth"] });

  // 2. Each ancestry's action and counter share their catalog mark, so using the action spends
  // one list-row pool, the same path as class resources. No duplicate counter on the parent race.
  const ancestries = [
    ["black", "acid", "line", "dex_save"],
    ["blue", "lightning", "line", "dex_save"],
    ["brass", "fire", "line", "dex_save"],
    ["bronze", "lightning", "line", "dex_save"],
    ["copper", "acid", "line", "dex_save"],
    ["gold", "fire", "cone", "dex_save"],
    ["green", "poison", "cone", "con_save"],
    ["red", "fire", "cone", "dex_save"],
    ["silver", "cold", "cone", "con_save"],
    ["white", "cold", "cone", "con_save"],
  ];
  const featureSource = parsedAsset.combat.abilities.find((source) => source.list === "features");
  assert.deepEqual(featureSource.saveDifficulty, { derived: "breath_save_dc" });
  for (const [dragon, type, shape, save] of ancestries) {
    const entry = races.get(`draconic-${dragon}`);
    assert.equal(entry.rows.filter((row) => row.list === "features").length, 1);
    assert.deepEqual(entry.rows.find((row) => row.list === "counters").values, {
      name: "Breath Weapon",
      max: 1,
      recharge: "short",
    });
    const mechanics = entry.mechanics;
    assert.equal(mechanics.kind, "attack");
    assert.equal(mechanics.budget, "action");
    assert.deepEqual(mechanics.area, { shape, size: shape === "line" ? 30 : 15 });
    assert.equal(mechanics.damageType, type);
    assert.deepEqual(mechanics.save, { save, onSuccess: "half" });
    assert.deepEqual(mechanics.amount, { dice: "2d6" });
    assert.equal(mechanics.cost, undefined, "uses its same-entry counter, never a spell slot");
    assert.deepEqual(mechanics.scales.from, { derived: "level" });
    for (const [level, dice] of [
      [1, 2],
      [5, 2],
      [6, 3],
      [10, 3],
      [11, 4],
      [15, 4],
      [16, 5],
      [20, 5],
    ]) {
      const extra = mechanics.scales.table.filter(([at]) => at <= level).at(-1)[1];
      assert.equal(2 + extra, dice);
      assert.equal(
        evaluated({ level_fighter: level, spell_dc_extra: 5 }, { con: 16 }).derived("breath_save_dc"),
        8 + 3 + evaluated({ level_fighter: level }).derived("proficiency_bonus"),
      );
    }
  }
  for (const rest of ["short", "long"]) {
    assert.ok(
      parsedAsset.rests.find((entry) => entry.id === rest).restore.some((entry) => entry.listPools === "counters"),
    );
  }

  // 3. Damage and an instead-of-damage grab are exclusive actions with the same attack roll.
  for (const [id, strikeId, dc, dice] of [
    ["vampire", "unarmed_strike", 18, "1d8"],
    ["vampire-spawn", "claws", 13, "2d4"],
  ]) {
    const actions = creatures.get(id).actions;
    const strike = actions.find((action) => action.id === strikeId);
    const grab = actions.find((action) => action.id === `${strikeId}_grapple`);
    assert.equal(strike.damage.dice, dice);
    assert.equal(strike.applies, undefined);
    assert.equal(grab.damage, undefined);
    assert.equal(grab.save, undefined, "a hit applies the hold without a second save");
    assert.equal(grab.toHit, strike.toHit);
    assert.equal(grab.reach, strike.reach);
    assert.deepEqual(grab.applies, [{ condition: "grappled", duration: "instant", escapeDc: dc }]);
    assert.ok(actions.some((action) => action.sequence?.some((step) => step.action === grab.id)));
    // The vampire's two grapples are the alternative its full action list drops.
    if (id !== "vampire")
      assert.ok(actions.some((action) => action.sequence?.some((step) => step.action === grab.id && step.times === 2)));
    assert.ok(
      actions
        .filter((action) => action.sequence)
        .every(
          (action) =>
            action.sequence.reduce((sum, step) => sum + step.times, 0) === 2 &&
            action.sequence.filter((step) => step.action === "bite").reduce((sum, step) => sum + step.times, 0) <= 1,
        ),
    );
  }

  // 4. Four printed attacks split into choices; state-dependent alternatives stay prose.
  const actionsOf = (id) => new Map(creatures.get(id).actions.map((action) => [action.id, action]));
  const javelins = actionsOf("bugbear");
  assert.deepEqual(javelins.get("javelin").damage, { dice: "2d6", flat: 2, type: "piercing" });
  assert.equal(javelins.get("javelin").range, undefined);
  assert.equal(javelins.get("javelin").reach, 5);
  assert.deepEqual(javelins.get("javelin_ranged").damage, { dice: "1d6", flat: 2, type: "piercing" });
  assert.deepEqual(javelins.get("javelin_ranged").range, { normal: 30, long: 120 });
  assert.equal(javelins.get("javelin_ranged").reach, undefined);
  for (const [id, strikeId, toHit, baseDice, flat] of [
    ["dryad", "club", 6, "1d4", 4],
    ["druid", "quarterstaff", 4, "1d6", 2],
  ]) {
    const actions = actionsOf(id);
    assert.equal(actions.get(strikeId).toHit, 2);
    assert.equal(actions.get(strikeId).damage.dice, baseDice);
    assert.equal(actions.get(`${strikeId}_shillelagh`).toHit, toHit);
    assert.deepEqual(actions.get(`${strikeId}_shillelagh`).damage, {
      dice: "1d8",
      flat,
      type: "bludgeoning",
      qualities: ["magical", "magic_weapon"],
    });
  }
  const twoHands = actionsOf("druid").get("quarterstaff_two_hands");
  assert.equal(twoHands.toHit, 2);
  assert.deepEqual(twoHands.damage, { dice: "1d8", flat: 2, type: "bludgeoning" });
  const djinni = actionsOf("djinni");
  for (const [id, type] of [
    ["scimitar", "lightning"],
    ["scimitar_thunder", "thunder"],
  ]) {
    assert.deepEqual(djinni.get(id).damage.plus, [{ dice: "1d6", type }]);
    assert.equal(djinni.get(id).damage.dice, "2d6");
    assert.equal(djinni.get(id).damage.flat, 5);
  }
  // The duergar's "while enlarged" is its Enlarge's doubled dice.
  // The oni's Glaive "in Small or Medium form" is its own action in its humanoid form.
  assert.ok(
    creatures.get("oni").actions.some((action) => action.id === "glaive_small" && /humanoid form/u.test(action.name)),
  );
  assert.ok(!creatures.get("oni").actions.some((action) => /enlarged|small|medium/iu.test(action.name)));

  // 5. Empty actions are legal on sheets. Preserve each supplied stat block and the Shriek text.
  // And the enchanted object Antipathy/Sympathy is cast on, no SRD stat block of its own.
  // And Mislead's illusory double and Arcane Hand's hand.
  // And the animated tree a treant wakes, and Animate Objects' five objects.
  // And Carpet of Flying's four carpets, and the object True Polymorph makes.
  // And the five lycanthropes' two forms each, and the Broom of Flying.
  // And Phantom Steed's horse, the Feather Token's whip and the goat of terror.
  // And the chain devil's animated chain and the four Dancing Swords in the air.
  // And the Feather Token's bird, and the ebony fly's giant fly and the onyx dog's mastiff.
  // And the imp's, quasit's and oni's seven forms.
  // And the 35 caster archetypes, seven kinds at five ranks.
  assert.equal(creatures.size, 404);
  for (const [id, hp, ac, speed, initiative] of [
    ["donkey", 11, 10, 0, 0],
    ["frog", 1, 11, 20, 1],
    ["sea-horse", 1, 11, 0, 1],
    ["shrieker", 13, 5, 0, -5],
  ]) {
    const creature = creatures.get(id);
    assert.deepEqual(creature.actions, []);
    const build = creature.sheet;
    assert.equal(build.fields.size, id === "frog" || id === "sea-horse" ? 1 : 3);
    const numbers = evaluateSheet(parsedAsset, { fields: {}, skills: {}, saves: {}, bonuses: {}, lists: {}, ...build });
    assert.equal(numbers.derived("hp_max_total"), hp);
    assert.equal(numbers.derived(parsedAsset.combat.defense.derived), ac);
    assert.equal(numbers.derived("speed_total"), speed);
    assert.equal(numbers.derived("initiative"), initiative);
    for (const key of ["health", "defense", "speed", "abilities", "saves", "checks", "initiativeModifier"])
      assert.equal(creature[key], undefined, `${id} takes ${key} only from its sheet`);
  }
  assert.equal(
    evaluateSheet(parsedAsset, { skills: {}, saves: {}, fields: {}, lists: {}, ...creatures.get("frog").sheet }).skill(
      "perception",
    ),
    1,
  );
  assert.deepEqual(creatures.get("sea-horse").speeds, { swim: 20 });
  assert.match(
    creatures.get("shrieker").traits.find((trait) => trait.name === "Shriek").text,
    /shriek audible within 300 feet/u,
  );

  // 6. Counts use the original radius/side/length, before a cube is represented as a board burst.
  const spells = new Map(catalog("spells").map((entry) => [entry.id, entry.mechanics]));
  for (const [id, count] of [
    ["burning-hands", 1],
    ["fireball", 4],
    ["thunderwave", 3],
    ["flame-strike", 2],
    ["lightning-bolt", 3],
  ])
    assert.equal(spells.get(id).targetCount, count, id);
  assert.equal(
    creatures.get("ancient-red-dragon").actions.find((action) => action.id === "fire_breath").targetCount,
    9,
  );
  assert.equal(creatures.get("djinni").actions.find((action) => action.id === "create_whirlwind").targetCount, 1);
  assert.ok(
    catalog("spells")
      .filter((entry) => entry.mechanics?.area && entry.mechanics?.kind !== "utility")
      .every((entry) => entry.mechanics?.targetCount >= 1),
  );
  for (const entry of catalog("magic_items").filter((entry) => entry.id.startsWith("spell-scroll-"))) {
    if (entry.item.use?.area)
      assert.equal(entry.item.use.targetCount, spells.get(entry.id.slice("spell-scroll-".length))?.targetCount);
  }

  // The Engine's count ceiling is 20. Non-resolving utility areas must not acquire invalid
  // counts (Hallucinatory Terrain would otherwise get 30, Antipathy/Sympathy 40).
  for (const entry of catalog("spells")) {
    const count = entry.mechanics?.targetCount;
    assert.ok(count === undefined || (count >= 1 && count <= 20), entry.id);
  }
  assert.equal(spells.get("hallucinatory-terrain").kind, "utility");
  assert.equal(spells.get("hallucinatory-terrain").targetCount, undefined);
  // Antipathy/Sympathy is a target's aura, never an area's count.
  assert.equal(spells.get("antipathysympathy-antipathy").targetCount, undefined);

  // 7. Existing builder total.max handles 20 and refuses 21; free-edit maxima remain per field.
  const levels = parsedAsset.sheet.builder.steps.find((step) => step.id === "levels");
  const accepts = (fields) => levels.total.fields.reduce((sum, id) => sum + (fields[id] ?? 0), 0) <= levels.total.max;
  assert.equal(accepts({ level_fighter: 10, level_wizard: 10 }), true);
  assert.equal(accepts({ level_fighter: 10, level_wizard: 11 }), false);
  assert.equal(accepts({ level_other: 20, level_rogue: 1 }), false);
  for (const id of levels.total.fields) assert.equal(parsedAsset.sheet.fields.find((field) => field.id === id).max, 20);

  // 8. README limits agree with what the race picks and derived speed already do.
  const readme = await readFile(join(packageRoot, "README.md"), "utf8");
  assert.deepEqual(races.get("elf").grants.trained.skills, ["perception"]);
  assert.ok(!/mark Perception proficient yourself|cannot read a race's speed|Nothing stops class levels/u.test(readme));
  assert.match(readme, /Speed follows the picked race/u);
  assert.match(readme, /and since 0\.302\.0 their combined total too/u);
  assert.match(
    readme,
    /The oni's Glaive "in Small or Medium form" is its own action in its humanoid form since 0\.400\.0/u,
  );
}
console.log("ruleset 0.58.0 supported-limit regression checks passed");

console.log("ruleset 0.59.0 supported-item regression checks passed");

// Condition spell choices, priced standard actions and passive class effects.
{
  const entries = (asset) => JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries;
  const spells = new Map(entries("spells").map((entry) => [entry.id, entry]));
  const features = new Map(entries("features").map((entry) => [entry.id, entry]));
  const sheet = (fields = {}, abilities = {}, lists = {}, saves = {}, definition = parsedAsset) =>
    evaluateSheet(definition, { fields, abilities, lists, saves, skills: {}, bonuses: {} });

  // One choice, one condition: no unconditional blindness, no permanent until-save effect,
  // no concentration on Blindness/Deafness and no spell slot cost doubled by the alternative.
  // SRD: Constitution save, blinded or deafened (choice), one minute, re-save at each turn end.
  for (const [id, condition] of [
    ["blindnessdeafness", "blinded"],
    ["blindnessdeafness-deafened", "deafened"],
  ]) {
    const entry = spells.get(id);
    assert.deepEqual(entry.mechanics, {
      components: ["verbal"],
      seen: true,
      kind: "debuff",
      range: 30,
      qualities: ["magical"],
      save: { save: "con_save", onSuccess: "negates" },
      applies: [{ condition, duration: { rounds: 10 }, saveEnds: { save: "con_save", at: "turn-end" } }],
      cost: [{ pool: "slots_2", amount: 1 }],
      // One more target for each slot level above 2nd.
      targetCount: 1,
      targetsPerCostStep: 1,
    });
    assert.deepEqual(entry.filters, spells.get("blindnessdeafness").filters);
    assert.equal(entry.rows[0].values.level, 2);
    assert.equal(entry.rows[0].values.concentration, false);
  }
  assert.equal(
    spells.get("blindnessdeafness-deafened").rows[0].values.name,
    spells.get("blindnessdeafness-deafened").label,
  );
  assert.match(spells.get("blindnessdeafness").summary, /^Blinded choice\./u);
  assert.deepEqual(spells.get("greater-invisibility").mechanics, {
    components: ["verbal", "somatic"],
    kind: "buff",
    range: 0,
    targets: "any",
    applies: [{ condition: "invisible", duration: { rounds: 10 } }],
    cost: [{ pool: "slots_4", amount: 1 }],
    concentration: true,
  });
  // SRD: invisible until the spell ends; concentration, up to one minute.
  // Its advantage and the disadvantage against it are combat.sight's unseen attacks.
  assert.deepEqual(parsedAsset.combat.conditions.find((entry) => entry.condition === "invisible").unseen, {
    pierced: ["blindsight", "tremorsense", "truesight", "see_invisibility"],
  });

  assert.equal(parsedAsset.combat.abilities.find((entry) => entry.list === "spells").budget, "action");
  const scrolls = new Map(entries("magic_items").map((entry) => [entry.id, entry.item]));
  // An item's use holds concentration (Capability API 1.174).
  assert.equal(scrolls.get("spell-scroll-greater-invisibility").use.concentration, true);
  for (const [id, condition] of [
    ["blindnessdeafness", "blinded"],
    ["blindnessdeafness-deafened", "deafened"],
  ]) {
    assert.deepEqual(scrolls.get(`spell-scroll-${id}`).use.applies, spells.get(id).mechanics.applies);
    assert.equal(scrolls.get(`spell-scroll-${id}`).use.saveDifficulty, 13);
    assert.equal(scrolls.get(`spell-scroll-${id}`).use.applies[0].condition, condition);
  }

  // Ki's own marked companion pool pays one use of Patient Defense. The standard action keeps
  // the Engine's actual Dodge behavior, including its Dexterity saves and loss of Dodge.
  assert.deepEqual(features.get("monk-ki").mechanics, {
    kind: "utility",
    targets: "self",
    standard: { actions: ["dodge"], budget: "bonus" },
  });
  assert.deepEqual(features.get("monk-ki").rows.find((row) => row.list === "counters").values, {
    name: "Ki",
    max: 2,
    recharge: "short",
  });
  // SRD Patient Defense: spend one Ki point for Dodge as a bonus action.
  assert.deepEqual(features.get("ranger-vanish").mechanics, {
    kind: "utility",
    targets: "self",
    standard: { actions: ["hide"], budget: "bonus" },
  });
  assert.ok(!features.get("ranger-vanish").rows.some((row) => row.list === "counters"));

  const whole = features.get("way-of-the-open-hand-wholeness-of-body");
  assert.deepEqual(whole.mechanics, {
    kind: "heal",
    targets: "self",
    budget: "action",
    amount: { flat: 0 },
    amountAdd: { derived: "wholeness_healing" },
    outsideFight: true,
  });
  assert.deepEqual(whole.rows.find((row) => row.list === "counters").values, {
    name: "Wholeness of Body",
    max: 1,
    recharge: "long",
  });
  for (const level of [6, 11, 20]) assert.equal(sheet({ level_monk: level }).derived("wholeness_healing"), 3 * level);
  assert.equal(sheet({ level_monk: 6, level_fighter: 14 }).derived("wholeness_healing"), 18);
  assert.deepEqual(features.get("rogue-slippery-mind").grants, { trained: { saves: ["wis_save"] } });
  assert.deepEqual(
    new Set(features.get("monk-diamond-soul").grants.trained.saves),
    new Set(parsedAsset.sheet.saves.map((save) => save.id)),
  );
  assert.equal(sheet({ level_monk: 14 }, { wis: 16 }, {}, { wis_save: "proficient" }).save("wis_save"), 8);

  const source = parsedAsset.combat.abilities.find((entry) => entry.list === "features");
  assert.deepEqual(source.byColumn, {
    column: "class",
    values: {
      // Intimidating Presence: 8 + proficiency + Charisma.
      Barbarian: { saveDifficulty: { derived: "spell_save_dc_cha" } },
      // The Deflect Missiles throw back with proficiency and the better of Strength or Dexterity.
      Monk: { toHit: { derived: "deflect_missiles_attack" }, saveDifficulty: { derived: "ki_save_dc" } },
      Cleric: { saveDifficulty: { derived: "spell_save_dc_wis" } },
      Paladin: { saveDifficulty: { derived: "spell_save_dc_cha" } },
      // Draconic Presence against the sorcerer's spell save DC.
      Sorcerer: { saveDifficulty: { derived: "spell_save_dc_cha" } },
      // Spell Mastery and Signature Spells cast with the wizard's Intelligence.
      Wizard: { toHit: { derived: "spell_attack_int" }, saveDifficulty: { derived: "spell_save_dc_int" } },
      // The tiefling's Infernal Legacy at the racial spell attack and DC.
      Tiefling: { toHit: { derived: "racial_spell_attack" }, saveDifficulty: { derived: "racial_spell_save_dc" } },
    },
  });
  assert.deepEqual(source.saveDifficulty, { derived: "breath_save_dc" });
  for (const id of [
    "monk-ki",
    "monk-stunning-strike",
    "way-of-the-open-hand-open-hand-technique",
    "monk-diamond-soul",
  ]) {
    assert.equal(features.get(id).rows[0].values.class, "Monk", id);
  }
  assert.equal(
    sheet(
      { level_monk: 5, level_wizard: 3, spellcasting_ability: "int", spell_dc_extra: 5 },
      { wis: 16, int: 20 },
    ).derived("ki_save_dc"),
    14,
    "Ki uses Wisdom and proficiency, never a spellcasting bonus",
  );

  // The Hunter option reuses the complete reaction while the other choices keep their text.
  const hunter = features.get("hunter-superior-hunters-defense-uncanny-dodge");
  assert.deepEqual(hunter.mechanics, features.get("rogue-uncanny-dodge").mechanics);
  assert.deepEqual(
    [hunter.exclusive, features.get("hunter-superior-hunters-defense").exclusive],
    ["hunter_superior_hunters_defense", undefined],
  );
  assert.equal(features.get("hunter-superior-hunters-defense").mechanics, undefined);
  assert.equal(hunter.rows[0].values.name, hunter.label);

  const fast = features.get("barbarian-fast-movement").rows[0].values;
  const movement = features.get("monk-unarmored-movement").rows[0];
  assert.deepEqual(movement.scaled.unarmored_movement.from, { field: "level_monk" });
  assert.deepEqual(
    movement.scaled.unarmored_movement.table,
    // SRD Monk table, Unarmored Movement column; fixtures are not a shipped dependency.
    [
      [2, 10],
      [3, 10],
      [4, 10],
      [5, 10],
      [6, 15],
      [7, 15],
      [8, 15],
      [9, 15],
      [10, 20],
      [11, 20],
      [12, 20],
      [13, 20],
      [14, 25],
      [15, 25],
      [16, 25],
      [17, 25],
      [18, 30],
      [19, 30],
      [20, 30],
    ],
  );
  assert.deepEqual(parsedAsset.sheet.derived.find((entry) => entry.id === "fast_movement_allowed").from, {
    itemStat: { from: "worn", pick: "count", tag: "heavy_armor" },
  });
  assert.deepEqual(parsedAsset.sheet.derived.find((entry) => entry.id === "movement_armor_count").of, [
    { itemStat: { from: "worn", pick: "count", category: "armor" } },
    { itemStat: { from: "worn", pick: "count", category: "shield" } },
  ]);
  // The package evaluator deliberately has no inventory resolver. Feed the declared item counts
  // into those two references, then exercise the real sheet formulas against armor/shield cases.
  const wearing = (heavy, armor, shield, rows) => {
    const definition = structuredClone(parsedAsset);
    definition.sheet.derived.find((entry) => entry.id === "fast_movement_allowed").from = { const: heavy };
    definition.sheet.derived.find((entry) => entry.id === "movement_armor_count").of = [
      { const: armor },
      { const: shield },
    ];
    return sheet({}, {}, { features: rows }, {}, definition).derived("speed_total");
  };
  assert.equal(wearing(0, 0, 0, []), 30);
  assert.equal(wearing(0, 0, 0, [fast]), 40);
  assert.equal(wearing(0, 1, 0, [fast]), 40, "light/medium armor permits Fast Movement");
  assert.equal(wearing(1, 1, 0, [fast]), 30, "heavy armor forbids Fast Movement");
  assert.equal(wearing(0, 0, 1, [fast]), 40, "a shield does not forbid Fast Movement");
  for (const [level, bonus] of [
    [2, 10],
    [6, 15],
    [10, 20],
    [14, 25],
    [18, 30],
    [20, 30],
  ]) {
    const actual = movement.scaled.unarmored_movement.table.filter(([at]) => at <= level).at(-1)[1];
    assert.equal(actual, bonus);
    const row = { ...movement.values, unarmored_movement: actual };
    assert.equal(wearing(0, 0, 0, [row]), 30 + bonus);
    assert.equal(wearing(0, 1, 0, [row]), 30, "any armor forbids monk movement");
    assert.equal(wearing(0, 0, 1, [row]), 30, "a shield forbids monk movement");
    assert.equal(wearing(0, 0, 0, [fast, row]), 40 + bonus, "multiclass movement bonuses stack");
  }

  const draconic = features.get("draconic-bloodline-draconic-resilience");
  assert.deepEqual(draconic.grants, { sets: { unarmored_defense: "mage_armor" } });
  const rows = { features: [draconic.rows[0].values] };
  for (const sorcerer of [1, 6, 14]) {
    const fields = { level_sorcerer: sorcerer, level_fighter: 20 - sorcerer, ...draconic.grants.sets };
    const base = sheet(fields, { dex: 16 });
    const picked = sheet(fields, { dex: 16 }, rows);
    assert.equal(picked.derived("hp_draconic_resilience"), sorcerer);
    assert.equal(picked.derived("hp_fixed"), base.derived("hp_fixed") + sorcerer);
    assert.equal(picked.derived("hp_rolled"), base.derived("hp_rolled") + sorcerer);
    assert.equal(picked.derived("ac_unarmored"), 16);
  }
  const armored = structuredClone(parsedAsset);
  armored.sheet.derived.find((entry) => entry.id === "ac_armor_worn").of = { const: 1 };
  assert.ok(
    sheet(draconic.grants.sets, { dex: 16 }, rows, {}, armored).derived("ac_unarmored") < 0,
    "Draconic Resilience cannot supply an AC formula while armor is worn",
  );
  assert.equal(sheet({ hp_method: "by_hand", hp_max: 75 }, {}, rows).derived("hp_max_total"), 75);
}
console.log("ruleset 0.60.0 spell and feature regression checks passed");

// SRD reaction facts are inline; only shipped data is read.
{
  const entries = (asset) => JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries;
  const beasts = new Map(entries("creatures").map((entry) => [entry.id, entry.creature]));
  const action = (id, name) => beasts.get(id).actions.find((entry) => entry.name === name);
  const guardian = action("shield-guardian", "Shield");
  // Only for whoever wears its amulet, aimed at that friend.
  assert.deepEqual(guardian.reaction, {
    on: "hit",
    for: "ally",
    within: 5,
    at: "target",
    forHolds: ["shield_guardian_amulet"],
  });
  assert.equal(guardian.targets, "ally");
  assert.deepEqual(guardian.applies, [{ condition: "parrying_2", duration: "this-action" }]);
  assert.equal(guardian.self, undefined, "the bonus lands on the ally, not the guardian");
  assert.deepEqual(parsedAsset.combat.conditions.find((entry) => entry.condition === "parrying_2").modifiers, [
    { to: "defense", flat: 2 },
  ]);
  const mask = action("chain-devil", "Unnerving Mask");
  assert.deepEqual(mask.reaction, { on: "turn-start", seesSource: true });
  assert.equal(mask.range, 30);
  assert.deepEqual(mask.needs, ["sight"]);
  assert.deepEqual(parsedAsset.combat.conditions.find((entry) => entry.condition === "blinded").lacks, ["sight"]);
  assert.deepEqual(mask.save, { save: "wis_save", difficulty: 14, onSuccess: "negates" });
  assert.deepEqual(mask.applies, [{ condition: "frightened", duration: { rounds: 1 } }]);
  assert.equal(mask.self, undefined, "the frightened creature is the turn starter");
  const catching = entries("creatures").flatMap((entry) =>
    entry.creature.actions.filter((one) => one.name === "Rock Catching").map((one) => [entry.id, one]),
  );
  assert.deepEqual(
    catching.map(([id]) => id),
    ["stone-giant"],
    "every SRD Rock Catching stat block",
  );
  assert.deepEqual(catching[0][1].reaction, {
    on: "aimed",
    // Any thrown rock.
    against: { qualities: ["thrown_object"] },
    cancels: true,
    cancelSave: { save: "dex_save", dc: 10 },
  });
  assert.equal(catching[0][1].save, undefined, "the holder rolls cancelSave, not the attacker");
  assert.equal(catching[0][1].self, true);
  for (const [id, name] of [
    ["shield-guardian", "Shield"],
    ["chain-devil", "Unnerving Mask"],
    ["stone-giant", "Rock Catching"],
  ]) {
    assert.equal(action(id, name).budget, "reaction");
    assert.ok(!beasts.get(id).traits?.some((one) => one.name === name), `${id} has no stand-in reaction trait`);
  }
  const feather = entries("spells").find((entry) => entry.id === "feather-fall").mechanics;
  assert.equal(feather.targetCount, 5);
  assert.equal(feather.range, 60);
  for (const id of ["black-pudding", "ochre-jelly"]) {
    assert.equal(action(id, "Split"), undefined);
    assert.ok(beasts.get(id).traits.some((one) => one.name === "Split"));
  }
  // Protection waits for its shield gate (1.166), checked with 0.63.0 below.
  const readme = await readFile(join(packageRoot, "README.md"), "utf8");
  assert.match(readme, /\*\*Protection\*\* is a reaction/u);
  assert.ok(!/Feather Fall catches one faller|which fights do not have/u.test(readme));
}
console.log("ruleset 0.61.0 reaction regression checks passed");

// Every audited unsupported item remains non-resolving; documentation cannot silently promise
// that a timed condition reproduces a missing trigger, target gate, paid rider or state machine.
{
  const readme = await readFile(join(packageRoot, "README.md"), "utf8");
  for (const [kind, asset, next] of [
    ["spells", "spells", "features"],
    ["features", "features", "END"],
  ]) {
    const start = readme.indexOf(`<!-- NEEDS ENGINE ${kind} -->`);
    const end = readme.indexOf(next === "END" ? "<!-- END NEEDS ENGINE -->" : `<!-- NEEDS ENGINE ${next} -->`, start);
    assert.ok(start >= 0 && end > start);
    const entries = new Map(
      JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]),
    );
    let checked = 0;
    for (const line of readme
      .slice(start, end)
      .split("\n")
      .filter((line) => line.startsWith("| ") && line.includes("(`"))) {
      const [names, missing] = line.slice(2).split(" | ");
      assert.ok(missing.length > 20, `${names} must identify its missing key/capability`);
      for (const [, id] of names.matchAll(/\(`([a-z0-9_-]+)`\)/gu)) {
        const entry = entries.get(id);
        assert.ok(entry, `${kind}/${id} is a real source entry`);
        // Glyph of Warding and Symbol are out of the audit, working whole, and Hallow too.
        // Branding Smite and Magic Weapon work at their lowest slot, their higher ones named.
        // Geas, Telekinesis and Enthrall work in a fight, their other parts named; Sequester too.
        if (kind === "spells")
          assert.equal(
            entry.mechanics?.kind,
            ["glyph-of-warding", "symbol"].includes(id)
              ? "attack"
              : ["branding-smite", "magic-weapon", "sequester"].includes(id)
                ? "buff"
                : ["geas", "telekinesis", "enthrall"].includes(id)
                  ? "debuff"
                  : "utility",
            id,
          );
        // Ki, Empty Body and Second-Story Work work in part, their missing piece named (0.211.0); Fast Hands'
        // Use an Object since 0.296.0.
        else if (!["monk-ki", "monk-empty-body", "thief-second-story-work", "thief-fast-hands"].includes(id))
          assert.equal(entry.mechanics, undefined, id);
        checked++;
      }
    }
    // Web left the spell audit in 0.74.0, Silence and Stinking Cloud in 0.78.0, Invisibility in 0.79.0, and
    // Animal Friendship, Dispel Evil and Good, Foresight and Protection from Evil and Good in 0.84.0, and
    // Power Word Stun, Color Spray and Sleep in 0.94.0, and Banishment in 0.103.0, and Guidance and
    // Resistance in 0.116.0. Cutting Words and the rogue's and monk's Evasion left the feature audit in 0.117.0,
    // and Lay on Hands in 0.118.0, Font of Magic in 0.119.0 and Metamagic in 0.120.0. Contagion and Divine
    // Health left them in 0.125.0, and the paladin's auras, Holy Nimbus, Purity of Spirit and Countercharm in 0.130.0,
    // and Command, Confusion and Irresistible Dance in 0.131.0, and Antipathy/Sympathy in 0.137.0, and
    // Calm Emotions in 0.142.0, and Eyebite in 0.149.0, and Feral Senses in 0.177.0, and Resilient Sphere in 0.182.0,
    // and Song of Rest in 0.184.0, and Mystic Arcanum, Signature Spells and Spell Mastery in 0.189.0, and
    // Draconic Presence in 0.190.0, and Divine Strike in 0.192.0, and Levitate, Survivor and Dragon Wings in 0.193.0, and Wild Shape in 0.194.0, and
    // Arcane Recovery and Natural Recovery in 0.202.0, and Font of Inspiration, Superior Inspiration and
    // Perfect Self in 0.203.0, and Dark One's Blessing in 0.204.0, and Deflect Missiles and Slow Fall in 0.205.0,
    // and Sculpt Spells, Potent Cantrip and Empowered Evocation in 0.206.0, and Overchannel and Supreme
    // Healing in 0.207.0, and Elusive, Danger Sense and Primal Champion in 0.209.0, and Tranquility and
    // Nature's Sanctuary in 0.217.0, and Dispel Magic and Cleansing Touch in 0.218.0, and Hunter's Prey
    // and Multiattack in 0.219.0, and Elemental Affinity, Natural Explorer and Foe Slayer in 0.220.0, and Defensive Tactics in 0.221.0, and both Land's Strides and Unarmored Movement in 0.222.0, and Intimidating Presence in 0.223.0, and Sorcerous Restoration in 0.224.0, and Beast Spells and Archdruid in 0.225.0, and Persistent Rage in 0.226.0, and Glyph of Warding, Symbol and
    // Magic Circle in 0.241.0, and Bestow Curse and Compulsion in 0.242.0, and Freedom of Movement in 0.245.0, and Holy Aura in 0.247.0.
    // Ki, Remarkable Athlete and Second-Story Work left the feature audit with their jumps in 0.252.0.
    // Branding Smite left the spell audit in 0.257.0, working to its 9d6, Reverse Gravity in 0.264.0, and
    // Enthrall in 0.267.0. 0.296.0's sweep of the stale rows leaves five features and four spells, and
    // 0.300.0's Witch Sight and its sweep two features. 0.302.0 sees Hallow and Use Magic Device off.
    // 0.415.0 leaves no spell in the table.
    assert.ok(checked >= (kind === "features" ? 1 : 0), `${kind}: ${checked} audited items`);
  }
}

// Release 0.62.0: SRD facts are inline; generation is tested through shipped assets.
{
  const entries = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = entries("spells"),
    features = entries("features"),
    races = entries("races"),
    magic = entries("magic_items");
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const physical = ["bludgeoning", "piercing", "slashing"];
  const all = [
    "acid",
    "bludgeoning",
    "cold",
    "fire",
    "force",
    "lightning",
    "necrotic",
    "piercing",
    "poison",
    "psychic",
    "radiant",
    "slashing",
    "thunder",
  ];
  const qualified = (types) => types.map((type) => ({ type, except: ["magical"] }));
  const applies = (entry) => entry.mechanics?.applies ?? entry.item?.use?.applies;
  // Racial SRD resistances sit on the trait's Features row, whose Resistances column the sheet hides.
  for (const [id, printed, type] of [
    ["dwarf", "resistance against poison damage", "poison"],
    ["tiefling", "resistance to fire damage", "fire"],
    ["draconic-black", "resistance to acid damage", "acid"],
    ["draconic-gold", "resistance to fire damage", "fire"],
  ]) {
    const rows = races.get(id).rows.filter((row) => row.values.resist !== undefined);
    assert.equal(rows.length, 1, `${id} resists on one row`);
    assert.equal(rows[0].list, "features");
    assert.equal(rows[0].values.resist, type);
    assert.ok(rows[0].values.text.includes(printed));
  }
  for (const id of ["dragonborn", "elf", "human", "hill-dwarf"])
    assert.ok(
      races.get(id).rows.every((row) => row.values.resist === undefined),
      `${id} resists nothing`,
    );
  assert.deepEqual(parsedAsset.combat.sheetHides, [
    { list: "defenses", column: "immune", kind: "immune" },
    { list: "defenses", column: "condition_immunities", kind: "conditionImmunities" },
    { list: "features", column: "resist", kind: "resist" },
  ]);
  const featureColumns = parsedAsset.sheet.lists.find((list) => list.id === "features").columns;
  assert.equal(featureColumns[15].id, "resist", "the Resistances column is the 16th, past 12 under 1.165");
  // Rage: physical resistance, "bonus action", "1 minute". Its damage is checked with 0.66.0.
  const rage = features.get("barbarian-rage");
  assert.deepEqual(conditions.get("raging").resist, physical);
  assert.deepEqual(applies(rage)[0], { condition: "raging", duration: { rounds: 10 } });
  assert.equal(rage.mechanics.budget, "bonus");
  assert.equal(rage.mechanics.amount, undefined);
  assert.ok(rage.rows.some((row) => row.list === "counters" && row.values.name === "Rage"));
  // Stoneskin: "nonmagical bludgeoning, piercing, and slashing damage"; concentration, 1 hour.
  assert.deepEqual(conditions.get("stoneskin").resist, qualified(physical));
  assert.deepEqual(applies(spells.get("stoneskin")), [{ condition: "stoneskin", duration: { rounds: 600 } }]);
  assert.equal(spells.get("stoneskin").mechanics.concentration, true);
  assert.deepEqual(applies(spells.get("protection-from-poison")), [
    { condition: "protected_from_poison", duration: { rounds: 600 } },
  ]);
  // "advantage on saving throws against being poisoned, and it has resistance to poison damage" (1.134).
  assert.deepEqual(conditions.get("protected_from_poison").resist, ["poison"]);
  assert.deepEqual(conditions.get("protected_from_poison").modifiers, [
    { to: "saves", mode: "advantage", against: { conditions: ["poisoned"] } },
  ]);
  for (const [id, type] of [
    ["fire-shield", "cold"],
    ["fire-shield-fire", "fire"],
  ]) {
    // The shield sheds its light too (Capability API 1.294), and it answers a
    // melee hit (1.508): a warm shield (resisting cold) burns, a chill one (resisting fire) freezes.
    // Its resistance and light end with the shield, so dismissing it ends all three.
    const shield = type === "cold" ? "fire_shield_warm" : "fire_shield_chill";
    assert.deepEqual(applies(spells.get(id)), [
      { condition: `resist_${type}`, duration: { rounds: 100 }, endsWith: shield },
      { condition: shield, duration: { rounds: 100 } },
      { condition: "fire_shield_light", duration: { rounds: 100 }, endsWith: shield },
    ]);
    assert.equal(spells.get(id).mechanics.amount, undefined, "retaliation is not damage on casting");
  }
  assert.deepEqual(conditions.get("gaseous_form").resist, qualified(all));
  // Heroism: frightened immunity. Calm Emotions suppresses/resumes; immunity would cure it wrongly.
  assert.deepEqual(conditions.get("heroic").conditionImmunities, [
    "frightened",
    "antipathy_frightened",
    "antipathy_repelled",
  ]);
  assert.deepEqual(applies(spells.get("heroism")), [
    { condition: "heroic", duration: { rounds: 10 }, value: { abilityModFromField: "spellcasting_ability" } },
  ]);
  // A day-long buff (1.482 clocks reach 14400 rounds).
  assert.deepEqual(
    [spells.get("mind-blank").mechanics.kind, spells.get("mind-blank").mechanics.applies],
    ["buff", [{ condition: "mind_blank", duration: { rounds: 14400 } }]],
  );
  assert.deepEqual(conditions.get("mind_blank").immune, ["psychic"]);
  assert.ok(conditions.get("mind_blank").conditionImmunities.includes("charmed"));
  // A buff set up before a fight, the meal eaten beforehand.
  assert.deepEqual(
    [spells.get("heroes-feast").mechanics.kind, spells.get("heroes-feast").mechanics.beforeFight],
    ["buff", true],
  );
  assert.deepEqual(conditions.get("heroes_feast").conditionImmunities, [
    "poisoned",
    "frightened",
    "antipathy_frightened",
    "antipathy_repelled",
  ]);
  assert.deepEqual(conditions.get("warding_bond").resist, all);
  // Potions: ten printed outcomes, 1 hour; Invulnerability is all damage for 1 minute, not immunity.
  const potionTypes = [
    "acid",
    "cold",
    "fire",
    "force",
    "lightning",
    "necrotic",
    "poison",
    "psychic",
    "radiant",
    "thunder",
  ];
  assert.equal([...magic.keys()].filter((id) => id.startsWith("potion-of-resistance-")).length, 10);
  for (const type of potionTypes) {
    const potion = magic.get(`potion-of-resistance-${type}`);
    assert.deepEqual(applies(potion), [{ condition: `resist_${type}`, duration: { rounds: 600 } }]);
    assert.equal(potion.item.use.consumes, true);
  }
  assert.equal(magic.get("potion-of-resistance").item.use, undefined, "undecided bottle is not every resistance");
  // Potion of Invulnerability is not an SRD 5.1 item, so the package does not ship it.
  assert.equal(magic.get("potion-of-invulnerability"), undefined);
  // Armor: worn resistance plus action-activated immunity, for nonmagical damage of every type.
  const armor = magic.get("armor-of-invulnerability").item;
  assert.deepEqual(armor.worn.resist, qualified(all));
  assert.equal(armor.worn.immune, undefined, "immunity requires activation");
  assert.deepEqual(conditions.get("invulnerable_armor").immune, qualified(all));
  assert.deepEqual(armor.use.applies, [
    { condition: "invulnerable_armor", duration: { rounds: 100 }, whileItemWorn: true },
  ]);
  assert.equal(armor.use.charges, 1);
  assert.equal(armor.charges.max, 1);
  // Purity of Body/Nature's Ward: at level 10, "immune to disease and poison".
  for (const id of ["monk-purity-of-body", "circle-of-the-land-natures-ward"]) {
    assert.equal(features.get(id).filters.level, 10);
    assert.deepEqual(features.get(id).rows.find((row) => row.list === "defenses").values, {
      name: features.get(id).label,
      immune: "poison",
      condition_immunities: "poisoned",
      // Their disease.
      disease_immune: 1,
    });
  }
  assert.equal(
    features.get("monk-diamond-soul").rows.some((row) => row.list === "defenses"),
    false,
  );
  // An aura of its own (1.263).
  assert.deepEqual(features.get("oath-of-devotion-aura-of-devotion").mechanics, {
    kind: "utility",
    keepsOn: ["aura_of_devotion"],
  });
  assert.deepEqual(
    conditions.get("empty_body").resist,
    all.filter((type) => type !== "force"),
  );
  assert.deepEqual(conditions.get("petrified").resist, all);
  assert.equal(conditions.get("petrified").effects.includes("resist-all"), false, "avoid stacking resistance twice");
}

{
  const styles = new Map(
    parsedAsset.catalogs.find((each) => each.id === "fighting_styles").entries.map((entry) => [entry.id, entry]),
  );
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  // Protection: "When a creature you can see attacks a target other than you that is within 5 feet of
  // you, you can use your reaction to impose disadvantage on the attack roll. You must be wielding a shield."
  const protection = styles.get("protection").mechanics;
  assert.deepEqual(protection.reaction, { on: "aimed", for: "ally", within: 5, seesSource: true, at: "source" });
  assert.equal(protection.budget, "reaction");
  assert.deepEqual(protection.applies, [{ condition: "protection_hindered", duration: "this-action" }]);
  assert.deepEqual(conditions.get("protection_hindered").effects, ["own-attacks-disadvantage"]);
  assert.deepEqual(protection.usableWhen, {
    value: { itemStat: { from: "worn", pick: "count", category: "shield" } },
    atLeast: 1,
  });
  for (const id of ["archery", "defense", "dueling", "great-weapon-fighting", "two-weapon-fighting"])
    assert.equal(styles.get(id).mechanics, undefined, `${id} is passive`);
  // Rage: "You have these benefits if you aren't wearing heavy armor".
  assert.deepEqual(features.get("barbarian-rage").mechanics.usableWhen, {
    value: { itemStat: { from: "worn", pick: "count", tag: "heavy_armor" } },
    atMost: 0,
  });
  // Every heavy armor carries the tag Rage reads, and every shield the category Protection reads.
  for (const asset of ["equipment", "magic_items"])
    for (const entry of JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries) {
      if (/^(?:plate-armor|chain-mail|ring-mail|splint-armor)$/u.test(entry.id))
        assert.ok(entry.item.tags.includes("heavy_armor"), entry.id);
      if (entry.id === "shield" || entry.id === "animated-shield") assert.equal(entry.item.category, "shield");
    }
}
console.log("ruleset 0.63.0 usable-when regression checks passed");

{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const applies = (id) => spells.get(id).mechanics.applies;
  // Divine Favor: "your weapon attacks deal an extra 1d4 radiant damage on a hit".
  assert.deepEqual(applies("divine-favor"), [{ condition: "divine_favor", duration: { rounds: 10 } }]);
  assert.equal(spells.get("divine-favor").mechanics.targets, "self");
  assert.deepEqual(conditions.get("divine_favor").modifiers, [
    { to: "damage", attacks: "weapon", dice: "1d4", damageType: "radiant" },
  ]);
  // Hunter's Mark: "you deal an extra 1d6 damage to the target whenever you hit it with a weapon attack".
  // An hour, and 8 hours at 3rd or 4th level and 24 at 5th (1.482).
  assert.deepEqual(applies("hunters-mark"), [
    { condition: "hunters_mark", duration: { rounds: 600, bySteps: [600, 4800, 4800, 14400] } },
  ]);
  assert.equal(spells.get("hunters-mark").mechanics.targets, "enemy");
  assert.deepEqual(conditions.get("hunters_mark").modifiers, [
    { to: "damage-taken", attacks: "weapon", fromSource: true, dice: "1d6" },
  ]);
  // Ray of Enfeeblement: on a hit, half damage with Strength weapon attacks; Con save each turn end.
  assert.equal(spells.get("ray-of-enfeeblement").mechanics.attackRoll, true);
  assert.deepEqual(applies("ray-of-enfeeblement"), [
    { condition: "enfeebled", duration: { rounds: 10 }, saveEnds: { save: "con_save", at: "turn-end" } },
  ]);
  assert.deepEqual(conditions.get("enfeebled").modifiers, [
    { to: "damage", attacks: "weapon", ability: "str", times: 0.5 },
  ]);
  // Enlarge/Reduce: one or the other; an unwilling target's Constitution save negates Reduce.
  assert.deepEqual(applies("enlargereduce"), [{ condition: "enlarged", duration: { rounds: 10 } }]);
  assert.equal(spells.get("enlargereduce").mechanics.save, undefined);
  const reduce = spells.get("enlargereduce-reduce").mechanics;
  assert.deepEqual(reduce.applies, [{ condition: "reduced", duration: { rounds: 10 } }]);
  assert.deepEqual(reduce.save, { save: "con_save", onSuccess: "negates" });
  assert.equal(reduce.concentration, true);
  assert.deepEqual(conditions.get("enlarged").modifiers[0], { to: "damage", attacks: "weapon", dice: "1d4" });
  assert.deepEqual(conditions.get("reduced").modifiers[0], {
    to: "damage",
    attacks: "weapon",
    dice: "1d4",
    minus: true,
  });
}
console.log("ruleset 0.64.0 damage-modifier regression checks passed");

{
  const races = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries.map((entry) => [entry.id, entry]),
  );
  // Each race's trait row carries its save advantage, once, beside the trait's own words.
  for (const [id, column, printed] of [
    ["dwarf", "save_adv_poison", "advantage on saving throws against poison"],
    ["halfling", "save_adv_frightened", "advantage on saving throws against being frightened"],
    ["elf", "save_adv_charmed", "advantage on saving throws against being charmed"],
    ["half-elf", "save_adv_charmed", "advantage on saving throws against being charmed"],
    ["gnome", "save_adv_magic", "saving throws against magic"],
  ]) {
    const rows = races.get(id).rows.filter((row) => row.values[column] !== undefined);
    assert.equal(rows.length, 1, `${id} ${column}`);
    assert.equal(rows[0].values[column], 1);
    assert.ok(rows[0].values.text.includes(printed), `${id} prints "${printed}"`);
  }
  for (const id of ["human", "dragonborn", "tiefling", "half-orc"])
    assert.ok(
      races.get(id).rows.every((row) => Object.keys(row.values).every((key) => !key.startsWith("save_adv_"))),
      `${id} has no save advantage`,
    );
  const levels = new Map(
    parsedAsset.combat.levels.filter((level) => level.derived).map((level) => [level.derived, level]),
  );
  const against = (id) => levels.get(id).modifiers[0].against;
  assert.deepEqual(against("save_adv_poison"), { conditions: ["poisoned"], damage: ["poison"] });
  assert.deepEqual(against("save_adv_frightened"), { conditions: ["frightened", "antipathy_frightened"] });
  assert.deepEqual(against("save_adv_charmed").conditions, [
    "charmed",
    "charmed_by_person",
    "charmed_by_creature",
    "dominated",
    "hypnotized",
  ]);
  assert.deepEqual(
    levels.get("save_adv_magic").modifiers.map((one) => without(one, "label")),
    [{ to: "saves", saves: ["int_save", "wis_save", "cha_save"], mode: "advantage", against: { magic: true } }],
  );
  for (const level of levels.values()) {
    // Brutal Critical's three steps are 1, 2 and 3, and Savage Attacks' fourth;
    // every other level is a yes at 1. The map keeps the last step of each.
    assert.equal(level.at, level.derived === "brutal_dice" ? 4 : 1);
    assert.ok(parsedAsset.sheet.derived.some((value) => value.id === level.derived));
  }
  // Items that give advantage on saves against spells or magic, worn or held; the scarab on your person.
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  const magicAdvantage = { to: "saves", mode: "advantage", against: { magic: true } };
  for (const id of ["robe-of-the-archmagi", "mantle-of-spell-resistance", "spellguard-shield", "staff-of-the-magi"])
    assert.ok(
      magic.get(id).worn.modifiers.some((one) => isDeepStrictEqual(one, magicAdvantage)),
      id,
    );
  assert.deepEqual(magic.get("scarab-of-protection").carried.modifiers, [magicAdvantage]);
  assert.deepEqual(magic.get("belt-of-dwarvenkind").worn.resist, ["poison"]);
  assert.deepEqual(magic.get("belt-of-dwarvenkind").worn.modifiers, [
    { to: "saves", mode: "advantage", against: { conditions: ["poisoned"], damage: ["poison"] } },
  ]);
}
console.log("ruleset 0.65.0 save-against regression checks passed");

{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  // Barbarian table, Rage Damage: +2 at 1st-8th, +3 at 9th-15th, +4 at 16th-20th, on "a melee weapon
  // attack using Strength", for the rage's minute.
  const level = { field: "level_barbarian" };
  assert.deepEqual(features.get("barbarian-rage").mechanics.applies, [
    { condition: "raging", duration: { rounds: 10 } },
    // Mindless Rage.
    {
      condition: "mindless_raging",
      duration: { rounds: 10 },
      endsWith: "raging",
      when: { value: { derived: "mindless_rage" }, atLeast: 1 },
    },
    { condition: "raging_damage_2", duration: { rounds: 10 }, endsWith: "raging", when: { value: level, atMost: 8 } },
    {
      condition: "raging_damage_3",
      duration: { rounds: 10 },
      endsWith: "raging",
      when: { value: level, atLeast: 9, atMost: 15 },
    },
    { condition: "raging_damage_4", duration: { rounds: 10 }, endsWith: "raging", when: { value: level, atLeast: 16 } },
  ]);
  for (const bonus of [2, 3, 4])
    assert.deepEqual(conditions.get(`raging_damage_${bonus}`).modifiers, [
      { to: "damage", attacks: "weapon", blow: "melee", ability: "str", flat: bonus },
    ]);
  // "You have advantage on Strength checks and Strength saving throws" (the checks since 1.188).
  assert.deepEqual(conditions.get("raging").modifiers, [
    { to: "saves", saves: ["str_save"], mode: "advantage" },
    { to: "checks", abilities: ["str"], mode: "advantage" },
  ]);
}
console.log("ruleset 0.66.0 applies-when regression checks passed");

{
  const catalog = (path) =>
    new Map(JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry]));
  const spells = catalog("catalogs/spells.json");
  const creatures = catalog("catalogs/creatures.json");
  const magic = catalog("catalogs/magic_items.json");
  // SRD 5.1, Creature Types: fourteen, and a character is a humanoid; and an object,
  // what Antipathy/Sympathy is cast on.
  const kinds = parsedAsset.combat.creatureTypes;
  assert.equal(kinds.types.length, 15);
  assert.equal(kinds.default, "humanoid");
  assert.deepEqual(kinds.tags.map((tag) => tag.id).slice(0, 7), [
    "demon",
    "devil",
    "shapechanger",
    "inorganic",
    "headless",
    "legendary",
    // Maze's.
    "minotaur",
  ]);
  // Antipathy/Sympathy's kinds after them: 13 families, 10 dragon colours, 11 peoples; water
  // breathers and breath holders, those breathing only water, the antimagic-susceptible
  // and the formless; rat swarms and glass or crystal; swimmers;
  // those made of water; the five alignment words; the four elementals; elves.
  assert.equal(kinds.tags.length, 7 + 13 + 10 + 11 + 5 + 2 + 1 + 1 + 5 + 4 + 1);
  // "Medium undead", "Tiny fiend (devil, shapechanger)", "Medium humanoid (human, shapechanger)".
  assert.equal(creatures.get("zombie").creature.type, "undead");
  assert.deepEqual(creatures.get("zombie").creature.tags, ["zombie"]);
  assert.equal(creatures.get("ogre").creature.tags, undefined);
  assert.deepEqual(creatures.get("imp").creature.tags, ["devil", "shapechanger"]);
  assert.deepEqual(creatures.get("werewolf").creature, { ...creatures.get("werewolf").creature, type: "humanoid" });
  assert.deepEqual(creatures.get("werewolf").creature.tags, ["shapechanger", "lycanthrope"]);
  assert.deepEqual(creatures.get("balor").creature.tags, ["demon"]);
  assert.ok([...creatures.values()].every((entry) => kinds.types.some((type) => type.id === entry.creature.type)));
  // "Choose a humanoid", "This spell has no effect on undead or constructs".
  assert.deepEqual(spells.get("hold-person").mechanics.targetTypes, { is: { types: ["humanoid"] } });
  assert.deepEqual(spells.get("dominate-beast").mechanics.targetTypes, { is: { types: ["beast"] } });
  assert.deepEqual(spells.get("hold-monster").mechanics.targetTypes, { not: { types: ["undead"] } });
  for (const id of ["cure-wounds", "mass-healing-word", "heal", "blight"])
    assert.deepEqual(spells.get(id).mechanics.targetTypes, { not: { types: ["undead", "construct"] } }, id);
  assert.deepEqual(magic.get("spell-scroll-hold-person").item.use.targetTypes, { is: { types: ["humanoid"] } });
}
console.log("ruleset 0.67.0 creature-type regression checks passed");

{
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const plus = (id) => magic.get(id).item.attack.plus;
  // "the dragon takes an extra 3d6 damage of the weapon's type".
  assert.deepEqual(plus("dragon-slayer-greatsword"), [
    { dice: "3d6", type: "slashing", targetIs: { types: ["dragon"] } },
  ]);
  assert.deepEqual(plus("giant-slayer-rapier"), [{ dice: "2d6", type: "piercing", targetIs: { types: ["giant"] } }]);
  assert.deepEqual(plus("holy-avenger-longsword"), [
    { dice: "2d10", type: "radiant", targetIs: { types: ["fiend", "undead"] } },
  ]);
  assert.deepEqual(plus("frost-brand-shortsword"), [{ dice: "1d6", type: "cold" }]);
  assert.deepEqual(plus("sword-of-sharpness-scimitar"), [{ dice: "4d6", type: "slashing", when: "critical" }]);
  assert.deepEqual(plus("vicious-weapon-scimitar"), [{ dice: "2d6", type: "slashing", when: "critical" }]);
  // A magic blowgun's needle deals its flat 1 (1.511), and 2d6 more on a critical.
  assert.deepEqual(plus("vicious-weapon-blowgun"), [{ dice: "2d6", type: "piercing", when: "critical" }]);
  // Since 1.187, not to constructs or undead.
  assert.deepEqual(plus("sword-of-life-stealing-longsword")[0].not, { types: ["construct", "undead"] });
  assert.equal(plus("mace-of-smiting").length, 3);
  // The sun blade: finesse, radiant, and 1d8 more against undead.
  const sun = magic.get("sun-blade").item;
  assert.equal(sun.attack.damage.type, "radiant");
  assert.deepEqual(sun.attack.toHit.abilities, ["str", "dex"]);
  assert.ok(sun.tags.includes("finesse"));
  // From 0.162.0 the hooded lantern switches too (1.170), and the equipment is read first.
  const untoggled = new Map(shippedCatalogSources);
  const gear = JSON.parse(untoggled.get("catalogs/equipment.json"));
  for (const entry of gear.entries) delete entry.item?.toggle;
  untoggled.set("catalogs/equipment.json", JSON.stringify(gear));
  // And the Animated Shield (0.308.0).
  const magicGear = JSON.parse(untoggled.get("catalogs/magic_items.json"));
  for (const entry of magicGear.entries) delete entry.item?.toggle;
  untoggled.set("catalogs/magic_items.json", JSON.stringify(magicGear));
}
console.log("ruleset 0.68.0 weapon-extras regression checks passed");

{
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  // "use a bonus action to speak this magic sword's command word ... an extra 2d6 fire damage".
  for (const id of [
    "flame-tongue-greatsword",
    "flame-tongue-longsword",
    "flame-tongue-rapier",
    "flame-tongue-shortsword",
  ]) {
    assert.deepEqual(
      without(magic.get(id).item.toggle, "onLabel", "offLabel"),
      { label: "Ignite", budget: "bonus" },
      id,
    );
    assert.deepEqual(magic.get(id).item.attack.plus, [{ dice: "2d6", type: "fire", when: "toggled" }], id);
  }
}
console.log("ruleset 0.69.0 item-toggle regression checks passed");

{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  // "you can target one additional humanoid for each slot level above 2nd".
  for (const id of [
    "bane",
    "bless",
    "blindnessdeafness",
    "charm-person",
    "hold-monster",
    "hold-person",
    "longstrider",
    "scorching-ray",
  ])
    assert.equal(spells.get(id).mechanics.targetsPerCostStep, 1, id);
  assert.equal(spells.get("hold-person").mechanics.targetCount, 1);
  assert.equal(spells.get("bless").mechanics.targetCount, 3);
  // Pact Magic: the pact slots pay for the spell slots' costs at the pact slot level.
  const pact = parsedAsset.sheet.live.pools.find((pool) => pool.id === "pact_slots");
  assert.deepEqual(pact.pays, ["slots"]);
}
console.log("ruleset 0.70.0 pact-slot regression checks passed");

{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  // What 1.173 added (moving, drifting, ground) is checked with 0.72.0 below.
  const zone = (id) => {
    // enterOnlyByMoving (1.764) is checked with 0.374.0 below.
    const {
      move: _m,
      drift: _d,
      terrain: _t,
      obscures: _o,
      outlasts: _l,
      enterOnlyByMoving: _e,
      ...rest
    } = spells.get(id).mechanics.zone;
    return rest;
  };
  // "enters the spell's area for the first time on a turn or starts its turn there", 10 minutes.
  assert.deepEqual(zone("cloudkill"), { rounds: 100, triggers: ["enter", "turn-start"], atCast: false });
  assert.deepEqual(zone("moonbeam"), { rounds: 10, triggers: ["enter", "turn-start"], atCast: false });
  // "When the cloud appears, each creature in it must make a dexterity saving throw".
  assert.deepEqual(zone("incendiary-cloud"), { rounds: 10, triggers: ["enter", "turn-end"] });
  assert.deepEqual(zone("insect-plague"), { rounds: 100, triggers: ["enter", "turn-end"] });
  assert.deepEqual(zone("grease"), { rounds: 10, triggers: ["enter", "turn-end"] });
  const guardians = spells.get("spirit-guardians").mechanics;
  assert.deepEqual(zone("spirit-guardians"), {
    rounds: 100,
    triggers: ["enter", "turn-start"],
    atCast: false,
    anchor: "caster",
  });
  assert.deepEqual(guardians.area, { shape: "burst", size: 15 });
  assert.equal(guardians.range, 0);
  assert.equal(guardians.friendlyFire, false);
  const sleet = spells.get("sleet-storm").mechanics;
  assert.equal(sleet.kind, "debuff");
  assert.deepEqual(sleet.applies, [{ condition: "prone", duration: "instant" }]);
}
console.log("ruleset 0.71.0 zone regression checks passed");

{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const mechanics = (id) => spells.get(id).mechanics;
  // "you can use an action to move the beam 60 feet in any direction".
  assert.deepEqual(mechanics("moonbeam").zone.move, { budget: "action", distance: 60 });
  // "As a bonus action, you can move the sphere up to 30 feet"; it burns at the end of a turn within 5 feet.
  const sphere = mechanics("flaming-sphere");
  assert.deepEqual(sphere.zone, {
    rounds: 10,
    triggers: ["turn-end"],
    atCast: false,
    // Rammed into a creature (1.175).
    move: { budget: "bonus", distance: 30, ram: true },
  });
  assert.deepEqual(sphere.area, { shape: "burst", size: 5 });
  assert.equal(sphere.targetCount, 1);
  // "moves 10 feet away from you at the start of each of your turns".
  assert.deepEqual(mechanics("cloudkill").zone.drift, { distance: 10 });
  assert.deepEqual(mechanics("incendiary-cloud").zone.drift, { distance: 10 });
  // "2d4 piercing damage for every 5 feet it travels", in difficult terrain, and nothing else.
  const spikes = mechanics("spike-growth");
  assert.equal(spikes.kind, "attack");
  assert.equal(spikes.amount, undefined);
  assert.deepEqual(spikes.zone, {
    rounds: 100,
    triggers: [],
    atCast: false,
    terrain: { difficult: true, perDistance: { every: 5, amount: { dice: "2d4" }, damageType: "piercing" } },
  });
  // Spirit Guardians' half speed is its own key.
  // Grease's ground is also slippery (1.671).
  for (const id of ["black-tentacles", "grease", "insect-plague", "sleet-storm"]) {
    assert.deepEqual(
      mechanics(id).zone.terrain,
      id === "grease" ? { difficult: true, slippery: true } : { difficult: true },
      id,
    );
  }
}
console.log("ruleset 0.72.0 moving zone regression checks passed");

{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  // "must make a successful constitution saving throw against your spell save DC or lose concentration".
  assert.equal(spells.get("sleet-storm").mechanics.zone.breaksConcentration, true);
  // "moves to a space within 10 feet of the guardian", hostile only, "a total of 60 damage".
  const guardian = spells.get("guardian-of-faith").mechanics;
  // Held by no concentration, it outlasts its caster.
  assert.deepEqual(guardian.zone, { rounds: 1000, triggers: ["enter"], atCast: false, damageCap: 60, outlasts: true });
  assert.deepEqual(guardian.area, { shape: "burst", size: 10 });
  assert.equal(guardian.friendlyFire, false);
  assert.deepEqual(guardian.amount, { flat: 20 });
  // A scroll is its spell's concentration and lasting area, and spares the side the spell spares.
  for (const id of ["moonbeam", "cloudkill", "spike-growth", "spirit-guardians", "guardian-of-faith", "sleet-storm"]) {
    const use = items.get(`spell-scroll-${id}`).item.use;
    assert.deepEqual(use.zone, spells.get(id).mechanics.zone, id);
    assert.equal(use.friendlyFire, spells.get(id).mechanics.friendlyFire, id);
  }
  for (const id of ["heroism", "stoneskin", "greater-invisibility", "hunters-mark", "divine-favor", "moonbeam"]) {
    assert.equal(items.get(`spell-scroll-${id}`).item.use?.concentration, true, id);
  }
  for (const item of items.values()) {
    const use = item.item?.use;
    if (item.id.startsWith("spell-scroll-") && use) {
      // Command's scroll casts its Approach.
      const spell = spells.get(item.id.slice("spell-scroll-".length).replace(/^command$/u, "command-approach"));
      if (spell) assert.equal(use.concentration, spell.mechanics.concentration, item.id);
    }
  }
}
console.log("ruleset 0.73.0 zone rule regression checks passed");

{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const mechanics = (id) => spells.get(id).mechanics;
  const hold = (checks, rounds) => ({
    condition: "restrained",
    duration: { rounds },
    escapeDc: "save",
    escapeChecks: checks,
  });
  // "a Strength check against your spell save DC"; Black Tentacles "a Strength or Dexterity check".
  const web = mechanics("web");
  assert.equal(web.kind, "debuff");
  assert.deepEqual(web.save, { save: "dex_save", onSuccess: "negates" });
  assert.deepEqual(web.applies, [hold(["might"], 600)]);
  assert.deepEqual(web.zone, {
    rounds: 600,
    triggers: ["enter", "turn-start"],
    atCast: false,
    terrain: { difficult: true },
    burns: { by: ["fire"], amount: { dice: "2d4" }, damageType: "fire" },
  });
  assert.deepEqual(mechanics("entangle").applies, [hold(["might"], 10)]);
  assert.deepEqual(mechanics("entangle").zone, { rounds: 10, triggers: [], terrain: { difficult: true } });
  const tentacles = mechanics("black-tentacles");
  assert.deepEqual(tentacles.applies, [hold(["might", "agility"], 10)]);
  assert.deepEqual(tentacles.zone.whileHeld, {
    condition: "restrained",
    amount: { dice: "3d6" },
    damageType: "bludgeoning",
  });
  assert.equal(mechanics("flaming-sphere").zone.move.ram, true);
  assert.deepEqual(mechanics("plant-growth").zone, {
    rounds: 1000,
    triggers: [],
    atCast: false,
    terrain: { costTimes: 4 },
    outlasts: true,
  });
  assert.deepEqual(mechanics("spirit-guardians").zone.terrain, { halvesSpeed: true });
  // "As an action, the restrained target can make a DC 12 Strength check".
  const webOf = (id) => creatures.get(id).creature.actions.find((action) => action.name === "Web").applies;
  assert.deepEqual(webOf("giant-spider"), [
    { condition: "restrained", duration: "instant", escapeDc: 12, escapeChecks: ["might"] },
  ]);
  assert.deepEqual(webOf("ettercap"), [
    // "one Large or smaller creature" (1.403).
    {
      condition: "restrained",
      duration: "instant",
      escapeDc: 11,
      escapeChecks: ["might"],
      targetIs: { upToSize: "large" },
    },
  ]);
  // Breaking free is only from a hold with an escape DC, so petrification has none.
  const contest = parsedAsset.combat.contests.find((one) => one.id === "break_free");
  assert.deepEqual(contest.from, { holding: "restrained", escapable: true });
  assert.equal(
    creatures
      .get("cockatrice")
      .creature.actions.flatMap((action) => action.applies ?? [])
      .some((one) => one.escapeDc),
    false,
  );
}
console.log("ruleset 0.74.0 hold regression checks passed");

// 0.75.0 (Capability API 1.176): cures that end conditions, steady the dying or bring back the dead.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const mechanics = (id) => spells.get(id).mechanics;
  // "The condition can be blinded, deafened, paralyzed, or poisoned": one of them.
  assert.equal(mechanics("lesser-restoration").kind, "utility");
  assert.equal(mechanics("lesser-restoration").targets, "ally");
  // "one disease or one condition": the kind first.
  assert.deepEqual(mechanics("lesser-restoration").ends, {
    conditions: ["disease", "blinded", "deafened", "paralyzed", "poisoned"],
    count: 1,
    chosen: true,
  });
  assert.deepEqual(mechanics("greater-restoration").ends.count, 1);
  assert.ok(mechanics("greater-restoration").ends.conditions.includes("petrified"));
  // "This spell also ends blindness, deafness": all of them, beside its 70 hit points.
  assert.deepEqual(mechanics("heal").ends, { conditions: ["blinded", "deafened", "disease"] });
  assert.deepEqual(mechanics("heal").amount, { flat: 70 });
  assert.deepEqual(mechanics("mass-heal").ends, { conditions: ["disease", "blinded", "deafened"] });
  assert.deepEqual(mechanics("protection-from-poison").ends, { conditions: ["poisoned"], count: 1 });
  assert.equal(mechanics("spare-the-dying").stabilizes, true);
  assert.deepEqual(mechanics("spare-the-dying").targetTypes, { not: { types: ["undead", "construct"] } });
  assert.deepEqual(mechanics("revivify").revives, { withinRounds: 10, health: { flat: 1 } });
  // A scroll of a spell that only cures is a heal with no hit points.
  for (const id of ["lesser-restoration", "greater-restoration", "spare-the-dying", "revivify"]) {
    const use = items.get(`spell-scroll-${id}`).item.use;
    assert.equal(use.kind, "heal", id);
    assert.equal(use.consumes, true, id);
  }
  // "The kit has ten uses. As an action, you can expend one use of the kit to stabilize a creature".
  const kit = read("equipment").get("healers-kit").item;
  assert.deepEqual(kit.charges, { max: 10 });
  assert.deepEqual(without(kit.use, "title"), {
    kind: "heal",
    budget: "action",
    range: 0,
    targets: "ally",
    stabilizes: true,
    charges: 1,
  });
}
console.log("ruleset 0.75.0 cure regression checks passed");

// 0.76.0 (Capability API 1.177): boxes and walls.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const mechanics = (id) => spells.get(id).mechanics;
  // A 20-foot cube is a box with a 20-foot side, not the burst nearest it.
  assert.deepEqual(mechanics("web").area, { shape: "box", size: 20 });
  assert.deepEqual(mechanics("thunderwave").area, { shape: "box", size: 15 });
  assert.deepEqual(mechanics("fire-storm").area, { shape: "box", size: 10, copies: 10 });
  // "up to 60 feet long ... or a ringed wall up to 20 feet in diameter"; 10 feet of one side.
  assert.deepEqual(mechanics("wall-of-fire").area, { shape: "wall", size: 60, ring: 20 });
  assert.deepEqual(mechanics("wall-of-fire").zone, {
    rounds: 10,
    triggers: ["enter", "turn-end"],
    blocks: ["sight"],
    side: { distance: 10, triggers: ["turn-end"] },
  });
  assert.deepEqual(mechanics("blade-barrier").area, { shape: "wall", size: 100, width: 5, ring: 60 });
  assert.deepEqual(mechanics("wall-of-stone").zone.blocks, ["move", "sight"]);
  // Shots and spells too.
  assert.deepEqual(mechanics("wall-of-force").zone.blocks, ["move", "ranged", "spells"]);
  assert.deepEqual(mechanics("wall-of-thorns").zone.terrain, { costTimes: 4 });
  assert.equal(mechanics("wall-of-stone").kind, "debuff");
}
console.log("ruleset 0.76.0 box and wall regression checks passed");

// 0.77.0 (Capability API 1.178): senses, sight, obscuring areas, "a creature you can see", copies.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const creatures = read("creatures");
  const races = read("races");
  const mechanics = (id) => spells.get(id).mechanics;
  // The dark keeps eyes from seeing too (Capability API 1.294).
  assert.deepEqual(
    { ...parsedAsset.combat.sight, darkness: undefined },
    {
      unseenAttacks: true,
      eyes: "sight",
      darkness: undefined,
    },
  );
  assert.deepEqual(
    parsedAsset.combat.senses.map((sense) => sense.id),
    [
      "darkvision",
      "blindsight",
      "tremorsense",
      "truesight",
      "see_invisibility",
      "devils_sight",
      "warlock_devils_sight",
      "witch_sight",
      "xray",
    ],
  );
  assert.equal(parsedAsset.combat.conditions.find((entry) => entry.condition === "blinded").effects, undefined);
  // "You can see in dim light within 60 feet of you", on the race's trait row.
  for (const id of ["dwarf", "elf", "gnome", "half-elf", "half-orc", "tiefling"])
    assert.ok(
      races.get(id).rows.some((row) => row.values.darkvision === 60),
      id,
    );
  assert.equal(
    races.get("human").rows.some((row) => row.values.darkvision),
    false,
  );
  // A bat's blindsight is its Echolocation's, held off while it is deafened.
  assert.deepEqual(
    [creatures.get("bat").creature.senses, creatures.get("bat").creature.keepsOn],
    [undefined, ["echolocation_60"]],
  );
  // Blown away by a wind.
  assert.deepEqual(mechanics("fog-cloud").zone, {
    rounds: 600,
    triggers: [],
    atCast: false,
    obscures: { dispersed: true },
  });
  assert.equal(mechanics("fog-cloud").targets, "any");
  // Magical darkness that a devil's darkvision sees through (1.297).
  assert.deepEqual(mechanics("darkness").zone.obscures, {
    pierced: ["blindsight", "tremorsense", "truesight", "devils_sight", "warlock_devils_sight"],
    darkness: true,
  });
  assert.deepEqual(mechanics("cloudkill").zone.obscures, { dispersed: true });
  assert.equal(mechanics("hold-person").seen, true);
  assert.equal(mechanics("fireball").seen, undefined);
  assert.equal(mechanics("spirit-guardians").seen, undefined);
  const gaze = creatures.get("lich").creature.actions.find((action) => /Frightening Gaze/u.test(action.name));
  assert.equal(gaze?.seen, true);
}
console.log("ruleset 0.77.0 sight regression checks passed");

// 0.78.0 (Capability API 1.179): components, Silence, Globe of Invulnerability, Stinking Cloud.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const mechanics = (id) => spells.get(id).mechanics;
  assert.deepEqual(
    parsedAsset.combat.components.map((one) => one.id),
    // A costly or consumed material is material_cost as well.
    ["verbal", "somatic", "material", "material_cost"],
  );
  assert.deepEqual(mechanics("fireball").components, ["verbal", "somatic", "material"]);
  assert.deepEqual(mechanics("silence").components, ["verbal", "somatic"]);
  assert.deepEqual(mechanics("misty-step").components, ["verbal"]);
  assert.deepEqual(mechanics("shatter").area, { shape: "burst", size: 10 });
  // A spell cast from an item needs no components (SRD 5.1, Activating an Item).
  assert.equal(items.get("spell-scroll-fireball").item.use.components, undefined);
  assert.deepEqual(mechanics("silence").zone, {
    rounds: 100,
    triggers: [],
    atCast: false,
    inside: { conditions: ["deafened"], immune: ["thunder"] },
    forbids: { components: ["verbal"] },
  });
  assert.equal(mechanics("silence").targets, "any");
  assert.deepEqual(mechanics("globe-of-invulnerability").area, { shape: "burst", size: 10 });
  assert.deepEqual(mechanics("globe-of-invulnerability").zone.wards, {
    catalogs: ["spells"],
    maxLevel: 5,
    by: "base",
    maxLevelPerCostStep: 1,
  });
  const cloud = mechanics("stinking-cloud");
  assert.equal(cloud.kind, "debuff");
  assert.deepEqual([cloud.save.save, cloud.save.onSuccess], ["con_save", "negates"]);
  assert.deepEqual(cloud.applies, [{ condition: "retching", duration: { rounds: 1 } }]);
  assert.deepEqual(cloud.zone, {
    rounds: 10,
    triggers: ["turn-start"],
    atCast: false,
    obscures: { dispersed: { after: 1 } },
  });
  assert.ok(items.get("spell-scroll-stinking-cloud").item.use);
  const retching = parsedAsset.combat.conditions.find((one) => one.condition === "retching");
  assert.deepEqual(retching.budgets, [{ budget: "action", flat: -1 }]);
}
console.log("ruleset 0.78.0 component and warding zone regression checks passed");

// 0.79.0 (Capability API 1.180): Invisibility's ending, cast-from-item, granted senses, Faerie Fire.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const mechanics = (id) => spells.get(id).mechanics;
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(mechanics("invisibility").applies, [
    { condition: "invisible", duration: { rounds: 600 }, endsWhenHolder: { attacks: true, casts: ["spells"] } },
  ]);
  assert.equal(mechanics("invisibility").targetsPerCostStep, 1);
  assert.equal(mechanics("greater-invisibility").applies[0].endsWhenHolder, undefined);
  assert.deepEqual(condition("darkvision_spell").senses, { darkvision: 60 });
  assert.deepEqual(condition("true_seeing").senses, { truesight: 120 });
  assert.deepEqual(condition("seeing_invisible").senses, { see_invisibility: 10000 });
  assert.ok(condition("invisible").unseen.pierced.includes("see_invisibility"));
  assert.equal(condition("outlined").cancelsUnseen, true);
  assert.equal(mechanics("see-invisibility").seen, undefined);
  assert.deepEqual(items.get("goggles-of-night").item.worn.senses, { darkvision: { add: 60 } });
  assert.equal(items.get("gem-of-seeing").item.charges.max, 3);
  // Its own condition, not True Seeing's.
  assert.equal(items.get("gem-of-seeing").item.use.applies[0].condition, "gem_of_seeing");
  for (const id of ["spell-scroll-fireball", "wand-of-fireballs", "staff-of-power"]) {
    assert.equal(items.get(id).item.use.casts, "spells", id);
    assert.equal(items.get(id).item.use.components, undefined, id);
  }
}
console.log("ruleset 0.79.0 invisibility and granted sense regression checks passed");

// 0.80.0 (Capability API 1.181): wards by base level, saves passed or against poison, creature
// spell components, utility item uses.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const creatures = read("creatures");
  assert.deepEqual(spells.get("globe-of-invulnerability").mechanics.zone.wards, {
    catalogs: ["spells"],
    maxLevel: 5,
    by: "base",
    maxLevelPerCostStep: 1,
  });
  assert.deepEqual(spells.get("stinking-cloud").mechanics.save, {
    save: "con_save",
    onSuccess: "negates",
    // A gas.
    against: { damage: ["poison"], qualities: ["gas"] },
    succeeds: { immune: ["poison"], conditionImmune: ["poisoned"] },
  });
  const unicorn = creatures.get("unicorn").creature.spellcasting.spells;
  assert.ok(unicorn.every((spell) => Array.isArray(spell.components) && spell.components.length === 0));
  const couatl = creatures.get("couatl").creature.spellcasting.spells;
  assert.ok(couatl.every((spell) => spell.components === undefined || spell.components.join() === "verbal"));
  const drow = creatures.get("drow").creature.spellcasting.spells;
  assert.deepEqual(drow.find((spell) => spell.entry === "spells/darkness").components, ["verbal"]);
  for (const id of ["fog-cloud", "darkness", "silence", "globe-of-invulnerability"]) {
    const use = items.get(`spell-scroll-${id}`).item.use;
    assert.equal(use.kind, "utility", id);
    assert.ok(use.zone && use.area, id);
  }
}
console.log("ruleset 0.80.0 ward, save and creature component regression checks passed");

// 0.81.0 (Capability API 1.182): pushes, Gust of Wind's held line, goggles that add.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const gust = spells.get("gust-of-wind").mechanics;
  assert.equal(gust.kind, "debuff");
  assert.equal(gust.push, 15);
  assert.deepEqual(gust.area, { shape: "line", size: 60, width: 10 });
  assert.deepEqual(gust.zone, {
    rounds: 10,
    anchor: "caster",
    triggers: ["turn-start"],
    atCast: false,
    turn: { budget: "bonus" },
    terrain: { difficult: true, towardCaster: true },
    // And blows fog away.
    disperses: true,
  });
  assert.equal(spells.get("thunderwave").mechanics.push, 10);
  assert.equal(items.get("spell-scroll-thunderwave").item.use.push, 10);
  assert.equal(items.get("spell-scroll-gust-of-wind").item.use.push, 15);
  const ram = items.get("ring-of-the-ram").item;
  assert.deepEqual(
    [ram.charges.max, ram.use.toHit, ram.use.amount, ram.use.push],
    [3, { bonus: 7 }, { dice: "2d10" }, 5],
  );
  assert.deepEqual(items.get("goggles-of-night").item.worn.senses, { darkvision: { add: 60 } });
}
console.log("ruleset 0.81.0 push and held line regression checks passed");

// 0.82.0 (Capability API 1.183): Delayed Blast Fireball's bead, Web that burns.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const bead = spells.get("delayed-blast-fireball").mechanics;
  assert.deepEqual(
    [bead.kind, bead.amount, bead.damageType, bead.perCostStep, bead.concentration],
    ["attack", { dice: "12d6" }, "fire", { dice: "1d6" }, true],
  );
  assert.deepEqual(bead.zone, { rounds: 10, triggers: [], detonates: { grows: { dice: "1d6" }, touched: true } });
  assert.deepEqual(items.get("spell-scroll-delayed-blast-fireball").item.use.zone, bead.zone);
  const burns = { by: ["fire"], amount: { dice: "2d4" }, damageType: "fire" };
  assert.deepEqual(spells.get("web").mechanics.zone.burns, burns);
  assert.deepEqual(items.get("wand-of-web").item.use.zone.burns, burns);
  assert.deepEqual(items.get("spell-scroll-web").item.use.zone.burns, burns);
}
console.log("ruleset 0.82.0 detonating and burning zone regression checks passed");

// 0.83.0 (Capability API 1.184): the dragon turtle's Tail pushes, item lines with a width.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const creatures = read("creatures");
  const items = read("magic_items");
  const tail = creatures.get("dragon-turtle").creature.actions.find((action) => action.id === "tail");
  assert.deepEqual(
    [tail.save, tail.push, tail.applies],
    [{ save: "str_save", difficulty: 20, onSuccess: "none" }, 10, [{ condition: "prone", duration: "instant" }]],
  );
  const gust = items.get("spell-scroll-gust-of-wind").item.use;
  assert.deepEqual([gust.area, gust.push, gust.saveDifficulty], [{ shape: "line", size: 60, width: 10 }, 15, 13]);
  for (const id of ["spell-scroll-wall-of-thorns", "spell-scroll-blade-barrier"])
    assert.equal(items.get(id).item.use.area.shape, "wall", id);
}
console.log("ruleset 0.83.0 creature push and item line width regression checks passed");

// 0.84.0 (Capability API 1.185): saves and damage by what a target is, gates, attacks by or against a kind.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const modes = (id) => spells.get(id).mechanics.save.modes;
  assert.deepEqual(modes("sunbeam"), [{ is: { types: ["undead", "ooze"] }, mode: "disadvantage" }]);
  assert.deepEqual(modes("sunburst"), modes("sunbeam"));
  assert.deepEqual(modes("moonbeam"), [{ is: { tags: ["shapechanger"] }, mode: "disadvantage" }]);
  assert.deepEqual(spells.get("blight").mechanics.maxAgainst, { types: ["plant"] });
  assert.deepEqual(items.get("spell-scroll-blight").item.use.maxAgainst, { types: ["plant"] });
  const friend = spells.get("animal-friendship").mechanics;
  assert.deepEqual(
    [friend.kind, friend.save, friend.targetTypes, friend.targetsPerCostStep],
    ["debuff", { save: "wis_save", onSuccess: "negates" }, { is: { types: ["beast"] }, abilityAtMost: { int: 3 } }, 1],
  );
  assert.deepEqual(spells.get("chill-touch").mechanics.applies.at(-1), {
    condition: "chill_touch",
    duration: { rounds: 1, of: "source" },
    targetIs: { types: ["undead"] },
  });
  for (const [id, condition] of [
    ["protection-from-evil-and-good", "protected_from_evil_good"],
    ["dispel-evil-and-good", "dispel_evil_good"],
    ["foresight", "foresight"],
  ]) {
    const mechanics = spells.get(id).mechanics;
    assert.equal(mechanics.kind, "buff", id);
    assert.equal(mechanics.applies[0].condition, condition, id);
    assert.equal(mechanics.attackRoll, undefined, id);
  }
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("chill_touch").modifiers, [{ to: "attacks", mode: "disadvantage", atSource: true }]);
  assert.deepEqual(conditions.get("protected_from_evil_good").modifiers[0].from.types, [
    "aberration",
    "celestial",
    "elemental",
    "fey",
    "fiend",
    "undead",
  ]);
  assert.deepEqual(items.get("dragon-scale-mail-red").item.worn.modifiers[0].against.from, { types: ["dragon"] });
}
console.log("ruleset 0.84.0 creature kind regression checks passed");

// 0.85.0 (Capability API 1.186): actions sharing one recharge, a blow that adds more after a run.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const actions = (id) => new Map(creatures.get(id).creature.actions.map((action) => [action.id, action]));
  const grouped = [...creatures.values()].filter((entry) =>
    entry.creature.actions.some((action) => action.recharge?.group === "breath"),
  );
  assert.equal(grouped.length, 20);
  for (const entry of grouped) {
    const breaths = entry.creature.actions.filter((action) => action.recharge?.group === "breath");
    assert.equal(breaths.length, 2, entry.id);
    assert.deepEqual(breaths[0].recharge, breaths[1].recharge, entry.id);
    assert.ok(!(entry.creature.traits ?? []).some((one) => one.name === "Breath Weapons"), entry.id);
  }
  const brass = actions("adult-brass-dragon").get("breath_weapons_sleep_breath");
  assert.deepEqual(
    [brass.save, brass.applies, brass.area, brass.targetCount],
    [
      // A gas.
      { save: "con_save", difficulty: 18, onSuccess: "negates", against: { qualities: ["gas"] } },
      [{ condition: "asleep", duration: { rounds: 100 } }],
      { shape: "cone", size: 60 },
      6,
    ],
  );
  assert.equal(actions("young-bronze-dragon").get("breath_weapons_repulsion_breath").push, 40);
  assert.deepEqual(actions("copper-dragon-wyrmling").get("breath_weapons_slowing_breath").area, {
    shape: "cone",
    size: 15,
  });
  assert.deepEqual(actions("ancient-silver-dragon").get("breath_weapons_paralyzing_breath").applies, [
    { condition: "paralyzed", duration: { rounds: 10 }, saveEnds: { save: "con_save", at: "turn-end" } },
  ]);
  assert.equal(actions("adult-gold-dragon").get("breath_weapons_weakening_breath").save.save, "str_save");
  for (const id of ["minotaur", "minotaur-skeleton"])
    assert.deepEqual(actions(id).get("gore").charge, {
      atLeast: 10,
      plus: [{ dice: "2d8", type: "piercing" }],
      save: { save: "str_save", difficulty: 14 },
      push: 10,
      applies: [{ condition: "prone", duration: "instant" }],
    });
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual([conditions.get("asleep").endsWhen, conditions.get("asleep").shakeOff.reach], [["damaged"], 5]);
  assert.equal(conditions.get("slowing_breath").attacksPerTurn, 1);
  assert.ok(creatures.get("iron-golem").creature.tags.includes("inorganic"));
  assert.deepEqual(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find((entry) => entry.id === "shatter")
      .mechanics.save.modes,
    [{ is: { tags: ["inorganic"] }, mode: "disadvantage" }],
  );
}
console.log("ruleset 0.85.0 shared recharge and charge regression checks passed");

// 0.85.0 (Capability API 1.188): attacks and checks narrowed to an ability, 160 conditions.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.ok(parsedAsset.combat.conditions.length > 80);
  assert.deepEqual(conditions.get("weakened_breath").modifiers, [
    { to: "attacks", ability: "str", mode: "disadvantage" },
    { to: "checks", abilities: ["str"], mode: "disadvantage" },
    { to: "saves", saves: ["str_save"], mode: "disadvantage" },
  ]);
  assert.deepEqual(conditions.get("enlarged").modifiers[2], { to: "checks", abilities: ["str"], mode: "advantage" });
  assert.deepEqual(conditions.get("reduced").modifiers[2], { to: "checks", abilities: ["str"], mode: "disadvantage" });
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  for (const [id, condition, ability] of [
    ["enhance-ability", "bears_endurance", "con"],
    ["enhance-ability-bulls-strength", "bulls_strength", "str"],
    ["enhance-ability-cats-grace", "cats_grace", "dex"],
    ["enhance-ability-eagles-splendor", "eagles_splendor", "cha"],
    ["enhance-ability-foxs-cunning", "foxs_cunning", "int"],
    ["enhance-ability-owls-wisdom", "owls_wisdom", "wis"],
  ]) {
    const mechanics = spells.get(id).mechanics;
    assert.deepEqual(
      [mechanics.kind, mechanics.applies[0], mechanics.targetsPerCostStep],
      ["buff", { condition, duration: { rounds: 600 } }, 1],
      id,
    );
    assert.deepEqual(conditions.get(condition).modifiers, [{ to: "checks", abilities: [ability], mode: "advantage" }]);
  }
  assert.deepEqual(spells.get("enhance-ability").mechanics.temporary, { dice: "2d6" });
  assert.equal(spells.get("enhance-ability-owls-wisdom").mechanics.temporary, undefined);
}
console.log("ruleset 0.85.0 ability-narrowed attacks and checks regression checks passed");

// 0.86.0 (Capability API 1.187): weapons that know what they hit.
{
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const attack = (id) => magic.get(id).item.attack;
  assert.deepEqual(attack("mace-of-smiting").against, [{ is: { types: ["construct"] }, toHit: 2 }]);
  assert.deepEqual(attack("mace-of-smiting").slay, [
    { when: "critical", is: { types: ["construct"] }, healthAtMost: 25 },
  ]);
  assert.deepEqual(
    { ...attack("mace-of-disruption").slay[0], saved: undefined },
    {
      is: { types: ["fiend", "undead"] },
      healthAtMost: 25,
      save: { save: "wis_save", difficulty: 15 },
      saved: undefined,
    },
  );
  for (const id of ["giant-slayer-greataxe", "giant-slayer-handaxe"])
    assert.deepEqual(attack(id).onHit, [
      { condition: "prone", atLeast: 1, save: { save: "str_save", difficulty: 15 }, targetIs: { types: ["giant"] } },
    ]);
  assert.equal(attack("sword-of-life-stealing-rapier").plus[0].tempHp, true);
  assert.deepEqual(attack("dwarven-thrower").range, { normal: 20, long: 60 });
  assert.deepEqual(
    attack("dwarven-thrower").plus.map((clause) => [clause.dice, clause.blow]),
    [
      ["1d8", "ranged"],
      ["2d8", "ranged"],
    ],
  );
  for (const id of ["nine-lives-stealer-greatsword", "nine-lives-stealer-shortsword"]) {
    // Found with 1d8 + 1 charges.
    assert.deepEqual([magic.get(id).item.charges, magic.get(id).item.stack], [{ max: 9, rolled: "1d8+1" }, 1], id);
    assert.equal(attack(id).slay[0].charges, 1, id);
  }
  const unbeheaded = { types: ["ooze"], tags: ["headless", "legendary"] };
  assert.deepEqual(attack("vorpal-sword-scimitar").slay, [
    { when: "critical", not: unbeheaded, immuneTo: ["slashing"] },
  ]);
  assert.deepEqual(attack("vorpal-sword-scimitar").plus, [
    { dice: "6d8", type: "slashing", when: "critical", targetIs: unbeheaded },
  ]);
  const tags = (id) => creatures.get(id).creature.tags ?? [];
  assert.ok(tags("hydra").includes("headless") && tags("swarm-of-rats").includes("headless"));
  assert.ok(tags("adult-red-dragon").includes("legendary") && !tags("young-red-dragon").includes("legendary"));
  assert.ok(!tags("ogre").includes("headless"));
}
console.log("ruleset 0.86.0 weapon slay regression checks passed");

// 0.87.0 (Capability API 1.189): wounds, sworn enemies, monster attacks by ability.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const creatures = read("creatures");
  const magic = read("magic_items");
  const action = (creature, id) => creatures.get(creature).creature.actions.find((one) => one.id === id);
  // Printed bonuses: an ogre's greatclub +6 (2 + Str 4), a goblin's scimitar +4 (2 + Dex 2), a bat's
  // bite +0 (nearer Str's -2 than Dex's +4), a goblin's shortbow +4 (Dex), a lich's Paralyzing Touch a spell attack.
  assert.equal(action("ogre", "greatclub").ability, "str");
  assert.equal(action("goblin", "scimitar").ability, "dex");
  assert.equal(action("goblin", "shortbow").ability, "dex");
  assert.equal(action("bat", "bite").ability, "str");
  assert.equal(action("lich", "paralyzing_touch").ability, undefined);
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(
    [conditions.get("wounded").harms, conditions.get("wounded").stacks],
    [{ at: "turn-start", dice: "1d4", type: "necrotic", healedOnlyByRest: true }, 20],
  );
  assert.equal(conditions.get("sworn_enemy").onePerSource, true);
  assert.deepEqual(magic.get("sword-of-wounding-rapier").item.attack.onHit, [
    {
      condition: "wounded",
      atLeast: 1,
      saveEnds: { save: "con_save", difficulty: 15, at: "turn-start" },
      oncePerTurn: true,
    },
  ]);
  const oathbow = magic.get("oathbow").item;
  assert.deepEqual(oathbow.attack.against, [
    { marked: "sworn_enemy", mode: "advantage", ignoresCover: true, ignoresLongRange: true },
  ]);
  assert.deepEqual(oathbow.attack.plus, [{ dice: "3d6", type: "piercing", marked: "sworn_enemy" }]);
  assert.deepEqual([oathbow.use.free, oathbow.use.charges, oathbow.charges.max, oathbow.stack], [true, 1, 1, 1]);
}
console.log("ruleset 0.87.0 wounds, sworn enemies and monster ability regression checks passed");

// 0.88.0 (Capability API 1.190): the javelin of lightning's bolt, a weapon mode of its own.
{
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const javelin = magic.get("javelin-of-lightning").item;
  assert.deepEqual(javelin.attack.range, { normal: 30, long: 120 });
  assert.deepEqual(javelin.attack.modes, [
    {
      id: "bolt",
      label: "Lightning bolt",
      range: { normal: 120 },
      plus: [{ dice: "4d6", type: "lightning" }],
      line: { dice: "4d6", type: "lightning", save: { save: "dex_save", difficulty: 13, onSuccess: "half" } },
      charges: 1,
    },
  ]);
  assert.deepEqual([javelin.charges.max, javelin.charges.recharge.rests, javelin.stack], [1, ["long"], 1]);
  assert.equal(javelin.attack.plus, undefined);
}
console.log("ruleset 0.88.0 javelin of lightning regression checks passed");

// 0.89.0 (Capability API 1.191): heals that fail, wards by kind, a least ability, saves against actions.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const magic = read("magic_items");
  const creatures = read("creatures");
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("chill_touch_withered").effects, ["cannot-heal"]);
  assert.deepEqual(
    spells.get("chill-touch").mechanics.applies.map((one) => one.condition),
    ["chill_touch_withered", "chill_touch"],
  );
  assert.equal(spells.get("chill-touch").mechanics.applies[0].targetIs, undefined, "every target is withered");
  const ward = conditions.get("protected_from_evil_good");
  assert.deepEqual(ward.conditionImmunitiesFrom, [
    {
      conditions: [
        "charmed",
        "charmed_by_person",
        "charmed_by_creature",
        "dominated",
        "frightened",
        // And possessed.
        "possessed",
        "antipathy_frightened",
        "antipathy_repelled",
      ],
      from: { types: ["aberration", "celestial", "elemental", "fey", "fiend", "undead"] },
    },
  ]);
  assert.equal(ward.modifiers[1].against.conditions.length, 7); // possessed among them
  assert.deepEqual(spells.get("hideous-laughter").mechanics.targetTypes, { abilityAtLeast: { int: 5 } });
  // Dragon scale mail names every breath and fear a dragon has, and no other action.
  const named = magic.get("dragon-scale-mail").item.worn.modifiers.find((one) => one.to === "saves").against.actions;
  const dragonly = new Set();
  for (const entry of creatures.values())
    if (entry.creature.type === "dragon")
      for (const action of entry.creature.actions)
        if (/breath|frightful/u.test(action.id)) dragonly.add(action.recharge?.group ?? action.id);
  assert.deepEqual([...dragonly].sort(), [...named].sort());
}
console.log("ruleset 0.89.0 heal wards regression checks passed");

// 0.90.0 (Capability API 1.192): vorpal through resistance, disruption's fear, the oathbow's other weapons.
{
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  for (const [id, entry] of magic)
    if (id.startsWith("vorpal-sword")) assert.equal(entry.item.attack.ignoresResistance, true, id);
  assert.deepEqual(magic.get("mace-of-disruption").item.attack.slay[0].saved, [
    { condition: "frightened", duration: { rounds: 1, of: "source" } },
  ]);
  assert.deepEqual(magic.get("oathbow").item.attack.othersWhileMarked, {
    condition: "sworn_enemy",
    mode: "disadvantage",
  });
}
console.log("ruleset 0.90.0 weapon rider regression checks passed");

// 0.91.0 (Capability API 1.193): first aid, treating wounds, hit points only a rest gives back.
{
  const contests = new Map(parsedAsset.combat.contests.map((one) => [one.id, one]));
  assert.deepEqual(
    parsedAsset.combat.checks.find((check) => check.id === "medicine"),
    {
      id: "medicine",
      label: "Medicine",
      value: { skillMod: "medicine" },
    },
  );
  const { $comment: _aid, ...aid } = contests.get("first_aid");
  assert.deepEqual(aid, {
    id: "first_aid",
    label: "Stabilize (first aid)",
    budget: "action",
    attacker: { checks: ["medicine"] },
    difficulty: 10,
    targets: "any",
    targetDying: true,
    onWin: { stabilizes: true },
  });
  const { $comment: _treat, ...treat } = contests.get("treat_wounds");
  assert.deepEqual(treat, {
    id: "treat_wounds",
    label: "Treat wounds",
    budget: "action",
    attacker: { checks: ["medicine"] },
    difficulty: 15,
    targets: "any",
    targetHolds: "wounded",
    onWin: { ends: [{ condition: "wounded", on: "target" }] },
  });
  const wounded = parsedAsset.combat.conditions.find((one) => one.condition === "wounded");
  assert.equal(wounded.harms.healedOnlyByRest, true);
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  for (const [id, entry] of magic)
    if (id.startsWith("sword-of-wounding")) assert.equal(entry.item.attack.healedOnlyByRest, true, id);
}
console.log("ruleset 0.91.0 medicine regression checks passed");

// 0.92.0 (Capability API 1.194): creatures fill their size's cells.
{
  assert.deepEqual(
    parsedAsset.combat.sizes.order.map((size) => [size.id, size.cells ?? 1]),
    [
      ["tiny", 1],
      ["small", 1],
      ["medium", 1],
      ["large", 2],
      ["huge", 3],
      ["gargantuan", 4],
    ],
  );
}
console.log("ruleset 0.92.0 footprint regression checks passed");

// 0.93.0 (Capability API 1.195): Enlarge/Reduce change size.
{
  const steps = Object.fromEntries(
    parsedAsset.combat.conditions.filter((one) => one.size).map((one) => [one.condition, one.size.steps]),
  );
  assert.deepEqual(steps, { enlarged: 1, reduced: -1, duergar_enlarged: 1 });
  const footed = structuredClone(parsedAsset);
  for (const size of footed.combat.sizes.order) delete size.cells;
}
console.log("ruleset 0.93.0 size change regression checks passed");

// 0.94.0 (Capability API 1.196 and 1.197): Sleep, Color Spray and the Power Words by hit points left;
// the duergar's Enlarge on itself, throwing its dice twice.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry.mechanics]),
  );
  assert.deepEqual(spells.get("sleep").healthPool, { dice: "5d8" });
  assert.deepEqual(spells.get("sleep").perCostStep, { dice: "2d8" });
  assert.deepEqual(spells.get("sleep").targetTypes, { not: { types: ["undead"] }, notImmuneTo: ["charmed", "slept"] });
  assert.equal(spells.get("sleep").applies[0].condition, "slept");
  assert.deepEqual(spells.get("color-spray").healthPool, { dice: "6d10" });
  assert.equal(spells.get("power-word-stun").healthAtMost, 150);
  assert.equal(spells.get("power-word-kill").healthAtMost, 100);
  assert.equal(spells.get("power-word-kill").kills, true);
  const fey = parsedAsset.combat.levels.find((level) => level.derived === "save_adv_charmed");
  assert.deepEqual(fey.conditionImmunities, ["slept"]);
  const enlarged = parsedAsset.combat.conditions.find((one) => one.condition === "duergar_enlarged");
  assert.deepEqual(enlarged.size, { steps: 1 });
  assert.deepEqual(enlarged.modifiers[0], { to: "damage", attacks: "weapon", ability: "str", diceTimes: 2 });
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const duergar = creatures.find((entry) => entry.id === "duergar").creature;
  assert.deepEqual(duergar.actions[0], {
    id: "enlarge",
    name: "Enlarge",
    budget: "action",
    self: true,
    applies: [{ condition: "duergar_enlarged", duration: { rounds: 10 } }],
    uses: { per: "encounter", count: 1 },
    // "the duergar magically increases in size" (1.262).
    qualities: ["magical"],
  });
  assert.deepEqual(
    duergar.traits.map((one) => one.name),
    // Its Invisibility an action from 0.166.0.
    ["Duergar Resilience", "Sunlight Sensitivity"],
  );
}
console.log("ruleset 0.94.0 health gate and dice regression checks passed");

// 0.95.0 (Capability API 1.198): Wall of Thorns slashes at its triggers, piercing as it appears.
{
  const thorns = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (entry) => entry.id === "wall-of-thorns",
  ).mechanics;
  assert.equal(thorns.damageType, "piercing");
  assert.equal(thorns.zone.damageType, "slashing");
  assert.deepEqual(thorns.perCostStep, { dice: "1d8" });
}
console.log("ruleset 0.95.0 zone damage type regression checks passed");

// 0.96.0 (Capability API 1.199): Sleep and Color Spray pass over the unconscious, Color Spray the unseeing.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry.mechanics]),
  );
  const out = ["unconscious", "asleep", "slept"];
  assert.deepEqual(spells.get("sleep").healthPoolSkips, { conditions: out });
  assert.deepEqual(spells.get("color-spray").healthPoolSkips, { conditions: out, unseeing: true });
}
console.log("ruleset 0.96.0 pool skip regression checks passed");

// 0.97.0 (Capability API 1.200): Wall of Ice in sections, broken into frigid air.
{
  const ice = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (entry) => entry.id === "wall-of-ice",
  ).mechanics;
  assert.deepEqual(ice.zone.sections, {
    every: 10,
    health: 30,
    defense: 12,
    vulnerable: ["fire"],
    broken: {
      triggers: ["enter"],
      amount: { dice: "5d6" },
      damageType: "cold",
      save: "con_save",
      onSave: "half",
      perCostStep: { dice: "1d6" },
    },
  });
  assert.deepEqual(ice.perCostStep, { dice: "2d6" });
  assert.equal(ice.area.ring, 20);
}
console.log("ruleset 0.97.0 wall section regression checks passed");

// 0.98.0 (Capability API 1.201): Greater Restoration moves exhaustion and unseals; frigid air upcasts.
{
  const restoration = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (entry) => entry.id === "greater-restoration",
  ).mechanics;
  assert.deepEqual(restoration.tracks, [{ track: "exhaustion", by: -1 }]);
  assert.equal(restoration.unseals, true);
  assert.equal(restoration.ends.count, 1);
  const scroll = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.find(
    (entry) => entry.id === "spell-scroll-greater-restoration",
  ).item.use;
  assert.deepEqual([scroll.tracks, scroll.unseals], [restoration.tracks, true]);
}
console.log("ruleset 0.98.0 track cure regression checks passed");

// 0.99.0 (Capability API 1.202): conditions that end with another put on with them.
{
  const catalog = (name) => JSON.parse(shippedCatalogSources.get(`catalogs/${name}.json`));
  const pattern = catalog("spells").entries.find((entry) => entry.id === "hypnotic-pattern").mechanics.applies;
  assert.deepEqual(
    pattern.map((one) => [one.condition, one.endsWith]),
    [
      ["hypnotized", undefined],
      ["incapacitated", "hypnotized"],
    ],
  );
  assert.ok(
    catalog("spells")
      .entries.find((entry) => entry.id === "greater-restoration")
      .mechanics.ends.conditions.includes("hypnotized"),
  );
  const holders = catalog("creatures")
    .entries.filter((entry) =>
      (entry.creature.actions ?? []).some((action) =>
        (action.applies ?? []).some((one) => one.condition === "restrained" && one.endsWith === "grappled"),
      ),
    )
    .map((entry) => entry.id);
  // The marilith, otyugh, tyrannosaurus, shambling mound and water elemental too, the rug of smothering and
  // the chain devil's animated chain.
  assert.equal(holders.length, 23);
  assert.ok(holders.includes("giant-frog") && holders.includes("roper") && holders.includes("otyugh"));
  const rage = catalog("features").entries.find((entry) => entry.id === "barbarian-rage").mechanics.applies;
  assert.ok(rage.filter((one) => one.condition !== "raging").every((one) => one.endsWith === "raging"));
}
console.log("ruleset 0.99.0 linked ending regression checks passed");

// 0.100.0 (Capability API 1.203): Life Drain and the clay golem's Slam lower the maximum.
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json"));
  const lowers = Object.fromEntries(
    creatures.entries.flatMap((entry) =>
      (entry.creature.actions ?? [])
        .filter((action) => action.reducesMax)
        .map((action) => [`${entry.id}/${action.id}`, action.reducesMax]),
    ),
  );
  assert.deepEqual(lowers, {
    "clay-golem/slam": { save: "con_save", difficulty: 15, lasting: true },
    "specter/life_drain": { save: "con_save", difficulty: 10 },
    "wight/life_drain": { save: "con_save", difficulty: 13 },
    "wraith/life_drain": { save: "con_save", difficulty: 14 },
    // With no save of their own (1.235).
    "succubusincubus/draining_kiss": {},
    "vampire/bite": { damageType: "necrotic", heals: true },
    "vampire/legendary_bite": { damageType: "necrotic", heals: true },
    // And in bat form.
    "vampire-bat-form/bite": { damageType: "necrotic", heals: true },
    "vampire-bat-form/legendary_bite": { damageType: "necrotic", heals: true },
    "vampire-spawn/bite": { damageType: "necrotic", heals: true },
  });
}
console.log("ruleset 0.100.0 reduces max regression checks passed");

// 0.101.0 (Capability API 1.204): Greater Restoration does one of its cures.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json"));
  const items = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json"));
  assert.equal(spells.entries.find((entry) => entry.id === "greater-restoration").mechanics.cureOneOf, true);
  assert.equal(items.entries.find((entry) => entry.id === "spell-scroll-greater-restoration").item.use.cureOneOf, true);
}
console.log("ruleset 0.101.0 cure one-of regression checks passed");

// 0.102.0 (Capability API 1.235): vampire Bite, Draining Kiss and Harm.
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json"));
  const action = (creature, id) =>
    creatures.entries.find((entry) => entry.id === creature).creature.actions.find((one) => one.id === id);
  assert.deepEqual(action("vampire", "bite").targetHolds, {
    conditions: ["incapacitated", "restrained"],
    // And one it has charmed, "one willing creature".
    fromSelf: ["grappled", "charmed_by_creature"],
  });
  // The succubus's Charm dominates, and the Kiss reaches either side.
  assert.deepEqual(action("succubusincubus", "draining_kiss").targetHolds, { fromSelf: ["charmed", "dominated"] });
  assert.equal(action("succubusincubus", "draining_kiss").targets, "any");
  const harm = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (entry) => entry.id === "harm",
  ).mechanics;
  assert.deepEqual([harm.reducesMax, harm.leavesAtLeast], [{ onFailedSave: true }, 1]);
}
console.log("ruleset 0.102.0 drain regression checks passed");

// 0.103.0 (Capability API 1.236): Dispel Evil and Good's special functions and Banishment.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const spell = (id) => spells.find((entry) => entry.id === id);
  const planar = ["celestial", "elemental", "fey", "fiend", "undead"];
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "dispel_evil_good").actions, [
    "spells/dispel-evil-and-good-break-enchantment",
    "spells/dispel-evil-and-good-dismissal",
  ]);
  const breaks = spell("dispel-evil-and-good-break-enchantment");
  assert.deepEqual(breaks.mechanics.ends.from, { types: planar });
  assert.equal(breaks.mechanics.endsCondition, "dispel_evil_good");
  assert.equal(breaks.filters.kind, "special function");
  assert.deepEqual([breaks.filters.classes, breaks.filters.class_ids], [[], []]);
  const dismissal = spell("dispel-evil-and-good-dismissal").mechanics;
  assert.deepEqual(
    [dismissal.attackRoll, dismissal.save, dismissal.targetTypes, dismissal.dismisses, dismissal.endsCondition],
    [true, { save: "cha_save", onSuccess: "negates" }, { is: { types: planar } }, true, "dispel_evil_good"],
  );
  assert.equal(dismissal.cost, undefined);
  const banishment = spell("banishment").mechanics;
  assert.deepEqual(banishment.dismisses, {
    while: "banished",
    gone: { types: ["celestial", "elemental", "fey", "fiend"] },
  });
  assert.deepEqual(banishment.applies, [{ condition: "banished", duration: { rounds: 10 } }]);
  assert.equal(banishment.targetsPerCostStep, 1);
  const items = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  assert.deepEqual(
    items.find((entry) => entry.id === "spell-scroll-banishment").item.use.dismisses,
    banishment.dismisses,
  );
  assert.ok(!items.some((entry) => entry.id.startsWith("spell-scroll-dispel-evil-and-good-")));
}
console.log("ruleset 0.103.0 dismissal regression checks passed");

// 0.104.0 (Capability API 1.237): Foresight can't be surprised; Feral Instinct rages through surprise.
{
  const foresight = parsedAsset.combat.conditions.find((one) => one.condition === "foresight");
  assert.equal(foresight.cannotBeSurprised, true);
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.equal(
    features.find((entry) => entry.id === "barbarian-feral-instinct").mechanics.ignoresSurpriseWith,
    "features/barbarian-rage",
  );
}
console.log("ruleset 0.104.0 surprise regression checks passed");

// 0.105.0 (Capability API 1.238): Thief's Reflexes, a second first-round turn.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(features.find((entry) => entry.id === "thief-thiefs-reflexes").mechanics, {
    kind: "utility",
    extraFirstTurn: { initiative: -10, unlessSurprised: true },
  });
}
console.log("ruleset 0.105.0 extra first turn regression checks passed");

// 0.106.0 (Capability API 1.239): Berserker Frenzy.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const rage = features.find((entry) => entry.id === "barbarian-rage").mechanics;
  const frenzy = features.find((entry) => entry.id === "path-of-the-berserker-frenzy").mechanics;
  assert.equal(frenzy.usesOf, "Rage");
  assert.deepEqual(
    [frenzy.kind, frenzy.targets, frenzy.budget, frenzy.usableWhen],
    [rage.kind, rage.targets, rage.budget, rage.usableWhen],
  );
  assert.deepEqual(
    frenzy.applies,
    rage.applies.map((one) => ({ ...one, condition: one.condition.replace("raging_damage_", "frenzied_") })),
  );
  // Five, with Mindless Rage (1.277 allows six).
  assert.ok(frenzy.applies.length <= 6);
  for (const bonus of [2, 3, 4]) {
    const raging = parsedAsset.combat.conditions.find((one) => one.condition === `raging_damage_${bonus}`);
    assert.deepEqual(
      parsedAsset.combat.conditions.find((one) => one.condition === `frenzied_${bonus}`),
      {
        condition: `frenzied_${bonus}`,
        modifiers: raging.modifiers,
        grants: { budget: "bonus", attacks: true, melee: true },
        onEnd: { tracks: [{ track: "exhaustion", by: 1 }] },
      },
    );
  }
}
console.log("ruleset 0.106.0 frenzy regression checks passed");

// 0.107.0 (Capability API 1.240): initiative is a Dexterity check; Feral Instinct rolls it twice.
{
  assert.equal(parsedAsset.combat.initiative.checkAbility, "dex");
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.equal(features.find((entry) => entry.id === "barbarian-feral-instinct").mechanics.initiativeMode, "advantage");
}
console.log("ruleset 0.107.0 initiative mode regression checks passed");

// 0.108.0 (Capability API 1.241): Divine Smite and Stunning Strike answer their holder's own weapon hit.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const own = { on: "hit", by: "self", weapon: true, blow: "melee", at: "target" };
  const smite = features.find((entry) => entry.id === "paladin-divine-smite").mechanics;
  assert.deepEqual(smite.reaction, own);
  assert.equal(smite.addsToBlow, true);
  assert.deepEqual([smite.amount, smite.perCostStep, smite.perCostStepsMax], [{ dice: "2d8" }, { dice: "1d8" }, 3]);
  assert.deepEqual(smite.plus, [{ dice: "1d8", type: "radiant", targetIs: { types: ["fiend", "undead"] } }]);
  const stun = features.find((entry) => entry.id === "monk-stunning-strike").mechanics;
  assert.deepEqual([stun.reaction, stun.usesOf, stun.free], [own, "Ki", true]);
  assert.deepEqual(stun.applies, [{ condition: "stunned", duration: { rounds: 1, of: "source" } }]);
  assert.equal(features.find((entry) => entry.id === "paladin-improved-divine-smite").rows[0].values.smite_extra, 1);
  assert.deepEqual(parsedAsset.combat.levels.find((level) => level.derived === "smite_extra").modifiers, [
    { to: "damage", attacks: "weapon", blow: "melee", dice: "1d8", damageType: "radiant" },
  ]);
}
console.log("ruleset 0.108.0 own hit regression checks passed");

// 0.109.0 (Capability API 1.242): Martial Arts, Flurry of Blows and Ki-Empowered Strikes.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const byId = (id) => features.find((entry) => entry.id === id);
  const arts = byId("monk-martial-arts");
  // 0.111.0: the Unarmed Strike is every sheet's (combat.attacks always), not a Martial Arts row.
  assert.equal(arts.rows.length, 1);
  const [rule] = arts.mechanics.attackRows;
  assert.deepEqual(rule.die.table, [
    [1, 4],
    [5, 6],
    [11, 8],
    [17, 10],
  ]);
  assert.deepEqual(
    [rule.abilities, rule.when],
    [["str", "dex"], { value: { derived: "martial_arts_hindered" }, atLeast: 0 }],
  );
  // Every monk weapon's row, as the bonus strike reads them.
  assert.deepEqual(rule.names, arts.mechanics.grantsStrike.afterAttack.names);
  assert.ok(rule.names.includes("Quarterstaff") && rule.names.includes("Shortsword"));
  assert.deepEqual(arts.mechanics.grantsStrike.names, ["Unarmed Strike"]);
  assert.ok(arts.mechanics.grantsStrike.afterAttack.names.includes("Quarterstaff"));
  assert.ok(!arts.mechanics.grantsStrike.afterAttack.names.includes("Greatclub"));
  const flurry = byId("monk-ki-flurry-of-blows");
  assert.deepEqual(
    [flurry.mechanics.usesOf, flurry.mechanics.afterAttack, flurry.mechanics.gives, flurry.mechanics.grantsStrike],
    ["Ki", true, [{ budget: "flurry", count: 2 }], { budget: "flurry", names: ["Unarmed Strike"] }],
  );
  assert.deepEqual(byId("monk-ki-empowered-strikes").mechanics.attackRows, [
    { names: ["Unarmed Strike"], qualities: ["magical"] },
  ]);
  assert.deepEqual(
    parsedAsset.combat.economy.budgets.find((budget) => budget.id === "flurry"),
    { id: "flurry", label: "Flurry of Blows", per: "turn", count: 0 },
  );
}
console.log("ruleset 0.109.0 martial arts regression checks passed");

// 0.111.0 (Capability API 1.244): every sheet's Unarmed Strike, and Martial Arts on held monk weapons.
{
  assert.deepEqual(parsedAsset.combat.attacks[0].always, [
    {
      name: "Unarmed Strike",
      ability: "str",
      proficient: true,
      bonus: 0,
      damage: "1",
      damage_type: "bludgeoning",
      reach: 5,
    },
  ]);
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const arts = features.find((entry) => entry.id === "monk-martial-arts").mechanics;
  const monk = { tags: ["simple", "melee"], notTags: ["two_handed", "heavy"] };
  const wielding = { only: { names: ["Shortsword"], ...monk } };
  assert.deepEqual([arts.attackRows[0].items, arts.attackRows[0].wielding], [monk, wielding]);
  assert.deepEqual(
    [arts.grantsStrike.when, arts.grantsStrike.wielding],
    [{ value: { derived: "martial_arts_hindered" }, atLeast: 0 }, wielding],
  );
}
console.log("ruleset 0.111.0 held weapons regression checks passed");

// 0.112.0 (Capability API 1.245): Quivering Palm, its two endings, and Hurl Through Hell.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const byId = (id) => features.find((entry) => entry.id === id);
  const palm = byId("way-of-the-open-hand-quivering-palm");
  assert.deepEqual(palm.mechanics, {
    kind: "debuff",
    free: true,
    usesOf: "Ki",
    usesSpent: 3,
    reaction: { on: "hit", by: "self", names: ["Unarmed Strike"], at: "target" },
    // A day (1.482 clocks reach 14400 rounds), and the monk's level in days (1.663).
    applies: [{ condition: "quivering", duration: "until-dispelled", lastsDays: { field: "level_monk" } }],
  });
  const end = byId("way-of-the-open-hand-quivering-palm-end-the-vibrations");
  assert.deepEqual(end.mechanics, {
    kind: "attack",
    budget: "action",
    targets: "enemy",
    targetHolds: { fromSelf: ["quivering"] },
    amount: { dice: "10d10" },
    damageType: "necrotic",
    save: { save: "con_save", onSuccess: "none" },
    dropsOnFailedSave: true,
    ends: { conditions: ["quivering"] },
  });
  const harmless = byId("way-of-the-open-hand-quivering-palm-end-harmlessly");
  assert.deepEqual(harmless.mechanics, {
    kind: "utility",
    free: true,
    targets: "enemy",
    targetHolds: { fromSelf: ["quivering"] },
    ends: { conditions: ["quivering"] },
  });
  // Both endings are Open Hand features at the palm's level, read with the Monk row's Ki save DC.
  for (const one of [end, harmless]) assert.deepEqual(one.rows[0].values.class_id, palm.rows[0].values.class_id);
  assert.equal(end.rows[0].values.level, palm.rows[0].values.level);
  const hurl = byId("the-fiend-hurl-through-hell");
  assert.deepEqual(hurl.mechanics, {
    kind: "debuff",
    free: true,
    reaction: { on: "hit", by: "self", at: "target" },
    applies: [{ condition: "hurled", duration: { rounds: 1, of: "source" } }],
    dismisses: { while: "hurled" },
  });
  assert.ok(
    hurl.rows.some((row) => row.list === "counters" && row.values.max === 1 && row.values.recharge === "long"),
    "once per long rest",
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("quivering"), { condition: "quivering", onePerSource: true });
  assert.deepEqual(conditions.get("hurled").onEnd, {
    harm: { dice: "10d10", type: "psychic", unless: { types: ["fiend"] } },
  });
}
console.log("ruleset 0.112.0 quivering palm regression checks passed");

// 0.113.0 (Capability API 1.246): Martial Arts' bonus strike follows held monk weapons by their tags.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const arts = features.find((entry) => entry.id === "monk-martial-arts").mechanics;
  assert.deepEqual(arts.grantsStrike.afterAttack.items, {
    tags: ["simple", "melee"],
    notTags: ["two_handed", "heavy"],
  });
  assert.ok(arts.grantsStrike.afterAttack.names.includes("Shortsword"));
}
console.log("ruleset 0.113.0 after-attack items regression checks passed");

// 0.114.0 (Capability API 1.247): Reckless Attack and Brutal Critical.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const byId = (id) => features.find((entry) => entry.id === id);
  assert.deepEqual(byId("barbarian-reckless-attack").mechanics, {
    kind: "buff",
    targets: "self",
    free: true,
    beforeAttack: true,
    applies: [
      { condition: "reckless", duration: { rounds: 1 } },
      { condition: "exposed", duration: { rounds: 1, at: "turn-start" } },
    ],
  });
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("reckless").modifiers, [
    { to: "attacks", mode: "advantage", ability: "str", attacks: "weapon", blow: "melee" },
  ]);
  assert.deepEqual(conditions.get("exposed").effects, ["attacks-against-advantage"]);
  const brutal = byId("barbarian-brutal-critical").rows[0];
  assert.equal(brutal.values.brutal_dice, 1);
  assert.deepEqual(brutal.scaled.brutal_dice.table, [
    [9, 1],
    [13, 2],
    [17, 3],
  ]);
  assert.deepEqual(
    parsedAsset.combat.levels.filter((level) => level.derived === "brutal_dice"),
    // A fourth step, for the half-orc's Savage Attacks beside Brutal Critical's three.
    [1, 2, 3, 4].map((step) => ({
      derived: "brutal_dice",
      at: step,
      // Labelled.
      modifiers: [
        {
          to: "damage",
          criticalDice: 1,
          attacks: "weapon",
          blow: "melee",
          label: "one more weapon die on a melee critical",
        },
      ],
    })),
  );
}
console.log("ruleset 0.114.0 reckless attack regression checks passed");

// 0.115.0 (Capability API 1.248): Open Hand Technique on Flurry of Blows hits, one effect per hit.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const byId = (id) => features.find((entry) => entry.id === id);
  const id = "way-of-the-open-hand-open-hand-technique";
  const onFlurry = { on: "hit", by: "self", budget: "flurry", at: "target", oneOf: "open-hand" };
  assert.deepEqual(byId(id).mechanics, {
    kind: "debuff",
    free: true,
    reaction: onFlurry,
    save: { save: "dex_save", onSuccess: "none" },
    applies: [{ condition: "prone", duration: "instant" }],
  });
  assert.deepEqual(byId(`${id}-push`).mechanics, {
    kind: "debuff",
    free: true,
    reaction: onFlurry,
    save: { save: "str_save", onSuccess: "none" },
    push: 15,
  });
  assert.deepEqual(byId(`${id}-no-reactions`).mechanics, {
    kind: "debuff",
    free: true,
    reaction: onFlurry,
    applies: [{ condition: "open_hand_shaken", duration: { rounds: 1, of: "source" } }],
  });
  // Each pick is a Monk row, so the Ki save DC reads it.
  for (const one of [id, `${id}-push`, `${id}-no-reactions`]) assert.equal(byId(one).rows[0].values.class, "Monk", one);
  const shaken = parsedAsset.combat.conditions.find((entry) => entry.condition === "open_hand_shaken");
  assert.deepEqual(shaken.effects, ["cannot-react"]);
}
console.log("ruleset 0.115.0 open hand regression checks passed");

// 0.116.0 (Capability API 1.249): dice held back for a roll that falls short, and features spent on a
// failed roll by themselves.
{
  const entries = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const features = entries("features");
  const spells = entries("spells");
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  for (const sides of [6, 8, 10, 12])
    assert.deepEqual(
      conditions.get(`bardic_inspiration_d${sides}`).modifiers,
      ["attacks", "saves", "checks"].map((to) => ({ to, dice: `1d${sides}`, rescue: true })),
    );
  assert.deepEqual(conditions.get("guidance_die").modifiers, [{ to: "checks", dice: "1d4", rescue: true }]);
  assert.deepEqual(conditions.get("resistance_die").modifiers, [{ to: "saves", dice: "1d4", rescue: true }]);
  const bardic = features.get("bard-bardic-inspiration").mechanics;
  assert.deepEqual(
    [bardic.budget, bardic.range, bardic.targets, bardic.applies.map((one) => [one.condition, one.when])],
    [
      "bonus",
      60,
      "ally",
      [
        ["bardic_inspiration_d6", { value: { field: "level_bard" }, atMost: 4 }],
        ["bardic_inspiration_d8", { value: { field: "level_bard" }, atLeast: 5, atMost: 9 }],
        ["bardic_inspiration_d10", { value: { field: "level_bard" }, atLeast: 10, atMost: 14 }],
        ["bardic_inspiration_d12", { value: { field: "level_bard" }, atLeast: 15 }],
      ],
    ],
  );
  assert.equal(bardic.applies[0].duration.rounds, 100);
  assert.deepEqual(spells.get("guidance").mechanics.applies, [{ condition: "guidance_die", duration: { rounds: 10 } }]);
  assert.deepEqual(spells.get("resistance").mechanics.applies, [
    { condition: "resistance_die", duration: { rounds: 10 } },
  ]);
  const rescue = (id) => features.get(id).mechanics.rescue;
  assert.deepEqual(rescue("fighter-indomitable"), { roll: "saves", by: "reroll" });
  assert.deepEqual(
    [rescue("monk-diamond-soul"), features.get("monk-diamond-soul").mechanics.usesOf],
    [{ roll: "saves", by: "reroll" }, "Ki"],
  );
  assert.deepEqual(rescue("rogue-stroke-of-luck"), { roll: "attacks", by: "success" });
  assert.deepEqual(
    [rescue("rogue-stroke-of-luck-ability-check"), features.get("rogue-stroke-of-luck-ability-check").mechanics.usesOf],
    [{ roll: "checks", by: "twenty" }, "Stroke of Luck"], // a d20 of 20
  );
  assert.ok(
    features
      .get("rogue-stroke-of-luck")
      .rows.some((row) => row.list === "counters" && row.values.max === 1 && row.values.recharge === "short"),
  );
}
console.log("ruleset 0.116.0 rescue regression checks passed");

// 0.117.0 (Capability API 1.250): Cutting Words takes the bard's die off an attack roll that hit, and
// Evasion turns a Dexterity half save into nothing or half.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  // The 0.124.0 checks add its hearing, its charm immunity and its checks and damage.
  const { needs, targetTypes, ...cutting } = features.get("college-of-lore-cutting-words").mechanics;
  const { also, ...lowers } = cutting.lowersRoll;
  assert.deepEqual(
    { ...cutting, lowersRoll: lowers },
    {
      kind: "debuff",
      budget: "reaction",
      usesOf: "Bardic Inspiration",
      reaction: { on: "hit", for: "any", within: 60, seesSource: true },
      lowersRoll: {
        die: {
          from: { field: "level_bard" },
          table: [
            [1, 6],
            [5, 8],
            [10, 10],
            [15, 12],
          ],
        },
      },
    },
  );
  for (const id of ["rogue-evasion", "monk-evasion", "hunter-superior-hunters-defense-evasion"])
    assert.equal(features.get(id).rows[0].values.evasion, 1, id);
  assert.equal(features.get("hunter-superior-hunters-defense-evasion").exclusive, "hunter_superior_hunters_defense");
  assert.equal(features.get("hunter-superior-hunters-defense").rows[0].values.evasion, undefined);
  assert.deepEqual(
    parsedAsset.combat.levels.filter((level) => level.derived === "evasion"),
    [{ derived: "evasion", at: 1, evasion: ["dex_save"] }],
  );
}
console.log("ruleset 0.117.0 cutting words and evasion regression checks passed");

// 0.118.0 (Capability API 1.251): Lay on Hands heals as many points as its user picks from the pool.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const lay = features.get("paladin-lay-on-hands");
  assert.deepEqual(lay.mechanics, {
    kind: "heal",
    targets: "ally",
    range: 0,
    amount: { flat: 1 },
    usesChosen: true,
    targetTypes: { not: { types: ["undead", "construct"] } },
  });
  assert.ok(lay.rows.some((row) => row.list === "counters" && row.values.name === "Lay on Hands"));
  const cure = features.get("paladin-lay-on-hands-neutralize-poison");
  assert.deepEqual(
    [cure.mechanics.usesOf, cure.mechanics.usesSpent, cure.mechanics.ends],
    ["Lay on Hands", 5, { conditions: ["disease", "poisoned"], count: 1 }], // one disease too since 0.125.0
  );
  assert.ok(cure.rows.every((row) => row.list !== "counters"));
}
console.log("ruleset 0.118.0 lay on hands regression checks passed");

// 0.119.0 (Capability API 1.252): Font of Magic turns slots into sorcery points and points into slots.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.equal(features.get("sorcerer-font-of-magic").mechanics, undefined);
  assert.deepEqual(features.get("sorcerer-font-of-magic-convert-slot").mechanics, {
    kind: "buff",
    targets: "self",
    budget: "bonus",
    cost: [{ pool: "slots_1", amount: 1 }],
    perCostStep: { flat: 1 },
    restore: { pool: "Sorcery Points", amount: { flat: 1 } },
  });
  for (const [level, cost] of [
    [1, 2],
    [2, 3],
    [3, 5],
    [4, 6],
    [5, 7],
  ]) {
    const slot = features.get(`sorcerer-font-of-magic-create-slot-${level}`);
    assert.deepEqual(
      [slot.mechanics.usesOf, slot.mechanics.usesSpent, slot.mechanics.budget, slot.mechanics.restore],
      ["Sorcery Points", cost, "bonus", { pool: `slots_${level}`, amount: { flat: 1 }, overMax: true }],
    );
    assert.ok(slot.rows.every((row) => row.list !== "counters"));
  }
  assert.equal(features.get("sorcerer-font-of-magic-create-slot-6"), undefined);
}
console.log("ruleset 0.119.0 font of magic regression checks passed");

// 0.120.0 (Capability API 1.253): Metamagic, chosen with a spell as it is cast.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const options = [...features.values()].filter((entry) => entry.filters.kind === "metamagic");
  assert.deepEqual(
    options.map((entry) => [
      entry.label,
      entry.mechanics?.usesSpent ?? (entry.mechanics?.usesSpentByLevel ? "level" : 1),
    ]),
    [
      ["Metamagic: Careful Spell", 1],
      ["Metamagic: Distant Spell", 1],
      ["Metamagic: Empowered Spell", 1],
      ["Metamagic: Extended Spell", 1],
      ["Metamagic: Heightened Spell", 3],
      ["Metamagic: Quickened Spell", 2],
      ["Metamagic: Subtle Spell", 1],
      ["Metamagic: Twinned Spell", "level"],
    ],
  );
  for (const entry of options) {
    assert.equal(entry.mechanics?.kind, "utility");
    assert.equal(entry.mechanics?.usesOf, "Sorcery Points");
    assert.deepEqual(entry.mechanics?.alters.catalogs, ["spells"]);
  }
  const alters = (id) => features.get(`metamagic-${id}-spell`).mechanics.alters;
  assert.deepEqual(alters("careful").spares, { derived: "metamagic_creatures" });
  assert.deepEqual(
    [alters("empowered").rerolls, alters("empowered").joins],
    [{ derived: "metamagic_creatures" }, true],
  );
  assert.deepEqual(alters("distant").range, { times: 2, touch: 30 });
  assert.equal(alters("extended").lasts, 2);
  assert.equal(alters("heightened").heightens, true);
  assert.deepEqual(alters("quickened").budget, { from: "action", to: "bonus" });
  assert.deepEqual(alters("subtle").drops, ["verbal", "somatic"]);
  assert.equal(alters("twinned").twins, true);
  assert.deepEqual(
    ["sorcerer-metamagic", "sorcerer-metamagic-10", "sorcerer-metamagic-17"].map((id) => [
      features.get(id).filters.level,
      features.get(id).grants.entries.choose,
    ]),
    [3, 10, 17].map((level) => [
      level,
      [{ catalog: "features", count: level === 3 ? 2 : 1, filters: { kind: "metamagic" } }],
    ]),
  );
  assert.deepEqual(
    parsedAsset.sheet.builder.steps.find((step) => step.id === "metamagic"),
    { id: "metamagic", label: "Metamagic", kind: "choices", catalog: "features" },
  );
  assert.deepEqual(parsedAsset.sheet.derived.find((one) => one.id === "metamagic_creatures").of, [
    { const: 1 },
    { abilityMod: "cha" },
  ]);
}
console.log("ruleset 0.120.0 metamagic regression checks passed");

// 0.121.0 (Capability API 1.254): Careful Spell's picks and Empowered Spell over every damage die need
// no new key; the package needs that Engine. Acid Arrow's later damage is a turn-end condition.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const arrow = spells.get("acid-arrow").mechanics;
  assert.deepEqual(
    [arrow.amount, arrow.perCostStep, arrow.applies],
    [
      { dice: "4d4" },
      { dice: "1d4" },
      [{ condition: "acid_arrow", duration: { rounds: 1 }, harmsPerCostStep: { dice: "1d4" } }],
    ],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "acid_arrow").harms, {
    at: "turn-end",
    dice: "2d4",
    type: "acid",
  });
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "acid_arrow"));
  assert.deepEqual(
    ["flame-strike", "ice-storm", "meteor-swarm"].map((id) => [
      spells.get(id).mechanics.damageType,
      spells.get(id).mechanics.plus,
    ]),
    [
      ["fire", [{ dice: "4d6", type: "radiant" }]],
      ["bludgeoning", [{ dice: "4d6", type: "cold" }]],
      ["fire", [{ dice: "20d6", type: "bludgeoning" }]],
    ],
  );
}
console.log("ruleset 0.121.0 careful picks regression checks passed");

// 0.122.0 (Capability API 1.255): Acid Arrow's half on a miss and its later damage per higher slot.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const arrow = spells.get("acid-arrow").mechanics;
  assert.deepEqual([arrow.halfOnMiss, arrow.applies[0].harmsPerCostStep], [true, { dice: "1d4" }]);
}
console.log("ruleset 0.122.0 half on a miss regression checks passed");

// 0.123.0 (Capability API 1.256): Bardic Inspiration on another, one die at a time; Stroke of Luck's
// check as a 20; Peerless Skill's and Dark One's Own Luck's own dice.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const mechanics = (id) => features.get(id).mechanics;
  assert.equal(mechanics("bard-bardic-inspiration").notSelf, true);
  assert.deepEqual(
    parsedAsset.combat.conditions
      .filter((one) => one.condition.startsWith("bardic_inspiration_d"))
      .map((one) => one.oneAtATime),
    ["bardic_inspiration", "bardic_inspiration", "bardic_inspiration", "bardic_inspiration"],
  );
  assert.deepEqual(mechanics("rogue-stroke-of-luck-ability-check").rescue, { roll: "checks", by: "twenty" });
  assert.deepEqual(mechanics("college-of-lore-peerless-skill"), {
    kind: "utility",
    free: true,
    targets: "self",
    usesOf: "Bardic Inspiration",
    rescue: {
      roll: "checks",
      by: "die",
      die: {
        from: { field: "level_bard" },
        table: [
          [1, 6],
          [5, 8],
          [10, 10],
          [15, 12],
        ],
      },
    },
  });
  assert.deepEqual(
    [mechanics("the-fiend-dark-ones-own-luck").rescue, mechanics("the-fiend-dark-ones-own-luck-ability-check").rescue],
    [
      { roll: "saves", by: "die", dice: "1d10" },
      { roll: "checks", by: "die", dice: "1d10" },
    ],
  );
  assert.equal(mechanics("the-fiend-dark-ones-own-luck-ability-check").usesOf, "Dark One's Own Luck");
}
console.log("ruleset 0.123.0 own rescue regression checks passed");

// 0.124.0 (Capability API 1.257): Cutting Words off checks and damage too, and its immunity; a scroll's
// half on a miss.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const words = features.get("college-of-lore-cutting-words").mechanics;
  assert.deepEqual(
    [words.lowersRoll.also, words.needs, words.targetTypes],
    [["checks", "damage"], ["hearing"], { notImmuneTo: ["charmed"] }],
  );
  const scroll = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.find(
    (entry) => entry.id === "spell-scroll-acid-arrow",
  );
  assert.equal(scroll.item.use.halfOnMiss, true);
}
console.log("ruleset 0.124.0 cutting words on checks regression checks passed");

// 0.125.0 (Capability API 1.258): diseases, a kind of condition, and Contagion's saves counted three
// either way.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("blinding_sickness").lacks, ["sight"]);
  assert.equal(conditions.get("flesh_rot").vulnerable.length, parsedAsset.combat.damageTypes.length);
  assert.ok(read("magic_items").get("spell-scroll-contagion-slimy-doom").item.use.applies[0].saveEnds.failures);
  const creatures = read("creatures");
  for (const [id, difficulty, condition] of [
    ["giant-rat-diseased", 10, "giant_rat_disease"],
    ["death-dog", 12, "death_dog_disease"],
    ["otyugh", 15, "otyugh_disease"],
  ]) {
    const bite = creatures.get(id).creature.actions.find((action) => action.id === "bite");
    assert.deepEqual(
      [bite.save, bite.applies],
      [{ save: "con_save", difficulty, onSuccess: "none" }, [{ condition, duration: "instant" }]],
      id,
    );
    assert.deepEqual(conditions.get(condition).kinds, ["disease"], id);
  }
  assert.deepEqual(conditions.get("otyugh_disease").effects, conditions.get("poisoned").effects);
  assert.deepEqual(spells.get("heal").mechanics.ends.conditions, ["blinded", "deafened", "disease"]);
  // And the diseases already held are held off while it is worn (1.477).
  assert.deepEqual(read("magic_items").get("periapt-of-health").item.worn, {
    conditionImmunities: ["disease"],
    suppresses: ["disease"],
  });
  assert.deepEqual(
    parsedAsset.combat.levels.find((level) => level.derived === "disease_immune"),
    { derived: "disease_immune", at: 1, conditionImmunities: ["disease"] },
  );
  const features = read("features");
  for (const id of ["paladin-divine-health", "monk-purity-of-body", "circle-of-the-land-natures-ward"])
    assert.equal(features.get(id).rows.find((row) => row.list === "defenses")?.values.disease_immune, 1, id);
}
console.log("ruleset 0.125.0 diseases regression checks passed");

// 0.126.0 (Capability API 1.259): the ring of evasion, a rescue on a worn item's use paid with a charge.
{
  const ring = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.find(
    (entry) => entry.id === "ring-of-evasion",
  ).item;
  assert.deepEqual(
    [ring.charges, ring.stack, ring.slots, ring.use],
    [
      { max: 3, recharge: { rests: ["long"], amount: { dice: "1d3" } } },
      1,
      { worn: 1 },
      {
        kind: "buff",
        targets: "self",
        free: true,
        charges: 1,
        rescue: { roll: "saves", by: "success", saves: ["dex_save"], budget: "reaction" },
      },
    ],
  );
}
console.log("ruleset 0.126.0 ring of evasion regression checks passed");

// 0.127.0 (Capability API 1.260): a disease's daily loss at each long rest, and mummy rot.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("giant_rat_disease").onRest, {
    rests: ["long"],
    lowersMax: { dice: "1d6" },
    lasting: true,
  });
  assert.deepEqual(conditions.get("death_dog_disease").onRest.save, { save: "con_save", difficulty: 12 });
  assert.deepEqual(conditions.get("otyugh_disease").onRest.save, { save: "con_save", difficulty: 15, cures: true });
  assert.deepEqual(conditions.get("mummy_rot"), {
    condition: "mummy_rot",
    effects: ["cannot-heal"],
    kinds: ["curse"],
    onRest: { rests: ["long"], lowersMax: { dice: "3d6" }, lasting: true },
  });
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const creatures = read("creatures");
  for (const [id, difficulty] of [
    ["mummy", 12],
    ["mummy-lord", 16],
  ]) {
    const fist = creatures.get(id).creature.actions.find((action) => action.id === "rotting_fist");
    assert.deepEqual(
      [fist.save, fist.applies],
      [{ save: "con_save", difficulty, onSuccess: "none" }, [{ condition: "mummy_rot", duration: "instant" }]],
      id,
    );
  }
  const spells = read("spells");
  assert.deepEqual(spells.get("remove-curse").mechanics.ends, { conditions: ["curse"] });
  assert.ok(spells.get("greater-restoration").mechanics.ends.conditions.includes("curse"));
}
console.log("ruleset 0.127.0 diseases between fights regression checks passed");

// 0.128.0 (Capability API 1.261): disease stages.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  for (const id of ["slimy_doom", "contagion_slimy_doom"])
    assert.deepEqual(
      conditions.get(id).onDamaged,
      { applies: [{ condition: "stunned", duration: { rounds: 1 } }] },
      id,
    );
  assert.deepEqual(conditions.get("giant_rat_disease").effects, ["cannot-heal-nonmagical"]);
  for (const id of ["death_dog_disease", "otyugh_disease"])
    assert.equal(conditions.get(id).onRest.restoredWhenCured, true);
  assert.equal(conditions.get("giant_rat_disease").onRest.restoredWhenCured, undefined);
  assert.equal(conditions.get("mummy_rot").onRest.restoredWhenCured, undefined);
  assert.deepEqual(conditions.get("aboleth_disease_onset"), {
    condition: "aboleth_disease_onset",
    kinds: ["disease"],
    expires: { becomes: "aboleth_disease" },
  });
  assert.deepEqual(conditions.get("aboleth_disease"), {
    condition: "aboleth_disease",
    effects: ["cannot-heal"],
    kinds: ["disease"],
    curedOnlyBy: { minLevel: 6 },
    // Only away from water (1.478).
    whileOffTerrain: ["water"],
  });
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const tentacle = read("creatures")
    .get("aboleth")
    .creature.actions.find((action) => action.id === "tentacle");
  assert.deepEqual(
    [tentacle.save, tentacle.applies],
    [
      { save: "con_save", difficulty: 14, onSuccess: "none" },
      [{ condition: "aboleth_disease_onset", duration: { rounds: 10 } }],
    ],
  );
  const spells = read("spells");
  for (const id of ["cure-wounds", "healing-word", "heal", "mass-heal", "prayer-of-healing", "regenerate"])
    assert.deepEqual(spells.get(id).mechanics.qualities, ["magical"], id);
  assert.equal(read("features").get("paladin-lay-on-hands").mechanics.qualities, undefined);
  const items = read("magic_items");
  for (const id of ["potion-of-healing", "potion-of-supreme-healing", "spell-scroll-cure-wounds", "spell-scroll-heal"])
    assert.deepEqual(items.get(id).item.use.qualities, ["magical"], id);
  assert.equal(read("equipment").get("healers-kit").item.use.qualities, undefined);
}
console.log("ruleset 0.128.0 disease stages regression checks passed");

// 0.129.0 (Capability API 1.262): a stat block's own qualities.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const action = (creature, id) => creatures.get(creature).actions.find((one) => one.id === id);
  const magical = [...creatures.values()].flatMap((one) =>
    one.actions.filter((each) => each.qualities?.includes("magical")),
  );
  // Eight more: the creatures that magically teleport.
  // And three legendary actions: Heal Self, Shimmering Shield and the kraken's Lightning Storm.
  // And Channel Negative Energy, and Whirlwind of Sand.
  // And the ten Change Shape actions.
  // And Arcane Hand's three, and the darkmantle's Darkness Aura, the stone golem's Slow and the
  // lamia's Intoxicating Touch, the sea hag's Death Glare, and the nightmare's
  // Ethereal Stride and the phase spider's Ethereal Jaunt, and the androsphinx's three roars.
  // And the Feather Token's whip, and the Dancing Sword's four swords.
  // And the night hag's and succubus's Etherealness and the oni's two Change Shapes.
  // And the mummies' glares, the vampire's charm (in both shapes) and the lich's gaze.
  assert.equal(magical.length, 70);
  for (const [creature, id] of [
    ["unicorn", "healing_touch"],
    ["aboleth", "enslave"],
    ["harpy", "luring_song"],
    ["cockatrice", "bite"],
  ])
    assert.deepEqual(action(creature, id).qualities, ["magical"], `${creature} ${id}`);
  // Another's magic is not the action's own: the bearded devil's glaive closes with "magical healing".
  // A glaive it holds, tagged held.
  assert.deepEqual(action("bearded-devil", "glaive").qualities, ["held"]);
  assert.equal(action("giant-rat-diseased", "bite").qualities, undefined);
  // Its damage is no magic weapon's.
  assert.equal(action("cockatrice", "bite").damage.qualities, undefined);
}
console.log("ruleset 0.129.0 magic monster actions regression checks passed");

// 0.130.0 (Capability API 1.263): auras, and conditions kept on all fight.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const features = read("features");
  assert.deepEqual(features.get("paladin-aura-of-protection").mechanics.keepsOn, [
    "aura_of_protection",
    "aura_of_protection_wide",
    "aura_of_protection_far",
  ]);
  assert.deepEqual(features.get("oath-of-devotion-purity-of-spirit").mechanics.keepsOn, ["protected_from_evil_good"]);
  assert.deepEqual(features.get("oath-of-devotion-holy-nimbus").mechanics.applies, [
    { condition: "holy_nimbus", duration: { rounds: 10 } },
  ]);
  // Every bonus and range opens on exactly one code: the bonus, plus 10 at 18th level.
  const opens = new Map();
  for (const id of ["aura_of_protection", "aura_of_protection_wide", "aura_of_protection_far"])
    for (const aura of conditions.get(id).auras)
      for (let code = 1; code <= 15; code += 1)
        if ((aura.when.atLeast ?? -Infinity) <= code && code <= (aura.when.atMost ?? Infinity))
          opens.set(code, [...(opens.get(code) ?? []), [aura.distance, aura.conditions[0]]]);
  for (const bonus of [1, 2, 3, 4, 5]) {
    assert.deepEqual(opens.get(bonus), [[10, `aura_protection_${bonus}`]], `near ${bonus}`);
    assert.deepEqual(opens.get(bonus + 10), [[30, `aura_protection_${bonus}`]], `far ${bonus}`);
  }
  assert.equal(opens.size, 10);
  assert.deepEqual(
    conditions.get("aura_of_courage").auras.map((aura) => [aura.distance, aura.when]),
    [
      [10, { value: { field: "level_paladin" }, atMost: 17 }],
      [30, { value: { field: "level_paladin" }, atLeast: 18 }],
    ],
  );
  assert.deepEqual(conditions.get("holy_nimbus_light").harms, { at: "turn-start", flat: 10, type: "radiant" });
  assert.deepEqual(read("creatures").get("balor").creature.keepsOn, ["balor_fire_aura", "magic_resistance"]);
}
console.log("ruleset 0.130.0 auras regression checks passed");

// 0.131.0 (Capability API 1.264): conditions that decide their holder's turn, a save spent an action on.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const features = read("features");
  const confusion = {
    table: {
      dice: "1d10",
      rows: [
        { atMost: 1, does: "wander" },
        { atMost: 6, does: "nothing" },
        { atMost: 8, does: "strike" },
        { atMost: 10, does: "normal" },
      ],
    },
  };
  assert.deepEqual(conditions.get("turned"), {
    condition: "turned",
    effects: ["cannot-react"],
    behavior: { only: ["move", "dash", "escape"], onlyWhenStuck: ["dodge"], moves: "away", keepsOut: 30 },
    endsWhen: ["damaged"],
  });
  assert.deepEqual(conditions.get("fear_cone_fleeing").behavior, conditions.get("turned").behavior);
  // fear_fleeing's drops are checked with 0.133.0.
  assert.deepEqual(conditions.get("commanded_approach").behavior, { only: ["move"], moves: "toward" });
  assert.deepEqual(conditions.get("commanded_flee").behavior, { only: ["move", "dash"], moves: "away" });
  assert.deepEqual(conditions.get("commanded_halt").behavior, { only: [] });
  for (const id of ["confused", "mindfire", "contagion_mindfire"]) {
    assert.deepEqual(conditions.get(id).behavior, confusion, id);
    assert.ok(conditions.get(id).effects.includes("cannot-react"), id);
  }
  assert.deepEqual(conditions.get("dancing").effects, [
    "speed-zero",
    "own-attacks-disadvantage",
    "attacks-against-advantage",
  ]);
  assert.deepEqual(
    Object.fromEntries(
      ["command-approach", "command-flee", "command-grovel", "command-halt"].map((id) => [
        id,
        spells.get(id).mechanics.applies.map((one) => one.condition),
      ]),
    ),
    {
      "command-approach": ["commanded_approach"],
      "command-flee": ["commanded_flee"],
      "command-grovel": ["prone", "commanded_halt"],
      "command-halt": ["commanded_halt"],
    },
  );
  assert.deepEqual(spells.get("command-approach").mechanics.targetTypes, {
    not: { types: ["undead"] },
    understands: true,
  });
  assert.equal(spells.get("command-approach").mechanics.targetsPerCostStep, 1);
  assert.deepEqual(spells.get("confusion").mechanics.area, { shape: "burst", size: 10, sizePerCostStep: 5 });
  assert.deepEqual(spells.get("irresistible-dance").mechanics.applies[0].saveEnds, { save: "wis_save", at: "action" });
  assert.equal(spells.get("irresistible-dance").mechanics.save, undefined);
  assert.deepEqual(
    spells.get("fear").mechanics.applies.map((one) => one.condition),
    ["frightened", "fear_fleeing"],
  );
  for (const [id, types] of [
    ["cleric-channel-divinity-turn-undead", ["undead"]],
    ["oath-of-devotion-channel-divinity-turn-the-unholy", ["fiend", "undead"]],
  ]) {
    const mechanics = features.get(id).mechanics;
    assert.equal(mechanics.usesOf, "Channel Divinity", id);
    assert.deepEqual(mechanics.targetTypes, { is: { types } }, id);
    // Destroy Undead's destroysUpTo on Turn Undead is checked with 0.133.0.
    assert.deepEqual(
      mechanics.applies.map(({ destroysUpTo: _, ...one }) => one),
      [{ condition: "turned", duration: { rounds: 10 } }],
      id,
    );
  }
  assert.deepEqual(
    read("magic_items")
      .get("wand-of-fear")
      .item.use.applies.map((one) => one.condition),
    ["frightened", "fear_cone_fleeing"],
  );
}
console.log("ruleset 0.131.0 forced behavior regression checks passed");

// 0.132.0 (Capability API 1.265): auras that need senses, harm on the holder's turn, or ask a save.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(conditions.get("balor_fire_aura").auras, [
    { distance: 5, side: "all", harms: { dice: "3d6", type: "fire" } },
  ]);
  assert.equal(conditions.has("balor_fire"), false);
  assert.deepEqual(conditions.get("countercharming").auras[0].needs, ["hearing"]);
  assert.deepEqual(conditions.get("holy_nimbus").modifiers[0].against, {
    casts: ["spells"],
    from: { types: ["fiend", "undead"] },
  });
  assert.deepEqual(
    Object.fromEntries(
      ["pit-fiend", "gibbering-mouther", "basilisk", "medusa", "ghast", "hezrou"].map((id) => {
        const [keep] = creatures.get(id).creature.keepsOn;
        const aura = conditions.get(keep).auras[0];
        return [
          id,
          [keep, aura.distance, aura.side, aura.save.save, aura.save.difficulty, aura.save.applies[0].condition],
        ];
      }),
    ),
    {
      "pit-fiend": ["pit_fiend_fear_aura", 20, "enemies", "wis_save", 21, "frightened"],
      "gibbering-mouther": ["gibbering", 20, "all", "wis_save", 10, "gibbered"],
      basilisk: ["basilisk_gaze", 30, "enemies", "con_save", 12, "turning_to_stone"],
      medusa: ["medusa_gaze", 30, "enemies", "con_save", 14, "turning_to_stone"],
      ghast: ["ghast_stench", 5, "all", "con_save", 10, "poisoned"],
      hezrou: ["hezrou_stench", 10, "all", "con_save", 14, "poisoned"],
    },
  );
  assert.equal(conditions.get("pit_fiend_fear_aura").auras[0].save.immuneOnSuccess, true);
  assert.equal(conditions.get("basilisk_gaze").auras[0].save.seen, true);
  assert.deepEqual(conditions.get("basilisk_gaze").auras[0].save.applies[0].saveEnds.failures, {
    count: 1,
    becomes: "petrified",
  });
}
console.log("ruleset 0.132.0 aura turns regression checks passed");

// 0.133.0 (Capability API 1.266): dropping what is held, keep-out rings, saves out of sight, Destroy Undead.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const entries = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(file)).entries.map((entry) => [entry.id, entry]));
  const spells = entries("catalogs/spells.json");
  const features = entries("catalogs/features.json");
  const creatures = entries("catalogs/creatures.json");
  assert.deepEqual(conditions.get("fear_fleeing").behavior, {
    only: ["move", "dash"],
    onlyWhenStuck: "any",
    moves: "away",
    drops: { slots: ["hands"], tags: ["held"], at: "applied" },
  });
  assert.deepEqual(conditions.get("commanded_drop").behavior, {
    only: [],
    drops: { slots: ["hands"], tags: ["held"], at: "turn-start" },
  });
  for (const id of ["turned", "fear_cone_fleeing"]) assert.equal(conditions.get(id).behavior.keepsOut, 30, id);
  assert.ok(parsedAsset.items.tags.some((tag) => tag.id === "held"));
  assert.deepEqual(
    spells.get("fear").mechanics.applies.map((one) => [one.condition, one.saveEnds]),
    // The fleeing ends with the fright.
    [
      ["frightened", { save: "wis_save", at: "turn-end", unseen: true }],
      ["fear_fleeing", undefined],
    ],
  );
  assert.deepEqual(spells.get("command-drop").mechanics.applies, [
    { condition: "commanded_drop", duration: { rounds: 1 } },
  ]);
  assert.deepEqual(
    features
      .get("cleric-channel-divinity-turn-undead")
      .mechanics.applies[0].destroysUpTo.map((row) => [row.tier, row.when.value.field, row.when.atLeast]),
    [
      ["cr_1_2", "level_cleric", 5],
      ["cr_1", "level_cleric", 8],
      ["cr_2", "level_cleric", 11],
      ["cr_3", "level_cleric", 14],
      ["cr_4", "level_cleric", 17],
    ],
  );
  assert.equal(
    features.get("oath-of-devotion-channel-divinity-turn-the-unholy").mechanics.applies[0].destroysUpTo,
    undefined,
  );
  const held = (id) =>
    creatures
      .get(id)
      .creature.actions.filter((action) => action.qualities?.includes("held"))
      .map((action) => action.id);
  assert.deepEqual(held("bandit"), ["scimitar", "light_crossbow"]);
  assert.deepEqual(held("iron-golem"), []);
  assert.deepEqual(held("lizardfolk").sort(), ["heavy_club", "javelin", "spiked_shield"]);
  assert.deepEqual(held("wolf"), []);
}
console.log("ruleset 0.133.0 drops regression checks passed");

// 0.134.0 (Capability API 1.267): any one sense, targets near each other, growing areas, more uses, held shields.
{
  const entries = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(file)).entries.map((entry) => [entry.id, entry]));
  const spells = entries("catalogs/spells.json");
  const features = entries("catalogs/features.json");
  const creatures = entries("catalogs/creatures.json");
  const items = entries("catalogs/magic_items.json");
  for (const id of ["cleric-channel-divinity-turn-undead", "oath-of-devotion-channel-divinity-turn-the-unholy"]) {
    const { needs, needsAny } = features.get(id).mechanics;
    assert.deepEqual([needs, needsAny], [["sight", "hearing"], true], id);
  }
  assert.deepEqual(
    Object.fromEntries(
      ["command-approach", "command-drop", "charm-person", "hold-person", "hold-monster", "acid-splash"].map((id) => [
        id,
        [spells.get(id).mechanics.targetsWithin, spells.get(id).mechanics.targetCount],
      ]),
    ),
    {
      "command-approach": [30, 1],
      "command-drop": [30, 1],
      "charm-person": [30, 1],
      "hold-person": [30, 1],
      "hold-monster": [30, 1],
      "acid-splash": [5, 2],
    },
  );
  assert.equal(spells.get("confusion").mechanics.area.sizePerCostStep, 5);
  assert.equal(spells.get("fog-cloud").mechanics.area.sizePerCostStep, 20);
  assert.equal(items.get("spell-scroll-confusion").item.use.area.sizePerCostStep, undefined);
  assert.equal(items.get("spell-scroll-acid-splash").item.use.targetsWithin, 5);
  assert.equal(items.get("spell-scroll-command").item.use.targetsWithin, undefined);
  const wand = items.get("wand-of-fear").item;
  assert.deepEqual(
    wand.moreUses.map((more) => [
      more.label,
      more.use.charges,
      more.use.saveDifficulty,
      more.use.applies.map((one) => one.condition),
    ]),
    [
      ["Command (Flee)", 1, 15, ["commanded_flee"]],
      ["Command (Grovel)", 1, 15, ["prone", "commanded_halt"]],
    ],
  );
  assert.deepEqual(wand.use.applies[1], {
    condition: "fear_cone_fleeing",
    duration: { rounds: 10 },
    endsWith: "frightened",
  });
  assert.deepEqual(
    [...creatures.values()].filter((entry) => entry.creature.held).map((entry) => entry.id),
    ["azer", "bugbear", "duergar", "gladiator", "gnoll", "goblin", "guard", "hobgoblin", "lizardfolk"],
  );
  assert.deepEqual(creatures.get("guard").creature.held, [{ label: "Shield", tags: ["held"], defense: 2 }]);
}
console.log("ruleset 0.134.0 spread regression checks passed");

// 0.135.0 (Capability API 1.268): averting the eyes, a save failed by 5, auras by who they reach.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  for (const id of ["basilisk_gaze", "medusa_gaze"]) assert.equal(conditions.get(id).auras[0].save.avert, true, id);
  assert.deepEqual(conditions.get("medusa_gaze").auras[0].save.failedBy, {
    atLeast: 5,
    applies: [{ condition: "petrified", duration: "instant" }],
  });
  assert.equal(conditions.get("basilisk_gaze").auras[0].save.failedBy, undefined);
  const hag = conditions.get("sea_hag_horrific_appearance").auras[0];
  assert.deepEqual(
    [
      hag.distance,
      hag.side,
      hag.targetTypes,
      hag.save.difficulty,
      hag.save.seen,
      hag.save.avert,
      hag.save.applies[0].saveEnds,
      hag.save.immuneWhenEnds,
    ],
    [
      30,
      "all",
      { is: { types: ["humanoid"] } },
      11,
      true,
      true,
      { save: "wis_save", at: "turn-end", seenLean: "disadvantage" },
      true,
    ],
  );
  assert.deepEqual(conditions.get("barbed_hide").auras, [
    { distance: 5, side: "all", sourcesOf: ["grappled"], harms: { dice: "1d10", type: "piercing" } },
  ]);
  assert.deepEqual(creatures.get("sea-hag").creature.keepsOn, ["sea_hag_horrific_appearance"]);
  assert.deepEqual(creatures.get("barbed-devil").creature.keepsOn, ["barbed_hide", "magic_resistance"]);
  assert.ok(parsedAsset.combat.conditions.length > 160);
}
console.log("ruleset 0.135.0 gazes regression checks passed");

// 0.136.0 (Capability API 1.269): staffs cast at their holder's numbers, more charges for more.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  const menu = (id) => [
    // The first use is named.
    [items.get(id).use.label, items.get(id).use.charges],
    ...(items.get(id).moreUses ?? []).map((more) => [more.label, more.use.charges]),
  ];
  const sheetDc = { derived: "spell_save_dc" };
  assert.deepEqual(menu("staff-of-fire"), [
    ["Burning Hands", 1],
    ["Fireball", 3],
    ["Wall of Fire", 4],
  ]);
  assert.deepEqual(menu("staff-of-frost"), [
    ["Fog Cloud", 1],
    ["Ice Storm", 4],
    ["Wall of Ice", 4],
    ["Cone of Cold", 5],
  ]);
  assert.deepEqual(menu("staff-of-charming"), [
    ["Charm Person", 1],
    ["Command", 1],
    ["Comprehend Languages", 1],
  ]);
  assert.deepEqual(menu("wand-of-binding"), [
    ["Hold Person", 2],
    ["Hold Monster", 5],
  ]);
  // Levitate among them.
  assert.equal(menu("staff-of-power").length, 9);
  // Dispel Magic, Passwall, Plane Shift and the three free spells, Conjure Elemental and Telekinesis among them.
  assert.equal(menu("staff-of-the-magi").length, 15);
  const power = items.get("staff-of-power");
  const fireball = power.moreUses.find((more) => more.label === "Fireball").use;
  assert.deepEqual(
    [fireball.amount, fireball.sheetDifficulty, fireball.saveDifficulty],
    [{ dice: "10d6" }, sheetDc, undefined],
  );
  const ray = power.moreUses.find((more) => more.label === "Ray of Enfeeblement").use;
  assert.deepEqual(ray.toHit, { sheetBonus: { derived: "spell_attack" } });
  assert.deepEqual(items.get("staff-of-the-magi").moreUses.find((more) => more.label === "Lightning Bolt").use.amount, {
    dice: "12d6",
  });
  assert.equal(items.get("wand-of-binding").use.saveDifficulty, 17);
  assert.deepEqual(items.get("staff-of-healing").use.chargeStep, { max: 3, amount: { dice: "1d8" } });
  assert.deepEqual(items.get("wand-of-fireballs").use.chargeStep, { max: 6, amount: { dice: "1d6" } });
  assert.deepEqual(items.get("wand-of-magic-missiles").use.chargeStep, { max: 6, targets: 1 });
  assert.deepEqual(items.get("ring-of-the-ram").use.chargeStep, { max: 2, amount: { dice: "2d10" }, push: 5 });
  assert.deepEqual(items.get("staff-of-fire").charges.breaksOn, { die: 20, atMost: 1 });
  // The Staff of Power and the Magi get charges back on a 20.
  // The staffs of charming and the woodlands become a quarterstaff on a 1.
  const missile = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (entry) => entry.id === "magic-missile",
  );
  assert.equal(missile.mechanics.targetsPerCostStep, 1);
}
console.log("ruleset 0.136.0 staffs regression checks passed");

// 0.137.0 (Capability API 1.270): Antipathy/Sympathy's chosen kind, auras by kind or sight, far-off saves.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.equal(spells.has("antipathysympathy"), false);
  for (const effect of ["antipathy", "sympathy"]) {
    const mechanics = spells.get(`antipathysympathy-${effect}`).mechanics;
    assert.deepEqual(
      [mechanics.kindChoice, mechanics.applies, mechanics.save],
      [true, [{ condition: effect, duration: { rounds: 14400 } }], undefined],
    );
    const aura = conditions.get(effect).auras[0];
    assert.deepEqual(
      [aura.distance, aura.side, aura.chosenKind, aura.orSeen, aura.save.difficulty],
      [60, "all", true, true, 18],
    );
    assert.equal(aura.save.applies[effect === "antipathy" ? 0 : 1].saveEnds.beyond, 60);
  }
  assert.deepEqual(
    conditions.get("antipathy").auras[0].save.applies.map((one) => one.condition),
    ["antipathy_frightened", "antipathy_repelled"],
  );
  assert.deepEqual(conditions.get("antipathy_repelled").behavior, { moves: "away" });
  // Kept in reach.
  assert.deepEqual(conditions.get("sympathy_drawn").behavior, { moves: "toward", keepsIn: 5 });
  const tags = new Set(parsedAsset.combat.creatureTypes.tags.map((tag) => tag.id));
  for (const id of ["vampire", "red_dragon", "goblinoid", "golem", "hag"]) assert.ok(tags.has(id), id);
  assert.ok(creatures.get("adult-red-dragon").creature.tags.includes("red_dragon"));
  assert.ok(creatures.get("goblin").creature.tags.includes("goblinoid"));
  assert.ok(creatures.get("vampire").creature.tags.includes("vampire"));
  assert.equal(creatures.get("half-red-dragon-veteran").creature.tags?.includes("red_dragon") ?? false, false);
  // The scroll names its kind.
  assert.equal(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.find(
      (entry) => entry.id === "spell-scroll-antipathysympathy-antipathy",
    ).item.use.kindChoice,
    true,
  );
}
console.log("ruleset 0.137.0 kinds regression checks passed");

// 0.138.0 (Capability API 1.271): first uses named, sheet values on a use, more push, charges back.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const mod = { abilityModFromField: "spellcasting_ability" };
  for (const id of [
    "cure-wounds",
    "healing-word",
    "mass-cure-wounds",
    "mass-healing-word",
    "prayer-of-healing",
    "spiritual-weapon",
  ])
    assert.deepEqual(spells.get(id).mechanics.amountAdd, mod, id);
  for (const id of ["heal", "regenerate"]) assert.equal(spells.get(id).mechanics.amountAdd, undefined, id);
  const healing = items.get("staff-of-healing");
  assert.deepEqual([healing.use.label, healing.use.amountAdd], ["Cure Wounds", mod]);
  assert.deepEqual(
    healing.moreUses.map((more) => more.use.amountAdd),
    [undefined, mod],
  );
  // A scroll adds its reader's modifier.
  assert.deepEqual(items.get("spell-scroll-cure-wounds").use.amountAdd, mod);
  assert.equal(items.get("spell-scroll-heal").use?.amountAdd, undefined);
  assert.equal(items.get("staff-of-fire").use.label, "Burning Hands");
  assert.equal(items.get("wand-of-fear").use.label, "Cone of Fear");
  assert.equal(items.get("staff-of-swarming-insects").use.label, "Insect Plague");
  assert.deepEqual(items.get("ring-of-the-ram").use.chargeStep, { max: 2, amount: { dice: "2d10" }, push: 5 });
  assert.deepEqual(items.get("staff-of-the-magi").charges.breaksOn, {
    die: 20,
    regains: { atLeast: 20, amount: { dice: "1d12+1" } },
  });
  assert.deepEqual(items.get("staff-of-power").charges.breaksOn, {
    die: 20,
    // Becomes a +2 quarterstaff on a 1.
    atMost: 1,
    becomes: "magic_items/quarterstaff-2",
    regains: { atLeast: 20, amount: { dice: "1d8+2" } },
  });
  assert.deepEqual(items.get("staff-of-fire").charges.breaksOn, { die: 20, atMost: 1 });
}
console.log("ruleset 0.138.0 staff extras regression checks passed");

// 0.139.0 (Capability API 1.272): a staff that becomes another item on its last charge.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  for (const id of ["staff-of-charming", "staff-of-the-woodlands"])
    assert.deepEqual(items.get(id).charges.breaksOn, { die: 20, atMost: 1, becomes: "equipment/quarterstaff" }, id);
  assert.equal(items.get("staff-of-power").charges.breaksOn.becomes, "magic_items/quarterstaff-2");
  assert.deepEqual(items.get("staff-of-fire").charges.breaksOn, { die: 20, atMost: 1 });
}
console.log("ruleset 0.139.0 item becomes regression checks passed");

// 0.140.0 (Capability API 1.273): charges spent on a weapon's hit.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry.item]),
  );
  assert.deepEqual(items.get("staff-of-power").attack.spends, [
    { label: "Power Strike", charges: 1, amount: { dice: "1d6" }, type: "force", blow: "melee" },
  ]);
  const striking = items.get("staff-of-striking");
  assert.deepEqual(striking.charges, {
    max: 10,
    recharge: { rests: ["long"], amount: { dice: "1d6+4" } },
    breaksOn: { die: 20, atMost: 1, becomes: "equipment/quarterstaff" },
  });
  assert.deepEqual(striking.attack.spends[0].chargeStep, { max: 2, amount: { dice: "1d6" } });
  const withering = items.get("staff-of-withering");
  assert.deepEqual(withering.charges, { max: 3, recharge: { rests: ["long"], amount: { dice: "1d3" } } });
  assert.deepEqual(withering.attack.spends[0].onHit, [
    { condition: "withered", rounds: 600, save: { save: "con_save", difficulty: 15 } },
  ]);
  assert.ok(parsedAsset.combat.conditions.some((one) => one.condition === "withered"));
}
console.log("ruleset 0.140.0 hit spends regression checks passed");

// 0.141.0 (Capability API 1.274): numbers fixed off whoever put a condition on.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(spells.get("heroism").mechanics.applies, [
    { condition: "heroic", duration: { rounds: 10 }, value: { abilityModFromField: "spellcasting_ability" } },
  ]);
  assert.deepEqual(conditions.get("heroic").temporary, { at: "turn-start", value: true, lostWhenEnds: true });
  for (const effect of ["antipathy", "sympathy"]) {
    const save = conditions.get(effect).auras[0].save;
    assert.deepEqual([save.appliedDifficulty, save.difficulty], [true, 18], effect);
  }
  const drawn = conditions.get("sympathy").auras[0].save.applies;
  assert.deepEqual(
    drawn.map((one) => [one.condition, one.saveEnds.at, one.saveEnds.bySource, one.endsWith]),
    [
      ["sympathy_drawn", "damaged", true, "sympathy_far"],
      ["sympathy_far", "turn-end", undefined, "sympathy_drawn"],
    ],
  );
}
console.log("ruleset 0.141.0 applied values regression checks passed");

// 0.142.0 (Capability API 1.275): conditions held off rather than ended.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  // Antipathy's own fright: disadvantage in sight, its keeping away in sight or within 60 feet.
  assert.deepEqual(conditions.get("antipathy_frightened"), {
    condition: "antipathy_frightened",
    effects: ["own-attacks-disadvantage", "own-checks-disadvantage"],
    whileSourceInSight: true,
  });
  assert.deepEqual(conditions.get("antipathy_repelled"), {
    condition: "antipathy_repelled",
    effects: ["cannot-approach-source"],
    behavior: { moves: "away" },
    whileSourceInSight: true,
    orSourceWithin: 60,
  });
  assert.deepEqual(
    conditions.get("antipathy").auras[0].save.applies.map((one) => [one.condition, one.saveEnds?.beyond, one.endsWith]),
    [
      ["antipathy_frightened", 60, undefined],
      ["antipathy_repelled", undefined, "antipathy_frightened"],
    ],
  );
  // It is frightened to everything else.
  for (const holder of ["heroic", "couraged", "heroes_feast"])
    assert.deepEqual(
      ["frightened", "antipathy_frightened", "antipathy_repelled"].map((id) =>
        conditions.get(holder).conditionImmunities.includes(id),
      ),
      [true, true, true],
      holder,
    );
  assert.equal(creatures.get("zombie").creature.conditionImmunities.includes("antipathy_frightened"), false);
  const frightImmune = [...creatures.values()].filter((entry) =>
    entry.creature?.conditionImmunities?.includes("frightened"),
  );
  assert.ok(frightImmune.length > 20);
  for (const entry of frightImmune)
    assert.ok(entry.creature.conditionImmunities.includes("antipathy_repelled"), entry.id);
  assert.ok(conditions.get("countercharmed").modifiers[0].against.conditions.includes("antipathy_frightened"));
  // Calm Emotions: suppress, or indifference.
  const held = [
    "frightened",
    "antipathy_frightened",
    "antipathy_repelled",
    "fear_fleeing",
    "fear_cone_fleeing",
    // Symbol's flight from the glyph.
    "symbol_fleeing",
    "charmed",
    "charmed_by_person",
    "charmed_by_creature",
    "dominated",
    "hypnotized",
    // Geas.
    "geased",
  ];
  assert.deepEqual(conditions.get("calmed"), { condition: "calmed", suppresses: held });
  // Its source's whole side, and its endings.
  assert.deepEqual(conditions.get("calmed_indifferent"), {
    condition: "calmed_indifferent",
    effects: ["cannot-target-source-side"],
    endsWhen: ["attacked", "ally-harmed-in-sight"],
    endsWhenHarmedFrom: ["spells"],
  });
  for (const [id, condition] of [
    ["calm-emotions", "calmed"],
    ["calm-emotions-indifference", "calmed_indifferent"],
  ]) {
    const mechanics = spells.get(id).mechanics;
    assert.deepEqual(
      [
        mechanics.kind,
        mechanics.targets,
        mechanics.save,
        mechanics.targetTypes,
        mechanics.area,
        mechanics.applies,
        mechanics.concentration,
      ],
      [
        "debuff",
        "any",
        { save: "cha_save", onSuccess: "negates", alliesMayFail: true },
        { is: { types: ["humanoid"] } },
        { shape: "burst", size: 20 },
        [{ condition, duration: { rounds: 10 } }],
        true,
      ],
      id,
    );
  }
}
console.log("ruleset 0.142.0 held off regression checks passed");

// 0.143.0 (Capability API 1.276): teleports.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  // Misty Step: 30 feet to a place seen, as a bonus action. Dimension Door: 500 feet and one passenger.
  assert.deepEqual(
    [spells.get("misty-step").mechanics.teleport, spells.get("misty-step").mechanics.budget],
    [{ distance: 30, seen: true }, "bonus"],
  );
  assert.deepEqual(spells.get("dimension-door").mechanics.teleport, { distance: 500, carries: 1, carriesWithin: 5 });
  // Their scrolls are read with an action, whatever the spell's casting time.
  for (const [id, teleport] of [
    ["misty-step", { distance: 30, seen: true }],
    ["dimension-door", { distance: 500, carries: 1, carriesWithin: 5 }],
  ]) {
    const use = items.get(`spell-scroll-${id}`).item.use;
    assert.deepEqual([use.kind, use.budget, use.teleport, use.consumes], ["utility", "action", teleport, true], id);
  }
  // The Cape of the Mountebank: Dimension Door once a day.
  const cape = items.get("cape-of-the-mountebank").item;
  assert.deepEqual(cape.use, {
    kind: "utility",
    budget: "action",
    casts: "spells",
    // Its smoke.
    teleport: { distance: 500, carries: 1, carriesWithin: 5, smoke: { light: true, dispersed: true } },
    charges: 1,
  });
  assert.deepEqual(cape.charges, { max: 1, recharge: { rests: ["long"], amount: "max" } });
  // Creatures that teleport: 120 feet seen (the blink dog's 40), the unicorn a mile with three.
  const teleportOf = (id) =>
    creatures
      .get(id)
      .creature.actions.filter((action) => action.teleport)
      .map((action) => [action.teleport, action.signature?.cost, action.uses]);
  for (const id of ["balor", "marilith", "nalfeshnee"])
    assert.deepEqual(teleportOf(id), [[{ distance: 120, seen: true }, undefined, undefined]], id);
  for (const id of ["androsphinx", "gynosphinx"])
    assert.deepEqual(teleportOf(id), [[{ distance: 120, seen: true }, 2, undefined]], id);
  assert.deepEqual(teleportOf("solar"), [[{ distance: 120, seen: true }, 1, undefined]]);
  assert.deepEqual(teleportOf("blink-dog"), [[{ distance: 40, seen: true, strike: "bite" }, undefined, undefined]]);
  assert.deepEqual(teleportOf("unicorn"), [
    [
      { distance: 5280, carries: 3, carriesWithin: 5, carriesSeen: true, leaves: true },
      undefined,
      { per: "day", count: 1 },
    ],
  ]);
}
console.log("ruleset 0.143.0 teleport regression checks passed");

// 0.144.0 (Capability API 1.277): Mindless Rage, a fifth condition beside Rage's four.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const held = conditions.get("calmed").suppresses;
  assert.deepEqual(conditions.get("mindless_raging"), {
    condition: "mindless_raging",
    conditionImmunities: held,
    suppresses: held,
  });
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("path-of-the-berserker-mindless-rage").rows[1], {
    list: "defenses",
    values: { name: "Mindless Rage", mindless_rage: 1 },
  });
  const mindless = {
    condition: "mindless_raging",
    duration: { rounds: 10 },
    endsWith: "raging",
    when: { value: { derived: "mindless_rage" }, atLeast: 1 },
  };
  for (const id of ["barbarian-rage", "path-of-the-berserker-frenzy"]) {
    const applies = features.get(id).mechanics.applies;
    assert.deepEqual([applies.length, applies[1]], [5, mindless], id);
  }
  const derived = parsedAsset.sheet.derived.find((entry) => entry.id === "mindless_rage");
  assert.deepEqual(derived.of, [{ listSum: { list: "defenses", column: "mindless_rage" } }]);
}
// 0.144.0: legendary actions that only point at another action are that action, bought with points.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const bought = (id) =>
    creatures
      .get(id)
      .actions.filter((action) => action.signature)
      .map((action) => [action.id, action.signature.cost]);
  assert.deepEqual(bought("kraken"), [
    ["tentacle_attack_or_fling", 1],
    ["tentacle_attack_or_fling_fling", 1],
    ["legendary_lightning_storm", 2],
    ["ink_cloud", 3],
  ]);
  assert.deepEqual(bought("tarrasque"), [
    ["attack", 1],
    ["attack_tail", 1],
    // Its Move, and the vampire's.
    ["move", 1],
    ["chomp", 2],
    ["chomp_swallow", 2],
  ]);
  assert.deepEqual(bought("unicorn"), [
    ["legendary_hooves", 1],
    ["shimmering_shield", 2],
    ["heal_self", 3],
  ]);
  assert.deepEqual(bought("vampire"), [
    ["move", 1],
    ["legendary_unarmed_strike", 1],
    ["legendary_bite", 2],
  ]);
  const of = (creature, id) => creatures.get(creature).actions.find((action) => action.id === id);
  const { id: _a, name: _b, signature: _c, ...touch } = of("lich", "legendary_paralyzing_touch");
  const { id: _d, name: _e, ...plainTouch } = of("lich", "paralyzing_touch");
  assert.deepEqual(touch, plainTouch);
  assert.equal(of("mummy-lord", "attack_dreadful_glare").save.save, "wis_save");
  assert.deepEqual(of("unicorn", "shimmering_shield").applies, [
    { condition: "shimmering_shield", duration: { rounds: 1, of: "source" } },
  ]);
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "shimmering_shield"),
    { condition: "shimmering_shield", modifiers: [{ to: "defense", flat: 2 }] },
  );
}
console.log("ruleset 0.144.0 more applies regression checks passed");

// 0.145.0 (Capability API 1.278): Calm Emotions in full.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.equal(items.get("spell-scroll-calm-emotions").item.use.save.alliesMayFail, true);
}
console.log("ruleset 0.145.0 calm regression checks passed");

// 0.146.0 (Capability API 1.279): the unicorn leaves the fight with the allies it sees.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const unicorn = creatures.get("unicorn").creature.actions.find((action) => action.teleport);
  assert.deepEqual(unicorn.teleport, { distance: 5280, carries: 3, carriesWithin: 5, carriesSeen: true, leaves: true });
  // Only the unicorn leaves, and nothing leaves smoke: the Cape's is light, which the Engine's is not.
  const extras = [...creatures.values()].filter((entry) =>
    (entry.creature?.actions ?? []).some(
      (action) => action.teleport && (action.teleport.leaves || action.teleport.carriesSeen || action.teleport.smoke),
    ),
  );
  assert.deepEqual(
    extras.map((entry) => entry.id),
    ["unicorn"],
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  // The Cape left its smoke out until 0.153.0 brought a light one.
  assert.deepEqual(items.get("cape-of-the-mountebank").item.use.teleport.smoke, { light: true, dispersed: true });
}
console.log("ruleset 0.146.0 teleport leave regression checks passed");

// 0.147.0 (Capability API 1.280): the blink dog bites before or after its teleport.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const dog = creatures.get("blink-dog").creature;
  assert.deepEqual(
    dog.actions.find((action) => action.id === "teleport"),
    {
      id: "teleport",
      name: "Teleport",
      budget: "action",
      teleport: { distance: 40, seen: true, strike: "bite" },
      qualities: ["magical"],
      recharge: { dice: { count: 1, sides: 6 }, from: 4 },
    },
  );
  // Its trait sentence is now the strike, so it is no longer kept as text.
  assert.ok(!(dog.traits ?? []).some((one) => one.name === "Teleport"));
  // The only teleport that strikes.
  assert.deepEqual(
    [...creatures.values()]
      .filter((entry) => (entry.creature?.actions ?? []).some((action) => action.teleport?.strike))
      .map((entry) => entry.id),
    ["blink-dog"],
  );
}
console.log("ruleset 0.147.0 teleport strike regression checks passed");

// 0.148.0 (Capability API 1.281): blows that heal their maker, and the Arcane Sword that stays.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(spells.get("vampiric-touch").mechanics.drain, { share: 0.5, damageType: "necrotic" });
  assert.deepEqual(items.get("spell-scroll-vampiric-touch").item.use.drain, { share: 0.5, damageType: "necrotic" });
  assert.deepEqual(spells.get("arcane-sword").mechanics.summons, { budget: "bonus", rounds: 10, move: 20, reach: 5 });
  const aboleth = creatures.get("aboleth").creature;
  assert.deepEqual(
    aboleth.actions.find((action) => action.id === "psychic_drain"),
    {
      id: "psychic_drain",
      name: "Psychic Drain",
      budget: "action",
      autoHit: true,
      range: 10000,
      damage: { dice: "3d6", type: "psychic" },
      targetHolds: { fromSelf: ["charmed"] },
      drain: {},
      signature: { cost: 2 },
    },
  );
  assert.ok(!(aboleth.traits ?? []).some((one) => one.name === "Psychic Drain"));
  // Only these drain.
  const drainers = [
    ...[...spells.values()].filter((entry) => entry.mechanics?.drain).map((entry) => `spells/${entry.id}`),
    ...[...items.values()].filter((entry) => entry.item?.use?.drain).map((entry) => `magic_items/${entry.id}`),
    ...[...creatures.values()]
      .filter((entry) => (entry.creature?.actions ?? []).some((action) => action.drain))
      .map((entry) => `creatures/${entry.id}`),
  ];
  assert.deepEqual(drainers, ["spells/vampiric-touch", "magic_items/spell-scroll-vampiric-touch", "creatures/aboleth"]);
}
console.log("ruleset 0.148.0 drain regression checks passed");

// 0.149.0 (Capability API 1.282): Channel Negative Energy around the mummy lord, and Eyebite's picks.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const lord = creatures.get("mummy-lord").creature;
  assert.deepEqual(
    lord.actions.find((action) => action.id === "channel_negative_energy"),
    {
      id: "channel_negative_energy",
      name: "Channel Negative Energy",
      budget: "action",
      autoHit: true,
      qualities: ["magical"],
      area: { shape: "burst", size: 60, around: true, throughWalls: true },
      targetCount: 12,
      applies: [{ condition: "negative_energy", duration: { rounds: 1, of: "source" } }],
      signature: { cost: 2 },
    },
  );
  assert.ok(!(lord.traits ?? []).some((one) => one.name === "Channel Negative Energy"));
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("negative_energy").effects, ["cannot-heal"]);
  assert.deepEqual(conditions.get("eyebite_sickened").effects, ["own-attacks-disadvantage", "own-checks-disadvantage"]);
  // Eyebite: three picks, each a failed Wisdom save on a creature seen within 60 feet.
  const picks = ["eyebite", "eyebite-panicked", "eyebite-sickened"].map((id) => spells.get(id));
  assert.deepEqual(
    picks.map((entry) => [
      entry.label,
      entry.mechanics?.kind,
      entry.mechanics?.range,
      entry.mechanics?.seen,
      entry.mechanics?.save,
      entry.mechanics?.concentration,
    ]),
    [
      ["Eyebite", "debuff", 60, true, { save: "wis_save", onSuccess: "negates" }, true],
      ["Eyebite (Panicked)", "debuff", 60, true, { save: "wis_save", onSuccess: "negates" }, true],
      ["Eyebite (Sickened)", "debuff", 60, true, { save: "wis_save", onSuccess: "negates" }, true],
    ],
  );
  assert.deepEqual(
    picks.map((entry) => entry.mechanics?.applies),
    [
      [{ condition: "slept", duration: { rounds: 10 } }],
      [
        // Ending at a distance.
        { condition: "frightened", duration: { rounds: 10 }, endsAway: { beyond: 55, unseen: true } },
        { condition: "fear_fleeing", duration: { rounds: 10 }, endsWith: "frightened" },
      ],
      [{ condition: "eyebite_sickened", duration: { rounds: 10 }, saveEnds: { save: "wis_save", at: "turn-end" } }],
    ],
  );
}
console.log("ruleset 0.149.0 around regression checks passed");

// 0.150.0 (Capability API 1.283): the tarrasque's, vampire's and mummy lord's legendary moves.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  // Those that only move (Wing Attack moves after its buffet since 0.152.0).
  const moves = [...creatures].flatMap(([id, creature]) =>
    // An orc's Aggressive (0.286.0) moves on its own turn, no legendary move.
    creature.actions
      .filter((action) => action.move && !action.save && !action.move.toward)
      .map((action) => [id, action]),
  );
  assert.deepEqual(moves, [
    [
      "mummy-lord",
      {
        id: "whirlwind_of_sand",
        name: "Whirlwind of Sand",
        budget: "action",
        qualities: ["magical"],
        move: { distance: 60, untouchable: true },
        signature: { cost: 2 },
      },
    ],
    ["tarrasque", { id: "move", name: "Move", budget: "action", move: { share: 0.5 }, signature: { cost: 1 } }],
    // In bat form too.
    ...["vampire", "vampire-bat-form"].map((id) => [
      id,
      {
        id: "move",
        name: "Move",
        budget: "action",
        move: { noOpportunity: true },
        signature: { cost: 1 },
        inShape: ["own", "creatures/vampire-bat-form"],
      },
    ]),
  ]);
}
console.log("ruleset 0.150.0 legendary move regression checks passed");

// 0.151.0 (Capability API 1.284): the lich's Cantrip and the sphinxes' Cast a Spell.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const casts = [...creatures].flatMap(([id, creature]) =>
    creature.actions.filter((action) => action.casting).map((action) => [id, action]),
  );
  assert.deepEqual(casts, [
    [
      "androsphinx",
      { id: "cast_a_spell", name: "Cast a Spell", budget: "action", casting: {}, signature: { cost: 3 } },
    ],
    ["gynosphinx", { id: "cast_a_spell", name: "Cast a Spell", budget: "action", casting: {}, signature: { cost: 3 } }],
    [
      "lich",
      { id: "cantrip", name: "Cantrip", budget: "action", casting: { cantripsOnly: true }, signature: { cost: 1 } },
    ],
  ]);
  // Each has spells on its sheet to cast.
  for (const [id] of casts) assert.ok(creatures.get(id).sheet.lists.spells.length > 0, id);
}
console.log("ruleset 0.151.0 legendary cast regression checks passed");

// 0.152.0 (Capability API 1.285): the dragons' Wing Attack, a burst around them and then a flight.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const wings = [...creatures].flatMap(([id, creature]) =>
    creature.actions.filter((action) => action.id === "wing_attack").map((action) => [id, action]),
  );
  assert.equal(wings.length, 20);
  for (const [id, action] of wings) {
    const size = id.startsWith("ancient-") ? 15 : 10;
    assert.deepEqual(action.area, { shape: "burst", size, around: true }, id);
    assert.deepEqual(action.move, { share: 0.5, speed: "fly" }, id);
    assert.equal(action.range, undefined, id);
    assert.equal(action.signature.cost, 2, id);
    assert.equal(action.save.save, "dex_save", id);
    assert.ok(creatures.get(id).speeds.fly > 0, `${id} flies`);
  }
}
console.log("ruleset 0.152.0 move after regression checks passed");

// 0.153.0 (Capability API 1.286): the Cape's light smoke, and Gust of Wind blowing fog away.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = read("spells");
  const items = read("magic_items");
  const obscures = (id) => spells.get(id).mechanics.zone.obscures;
  for (const id of ["fog-cloud", "cloudkill", "incendiary-cloud"])
    assert.deepEqual(obscures(id), { dispersed: true }, id);
  assert.deepEqual(obscures("stinking-cloud"), { dispersed: { after: 1 } });
  assert.deepEqual(obscures("sleet-storm"), {});
  assert.deepEqual(obscures("darkness"), {
    pierced: ["blindsight", "tremorsense", "truesight", "devils_sight", "warlock_devils_sight"],
    darkness: true,
  });
  assert.equal(spells.get("gust-of-wind").mechanics.zone.disperses, true);
  assert.equal(items.get("spell-scroll-gust-of-wind").item.use.zone.disperses, true);
  assert.deepEqual(items.get("spell-scroll-fog-cloud").item.use.zone.obscures, { dispersed: true });
}
console.log("ruleset 0.153.0 light and wind regression checks passed");

// 0.154.0 (Capability API 1.287): real Hide, Search and passive Perception, and the Detect legendary action.
{
  const combat = parsedAsset.combat;
  assert.equal(combat.hiding.stealth, "stealth");
  assert.equal(combat.hiding.perception, "perception");
  assert.equal(combat.hiding.passive, 10);
  assert.equal(combat.hiding.lightly, 5);
  assert.deepEqual(combat.hiding.noisy, ["verbal"]);
  assert.deepEqual(
    combat.checks.filter((check) => ["stealth", "perception"].includes(check.id)).map((check) => check.value),
    [{ skillMod: "stealth" }, { skillMod: "perception" }],
  );
  assert.ok(combat.standard.includes("search"));
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  // Printed skills, or the ability modifiers.
  assert.equal(creatures.get("goblin").checks.stealth, 6);
  assert.equal(creatures.get("goblin").checks.perception, -1);
  assert.equal(creatures.get("adult-red-dragon").checks.perception, 13);
  assert.equal(creatures.get("ogre").checks.stealth, -1);
  const detects = [...creatures].flatMap(([id, creature]) =>
    creature.actions.filter((action) => action.search).map((action) => [id, action]),
  );
  assert.equal(detects.length, 21);
  for (const [id, action] of detects) {
    assert.equal(action.name, "Detect", id);
    assert.equal(action.signature.cost, 1, id);
    assert.deepEqual(Object.keys(action).sort(), ["budget", "id", "name", "search", "signature"], id);
  }
}
console.log("ruleset 0.154.0 hiding regression checks passed");

// 0.155.0 (Capability API 1.288): Ready for real, a readied spell held by concentration.
{
  assert.equal(parsedAsset.combat.readying.budget, "reaction");
  assert.equal(parsedAsset.combat.readying.concentrates, true);
  assert.ok(parsedAsset.combat.standard.includes("ready"));
}
console.log("ruleset 0.155.0 ready regression checks passed");

// 0.156.0 (Capability API 1.289): Stinking Cloud blown away after a round of wind.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  assert.deepEqual(read("spells").get("stinking-cloud").mechanics.zone.obscures, { dispersed: { after: 1 } });
  assert.deepEqual(read("magic_items").get("spell-scroll-stinking-cloud").item.use.zone.obscures, {
    dispersed: { after: 1 },
  });
}
console.log("ruleset 0.156.0 slow wind regression checks passed");

// 0.157.0 (Capability API 1.290): Stealth and Perception changes on Hide and Search, passive advantage,
// Cloak of Elvenkind's disadvantage on finding its wearer, and Pass without Trace.
{
  const read = (asset) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${asset}.json`)).entries.map((entry) => [entry.id, entry]));
  assert.equal(parsedAsset.combat.hiding.passiveMode, 5);
  const cloak = read("magic_items").get("cloak-of-elvenkind").item.worn;
  assert.deepEqual(cloak.modifiers, [{ to: "checks-taken", skills: ["perception"], mode: "disadvantage" }]);
  assert.deepEqual(cloak.skills, ["stealth"]);
  const pass = read("spells").get("pass-without-trace").mechanics;
  assert.equal(pass.kind, "buff");
  assert.deepEqual(pass.applies, [{ condition: "pass_without_trace", duration: { rounds: 600 } }]);
  assert.equal(pass.concentration, true);
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition ?? one.id, one]));
  assert.deepEqual(conditions.get("pass_without_trace").auras, [
    { distance: 30, side: "allies", self: true, conditions: ["passing_without_trace"] },
  ]);
  assert.deepEqual(conditions.get("passing_without_trace").modifiers, [
    { to: "checks", skills: ["stealth"], flat: 10 },
  ]);
}
console.log("ruleset 0.157.0 looking regression checks passed");

// 0.158.0 (Capability API 1.291): monsters' own ways of hiding and looking.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const grant = (id) => creatures.get(id).actions.find((action) => action.standard);
  assert.deepEqual(
    [grant("goblin").name, grant("goblin").budget, grant("goblin").standard],
    ["Nimble Escape", "bonus", { actions: ["disengage", "hide"] }],
  );
  assert.deepEqual(grant("spy").standard, { actions: ["dash", "disengage", "hide"] });
  assert.deepEqual(grant("shadow").standard, { actions: ["hide"], while: "obscured" });
  assert.deepEqual(creatures.get("wolf").checkModes, [{ skills: ["perception"], mode: "advantage" }]);
  assert.deepEqual(creatures.get("eagle").checkModes, [{ skills: ["perception"], mode: "advantage", sight: true }]);
  assert.deepEqual(creatures.get("ettin").checkModes, [{ skills: ["perception"], mode: "advantage" }]);
  assert.deepEqual(creatures.get("drow").checkModes, [
    { skills: ["perception"], mode: "disadvantage", sight: true, light: ["sunlight"] },
  ]);
  assert.deepEqual(creatures.get("cloaker").checkModes, [
    { skills: ["perception"], mode: "disadvantage", sight: true, light: ["bright"] },
  ]);
  assert.deepEqual(creatures.get("xorn").checkModes, [
    { skills: ["stealth"], mode: "advantage", terrain: ["mountain", "ruin", "mountains", "cave", "ruins"] },
  ]);
  assert.deepEqual(creatures.get("winter-wolf").checkModes.at(-1), {
    skills: ["stealth"],
    mode: "advantage",
    terrain: ["snow"],
  });
  assert.equal(creatures.get("black-bear").passive, 13);
  assert.equal(creatures.get("wolf").passive, undefined);
  assert.equal([...creatures.values()].filter((creature) => creature.passive !== undefined).length, 8);
}
console.log("ruleset 0.158.0 creature hiding regression checks passed");

// 0.159.0 (Capability API 1.292): own ways of hiding and finding the hidden.
{
  const entries = (path) =>
    new Map(JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry]));
  const features = entries("catalogs/features.json");
  const races = entries("catalogs/races.json");
  const creatures = entries("catalogs/creatures.json");
  const own = (entry) => entry?.mechanics?.hiding;
  assert.deepEqual(own(races.get("lightfoot")), { behindLarger: true });
  assert.equal(own(races.get("halfling")), undefined);
  assert.deepEqual(own(features.get("ranger-hide-in-plain-sight")), {
    still: 10,
    stillWhile: { holds: "camouflaged", wall: true },
  }); // the camouflage and the wall from 0.177.0
  assert.deepEqual(own(features.get("thief-supreme-sneak")), { slow: "advantage" });
  assert.deepEqual(own(features.get("rogue-blindsense")), { aware: { within: 10, lostWith: ["deafened"] } });
  assert.deepEqual(creatures.get("gelatinous-cube").creature.hiding, { starts: 15, surprises: true }); // surprising from 0.177.0
  assert.equal([...creatures.values()].filter((entry) => entry.creature.hiding).length, 1);
}
console.log("ruleset 0.159.0 own hiding regression checks passed");

// 0.160.0 (Capability API 1.293): monsters' attack rolls by light.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  assert.deepEqual(creatures.get("drow").attackModes, [{ mode: "disadvantage", light: ["sunlight"] }]);
  assert.deepEqual(creatures.get("cloaker").attackModes, [{ mode: "disadvantage", light: ["bright"] }]);
  assert.equal(creatures.get("goblin").attackModes, undefined);
  // 0.192.0: 16 Pack Tactics and 5 Blood Frenzy blocks, the kobold's beside its Sunlight Sensitivity;
  // 0.261.0 the doppelganger's Ambusher; 0.262.0 the mimic's Grappler.
  assert.equal([...creatures.values()].filter((creature) => creature.attackModes).length, 30);
}
console.log("ruleset 0.160.0 attack modes regression checks passed");

// 0.161.0 (Capability API 1.294): darkness, darkvision and light.
{
  assert.deepEqual(parsedAsset.combat.sight.darkness, {
    seeIn: ["darkvision"],
    pierced: ["truesight", "warlock_devils_sight"],
    carried: { bright: 20, dim: 20, label: "Torch" },
  });
  const lightOf = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id)?.light;
  assert.deepEqual(
    ["light_spell", "daylight_spell", "continual_flame", "fire_shield_light", "holy_nimbus"].map(lightOf),
    [
      { bright: 20, dim: 20 },
      { bright: 60, dim: 60 },
      { bright: 20, dim: 20 },
      { bright: 10, dim: 10 },
      { bright: 30, dim: 30 },
    ],
  );
  const entries = (path) =>
    new Map(JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry]));
  const spells = entries("catalogs/spells.json");
  assert.deepEqual(spells.get("light").mechanics.applies, [{ condition: "light_spell", duration: { rounds: 600 } }]);
  // From 0.164.0 Daylight is a zone at a point (1.297).
  assert.equal(spells.get("daylight").mechanics.targets, "any");
  const equipment = entries("catalogs/equipment.json");
  const magic = entries("catalogs/magic_items.json");
  assert.deepEqual(equipment.get("lamp").item.carried.light, { bright: 15, dim: 30 });
  assert.deepEqual(equipment.get("candle").item.carried.light, { bright: 5, dim: 5 });
  assert.equal(equipment.get("lantern-bullseye").item.carried, undefined);
  assert.deepEqual(magic.get("mace-of-disruption").item.worn.light, { bright: 20, dim: 20, magical: true }); // magical from 0.167.0
  const creatures = entries("catalogs/creatures.json");
  assert.deepEqual(creatures.get("fire-elemental").creature.light, { bright: 30, dim: 30 });
  // From 0.163.0 the magmin (unlit until it ignites) and the will-o'-wisp shed light too (1.296).
  assert.equal(creatures.get("magmin").creature.unlit, true);
  assert.equal([...creatures.values()].filter((entry) => entry.creature.light).length, 6);
}
console.log("ruleset 0.161.0 darkness and light regression checks passed");

// 0.162.0 (Capability API 1.295): putting a light out and lighting it again.
{
  const items = new Map(
    ["catalogs/equipment.json", "catalogs/magic_items.json"].flatMap((path) =>
      JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry.item]),
    ),
  );
  assert.deepEqual(without(items.get("lantern-hooded").toggle, "onLabel", "offLabel"), {
    label: "Lantern",
    budget: "action",
    offLight: { bright: 0, dim: 5 },
  });
  assert.deepEqual(without(items.get("gem-of-brightness").toggle, "onLabel", "offLabel"), {
    label: "Light",
    budget: "action",
  });
  assert.deepEqual(without(items.get("sun-blade").toggle, "onLabel", "offLabel"), { label: "Blade", budget: "bonus" });
  assert.deepEqual(items.get("sun-blade").worn.light, { bright: 15, dim: 15, sunlight: true, magical: true }); // sunlight from 0.166.0, magical from 0.167.0
  assert.deepEqual(items.get("flame-tongue-longsword").worn.light, { bright: 40, dim: 40, magical: true });
  assert.equal(items.get("lamp").toggle, undefined);
}
console.log("ruleset 0.162.0 light switch regression checks passed");

// 0.163.0 (Capability API 1.296): lights monsters switch, and light an item sheds switched off.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const magmin = creatures.get("magmin");
  assert.deepEqual(magmin.light, { bright: 10, dim: 10 });
  assert.equal(magmin.unlit, true);
  assert.deepEqual(
    magmin.actions.filter((action) => action.sheds !== undefined),
    [
      { id: "ignited_illumination_ignite", name: "Ignite", budget: "bonus", sheds: { bright: 10, dim: 10 } },
      { id: "ignited_illumination_extinguish", name: "Extinguish", budget: "bonus", sheds: "out" },
    ],
  );
  const wisp = creatures.get("will-o-wisp");
  assert.deepEqual(wisp.light, { bright: 20, dim: 20 });
  assert.equal(wisp.unlit, undefined);
  assert.deepEqual(
    wisp.actions
      .filter((action) => action.sheds !== undefined)
      .map((action) => [action.name, action.budget, action.sheds]),
    [5, 10, 15, 20].map((radius) => [`Light ${radius} ft.`, "bonus", { bright: radius, dim: radius }]),
  );
  const items = new Map(
    ["catalogs/equipment.json", "catalogs/magic_items.json"].flatMap((path) =>
      JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry.item]),
    ),
  );
  assert.deepEqual(items.get("lantern-of-revealing").toggle.offLight, { bright: 0, dim: 5, magical: true }); // magical from 0.167.0
  assert.equal(items.get("gem-of-brightness").toggle.offLight, undefined);
}
console.log("ruleset 0.163.0 creature light regression checks passed");

// 0.164.0 (Capability API 1.297): light from zones, magical darkness ended, light that reveals.
{
  const catalog = (path) =>
    new Map(JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry]));
  const spells = catalog("catalogs/spells.json");
  const daylight = spells.get("daylight").mechanics;
  assert.deepEqual(daylight.area, { shape: "burst", size: 120 });
  assert.deepEqual(daylight.zone.lights, { bright: 60, dim: 60 });
  assert.deepEqual(daylight.zone.dispelsDark, { upTo: 3, within: 60 });
  assert.equal(daylight.applies, undefined);
  assert.equal(spells.get("darkness").mechanics.zone.obscures.darkness, true);
  assert.ok(spells.get("darkness").mechanics.zone.obscures.pierced.includes("devils_sight"));
  const dancing = spells.get("dancing-lights").mechanics;
  assert.deepEqual(
    [dancing.zone.lights, dancing.zone.move],
    [
      { bright: 0, dim: 10 },
      { budget: "bonus", distance: 60 },
    ],
  );
  const light = spells.get("light").mechanics;
  assert.deepEqual(
    [light.targets, light.save],
    ["any", { save: "dex_save", onSuccess: "negates", alliesMayFail: true }],
  );
  const blade = spells.get("flame-blade").mechanics;
  assert.deepEqual([blade.kind, blade.budget, blade.amount], ["buff", "bonus", undefined]);
  assert.deepEqual(blade.applies, [{ condition: "flame_blade", duration: { rounds: 100 } }]);
  assert.deepEqual(spells.get("flame-blade-strike").mechanics.amount, { dice: "3d6" });
  assert.equal(spells.get("flame-blade-strike").filters.kind, "special function");
  assert.equal(spells.get("produce-flame").mechanics.range, 30);
  assert.deepEqual(spells.get("produce-flame-held").mechanics.applies[0].condition, "produce_flame");
  assert.equal(spells.get("produce-flame-hurl").mechanics.endsCondition, "produce_flame");
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("flame_blade"), {
    condition: "flame_blade",
    light: { bright: 10, dim: 10 },
    actions: ["spells/flame-blade-strike"],
  });
  assert.deepEqual(conditions.get("produce_flame").actions, ["spells/produce-flame-hurl"]);
  const bullseye = catalog("catalogs/equipment.json").get("lantern-bullseye").item.use;
  assert.deepEqual(
    [bullseye.area, bullseye.zone.anchor, bullseye.zone.turn, bullseye.zone.lights],
    [{ shape: "cone", size: 120 }, "caster", { budget: "bonus" }, { bright: 60, dim: 60 }],
  );
  assert.equal(catalog("catalogs/magic_items.json").get("lantern-of-revealing").item.carried.light.reveals, true);
  const creatures = catalog("catalogs/creatures.json");
  assert.deepEqual(
    [...creatures.values()]
      .filter((entry) => entry.creature.senses?.devils_sight)
      .map((entry) => entry.id)
      .sort(),
    // And the imp's forms.
    [
      "barbed-devil",
      "bearded-devil",
      "bone-devil",
      "chain-devil",
      "horned-devil",
      "ice-devil",
      "imp",
      "imp-rat-form",
      "imp-raven-form",
      "imp-spider-form",
      "lemure",
    ],
  );
  assert.equal(creatures.get("cloud-giant").creature.spellcasting.saveDifficulty, 15);
}
console.log("ruleset 0.164.0 zone light regression checks passed");

// Capability API 1.297: the Pact Boon and the eldritch invocations.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const kind = (wanted) => [...features.values()].filter((entry) => entry.filters?.kind === wanted);
  assert.equal(kind("invocation").length, 32);
  assert.deepEqual(
    kind("pact_boon")
      .map((entry) => entry.id)
      .sort(),
    ["pact-of-the-blade", "pact-of-the-chain", "pact-of-the-tome"],
  );
  const step = (id) => parsedAsset.sheet.builder.steps.find((each) => each.id === id);
  assert.deepEqual(
    [step("pact_boon").countFrom, step("invocations").countFrom, step("invocations").filters],
    [{ derived: "pact_boons_known" }, { derived: "invocations_known" }, { kind: "invocation" }],
  );
  const derived = new Map(parsedAsset.sheet.derived.map((entry) => [entry.id, entry]));
  assert.deepEqual(derived.get("invocations_known").table, [
    [0, 0],
    [2, 2],
    [5, 3],
    [7, 4],
    [9, 5],
    [12, 6],
    [15, 7],
    [18, 8],
  ]);
  // Every printed prerequisite is read: a warlock level, eldritch blast, a pact, or both.
  assert.deepEqual(
    Object.fromEntries(
      [
        "agonizing-blast",
        "ascendant-step",
        "book-of-ancient-secrets",
        "chains-of-carceri",
        "lifedrinker",
        "thirsting-blade",
        "devils-sight",
      ].map((id) => [id, features.get(`invocation-${id}`).offeredWhen?.derived ?? null]),
    ),
    {
      "agonizing-blast": "knows_eldritch_blast",
      "ascendant-step": "warlock_level_9",
      "book-of-ancient-secrets": "pact_tome",
      "chains-of-carceri": "chains_of_carceri_open",
      lifedrinker: "lifedrinker_open",
      "thirsting-blade": "thirsting_blade_open",
      "devils-sight": null,
    },
  );
  assert.equal(kind("invocation").filter((entry) => entry.offeredWhen).length, 21);
  assert.equal(features.get("invocation-devils-sight").rows[0].values.devils_sight, 120);
  assert.deepEqual(
    parsedAsset.combat.senses.find((sense) => sense.id === "warlock_devils_sight"),
    {
      id: "warlock_devils_sight",
      label: "Devil's Sight (invocation)",
      sheet: { derived: "devils_sight" },
    },
  );
  assert.deepEqual(features.get("invocation-beguiling-influence").grants, {
    trained: { skills: ["deception", "persuasion"] },
  });
  // At will, without a slot (and without material components where printed); once a long rest with a slot.
  const vigor = features.get("invocation-fiendish-vigor").mechanics;
  assert.deepEqual(
    [vigor.cost, vigor.targets, vigor.components, vigor.temporary],
    [undefined, "self", ["verbal", "somatic"], { dice: "1d4+4" }],
  );
  const mire = features.get("invocation-mire-the-mind");
  assert.deepEqual(
    [mire.mechanics.cost, mire.mechanics.usesOf, mire.rows[1]],
    [
      [{ pool: "slots_3", amount: 1 }],
      "Mire the Mind",
      { list: "counters", values: { name: "Mire the Mind", max: 1, recharge: "long" } },
    ],
  );
  assert.equal(kind("invocation").filter((entry) => entry.mechanics?.usesOf).length, 7);
  assert.equal(
    kind("invocation").filter((entry) => entry.mechanics && !entry.mechanics?.cost && !entry.mechanics?.amends).length,
    15,
  ); // amends, One with Shadows
  assert.deepEqual(features.get("invocation-chains-of-carceri").mechanics.targetTypes, {
    is: { types: ["celestial", "fiend", "elemental"] },
  });
  assert.equal(features.get("pact-of-the-chain").rows[1].values.name, "Find Familiar (Pact of the Chain)"); // one row
  assert.deepEqual(features.get("pact-of-the-tome").grants.entries.choose, [
    { catalog: "spells", count: 3, filters: { level: 0 } },
  ]);
  const eldritch = parsedAsset.combat.abilities.find((source) => source.list === "eldritch");
  assert.deepEqual(
    [eldritch.toHit, eldritch.saveDifficulty],
    [{ derived: "spell_attack_cha" }, { derived: "spell_save_dc_cha" }],
  );
  assert.equal(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find((entry) => entry.id === "eldritch-blast")
      .rows[0].values.eldritch_blast,
    1,
  );
}
console.log("ruleset 0.165.0 eldritch invocations regression checks passed");

// 0.166.0 (Capability API 1.298): sunlight, and a monster's own Invisibility.
{
  const catalog = (path) =>
    new Map(JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry]));
  assert.deepEqual(catalog("catalogs/magic_items.json").get("sun-blade").item.worn.light, {
    bright: 15,
    dim: 15,
    sunlight: true,
    magical: true,
  });
  const creatures = catalog("catalogs/creatures.json");
  const vanishing = [...creatures.values()]
    .filter((entry) =>
      entry.creature.actions.some((action) => action.self && action.applies?.[0]?.condition === "invisible"),
    )
    .map((entry) => entry.id)
    .sort();
  // And the imp's and quasit's forms.
  assert.deepEqual(vanishing, [
    "duergar",
    "green-hag",
    "imp",
    "imp-rat-form",
    "imp-raven-form",
    "imp-spider-form",
    "quasit",
    "quasit-bat-form",
    "quasit-centipede-form",
    "quasit-toad-form",
    "sprite",
    "will-o-wisp",
  ]);
  const of = (id) =>
    creatures.get(id).creature.actions.find((action) => action.applies?.[0]?.condition === "invisible");
  assert.deepEqual(of("sprite").applies[0].endsWhenHolder, { attacks: true, casts: ["spells"] });
  assert.deepEqual(of("imp").applies[0].endsWhenHolder, { attacks: true });
  assert.deepEqual(creatures.get("will-o-wisp").creature.lightOutWhile, ["invisible"]);
  assert.ok(!creatures.get("will-o-wisp").creature.traits.some((trait) => trait.name === "Invisibility"));
}
console.log("ruleset 0.166.0 sunlight and invisibility regression checks passed");

// 0.167.0 (Capability API 1.299): Darkness that puts out spell light, magical light, Daylight's reach.
{
  const catalog = (path) =>
    new Map(JSON.parse(shippedCatalogSources.get(path)).entries.map((entry) => [entry.id, entry]));
  const spells = catalog("catalogs/spells.json");
  assert.deepEqual(spells.get("darkness").mechanics.zone.dispelsLight, { upTo: 2 });
  assert.equal(spells.get("darkness").mechanics.zone.obscures.darkness, true);
  assert.deepEqual(spells.get("daylight").mechanics.zone.dispelsDark, { upTo: 3, within: 60 });
  const items = [...catalog("catalogs/equipment.json").values(), ...catalog("catalogs/magic_items.json").values()];
  const lit = (magical) =>
    items
      .filter((entry) =>
        [entry.item?.worn?.light, entry.item?.carried?.light].some((light) => light && !!light.magical === magical),
      )
      .map((entry) => entry.id)
      .sort();
  assert.deepEqual(lit(true), [
    "flame-tongue-greatsword",
    "flame-tongue-longsword",
    "flame-tongue-rapier",
    "flame-tongue-shortsword",
    "gem-of-brightness",
    "lantern-of-revealing",
    "mace-of-disruption",
    "sun-blade",
  ]);
  assert.deepEqual(lit(false), ["candle", "lamp", "lantern-hooded", "torch"]);
  assert.deepEqual(catalog("catalogs/magic_items.json").get("lantern-of-revealing").item.toggle.offLight, {
    bright: 0,
    dim: 5,
    magical: true,
  });
}
console.log("ruleset 0.167.0 darkness against light regression checks passed");

// 0.168.0 (Capability API 1.300): a step every second slot level, and on what a condition gives.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const strike = spells.get("flame-blade-strike").mechanics;
  assert.deepEqual(
    [strike.amount, strike.perCostStep, strike.perCostStepsEvery],
    [{ dice: "3d6" }, { dice: "1d6" }, 2],
  );
  assert.equal(spells.get("flame-blade").mechanics.perCostStep, undefined);
  const weapon = spells.get("spiritual-weapon").mechanics;
  assert.deepEqual([weapon.perCostStep, weapon.perCostStepsEvery], [{ dice: "1d8" }, 2]);
  assert.deepEqual(
    [...spells.values()]
      .filter((entry) => entry.mechanics?.perCostStepsEvery)
      .map((entry) => entry.id)
      .sort(),
    ["flame-blade-strike", "spiritual-weapon"],
  );
}
console.log("ruleset 0.168.0 every second level regression checks passed");

// 0.169.0 (Capability API 1.301): zones carried with their caster, and Dancing Lights' four lights.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(
    [...spells.values()]
      .filter((entry) => entry.mechanics?.zone?.carried)
      .map((entry) => [entry.id, entry.mechanics?.zone.carried])
      .sort(),
    [
      ["darkness", "own"],
      ["daylight", "own"],
    ],
  );
  assert.deepEqual(spells.get("dancing-lights").mechanics.area, {
    shape: "burst",
    size: 10,
    copies: 4,
    copiesWithin: 20,
  });
  assert.deepEqual(spells.get("dancing-lights").mechanics.zone.move, { budget: "bonus", distance: 60 });
}
console.log("ruleset 0.169.0 carried zones and Dancing Lights regression checks passed");

// 0.170.0 (Capability API 1.302): invocations that change eldritch blast.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(
    [...features.values()]
      .filter((entry) => entry.mechanics?.amends?.[0]?.entry === "spells/eldritch-blast")
      .map((entry) => [entry.id, entry.mechanics]),
    [
      [
        "invocation-agonizing-blast",
        { kind: "utility", amends: [{ entry: "spells/eldritch-blast", damageAdd: { abilityMod: "cha" } }] },
      ],
      ["invocation-eldritch-spear", { kind: "utility", amends: [{ entry: "spells/eldritch-blast", range: 300 }] }],
      [
        "invocation-repelling-blast",
        { kind: "utility", amends: [{ entry: "spells/eldritch-blast", push: 10, pushOptional: true }] },
      ],
    ],
  );
}
console.log("ruleset 0.170.0 eldritch blast amends regression checks passed");

// 0.171.0 (Capability API 1.303): One with Shadows.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("invocation-one-with-shadows").mechanics, {
    kind: "buff",
    budget: "action",
    targets: "self",
    usableIn: { light: ["dim", "dark"] },
    applies: [{ condition: "invisible", duration: { rounds: 600 }, endsWhenHolder: { moves: true, acts: true } }],
  });
}
console.log("ruleset 0.171.0 One with Shadows regression checks passed");

// 0.172.0 (Capability API 1.304): Chains of Carceri once a creature until a long rest.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("invocation-chains-of-carceri").mechanics.oncePerTarget, { until: "long" });
  assert.deepEqual(
    [...features.values()].filter((entry) => entry.mechanics?.oncePerTarget).map((entry) => entry.id),
    // Intimidating Presence (0.222.0) spares only a creature that saved.
    ["invocation-chains-of-carceri", "path-of-the-berserker-intimidating-presence"],
  );
}
console.log("ruleset 0.172.0 Chains of Carceri once a creature regression checks passed");

// 0.173.0 (Capability API 1.305): eldritch blast's beams, and darts and rays at one target or several.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(
    [...spells.values()]
      .filter((entry) => entry.mechanics?.targetsRepeat)
      .map((entry) => entry.id)
      .sort(),
    ["eldritch-blast", "magic-missile", "scorching-ray"],
  );
  assert.deepEqual(spells.get("eldritch-blast").mechanics.targetsScale, {
    from: { derived: "level" },
    table: [
      [1, 0],
      [5, 1],
      [11, 2],
      [17, 3],
    ],
  });
  const items = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries;
  // The scrolls of these and the wand of magic missiles carry them too (1.308).
  assert.deepEqual(
    items
      .filter((entry) => entry.item?.use?.targetsRepeat !== undefined || entry.item?.use?.targetsScale !== undefined)
      .map((entry) => entry.id)
      .sort(),
    [
      // The Robe of Stars' stars.
      "robe-of-stars",
      "spell-scroll-eldritch-blast",
      "spell-scroll-magic-missile",
      "spell-scroll-scorching-ray",
      "wand-of-magic-missiles",
    ],
  );
}
console.log("ruleset 0.173.0 beams, darts and rays regression checks passed");

// 0.174.0 (Capability API 1.306): the pact weapon, Lifedrinker and Thirsting Blade.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const blade = features.get("pact-of-the-blade").mechanics;
  assert.deepEqual(
    [
      blade.kind,
      blade.budget,
      blade.conjures.items.length,
      blade.conjures.proficient,
      blade.conjures.qualities,
      blade.conjures.binds,
    ],
    ["utility", "action", 28, true, ["magical", "magic_weapon"], { tags: ["magical", "melee"] }],
  );
  assert.ok(
    blade.conjures.items.includes("equipment/longsword") &&
      !blade.conjures.items.includes("equipment/staff") &&
      !blade.conjures.items.includes("equipment/longbow"),
  );
  assert.deepEqual(features.get("invocation-lifedrinker").mechanics.amends, [
    { entry: "features/pact-of-the-blade", damagePlus: { add: { abilityMod: "cha" }, type: "necrotic", atLeast: 1 } },
  ]);
  assert.deepEqual(features.get("invocation-thirsting-blade").mechanics.amends, [
    { entry: "features/pact-of-the-blade", strikes: 2 },
  ]);
  assert.ok(parsedAsset.combat.abilities.some((source) => source.list === "pact"));
}
console.log("ruleset 0.174.0 pact weapon regression checks passed");

// 0.175.0 (Capability API 1.307): monsters' concentration, Scare and Enlarge, the invisible stalker, Sunbeam's mote.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const vanish = (id) => creatures.get(id).creature.actions.find((one) => one.id === "invisibility");
  for (const id of ["imp", "quasit", "sprite", "duergar", "will-o-wisp"])
    assert.equal(vanish(id).concentration, true, id);
  assert.deepEqual(vanish("quasit").applies[0].endsWhenHolder, { attacks: true, uses: ["scare"] });
  assert.deepEqual(vanish("duergar").applies[0].endsWhenHolder, {
    attacks: true,
    casts: ["spells"],
    uses: ["enlarge"],
  });
  assert.deepEqual(vanish("will-o-wisp").applies[0].endsWhenHolder.uses, ["consume_life"]);
  assert.deepEqual(creatures.get("invisible-stalker").creature.keepsOn, ["invisible"]);
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(spells.get("sunbeam").mechanics.appliesSelf, [
    { condition: "sunbeam_mote", duration: { rounds: 10 } },
  ]);
  const line = spells.get("sunbeam-line").mechanics;
  assert.deepEqual(
    [line.cost, line.concentration, line.appliesSelf, line.amount],
    [undefined, undefined, undefined, { dice: "6d8" }],
  );
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "sunbeam_mote"),
    {
      condition: "sunbeam_mote",
      light: { bright: 30, dim: 30, sunlight: true },
      actions: ["spells/sunbeam-line"],
    },
  );
}
console.log("ruleset 0.175.0 concentration and mote regression checks passed");

// 0.176.0 (Capability API 1.308): thrown pact weapons, and beams, darts and rays on an item's use.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const forms = features.get("pact-of-the-blade").mechanics.conjures.items;
  assert.equal(forms.length, 28);
  for (const id of ["dagger", "handaxe", "javelin", "light-hammer", "spear", "trident"])
    assert.ok(forms.includes(`equipment/${id}`), id);
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  for (const id of [
    "spell-scroll-eldritch-blast",
    "spell-scroll-magic-missile",
    "spell-scroll-scorching-ray",
    "wand-of-magic-missiles",
  ])
    assert.equal(items.get(id).item.use.targetsRepeat, true, id);
  assert.deepEqual(
    items.get("spell-scroll-eldritch-blast").item.use.targetsScale,
    spells.get("eldritch-blast").mechanics.targetsScale,
  );
  assert.equal(items.get("spell-scroll-magic-missile").item.use.targetsScale, undefined);
}
console.log("ruleset 0.176.0 thrown pact weapons and item beams regression checks passed");

// 0.177.0 (Capability API 1.309): Hide in Plain Sight's needs, Feral Senses, the cube's surprise, the ritual.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const byName = (name) =>
    [...features.values()].find((entry) => entry.label === name || entry.rows?.[0]?.values?.name === name);
  assert.deepEqual(byName("Hide in Plain Sight").mechanics.hiding, {
    still: 10,
    stillWhile: { holds: "camouflaged", wall: true },
  });
  assert.deepEqual(byName("Feral Senses").mechanics.hiding, { unseenStrikes: true });
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(creatures.get("gelatinous-cube").creature.hiding, { starts: 15, surprises: true });
  assert.equal(features.get("pact-of-the-blade").mechanics.conjures.boundIn, "pact_weapon");
  assert.ok(parsedAsset.sheet.live.text.some((one) => one.id === "pact_weapon"));
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "camouflaged"));
}
console.log("ruleset 0.177.0 hiding needs and pact ritual regression checks passed");

// 0.178.0 (Capability API 1.310): used again while concentrating, and Eyebite's panic ending at a distance.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(spells.get("vampiric-touch").mechanics.repeats, { budget: "action" });
  assert.deepEqual(spells.get("call-lightning").mechanics.repeats, { budget: "action" });
  assert.deepEqual(spells.get("heat-metal").mechanics.repeats, { budget: "bonus", sameTargets: true });
  for (const id of ["eyebite", "eyebite-panicked", "eyebite-sickened"])
    assert.deepEqual(spells.get(id).mechanics.repeats, { budget: "action", notSaved: true, group: "eyebite" }, id); // group from 0.181.0
  assert.deepEqual(spells.get("eyebite-panicked").mechanics.applies[0].endsAway, { beyond: 55, unseen: true });
  // Telekinesis since 0.265.0, Hunter's Mark since 0.284.0.
  assert.equal([...spells.values()].filter((entry) => entry.mechanics?.repeats).length, 8);
}
console.log("ruleset 0.178.0 repeats and endsAway regression checks passed");

// 0.179.0 (Capability API 1.311): Consume Life, a scroll of Sunbeam's mote, the camouflage wearing off.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  const wisp = creatures.get("will-o-wisp").creature.actions;
  assert.deepEqual(
    wisp.find((one) => one.id === "consume_life"),
    {
      id: "consume_life",
      name: "Consume Life",
      budget: "bonus",
      range: 5,
      save: { save: "con_save", difficulty: 10, onSuccess: "negates" },
      dyingOnly: true,
      slaysOnFailedSave: true,
      healsOnSlay: { dice: "3d6" },
    },
  );
  assert.deepEqual(wisp.find((one) => one.id === "invisibility").applies[0].endsWhenHolder, {
    attacks: true,
    uses: ["consume_life"],
  });
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(items.get("spell-scroll-sunbeam").item.use.appliesSelf, [
    { condition: "sunbeam_mote", duration: { rounds: 10 } },
  ]);
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "camouflaged").endsWhenHolder, {
    moves: true,
    acts: true,
  });
  // Call Lightning's bolt: "Each creature within 5 feet of that point", not the cloud's 60 feet.
  const bolt = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (entry) => entry.id === "call-lightning",
  ).mechanics;
  assert.deepEqual([bolt.area, bolt.targetCount], [{ shape: "burst", size: 5 }, 4]);
  assert.deepEqual(items.get("spell-scroll-call-lightning").item.use.area, { shape: "burst", size: 5 });
}
console.log("ruleset 0.179.0 leftovers of 1.307 and 1.309 regression checks passed");

// 0.180.0 (Capability API 1.312): the Hammer of Thunderbolts hurled, its thunderclap and Giant's Bane.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const hammer = items.get("hammer-of-thunderbolts").item;
  assert.deepEqual(hammer.attack.modes, [
    {
      id: "hurl",
      label: "Hurled (thunderclap)",
      range: { normal: 20, long: 60 },
      charges: 1,
      aroundHit: {
        within: 30,
        save: { save: "con_save", difficulty: 17 },
        condition: "stunned",
        rounds: 1,
        of: "source",
      },
    },
  ]);
  assert.deepEqual(hammer.attack.slay, [
    { when: "critical", is: { types: ["giant"] }, save: { save: "con_save", difficulty: 17 } },
  ]);
  assert.deepEqual(
    [hammer.attack.reach, hammer.charges, hammer.stack],
    [5, { max: 5, recharge: { rests: ["long"], amount: { dice: "1d4+1" } } }, 1],
  );
}
console.log("ruleset 0.180.0 Hammer of Thunderbolts regression checks passed");

// 0.181.0 (Capability API 1.313): Maze, Expeditious Retreat, Eyebite's choices, capped scores, the hammer's binding.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const maze = spells.get("maze").mechanics;
  assert.deepEqual(
    [maze.save, maze.dismisses, maze.applies],
    [
      undefined,
      { while: "mazed", turns: true },
      [
        {
          condition: "mazed",
          duration: { rounds: 100 },
          checkEnds: { check: "intellect", difficulty: 20, passes: { tags: ["minotaur"] } },
        },
      ],
    ],
  );
  assert.deepEqual(
    parsedAsset.combat.checks.find((one) => one.id === "intellect"),
    { id: "intellect", label: "Intelligence", value: { abilityMod: "int" } },
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.ok(creatures.get("minotaur").creature.tags.includes("minotaur"));
  // Minotaur, Intelligence 6: -2.
  assert.equal(creatures.get("minotaur").creature.checks.intellect, -2);
  assert.deepEqual(
    [
      spells.get("expeditious-retreat").mechanics.takes,
      spells.get("expeditious-retreat").mechanics.applies[0].condition,
    ],
    [["dash"], "expeditious_retreat"],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "expeditious_retreat").grants, {
    budget: "bonus",
    standard: ["dash"],
  });
  for (const id of ["eyebite", "eyebite-panicked", "eyebite-sickened"])
    assert.equal(spells.get(id).mechanics.repeats.group, "eyebite");
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  const hammer = items.get("hammer-of-thunderbolts").item;
  assert.deepEqual(hammer.worn.abilities, { str: { add: 4, max: 30 } });
  assert.deepEqual(
    hammer.binds.needsWorn.map((group) => group.anyOf.length),
    [6, 1],
  );
  assert.equal(
    items.get("ioun-stone-absorption").item.worn?.abilities,
    undefined,
    "the source's absorption stone prints Fortitude's sentence",
  );
}
console.log("ruleset 0.181.0 Maze, Expeditious Retreat, Eyebite and capped scores regression checks passed");

// 0.182.0 (Capability API 1.314): Resilient Sphere.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  const sphere = spells.get("resilient-sphere").mechanics;
  assert.deepEqual(
    [sphere.save, sphere.targetsUpTo, sphere.concentration, sphere.applies],
    [
      { save: "dex_save", onSuccess: "negates" },
      "large",
      true,
      [{ condition: "resilient_sphere", duration: { rounds: 10 } }],
    ],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "resilient_sphere").sealed, {
    rolls: { budget: "action", share: 0.5 },
    lifted: { budget: "action" },
    brokenBy: ["spells/disintegrate"],
  });
}
console.log("ruleset 0.182.0 Resilient Sphere regression checks passed");

// 0.183.0 (Capability API 1.317): Legendary Resistance, and the Resilient Sphere scroll held to a size.
{
  const creatures = JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries;
  const resisting = creatures.filter((entry) => entry.creature.legendaryResistance !== undefined);
  assert.equal(resisting.length, 25);
  assert.ok(resisting.every((entry) => entry.creature.legendaryResistance === 3));
  // Exactly the ones that print it.
  assert.deepEqual(
    resisting.map((entry) => entry.id),
    creatures
      .filter((entry) => (entry.creature.traits ?? []).some((trait) => trait.name === "Legendary Resistance (3/Day)"))
      .map((entry) => entry.id),
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.equal(items.get("spell-scroll-resilient-sphere").item.use.targetsUpTo, "large");
}
console.log("ruleset 0.183.0 Legendary Resistance regression checks passed");

// 0.184.0 (Capability API 1.337): a short rest spends hit dice, one entry per pool, with Song of Rest.
{
  const short = parsedAsset.rests.find((rest) => rest.id === "short");
  const hitDice = parsedAsset.sheet.live.pools.filter((pool) => pool.group === "hit_dice").map((pool) => pool.id);
  // Every hit-dice pool, in the long rest's order, each with its own die and the Constitution modifier.
  assert.deepEqual(
    short.dice.map((entry) => entry.pool),
    hitDice,
  );
  assert.deepEqual(
    short.dice.map((entry) => entry.die),
    [{ const: 12 }, { const: 10 }, { const: 8 }, { const: 6 }, { field: "hit_die" }],
  );
  assert.ok(short.dice.every((entry) => entry.heals === "hp" && entry.add?.abilityMod === "con"));
  assert.deepEqual(short.dice[0].extra.die, { derived: "song_of_rest_die" });
  assert.ok(short.dice.slice(1).every((entry) => entry.extra === undefined));
  const song = parsedAsset.sheet.derived.find((entry) => entry.id === "song_of_rest_die");
  assert.deepEqual(song.table, [
    [0, 0],
    [2, 6],
    [9, 8],
    [13, 10],
    [17, 12],
  ]);
  assert.equal(parsedAsset.rests.find((rest) => rest.id === "long").dice, undefined);
  // The stat an item may add to the song with, which no SRD item has.
  assert.deepEqual(
    parsedAsset.items.stats.find((stat) => stat.id === "song_of_rest_add"),
    { id: "song_of_rest_add", label: "Song of Rest die bonus", type: "number", min: 0, max: 10 },
  );
}
console.log("ruleset 0.184.0 hit dice regression checks passed");

// 0.185.0 (Capability API 1.786): who is drawn sneaking, and who kneels to cast. Art only.
{
  const poses = parsedAsset.combat.poses;
  assert.deepEqual(poses.hidden, ["invisible", "camouflaged"]);
  assert.deepEqual(poses.divine, { column: "class", values: ["Cleric", "Paladin"] });
  // The column is the spells list's class (an enum, matched without case) and the features list's.
  const lists = new Map(parsedAsset.sheet.lists.map((list) => [list.id, list]));
  assert.ok(["spells", "features"].every((list) => lists.get(list).columns.some((column) => column.id === "class")));
  assert.ok(
    ["cleric", "paladin"].every((value) =>
      lists
        .get("spells")
        .columns.find((column) => column.id === "class")
        .values.includes(value),
    ),
  );
  const conditions = new Set(parsedAsset.sheet.live.conditions.map((condition) => condition.id));
  assert.ok(poses.hidden.every((id) => conditions.has(id)));
}
console.log("ruleset 0.185.0 poses regression checks passed");

// Stat-block traits the Engine already reads. Magic Resistance on its 31 blocks, Charge, Pounce
// and Trampling Charge on 21 attacks, Martial Advantage and Sneak Attack as riders, and the half-orc's
// Savage Attacks as one more melee critical die.
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const creature = (id) => creatures.find((entry) => entry.id === id).creature;
  const resisting = creatures.filter((entry) => entry.creature.keepsOn?.includes("magic_resistance"));
  // And the imp's and quasit's forms.
  assert.equal(resisting.length, 38);
  const printing = creatures.filter((entry) =>
    entry.creature.traits?.some((trait) => trait.name === "Magic Resistance"),
  );
  assert.deepEqual(
    resisting.map((entry) => entry.id),
    printing.map((entry) => entry.id),
  );
  assert.deepEqual(creature("balor").keepsOn, ["balor_fire_aura", "magic_resistance"]);
  const resistance = parsedAsset.combat.conditions.find((each) => each.condition === "magic_resistance");
  assert.deepEqual(resistance.modifiers, [{ to: "saves", mode: "advantage", against: { magic: true } }]);
  assert.ok(parsedAsset.sheet.live.conditions.some((each) => each.id === "magic_resistance"));
  const charging = creatures.flatMap((entry) =>
    entry.creature.actions.filter((action) => action.charge).map((action) => `${entry.id}/${action.id}`),
  );
  // And the wereboar's charge in boar and hybrid form, its shapes.
  assert.equal(charging.length, 27);
  assert.ok(
    charging.some((ref) => ref.startsWith("wereboar-boar-form/")),
    "a wereboar charges in boar form",
  );
  const charge = (ref) => {
    const [id, action] = ref.split("/");
    return creature(id).actions.find((each) => each.id === action).charge;
  };
  assert.deepEqual(charge("minotaur/gore"), {
    atLeast: 10,
    plus: [{ dice: "2d8", type: "piercing" }],
    save: { save: "str_save", difficulty: 14 },
    push: 10,
    applies: [{ condition: "prone", duration: "instant" }],
  });
  assert.deepEqual(charge("centaur/pike"), { atLeast: 30, plus: [{ dice: "3d6", type: "piercing" }] });
  assert.deepEqual(charge("elk/ram").plus, [{ dice: "2d6", type: "bludgeoning" }], "untyped is the ram's own");
  assert.deepEqual(charge("lion/claw"), {
    atLeast: 20,
    save: { save: "str_save", difficulty: 13 },
    applies: [{ condition: "prone", duration: "instant" }],
    // 1.546: "the lion can make one bite attack against it as a bonus action".
    then: { action: "bite", budget: "bonus", targetHolds: ["prone"] },
  });
  assert.deepEqual(creature("hobgoblin").riders, [
    {
      id: "martial_advantage",
      name: "Martial Advantage",
      on: "hit",
      when: ["ally-adjacent"],
      oncePer: "turn",
      amount: { dice: "2d6" },
      actions: ["longsword", "longbow"],
    },
  ]);
  assert.deepEqual(creature("assassin").riders[0].when, ["advantage", "ally-adjacent-no-disadvantage"]);
  assert.equal(creature("assassin").riders[0].amount.dice, "4d6");
  assert.equal(creature("spy").riders[0].amount.dice, "2d6");
  const halfOrc = JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries.find(
    (entry) => entry.id === "half-orc",
  );
  assert.equal(halfOrc.rows.filter((row) => row.values.brutal_dice === 1).length, 1);
  const brutal = parsedAsset.combat.levels.filter((level) => level.derived === "brutal_dice");
  assert.deepEqual(
    brutal.map((level) => level.at),
    [1, 2, 3, 4],
    "Savage Attacks on a 17th-level barbarian's three",
  );
}
console.log("ruleset 0.188.0 stat-block traits regression checks passed");

// 0.192.0 (Capability API 1.393): Pack Tactics, Blood Frenzy, Colossus Slayer and Divine Strike.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const modes = (key) => [...creatures].filter(([, one]) => one.attackModes?.some((rule) => rule[key])).length;
  assert.equal(modes("allyAdjacent"), 16, "Pack Tactics");
  assert.equal(modes("targetHurt"), 5, "Blood Frenzy");
  assert.deepEqual(creatures.get("wolf").attackModes, [{ mode: "advantage", allyAdjacent: true }]);
  assert.deepEqual(creatures.get("sahuagin").attackModes, [{ mode: "advantage", targetHurt: true, melee: true }]);
  assert.deepEqual(creatures.get("kobold").attackModes, [
    { mode: "advantage", allyAdjacent: true },
    { mode: "disadvantage", light: ["sunlight"] },
  ]);
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const slayer = features.get("hunter-hunters-prey-colossus-slayer");
  assert.equal(slayer.exclusive, "hunter_hunters_prey");
  assert.equal(features.get("hunter-hunters-prey").exclusive, undefined);
  assert.deepEqual(slayer.mechanics.rider.when, ["target-hurt"]);
  assert.equal(slayer.mechanics.rider.oncePer, "turn");
  const strike = features.get("life-domain-divine-strike").mechanics;
  assert.equal(strike.rider.oncePer, "own-turn");
  assert.equal(strike.rider.type, "radiant");
  assert.deepEqual(strike.scales.table, [
    [1, 0],
    [14, 1],
  ]);
}
console.log("ruleset 0.192.0 ally and hurt-target regression checks passed");

// 0.193.0 (Capability API 1.394): summons from spells, scrolls and items.
{
  const of = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = of("spells");
  const items = of("magic_items");
  const animals = spells.get("conjure-animals").mechanics;
  assert.equal(animals.kind, "utility");
  assert.equal(animals.concentration, true);
  assert.equal(animals.calls.rounds, 600);
  // Each printed choice reads every beast of its challenge from the bestiary (1.402).
  assert.deepEqual(
    animals.calls.options.map((one) => [one.from.filters.type, one.upTo.at, one.count.flat]),
    [
      ["Beast", 2, 1],
      ["Beast", 1, 2],
      ["Beast", 0.5, 4],
      ["Beast", 0.25, 8],
    ],
  );
  assert.equal(spells.get("conjure-woodland-beings").mechanics.calls.options.length, 4);
  assert.deepEqual(items.get("spell-scroll-conjure-animals").item.use.calls, animals.calls);
  // The lions wait seven days, not a long rest (1.556).
  assert.deepEqual(items.get("figurine-of-wondrous-power-golden-lions").item.charges, {
    max: 2,
    recharge: { rests: [], amount: "max", after: { days: 7 } },
  });
  assert.equal(items.get("figurine-of-wondrous-power-marble-elephant").item.use.calls.rounds, 24 * 600);
  assert.equal(items.get("elemental-gem").item.use.consumes, true);
  assert.equal(items.get("elemental-gem").item.use.calls.options.length, 4);
  assert.equal(items.get("figurine-of-wondrous-power-ebony-fly").item.use.calls.rounds, 12 * 600);
}
console.log("ruleset 0.193.0 summons regression checks passed");

// 0.193.0 (Capability API 1.395 and 1.396): ways of moving, and regeneration.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("flying").speeds, { fly: 60 });
  assert.deepEqual([condition("potion_flying").speeds, condition("potion_flying").hover], [{ fly: "walk" }, true]);
  assert.deepEqual([condition("levitating").speeds, condition("levitating").levitates], [{ fly: 20 }, true]);
  assert.deepEqual([condition("gaseous_form").speeds, condition("gaseous_form").hover], [{ fly: 10 }, true]);
  assert.deepEqual(condition("spider_climbing").speeds, { climb: "walk" });
  assert.deepEqual(condition("survivor").regenerates, {
    flat: 5,
    add: { abilityMod: "con" },
    atMostHalf: true,
    notAtZero: true,
  });
  const of = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((entry) => [entry.id, entry]));
  const spells = of("spells");
  assert.equal(spells.get("fly").mechanics.applies[0].condition, "flying");
  assert.equal(spells.get("fly").mechanics.targetsPerCostStep, 1, "one more creature per slot above 3rd");
  assert.deepEqual(spells.get("levitate-unwilling").mechanics.save, { save: "con_save", onSuccess: "negates" });
  const items = of("magic_items");
  assert.equal(items.get("potion-of-flying").item.use.applies[0].condition, "potion_flying");
  assert.equal(items.get("boots-of-levitation").item.use.concentration, true);
  assert.equal(items.get("wings-of-flying").item.charges.max, 1);
  const features = of("features");
  assert.deepEqual(features.get("champion-survivor").mechanics, { kind: "utility", keepsOn: ["survivor"] });
  assert.equal(features.get("draconic-bloodline-dragon-wings").mechanics.budget, "bonus");
  assert.equal(features.get("draconic-bloodline-dragon-wings").mechanics.usableWhen.atMost, 0);
  const creatures = of("creatures");
  assert.deepEqual(creatures.get("troll").creature.regenerates, {
    flat: 10,
    stoppedBy: ["acid", "fire"],
    keepsUp: true,
  });
  // Since 0.263.0 (1.555) sunlight and running water stop it too.
  assert.deepEqual(creatures.get("vampire").creature.regenerates, {
    flat: 20,
    stoppedBy: ["radiant"],
    notAtZero: true,
    notIn: { light: ["sunlight"], terrain: ["running-water"] },
  });
  // And the oni in its humanoid form (0.400.0).
  assert.equal([...creatures.values()].filter((entry) => entry.creature.regenerates).length, 8);
}
console.log("ruleset 0.193.0 moving and regeneration regression checks passed");

// 0.194.0 (Capability API 1.392, 1.400, 1.401 and 1.402): shape changes, hanging on, and calls read from the bestiary.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("wild_shaped").shape, {
    keepsSaves: ["int_save", "wis_save", "cha_save"],
    revert: "bonus",
    betterOf: true,
  });
  assert.deepEqual(condition("polymorphed").shape, {});
  assert.equal(condition("change_shaped_keeping").shape.health, "own");
  assert.deepEqual(condition("change_shaped_couatl").shape.keeps, ["change_shape"]);
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(derived.get("wild_shape_cr").table, [
    [0, 0],
    [2, 0.25],
    [4, 0.5],
    [8, 1],
  ]);
  assert.deepEqual(derived.get("wild_shape_flies").table, [
    [0, 0],
    [8, 1],
  ]);
  const of = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((entry) => [entry.id, entry]));
  const creatures = of("creatures");
  assert.deepEqual(creatures.get("zombie").creature.hangsOn, {
    save: { save: "con_save", difficulty: 5, plusDamage: true },
    notFrom: ["radiant"],
    notCritical: true,
    label: "Undead Fortitude",
  });
  assert.deepEqual(creatures.get("boar").creature.hangsOn, { uses: 1, dealtAtMost: 7, label: "Relentless" });
  // And the wereboar's two shapes, and every lycanthrope changing shape.
  assert.equal([...creatures.values()].filter((entry) => entry.creature.hangsOn).length, 8);
  // And the imp's, quasit's and oni's shapes and their forms.
  assert.equal(
    [...creatures.values()].filter((entry) => (entry.creature.actions ?? []).some((one) => one.forms)).length,
    38,
  );
  assert.deepEqual(creatures.get("giant-shark").creature.attackModes, [
    { mode: "advantage", targetHurt: true, melee: true },
  ]);
  const features = of("features");
  const wild = features.get("druid-wild-shape").mechanics;
  assert.equal(wild.applies[0].condition, "wild_shaped");
  assert.deepEqual(wild.forms.upTo, { filter: "challenge", at: { derived: "wild_shape_cr" } });
  assert.deepEqual(
    wild.forms.without.map((one) => one.speed),
    ["fly", "swim"],
  );
  const spells = of("spells");
  assert.deepEqual(spells.get("polymorph").mechanics.forms.from.filters, { type: "Beast" });
  assert.equal(spells.get("polymorph-unwilling").mechanics.kind, "debuff");
  assert.deepEqual(spells.get("true-polymorph").mechanics.targetTypes, { not: { tags: ["shapechanger"] } });
  assert.deepEqual(spells.get("shapechange").mechanics.forms.from.notFilters.type, ["Construct", "Undead"]);
  const conjure = spells.get("conjure-animals").mechanics.calls;
  assert.deepEqual(
    conjure.options.map((one) => [one.label, one.upTo.at]),
    [
      ["One, CR 2 or lower", 2],
      ["Two, CR 1 or lower", 1],
      ["Four, CR 1/2 or lower", 0.5],
      ["Eight, CR 1/4 or lower", 0.25],
    ],
  );
  assert.equal(conjure.timesPerSteps, 2);
}
console.log("ruleset 0.194.0 shapes and hanging on regression checks passed");

// 0.195.0 (Capability API 1.403): holds by size, swallows and engulfing.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  // Since 0.197.0 one for each swallower, with how it lets its prey out (1.405).
  assert.deepEqual(condition("swallowed_behir").harms, { at: "source-turn-start", dice: "6d6", type: "acid" });
  assert.equal(condition("swallowed_behir").endsWhenSourceDown, true);
  assert.deepEqual(condition("engulfed_mound").harms.save, { save: "con_save", difficulty: 14 });
  assert.equal(condition("whelmed").harms.flat, 4);
  assert.ok(
    parsedAsset.combat.contests.some((one) => one.id === "escape_engulf" && one.from.holding === "engulfed_cube"),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const action = (creature, id) => creatures.get(creature).actions.find((one) => one.id === id);
  assert.deepEqual(
    action("tyrannosaurus-rex", "bite").applies.map((one) => [one.condition, one.targetIs]),
    [
      ["grappled", { upToSize: "medium" }],
      ["restrained", { upToSize: "medium" }],
    ],
  );
  assert.deepEqual(action("chuul", "pincer").applies[0].targetIs, { upToSize: "large" });
  assert.deepEqual(action("gibbering-mouther", "bites").applies[0].targetIs, { upToSize: "medium" });
  const sized = [...creatures.values()].flatMap((one) =>
    one.actions.filter((each) => each.applies?.some((applied) => applied.targetIs?.upToSize)),
  );
  assert.equal(sized.length, 21, "with the kraken's bite (0.199.0)");
  assert.deepEqual(action("behir", "swallow").targetHolds, { fromSelf: ["grappled"] });
  assert.equal(action("tarrasque", "swallow").applies[0].condition, "swallowed_tarrasque");
  assert.equal(condition("swallowed_tarrasque").harms.dice, "16d6");
  assert.equal(action("purple-worm", "bite").save.difficulty, 19);
  assert.deepEqual(action("gelatinous-cube", "engulf").engulf, {
    upToSize: "large",
    save: { save: "dex_save", difficulty: 12 },
    room: { of: 4, takes: { large: 4 } },
  });
  assert.equal(action("shambling-mound", "engulf").applies[1].condition, "engulfed_mound");
  assert.equal(action("water-elemental", "whelm").applies[2].condition, "whelmed");
}
console.log("ruleset 0.195.0 swallows, engulfing and holds by size regression checks passed");

// 0.196.0 (Capability API 1.404 and 1.405): Relentless Endurance, Relentless Rage and the better of two forms.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("relentless_endurance").hangsOn, {
    spends: "Relentless Endurance",
    label: "Relentless Endurance",
  });
  assert.deepEqual(condition("relentless_rage").hangsOn, {
    whileHolding: ["raging"],
    save: { save: "con_save", difficulty: 10, raisedBy: 5, tally: "Relentless Rage" },
    label: "Relentless Rage",
  });
  assert.equal(condition("wild_shaped").shape.betterOf, true);
  assert.equal(condition("shapechanged").shape.betterOf, true);
  assert.equal(condition("polymorphed").shape.betterOf, undefined);
  const entryOf = (file, id) =>
    JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.find((one) => one.id === id);
  assert.deepEqual(entryOf("races", "half-orc").mechanics, { kind: "utility", keepsOn: ["relentless_endurance"] });
  assert.deepEqual(entryOf("features", "barbarian-relentless-rage").mechanics, {
    kind: "utility",
    keepsOn: ["relentless_rage"],
  });
}
console.log("ruleset 0.196.0 Relentless Endurance, Relentless Rage and better-of shapes regression checks passed");

// 0.197.0 (Capability API 1.405): regurgitating, climbing out, room inside, aimed at a size, all-hit riders.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("swallowed_behir").inside, {
    room: { of: 1 },
    releasedWhen: { dealt: 30, save: { save: "con_save", difficulty: 14 }, prone: true },
    corpse: { costs: 15, prone: true },
  });
  assert.deepEqual(condition("swallowed_giant_frog").inside, { room: { of: 1 }, corpse: { costs: 5, prone: true } });
  assert.deepEqual(condition("swallowed_purple_worm").inside.releasedWhen.save, { save: "con_save", difficulty: 21 });
  assert.deepEqual(condition("swallowed_tarrasque").inside.releasedWhen.dealt, 60);
  assert.deepEqual(condition("swallowed_tarrasque").inside.corpse, { costs: 30, prone: true });
  assert.deepEqual(condition("whelmed").inside, { room: { of: 2, takes: { large: 2 } } });
  assert.deepEqual(condition("engulfed_mound").inside, { room: { of: 1 } });
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const action = (creature, id) => creatures.get(creature).actions.find((one) => one.id === id);
  assert.deepEqual(action("behir", "constrict").targetTypes, { is: { upToSize: "large" } });
  assert.deepEqual(action("couatl", "constrict").targetTypes, { is: { upToSize: "medium" } });
  // The ghost's Possession, the harpy's song, the bursts, the succubus, and the vampire (both shapes) and dryad
  // charms.
  assert.equal([...creatures.values()].flatMap((one) => one.actions).filter((one) => one.targetTypes).length, 15);
  assert.deepEqual(action("gelatinous-cube", "engulf").engulf.room, { of: 4, takes: { large: 4 } });
  assert.deepEqual(action("shambling-mound", "multiattack").allHit, {
    targetIs: { upToSize: "medium" },
    applies: [{ condition: "grappled", duration: "instant", escapeDc: 14 }],
    uses: "engulf",
  });
}
console.log("ruleset 0.197.0 regurgitating, climbing out and room inside regression checks passed");

// 0.198.0 (Capability API 1.406): Barkskin and Mage Armor, floors under defense.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("barkskinned").modifiers, [{ to: "defense", atLeast: 16 }]);
  assert.deepEqual(condition("mage_armored").modifiers, [{ to: "defense", atLeast: { derived: "ac_mage_armor" } }]);
  const derived = parsedAsset.sheet.derived.find((one) => one.id === "ac_mage_armor");
  assert.deepEqual(derived.of[0], { const: 13 });
  assert.equal(
    parsedAsset.sheet.derived.findIndex((one) => one.id === "ac_mage_armor"),
    348,
    "new derived values go at the end",
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(spells.get("barkskin").mechanics.applies, [{ condition: "barkskinned", duration: { rounds: 600 } }]);
  assert.equal(spells.get("barkskin").mechanics.concentration, true);
  assert.deepEqual(spells.get("mage-armor").mechanics.applies, [
    { condition: "mage_armored", duration: { rounds: 4800 } },
  ]);
}
console.log("ruleset 0.198.0 Barkskin and Mage Armor regression checks passed");

// 0.199.0 (Capability API 1.407): the kraken's swallow, pulling creatures out, the rug of smothering.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  const action = (creature, id) => creatures.get(creature).actions.find((one) => one.id === id);
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  for (const [creature, id] of [
    ["behir", "swallow"],
    ["giant-frog", "swallow"],
    ["giant-toad", "swallow"],
    ["remorhaz", "swallow"],
    ["tarrasque", "swallow"],
    ["kraken", "bite"],
  ])
    assert.deepEqual(action(creature, id).applies[0].endsOnTarget, ["grappled"], creature);
  assert.equal(
    action("purple-worm", "bite").applies[0].endsOnTarget,
    undefined,
    "the purple worm holds nothing to end",
  );
  assert.deepEqual(action("kraken", "bite").applies[0].targetHolds, { fromSelf: ["grappled"] });
  assert.deepEqual(condition("swallowed_kraken").inside, {
    releasedWhen: { dealt: 50, save: { save: "con_save", difficulty: 25 }, prone: true },
    corpse: { costs: 15, prone: true },
  });
  assert.deepEqual(action("gelatinous-cube", "engulf").applies[0].harmsPuller, { dice: "3d6", type: "acid" });
  assert.deepEqual(
    parsedAsset.combat.contests.filter((one) => one.pulls).map((one) => [one.id, one.targetHolds, one.difficulty]),
    [
      ["pull_out_cube", "engulfed_cube", undefined],
      ["pull_out_whelm", "whelmed", 14],
    ],
  );
  assert.deepEqual(condition("smothered").takesSourceHarm, { share: 0.5 });
  assert.equal(action("rug-of-smothering", "smother").damage, undefined, "Smother's hit does no damage of its own");
  assert.deepEqual(
    action("rug-of-smothering", "smother").applies.map((one) => [one.condition, one.heldAtMost]),
    [
      ["grappled", 1],
      ["restrained", 1],
      ["blinded", 1],
      ["smothered", 1],
    ],
  );
}
console.log(
  "ruleset 0.199.0 the kraken's swallow, pulling creatures out and the rug of smothering regression checks passed",
);

// 0.200.0 (Capability API 1.408): the halfling's Lucky.
{
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "lucky").rerollsFace, { face: 1 });
  const races = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/races.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(races.get("halfling").mechanics, { kind: "utility", keepsOn: ["lucky", "halfling_nimbleness"] });
}
console.log("ruleset 0.200.0 Lucky regression checks passed");

// 0.201.0 (Capability API 1.409): Warding Bond.
{
  const bond = parsedAsset.combat.conditions.find((one) => one.condition === "warding_bond");
  assert.equal(bond.copiesHarmToSource, true);
  assert.equal(bond.endsWhenSourceDown, true);
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(spells.get("warding-bond").mechanics.applies, [
    { condition: "warding_bond", duration: { rounds: 600 }, endsAway: { beyond: 60 } },
  ]);
  assert.equal(spells.get("warding-bond").mechanics.targets, "ally");
}
console.log("ruleset 0.201.0 Warding Bond regression checks passed");

// 0.202.0 (Capability API 1.410): Arcane Recovery and Natural Recovery.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("wizard-arcane-recovery").mechanics, {
    kind: "utility",
    recovers: { group: "slots", upTo: { derived: "arcane_recovery_levels" }, most: 5, atRest: "short" },
  });
  assert.deepEqual(features.get("circle-of-the-land-natural-recovery").mechanics, {
    kind: "utility",
    recovers: { group: "slots", upTo: { derived: "natural_recovery_levels" }, most: 5, atRest: "short" },
  });
  assert.deepEqual(features.get("circle-of-the-land-natural-recovery").rows.at(-1), {
    list: "counters",
    values: { name: "Natural Recovery", max: 1, recharge: "long" },
  });
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  for (const [id, cls] of [
    ["arcane_recovery_levels", "wizard"],
    ["natural_recovery_levels", "druid"],
  ]) {
    const one = derived.get(id);
    assert.deepEqual([one.op, one.of, one.multiplier, one.round], ["scale", { field: `level_${cls}` }, 0.5, "up"]);
  }
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(349, 351).map((one) => one.id),
    ["arcane_recovery_levels", "natural_recovery_levels"],
    "new derived values go at the end",
  );
}
console.log("ruleset 0.202.0 Arcane Recovery and Natural Recovery regression checks passed");

// 0.203.0 (Capability API 1.411): Font of Inspiration, Superior Inspiration and Perfect Self.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const inspiration = features.get("bard-bardic-inspiration").rows.find((row) => row.list === "counters");
  assert.deepEqual(inspiration.scaled.recharge, {
    from: { field: "level_bard" },
    texts: [
      [1, "long"],
      [5, "short"],
    ],
  });
  assert.equal(inspiration.values.recharge, "long");
  assert.deepEqual(features.get("bard-superior-inspiration").mechanics, {
    kind: "utility",
    refillsAtInitiative: { pool: "Bardic Inspiration" },
  });
  assert.deepEqual(features.get("monk-perfect-self").mechanics, {
    kind: "utility",
    refillsAtInitiative: { pool: "Ki", amount: 4 },
  });
}
console.log("ruleset 0.203.0 Font of Inspiration, Superior Inspiration and Perfect Self regression checks passed");

// 0.204.0 (Capability API 1.412): Dark One's Blessing.
{
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "dark_ones_blessing").fellsGrant, {
    temporary: { derived: "dark_ones_blessing" },
  });
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(derived.get("dark_ones_blessing_sum").of, [{ abilityMod: "cha" }, { field: "level_warlock" }]);
  assert.deepEqual(
    [derived.get("dark_ones_blessing").op, derived.get("dark_ones_blessing").of],
    ["max", [{ const: 1 }, { derived: "dark_ones_blessing_sum" }]],
  );
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(351, 353).map((one) => one.id),
    ["dark_ones_blessing_sum", "dark_ones_blessing"],
    "new derived values go at the end",
  );
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("the-fiend-dark-ones-blessing").mechanics, {
    kind: "utility",
    keepsOn: ["dark_ones_blessing"],
  });
}
console.log("ruleset 0.204.0 Dark One's Blessing regression checks passed");

// 0.205.0 (Capability API 1.413): Deflect Missiles and Slow Fall.
{
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("deflecting_missiles").modifiers, [
    { to: "damage-taken", blow: "ranged", dice: "1d10", add: { derived: "deflect_missiles" }, minus: true },
  ]);
  assert.deepEqual(condition("slowing_fall").modifiers, [
    { to: "damage-taken", falls: true, add: { derived: "slow_fall" }, minus: true },
  ]);
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(derived.get("deflect_missiles").of, [{ abilityMod: "dex" }, { field: "level_monk" }]);
  assert.deepEqual(
    [derived.get("slow_fall").op, derived.get("slow_fall").of, derived.get("slow_fall").multiplier],
    ["scale", { field: "level_monk" }, 5],
  );
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-103, -101).map((one) => one.id),
    ["deflect_missiles", "slow_fall"],
    "new derived values go at the end",
  );
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  // Only a ranged weapon attack.
  assert.deepEqual(features.get("monk-deflect-missiles").mechanics.reaction, {
    on: "hit",
    blow: "ranged",
    weapon: true,
  });
  assert.deepEqual(features.get("monk-slow-fall").mechanics.reaction, { on: "falls" });
}
console.log("ruleset 0.205.0 Deflect Missiles and Slow Fall regression checks passed");

// 0.206.0 (Capability API 1.414): Sculpt Spells, Potent Cantrip and Empowered Evocation.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const evocation = { filter: "school", equals: "evocation" };
  assert.deepEqual(features.get("school-of-evocation-sculpt-spells").mechanics, {
    kind: "utility",
    alters: { catalogs: ["spells"], where: evocation, spares: { const: 1 }, sparesByLevel: true, sparesWhole: true },
  });
  assert.deepEqual(features.get("school-of-evocation-potent-cantrip").mechanics.amends, [
    { catalogs: ["spells"], where: { filter: "level", equals: 0 }, halfOnSave: true },
  ]);
  assert.deepEqual(features.get("school-of-evocation-empowered-evocation").mechanics.amends, [
    { catalogs: ["spells"], where: evocation, damageOnce: { abilityMod: "int" } },
  ]);
}
console.log("ruleset 0.206.0 Sculpt Spells, Potent Cantrip and Empowered Evocation regression checks passed");

// 0.207.0 (Capability API 1.415): Overchannel and Supreme Healing.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const overchannel = features.get("school-of-evocation-overchannel");
  assert.deepEqual(overchannel.mechanics, {
    kind: "utility",
    usesOf: "Overchannel uses",
    alters: {
      catalogs: ["spells"],
      where: { filter: "classes", equals: "wizard" },
      maximizes: { fromLevel: 1, upToLevel: 5 },
      backlash: { free: 1, dice: "2d12", grows: "1d12", type: "necrotic", unblockable: true },
    },
  });
  assert.deepEqual(overchannel.rows.find((row) => row.list === "counters").values, {
    name: "Overchannel uses",
    max: 20,
    recharge: "long",
    tally: true,
  });
  assert.deepEqual(features.get("life-domain-supreme-healing").mechanics, {
    kind: "utility",
    amends: [{ catalogs: ["spells"], maxHeal: true }],
  });
}
console.log("ruleset 0.207.0 Overchannel and Supreme Healing regression checks passed");

// 0.208.0 (Capability API 1.416): Deflect Missiles' catch and throw back.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const thrown = features.get("monk-deflect-missiles-throw");
  assert.deepEqual(thrown.mechanics, {
    kind: "attack",
    attackRoll: true,
    targets: "enemy",
    range: 20,
    longRange: 60,
    amount: { dice: "1d4" },
    amountAdd: { derived: "deflect_missiles_mod" },
    free: true,
    usesOf: "Ki",
    throwsCaught: {
      die: {
        from: { field: "level_monk" },
        table: [
          [1, 4],
          [5, 6],
          [11, 8],
          [17, 10],
        ],
      },
    },
    reaction: { on: "caught", at: "chosen", freeSlot: "hands" },
  });
  assert.deepEqual([thrown.filters.level, thrown.filters.class], [3, "Monk"]);
  assert.ok(parsedAsset.items.slots.some((slot) => slot.id === "hands"));
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(
    [derived.get("deflect_missiles_mod").op, derived.get("deflect_missiles_mod").of],
    ["max", [{ abilityMod: "str" }, { abilityMod: "dex" }]],
  );
  assert.deepEqual(derived.get("deflect_missiles_attack").of, [
    { derived: "proficiency_bonus" },
    { derived: "deflect_missiles_mod" },
  ]);
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-101, -99).map((one) => one.id),
    ["deflect_missiles_mod", "deflect_missiles_attack"],
    "new derived values go at the end",
  );
}
console.log("ruleset 0.208.0 Deflect Missiles catch and throw back regression checks passed");

// 0.209.0 (Capability API 1.417): Elusive, Danger Sense and Primal Champion.
{
  const level = (id) => parsedAsset.combat.levels.find((one) => one.derived === id);
  assert.deepEqual(level("elusive"), { derived: "elusive", at: 1, effects: ["attacks-against-no-advantage"] });
  assert.deepEqual(level("danger_sense"), {
    derived: "danger_sense",
    at: 1,
    effects: ["own-saves-advantage"],
    saves: ["dex_save"],
    whenSeen: true,
    notWhile: ["blinded", "deafened", "cannot-act"],
  });
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(
    [derived.get("elusive").from, derived.get("elusive").table],
    [
      { field: "level_rogue" },
      [
        [0, 0],
        [18, 1],
      ],
    ],
  );
  assert.deepEqual(
    [derived.get("danger_sense").from, derived.get("danger_sense").table],
    [
      { field: "level_barbarian" },
      [
        [0, 0],
        [2, 1],
      ],
    ],
  );
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-99, -97).map((one) => one.id),
    ["elusive", "danger_sense"],
    "new derived values go at the end",
  );
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("barbarian-primal-champion").grants, { abilities: { add: { str: 4, con: 4 } } });
}
console.log("ruleset 0.209.0 Elusive, Danger Sense and Primal Champion regression checks passed");

// 0.210.0 (Capability API 1.418 and 1.419): Reliable Talent, Indomitable Might, Jack of All Trades and Remarkable Athlete.
{
  const level = (id) => parsedAsset.combat.levels.find((one) => one.derived === id);
  assert.deepEqual(level("reliable_talent"), {
    derived: "reliable_talent",
    at: 1,
    checkFloor: { face: 10, proficient: true },
  });
  assert.deepEqual(level("indomitable_might"), {
    derived: "indomitable_might",
    at: 1,
    checkFloor: { total: { abilityScore: "str" }, abilities: ["str"] },
  });
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(
    [derived.get("reliable_talent").from, derived.get("reliable_talent").table],
    [
      { field: "level_rogue" },
      [
        [0, 0],
        [11, 1],
      ],
    ],
  );
  assert.deepEqual(
    [derived.get("indomitable_might").from, derived.get("indomitable_might").table],
    [
      { field: "level_barbarian" },
      [
        [0, 0],
        [18, 1],
      ],
    ],
  );
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-97, -95).map((one) => one.id),
    ["reliable_talent", "indomitable_might"],
    "new derived values go at the end",
  );
  // Jack of All Trades and Remarkable Athlete (1.419).
  const sheet = parsedAsset.sheet;
  const adds = (key) =>
    Object.fromEntries(
      sheet[key].filter((one) => one.untrained?.add).map((one) => [one.id, one.untrained.add.derived]),
    );
  const physical = ["acrobatics", "athletics", "sleight_of_hand", "stealth", "thieves_tools"];
  assert.deepEqual(
    adds("skills"),
    Object.fromEntries(sheet.skills.map((one) => [one.id, physical.includes(one.id) ? "physical_check_add" : "jack"])),
  );
  assert.deepEqual(adds("saves"), {}, "Jack of All Trades is for ability checks, never saves");
  assert.deepEqual(Object.fromEntries(sheet.abilities.map((one) => [one.id, one.checkAdd?.derived])), {
    str: "physical_check_add",
    dex: "physical_check_add",
    con: "physical_check_add",
    int: "jack",
    wis: "jack",
    cha: "jack",
  });
  assert.deepEqual(derived.get("initiative").of.at(-1), { derived: "physical_check_add" });
  assert.deepEqual(
    [derived.get("half_proficiency_down").table, derived.get("half_proficiency_up").table],
    [
      [
        [2, 1],
        [4, 2],
        [6, 3],
      ],
      [
        [2, 1],
        [3, 2],
        [5, 3],
      ],
    ],
  );
  assert.deepEqual(
    [derived.get("jack_of_all_trades").from, derived.get("jack_of_all_trades").table],
    [
      { field: "level_bard" },
      [
        [0, 0],
        [2, 1],
      ],
    ],
  );
  assert.deepEqual(derived.get("physical_check_add").of, [{ derived: "jack" }, { derived: "remarkable_athlete_add" }]);
  const firstSkillRead = sheet.derived.findIndex(
    (one) => JSON.stringify(one).includes('"skillMod"') || JSON.stringify(one).includes('"saveMod"'),
  );
  assert.ok(
    sheet.derived.findIndex((one) => one.id === "physical_check_add") < firstSkillRead,
    "the adds sit above every derived value that reads a skill",
  );
  const athlete = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  ).get("champion-remarkable-athlete");
  assert.deepEqual(athlete.rows.find((row) => row.list === "defenses").values, {
    name: "Remarkable Athlete",
    remarkable_athlete: 1,
  });
}
console.log(
  "ruleset 0.210.0 Reliable Talent, Indomitable Might, Jack of All Trades and Remarkable Athlete regression checks passed",
);

// Item 21's features that need no new Engine key.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const mechanics = (id) => features.get(id)?.mechanics;
  assert.deepEqual(mechanics("monk-ki-step-of-the-wind"), {
    kind: "utility",
    targets: "self",
    budget: "bonus",
    usesOf: "Ki",
    standard: { actions: ["dash", "disengage"], budget: "bonus" },
    applies: [{ condition: "step_of_the_wind", duration: { rounds: 1 } }],
  });
  assert.deepEqual(mechanics("monk-empty-body"), {
    kind: "buff",
    targets: "self",
    usesOf: "Ki",
    usesSpent: 4,
    applies: [
      { condition: "empty_body", duration: { rounds: 10 } },
      { condition: "invisible", duration: { rounds: 10 }, endsWith: "empty_body" },
    ],
  });
  assert.deepEqual(mechanics("monk-stillness-of-mind").ends.count, 1);
  assert.ok(
    ["charmed", "frightened"].every((one) => mechanics("monk-stillness-of-mind").ends.conditions.includes(one)),
  );
  assert.deepEqual(
    [
      features.get("hunter-defensive-tactics-steel-will").rows[0].values.save_adv_frightened,
      features.get("hunter-defensive-tactics-steel-will").exclusive,
      features.get("hunter-defensive-tactics").exclusive,
    ],
    [1, "hunter_defensive_tactics", undefined],
  );
  assert.deepEqual(mechanics("circle-of-the-land-natures-ward"), { kind: "utility", keepsOn: ["natures_warded"] });
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("natures_warded").conditionImmunitiesFrom[0].from, { types: ["elemental", "fey"] });
  assert.deepEqual(mechanics("thief-second-story-work"), { kind: "utility", keepsOn: ["second_story"] });
  assert.deepEqual(condition("second_story").speeds, { climb: "walk" });
  assert.deepEqual(mechanics("ranger-favored-enemy").contextual, {
    effects: ["own-checks-advantage"],
    skills: ["survival", "arcana", "history", "nature", "religion"],
  });
  assert.deepEqual(mechanics("warlock-eldritch-master"), {
    kind: "utility",
    recovers: { group: "pact", upTo: { const: 20 } },
  });
  const counter = (id) => features.get(id).rows.find((row) => row.list === "counters");
  assert.deepEqual(counter("warlock-eldritch-master").values, { name: "Eldritch Master", max: 1, recharge: "long" });
  assert.deepEqual(counter("barbarian-rage").scaled.max.table.at(-1), [20, 999]);
  assert.deepEqual(counter("druid-wild-shape").scaled.max, {
    from: { field: "level_druid" },
    table: [
      [2, 2],
      [4, 2],
      [8, 2],
      [20, 999],
    ],
  });
  const live = parsedAsset.sheet.live.conditions.map((one) => one.id);
  assert.ok(live.includes("natures_warded") && live.includes("second_story"));
  const thrown = mechanics("monk-deflect-missiles-throw");
  assert.deepEqual([thrown.range, thrown.longRange], [20, 60]);
  assert.deepEqual(
    thrown.throwsCaught.die.table,
    mechanics("monk-martial-arts").attackRows[0].die.table,
    "the dart rolls the Martial Arts die",
  );
}
console.log("ruleset 0.211.0 item 21 features regression checks passed");

// Fiendish Resilience, past which a magic weapon or a silvered one gets and a spell doesn't.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const features = new Map(catalog("features").map((entry) => [entry.id, entry]));
  // Each damage type's choice carries the words; the feature's own row holds none.
  assert.equal(
    features.get("the-fiend-fiendish-resilience-fire").rows[0].values.resist,
    "fire except magic_weapon silvered",
  );
  assert.equal(features.get("the-fiend-fiendish-resilience").rows[0].values.resist, undefined);
  assert.equal(features.get("the-fiend-fiendish-resilience").exclusive, undefined);
  assert.ok(parsedAsset.items.tags.some((tag) => tag.id === "magic_weapon"));
  const items = catalog("magic_items");
  const tagged = (id) => items.find((entry) => entry.id === id)?.item.tags.includes("magic_weapon");
  assert.ok(items.filter((entry) => entry.item?.tags?.includes("magic_weapon")).length >= 200);
  assert.deepEqual(["longsword-1", "arrow-of-slaying", "staff-of-power", "cloak-of-protection"].map(tagged), [
    true,
    true,
    true,
    false,
  ]);
  assert.ok(items.every((entry) => !entry.item?.tags?.includes("magic_weapon") || entry.item.tags.includes("magical")));
  const actions = catalog("creatures").flatMap((entry) => entry.creature?.actions ?? []);
  const qualities = actions.map((one) => one.damage?.qualities ?? []);
  assert.ok(qualities.filter((one) => one.includes("magic_weapon")).length >= 18);
  assert.ok(qualities.every((one) => !one.includes("magic_weapon") || one.includes("magical")));
  // The Magic Weapon spell applies its own magic_weapon condition, no item tag.
  assert.ok(
    catalog("spells").every(
      (entry) => entry.id === "magic-weapon" || !JSON.stringify(entry.mechanics ?? {}).includes("magic_weapon"),
    ),
  );
}
console.log("ruleset 0.212.0 Fiendish Resilience regression checks passed");

// 0.213.0 (Capability API 1.421): Disciple of Life and Blessed Healer.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const plus = { add: { const: 2 }, perLevel: 1, fromLevel: 1 };
  assert.deepEqual(features.get("life-domain-disciple-of-life").mechanics, {
    kind: "utility",
    amends: [{ catalogs: ["spells"], healAdd: plus }],
  });
  assert.deepEqual(features.get("life-domain-blessed-healer").mechanics, {
    kind: "utility",
    amends: [{ catalogs: ["spells"], healsSelf: plus }],
  });
}
console.log("ruleset 0.213.0 Disciple of Life and Blessed Healer regression checks passed");

// 0.214.0 (Capability API 1.422): Retaliation, Giant Killer and Stand Against the Tide.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("path-of-the-berserker-retaliation").mechanics, {
    kind: "utility",
    budget: "reaction",
    reaction: { on: "harmed", within: 5 },
    strikesWith: "melee",
  });
  const killer = features.get("hunter-hunters-prey-giant-killer");
  assert.deepEqual(killer.mechanics, {
    kind: "utility",
    budget: "reaction",
    reaction: { on: "attacked", within: 5, seesSource: true, sourceIs: { atLeastSize: "large" } },
    strikesWith: "melee",
  });
  assert.deepEqual([killer.exclusive, killer.filters.level], ["hunter_hunters_prey", 3]);
  const stand = features.get("hunter-superior-hunters-defense-stand-against-the-tide");
  assert.deepEqual(stand.mechanics, {
    kind: "utility",
    budget: "reaction",
    targets: "any",
    reaction: { on: "attacked", missed: true, blow: "melee", at: "chosen" },
    redirects: true,
  });
  assert.deepEqual([stand.exclusive, stand.filters.level], ["hunter_superior_hunters_defense", 15]);
}
console.log("ruleset 0.214.0 Retaliation, Giant Killer and Stand Against the Tide regression checks passed");

// 0.215.0 (Capability API 1.423): Sanctuary and Nature's Sanctuary.
{
  const entries = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((entry) => [entry.id, entry]));
  const rule = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(rule("sanctuary"), {
    condition: "sanctuary",
    sanctuary: { save: "wis_save", against: { attacks: true, casts: ["spells"] } },
  });
  assert.deepEqual(rule("natures_sanctuary"), {
    condition: "natures_sanctuary",
    sanctuary: {
      save: "wis_save",
      difficulty: { derived: "spell_save_dc_wis" },
      from: { types: ["beast", "plant"] },
      immuneOnSave: true,
      against: { attacks: true },
    },
  });
  const ward = [
    {
      condition: "sanctuary",
      duration: { rounds: 10 },
      endsWhenHolder: { attacks: true, casts: ["spells"], castsAtFoes: true },
    },
  ];
  const spell = entries("spells").get("sanctuary").mechanics;
  assert.deepEqual(
    [spell.kind, spell.targets, spell.range, spell.budget, spell.applies],
    ["buff", "any", 30, "bonus", ward],
  );
  const scroll = entries("magic_items").get("spell-scroll-sanctuary").item.use;
  assert.deepEqual([scroll.targets, scroll.saveDifficulty, scroll.applies], ["any", 13, ward]);
  assert.deepEqual(entries("features").get("circle-of-the-land-natures-sanctuary").mechanics, {
    kind: "utility",
    keepsOn: ["natures_sanctuary"],
  });
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "sanctuary"));
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "natures_sanctuary"));
}
console.log("ruleset 0.215.0 Sanctuary and Nature's Sanctuary regression checks passed");

// 0.216.0 (Capability API 1.424): Dispel Magic and Cleansing Touch.
{
  const entries = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((entry) => [entry.id, entry]));
  const dispel = entries("spells").get("dispel-magic").mechanics;
  assert.deepEqual([dispel.kind, dispel.targets, dispel.range], ["utility", "any", 120]);
  assert.deepEqual(dispel.endsSpells, {
    catalogs: ["spells"],
    upTo: "paid",
    above: { check: { abilityModFromField: "spellcasting_ability" }, dc: 10 },
    // On a lasting area too.
    zones: true,
  });
  const touch = entries("features").get("paladin-cleansing-touch");
  // Picked.
  assert.deepEqual(touch.mechanics, {
    kind: "utility",
    targets: "ally",
    range: 0,
    endsSpells: { catalogs: ["spells"], count: 1, chosen: true },
  });
  assert.deepEqual(
    touch.rows.find((row) => row.list === "counters"),
    {
      list: "counters",
      values: { name: "Cleansing Touch", max: 1, recharge: "long" },
      scaled: { max: { from: { derived: "cleansing_touch_uses" } } },
    },
  );
  assert.deepEqual(parsedAsset.sheet.derived.at(-95), {
    $comment: parsedAsset.sheet.derived.at(-95).$comment,
    id: "cleansing_touch_uses",
    label: "Cleansing Touch uses",
    hideWhen: { field: "level_paladin", equals: 0 },
    op: "max",
    of: [{ const: 1 }, { abilityMod: "cha" }],
  });
}
console.log("ruleset 0.216.0 Dispel Magic and Cleansing Touch regression checks passed");

// 0.217.0 (Capability API 1.425 and 1.426): Tranquility, and Sanctuary in full.
{
  const rule = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(rule("tranquility"), {
    condition: "tranquility",
    sanctuary: {
      save: "wis_save",
      difficulty: { derived: "ki_save_dc" },
      against: { attacks: true, casts: ["spells"] },
    },
    endsWhenHolder: { attacks: true, casts: ["spells"], castsAtFoes: true },
  });
  const long = parsedAsset.rests.find((one) => one.id === "long");
  assert.deepEqual(long.puts, [{ condition: "tranquility", when: { value: { derived: "tranquility" }, atLeast: 1 } }]);
  // And Wish's stress.
  assert.deepEqual(long.clear.conditions, ["tranquility", "wish_stressed", "strength_drained"]);
  assert.equal(parsedAsset.sheet.derived.at(-94).id, "tranquility", "new derived values go at the end");
  assert.ok(
    parsedAsset.sheet.lists.find((one) => one.id === "defenses").columns.some((one) => one.id === "tranquility"),
  );
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("way-of-the-open-hand-tranquility").rows.at(-1), {
    list: "defenses",
    values: { name: "Tranquility", tranquility: 1 },
  });
}
console.log("ruleset 0.217.0 Tranquility and Sanctuary in full regression checks passed");

// 0.218.0 (Capability API 1.427): Dispel Magic in full, and Cleansing Touch's pick.
{
  const entries = (file, sources = shippedCatalogSources) =>
    new Map(JSON.parse(sources.get(`catalogs/${file}.json`)).entries.map((entry) => [entry.id, entry]));
  const ends = {
    catalogs: ["spells"],
    upTo: 3,
    above: { check: { abilityModFromField: "spellcasting_ability" }, dc: 10 },
    zones: true,
  };
  const scroll = entries("magic_items").get("spell-scroll-dispel-magic").item.use;
  assert.deepEqual(
    [scroll.kind, scroll.range, scroll.targets, scroll.endsSpells, scroll.consumes, scroll.gate.difficulty],
    ["utility", 120, "any", ends, true, 13],
  );
  const staff = entries("magic_items")
    .get("staff-of-the-magi")
    .item.moreUses.find((more) => more.label === "Dispel Magic");
  assert.deepEqual(
    [staff.use.kind, staff.use.range, staff.use.endsSpells, staff.use.charges],
    ["utility", 120, ends, 3],
  );
}
console.log("ruleset 0.218.0 Dispel Magic in full and Cleansing Touch's pick regression checks passed");

// 0.219.0 (Capability API 1.428): Volley, Whirlwind Attack and Horde Breaker.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("hunter-multiattack-volley").mechanics, {
    kind: "utility",
    budget: "action",
    strikesWith: "ranged",
    area: { shape: "burst", size: 10 },
  });
  assert.deepEqual(features.get("hunter-multiattack-whirlwind-attack").mechanics, {
    kind: "utility",
    budget: "action",
    strikesWith: "melee",
    area: { shape: "burst", size: 5, around: true },
  });
  assert.deepEqual(
    ["hunter-multiattack", "hunter-multiattack-volley", "hunter-multiattack-whirlwind-attack"].map((id) => [
      features.get(id).exclusive,
      features.get(id).filters.level,
    ]),
    [
      [undefined, 11],
      ["hunter_multiattack", 11],
      ["hunter_multiattack", 11],
    ],
  );
  const breaker = features.get("hunter-hunters-prey-horde-breaker");
  assert.deepEqual(
    [breaker.mechanics, breaker.exclusive, breaker.filters.level],
    [{ kind: "utility", keepsOn: ["horde_breaker"] }, "hunter_hunters_prey", 3],
  );
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "horde_breaker"),
    { condition: "horde_breaker", strikesAgain: { within: 5 } },
  );
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "horde_breaker"));
}
console.log("ruleset 0.219.0 Volley, Whirlwind Attack and Horde Breaker regression checks passed");

// 0.220.0 (Capability API 1.429): Foe Slayer, Elemental Affinity and Natural Explorer.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const field = (id) => parsedAsset.sheet.fields.find((one) => one.id === id);
  assert.deepEqual(
    [field("favored_enemies").type, field("favored_terrain").type, field("draconic_damage_type").values],
    ["text", "text", ["none", "acid", "cold", "fire", "lightning", "poison"]],
  );
  const choices = parsedAsset.sheet.builder.steps.find((one) => one.id === "class_choices");
  assert.deepEqual(
    // On a step of their own.
    ["favored_enemies", "favored_terrain", "draconic_damage_type"].map((id) => [
      choices.fields.includes(id),
      true,
      choices.shownWhen[id],
    ]),
    [
      [true, true, { derived: "shows_level_ranger" }],
      [true, true, { derived: "shows_level_ranger" }],
      [true, true, { derived: "shows_level_sorcerer" }],
    ],
  );
  const rule = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(rule("foe_slayer").modifiers, [
    {
      to: "attacks",
      add: { abilityMod: "wis" },
      rescue: true,
      oncePer: "own-turn",
      orDamage: true,
      atTypesIn: ["favored_enemies"],
    },
  ]);
  assert.deepEqual(rule("elemental_affinity").resistIn, ["draconic_damage_type"]);
  assert.deepEqual(features.get("ranger-foe-slayer").mechanics, { kind: "utility", keepsOn: ["foe_slayer"] });
  const affinity = features.get("draconic-bloodline-elemental-affinity").mechanics;
  assert.deepEqual(
    [affinity.free, affinity.usesOf, affinity.applies, affinity.amends],
    [
      true,
      "Sorcery Points",
      [{ condition: "elemental_affinity", duration: { rounds: 600 } }],
      [{ catalogs: ["spells"], damageTypeIn: "draconic_damage_type", damageOnce: { abilityMod: "cha" } }],
    ],
  );
  assert.deepEqual(features.get("ranger-natural-explorer").mechanics.contextual, {
    modifiers: [{ to: "checks", abilities: ["int", "wis"], proficient: true, add: { derived: "proficiency_bonus" } }],
  });
}
console.log("ruleset 0.220.0 Foe Slayer, Elemental Affinity and Natural Explorer regression checks passed");

// 0.221.0 (Capability API 1.430): Escape the Horde and Multiattack Defense.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  const rule = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(rule("escape_the_horde").modifiers, [
    { to: "attacks-taken", mode: "disadvantage", opportunity: true },
  ]);
  assert.deepEqual(rule("multiattack_defense").modifiers, [{ to: "defense", flat: 4, afterHitBy: true }]);
  for (const condition of ["escape_the_horde", "multiattack_defense"])
    assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === condition));
  const pick = (id) => features.get(`hunter-defensive-tactics-${id}`);
  assert.deepEqual(
    [
      pick("escape-the-horde").mechanics,
      pick("escape-the-horde").exclusive,
      pick("multiattack-defense").mechanics,
      pick("multiattack-defense").exclusive,
      pick("steel-will").exclusive,
    ],
    [
      { kind: "utility", keepsOn: ["escape_the_horde"] },
      "hunter_defensive_tactics",
      { kind: "utility", keepsOn: ["multiattack_defense"] },
      "hunter_defensive_tactics",
      "hunter_defensive_tactics",
    ],
  );
  assert.equal(pick("multiattack-defense").filters.level, 7);
}
console.log("ruleset 0.221.0 Escape the Horde and Multiattack Defense regression checks passed");

// 0.222.0 (Capability API 1.432): Land's Stride and Unarmored Movement on walls and water.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  for (const id of ["ranger-lands-stride", "circle-of-the-land-lands-stride"])
    assert.deepEqual(features.get(id).mechanics, { kind: "utility", keepsOn: ["lands_stride"] });
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "lands_stride"),
    {
      condition: "lands_stride",
      ignoresHardGround: true,
      modifiers: [{ to: "saves", mode: "advantage", against: { actions: ["Entangle", "Wall of Thorns"] } }],
    },
  );
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "lands_stride"));
  assert.deepEqual(
    parsedAsset.combat.levels.find((one) => one.runsAcross),
    { derived: "unarmored_movement_runs", at: 1, runsAcross: true },
  );
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-93, -91).map((one) => one.id),
    ["unarmored_movement_9th", "unarmored_movement_runs"],
    "new derived values go at the end",
  );
  assert.deepEqual(parsedAsset.sheet.derived.find((one) => one.id === "unarmored_movement_runs").of, [
    { derived: "unarmored_movement_allowed" },
    { derived: "unarmored_movement_9th" },
  ]);
}
console.log("ruleset 0.222.0 Land's Stride and Unarmored Movement regression checks passed");
// 0.223.0 (Capability API 1.431 and 1.433): Intimidating Presence.
{
  const features = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries.map((entry) => [entry.id, entry]),
  );
  assert.deepEqual(features.get("path-of-the-berserker-intimidating-presence").mechanics, {
    kind: "debuff",
    targets: "enemy",
    range: 30,
    save: { save: "wis_save", onSuccess: "negates" },
    applies: [
      { condition: "frightened", duration: { rounds: 1, of: "source" }, endsAway: { beyond: 60, orUnseen: true } },
    ],
    sustains: { budget: "action" },
    oncePerTarget: { until: "long", whenSaved: true },
  });
}
console.log("ruleset 0.223.0 Intimidating Presence regression checks passed");

// 0.224.0 (Capability API 1.434): Sorcerous Restoration.
{
  const short = parsedAsset.rests.find((rest) => rest.id === "short");
  const { $comment, ...restoration } = short.restore.at(-1);
  assert.match($comment, /At 20th level, you regain 4 expended sorcery points/u);
  assert.deepEqual(restoration, {
    listPools: "counters",
    row: "Sorcery Points",
    by: { const: 4 },
    when: { value: { field: "level_sorcerer" }, atLeast: 20 },
  });
  assert.equal(
    parsedAsset.rests
      .find((rest) => rest.id === "long")
      .restore.some((step) => step.row !== undefined || step.when !== undefined),
    false,
  );
}
console.log("ruleset 0.224.0 Sorcerous Restoration regression checks passed");

// 0.225.0 (Capability API 1.435): Beast Spells and Archdruid.
{
  const derived = (id) => parsedAsset.sheet.derived.find((one) => one.id === id);
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-91, -89).map((one) => one.id),
    ["beast_spells", "archdruid"],
    "new derived values go at the end",
  );
  assert.deepEqual(
    [derived("beast_spells").table, derived("archdruid").table],
    [
      [
        [0, 0],
        [18, 1],
      ],
      [
        [0, 0],
        [20, 1],
      ],
    ],
  );
  assert.deepEqual(
    parsedAsset.combat.levels.filter((one) => one.shapeKeeps || one.waives).map(({ rowsWhere, ...one }) => one),
    [
      { derived: "beast_spells", at: 1, shapeKeeps: ["spells/*"] },
      { derived: "archdruid", at: 1, waives: ["verbal", "somatic", "material"] },
    ],
  );
  assert.deepEqual(
    parsedAsset.combat.components.map((one) => one.id),
    ["verbal", "somatic", "material", "material_cost"],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "wild_shaped").forbids, {
    components: ["material", "material_cost"],
  });
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((entry) => [entry.id, entry]),
  );
  // A material with a cost or consumed is material_cost too, the source's flags or the printed material.
  for (const id of ["revivify", "stoneskin", "raise-dead", "identify", "greater-restoration"])
    assert.ok(spells.get(id).mechanics.components.includes("material_cost"), id);
  for (const id of ["fireball", "acid-arrow", "barkskin"])
    assert.ok(!spells.get(id).mechanics.components.includes("material_cost"), id);
}
console.log("ruleset 0.225.0 Beast Spells and Archdruid regression checks passed");

// 0.226.0 (Capability API 1.436): Rage ends on an idle turn, and Persistent Rage.
{
  const raging = () => parsedAsset.combat.conditions.find((one) => one.condition === "raging");
  assert.deepEqual(raging().endsIdle, { unless: { value: { field: "level_barbarian" }, atLeast: 15 } });
  assert.deepEqual(
    parsedAsset.combat.conditions.filter((one) => one.endsIdle).map((one) => one.condition),
    ["raging"],
  );
}
console.log("ruleset 0.226.0 Rage idle ending and Persistent Rage regression checks passed");

// 0.227.0 (Capability API 1.438): Beast Spells and Archdruid reach only druid spells, and Rage stops
// casting and concentrating and ends when the barbarian goes down.
{
  const raging = parsedAsset.combat.conditions.find((one) => one.condition === "raging");
  assert.deepEqual([raging.forbids, raging.endsWhenHolder.downed], [{ casts: ["spells"], concentration: true }, true]);
  const druidRows = { list: "spells", column: "class", is: ["druid", "any"] };
  assert.deepEqual(
    parsedAsset.combat.levels.filter((one) => one.rowsWhere).map((one) => [one.derived, one.rowsWhere]),
    [
      ["beast_spells", druidRows],
      ["archdruid", druidRows],
    ],
  );
}
console.log("ruleset 0.227.0 druid-only Beast Spells and Archdruid, and Rage's limits regression checks passed");

// 0.228.0 (Capability API 1.439): Divine Sense finds celestials, fiends and undead within 60 feet that are
// not behind total cover until the end of the paladin's next turn.
{
  const sense = parsedAsset.combat.conditions.find((one) => one.condition === "divine_sense");
  assert.deepEqual(sense, {
    condition: "divine_sense",
    aware: { within: 60, of: { types: ["celestial", "fiend", "undead"] }, uncovered: true },
  });
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "divine_sense" && one.label === "Divine Sense"));
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(features.find((one) => one.id === "paladin-divine-sense").mechanics, {
    kind: "buff",
    targets: "self",
    range: 0,
    applies: [{ condition: "divine_sense", duration: { rounds: 1, of: "source" } }],
  });
}
console.log("ruleset 0.228.0 Divine Sense regression checks passed");

// 0.229.0 (Capability API 1.440): Rage ends when the barbarian is knocked unconscious, by Sleep too.
{
  const raging = parsedAsset.combat.conditions.find((one) => one.condition === "raging");
  assert.deepEqual(raging.endsWhenHolder, { downed: true, gains: ["unconscious", "asleep", "slept"] });
}
console.log("ruleset 0.229.0 Rage ends when knocked unconscious regression checks passed");

// 0.230.0 (Capability API 1.442): the caster picks what Lesser Restoration ends, and the Class
// features step takes up to 40 picks.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  // Greater Restoration already picks through its modes (cureOneOf, 1.204); Lesser Restoration now picks too.
  assert.deepEqual(
    ["greater-restoration", "lesser-restoration"].map(
      (id) => spells.find((one) => one.id === id).mechanics.ends.chosen,
    ),
    [undefined, true],
  );
  const scrolls = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.filter((one) =>
    JSON.stringify(one).includes('"chosen":true'),
  );
  assert.ok(scrolls.length >= 1, "its scroll picks too");
  assert.equal(
    parsedAsset.sheet.builder.steps.find((one) => one.id === "features").takesAll,
    true,
    "0.375.0 takes every feature, no cap",
  );
}
console.log("ruleset 0.230.0 picked Lesser Restoration and 40 feature picks regression checks passed");

// 0.231.0 (Capability API 1.443, 1.444): Divine Intervention on a percentile roll, and Primeval Awareness
// sensing only presence.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const intervention = features.find((one) => one.id === "cleric-divine-intervention");
  assert.deepEqual(
    intervention.rows.filter((row) => row.list === "counters").map((row) => row.values),
    [
      { name: "Divine Intervention", max: 1, recharge: "week" },
      { name: "Unanswered Intervention", max: 1, recharge: "long" },
    ],
  );
  assert.deepEqual(intervention.mechanics, {
    kind: "buff",
    targets: "self",
    range: 0,
    applies: [{ condition: "divine_intervention", duration: { rounds: 1, of: "source" } }],
    usesOf: "Divine Intervention",
    chance: {
      sides: 100,
      atMost: { field: "level_cleric" },
      sure: { value: { field: "level_cleric" }, atLeast: 20 },
      failUses: "Unanswered Intervention",
    },
  });
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "primeval_awareness").presence, {
    within: 5280,
    of: { types: ["aberration", "celestial", "dragon", "elemental", "fey", "fiend", "undead"] },
  });
  for (const id of ["divine_intervention", "primeval_awareness"])
    assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === id));
}
console.log("ruleset 0.231.0 Divine Intervention and Primeval Awareness regression checks passed");

// 0.232.0 (Capability API 1.445): Divine Intervention back after seven days of game time.
{
  const counters = parsedAsset.sheet.lists.find((one) => one.id === "counters");
  assert.deepEqual(counters.pools.rechargeDays, { week: 7 });
  const recharge = counters.columns.find((one) => one.id === "recharge");
  assert.deepEqual(recharge.values, ["short", "long", "week", "none"]);
  assert.equal(recharge.valueLabels.week, "Week (7 days)");
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const intervention = features.find((one) => one.id === "cleric-divine-intervention");
  assert.deepEqual(
    intervention.rows.filter((row) => row.list === "counters").map((row) => row.values.recharge),
    ["week", "long"],
  );
  assert.match(intervention.summary ?? intervention.description ?? "", /back after 7 days/u);
  // No rest gives a week row back.
  for (const rest of parsedAsset.rests ?? parsedAsset.sheet.rests ?? [])
    for (const restore of rest.restore ?? [])
      if (restore.listPools === "counters" && restore.recharge) assert.ok(!restore.recharge.includes("week"), rest.id);
}
console.log("ruleset 0.232.0 Divine Intervention after seven days regression checks passed");

// 0.234.0 (Capability API 1.447, 1.448): Primeval Awareness a minute per slot level, and 6 miles in favored terrain.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(features.find((one) => one.id === "ranger-primeval-awareness").mechanics, {
    kind: "buff",
    targets: "self",
    range: 0,
    cost: [{ pool: "slots_1", amount: 1 }],
    applies: [
      { condition: "primeval_awareness", duration: { rounds: 10, perStep: 10 } },
      { condition: "primeval_awareness_terrain", duration: { rounds: 10, perStep: 10 } },
    ],
    appliesOneOf: true,
  });
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "primeval_awareness_terrain").presence,
    {
      within: 31680,
      of: { types: ["aberration", "celestial", "dragon", "elemental", "fey", "fiend", "undead"] },
    },
  );
  assert.equal(
    parsedAsset.sheet.live.conditions.find((one) => one.id === "primeval_awareness_terrain")?.label,
    "Primeval Awareness (favored terrain)",
  );
}
console.log("ruleset 0.234.0 Primeval Awareness in full regression checks passed");

// 0.235.0 (Capability API 1.449): a summoner sends its summons away.
{
  const creatures = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries;
  const summons = creatures.flatMap((one) =>
    one.creature.actions
      .filter((action) => /^Summon /u.test(action.name))
      .map((action) => [one.id, action.calls.dismissible]),
  );
  assert.equal(summons.length, 10);
  assert.ok(
    summons.every(([, dismissible]) => dismissible === true),
    JSON.stringify(summons),
  );
}
console.log("ruleset 0.235.0 dismissing summons regression checks passed");

// 0.236.0 (Capability API 1.450): Divine Word.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const word = spells.find((one) => one.id === "divine-word").mechanics;
  assert.deepEqual(
    word.applies.map((one) => [one.condition, one.duration.rounds, one.targetHealthAtMost]),
    [
      ["deafened", 10, 50],
      ["deafened", 100, 40],
      ["blinded", 100, 40],
      ["deafened", 600, 30],
      ["blinded", 600, 30],
      ["stunned", 600, 30],
    ],
  );
  assert.deepEqual(
    [
      word.kind,
      word.targetCount,
      word.save,
      word.killsAtMost,
      word.dismisses,
      word.dismissesIs,
      word.budget,
      word.needs,
    ],
    [
      "debuff",
      20,
      { save: "cha_save", onSuccess: "negates" },
      20,
      true,
      { types: ["celestial", "elemental", "fey", "fiend"] },
      "bonus",
      ["hearing"],
    ],
  );
}
console.log("ruleset 0.236.0 Divine Word regression checks passed");

// 0.237.0 (Capability API 1.451): Glyph of Warding's explosive runes.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const glyphs = spells.filter((one) => one.id.startsWith("glyph-of-warding"));
  assert.deepEqual(
    glyphs.map((one) => [one.id, one.mechanics?.damageType]),
    [
      ["glyph-of-warding", "acid"],
      ["glyph-of-warding-cold", "cold"],
      ["glyph-of-warding-fire", "fire"],
      ["glyph-of-warding-lightning", "lightning"],
      ["glyph-of-warding-thunder", "thunder"],
    ],
  );
  const { damageType: _, cost: __, components: ___, material: ____, ...runes } = glyphs[0].mechanics;
  assert.deepEqual(runes, {
    kind: "attack",
    range: 5,
    area: { shape: "burst", size: 5 },
    targetCount: 4,
    save: { save: "dex_save", onSuccess: "half" },
    amount: { dice: "5d8" },
    perCostStep: { dice: "1d8" },
    qualities: ["magical"],
    // The spell glyph rides on the spell's own entry since 0.239.0.
    zone: {
      rounds: 1000,
      triggers: [],
      detonates: { entered: true, within: 20, stores: true },
      // Hidden and outlasting since 0.240.0.
      hidden: { check: "investigation" },
      outlasts: true,
    },
    // An hour to cast: set up before a fight only since 0.241.0.
    beforeFight: true,
  });
}
console.log("ruleset 0.237.0 Glyph of Warding regression checks passed");

// 0.238.0 (Capability API 1.452): Magic Circle and Hallow keep the five kinds out.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const kinds = ["celestial", "elemental", "fey", "fiend", "undead"];
  const cantGive = [
    "charmed",
    "charmed_by_person",
    "charmed_by_creature",
    "dominated",
    "frightened",
    "antipathy_frightened",
    "fear_fleeing",
    "fear_cone_fleeing",
    // Possession too.
    "possessed",
  ];
  const circles = spells.filter((one) => one.id.startsWith("magic-circle"));
  assert.deepEqual(
    circles.map((one) => [
      one.id,
      one.label,
      one.mechanics?.zone.keepsOut.is.types,
      one.mechanics?.zone.keepsOut.way ?? "in",
    ]),
    [
      ["magic-circle", "Magic Circle", kinds, "in"],
      ...kinds.map((kind) => [
        `magic-circle-${kind}`,
        `Magic Circle (${{ fey: "fey", undead: "undead" }[kind] ?? `${kind}s`})`,
        [kind],
        "in",
      ]),
      ["magic-circle-reversed", "Magic Circle (reversed)", kinds, "out"],
      ...kinds.map((kind) => [
        `magic-circle-reversed-${kind}`,
        `Magic Circle (reversed, ${{ fey: "fey", undead: "undead" }[kind] ?? `${kind}s`})`,
        [kind],
        "out",
      ]),
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );
  const {
    cost: _,
    components: __,
    material: _m,
    ...circle
  } = circles.find((one) => one.id === "magic-circle").mechanics;
  assert.deepEqual(circle, {
    kind: "utility",
    range: 10,
    targets: "any",
    area: { shape: "burst", size: 10 },
    zone: {
      rounds: 600,
      triggers: [],
      atCast: false,
      keepsOut: { is: { types: kinds }, attacksInto: "disadvantage", cantGive },
      outlasts: true,
    },
    // A minute to cast, ten rounds.
    castingRounds: 10,
  });
  const { cost: ___, components: ____, material: _h, ...hallow } = spells.find((one) => one.id === "hallow").mechanics;
  assert.deepEqual(hallow, {
    kind: "utility",
    range: 0,
    targets: "any",
    area: { shape: "burst", size: 60 },
    // Freeing whoever steps in, and set up before a fight only.
    zone: {
      rounds: 1000,
      triggers: [],
      atCast: false,
      keepsOut: { is: { types: kinds }, cantGive, frees: cantGive },
      outlasts: true,
    },
    beforeFight: true,
  });
}
console.log("ruleset 0.238.0 Magic Circle and Hallow regression checks passed");

// 0.239.0 (Capability API 1.453 and 1.454): Symbol, and Glyph of Warding's spell glyph.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  // Fear and Hopelessness joined in 0.240.0.
  const symbols = spells.filter(
    (one) => one.id.startsWith("symbol") && !["symbol-fear", "symbol-hopelessness"].includes(one.id),
  );
  assert.deepEqual(
    symbols.map((one) => [
      one.id,
      one.mechanics?.kind,
      one.mechanics?.save.save,
      one.mechanics?.applies?.[0].condition ?? one.mechanics?.damageType,
    ]),
    [
      ["symbol", "attack", "con_save", "necrotic"],
      ["symbol-discord", "debuff", "con_save", "symbol_discord"],
      ["symbol-insanity", "debuff", "int_save", "symbol_insane"],
      ["symbol-pain", "debuff", "con_save", "incapacitated"],
      ["symbol-sleep", "debuff", "wis_save", "slept"],
      ["symbol-stunning", "debuff", "wis_save", "stunned"],
    ],
  );
  for (const symbol of symbols)
    assert.deepEqual(symbol.mechanics.zone, {
      rounds: 1000,
      triggers: [],
      hidden: { check: "investigation" },
      outlasts: true,
      detonates: {
        entered: true,
        within: 60,
        becomes: { size: 60, rounds: 100, triggers: ["enter", "turn-end"], lights: { bright: 0, dim: 60 } },
      },
    });
  assert.equal(spells.find((one) => one.id === "symbol").mechanics.amount.dice, "10d10");
  assert.deepEqual(
    spells
      .filter((one) => one.id.startsWith("glyph-of-warding"))
      .map((one) => [one.id, one.mechanics?.zone.detonates.stores ?? false]),
    [
      ["glyph-of-warding", true],
      ["glyph-of-warding-cold", false],
      ["glyph-of-warding-fire", false],
      ["glyph-of-warding-lightning", false],
      ["glyph-of-warding-thunder", false],
    ],
  );
}
console.log("ruleset 0.239.0 Symbol and spell glyph regression checks passed");

// 0.240.0 (Capability API 1.455 to 1.457): hidden glyphs, spells outlasting their caster, Symbol's Fear and Hopelessness.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  assert.deepEqual(
    parsedAsset.combat.checks.find((check) => check.id === "investigation"),
    { id: "investigation", label: "Investigation", value: { skillMod: "investigation" } },
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((entry) => [entry.id, entry.creature]),
  );
  // A sphinx prints Investigation; an ogre gives its Intelligence modifier.
  assert.equal(creatures.get("ogre").checks.investigation, -3);
  assert.deepEqual(
    [
      ...new Set(
        spells
          .filter((one) => one.mechanics?.zone?.hidden)
          .map((one) => one.id.replace(/-[a-z]+$/u, "").replace(/^glyph-of$/u, "glyph-of-warding")),
      ),
    ].sort(),
    ["glyph-of-warding", "symbol"],
  );
  assert.deepEqual(
    [
      ...new Set(
        spells
          .filter((one) => one.mechanics?.zone?.outlasts)
          .map((one) => one.id.replace(/^(magic-circle|symbol|glyph-of-warding|hallow)-.*$/u, "$1")),
      ),
    ].sort(),
    // Forcecage's box.
    [
      "forbiddance",
      "forcecage",
      "forcecage-box",
      "glyph-of-warding",
      "grease",
      "guardian-of-faith",
      "hallow",
      "magic-circle",
      "plant-growth",
      "prismatic-wall",
      "symbol",
    ],
  );
  assert.ok(spells.filter((one) => one.mechanics?.zone?.outlasts).every((one) => !one.mechanics?.concentration));
  const fear = spells.find((one) => one.id === "symbol-fear").mechanics;
  assert.deepEqual(
    [fear.save.save, fear.applies.map((one) => one.condition)],
    ["wis_save", ["frightened", "symbol_fleeing"]],
  );
  const hope = spells.find((one) => one.id === "symbol-hopelessness").mechanics;
  assert.deepEqual([hope.save.save, hope.applies.map((one) => one.condition)], ["cha_save", ["symbol_hopeless"]]);
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  assert.deepEqual(conditions.get("symbol_hopeless").effects, ["cannot-harm"]);
  assert.deepEqual(conditions.get("symbol_fleeing").behavior, {
    moves: "away",
    from: "point",
    drops: { slots: ["hands"], tags: ["held"], at: "applied" },
  });
}
console.log("ruleset 0.240.0 hidden glyphs, outlasting and Symbol's Fear and Hopelessness regression checks passed");

// 0.241.0 (Capability API 1.458 to 1.462): Magic Circle reversed wards those outside, Hallow frees and
// binds an extra effect, minute-long casting over ten rounds, and glyphs and Hallow set up before a fight.
{
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const byId = new Map(spells.map((one) => [one.id, one.mechanics]));
  const cantGive = byId.get("magic-circle").zone.keepsOut.cantGive;
  // "preventing a creature of the specified type from leaving the cylinder and protecting targets outside it"
  for (const id of ["magic-circle-reversed", "magic-circle-reversed-fiend"])
    assert.deepEqual(
      [byId.get(id).zone.keepsOut.way, byId.get(id).zone.keepsOut.attacksInto, byId.get(id).zone.keepsOut.cantGive],
      ["out", "disadvantage", cantGive],
      id,
    );
  // "Any creature charmed, frightened, or possessed by such a creature is no longer ... upon entering the area."
  assert.deepEqual(byId.get("hallow").zone.keepsOut.frees, byId.get("hallow").zone.keepsOut.cantGive);
  // Hallow's extra effects, each its own entry, a Charisma save to ignore one until leaving.
  const types = ["acid", "cold", "fire", "force", "lightning", "necrotic", "poison", "psychic", "radiant", "thunder"];
  assert.deepEqual(
    spells.filter((one) => one.id.startsWith("hallow-")).map((one) => one.id),
    [
      "hallow-courage",
      "hallow-darkness",
      "hallow-daylight",
      ...types.map((type) => `hallow-energy-protection-${type}`),
      ...types.map((type) => `hallow-energy-vulnerability-${type}`),
      "hallow-extradimensional-interference",
      "hallow-fear",
      "hallow-silence",
    ],
  );
  // Each on a creature type picked as it is cast.
  const save = { save: "cha_save", ignoresUntilLeaves: true };
  const chooses = "type";
  assert.deepEqual(byId.get("hallow-courage").zone.inside, { conditions: ["couraged"], save, chooses });
  assert.deepEqual(byId.get("hallow-fear").zone.inside, { conditions: ["frightened"], save, chooses });
  assert.deepEqual(byId.get("hallow-energy-protection-force").zone.inside, {
    conditions: ["resist_force"],
    save,
    chooses,
  });
  assert.deepEqual(byId.get("hallow-energy-vulnerability-fire").zone.inside, {
    conditions: ["hallow_vulnerable_fire"],
    save,
    chooses,
  });
  assert.deepEqual(
    parsedAsset.combat.conditions.find((entry) => entry.condition === "hallow_vulnerable_fire").vulnerable,
    ["fire"],
  );
  assert.deepEqual(byId.get("hallow-darkness").zone.dispelsLight, { upTo: 4 });
  assert.deepEqual(
    [byId.get("hallow-daylight").zone.lights, byId.get("hallow-daylight").zone.dispelsDark],
    [
      { bright: 60, dim: 0 },
      { upTo: 4, within: 60 },
    ],
  );
  assert.deepEqual(byId.get("hallow-silence").zone.forbids, { components: ["verbal"] });
  // A minute to cast is ten rounds; longer, a zone is set up before a fight only.
  for (const id of ["magic-circle", "symbol", "symbol-fear", "conjure-elemental", "foresight", "regenerate"])
    assert.equal(byId.get(id).castingRounds, 10, id);
  assert.equal(byId.get("fireball").castingRounds, undefined);
  // Every other spell that long.
  for (const one of spells.filter((entry) => /^(glyph-of-warding|hallow)(-|$)/u.test(entry.id)))
    assert.equal(one.mechanics?.beforeFight, true, one.id);
  // SRD 5.1, Spell Scroll: "you can use an action to read the scroll and cast its spell", whatever its
  // casting time: a scroll of Symbol is read in one action, a scroll of Glyph of Warding in a fight.
  const scrolls = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  assert.deepEqual(
    [
      scrolls.get("spell-scroll-symbol").use.castingRounds,
      scrolls.get("spell-scroll-glyph-of-warding").use.beforeFight,
      scrolls.get("spell-scroll-glyph-of-warding").use.budget,
    ],
    [undefined, undefined, "action"],
  );
}
console.log(
  "ruleset 0.241.0 reversed circles, Hallow's effects, casting over rounds and set-up zones regression checks passed",
);
console.log(
  "ruleset 0.242.0 curses, steering, set-up spells, Hallow's kinds and teleport bans regression checks passed",
);

// 0.243.0 (Capability API 1.468): Prismatic Spray's rays, a d8 for each target.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spray = catalog("spells").find((one) => one.id === "prismatic-spray").mechanics;
  const scroll = catalog("magic_items").find((one) => one.id === "spell-scroll-prismatic-spray").item.use;
  // "roll a d8 to determine which color ray affects it", each color its own damage or condition.
  assert.equal(spray.rays.dice, "1d8");
  assert.deepEqual(
    spray.rays.rows.map((row) => [row.atMost, row.label, row.damageType ?? row.applies?.[0] ?? `again ${row.again}`]),
    [
      [1, "Red", "fire"],
      [2, "Orange", "acid"],
      [3, "Yellow", "lightning"],
      [4, "Green", "poison"],
      [5, "Blue", "cold"],
      [6, "Indigo", "restrained"],
      [7, "Violet", "blinded"],
      [8, "Special", "again 2"],
    ],
  );
  assert.deepEqual(spray.save, { save: "dex_save", onSuccess: "half" });
  // Indigo: "three successes ... the spell ends. If it fails its save three times, it permanently turns to
  // stone"; Violet: "If it fails that saving throw, the creature is transported to another plane".
  assert.deepEqual(spray.applies[0].saveEnds, {
    save: "con_save",
    at: "turn-end",
    successes: 3,
    failures: { count: 3, becomes: "petrified" },
  });
  // On the caster's turn, and out of the fight (1.483).
  assert.deepEqual(spray.applies[1].saveEnds, {
    save: "wis_save",
    at: "source-turn-start",
    failures: { count: 1, dismisses: true },
  });
  // The scroll rolls the same rays.
  assert.deepEqual(scroll.rays, spray.rays);
  assert.deepEqual(scroll.applies, spray.applies);
}
console.log("ruleset 0.243.0 Prismatic Spray rays regression checks passed");

// Capability API 1.469 to 1.473: Bestow Curse's nine curses on one entry, lasting by the slot
// and its necrotic on every spell, Compulsion acting before it walks, and Aid and Heroes' Feast raising
// the hit point maximum.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const features = new Map(catalog("features").map((one) => [one.id, one.mechanics]));
  const scrolls = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const sheet = new Set(parsedAsset.sheet.live.conditions.map((entry) => entry.id));
  // Bestow Curse: all nine curses picked on one entry; "concentration, up to 10 minutes" from a 4th-level
  // slot, "8 hours" from a 5th with no concentration, "24 hours" from a 7th.
  const curse = spells.get("bestow-curse");
  // "until dispelled" from a 9th (1.482).
  const lasting = { rounds: 10, bySteps: [100, 4800, 4800, 14400, 14400, "until-dispelled"] };
  const nine = ["str", "dex", "con", "int", "wis", "cha", "attacks", "wasted", "necrotic"];
  assert.deepEqual(
    curse.applies,
    nine.map((one) => ({ condition: `cursed_${one}`, duration: lasting })),
  );
  assert.deepEqual([curse.appliesOneOf, curse.concentration, curse.concentrationBelowStep], [true, true, 2]);
  assert.equal(spells.has("bestow-curse-ability"), false);
  assert.equal(scrolls.has("spell-scroll-bestow-curse-ability"), false);
  assert.equal(features.has("signature-bestow-curse-ability"), false);
  for (const carrier of [
    features.get("invocation-sign-of-ill-omen"),
    features.get("signature-bestow-curse"),
    scrolls.get("spell-scroll-bestow-curse").use,
  ]) {
    assert.deepEqual(carrier.applies, curse.applies);
    assert.equal(carrier.appliesOneOf, true);
  }
  // "your attacks and spells deal an extra 1d8 necrotic damage": saves' damage too.
  assert.deepEqual(conditions.get("cursed_necrotic").modifiers, [
    { to: "damage-taken", attacks: "any", fromSource: true, dice: "1d8", damageType: "necrotic", alsoUnrolled: true },
  ]);
  // Compulsion: "It can take its action before it moves."
  assert.deepEqual(conditions.get("compelled").behavior, { moves: "toward", from: "steered", walks: "after" });
  // Aid: up to three, 5 more hit points and maximum, 5 more for each slot above 2nd; Heroes' Feast 2d10.
  const aid = spells.get("aid");
  assert.deepEqual(
    [aid.kind, aid.targets, aid.targetCount, aid.applies],
    ["buff", "ally", 3, [{ condition: "aided", duration: { rounds: 4800 }, raisesMax: { flat: 5, perStep: 5 } }]],
  );
  assert.deepEqual(scrolls.get("spell-scroll-aid").use.applies, aid.applies);
  assert.deepEqual(spells.get("heroes-feast").applies, [
    { condition: "heroes_feast", duration: { rounds: 14400 }, raisesMax: { dice: "2d10" } },
  ]);
  // "The creature is cured of all diseases and poison".
  assert.deepEqual(spells.get("heroes-feast").ends, { conditions: ["disease", "poisoned"] });
  assert.ok(sheet.has("aided"));
  assert.ok(conditions.has("aided"));
}
console.log(
  "ruleset 0.244.0 nine curses, curse durations, unrolled necrotic, walking after acting and raised maxima regression checks passed",
);

// Capability API 1.474 to 1.483: Wish duplicating a spell, the black pudding and ochre jelly
// splitting, Freedom of Movement, the Periapt of Health and Ring of Feather Falling, the aboleth's curse
// off underwater, clocks up to a day, and Prismatic Spray's violet ray banishing on the caster's turn.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  // Wish: "duplicate any other spell of 8th level or lower".
  assert.deepEqual(spells.get("wish").duplicates, { catalog: "spells", upTo: 8 });
  // "it splits into two new puddings if it has at least 10 hit points ... Medium or smaller".
  for (const id of ["black-pudding", "ochre-jelly"])
    assert.deepEqual(creatures.get(id).splits, { by: ["lightning", "slashing"], atLeast: 10, smallest: "medium" });
  // Freedom of Movement: difficult terrain, and "spells and other magical effects can neither reduce
  // the target's speed nor cause the target to be paralyzed or restrained", for an hour.
  assert.deepEqual(spells.get("freedom-of-movement").applies, [
    { condition: "freedom_of_movement", duration: { rounds: 600 } },
  ]);
  // Its speed kept and its slipping free too (1.486).
  assert.deepEqual(conditions.get("freedom_of_movement"), {
    condition: "freedom_of_movement",
    ignoresHardGround: true,
    conditionImmunitiesFrom: [{ conditions: ["paralyzed", "restrained"], catalogs: ["spells", "magic_items"] }],
    speedKeptFrom: { catalogs: ["spells", "magic_items"] },
    slipsFree: { conditions: ["grappled", "restrained", "netted"], cost: 5, unlessCatalogs: ["spells", "magic_items"] },
  });
  // Mind Blank, 24 hours.
  assert.deepEqual(spells.get("mind-blank").applies, [{ condition: "mind_blank", duration: { rounds: 14400 } }]);
  // Periapt of Health: "immune to contracting any disease"; a disease already caught held off while worn.
  // Every disease, by its kind (1.484).
  assert.deepEqual(items.get("periapt-of-health").worn.suppresses, ["disease"]);
  assert.deepEqual(items.get("ring-of-feather-falling").worn, { fallsSafely: true });
  // The aboleth's curse: "can't regain hit points unless it is underwater".
  assert.deepEqual(conditions.get("aboleth_disease").whileOffTerrain, ["water"]);
  // Hunter's Mark: "up to 8 hours" from a 3rd- or 4th-level slot, "24 hours" from a 5th.
  assert.deepEqual(spells.get("hunters-mark").applies[0].duration, { rounds: 600, bySteps: [600, 4800, 4800, 14400] });
  // Violet: "Wisdom saving throw at the start of your next turn ... On a failed save, the creature is
  // transported to another plane".
  assert.deepEqual(spells.get("prismatic-spray").applies[1].saveEnds, {
    save: "wis_save",
    at: "source-turn-start",
    failures: { count: 1, dismisses: true },
  });
}
console.log(
  "ruleset 0.245.0 Wish, splitting, Freedom of Movement, worn holds, terrain holds, day-long clocks and violet's banishing regression checks passed",
);

// 0.246.0 (Capability API 1.479 to 1.481): Antipathy/Sympathy on an object, Find Familiar and seeing
// through a familiar or a willing humanoid, and the pact weapon's minute.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one]));
  const features = new Map(catalog("features").map((one) => [one.id, one]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = catalog("creatures");
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const sheet = new Set(parsedAsset.sheet.live.conditions.map((entry) => entry.id));
  // Antipathy/Sympathy: "The target can be ... an object or an area".
  for (const effect of ["antipathy", "sympathy"]) {
    const object = spells.get(`antipathysympathy-${effect}-object`).mechanics;
    assert.deepEqual(
      [object.targets, object.kindChoice, object.calls, object.applies, object.appliesToCalled],
      // Set down within its 60 feet.
      [
        "self",
        true,
        { creature: "creatures/enchanted-object", count: { flat: 1 }, initiative: "none", within: { distance: 60 } },
        [{ condition: effect, duration: { rounds: 14400 } }],
        true,
      ],
    );
    assert.equal(items.get(`spell-scroll-antipathysympathy-${effect}-object`).use.appliesToCalled, true);
    assert.equal(spells.get(`antipathysympathy-${effect}`).mechanics.targets, "any");
  }
  const stand = creatures.find((one) => one.id === "enchanted-object");
  assert.equal(stand.creature.type, "object");
  assert.ok(parsedAsset.combat.creatureTypes.types.some((one) => one.id === "object"));
  // Find Familiar: "bat, cat, crab, frog (toad), hawk, lizard, octopus, owl, poisonous snake, fish
  // (quipper), rat, raven, sea horse, spider, or weasel"; Pact of the Chain's "imp, pseudodragon, quasit,
  // or sprite".
  const tagged = (form) => creatures.filter((one) => one.filters.familiar?.includes(form)).map((one) => one.id);
  assert.equal(tagged("Find Familiar").length, 15);
  assert.deepEqual(tagged("Pact of the Chain"), ["imp", "pseudodragon", "quasit", "sprite"]);
  const familiar = spells.get("find-familiar").mechanics;
  assert.deepEqual(
    [familiar.calls, familiar.applies, familiar.appliesToCalled, familiar.appliesSelf],
    [
      // A celestial, fey or fiend (1.487), and with the pact an attack lent (1.488).
      // Within its 10 feet.
      {
        from: { catalog: "creatures", filters: { familiar: ["Find Familiar"] } },
        count: { flat: 1 },
        asTypes: ["celestial", "fey", "fiend"],
        within: { distance: 10 },
      },
      [{ condition: "familiar", duration: { rounds: 14400 } }],
      true,
      [
        { condition: "familiar_bond", duration: { rounds: 14400 } },
        {
          condition: "familiar_chain",
          duration: { rounds: 14400 },
          when: { value: { derived: "pact_chain" }, atLeast: 1 },
        },
      ],
    ],
  );
  // The pact's copy calls only its four special forms, which keep their own types.
  assert.deepEqual(spells.get("find-familiar-pact-of-the-chain").mechanics.calls.from.filters.familiar, [
    "Find Familiar",
    "Pact of the Chain",
  ]); // every form
  assert.equal(spells.get("find-familiar-pact-of-the-chain").filters.kind, "special function");
  assert.equal(features.get("pact-of-the-chain").rows[1].values.name, "Find Familiar (Pact of the Chain)");
  assert.deepEqual(items.get("spell-scroll-find-familiar").use.appliesSelf, familiar.appliesSelf);
  assert.deepEqual(conditions.get("familiar").effects, ["cannot-harm"]);
  assert.deepEqual(conditions.get("familiar_bond").actions, ["spells/find-familiar-see"]);
  assert.equal(conditions.get("seen_through").lendsSenses, true);
  for (const id of ["familiar", "familiar_bond", "seen_through"]) assert.ok(sheet.has(id), id);
  // "As an action, you can see through your familiar's eyes ... until the start of your next turn ...
  // you are deaf and blind with regard to your own senses."
  const blinding = [
    { condition: "blinded", duration: { rounds: 1 } },
    { condition: "deafened", duration: { rounds: 1 } },
  ];
  const look = spells.get("find-familiar-see").mechanics;
  assert.deepEqual(
    [look.budget, look.targets, look.applies, look.appliesSelf],
    ["action", "ally", [{ condition: "seen_through", duration: { rounds: 1 } }], blinding],
  );
  // Only one's own familiar (1.487).
  assert.deepEqual(look.targetTypes, { calledBySelf: true });
  const voice = features.get("invocation-voice-of-the-chain-master").mechanics;
  assert.deepEqual(
    [voice.free, voice.applies, voice.appliesSelf],
    [true, [{ condition: "seen_through", duration: { rounds: 14400 } }], undefined],
  );
  const gaze = features.get("invocation-gaze-of-two-minds").mechanics;
  assert.deepEqual(
    [gaze.budget, gaze.range, gaze.targetTypes, gaze.appliesSelf],
    ["action", 0, { is: { types: ["humanoid"] } }, blinding],
  );
  // "Your pact weapon disappears if it is more than 5 feet away from you for 1 minute or more."
  assert.deepEqual(features.get("pact-of-the-blade").mechanics.conjures.vanishes, { beyond: 5, rounds: 10 });
}
console.log(
  "ruleset 0.246.0 familiars, seeing through, Antipathy/Sympathy on an object and the pact weapon's minute regression checks passed",
);

// Capability API 1.484 to 1.486: the Periapt of Health holding off every disease, Continual
// Flame until dispelled, Freedom of Movement's speed and slipping free, the Ring of Free Action, and
// Holy Aura's ward.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const sheet = new Set(parsedAsset.sheet.live.conditions.map((entry) => entry.id));
  // Periapt of Health: every disease held off, Contagion's first days among them.
  const diseases = parsedAsset.combat.conditions
    .filter((entry) => entry.kinds?.includes("disease"))
    .map((entry) => entry.condition);
  assert.ok(diseases.length > 12 && diseases.includes("contagion_filth_fever"));
  assert.deepEqual(items.get("periapt-of-health").worn, { conditionImmunities: ["disease"], suppresses: ["disease"] });
  // Continual Flame: "until dispelled".
  assert.deepEqual(spells.get("continual-flame").applies, [
    { condition: "continual_flame", duration: "until-dispelled" },
  ]);
  // Ring of Free Action: "magic can neither reduce your speed nor cause you to be paralyzed or restrained".
  // And hard going at full speed (1.489).
  assert.deepEqual(items.get("ring-of-free-action").worn, {
    conditionImmunitiesFrom: [{ conditions: ["paralyzed", "restrained"], catalogs: ["spells", "magic_items"] }],
    speedKeptFrom: { catalogs: ["spells", "magic_items"] },
    ignoresHardGround: true,
  });
  // Holy Aura: 30 feet, on the caster's side; no save of its own. The ward goes on each
  // creature chosen as it is cast, not an aura.
  const aura = spells.get("holy-aura");
  assert.deepEqual(
    [aura.kind, aura.targets, aura.range, aura.save, aura.concentration, aura.applies],
    ["buff", "ally", 30, undefined, true, [{ condition: "holy_aura_warded", duration: { rounds: 10 } }]],
  );
  assert.equal(conditions.get("holy_aura"), undefined);
  assert.deepEqual(conditions.get("holy_aura_warded"), {
    condition: "holy_aura_warded",
    light: { bright: 0, dim: 5 },
    effects: ["attacks-against-disadvantage"],
    modifiers: [{ to: "saves", mode: "advantage" }],
    // The flash (1.489).
    whenHit: conditions.get("holy_aura_warded").whenHit,
  });
  assert.ok(!sheet.has("holy_aura") && sheet.has("holy_aura_warded"));
}
console.log(
  "ruleset 0.247.0 the periapt's every disease, until dispelled, freedom of movement and Holy Aura regression checks passed",
);

// 0.248.0 (Capability API 1.487 to 1.490): a familiar's type and only one's own, Pact of the Chain's lent
// attack, the Ring of Free Action's hard going, Holy Aura's flash and Prismatic Wall's layers.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const features = new Map(catalog("features").map((one) => [one.id, one]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const conditions = new Map(parsedAsset.combat.conditions.map((entry) => [entry.condition, entry]));
  const sheet = new Set(parsedAsset.sheet.live.conditions.map((entry) => entry.id));
  // Find Familiar: "it is a celestial, fey, or fiend (your choice) instead of a beast"; the pact's four
  // special forms keep their own.
  for (const id of ["find-familiar", "spell-mastery-find-familiar"]) {
    const mechanics = id === "find-familiar" ? spells.get(id) : features.get(id).mechanics;
    assert.deepEqual(mechanics.calls.asTypes, ["celestial", "fey", "fiend"], id);
  }
  assert.deepEqual(items.get("spell-scroll-find-familiar").use.calls, spells.get("find-familiar").calls);
  // The pact's copy calls every form, as a celestial, fey or fiend.
  assert.deepEqual(spells.get("find-familiar-pact-of-the-chain").calls.asTypes, ["celestial", "fey", "fiend"]);
  // "You learn the find familiar spell": the pact's own copy, one row.
  assert.deepEqual(
    features
      .get("pact-of-the-chain")
      .rows.slice(1)
      .map((row) => row.values.name),
    ["Find Familiar (Pact of the Chain)"],
  );
  // "your familiar": seeing through its eyes and Voice of the Chain Master, only one's own.
  assert.deepEqual(spells.get("find-familiar-see").targetTypes, { calledBySelf: true });
  assert.deepEqual(features.get("invocation-voice-of-the-chain-master").mechanics.targetTypes, { calledBySelf: true });
  assert.deepEqual(features.get("invocation-gaze-of-two-minds").mechanics.targetTypes, { is: { types: ["humanoid"] } });
  // Pact of the Chain: "forgo one of your own attacks to allow your familiar to make one attack of its
  // own with its reaction", on the bond while the sheet holds the pact.
  assert.deepEqual(conditions.get("familiar_chain"), {
    condition: "familiar_chain",
    lendsStrikes: { budget: "reaction" },
  });
  assert.ok(sheet.has("familiar_chain"));
  for (const id of ["find-familiar", "find-familiar-pact-of-the-chain"])
    assert.deepEqual(spells.get(id).appliesSelf.at(-1), {
      condition: "familiar_chain",
      duration: { rounds: 14400 },
      when: { value: { derived: "pact_chain" }, atLeast: 1 },
    });
  // Ring of Free Action: "difficult terrain doesn't cost you extra movement".
  assert.equal(items.get("ring-of-free-action").worn.ignoresHardGround, true);
  // Holy Aura: "Creatures of your choice in that radius when you cast this spell", and "when a fiend or
  // an undead hits an affected creature with a melee attack ... Constitution saving throw or be blinded
  // until the spell ends", at the caster's DC: the ward on each chosen, the scroll's at its own DC.
  assert.deepEqual(
    [spells.get("holy-aura").targets, spells.get("holy-aura").range, spells.get("holy-aura").targetCount],
    ["ally", 30, 12],
  );
  assert.equal(items.get("spell-scroll-holy-aura").use.saveDifficulty, 18);
  assert.deepEqual(conditions.get("holy_aura_warded").whenHit, {
    blow: "melee",
    from: { types: ["fiend", "undead"] },
    save: { save: "con_save" },
    applies: [{ condition: "blinded", duration: { rounds: 10 } }],
  });
  // Prismatic Wall: a wall 90 feet long or a sphere 30 across, seven layers each a Dexterity save.
  const wall = spells.get("prismatic-wall");
  assert.deepEqual(
    [wall.kind, wall.area, wall.save, wall.amount, wall.concentration],
    [
      "attack",
      { shape: "wall", size: 90, ring: 30 },
      { save: "dex_save", onSuccess: "half" },
      { dice: "10d6" },
      undefined,
    ],
  );
  assert.deepEqual(wall.applies, spells.get("prismatic-spray").applies);
  assert.deepEqual(
    [wall.zone.rounds, wall.zone.triggers, wall.zone.atCast, wall.zone.lights],
    [100, ["enter"], false, { bright: 100, dim: 100 }],
  );
  // Opaque, and its layers say what passes and it spares whom its caster picks.
  const layers = wall.zone.layers;
  assert.deepEqual(
    layers.rows.map((row) => [row.id, row.damageType ?? row.applies?.[0], row.endedBy]),
    [
      ["red", "fire", { damage: { types: ["cold"], atLeast: 25 } }],
      ["orange", "acid", { wind: true }],
      ["yellow", "lightning", { damage: { types: ["force"], atLeast: 60 } }],
      ["green", "poison", { entries: ["spells/passwall"] }],
      ["blue", "cold", { damage: { types: ["fire"], atLeast: 25 } }],
      ["indigo", "restrained", { entries: ["spells/daylight"] }],
      ["violet", "blinded", { entries: ["spells/dispel-magic"] }],
    ],
  );
  assert.deepEqual(layers.flash, {
    within: 20,
    save: "con_save",
    applies: [{ condition: "blinded", duration: { rounds: 10 } }],
    triggers: ["appears", "enter", "turn-start"],
  });
  assert.deepEqual(items.get("spell-scroll-prismatic-wall").use.zone, wall.zone);
}
console.log(
  "ruleset 0.248.0 familiars' types and lent attacks, free action, Holy Aura's flash and Prismatic Wall regression checks passed",
);

// 0.249.0 (Capability API 1.491 to 1.492): Passwall breaks Prismatic Wall's green layer, the wall's
// layers stop arrows, magic and spells passing, and it spares the creatures its caster designates.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  // Passwall: "A passwall spell ... destroys this layer", aimed at a wall within its 30 feet.
  assert.deepEqual(
    [spells.get("passwall").kind, spells.get("passwall").range, spells.get("passwall").endsLayers],
    ["utility", 30, true],
  );
  // Prismatic Wall: opaque, so it obscures and lets its layers say what passes; "nonmagical ranged
  // attacks", "magical ranged attacks" and "spells can't be cast through the wall"; "You and creatures
  // you designate at the time you cast the spell".
  const wall = spells.get("prismatic-wall");
  assert.deepEqual([wall.zone.blocks, wall.zone.obscures], [undefined, {}]);
  assert.deepEqual(wall.zone.layers.spares, { chosen: 20 });
  assert.deepEqual(
    wall.zone.layers.rows.map((row) => [row.id, row.blocks]),
    [
      ["red", ["ranged-nonmagical"]],
      ["orange", ["ranged-magical"]],
      ["yellow", undefined],
      ["green", undefined],
      ["blue", undefined],
      ["indigo", ["spells"]],
      ["violet", undefined],
    ],
  );
  assert.deepEqual(items.get("spell-scroll-prismatic-wall").use.zone, wall.zone);
}
console.log("ruleset 0.249.0 Passwall and Prismatic Wall's blocking layers regression checks passed");

// 0.250.0 (Capability API 1.493 to 1.494): Glibness, Detect Evil and Good, Meteor Swarm's four spheres,
// Sacred Weapon, the scroll of Passwall at a Prismatic Wall, and the rows that stand for their spells.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const features = new Map(catalog("features").map((one) => [one.id, one]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // Glibness: "you can replace the number you roll with a 15" on a Charisma check, for an hour.
  assert.deepEqual(spells.get("glibness").applies, [{ condition: "glib", duration: { rounds: 600 } }]);
  assert.deepEqual(conditions.get("glib").checkFloor, { face: 15, abilities: ["cha"] });
  // Detect Evil and Good: concentration up to 10 minutes, the six types within 30 feet.
  assert.deepEqual(spells.get("detect-evil-and-good").applies, [
    { condition: "detecting_evil_and_good", duration: { rounds: 100 } },
  ]);
  assert.deepEqual(conditions.get("detecting_evil_and_good").aware.of.types, [
    "aberration",
    "celestial",
    "elemental",
    "fey",
    "fiend",
    "undead",
  ]);
  // Meteor Swarm: "four different points you can see within range" of 1 mile.
  const meteor = spells.get("meteor-swarm");
  assert.deepEqual([meteor.range, meteor.area.copies], [5280, 4]);
  // Sacred Weapon: Channel Divinity, a minute, Charisma modifier (at least +1) to weapon attack rolls.
  const sacred = features.get("oath-of-devotion-channel-divinity-sacred-weapon");
  assert.equal(sacred.mechanics.usesOf, "Channel Divinity");
  assert.deepEqual(sacred.mechanics.applies, [{ condition: "sacred_weapon", duration: { rounds: 10 } }]);
  assert.deepEqual(conditions.get("sacred_weapon").modifiers, [
    { to: "attacks", attacks: "weapon", add: { derived: "sacred_weapon_bonus" } },
  ]);
  assert.ok(parsedAsset.sheet.derived.some((one) => one.id === "sacred_weapon_bonus"));
  // A scroll of Passwall breaks the green layer as the spell does.
  assert.deepEqual(
    [items.get("spell-scroll-passwall").use.endsLayers, items.get("spell-scroll-passwall").use.endsLayersAs],
    [true, "spells/passwall"],
  );
  // Pact of the Chain's Find Familiar (its one row) and the tiefling's spells stand for the spells they copy.
  const standing = [...catalog("features"), ...catalog("races")]
    .flatMap((one) => (one.rows ?? []).map((row) => row.standsFor))
    .filter(Boolean);
  assert.ok(standing.includes("spells/find-familiar-pact-of-the-chain"));
  assert.ok(standing.includes("spells/thaumaturgy"));
}
console.log(
  "ruleset 0.250.0 Glibness, Detect Evil and Good, Meteor Swarm, Sacred Weapon and the scroll of Passwall regression checks passed",
);

// 0.251.0 (Capability API 1.495 to 1.497): walking through creatures and solid ground, mounts, and
// dragging whoever one grapples.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // "you can move through a hostile creature's space only if the creature is at least two sizes larger or
  // smaller than you ... another creature's space is difficult terrain for you."
  assert.deepEqual(parsedAsset.combat.sizes.passing, { apart: 2, crowded: 2 });
  // Halfling Nimbleness, kept on by the race beside Lucky.
  assert.deepEqual(catalog("races").find((one) => one.id === "halfling").mechanics.keepsOn, [
    "lucky",
    "halfling_nimbleness",
  ]);
  assert.equal(conditions.get("halfling_nimbleness").passesCreatures, "larger");
  // Incorporeal Movement: through creatures and objects, 1d10 force ending a turn inside an object.
  assert.deepEqual(
    [conditions.get("incorporeal_movement").passesCreatures, conditions.get("incorporeal_movement").passesObjects],
    ["any", { harm: { dice: "1d10", damageType: "force" } }],
  );
  for (const id of ["ghost", "specter", "wraith", "will-o-wisp"])
    assert.ok(creatures.get(id).keepsOn.includes("incorporeal_movement"), id);
  for (const id of ["air-elemental", "water-elemental"])
    assert.ok(creatures.get(id).keepsOn.includes("elemental_form"), id);
  // The fire elemental keeps on its own Fire Form, which passes as Elemental Form does.
  assert.ok(creatures.get("fire-elemental").keepsOn.includes("fire_form"));
  // Mounted combat: one size larger, Dash, Disengage and Dodge, a DC 10 Dexterity save or prone.
  assert.deepEqual(parsedAsset.combat.mounts, {
    larger: 1,
    // Riders weighed for Carpet of Flying.
    weights: {
      bySize: { tiny: 7, small: 40, medium: 150, large: 900, huge: 5400, gargantuan: 32000 },
      sheet: { derived: "rider_weight" },
    },
    controlled: { standard: ["dash", "disengage", "dodge"] },
    fall: { save: "dex_save", difficulty: 10, applies: "prone", when: ["prone"], landsWith: "reaction" },
  });
  // "Intelligent creatures, such as dragons, act independently"; a warhorse is controlled.
  assert.deepEqual(
    ["adult-red-dragon", "pegasus", "warhorse", "riding-horse", "imp"].map(
      (id) => creatures.get(id).mountIndependent ?? false,
    ),
    [true, true, false, false, false],
  );
  // Grappled: dragged at half speed unless two sizes smaller.
  assert.deepEqual(conditions.get("grappled").dragged, { unlessSmaller: 2 });
}
console.log("ruleset 0.251.0 walking through creatures, mounts and dragging regression checks passed");

// 0.252.0 (Capability API 1.498 to 1.500): under water, jumping, death saves as saves and Beacon of Hope.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const features = new Map(catalog("features").map((one) => [one.id, one.mechanics]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // Underwater Combat: the dagger, javelin, shortsword, spear or trident; a crossbow, a net or a thrown
  // weapon; resistance to fire. Suffocating: 1 + the Constitution modifier minutes (at least 30 seconds),
  // then the Constitution modifier in rounds (at least 1).
  const water = parsedAsset.combat.underwater;
  assert.deepEqual(
    [water.terrain, water.melee.unless.names, water.ranged.pastNormal, water.resist],
    [["water"], ["dagger", "javelin", "shortsword", "spear", "trident"], "never", ["fire"]],
  );
  assert.deepEqual(water.breath.holds, { rounds: 10, perMod: { ability: "con", rounds: 10 }, atLeast: 5 });
  assert.deepEqual(water.breath.then, { rounds: 0, perMod: { ability: "con", rounds: 1 }, atLeast: 1 });
  assert.deepEqual(water.breath.exempt, {
    conditions: ["water_breathing", "adapted_breathing"],
    tags: ["water_breather", "holds_breath"],
  });
  assert.deepEqual(
    [spells.get("water-breathing").targetCount, spells.get("water-breathing").applies],
    [10, [{ condition: "water_breathing", duration: { rounds: 14400 } }]],
  );
  assert.deepEqual(items.get("potion-of-water-breathing").use.applies, [
    { condition: "water_breathing", duration: { rounds: 600 } },
  ]);
  assert.ok(creatures.get("merfolk").tags.includes("water_breather"));
  assert.ok(creatures.get("crocodile").tags.includes("holds_breath"));
  // Jumping: the Strength score after a 10-foot run-up, half standing; 3 + the Strength modifier high; a
  // DC 10 Dexterity (Acrobatics) landing on difficult terrain.
  assert.deepEqual(parsedAsset.combat.jumping, {
    long: { ability: "str", of: "score" },
    high: { ability: "str", of: "modifier", plus: 3 },
    runUp: 10,
    standing: "half",
    hardLanding: { check: "agility", difficulty: 10, applies: "prone" },
  });
  assert.deepEqual(
    ["jumping", "step_of_the_wind", "remarkable_athlete_jump", "second_story"].map((id) => conditions.get(id).jumps),
    [{ times: 3 }, { times: 2 }, { plus: { ability: "str", long: true } }, { plus: { ability: "dex" } }],
  );
  assert.deepEqual(spells.get("jump").applies, [{ condition: "jumping", duration: { rounds: 10 } }]);
  assert.deepEqual(features.get("monk-ki-step-of-the-wind").applies, [
    { condition: "step_of_the_wind", duration: { rounds: 1 } },
  ]);
  assert.deepEqual(features.get("champion-remarkable-athlete").keepsOn, ["remarkable_athlete_jump"]);
  // Death saves are saves; Beacon of Hope.
  assert.equal(parsedAsset.combat.dying.asSave, true);
  assert.deepEqual(conditions.get("beacon_of_hope"), {
    condition: "beacon_of_hope",
    effects: ["own-saves-advantage"],
    saves: ["wis_save"],
    deathSaves: "advantage",
    healedMax: true,
  });
  assert.deepEqual([spells.get("beacon-of-hope").targetCount, spells.get("beacon-of-hope").concentration], [20, true]);
}
console.log("ruleset 0.252.0 under water, jumping, death saves and Beacon of Hope regression checks passed");

// 0.253.0 (Capability API 1.501 to 1.504): Magic Weapon, Shillelagh, Oil of Sharpness, True Strike, Branding
// Smite, Fire Form and landing from a fallen mount.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const gear = new Map(catalog("equipment").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // Magic Weapon's +1 and magic, Shillelagh's club or quarterstaff with the spellcasting ability and a d8,
  // Oil of Sharpness' +3 to slashing and piercing ("sharp") weapons, Sacred Weapon's magic.
  assert.deepEqual(conditions.get("magic_weapon").weapon, { toHit: 1, damage: 1, qualities: ["magical"] });
  assert.deepEqual(conditions.get("shillelagh").weapon, {
    names: ["club", "quarterstaff"],
    abilityFrom: "spellcasting_ability",
    die: 8,
    qualities: ["magical"],
  });
  assert.deepEqual(conditions.get("oil_of_sharpness").weapon, {
    items: { tags: ["sharp"] },
    toHit: 3,
    damage: 3,
    qualities: ["magical"],
  });
  assert.deepEqual(conditions.get("sacred_weapon").weapon, { qualities: ["magical"] });
  // The +1 of a 2nd or 3rd-level slot (+2 and +3 by the slot paid are checked with 0.255.0).
  assert.deepEqual(spells.get("magic-weapon").applies[0], {
    condition: "magic_weapon",
    duration: { rounds: 600 },
    paidSteps: { atMost: 1 },
  });
  assert.deepEqual(spells.get("shillelagh").applies, [{ condition: "shillelagh", duration: { rounds: 10 } }]);
  assert.deepEqual(items.get("oil-of-sharpness").use.applies, [
    { condition: "oil_of_sharpness", duration: { rounds: 600 } },
  ]);
  // A slashing or piercing weapon is sharp: the longsword and the rapier, a +1 longsword, never the club.
  assert.deepEqual(
    [gear.get("longsword"), gear.get("rapier"), items.get("longsword-1"), gear.get("club")].map((one) =>
      one.tags.includes("sharp"),
    ),
    [true, true, true, false],
  );
  // True Strike: the caster's first attack roll against the target, by the end of their next turn.
  assert.deepEqual(conditions.get("true_strike").modifiers, [
    { to: "attacks-taken", mode: "advantage", fromSource: true },
  ]);
  assert.deepEqual(spells.get("true-strike").applies, [
    { condition: "true_strike", duration: { rounds: 1, of: "source" }, endsAfter: "attacked-by-source" },
  ]);
  // Branding Smite: 2d6 radiant on the next weapon hit, which brands the target for the minute.
  assert.deepEqual(conditions.get("branding_smite"), {
    condition: "branding_smite",
    modifiers: [{ to: "damage", attacks: "weapon", dice: "2d6", damageType: "radiant" }],
    onHit: { weapon: true, applies: [{ condition: "branded", duration: { rounds: 10 } }] },
  });
  assert.deepEqual(conditions.get("branded").suppresses, ["invisible"]);
  // The 2d6 of a 2nd-level slot (a die for each slot above is checked with 0.255.0).
  assert.deepEqual(spells.get("branding-smite").applies[0], {
    condition: "branding_smite",
    duration: { rounds: 10 },
    endsAfter: "own-hit",
    paidSteps: { atMost: 0 },
  });
  // Air, Fire and Water Form stop in a foe's space; the fire elemental burns whoever's it enters, and its
  // Touch sets alight; an action douses.
  assert.equal(conditions.get("elemental_form").stopsInFoes, true);
  // Anybody next to it may douse it (1.518).
  const burning = {
    condition: "on_fire",
    duration: "until-dispelled",
    checkEnds: { check: "agility", difficulty: 0, passes: { atLeastSize: "tiny" }, by: "any" },
  };
  assert.deepEqual(conditions.get("fire_form").entering, {
    harm: { dice: "1d10", damageType: "fire" },
    applies: [burning],
  });
  assert.deepEqual(conditions.get("on_fire").harms, { at: "turn-start", dice: "1d10", type: "fire" });
  // Water Susceptibility rides along.
  assert.deepEqual(creatures.get("fire-elemental").keepsOn, ["fire_form", "water_susceptible"]);
  assert.deepEqual(creatures.get("air-elemental").keepsOn, ["elemental_form"]);
  assert.deepEqual(creatures.get("fire-elemental").actions.find((one) => one.id === "touch").applies, [burning]);
  assert.equal(parsedAsset.combat.mounts.fall.landsWith, "reaction");
}
console.log(
  "ruleset 0.253.0 Magic Weapon, Shillelagh, True Strike, Branding Smite and Fire Form regression checks passed",
);

// Capability API 1.505 to 1.514: Mirror Image, Blink, Time Stop, Fire Shield and Heated Body's burns,
// the Arrow-Catching Shield, Adamantine Armor, the net and the blowgun, creatures that breathe only water,
// Boots of Striding and Springing, the Cloak of Displacement and the Ioun Stone of Awareness.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const gear = new Map(catalog("equipment").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // Mirror Image's three duplicates (6, 8 and 11 to divert, AC 10 + Dex), never fooling blindsight,
  // tremorsense or truesight; Blink on an 11; Time Stop's 1d4 + 1 turns.
  assert.deepEqual(conditions.get("mirror_image").duplicates, {
    count: 3,
    thresholds: [11, 8, 6],
    defense: { flat: 10, ability: "dex" },
    pierced: ["blindsight", "tremorsense", "truesight"],
  });
  assert.deepEqual(conditions.get("blink").blinks, { atLeast: 11 });
  assert.deepEqual(conditions.get("time_stop").stopsTime, { dice: "1d4", flat: 1 });
  assert.deepEqual(spells.get("mirror-image").applies, [{ condition: "mirror_image", duration: { rounds: 10 } }]);
  assert.deepEqual(spells.get("blink").applies, [{ condition: "blink", duration: { rounds: 10 } }]);
  assert.deepEqual(spells.get("time-stop").applies, [{ condition: "time_stop", duration: { rounds: 1 } }]);
  // Fire Shield's warm shield burns and its chill shield chills a melee hitter within 5 feet; Heated Body and
  // Fire Form burn the same way.
  const burns = (dice, damageType, touches) => ({
    blow: "melee",
    within: 5,
    ...(touches ? { touches } : {}),
    harms: { dice, damageType },
  });
  assert.deepEqual(conditions.get("fire_shield_warm").whenHit, burns("2d8", "fire"));
  assert.deepEqual(conditions.get("fire_shield_chill").whenHit, burns("2d8", "cold"));
  assert.deepEqual(
    spells.get("fire-shield").applies.map((one) => one.condition),
    ["resist_cold", "fire_shield_warm", "fire_shield_light"],
  );
  assert.deepEqual(
    spells.get("fire-shield-fire").applies.map((one) => one.condition),
    ["resist_fire", "fire_shield_chill", "fire_shield_light"],
  );
  assert.deepEqual(conditions.get("fire_form").whenHit, burns("1d10", "fire", true));
  for (const [id, dice] of [
    ["azer", "1d10"],
    ["salamander", "2d6"],
    ["remorhaz", "3d6"],
  ]) {
    assert.deepEqual(creatures.get(id).keepsOn, [`heated_body_${dice}`]);
    assert.deepEqual(conditions.get(`heated_body_${dice}`).whenHit, burns(dice, "fire", true));
  }
  // The Arrow-Catching Shield: +2 against ranged attacks, and a reaction stepping in front of one aimed at an
  // ally within 5 feet.
  assert.deepEqual(items.get("arrow-catching-shield").worn.modifiers, [{ to: "defense", flat: 2, blow: "ranged" }]);
  assert.equal(items.get("arrow-catching-shield").use.takesAim, true);
  assert.deepEqual(items.get("arrow-catching-shield").use.reaction, {
    on: "aimed",
    for: "ally",
    within: 5,
    blow: "ranged",
  });
  // Every Adamantine Armor turns a critical hit into a plain one.
  const adamantine = [...items].filter(([id]) => id.startsWith("adamantine-armor-"));
  assert.equal(adamantine.length, 8);
  for (const [, item] of adamantine) assert.ok(item.worn.effects.includes("criticals-against-normal"));
  // The blowgun deals its 1 and Dexterity; the net nothing, restraining a Large or smaller target until a DC 10
  // Strength check, one throw an action; a +2 blowgun deals 3, a +2 net only hits better.
  assert.deepEqual(gear.get("blowgun").attack.damage, { bonus: 1, abilities: ["dex"], type: "piercing" });
  assert.deepEqual(gear.get("net").attack.damage, {});
  assert.deepEqual(gear.get("net").attack.onHit, [
    // Anybody next to it may free it (1.518); its own restraint, missing the formless.
    {
      condition: "netted",
      atLeast: 0,
      targetIs: { upToSize: "large", except: { tags: ["formless"] } },
      checkEnds: { check: "might", difficulty: 10, by: "any" },
    },
  ]);
  assert.equal(gear.get("net").attack.strikes, undefined);
  assert.equal(items.get("blowgun-2").attack.damage.bonus, 3);
  assert.deepEqual(items.get("net-2").attack.damage, {});
  assert.equal(items.get("net-2").attack.toHit.bonus, 2);
  assert.ok(items.get("vicious-weapon-blowgun").attack.plus);
  assert.equal(items.get("vicious-weapon-net").attack.plus, undefined);
  // The sharks, octopuses, quippers and sea horses breathe only water; amphibious creatures both.
  assert.deepEqual(parsedAsset.combat.underwater.breath.waterOnly, { tags: ["water_only"] });
  for (const id of ["reef-shark", "giant-octopus", "quipper", "sea-horse", "swarm-of-quippers"])
    assert.ok(creatures.get(id).tags.includes("water_only") && !creatures.get(id).tags.includes("water_breather"), id);
  assert.ok(creatures.get("merfolk").tags.includes("water_breather"));
  // Boots of Striding and Springing jump three times as far; the Cloak of Displacement's disadvantage stops
  // working once its wearer is hurt, until their turn; the Ioun Stone of Awareness keeps surprise off.
  assert.deepEqual(items.get("boots-of-striding-and-springing").worn.jumps, { times: 3 });
  assert.deepEqual(items.get("cloak-of-displacement").worn.keepsOn, ["displaced"]);
  assert.deepEqual(conditions.get("displaced"), {
    condition: "displaced",
    effects: ["attacks-against-disadvantage"],
    suppressedWhenHarmed: "until-own-turn-start",
    heldOffWhile: { conditions: ["restrained", "netted"], effects: ["cannot-act", "speed-zero"] },
  });
  assert.deepEqual(items.get("ioun-stone-awareness").worn.keepsOn, ["unsurprisable"]);
  assert.equal(conditions.get("unsurprisable").cannotBeSurprised, true);
}
console.log(
  "ruleset 0.254.0 Mirror Image, Blink, Time Stop, Fire Shield, Arrow-Catching Shield and worn items regression checks passed",
);

// Capability API 1.515 to 1.518: Potions of Giant Strength and Feeblemind's scores, Manuals and Tomes,
// Magic Weapon and Branding Smite by the slot paid, and the net, fire and alchemist's fire ended by anybody
// next to their holder.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const gear = new Map(catalog("equipment").map((one) => [one.id, one.item]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // "Hill giant 21, Frost/stone giant 23, Fire giant 25, Cloud giant 27, Storm giant 29", for an hour.
  for (const [giant, score] of [
    ["hill", 21],
    ["stone", 23],
    ["frost", 23],
    ["fire", 25],
    ["cloud", 27],
    ["storm", 29],
  ]) {
    assert.deepEqual(
      items.get(`potion-of-${giant}-giant-strength`).use.applies,
      [{ condition: `giant_strength_${score}`, duration: { rounds: 600 } }],
      giant,
    );
    assert.deepEqual(conditions.get(`giant_strength_${score}`).abilities, { str: { set: score } });
  }
  assert.deepEqual(conditions.get("feebleminded").abilities, { int: { to: 1 }, cha: { to: 1 } });
  assert.deepEqual(conditions.get("feebleminded").forbids, { casts: ["spells"], items: { tags: ["magical"] } });
  assert.deepEqual(spells.get("feeblemind").applies, [
    { condition: "feebleminded", duration: "until-save", saveEnds: { save: "int_save", at: "days", days: 30 } },
  ]);
  for (const [id, ability] of [
    ["manual-of-bodily-health", "con"],
    ["manual-of-gainful-exercise", "str"],
    ["manual-of-quickness-of-action", "dex"],
    ["tome-of-clear-thought", "int"],
    ["tome-of-leadership-and-influence", "cha"],
    ["tome-of-understanding", "wis"],
  ])
    assert.deepEqual(
      items.get(id).use,
      {
        kind: "buff",
        budget: "action",
        range: 0,
        targets: "self",
        raises: { [ability]: { by: 2, max: 2 } },
        consumes: true,
      },
      id,
    );
  assert.deepEqual(
    spells.get("magic-weapon").applies.map((one) => [one.condition, one.paidSteps]),
    [
      ["magic_weapon", { atMost: 1 }],
      ["magic_weapon_2", { atLeast: 2, atMost: 3 }],
      ["magic_weapon_3", { atLeast: 4 }],
    ],
  );
  assert.deepEqual(conditions.get("magic_weapon_3").weapon, { toHit: 3, damage: 3, qualities: ["magical"] });
  assert.deepEqual(
    spells.get("branding-smite").applies.map((one) => [one.condition, one.paidSteps]),
    [
      ["branding_smite", { atMost: 0 }],
      ["branding_smite_3d6", { atLeast: 1, atMost: 1 }],
      ["branding_smite_4d6", { atLeast: 2, atMost: 2 }],
      ["branding_smite_5d6", { atLeast: 3, atMost: 3 }],
      ["branding_smite_6d6", { atLeast: 4, atMost: 4 }],
      ["branding_smite_7d6", { atLeast: 5, atMost: 5 }],
      ["branding_smite_8d6", { atLeast: 6, atMost: 6 }],
      ["branding_smite_9d6", { atLeast: 7 }],
    ],
  );
  assert.deepEqual(conditions.get("branding_smite_5d6").modifiers, [
    { to: "damage", attacks: "weapon", dice: "5d6", damageType: "radiant" },
  ]);
  assert.equal(gear.get("net").attack.onHit[0].checkEnds.by, "any");
  assert.deepEqual(gear.get("alchemists-fire-flask").use.applies, [
    {
      condition: "alchemists_fire",
      duration: "until-dispelled",
      checkEnds: { check: "agility", difficulty: 10, by: "any" },
    },
  ]);
  assert.deepEqual(conditions.get("alchemists_fire").harms, { at: "turn-start", dice: "1d4", type: "fire" });
  assert.equal(conditions.get("fire_form").entering.applies[0].checkEnds.by, "any");
}
console.log(
  "ruleset 0.255.0 giant strength, Manuals and Tomes, Feeblemind, slot-scaled Magic Weapon and Branding Smite and ending others' conditions regression checks passed",
);

// 0.256.0 (Capability API 1.519 to 1.521): Antimagic Field, Limited Magic Immunity and the staffs' full
// menus.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  const field = spells.get("antimagic-field");
  assert.equal(field.concentration, true);
  assert.deepEqual(field.zone, {
    rounds: 600,
    triggers: [],
    atCast: false,
    anchor: "caster",
    // Called creatures set aside.
    suppresses: { catalogs: ["spells"], tags: ["magical"], setsAsideCalled: true },
    forbids: { casts: ["spells"] },
    wards: { catalogs: ["spells"], maxLevel: 9 },
    inside: { conditions: ["incapacitated"], is: { tags: ["antimagic_susceptible"] } },
  });
  for (const id of ["animated-armor", "flying-sword", "rug-of-smothering"])
    assert.ok(creatures.get(id).tags.includes("antimagic_susceptible"), id);
  assert.ok(creatures.get("rakshasa").keepsOn.includes("limited_magic_immunity"));
  assert.deepEqual(conditions.get("limited_magic_immunity").wards, { catalogs: ["spells"], maxLevel: 6 });
  const labels = (id) => items.get(id).moreUses.map((more) => more.label);
  assert.ok(labels("staff-of-power").includes("Levitate"));
  // Telekinesis.
  assert.deepEqual(labels("staff-of-the-magi").slice(-6), [
    "Passwall",
    "Plane Shift",
    "Telekinesis",
    "Enlarge/Reduce",
    "Light",
    "Protection from Evil and Good",
  ]);
  for (const free of ["Enlarge/Reduce", "Light", "Protection from Evil and Good"])
    assert.equal(
      items.get("staff-of-the-magi").moreUses.find((more) => more.label === free).use.charges,
      undefined,
      free,
    );
  assert.equal(
    items.get("staff-of-the-magi").moreUses.find((more) => more.label === "Passwall").use.endsLayersAs,
    "spells/passwall",
  );
  assert.ok(labels("staff-of-the-woodlands").includes("Pass without Trace"));
  // Thunderclap and Terrify came in 0.258.0, centred on their user; Thunder and Lightning in 0.259.0.
  assert.deepEqual(labels("staff-of-thunder-and-lightning"), ["Thunderclap", "Thunder and Lightning"]);
  assert.equal(items.get("rod-of-lordly-might").use.area.around, true);
}
console.log("ruleset 0.256.0 Antimagic Field, Limited Magic Immunity and staff menus regression checks passed");

// 0.257.0 (Capability API 1.522 to 1.528): absorbing, turning and storing spells, Feeblemind's items and
// thirty days, Branding Smite to 9d6, touches burning and the Cloak of Displacement held off.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // What this block gave each; later blocks add to them (reactions, lifetimes, rolled and found contents).
  const firstKeys = (value, keys) =>
    Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]]));
  assert.deepEqual(firstKeys(items.get("rod-of-absorption").worn.absorbs, ["catalogs", "maxLevel", "charges"]), {
    catalogs: ["spells"],
    maxLevel: 9,
    charges: "gains",
  });
  assert.equal(items.get("rod-of-absorption").charges.max, 50);
  assert.deepEqual(
    firstKeys(items.get("ioun-stone-greater-absorption").worn.absorbs, ["catalogs", "maxLevel", "charges"]),
    { catalogs: ["spells"], maxLevel: 8, charges: "spends" },
  );
  assert.deepEqual(items.get("ring-of-spell-turning").worn, {
    modifiers: [{ to: "saves", mode: "advantage", against: { casts: ["spells"], alone: true } }],
    turns: { catalogs: ["spells"], maxLevel: 7 },
  });
  assert.deepEqual(firstKeys(items.get("ring-of-spell-storing").stores, ["catalogs", "levels"]), {
    catalogs: ["spells"],
    levels: 5,
  });
  assert.deepEqual(firstKeys(items.get("ioun-stone-reserve").stores, ["catalogs", "levels"]), {
    catalogs: ["spells"],
    levels: 3,
  });
  assert.deepEqual(creatures.get("shield-guardian").stores, { catalogs: ["spells"], levels: 4, count: 1 });
  assert.equal(spells.get("branding-smite").applies.length, 8);
  assert.deepEqual(conditions.get("branding_smite_9d6").modifiers, [
    { to: "damage", attacks: "weapon", dice: "9d6", damageType: "radiant" },
  ]);
  assert.equal(conditions.get("fire_shield_warm").whenHit.touches, undefined);
}
console.log(
  "ruleset 0.257.0 absorbing, turning and storing spells, Feeblemind, Branding Smite, touches and displacement regression checks passed",
);

// 0.258.0 (Capability API 1.529 to 1.534): Water Walk, the net, the Staff of Thunder and Lightning, the Rod of
// Lordly Might and Antimagic Field's summons.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.ok(parsedAsset.combat.conditions.length <= 640);
  assert.deepEqual(conditions.get("water_walking"), { condition: "water_walking", effects: [], walksOnLiquid: true });
  assert.deepEqual(spells.get("water-walk").applies, [{ condition: "water_walking", duration: { rounds: 600 } }]);
  assert.equal(spells.get("water-walk").targetCount, 10);
  assert.deepEqual(items.get("ring-of-water-walking").worn, { keepsOn: ["water_walking"] });
  assert.deepEqual(conditions.get("netted").cutFree, { defense: 10, health: 5, damageTypes: ["slashing"] });
  assert.deepEqual(conditions.get("netted").effects, conditions.get("restrained").effects);
  const formless = [...creatures].filter(([, one]) => one.tags?.includes("formless")).map(([id]) => id);
  assert.deepEqual(formless, [
    "air-elemental",
    "black-pudding",
    "fire-elemental",
    "gray-ooze",
    "ochre-jelly",
    "shadow",
    "water-elemental",
  ]);
  assert.deepEqual(spells.get("antimagic-field").zone.suppresses, {
    catalogs: ["spells"],
    tags: ["magical"],
    setsAsideCalled: true,
  });
  const staff = items.get("staff-of-thunder-and-lightning");
  assert.deepEqual(staff.moreUses[0].use.area, { shape: "burst", size: 60, around: true });
  assert.deepEqual(
    staff.attack.spends.map((one) => [one.label, one.uses.max, one.amount, one.onHit?.[0]?.of]),
    [
      ["Lightning", 1, { dice: "2d6" }, undefined],
      ["Thunder", 1, undefined, "source"],
    ],
  );
  const rod = items.get("rod-of-lordly-might");
  assert.equal(rod.attack.damage.bonus, 3);
  assert.equal(rod.attack.damage.dice, "1d6");
  assert.deepEqual(rod.use.area, { shape: "burst", size: 30, around: true });
  assert.deepEqual(
    rod.attack.spends.map((one) => [one.label, one.save?.save, one.drain, one.onHit?.[0]?.condition]),
    [
      ["Drain Life", "con_save", { share: 0.5 }, undefined],
      ["Paralyze", undefined, undefined, "paralyzed"],
    ],
  );
}
console.log(
  "ruleset 0.258.0 Water Walk, the net, the Staff of Thunder and Lightning, the Rod of Lordly Might and Antimagic Field's summons regression checks passed",
);

// 0.259.0 (Capability API 1.535, 1.539 to 1.541): Thunder and Lightning, Faithful Hound, death bursts and
// absorption.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const staff = items.get("staff-of-thunder-and-lightning");
  const both = staff.moreUses.find((one) => one.alongside);
  assert.deepEqual([both.label, both.alongside, both.uses.max], ["Thunder and Lightning", ["Thunderclap"], 1]);
  assert.deepEqual(both.use, (({ charges, label, ...strike }) => strike)(staff.use));
  const hound = spells.get("faithful-hound");
  assert.deepEqual(
    [hound.kind, hound.attackRoll, hound.amount, hound.damageType],
    ["attack", true, { dice: "4d8" }, "piercing"],
  );
  assert.deepEqual(hound.summons, { rounds: 4800, reach: 5, strikesAtTurnStart: true });
  const bursting = [...creatures]
    .filter(([, one]) => one.onDeath)
    .map(([id, one]) => [id, one.onDeath.name, one.onDeath.area.size]);
  assert.deepEqual(bursting, [
    ["balor", "Death Throes", 30],
    ["dust-mephit", "Death Burst", 5],
    ["ice-mephit", "Death Burst", 5],
    ["magma-mephit", "Death Burst", 5],
    ["magmin", "Death Burst", 10],
    ["steam-mephit", "Death Burst", 5],
  ]);
  assert.deepEqual(creatures.get("dust-mephit").onDeath.applies[0].condition, "blinded");
  assert.deepEqual(creatures.get("balor").onDeath.damage, { dice: "20d6", type: "fire" });
  const healed = [...creatures].filter(([, one]) => one.healedBy).map(([id, one]) => [id, one.healedBy]);
  assert.deepEqual(healed, [
    ["clay-golem", ["acid"]],
    ["flesh-golem", ["lightning"]],
    ["iron-golem", ["fire"]],
    ["shambling-mound", ["lightning"]],
  ]);
}
console.log(
  "ruleset 0.259.0 Thunder and Lightning, Faithful Hound, death bursts and absorption regression checks passed",
);

// 0.260.0 (Capability API 1.537, 1.538, 1.542, 1.552, 1.554): conjurings and raisings, Create Specter,
// Aversion of Fire and Freeze, the Gem of Seeing's own truesight.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.ok(parsedAsset.combat.conditions.length > 320 && parsedAsset.combat.conditions.length <= 640);
  assert.deepEqual(conditions.get("gem_of_seeing"), { condition: "gem_of_seeing", senses: { truesight: 120 } });
  assert.equal(items.get("gem-of-seeing").use.applies[0].condition, "gem_of_seeing");
  assert.deepEqual(conditions.get("averse_to_fire").effects, ["own-attacks-disadvantage", "own-checks-disadvantage"]);
  assert.deepEqual(conditions.get("partly_frozen").modifiers, [{ to: "speed", flat: -20 }]);
  assert.deepEqual(creatures.get("flesh-golem").whenHarmedBy, [
    { by: ["fire"], applies: [{ condition: "averse_to_fire", duration: { rounds: 1 } }] },
  ]);
  assert.deepEqual(creatures.get("water-elemental").whenHarmedBy, [
    { by: ["cold"], applies: [{ condition: "partly_frozen", duration: { rounds: 1 } }] },
  ]);
  const specter = creatures.get("wraith").actions.find((one) => one.id === "create_specter");
  assert.deepEqual(specter.calls, {
    creature: "creatures/specter",
    count: { flat: 1 },
    atCorpse: { withinRounds: 10, is: { types: ["humanoid"] } },
    atMost: 7,
  });
  assert.equal(specter.reach, 10);
  const elemental = spells.get("conjure-elemental").calls;
  assert.deepEqual(
    [elemental.upTo, elemental.hostileOnBreak, elemental.rounds],
    [{ filter: "challenge", at: 5, perStep: 1 }, true, 600],
  );
  assert.deepEqual(
    spells.get("conjure-fey").calls.options.map((one) => [one.from.filters.type, one.upTo.at]),
    [
      ["Fey", 6],
      ["Beast", 6],
    ],
  );
  assert.deepEqual(
    spells.get("conjure-celestial").calls.options.map((one) => [one.upTo.at, one.fromStep]),
    [
      [4, undefined],
      [5, 2],
    ],
  );
  assert.equal(spells.get("conjure-celestial").calls.hostileOnBreak, undefined);
  assert.deepEqual(
    spells.get("conjure-minor-elementals").calls.options.map((one) => [one.count.flat, one.upTo.at]),
    [
      [1, 2],
      [2, 1],
      [4, 0.5],
      [8, 0.25],
    ],
  );
  assert.equal(spells.get("conjure-minor-elementals").calls.timesPerSteps, 2);
  assert.deepEqual(
    [spells.get("animate-dead").calls.perStep, spells.get("animate-dead").calls.options.map((one) => one.creature)],
    [2, ["creatures/skeleton", "creatures/zombie"]],
  );
  assert.deepEqual(
    spells.get("create-undead").calls.options.map((one) => [one.creature, one.count.flat, one.fromStep, one.perStep]),
    [
      ["creatures/ghoul", 3, undefined, 1],
      ["creatures/ghast", 2, 2, 1],
      ["creatures/wight", 2, 2, 1],
      ["creatures/mummy", 2, 3, undefined],
    ],
  );
  assert.deepEqual(
    spells.get("giant-insect").calls.options.map((one) => [one.creature, one.count.flat]),
    [
      ["creatures/giant-centipede", 10],
      ["creatures/giant-spider", 3],
      ["creatures/giant-wasp", 5],
      ["creatures/giant-scorpion", 1],
    ],
  );
  assert.equal(spells.get("giant-insect").calls.initiative, "after");
  assert.deepEqual(spells.get("find-steed").calls.asTypes, ["celestial", "fey", "fiend"]);
  assert.equal(spells.get("find-steed").calls.options.length, 5);
  const magi = items.get("staff-of-the-magi").moreUses.find((one) => one.label === "Conjure Elemental");
  assert.deepEqual([magi.use.charges, magi.use.calls.hostileOnBreak], [7, true]);
}
console.log(
  "ruleset 0.260.0 conjurings and raisings, Create Specter, Aversion of Fire and Freeze regression checks passed",
);

// 0.261.0 (Capability API 1.543 to 1.549): the golems' Berserk, Assassinate, Surprise Attack and Ambusher,
// Rampage, what follows Pounce and Trampling Charge, and the marilith's Reactive.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(conditions.get("berserk"), {
    condition: "berserk",
    effects: [],
    behavior: { nearest: true },
    endsAtFullHealth: true,
  });
  assert.deepEqual(conditions.get("assassinate").modifiers, [
    { to: "attacks", mode: "advantage", whenTarget: "not-yet-acted" },
    { to: "attacks", critical: true, whenTarget: "surprised" },
  ]);
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "berserk"));
  assert.deepEqual(
    ["clay-golem", "flesh-golem"].map((id) => creatures.get(id).rollsAtTurnStart),
    [60, 40].map((healthAtMost) => [
      { healthAtMost, dice: "1d6", atLeast: 6, applies: [{ condition: "berserk", duration: "until-dispelled" }] },
    ]),
  );
  assert.ok(creatures.get("assassin").keepsOn.includes("assassinate"));
  assert.deepEqual(creatures.get("doppelganger").attackModes, [{ mode: "advantage", whenTarget: "surprised" }]);
  assert.deepEqual(
    ["bugbear", "doppelganger"].map(
      (id) => creatures.get(id).riders.find((one) => one.id === "surprise_attack").amount,
    ),
    [{ dice: "2d6" }, { dice: "3d6" }],
  );
  for (const id of ["gnoll", "giant-hyena"])
    assert.deepEqual(creatures.get(id).rampage, { action: "bite", budget: "bonus", move: 0.5 });
  assert.deepEqual(creatures.get("lion").actions.find((one) => one.charge).charge.then, {
    action: "bite",
    budget: "bonus",
    targetHolds: ["prone"],
  });
  // The warhorse's follow-up, its charging blow again, is among them (1.574), and the weretiger's
  // pounce, in its own and its tiger and hybrid shapes.
  assert.equal(
    [...creatures.values()].filter((one) => (one.actions ?? []).some((action) => action.charge?.then)).length,
    12,
  );
  assert.deepEqual(creatures.get("warhorse").actions[0].charge.then, {
    action: "hooves",
    budget: "bonus",
    targetHolds: ["prone"],
  });
  assert.deepEqual(creatures.get("marilith").refillsEveryTurn, ["reaction"]);
}
console.log("ruleset 0.261.0 Berserk, Assassinate, Rampage, follow-up charges and Reactive regression checks passed");

// 0.262.0 (Capability API 1.550, 1.553): the hydra's heads, the Grappler feat and the mimic's Grappler.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(creatures.get("hydra").heads, {
    count: 5,
    lostAt: 25,
    grows: 2,
    growthStoppedBy: ["fire"],
    healsPerHead: 10,
    opportunityReactions: true,
    whileMany: ["many_heads"],
  });
  assert.deepEqual(creatures.get("hydra").actions.find((one) => one.id === "multiattack").sequence, [
    { action: "bite", perHead: true },
  ]);
  // Antipathy's fright is a frightening too.
  assert.deepEqual(conditions.get("many_heads").modifiers, [
    {
      to: "saves",
      mode: "advantage",
      against: {
        conditions: ["blinded", "charmed", "deafened", "frightened", "stunned", "unconscious", "antipathy_frightened"],
      },
    },
  ]);
  assert.deepEqual(conditions.get("grappler").modifiers, [
    { to: "attacks", mode: "advantage", targetHoldsFromSelf: ["grappled"] },
  ]);
  assert.deepEqual(creatures.get("mimic").attackModes, [{ mode: "advantage", targetHoldsFromSelf: ["grappled"] }]);
  const grapplers = catalog("features").filter((one) => /grappler/u.test(one.id));
  assert.ok(grapplers.length > 1 && grapplers.every((one) => one.mechanics?.keepsOn?.[0] === "grappler"));
}
console.log("ruleset 0.262.0 the hydra's heads, the Grappler feat and the mimic's Grappler regression checks passed");

// 0.263.0 (Capability API 1.555, 1.556): Blade Barrier's cover, Gaseous Form's only speed, the vampires'
// sunlight and running water, Wind Wall, and the figurines' and wings' waits.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.equal(conditions.get("gaseous_form").onlySpeeds, true);
  assert.deepEqual(conditions.get("gaseous_form").speeds, { fly: 10 });
  for (const id of ["vampire", "vampire-spawn"])
    assert.deepEqual(creatures.get(id).regenerates.notIn, { light: ["sunlight"], terrain: ["running-water"] });
  assert.equal(creatures.get("troll").regenerates.notIn, undefined);
  assert.equal(spells.get("blade-barrier").zone.cover, "three-quarters");
  assert.deepEqual(spells.get("wind-wall").zone.keepsOut, {
    is: { anyOf: [{ upToSize: "small", flying: true }, { holding: ["gaseous_form", "potion_gaseous_form"] }] },
  });
  const days = (id) => items.get(id).charges.recharge;
  assert.deepEqual(
    [
      "bronze-griffon",
      "golden-lions",
      "marble-elephant",
      "obsidian-steed",
      "onyx-dog",
      "serpentine-owl",
      "silver-raven",
    ].map((one) => days(`figurine-of-wondrous-power-${one}`).after.days),
    [5, 7, 7, 5, 7, 2, 2],
  );
  assert.deepEqual(days("figurine-of-wondrous-power-onyx-dog").rests, []);
  assert.deepEqual(days("wings-of-flying"), { rests: [], amount: "max", after: { hours: { dice: "1d12" } } });
}
console.log(
  "ruleset 0.263.0 Blade Barrier's cover, Gaseous Form, the vampires, Wind Wall and the figurines' days regression checks passed",
);
// 0.264.0 (Capability API 1.557, 1.560, 1.563, 1.566, 1.574): Storm of Vengeance's rounds, Siege Monster,
// Preserve Life, Reverse Gravity and the warhorse's Trampling Charge.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const features = new Map(catalog("features").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const storm = spells.get("storm-of-vengeance");
  assert.deepEqual(
    storm.zone.stages.map((one) => [one.from, one.amount.dice, one.damageType, one.count ?? 0]),
    [
      [2, "1d6", "acid", 0],
      [3, "10d6", "lightning", 6],
      [4, "2d6", "bludgeoning", 0],
      [5, "1d6", "cold", 0],
    ],
  );
  assert.deepEqual(
    [storm.zone.triggers, storm.save.onSuccess, storm.applies[0].condition],
    [[], "negates", "deafened"],
  );
  assert.deepEqual(items.get("spell-scroll-storm-of-vengeance").use.zone.stages, storm.zone.stages);
  // Its save thrown as it is cast.
  assert.deepEqual(spells.get("reverse-gravity").zone.inside, {
    conditions: ["reverse_gravity"],
    save: { save: "dex_save", ignoresUntilLeaves: true, onCast: true },
  });
  assert.equal(parsedAsset.combat.conditions.find((one) => one.condition === "reverse_gravity").lifts, 100);
  assert.deepEqual(
    [...creatures].filter(([, one]) => one.doubleToObjects).map(([id]) => id),
    ["animated-tree", "earth-elemental", "kraken", "tarrasque", "treant"],
  );
  const preserve = features.get("life-domain-channel-divinity-preserve-life");
  assert.deepEqual(
    [preserve.sharesHeal, preserve.amountAdd, preserve.targetCount],
    ["half", { derived: "preserve_life_pool" }, 6],
  );
  assert.deepEqual(creatures.get("warhorse").actions.find((one) => one.charge).charge.then, {
    action: "hooves",
    budget: "bonus",
    targetHolds: ["prone"],
  });
}
console.log(
  "ruleset 0.264.0 Storm of Vengeance, Siege Monster, Preserve Life, Reverse Gravity and the warhorse regression checks passed",
);

// 0.265.0 (Capability API 1.562, 1.564, 1.565, 1.567, 1.578): Geas, Rock Catching, the shield guardian's
// amulet, Telekinesis, Enthrall and Grappler's pin.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  const geas = spells.get("geas");
  // Its one command is a choice of four, each a geased condition.
  assert.deepEqual([geas.kind, geas.save.onSuccess, geas.amount], ["debuff", "negates", undefined]);
  assert.ok(
    geas.appliesOneOf === true &&
      geas.applies.length === 4 &&
      geas.applies.every((one) => one.condition.startsWith("geased") && one.duration === "until-dispelled"),
  );
  assert.deepEqual(condition("geased").harms, { at: "attacks-source-side", dice: "5d10", type: "psychic", once: true });
  assert.ok(condition("calmed").suppresses.includes("geased"));
  const enthrall = spells.get("enthrall");
  assert.deepEqual(
    [enthrall.targets, enthrall.targetCount, enthrall.applies[0].condition],
    ["enemy", 20, "enthralled"],
  );
  assert.deepEqual(condition("enthralled").modifiers, [
    { to: "checks", skills: ["perception"], mode: "disadvantage", exceptSource: true },
  ]);
  const telekinesis = spells.get("telekinesis");
  assert.deepEqual(
    [telekinesis.contest, telekinesis.movesTarget, telekinesis.repeats],
    [
      // It can take what a creature holds (takes, takesMode).
      {
        attacker: ["spellcasting"],
        defender: ["strength"],
        takes: { slots: ["hand"] },
        takesMode: { label: "Object", restLabel: "Creature" },
      },
      { distance: 30, up: true },
      { budget: "action" },
    ],
  );
  assert.deepEqual(items.get("spell-scroll-telekinesis").use.contest, telekinesis.contest);
  assert.deepEqual(
    items.get("staff-of-the-magi").moreUses.find((one) => one.label === "Telekinesis").use.movesTarget,
    telekinesis.movesTarget,
  );
  const rocks = [...creatures]
    .filter(([, one]) => one.actions.some((action) => action.qualities?.includes("thrown_object")))
    .map(([id]) => id);
  assert.deepEqual(rocks, [
    "ape",
    "cloud-giant",
    "fire-giant",
    "frost-giant",
    "giant-ape",
    "hill-giant",
    "stone-giant",
    "storm-giant",
    "treant",
  ]);
  assert.deepEqual(creatures.get("stone-giant").actions.find((one) => one.reaction?.against).reaction.against, {
    qualities: ["thrown_object"],
  });
  assert.deepEqual(creatures.get("shield-guardian").actions.find((one) => one.reaction?.forHolds).reaction.forHolds, [
    "shield_guardian_amulet",
  ]);
  assert.deepEqual(items.get("shield-guardian-amulet").tags, ["magical", "shield_guardian_amulet"]);
  const pin = parsedAsset.combat.contests.find((one) => one.id === "pin");
  assert.deepEqual(
    [pin.actorHolds, pin.targetHeldBySelf, pin.onWin],
    [["grappler"], true, { both: { applies: ["restrained"], whileTargetHolds: "grappled" } }],
  );
}
console.log(
  "ruleset 0.265.0 Geas, Rock Catching, the shield guardian's amulet, Telekinesis, Enthrall and the pin regression checks passed",
);

// 0.266.0 (Capability API 1.579, 1.580, 1.581, 1.582): Reverse Gravity's grab, Storm of Vengeance's gusts,
// Wind Wall's turned arrows and the save of a creature being fought.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  assert.deepEqual(spells.get("reverse-gravity").zone.inside.save, {
    save: "dex_save",
    ignoresUntilLeaves: true,
    onCast: true,
  });
  assert.deepEqual(items.get("spell-scroll-reverse-gravity").use.zone.inside.save.onCast, true);
  const gusts = spells.get("storm-of-vengeance").zone.stages.at(-1);
  assert.deepEqual([gusts.from, gusts.breaksConcentration, gusts.disperses, gusts.noRanged], [5, true, true, true]);
  assert.deepEqual(spells.get("wind-wall").zone.turnsShots, { spares: ["Rock"] });
  for (const id of ["charm-person", "enthrall"]) assert.equal(spells.get(id).save.advantageIfFought, true, id);
  assert.equal(items.get("spell-scroll-charm-person").use.save.advantageIfFought, true);
}
console.log(
  "ruleset 0.266.0 Reverse Gravity's grab, Storm of Vengeance's gusts, Wind Wall's arrows and the fought creature's save regression checks passed",
);

// 0.267.0 (Capability API 1.583, 1.584, 1.585): repeating scrolls, Enthrall's endings, and Enthrall and Geas
// counting as charmed.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const items = new Map(catalog("magic_items").map((one) => [one.id, one.item]));
  const repeating = [...items]
    .filter(([, item]) => [item.use, ...(item.moreUses ?? []).map((more) => more.use)].some((use) => use?.repeats))
    .map(([id]) => id);
  assert.deepEqual(repeating, [
    "spell-scroll-call-lightning",
    "spell-scroll-eyebite",
    "spell-scroll-eyebite-panicked",
    "spell-scroll-eyebite-sickened",
    "spell-scroll-heat-metal",
    "spell-scroll-hunters-mark",
    "spell-scroll-telekinesis",
    "spell-scroll-vampiric-touch",
    "staff-of-the-magi",
  ]);
  assert.deepEqual(items.get("spell-scroll-heat-metal").use.repeats, { budget: "bonus", sameTargets: true });
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  // Its hearing, once the Engine read a condition's `lacks` as senses.
  assert.deepEqual(condition("enthralled").endsWhenSource, {
    effects: ["cannot-act"],
    components: ["verbal"],
    holderLacks: ["hearing"],
  });
  for (const id of ["enthralled", "geased"]) assert.deepEqual(condition(id).countsAs, ["charmed"], id);
}
console.log(
  "ruleset 0.267.0 repeating scrolls, Enthrall's endings and charms that count as charmed regression checks passed",
);

// 0.268.0 (Capability API 1.559): the three Bags of Tricks and the Efreeti Bottle, rolled.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const entries = new Map(catalog("magic_items").map((one) => [one.id, one]));
  const tables = {
    "bag-of-tricks": ["weasel", "giant-rat", "badger", "boar", "panther", "giant-badger", "dire-wolf", "giant-elk"],
    "bag-of-tricks-rust": ["rat", "owl", "mastiff", "goat", "giant-goat", "giant-boar", "lion", "brown-bear"],
    "bag-of-tricks-tan": ["jackal", "ape", "baboon", "axe-beak", "black-bear", "giant-weasel", "giant-hyena", "tiger"],
  };
  for (const [id, beasts] of Object.entries(tables)) {
    const { item, label } = entries.get(id);
    assert.match(label, /^Bag of Tricks \((?:gray|rust|tan)\)$/u, id);
    assert.deepEqual(
      item.use.calls.options.map((one) => [one.creature, one.count, one.weight]),
      beasts.map((one) => [`creatures/${one}`, { flat: 1 }, undefined]),
      id,
    );
    assert.deepEqual(
      [item.use.calls.rolled, item.use.calls.initiative, item.use.range, item.use.budget],
      [true, "after", 20, "action"],
      id,
    );
    assert.deepEqual(item.charges, { max: 3, recharge: { rests: ["long"], amount: "max" } }, id);
  }
  const bottle = entries.get("efreeti-bottle").item;
  assert.deepEqual(
    bottle.use.calls.options.map((one) => [one.creature, one.weight, one.hostile, one.none]),
    [
      ["creatures/efreeti", 1, true, undefined],
      ["creatures/efreeti", 8, undefined, undefined],
      [undefined, 1, undefined, true],
      // Past its three openings.
      [undefined, undefined, undefined, true],
    ],
  );
  assert.deepEqual([bottle.use.calls.rounds, bottle.charges.recharge.after], [600, { hours: { flat: 24 } }]);
}
console.log("ruleset 0.268.0 Bags of Tricks and the Efreeti Bottle regression checks passed");

// 0.269.0 (Capability API 1.559): the Wand of Wonder's table.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const wand = catalog("magic_items").find((one) => one.id === "wand-of-wonder").item;
  assert.deepEqual(wand.use, {
    kind: "utility",
    budget: "action",
    range: 120,
    targets: "any",
    targetCount: 1,
    rollsTable: true,
    charges: 1,
  });
  assert.deepEqual(wand.charges, {
    max: 7,
    recharge: { rests: ["long"], amount: { dice: "1d6+1" } },
    breaksOn: { die: 20, atMost: 1 },
  });
  assert.deepEqual(
    wand.useTable.map((row) => [row.weight, row.label, !!row.use]),
    [
      [5, "You cast Slow", true],
      [5, "You cast Faerie Fire", true],
      [5, "You are stunned until your next turn", true],
      [5, "You cast Gust of Wind", true],
      [5, "You cast Detect Thoughts on the target", false],
      [5, "You cast Stinking Cloud", true],
      [3, "Heavy rain falls around the target", true],
      [3, "An animal appears", true],
      [10, "You cast Lightning Bolt", true],
      [3, "Butterflies fill the air around the target", true],
      [4, "You enlarge the target", true],
      [5, "You cast Darkness", true],
      [4, "Grass grows around the target", false],
      [3, "An object vanishes into the Ethereal Plane", false],
      [4, "You shrink yourself", true],
      [10, "You cast Fireball", true],
      [5, "You cast Invisibility on yourself", true],
      [3, "Leaves grow from the target", false],
      [3, "A stream of gems shoots from the wand", true],
      [5, "A burst of light may blind everyone around you", true],
      [2, "The target's skin turns bright blue", false],
      [3, "The target begins to turn to stone", true],
    ],
  );
  const row = (label) => wand.useTable.find((one) => one.label === label).use;
  const fireball = row("You cast Fireball");
  assert.deepEqual(
    [fireball.range, fireball.saveDifficulty, fireball.amount, fireball.casts],
    [120, 15, { dice: "8d6" }, "spells"],
  );
  for (const label of [
    "You cast Slow",
    "You cast Faerie Fire",
    "You cast Stinking Cloud",
    "You cast Darkness",
    "You enlarge the target",
  ])
    assert.equal(row(label).range, 120, label);
  assert.deepEqual(
    row("An animal appears").calls.options.map((one) => [one.creature, one.weight, one.hostile]),
    [
      ["creatures/rhinoceros", 25, true],
      ["creatures/elephant", 25, true],
      ["creatures/rat", 50, true],
    ],
  );
  assert.deepEqual(
    [
      row("You shrink yourself").targets,
      row("You shrink yourself").save,
      row("You cast Invisibility on yourself").targets,
    ],
    ["self", undefined, "self"],
  );
  assert.deepEqual(row("A burst of light may blind everyone around you").area, { shape: "burst", size: 30 });
  assert.deepEqual(row("The target begins to turn to stone").applies[0].saveEnds.failures, {
    count: 1,
    becomes: "petrified",
  });
}
console.log("ruleset 0.269.0 Wand of Wonder regression checks passed");

// 0.270.0 (Capability API 1.575): the Rod of Lordly Might's buttons.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const entries = new Map(catalog("magic_items").map((one) => [one.id, one]));
  const rod = entries.get("rod-of-lordly-might").item;
  assert.deepEqual(rod.forms, {
    label: "Mace",
    budget: "bonus",
    into: [
      { label: "Flame tongue", item: "magic_items/rod-of-lordly-might-flame-tongue" },
      { label: "Battleaxe +3", item: "magic_items/rod-of-lordly-might-battleaxe" },
      { label: "Spear +3", item: "magic_items/rod-of-lordly-might-spear" },
    ],
  });
  for (const [form, weapon] of [
    ["flame-tongue", "flame-tongue-longsword"],
    ["battleaxe", "battleaxe-3"],
    ["spear", "spear-3"],
  ]) {
    const made = entries.get(`rod-of-lordly-might-${form}`);
    assert.deepEqual(
      [
        made.item.cost,
        made.item.stack,
        made.item.attack.spends.slice(-2).map((one) => one.label),
        made.item.attack.damage.dice,
      ],
      [undefined, 1, ["Drain Life", "Paralyze"], entries.get(weapon).item.attack.damage.dice],
      form,
    );
    assert.match(made.summary, /^Not an SRD magic item/u, form);
  }
}
console.log("ruleset 0.270.0 Rod of Lordly Might regression checks passed");
// 0.271.0 (Capability API 1.570 to 1.573, 1.576): items that absorb for a reaction, pay for slots and are
// found holding something.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const entries = new Map(catalog("magic_items").map((one) => [one.id, one]));
  const spells = new Map(catalog("spells").map((one) => [one.id, one]));
  const rod = entries.get("rod-of-absorption").item;
  assert.deepEqual(
    [rod.charges, rod.worn.absorbs.spends, rod.worn.absorbs.lifetime, rod.worn.paysSlots],
    [{ max: 50, rolled: "1d10" }, "reaction", 50, "slots"],
  );
  for (const [id, maxLevel, charges] of [
    ["ioun-stone-absorption", 4, 20],
    ["ioun-stone-greater-absorption", 8, 50],
  ]) {
    const stone = entries.get(id).item;
    assert.deepEqual(
      [stone.worn.absorbs, stone.charges.max],
      [{ catalogs: ["spells"], maxLevel, charges: "spends", seen: true, spends: "reaction" }, charges],
      id,
    );
  }
  assert.match(entries.get("ioun-stone-absorption").summary, /^Absorption: .*cancel a spell of 4th level or lower/u);
  for (const [id, levels, most] of [
    ["ring-of-spell-storing", "1d6-1", 5],
    ["ioun-stone-reserve", "1d4-1", 3],
  ]) {
    const found = entries.get(id).item.stores.found;
    assert.equal(found.levels, levels, id);
    assert.ok(found.from.some((one) => one.level === most) && found.from.every((one) => one.level <= most), id);
    for (const one of found.from)
      assert.equal(spells.get(one.entry.replace(/^spells\//u, "")).filters.level, one.level, one.entry);
  }
}
console.log("ruleset 0.271.0 absorbing and storing items regression checks passed");
// 0.273.0 (Capability API 1.558, 1.568): Mislead's and Project Image's images.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const image = {
    creature: "creatures/illusory-double",
    count: { flat: 1 },
    initiative: "after",
    commandedWith: "action",
    illusion: true,
  };
  assert.deepEqual(spells.get("mislead").calls, { ...image, rounds: 600 });
  assert.deepEqual(spells.get("mislead").appliesSelf.slice(0, 1), [
    { condition: "invisible", duration: { rounds: 600 }, endsWhenHolder: { attacks: true, casts: ["spells"] } },
  ]);
  assert.deepEqual(
    [spells.get("project-image").calls, spells.get("project-image").range, spells.get("project-image").area],
    [{ ...image, rounds: 14400, within: { distance: 500 } }, 500, { shape: "box", size: 5 }],
  );
  const double = catalog("creatures").find((one) => one.id === "illusory-double");
  assert.match(double.summary, /^Not an SRD stat block/u);
  assert.equal(double.creature.speed, 60);
}
console.log("ruleset 0.273.0 Mislead and Project Image regression checks passed");
// 0.274.0: Chain Lightning's leaps, Death Ward and Antilife Shell, on keys the Engine already reads.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const chain = spells.get("chain-lightning");
  assert.deepEqual(
    [chain.targetCount, chain.targetsPerCostStep, chain.targetsWithinFirst, chain.seen],
    [4, 1, 30, true],
  );
  assert.deepEqual(spells.get("death-ward").applies, [{ condition: "death_ward", duration: { rounds: 4800 } }]);
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "death_ward").hangsOn.uses, 1);
  const shell = spells.get("antilife-shell");
  assert.deepEqual(
    [
      shell.area,
      shell.zone.anchor,
      shell.zone.rounds,
      shell.zone.keepsOut.is.types.includes("undead"),
      shell.zone.keepsOut.is.types.includes("construct"),
      shell.zone.keepsOut.is.types.length,
    ],
    [{ shape: "burst", size: 10 }, "caster", 600, false, false, 12],
  );
}
console.log("ruleset 0.274.0 Chain Lightning, Death Ward and Antilife Shell regression checks passed");
// 0.275.0 (Capability API 1.558, 1.578, 1.586 to 1.588): Arcane Hand's hand and its four effects.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const hand = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (one) => one.id === "arcane-hand",
  ).mechanics;
  assert.deepEqual(hand.calls, {
    creature: "creatures/arcane-hand",
    count: { flat: 1 },
    initiative: "after",
    rounds: 10,
    commandedWith: "bonus",
    fromCaller: { health: true, toHit: { derived: "spell_attack_int" }, adds: { abilityMod: "int" } },
    // Set down within its 120 feet, seen.
    within: { distance: 120, seen: true },
  });
  assert.deepEqual(
    [hand.kind, hand.amount, hand.attackRoll, hand.concentration, hand.range],
    ["utility", undefined, undefined, true, 120],
  );
  const scroll = catalog("magic_items").find((one) => one.id === "spell-scroll-arcane-hand").item.use;
  assert.deepEqual(
    [scroll.calls.fromCaller.toHit, scroll.toHit, scroll.attackRoll],
    [{ const: 9 }, undefined, undefined],
  );
  const creature = catalog("creatures").find((one) => one.id === "arcane-hand").creature;
  assert.deepEqual(
    [creature.defense, creature.size, creature.type, creature.checks.might, creature.keepsOn],
    [20, "large", "object", 8, ["arcane_hand"]],
  );
  const actions = new Map(creature.actions.map((one) => [one.id, one]));
  assert.deepEqual(
    [actions.get("clenched_fist").callerAdds, actions.get("clenched_fist").perCallerStep],
    [false, { dice: "2d8" }],
  );
  assert.deepEqual(
    [actions.get("crush").targetHolds, actions.get("crush").perCallerStep],
    [{ fromSelf: ["grappled"] }, { dice: "2d6" }],
  );
  assert.deepEqual(actions.get("interposing_hand").applies, [{ condition: "interposed", duration: { rounds: 10 } }]);
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "interposed").coverFor, {
    tier: "half",
    who: "caller",
  });
  const contests = new Map(parsedAsset.combat.contests.map((one) => [one.id, one]));
  assert.deepEqual(
    [contests.get("forceful_hand").advantageAtMostSize, contests.get("forceful_hand").onWin.pushRead],
    ["medium", { derived: "arcane_hand_push" }],
  );
  assert.deepEqual(contests.get("forceful_hand").actorHolds, ["arcane_hand"]);
}
console.log("ruleset 0.275.0 Arcane Hand regression checks passed");
// 0.276.0 (Capability API 1.561, 1.589, 1.590): who understands whom, and the Rod of Absorption's slots.
{
  assert.deepEqual(parsedAsset.combat.languages, {
    list: "proficiencies",
    column: "name",
    prefix: "Languages: ",
    split: [", ", " and "],
  });
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const creatures = new Map(catalog("creatures").map((one) => [one.id, one.creature]));
  assert.deepEqual(
    ["goblin", "air-elemental", "lemure", "gnoll", "wolf", "zombie"].map((id) => creatures.get(id).languages),
    [["Common", "Goblin"], ["Primordial", "Auran"], ["Infernal"], ["Gnoll"], [], undefined],
  );
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  assert.equal(spells.get("command-approach").targetTypes.understands, true);
  const rod = catalog("magic_items").find((one) => one.id === "rod-of-absorption").item;
  assert.deepEqual([rod.worn.paysSlots, rod.worn.paysSlotsMax], ["slots", "slots_5"]);
}
console.log("ruleset 0.276.0 languages and Rod of Absorption regression checks passed");
// 0.277.0 (Capability API 1.591): the Efreeti Bottle's first roll holds, and it runs out.
{
  const calls = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.find(
    (one) => one.id === "efreeti-bottle",
  ).item.use.calls;
  assert.deepEqual([calls.keepsRoll, calls.lifetimeUses], [true, 3]);
  assert.deepEqual(
    calls.options.map((one) => [one.label, one.rounds, one.spendsItem, one.pastLifetime]),
    [
      ["It attacks you", 5, true, undefined],
      ["It serves you for an hour", undefined, undefined, undefined],
      ["It grants three wishes", undefined, true, undefined],
      ["It escapes", undefined, true, true],
    ],
  );
}
console.log("ruleset 0.277.0 Efreeti Bottle regression checks passed");
// 0.278.0 (Capability API 1.592, 1.593): the Wand of Wonder's petrification outright and its gems.
{
  const table = JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.find(
    (one) => one.id === "wand-of-wonder",
  ).item.useTable;
  const row = (label) => table.find((one) => one.label.startsWith(label)).use;
  assert.deepEqual(row("A stream of gems"), {
    kind: "attack",
    budget: "action",
    area: { shape: "line", size: 30, width: 5 },
    amount: { dice: "1d4" },
    amountTimes: 10,
    dividedAmong: "caught",
    damageType: "bludgeoning",
  });
  assert.deepEqual(row("The target begins to turn to stone").save.failedBy, {
    atLeast: 5,
    applies: [{ condition: "petrified", duration: "instant" }],
  });
}
console.log("ruleset 0.278.0 Wand of Wonder regression checks passed");
// 0.279.0 (Capability API 1.594 to 1.596): Chain Lightning's leaps from the first, Antilife Shell's
// reach and sweep, and Death Ward's ending and its ward against being slain outright.
{
  const catalog = (file) => JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries;
  const spells = new Map(catalog("spells").map((one) => [one.id, one.mechanics]));
  const chain = spells.get("chain-lightning");
  assert.deepEqual([chain.targetsWithinFirst, chain.targetsWithin], [30, undefined]);
  const scroll = catalog("magic_items").find((one) => one.id === "spell-scroll-chain-lightning");
  if (scroll?.item?.use?.targetCount > 1) assert.equal(scroll.item.use.targetsWithinFirst, 30);
  const ward = spells.get("antilife-shell").zone.keepsOut;
  assert.deepEqual([ward.reach, ward.endsOnSweep], [true, true]);
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "death_ward").hangsOn, {
    uses: 1,
    ends: true,
    outright: true,
    label: "Death Ward",
  });
}
console.log("ruleset 0.279.0 Chain Lightning, Antilife Shell and Death Ward regression checks passed");
// 0.280.0 (Capability API 1.597 to 1.600): Arcane Hand's Grasping Hand, a Forceful Hand that follows, an
// Interposing Hand given another command, and a hand only the strong pass.
{
  const contests = new Map(parsedAsset.combat.contests.map((one) => [one.id, one]));
  // And breaking the Rope of Entanglement (0.295.0).
  assert.equal(parsedAsset.combat.contests.length, 14);
  assert.deepEqual(contests.get("forceful_hand").onWin, {
    push: 5,
    pushRead: { derived: "arcane_hand_push" },
    follows: true,
  });
  const grasping = contests.get("grasping_hand");
  assert.deepEqual(
    [
      grasping.maxSizeAbove,
      grasping.attacker,
      grasping.defender,
      grasping.actorHolds,
      grasping.advantageAtMostSize,
      grasping.onWin,
    ],
    [
      1,
      { checks: ["might"] },
      { checks: ["might", "agility"] },
      ["arcane_hand"],
      "medium",
      { applies: [{ condition: "grappled" }] },
    ],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "interposed").endsWhenSource, {
    acts: true,
  });
  const creature = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.find(
    (one) => one.id === "arcane-hand",
  ).creature;
  assert.deepEqual([creature.passableBy, creature.fillsSpace], [{ ability: "str", above: 26, difficult: true }, false]);
}
console.log("ruleset 0.280.0 Arcane Hand's commands regression checks passed");
// 0.281.0: Forcecage and Wind Walk, on keys the Engine already reads.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.mechanics]),
  );
  const cage = spells.get("forcecage");
  // From 0.284.0 the cage is a ring alone (its bars let spells through), and a Charisma save gets past its
  // teleport ban.
  assert.deepEqual(
    [cage.area, cage.zone.blocks, cage.zone.forbids, cage.zone.rounds, cage.concentration],
    [
      { shape: "wall", size: 80, ring: 20, ringOnly: true },
      ["move"],
      { teleport: { save: "cha_save", difficulty: "caster" } },
      600,
      undefined,
    ],
  );
  const walk = spells.get("wind-walk");
  // The spell's 8 hours are held beside the cloud, for the way back into it.
  assert.deepEqual(
    [walk.targets, walk.targetCount, walk.applies[0]],
    ["ally", 11, { condition: "wind_walking", duration: { rounds: 4800 } }],
  );
  const cloud = parsedAsset.combat.conditions.find((one) => one.condition === "wind_walking");
  // The cloud keeps its own way back.
  assert.deepEqual(
    [cloud.speeds, cloud.resist.map((one) => one.type), cloud.behavior],
    [{ fly: 300 }, ["bludgeoning", "piercing", "slashing"], { only: ["move", "dash"], actions: true }],
  );
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "wind_walking"));
}
console.log("ruleset 0.281.0 Forcecage and Wind Walk regression checks passed");

// Save traits on stat blocks, on keys the Engine already reads.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  const kept = Object.fromEntries(
    [
      "lich",
      "ghast",
      "cultist",
      "cult-fanatic",
      "knight",
      "gladiator",
      "duergar",
      "goat",
      "giant-goat",
      "mule",
      "kraken",
    ].map((id) => [id, creatures.get(id).keepsOn]),
  );
  assert.deepEqual(kept, {
    lich: ["turn_resistance"],
    ghast: ["ghast_stench", "turn_defiance"],
    cultist: ["dark_devotion"],
    "cult-fanatic": ["dark_devotion"],
    knight: ["brave"],
    gladiator: ["brave"],
    duergar: ["duergar_resilience"],
    goat: ["sure_footed"],
    "giant-goat": ["sure_footed"],
    mule: ["sure_footed"],
    kraken: ["kraken_freedom"],
  });
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(condition("turn_resistance").modifiers, [
    { to: "saves", mode: "advantage", against: { conditions: ["turned"] } },
  ]);
  assert.deepEqual(condition("turn_defiance").auras, [
    {
      distance: 30,
      side: "allies",
      self: true,
      conditions: ["turn_resistance"],
      targetTypes: { is: { tags: ["ghoul"] } },
    },
  ]);
  assert.deepEqual(condition("sure_footed").modifiers[0].saves, ["str_save", "dex_save"]);
  assert.deepEqual(condition("kraken_freedom").conditionImmunitiesFrom, [
    { conditions: ["restrained"], catalogs: ["spells", "magic_items"] },
  ]);
  for (const id of SAVE_TRAITS)
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => one.id === id),
      id,
    );
}
console.log("ruleset 0.282.0 save traits regression checks passed");

// Items that call creatures, on keys the Engine already reads.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  for (const [id, creature] of [
    ["bowl-of-commanding-water-elementals", "water-elemental"],
    ["brazier-of-commanding-fire-elementals", "fire-elemental"],
    ["censer-of-controlling-air-elementals", "air-elemental"],
    ["stone-of-controlling-earth-elementals", "earth-elemental"],
  ]) {
    const vessel = items.get(id);
    assert.deepEqual(
      [vessel.use.range, vessel.use.concentration, vessel.use.calls],
      [90, true, { creature: `creatures/${creature}`, count: { flat: 1 }, rounds: 600, hostileOnBreak: true }],
      id,
    );
    assert.deepEqual(vessel.charges, { max: 1, recharge: { rests: ["long"], amount: "max" } }, id);
  }
  const horn = items.get("horn-of-valhalla-silver");
  assert.deepEqual(
    [horn.use.calls, horn.charges.recharge.after],
    [{ creature: "creatures/berserker", count: { dice: "2d4", flat: 2 }, rounds: 600 }, { days: 7 }],
  );
  // The other three horns call theirs, the ring waits from its djinni's departure, and the staff
  // adds its Insect Cloud.
  for (const metal of ["brass", "bronze", "iron"])
    assert.ok(items.get(`horn-of-valhalla-${metal}`).use.calls.hostileUnless, metal);
  const ring = items.get("ring-of-djinni-summoning");
  assert.deepEqual(
    [ring.use.range, ring.use.concentration, ring.use.calls.creature, ring.charges.recharge.after],
    [120, true, "creatures/djinni", { hours: { flat: 24 }, fromDeparture: true }],
  );
  const staff = items.get("staff-of-swarming-insects");
  assert.deepEqual(
    [
      staff.use.label,
      staff.moreUses
        .filter((more) => more.use.calls)
        .map((more) => [more.label, more.use.charges, more.use.calls.options.length]),
    ],
    ["Insect Plague", [["Giant Insect", 4, 4]]],
  );
}
console.log("ruleset 0.283.0 items that call creatures regression checks passed");

// 0.284.0 (Capability API 1.601 to 1.604): Wind Walk's way back, Forcecage's box and its save, and Hunter's
// Mark moved once its target drops.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.mechanics]),
  );
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(
    [condition("wind_walking").actions, condition("wind_walking").onEnd],
    [["spells/wind-walk-revert"], { applies: [{ condition: "feather_fall", duration: { rounds: 10 } }] }],
  );
  assert.deepEqual(condition("wind_reverting").effects, ["cannot-act", "speed-zero"]);
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "wind_reverting"));
  const back = spells.get("wind-walk-revert");
  assert.deepEqual(
    [back.targets, back.endsCondition, back.applies],
    ["self", "wind_walking", [{ condition: "wind_reverting", duration: { rounds: 10 } }]],
  );
  const box = spells.get("forcecage-box");
  assert.deepEqual(
    [box.area, box.targetCount, box.zone.blocks, box.zone.forbids],
    [
      { shape: "wall", size: 40, ring: 10, ringOnly: true },
      1,
      ["move", "spells"],
      { teleport: { save: "cha_save", difficulty: "caster" } },
    ],
  );
  assert.deepEqual(spells.get("hunters-mark").repeats, { budget: "bonus", afterTargetDown: true });
}
console.log("ruleset 0.284.0 Wind Walk, Forcecage and Hunter's Mark regression checks passed");

// A wand, a helm, lenses and a potion that cast, on keys the Engine already reads.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const wand = items.get("wand-of-polymorph");
  assert.deepEqual(
    [
      wand.use.label,
      wand.use.applies,
      wand.use.concentration,
      wand.moreUses.map((more) => [more.label, more.use.saveDifficulty, more.use.save.save]),
    ],
    [
      "Polymorph",
      [{ condition: "polymorphed", duration: { rounds: 600 } }],
      true,
      [["Polymorph (unwilling)", 15, "wis_save"]],
    ],
  );
  assert.deepEqual(wand.charges, {
    max: 7,
    recharge: { rests: ["long"], amount: { dice: "1d6+1" } },
    breaksOn: { die: 20, atMost: 1 },
  });
  const helm = items.get("helm-of-teleportation");
  assert.deepEqual(
    [helm.use.kind, helm.use.teleport.leaves, helm.use.charges, helm.charges],
    ["utility", true, 1, { max: 3, recharge: { rests: ["long"], amount: { dice: "1d3" } } }],
  );
  const eyes = items.get("eyes-of-charming");
  assert.deepEqual(
    [eyes.use.saveDifficulty, eyes.use.targetTypes, eyes.use.applies[0].condition, eyes.charges],
    [
      13,
      { is: { types: ["humanoid"] } },
      "charmed_by_person",
      { max: 3, recharge: { rests: ["long"], amount: "max" } },
    ],
  );
  assert.deepEqual(items.get("potion-of-invisibility").use, {
    kind: "buff",
    budget: "action",
    range: 0,
    targets: "self",
    applies: [
      { condition: "invisible", duration: { rounds: 600 }, endsWhenHolder: { attacks: true, casts: ["spells"] } },
    ],
    consumes: true,
  });
}
console.log("ruleset 0.285.0 items that cast regression checks passed");

// 0.286.0 (Capability API 1.605 to 1.608): Sunlight Weakness, Reckless, Aggressive and Leadership.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  // Amorphous too.
  assert.deepEqual(creatures.get("shadow").keepsOn, ["amorphous", "sunlight_weakness"]);
  assert.deepEqual(condition("sunlight_weakness").heldOnlyIn, { light: ["sunlight"] });
  for (const id of ["berserker", "minotaur"]) {
    const reckless = creatures.get(id).actions.find((one) => one.id === "reckless");
    assert.deepEqual(
      [reckless.free, reckless.beforeAttack, reckless.self, reckless.applies.map((one) => one.condition)],
      [true, true, true, ["reckless", "exposed"]],
      id,
    );
  }
  assert.deepEqual(
    creatures.get("orc").actions.find((one) => one.id === "aggressive"),
    { id: "aggressive", name: "Aggressive", budget: "bonus", move: { share: 1, toward: "seen-hostile" } },
  );
  const leading = creatures.get("knight").actions.find((one) => one.id === "leadership");
  assert.deepEqual(
    [leading.applies, leading.uses],
    [[{ condition: "leadership", duration: { rounds: 10 } }], { per: "encounter", count: 1 }],
  );
  assert.deepEqual(condition("leadership").endsWhenHolder, { incapacitated: true });
  assert.deepEqual(condition("leadership").auras, [
    {
      distance: 30,
      side: "allies",
      needs: ["hearing"],
      seenByHolder: true,
      targetTypes: { understands: true },
      conditions: ["led"],
    },
  ]);
  for (const id of ["sunlight_weakness", "leadership", "led"])
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => one.id === id),
      id,
    );
}
console.log("ruleset 0.286.0 Sunlight Weakness, Reckless, Aggressive and Leadership regression checks passed");

// 0.287.0 (Capability API 1.609 to 1.613): the Horns of Valhalla's requirements, the djinni's ring, the
// Staff of the Python and Insect Cloud.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  for (const [metal, count, derived] of [
    ["brass", { dice: "3d4", flat: 3 }, "prof_simple_weapons"],
    ["bronze", { dice: "4d4", flat: 4 }, "prof_medium_armor"],
    ["iron", { dice: "5d4", flat: 5 }, "prof_martial_weapons"],
  ]) {
    const horn = items.get(`horn-of-valhalla-${metal}`);
    assert.deepEqual(
      [horn.use.calls, horn.charges.recharge.after],
      [{ creature: "creatures/berserker", count, rounds: 600, hostileUnless: { derived, atLeast: 1 } }, { days: 7 }],
      metal,
    );
  }
  const derived = new Map(parsedAsset.sheet.derived.map((one) => [one.id, one]));
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-80, -78).map((one) => one.id),
    ["medium_armor_levels", "prof_medium_armor"],
    "new derived values go at the end",
  );
  assert.deepEqual(derived.get("prof_medium_armor").of, [{ const: 1 }, { derived: "medium_armor_levels" }]);
  assert.deepEqual(
    derived.get("medium_armor_levels").of.map((one) => one.field ?? one.derived),
    ["level_cleric", "level_druid", "level_fighter", "level_paladin", "level_ranger", "armor_first_barbarian"],
  ); // A first barbarian level's training.
  assert.equal(parsedAsset.combat.roundSeconds, 6);
  const ring = items.get("ring-of-djinni-summoning");
  assert.deepEqual(
    [ring.use.calls.spendsItemOnDeath, ring.charges.recharge.after],
    [true, { hours: { flat: 24 }, fromDeparture: true }],
  );
  const python = items.get("staff-of-the-python");
  assert.deepEqual(
    [python.use.range, python.use.calls, python.use.charges, python.charges],
    [
      10,
      {
        creature: "creatures/giant-constrictor-snake",
        count: { flat: 1 },
        becomesItem: true,
        dismissible: { budget: "bonus" },
        spendsItemOnDeath: true,
        commandedWithin: 60,
      },
      undefined,
      undefined,
    ],
  );
  const cloud = items.get("staff-of-swarming-insects").moreUses.find((more) => more.label === "Insect Cloud");
  assert.deepEqual(
    [cloud.use.area, cloud.use.zone, cloud.use.charges, cloud.use.concentration],
    [
      { shape: "burst", size: 30 },
      { rounds: 100, triggers: [], atCast: false, anchor: "caster", obscures: { dispersed: true, notForCaster: true } },
      1,
      undefined,
    ],
  );
}
console.log(
  "ruleset 0.287.0 Horns of Valhalla, djinni's ring, Staff of the Python and Insect Cloud regression checks passed",
);

// 0.288.0 (Capability API 1.610 and 1.614 to 1.616): Animate Trees, Children of the Night, the Pipes of the
// Sewers and Wind Walk's way back into the cloud.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one]),
  );
  const animate = creatures.get("treant").creature.actions.find((one) => one.id === "animate_trees");
  assert.deepEqual(
    [
      animate.calls.options.map((one) => [one.creature, one.count.flat]),
      animate.calls.rounds,
      animate.calls.endsWithCaller,
      animate.calls.dismissible,
      animate.calls.leash,
      animate.uses,
    ],
    [
      [
        ["creatures/animated-tree", 1],
        ["creatures/animated-tree", 2],
      ],
      14400,
      true,
      { budget: "bonus" },
      120,
      { per: "day", count: 1 },
    ],
  );
  const tree = creatures.get("animated-tree");
  const treant = creatures.get("treant");
  assert.deepEqual(
    [
      tree.creature.abilities.int,
      tree.creature.abilities.cha,
      tree.creature.actions.map((one) => one.id),
      tree.creature.languages,
      tree.creature.health,
      tree.filters.environment,
    ],
    [1, 1, ["slam"], undefined, treant.creature.health, undefined],
  );
  assert.ok(
    !treant.creature.traits.some((one) => one.name === "Animate Trees"),
    "the treant's Animate Trees is an action now",
  );
  const children = creatures.get("vampire").creature.actions.find((one) => one.id === "children_of_the_night");
  assert.deepEqual(
    [
      children.calls.options.map((one) => [one.creature, one.count.dice, one.onlyWhere]),
      children.calls.arrivesIn,
      children.calls.rounds,
      children.calls.dismissible,
    ],
    [
      [
        ["creatures/swarm-of-bats", "2d4", { notLight: ["sunlight"] }],
        ["creatures/swarm-of-rats", "2d4", { notLight: ["sunlight"] }],
        ["creatures/wolf", "3d6", { notLight: ["sunlight"], outdoors: true }],
      ],
      { dice: "1d4" },
      600,
      { budget: "bonus" },
    ],
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const pipes = items.get("pipes-of-the-sewers");
  assert.deepEqual(
    [pipes.charges, pipes.use.budget, pipes.use.chargeStep, pipes.use.calls],
    [
      { max: 3, recharge: { rests: ["long"], amount: { dice: "1d3" } } },
      "bonus",
      { max: 2 },
      { creature: "creatures/swarm-of-rats", count: { flat: 1 }, perStep: 1, side: "none", tamedWhile: "piped" },
    ],
  );
  // Played, and its sway a use of its own.
  assert.deepEqual(
    pipes.moreUses.map((more) => [
      more.label,
      more.use.contest?.attacker,
      more.use.contest?.defender,
      more.use.targetTypes?.calledBySelf ?? more.use.targetTypes?.uncontrolled,
    ]),
    [
      ["Play", undefined, undefined, undefined],
      ["Sway a Swarm", ["charisma"], ["wisdom"], true],
    ],
  );
  // A Dexterity check follows them, and thieves' tools after that.
  assert.deepEqual(
    parsedAsset.combat.checks.slice(-5, -3).map((one) => [one.id, one.value]),
    [
      ["wisdom", { abilityMod: "wis" }],
      ["charisma", { abilityMod: "cha" }],
    ],
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.mechanics]),
  );
  assert.deepEqual(spells.get("wind-walk").applies[1], { condition: "wind_walk_lasting", duration: { rounds: 4800 } });
  assert.deepEqual(spells.get("wind-walk-recloud"), {
    kind: "buff",
    targets: "self",
    castingRounds: 10,
    applies: [{ condition: "wind_walking", duration: { rounds: 4800, remainingOf: "wind_walking" } }],
  });
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "wind_walk_lasting").actions, [
    "spells/wind-walk-recloud",
  ]);
  for (const id of ["wind_walk_lasting", "piped"])
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => one.id === id),
      id,
    );
}
console.log(
  "ruleset 0.288.0 Animate Trees, Children of the Night, Pipes of the Sewers and Wind Walk regression checks passed",
);

// Capability API 1.616, data only: Gloves of Missile Snaring, the Robe of Stars, the Ring of
// Invisibility, the Wind Fan, Restorative Ointment, Boots of Speed and the Potion of Gaseous Form.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const gloves = items.get("gloves-of-missile-snaring").use;
  assert.deepEqual(
    [gloves.budget, gloves.reaction, gloves.applies],
    [
      "reaction",
      { on: "hit", blow: "ranged", freeSlot: "hands" },
      [{ condition: "snaring_missiles", duration: { rounds: 1 }, endsAfter: "attacked" }],
    ],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "snaring_missiles").modifiers, [
    { to: "damage-taken", blow: "ranged", dice: "1d10", add: { abilityMod: "dex" }, minus: true },
  ]);
  const robe = items.get("robe-of-stars");
  assert.deepEqual(
    [robe.worn, robe.charges, robe.use.targetCount, robe.use.amount, robe.use.targetsRepeat, robe.use.charges],
    [
      { modifiers: [{ to: "saves", flat: 1 }] },
      { max: 6, recharge: { rests: ["long"], amount: { dice: "1d6" } } },
      7,
      { dice: "1d4+1" },
      true,
      1,
    ],
  );
  assert.deepEqual(items.get("ring-of-invisibility").use.applies, [
    { condition: "ring_invisible", duration: "until-dispelled", endsWhenHolder: { attacks: true, casts: ["spells"] } },
  ]);
  const fan = items.get("wind-fan");
  assert.deepEqual(
    [fan.charges, fan.use.saveDifficulty, fan.use.area, fan.use.charges],
    [
      { max: 1, recharge: { rests: ["long"], amount: "max" }, overuse: { chance: 20, cumulative: true } },
      13,
      { shape: "line", size: 60, width: 10 },
      1,
    ],
  );
  const ointment = items.get("restorative-ointment");
  assert.deepEqual(
    [ointment.charges, ointment.use.kind, ointment.use.amount, ointment.use.ends],
    [{ max: 5, rolled: "1d4+1" }, "heal", { dice: "2d8+2" }, { conditions: ["poisoned", "disease"], count: 2 }],
  );
  const boots = items.get("boots-of-speed");
  assert.deepEqual(
    [boots.charges, boots.use.budget, boots.use.applies],
    [
      { max: 100, recharge: { rests: ["long"], amount: "max" } },
      "bonus",
      [{ condition: "speeding_boots", duration: { rounds: 100 } }],
    ],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "speeding_boots").modifiers, [
    { to: "speed", times: 2 },
    { to: "attacks-taken", mode: "disadvantage", opportunity: true },
  ]);
  assert.deepEqual(items.get("potion-of-gaseous-form").use.applies, [
    { condition: "potion_gaseous_form", duration: { rounds: 600 } },
  ]);
  for (const id of ["snaring_missiles", "speeding_boots"])
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => one.id === id),
      id,
    );
}
console.log(
  "ruleset 0.289.0 snaring gloves, starry robe, invisibility ring, wind fan, ointment, speed boots and gaseous potion regression checks passed",
);

// Capability API 1.616, data only: the Pipes of Haunting, the Rod of Rulership, the Horn of Blasting,
// Dust of Disappearance, the Rope of Entanglement and the Bead of Force.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const pipes = items.get("pipes-of-haunting");
  assert.deepEqual(
    [pipes.charges, pipes.use.range, pipes.use.targets, pipes.use.saveDifficulty, pipes.use.applies],
    [
      { max: 3, recharge: { rests: ["long"], amount: { dice: "1d3" } } },
      0,
      undefined,
      15,
      [{ condition: "frightened", duration: { rounds: 10 }, saveEnds: { save: "wis_save", at: "turn-end" } }],
    ],
  );
  const rod = items.get("rod-of-rulership");
  assert.deepEqual(
    [rod.charges, rod.use.range, rod.use.seen, rod.use.applies],
    [
      { max: 1, recharge: { rests: ["long"], amount: "max" } },
      120,
      true,
      [{ condition: "charmed_by_person", duration: { rounds: 4800 } }],
    ],
  );
  const horn = items.get("horn-of-blasting").use;
  assert.deepEqual(
    [horn.area, horn.amount, horn.damageType, horn.save, horn.saveDifficulty, horn.applies],
    [
      { shape: "cone", size: 30 },
      { dice: "5d6" },
      "thunder",
      { save: "con_save", onSuccess: "half", modes: [{ is: { tags: ["glass_or_crystal"] }, mode: "disadvantage" }] },
      15,
      [{ condition: "deafened", duration: { rounds: 10 } }],
    ],
  );
  const dust = items.get("dust-of-disappearance").use;
  assert.deepEqual(
    [dust.area, dust.targets, dust.consumes, dust.applies],
    [
      { shape: "burst", size: 10 },
      "any",
      true,
      [
        {
          condition: "invisible",
          duration: { rounds: 10, times: "2d4" },
          endsWhenHolder: { attacks: true, casts: ["spells"] },
        },
      ],
    ],
  );
  assert.deepEqual(items.get("rope-of-entanglement").use.applies, [
    { condition: "rope_entangled", duration: "until-dispelled", escapeDc: 15, escapeChecks: ["strength", "dexterity"] },
  ]);
  const bead = items.get("bead-of-force").use;
  assert.deepEqual(
    [bead.range, bead.area, bead.amount, bead.damageType, bead.save, bead.consumes, bead.applies],
    [
      60,
      { shape: "burst", size: 10 },
      { dice: "5d4" },
      "force",
      { save: "dex_save", onSuccess: "negates" },
      true,
      [{ condition: "resilient_sphere", duration: { rounds: 10 } }],
    ],
  );
  assert.deepEqual(parsedAsset.combat.checks.at(-3), {
    id: "dexterity",
    label: "Dexterity",
    value: { abilityMod: "dex" },
  });
}
console.log(
  "ruleset 0.290.0 haunting pipes, rod of rulership, horn of blasting, dust, rope and bead of force regression checks passed",
);

// Capability API 1.616, data only: Animate Objects.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    ["tiny", "small", "medium", "large", "huge"].map((size) => {
      const one = creatures.get(`animated-object-${size}`);
      return [
        one.health,
        one.defense,
        one.actions[0].toHit,
        one.actions[0].damage,
        one.abilities.str,
        one.abilities.dex,
        one.senses,
      ];
    }),
    [
      [20, 18, 8, { dice: "1d4", flat: 4, type: "bludgeoning" }, 4, 18, { blindsight: 30 }],
      [25, 16, 6, { dice: "1d8", flat: 2, type: "bludgeoning" }, 6, 14, { blindsight: 30 }],
      [40, 13, 5, { dice: "2d6", flat: 1, type: "bludgeoning" }, 10, 12, { blindsight: 30 }],
      [50, 10, 6, { dice: "2d10", flat: 2, type: "bludgeoning" }, 14, 10, { blindsight: 30 }],
      [80, 10, 8, { dice: "2d12", flat: 4, type: "bludgeoning" }, 18, 6, { blindsight: 30 }],
    ],
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.mechanics]),
  );
  const calls = spells.get("animate-objects").calls;
  assert.deepEqual(
    [
      calls.rounds,
      calls.options.map((one) => [
        one.creature.replace("creatures/animated-object-", ""),
        one.count.flat,
        one.perStep ?? 0,
        one.fromStep ?? 0,
      ]),
    ],
    [
      10,
      [
        ["tiny", 10, 2, 0],
        ["small", 10, 2, 0],
        ["medium", 5, 1, 0],
        ["large", 2, 0, 0],
        ["large", 3, 0, 1],
        ["large", 4, 0, 3],
        ["huge", 1, 0, 0],
        ["huge", 2, 0, 3],
      ],
    ],
  );
}
console.log("ruleset 0.291.0 Animate Objects regression checks passed");

// 0.292.0 (Capability API 1.617 to 1.621): the Pipes of the Sewers played, the Staff of the Python's reach, and
// what a treant or a summoning spell calls set down within range.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const pipes = items.get("pipes-of-the-sewers");
  const wind = { value: { derived: "wind_instrument_proficiencies" }, atLeast: 1 };
  assert.deepEqual([pipes.use.label, pipes.use.userHolds, pipes.use.usableWhen], ["Call Swarms", ["piping"], wind]);
  const [play, sway] = pipes.moreUses.map((more) => more.use);
  assert.deepEqual(
    [play.budget, play.targets, play.usableWhen, play.applies],
    ["action", "self", wind, [{ condition: "piping", duration: { rounds: 2 } }]],
  );
  assert.deepEqual(
    [sway.free, sway.budget, sway.userHolds, sway.contest.onLose, sway.targetTypes, sway.applies],
    [
      true,
      undefined,
      ["piping"],
      { applies: [{ condition: "pipes_spurned", rounds: 14400 }] },
      { is: { tags: ["rat_swarm"] }, uncontrolled: true, not: { holding: ["pipes_spurned", "piped"] } },
      [{ condition: "piped", duration: "until-dispelled" }],
    ],
  );
  assert.deepEqual(pipes.worn, {
    ignoredBy: { entries: ["creatures/rat", "creatures/giant-rat", "creatures/swarm-of-rats"], untilHarmed: true },
  });
  const piped = parsedAsset.combat.conditions.find((one) => one.condition === "piped");
  assert.deepEqual(
    [piped.endsWhenSource, piped.endsWhenHolder, piped.onEnd],
    [
      { lacks: ["piping"] },
      { cantHearSource: { sense: "hearing" } },
      { when: ["cantHearSource"], applies: [{ condition: "pipes_spurned", duration: { rounds: 14400 } }] },
    ],
  );
  const wanting = parsedAsset.sheet.derived.find((one) => one.id === "wind_instrument_proficiencies");
  assert.deepEqual(
    [wanting.id, wanting.op, wanting.of.map((one) => one.listSum.where.equals)],
    [
      "wind_instrument_proficiencies",
      "sum",
      ["Tools: bagpipes", "Tools: flute", "Tools: horn", "Tools: pan flute", "Tools: shawm"],
    ],
  );
  assert.equal(items.get("staff-of-the-python").use.calls.commandedWithin, 60);
  const treant = JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.find(
    (one) => one.id === "treant",
  );
  assert.deepEqual(treant.creature.actions.find((one) => one.id === "animate_trees").calls.within, {
    distance: 60,
    seen: true,
  });
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.mechanics]),
  );
  assert.deepEqual(
    ["conjure-animals", "conjure-elemental", "find-steed", "project-image"].map((id) => spells.get(id).calls.within),
    [{ distance: 60, seen: true }, { distance: 100 }, { distance: 30 }, { distance: 500 }],
  );
}
console.log("ruleset 0.292.0 pipes played, python's reach and calls within range regression checks passed");

// 0.293.0 (Capability API 1.622 to 1.627): invisibility, a gaseous form and speed ended as a bonus action, speed
// spent by the round, a fan that tears, rolled durations, caught missiles and the Astral Plane.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const condition = (id) => parsedAsset.combat.conditions.find((one) => one.condition === id);
  assert.deepEqual(
    ["ring_invisible", "potion_gaseous_form", "speeding_boots", "astral"].map((id) => condition(id).endable),
    [{ budget: "bonus" }, { budget: "bonus" }, { budget: "bonus" }, { budget: "action" }],
  );
  assert.deepEqual(
    [condition("ring_invisible").countsAs, condition("potion_gaseous_form").countsAs],
    [["invisible"], ["gaseous_form"]],
  );
  assert.equal(items.get("ring-of-invisibility").use.applies[0].condition, "ring_invisible");
  assert.equal(items.get("potion-of-gaseous-form").use.applies[0].condition, "potion_gaseous_form");
  const boots = items.get("boots-of-speed");
  assert.deepEqual(
    [boots.charges.max, boots.use.charges, boots.use.chargesPerRound, boots.use.applies[0].duration],
    [100, 1, true, { rounds: 100 }],
  );
  assert.deepEqual(items.get("wind-fan").charges.overuse, { chance: 20, cumulative: true });
  assert.deepEqual(items.get("restorative-ointment").charges, { max: 5, rolled: "1d4+1" });
  assert.deepEqual(
    ["potion-of-growth", "potion-of-diminution", "dust-of-disappearance"].map(
      (id) => items.get(id).use.applies[0].duration,
    ),
    [
      { rounds: 600, times: "1d4" },
      { rounds: 600, times: "1d4" },
      { rounds: 10, times: "2d4" },
    ],
  );
  const gloves = items.get("gloves-of-missile-snaring");
  assert.deepEqual(
    [gloves.use.label, gloves.moreUses[0].use.reaction, gloves.moreUses[0].use.keepsCaught],
    ["Snare a Missile", { on: "caught", freeSlot: "hands" }, { otherwise: "equipment/arrow-bow" }],
  );
  const robe = items.get("robe-of-stars");
  assert.deepEqual(
    [robe.use.label, robe.moreUses[0].use.applies, robe.moreUses[0].use.dismisses],
    ["Magic Missile", [{ condition: "astral", duration: "until-dispelled" }], { while: "astral", turns: true }],
  );
  const wall = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.find(
    (one) => one.id === "wind-wall",
  );
  assert.ok(JSON.stringify(wall).includes('"holding":["gaseous_form","potion_gaseous_form"]'));
}
console.log(
  "ruleset 0.293.0 ended conditions, rounds of speed, a tearing fan, rolled durations, caught missiles and the Astral Plane regression checks passed",
);

// Capability API 1.627, data only: the Iron Bands of Binding and the Oil of Slipperiness.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const bands = items.get("iron-bands-of-binding");
  assert.deepEqual(
    [
      bands.stack,
      bands.charges,
      bands.use.range,
      bands.use.attackRoll,
      bands.use.toHit,
      bands.use.targetTypes,
      bands.use.applies,
    ],
    [
      1,
      { max: 1, recharge: { rests: ["long"], amount: "max" } },
      60,
      true,
      { abilities: ["dex"], proficiency: { const: 1 } },
      { is: { upToSize: "huge" } }, // Spending the bands, and no second try for a day.
      [
        {
          condition: "restrained",
          duration: "until-dispelled",
          checkEnds: { check: "strength", difficulty: 20, by: "any", spendsItem: true, failedRetryAfter: 14400 },
        },
      ],
    ],
  );
  const oil = items.get("oil-of-slipperiness");
  assert.deepEqual(
    [oil.use.beforeFight, oil.use.targetTypes, oil.use.applies, oil.use.consumes],
    [true, { is: { upToSize: "medium" } }, [{ condition: "freedom_of_movement", duration: { rounds: 4800 } }], true],
  );
  const pour = oil.moreUses[0];
  assert.deepEqual(
    [pour.label, pour.use.area, pour.use.saveDifficulty, pour.use.zone.rounds, pour.use.consumes],
    ["Pour the Oil", { shape: "box", size: 10 }, 13, 4800, true],
  );
}
console.log("ruleset 0.294.0 iron bands and oil of slipperiness regression checks passed");

// Capability API 1.628 to 1.641: carpets, wishes, haunting pipes, a blasting horn and three potions.
{
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one.item]),
  );
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    ["carpet-of-flying", "carpet-of-flying-4x6", "carpet-of-flying-5x7", "carpet-of-flying-6x9"].map((id) => {
      const called = items.get(id).use.calls;
      const carpet = creatures.get(called.creature.replace(/^creatures\//u, ""));
      return [
        called.dismissible,
        called.commandedWithin,
        carpet.speeds.fly,
        carpet.hover,
        carpet.mountCarries,
        carpet.size,
      ];
    }),
    [
      [true, 30, 80, true, { weight: 200, slowedUpTo: 400 }, "medium"],
      [true, 30, 60, true, { weight: 400, slowedUpTo: 800 }, "large"],
      [true, 30, 40, true, { weight: 600, slowedUpTo: 1200 }, "large"],
      [true, 30, 30, true, { weight: 800, slowedUpTo: 1600 }, "large"],
    ],
  );
  assert.deepEqual(parsedAsset.combat.mounts.weights, {
    bySize: { tiny: 7, small: 40, medium: 150, large: 900, huge: 5400, gargantuan: 32000 },
    sheet: { derived: "rider_weight" },
  });
  const wishes = items.get("ring-of-three-wishes");
  assert.deepEqual(
    [wishes.charges, wishes.use.duplicates],
    [
      { max: 3, breaksOn: { die: 2, atMost: 2 } },
      { catalog: "spells", upTo: 8 },
    ],
  );
  const horn = items.get("horn-of-blasting").use;
  assert.deepEqual(
    [horn.amountAgainst, horn.backfires],
    [
      { is: { tags: ["glass_or_crystal"] }, amount: { dice: "10d6" } },
      { chance: 20, amount: { dice: "10d6" }, damageType: "fire", destroys: true },
    ],
  );
  const bottle = items.get("eversmoking-bottle").use;
  assert.deepEqual([bottle.area, bottle.zone.rounds], [{ shape: "burst", size: 60, around: true }, 14400]);
}
console.log(
  "ruleset 0.295.0 carpets, wishes, haunting pipes, a blasting horn and three potions regression checks passed",
);
// Capability API 1.641 kept: venom saves, stone golems, corroding oozes and the fish-commanding trident.
{
  const catalog = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = catalog("creatures");
  const items = catalog("magic_items");
  const spells = catalog("spells");
  assert.deepEqual(creatures.get("giant-spider").creature.actions.find((one) => one.id === "bite").damage, {
    dice: "1d8",
    flat: 3,
    type: "piercing",
    plus: [{ dice: "2d8", type: "poison", save: { save: "con_save", difficulty: 11, onSuccess: "half" } }],
  });
  assert.deepEqual(creatures.get("gray-ooze").creature.corrodesWeapons, {
    tags: ["metal"],
    sparesMagical: true,
    ammunition: true,
  });
  assert.ok(creatures.get("stone-golem").creature.actions.some((one) => one.id === "slow"));
  assert.deepEqual(items.get("trident-of-fish-command").item.use.targetTypes, { is: { tags: ["swimmer"] } });
  assert.equal(spells.get("suggestion").mechanics.appliesOneOf, true);
  assert.ok(parsedAsset.combat.creatureTypes.tags.some((one) => one.id === "swimmer"));
}
console.log("ruleset 0.296.0 Suggestion, venom saves, golems and corrosion regression checks passed");

// Capability API 1.642: coven slots, the Iron Flask, the Ring of Shooting Stars, mundane gear and Earthquake.
{
  const catalog = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = catalog("creatures");
  const items = catalog("magic_items");
  const equipment = catalog("equipment");
  const spells = catalog("spells");
  assert.deepEqual(creatures.get("green-hag").creature.spellcasting.slots, { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1 });
  const flask = items.get("iron-flask").item.use;
  assert.deepEqual(flask.targetTypes, { is: { types: ["celestial", "elemental", "fey", "fiend"] } });
  assert.equal(flask.dismisses, true);
  assert.equal(flask.saveDifficulty, 17);
  assert.equal(items.get("ring-of-shooting-stars").item.moreUses.length, 6);
  assert.deepEqual(items.get("dust-of-dryness").item.use.targetTypes, { is: { tags: ["made_of_water"] } });
  assert.deepEqual(equipment.get("antitoxin-vial").item.use.targetTypes, { not: { types: ["undead", "construct"] } });
  for (const id of ["ball-bearings-bag-of-1000", "caltrops-bag-of-20", "hunting-trap"])
    assert.ok(equipment.get(id).item.use.zone, id);
  const quake = spells.get("earthquake").mechanics;
  assert.equal(quake.kind, "debuff");
  assert.deepEqual(quake.zone.terrain, { difficult: true });
  assert.equal(quake.zone.breaksConcentration, true);
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  for (const id of ["antitoxin", "hunting_trapped", "caltrops_stopped", "scintillating"])
    assert.ok(conditions.has(id), id);
  assert.ok(parsedAsset.combat.creatureTypes.tags.some((one) => one.id === "made_of_water"));
  assert.ok(creatures.get("water-elemental").creature.tags.includes("made_of_water"));
}
console.log("ruleset 0.297.0 coven slots, flasks, shooting stars and mundane gear regression checks passed");

// Capability API 1.642 kept, and 1.643 to 1.647: nightmares, the Cube of Force, sequences, Geas,
// Mind Blank and Sequester.
{
  const catalog = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = catalog("creatures");
  const items = catalog("magic_items");
  const spells = catalog("spells");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(spells.get("phantasmal-killer").mechanics.applies[0], {
    condition: "phantasmal_4d10",
    duration: { rounds: 10 },
    paidSteps: { atMost: 0 },
  });
  assert.equal(conditions.get("phantasmal_4d10").harms.dice, "4d10");
  assert.equal(items.get("cube-of-force").item.charges.max ?? items.get("cube-of-force").item.charges.count ?? 36, 36);
  assert.deepEqual(items.get("shield-of-missile-attraction").item.worn.modifiers, [
    { to: "damage-taken", attacks: "weapon", blow: "ranged", times: 0.5 },
  ]);
  assert.deepEqual(creatures.get("violet-fungus").creature.actions[0].sequence, [
    { action: "rotting_touch", dice: { count: 1, sides: 4 } },
  ]);
  assert.ok(creatures.get("grick").creature.actions[0].sequence);
  assert.ok(creatures.get("gibbering-mouther").creature.actions[0].sequence);
  assert.equal(spells.get("geas").mechanics.appliesOneOf, true);
  assert.equal(spells.get("geas").mechanics.applies.length, 4);
  for (const id of ["geased_harm_none", "geased_keep_away", "geased_no_spells"])
    assert.equal(conditions.get(id).harms.at, "defies", id);
  assert.deepEqual(conditions.get("mind_blank").wards.where, { filter: "school", equals: "Divination" });
  assert.equal(conditions.get("sequestered").stasis, true);
  assert.equal(spells.get("sequester").mechanics.applies[0].condition, "sequestered");
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "sequestered"));
}
console.log("ruleset 0.298.0 and 0.299.0 nightmares, sequences, Geas and Sequester regression checks passed");

// Capability API 1.648 to 1.661: languages, true sight, safe falls,
// choking dust, gases, the Holy Avenger's aura, the robe seen, the Pearl of Power, arrows of slaying, the
// missile-drawing shield, the Cube of Force's first faces, the Broom of Flying and the cleric's gear.
{
  const catalog = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = catalog("creatures");
  const items = catalog("magic_items");
  const spells = catalog("spells");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.equal(conditions.get("feebleminded").languages, "none");
  assert.equal(conditions.get("tongues").languages, "all");
  assert.deepEqual(conditions.get("cats_grace").fallsSafely, { upTo: 20, unless: ["incapacitated"] });
  assert.equal(conditions.get("sneezing_and_choking").suffocates, true);
  assert.deepEqual(conditions.get("alter_self_natural_weapons").weapon.names, ["unarmed"]);
  assert.equal(conditions.get("scintillating").whenSeen, true);
  assert.ok(parsedAsset.combat.senses.find((one) => one.id === "truesight").seesTrue);
  assert.deepEqual(spells.get("cloudkill").mechanics.save.against, { qualities: ["gas"] });
  const gasBreaths = [...creatures.values()].filter((one) =>
    (one.creature?.actions ?? []).some((action) => action.save?.against?.qualities?.includes("gas")),
  );
  assert.equal(gasBreaths.length, 20);
  assert.deepEqual(items.get("necklace-of-adaptation").item.worn.keepsOn, ["adapted_breathing"]);
  assert.deepEqual(items.get("holy-avenger-longsword").item.worn.keepsOn, ["holy_avenger_aura"]);
  assert.deepEqual(items.get("pearl-of-power").item.use.recovers, {
    group: "slots",
    upTo: { const: 3 },
    most: 3,
    count: 1,
  });
  const arrows = [...items.values()].filter((one) => /^arrow-of-[a-z]+-slaying$/u.test(one.id));
  assert.equal(arrows.length, 14);
  assert.ok(arrows.every((one) => one.item.tags.includes("arrow") && one.item.ammoRider.spentOnUse === true));
  assert.deepEqual(items.get("shield-of-missile-attraction").item.worn.drawsAim, {
    within: 10,
    blow: "ranged",
    weapon: true,
  });
  assert.deepEqual(
    items
      .get("cube-of-force")
      .item.moreUses.slice(0, 2)
      .map((one) => [one.use.charges, one.use.zone.sealsAir, one.use.zone.blocks]),
    [
      [1, true, undefined],
      [2, undefined, ["ranged"]],
    ],
  );
  assert.equal(items.get("broom-of-flying").item.use.calls.creature, "creatures/flying-broom");
  assert.deepEqual(creatures.get("flying-broom").creature.mountCarries, {
    weight: 200,
    slowedUpTo: 400,
    slowedSpeed: 30,
  });
  const cleric = parsedAsset.items.startingGear.find((one) => one.id === "cleric");
  assert.deepEqual(
    cleric.choices
      .flatMap((choice) => choice.options)
      .filter((one) => one.offeredWhen)
      .map((one) => [one.label, one.offeredWhen.derived]),
    [
      ["A warhammer (if proficient)", "prof_martial_weapons"],
      ["Chain mail (if proficient)", "prof_heavy_armor"],
    ],
  );
}
console.log(
  "ruleset 0.300.0 and 0.301.0 languages, gases, auras, slaying arrows, the broom and the cleric's gear regression checks passed",
);

// Capability API 1.662 to 1.674: Bull's Strength, Quivering Palm's days, Armor of Invulnerability,
// attunement by class and Use Magic Device, Teleport's table, the slippers, the level cap and creature saves.
{
  const catalog = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = catalog("creatures");
  const items = catalog("magic_items");
  const spells = catalog("spells");
  const features = catalog("features");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(conditions.get("bulls_strength").derivedChanges, { carrying_capacity: { times: 2 } });
  assert.deepEqual(features.get("way-of-the-open-hand-quivering-palm").mechanics.applies[0], {
    condition: "quivering",
    duration: "until-dispelled",
    lastsDays: { field: "level_monk" },
  });
  assert.equal(items.get("armor-of-invulnerability").item.use.applies[0].whileItemWorn, true);
  // Attunement by a class, several classes or a spellcaster; a people or an alignment stays text.
  assert.deepEqual(items.get("holy-avenger-longsword").item.binds.needs, [
    { value: { field: "level_paladin" }, atLeast: 1 },
  ]);
  assert.deepEqual(items.get("staff-of-the-magi").item.binds.needs, [
    { value: { derived: "attunes_by_sor_wlk_wiz" }, atLeast: 1 },
  ]);
  assert.deepEqual(items.get("wand-of-fireballs").item.binds.needs, [
    { value: { derived: "max_spell_level" }, atLeast: 1 },
  ]);
  // And the two talismans' alignments, and the Dwarven Thrower's dwarf.
  assert.equal([...items.values()].filter((one) => one.item?.binds?.needs).length, 30);
  assert.ok(parsedAsset.sheet.derived.every((one) => one.id.length <= 40));
  assert.deepEqual(parsedAsset.items.needsWaivedBy, { derived: "use_magic_device" });
  assert.deepEqual(
    parsedAsset.sheet.derived.slice(-70, -60).map((one) => one.id),
    [
      "attunes_by_brd_clr_drd",
      "attunes_by_brd_clr_drd_sor_wlk_wiz",
      "attunes_by_clr_drd_pal",
      "attunes_by_clr_drd_wlk",
      "attunes_by_drd_sor_wlk_wiz",
      "attunes_by_sor_wlk_wiz",
      "use_magic_device",
      "thieves_tools_proficient",
      "thieves_tools_proficiency",
      "thieves_tools_check",
    ],
    "new derived values go at the end",
  );
  // Teleport's table, on the spell, its scroll and the Helm of Teleportation.
  for (const port of [
    spells.get("teleport").mechanics.teleport,
    items.get("spell-scroll-teleport").item.use.teleport,
    items.get("helm-of-teleportation").item.use.teleport,
  ]) {
    assert.deepEqual(
      port.familiarity.map((row) => [row.id, row.mishap, row.similar ?? 0, row.off ?? 0]),
      [
        ["circle", 0, 0, 0],
        ["object", 0, 0, 0],
        ["very", 5, 8, 11],
        ["casual", 33, 10, 10],
        ["once", 43, 10, 20],
        ["described", 43, 10, 20],
        ["false", 50, 50, 0],
      ],
    );
    assert.deepEqual(port.mishap, { dice: "3d10", type: "force" });
  }
  // The slippers climb by a condition kept off Grease's slippery ground; the fight's climb is the typed one.
  assert.deepEqual(items.get("slippers-of-spider-climbing").item.worn, { keepsOn: ["slippers_climbing"] });
  assert.deepEqual(conditions.get("slippers_climbing"), {
    condition: "slippers_climbing",
    speeds: { climb: "walk" },
    climbNotOn: { slippery: true },
  });
  assert.deepEqual(spells.get("grease").mechanics.zone.terrain, { difficult: true, slippery: true });
  assert.deepEqual(parsedAsset.combat.economy.movementModes.climb, { field: "climb_speed" });
  assert.deepEqual(parsedAsset.sheet.totals, [
    {
      fields: [
        "level_barbarian",
        "level_bard",
        "level_cleric",
        "level_druid",
        "level_fighter",
        "level_monk",
        "level_paladin",
        "level_ranger",
        "level_rogue",
        "level_sorcerer",
        "level_warlock",
        "level_wizard",
        "level_other",
      ],
      max: 20,
      label: "Class levels",
    },
  ]);
  // Saves failed badly, and immunity for a day.
  const action = (creature, id) => creatures.get(creature).creature.actions.find((one) => one.id === id);
  assert.deepEqual(action("mummy", "dreadful_glare").save.failedBy, {
    atLeast: 5,
    applies: [
      // On the mummy's clock.
      { condition: "frightened", duration: { rounds: 1, of: "source" } },
      { duration: { rounds: 1, of: "source" }, condition: "paralyzed" },
    ],
  });
  assert.deepEqual(action("sprite", "shortbow").save.failedBy.resultAtMost, 5);
  assert.deepEqual(
    action("homunculus", "bite").save.failedBy.applies.map((one) => one.condition),
    ["poisoned", "asleep"],
  );
  assert.deepEqual(action("drow", "hand_crossbow").save.failedBy.applies[1], {
    duration: "instant",
    condition: "asleep",
    endsWith: "poisoned",
  });
  assert.deepEqual(action("adult-red-dragon", "frightful_presence").oncePerTarget, {
    whenSaved: true,
    whenEnds: true,
    until: "long",
  });
  assert.deepEqual(action("mummy", "dreadful_glare").oncePerTarget, {
    whenSaved: true,
    until: "long",
    shared: "mummy_glare",
  });
  assert.deepEqual(action("mummy-lord", "dreadful_glare").oncePerTarget.shared, "mummy_lord_glare");
  assert.deepEqual(action("harpy", "luring_song").oncePerTarget, { whenSaved: true, until: "long" });
  assert.equal(
    [...creatures.values()].flatMap((one) => one.creature?.actions ?? []).filter((one) => one.oncePerTarget).length,
    32,
  );
}
console.log(
  "ruleset 0.302.0 Bull's Strength, attunement, Teleport's table, the slippers, the level cap and creature saves regression checks passed",
);

// Capability API 1.675 to 1.682: pulls, creatures that hang on, the spiders' poison, slaying held
// to the low, Flyby, swarms, squeezing and Steadfast.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one]),
  );
  const action = (creature, id) => creatures.get(creature).creature.actions.find((one) => one.id === id);
  assert.deepEqual(
    [action("balor", "whip").pull, action("balor", "whip").save, action("roper", "reel")],
    [
      25,
      { save: "str_save", difficulty: 20, onSuccess: "none" },
      {
        id: "reel",
        name: "Reel",
        budget: "action",
        reach: 50,
        autoHit: true,
        targetCount: 4,
        targetHolds: { fromSelf: ["grappled"] },
        pull: 25,
      },
    ],
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(conditions.get("stirge_attached").attaches, { sourceAttacks: "none", endsAfterHarm: 10 });
  assert.deepEqual(conditions.get("cloaker_attached").takesSourceHarm, { share: 0.5 });
  assert.deepEqual(
    action("cloaker", "bite").applies.map((one) => [
      one.condition,
      one.withAdvantage ?? false,
      one.checkEnds?.difficulty,
    ]),
    [
      ["cloaker_attached", false, 16],
      ["blinded", true, undefined],
    ],
  );
  for (const spider of ["giant-spider", "giant-wolf-spider", "phase-spider"])
    assert.deepEqual(
      action(spider, "bite").onFell.applies.map((one) => one.condition),
      ["poisoned", "paralyzed"],
      spider,
    );
  assert.equal(action("solar", "slaying_longbow").slaysHealthAtMost, 190);
  assert.equal(action("sea-hag", "death_glare").dropsOnFailedSave, true);
  assert.deepEqual(
    ["owl", "swarm-of-rats", "black-pudding", "bearded-devil"].map((id) => creatures.get(id).creature.keepsOn),
    [["flyby"], ["swarm_unhealing", "swarming"], ["corrosive_form", "amorphous"], ["steadfast", "magic_resistance"]],
  );
  assert.deepEqual(parsedAsset.combat.sizes.squeezing, { costs: 2, condition: "squeezed" });
  assert.deepEqual(conditions.get("steadfast").heldOnlyIn, { allySeenWithin: 30 });
  // Every swarm shares spaces, and four creatures are amorphous.
  const keeping = (id) => [...creatures.values()].filter((one) => one.creature?.keepsOn?.includes(id)).length;
  assert.deepEqual([keeping("swarming"), keeping("amorphous"), keeping("flyby")], [keeping("swarm_unhealing"), 4, 3]);
}
console.log(
  "ruleset 0.303.0 pulls, hangers-on, spiders, slaying, Flyby, swarms, squeezing and Steadfast regression checks passed",
);

// Capability API 1.689: weapon poisons, wounds that close on healing, caltrops that slow, disarming,
// Etherealness and the Periapt of Wound Closure.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one]),
  );
  const equipment = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/equipment.json")).entries.map((one) => [one.id, one]),
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one]),
  );
  const action = (creature, id) => creatures.get(creature).creature.actions.find((one) => one.id === id);
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(
    ["poison_basic", "poison_drow", "poison_purple_worm", "poison_wyvern"].map((id) => [
      conditions.get(id).onHit.weapon,
      conditions.get(id).onHit.save.difficulty,
    ]),
    [
      [true, 10],
      [true, 13],
      [true, 19],
      [true, 15],
    ],
  );
  assert.deepEqual(equipment.get("poison-basic").item.use.applies, [
    { condition: "poison_basic", duration: { rounds: 10 } },
  ]);
  for (const id of ["drow-poison", "purple-worm-poison", "wyvern-poison"])
    assert.equal(equipment.get(id).item.use.applies[0].endsAfter, "own-hit", id);
  assert.deepEqual(conditions.get("infernal_wound_1d10").endsWhen, ["healed-by-magic"]);
  assert.deepEqual(conditions.get("caltrops_stopped"), {
    condition: "caltrops_stopped",
    modifiers: [{ to: "speed", flat: -10 }],
    endsWhen: ["healed"],
  });
  assert.deepEqual(equipment.get("caltrops-bag-of-20").item.use.zone.terrain, {
    spareSlowWalkers: true,
    endsWalk: true,
  });
  assert.deepEqual(equipment.get("ball-bearings-bag-of-1000").item.use.zone.terrain, { spareSlowWalkers: true });
  assert.deepEqual(equipment.get("hunting-trap").item.use.zone.disarm, { check: "thieves_tools", tripsOnFailBy: 5 });
  assert.ok(parsedAsset.combat.standard.includes("disarm"));
  assert.deepEqual(conditions.get("fast_hands").grants.standard, ["disarm"]);
  // The skill or the Proficiencies row, whichever is larger.
  assert.deepEqual(parsedAsset.combat.checks.find((one) => one.id === "thieves_tools").value, {
    derived: "thieves_tools_total",
  });
  const periapt = items.get("periapt-of-wound-closure").item;
  assert.deepEqual([periapt.worn.keepsOn, periapt.stats.hit_die_times], [["wound_closure"], 2]);
  assert.equal(conditions.get("wound_closure").stabilizesWhenDying, true);
  for (const dice of parsedAsset.rests[0].dice) assert.equal(dice.times.itemStat.stat, "hit_die_times", dice.pool);
  assert.deepEqual(action("ghost", "etherealness").dismisses, { while: "ethereal_shift", turns: true });
  assert.deepEqual(action("nightmare", "ethereal_stride").dismisses.carries, {
    count: 3,
    within: 5,
    condition: "ethereal_shift",
  });
  assert.equal(action("phase-spider", "ethereal_jaunt").budget, "bonus");
  assert.deepEqual(conditions.get("ethereal_jaunt").endable, { budget: "bonus" });
}
console.log(
  "ruleset 0.304.0 weapon poisons, wounds, caltrops, disarming, Etherealness and Periapt regression checks passed",
);

// Capability API 1.696: the androsphinx's Roar, the merrow's Harpoon, the ghost's Possession,
// domination, Telekinesis on what a creature holds, the talismans, who reads a scroll, the thrower's sneeze, and
// every fight check a creature gives.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one]),
  );
  const items = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one]),
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one]),
  );
  const action = (creature, id) => creatures.get(creature).creature.actions.find((one) => one.id === id);
  assert.deepEqual(action("androsphinx", "roar"), {
    id: "roar",
    name: "Roar",
    budget: "action",
    uses: { per: "day", count: 3 },
    byUse: ["roar_1", "roar_2", "roar_3"],
  });
  assert.deepEqual(action("androsphinx", "roar_3").damage, { dice: "8d10", type: "thunder" });
  assert.deepEqual(
    [action("merrow", "harpoon").contest, action("merrow", "harpoon").pull],
    [{ attacker: ["strength"], defender: ["strength"] }, 20],
  );
  const possession = action("ghost", "possession");
  assert.deepEqual(
    [possession.dismisses, possession.targetTypes, possession.applies],
    [
      { while: "possessed", possesses: true },
      { is: { types: ["humanoid"] } },
      [{ condition: "possessed", duration: "until-dispelled" }],
    ],
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(conditions.get("possessed"), {
    condition: "possessed",
    controls: true,
    endsWhenHolder: { downed: true },
    endable: { budget: "bonus" },
  });
  assert.equal(conditions.get("dominated").controls, true);
  assert.ok(conditions.get("protected_from_evil_good").conditionImmunitiesFrom[0].conditions.includes("possessed"));
  assert.deepEqual(spells.get("telekinesis").mechanics.contest.takesMode, { label: "Object", restLabel: "Creature" });
  assert.deepEqual(items.get("talisman-of-pure-good").item.binds.needs, [
    { value: { derived: "alignment_good_evil" }, atLeast: 1 },
  ]);
  assert.deepEqual(items.get("talisman-of-ultimate-evil").item.binds.needs, [
    { value: { derived: "alignment_good_evil" }, atMost: -1 },
  ]);
  const words = parsedAsset.sheet.derived.find((one) => one.id === "alignment_good_evil");
  assert.deepEqual([words.op, words.from, words.table], ["wordsTable", { field: "alignment" }, { good: 1, evil: -1 }]);
  const missile = items.get("spell-scroll-magic-missile").item;
  assert.deepEqual(
    [missile.userNeeds.map((one) => one.value.field), missile.userNeedsAny],
    [["level_sorcerer", "level_wizard"], true],
  );
  assert.equal(items.get("spell-scroll-hunters-mark").item.userNeedsAny, undefined);
  const dust = items.get("dust-of-sneezing-and-choking").item.use;
  assert.deepEqual(
    [dust.appliesSelfSaves, dust.appliesSelf.map((one) => one.condition)],
    [true, ["sneezing_and_choking"]],
  );
  // Every creature without a sheet gives every check.
  const checkIds = parsedAsset.combat.checks.map((one) => one.id).filter((one) => one !== "spellcasting");
  for (const [id, entry] of creatures)
    if (!entry.creature.sheet)
      assert.deepEqual(
        checkIds.filter((one) => entry.creature.checks?.[one] === undefined),
        [],
        id,
      );
  assert.deepEqual(
    [creatures.get("merrow").creature.checks.strength, creatures.get("merrow").creature.checks.thieves_tools],
    [4, 0],
  );
}
console.log(
  "ruleset 0.305.0 Roar, Harpoon, Possession, domination, Telekinesis, talismans, scrolls, dust and creature checks regression checks passed",
);

// Capability API 1.696, no new keys: Echolocation and a creature's spellcasting ability check.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // "The bat can't use its blindsight while deafened": the blindsight is a condition held off while deafened.
  for (const range of [60, 120]) {
    assert.deepEqual(conditions.get(`echolocation_${range}`), {
      condition: `echolocation_${range}`,
      senses: { blindsight: range },
      heldOffWhile: { conditions: ["deafened"] },
    });
    assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === `echolocation_${range}`));
  }
  const echo = [...creatures]
    .filter(([, one]) => one.keepsOn?.some((id) => id.startsWith("echolocation_")))
    .map(([id, one]) => [id, one.keepsOn.find((each) => each.startsWith("echolocation_")), one.senses?.blindsight]);
  assert.deepEqual(echo.sort(), [
    ["bat", "echolocation_60", undefined],
    ["darkmantle", "echolocation_60", undefined],
    ["giant-bat", "echolocation_60", undefined],
    ["killer-whale", "echolocation_120", undefined],
    ["swarm-of-bats", "echolocation_60", undefined],
  ]);
  // "The pit fiend's spellcasting ability is Charisma": its Spellcasting ability check is Charisma's +7.
  assert.equal(creatures.get("pit-fiend").checks.spellcasting, 7);
  assert.equal(creatures.get("goblin").checks.spellcasting, undefined);
  // And the oni in its humanoid form.
  assert.equal(
    [...creatures.values()].filter((one) => !one.sheet && one.checks?.spellcasting !== undefined).length,
    23,
  );
}
console.log("ruleset 0.306.0 Echolocation and creature spellcasting checks regression checks passed");

// Capability API 1.697 to 1.703: possession kept out, the Harpoon's size, alignment, the talismans
// and the Sphere of Annihilation.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = read("creatures");
  const items = read("magic_items");
  const spells = read("spells");
  for (const id of ["magic-circle", "hallow"])
    assert.ok(spells.get(id).mechanics.zone.keepsOut.cantGive.includes("possessed"), id);
  assert.equal(spells.get("hallow").mechanics.zone.keepsOut.frees.length, 9);
  assert.deepEqual(creatures.get("merrow").creature.actions.find((one) => one.id === "harpoon").ridersIs, {
    upToSize: "huge",
  });
  assert.equal(creatures.get("orc").creature.alignment, "chaotic evil");
  // And the race (1.713).
  assert.deepEqual(parsedAsset.combat.creatureTypes.tagsFrom, ["race", "alignment"]);
  assert.deepEqual(
    ["lawful", "chaotic", "good", "evil", "neutral"].map((id) =>
      parsedAsset.combat.creatureTypes.tags.some((one) => one.id === id),
    ),
    [true, true, true, true, true],
  );
  const good = items.get("talisman-of-pure-good").item;
  assert.deepEqual(
    [good.use.targetTypes, good.use.killsAtMost, good.charges, good.statsIf[0].add],
    [{ is: { tags: ["evil"] } }, 100000, { max: 7, breaksOn: { die: 2, atMost: 2 } }, { spell_attack_bonus: 2 }],
  );
  assert.deepEqual(
    good.touchHarms.map((one) => [one.dice, one.type]),
    [
      ["8d6", "radiant"],
      ["6d6", "radiant"],
    ],
  );
  assert.deepEqual(items.get("talisman-of-ultimate-evil").item.use.targetTypes, { is: { tags: ["good"] } });
  const sphere = items.get("sphere-of-annihilation").item.use;
  assert.deepEqual(
    [sphere.area, sphere.zone.move.check.check, sphere.zone.move.check.holding.tags],
    [{ shape: "burst", size: 2, oneCell: true }, "arcana", ["sphere_talisman"]],
  );
  assert.ok(items.get("talisman-of-the-sphere").item.tags.includes("sphere_talisman"));
  assert.ok(parsedAsset.combat.checks.some((one) => one.id === "arcana"));
  assert.equal(creatures.get("lich").creature.checks?.arcana ?? 18, 18);
}
console.log(
  "ruleset 0.307.0 possession wards, the Harpoon's size, alignment, talismans and the Sphere regression checks passed",
);

// Capability API 1.704 to 1.708: web and ice walkers, the War Mage's cover, the Animated Shield, the
// solar's Flying Sword and water's harm.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = read("creatures");
  const items = read("magic_items");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(conditions.get("web_walker").unhinderedBy, ["Web"]);
  assert.deepEqual(conditions.get("war_mage_cover").coverIgnored, { upTo: "half", attacks: "spell" });
  assert.deepEqual(conditions.get("ice_walk").easyGround, ["snow", "Sleet Storm"]);
  assert.deepEqual(conditions.get("water_susceptible").harmedEntering, {
    terrain: ["water"],
    harm: { flat: 1, damageType: "cold" },
  });
  for (const id of ["web_walker", "war_mage_cover", "ice_walk", "water_susceptible"])
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => (one.id ?? one) === id),
      id,
    );
  assert.ok(creatures.get("giant-spider").creature.keepsOn.includes("web_walker"));
  assert.ok(creatures.get("young-white-dragon").creature.keepsOn.includes("ice_walk"));
  assert.ok(creatures.get("fire-elemental").creature.keepsOn.includes("water_susceptible"));
  for (const tier of [1, 2, 3])
    assert.deepEqual(items.get(`wand-of-the-war-mage-${tier}`).item.worn.keepsOn, ["war_mage_cover"]);
  assert.deepEqual(without(items.get("animated-shield").item.toggle, "onLabel", "offLabel"), {
    label: "Animate",
    budget: "bonus",
    freesSlots: true,
    rounds: 10,
  });
  const sword = creatures.get("solar").creature.actions.find((one) => one.id === "flying_sword");
  assert.deepEqual(
    [sword.budget, sword.calls.creature, sword.calls.fromCaller, sword.calls.commandedWith],
    ["bonus", "creatures/flying-sword", { action: "greatsword" }, "bonus"],
  );
  assert.ok(!creatures.get("solar").creature.traits.some((one) => one.name === "Flying Sword"));
}
console.log(
  "ruleset 0.308.0 web and ice walkers, War Mage cover, Animated Shield, Flying Sword and water's harm regression checks passed",
);

// Capability API 1.708, no new keys: Dominate's advantage, ending Rage, Shocking Grasp, Sunburst, Wall
// of Force, ghoul claws and turn-long monster effects.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = read("creatures");
  const spells = read("spells");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  for (const id of ["dominate-person", "dominate-beast", "dominate-monster"])
    assert.equal(spells.get(id).mechanics.save.advantageIfFought, true, id);
  assert.deepEqual(conditions.get("raging").endable, { budget: "bonus" });
  assert.deepEqual(conditions.get("shocked").effects, ["cannot-react"]);
  assert.deepEqual(spells.get("shocking-grasp").mechanics.applies, [
    { condition: "shocked", duration: { rounds: 1, at: "turn-start" } },
  ]);
  assert.deepEqual(spells.get("sunburst").mechanics.applies, [
    { condition: "blinded", duration: { rounds: 10 }, saveEnds: { save: "con_save", at: "turn-end" } },
  ]);
  assert.deepEqual(spells.get("wall-of-force").mechanics.zone.blocks, ["move", "ranged", "spells"]);
  // The ghoul's spares elves too.
  assert.deepEqual(creatures.get("ghoul").creature.actions.find((one) => one.id === "claws").ridersIs, {
    except: { types: ["undead"], tags: ["elf"] },
  });
  assert.deepEqual(creatures.get("ghast").creature.actions.find((one) => one.id === "claws").ridersIs, {
    except: { types: ["undead"] },
  });
  const clock = (id, action) => creatures.get(id).creature.actions.find((one) => one.id === action).applies[0].duration;
  assert.deepEqual(clock("cloaker", "moan"), { rounds: 1, of: "source" });
  assert.deepEqual(clock("vrock", "stunning_screech"), { rounds: 1, of: "source" });
  assert.deepEqual(clock("mummy-lord", "blinding_dust"), { rounds: 1 });
  assert.deepEqual(clock("dretch", "fetid_cloud"), { rounds: 1, at: "turn-start" });
  assert.deepEqual(
    creatures.get("pseudodragon").creature.actions.find((one) => one.id === "sting").save.failedBy.atLeast,
    5,
  );
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => one.id === "shocked"));
}
console.log(
  "ruleset 0.309.0 Dominate's advantage, ending Rage, Shocking Grasp, Sunburst, Wall of Force, ghoul claws and turn clocks regression checks passed",
);

// Capability API 1.708, no new keys: Heat Metal's searing, the fiends' venoms, the vampires' sunlight, the
// chuul's and otyugh's tentacles and the mimic's Adhesive.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = read("creatures");
  const spells = read("spells");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  const action = (creature, id) => creatures.get(creature).creature.actions.find((one) => one.id === id);
  assert.deepEqual(spells.get("heat-metal").mechanics.applies, [
    { condition: "heat_metal_burned", duration: { rounds: 1, at: "turn-start", of: "source" } },
  ]);
  assert.deepEqual(conditions.get("heat_metal_burned").effects, [
    "own-attacks-disadvantage",
    "own-checks-disadvantage",
  ]);
  assert.deepEqual(conditions.get("pit_fiend_venom"), {
    condition: "pit_fiend_venom",
    effects: ["cannot-heal"],
    harms: { at: "turn-start", dice: "6d6", type: "poison" },
  });
  assert.deepEqual(
    action("pit-fiend", "bite").applies.map((one) => one.condition),
    ["poisoned", "pit_fiend_venom"],
  );
  assert.deepEqual(action("bearded-devil", "beard").applies[1], {
    condition: "bearded_devil_venom",
    duration: "instant",
    endsWith: "poisoned",
  });
  assert.deepEqual(conditions.get("sunlight_hypersensitive").heldOnlyIn, { light: ["sunlight"] });
  for (const id of ["vampire", "vampire-spawn"])
    assert.ok(creatures.get(id).creature.keepsOn.includes("sunlight_hypersensitive"), id);
  assert.deepEqual(action("mimic", "pseudopod").ridersIs, { upToSize: "huge" });
  assert.deepEqual(action("chuul", "tentacles").targetHolds, { fromSelf: ["grappled"] });
  assert.deepEqual(
    [action("otyugh", "tentacle_slam").save.onSuccess, action("otyugh", "tentacle_slam").targetHolds],
    ["half", { fromSelf: ["grappled"] }],
  );
  for (const id of ["heat_metal_burned", "pit_fiend_venom", "bearded_devil_venom", "sunlight_hypersensitive"])
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => one.id === id),
      id,
    );
}
console.log(
  "ruleset 0.310.0 Heat Metal, fiends' venom, vampires' sunlight, tentacles and the mimic regression checks passed",
);

// 0.311.0 to 0.337.0 (Capability API 1.708, then 1.726, then 1.739).
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const creatures = read("creatures");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  // The rakshasa's curse blocks every rest, and remove curse ends it as a curse.
  assert.deepEqual(conditions.get("rakshasa_cursed"), {
    condition: "rakshasa_cursed",
    kinds: ["curse"],
    blocksRests: "all",
  });
  assert.deepEqual(creatures.get("rakshasa").creature.actions.find((one) => one.id === "claw").applies, [
    { condition: "rakshasa_cursed", duration: "until-dispelled" },
  ]);
  // The tarrasque's carapace turns back Magic Missile, line spells and ranged spell attacks on a 6.
  assert.deepEqual(conditions.get("reflective_carapace").reflects, {
    sides: 6,
    backFrom: 6,
    against: { catalogs: ["spells"], entries: ["spells/magic-missile"], area: ["line"], attackRoll: "ranged" },
  });
  assert.deepEqual(creatures.get("tarrasque").creature.keepsOn, ["reflective_carapace", "magic_resistance"]);
  // Summoned demons and mephits still go with their summoner.
  assert.equal(
    creatures.get("dust-mephit").creature.actions.find((one) => one.id === "variant_summon_mephits").calls
      .endsWithCaller,
    true,
  );
  for (const id of [
    "laughing",
    "running_water_harmed",
    "dwarven_plate_braced",
    "rakshasa_cursed",
    "reflective_carapace",
  ])
    assert.ok(
      parsedAsset.sheet.live.conditions.some((one) => (one.id ?? one) === id),
      id,
    );
}
console.log("ruleset 0.336.0 the rakshasa's curse and the tarrasque's carapace regression checks passed");

// 0.337.0 (Capability API 1.739): Shocking Grasp against metal, what each creature wears, Comprehend Languages,
// the feather token's whip and the Helm of Brilliance's gems.
{
  const read = (file) =>
    new Map(JSON.parse(srdCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const spells = read("spells");
  const items = read("magic_items");
  const creatures = read("creatures");
  assert.deepEqual(spells.get("shocking-grasp").mechanics.against, [
    { is: { wears: { tags: ["metal"] } }, mode: "advantage" },
  ]);
  const metal = [...creatures.values()].filter((one) => one.creature.wears?.includes("metal")).map((one) => one.id);
  // And the oni in its humanoid form, and the roped erinyes.
  assert.equal(metal.length, 16);
  for (const id of ["knight", "guard", "veteran", "hobgoblin"]) assert.ok(metal.includes(id), id);
  assert.ok(!metal.includes("bandit"));
  assert.deepEqual(spells.get("comprehend-languages").mechanics.applies, [
    { condition: "comprehending", duration: { rounds: 600 } },
  ]);
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "comprehending"),
    { condition: "comprehending", languages: "understands" },
  );
  assert.ok(parsedAsset.sheet.live.conditions.some((one) => (one.id ?? one) === "comprehending"));
  assert.equal(items.get("feather-token-whip").item.use.calls.endsWithCaller, "incapacitated");
  assert.deepEqual(items.get("helm-of-brilliance").item.worn.whileLeft, [
    { keys: ["resist"], uses: "Wall of Fire (ruby)" },
    { keys: ["keepsOn"], charges: true },
  ]);
}
console.log(
  "ruleset 0.337.0 Shocking Grasp, Comprehend Languages, the whip and the Helm of Brilliance regression checks passed",
);

// Capability API 1.739: the chain devil's chains, Defender, the scroll of Counterspell and
// Magical Secrets' cantrips.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const items = read("magic_items");
  const creatures = read("creatures");
  const devil = creatures.get("chain-devil").creature;
  assert.deepEqual(devil.actions.find((one) => one.id === "animate_chains").calls, {
    creature: "creatures/animated-chain",
    count: { flat: 4 },
    rounds: 14400,
    initiative: "after",
    commandedBy: { action: "multiattack" },
    endsWithCaller: "incapacitated",
    within: { distance: 60 },
  });
  assert.deepEqual(
    devil.actions.find((one) => one.id === "chain").applies.map((one) => one.condition),
    ["grappled", "restrained", "chain_devil_barbed"],
  );
  assert.deepEqual(creatures.get("animated-chain").creature.actions[0].unlessImposing, ["grappled"]);
  assert.deepEqual(
    parsedAsset.combat.conditions.find((one) => one.condition === "chain_devil_barbed"),
    { condition: "chain_devil_barbed", harms: { at: "turn-start", dice: "2d6", type: "piercing" } },
  );
  for (const id of ["defender-greatsword", "defender-longsword", "defender-rapier", "defender-shortsword"])
    assert.deepEqual(items.get(id).item.attack.bonusToDefense, { upTo: 3, label: "Defender" }, id);
  const scroll = items.get("spell-scroll-counterspell").item.use;
  assert.deepEqual(
    [scroll.kind, scroll.budget, scroll.level, scroll.reaction.cancels, scroll.reaction.upTo],
    ["utility", "reaction", 3, true, "paid"],
  );
  assert.deepEqual(parsedAsset.sheet.builder.steps.find((one) => one.id === "magical_secrets").filters, {
    kind: ["spell", "cantrip"],
  });
}
console.log(
  "ruleset 0.340.0 the chain devil's chains, Defender, the scroll of Counterspell and Magical Secrets regression checks passed",
);

// Capability API 1.739: the goat of terror's horns and aura, the ice devil's Wall of Ice, the
// Dancing Sword, and ghouls and elves.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const items = read("magic_items");
  const creatures = read("creatures");
  const terror = items.get("figurine-of-wondrous-power-ivory-goat-of-terror").item.use;
  assert.deepEqual(terror.wieldsWhileCalled, {
    items: ["magic_items/lance-1", "magic_items/longsword-2"],
    takes: "action",
  });
  assert.deepEqual(creatures.get("ivory-goat-of-terror").creature.keepsOn, ["goat_of_terror_aura"]);
  const aura = parsedAsset.combat.conditions.find((one) => one.condition === "goat_of_terror_aura").auras[0];
  assert.deepEqual(
    [aura.distance, aura.side, aura.whileRidden, aura.save.save, aura.save.difficulty],
    [30, "enemies", true, "wis_save", 15],
  );
  const wall = creatures.get("ice-devil").creature.actions.find((one) => one.id === "wall_of_ice");
  assert.deepEqual(
    [
      wall.area.shape,
      wall.area.size,
      wall.area.ring,
      wall.zone.sections.health,
      wall.zone.sections.defense,
      wall.zone.blocks,
    ],
    ["wall", 30, 20, 30, 5, ["move", "sight"]],
  );
  for (const kind of ["greatsword", "longsword", "rapier", "shortsword"]) {
    const calls = items.get(`dancing-sword-${kind}`).item.use.calls;
    assert.deepEqual(
      [calls.creature, calls.becomesItem, calls.commandedWith, calls.leash, calls.initiative],
      [`creatures/dancing-sword-${kind}`, true, "bonus", 30, "after"],
      kind,
    );
    assert.deepEqual(
      creatures.get(`dancing-sword-${kind}`).creature.actions[0].uses,
      { per: "encounter", count: 4 },
      kind,
    );
  }
  assert.deepEqual(items.get("dancing-sword-rapier").item.use.calls.fromCaller, {
    toHit: { derived: "dancing_sword_hit_finesse" },
    adds: { derived: "dancing_sword_finesse_mod" },
  });
  assert.equal(parsedAsset.sheet.derived.length, 456);
  assert.deepEqual(creatures.get("ghoul").creature.actions.find((one) => one.id === "claws").ridersIs, {
    except: { types: ["undead"], tags: ["elf"] },
  });
  assert.deepEqual(creatures.get("ghast").creature.actions.find((one) => one.id === "claws").ridersIs, {
    except: { types: ["undead"] },
  });
  assert.deepEqual(creatures.get("drow").creature.tags, ["drow", "elf"]);
  assert.deepEqual(parsedAsset.combat.creatureTypes.tagsFrom, ["race", "alignment"]);
  for (const [id, entry] of creatures) if (entry.creature.type === "object") assert.ok(entry.creature.checks, id);
}
console.log(
  "ruleset 0.344.0 the goat of terror, the ice devil's wall, the Dancing Sword and ghouls and elves regression checks passed",
);

// Capability API 1.739: Raise Dead's ordeal, the Dwarven Thrower's dwarf, Simulacrum, the
// Necklace of Fireballs, the Helm of Brilliance's rolled gems, the Helm of Comprehending Languages, the Cloak of the
// Manta Ray, the Mirror of Life Trapping and the Feather Token's bird.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const items = read("magic_items");
  const spells = read("spells");
  const creatures = read("creatures");
  for (const id of ["raise-dead", "resurrection"])
    assert.deepEqual(spells.get(id).mechanics.tracks, [{ track: "returned_from_death", by: 4 }], id);
  assert.deepEqual(
    without(
      parsedAsset.sheet.live.tracks.find((one) => one.id === "returned_from_death"),
      "showWhenSet",
    ),
    {
      $comment: parsedAsset.sheet.live.tracks.find((one) => one.id === "returned_from_death").$comment,
      id: "returned_from_death",
      label: "Back from the dead (penalty)",
      min: 0,
      max: 4,
    },
  );
  assert.deepEqual(
    parsedAsset.rests.find((one) => one.id === "long").restore.find((one) => one.track === "returned_from_death"),
    { track: "returned_from_death", by: { const: -1 } },
  );
  assert.deepEqual(
    parsedAsset.combat.levels
      .filter((one) => one.track === "returned_from_death")
      .map((one) => [one.at, one.modifiers.map((each) => [each.to, each.flat])]),
    [1, 2, 3, 4].map((step) => [
      step,
      [
        ["attacks", -1],
        ["saves", -1],
        ["checks", -1],
      ],
    ]),
  );
  assert.deepEqual(items.get("dwarven-thrower").item.binds.needs, [{ value: { derived: "race_dwarf" }, atLeast: 1 }]);
  const dwarf = parsedAsset.sheet.derived.find((one) => one.id === "race_dwarf");
  assert.deepEqual([dwarf.op, dwarf.from, dwarf.table], ["wordsTable", { field: "race" }, { dwarf: 1 }]);
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "simulacrum").modifiers, [
    { to: "health-max", times: 0.5 },
  ]);
  assert.ok(parsedAsset.gm.sheetGuidance.includes("copy_of the beast or humanoid it copies and condition simulacrum"));
  const necklace = items.get("necklace-of-fireballs").item;
  assert.deepEqual(
    [necklace.charges, necklace.use.charges, necklace.use.chargeStep, necklace.use.range],
    [{ max: 9, rolled: "1d6+3" }, 1, { max: 6, amount: { dice: "1d6" } }, 60],
  );
  const helm = items.get("helm-of-brilliance").item;
  assert.deepEqual(
    [helm.charges, helm.moreUses.slice(0, 3).map((one) => one.uses)],
    [
      { max: 10, rolled: "1d10" },
      [
        { max: 40, rolled: "4d10" },
        { max: 30, rolled: "3d10" },
        { max: 20, rolled: "2d10" },
      ],
    ],
  );
  assert.deepEqual(items.get("helm-of-comprehending-languages").item.use.applies, [
    { condition: "comprehending", duration: { rounds: 600 } },
  ]);
  assert.deepEqual(items.get("cloak-of-the-manta-ray").item.worn, { keepsOn: ["water_breathing"] });
  const mirror = items.get("mirror-of-life-trapping").item.use;
  assert.deepEqual(
    [mirror.area, mirror.save, mirror.saveDifficulty, mirror.dismisses],
    [
      { shape: "burst", size: 30, around: true },
      { save: "cha_save", onSuccess: "negates", succeeds: { is: { types: ["construct"] } } },
      15,
      true,
    ],
  );
  assert.deepEqual(items.get("feather-token-bird").item.use.calls.creature, "creatures/feather-token-bird");
  const bird = creatures.get("feather-token-bird").creature;
  assert.deepEqual([bird.actions, bird.mountCarries, bird.speeds.fly], [[], { weight: 500, slowedUpTo: 1000 }, 120]);
  // Every creature without a sheet gives every check, those the package makes up too.
  const checkIds = parsedAsset.combat.checks.map((one) => one.id).filter((one) => one !== "spellcasting");
  for (const [id, entry] of creatures)
    if (!entry.creature.sheet)
      assert.deepEqual(
        checkIds.filter((one) => entry.creature.checks?.[one] === undefined),
        [],
        id,
      );
  assert.equal(creatures.get("arcane-hand").creature.checks.strength, 8);
}
console.log(
  "ruleset 0.352.0 Raise Dead's ordeal, the Dwarven Thrower, Simulacrum, the necklace, the helms, the cloak, the mirror and the bird regression checks passed",
);

// Capability API 1.740 to 1.749: the lamp oil poured and lit, the chain devil's one grapple, the
// ice devil's wall ending with it, the Dancing Sword's return, X-ray Vision, the Goodberry scroll, the harpy's song
// kept up, the ebony fly and onyx dog, breaking Dimensional Shackles and the Necklace of Prayer Beads.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const items = read("magic_items");
  const creatures = read("creatures");
  const equipment = read("equipment");
  const oil = equipment.get("lamp-oil-flask")?.item ?? items.get("lamp-oil-flask")?.item;
  assert.equal(oil.use.label, "Throw");
  assert.deepEqual(
    oil.moreUses.map((one) => [one.label, one.use.zone?.triggers]),
    [["Pour and light", ["enter", "turn-end"]]],
  );
  const chain = creatures.get("chain-devil").creature.actions.find((one) => one.id === "chain");
  assert.ok(chain.applies.some((one) => one.condition === "grappled" && one.unlessImposing?.includes("grappled")));
  assert.equal(
    creatures.get("ice-devil").creature.actions.find((one) => one.id === "wall_of_ice").zone.endsWithCaller,
    "incapacitated",
  );
  for (const kind of ["greatsword", "longsword", "rapier", "shortsword"])
    assert.equal(items.get(`dancing-sword-${kind}`).item.use.calls.endsWhenSpent, true, kind);
  // By material.
  assert.deepEqual(
    parsedAsset.combat.senses.find((one) => one.id === "xray"),
    { id: "xray", label: "X-ray Vision", throughWalls: { stone: 12, metal: 1, wood: 36, dirt: 36 } },
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "xray_vision").senses, { xray: 30 });
  assert.deepEqual(items.get("ring-of-x-ray-vision").item.use.againBeforeRest, {
    rests: ["long"],
    save: { save: "con_save", difficulty: 15 },
    tracks: [{ track: "exhaustion", by: 1 }],
  });
  // Gone after a day.
  assert.deepEqual(items.get("spell-scroll-goodberry").item.use.makesItems, {
    item: "magic_items/goodberry",
    count: 10,
    lasts: [{ minutes: 1440 }],
  });
  const song = creatures.get("harpy").creature.actions.find((one) => one.id === "luring_song");
  assert.deepEqual(
    [song.sustains, song.concentration, song.applies[0].duration],
    [{ budget: "bonus" }, undefined, { rounds: 1, of: "source" }],
  );
  assert.equal(items.get("figurine-of-wondrous-power-ebony-fly").item.use.calls.creature, "creatures/giant-fly");
  const fly = creatures.get("giant-fly").creature;
  assert.deepEqual(
    [fly.health, fly.defense, fly.speed, fly.speeds, fly.senses, fly.mountCarries, fly.actions],
    [{ dice: "3d10+3" }, 11, 30, { fly: 60 }, { darkvision: 60 }, { weight: 420 }, []],
  );
  assert.equal(items.get("figurine-of-wondrous-power-onyx-dog").item.use.calls.creature, "creatures/onyx-dog-mastiff");
  const dog = creatures.get("onyx-dog-mastiff").creature;
  assert.deepEqual(
    [dog.abilities.int, dog.languages, dog.senses],
    [8, ["Common"], { darkvision: 60, see_invisibility: 60 }],
  );
  assert.deepEqual(items.get("dimensional-shackles").item.use.applies[0].checkEnds, {
    check: "might",
    difficulty: 30,
    spendsItem: true,
    failedRetryAfter: 14400,
  });
  const beads = items.get("necklace-of-prayer-beads").item;
  assert.deepEqual(
    [beads.use, beads.stack, beads.moreUsesRolled],
    [undefined, 1, { dice: "1d4+2", weights: [6, 6, 0, 4, 2, 1, 1] }],
  );
  assert.deepEqual(
    beads.moreUses.map((one) => [one.label, one.use.budget, one.usesOf ?? one.uses.max]),
    [
      ["Bless (blessing bead)", "bonus", 6],
      ["Cure Wounds (curing bead)", "bonus", 6],
      ["Lesser Restoration (curing bead)", "bonus", "Cure Wounds (curing bead)"],
      ["Greater Restoration (favor bead)", "bonus", 6],
      ["Branding Smite (smiting bead)", "bonus", 6],
      ["Planar Ally (summons bead)", "bonus", 6],
      ["Wind Walk (wind walking bead)", "bonus", 6],
    ],
  );
  assert.deepEqual(beads.moreUses[5].use.calls, {
    from: { catalog: "creatures", filters: { type: ["Celestial", "Elemental", "Fiend"] } },
    count: { flat: 1 },
    rolled: true,
    dismissible: { budget: "action" },
  });
}
console.log(
  "ruleset 0.360.0 the lamp oil, the devils, the Dancing Sword, X-ray Vision, Goodberry, the harpy, the figurines, the shackles and the Prayer Beads regression checks passed",
);

// Capability API 1.750 to 1.752: the contact and ingested poisons, the mummy lord's Blinding Dust
// around it, the Game Master's rules reference, Forbiddance, Contingency's statuettes and the climbing gloves.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const items = read("magic_items");
  const creatures = read("creatures");
  const equipment = read("equipment");
  const spells = read("spells");
  for (const id of [
    "assassins-blood",
    "crawler-mucus",
    "midnight-tears",
    "oil-of-taggit",
    "pale-tincture",
    "torpor",
    "truth-serum",
  ]) {
    const use = equipment.get(id).item.use;
    assert.deepEqual([use.kind, use.range, use.targets, use.consumes], ["debuff", 5, "any", true], id);
  }
  assert.deepEqual(equipment.get("torpor").item.use.applies[0].duration, { rounds: 600, times: "4d6" });
  assert.deepEqual(equipment.get("pale-tincture").item.use.applies[0].saveEnds, {
    save: "con_save",
    at: "days",
    days: 1,
    successes: 7,
    harmsOnFail: { dice: "1d6", type: "poison" },
  });
  assert.deepEqual(equipment.get("midnight-tears").item.use.applies, [
    { condition: "midnight_tears", duration: "until-dispelled", lastsDays: "midnight" },
  ]);
  assert.equal(equipment.get("midnight-tears").item.use.save, undefined);
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(conditions.get("midnight_tears").onEnd, {
    harm: { dice: "9d6", type: "poison", save: { save: "con_save", difficulty: 17, onSuccess: "half" } },
    when: ["expired"],
  });
  assert.equal(conditions.get("pale_tincture").keepsDamage, true);
  const dust = creatures.get("mummy-lord").creature.actions.find((one) => one.id === "blinding_dust");
  assert.deepEqual(
    [dust.area, dust.targetCount, dust.range],
    [{ shape: "burst", size: 5, around: true }, 2, undefined],
  );
  assert.ok(parsedAsset.gmReference.includes("False Appearance") && parsedAsset.gmReference.length <= 16000);
  const ward = spells.get("forbiddance").mechanics;
  assert.deepEqual(
    [ward.area, ward.zone, ward.targetTypes, ward.beforeFight],
    [
      { shape: "box", size: 200 },
      { rounds: 1000, triggers: ["enter", "turn-start"], atCast: false, outlasts: true, forbids: { teleport: "into" } },
      { is: { types: ["celestial", "elemental", "fey", "fiend", "undead"] } },
      true,
    ],
  );
  assert.deepEqual(items.get("contingency-statuette-downed").item.stores, {
    catalogs: ["spells"],
    levels: 5,
    count: 1,
    castsOn: { on: "down" },
  });
  assert.deepEqual(items.get("contingency-statuette-harmed").item.stores.castsOn, { on: "harmed" });
  assert.deepEqual(items.get("gloves-of-swimming-and-climbing").item.worn.modifiers, [
    { to: "checks", skills: ["athletics"], flat: 5, for: ["climb", "swim"] },
  ]);
}
console.log(
  "ruleset 0.365.0 the poisons, Blinding Dust, the rules reference, Forbiddance, Contingency and the gloves regression checks passed",
);

// Capability API 1.753 to 1.755: Magic Jar, Forbiddance's choices, Magic Circle's ward and the
// vampire's forms.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const spells = read("spells");
  const creatures = read("creatures");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  assert.deepEqual(spells.get("magic-jar").mechanics.applies, [
    { condition: "magic_jar_soul", duration: "until-dispelled" },
  ]);
  assert.deepEqual(conditions.get("magic_jar_soul").actions, ["spells/magic-jar-possess", "spells/magic-jar-return"]);
  assert.deepEqual(conditions.get("magic_jarred"), {
    condition: "magic_jarred",
    controls: true,
    holderDies: { save: "cha_save", difficulty: { derived: "spell_save_dc" } },
    endable: { budget: "action" },
  });
  const possess = spells.get("magic-jar-possess").mechanics;
  assert.deepEqual(possess.targetTypes.is.outsideZoneOf, [
    "magic-circle",
    "magic-circle-celestial",
    "magic-circle-elemental",
    "magic-circle-fey",
    "magic-circle-fiend",
    "magic-circle-undead",
  ]);
  assert.deepEqual(possess.targetTypes.is.except, { holding: ["protected_from_evil_good"] });
  assert.deepEqual(
    [possess.unlessImposing, spells.get("magic-jar-return").mechanics.unlessImposing],
    [["magic_jarred"], ["magic_jarred"]],
  );
  const forbiddance = spells.get("forbiddance").mechanics;
  assert.deepEqual(
    [forbiddance.kindChoice, forbiddance.damageTypeChoice, forbiddance.zone.forbids],
    ["many", ["radiant", "necrotic"], { teleport: "into" }],
  );
  const vampire = creatures.get("vampire").creature;
  assert.equal(vampire.actions.length, 15);
  assert.deepEqual(vampire.hangsOn, {
    uses: 1,
    label: "Misty Escape",
    becomes: { action: "shapechange_mist", form: "creatures/vampire-mist-form" },
  });
  assert.deepEqual(
    creatures.get("vampire-mist-form").creature.actions.map((one) => one.id),
    ["shapechange_bat", "shapechange_mist"],
  );
  assert.equal(creatures.get("vampire-bat-form").creature.size, "tiny");
}
console.log(
  "ruleset 0.367.0 Magic Jar, Forbiddance's choices, Magic Circle's ward and the vampire's forms regression checks passed",
);

// Capability API 1.756 to 1.760: Wish's menu and its stress, Wish's immunity to one spell,
// X-ray Vision's limits by material, Creation's object and Goodberry's day.
{
  const read = (file) =>
    new Map(JSON.parse(shippedCatalogSources.get(`catalogs/${file}.json`)).entries.map((one) => [one.id, one]));
  const spells = read("spells");
  const items = read("magic_items");
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  const wishes = [...spells.keys()].filter((id) => id.startsWith("wish-"));
  assert.equal(wishes.length, 15);
  assert.deepEqual(
    conditions.get("wish_lost").forbids.entries,
    ["wish", ...wishes].map((id) => `spells/${id}`),
  );
  const heal = spells.get("wish-heal").mechanics;
  assert.deepEqual([heal.kind, heal.healsAll, heal.targetCount, heal.unseals], ["heal", true, 20, true]);
  assert.deepEqual(
    heal.appliesSelf.map((one) => one.condition),
    ["wish_stressed", "wish_weakened", "wish_lost"],
  );
  assert.deepEqual(conditions.get("wish_weakened").abilities, { str: { atMost: 3 } });
  assert.deepEqual(spells.get("wish-resistance-fire").mechanics.applies, [
    { condition: "resist_fire", duration: "until-dispelled" },
  ]);
  const ward = spells.get("wish-immunity").mechanics;
  assert.deepEqual(
    [ward.wardPick, ward.targetCount, ward.applies],
    [true, 10, [{ condition: "wished_ward", duration: { rounds: 4800 } }]],
  );
  assert.ok(!parsedAsset.gmReference.includes("immune to a single spell"));
  assert.deepEqual(parsedAsset.rests.find((one) => one.id === "long").clear.conditions, [
    "tranquility",
    "wish_stressed",
    "strength_drained",
  ]);
  assert.deepEqual(spells.get("wall-of-stone").mechanics.zone.material, { of: "stone", inches: 6 });
  const creation = spells.get("creation").mechanics;
  assert.deepEqual(
    [creation.area, creation.makesItems.item, creation.makesItems.lasts.map((one) => one.minutes)],
    [undefined, "magic_items/created-object", [1440, 720, 60, 10, 1]],
  );
  assert.deepEqual(items.get("spell-scroll-creation").item.use.makesItems, creation.makesItems);
  assert.deepEqual(spells.get("goodberry").mechanics.makesItems.lasts, [{ minutes: 1440 }]);
  assert.ok(items.get("created-object").item);
}
console.log("ruleset 0.368.0 and 0.369.0 Wish, X-ray Vision's limits and Creation regression checks passed");

// Capability API 1.761: how much thought each creature puts into a fight.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(parsedAsset.combat.minds, {
    ability: "int",
    tiers: [
      { atLeast: 0, mind: "mindless" },
      { atLeast: 3, mind: "cunning" },
      { atLeast: 8, mind: "tactical" },
      { atLeast: 15, mind: "genius" },
    ],
  });
  assert.deepEqual(
    parsedAsset.combat.creatureTypes.types.filter((one) => one.mind).map((one) => [one.id, one.mind]),
    [
      ["beast", "instinct"],
      ["construct", "mindless"],
      ["ooze", "mindless"],
      ["object", "mindless"],
    ],
  );
  assert.deepEqual(
    [...creatures]
      .filter(([, one]) => one.mind && one.mind !== "instinct" && one.mind !== "cunning")
      .map(([id, one]) => [id, one.mind]),
    [
      ["minotaur-skeleton", "mindless"],
      ["ogre-zombie", "mindless"],
      ["skeleton", "mindless"],
      ["warhorse-skeleton", "mindless"],
      ["zombie", "mindless"],
    ],
  );
}
console.log("ruleset 0.370.0 creature minds regression checks passed");

// Capability API 1.762: morale, the Dungeon Master's optional variant.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(parsedAsset.combat.morale, {
    check: { save: "wis_save", difficulty: 10 },
    on: ["surprised", "hurt", "helpless", "leader-down", "half-down"],
    halfDownUnanswered: true,
    hurtBelow: 0.5,
    surrenders: ["cunning", "tactical", "genius"],
    neverSurrender: ["undead", "fiend"],
    unlessImmune: "frightened",
  });
  assert.deepEqual(
    [...creatures].filter(([, one]) => one.leader).map(([id]) => id),
    ["archmage", "bandit-captain", "cult-fanatic", "knight", "noble", "priest", "veteran"],
  );
}
console.log("ruleset 0.371.0 morale regression checks passed");

// Capability API 1.763: how a creature goes about a fight.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(creatures.get("wolf").behavior, { targets: ["wounded"], pack: true });
  assert.deepEqual(creatures.get("goblin").behavior, { temperament: "cowardly", targets: ["weakest"] });
  assert.deepEqual(creatures.get("hobgoblin").behavior, { temperament: "disciplined", pack: true });
  assert.deepEqual(creatures.get("kobold").behavior, { pack: true });
  assert.deepEqual(creatures.get("adult-red-dragon").behavior, {
    temperament: "arrogant",
    shifts: [
      { on: "bloodied", to: "methodical" },
      { on: "ally-down", to: "methodical" },
      { on: "cornered", to: "reckless" },
    ],
    targets: ["casters"],
    opens: ["fire_breath"],
  });
  assert.deepEqual(creatures.get("adult-brass-dragon").behavior, {
    temperament: "honourable",
    targets: ["casters"],
    opens: ["breath_weapons"],
  });
  assert.deepEqual(creatures.get("hell-hound").behavior, { opens: ["fire_breath"], pack: true });
  for (const id of ["ghoul", "grick", "darkmantle", "mimic", "gargoyle", "doppelganger", "bugbear"])
    assert.equal(creatures.get(id).behavior?.ambush, true, id);
  assert.deepEqual(creatures.get("mage").behavior, { role: "controller", targets: ["casters"] });
  assert.deepEqual(creatures.get("priest").behavior, { role: "supporter" });
  assert.equal(creatures.get("bandit").behavior, undefined);
}
console.log("ruleset 0.372.0 creature behavior regression checks passed");

// Spells the guided builder adds come prepared; a catalog row still starts unprepared.
{
  const steps = new Map(parsedAsset.sheet.builder.steps.map((step) => [step.id, step]));
  assert.deepEqual(steps.get("spells").stamp, { class: { fromWithin: "spell_class" }, prepared: true });
  assert.deepEqual(steps.get("magical_secrets").stamp, { class: "bard", prepared: true });
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  assert.equal(spells.find((one) => one.id === "fireball").rows[0].values.prepared, false);
}
console.log("ruleset 0.373.0 builder spells prepared regression checks passed");

// 0.374.0 (Capability API 1.764 and 1.765): prone with unconsciousness, zones entered only by moving.
{
  const conditions = new Map(parsedAsset.combat.conditions.map((one) => [one.condition, one]));
  for (const id of ["unconscious", "asleep", "slept"]) assert.deepEqual(conditions.get(id).alsoApplies, ["prone"], id);
  assert.equal(conditions.get("paralyzed").alsoApplies, undefined);
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.mechanics]),
  );
  assert.deepEqual(
    [...spells].filter(([, one]) => one?.zone?.enterOnlyByMoving).map(([id]) => id),
    ["cloudkill", "incendiary-cloud", "moonbeam", "spirit-guardians"],
  );
  assert.equal(spells.get("wall-of-fire").zone.enterOnlyByMoving, undefined);
  // Up to 0.451.0 the definition's version is the package's minor; from 1.0.0 it keeps counting on its own.
  if (/^0\.\d+\.0$/u.test(shippedManifest.version))
    assert.equal(
      parsedAsset.version,
      Number(/^0\.(\d+)\.0$/u.exec(shippedManifest.version)[1]),
      "the definition's version is the package's minor",
    );
  else assert.ok(parsedAsset.version > 451, "the definition's version keeps counting past 0.451.0's 451");
}
console.log("ruleset 0.374.0 prone and moving zones regression checks passed");

// 0.375.0 (Capability API 1.766): class features come with the class.
{
  const step = parsedAsset.sheet.builder.steps.find((one) => one.id === "features");
  assert.equal(step.takesAll, true);
  assert.deepEqual(step.upTo, {
    filter: "level",
    value: { derived: "level" },
    per: { filter: "class_id", prefix: "level_" },
  });
  for (const key of ["min", "max", "countFrom"]) assert.equal(step[key], undefined, key);
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const groups = new Map();
  for (const one of features)
    if (one.filters?.kind === "feature" && one.exclusive)
      groups.set(one.exclusive, [...(groups.get(one.exclusive) ?? []), one.id]);
  assert.deepEqual(groups.get("asi_fighter_4"), ["fighter-ability-score-improvement", "fighter-grappler-4"]);
}
console.log("ruleset 0.375.0 class features regression checks passed");

// 0.376.0 (Capability API 1.767): a wizard prepares from the spellbook.
{
  const steps = parsedAsset.sheet.builder.steps;
  const ids = steps.map((one) => one.id);
  assert.deepEqual(ids.slice(ids.indexOf("spells"), ids.indexOf("spells") + 3), ["spells", "spellbook", "prepared"]);
  const byId = new Map(steps.map((one) => [one.id, one]));
  assert.deepEqual(byId.get("spells").within, { step: "class", filter: "known_ids" });
  assert.deepEqual(
    byId.get("spellbook").within,
    { step: "class", filter: "granted_ids" },
    "spellbook_ids until 0.378.0",
  );
  assert.deepEqual(byId.get("spellbook").stamp, { class: { fromWithin: "spell_class" }, prepared: false });
  assert.deepEqual(byId.get("spellbook").countFrom, { derived: "wizard_spellbook" });
  const mark = byId.get("prepared");
  assert.deepEqual(
    { kind: mark.kind, list: mark.list, column: mark.column, where: mark.where, countFrom: mark.countFrom },
    {
      kind: "mark",
      list: "spells",
      column: "prepared",
      where: { level: { atLeast: 1 }, class: "wizard" },
      countFrom: { derived: "spells_prepared_wizard" },
    },
  );
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.filters]),
  );
  assert.deepEqual(spells.get("magic-missile").known_ids, ["sorcerer", "sorcerer-multiclass", "sorcerer-third-class"]);
  assert.deepEqual(spells.get("magic-missile").granted_ids, ["wizard", "wizard-multiclass", "wizard-third-class"]);
  assert.deepEqual(spells.get("fire-bolt").granted_ids, [], "a cantrip is never in the spellbook step");
  assert.equal([...spells.values()].filter((one) => one.known_ids.some((id) => id.startsWith("wizard"))).length, 0);
  assert.equal(
    steps.length,
    29,
    "the Domain, oath and circle spells step since 0.378.0, Subclass since 0.382.0, Class choices since 0.404.0, Hit point rolls since 0.407.0",
  );
}
console.log("ruleset 0.376.0 wizard spellbook regression checks passed");

// Starting weapons arrive in hand; the summary shows the hit point maximum.
{
  const gear = new Map(parsedAsset.items.startingGear.map((one) => [one.id, one]));
  const equipped = (id) => [
    ...gear
      .get(id)
      .lines.filter((line) => line.equip)
      .map((line) => line.item ?? "oneOf"),
    ...(gear.get(id).choices ?? []).flatMap((choice) =>
      choice.options.flatMap((option) => option.lines.filter((line) => line.equip).map((line) => line.item ?? "oneOf")),
    ),
  ];
  assert.deepEqual(
    equipped("barbarian"),
    ["equipment/greataxe", "oneOf", "equipment/handaxe", "oneOf"],
    "the chosen weapons, not the four javelins",
  );
  assert.deepEqual(equipped("wizard"), ["equipment/quarterstaff", "equipment/dagger"]);
  assert.ok(equipped("fighter").includes("equipment/chain-mail") && equipped("fighter").includes("equipment/longbow"));
  assert.deepEqual(equipped("acolyte"), []);
  for (const one of parsedAsset.items.startingGear)
    for (const line of [
      ...one.lines,
      ...(one.choices ?? []).flatMap((choice) => choice.options.flatMap((option) => option.lines)),
    ])
      if (line.equip) assert.ok((line.count ?? 1) <= 2, `${one.id} equips no stack over two`);
  assert.deepEqual(parsedAsset.gm.sheetSummary.derived.slice(0, 2), ["level", "hp_max_total"]);
}
console.log("ruleset 0.377.0 starting weapons and summary hit points regression checks passed");

// Domain, oath and circle spells come prepared; the class spell lists are SRD 5.1's.
{
  const step = parsedAsset.sheet.builder.steps.find((one) => one.id === "subclass_spells");
  assert.equal(step.takesAll, true);
  assert.deepEqual(step.within, { step: "features", filter: "granted_ids" });
  assert.deepEqual(step.stamp, { class: { fromWithin: "spell_class" }, prepared: true });
  assert.deepEqual(step.upTo.per, { filter: "granted_ids", prefix: "granted_level_" });
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one.filters]),
  );
  assert.deepEqual(spells.get("bless").granted_ids, ["life-domain-life-domain-spells-table", "of_cleric"]);
  assert.deepEqual(spells.get("lesser-restoration").granted_ids, [
    "life-domain-life-domain-spells-table",
    "oath-of-devotion-oath-spells",
    "of_cleric",
    "of_paladin",
  ]);
  assert.deepEqual(spells.get("barkskin").granted_ids, ["circle-of-the-land-circle-spells-forest", "of_druid"]);
  assert.deepEqual(
    spells.get("barkskin").classes,
    ["Druid", "Ranger"],
    "no longer a cleric's (the Nature domain is not SRD)",
  );
  assert.deepEqual(
    spells.get("burning-hands").classes,
    ["Sorcerer", "Warlock", "Wizard"],
    "the Fiend's expanded spell stays on the warlock's",
  );
  assert.ok(!spells.get("sleep").classes.includes("Warlock"), "the Archfey's does not");
  assert.ok(spells.get("plane-shift").classes.includes("Druid"));
  assert.ok(!spells.get("misty-step").classes.includes("Druid"), "a coast circle spell, not the druid's");
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  assert.deepEqual(
    features.filter((one) => one.exclusive === "circle_land").map((one) => one.id),
    ["arctic", "coast", "desert", "forest", "grassland", "mountain", "swamp"].map(
      (land) => `circle-of-the-land-circle-spells-${land}`,
    ),
  );
  assert.ok(
    features
      .find((one) => one.id === "life-domain-bonus-proficiency")
      .rows.some((row) => row.list === "proficiencies" && row.values.name === "Armor: Heavy armor"),
  );
  assert.ok(
    parsedAsset.catalogs.every((one) => (one.filters ?? []).length <= 8),
    "a catalog has at most 8 filters",
  );
  assert.deepEqual(parsedAsset.sheet.fields.find((one) => one.id === "draconic_damage_type").hideWhen, {
    field: "level_sorcerer",
    equals: 0,
  });
}
console.log("ruleset 0.378.0 domain, oath and circle spells regression checks passed");

// 0.379.0 (Capability API 1.769 and 1.770): spells cast several ways are one spell; cover only from what lies between.
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one]),
  );
  const parents = [...spells.values()].filter((one) => one.variants);
  assert.equal(parents.length, 22);
  assert.equal(spells.get("magic-circle").variants.length, 11);
  assert.equal(spells.get("hallow").variants.length, 26);
  assert.equal(spells.get("magic-circle-fiend").variantOf, "magic-circle");
  assert.equal(spells.get("wish-heal").variantOf, "wish");
  for (const id of ["alter-self-spell", "antipathysympathy-spell", "enhance-ability-spell"]) {
    assert.equal(spells.get(id).mechanics, undefined, id);
    assert.ok(spells.get(id).variants.length >= 2, id);
  }
  assert.equal(spells.get("enhance-ability").variantOf, "enhance-ability-spell");
  assert.equal(parsedAsset.combat.cover.groundUnderTarget, false);
}
console.log("ruleset 0.379.0 spells cast several ways regression checks passed");

// 0.380.0 (Capability API 1.771): Help only beside an opponent, and only against one who was beside the helper.
{
  assert.deepEqual(parsedAsset.combat.standardEffects.help, { beside: true });
  assert.ok(parsedAsset.combat.standard.includes("help"));
}
console.log("ruleset 0.380.0 Help beside a foe regression checks passed");

// 0.381.0 (Capability API 1.772): each Ability Score Improvement is its group's default; the ranger's fields hide for others.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const defaults = features.filter((one) => one.exclusiveDefault);
  assert.equal(defaults.length, 63);
  assert.ok(defaults.every((one) => /ability-score-improvement/u.test(one.id) && one.exclusive.startsWith("asi_")));
  assert.equal(new Set(defaults.map((one) => one.exclusive)).size, 63);
  const fields = new Map(parsedAsset.sheet.fields.map((one) => [one.id, one]));
  for (const id of ["favored_enemies", "favored_terrain"])
    assert.deepEqual(fields.get(id).hideWhen, { field: "level_ranger", equals: 0 }, id);
  assert.deepEqual(fields.get("draconic_damage_type").hideWhen, { field: "level_sorcerer", equals: 0 });
}
console.log("ruleset 0.381.0 improvements taken by default regression checks passed");

// 0.382.0 (Capability API 1.773): each class's subclass, taken with the class, named in the Subclasses field.
{
  const features = JSON.parse(shippedCatalogSources.get("catalogs/features.json")).entries;
  const subclasses = features.filter((one) => one.filters.kind === "subclass");
  assert.deepEqual(subclasses.map((one) => [one.label, one.filters.level]).sort(), [
    ["Champion", 3],
    ["Circle of the Land", 2],
    ["College of Lore", 3],
    ["Draconic Bloodline", 1],
    ["Hunter", 3],
    ["Life Domain", 1],
    ["Oath of Devotion", 3],
    ["Path of the Berserker", 3],
    ["School of Evocation", 2],
    ["The Fiend", 1],
    ["Thief", 3],
    ["Way of the Open Hand", 3],
  ]);
  const steps = parsedAsset.sheet.builder.steps.map((one) => one.id);
  assert.equal(
    steps.indexOf("subclass"),
    steps.indexOf("features") - 2,
    "with the Class choices between them (0.404.0)",
  );
  const step = parsedAsset.sheet.builder.steps.find((one) => one.id === "subclass");
  assert.deepEqual([step.takesAll, step.field, step.filters], [true, "subclass", { kind: "subclass" }]);
}
console.log("ruleset 0.382.0 subclass on the sheet regression checks passed");

// Command's plain entry holds its five words; Approach is one of them (re-test 9).
{
  const spells = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries.map((one) => [one.id, one]),
  );
  const magic = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/magic_items.json")).entries.map((one) => [one.id, one]),
  );
  const command = spells.get("command");
  assert.equal(command.mechanics, undefined);
  assert.deepEqual(command.variants, [
    "command-approach",
    "command-drop",
    "command-flee",
    "command-grovel",
    "command-halt",
  ]);
  const approach = spells.get("command-approach");
  assert.deepEqual(
    [approach.label, approach.variantOf, approach.mechanics.applies[0].condition],
    ["Command (Approach)", "command", "commanded_approach"],
  );
  assert.equal(approach.mechanics.targetTypes.understands, true);
  const scroll = magic.get("spell-scroll-command");
  assert.equal(scroll.label, "Spell Scroll: Command");
  assert.equal(scroll.item.use.applies[0].condition, "commanded_approach");
  assert.equal(magic.get("spell-scroll-command-approach"), undefined);
}
console.log("ruleset 0.383.0 Command (Approach) regression checks passed");

// The bandit captain's "Or the captain makes two ranged attacks with its daggers" (re-test 9).
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one]),
  );
  const captain = creatures.get("bandit-captain").creature.actions.filter((one) => one.sequence);
  assert.deepEqual(
    captain.map((one) => [one.id, one.name, one.sequence]),
    [
      [
        "multiattack_melee",
        "Multiattack (melee)",
        [
          { action: "scimitar", times: 2 },
          { action: "dagger", times: 1 },
        ],
      ],
      ["multiattack_ranged", "Multiattack (ranged)", [{ action: "dagger", times: 2 }]],
    ],
  );
}
console.log("ruleset 0.384.0 the captain's two daggers regression checks passed");

// The combat AI re-scan's data fixes. The animal monstrosities, at Intelligence 1 or 2, fight by
// instinct; the homunculus thinks; a spell-made object never plans; morale also breaks when half a side is down.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures]
      .filter(([, one]) => one.mind === "instinct" || one.mind === "cunning")
      .map(([id, one]) => [id, one.mind]),
    [
      ["ankheg", "instinct"],
      ["basilisk", "instinct"],
      ["bulette", "instinct"],
      ["cockatrice", "instinct"],
      ["darkmantle", "instinct"],
      ["gorgon", "instinct"],
      ["griffon", "instinct"],
      ["hippogriff", "instinct"],
      ["homunculus", "cunning"],
      ["hydra", "instinct"],
      ["purple-worm", "instinct"],
      ["rust-monster", "instinct"],
    ],
  );
  assert.equal(parsedAsset.combat.creatureTypes.types.find((one) => one.id === "object").mind, "mindless");
  assert.ok(parsedAsset.combat.morale.on.includes("half-down"));
}
console.log("ruleset 0.385.0 combat minds and morale regression checks passed");

// 0.386.0 (Capability API 1.775): the Dungeon Master's full morale variant. A creature also loses heart on a turn it
// starts surprised or with no way to harm the other side, and half its group down counts only while unanswered.
{
  assert.deepEqual(parsedAsset.combat.morale.on, ["surprised", "hurt", "helpless", "leader-down", "half-down"]);
  assert.equal(parsedAsset.combat.morale.halfDownUnanswered, true);
}
console.log("ruleset 0.386.0 the full morale variant regression checks passed");

// 0.387.0 (Capability API 1.776): what a creature is for where its stat block reads otherwise.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures].filter(([, one]) => one.behavior?.role).map(([id, one]) => [id, one.behavior.role]),
    [
      ["acolyte", "supporter"],
      ["archmage", "controller"],
      ["blink-dog", "skirmisher"],
      ["harpy", "skirmisher"],
      ["imp", "skirmisher"],
      ["imp-rat-form", "skirmisher"],
      ["imp-raven-form", "skirmisher"],
      ["imp-spider-form", "skirmisher"],
      ["knight", "bulwark"],
      ["lich", "solo"],
      ["mage", "controller"],
      ["phase-spider", "skirmisher"],
      ["priest", "supporter"],
      ["quasit", "skirmisher"],
      ["quasit-bat-form", "skirmisher"],
      ["quasit-centipede-form", "skirmisher"],
      ["quasit-toad-form", "skirmisher"],
    ],
  );
  assert.deepEqual(
    [creatures.get("lich").behavior.role, creatures.get("lich").behavior.targets],
    ["solo", ["casters"]],
  );
  for (const id of ["ghost", "invisible-stalker"]) assert.equal(creatures.get(id).behavior?.ambush, true, id);
}
console.log("ruleset 0.387.0 combat roles regression checks passed");

// 0.388.0 (Capability API 1.777): bodyguards, keeping by a leader or a caster.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures].filter(([, one]) => one.behavior?.guards).map(([id, one]) => [id, one.behavior.guards]),
    [
      ["cultist", ["leader", "casters"]],
      ["guard", ["leader"]],
      ["shield-guardian", ["leader", "casters"]],
    ],
  );
}
console.log("ruleset 0.388.0 bodyguards regression checks passed");

// 0.389.0 (Capability API 1.778): fanatics who never lose heart, and drilled soldiers.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures]
      .filter(
        ([, one]) =>
          one.behavior?.temperament &&
          !one.behavior.shifts &&
          !["territorial", "cruel", "honourable", "hungry"].includes(one.behavior.temperament),
      )
      .map(([id, one]) => [id, one.behavior.temperament]),
    [
      ["cult-fanatic", "fanatical"],
      ["cultist", "fanatical"],
      ["goblin", "cowardly"],
      ["guard", "disciplined"],
      ["hobgoblin", "disciplined"],
    ],
  );
}
console.log("ruleset 0.389.0 fanatics and soldiers regression checks passed");

// 0.390.0 (Capability API 1.779): temperaments that turn mid-fight.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(parsedAsset.combat.behavior, { shifts: [{ on: "cornered", to: "reckless" }] });
  const turning = [...creatures].filter(([, one]) => one.behavior?.shifts).map(([id]) => id);
  assert.equal(turning.length, 19);
  for (const id of [
    "lich",
    "vampire",
    "vampire-bat-form",
    "vampire-mist-form",
    "young-black-dragon",
    "ancient-red-dragon",
  ])
    assert.ok(turning.includes(id), id);
  assert.ok(!turning.includes("red-dragon-wyrmling"));
  assert.deepEqual(creatures.get("vampire").behavior, {
    temperament: "arrogant",
    shifts: [
      { on: "bloodied", to: "methodical" },
      { on: "ally-down", to: "methodical" },
      { on: "cornered", to: "reckless" },
    ],
  });
}
console.log("ruleset 0.390.0 temperaments that turn regression checks passed");

// 0.391.0 (Capability API 1.780): the arrogant.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  const arrogant = [...creatures].filter(([, one]) => one.behavior?.temperament === "arrogant").map(([id]) => id);
  assert.equal(arrogant.length, 19);
  assert.ok(arrogant.includes("lich") && arrogant.includes("ancient-red-dragon"));
}
console.log("ruleset 0.391.0 arrogance regression checks passed");

// 0.392.0 (Capability API 1.781): guardians of a place.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures]
      .filter(([, one]) => one.behavior?.temperament === "territorial")
      .map(([id, one]) => [id, one.behavior.territory ?? null]),
    [
      ["animated-tree", 12],
      ["clay-golem", null],
      ["flesh-golem", null],
      ["iron-golem", null],
      ["stone-golem", null],
      ["treant", 12],
    ],
  );
}
console.log("ruleset 0.392.0 guardians regression checks passed");

// 0.393.0 (Capability API 1.782): the cruel.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures].filter(([, one]) => one.behavior?.temperament === "cruel").map(([id]) => id),
    [
      "barbed-devil",
      "bearded-devil",
      "bone-devil",
      "chain-devil",
      "erinyes",
      "erinyes-rope-of-entanglement",
      "ghast",
      "ghoul",
      "green-hag",
      "horned-devil",
      "ice-devil",
      "imp",
      "imp-rat-form",
      "imp-raven-form",
      "imp-spider-form",
      "night-hag",
      "pit-fiend",
      "sea-hag",
    ],
  );
  assert.deepEqual(creatures.get("ghoul").behavior, { temperament: "cruel", ambush: true });
  assert.deepEqual(creatures.get("imp").behavior, { role: "skirmisher", temperament: "cruel" });
}
console.log("ruleset 0.393.0 the cruel regression checks passed");

// 0.394.0 (Capability API 1.783): the honourable.
{
  const creatures = new Map(
    JSON.parse(srdCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  const honourable = [...creatures].filter(([, one]) => one.behavior?.temperament === "honourable").map(([id]) => id);
  assert.equal(honourable.length, 22);
  for (const id of [
    "knight",
    "deva",
    "solar",
    "unicorn",
    "pegasus",
    "couatl",
    "planetar",
    "young-brass-dragon",
    "ancient-silver-dragon",
  ])
    assert.ok(honourable.includes(id), id);
  assert.deepEqual(creatures.get("knight").behavior, { role: "bulwark", temperament: "honourable" });
  assert.equal(creatures.get("adult-gold-dragon").behavior.shifts, undefined);
}
console.log("ruleset 0.394.0 the honourable regression checks passed");

// 0.395.0 (Capability API 1.784): the hungry, dragging off one victim.
{
  const creatures = new Map(
    JSON.parse(shippedCatalogSources.get("catalogs/creatures.json")).entries.map((one) => [one.id, one.creature]),
  );
  assert.deepEqual(
    [...creatures].filter(([, one]) => one.behavior?.temperament === "hungry").map(([id]) => id),
    ["ankheg", "crocodile", "giant-crocodile", "grick", "roper"],
  );
  assert.deepEqual(parsedAsset.combat.conditions.find((one) => one.condition === "grappled").dragged, {
    unlessSmaller: 2,
  });
}
console.log("ruleset 0.395.0 the hungry regression checks passed");

// 0.396.0 (Capability API 1.785): undead and fiends break and run, but never surrender.
{
  assert.deepEqual(parsedAsset.combat.morale.neverSurrender, ["undead", "fiend"]);
}
console.log("ruleset 0.396.0 undead and fiends never yield regression checks passed");

// 0.398.0 (Capability API 1.378): the ruleset's own words on the sheet, the menu and the cards.
{
  const live = parsedAsset.sheet.live;
  assert.equal(live.conditions.filter((one) => one.pickable !== false).length, 21);
  assert.deepEqual(live.pools.find((one) => one.id === "slots_1").unit, "1st-level slot");
  assert.equal(parsedAsset.sheet.lists.find((one) => one.id === "spells").display.by.labels.length, 10);
}
console.log("ruleset 0.398.0 your own words on the sheet and the menu regression checks passed");

// Capability API 1.806: translations ship as locales/<language>.json beside the catalogs.
{
  // The package without the translations it ships, for adding one at a time.
  const bareManifest = {
    ...shippedManifest,
    contributions: {
      assets: { paths: shippedManifest.contributions.assets.paths.filter((path) => !path.startsWith("locales/")) },
    },
    files: shippedManifest.files.filter((file) => !file.path.startsWith("locales/")),
  };
  const { assertRulesetLocales, rulesetLocaleOfAssetPath } = await import("../ruleset-package-checks.mjs");
  assert.deepEqual(
    [
      "locales/ru.json",
      "locales/pt-BR.json",
      "locales/zh-Hans.json",
      "locales/en.json",
      "catalogs/spells.json",
      "locales/RU.json",
    ].map(rulesetLocaleOfAssetPath),
    ["ru", "pt-BR", "zh-Hans", "en", null, null],
  );
  const ru = JSON.stringify({
    _meta: { locale: "ru", direction: "ltr" },
    ruleset: { Prone: "Лежащий", "Fire Bolt": "" },
  });
  const withLocale = (minor, path = "locales/ru.json", files = true) => ({
    ...bareManifest,
    capabilityApi: { major: 1, minor },
    contributions: { assets: { paths: [...bareManifest.contributions.assets.paths, path] } },
    files: [...bareManifest.files, ...(files ? [{ path, sha256: "0".repeat(64), bytes: 1 }] : [])],
  });
  assert.equal(assertRulesetLocales(bareManifest, new Map()), 0);
  assert.equal(assertRulesetLocales(withLocale(806), new Map([["locales/ru.json", ru]])), 1);
  assert.throws(
    () => assertRulesetLocales(withLocale(806, "locales/ru.json", false), new Map([["locales/ru.json", ru]])),
    /manifest\.files/u,
  );
  assert.throws(
    () => assertRulesetLocales(withLocale(806, "locales/en.json"), new Map([["locales/en.json", ru]])),
    /English/u,
  );
  assert.throws(
    () => assertRulesetLocales(withLocale(806, "locales/de.json"), new Map([["locales/de.json", ru]])),
    /_meta\.locale is not "de"/u,
  );
  assert.throws(
    () => assertRulesetLocales(withLocale(806, "locales/Russian.json"), new Map()),
    /not a "locales\/<language>\.json"/u,
  );
  const extra = JSON.stringify({ _meta: { locale: "ru" }, ruleset: {}, agents: {} });
  assert.throws(() => assertRulesetLocales(withLocale(806), new Map([["locales/ru.json", extra]])), /holds "agents"/u);
  const notText = JSON.stringify({ _meta: { locale: "ru" }, ruleset: { Prone: 3 } });
  assert.throws(() => assertRulesetLocales(withLocale(806), new Map([["locales/ru.json", notText]])), /is not text/u);
}
console.log("ruleset 0.437.0 translations regression checks passed");

// 0.438.0 (Capability API 1.807): ritual spells and cantrips that come prepared.
{
  assert.equal(parsedAsset.sheet.lists.find((one) => one.id === "spells").ritual, "ritual");
  const spells = JSON.parse(shippedCatalogSources.get("catalogs/spells.json")).entries;
  const cantrips = spells.filter((entry) => entry.rows[0].values.level === 0);
  assert.ok(cantrips.length > 20);
  assert.ok(cantrips.every((entry) => entry.rows[0].values.prepared === true));
  assert.ok(
    spells.filter((entry) => entry.rows[0].values.level > 0).every((entry) => entry.rows[0].values.prepared === false),
  );
  assert.equal(spells.find((entry) => entry.id === "detect-magic").rows[0].values.ritual, true);
}
console.log("ruleset 0.438.0 rituals regression checks passed");

// Eleven translations ship, as language packs beside the ruleset file (Capability API 1.811).
{
  const { assertRulesetLanguagePacks, rulesetLanguagePackName } = await import("../ruleset-package-checks.mjs");
  const LOCALES = ["ar", "de", "es", "fr", "hi", "ja", "ko", "pl", "pt-BR", "ru", "zh-Hans"];
  assert.deepEqual(
    shippedManifest.contributions.assets.paths.filter((path) => path.startsWith("locales/")),
    [],
  );
  assert.ok(shippedManifest.files.every((file) => !file.path.startsWith("locales/")));
  const packs = new Map();
  for (const locale of LOCALES) packs.set(locale, await readFile(join(packageRoot, `locales/${locale}.json`), "utf8"));
  assert.equal(assertRulesetLanguagePacks(shippedManifest, packs), 11);
  assert.equal(JSON.parse(packs.get("ar"))._meta.direction, "rtl");
  const preview = JSON.parse(await readFile(join(repoRoot, "catalog/preview/v3/catalog.json"), "utf8"));
  const listed = preview.packages.find((entry) => entry.manifest.id === shippedManifest.id);
  assert.deepEqual(Object.keys(listed.locales), LOCALES);
  for (const locale of LOCALES) {
    const pack = await readFile(
      join(repoRoot, "artifacts", rulesetLanguagePackName(shippedManifest.id, shippedManifest.version, locale)),
    );
    assert.equal(pack.toString("utf8"), packs.get(locale));
    assert.equal(listed.locales[locale].bytes, pack.byteLength);
    assert.equal(listed.locales[locale].sha256, createHash("sha256").update(pack).digest("hex"));
    assert.equal(listed.locales[locale].name, JSON.parse(packs.get(locale)).package.name);
    assert.equal(listed.locales[locale].description, JSON.parse(packs.get(locale)).package.description);
  }
  const at = (minor) => ({ ...shippedManifest, capabilityApi: { major: 1, minor } });
  assert.throws(() => assertRulesetLanguagePacks(shippedManifest, new Map([["en", packs.get("de")]])), /English/u);
  assert.throws(
    () => assertRulesetLanguagePacks(shippedManifest, new Map([["fr", packs.get("de")]])),
    /_meta\.locale is not "fr"/u,
  );
  const embedded = {
    ...shippedManifest,
    contributions: { assets: { paths: [...shippedManifest.contributions.assets.paths, "locales/de.json"] } },
  };
  assert.throws(() => assertRulesetLanguagePacks(embedded, packs), /inside its ruleset file/u);
  assert.equal(assertRulesetLanguagePacks(at(806), new Map()), 0);
}
console.log("ruleset 0.439.0 eleven translations regression checks passed");

// 0.440.0 (Capability API 1.808): a carried weapon is drawn as it is used.
{
  assert.deepEqual(parsedAsset.items.drawOnUse, { categories: ["weapon"] });
  assert.ok(parsedAsset.items.categories.some((one) => one.id === "weapon"));
  // Capability API 1.809: only Ritual Casting casts rituals.
  assert.deepEqual(parsedAsset.sheet.lists.find((one) => one.id === "spells").ritualNeeds, [
    "features/bard-spellcasting",
    "features/cleric-spellcasting",
    "features/druid-spellcasting",
    "features/wizard-spellcasting",
    "features/invocation-book-of-ancient-secrets",
  ]);
}
console.log("ruleset 0.440.0 weapons drawn on use and Ritual Casting regression checks passed");

// Each translated description says how to choose the ruleset once, at its end.
{
  for (const locale of ["ar", "de", "es", "fr", "hi", "ja", "ko", "pl", "pt-BR", "ru", "zh-Hans"]) {
    const text = JSON.parse(await readFile(join(packageRoot, `locales/${locale}.json`), "utf8")).package.description;
    assert.ok(text.includes("https://creativecommons.org/licenses/by/4.0/legalcode"), locale);
    const sentences = text.split(/(?<=[.。।])\s*/u).filter(Boolean);
    assert.equal(new Set(sentences).size, sentences.length, `${locale} repeats a sentence`);
  }
}
{
  const shown = new Set([parsedAsset.combat.languages.prefix]);
  const gather = (value) => {
    if (Array.isArray(value)) value.forEach(gather);
    else if (value && typeof value === "object")
      for (const [name, inner] of Object.entries(value)) {
        if (name === "valueLabels") Object.values(inner).forEach((label) => shown.add(label));
        else if (name === "tab" || name === "labels" || name === "suggestions")
          [inner].flat().forEach((label) => typeof label === "string" && shown.add(label));
        else gather(inner);
      }
  };
  gather(parsedAsset.sheet);
  assert.ok(shown.has("Features") && shown.has("1st level") && shown.has("Arctic"));
  for (const locale of ["ar", "de", "es", "fr", "hi", "ja", "ko", "pl", "pt-BR", "ru", "zh-Hans"]) {
    const strings = JSON.parse(await readFile(join(packageRoot, `locales/${locale}.json`), "utf8")).ruleset;
    assert.deepEqual(
      [...shown].filter((text) => !strings[text]?.trim()),
      [],
      `${locale} leaves sheet labels untranslated`,
    );
  }
}
{
  assert.equal(parsedAsset.sheet.version, 10);
  assert.deepEqual(parsedAsset.sheet.migrations[0].steps, [
    { setColumn: { list: "spells", where: { level: [0] }, column: "prepared", to: true } },
  ]);
  assert.equal(parsedAsset.sheet.migrations[0].from, 9);
  assert.deepEqual(
    parsedAsset.gm.sheetSummary.lists.map((one) => one.list),
    ["spells", "attacks", "features", "eldritch", "pact"],
  );
}
console.log(
  "ruleset 0.441.0 language packs, layout 10, the features summary and translated sheet labels regression checks passed",
);

// Every language pack's store-card name and description fits the Engine's caps.
{
  for (const locale of ["ar", "de", "es", "fr", "hi", "ja", "ko", "pl", "pt-BR", "ru", "zh-Hans"]) {
    const card = JSON.parse(await readFile(join(packageRoot, `locales/${locale}.json`), "utf8")).package;
    assert.ok(card.description.length <= 1900, `${locale} description is ${card.description.length}`);
    assert.ok(card.name.length >= 1 && card.name.length <= 120, `${locale} name`);
  }
  const { assertRulesetLanguagePacks } = await import("../ruleset-package-checks.mjs");
  const german = JSON.parse(await readFile(join(packageRoot, "locales/de.json"), "utf8"));
  const tooLong = new Map([
    [
      "de",
      JSON.stringify({
        ...german,
        package: { ...german.package, description: `${"x".repeat(200)} ${german.package.description}` },
      }),
    ],
  ]);
  assert.throws(() => assertRulesetLanguagePacks(shippedManifest, tooLong), /over the Engine's 2000/u);
  const noName = new Map([["de", JSON.stringify({ ...german, package: { ...german.package, name: "" } })]]);
  assert.throws(() => assertRulesetLanguagePacks(shippedManifest, noName), /store-card name/u);
}
console.log("ruleset 0.442.0 store descriptions within the Engine's cap regression checks passed");

// Wild Shape leaves out the SRD's ten swarms.
{
  const creatures = JSON.parse(await readFile(join(packageRoot, "catalogs/creatures.json"), "utf8")).entries;
  const swarms = creatures
    .filter((one) => one.filters.swarm === "Swarm")
    .map((one) => one.id)
    .sort();
  assert.deepEqual(
    swarms,
    creatures
      .filter((one) => one.label.startsWith("Swarm of "))
      .map((one) => one.id)
      .sort(),
  );
  assert.equal(swarms.length, 10);
  assert.ok(
    parsedAsset.catalogs
      .find((one) => one.id === "creatures")
      .filters.some((one) => one.id === "swarm" && one.label === "Swarm"),
  );
  const features = JSON.parse(await readFile(join(packageRoot, "catalogs/features.json"), "utf8")).entries;
  const wild = features.find((one) => one.mechanics?.forms?.upTo?.at?.derived === "wild_shape_cr");
  assert.deepEqual(wild.mechanics.forms.from.notFilters, { swarm: ["Swarm"] });
}
console.log("ruleset 0.443.0 Wild Shape skips swarms regression checks passed");

// Polymorph and Animal Shapes leave out the swarms too; Shapechange and True Polymorph do not.
{
  const spells = JSON.parse(await readFile(join(packageRoot, "catalogs/spells.json"), "utf8")).entries;
  const from = (id) => spells.find((one) => one.id === id).mechanics.forms.from;
  for (const id of ["polymorph", "polymorph-unwilling", "animal-shapes"])
    assert.deepEqual(from(id).notFilters, { swarm: ["Swarm"] }, id);
  assert.equal(from("true-polymorph").notFilters?.swarm, undefined);
  assert.deepEqual(from("shapechange").notFilters.type, ["Construct", "Undead"]);
}
console.log("ruleset 0.444.0 Polymorph and Animal Shapes skip swarms regression checks passed");

// The Spanish scimitar is a "cimitarra" again.
{
  const es = JSON.parse(await readFile(join(packageRoot, "locales/es.json"), "utf8")).ruleset;
  assert.deepEqual(
    Object.values(es).filter((text) => /cimitaci[oó]nr/iu.test(text)),
    [],
  );
  assert.equal(es.Scimitar, "Cimitarra");
}
console.log("ruleset 0.445.0 Spanish scimitar regression checks passed");

// True Polymorph and Shapechange leave out what a spell, item or ability makes.
{
  const creatures = JSON.parse(await readFile(join(packageRoot, "catalogs/creatures.json"), "utf8")).entries;
  const made = creatures.filter((one) => one.filters.origin === "Spell, item or ability").map((one) => one.id);
  assert.equal(made.length, 25);
  assert.ok(creatures.filter((one) => one.filters.type === "Object").every((one) => made.includes(one.id)));
  assert.ok(["illusory-double", "phantom-steed", "animated-object-medium"].every((id) => made.includes(id)));
  assert.ok(
    parsedAsset.catalogs
      .find((one) => one.id === "creatures")
      .filters.some((one) => one.id === "origin" && one.label === "Made by"),
  );
  const spells = JSON.parse(await readFile(join(packageRoot, "catalogs/spells.json"), "utf8")).entries;
  const from = (id) => spells.find((one) => one.id === id).mechanics.forms.from;
  for (const id of ["true-polymorph", "true-polymorph-unwilling"])
    assert.deepEqual(from(id).notFilters, { origin: ["Spell, item or ability"] }, id);
  assert.deepEqual(from("shapechange").notFilters, {
    type: ["Construct", "Undead"],
    origin: ["Spell, item or ability"],
  });
  assert.deepEqual(
    spells.find((one) => one.id === "true-polymorph-object-into-creature").mechanics.calls.from.notFilters,
    { origin: ["Spell, item or ability"] },
  );
}
console.log("ruleset 0.446.0 forms are creatures regression checks passed");

// The Light weapon property reads "Light (weapon)"; "Light" is the cantrip.
{
  const weapons = JSON.parse(await readFile(join(packageRoot, "catalogs/weapons.json"), "utf8")).entries;
  assert.deepEqual(
    weapons.filter((one) => (one.filters.properties ?? []).includes("Light")).map((one) => one.id),
    [],
  );
  assert.equal(weapons.filter((one) => (one.filters.properties ?? []).includes("Light (weapon)")).length, 8);
  assert.equal(parsedAsset.items.tags.find((one) => one.id === "light").label, "Light (weapon)");
  for (const locale of ["ar", "de", "es", "fr", "hi", "ja", "ko", "pl", "pt-BR", "ru", "zh-Hans"]) {
    const strings = JSON.parse(await readFile(join(packageRoot, `locales/${locale}.json`), "utf8")).ruleset;
    assert.ok(strings.Light && strings["Light (weapon)"] && strings.Light !== strings["Light (weapon)"], locale);
  }
}
console.log("ruleset 0.447.0 Light weapons and the Light cantrip regression checks passed");

// +N ammunition adds its N to the attack roll (Capability API 1.812).
{
  const items = JSON.parse(await readFile(join(packageRoot, "catalogs/magic_items.json"), "utf8")).entries;
  const plusN = items.filter((one) => /^(arrow|bolt|bullet|needle)-[123]$/u.test(one.id));
  assert.equal(plusN.length, 12);
  for (const one of plusN) assert.equal(one.item.ammoRider.toHit, Number(one.id.slice(-1)), one.id);
}
console.log("ruleset 0.448.0 magic ammunition to hit regression checks passed");

// The made-up casters sit within 1 of their challenge's threat tier; the plain Arrow of Slaying
// points to a kind.
{
  const creatures = JSON.parse(await readFile(join(packageRoot, "catalogs/creatures.json"), "utf8")).entries;
  const casters = creatures.filter((one) => MADE_CASTER.test(one.id));
  assert.equal(casters.length, 35);
  for (const one of casters) {
    const tier = parsedAsset.combat.threat.tiers.find((row) => row.id === one.creature.tier);
    const numbers = evaluateSheet(parsedAsset, one.creature.sheet);
    assert.ok(Math.abs(one.creature.sheet.fields.ac - tier.defense) <= 1, one.id);
    assert.ok(Math.abs(numbers.derived("spell_attack") - tier.toHit) <= 1, one.id);
    assert.ok(Math.abs(numbers.derived("spell_save_dc") - tier.saveDifficulty) <= 1, one.id);
    assert.equal(one.creature.sheet.fields.spell_attack_extra, undefined, one.id);
  }
  const items = JSON.parse(await readFile(join(packageRoot, "catalogs/magic_items.json"), "utf8")).entries;
  const plain = items.find((one) => one.id === "arrow-of-slaying");
  assert.match(plain.summary, /Undead/u);
  assert.equal(plain.item.ammoRider, undefined);
}
console.log("ruleset 0.449.0 casters as strong as their challenge regression checks passed");

// 1.0.0: the first full release. The ruleset version keeps counting past 0.451.0's 451, so every game updates.
{
  assert.ok(["1.0.0", "1.0.1", "1.0.2", "1.0.3"].includes(shippedManifest.version));
  assert.ok(parsedAsset.version >= 452);
}
console.log("ruleset 1.0.0 first full release regression checks passed");

// 1.0.1: renumbered past upstream's 1.391 (the 5e minors are 1.392-1.812).
{
  assert.ok(parsedAsset.version >= 453);
}
console.log("ruleset 1.0.1 renumbered regression checks passed");

// 1.0.2: the Low magic layer, whose market and loot changes take Capability API 1.813 (a layer's `items`).
{
  assert.ok(["1.0.2", "1.0.3"].includes(shippedManifest.version));
  assert.ok(parsedAsset.version >= 454);
  const lowMagic = parsedAsset.layers?.find((layer) => layer.id === "low_magic");
  assert.ok(lowMagic, "the Low magic layer ships");
  assert.deepEqual(lowMagic.items.market.removeSellers, ["magic_dealer", "scribe"]);
  assert.deepEqual(lowMagic.items.market.unsold, [{ tag: "magical" }]);
  const sellers = new Set(parsedAsset.items.market.sellers.map((seller) => seller.id));
  for (const id of lowMagic.items.market.removeSellers) assert.ok(sellers.has(id), `the market has ${id}`);
  const tables = new Set(parsedAsset.items.lootTables.map((table) => table.id));
  for (const table of lowMagic.items.lootTables)
    assert.ok(tables.has(table.id), `the ruleset has loot table ${table.id}`);
}
console.log("ruleset 1.0.2 low magic layer regression checks passed");

// 1.0.3: the Low magic layer's words and the Spell level filter, translated in every language pack.
{
  assert.equal(shippedManifest.version, "1.0.3");
  assert.equal(parsedAsset.version, 455);
  const lowMagic = parsedAsset.layers.find((layer) => layer.id === "low_magic");
  const words = [lowMagic.label, lowMagic.summary, "Spell level"];
  const localeDir = join(packageRoot, "locales");
  for (const name of (await readdir(localeDir)).filter((file) => file.endsWith(".json") && file !== "en.json")) {
    const strings = JSON.parse(await readFile(join(localeDir, name), "utf8")).ruleset;
    for (const english of words) {
      assert.equal(typeof strings[english], "string", `${name} translates ${english}`);
      assert.ok(strings[english].trim() && strings[english] !== english, `${name} translates ${english}`);
    }
  }
}
console.log("ruleset 1.0.3 low magic translations regression checks passed");
