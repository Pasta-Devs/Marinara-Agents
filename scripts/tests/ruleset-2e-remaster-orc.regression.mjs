// Regression for the 2e Remaster (ORC) ruleset generator: it rebuilds byte-identically (and matches the
// committed package), refuses reserved names, stays inside the Engine's catalog count and file size
// limits, and emits the sheet, checks, rests and Game Master text the rules call for.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoReservedNames, buildPackage } from "../build-2e-remaster-orc-catalogs.mjs";
import { evaluateSheet } from "../ruleset-2e-remaster-orc-sheet.mjs";

const scriptsDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = join(scriptsDir, "ruleset-2e-remaster-orc-source");
const committedRoot = join(scriptsDir, "..", "packages", "ruleset-2e-remaster-orc");

async function filesOf(root, prefix = "") {
  const out = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await filesOf(root, path)));
    else out.push(path);
  }
  return out.sort();
}

const temp = await mkdtemp(join(tmpdir(), "orc-2e-"));
try {
  const first = join(temp, "first");
  const second = join(temp, "second");
  const built = await buildPackage({ sourceDir, packageRoot: first });
  await buildPackage({ sourceDir, packageRoot: second });

  // deterministic rebuild
  const names = await filesOf(first);
  assert.deepEqual(names, await filesOf(second));
  assert.ok(names.includes("ruleset.json"));
  for (const name of names) {
    assert.ok((await readFile(join(first, name))).equals(await readFile(join(second, name))), `${name} differs`);
  }

  // the committed package is what the sources build
  for (const name of names) {
    assert.ok(
      (await readFile(join(first, name))).equals(await readFile(join(committedRoot, name))),
      `${name} is not what the sources build; run node scripts/build-2e-remaster-orc-catalogs.mjs`,
    );
  }
  const committedCatalogs = await readdir(join(committedRoot, "catalogs")).catch(() => []);
  assert.deepEqual(
    committedCatalogs.map((file) => `catalogs/${file}`).sort(),
    names.filter((name) => name.startsWith("catalogs/")),
    "the committed package holds a catalog the sources no longer build",
  );

  // reserved names stop the build
  assert.throws(() => assertNoReservedNames("Blessing of Pathfinder", "x"), /x/);
  assert.throws(() => assertNoReservedNames("a Cayden Cailean shrine", "y"), /y/);
  assert.doesNotThrow(() => assertNoReservedNames("A plain shrine to nobody", "z"));
  const badSource = await mkdtemp(join(temp, "bad-"));
  await cp(sourceDir, badSource, { recursive: true });
  const rulesPath = join(badSource, "rules.json");
  await writeFile(rulesPath, (await readFile(rulesPath, "utf8")).replace("Lore", "Absalom"));
  await assert.rejects(
    () => buildPackage({ sourceDir: badSource, packageRoot: join(temp, "bad-out") }),
    /Reserved name "Absalom" in rules\.json/u,
  );

  // catalog count
  assert.ok(Object.keys(built.catalogs).length <= 12);
  assert.ok((built.ruleset.catalogs ?? []).length <= 12);

  // ruleset size
  assert.ok((await readFile(join(first, "ruleset.json"))).byteLength < 524288);

  const definition = built.ruleset;
  const { resolution, sheet, rests, gm, gmReference } = definition;
  const evaluate = (build) => evaluateSheet(definition, { level: 1, abilities: {}, ranks: {}, fields: {}, ...build });

  // resolution: a d20 plus the ability modifier, plus level and a flat amount once trained
  assert.equal(resolution.kind, "dice-sum");
  assert.deepEqual(resolution.dice, { count: 1, sides: 20 });
  assert.deepEqual(resolution.abilityModifier, { op: "identity" });
  assert.deepEqual(resolution.proficiency, { bonus: { field: "level" } });
  assert.deepEqual(
    resolution.proficiencyTiers.map(({ id, multiplier, flat }) => [id, multiplier, flat ?? 0]),
    [
      ["untrained", 0, 0],
      ["trained", 1, 2],
      ["expert", 1, 4],
      ["master", 1, 6],
      ["legendary", 1, 8],
    ],
  );
  assert.deepEqual(
    resolution.difficultyLadder.map((step) => step.dc),
    [10, 15, 20, 30, 40],
  );

  // level 5 expert athletics
  assert.equal(
    evaluate({ level: 5, abilities: { str: 4 }, ranks: { athletics: "expert" } }).checks.get("athletics"),
    13,
  );
  // untrained adds no level
  assert.equal(evaluate({ level: 9, abilities: { dex: 3 }, ranks: { stealth: "untrained" } }).checks.get("stealth"), 3);
  // level 20 legendary
  assert.equal(
    evaluate({ level: 20, abilities: { wis: 5 }, ranks: { perception: "legendary" } }).checks.get("perception"),
    33,
  );
  // saves roll like skills
  assert.equal(
    evaluate({ level: 3, abilities: { con: 2 }, ranks: { fortitude: "expert" } }).checks.get("fortitude"),
    9,
  );
  // class dc: a level 1 fighter with Strength +4, trained
  assert.equal(
    evaluate({ level: 1, abilities: { str: 4 }, fields: { key_ability: "str", class_dc_rank: "trained" } }).derived.get(
      "class_dc",
    ),
    17,
  );
  // spell attack and spell DC: level 1, Charisma +4, trained
  const caster = evaluate({
    level: 1,
    abilities: { cha: 4 },
    fields: { spellcasting_ability: "cha", spellcasting_rank: "trained" },
  });
  assert.equal(caster.derived.get("spell_attack"), 7);
  assert.equal(caster.derived.get("spell_dc"), 17);
  // hit points: ancestry 8, then (class 10 and Con 2) for each of 3 levels
  assert.equal(
    evaluate({ level: 3, abilities: { con: 2 }, fields: { ancestry_hp: 8, class_hp: 10 } }).derived.get("hp_max"),
    44,
  );
  // a night's rest heals Con times level, at least the level
  assert.equal(evaluate({ level: 4, abilities: { con: 3 } }).derived.get("rest_hp"), 12);
  assert.equal(evaluate({ level: 4, abilities: { con: -1 } }).derived.get("rest_hp"), 4);
  // the evaluator refuses what it cannot compute
  assert.throws(
    () =>
      evaluateSheet(
        {
          ...definition,
          sheet: { ...sheet, derived: [{ id: "x", label: "X", op: "wordsTable", from: { field: "level" } }] },
        },
        { level: 1, abilities: {}, ranks: {}, fields: {} },
      ),
    /wordsTable/u,
  );
  assert.throws(
    () => evaluateSheet({ ...definition, resolution: { ...resolution, abilityModifier: { op: "stepTable" } } }, {}),
    /stepTable/u,
  );

  // naturals never pass the ends: the declaration the Engine's clamp works from
  const { outcomes } = resolution;
  const tiers = outcomes.tiers;
  assert.deepEqual(resolution.naturals, { check: "none", save: "none" });
  assert.equal(outcomes.by, "margin");
  assert.equal(outcomes.naturals, "shift");
  assert.equal(tiers[0].critical, true);
  assert.equal(tiers[0].success, true);
  assert.equal(tiers.at(-1).critical, true);
  assert.notEqual(tiers.at(-1).success, true);
  assert.ok(
    tiers.every((tier) => tier.on === undefined),
    "a band a critical lands in would sit past the ends the shift stops at",
  );
  assert.equal(tiers.at(-1).atLeast, undefined);
  const shifted = (index, by) => Math.min(tiers.length - 1, Math.max(0, index + by));
  assert.equal(shifted(0, -1), 0);
  assert.equal(shifted(tiers.length - 1, 1), tiers.length - 1);

  // four bands, read off the emitted tiers
  const band = (margin) => tiers.find((tier) => tier.atLeast === undefined || margin >= tier.atLeast).id;
  assert.equal(tiers.length, 4);
  assert.equal(band(10), "critical_success");
  assert.equal(band(9), "success");
  assert.equal(band(0), "success");
  assert.equal(band(-1), "failure");
  assert.equal(band(-9), "failure");
  assert.equal(band(-10), "critical_failure");

  // the sheet: six modifiers, three saves, Perception and the 16 skills, Lore as a list
  assert.deepEqual(
    sheet.abilities.map(({ id, min, max }) => [id, min, max]),
    ["str", "dex", "con", "int", "wis", "cha"].map((id) => [id, -5, 7]),
  );
  assert.deepEqual(
    sheet.saves.map(({ id, ability }) => [id, ability]),
    [
      ["fortitude", "con"],
      ["reflex", "dex"],
      ["will", "wis"],
    ],
  );
  assert.equal(sheet.saveTiers, undefined);
  assert.deepEqual(Object.fromEntries(sheet.skills.map(({ id, ability }) => [id, ability])), {
    perception: "wis",
    acrobatics: "dex",
    arcana: "int",
    athletics: "str",
    crafting: "int",
    deception: "cha",
    diplomacy: "cha",
    intimidation: "cha",
    medicine: "wis",
    nature: "wis",
    occultism: "int",
    performance: "cha",
    religion: "wis",
    society: "int",
    stealth: "dex",
    survival: "wis",
    thievery: "dex",
  });
  assert.ok(sheet.lists.some((list) => list.id === "lore"));
  const level = sheet.fields.find((field) => field.id === "level");
  assert.deepEqual([level.min, level.max], [1, 20]);
  // the rank tables behind class DC and spellcasting follow the proficiency tiers
  for (const prefix of ["class_dc", "spell"]) {
    const flat = sheet.derived.find((entry) => entry.id === `${prefix}_rank_flat`).table;
    const trained = sheet.derived.find((entry) => entry.id === `${prefix}_rank_trained`).table;
    for (const tier of resolution.proficiencyTiers) {
      assert.equal(flat[tier.id] ?? 0, tier.flat ?? 0, `${prefix} ${tier.id} flat`);
      assert.equal(trained[tier.id] ?? 0, tier.multiplier, `${prefix} ${tier.id} multiplier`);
    }
  }

  // live pools and tracks
  const pools = new Map(sheet.live.pools.map((pool) => [pool.id, pool]));
  const tracks = new Map(sheet.live.tracks.map((track) => [track.id, track]));
  const fieldOf = (ref) => sheet.fields.find((field) => field.id === ref.field);
  assert.deepEqual(pools.get("hp").max, { derived: "hp_max" });
  assert.deepEqual(pools.get("hero_points").max, { const: 3 });
  assert.deepEqual(pools.get("hero_points").startFrom, { const: 1 });
  assert.deepEqual(
    [fieldOf(pools.get("focus_points").max).default, fieldOf(pools.get("focus_points").max).max],
    [0, 3],
  );
  for (let rank = 1; rank <= 10; rank += 1) {
    const pool = pools.get(`slots_${rank}`);
    assert.ok(pool, `slots_${rank}`);
    assert.equal(pool.group, "slots");
    assert.equal(fieldOf(pool.max).default, 0);
  }
  assert.deepEqual(
    ["dying", "wounded", "doomed"].map((id) => [tracks.get(id).min, tracks.get(id).max]),
    [
      [0, 4],
      [0, 3],
      [0, 3],
    ],
  );

  // rests
  const rest = (id) => rests.find((each) => each.id === id).restore.map(({ $comment: _comment, ...step }) => step);
  assert.deepEqual(rest("night"), [
    { poolGroup: "slots", to: "max" },
    { pool: "focus_points", to: "max" },
    { track: "doomed", by: { const: -1 } },
  ]);
  // wounded ends with Treat Wounds or full hit points and 10 minutes of rest, never with a rest step
  assert.ok(rests.every((each) => each.restore.every((step) => step.track !== "wounded")));
  assert.match(gmReference, /wounded ends only when someone restores the character's hit points with Treat Wounds/u);
  assert.match(gmReference, /back at full hit points and rests for 10 minutes/u);
  // damage while dying raises dying, more on a critical
  assert.match(gmReference, /A dying character who takes damage gets worse: dying 1 becomes 2/u);
  assert.match(
    gmReference,
    /critical hit or a critically failed save, dying 1 becomes 3 and dying 2 or more becomes 4/u,
  );
  assert.deepEqual(rest("refocus"), [{ pool: "focus_points", by: { const: 1 } }]);

  // Game Master reference: the DC-by-level table, each level's adjusted DCs written out to pick from
  const dcByLevel = [14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36, 38, 39, 40];
  dcByLevel.forEach((dc, at) => {
    const line = `Level ${at}: incredibly easy ${dc - 10}, very easy ${dc - 5}, easy ${dc - 2}, standard ${dc}, hard ${dc + 2}, very hard ${dc + 5}, incredibly hard ${dc + 10}.`;
    assert.ok(gmReference.includes(line), `level ${at} DCs`);
  });
  assert.ok(gmReference.length <= 16000);
  // never asks the model to do arithmetic
  for (const text of [gm.checkGuidance, gm.sheetGuidance, gmReference]) {
    assert.doesNotMatch(text, /\b(add|adds|adding|plus|subtract|minus|multiply|multiplied)\b/iu);
  }

  // ── catalogs: ancestries, heritages, backgrounds and classes ──
  const source = async (name) => JSON.parse(await readFile(join(sourceDir, `${name}.json`), "utf8"));
  const entriesOf = (id) => built.catalogs[id]?.entries ?? [];
  const entryOf = (catalog, id) => entriesOf(catalog).find((each) => each.id === id);

  // eight ancestries, each with its numbers in the source
  assert.deepEqual(
    entriesOf("ancestries").map((each) => each.id),
    ["dwarf", "elf", "gnome", "goblin", "halfling", "human", "leshy", "orc"],
  );
  for (const ancestry of (await source("ancestries")).entries) {
    for (const key of ["hp", "size", "speed", "boosts", "freeBoosts", "languages", "extraLanguages"]) {
      assert.ok(ancestry[key] !== undefined, `${ancestry.id} has ${key}`);
    }
    assert.ok("senses" in ancestry, `${ancestry.id} says its senses`);
  }
  const dwarf = entryOf("ancestries", "dwarf");
  assert.deepEqual(dwarf.grants.abilities, {
    add: { cha: -1, con: 1, wis: 1 },
    choose: [{ amount: 1, count: 1, except: ["con", "wis"], id: "ancestry_free" }],
  });
  assert.deepEqual(dwarf.grants.sets, { ancestry: "Dwarf", ancestry_hp: 10, size: "medium", speed: 20 });
  assert.deepEqual(entryOf("ancestries", "human").grants.abilities, {
    choose: [{ amount: 1, count: 2, id: "ancestry_free" }],
  });

  // heritages name their ancestry, and versatile heritages are offered to every ancestry they fit
  const heritages = entriesOf("heritages");
  for (const ancestry of entriesOf("ancestries")) {
    assert.ok(
      heritages.some((each) => each.filters.kind === "ancestry" && each.filters.ancestry_ids.includes(ancestry.id)),
      `${ancestry.id} has heritages`,
    );
  }
  assert.equal(entryOf("heritages", "changeling")?.filters.ancestry_ids.length, 8);
  assert.equal(entryOf("heritages", "goblin-unbreakable")?.grants.sets.ancestry_hp, 10);
  assert.equal(entryOf("heritages", "orc-hold-scarred")?.grants.sets.ancestry_hp, 12);

  // all forty backgrounds of the book, each a restricted boost, a free boost, a skill, a Lore and a skill feat
  assert.equal(entriesOf("backgrounds").length, 40);
  const acrobat = entryOf("backgrounds", "acrobat");
  assert.deepEqual(acrobat.grants.abilities.choose[0], { amount: 1, count: 1, from: ["str", "dex"], id: "restricted" });
  assert.deepEqual(acrobat.grants.trained.skills, ["acrobatics"]);
  assert.deepEqual(acrobat.rows[0], { list: "lore", values: { rank: "trained", subject: "Circus" } });

  // eight classes
  assert.deepEqual(
    entriesOf("classes").map((each) => each.id),
    ["bard", "cleric", "druid", "fighter", "ranger", "rogue", "witch", "wizard"],
  );
  // fighter numbers: 10 Hit Points, key Strength or Dexterity, expert Perception
  const classSource = (await source("classes")).entries;
  const fighterSource = classSource.find((each) => each.id === "fighter");
  assert.equal(fighterSource.hp, 10);
  assert.deepEqual(fighterSource.keyAbility, ["str", "dex"]);
  assert.equal(fighterSource.perception, "expert");
  const fighter = entryOf("classes", "fighter");
  assert.equal(fighter.grants.sets.class_hp, 10);
  assert.deepEqual(fighter.filters.key, ["Strength", "Dexterity"]);
  assert.deepEqual(fighter.grants.abilities.choose, [{ amount: 1, count: 1, from: ["str", "dex"], id: "class_key" }]);
  // every class keeps its level table as data for the guided builder
  for (const each of classSource) {
    const { progression } = each;
    assert.ok(progression, `${each.id} has a progression`);
    for (const key of [
      "skillIncreases",
      "skillFeats",
      "generalFeats",
      "ancestryFeats",
      "classFeats",
      "attributeBoosts",
    ]) {
      assert.ok(Array.isArray(progression[key]) && progression[key].length > 0, `${each.id} ${key}`);
    }
    for (const step of progression.increases) {
      assert.ok(step.level >= 1 && step.level <= 20, `${each.id} increase level`);
      assert.ok(["trained", "expert", "master", "legendary"].includes(step.rank), `${each.id} ${step.feature} rank`);
      assert.ok(step.targets.length > 0, `${each.id} ${step.feature} targets`);
    }
  }
  assert.ok(
    fighterSource.progression.increases.some(
      (step) => step.level === 7 && step.targets.includes("perception") && step.rank === "master",
    ),
  );

  // cleric patron: chosen by parts with a name the player writes, never a deity
  const clericSource = classSource.find((each) => each.id === "cleric");
  assert.ok(clericSource.patron, "cleric has a patron section");
  assert.deepEqual(Object.keys(clericSource.patron).sort(), [
    "anathema",
    "divineFont",
    "divineSkill",
    "domains",
    "favoredWeapon",
    "patron_name",
    "sanctification",
  ]);
  assert.deepEqual(clericSource.patron.divineFont, ["heal", "harm"]);
  assert.deepEqual(clericSource.patron.sanctification, ["holy", "unholy", "none"]);
  const fieldIds = sheet.fields.map((field) => field.id);
  for (const id of [
    "patron_name",
    "divine_font",
    "sanctification",
    "favored_weapon",
    "domain_1",
    "domain_2",
    "divine_skill",
    "anathema",
  ]) {
    assert.ok(fieldIds.includes(id), `sheet has ${id}`);
  }
  assert.ok(!fieldIds.some((id) => /deity/u.test(id)), "no deity field");
  assert.doesNotMatch(JSON.stringify(clericSource), /"deity/iu);
  const domainValues = sheet.fields.find((field) => field.id === "domain_1").values;
  assert.deepEqual(domainValues.slice(1), clericSource.patron.domains);

  // all 37 domains of the core book, Secrecy included
  assert.equal(clericSource.patron.domains.length, 37);
  assert.ok(clericSource.patron.domains.includes("secrecy"));

  // a rogue pick never forces Dexterity: the racket decides the key attribute
  const rogue = entryOf("classes", "rogue");
  assert.equal(rogue.grants.abilities.add, undefined);
  assert.deepEqual(rogue.grants.abilities.choose[0].from, ["dex", "str", "int", "cha"]);
  assert.equal(rogue.grants.sets.key_ability, undefined);
  assert.deepEqual(classSource.find((each) => each.id === "rogue").keyByRacket, {
    mastermind: "int",
    ruffian: "str",
    scoundrel: "cha",
    thief: "dex",
  });

  // witch patrons: seven themes, each with its tradition, skill, hex cantrip and lesson, and a sheet field to hold the pick
  const witchPatrons = classSource.find((each) => each.id === "witch").patrons;
  assert.equal(witchPatrons.length, 7);
  const patronSkill = { arcane: "arcana", divine: "religion", occult: "occultism", primal: "nature" };
  for (const patron of witchPatrons) {
    assert.equal(patron.skill, patronSkill[patron.tradition], `${patron.id} skill`);
    assert.ok(patron.hexCantrip && patron.lesson.spell && patron.lesson.text && patron.familiarAbility, patron.id);
  }
  const witchField = sheet.fields.find((field) => field.id === "witch_patron");
  assert.deepEqual(
    witchField.values,
    witchPatrons.map((each) => each.id),
  );
  assert.deepEqual(witchField.hideWhen, { field: "class", notEquals: "Witch" });

  // coined language names are reserved; the catalogs use plain names
  for (const name of ["Jotun", "Kholo", "Petran"]) {
    assert.throws(() => assertNoReservedNames(`speaks ${name}`, "w"), /w/);
  }
  assert.match(JSON.stringify(entriesOf("ancestries")), /Earth tongue/u);

  // every catalog row fits its list: the repository's own validator, as CI runs it
  const validate = spawnSync(process.execPath, [join(scriptsDir, "validate-catalog.mjs")], { encoding: "utf8" });
  assert.equal(validate.status, 0, validate.stderr || validate.stdout);

  console.log("ruleset-2e-remaster-orc regression passed");
} finally {
  await rm(temp, { recursive: true, force: true });
}
