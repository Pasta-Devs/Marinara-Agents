// Regression for the 2e Remaster (ORC) ruleset generator: it rebuilds byte-identically (and matches the
// committed package), refuses reserved names, stays inside the Engine's catalog count and file size
// limits, and emits the sheet, checks, rests and Game Master text the rules call for.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoReservedNames,
  buildPackage,
  checkSpellFight,
  featureMechanics,
  ORC_ATTRIBUTION,
  ORC_RESERVED_NOTICE,
  spellMechanics,
} from "../build-2e-remaster-orc-catalogs.mjs";
import { applyBuilder, evaluateSheet } from "../ruleset-2e-remaster-orc-sheet.mjs";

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
  // only the exact ORC attribution may name the books' full titles
  assert.match(ORC_ATTRIBUTION, /Pathfinder Player Core, © 2023 Paizo Inc\./u);
  assert.match(ORC_ATTRIBUTION, /Pathfinder GM Core, © 2023 Paizo Inc\./u);
  assert.match(ORC_ATTRIBUTION, /ORC License/u);
  assert.match(ORC_ATTRIBUTION, /Not affiliated with or endorsed by Paizo Inc\.$/u);
  assert.doesNotThrow(() => assertNoReservedNames(ORC_ATTRIBUTION, "attribution"));
  assert.doesNotThrow(() => assertNoReservedNames(`Play it. ${ORC_ATTRIBUTION} Then choose it.`, "description"));
  assert.throws(
    () => assertNoReservedNames(`${ORC_ATTRIBUTION} A Pathfinder lodge.`, "after"),
    /Reserved name "Pathfinder" in after/u,
  );
  assert.throws(() => assertNoReservedNames(`Pathfinder Player Core ${ORC_ATTRIBUTION}`, "before"), /before/u);
  assert.throws(
    () => assertNoReservedNames(ORC_ATTRIBUTION.replace("Mark Seifter;", "Mark Seifter,"), "altered"),
    /altered/u,
  );
  assert.throws(() => assertNoReservedNames("Pathfinder Player Core, © 2023 Paizo Inc.", "title only"), /title only/u);
  assert.equal(built.ruleset.license.attribution, `${ORC_ATTRIBUTION} ${ORC_RESERVED_NOTICE}`);
  assert.doesNotThrow(() => assertNoReservedNames(built.ruleset.license.attribution, "license.attribution"));
  {
    // hand-written package files and the store entry: no reserved name outside the attribution, and the licence
    // file's credit lines and Reserved Material sentence are the attribution's own clauses
    const handWritten = ["README.md", "MODELING.md", "CHANGELOG.md", "manifest.json", join("locales", "en.json")];
    for (const name of handWritten) {
      assertNoReservedNames(await readFile(join(committedRoot, name), "utf8"), name);
    }
    const storeFile = join(committedRoot, "..", "..", "store", "store.json");
    // only this package's own entry: other packages' taglines are not this package's to police
    const storeEntry = JSON.parse(await readFile(storeFile, "utf8")).packages["ruleset-2e-remaster-orc"];
    assert.ok(storeEntry, "store.json lists the package");
    assert.doesNotThrow(() => assertNoReservedNames(JSON.stringify(storeEntry), "store/store.json"));
    const licenseText = await readFile(join(committedRoot, "LICENSE-ORC.md"), "utf8");
    const creditLines = licenseText.split(/\r?\n/u).filter((line) => line.includes("Pathfinder"));
    assert.equal(creditLines.length, 2, "LICENSE-ORC names the two source books on one line each");
    // one line per book: a repeated credit must not stand in for a missing one
    assert.deepEqual(
      creditLines
        .map((line) => (/Player Core/u.test(line) ? "Player Core" : /GM Core/u.test(line) ? "GM Core" : line))
        .sort(),
      ["GM Core", "Player Core"],
    );
    for (const line of creditLines) {
      const credit = line.replace(/^- /u, "").replace(/\.$/u, "");
      assert.ok(
        ORC_ATTRIBUTION.includes(credit),
        `LICENSE-ORC credit line is not a clause of the attribution: ${credit}`,
      );
    }
    assert.ok(
      licenseText.includes(
        "the names and logos of Marinara Engine and Marinara-Agents, this package's store icon, banner and catalog cover",
      ),
      "LICENSE-ORC names the cover as Reserved Material",
    );
    const noPathfinderLines = licenseText.split(/\r?\n/u).filter((line) => !creditLines.includes(line));
    assertNoReservedNames(noPathfinderLines.join("\n"), "LICENSE-ORC.md outside its credit lines");
  }
  {
    const shipped = JSON.parse(await readFile(join(committedRoot, "manifest.json"), "utf8"));
    const locale = JSON.parse(await readFile(join(committedRoot, "locales", "en.json"), "utf8"));
    assert.ok(
      shipped.description.includes(ORC_ATTRIBUTION),
      "the manifest description quotes the ORC attribution whole",
    );
    assert.doesNotThrow(() => assertNoReservedNames(shipped.description, "manifest.json description"));
    assert.doesNotThrow(() => assertNoReservedNames(locale.package.description, "locales/en.json description"));
  }
  {
    const badRules = await mkdtemp(join(temp, "bad-attribution-"));
    await cp(sourceDir, badRules, { recursive: true });
    const path = join(badRules, "rules.json");
    const rulesText = await readFile(path, "utf8");
    // a hand-written title in the source is a reserved name
    await writeFile(path, rulesText.replace('"$orcAttribution"', '"Pathfinder Player Core"'));
    await assert.rejects(
      () => buildPackage({ sourceDir: badRules, packageRoot: join(temp, "bad-attribution-out") }),
      /Reserved name "Pathfinder" in rules\.json\.license\.attribution/u,
    );
    // any other attribution text is refused too: only the constant ships
    await writeFile(path, rulesText.replace('"$orcAttribution"', '"Some other credit"'));
    await assert.rejects(
      () => buildPackage({ sourceDir: badRules, packageRoot: join(temp, "bad-attribution-out") }),
      /license\.attribution must be "\$orcAttribution"/u,
    );
  }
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
          sheet: { ...sheet, derived: [{ id: "x", label: "X", op: "sum", of: [{ livePool: "hp" }] }] },
        },
        { level: 1, abilities: {}, ranks: {}, fields: {} },
      ),
    /livePool/u,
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
  // and so do the weapon ranks' amounts that Strikes read
  for (const id of ["strike_flat_unarmed", "strike_flat_simple", "strike_rank_flat_martial", "strike_flat_advanced"]) {
    const flat = sheet.derived.find((entry) => entry.id === id).table;
    for (const tier of resolution.proficiencyTiers)
      assert.equal(flat[tier.id] ?? 0, tier.flat ?? 0, `${id} ${tier.id}`);
  }

  // live pools and tracks
  const pools = new Map(sheet.live.pools.map((pool) => [pool.id, pool]));
  const tracks = new Map(sheet.live.tracks.map((track) => [track.id, track]));
  const fieldOf = (ref) => sheet.fields.find((field) => field.id === ref.field);
  assert.deepEqual(pools.get("hp").max, { derived: "hp_max" });
  assert.deepEqual(pools.get("hero_points").max, { const: 3 });
  assert.deepEqual(pools.get("hero_points").startFrom, { const: 1 });
  // the focus pool reads focus_pool_max: focus_max plus the focus feats' rows, at most 3
  assert.deepEqual(pools.get("focus_points").max, { derived: "focus_pool_max" });
  assert.deepEqual([fieldOf({ field: "focus_max" }).default, fieldOf({ field: "focus_max" }).max], [0, 3]);
  for (let rank = 1; rank <= 10; rank += 1) {
    const pool = pools.get(`slots_${rank}`);
    assert.ok(pool, `slots_${rank}`);
    assert.equal(pool.group, "slots");
    assert.equal(fieldOf(pool.max).default, 0);
  }
  assert.deepEqual(
    ["dying", "wounded", "doomed"].map((id) => [tracks.get(id).min, tracks.get(id).max]),
    [
      // dying and doomed reach Diehard's 5, and wounded the 4 that kills at the next drop
      [0, 5],
      [0, 4],
      [0, 5],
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
  // the Engine moves dying and wounded, so the Game Master is told not to, and is given what it leaves out
  assert.match(gmReference, /Leave dying and wounded alone after damage or healing, except as below/u);
  assert.match(gmReference, /roll a plain 1d20 with the dice command/u);
  // the Engine refuses a ruleset whose Game Master text holds a square bracket
  for (const text of [gm.checkGuidance, gm.sheetGuidance, gmReference]) assert.doesNotMatch(text, /[[\]]/u);
  assert.match(gmReference, /7 needs 12, .*14 needs 19\./u);
  // each recipe is one the Engine accepts in that order: the dead return only when one reply clears dying and heals
  for (const rule of [
    /A drop gives 2 at wounded 0, 3 at wounded 1 and 4 at wounded 2/u,
    /double a character's maximum hit points kills outright: in place of the damage, spend every hero point, then set dying to 5/u,
    /nonlethal drop: set wounded to 0, deal the damage, set dying to 0, set wounded back/u,
    /Stabilize: set dying to 0\. Rebuke Death: heal, set wounded back/u,
    /Orc Ferocity: in place of the drop/u,
    /Breath of Life, once they die: set dying to 0, heal, move wounded 1 up/u,
  ])
    assert.match(gmReference, rule);
  assert.doesNotMatch(gmReference, /wounded 0 gives dying 1|dying 1 becomes/u);
  assert.match(gm.sheetGuidance, /Engine spends every hero point they have when dying would kill them/u);
  assert.doesNotMatch(definition.coverage.summary, /no dying/u);
  assert.deepEqual(rest("refocus"), [{ pool: "focus_points", by: { const: 1 } }]);

  // Game Master reference: the DC-by-level table, each level's adjusted DCs written out to pick from
  const dcByLevel = [
    14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36, 38, 39, 40, 42, 44, 46, 48, 50,
  ];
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
  // every skill a choice may train: Perception is a class's alone
  const SIXTEEN = sheet.skills.map((skill) => skill.id).filter((id) => id !== "perception");
  assert.equal(SIXTEEN.length, 16);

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
  assert.equal(dwarf.grants.abilities, undefined, "the boosts are the Ancestry boosts step's");
  assert.deepEqual(entryOf("advancement", "dwarf-boosts-standard").grants.abilities, {
    add: { cha: -1, con: 1, wis: 1 },
    choose: [{ amount: 1, count: 1, except: ["con", "wis"], id: "dwarf_free" }],
  });
  assert.deepEqual(dwarf.grants.sets, { ancestry: "Dwarf", ancestry_hp: 10, size: "medium", speed: 20 });
  assert.deepEqual(entryOf("advancement", "human-boosts-standard").grants.abilities, {
    choose: [{ amount: 1, count: 2, id: "human_free" }],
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
  assert.deepEqual(acrobat.grants.abilities.choose[0], {
    amount: 1,
    count: 1,
    from: ["str", "dex"],
    id: "acrobat_restricted",
  });
  assert.deepEqual(acrobat.grants.trained.choose[0], {
    id: "acrobat_acrobatics",
    what: "skills",
    count: 1,
    from: ["acrobatics"],
    onDuplicate: "replace",
    replacementFrom: SIXTEEN,
  });
  assert.deepEqual(acrobat.rows[0], { list: "lore", values: { rank: "trained", subject: "Circus" } });
  // the patron's attribute is the player's to keep to: two free boosts, and the summary says what one is for
  const belief = entryOf("backgrounds", "raised-by-belief");
  assert.equal(belief.grants.abilities.choose[0].count, 2);
  assert.match(belief.summary, /^Boosts: one to an attribute your patron favors .*, and one free\. /u);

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
  // a class with two key attributes gives its boost through the key attribute pick (Class advancement)
  assert.equal(fighter.grants.abilities, undefined);
  assert.equal(fighter.grants.sets.class, "fighter");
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
  assert.equal(rogue.grants.abilities, undefined);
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
  assert.deepEqual(witchField.values, ["none", ...witchPatrons.map((each) => each.id)]);
  assert.equal(witchField.default, "none");
  assert.deepEqual(witchField.hideWhen, { field: "class", notEquals: "witch" });

  // ── the guided builder ──
  const catalogs = Object.fromEntries(Object.entries(built.catalogs).map(([id, document]) => [id, document.entries]));
  const make = (state) => applyBuilder(definition, catalogs, state);
  const checksOf = (made) => evaluateSheet(definition, made.build).checks;
  const derivedOf = (made) => evaluateSheet(definition, made.build).derived;
  // what a class picks its spells from: the Spells step, or a spontaneous caster's Repertoire step
  const spellOffers = (made) => made.offers.spells ?? made.offers.repertoire ?? [];
  const trainedSkills = (made) =>
    Object.entries(made.build.ranks).filter(
      ([id, rank]) => id !== "perception" && sheet.skills.some((skill) => skill.id === id) && rank !== "untrained",
    ).length;
  assert.deepEqual(
    sheet.builder.steps.map((step) => step.id),
    [
      "ancestry",
      "heritage",
      "ancestry_boosts",
      "background",
      "class",
      "level",
      "patron",
      "advancement",
      "doctrine",
      "attributes",
      "background_feat",
      "ancestry_feats",
      "class_feats",
      "skill_feats",
      "general_feats",
      "ancestry_feats_by_level",
      "skill_feats_by_level",
      "general_feats_by_level",
      "background_by_level",
      "spells",
      "repertoire",
      "witch_hex",
      "domain_spells",
      "advanced_domain_spells",
      "prepared",
      "granted_prepared",
      "gear",
      "skills",
    ],
  );
  // every attribute starts at +0: the base is held there and only boosts move it
  assert.deepEqual(sheet.builder.steps.find((step) => step.id === "attributes").methods, {
    manual: { min: 0, max: 0 },
  });

  // a human fighter: Strength from the ancestry, the background, the key attribute and the free boosts
  const fighterAt = (level) => ({
    fields: { level },
    picks: {
      ancestry: ["human"],
      heritage: ["human-skilled"],
      background: ["acrobat"],
      class: ["fighter"],
      advancement: ["fighter-01-key-str", "skill-increase-03-expert", "skill-increase-07-master"],
    },
    abilityChoices: {
      "ancestry_boosts/human-boosts-standard/human_free": ["str", "wis"],
      "background/acrobat/acrobat_restricted": ["str"],
      "background/acrobat/acrobat_free": ["dex"],
      // a fifth boost to Strength at 1st level: the same set may not name it twice
      "advancement/boosts-01/boosts_01": ["str", "str", "dex", "con", "wis"],
      "advancement/boosts-05/boosts_05": ["str", "dex", "con", "wis"],
      "advancement/boosts-10/boosts_10": ["str", "dex", "con", "wis"],
    },
    trainedChoices: {
      "background/acrobat/acrobat_acrobatics": ["acrobatics"],
      "class/fighter/fighter_skill": ["athletics"],
      "class/fighter/fighter_skills": ["intimidation", "medicine", "survival"],
      "advancement/skill-increase-03-expert/skill_increase_03_expert": ["athletics"],
      "advancement/skill-increase-07-master/skill_increase_07_master": ["athletics"],
    },
  });

  // level 1 boost cap: the Engine refuses a second boost to one attribute from one set, so Strength stops at +4;
  // the free boosts also carry the +4 cap
  const fighter1 = make(fighterAt(1));
  assert.equal(fighter1.build.abilities.str, 4);
  assert.deepEqual(fighter1.abilitySlots.find((slot) => slot.key === "advancement/boosts-01/boosts_01").chosen, [
    "str",
    "dex",
    "con",
    "wis",
  ]);
  assert.deepEqual(entryOf("advancement", "boosts-01").grants.abilities.choose, [
    { amount: 1, count: 4, id: "boosts_01", upTo: 4 },
  ]);

  // level 5 boosts: a boost to +4 is partial, so Strength stays +4 until the second one at 10th level
  const fighter5 = make(fighterAt(5));
  assert.equal(fighter5.build.abilities.str, 4);
  assert.equal(fighter5.build.abilities.dex, 3);
  assert.equal(make(fighterAt(10)).build.abilities.str, 5);
  for (const at of ["05", "10", "15", "20"]) {
    assert.deepEqual(entryOf("advancement", `boosts-${at}`).grants.abilities.choose, [
      { amount: 1, count: 4, id: `boosts_${at}`, partialFrom: 4 },
    ]);
  }

  // a class pick gives its ranks above trained: a 1st-level fighter's Perception is expert, Wisdom + 5
  assert.equal(fighter1.build.ranks.perception, "expert");
  assert.equal(checksOf(fighter1).get("perception"), fighter1.build.abilities.wis + 5);
  assert.deepEqual(
    ["fortitude", "reflex", "will"].map((id) => fighter1.build.ranks[id]),
    ["expert", "expert", "trained"],
  );
  assert.equal(fighter1.build.fields.key_ability, "str");
  assert.equal(fighter1.build.fields.class, "fighter");
  // and, built above 1st level, the class table up to that level
  assert.equal(fighter5.build.ranks.perception, "expert");
  const fighter7 = make(fighterAt(7));
  assert.equal(fighter7.build.ranks.perception, "master");
  assert.equal(checksOf(fighter7).get("perception"), 16);
  assert.equal(fighter7.build.ranks.will, "expert");
  assert.equal(make(fighterAt(10)).build.fields.class_dc_rank, "trained");
  const fighter11 = make(fighterAt(11));
  assert.equal(fighter11.build.fields.class_dc_rank, "expert");
  assert.equal(derivedOf(fighter11).get("class_dc"), 30);
  assert.equal(make(fighterAt(19)).build.fields.class_dc_rank, "master");
  // weapon and armor increases go on the training list
  assert.ok(
    fighter11.build.rows.some(
      (row) => row.list === "training" && row.values.rank === "expert" && /heavy armor/u.test(row.values.name),
    ),
  );

  // skill increases: trained, expert at any level, master from 7th, legendary from 15th
  assert.ok(make(fighterAt(3)).offers.advancement.includes("skill-increase-03-expert"));
  assert.ok(!make(fighterAt(3)).offers.advancement.includes("skill-increase-03-master"));
  assert.ok(fighter7.offers.advancement.includes("skill-increase-07-master"));
  assert.ok(!fighter7.offers.advancement.includes("skill-increase-07-legendary"));
  assert.ok(make(fighterAt(15)).offers.advancement.includes("skill-increase-15-legendary"));
  assert.equal(make(fighterAt(3)).build.ranks.athletics, "expert");
  assert.equal(fighter7.build.ranks.athletics, "master");
  assert.equal(fighter5.build.ranks.athletics, "expert");
  assert.equal(
    entryOf("advancement", "skill-increase-07-master").grants.trained.choose[0].held,
    "expert",
    "a master increase raises a skill already expert",
  );
  // a rogue increases a skill every level from 2nd; a fighter from 3rd, every other level
  assert.ok(entryOf("advancement", "skill-increase-02-trained").filters.class_ids.includes("rogue"));
  assert.ok(!entryOf("advancement", "skill-increase-02-trained").filters.class_ids.includes("fighter"));

  // trained skills: the class's count plus Intelligence as finally built, plus the background's skill
  const fighterSkills = make(fighterAt(1));
  assert.equal(fighterSkills.trainedSlots.find((slot) => slot.key === "skills//int_skills").count, 0);
  assert.equal(trainedSkills(fighterSkills), 1 + 3 + 0 + 1);
  const wizardAt = (level) => ({
    fields: { level },
    picks: { ancestry: ["human"], background: ["detective"], class: ["wizard"] },
    abilityChoices: {
      "ancestry_boosts/human-boosts-standard/human_free": ["int", "dex"],
      "background/detective/detective_restricted": ["int"],
      "background/detective/detective_free": ["con"],
      "advancement/boosts-01/boosts_01": ["int", "dex", "con", "wis"],
      "advancement/boosts-05/boosts_05": ["int", "dex", "con", "wis"],
      "advancement/boosts-10/boosts_10": ["int", "dex", "con", "wis"],
    },
    trainedChoices: {
      "class/wizard/wizard_arcana": ["arcana"],
      "background/detective/detective_society": ["society"],
      "class/wizard/wizard_skills": ["crafting", "medicine"],
      "skills//int_skills": ["nature", "occultism", "religion", "diplomacy", "stealth"],
    },
  });
  const wizard1 = make(wizardAt(1));
  // a skill trained by Intelligence at 1st level can take the 3rd-level raise to expert, as the Engine allows
  const wizard3 = wizardAt(3);
  wizard3.picks.advancement = ["skill-increase-03-expert"];
  wizard3.trainedChoices["advancement/skill-increase-03-expert/skill_increase_03_expert"] = ["nature"];
  assert.equal(make(wizard3).build.ranks.nature, "expert");
  assert.equal(wizard1.build.abilities.int, 4);
  assert.equal(wizard1.trainedSlots.find((slot) => slot.key === "skills//int_skills").count, 4);
  assert.equal(trainedSkills(wizard1), 1 + 2 + 4 + 1);
  const wizard10 = make(wizardAt(10));
  assert.equal(wizard10.build.abilities.int, 5);
  assert.equal(trainedSkills(wizard10), 1 + 2 + 5 + 1);
  // spell slots follow the table: two of a new rank, a third at the next level, one of rank 10 at 19th
  const wizard5 = make(wizardAt(5));
  assert.deepEqual(
    [1, 2, 3, 4].map((rank) => wizard5.build.fields[`slots_${rank}_max`] ?? 0),
    [3, 3, 2, 0],
  );
  const wizard19 = make(wizardAt(19));
  assert.deepEqual([wizard19.build.fields.slots_9_max, wizard19.build.fields.slots_10_max], [3, 1]);
  assert.equal(wizard5.build.fields.spellcasting_rank, "trained");
  assert.equal(make(wizardAt(7)).build.fields.spellcasting_rank, "expert");
  assert.equal(fighter5.build.fields.slots_1_max ?? 0, 0);
  // the wizard's unified magical theory still has a focus spell
  const wizardSource = classSource.find((each) => each.id === "wizard");
  assert.match(
    wizardSource.spellcasting.curriculum,
    /unified magical theory has no curriculum and no extra slot, and its focus spell is hand of the apprentice/u,
  );
  assert.match(
    JSON.stringify(entryOf("advancement", "wizard-01-school-unified-magical-theory").rows),
    /hand of the apprentice/u,
  );
  // the curriculum slots cover ranks 1 to 9; the 10th rank gets none
  assert.match(wizardSource.spellcasting.curriculum, /spell rank from 1 to 9 that you can cast/u);
  assert.match(wizardSource.spellcasting.curriculum, /The 10th-rank slot gets no curriculum slot/u);
  // the school pick, not the class, writes the curriculum row (with the corrected rank 9 wording)
  const arcaneSchool = entryOf("advancement", "wizard-01-school-battle-magic").rows[0];
  assert.equal(arcaneSchool.values.name, "Arcane school: Battle Magic");
  assert.match(arcaneSchool.values.text, /spell rank from 1 to 9 that you can cast/u);
  assert.match(arcaneSchool.values.text, /the 10th-rank slot gets none/u);
  assert.doesNotMatch(
    entryOf("advancement", "wizard-01-school-unified-magical-theory").rows[0].values.text,
    /spell rank from 1 to 9/u,
    "unified magical theory has no curriculum",
  );

  // a heritage that replaces the ancestry's hit points or Speed wins over the ancestry
  const heritageBuild = (ancestry, heritage) =>
    make({ fields: { level: 1 }, picks: { ancestry: [ancestry], ...(heritage ? { heritage: [heritage] } : {}) } }).build
      .fields;
  assert.equal(heritageBuild("goblin").ancestry_hp, 6);
  assert.equal(heritageBuild("goblin", "goblin-unbreakable").ancestry_hp, 10);
  assert.equal(heritageBuild("leshy").speed, 25);
  assert.equal(heritageBuild("leshy", "leshy-seaweed").speed, 20);
  assert.equal(heritageBuild("leshy", "leshy-root").speed, 25);

  // a rogue's racket gives the key attribute it allows, and its skills
  const rogueWith = (pick) =>
    make({
      fields: { level: 1 },
      picks: { ancestry: ["human"], class: ["rogue"], advancement: [pick] },
      trainedChoices: { [`advancement/${pick}/${pick.replaceAll("-", "_")}_intimidation`]: ["intimidation"] },
    });
  const ruffian = rogueWith("rogue-01-racket-ruffian-str");
  assert.equal(ruffian.build.fields.key_ability, "str");
  assert.equal(ruffian.build.abilities.str, 1);
  assert.equal(ruffian.build.ranks.intimidation, "trained");
  assert.equal(rogueWith("rogue-01-racket-thief-dex").build.fields.key_ability, "dex");
  // a ruffian is trained in medium armor, and it rises to expert at 13th and master at 19th with light armor
  const ruffianAt = (level, pick = "rogue-01-racket-ruffian-str") =>
    make({
      fields: { level },
      picks: { ancestry: ["human"], class: ["rogue"], advancement: [pick] },
      trainedChoices: { [`advancement/${pick}/${pick.replaceAll("-", "_")}_intimidation`]: ["intimidation"] },
    });
  const mediumRank = (made) =>
    ["trained", "expert", "master"].filter((rank) =>
      made.build.rows.some(
        (row) =>
          row.list === "training" && row.values.rank === rank && row.values.name.toLowerCase().includes("medium armor"),
      ),
    );
  assert.deepEqual(mediumRank(ruffianAt(1)), ["trained"]);
  assert.deepEqual(mediumRank(ruffianAt(12)), ["trained"]);
  assert.ok(mediumRank(ruffianAt(13)).includes("expert"));
  assert.ok(mediumRank(ruffianAt(19, "rogue-01-racket-ruffian-dex")).includes("master"));
  assert.deepEqual(mediumRank(rogueWith("rogue-01-racket-thief-dex")), [], "other rackets have no medium armor");
  // the witch's familiar abilities say what they do
  for (const patron of witchPatrons)
    assert.match(patron.familiarText, /(Cast or Sustain|Casting or Sustaining) a hex/u, patron.id);
  assert.deepEqual(
    rogueWith("rogue-01-racket-thief-dex").offers.advancement.filter((id) => id.includes("racket")),
    [
      "rogue-01-racket-mastermind-dex",
      "rogue-01-racket-mastermind-int",
      "rogue-01-racket-ruffian-dex",
      "rogue-01-racket-ruffian-str",
      "rogue-01-racket-scoundrel-cha",
      "rogue-01-racket-scoundrel-dex",
      "rogue-01-racket-thief-dex",
    ],
  );
  assert.ok(!fighter1.offers.advancement.some((id) => id.includes("racket")));

  // a witch's patron trains its skill and fills the sheet's patron field
  const winter = make({
    fields: { level: 1 },
    picks: { ancestry: ["human"], class: ["witch"], advancement: ["witch-01-patron-winter"] },
    trainedChoices: { "advancement/witch-01-patron-winter/witch_01_patron_winter_nature": ["nature"] },
  });
  assert.equal(winter.build.ranks.nature, "trained");
  assert.equal(winter.build.fields.witch_patron, "winter");
  assert.ok(!fighter1.offers.advancement.some((id) => id.includes("patron")));

  // a cleric's patron fields and doctrine: only for clerics
  const clericAt = (level, doctrine) =>
    make({
      fields: { level },
      picks: { ancestry: ["human"], class: ["cleric"], advancement: [`cleric-01-doctrine-${doctrine}`] },
      trainedChoices: { "advancement/cleric-01-note-skill/cleric_note_skill": ["diplomacy"] },
    });
  assert.ok(clericAt(1, "warpriest").visible.includes("patron"));
  assert.ok(!fighter1.visible.includes("patron"));
  assert.equal(clericAt(1, "warpriest").build.ranks.fortitude, "expert");
  assert.equal(clericAt(1, "cloistered").build.ranks.fortitude, "trained");
  assert.equal(clericAt(3, "cloistered").build.ranks.fortitude, "expert");
  assert.equal(clericAt(7, "cloistered").build.fields.spellcasting_rank, "expert");
  assert.equal(clericAt(7, "warpriest").build.fields.spellcasting_rank, "trained");
  assert.equal(clericAt(11, "warpriest").build.fields.spellcasting_rank, "expert");
  // a warpriest's Divine Defense raises light and medium armor to expert at 13th
  const armorExpert = (made) =>
    ["light armor", "medium armor"].map((name) =>
      made.build.rows.some(
        (row) =>
          row.list === "training" && row.values.rank === "expert" && row.values.name.toLowerCase().includes(name),
      ),
    );
  assert.deepEqual(armorExpert(clericAt(12, "warpriest")), [false, false]);
  assert.deepEqual(armorExpert(clericAt(13, "warpriest")), [true, true]);
  assert.deepEqual(armorExpert(clericAt(13, "cloistered")), [false, false]);
  assert.equal(clericAt(1, "cloistered").build.ranks.diplomacy, "trained", "the patron's divine skill");
  assert.equal(clericAt(1, "cloistered").build.ranks.will, "expert");

  // subclass picks: a bard's muse, a ranger's edge, a wizard's school and thesis; each exclusive within its class,
  // writing its features row and its family field
  const subclassFamilies = [
    ["bard", "muse", "bard_muse", ["enigma", "maestro", "polymath", "warrior"], "Muse"],
    ["ranger", "edge", "ranger_edge", ["flurry", "precision", "outwit"], "Hunter's edge"],
    [
      "wizard",
      "school",
      "wizard_school",
      [
        "ars-grammatica",
        "battle-magic",
        "boundary",
        "civic-wizardry",
        "mentalism",
        "protean-form",
        "unified-magical-theory",
      ],
      "Arcane school",
    ],
    [
      "wizard",
      "thesis",
      "wizard_thesis",
      [
        "improved-familiar-attunement",
        "experimental-spellshaping",
        "spell-blending",
        "spell-substitution",
        "staff-nexus",
      ],
      "Arcane thesis",
    ],
  ];
  for (const [cls, group, field, ids, noun] of subclassFamilies) {
    const picks = entriesOf("advancement").filter((each) => each.id.startsWith(`${cls}-01-${group}-`));
    assert.deepEqual(picks.map((each) => each.id).sort(), ids.map((id) => `${cls}-01-${group}-${id}`).sort());
    const fieldDefinition = sheet.fields.find((each) => each.id === field);
    assert.deepEqual(fieldDefinition.values, ["none", ...ids]);
    assert.equal(fieldDefinition.default, "none");
    assert.equal(fieldDefinition.valueLabels.none, "Not chosen");
    assert.deepEqual(fieldDefinition.hideWhen, { field: "class", notEquals: cls });
    assert.equal(fieldDefinition.section, "subclass");
    const offered = make({ fields: { level: 1 }, picks: { ancestry: ["human"], class: [cls] } }).offers.advancement;
    for (const id of ids) assert.ok(offered.includes(`${cls}-01-${group}-${id}`), `${cls} is offered ${id}`);
    for (const pick of picks) {
      assert.equal(pick.exclusive, `${cls}_${group}`);
      assert.equal(pick.grants.sets[field], pick.id.slice(`${cls}-01-${group}-`.length));
      assert.equal(pick.rows[0].values.source, "class");
      assert.match(pick.rows[0].values.name, new RegExp(`^${noun}: `, "u"));
      const made = make({
        fields: { level: 1 },
        picks: { ancestry: ["human"], class: [cls], advancement: [pick.id] },
      });
      assert.equal(made.build.fields[field], pick.grants.sets[field], pick.id);
      assert.ok(
        made.build.rows.some((row) => row.list === "features" && row.values.name === pick.rows[0].values.name),
        `${pick.id} writes its row`,
      );
      assert.ok(pick.summary.length <= 300);
    }
    // another class is never offered them
    assert.ok(!fighter1.offers.advancement.some((id) => id.startsWith(`${cls}-01-${group}-`)));
    // two picks of one family: the later one replaces the earlier
    const twice = make({
      fields: { level: 1 },
      picks: { ancestry: ["human"], class: [cls], advancement: [picks[0].id, picks[1].id] },
    });
    assert.equal(twice.build.fields[field], picks[1].grants.sets[field], `${cls} ${group} is exclusive`);
  }
  // wizard: school and thesis are separate groups, so one of each is held together
  const wizardBoth = make({
    fields: { level: 1 },
    picks: {
      ancestry: ["human"],
      class: ["wizard"],
      advancement: ["wizard-01-school-mentalism", "wizard-01-thesis-staff-nexus"],
    },
  });
  assert.deepEqual(
    [wizardBoth.build.fields.wizard_school, wizardBoth.build.fields.wizard_thesis],
    ["mentalism", "staff-nexus"],
  );
  // every other subclass family sets its field too
  const familyOf = (pickId, cls, extra = {}) =>
    make({
      fields: { level: 1 },
      picks: { ancestry: ["human"], class: [cls], advancement: [pickId] },
      trainedChoices: extra,
    }).build.fields;
  assert.equal(familyOf("druid-01-order-leaf", "druid").druid_order, "leaf");
  assert.equal(familyOf("rogue-01-racket-thief-dex", "rogue").rogue_racket, "thief");
  assert.equal(familyOf("rogue-01-racket-thief-dex", "rogue").key_ability, "dex");
  assert.equal(familyOf("cleric-01-doctrine-cloistered", "cleric").cleric_doctrine, "cloistered");
  assert.equal(
    familyOf("cleric-01-doctrine-cloistered", "cleric").feat_domain_initiate,
    1,
    "Domain Initiate is granted",
  );
  assert.equal(familyOf("cleric-01-doctrine-warpriest", "cleric").cleric_doctrine, "warpriest");
  assert.equal(familyOf("witch-01-patron-winter", "witch").witch_patron, "winter");
  for (const [field, cls, key] of [
    ["druid_order", "druid", "orders"],
    ["rogue_racket", "rogue", "rackets"],
    ["witch_patron", "witch", "patrons"],
  ]) {
    const family = classSource.find((each) => each.id === cls)[key].map((each) => each.id);
    assert.deepEqual(sheet.fields.find((each) => each.id === field).values, ["none", ...family], field);
  }
  assert.deepEqual(sheet.fields.find((each) => each.id === "cleric_doctrine").values, [
    "none",
    "cloistered",
    "warpriest",
  ]);
  // the class rows no longer carry the subclass texts
  for (const [cls, names] of [
    ["bard", ["Muse"]],
    ["ranger", ["Hunter's edge"]],
    ["wizard", ["Arcane school", "Arcane thesis and bond"]],
  ]) {
    const rows = entryOf("classes", cls).rows.map((row) => row.values.name);
    for (const name of names) assert.ok(!rows.includes(name), `${cls} class entry still has ${name}`);
  }
  assert.ok(entryOf("classes", "wizard").rows.some((row) => row.values.name === "Arcane bond"));
  assert.ok(entryOf("classes", "bard").rows.some((row) => row.values.name === "Composition spells"));
  assert.ok(entryOf("classes", "ranger").rows.some((row) => row.values.name === "Hunt Prey"));

  // no skill choice offers Perception; a free one offers the sixteen skills
  const skillChoices = [];
  for (const [catalog, entries] of Object.entries(catalogs)) {
    for (const entry of entries) {
      for (const choice of entry.grants?.trained?.choose ?? []) skillChoices.push([`${catalog}/${entry.id}`, choice]);
    }
  }
  for (const step of sheet.builder.steps) {
    for (const choice of step.choose ?? step.trained?.choose ?? []) skillChoices.push([step.id, choice]);
  }
  assert.ok(skillChoices.length > 100);
  for (const [where, choice] of skillChoices) {
    if (choice.what !== "skills") continue;
    assert.ok(Array.isArray(choice.from), `${where} ${choice.id} names its skills`);
    assert.ok(!choice.from.includes("perception"), `${where} ${choice.id} never offers Perception`);
    if (choice.from.length > 4) assert.deepEqual(choice.from, SIXTEEN, `${where} ${choice.id}`);
  }
  // a skill increase refuses Perception
  const perceptionPick = make({
    ...wizardAt(3),
    picks: { ...wizardAt(3).picks, advancement: ["skill-increase-03-expert"] },
    trainedChoices: {
      ...wizardAt(3).trainedChoices,
      "advancement/skill-increase-03-expert/skill_increase_03_expert": ["perception"],
    },
  });
  assert.equal(perceptionPick.build.ranks.perception, "trained");

  // training a skill twice: the second source trains another skill of the player's choice
  const acolyte = make({
    fields: { level: 1 },
    picks: {
      ancestry: ["human"],
      background: ["acolyte"],
      class: ["cleric"],
      advancement: ["cleric-01-doctrine-warpriest"],
    },
    abilityChoices: { "ancestry_boosts/human-boosts-standard/human_free": ["wis", "con"] },
    trainedChoices: {
      "background/acolyte/acolyte_religion": ["religion"],
      "class/cleric/cleric_religion": ["religion"],
      "class/cleric/cleric_religion/replacement": ["medicine"],
      "class/cleric/cleric_skills": ["diplomacy", "nature"],
      "advancement/cleric-01-note-skill/cleric_note_skill": ["stealth"],
    },
  });
  assert.equal(acolyte.build.abilities.int ?? 0, 0);
  assert.equal(acolyte.trainedSlots.find((slot) => slot.key === "class/cleric/cleric_religion/replacement").count, 1);
  assert.deepEqual(
    SIXTEEN.filter((id) => acolyte.build.ranks[id] === "trained"),
    ["diplomacy", "medicine", "nature", "religion", "stealth"],
  );

  // alternative ancestry boosts: two free boosts and no flaw; the standard set until the player picks otherwise
  const dwarfWith = (pick) =>
    make({
      fields: { level: 1 },
      picks: { ancestry: ["dwarf"], class: ["fighter"], ...(pick ? { ancestry_boosts: [pick] } : {}) },
      abilityChoices: {
        "ancestry_boosts/dwarf-boosts-standard/dwarf_free": ["str"],
        "ancestry_boosts/dwarf-boosts-alternative/dwarf_alternative": ["str", "dex"],
      },
    });
  const standardDwarf = dwarfWith();
  assert.deepEqual([standardDwarf.build.abilities.cha, standardDwarf.build.abilities.con], [-1, 1]);
  assert.equal(standardDwarf.build.abilities.str, 1);
  const alternativeDwarf = dwarfWith("dwarf-boosts-alternative");
  assert.deepEqual(
    ["str", "dex", "con", "wis", "cha"].map((id) => alternativeDwarf.build.abilities[id] ?? 0),
    [1, 1, 0, 0, 0],
  );

  // a druid's order trains its skill
  const storm = entryOf("advancement", "druid-01-order-storm");
  assert.deepEqual(storm.grants.trained.choose[0].from, ["acrobatics"]);
  const stormDruid = make({
    fields: { level: 1 },
    picks: { ancestry: ["human"], class: ["druid"], advancement: ["druid-01-order-storm"] },
    trainedChoices: { "advancement/druid-01-order-storm/druid_01_order_storm_acrobatics": ["acrobatics"] },
  });
  assert.equal(stormDruid.build.ranks.acrobatics, "trained");
  assert.ok(!entriesOf("advancement").some((each) => each.id === "druid-01-note-skill"));

  // a cloistered cleric's Domain Initiate comes with a 1-point focus pool (its own row counts it)
  assert.equal(derivedOf(clericAt(1, "cloistered")).get("focus_pool_max"), 1);
  assert.equal(derivedOf(clericAt(1, "warpriest")).get("focus_pool_max"), 0);

  // ── feats: slot counts, the four feat steps, offers and rows, on fixture feats ──
  // These fixtures go into a copy of the source and build there, so the tests don't depend on the real feat files.
  const fixtureFeats = {
    "ancestry-dwarf.json": [
      { id: "fx-dwarf-one", label: "Dwarf One", level: 1, type: "ancestry", ancestry: "dwarf", text: "A dwarf feat." },
      { id: "fx-dwarf-five", label: "Dwarf Five", level: 5, type: "ancestry", ancestry: "dwarf", text: "Later." },
      {
        id: "fx-dwarf-follow",
        label: "Dwarf Follow",
        level: 1,
        type: "ancestry",
        ancestry: "dwarf",
        prerequisites: { text: "Dwarf One", feat: "fx-dwarf-one" },
        text: "Needs Dwarf One.",
      },
    ],
    "ancestry-elf.json": [
      { id: "fx-elf-one", label: "Elf One", level: 1, type: "ancestry", ancestry: "elf", text: "An elf feat." },
    ],
    "ancestry-leshy.json": [
      {
        id: "fx-leaf-only",
        label: "Leaf Only",
        level: 1,
        type: "ancestry",
        ancestry: "leshy",
        prerequisites: { text: "Leaf Leshy heritage", ancestry: "leshy-leaf" },
        text: "Leaf leshies only.",
      },
    ],
    "versatile-changeling.json": [
      {
        id: "fx-changeling-one",
        label: "Changeling One",
        level: 1,
        type: "ancestry",
        ancestry: "changeling",
        text: "A changeling feat.",
      },
    ],
    "class-fighter.json": [
      {
        id: "fx-fighter-one",
        label: "Fighter One",
        level: 1,
        type: "class",
        class: "fighter",
        text: "A fighter feat.",
      },
      { id: "fx-fighter-two", label: "Fighter Two", level: 2, type: "class", class: "fighter", text: "Second." },
      { id: "fx-fighter-six", label: "Fighter Six", level: 6, type: "class", class: "fighter", text: "Later." },
      {
        id: "fx-fighter-skilled",
        label: "Fighter Skilled",
        level: 1,
        type: "class",
        class: "fighter",
        text: "Trains a skill.",
        grants: {
          trained: {
            choose: [
              { id: "fx_fighter_skilled_arcana", what: "skills", count: 1, from: ["arcana"], onDuplicate: "replace" },
            ],
          },
        },
      },
    ],
    "class-bard.json": [
      {
        id: "fx-bard-warrior",
        label: "Bard Warrior",
        level: 2,
        type: "class",
        class: "bard",
        prerequisites: { text: "warrior muse", subclass: { field: "bard_muse", is: "warrior" } },
        text: "For warrior muses.",
      },
      {
        id: "fx-bard-pair",
        label: "Bard Pair",
        level: 2,
        type: "class",
        class: "bard",
        prerequisites: {
          text: "warrior or maestro muse",
          subclass: { field: "bard_muse", is: ["warrior", "maestro"] },
        },
        text: "For two muses.",
      },
      {
        id: "fx-bard-either",
        label: "Bard Either",
        level: 2,
        type: "class",
        class: "bard",
        prerequisites: {
          text: "Bard Warrior or enigma muse",
          anyOf: { feat: "fx-bard-warrior", subclass: { field: "bard_muse", is: "enigma" } },
        },
        text: "A feat or a muse.",
      },
    ],
    "class-cleric.json": [
      {
        id: "fx-cleric-harm",
        label: "Cleric Harm",
        level: 2,
        type: "class",
        class: "cleric",
        prerequisites: { text: "harmful font", font: "harm" },
        text: "Harmful font only.",
      },
      {
        id: "fx-cleric-heal",
        label: "Cleric Heal",
        level: 2,
        type: "class",
        class: "cleric",
        prerequisites: { text: "healing font", font: "heal" },
        text: "Healing font only.",
      },
      {
        id: "fx-cleric-unholy",
        label: "Cleric Unholy",
        level: 2,
        type: "class",
        class: "cleric",
        prerequisites: { text: "unholy, harmful font", sanctification: "unholy", font: "harm" },
        text: "Unholy and harmful.",
      },
    ],
    "class-wizard.json": [
      {
        id: "fx-wizard-theory",
        label: "Wizard Theory",
        level: 2,
        type: "class",
        class: "wizard",
        prerequisites: {
          text: "unified magical theory",
          subclass: { field: "wizard_school", is: "unified-magical-theory" },
        },
        text: "Unified only.",
      },
      {
        id: "fx-wizard-thesis",
        label: "Wizard Thesis",
        level: 2,
        type: "class",
        class: "wizard",
        prerequisites: {
          text: "a long list of theses",
          subclass: { field: "wizard_thesis", is: ["staff-nexus", "improved-familiar-attunement"] },
        },
        text: "Two theses.",
      },
    ],
    "class-rogue.json": [
      { id: "fx-rogue-one", label: "Rogue One", level: 1, type: "class", class: "rogue", text: "A rogue feat." },
    ],
    "general.json": [
      { id: "fx-general-one", label: "General One", level: 1, type: "general", text: "A general feat." },
      {
        id: "fx-general-tough",
        label: "General Tough",
        level: 1,
        type: "general",
        prerequisites: { text: "Constitution +2", attribute: { id: "con", min: 2 } },
        text: "Needs Constitution +2.",
      },
      {
        id: "fx-general-follow",
        label: "General Follow",
        level: 1,
        type: "general",
        prerequisites: { text: "General One", feat: "fx-general-one" },
        text: "Needs General One.",
      },
    ],
    "skill.json": [
      {
        id: "fx-skill-trained",
        label: "Skill Trained",
        level: 1,
        type: "skill",
        skill: "athletics",
        traits: ["general", "skill"],
        prerequisites: { text: "trained in Athletics", skill: { id: "athletics", rank: "trained" } },
        text: "Needs trained Athletics.",
      },
      {
        id: "fx-skill-expert",
        label: "Skill Expert",
        level: 2,
        type: "skill",
        skill: "athletics",
        prerequisites: { text: "expert in Athletics", skill: { id: "athletics", rank: "expert" } },
        text: "Needs expert Athletics.",
      },
      { id: "fx-skill-again", label: "Skill Again", level: 1, type: "skill", repeatable: 3, text: "Take it again." },
    ],
  };
  const fixtureSource = await mkdtemp(join(temp, "feats-src-"));
  await cp(sourceDir, fixtureSource, { recursive: true });
  // the fixture classes leave out the sheet values the real kits fit on: no kits here
  await writeFile(join(fixtureSource, "items", "kits.json"), "[]");
  // only the fixtures: the real feat files must not change what the fixtures are offered
  await rm(join(fixtureSource, "feats"), { recursive: true, force: true });
  await mkdir(join(fixtureSource, "feats"));
  for (const [file, feats] of Object.entries(fixtureFeats)) {
    await writeFile(join(fixtureSource, "feats", file), JSON.stringify(feats));
  }
  // the backgrounds name real feats, which the fixtures leave out: each names a fixture skill feat instead
  const backgroundsFile = join(fixtureSource, "backgrounds.json");
  const fixtureBackgrounds = JSON.parse(await readFile(backgroundsFile, "utf8"));
  for (const background of fixtureBackgrounds.entries) background.feat = "fx-skill-again";
  await writeFile(backgroundsFile, JSON.stringify(fixtureBackgrounds));
  // likewise a muse or other subclass names a real class feat the fixtures leave out: drop the links, and the focus
  // spells (granted by real feats and picks) with the subclass picks' spell grants
  const classesFile = join(fixtureSource, "classes.json");
  const fixtureClasses = JSON.parse(await readFile(classesFile, "utf8"));
  for (const each of fixtureClasses.entries) {
    delete each.doctrineFeats;
    delete each.grantsFeats;
    for (const options of Object.values(each))
      if (Array.isArray(options))
        for (const option of options) {
          if (option?.feat !== undefined) delete option.feat;
          if (option?.spells !== undefined) delete option.spells;
        }
  }
  for (const file of await readdir(join(fixtureSource, "spells")))
    if (file.startsWith("focus-")) await writeFile(join(fixtureSource, "spells", file), "[]");
  await writeFile(classesFile, JSON.stringify(fixtureClasses, null, 2));
  const fx = await buildPackage({ sourceDir: fixtureSource, packageRoot: join(temp, "feats-out") });
  const entryOfIn = (pkg, catalog, id) => pkg.catalogs[catalog].entries.find((each) => each.id === id);
  const fxCatalogs = Object.fromEntries(Object.entries(fx.catalogs).map(([id, document]) => [id, document.entries]));
  const fxMake = (state) => applyBuilder(fx.ruleset, fxCatalogs, state);
  const fxDerived = (fields, extra = {}) =>
    evaluateSheet(fx.ruleset, { level: fields.level ?? 1, abilities: {}, ranks: {}, fields, ...extra }).derived;
  const featHero = ({ level = 1, ancestry = "dwarf", heritage, cls = "fighter", picks = {}, trained, boosts }) =>
    fxMake({
      fields: { level },
      picks: { ancestry: [ancestry], ...(heritage ? { heritage: [heritage] } : {}), class: [cls], ...picks },
      abilityChoices: boosts ?? {},
      trainedChoices: trained ?? {},
    });

  // the feats catalog is declared for the four steps
  assert.ok(built.ruleset.catalogs.some((catalog) => catalog.id === "feats"));
  // a feat file is checked like the others: reserved names, and a feat in the wrong file
  {
    const badFeats = await mkdtemp(join(temp, "bad-feats-"));
    await cp(fixtureSource, badFeats, { recursive: true });
    const general = join(badFeats, "feats", "general.json");
    const out = join(temp, "bad-feats-out");
    await writeFile(
      general,
      JSON.stringify([{ id: "x", label: "Pathfinder Pal", level: 1, type: "general", text: "x" }]),
    );
    await assert.rejects(
      () => buildPackage({ sourceDir: badFeats, packageRoot: out }),
      /Reserved name .* feats\/general/u,
    );
    await writeFile(general, JSON.stringify([{ id: "x", label: "X", level: 1, type: "skill", text: "x" }]));
    await assert.rejects(() => buildPackage({ sourceDir: badFeats, packageRoot: out }), /not this file's/u);
    await writeFile(general, "[]");
    // a class feat sits in its own class's file, and has no ancestry
    const wrongClass = join(badFeats, "feats", "class-fighter.json");
    const classFeat = { id: "x", label: "X", level: 1, type: "class", class: "rogue", text: "x" };
    await writeFile(wrongClass, JSON.stringify([classFeat]));
    await assert.rejects(() => buildPackage({ sourceDir: badFeats, packageRoot: out }), /not this file's/u);
    await writeFile(wrongClass, JSON.stringify([{ ...classFeat, class: "fighter", ancestry: "dwarf" }]));
    await assert.rejects(() => buildPackage({ sourceDir: badFeats, packageRoot: out }), /not this file's/u);
    await writeFile(wrongClass, JSON.stringify([{ ...classFeat, class: undefined }]));
    await assert.rejects(() => buildPackage({ sourceDir: badFeats, packageRoot: out }), /not this file's/u);
    await writeFile(wrongClass, "[]");
    await writeFile(general, JSON.stringify([{ ...classFeat, type: "general", class: "fighter" }]));
    await assert.rejects(() => buildPackage({ sourceDir: badFeats, packageRoot: out }), /not this file's/u);
    await writeFile(general, "[]");
    const heritagesPath = join(badFeats, "heritages.json");
    const heritagesText = await readFile(heritagesPath, "utf8");
    await writeFile(heritagesPath, heritagesText.replace('"featsOf": ["elf"]', '"featsOf": ["elves"]'));
    await assert.rejects(
      () => buildPackage({ sourceDir: badFeats, packageRoot: out }),
      /elf-blooded opens feats of unknown ancestry "elves"/u,
    );
  }

  // slot counts, from the class schedules
  const slots = (level, cls) => {
    const derived = fxDerived({ level, class: cls });
    return ["ancestry", "class", "skill", "general"].map((type) => derived.get(`slots_${type}_feats`));
  };
  assert.deepEqual(slots(10, "fighter"), [3, 6, 5, 2]);
  assert.equal(slots(10, "wizard")[1], 5);
  // the "Other" class has no class schedules: ancestry and general slots only
  assert.deepEqual(slots(10, "other"), [3, 0, 0, 2]);
  assert.deepEqual(slots(10, "rogue").slice(1, 3), [6, 10]);
  for (const cls of ["bard", "fighter", "rogue", "wizard"]) {
    const at20 = slots(20, cls);
    assert.deepEqual([at20[0], at20[3]], [5, 5], `${cls} at 20`);
  }
  // level 1 slots: the general and skill steps stay hidden at 0, the class step at every level
  assert.deepEqual(slots(1, "fighter"), [1, 1, 0, 0]);
  assert.equal(slots(1, "rogue")[2], 1);
  const level1 = featHero({});
  assert.ok(level1.visible.includes("ancestry_feats"));
  for (const id of ["skill_feats", "general_feats"]) assert.ok(!level1.visible.includes(id), id);
  // class step shown: sized by slots_class_feats (a 1st-level fighter has one, a wizard none until 2nd level)
  assert.ok(level1.visible.includes("class_feats"), "fighter at 1st level");
  assert.ok(featHero({ level: 2 }).visible.includes("class_feats"));
  assert.ok(!featHero({ cls: "wizard" }).visible.includes("class_feats"), "wizard at 1st level");
  assert.ok(featHero({ cls: "wizard", level: 2 }).visible.includes("class_feats"));
  assert.ok(!featHero({ cls: "other", level: 10 }).visible.includes("class_feats"), "class Other");
  const featSteps = new Map(fx.ruleset.sheet.builder.steps.map((step) => [step.id, step]));
  assert.deepEqual(featSteps.get("class_feats").when, { derived: "slots_class_feats" });
  assert.deepEqual(featSteps.get("class_feats").countFrom, { derived: "slots_class_feats" });
  assert.deepEqual(
    ["ancestry_feats", "class_feats", "skill_feats", "general_feats"].map((id) => featSteps.get(id).max),
    [5, 11, 20, 5],
  );

  // class step offers only the class's feats, none above the level
  assert.deepEqual(featHero({ level: 4 }).offers.class_feats, [
    "fx-fighter-one",
    "fx-fighter-skilled",
    "fx-fighter-two",
  ]);
  assert.deepEqual(featHero({ level: 4, cls: "rogue" }).offers.class_feats, ["fx-rogue-one"]);
  assert.ok(featHero({ level: 6 }).offers.class_feats.includes("fx-fighter-six"));
  assert.deepEqual(featHero({ level: 4, cls: "witch" }).offers.class_feats, []);
  assert.equal(fxDerived({ level: 4, class: "fighter" }).get("is_class_fighter"), 1);
  assert.equal(fxDerived({ level: 4, class: "rogue" }).get("is_class_fighter"), 0);
  assert.ok(
    !fx.ruleset.sheet.derived.some((each) => each.id === "is_class_other"),
    "only classes with feats or spells",
  );
  // class feat rows: source "Class feat", and the row's text opens with the level and class
  const classPicked = featHero({ level: 2, picks: { class_feats: ["fx-fighter-two"] } });
  const classRow = classPicked.build.rows.find((row) => row.values.name === "Fighter Two");
  assert.equal(classRow.values.source, "class_feat");
  const sourceColumn0 = fx.ruleset.sheet.lists
    .find((list) => list.id === "features")
    .columns.find((column) => column.id === "source");
  assert.equal(sourceColumn0.valueLabels.class_feat, "Class feat");
  assert.match(entryOfIn(fx, "feats", "fx-fighter-two").summary, /^2nd-level Fighter feat\./u);
  assert.deepEqual(entryOfIn(fx, "feats", "fx-fighter-two").filters, { type: "class", level: 2 });
  // replacementFrom default: a trained grant that replaces a duplicate gets the skill list from the generator
  const skilledChoice = entryOfIn(fx, "feats", "fx-fighter-skilled").grants.trained.choose[0];
  assert.equal(skilledChoice.onDuplicate, "replace");
  assert.deepEqual(
    skilledChoice.replacementFrom,
    fx.ruleset.sheet.skills.map((each) => each.id).filter((id) => id !== "perception"),
  );

  // a subclass prerequisite gates the offer, both ways
  const bardOffers = (muse) =>
    featHero({
      level: 2,
      cls: "bard",
      picks: { advancement: muse ? [`bard-01-muse-${muse}`] : [] },
    }).offers.class_feats;
  assert.deepEqual(bardOffers("warrior"), ["fx-bard-pair", "fx-bard-warrior"]);
  assert.deepEqual(bardOffers("maestro"), ["fx-bard-pair"]);
  assert.deepEqual(bardOffers("enigma"), ["fx-bard-either"], "enigma: not warrior, not the pair");
  assert.deepEqual(bardOffers("polymath"), []);
  assert.deepEqual(bardOffers(), [], "no muse chosen");
  // a feat or a subclass: the muse alone, and the feat alone, both pass
  const eitherEntry = entryOfIn(fx, "feats", "fx-bard-either");
  assert.ok(eitherEntry.offeredWhen.derived);
  assert.equal(fxDerived({ level: 2, class: "bard", bard_muse: "enigma" }).get(eitherEntry.offeredWhen.derived), 1);
  assert.equal(fxDerived({ level: 2, class: "bard", bard_muse: "polymath" }).get(eitherEntry.offeredWhen.derived), 0);
  assert.equal(
    fxDerived({ level: 2, class: "bard", bard_muse: "polymath", feat_fx_bard_warrior: 1 }).get(
      eitherEntry.offeredWhen.derived,
    ),
    1,
  );
  // the subclass flag is one value per field and value set, shared by the entries that ask for it
  assert.equal(
    fx.ruleset.sheet.derived.filter((each) => each.op === "enumTable" && each.from?.field === "bard_muse").length,
    3,
    "warrior, warrior or maestro, enigma",
  );
  // a font gates the offer, both ways
  const clericOffers = (fields) =>
    fxMake({ fields: { level: 2, ...fields }, picks: { ancestry: ["human"], class: ["cleric"] } }).offers.class_feats;
  assert.deepEqual(clericOffers({ divine_font: "harm" }), ["fx-cleric-harm"]);
  assert.deepEqual(clericOffers({ divine_font: "heal" }), ["fx-cleric-heal"]);
  assert.deepEqual(clericOffers({ divine_font: "harm", sanctification: "unholy" }), [
    "fx-cleric-harm",
    "fx-cleric-unholy",
  ]);
  assert.deepEqual(clericOffers({ divine_font: "heal", sanctification: "unholy" }), ["fx-cleric-heal"]);
  assert.deepEqual(clericOffers({ divine_font: "harm", sanctification: "holy" }), ["fx-cleric-harm"]);
  // a value list too long for a derived id is named by its places in the field
  const wizardOffers = (picks) =>
    featHero({ level: 2, cls: "wizard", picks: { advancement: picks } }).offers.class_feats;
  assert.deepEqual(wizardOffers(["wizard-01-school-unified-magical-theory"]), ["fx-wizard-theory"]);
  assert.deepEqual(wizardOffers(["wizard-01-school-mentalism"]), []);
  assert.deepEqual(wizardOffers(["wizard-01-thesis-staff-nexus"]), ["fx-wizard-thesis"]);
  assert.deepEqual(wizardOffers(["wizard-01-thesis-improved-familiar-attunement"]), ["fx-wizard-thesis"]);
  assert.deepEqual(wizardOffers(["wizard-01-thesis-spell-blending"]), []);
  for (const each of fx.ruleset.sheet.derived) assert.ok(each.id.length <= 40, `${each.id} is over 40 characters`);
  // bad subclass, font and sanctification prerequisites, and a subclass link to a feat that is not the class's
  {
    const badSubclass = await mkdtemp(join(temp, "bad-subclass-"));
    await cp(fixtureSource, badSubclass, { recursive: true });
    const out = join(temp, "bad-subclass-out");
    const bardFile = join(badSubclass, "feats", "class-bard.json");
    const bardFeats = JSON.parse(await readFile(bardFile, "utf8"));
    const withNeeds = (needs) => JSON.stringify([{ ...bardFeats[0], prerequisites: { text: "x", ...needs } }]);
    for (const needs of [
      { subclass: { field: "bard_muse", is: "bagpiper" } },
      { subclass: { field: "bard_muse", is: "none" } },
      { subclass: { field: "class", is: "bard" } },
      { subclass: { field: "bard_muse", is: [] } },
      { font: "both" },
      { sanctification: "none" },
      { anyOf: { feat: "fx-bard-pair", subclass: { field: "bard_muse", is: "x" } } },
    ]) {
      await writeFile(bardFile, withNeeds(needs));
      await assert.rejects(
        () => buildPackage({ sourceDir: badSubclass, packageRoot: out }),
        /subclass|font is|sanctification is/u,
        JSON.stringify(needs),
      );
    }
    await writeFile(bardFile, JSON.stringify(bardFeats));
    // a pick's feat must be a class feat of its class: another class's feat, and an unknown one, throw
    const classesFile = join(badSubclass, "classes.json");
    const classesText = await readFile(classesFile, "utf8");
    const withLink = (feat) =>
      classesText.replace('"id": "warrior",', `"id": "warrior", "feat": ${JSON.stringify(feat)},`);
    assert.notEqual(withLink("x"), classesText);
    for (const feat of ["fx-fighter-one", "nope"]) {
      await writeFile(classesFile, withLink(feat));
      await assert.rejects(
        () => buildPackage({ sourceDir: badSubclass, packageRoot: out }),
        /bard muses "warrior" names ".*", which is not a class feat of bard/u,
      );
    }
    // a real link grants that feat's entry
    await writeFile(classesFile, withLink("fx-bard-warrior"));
    const linked = await buildPackage({ sourceDir: badSubclass, packageRoot: out });
    assert.deepEqual(entryOfIn(linked, "advancement", "bard-01-muse-warrior").grants.entries, {
      add: [{ catalog: "feats", ids: ["fx-bard-warrior"] }],
    });
    assert.equal(entryOfIn(linked, "advancement", "bard-01-muse-maestro").grants.entries, undefined);
  }

  // upTo level: a 4th-level dwarf isn't offered a 5th-level feat, a 5th-level one is
  assert.ok(!featHero({ level: 4 }).offers.ancestry_feats.includes("fx-dwarf-five"));
  assert.ok(featHero({ level: 5 }).offers.ancestry_feats.includes("fx-dwarf-five"));

  // ancestry feats: a dwarf is offered dwarf feats only
  assert.deepEqual(featHero({ heritage: "dwarf-rock" }).offers.ancestry_feats, ["fx-dwarf-one"]);
  // versatile heritage feats: a changeling dwarf gets both sets, an elf with its own heritage no changeling feats
  assert.deepEqual(featHero({ heritage: "changeling" }).offers.ancestry_feats, ["fx-changeling-one", "fx-dwarf-one"]);
  assert.deepEqual(featHero({ ancestry: "elf", heritage: "elf-woodland" }).offers.ancestry_feats, ["fx-elf-one"]);
  // an elf-blooded human may take elf feats
  assert.deepEqual(featHero({ ancestry: "human", heritage: "elf-blooded" }).offers.ancestry_feats, ["fx-elf-one"]);
  // a heritage prerequisite: only a leaf leshy
  assert.deepEqual(featHero({ ancestry: "leshy", heritage: "leshy-leaf" }).offers.ancestry_feats, ["fx-leaf-only"]);
  assert.deepEqual(featHero({ ancestry: "leshy", heritage: "leshy-root" }).offers.ancestry_feats, []);

  // the general step offers general and skill feats, the skill step only skill feats
  const athlete = { "class/fighter/fighter_skill": ["athletics"] };
  const fighter3 = featHero({ level: 3, trained: athlete });
  // (a repeatable feat shows its first copy only until that one is held)
  assert.deepEqual(fighter3.offers.general_feats, ["fx-general-one", "fx-skill-again", "fx-skill-trained"]);
  assert.deepEqual(fighter3.offers.skill_feats, ["fx-skill-again", "fx-skill-trained"]);

  // prerequisites gate the offer: a skill rank, an attribute, another feat
  assert.ok(!featHero({ level: 2 }).offers.skill_feats.includes("fx-skill-trained"), "untrained Athletics");
  assert.ok(featHero({ level: 2, trained: athlete }).offers.skill_feats.includes("fx-skill-trained"));
  assert.ok(!fighter3.offers.skill_feats.includes("fx-skill-expert"), "trained is not expert");
  const expertAthlete = featHero({
    level: 3,
    picks: { advancement: ["skill-increase-03-expert"] },
    trained: { ...athlete, "advancement/skill-increase-03-expert/skill_increase_03_expert": ["athletics"] },
  });
  assert.equal(expertAthlete.build.ranks.athletics, "expert");
  assert.ok(expertAthlete.offers.skill_feats.includes("fx-skill-expert"));
  assert.ok(!fighter3.offers.general_feats.includes("fx-general-tough"), "Constitution +1");
  const toughDwarf = featHero({ level: 3, boosts: { "advancement/boosts-01/boosts_01": ["con"] } });
  assert.equal(toughDwarf.build.abilities.con, 2);
  assert.ok(toughDwarf.offers.general_feats.includes("fx-general-tough"));
  const generalFirst = featHero({ level: 3, picks: { general_feats: ["fx-general-one"] } });
  assert.ok(generalFirst.offers.general_feats.includes("fx-general-follow"));
  assert.ok(!featHero({ level: 3 }).offers.general_feats.includes("fx-general-follow"), "General One not taken");
  // an ancestry feat with a feat prerequisite needs both
  assert.ok(!featHero({}).offers.ancestry_feats.includes("fx-dwarf-follow"));
  const dwarfFollow = featHero({ level: 5, picks: { ancestry_feats: ["fx-dwarf-one", "fx-dwarf-follow"] } });
  assert.ok(dwarfFollow.offers.ancestry_feats.includes("fx-dwarf-follow"));
  assert.ok(dwarfFollow.build.rows.some((row) => row.values.name === "Dwarf Follow"));
  // a prerequisite feat unpicked, or dropped by a lower level, clears its field: the feat needing it goes too
  // (the Engine's applyRulesetBuilder deletes a builder-written field once no pick grants it)
  const unpicked = featHero({ level: 3, picks: { general_feats: ["fx-general-follow"] } });
  assert.equal(unpicked.build.fields.feat_fx_general_one, undefined);
  assert.ok(!unpicked.offers.general_feats.includes("fx-general-follow"));
  assert.ok(!unpicked.build.rows.some((row) => row.values.name === "General Follow"));
  const dwarfNames = (made) =>
    made.build.rows.filter((row) => /^Dwarf/u.test(row.values.name)).map((row) => row.values.name);
  for (const order of [
    ["fx-dwarf-one", "fx-dwarf-follow"],
    ["fx-dwarf-follow", "fx-dwarf-one"],
  ]) {
    // the Engine's answer (checked against its applyRulesetBuilder): in one slot the feat already held stays,
    assert.deepEqual(dwarfNames(featHero({ level: 1, picks: { ancestry_feats: order } })), ["Dwarf One"], order.join());
    // and with two slots both are held, whichever order they were stored in (row order aside)
    assert.deepEqual(
      dwarfNames(featHero({ level: 5, picks: { ancestry_feats: order } })).sort(),
      ["Dwarf Follow", "Dwarf One"],
      order.join(),
    );
  }
  assert.equal(
    featHero({ level: 1, picks: { ancestry_feats: ["fx-dwarf-follow"] } }).build.fields.feat_fx_dwarf_one,
    undefined,
  );
  assert.deepEqual(dwarfNames(featHero({ level: 1, picks: { ancestry_feats: ["fx-dwarf-follow"] } })), []);
  const followWhen = entryOfIn(fx, "feats", "fx-dwarf-follow").offeredWhen;
  const offerFor = (fields) => fxDerived({ ancestry: "Elf", ...fields }).get(followWhen.derived);
  assert.equal(offerFor({ feat_fx_dwarf_one: 1 }), 0, "an elf holding Dwarf One");
  assert.equal(offerFor({ ancestry: "Dwarf" }), 0, "a dwarf without Dwarf One");
  assert.equal(offerFor({ ancestry: "Dwarf", feat_fx_dwarf_one: 1 }), 1);

  // repeatable feats: numbered copies the builder can pick together, their rows numbered too
  const again = featHero({
    level: 6,
    picks: { skill_feats: ["fx-skill-again", "fx-skill-again-2", "fx-skill-again-3"] },
  });
  assert.deepEqual(
    again.build.rows
      .filter((row) => row.list === "features" && /^Skill Again/u.test(row.values.name))
      .map((row) => row.values.name),
    ["Skill Again", "Skill Again (2)", "Skill Again (3)"],
  );

  // each copy is offered once the one before is held
  const againCopies = (made) => made.offers.skill_feats.filter((id) => id.startsWith("fx-skill-again"));
  assert.deepEqual(againCopies(again), ["fx-skill-again", "fx-skill-again-2", "fx-skill-again-3"]);
  assert.deepEqual(
    againCopies(featHero({ level: 6, picks: { skill_feats: ["fx-skill-again", "fx-skill-again-2"] } })),
    ["fx-skill-again", "fx-skill-again-2", "fx-skill-again-3"],
  );
  assert.deepEqual(againCopies(featHero({ level: 6, picks: { skill_feats: ["fx-skill-again"] } })), [
    "fx-skill-again",
    "fx-skill-again-2",
  ]);
  // a copy picked without the one before it writes no row
  assert.deepEqual(
    featHero({ level: 6, picks: { skill_feats: ["fx-skill-again-3"] } }).build.rows.filter((row) =>
      /^Skill Again/u.test(row.values.name),
    ),
    [],
  );

  // feat rows: name, source and text
  const featRow = (made, name) => made.build.rows.find((row) => row.list === "features" && row.values.name === name);
  assert.deepEqual(featRow(featHero({ picks: { ancestry_feats: ["fx-dwarf-one"] } }), "Dwarf One").values, {
    name: "Dwarf One",
    source: "ancestry_feat",
    text: "A dwarf feat.",
  });
  assert.equal(featRow(generalFirst, "General One").values.source, "general_feat");
  assert.equal(featRow(again, "Skill Again").values.source, "skill_feat");
  const sourceColumn = fx.ruleset.sheet.lists
    .find((list) => list.id === "features")
    .columns.find((column) => column.id === "source");
  assert.deepEqual(
    ["ancestry_feat", "skill_feat", "general_feat"].map((id) => sourceColumn.valueLabels[id]),
    ["Ancestry feat", "Skill feat", "General feat"],
  );
  // the prerequisites are written in the text too, enforced or not
  assert.match(
    entryOfIn(fx, "feats", "fx-skill-expert").rows[0].values.text,
    /^Prerequisites: expert in Athletics\. /u,
  );
  // Adopted Ancestry's field opens that ancestry's feats, as the ancestry itself does
  assert.equal(fxDerived({ ancestry: "Human", adopted_ancestry: "Elf" }).get("is_elf"), 1);
  assert.equal(fxDerived({ ancestry: "Human" }).get("is_elf"), 0);
  assert.deepEqual(
    fxMake({ fields: { level: 1, adopted_ancestry: "Elf" }, picks: { ancestry: ["human"], class: ["fighter"] } }).offers
      .ancestry_feats,
    ["fx-elf-one"],
  );

  // ── general feats and the feat mechanics ──
  {
    // the inventory's 20 general feats, by level and name
    const generalSource = JSON.parse(await readFile(join(sourceDir, "feats", "general.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    const listed = [
      ...inventory
        .split("## general.json")[1]
        .split("\n## ")[0]
        .matchAll(/- Level (\d+) \(\d+\): (.*)/gu),
    ]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${name}`))
      .sort();
    assert.equal(listed.length, 20);
    assert.deepEqual(generalSource.map((feat) => `${feat.level} ${feat.label}`).sort(), listed);

    const hero = ({ level = 3, cls = "fighter", picks = {}, boosts = {}, trained = {} }) =>
      make({
        fields: { level },
        picks: { ancestry: ["human"], class: [cls], ...picks },
        abilityChoices: boosts,
        trainedChoices: trained,
      });
    const general = (level, cls, ids, extra = {}) => hero({ level, cls, picks: { general_feats: ids, ...extra } });
    const offered = (made, prefix) => made.offers.general_feats.filter((id) => id.startsWith(prefix));
    // a row's scaled rank (the Engine rewrites the column when the level changes): the last step the level reaches
    const rankAtLevel = (entryId, level) =>
      entryOf("feats", entryId)
        .rows.find((row) => row.scaled)
        .scaled.rank.texts.filter(([from]) => from <= level)
        .at(-1)[1];
    const trainingRows = (made, name) =>
      made.build.rows.filter((row) => row.list === "training" && row.values.name === name);
    const hasRow = (made, name, rank) =>
      made.build.rows.some((row) => row.list === "training" && row.values.name === name && row.values.rank === rank);

    // Fleet: Speed 5 feet faster
    assert.equal(derivedOf(hero({})).get("speed_total"), 25);
    assert.equal(derivedOf(general(3, "fighter", ["fleet"])).get("speed_total"), 30);

    // Toughness: maximum hit points up by the level
    for (const level of [3, 10]) {
      const gained = derivedOf(general(level, "fighter", ["toughness"])).get("hp_max");
      assert.equal(gained - derivedOf(hero({ level })).get("hp_max"), level, `Toughness at ${level}`);
    }

    // Fast Recovery (Constitution +2): twice the night's rest healing
    const hardy = {
      "ancestry_boosts/human-boosts-standard/human_free": ["con", "str"],
      "advancement/boosts-01/boosts_01": ["con", "str", "dex", "wis"],
    };
    assert.ok(!hero({}).offers.general_feats.includes("fast-recovery"), "Constitution +0");
    const recovering = hero({ boosts: hardy, picks: { general_feats: ["fast-recovery"] } });
    assert.equal(recovering.build.abilities.con, 2);
    assert.equal(derivedOf(recovering).get("rest_hp"), 2 * derivedOf(hero({ boosts: hardy })).get("rest_hp"));

    // Untrained Improvisation: an untrained skill adds the level less 2, less 1 from 5th, all of it from 7th
    const plain = checksOf(hero({ level: 7 }));
    assert.equal(plain.get("occultism"), 0);
    const improvised = (level) => checksOf(general(level, "fighter", ["untrained-improvisation"]));
    assert.deepEqual(
      [3, 5, 7].map((level) => improvised(level).get("occultism")),
      [1, 4, 7],
    );
    // a trained skill that would take the bonus untrained does not take it trained
    const schooledIn = { "class/fighter/fighter_skills": ["occultism", "medicine", "survival"] };
    const trainedOccultism = (ids) => checksOf(hero({ level: 7, picks: { general_feats: ids }, trained: schooledIn }));
    assert.equal(trainedOccultism([]).get("occultism"), 9);
    assert.equal(trainedOccultism(["untrained-improvisation"]).get("occultism"), 9, "a trained check is unchanged");

    // Skill Training (Intelligence +1): trains the skill chosen
    const clever = { "ancestry_boosts/human-boosts-standard/human_free": ["int", "str"] };
    assert.ok(!hero({ level: 2 }).offers.skill_feats.includes("skill-training"), "Intelligence +0");
    const schooled = hero({
      level: 2,
      boosts: clever,
      picks: { skill_feats: ["skill-training"] },
      trained: { "skill_feats/skill-training/skill_training": ["arcana"] },
    });
    assert.equal(schooled.build.ranks.arcana, "trained");
    // each copy asks its own choice: the Engine refuses a choice id used twice
    assert.equal(entryOf("feats", "skill-training-2").grants.trained.choose[0].id, "skill_training_2");
    const twice = hero({
      level: 4,
      boosts: clever,
      picks: { skill_feats: ["skill-training", "skill-training-2"] },
      trained: {
        "skill_feats/skill-training/skill_training": ["arcana"],
        "skill_feats/skill-training-2/skill_training_2": ["arcana", "nature"],
      },
    });
    assert.deepEqual([twice.build.ranks.arcana, twice.build.ranks.nature], ["trained", "trained"]);
    // the picker shows one copy at a time: the first, then the next once that one is held
    const copiesOf = (made) => made.offers.skill_feats.filter((id) => id.startsWith("skill-training"));
    assert.deepEqual(copiesOf(hero({ level: 4, boosts: clever })), ["skill-training"]);
    assert.deepEqual(copiesOf(schooled), ["skill-training", "skill-training-2"]);
    assert.deepEqual(copiesOf(twice), ["skill-training", "skill-training-2", "skill-training-3"]);
    // a chain of copies settles one link a pass: six copies at 12th level all hold, each with its own skill
    const sixSkills = ["arcana", "nature", "occultism", "religion", "society", "stealth"];
    const sixCopies = sixSkills.map((_, index) => (index === 0 ? "skill-training" : `skill-training-${index + 1}`));
    const sixfold = hero({
      level: 12,
      boosts: clever,
      picks: { skill_feats: sixCopies },
      trained: Object.fromEntries(
        sixCopies.map((id, index) => [
          `skill_feats/${id}/${id.replaceAll("-", "_")}`,
          index === 0 ? [sixSkills[0]] : sixSkills.slice(0, index + 1),
        ]),
      ),
    });
    assert.deepEqual(
      sixSkills.map((id) => sixfold.build.ranks[id]),
      sixSkills.map(() => "trained"),
    );

    // Armor Proficiency: the next armor type the character lacks, and expert in it from 13th level
    assert.deepEqual(offered(general(3, "wizard", []), "armor-proficiency"), ["armor-proficiency-light"]);
    const lightWizard = general(7, "wizard", ["armor-proficiency-light"]);
    assert.ok(hasRow(lightWizard, "Light armor", "trained"));
    assert.deepEqual(offered(lightWizard, "armor-proficiency"), [
      "armor-proficiency-light",
      "armor-proficiency-medium",
    ]);
    assert.ok(
      offered(
        general(11, "wizard", ["armor-proficiency-light", "armor-proficiency-medium"]),
        "armor-proficiency",
      ).includes("armor-proficiency-heavy"),
    );
    assert.deepEqual(offered(hero({ cls: "rogue" }), "armor-proficiency"), ["armor-proficiency-medium"]);
    assert.deepEqual(offered(hero({}), "armor-proficiency"), [], "a fighter has all three");
    assert.deepEqual(
      offered(general(3, "cleric", [], { advancement: ["cleric-01-doctrine-warpriest"] }), "armor-proficiency"),
      ["armor-proficiency-heavy"],
    );
    // one row, whose rank the sheet raises at 13th level
    assert.equal(trainingRows(general(13, "wizard", ["armor-proficiency-light"]), "Light armor").length, 1);
    assert.deepEqual(
      [12, 13].map((level) => rankAtLevel("armor-proficiency-light", level)),
      ["trained", "expert"],
    );
    assert.equal(entryOf("feats", "armor-proficiency-light-at-13"), undefined);

    // Weapon Proficiency: martial weapons first, then an advanced weapon each time; expert from 11th level
    assert.deepEqual(offered(general(3, "wizard", []), "weapon-proficiency"), ["weapon-proficiency-martial"]);
    const martialWizard = general(7, "wizard", ["weapon-proficiency-martial"]);
    assert.ok(hasRow(martialWizard, "Martial weapons", "trained"));
    const advanced = ["weapon-proficiency-advanced", "weapon-proficiency-advanced-2", "weapon-proficiency-advanced-3"];
    assert.deepEqual(offered(martialWizard, "weapon-proficiency"), [advanced[0], "weapon-proficiency-martial"]);
    assert.deepEqual(offered(hero({ cls: "rogue" }), "weapon-proficiency"), [advanced[0]]);
    // the next advanced weapon once the one before is held
    assert.deepEqual(offered(general(7, "rogue", [advanced[0]]), "weapon-proficiency"), advanced.slice(0, 2));
    assert.equal(trainingRows(general(11, "wizard", ["weapon-proficiency-martial"]), "Martial weapons").length, 1);
    assert.deepEqual(
      [10, 11].map((level) => rankAtLevel("weapon-proficiency-martial", level)),
      ["trained", "expert"],
    );
    assert.deepEqual(
      [10, 11].map((level) => rankAtLevel("weapon-proficiency-advanced-2", level)),
      ["trained", "expert"],
    );

    // Canny Acumen: the chosen save or Perception is expert, and master from 17th level
    const canny = (level) => general(level, "wizard", ["canny-acumen-perception"]).build.ranks.perception;
    assert.equal(hero({ cls: "wizard" }).build.ranks.perception, "trained");
    assert.deepEqual([3, 16, 17].map(canny), ["expert", "expert", "master"]);
    assert.equal(general(3, "fighter", ["canny-acumen-will"]).build.ranks.will, "expert");
    // one choice only: the later pick counts
    const both = general(7, "wizard", ["canny-acumen-fortitude", "canny-acumen-perception"]);
    assert.deepEqual([both.build.ranks.fortitude, both.build.ranks.perception], ["trained", "expert"]);

    // Adopted Ancestry: one ancestry, written where the ancestry feats read it
    assert.equal(general(3, "fighter", ["adopted-ancestry-elf"]).build.fields.adopted_ancestry, "Elf");
    assert.equal(entryOf("feats", "adopted-ancestry-elf").exclusive, "adopted_ancestry");
    // ... and the ancestry-feat step then offers that ancestry's feats (elf fixtures: the real file may be empty)
    {
      const adoptedSource = await mkdtemp(join(temp, "adopted-src-"));
      await cp(sourceDir, adoptedSource, { recursive: true });
      // the real ancestry feats would be offered too; only the fixture elf feat should be
      for (const ancestry of ["dwarf", "elf", "gnome", "goblin", "halfling", "human", "leshy", "orc"])
        await writeFile(join(adoptedSource, "feats", `ancestry-${ancestry}.json`), "[]");
      await writeFile(
        join(adoptedSource, "feats", "ancestry-elf.json"),
        JSON.stringify([
          { id: "fx-adopt-elf", label: "Adopt Elf", level: 1, type: "ancestry", ancestry: "elf", text: "An elf feat." },
        ]),
      );
      const adopted = await buildPackage({ sourceDir: adoptedSource, packageRoot: join(temp, "adopted-out") });
      const adoptedCatalogs = Object.fromEntries(
        Object.entries(adopted.catalogs).map(([id, document]) => [id, document.entries]),
      );
      const adoptedHero = (general) =>
        applyBuilder(adopted.ruleset, adoptedCatalogs, {
          fields: { level: 3 },
          picks: { ancestry: ["human"], class: ["fighter"], general_feats: general },
          abilityChoices: {},
          trainedChoices: {},
        });
      assert.deepEqual(adoptedHero([]).offers.ancestry_feats, []);
      assert.deepEqual(adoptedHero(["adopted-ancestry-elf"]).offers.ancestry_feats, ["fx-adopt-elf"]);
      assert.deepEqual(adoptedHero(["adopted-ancestry-dwarf"]).offers.ancestry_feats, []);
    }

    // text only: no grants (Shield Block only sets the flag Channeling Block reads)
    for (const id of ["ancestral-paragon", "diehard", "incredible-initiative", "pet"]) {
      assert.equal(entryOf("feats", id).grants, undefined, id);
    }
    assert.deepEqual(entryOf("feats", "shield-block").grants, { sets: { feat_shield_block: 1 } });
  }

  // ── level 1 skill feats ──
  {
    const skillSource = JSON.parse(await readFile(join(sourceDir, "feats", "skill.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // every skill feat of the inventory is written, by name and level: 53 + 21 + 18 + 14 = 106
    const listedByLevel = Object.fromEntries(
      [
        ...inventory
          .split("## skill.json")[1]
          .split("\n## ")[0]
          .matchAll(/- Level (\d+) \((\d+)\): (.*)/gu),
      ].map(([, level, count, names]) => [Number(level), { count: Number(count), names: names.split(", ").sort() }]),
    );
    assert.deepEqual(
      Object.entries(listedByLevel).map(([level, { count }]) => [Number(level), count]),
      [
        [1, 53],
        [2, 21],
        [7, 18],
        [15, 14],
      ],
    );
    for (const [level, { names }] of Object.entries(listedByLevel)) {
      assert.deepEqual(
        skillSource
          .filter((feat) => feat.level === Number(level))
          .map((feat) => feat.label)
          .sort(),
        names,
        `level ${level} skill feats`,
      );
    }
    assert.equal(skillSource.length, 106);

    const hero = ({ level = 3, picks = {}, trained = {} }) =>
      make({
        fields: { level },
        picks: { ancestry: ["human"], class: ["fighter"], ...picks },
        abilityChoices: {},
        trainedChoices: trained,
      });
    const skilled = (level, ids, trained = {}, picks = {}) =>
      hero({ level, picks: { skill_feats: ids, ...picks }, trained });
    const rankAtLevel = (entryId, level) =>
      entryOf("feats", entryId)
        .rows.find((row) => row.scaled)
        .scaled.rank.texts.filter(([from]) => from <= level)
        .at(-1)[1];
    const rowsOf = (made, list) => made.build.rows.filter((row) => row.list === list);
    const ranksOf = (made) => rowsOf(made, "lore").map((row) => row.values.rank);
    const offeredSkill = (made, prefix) => made.offers.skill_feats.filter((id) => id.startsWith(prefix));
    const athlete = { "class/fighter/fighter_skill": ["athletics"] };
    // prerequisites the sheet can read: a single trained skill gates the offer
    assert.ok(!offeredSkill(hero({ level: 2 }), "titan-wrestler").length, "Athletics untrained");
    assert.deepEqual(offeredSkill(hero({ level: 2, trained: athlete }), "titan-wrestler"), ["titan-wrestler"]);
    assert.ok(!offeredSkill(hero({ level: 2, trained: athlete }), "cat-fall").length, "Acrobatics untrained");
    // a prerequisite naming several skills is text only: offered to anyone
    assert.deepEqual(offeredSkill(hero({ level: 2 }), "quick-identification"), ["quick-identification"]);
    assert.match(
      entryOf("feats", "quick-identification").rows[0].values.text,
      /^Prerequisites: trained in Arcana, Nature/u,
    );

    // Additional Lore: one Lore row per copy, its rank raised by the sheet at 3rd, 7th and 15th level
    assert.deepEqual(ranksOf(skilled(2, ["additional-lore"])), ["trained"]);
    assert.deepEqual(ranksOf(skilled(15, ["additional-lore"])), ["trained"], "the builder writes one row");
    assert.deepEqual(
      [2, 3, 6, 7, 14, 15].map((level) => rankAtLevel("additional-lore", level)),
      ["trained", "expert", "expert", "master", "master", "legendary"],
    );
    assert.equal(entryOf("feats", "additional-lore-at-3"), undefined, "no later entries");
    // copies come one at a time, each with its own Lore
    assert.deepEqual(offeredSkill(skilled(4, ["additional-lore"]), "additional-lore"), [
      "additional-lore",
      "additional-lore-2",
    ]);
    assert.equal(ranksOf(skilled(4, ["additional-lore", "additional-lore-2"])).length, 2);

    // Multilingual: two languages, one more at master Society (from 7th) and another at legendary (15th)
    const society = {
      "class/fighter/fighter_skills": ["society", "intimidation", "survival"],
      "advancement/skill-increase-03-expert/skill_increase_03_expert": ["society"],
      "advancement/skill-increase-07-master/skill_increase_07_master": ["society"],
    };
    const known = (made) => rowsOf(made, "languages").length;
    const base = known(hero({ level: 4, trained: society }));
    assert.ok(!offeredSkill(hero({ level: 4 }), "multilingual").length, "Society untrained");
    assert.equal(known(skilled(4, ["multilingual"], society, { advancement: ["skill-increase-03-expert"] })) - base, 2);
    const master = skilled(7, ["multilingual"], society, {
      advancement: ["skill-increase-03-expert", "skill-increase-07-master"],
    });
    assert.equal(master.build.ranks.society, "master");
    assert.equal(
      known(master) -
        known(
          hero({
            level: 7,
            trained: society,
            picks: { advancement: ["skill-increase-03-expert", "skill-increase-07-master"] },
          }),
        ),
      3,
    );
    // at 7th level but only expert in Society: no third language
    const expert = skilled(7, ["multilingual"], society, { advancement: ["skill-increase-03-expert"] });
    assert.equal(expert.build.ranks.society, "expert");
    assert.equal(
      known(expert) - known(hero({ level: 7, trained: society, picks: { advancement: ["skill-increase-03-expert"] } })),
      2,
    );

    // Sign Language adds its row
    assert.ok(
      rowsOf(
        skilled(2, ["sign-language"], { "class/fighter/fighter_skills": ["society", "athletics", "survival"] }),
        "languages",
      ).some((row) => /^Sign language/u.test(row.values.name)),
    );

    // a feat with a choice: one entry per option, the choice in the row's name, one option held at a time
    const specialties = skillSource.find((feat) => feat.id === "specialty-crafting").options;
    assert.equal(specialties.length, 12);
    assert.equal(entryOf("feats", "specialty-crafting-pottery").exclusive, "specialty_crafting");
    assert.equal(entryOf("feats", "specialty-crafting-pottery").rows[0].values.name, "Specialty Crafting (Pottery)");
    // repeatable choices: each terrain once
    assert.equal(skillSource.find((feat) => feat.id === "terrain-expertise").repeatable, 9);
    assert.equal(entryOf("feats", "terrain-expertise-desert").exclusive, undefined);
    assert.equal(skillSource.find((feat) => feat.id === "terrain-stalker").options.length, 3);
    // Assurance: one option per skill, offered while the character is trained in it, the skill in the row's name;
    // and a Lore option, always offered, whose Lore the player notes, in four numbered copies
    assert.equal(skillSource.find((feat) => feat.id === "assurance").repeatable, 20);
    assert.ok(entryOf("feats", "assurance-lore-4"));
    assert.deepEqual(
      offeredSkill(skilled(4, ["assurance-lore"], athlete), "assurance-lore"),
      ["assurance-lore", "assurance-lore-2"],
      "the next Lore copy once the first is held",
    );
    assert.deepEqual(offeredSkill(hero({ level: 2, trained: athlete }), "assurance").sort(), [
      "assurance-athletics",
      "assurance-lore",
    ]);
    const assured = skilled(2, ["assurance-athletics"], athlete);
    assert.ok(assured.build.rows.some((row) => row.values.name === "Assurance (Athletics)"));
    assert.deepEqual(
      offeredSkill(
        hero({ level: 2, trained: { "class/fighter/fighter_skills": ["society", "stealth", "survival"], ...athlete } }),
        "assurance",
      ).sort(),
      ["assurance-athletics", "assurance-lore", "assurance-society", "assurance-stealth", "assurance-survival"],
    );
    assert.equal(entryOf("feats", "assurance-athletics").exclusive, undefined);

    // level 2 and up: a single-skill rank prerequisite gates the offer at that rank
    const raised = ["skill-increase-03-expert"];
    const raisedTwice = ["skill-increase-03-expert", "skill-increase-07-master"];
    const raiseAthletics = {
      "advancement/skill-increase-03-expert/skill_increase_03_expert": ["athletics"],
      "advancement/skill-increase-07-master/skill_increase_07_master": ["athletics"],
    };
    const athleteAt = (level, advancement) =>
      hero({ level, trained: { ...athlete, ...raiseAthletics }, picks: { advancement } });
    assert.ok(!offeredSkill(hero({ level: 3, trained: athlete }), "powerful-leap").length, "trained is not expert");
    assert.deepEqual(offeredSkill(athleteAt(3, raised), "powerful-leap"), ["powerful-leap"]);
    assert.ok(!offeredSkill(athleteAt(7, raised), "quick-climb").length, "expert is not master");
    assert.deepEqual(offeredSkill(athleteAt(7, raisedTwice), "quick-climb"), ["quick-climb"]);
    assert.ok(!offeredSkill(athleteAt(7, raisedTwice), "cloud-jump").length, "master is not legendary");
    // a prerequisite naming several skills, or a Lore, is text only: offered to anyone
    for (const id of ["magical-shorthand", "break-curse", "unmistakable-lore", "legendary-professional"]) {
      assert.deepEqual(offeredSkill(hero({ level: 15 }), id), [id], id);
    }
    // a feat prerequisite is read from the feat's own record
    assert.ok(entryOf("feats", "legendary-sneak").offeredWhen, "Legendary Sneak is gated");
    assert.deepEqual(Object.keys(entryOf("feats", "swift-sneak").grants.sets), ["feat_swift_sneak"]);
    // Automatic Knowledge: one option per skill with Recall Knowledge, expert and Assurance in that skill
    const knowledge = skillSource.find((feat) => feat.id === "automatic-knowledge");
    assert.equal(knowledge.repeatable, knowledge.options.length);
    const expertSociety = {
      ...society,
      "advancement/skill-increase-03-expert/skill_increase_03_expert": ["society"],
    };
    const knowing = (skillFeats) =>
      offeredSkill(
        hero({ level: 3, trained: expertSociety, picks: { advancement: raised, skill_feats: skillFeats } }),
        "automatic-knowledge",
      );
    assert.deepEqual(knowing([]), ["automatic-knowledge-lore"], "expert in Society but no Assurance");
    assert.deepEqual(knowing(["assurance-society"]), ["automatic-knowledge-lore", "automatic-knowledge-society"]);
    assert.ok(!knowing(["assurance-athletics"]).includes("automatic-knowledge-society"));
    // Assured Knowledge (an enigma bard's class feat) does instead of Assurance; the expert rank still counts
    const automatic = (fields, ranks) =>
      evaluate({ level: 7, ranks, fields }).derived.get(
        entryOf("feats", "automatic-knowledge-society").offeredWhen.derived,
      );
    assert.equal(automatic({ feat_assured_knowledge: 1 }, { society: "expert" }), 1);
    assert.equal(automatic({ feat_assured_knowledge: 1 }, { society: "trained" }), 0, "only trained");
    assert.equal(automatic({}, { society: "expert" }), 0, "neither Assurance nor Assured Knowledge");
    assert.equal(automatic({ feat_assurance_society: 1 }, { society: "expert" }), 1);
    // Intimidating Prowess: expert Intimidation and a Strength modifier of +3 or more
    const prowess = (str, rank) =>
      evaluate({ level: 7, abilities: { str }, ranks: { intimidation: rank } }).derived.get(
        "offer_intimidating_prowess",
      );
    assert.ok(prowess(3, "expert") > 0, "Str +3 and expert");
    assert.ok(!(prowess(2, "expert") > 0), "Str +2 is too low");
    assert.ok(!(prowess(4, "trained") > 0), "trained is too low");
  }

  // ── ancestry feats: dwarf, elf, gnome, goblin, halfling, human, leshy, orc ──
  {
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // feats that take neutral names: the plane some name is a setting place, and a bracket is dropped
    const renamed = new Map([
      ["First World Magic", "Fey-Realm Magic"],
      ["First World Adept", "Fey-Realm Adept"],
      ["Reckless Abandon (Goblin)", "Reckless Abandon"],
      ["Call of the Green Man", "Call of the Wild Spirits"],
    ]);
    const counts = { dwarf: 18, elf: 17, gnome: 16, goblin: 17, halfling: 19, human: 19, leshy: 19, orc: 18 };
    for (const [ancestry, count] of Object.entries(counts)) {
      const source = JSON.parse(await readFile(join(sourceDir, "feats", `ancestry-${ancestry}.json`), "utf8"));
      const listed = [
        ...inventory
          .split(`## ancestry-${ancestry}.json`)[1]
          .split("\n## ")[0]
          .matchAll(/- Level (\d+) \(\d+\): (.*)/gu),
      ]
        .flatMap(([, level, names]) =>
          names
            .replace("Very, Very", "Very~ Very")
            .split(", ")
            .map((name) => name.replace("~", ","))
            .map((name) => `${level} ${renamed.get(name) ?? name}`),
        )
        .sort();
      assert.equal(listed.length, count, `${ancestry} inventory`);
      assert.deepEqual(source.map((feat) => `${feat.level} ${feat.label}`).sort(), listed, `${ancestry} feats`);
    }

    const heroOf = (ancestry, { level = 9, picks = {}, trained = {} } = {}) =>
      make({
        fields: { level },
        picks: { ancestry: [ancestry], class: ["fighter"], ...picks },
        abilityChoices: {},
        trainedChoices: trained,
      });
    const rows = (made, list) => made.build.rows.filter((row) => row.list === list);
    const trainingNames = (made) => rows(made, "training").map((row) => row.values.name);
    const withFeat = (ancestry, level, ...ids) => heroOf(ancestry, { level, picks: { ancestry_feats: ids } });
    const offeredAt = (ancestry, level) => heroOf(ancestry, { level }).offers.ancestry_feats;

    // each ancestry is offered its own feats only
    for (const [ancestry, count] of Object.entries(counts)) {
      const offered = offeredAt(ancestry, 17);
      // feats with an enforced feat or skill prerequisite are not offered to a new character
      const source = JSON.parse(await readFile(join(sourceDir, "feats", `ancestry-${ancestry}.json`), "utf8"));
      const gated = source.filter(
        (feat) => feat.prerequisites?.feat || feat.prerequisites?.skill || feat.prerequisites?.anyOf,
      ).length;
      // a feat with options is offered once per option
      const options = source.reduce((sum, feat) => sum + Math.max(0, (feat.options?.length ?? 1) - 1), 0);
      assert.equal(offered.length, count - gated + options, `${ancestry} offers at 17th level`);
      assert.ok(offered.every((id) => entryOf("feats", id).filters.ancestry.toLowerCase() === ancestry));
    }

    // a Lore feat writes a Lore row (its rank rises with the level) and trains two skills, or any other
    // skill in place of one already trained
    const loreFeat = (ancestry, id, subject, skills) => {
      assert.ok(
        rows(withFeat(ancestry, 1, id), "lore").some((row) => row.values.subject === subject),
        id,
      );
      const choices = entryOf("feats", id).grants.trained.choose;
      assert.deepEqual(
        choices.map((choice) => choice.from[0]),
        skills,
      );
      assert.ok(choices.every((choice) => choice.onDuplicate === "replace" && choice.replacementFrom.length === 16));
    };
    // a weapon familiarity feat writes a Features row naming its weapons, and no fixed training rank
    const familiar = (ancestry, id, name) => {
      const made = withFeat(ancestry, 1, id);
      assert.ok(
        rows(made, "features").some((row) => row.values.source === "ancestry_feat" && name.test(row.values.name)),
        id,
      );
      assert.ok(!trainingNames(made).some((each) => name.test(each)), `${id} writes no training row`);
    };

    // dwarf
    loreFeat("dwarf", "dwarven-lore", "Dwarf Lore", ["crafting", "religion"]);
    familiar("dwarf", "dwarven-weapon-familiarity", /^Dwarf weapons count as simple/u);
    // Mountain's Stoutness: the level more hit points
    assert.equal(
      derivedOf(withFeat("dwarf", 9, "mountains-stoutness")).get("hp_max") - derivedOf(heroOf("dwarf")).get("hp_max"),
      9,
    );
    // feat and skill prerequisites gate the offer
    assert.ok(!offeredAt("dwarf", 5).includes("boulder-roll"), "needs Rock Runner");
    assert.ok(!offeredAt("dwarf", 17).includes("stonegate"), "needs Stonewalker");
    assert.ok(!offeredAt("dwarf", 5).includes("dwarven-reinforcement"), "Crafting is untrained");
    assert.ok(withFeat("dwarf", 5, "rock-runner").build.fields.feat_rock_runner === 1);
    // already trained in Crafting (Tinker): Stonemason's Eye adds no extra skill, Dwarven Lore still replaces
    const tinker = (feat) =>
      make({
        fields: { level: 1 },
        picks: { ancestry: ["dwarf"], background: ["tinker"], class: ["fighter"], ancestry_feats: [feat] },
        abilityChoices: {},
        trainedChoices: {
          "background/tinker/tinker_crafting": ["crafting"],
          "ancestry_feats/stonemasons-eye/stonemasons_eye_crafting": ["crafting"],
          "ancestry_feats/dwarven-lore/dwarven_lore_crafting": ["crafting"],
        },
      }).trainedSlots.map((slot) => slot.key);
    assert.ok(!tinker("stonemasons-eye").some((key) => key.endsWith("/replacement")), "no extra skill");
    assert.ok(tinker("dwarven-lore").includes("ancestry_feats/dwarven-lore/dwarven_lore_crafting/replacement"));
    const eye = entryOf("feats", "stonemasons-eye").grants.trained.choose[0];
    assert.ok(eye.onDuplicate === undefined && eye.replacementFrom === undefined, "no extra skill when trained");
    assert.deepEqual(
      entryOf("feats", "stonemasons-eye").grants.trained.choose.map((choice) => choice.from),
      [["crafting"]],
    );

    // elf
    loreFeat("elf", "elven-lore", "Elf Lore", ["arcana", "nature"]);
    familiar("elf", "elven-weapon-familiarity", /^Elf weapons count as simple/u);
    // Nimble Elf: Speed 5 feet faster
    assert.equal(derivedOf(heroOf("elf", { level: 1 })).get("speed_total"), 30);
    assert.equal(derivedOf(withFeat("elf", 1, "nimble-elf")).get("speed_total"), 35);
    // Martial Experience: "All weapons" training arrives at 11th level, not before
    assert.ok(!trainingNames(withFeat("elf", 10, "martial-experience")).includes("All weapons"));
    assert.ok(trainingNames(withFeat("elf", 11, "martial-experience")).includes("All weapons"));
    assert.ok(!offeredAt("elf", 9).includes("universal-longevity"), "needs Expert Longevity");
    assert.ok(!offeredAt("elf", 9).includes("expert-longevity"), "needs Ancestral Longevity");

    // gnome
    familiar("gnome", "gnome-weapon-familiarity", /^Gnome weapons count as simple/u);
    assert.ok(rows(withFeat("gnome", 1, "gnome-obsession"), "lore").length === 1, "Gnome Obsession writes its Lore");
    // the plane's name is a setting place: neutral ids and names, and no mention in any text
    for (const id of ["fey-realm-magic", "fey-realm-adept", "homeward-bound", "fey-fellowship"]) {
      assert.doesNotMatch(JSON.stringify(entryOf("feats", id)), /First World/u, id);
    }
    assert.ok(!entriesOf("feats").some((entry) => /first-world/u.test(entry.id)));

    // goblin
    loreFeat("goblin", "goblin-lore", "Goblin Lore", ["nature", "stealth"]);
    familiar("goblin", "goblin-weapon-familiarity", /^Goblin weapons count as simple/u);
    assert.deepEqual(entryOf("feats", "rough-rider").grants.entries.add, [{ catalog: "feats", ids: ["ride"] }]);
    // (the Engine writes the Ride row from that grant; the restatement does not model entries.add)
    assert.ok(!offeredAt("goblin", 5).includes("loud-singer"), "needs Goblin Song");
    assert.ok(!offeredAt("goblin", 9).includes("skittering-scuttle"), "needs Goblin Scuttle");
    assert.equal(withFeat("goblin", 5, "very-sneaky").build.fields.feat_very_sneaky, 1);
    assert.ok(entryOf("feats", "reckless-abandon-goblin"));

    // halfling
    loreFeat("halfling", "halfling-lore", "Halfling Lore", ["acrobatics", "stealth"]);
    familiar("halfling", "halfling-weapon-familiarity", /^Halfling weapons count as simple/u);
    assert.match(entryOf("feats", "halfling-luck").summary, /fortune, halfling/u);
    // Prairie Rider: a skill of your choice if already trained in Nature
    const rider = entryOf("feats", "prairie-rider").grants.trained.choose[0];
    assert.deepEqual(rider.from, ["nature"]);
    assert.ok(rider.onDuplicate === "replace" && rider.replacementFrom.length === 16);
    // feat and skill prerequisites gate the offer
    assert.ok(!offeredAt("halfling", 9).includes("dance-underfoot"), "needs Step Lively");
    assert.ok(!offeredAt("halfling", 9).includes("guiding-luck"), "needs Halfling Luck");
    assert.ok(!offeredAt("halfling", 13).includes("ceaseless-shadows"), "needs Distracting Shadows");
    assert.ok(!offeredAt("halfling", 13).includes("toppling-dance"), "needs Dance Underfoot");
    assert.ok(!offeredAt("halfling", 17).includes("shadow-self"), "Stealth is untrained");
    assert.equal(withFeat("halfling", 5, "step-lively").build.fields.feat_step_lively, 1);
    assert.equal(withFeat("halfling", 1, "halfling-luck").build.fields.feat_halfling_luck, 1);

    // human
    // Natural Skill: two skills of the player's choice
    const natural = entryOf("feats", "natural-skill").grants.trained;
    assert.deepEqual(
      natural.choose.map((choice) => [choice.what, choice.count, choice.from.length]),
      [["skills", 2, 16]],
    );
    // Clever Improviser grants the Untrained Improvisation row and sets its flag (the bonus reads it)
    const clever = entryOf("feats", "clever-improviser").grants;
    assert.deepEqual(clever.entries.add, [{ catalog: "feats", ids: ["untrained-improvisation"] }]);
    assert.equal(withFeat("human", 5, "clever-improviser").build.fields.feat_untrained_improvisation, 1);
    // the two general-feat feats are repeatable, one copy at a time
    for (const [id, copies] of [
      ["general-training", 5],
      ["advanced-general-training", 2],
    ]) {
      assert.ok(entryOf("feats", id));
      for (let copy = 2; copy <= copies; copy += 1) assert.ok(entryOf("feats", `${id}-${copy}`), `${id} copy ${copy}`);
      assert.equal(entryOf("feats", `${id}-${copies + 1}`), undefined);
      assert.ok(!offeredAt("human", 17).includes(`${id}-2`), "the second copy waits for the first");
    }
    assert.ok(!offeredAt("human", 5).includes("adaptive-adept"), "needs Adapted Cantrip");
    assert.equal(withFeat("human", 1, "adapted-cantrip").build.fields.feat_adapted_cantrip, 1);
    // the extra slots and the class feat are text
    for (const id of ["natural-ambition", "general-training", "multitalented"]) {
      assert.equal(entryOf("feats", id).grants?.entries, undefined, id);
    }

    // leshy
    loreFeat("leshy", "leshy-lore", "Leshy Lore", ["nature", "stealth"]);
    // two feats come with another feat's row
    assert.deepEqual(entryOf("feats", "harmlessly-cute").grants.entries.add, [
      { catalog: "feats", ids: ["shameless-request"] },
    ]);
    assert.deepEqual(entryOf("feats", "anchoring-roots").grants.entries.add, [
      { catalog: "feats", ids: ["steady-balance"] },
    ]);
    assert.ok(entryOf("feats", "shameless-request") && entryOf("feats", "steady-balance"));
    // the folkloric figure in the book's name stays out: a neutral id, name and text
    assert.ok(entryOf("feats", "call-of-the-wild-spirits"));
    assert.ok(!entriesOf("feats").some((entry) => /green-man/u.test(entry.id)));
    assert.doesNotMatch(JSON.stringify(entryOf("feats", "call-of-the-wild-spirits")), /Green Man/u);
    // Leshy Glide needs Cat Fall or the Leaf Leshy heritage: neither, either one
    // (an acrobat background trains Acrobatics, which Cat Fall needs)
    const glide = (picks) =>
      heroOf("leshy", {
        level: 5,
        picks: { background: ["acrobat"], ...picks },
        trained: { "background/acrobat/acrobat_acrobatics": ["acrobatics"] },
      }).offers.ancestry_feats.includes("leshy-glide");
    assert.ok(!glide({ heritage: ["leshy-fungus"] }), "a fungus leshy without Cat Fall");
    assert.ok(glide({ heritage: ["leshy-leaf"] }), "a leaf leshy");
    assert.ok(glide({ heritage: ["leshy-fungus"], skill_feats: ["cat-fall"] }), "Cat Fall");
    assert.match(entryOf("feats", "leshy-glide").summary, /Cat Fall or Leaf Leshy/u);
    assert.ok(!offeredAt("leshy", 9).includes("lucky-keepsake"), "needs Leshy Superstition");
    assert.ok(!offeredAt("leshy", 9).includes("thorned-seedpod"), "needs Seedpod");
    assert.equal(withFeat("leshy", 1, "seedpod").build.fields.feat_seedpod, 1);
    assert.match(entryOf("feats", "ritual-reversion").summary, /polymorph, primal/u);

    // orc
    loreFeat("orc", "orc-lore", "Orc Lore", ["athletics", "survival"]);
    familiar("orc", "orc-weapon-familiarity", /^Orc weapons count as simple/u);
    // Beast Trainer: trained in Nature (no replacement), and Pet or Train Animal, one of them
    const trainer = entryOf("feats", "beast-trainer-pet");
    assert.deepEqual(
      trainer.grants.trained.choose.map((choice) => [choice.from, choice.onDuplicate]),
      [[["nature"], undefined]],
    );
    assert.deepEqual(trainer.grants.entries.add, [{ catalog: "feats", ids: ["pet"] }]);
    assert.deepEqual(entryOf("feats", "beast-trainer-train-animal").grants.entries.add, [
      { catalog: "feats", ids: ["train-animal"] },
    ]);
    assert.equal(trainer.exclusive, entryOf("feats", "beast-trainer-train-animal").exclusive);
    // Hold Mark: one emblem, which trains its skill
    const marks = entriesOf("feats").filter((entry) => entry.id.startsWith("hold-mark-"));
    assert.deepEqual(marks.map((entry) => entry.grants.trained.choose[0].from[0]).sort(), [
      "diplomacy",
      "intimidation",
      "religion",
      "survival",
    ]);
    assert.equal(new Set(marks.map((entry) => entry.exclusive)).size, 1);
    // Orc Ferocity and what follows it
    for (const id of [
      "defy-death",
      "undying-ferocity",
      "incredible-ferocity",
      "ferocious-beasts",
      "rampaging-ferocity",
    ])
      assert.ok(!offeredAt("orc", 17).includes(id), `${id} needs Orc Ferocity`);
    assert.ok(!offeredAt("orc", 9).includes("pervasive-superstition"), "needs Orc Superstition");
    assert.ok(!offeredAt("orc", 13).includes("spell-devourer"), "needs Pervasive Superstition");
    assert.equal(withFeat("orc", 1, "orc-ferocity").build.fields.feat_orc_ferocity, 1);
    assert.match(entryOf("feats", "orc-superstition").summary, /concentrate, orc/u);
  }

  // ── versatile heritage feats: changeling, nephilim, elf-blooded, orc-blooded ──
  {
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // a name that holds a plane's name (Hell) takes a neutral one, and a bracket is dropped
    const renamed = new Map([
      ["Hellspawn", "Infernal Spawn"],
      ["Blessed Blood (Nephilim)", "Blessed Blood"],
    ]);
    const counts = { changeling: 12, nephilim: 25, "elf-blooded": 4, "orc-blooded": 2 };
    for (const [heritage, count] of Object.entries(counts)) {
      const source = JSON.parse(await readFile(join(sourceDir, "feats", `versatile-${heritage}.json`), "utf8"));
      const listed = [
        ...inventory
          .split(`## versatile-${heritage}.json`)[1]
          .split("\n## ")[0]
          .matchAll(/- Level (\d+) \(\d+\): (.*)/gu),
      ]
        .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${renamed.get(name) ?? name}`))
        .sort();
      assert.equal(listed.length, count, `${heritage} inventory`);
      assert.deepEqual(source.map((feat) => `${feat.level} ${feat.label}`).sort(), listed, `${heritage} feats`);
    }

    const heroOf = (ancestry, heritage, { level = 9, picks = {}, trained = {}, boosts = {} } = {}) =>
      make({
        fields: { level },
        picks: { ancestry: [ancestry], ...(heritage ? { heritage: [heritage] } : {}), class: ["fighter"], ...picks },
        abilityChoices: boosts,
        trainedChoices: trained,
      });
    const rows = (made, list) => made.build.rows.filter((row) => row.list === list);
    const featNames = (made) => rows(made, "features").map((row) => row.values.name);
    const offeredAt = (ancestry, heritage, level = 17) => heroOf(ancestry, heritage, { level }).offers.ancestry_feats;
    const ownerOf = (id) => entryOf("feats", id).filters.ancestry;
    const owners = (ids) => [...new Set(ids.map(ownerOf))].sort();
    const sourceOf = async (heritage) =>
      JSON.parse(await readFile(join(sourceDir, "feats", `versatile-${heritage}.json`), "utf8"));
    const gated = (feat) => feat.prerequisites?.feat || feat.prerequisites?.skill || feat.prerequisites?.anyOf;

    // a heritage is offered its own feats beside the ancestry's, never another heritage's
    assert.deepEqual(owners(offeredAt("dwarf", "changeling")), ["Changeling", "Dwarf"]);
    assert.deepEqual(owners(offeredAt("elf", "changeling")), ["Changeling", "Elf"]);
    assert.deepEqual(owners(offeredAt("dwarf", "dwarf-rock")), ["Dwarf"], "a dwarf without a versatile heritage");
    assert.deepEqual(owners(offeredAt("elf", "elf-woodland")), ["Elf"], "an elf without a versatile heritage");
    assert.deepEqual(owners(offeredAt("elf", undefined)), ["Elf"], "an elf with no heritage picked");

    // changeling: every feat whose prerequisites the sheet can't read is offered to a changeling
    const changeling = await sourceOf("changeling");
    assert.deepEqual(
      offeredAt("human", "changeling").filter((id) => ownerOf(id) === "Changeling"),
      changeling
        .filter((feat) => !gated(feat))
        .map((feat) => feat.id)
        .sort(),
    );
    // Changeling Lore: Deception and Occultism, another skill in place of one already trained, and Hag Lore
    assert.deepEqual(
      entryOf("feats", "changeling-lore").grants.trained.choose.map((choice) => [
        choice.from[0],
        choice.onDuplicate,
        choice.replacementFrom.length,
      ]),
      [
        ["deception", "replace", 16],
        ["occultism", "replace", 16],
      ],
    );
    const withLore = heroOf("dwarf", "changeling", { level: 1, picks: { ancestry_feats: ["changeling-lore"] } });
    assert.ok(rows(withLore, "lore").some((row) => row.values.subject === "Hag Lore"));
    // Callow May grants the Charming Liar row
    assert.deepEqual(entryOf("feats", "callow-may").grants.entries.add, [{ catalog: "feats", ids: ["charming-liar"] }]);
    // (the Engine writes the Charming Liar row from that grant; this restatement does not model entries.add)
    // Dream May: twice the night's rest healing, and Fast Recovery's doubling does not stack with it
    const hardy = {
      "ancestry_boosts/human-boosts-standard/human_free": ["con", "str"],
      "advancement/boosts-01/boosts_01": ["con", "str", "dex", "wis"],
    };
    const rest = (picks) => derivedOf(heroOf("human", "changeling", { level: 3, boosts: hardy, picks })).get("rest_hp");
    const plainRest = rest({});
    assert.equal(rest({ ancestry_feats: ["dream-may"] }), 2 * plainRest);
    assert.equal(rest({ general_feats: ["fast-recovery"] }), 2 * plainRest);
    assert.equal(rest({ ancestry_feats: ["dream-may"], general_feats: ["fast-recovery"] }), 2 * plainRest);
    const dreamer = heroOf("human", "changeling", { level: 3, picks: { ancestry_feats: ["dream-may"] } });
    assert.equal(dreamer.build.fields.feat_dream_may, 1);
    // Occult Resistance needs expert Occultism: Changeling Lore trains it, a 3rd-level increase makes it expert
    const occultist = (picks) =>
      heroOf("dwarf", "changeling", {
        level: 9,
        picks: { ancestry_feats: ["changeling-lore"], ...picks },
        trained: {
          "ancestry_feats/changeling-lore/changeling_lore_occultism": ["occultism"],
          "advancement/skill-increase-03-expert/skill_increase_03_expert": ["occultism"],
        },
      });
    assert.ok(!occultist({}).offers.ancestry_feats.includes("occult-resistance"), "Occultism is only trained");
    assert.ok(
      occultist({ advancement: ["skill-increase-03-expert"] }).offers.ancestry_feats.includes("occult-resistance"),
    );

    // nephilim: a heritage is offered its own feats, never the changeling's
    assert.deepEqual(owners(offeredAt("dwarf", "nephilim")), ["Dwarf", "Nephilim"]);
    assert.deepEqual(owners(offeredAt("elf", "nephilim")), ["Elf", "Nephilim"]);
    assert.ok(!offeredAt("elf", "changeling").some((id) => ownerOf(id) === "Nephilim"));
    assert.ok(!offeredAt("elf", "nephilim").some((id) => ownerOf(id) === "Changeling"));
    // every nephilim entry is offered to a nephilim except those that need a feat or a kind of lineage first
    const nephilimEntries = entriesOf("feats")
      .filter((entry) => entry.filters.ancestry === "Nephilim")
      .map((entry) => entry.id);
    assert.deepEqual(
      offeredAt("human", "nephilim")
        .filter((id) => ownerOf(id) === "Nephilim")
        .sort(),
      nephilimEntries
        .filter(
          (id) =>
            ![
              "eternal-wings",
              "celestial-magic",
              "fiendish-magic",
              "celestial-mercy",
              "slip-sideways",
              "summon-nephilim-kin",
            ].includes(id),
        )
        .sort(),
    );
    const winged = heroOf("human", "nephilim", { level: 17, picks: { ancestry_feats: ["divine-wings"] } });
    assert.ok(winged.offers.ancestry_feats.includes("eternal-wings"));
    assert.equal(winged.build.fields.feat_divine_wings, 1);

    // Nimble Hooves: 5 feet more Speed, which does not add to Nimble Elf's; Fleet still adds
    const speed = (ancestry, picks) => derivedOf(heroOf(ancestry, "nephilim", { level: 3, picks })).get("speed_total");
    assert.equal(speed("human", {}), 25);
    assert.equal(speed("human", { ancestry_feats: ["nimble-hooves"] }), 30);
    assert.equal(speed("elf", {}), 30);
    assert.equal(speed("elf", { ancestry_feats: ["nimble-hooves"] }), 35);
    assert.equal(speed("elf", { ancestry_feats: ["nimble-elf"] }), 35);
    // two ancestry-feat slots (5th level), so both feats are held and only one bonus counts
    const both = heroOf("elf", "nephilim", { level: 5, picks: { ancestry_feats: ["nimble-hooves", "nimble-elf"] } });
    assert.deepEqual([both.build.fields.feat_nimble_hooves, both.build.fields.feat_nimble_elf], [1, 1]);
    assert.equal(derivedOf(both).get("speed_total"), 35, "ancestry feats don't stack");
    assert.equal(speed("human", { ancestry_feats: ["nimble-hooves"], general_feats: ["fleet"] }), 35);

    // Angelkin: Society (another skill if already trained), Empyrean, and the Multilingual feat with its flag
    const angelkin = entryOf("feats", "angelkin");
    assert.deepEqual(angelkin.grants.entries.add, [{ catalog: "feats", ids: ["multilingual"] }]);
    assert.equal(angelkin.grants.sets.feat_multilingual, 1);
    assert.deepEqual(
      angelkin.grants.trained.choose.map((choice) => [choice.from, choice.onDuplicate, choice.replacementFrom.length]),
      [[["society"], "replace", 16]],
    );
    const angel = heroOf("human", "nephilim", { level: 1, picks: { ancestry_feats: ["angelkin"] } });
    assert.ok(rows(angel, "languages").some((row) => row.values.name === "Empyrean"));
    assert.equal(angel.build.fields.feat_multilingual, 1);
    // Infernal Spawn (the book's Hellspawn): Deception, Legal Lore, Lie to Me; Grimspawn: Diehard
    const infernal = entryOf("feats", "infernal-spawn");
    assert.deepEqual(infernal.grants.entries.add, [{ catalog: "feats", ids: ["lie-to-me"] }]);
    assert.deepEqual(
      infernal.grants.trained.choose.map((choice) => [choice.from, choice.onDuplicate]),
      [[["deception"], "replace"]],
    );
    assert.ok(
      rows(heroOf("dwarf", "nephilim", { level: 1, picks: { ancestry_feats: ["infernal-spawn"] } }), "lore").some(
        (row) => row.values.subject === "Legal Lore",
      ),
    );
    assert.deepEqual(entryOf("feats", "grimspawn").grants.entries.add, [{ catalog: "feats", ids: ["diehard"] }]);
    // Pitborn: Athletics, and one of the five 1st-level Athletics skill feats, each its own option
    const pitborn = entriesOf("feats").filter((entry) => entry.id.startsWith("pitborn-"));
    assert.deepEqual(pitborn.map((entry) => entry.grants.entries.add[0].ids[0]).sort(), [
      "combat-climber",
      "hefty-hauler",
      "quick-jump",
      "titan-wrestler",
      "underwater-marauder",
    ]);
    assert.equal(new Set(pitborn.map((entry) => entry.exclusive)).size, 1);
    assert.ok(
      pitborn.every(
        (entry) =>
          entry.grants.trained.choose[0].from[0] === "athletics" &&
          entry.grants.trained.choose[0].onDuplicate === "replace",
      ),
    );
    // Nephilim Lore: Religion, and Diplomacy or Intimidation, each with a replacement; a plane's Lore row
    assert.deepEqual(
      entryOf("feats", "nephilim-lore").grants.trained.choose.map((choice) => [choice.from, choice.onDuplicate]),
      [
        [["diplomacy", "intimidation"], "replace"],
        [["religion"], "replace"],
      ],
    );
    // the choices a feat records by option: Nephilim Resistance's energy, Bestial Manifestation's attack
    const optionIds = (prefix) =>
      entriesOf("feats")
        .filter((entry) => entry.id.startsWith(prefix))
        .map((entry) => entry.id.slice(prefix.length))
        .sort();
    assert.deepEqual(optionIds("nephilim-resistance-"), ["acid", "cold", "electricity", "fire", "sonic"]);
    assert.deepEqual(optionIds("bestial-manifestation-"), ["claw", "hoof", "jaws", "tail"]);
    // no plane's name in a nephilim or changeling id, name or text
    for (const entry of entriesOf("feats").filter((each) =>
      ["Nephilim", "Changeling"].includes(each.filters.ancestry),
    )) {
      assert.doesNotMatch(
        JSON.stringify(entry),
        /\b(?:hell|nirvana|abaddon|elysium|maelstrom|outer rifts|heaven)\b/iu,
        entry.id,
      );
    }
    assert.ok(!entriesOf("feats").some((entry) => /hellspawn/u.test(entry.id)));

    // the lineage feats share one exclusive group, so a character keeps one (Pitborn's options too)
    const lineage = entriesOf("feats").filter((entry) => /^(?:Changeling|Nephilim)$/u.test(entry.filters.ancestry));
    const lineageIds = [
      "brine-may",
      "callow-may",
      "dream-may",
      "slag-may",
      "angelkin",
      "grimspawn",
      "infernal-spawn",
      "lawbringer",
      "musetouched",
    ];
    for (const entry of lineage)
      assert.equal(
        entry.exclusive === "lineage",
        lineageIds.includes(entry.id) || entry.id.startsWith("pitborn-"),
        entry.id,
      );
    const kept = (ancestry, heritage, ids) =>
      featNames(heroOf(ancestry, heritage, { level: 5, picks: { ancestry_feats: ids } })).filter((name) =>
        /^(Angelkin|Lawbringer|Pitborn|Brine May|Dream May)/u.test(name),
      );
    assert.equal(kept("human", "nephilim", ["angelkin", "lawbringer"]).length, 1);
    assert.equal(kept("human", "nephilim", ["lawbringer", "pitborn-quick-jump"]).length, 1);
    assert.equal(kept("human", "nephilim", ["pitborn-quick-jump", "pitborn-hefty-hauler"]).length, 1);
    assert.equal(kept("human", "changeling", ["brine-may", "dream-may"]).length, 1);
    assert.equal(kept("human", "nephilim", ["angelkin", "nephilim-eyes"]).length, 1, "a lineage and another feat");

    // Infernal Spawn's Legal Lore is a plain trained row: the book grants no Additional Lore, so it doesn't rise
    const legal = entryOf("feats", "infernal-spawn").rows.find((row) => row.values?.subject === "Legal Lore");
    assert.equal(legal.scaled, undefined);
    const infernal15 = heroOf("human", "nephilim", { level: 15, picks: { ancestry_feats: ["infernal-spawn"] } });
    assert.equal(rows(infernal15, "lore").find((row) => row.values.subject === "Legal Lore").values.rank, "trained");

    // Angelkin's Multilingual keeps its later languages: two with the granted feat, one more at master Society,
    // one at legendary
    const languagesAt = (level, advancement) =>
      rows(
        heroOf("human", "nephilim", {
          level,
          picks: { ancestry_feats: ["angelkin"], advancement },
          trained: {
            "ancestry_feats/angelkin/angelkin_society": ["society"],
            "advancement/skill-increase-03-expert/skill_increase_03_expert": ["society"],
            "advancement/skill-increase-07-master/skill_increase_07_master": ["society"],
            "advancement/skill-increase-15-legendary/skill_increase_15_legendary": ["society"],
          },
        }),
        "languages",
      ).filter((row) => row.values.name === "A new language (name it)").length;
    const increases = ["skill-increase-03-expert", "skill-increase-07-master", "skill-increase-15-legendary"];
    assert.equal(languagesAt(3, increases.slice(0, 1)), 2, "expert Society");
    assert.equal(languagesAt(7, increases.slice(0, 2)), 3, "master Society");
    assert.equal(languagesAt(15, increases), 4, "legendary Society");

    // the celestial and fiendish prerequisites read the six lineage feats
    const offeredWith = (level, ids) =>
      heroOf("human", "nephilim", { level, picks: { ancestry_feats: ids } }).offers.ancestry_feats;
    for (const id of ["celestial-magic", "fiendish-magic"])
      assert.ok(!offeredAt("human", "nephilim", 9).includes(id), id);
    assert.ok(offeredWith(9, ["lawbringer"]).includes("celestial-magic"));
    assert.ok(!offeredWith(9, ["lawbringer"]).includes("fiendish-magic"));
    assert.ok(offeredWith(9, ["infernal-spawn"]).includes("fiendish-magic"));
    assert.ok(!offeredWith(9, ["infernal-spawn"]).includes("celestial-magic"));
    assert.ok(offeredWith(9, ["pitborn-quick-jump"]).includes("fiendish-magic"), "held through an option");
    assert.ok(offeredWith(13, ["angelkin"]).includes("celestial-mercy"));
    assert.ok(!offeredWith(13, ["angelkin"]).includes("slip-sideways"));
    assert.ok(offeredWith(13, ["grimspawn"]).includes("slip-sideways"));
    assert.ok(!offeredWith(13, ["grimspawn"]).includes("celestial-mercy"));
    assert.ok(!offeredAt("human", "nephilim", 13).includes("summon-nephilim-kin"));
    for (const id of ["musetouched", "pitborn-hefty-hauler"])
      assert.ok(offeredWith(13, [id]).includes("summon-nephilim-kin"), id);

    // elf-blooded and orc-blooded: the heritage's own feats beside the ancestry's, and its parent ancestry's
    assert.deepEqual(owners(offeredAt("human", "elf-blooded")), ["Elf", "Elf-Blooded", "Human"]);
    assert.deepEqual(owners(offeredAt("human", "orc-blooded")), ["Human", "Orc", "Orc-Blooded"]);
    assert.deepEqual(owners(offeredAt("dwarf", "elf-blooded")), ["Dwarf", "Elf", "Elf-Blooded"]);
    assert.deepEqual(owners(offeredAt("elf", "orc-blooded")), ["Elf", "Orc", "Orc-Blooded"]);
    // the other heritages and a plain ancestry are offered neither
    assert.deepEqual(owners(offeredAt("human", "changeling")), ["Changeling", "Human"]);
    assert.deepEqual(owners(offeredAt("human", "human-versatile")), ["Human"]);
    assert.deepEqual(owners(offeredAt("orc", undefined)), ["Orc"]);
    // an elf-blooded character is not offered the orc-blooded feats, nor the reverse
    assert.ok(!offeredAt("human", "elf-blooded").includes("orc-sight"));
    assert.ok(!offeredAt("human", "orc-blooded").includes("earned-glory"));
    for (const [heritage, ids] of [
      ["elf-blooded", ["earned-glory", "elf-atavism", "inspire-imitation", "supernatural-charm"]],
      ["orc-blooded", ["monstrous-peacemaker", "orc-sight"]],
    ])
      assert.deepEqual(
        offeredAt("human", heritage)
          .filter((id) => ownerOf(id) === (heritage === "elf-blooded" ? "Elf-Blooded" : "Orc-Blooded"))
          .sort(),
        ids,
      );
    // Earned Glory: Performance (another skill if already trained) and the Impressive Performance row
    const glory = entryOf("feats", "earned-glory");
    assert.deepEqual(glory.grants.entries.add, [{ catalog: "feats", ids: ["impressive-performance"] }]);
    assert.deepEqual(
      glory.grants.trained.choose.map((choice) => [choice.from, choice.onDuplicate]),
      [[["performance"], "replace"]],
    );
    // the words "Aiuvarin" and "Dromaar" are the book's heritage names; the package says elf-blooded and orc-blooded
    for (const entry of entriesOf("feats").filter((each) => /-Blooded$/u.test(each.filters.ancestry ?? "")))
      assert.doesNotMatch(JSON.stringify(entry), /aiuvarin|dromaar/iu, entry.id);
  }

  // ── backgrounds grant their skill feat from the feats catalog ──
  {
    const backgrounds = (await source("backgrounds")).entries;
    const featIds = new Set(entriesOf("feats").map((each) => each.id));
    const flagFields = new Set(sheet.fields.map((field) => field.id));
    const flagOf = (id) => `feat_${id.replace(/-/gu, "_")}`;
    // every background names a feat entry of the catalog, or a list of them to pick one from
    for (const background of backgrounds) {
      const feat = background.feat;
      const ids = typeof feat === "string" ? [feat] : (feat?.choose ?? []);
      assert.ok(ids.length > 0, `${background.id} names its skill feat by id`);
      for (const id of ids) assert.ok(featIds.has(id), `${background.id}: ${id} is a feats catalog entry`);
      const entry = entryOf("backgrounds", background.id);
      // the inline text row is gone: the feat's own row, written through the grant or the pick, is the only one
      assert.ok(
        !(entry.rows ?? []).some((row) => row.list === "features" && row.values.source === "feat"),
        `${background.id} writes no inline feat row`,
      );
      if (typeof feat === "string") {
        assert.deepEqual(entry.grants.entries.add, [{ catalog: "feats", ids: [feat] }], background.id);
        // a feat something reads is flagged on the background, as a granted entry sets nothing itself
        if (flagFields.has(flagOf(feat)))
          assert.equal(entry.grants.sets[flagOf(feat)], 1, `${background.id} sets ${feat}`);
      } else {
        // a pick is made at the Background feat step, so the picked entry applies its own sets
        assert.equal(entry.grants.entries, undefined, background.id);
        for (const id of feat.choose)
          assert.ok(entryOf("feats", id).filters.backgrounds.includes(background.id), `${background.id} offers ${id}`);
      }
      assert.match(entry.summary, /Skill feat: [A-Z]/u, background.id);
    }
    assert.match(entryOf("backgrounds", "scholar").summary, /Skill feat: Assurance in the skill you chose\./u);
    // the Background feat step: shown to the backgrounds that pick, offering the entries that list them
    const choosing = backgrounds.filter((each) => typeof each.feat !== "string").map((each) => each.label);
    const featStep = definition.sheet.builder.steps.find((step) => step.id === "background_feat");
    assert.deepEqual(featStep, {
      id: "background_feat",
      label: "Background feat",
      kind: "catalog",
      catalog: "feats",
      when: { derived: "background_picks_feat" },
      within: { step: "background", filter: "backgrounds" },
    });
    assert.deepEqual(
      definition.sheet.derived.find((each) => each.id === "background_picks_feat").table,
      Object.fromEntries(choosing.map((label) => [label, 1])),
    );
    assert.ok(definition.sheet.builder.steps.length <= 32);
    assert.ok(!definition.sheet.builder.steps.some((step) => step.kind === "choices"));
    assert.deepEqual(
      entriesOf("feats")
        .filter((each) => each.filters.backgrounds?.includes("scholar"))
        .map((each) => each.id),
      ["arcana", "nature", "occultism", "religion"].map((skill) => `assurance-${skill}`),
    );
    assert.equal(
      entriesOf("feats").filter((each) => each.filters.backgrounds?.includes("raised-by-belief")).length,
      16,
    );
    assert.deepEqual(
      entriesOf("feats")
        .filter((each) => each.filters.backgrounds?.includes("martial-disciple"))
        .map((each) => each.id),
      ["cat-fall", "quick-jump"],
    );
    for (const id of ["artisan", "artist", "tinker"])
      assert.equal(entriesOf("feats").filter((each) => each.filters.backgrounds?.includes(id)).length, 12, id);

    // The sheet holds an entry when every row it writes carries the entry's catalog mark, which is what the skill
    // feat step reads to show it as already picked.
    const held = (made, catalog, id) => {
      const wanted = entryOf(catalog, id).rows;
      return (
        wanted.length > 0 &&
        wanted.every((row) =>
          made.build.rows.some((each) => each.list === row.list && each._catalog === `${catalog}/${id}`),
        )
      );
    };
    const hero = (background, { level = 1, picks = {}, trained = {}, ancestry = "human", heritage } = {}) =>
      make({
        fields: { level },
        picks: {
          ancestry: [ancestry],
          ...(heritage ? { heritage: [heritage] } : {}),
          background: [background],
          class: ["fighter"],
          ...picks,
        },
        abilityChoices: {},
        trainedChoices: trained,
      });
    const featRows = (made, name) => made.build.rows.filter((row) => row.values.name === name).length;

    // Acolyte: Student of the Canon, one row marked with the catalog entry, held at the skill feat step
    const acolyteFeat = hero("acolyte", { trained: { "background/acolyte/acolyte_religion": ["religion"] } });
    assert.equal(featRows(acolyteFeat, "Student of the Canon"), 1);
    assert.ok(held(acolyteFeat, "feats", "student-of-the-canon"));
    assert.equal(entryOf("backgrounds", "acolyte").rows.length, 1, "Acolyte's own rows are its Lore alone");
    assert.ok(!acolyteFeat.visible.includes("background_feat"), "a background that picks nothing never sees the step");
    // picking it again at the skill feat step is still one row
    assert.equal(
      featRows(
        hero("acolyte", {
          level: 3,
          picks: { skill_feats: ["student-of-the-canon"] },
          trained: { "background/acolyte/acolyte_religion": ["religion"] },
        }),
        "Student of the Canon",
      ),
      1,
    );
    // an option feat is granted as the option the book names
    assert.deepEqual(entryOf("backgrounds", "farmhand").grants.entries.add, [
      { catalog: "feats", ids: ["assurance-athletics"] },
    ]);
    assert.deepEqual(entryOf("backgrounds", "miner").grants.entries.add, [
      { catalog: "feats", ids: ["terrain-expertise-underground"] },
    ]);
    // Emissary: Multilingual with its flag, and what Multilingual gives at 7th and 15th level, which a granted
    // entry does not carry, taken by the background's own by-level step
    const emissary = entryOf("backgrounds", "emissary");
    assert.deepEqual(emissary.grants.entries.add, [{ catalog: "feats", ids: ["multilingual"] }]);
    assert.equal(emissary.grants.sets.feat_multilingual, 1);
    const byLevel = definition.sheet.builder.steps.find((step) => step.id === "background_by_level");
    assert.deepEqual(byLevel.within, { step: "background", filter: "feat_ids" });
    for (const level of [7, 15]) {
      const later = entryOf("feats", `emissary-multilingual-at-${level}`);
      assert.deepEqual(later.filters, { feat_ids: ["emissary"], level, type: "advancement" });
      assert.deepEqual(later.rows, entryOf("feats", `multilingual-at-${level}`).rows);
      assert.deepEqual(later.offeredWhen, entryOf("feats", `multilingual-at-${level}`).offeredWhen);
    }
    const society = { "background/emissary/emissary_society": ["society"] };
    const languages = (made) => made.build.rows.filter((row) => row.list === "languages").length;
    const emissaryAt = (level, raises) =>
      hero("emissary", {
        level,
        picks: { advancement: raises },
        trained: {
          ...society,
          ...Object.fromEntries(raises.map((id) => [`advancement/${id}/${id.replaceAll("-", "_")}`, ["society"]])),
        },
      });
    const raises = ["skill-increase-03-expert", "skill-increase-07-master", "skill-increase-15-legendary"];
    const emissary1 = emissaryAt(1, []);
    assert.equal(emissary1.build.fields.feat_multilingual, 1);
    assert.ok(held(emissary1, "feats", "multilingual"));
    const base = languages(emissaryAt(3, raises.slice(0, 1)));
    assert.equal(base, languages(hero("acrobat")) + 2);
    assert.equal(languages(emissaryAt(7, raises.slice(0, 2))), base + 1, "master Society");
    assert.equal(languages(emissaryAt(15, raises)), base + 2, "legendary Society");

    // A pick at the Background feat step applies the entry's own sets: a Scholar's Assurance (Arcana) sets its
    // flag, which Automatic Knowledge reads, and shows as held at the skill feat step
    const scholarWith = (pick) =>
      hero("scholar", {
        level: 3,
        picks: { advancement: ["skill-increase-03-expert"], ...(pick ? { background_feat: [pick] } : {}) },
        trained: {
          "background/scholar/scholar_skill": ["arcana"],
          "advancement/skill-increase-03-expert/skill_increase_03_expert": ["arcana"],
        },
      });
    const picked = scholarWith("assurance-arcana");
    assert.ok(picked.visible.includes("background_feat"));
    assert.equal(picked.build.fields.feat_assurance_arcana, 1);
    assert.ok(held(picked, "feats", "assurance-arcana"));
    assert.equal(featRows(picked, "Assurance (Arcana)"), 1);
    assert.ok(picked.offers.skill_feats.includes("automatic-knowledge-arcana"));
    assert.ok(
      !scholarWith(undefined).offers.skill_feats.includes("automatic-knowledge-arcana"),
      "no Assurance, no offer",
    );
    // the step offers only Assurance in the four skills a Scholar may train, and only the ones trained
    assert.deepEqual(picked.offers.background_feat, ["assurance-arcana"]);
    // a Martial Disciple's Cat Fall sets its flag too: a fungus leshy is offered Leshy Glide through it
    const disciple = (pick) =>
      hero("martial-disciple", {
        level: 5,
        ancestry: "leshy",
        heritage: "leshy-fungus",
        picks: pick ? { background_feat: [pick] } : {},
        trained: { "background/martial-disciple/martial_disciple_skill": ["acrobatics"] },
      });
    assert.deepEqual(disciple().offers.background_feat, ["cat-fall"], "only the feat of the skill it trained");
    assert.equal(disciple("cat-fall").build.fields.feat_cat_fall, 1);
    assert.ok(disciple("cat-fall").offers.ancestry_feats.includes("leshy-glide"));
    assert.ok(!disciple().offers.ancestry_feats.includes("leshy-glide"));
    // Specialty Crafting's flag comes from the craft picked
    assert.equal(
      hero("artisan", {
        picks: { background_feat: ["specialty-crafting-pottery"] },
        trained: { "background/artisan/artisan_crafting": ["crafting"] },
      }).build.fields.feat_specialty_crafting,
      1,
    );
  }

  // ── bard class feats ──
  {
    const bardSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-bard.json"), "utf8"));
    // the muse feats carry the book's traits (the spell's spellshape and incapacitation traits are in the text)
    for (const id of ["lingering-composition", "fortissimo-composition", "enrapturing-refrain"])
      assert.equal(bardSource.find((feat) => feat.id === id).traits, undefined, id);
    assert.match(bardSource.find((feat) => feat.id === "lingering-composition").text, /free action/u);
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 69 bard feats, by level and name; two names carry Reserved Material and are renamed
    const renamed = { "Ode to Ouroboros": "Deathward Ode", "Pied Piping": "Enrapturing Refrain" };
    const section = inventory.split("### class-bard.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(69\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${renamed[name] ?? name}`))
      .sort();
    assert.equal(listed.length, 69);
    assert.deepEqual(
      bardSource.map((feat) => `${feat.level} ${feat.label}`).sort(),
      listed,
      "bard feat count and names",
    );
    for (const feat of bardSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "bard");
      assert.ok(!/ouroboros|pied|\[/iu.test(feat.label + feat.id), `${feat.id} keeps a reserved name or a bracket`);
      assert.ok(!/ouroboros|pied pip/iu.test(feat.text), `${feat.id} text`);
    }
    // the catalog holds each one, plus two more copies of the repeatable Multifarious Muse
    for (const feat of bardSource) assert.ok(entryOf("feats", feat.id), `${feat.id} is in the catalog`);
    assert.ok(entryOf("feats", "multifarious-muse-3"));

    // a bard sheet as the builder leaves it, and one built straight from fields for the prerequisite checks
    const bardAt = (level, muse, picks = {}) =>
      make({
        fields: { level },
        picks: {
          ancestry: ["human"],
          class: ["bard"],
          advancement: muse ? [`bard-01-muse-${muse}`] : [],
          ...picks,
        },
      });
    const offeredBy = (build, id) => {
      const rule = entryOf("feats", id).offeredWhen;
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };
    const sheetOf = (fields, ranks = {}) => ({ level: 1, abilities: {}, ranks, fields: { class: "bard", ...fields } });

    // a subclass prerequisite: the muse alone opens the feats that name it
    const warrior2 = bardAt(2, "warrior").offers.class_feats;
    assert.ok(warrior2.includes("song-of-strength"));
    for (const id of ["uplifting-overture", "loremasters-etude", "esoteric-polymath"])
      assert.ok(!warrior2.includes(id), `${id} is not a warrior feat`);
    assert.ok(warrior2.includes("well-versed") && warrior2.includes("cantrip-expansion"), "an open feat");
    assert.ok(bardAt(2, "maestro").offers.class_feats.includes("uplifting-overture"));
    assert.ok(!bardAt(2).offers.class_feats.includes("song-of-strength"), "no muse chosen");
    // a skill rank (with the muse): Studious Capacity wants an enigma bard legendary in Occultism
    const enigma = { level: 16, abilities: {}, fields: { class: "bard", bard_muse: "enigma", level: 16 } };
    assert.ok(offeredBy({ ...enigma, ranks: { occultism: "legendary" } }, "studious-capacity"));
    assert.ok(!offeredBy({ ...enigma, ranks: { occultism: "master" } }, "studious-capacity"), "master Occultism");
    assert.ok(
      !offeredBy(
        { ...enigma, fields: { ...enigma.fields, bard_muse: "maestro" }, ranks: { occultism: "legendary" } },
        "studious-capacity",
      ),
      "wrong muse",
    );
    assert.ok(offeredBy({ ...enigma, ranks: { occultism: "expert" } }, "ritual-researcher"));
    assert.ok(!offeredBy({ ...enigma, ranks: { occultism: "trained" } }, "ritual-researcher"), "trained Occultism");
    // another feat: Defensive Coordination wants Rallying Anthem too, and the picked feat sets the flag
    assert.ok(!bardAt(6, "warrior").offers.class_feats.includes("defensive-coordination"));
    const anthem = bardAt(6, "warrior", { class_feats: ["rallying-anthem"] });
    assert.equal(anthem.build.fields.feat_rallying_anthem, 1);
    assert.ok(anthem.offers.class_feats.includes("defensive-coordination"));
    assert.ok(
      !bardAt(6, "maestro", { class_feats: ["rallying-anthem"] }).offers.class_feats.includes("defensive-coordination"),
    );
    // a feat only: Educate Allies needs Well-Versed, whatever the muse
    assert.ok(!bardAt(6, "enigma").offers.class_feats.includes("educate-allies"));
    assert.ok(bardAt(6, "enigma", { class_feats: ["well-versed"] }).offers.class_feats.includes("educate-allies"));
    // Courageous Onslaught needs both Courageous Advance and Courageous Assault
    const onslaught = (fields) =>
      offeredBy({ ...enigma, fields: { ...enigma.fields, ...fields } }, "courageous-onslaught");
    assert.deepEqual(entryOf("feats", "courageous-onslaught").offeredWhen.derived, "offer_courageous_onslaught");
    assert.ok(!onslaught({}), "neither");
    assert.ok(!onslaught({ feat_courageous_assault: 1 }), "Assault alone");
    assert.ok(!onslaught({ feat_courageous_advance: 1 }), "Advance alone");
    assert.ok(onslaught({ feat_courageous_assault: 1, feat_courageous_advance: 1 }), "both");
    // the focus pool: focus_max plus a point for each focus feat's row, never past 3
    const poolMax = (made) => derivedOf(made).get("focus_pool_max");
    assert.deepEqual(definition.sheet.live.pools.find((pool) => pool.id === "focus_points").max, {
      derived: "focus_pool_max",
    });
    assert.deepEqual(
      bardSource
        .filter((feat) => feat.focusPoints)
        .map((feat) => feat.id)
        .sort(),
      [
        "deathward-ode",
        "fatal-aria",
        "fortissimo-composition",
        "hymn-of-healing",
        "lingering-composition",
        "loremasters-etude",
        "enrapturing-refrain",
        "soothing-ballad",
        "symphony-of-the-unfettered-heart",
      ].sort(),
    );
    assert.equal(poolMax(bardAt(2, "warrior")), 1, "the class's own point");
    assert.equal(poolMax(bardAt(2, "maestro")), 2, "the maestro's Lingering Composition");
    assert.equal(
      poolMax(bardAt(4, "enigma", { class_feats: ["hymn-of-healing", "loremasters-etude"] })),
      3,
      "base + 2",
    );
    assert.equal(poolMax(bardAt(2, "warrior", { class_feats: ["hymn-of-healing"] })), 2);
    assert.equal(
      poolMax(bardAt(14, "maestro", { class_feats: ["hymn-of-healing", "soothing-ballad"] })),
      3,
      "capped at 3",
    );
    // no bard feat reads an attribute, and the Engine would refuse a prerequisite on the wrong class
    assert.ok(
      !bardSource.some((feat) => feat.prerequisites?.attribute),
      "no attribute prerequisite among the bard feats",
    );
    assert.ok(!offeredBy({ level: 2, abilities: {}, ranks: {}, fields: { class: "wizard" } }, "well-versed"));

    // the muse grants its 1st-level feat once, whether or not the class step picks it, and the step shows it held
    const heldFeat = (made, id) => {
      const wanted = entryOf("feats", id).rows;
      return wanted.every((row) =>
        made.build.rows.some((each) => each.list === row.list && each._catalog === `feats/${id}`),
      );
    };
    const featRowCount = (made, name) =>
      made.build.rows.filter((row) => row.list === "features" && row.values.name === name).length;
    for (const [muse, feat, label] of [
      ["enigma", "bardic-lore", "Bardic Lore"],
      ["maestro", "lingering-composition", "Lingering Composition"],
      ["polymath", "versatile-performance", "Versatile Performance"],
      ["warrior", "martial-performance", "Martial Performance"],
    ]) {
      assert.equal(entryOf("advancement", `bard-01-muse-${muse}`).grants.entries.add[0].ids[0], feat);
      const given = bardAt(2, muse);
      assert.equal(featRowCount(given, label), 1, `${muse}: one row`);
      assert.ok(heldFeat(given, feat), `${muse}: held`);
      assert.ok(given.visible.includes("class_feats"));
      assert.ok(given.offers.class_feats.includes(feat), `${muse}: offered at the class step`);
      assert.equal(
        featRowCount(bardAt(2, muse, { class_feats: [feat] }), label),
        1,
        `${muse}: picked too, still one row`,
      );
    }
    // Bardic Lore writes its Lore row
    assert.ok(
      bardAt(1, "enigma").build.rows.some(
        (row) => row.list === "lore" && row.values.subject === "Bardic Lore" && row.values.rank === "trained",
      ),
    );

    // Versatile Performance: the Performance rank meets a skill feat's rank in Deception, Diplomacy or Intimidation
    assert.equal(bardAt(1, "polymath").build.fields.feat_versatile_performance, 1, "the muse sets the flag");
    const standsIn = (id, fields, ranks, level = 15) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks, fields: { level, ...fields } };
      return (rule.derived ? evaluateSheet(definition, build).derived.get(rule.derived) : build.fields[rule.field]) > 0;
    };
    const performer = { feat_versatile_performance: 1 };
    assert.ok(standsIn("confabulator", performer, { performance: "expert" }), "expert Performance for Deception");
    assert.ok(!standsIn("confabulator", {}, { performance: "expert" }), "without the feat");
    assert.ok(!standsIn("confabulator", performer, { performance: "trained" }), "trained Performance");
    assert.ok(standsIn("confabulator", {}, { deception: "expert" }), "the skill's own rank still counts");
    assert.ok(standsIn("confabulator", performer, { deception: "expert" }));
    assert.ok(standsIn("glad-hand", performer, { performance: "expert" }), "Diplomacy");
    assert.ok(standsIn("battle-cry", performer, { performance: "master" }), "master Intimidation");
    assert.ok(!standsIn("battle-cry", performer, { performance: "expert", intimidation: "trained" }));
    // only skill feats: a class feat's Deception rank is the skill's own
    assert.ok(!standsIn("convincing-illusion", { ...performer, class: "wizard" }, { performance: "legendary" }));
    assert.ok(standsIn("convincing-illusion", { class: "wizard" }, { deception: "expert" }));

    // Eclectic Skill: the untrained bonus is the level, not twice it beside Untrained Improvisation
    const untrainedAt = (fields) =>
      evaluateSheet(definition, {
        level: 8,
        abilities: {},
        ranks: {},
        fields: { class: "bard", level: 8, ...fields },
      }).checks.get("athletics");
    const plain = untrainedAt({});
    assert.equal(untrainedAt({ feat_eclectic_skill: 1 }) - plain, 8);
    assert.equal(untrainedAt({ feat_untrained_improvisation: 1 }) - plain, 8);
    assert.equal(untrainedAt({ feat_eclectic_skill: 1, feat_untrained_improvisation: 1 }) - plain, 8);
    assert.equal(
      bardAt(8, "polymath", { class_feats: ["eclectic-skill"] }).build.fields.feat_eclectic_skill,
      undefined,
      "Eclectic Skill needs master Occultism, which a fresh sheet lacks",
    );
    // Perfect Encore: one more 10th-rank slot than the 1 a 19th-level bard has
    assert.equal(bardAt(20, "enigma").build.fields.slots_10_max, 1);
    const encore = bardAt(20, "enigma", { class_feats: ["perfect-encore"] });
    assert.equal(encore.build.fields.slots_10_max, 2);

    // Multifarious Muse is taken once per muse type other than the bard's own: 3 copies, one after the other
    const muses = (made) => made.offers.class_feats.filter((id) => id.startsWith("multifarious-muse"));
    assert.deepEqual(muses(bardAt(2, "enigma")), ["multifarious-muse"]);
    assert.deepEqual(muses(bardAt(4, "enigma", { class_feats: ["multifarious-muse"] })), [
      "multifarious-muse",
      "multifarious-muse-2",
    ]);
  }

  // ── cleric class feats ──
  {
    const clericSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-cleric.json"), "utf8"));
    assert.deepEqual(clericSource.find((feat) => feat.id === "premonition-of-avoidance").traits, [
      "divine",
      "prediction",
    ]);
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 69 cleric feats, by level and name; Void Siphon drops its class tag and Deity's Protection
    // becomes Patron's Protection (the package has no deities)
    const renamed = { "Void Siphon (Cleric)": "Void Siphon", "Deity's Protection": "Patron's Protection" };
    const section = inventory.split("### class-cleric.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(69\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${renamed[name] ?? name}`))
      .sort();
    assert.equal(listed.length, 69);
    assert.deepEqual(
      clericSource.map((feat) => `${feat.level} ${feat.label.replace("’", "'")}`).sort(),
      listed.map((each) => each.replace("’", "'")),
      "cleric feat count and names",
    );
    for (const feat of clericSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "cleric");
      assert.ok(
        !/\[|\(cleric\)|deity|deities/iu.test(feat.label + feat.id + feat.text + (feat.prerequisites?.text ?? "")),
        feat.id,
      );
    }
    // the catalog holds each one, plus one more copy each of the repeatable Domain Initiate and Advanced Domain
    for (const feat of clericSource) assert.ok(entryOf("feats", feat.id), `${feat.id} is in the catalog`);
    assert.ok(entryOf("feats", "domain-initiate-2") && entryOf("feats", "advanced-domain-2"));
    assert.deepEqual(
      clericSource.filter((feat) => feat.repeatable).map((feat) => [feat.id, feat.repeatable]),
      [
        ["domain-initiate", 2],
        ["advanced-domain", 2],
      ],
    );

    const clericPicks = (level, doctrine, picks = {}, fields = {}) =>
      make({
        fields: { level, ...fields },
        picks: {
          ancestry: ["human"],
          class: ["cleric"],
          advancement: doctrine ? [`cleric-01-doctrine-${doctrine}`] : [],
          ...picks,
        },
        trainedChoices: { "advancement/cleric-01-note-skill/cleric_note_skill": ["diplomacy"] },
      });
    const offered = (made) => made.offers.class_feats;
    // an offer straight from fields, for the prerequisites a pick cannot reach
    const clericOffer = (id, fields, level = 20) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks: {}, fields: { class: "cleric", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };

    // font gates the offer: a harm-font feat is offered to a harm font and refused to a heal font, and the reverse
    assert.ok(clericOffer("harming-hands", { divine_font: "harm" }));
    assert.ok(!clericOffer("harming-hands", { divine_font: "heal" }));
    assert.ok(clericOffer("healing-hands", { divine_font: "heal" }));
    assert.ok(!clericOffer("healing-hands", { divine_font: "harm" }));
    for (const id of ["restorative-channel"]) assert.ok(!clericOffer(id, { divine_font: "harm" }), id);
    assert.ok(
      clericOffer("heroic-recovery", { divine_font: "heal" }) &&
        !clericOffer("heroic-recovery", { divine_font: "harm" }),
    );
    assert.ok(!offered(clericPicks(2, "cloistered", {}, { divine_font: "heal" })).includes("harming-hands"));
    assert.ok(offered(clericPicks(2, "cloistered", {}, { divine_font: "harm" })).includes("harming-hands"));
    // sanctification: Eternal Blessing holy only, Eternal Bane unholy only, Sanctify Armament either but not none
    assert.ok(clericOffer("eternal-blessing", { sanctification: "holy" }, 16));
    assert.ok(!clericOffer("eternal-blessing", { sanctification: "unholy" }, 16));
    assert.ok(!clericOffer("eternal-blessing", { sanctification: "none" }, 16));
    assert.ok(clericOffer("eternal-bane", { sanctification: "unholy" }, 16));
    assert.ok(!clericOffer("eternal-bane", { sanctification: "holy" }, 16));
    for (const [id, level] of [
      ["sanctify-armament", 8],
      ["divine-castigation", 2],
    ]) {
      assert.ok(clericOffer(id, { sanctification: "holy" }, level), `${id} holy`);
      assert.ok(clericOffer(id, { sanctification: "unholy" }, level), `${id} unholy`);
      assert.ok(!clericOffer(id, { sanctification: "none" }, level), `${id} none`);
    }
    // a subclass: Warpriest's Armor only for a warpriest
    assert.ok(offered(clericPicks(2, "warpriest")).includes("warpriests-armor"));
    assert.ok(!offered(clericPicks(2, "cloistered")).includes("warpriests-armor"));
    // another feat: Magic Hands needs Healing Hands, and a picked feat sets the flag
    assert.ok(!offered(clericPicks(6, "cloistered")).includes("magic-hands"));
    const hands = clericPicks(6, "cloistered", { class_feats: ["healing-hands"] });
    assert.equal(hands.build.fields.feat_healing_hands, 1);
    assert.ok(offered(hands).includes("magic-hands"));
    // Channeling Block wants Shield Block, which a warpriest holds from the doctrine and a cloistered cleric lacks
    assert.ok(offered(clericPicks(14, "warpriest")).includes("channeling-block"));
    assert.ok(!offered(clericPicks(14, "cloistered")).includes("channeling-block"));
    // no cleric feat reads a skill rank or an attribute (Replenishment of War's weapon rank is text only)
    assert.ok(!clericSource.some((feat) => feat.prerequisites?.skill || feat.prerequisites?.attribute));

    // the doctrine grants point at real entries and set their feat flags
    for (const [doctrine, id, catalogType] of [
      ["cloistered", "domain-initiate", "class"],
      ["warpriest", "shield-block", "general"],
    ]) {
      const grants = entryOf("advancement", `cleric-01-doctrine-${doctrine}`).grants;
      assert.deepEqual(grants.entries.add, [{ catalog: "feats", ids: [id] }]);
      assert.equal(entryOf("feats", id).filters.type, catalogType);
      assert.equal(grants.sets[`feat_${id.replace(/-/gu, "_")}`], 1, `${doctrine} sets the flag`);
      assert.ok(definition.sheet.fields.some((field) => field.id === `feat_${id.replace(/-/gu, "_")}`));
    }
    // Domain Initiate granted, once: one row, held, and Advanced Domain follows from it
    const cloistered = clericPicks(8, "cloistered");
    const rowCount = (made, name) =>
      made.build.rows.filter((row) => row.list === "features" && row.values.name === name).length;
    assert.equal(rowCount(cloistered, "Domain Initiate"), 1);
    assert.ok(offered(cloistered).includes("advanced-domain") && offered(cloistered).includes("domain-initiate-2"));
    assert.equal(rowCount(clericPicks(8, "cloistered", { class_feats: ["domain-initiate"] }), "Domain Initiate"), 1);
    assert.equal(rowCount(clericPicks(2, "warpriest"), "Shield Block"), 1);
    assert.ok(!offered(clericPicks(8, "warpriest")).includes("advanced-domain"), "no Domain Initiate");
    assert.ok(offered(clericPicks(2, "warpriest", { class_feats: ["domain-initiate"] })).includes("domain-initiate-2"));
    // Advanced Domain's second copy needs Domain Initiate's second copy; the doctrine grants only the first
    assert.ok(
      !offered(clericPicks(10, "cloistered", { class_feats: ["advanced-domain"] })).includes("advanced-domain-2"),
    );
    const bothDomains = clericPicks(10, "cloistered", { class_feats: ["domain-initiate-2", "advanced-domain"] });
    assert.equal(bothDomains.build.fields.feat_domain_initiate_2, 1, "the picked second copy sets its flag");
    assert.ok(offered(bothDomains).includes("advanced-domain-2"));
    assert.ok(!clericOffer("advanced-domain-2", { feat_domain_initiate: 1, feat_advanced_domain: 1 }, 10));
    assert.ok(
      clericOffer(
        "advanced-domain-2",
        { feat_domain_initiate: 1, feat_domain_initiate_2: 1, feat_advanced_domain: 1 },
        10,
      ),
    );

    // the focus pool: Domain Initiate and Advanced Domain each add a point (copies too), at most 3
    const poolMax = (made) => derivedOf(made).get("focus_pool_max");
    assert.deepEqual(
      clericSource.filter((feat) => feat.focusPoints).map((feat) => feat.id),
      ["domain-initiate", "advanced-domain"],
    );
    assert.equal(poolMax(clericPicks(2, "warpriest")), 0);
    assert.equal(poolMax(cloistered), 1);
    assert.equal(poolMax(clericPicks(8, "cloistered", { class_feats: ["domain-initiate-2"] })), 2, "second copy");
    assert.equal(poolMax(clericPicks(8, "cloistered", { class_feats: ["domain-initiate-2", "advanced-domain"] })), 3);
    assert.equal(
      poolMax(
        clericPicks(10, "cloistered", { class_feats: ["domain-initiate-2", "advanced-domain", "advanced-domain-2"] }),
      ),
      3,
      "capped at 3",
    );

    // Warpriest's Armor: heavy armor trained, expert from 13th; Armor Proficiency no longer offers heavy
    const heavyRank = (made) =>
      made.build.rows.find((row) => row.list === "training" && row.values.name === "Heavy armor")?.values.rank;
    assert.equal(heavyRank(clericPicks(2, "warpriest", { class_feats: ["warpriests-armor"] })), "trained");
    // the Engine rewrites the row's rank by level; the entry's scaled steps say what it becomes
    const scaled = entryOf("feats", "warpriests-armor").rows.find((row) => row.scaled).scaled.rank.texts;
    assert.deepEqual(scaled, [
      [1, "trained"],
      [13, "expert"],
    ]);
    assert.equal(heavyRank(clericPicks(2, "warpriest")), undefined);
    const heavyOpen = (made) => derivedOf(made).get("armor_heavy_open");
    assert.equal(heavyOpen(clericPicks(2, "warpriest")), 1);
    assert.equal(heavyOpen(clericPicks(2, "warpriest", { class_feats: ["warpriests-armor"] })), 0);

    // Maker of Miracles: one more 10th-rank slot than a 19th-level cleric has
    assert.equal(clericPicks(20, "cloistered").build.fields.slots_10_max, 1);
    assert.equal(clericPicks(20, "cloistered", { class_feats: ["maker-of-miracles"] }).build.fields.slots_10_max, 2);

    // the Engine allows at most 12 terms in a derived sum (the focus pool's row counts go in groups)
    for (const each of definition.sheet.derived)
      assert.ok((each.of?.length ?? 0) <= 12, `${each.id} has too many terms`);
    // a feat several classes share has one name and one text in every class file
    {
      const byName = new Map();
      for (const file of (await readdir(join(sourceDir, "feats"))).filter((each) => each.startsWith("class-"))) {
        for (const feat of JSON.parse(await readFile(join(sourceDir, "feats", file), "utf8"))) {
          byName.set(feat.label, [...(byName.get(feat.label) ?? []), { file, text: feat.text }]);
        }
      }
      const shared = [...byName].filter(([, copies]) => copies.length > 1);
      assert.ok(shared.length >= 3, "Reach Spell, Cantrip Expansion and Steady Spellcasting are shared");
      for (const [name, copies] of shared)
        assert.ok(
          copies.every((copy) => copy.text === copies[0].text),
          `${name} reads the same in every class file`,
        );
    }
    // the renamed ids
    for (const id of ["patrons-protection", "void-siphon", "reach-spell-cleric"]) assert.ok(entryOf("feats", id), id);
    assert.ok(!entryOf("feats", "deitys-protection") && !entryOf("feats", "void-siphon-cleric"));
  }

  // ── druid class feats ──
  {
    const druidSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-druid.json"), "utf8"));
    assert.deepEqual(druidSource.find((feat) => feat.id === "snowdrift-spell").traits, ["cold", "spellshape"]);
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 63 druid feats, by level and name; no name needs a rewrite (the bracketed class stays)
    const section = inventory.split("### class-druid.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(63\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${name}`))
      .sort();
    assert.equal(listed.length, 63);
    assert.deepEqual(
      druidSource.map((feat) => `${feat.level} ${feat.label.replace("’", "'")}`).sort(),
      listed.map((each) => each.replace("’", "'")),
      "druid feat count and names",
    );
    for (const feat of druidSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "druid");
      assert.ok(!/\[/u.test(feat.label + feat.id), `${feat.id} keeps a bracket`);
    }
    // same-name feats keep (Druid) and an id ending -druid; Animal Companion is the one shared with the ranger
    for (const id of [
      "animal-empathy-druid",
      "mature-animal-companion-druid",
      "incredible-companion-druid",
      "side-by-side-druid",
      "specialized-companion-druid",
      "reach-spell-druid",
      "steady-spellcasting-druid",
      "effortless-concentration-druid",
    ])
      assert.ok(
        druidSource.some((feat) => feat.id === id),
        id,
      );
    assert.ok(druidSource.some((feat) => feat.id === "animal-companion" && feat.label === "Animal Companion"));
    for (const feat of druidSource.filter((each) => /\(Druid\)/u.test(each.label)))
      assert.ok(feat.id.endsWith("-druid"), feat.id);
    // the catalog holds each one, plus the extra copies of the three repeatable feats
    for (const feat of druidSource) assert.ok(entryOf("feats", feat.id), `${feat.id} is in the catalog`);
    assert.deepEqual(
      druidSource.filter((feat) => feat.repeatable).map((feat) => [feat.id, feat.repeatable]),
      [
        ["order-explorer", 3],
        ["order-magic", 3],
        ["specialized-companion-druid", 3],
      ],
    );
    for (const id of ["order-explorer", "order-magic", "specialized-companion-druid"])
      assert.ok(entryOf("feats", `${id}-3`) && !entryOf("feats", `${id}-4`), id);

    const druidAt = (level, order, picks = {}) =>
      make({
        fields: { level },
        picks: {
          ancestry: ["human"],
          class: ["druid"],
          advancement: order ? [`druid-01-order-${order}`] : [],
          ...picks,
        },
      });
    const druidOffer = (id, fields, ranks = {}, level = 20, abilities = {}) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities, ranks, fields: { class: "druid", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };
    const offeredNow = (made) => made.offers.class_feats;

    // a subclass: leaf and storm feats only for that order
    assert.ok(offeredNow(druidAt(4, "leaf")).includes("forest-passage"));
    assert.ok(!offeredNow(druidAt(4, "storm")).includes("forest-passage"));
    assert.ok(!offeredNow(druidAt(4)).includes("forest-passage"), "no order");
    assert.ok(offeredNow(druidAt(4, "storm")).includes("snowdrift-spell"));
    assert.ok(!offeredNow(druidAt(4, "leaf")).includes("snowdrift-spell"));
    assert.ok(offeredNow(druidAt(2)).includes("poison-resistance"), "an open feat");
    // a skill rank: Deimatic Display (trained Intimidation) and Wandering Oasis (master Survival)
    assert.ok(druidOffer("deimatic-display", {}, { intimidation: "trained" }));
    assert.ok(!druidOffer("deimatic-display", {}, {}), "untrained");
    assert.ok(druidOffer("wandering-oasis", {}, { survival: "master" }));
    assert.ok(!druidOffer("wandering-oasis", {}, { survival: "expert" }), "expert Survival");
    // an attribute and a feat together: Perfect Form Control wants Strength +4 and Form Control
    const control = (fields, strength) => druidOffer("perfect-form-control", fields, {}, 18, { str: strength });
    assert.ok(control({ feat_form_control: 1 }, 4));
    assert.ok(!control({ feat_form_control: 1 }, 3), "Strength +3");
    assert.ok(!control({}, 4), "no Form Control");
    // another feat: the shapes need Untamed Form, and a picked feat sets the flag
    assert.ok(!offeredNow(druidAt(4, "leaf")).includes("anthropomorphic-shape"));
    assert.ok(offeredNow(druidAt(4, "untamed")).includes("anthropomorphic-shape"));
    assert.equal(druidAt(6, "leaf", { class_feats: ["verdant-weapon"] }).build.fields.feat_verdant_weapon, 1);
    assert.ok(druidOffer("pristine-weapon", { feat_verdant_weapon: 1 }, {}, 10));
    assert.ok(!druidOffer("pristine-weapon", {}, {}, 10));
    // Plant Shape: the leaf order or Untamed Form
    assert.ok(druidOffer("plant-shape", { druid_order: "leaf" }, {}, 10));
    assert.ok(druidOffer("plant-shape", { feat_untamed_form: 1 }, {}, 10));
    assert.ok(!druidOffer("plant-shape", { druid_order: "storm" }, {}, 10));
    // Reactive Transformation: Untamed Form and any one of four shapes
    assert.ok(druidOffer("reactive-transformation", { feat_untamed_form: 1, feat_plant_shape: 1 }, {}, 14));
    assert.ok(druidOffer("reactive-transformation", { feat_untamed_form: 1, feat_soaring_shape: 1 }, {}, 14));
    assert.ok(!druidOffer("reactive-transformation", { feat_untamed_form: 1 }, {}, 14), "no shape");
    assert.ok(!druidOffer("reactive-transformation", { feat_plant_shape: 1 }, {}, 14), "no Untamed Form");
    // the companion line: Animal Companion, Mature, Incredible, then Specialized and Primal Howl
    assert.ok(druidOffer("mature-animal-companion-druid", { feat_animal_companion: 1 }, {}, 4));
    assert.ok(!druidOffer("mature-animal-companion-druid", {}, {}, 4));
    assert.ok(druidOffer("incredible-companion-druid", { feat_mature_animal_companion_druid: 1 }, {}, 8));
    assert.ok(druidOffer("specialized-companion-druid", { feat_incredible_companion_druid: 1 }, {}, 14));
    assert.ok(druidOffer("primal-howl", { feat_incredible_companion_druid: 1 }, {}, 10));
    // True Shapeshifter needs both Dragon Shape and Untamed Form
    assert.ok(druidOffer("true-shapeshifter", { feat_dragon_shape: 1, feat_untamed_form: 1 }, {}, 20));
    assert.ok(!druidOffer("true-shapeshifter", { feat_dragon_shape: 1 }, {}, 20));
    // Order Magic follows Order Explorer, and Order Explorer's copies chain
    assert.ok(druidOffer("order-magic", { feat_order_explorer: 1 }, {}, 4));
    assert.ok(!druidOffer("order-magic", {}, {}, 4));
    // copy n of Order Magic needs copy n of Order Explorer as well as Order Magic copy n-1
    const explored = { feat_order_explorer: 1, feat_order_magic: 1 };
    assert.ok(!druidOffer("order-magic-2", explored, {}, 8), "one Order Explorer");
    assert.ok(druidOffer("order-magic-2", { ...explored, feat_order_explorer_2: 1 }, {}, 8));
    const twice = { ...explored, feat_order_explorer_2: 1, feat_order_magic_2: 1 };
    assert.ok(!druidOffer("order-magic-3", twice, {}, 8), "two Order Explorers");
    assert.ok(druidOffer("order-magic-3", { ...twice, feat_order_explorer_3: 1 }, {}, 8));
    // the third Order Explorer sets the flag the third Order Magic reads
    const thrice = druidAt(10, "leaf", {
      class_feats: ["order-explorer", "order-explorer-2", "order-explorer-3", "order-magic", "order-magic-2"],
    });
    assert.equal(thrice.build.fields.feat_order_explorer_3, 1);
    assert.ok(offeredNow(thrice).includes("order-magic-3"));
    assert.ok(
      !offeredNow(druidAt(8, "leaf", { class_feats: ["order-explorer", "order-magic"] })).includes("order-magic-2"),
    );
    const explorers = (made) => offeredNow(made).filter((id) => id.startsWith("order-explorer"));
    assert.deepEqual(explorers(druidAt(2, "leaf")), ["order-explorer"]);
    assert.deepEqual(explorers(druidAt(4, "leaf", { class_feats: ["order-explorer"] })), [
      "order-explorer",
      "order-explorer-2",
    ]);

    // the order grants its 1st-level feat once, whether or not the class step picks it, and the step shows it held
    const heldFeat = (made, id) => {
      const wanted = entryOf("feats", id).rows ?? [];
      return wanted.every((row) =>
        made.build.rows.some((each) => each.list === row.list && each._catalog === `feats/${id}`),
      );
    };
    const featRowCount = (made, name) =>
      made.build.rows.filter((row) => row.list === "features" && row.values.name === name).length;
    // (the order's spell, and Untamed Form's own spell, are written beside it: see the druid focus spells below)
    for (const [order, feat, label, spells] of [
      ["animal", "animal-companion", "Animal Companion", ["heal-animal"]],
      ["leaf", "leshy-familiar", "Leshy Familiar", ["cornucopia"]],
      ["storm", "storm-born", "Storm Born", ["tempest-surge"]],
      ["untamed", "untamed-form", "Untamed Form", ["untamed-shift"]],
    ]) {
      assert.deepEqual(entryOf("advancement", `druid-01-order-${order}`).grants.entries.add, [
        { catalog: "feats", ids: [feat] },
        { catalog: "spells", ids: spells },
        ...(feat === "untamed-form" ? [{ catalog: "spells", ids: ["untamed-form"] }] : []),
      ]);
      const given = druidAt(2, order);
      assert.equal(featRowCount(given, label), 1, `${order}: one row`);
      assert.ok(heldFeat(given, feat), `${order}: held`);
      assert.ok(offeredNow(given).includes(feat), `${order}: offered at the class step`);
      assert.equal(featRowCount(druidAt(2, order, { class_feats: [feat] }), label), 1, `${order}: picked too, one row`);
    }
    // the two a later feat names set their flags when the order grants them
    assert.equal(druidAt(2, "untamed").build.fields.feat_untamed_form, 1);
    assert.equal(druidAt(2, "animal").build.fields.feat_animal_companion, 1);
    assert.ok(offeredNow(druidAt(4, "untamed")).includes("form-control"));
    assert.ok(offeredNow(druidAt(4, "animal")).includes("mature-animal-companion-druid"));
    assert.ok(!offeredNow(druidAt(4, "leaf")).includes("mature-animal-companion-druid"));
    assert.ok(offeredNow(druidAt(10, "leaf")).includes("plant-shape"));

    // Hierophant's Power: one more 10th-rank slot than the 1 a 19th-level druid has; no other druid feat has a grant
    assert.equal(druidAt(20, "leaf").build.fields.slots_10_max, 1);
    assert.equal(druidAt(20, "leaf", { class_feats: ["hierophants-power"] }).build.fields.slots_10_max, 2);
    assert.deepEqual(
      druidSource.filter((feat) => feat.grants).map((feat) => feat.id),
      ["hierophants-power"],
    );

    // the focus pool: a feat that gives an order spell adds a point (Order Magic copies too), at most 3
    const poolMax = (made) => derivedOf(made).get("focus_pool_max");
    assert.deepEqual(
      druidSource
        .filter((feat) => feat.focusPoints)
        .map((feat) => feat.id)
        .sort(),
      ["impaling-briars", "invoke-disaster", "order-magic", "primal-summons", "untamed-form", "wind-caller"],
    );
    assert.equal(poolMax(druidAt(2, "storm")), 1, "the order's own point");
    assert.equal(poolMax(druidAt(2, "untamed")), 2, "untamed shift and the Untamed Form spell");
    assert.equal(poolMax(druidAt(8, "storm", { class_feats: ["wind-caller"] })), 2);
    assert.equal(
      poolMax(
        druidAt(18, "storm", { class_feats: ["wind-caller", "invoke-disaster", "primal-summons", "call-of-the-wild"] }),
      ),
      3,
      "capped at 3",
    );
  }

  // ── fighter class feats ──
  {
    const fighterSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-fighter.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 92 fighter feats, by level and name; the bracketed class stays on the seven same-name feats
    const section = inventory.split("### class-fighter.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(92\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${name}`))
      .sort();
    assert.equal(listed.length, 92);
    assert.deepEqual(
      fighterSource.map((feat) => `${feat.level} ${feat.label}`).sort(),
      listed,
      "fighter feat count and names",
    );
    for (const feat of fighterSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "fighter");
      assert.ok(!/\[/u.test(feat.label + feat.id), `${feat.id} keeps a bracket`);
      assert.ok(entryOf("feats", feat.id), `${feat.id} is in the catalog`);
    }
    // only the names another class also uses keep (Fighter); every fighter id still ends -fighter; Twin Parry and
    // Twin Riposte are the ranger's too
    assert.deepEqual(
      fighterSource
        .filter((feat) => /\(Fighter\)/u.test(feat.label))
        .map((feat) => feat.id)
        .sort(),
      ["improved-twin-riposte-fighter", "ricochet-stance-fighter"],
    );
    for (const id of ["twin-parry", "twin-riposte", "blind-fight", "impossible-volley"])
      assert.ok(
        fighterSource.some((feat) => feat.id === id),
        `${id} keeps the bare id`,
      );
    // no fighter feat repeats, and the sheet holds none of their effects: no mechanics, no grants
    for (const feat of fighterSource) {
      assert.equal(feat.repeatable, undefined, feat.id);
      assert.equal(feat.mechanics, undefined, feat.id);
      assert.equal(feat.grants, undefined, feat.id);
      assert.equal(feat.focusPoints, undefined, feat.id);
    }

    const fighterAt = (level, picks = {}) =>
      make({ fields: { level }, picks: { ancestry: ["human"], class: ["fighter"], ...picks } });
    const fighterOffer = (id, fields, ranks = {}, level = 20) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks, fields: { class: "fighter", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };

    // the 1st-level class feat slot: a level 1 fighter is offered the eight 1st-level fighter feats and no other
    assert.deepEqual(
      [...fighterAt(1).offers.class_feats].sort(),
      fighterSource
        .filter((feat) => feat.level === 1)
        .map((feat) => feat.id)
        .sort(),
    );
    assert.equal(fighterSource.filter((feat) => feat.level === 1).length, 8);
    assert.ok(!fighterAt(1).offers.class_feats.includes("reach-spell"), "no other class's feats");
    assert.ok(fighterAt(2).offers.class_feats.includes("lunge"));
    assert.ok(!fighterAt(2).offers.class_feats.includes("barreling-charge"), "level 4");
    // a class feat row says it is a class feat
    assert.ok(
      fighterAt(1, { class_feats: ["double-slice"] }).build.rows.some((row) => row.values?.name === "Double Slice"),
    );

    // a skill rank: the Athletics feats need trained Athletics
    for (const id of ["barreling-charge", "slam-down", "disarming-stance", "disarming-twist"]) {
      assert.ok(fighterOffer(id, {}, { athletics: "trained" }, 10), `${id} trained`);
      assert.ok(!fighterOffer(id, {}, {}, 10), `${id} untrained`);
    }
    // another feat: a picked feat sets its flag, and the feat that needs it reads the flag
    assert.equal(fighterAt(2, { class_feats: ["lunge"] }).build.fields.feat_lunge, 1);
    assert.ok(fighterOffer("lunging-stance", { feat_lunge: 1 }, {}, 12));
    assert.ok(!fighterOffer("lunging-stance", {}, {}, 12));
    assert.ok(fighterOffer("triple-shot", { feat_double_shot: 1 }, {}, 6));
    assert.ok(!fighterOffer("triple-shot", {}, {}, 6));
    assert.ok(fighterOffer("multishot-stance", { feat_triple_shot: 1 }, {}, 16));
    assert.ok(fighterOffer("improved-dueling-riposte", { feat_dueling_riposte: 1 }, {}, 12));
    assert.ok(!fighterOffer("improved-dueling-riposte", { feat_dueling_parry_fighter: 1 }, {}, 12));
    // Twin Riposte only requires benefiting from Twin Parry (a Requirement in the text), so no feat gate
    assert.ok(fighterOffer("twin-riposte", {}, {}, 10));
    assert.equal(fighterSource.find((feat) => feat.id === "twin-riposte").prerequisites, undefined);
    // Ultimate Flexibility is common in the remaster
    assert.ok(!(fighterSource.find((feat) => feat.id === "ultimate-flexibility").traits ?? []).includes("uncommon"));
    assert.ok(fighterOffer("master-of-many-styles", { feat_opening_stance_fighter: 1 }, {}, 16));
    assert.ok(!fighterOffer("master-of-many-styles", {}, {}, 16));
    // either of two feats is enough
    for (const id of ["powerful-shove", "flinging-shove"]) {
      assert.ok(fighterOffer(id, { feat_aggressive_block: 1 }, {}, 12), `${id} with Aggressive Block`);
      assert.ok(fighterOffer(id, { feat_brutish_shove: 1 }, {}, 12), `${id} with Brutish Shove`);
      assert.ok(!fighterOffer(id, {}, {}, 12), `${id} with neither`);
    }
    // a fighter always has Shield Block, Reactive Strike and bravery, so the feats that name them carry no key
    for (const id of ["shield-warden", "quick-shield-block", "disorienting-opening", "resounding-bravery"])
      assert.deepEqual(entryOf("feats", id).offeredWhen, { derived: "is_class_fighter" }, id);
    // the flags the feats read: seventeen fields, each declared
    const flagged = [
      "aggressive_block",
      "brutish_shove",
      "vicious_swing",
      "double_shot",
      "dueling_parry_fighter",
      "slam_down",
      "barreling_charge",
      "dueling_riposte",
      "incredible_aim",
      "lunge",
      "twin_riposte",
      "double_slice",
      "reflexive_shield",
      "opening_stance_fighter",
      "triple_shot",
      "twin_parry",
      "cut_from_the_air",
    ];
    for (const flag of flagged)
      assert.ok(
        definition.sheet.fields.some((field) => field.id === `feat_${flag}`),
        `feat_${flag} is a field`,
      );
  }

  // ── ranger class feats ──
  {
    const rangerSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-ranger.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 61 ranger feats, by level and name; the bracketed class stays on the same-name feats
    const section = inventory.split("### class-ranger.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(61\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${name}`))
      .sort();
    assert.equal(listed.length, 61);
    assert.deepEqual(
      rangerSource.map((feat) => `${feat.level} ${feat.label.replace("’", "'")}`).sort(),
      listed.map((each) => each.replace("’", "'")),
      "ranger feat count and names",
    );
    for (const feat of rangerSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "ranger");
      assert.ok(!/\[/u.test(feat.label + feat.id), `${feat.id} keeps a bracket`);
      assert.ok(entryOf("feats", feat.id), `${feat.id} is in the catalog`);
      // the sheet holds none of their effects: no mechanics, and no grants but Initiate Warden's spellcasting
      assert.equal(feat.mechanics, undefined, feat.id);
      if (feat.id !== "initiate-warden") assert.equal(feat.grants, undefined, feat.id);
    }
    // same-name feats keep (Ranger) and an id ending -ranger
    assert.deepEqual(
      rangerSource
        .filter((feat) => /\(Ranger\)/u.test(feat.label))
        .map((feat) => feat.id)
        .sort(),
      [
        "animal-empathy-ranger",
        "improved-twin-riposte-ranger",
        "incredible-companion-ranger",
        "mature-animal-companion-ranger",
        "side-by-side-ranger",
        "specialized-companion-ranger",
      ],
    );
    // feats the ranger shares with the druid and the fighter: same label, same text, an id ending -ranger
    const druidFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-druid.json"), "utf8"));
    const fighterFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-fighter.json"), "utf8"));
    for (const [from, id, mine] of [
      [druidFeats, "animal-companion", "animal-companion-ranger"],
      [fighterFeats, "twin-parry", "twin-parry-ranger"],
      [fighterFeats, "twin-riposte", "twin-riposte-ranger"],
      [fighterFeats, "blind-fight", "blind-fight-ranger"],
      [fighterFeats, "impossible-volley", "impossible-volley-ranger"],
    ]) {
      const theirs = from.find((feat) => feat.id === id);
      const copy = rangerSource.find((feat) => feat.id === mine);
      assert.equal(copy.label, theirs.label, mine);
      assert.equal(copy.text, theirs.text, mine);
      assert.equal(copy.level, theirs.level, mine);
    }
    // the druid's Animal Companion needs the animal order; the ranger's copy has no prerequisite at all
    assert.equal(rangerSource.find((feat) => feat.id === "animal-companion-ranger").prerequisites, undefined);
    assert.equal(entryOf("feats", "animal-companion-ranger").offeredWhen?.derived, "is_class_ranger");
    assert.equal(rangerSource.find((feat) => feat.id === "twin-riposte-ranger").prerequisites, undefined);
    // Swift Tracker needs Experienced Tracker as well as expert Survival
    assert.equal(rangerSource.find((feat) => feat.id === "swift-tracker").prerequisites.feat, "experienced-tracker");

    const rangerAt = (level, picks = {}) =>
      make({ fields: { level }, picks: { ancestry: ["human"], class: ["ranger"], ...picks } });
    const rangerOffer = (id, fields, ranks = {}, level = 20) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks, fields: { class: "ranger", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };

    // the 1st-level class feat slot: a level 1 ranger is offered the six 1st-level ranger feats and no other
    const firstLevel = rangerSource.filter((feat) => feat.level === 1).map((feat) => feat.id);
    assert.equal(firstLevel.length, 6);
    assert.deepEqual([...rangerAt(1).offers.class_feats].sort(), [...firstLevel].sort());
    assert.ok(!rangerAt(1).offers.class_feats.includes("lunge"), "no other class's feats");
    assert.ok(rangerAt(2).offers.class_feats.includes("hunters-aim"));
    assert.ok(!rangerAt(2).offers.class_feats.includes("far-shot"), "level 4");
    // a class feat row says it is a class feat
    assert.ok(
      rangerAt(1, { class_feats: ["monster-hunter"] }).build.rows.some((row) => row.values?.name === "Monster Hunter"),
    );
    // hunter's edge grants no feat
    assert.ok(
      entriesOf("advancement")
        .filter((each) => each.id.startsWith("ranger-01-edge"))
        .every((each) => !each.grants?.entries),
    );

    // a skill rank
    for (const [id, skill, rank, level] of [
      ["swift-tracker", "survival", "expert", 6],
      ["terrain-master", "survival", "master", 8],
      ["camouflage", "stealth", "master", 10],
      ["wardens-step", "stealth", "master", 10],
      ["master-monster-hunter", "nature", "master", 10],
      ["legendary-monster-hunter", "nature", "legendary", 16],
      ["to-the-ends-of-the-earth", "survival", "legendary", 20],
    ]) {
      const feats = {
        "swift-tracker": { feat_experienced_tracker: 1 },
        "terrain-master": { feat_favored_terrain: 1 },
        "master-monster-hunter": { feat_monster_hunter: 1 },
        "legendary-monster-hunter": { feat_master_monster_hunter: 1 },
      };
      assert.ok(rangerOffer(id, feats[id] ?? {}, { [skill]: rank }, level), `${id} at ${rank}`);
      assert.ok(!rangerOffer(id, feats[id] ?? {}, {}, level), `${id} untrained`);
    }
    // another feat: a picked feat sets its flag, and the feat that needs it reads the flag
    assert.equal(rangerAt(2, { class_feats: ["monster-hunter"] }).build.fields.feat_monster_hunter, 1);
    assert.ok(!rangerOffer("swift-tracker", {}, { survival: "expert" }, 6), "Experienced Tracker is required");
    assert.ok(rangerOffer("monster-warden", { feat_monster_hunter: 1 }, {}, 2));
    assert.ok(!rangerOffer("monster-warden", {}, {}, 2));
    assert.ok(rangerOffer("twin-riposte-ranger", {}, {}, 10));
    assert.ok(rangerOffer("improved-twin-riposte-ranger", { feat_twin_riposte_ranger: 1 }, {}, 16));
    assert.ok(rangerOffer("mature-animal-companion-ranger", { feat_animal_companion_ranger: 1 }, {}, 6));
    assert.ok(!rangerOffer("mature-animal-companion-ranger", {}, {}, 6));
    assert.ok(rangerOffer("incredible-companion-ranger", { feat_mature_animal_companion_ranger: 1 }, {}, 10));
    assert.ok(rangerOffer("specialized-companion-ranger", { feat_incredible_companion_ranger: 1 }, {}, 16));
    assert.ok(rangerOffer("legendary-shot", { feat_far_shot: 1 }, {}, 20));
    assert.ok(!rangerOffer("legendary-shot", {}, {}, 20));
    assert.ok(rangerOffer("greater-distracting-shot", { feat_distracting_shot: 1 }, {}, 16));
    assert.ok(rangerOffer("shadow-hunter", { feat_camouflage: 1 }, {}, 18));
    assert.ok(rangerOffer("triple-threat", { feat_shared_prey: 1 }, {}, 20));
    // both feats are needed
    assert.ok(rangerOffer("shared-prey", { feat_double_prey: 1, feat_wardens_boon: 1 }, {}, 14));
    assert.ok(!rangerOffer("shared-prey", { feat_double_prey: 1 }, {}, 14));
    assert.ok(!rangerOffer("shared-prey", { feat_wardens_boon: 1 }, {}, 14));
    assert.ok(rangerOffer("stealthy-companion", { feat_animal_companion_ranger: 1, feat_camouflage: 1 }, {}, 14));
    assert.ok(!rangerOffer("stealthy-companion", { feat_camouflage: 1 }, {}, 14));
    assert.ok(!rangerOffer("stealthy-companion", { feat_animal_companion_ranger: 1 }, {}, 14));
    // the companion feats need the Animal Companion feat, and Warden's Focus a warden spell (Initiate Warden)
    for (const [id, level] of [
      ["companions-cry", 4],
      ["side-by-side-ranger", 12],
    ]) {
      assert.ok(rangerOffer(id, { feat_animal_companion_ranger: 1 }, {}, level), id);
      assert.ok(!rangerOffer(id, {}, {}, level), `${id} without a companion`);
    }
    assert.ok(rangerAt(4, { class_feats: ["animal-companion-ranger"] }).offers.class_feats.includes("companions-cry"));
    assert.ok(!rangerAt(4).offers.class_feats.includes("companions-cry"));
    assert.ok(rangerOffer("wardens-focus", { feat_initiate_warden: 1 }, {}, 12));
    assert.ok(!rangerOffer("wardens-focus", {}, {}, 12), "no warden spell");
    // a class feature every ranger has by then needs no key
    for (const id of [
      "blind-fight-ranger",
      "deadly-aim",
      "manifold-edge",
      "masterful-companion",
      "ultimate-skirmisher",
    ])
      assert.ok(rangerOffer(id, id === "masterful-companion" ? { feat_animal_companion_ranger: 1 } : {}, {}, 20), id);

    // the warden feats: one Focus Point each (copies too), at most 3; Advanced, Masterful and Peerless need Initiate
    assert.deepEqual(
      rangerSource
        .filter((feat) => feat.focusPoints)
        .map((feat) => feat.id)
        .sort(),
      ["advanced-warden", "initiate-warden", "masterful-warden", "peerless-warden"],
    );
    assert.deepEqual(
      rangerSource
        .filter((feat) => feat.repeatable)
        .map((feat) => [feat.id, feat.repeatable])
        .sort(),
      [
        ["advanced-warden", 4],
        ["initiate-warden", 3],
        ["masterful-warden", 2],
        ["peerless-warden", 2],
        ["specialized-companion-ranger", 3],
      ],
    );
    const poolMax = (made) => derivedOf(made).get("focus_pool_max");
    assert.equal(poolMax(rangerAt(1)), 0);
    assert.equal(poolMax(rangerAt(1, { class_feats: ["initiate-warden"] })), 1);
    assert.equal(poolMax(rangerAt(8, { class_feats: ["initiate-warden", "initiate-warden-2"] })), 2, "second copy");
    assert.equal(
      poolMax(
        rangerAt(10, { class_feats: ["initiate-warden", "initiate-warden-2", "advanced-warden", "peerless-warden"] }),
      ),
      3,
      "capped at 3",
    );
    // Initiate Warden makes the ranger a Wisdom caster; the ranger's own rank in spell attacks and DCs is trained, expert
    // from 9th level (Ranger Expertise) and master from 17th (Masterful Hunter). The other warden feats need Initiate
    // Warden, so it is the feat that first grants a warden spell.
    {
      const wisRanger = (level) =>
        make({
          fields: { level },
          picks: { ancestry: ["human"], class: ["ranger"], class_feats: ["initiate-warden"] },
          abilityChoices: { "ancestry_boosts/human-boosts-standard/human_free": ["wis", "dex"] },
        });
      for (const [level, rank, amount] of [
        [1, "trained", 2],
        [8, "trained", 2],
        [9, "expert", 4],
        [16, "expert", 4],
        [17, "master", 6],
        [20, "master", 6],
      ]) {
        const made = wisRanger(level);
        assert.equal(made.build.fields.spellcasting_ability, "wis", `level ${level}`);
        assert.equal(made.build.fields.spellcasting_rank, rank, `level ${level}`);
        const wis = made.build.abilities.wis;
        assert.ok(wis >= 1);
        // 10 + Wisdom + the rank's amount + the level
        assert.equal(derivedOf(made).get("spell_dc"), 10 + wis + amount + level, `level ${level}`);
        assert.equal(derivedOf(made).get("spell_attack"), wis + amount + level, `level ${level}`);
      }
      assert.deepEqual(
        rangerSource.filter((feat) => feat.grants?.sets).map((feat) => [feat.id, feat.grants.sets]),
        [["initiate-warden", { spellcasting_ability: "wis" }]],
      );
      for (const id of ["advanced-warden", "masterful-warden", "peerless-warden"])
        assert.equal(rangerSource.find((feat) => feat.id === id).prerequisites?.feat, "initiate-warden", id);
      // a ranger without a warden feat casts nothing: no spellcasting attribute, so no spell attack or DC shown
      assert.equal(rangerAt(1).build.fields.spellcasting_ability, "none", "no warden feat, no spellcasting");
    }
    assert.ok(rangerOffer("advanced-warden", { feat_initiate_warden: 1 }, {}, 4));
    assert.ok(!rangerOffer("advanced-warden", {}, {}, 4));
    assert.ok(rangerOffer("masterful-warden", { feat_initiate_warden: 1 }, {}, 6));
    assert.ok(rangerOffer("peerless-warden", { feat_initiate_warden: 1 }, {}, 10));
    // every repeatable ranger feat is a chain of numbered copies: each is offered only after the one before it
    const flagOf = (id) => `feat_${id.replaceAll("-", "_")}`;
    for (const feat of rangerSource.filter((each) => each.repeatable)) {
      const needs = [feat.prerequisites?.feat ?? []].flat().map(flagOf);
      const base = Object.fromEntries(needs.map((flag) => [flag, 1]));
      for (let copy = 2; copy <= feat.repeatable; copy += 1) {
        const id = `${feat.id}-${copy}`;
        const before = copy === 2 ? feat.id : `${feat.id}-${copy - 1}`;
        assert.ok(entryOf("feats", id), `${id} exists`);
        assert.ok(!rangerOffer(id, base, {}, 20), `${id} needs ${before}`);
        assert.ok(rangerOffer(id, { ...base, [flagOf(before)]: 1 }, {}, 20), `${id} is offered after ${before}`);
      }
      assert.equal(
        entryOf("feats", `${feat.id}-${feat.repeatable + 1}`),
        undefined,
        `${feat.id} stops at ${feat.repeatable}`,
      );
    }

    // the flags the feats read: fourteen feat fields for prerequisites, each declared
    const flagged = [
      "animal_companion_ranger",
      "camouflage",
      "distracting_shot",
      "double_prey",
      "far_shot",
      "favored_terrain",
      "incredible_companion_ranger",
      "initiate_warden",
      "master_monster_hunter",
      "mature_animal_companion_ranger",
      "monster_hunter",
      "shared_prey",
      "twin_riposte_ranger",
      "wardens_boon",
    ];
    for (const flag of flagged)
      assert.ok(
        definition.sheet.fields.some((field) => field.id === `feat_${flag}`),
        `feat_${flag} is a field`,
      );
  }

  // ── rogue class feats ──
  {
    const rogueSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-rogue.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 81 rogue feats, by level and name; the bracketed class stays on the same-name feats
    const section = inventory.split("### class-rogue.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(81\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${name}`))
      .sort();
    assert.equal(listed.length, 81);
    assert.deepEqual(
      rogueSource.map((feat) => `${feat.level} ${feat.label.replace("’", "'")}`).sort(),
      listed.map((each) => each.replace("’", "'")),
      "rogue feat count and names",
    );
    for (const feat of rogueSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "rogue");
      assert.ok(!/\[/u.test(feat.label + feat.id), `${feat.id} keeps a bracket`);
      assert.ok(!/concentrate|manipulate/u.test((feat.traits ?? []).join()), `${feat.id} keeps a dropped trait`);
      assert.ok(entryOf("feats", feat.id), `${feat.id} is in the catalog`);
      // the sheet holds none of their effects: no mechanics, no grants
      assert.equal(feat.mechanics, undefined, feat.id);
      assert.equal(feat.grants, undefined, feat.id);
    }
    // only Ricochet Stance keeps (Rogue), since the fighter has a different feat of that name; the ids end -rogue
    assert.deepEqual(
      rogueSource
        .filter((feat) => /\(Rogue\)/u.test(feat.label))
        .map((feat) => feat.id)
        .sort(),
      ["ricochet-stance-rogue"],
    );
    for (const id of [
      "implausible-purchase-rogue",
      "predictive-purchase-rogue",
      "the-harder-they-fall-rogue",
      "tumble-behind-rogue",
    ])
      assert.ok(!rogueSource.find((feat) => feat.id === id).label.includes("("), `${id} has no bracket`);
    // feats the rogue shares with the ranger and the fighter: same label, same text, same level, id ending -rogue
    const rangerFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-ranger.json"), "utf8"));
    const fighterFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-fighter.json"), "utf8"));
    for (const [from, id, mine] of [
      [rangerFeats, "quick-draw", "quick-draw-rogue"],
      [rangerFeats, "scouts-warning", "scouts-warning-rogue"],
      [rangerFeats, "skirmish-strike", "skirmish-strike-rogue"],
      [rangerFeats, "sense-the-unseen", "sense-the-unseen-rogue"],
      [fighterFeats, "blind-fight", "blind-fight-rogue"],
    ]) {
      const theirs = from.find((feat) => feat.id === id);
      const copy = rogueSource.find((feat) => feat.id === mine);
      assert.equal(copy.label, theirs.label, mine);
      assert.equal(copy.text, theirs.text, mine);
      assert.equal(copy.level, theirs.level, mine);
      assert.deepEqual(copy.traits, theirs.traits, mine);
    }

    const rogueAt = (level, picks = {}) =>
      make({ fields: { level }, picks: { ancestry: ["human"], class: ["rogue"], ...picks } });
    const rogueOffer = (id, fields, ranks = {}, level = 20) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks, fields: { class: "rogue", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };

    // the 1st-level class feat slot: a level 1 rogue is offered the 1st-level rogue feats whose prerequisites it meets
    // (the four with no prerequisite; the other three need Pickpocket or trained Deception or Intimidation) and no other
    const firstLevel = rogueSource.filter((feat) => feat.level === 1);
    assert.equal(firstLevel.length, 7);
    assert.deepEqual(
      [...rogueAt(1).offers.class_feats].sort(),
      firstLevel
        .filter((feat) => !feat.prerequisites)
        .map((feat) => feat.id)
        .sort(),
    );
    assert.ok(!rogueAt(1).offers.class_feats.includes("lunge"), "no other class's feats");
    assert.ok(rogueAt(2).offers.class_feats.includes("mobility"));
    assert.ok(!rogueAt(2).offers.class_feats.includes("dread-striker"), "level 4");
    // a class feat row says it is a class feat
    assert.ok(
      rogueAt(1, { class_feats: ["nimble-dodge"] }).build.rows.some((row) => row.values?.name === "Nimble Dodge"),
    );
    // rackets grant no feat
    assert.ok(
      entriesOf("advancement")
        .filter((each) => each.id.startsWith("rogue-01-racket"))
        .every((each) => !each.grants?.entries),
    );

    // a racket gates its feats, both ways
    assert.ok(rogueOffer("brutal-beating", { rogue_racket: "ruffian" }, {}, 2));
    assert.ok(!rogueOffer("brutal-beating", { rogue_racket: "thief" }, {}, 2));
    assert.ok(!rogueOffer("brutal-beating", {}, {}, 2));
    for (const [id, racket, level] of [
      ["clever-gambit", "mastermind", 2],
      ["distracting-feint", "scoundrel", 2],
      ["unbalancing-blow", "thief", 2],
      ["methodical-debilitations", "mastermind", 10],
      ["tactical-debilitations", "scoundrel", 10],
      ["precise-debilitations", "thief", 10],
      ["vicious-debilitations", "ruffian", 10],
    ]) {
      assert.ok(rogueOffer(id, { rogue_racket: racket }, {}, level), id);
      assert.ok(!rogueOffer(id, { rogue_racket: "none" }, {}, level), `${id} without the racket`);
    }
    // a skill rank
    for (const [id, skill, rank, level] of [
      ["overextending-feint", "deception", "trained", 1],
      ["youre-next", "intimidation", "trained", 1],
      ["underhanded-assault", "stealth", "trained", 2],
      ["anticipate-ambush", "stealth", "expert", 6],
      ["shove-down", "athletics", "trained", 6],
      ["watch-your-back", "intimidation", "trained", 6],
      ["tactical-entry", "stealth", "master", 8],
      ["sneak-adept", "stealth", "master", 10],
      ["stay-down", "athletics", "master", 14],
      ["blank-slate", "deception", "legendary", 16],
      ["cloud-step", "acrobatics", "legendary", 16],
      ["perfect-distraction", "deception", "legendary", 16],
      ["swift-elusion", "acrobatics", "legendary", 16],
      ["hidden-paragon", "stealth", "legendary", 20],
    ]) {
      assert.ok(rogueOffer(id, {}, { [skill]: rank }, level), `${id} at ${rank}`);
      assert.ok(!rogueOffer(id, {}, {}, level), `${id} untrained`);
    }
    assert.ok(rogueOffer("bloody-debilitation", {}, { medicine: "trained" }, 12));
    assert.ok(!rogueOffer("bloody-debilitation", {}, {}, 12));
    // another feat: a picked feat sets its flag, and the feat that needs it reads the flag
    assert.equal(rogueAt(1, { class_feats: ["twin-feint"] }).build.fields.feat_twin_feint, 1);
    assert.ok(rogueOffer("twin-distraction", { feat_twin_feint: 1 }, {}, 4));
    assert.ok(!rogueOffer("twin-distraction", {}, {}, 4));
    assert.ok(rogueOffer("plant-evidence", { feat_pickpocket: 1 }, {}, 1));
    assert.ok(!rogueOffer("plant-evidence", {}, {}, 1));
    assert.ok(rogueOffer("improved-poison-weapon", { feat_poison_weapon: 1 }, {}, 8));
    assert.ok(rogueOffer("nimble-roll", { feat_nimble_dodge: 1 }, {}, 8));
    assert.ok(rogueOffer("nimble-strike", { feat_nimble_roll: 1 }, {}, 10));
    assert.ok(!rogueOffer("nimble-strike", { feat_nimble_dodge: 1 }, {}, 10), "Nimble Roll is the one needed");
    assert.ok(rogueOffer("ricochet-feint", { feat_ricochet_stance_rogue: 1 }, {}, 12));
    assert.ok(!rogueOffer("ricochet-feint", { feat_ricochet_stance_fighter: 1 }, {}, 12), "the fighter's flag");
    assert.ok(rogueOffer("implausible-purchase-rogue", { feat_predictive_purchase_rogue: 1 }, {}, 18));
    assert.ok(rogueOffer("impossible-striker", { feat_sly_striker: 1 }, {}, 20));
    // a skill rank and a feat together: both are needed
    assert.ok(rogueOffer("implausible-infiltration", { feat_quick_squeeze: 1 }, { acrobatics: "legendary" }, 18));
    assert.ok(!rogueOffer("implausible-infiltration", { feat_quick_squeeze: 1 }, {}, 18));
    assert.ok(!rogueOffer("implausible-infiltration", {}, { acrobatics: "legendary" }, 18));
    assert.ok(rogueOffer("reactive-distraction", { feat_perfect_distraction: 1 }, { deception: "legendary" }, 20));
    assert.ok(!rogueOffer("reactive-distraction", { feat_perfect_distraction: 1 }, {}, 20));
    assert.ok(!rogueOffer("reactive-distraction", {}, { deception: "legendary" }, 20));
    // a class feature every rogue has by then needs no key
    for (const id of ["analyze-weakness", "sly-striker", "critical-debilitation", "blind-fight-rogue"])
      assert.ok(rogueOffer(id, {}, {}, 20), id);
    // no rogue feat adds a Focus Point or repeats
    assert.ok(rogueSource.every((feat) => !feat.focusPoints && !feat.repeatable));

    // the flags the feats read: nine new feat fields for prerequisites, each declared
    for (const flag of [
      "nimble_dodge",
      "nimble_roll",
      "perfect_distraction",
      "poison_weapon",
      "predictive_purchase_rogue",
      "quick_squeeze",
      "ricochet_stance_rogue",
      "sly_striker",
      "twin_feint",
    ])
      assert.ok(
        definition.sheet.fields.some((field) => field.id === `feat_${flag}`),
        `feat_${flag} is a field`,
      );
  }

  // ── witch class feats ──
  {
    const witchSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-witch.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 39 witch feats, by level and name; the bracketed class stays on the same-name feat
    const section = inventory.split("### class-witch.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(39\)/u);
    // "Double, Double" is one name with a comma in it
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) =>
        names
          .replace("Double, Double", "Double; Double")
          .split(", ")
          .map((name) => `${level} ${name.replace("; ", ", ")}`),
      )
      .sort();
    assert.equal(listed.length, 39);
    assert.deepEqual(
      witchSource.map((feat) => `${feat.level} ${feat.label.replace("’", "'")}`).sort(),
      listed.map((each) => each.replace("’", "'")),
      "witch feat count and names",
    );
    for (const feat of witchSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "witch");
      assert.ok(!/\[/u.test(feat.label + feat.id), `${feat.id} keeps a bracket`);
      assert.ok(!/concentrate|manipulate/u.test((feat.traits ?? []).join()), `${feat.id} keeps a dropped trait`);
      // a lesson feat is one entry per lesson
      const ids = feat.options ? feat.options.map((option) => `${feat.id}-${option.id}`) : [feat.id];
      for (const id of ids) assert.ok(entryOf("feats", id), `${id} is in the catalog`);
      assert.equal(feat.mechanics, undefined, feat.id);
    }
    // Patron's Truth is the one feat that changes a sheet value: one more 10th-rank slot
    assert.deepEqual(
      witchSource.filter((feat) => feat.grants).map((feat) => feat.id),
      ["patrons-truth"],
    );
    // no other class has a Spirit Familiar, so it carries no bracket; its id still ends -witch
    assert.equal(witchSource.find((feat) => feat.id === "spirit-familiar-witch").label, "Spirit Familiar");
    assert.ok(witchSource.every((feat) => !/\(Witch\)/u.test(feat.label)));
    // feats the witch shares with the bard and the druid: same label, text, level, prerequisites, id ending -witch
    const bardFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-bard.json"), "utf8"));
    const druidFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-druid.json"), "utf8"));
    for (const [from, id, mine] of [
      [bardFeats, "reach-spell", "reach-spell-witch"],
      [druidFeats, "widen-spell", "widen-spell-witch"],
      [bardFeats, "cantrip-expansion", "cantrip-expansion-witch"],
      [druidFeats, "enhanced-familiar", "enhanced-familiar-witch"],
      [bardFeats, "steady-spellcasting", "steady-spellcasting-witch"],
      [bardFeats, "quickened-casting", "quickened-casting-witch"],
      [bardFeats, "effortless-concentration", "effortless-concentration-witch"],
    ]) {
      const theirs = from.find((feat) => feat.id === id);
      const copy = witchSource.find((feat) => feat.id === mine);
      assert.equal(copy.label, theirs.label, mine);
      assert.equal(copy.text, theirs.text, mine);
      assert.equal(copy.level, theirs.level, mine);
      assert.deepEqual(copy.prerequisites, theirs.prerequisites, mine);
      assert.deepEqual(copy.traits ?? [], theirs.traits ?? [], mine);
    }

    const witchAt = (level, picks = {}) =>
      make({ fields: { level }, picks: { ancestry: ["human"], class: ["witch"], ...picks } });
    const witchOffer = (id, fields, level = 20) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks: {}, fields: { class: "witch", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };

    // the first witch feat is at 2nd level (the class has no 1st-level slot)
    assert.deepEqual(witchAt(1).offers.class_feats ?? [], []);
    assert.ok(witchAt(2).offers.class_feats.includes("basic-lesson-dreams"));
    assert.ok(!witchAt(2).offers.class_feats.some((id) => id.startsWith("greater-lesson")), "level 6");
    assert.ok(!witchAt(2).offers.class_feats.includes("lunge"), "no other class's feats");
    assert.ok(
      witchAt(2, { class_feats: ["basic-lesson-dreams"] }).build.rows.some(
        (row) => row.values?.name === "Basic Lesson (Lesson of Dreams)",
      ),
    );

    // a patron gates its familiar feats, both ways: divine and occult patrons, or arcane and primal ones
    for (const patron of ["faith", "spite", "fate", "night"]) {
      assert.ok(witchOffer("spirit-familiar-witch", { witch_patron: patron }, 8), patron);
      assert.ok(!witchOffer("stitched-familiar", { witch_patron: patron }, 8), `${patron} is not arcane or primal`);
    }
    for (const patron of ["script", "winter", "wilds"]) {
      assert.ok(witchOffer("stitched-familiar", { witch_patron: patron }, 8), patron);
      assert.ok(!witchOffer("spirit-familiar-witch", { witch_patron: patron }, 8), `${patron} is not divine or occult`);
    }
    assert.ok(!witchOffer("spirit-familiar-witch", {}, 8) && !witchOffer("stitched-familiar", {}, 8), "no patron");
    // another feat: a picked feat sets its flag, and the feat that needs it reads the flag
    assert.equal(witchAt(2, { class_feats: ["enhanced-familiar-witch"] }).build.fields.feat_enhanced_familiar_witch, 1);
    assert.ok(witchOffer("incredible-familiar", { feat_enhanced_familiar_witch: 1 }, 8));
    assert.ok(
      !witchOffer("incredible-familiar", { feat_enhanced_familiar: 1 }, 8),
      "the druid's flag is not the witch's",
    );
    assert.ok(!witchOffer("incredible-familiar", {}, 8));
    for (const [id, flag, level] of [
      ["sympathetic-strike", "feat_witchs_armaments", 4],
      ["witchs-bottle", "feat_cauldron", 8],
      ["double-double", "feat_cauldron", 10],
      ["witchs-communion", "feat_witchs_charge", 10],
      ["reflect-spell", "feat_counterspell", 14],
    ]) {
      assert.ok(witchOffer(id, { [flag]: 1 }, level), id);
      assert.ok(!witchOffer(id, {}, level), `${id} without ${flag}`);
    }
    // a class feature every witch has by then needs no key
    assert.ok(witchOffer("patrons-truth", {}, 20));

    // Patron's Truth: one more 10th-rank slot than a 20th-level witch has
    assert.equal(witchAt(20).build.fields.slots_10_max, 1);
    assert.equal(witchAt(20, { class_feats: ["patrons-truth"] }).build.fields.slots_10_max, 2);

    // the hex feats add a Focus Point each (Cackle and each lesson, whichever lesson feat takes it), at most 3
    assert.deepEqual(
      witchSource
        .filter((feat) => feat.focusPoints)
        .map((feat) => feat.id)
        .sort(),
      ["basic-lesson", "cackle", "greater-lesson", "major-lesson"],
    );
    assert.deepEqual(
      witchSource
        .filter((feat) => feat.repeatable)
        .map((feat) => [feat.id, feat.repeatable])
        .sort(),
      [
        ["major-lesson", 3],
        ["witchs-armaments", 3],
      ],
    );
    const witchPool = (made) => derivedOf(made).get("focus_pool_max");
    assert.equal(witchPool(witchAt(2)), 1, "a witch starts with 1 Focus Point");
    assert.equal(witchPool(witchAt(2, { class_feats: ["basic-lesson-dreams"] })), 2);
    assert.equal(witchPool(witchAt(4, { class_feats: ["basic-lesson-dreams", "cackle"] })), 3);
    assert.equal(
      witchPool(
        witchAt(10, {
          class_feats: ["basic-lesson-dreams", "cackle", "greater-lesson-shadow", "major-lesson-death"],
        }),
      ),
      3,
      "capped at 3",
    );
    assert.equal(witchPool(witchAt(10, { class_feats: ["major-lesson-renewal"] })), 2, "a Major Lesson row counts");

    // the lessons are options of the three lesson feats, each feat offering its own tier and the
    // ones below, so a lesson is one pick with its own spells
    const lessonsOf = (feat) =>
      entriesOf("feats")
        .filter((entry) => entry.id.startsWith(`${feat}-`) && !/-[23]$/u.test(entry.id))
        .map((entry) => entry.id.slice(feat.length + 1))
        .sort();
    const basic = ["dreams", "elements", "life", "protection", "vengeance"];
    const greater = [...basic, "mischief", "shadow", "snow"].sort();
    assert.deepEqual(lessonsOf("basic-lesson"), basic);
    assert.deepEqual(lessonsOf("greater-lesson"), greater);
    assert.deepEqual(lessonsOf("major-lesson"), [...greater, "death", "renewal"].sort());
    // a lesson is taken once, whichever feat takes it: the three feats' entries for it share one exclusive group,
    // and the later pick replaces the earlier
    for (const id of ["basic-lesson-life", "greater-lesson-life", "major-lesson-life", "major-lesson-life-3"])
      assert.equal(entryOf("feats", id).exclusive, "lesson_life", id);
    const lessonsHeld = (picks, level = 10) =>
      witchAt(level, { class_feats: picks })
        .build.rows.filter((row) => /Lesson \(/u.test(row.values?.name ?? ""))
        .map((row) => row.values.name);
    assert.deepEqual(lessonsHeld(["basic-lesson-life", "greater-lesson-life"]), ["Greater Lesson (Lesson of Life)"]);
    assert.deepEqual(lessonsHeld(["basic-lesson-life", "greater-lesson-shadow"]).sort(), [
      "Basic Lesson (Lesson of Life)",
      "Greater Lesson (Lesson of Shadow)",
    ]);
    // Basic and Greater Lesson are taken once each, Major Lesson three times (the class feat step's quotas)
    assert.deepEqual(lessonsHeld(["basic-lesson-life", "basic-lesson-dreams"]), ["Basic Lesson (Lesson of Life)"]);
    // Major Lesson's second pick comes at 14th level and its third at 18th: each lesson has a copy entry per pick, at
    // that pick's level, and the step keeps one pick per copy
    for (const [id, level] of [
      ["major-lesson-death", 10],
      ["major-lesson-death-2", 14],
      ["major-lesson-death-3", 18],
    ])
      assert.equal(entryOf("feats", id).filters.level, level, id);
    const offersAt = (level) => witchAt(level).offers.class_feats ?? [];
    const majors = ["major-lesson-death", "major-lesson-renewal", "major-lesson-snow", "major-lesson-life"];
    const majorsAt = (level, picks) => lessonsHeld(picks, level).filter((name) => name.startsWith("Major"));
    // at 12th level one Major Lesson, however many are picked: no copy 2 is offered yet, and copy 1 is one pick
    assert.deepEqual(majorsAt(12, majors.slice(0, 2)), ["Major Lesson (Lesson of Death)"]);
    assert.ok(!offersAt(12).includes("major-lesson-renewal-2"), "no second Major Lesson at 12th");
    assert.ok(offersAt(14).includes("major-lesson-renewal-2"), "a second Major Lesson at 14th");
    assert.ok(!offersAt(16).includes("major-lesson-renewal-3"), "no third Major Lesson at 16th");
    assert.ok(offersAt(18).includes("major-lesson-renewal-3"), "a third Major Lesson at 18th");
    // at 14th, two (copies 1 and 2); at 16th still two; at 18th, three; never four
    const second = ["major-lesson-death", "major-lesson-renewal-2", "major-lesson-snow-3"];
    assert.deepEqual(majorsAt(14, second).sort(), [
      "Major Lesson (Lesson of Death)",
      "Major Lesson (Lesson of Renewal) (2)",
    ]);
    assert.equal(majorsAt(16, second).length, 2);
    assert.equal(majorsAt(18, second).length, 3);
    assert.equal(majorsAt(20, [...second, "major-lesson-life-2", "major-lesson-shadow"]).length, 3);
    // two copy-2 picks keep one
    assert.equal(majorsAt(14, ["major-lesson-death-2", "major-lesson-renewal-2"]).length, 1);
    // a pick a quota turns away does not count toward the next quota: the copy-1 quota keeps death and turns away
    // renewal and snow, so the three-pick quota has counted one and keeps life's copy 2, as the Engine walks them
    const keptMajors = new Set(
      witchAt(14, {
        class_feats: ["major-lesson-death", "major-lesson-renewal", "major-lesson-snow", "major-lesson-life-2"],
      })
        .build.rows.map((row) => row._catalog)
        .filter((id) => id?.startsWith("feats/major-lesson")),
    );
    assert.deepEqual([...keptMajors], ["feats/major-lesson-death", "feats/major-lesson-life-2"]);
    assert.deepEqual(definition.sheet.builder.steps.find((step) => step.id === "class_feats").quotas, [
      { filter: "feat_ids", value: "basic-lesson", min: 0, max: 1 },
      { filter: "feat_ids", value: "greater-lesson", min: 0, max: 1 },
      { filter: "feat_ids", value: "major-lesson", min: 0, max: 3 },
      { filter: "feat_ids", value: "major-lesson-1", min: 0, max: 1 },
      { filter: "feat_ids", value: "major-lesson-2", min: 0, max: 1 },
      { filter: "feat_ids", value: "major-lesson-3", min: 0, max: 1 },
    ]);
    assert.ok(witchOffer("witchs-armaments-2", { feat_witchs_armaments: 1 }, 2));
    assert.ok(!witchOffer("witchs-armaments-2", {}, 2));

    // the flags the feats read: six new feat fields (the druid's Enhanced Familiar flag is a different one); Major
    // Lesson's copy flags went with its copies when its lessons became options
    for (const flag of [
      "cauldron",
      "counterspell",
      "enhanced_familiar_witch",
      "witchs_armaments",
      "witchs_armaments_2",
      "witchs_charge",
    ])
      assert.ok(
        definition.sheet.fields.some((field) => field.id === `feat_${flag}`),
        `feat_${flag} is a field`,
      );
  }

  // ── wizard class feats ──
  {
    const wizardSource = JSON.parse(await readFile(join(sourceDir, "feats", "class-wizard.json"), "utf8"));
    const inventory = await readFile(join(sourceDir, "feats", "README.md"), "utf8");
    // the inventory's 44 wizard feats, by level and name; the bracketed class stays on the same-name feat
    const section = inventory.split("### class-wizard.json")[1].split("\n### ")[0];
    assert.match(section, /^ \(44\)/u);
    const listed = [...section.matchAll(/- Level (\d+) \(\d+\): (.*)/gu)]
      .flatMap(([, level, names]) => names.split(", ").map((name) => `${level} ${name}`))
      .sort();
    assert.equal(listed.length, 44);
    assert.deepEqual(
      wizardSource.map((feat) => `${feat.level} ${feat.label.replace("’", "'")}`).sort(),
      listed.map((each) => each.replace("’", "'")),
      "wizard feat count and names",
    );
    for (const feat of wizardSource) {
      assert.equal(feat.type, "class");
      assert.equal(feat.class, "wizard");
      assert.ok(!/\[/u.test(feat.label + feat.id), `${feat.id} keeps a bracket`);
      assert.ok(!/concentrate|manipulate/u.test((feat.traits ?? []).join()), `${feat.id} keeps a dropped trait`);
      // Advanced School Spell is one entry per school
      const ids = feat.options ? feat.options.map((option) => `${feat.id}-${option.id}`) : [feat.id];
      for (const id of ids) assert.ok(entryOf("feats", id), `${id} is in the catalog`);
      assert.equal(feat.mechanics, undefined, feat.id);
    }
    // two feats change the sheet or the rows: Archwizard's Might sets the 10th-rank slots, Spellbook Prodigy grants a feat
    assert.deepEqual(
      wizardSource
        .filter((feat) => feat.grants)
        .map((feat) => feat.id)
        .sort(),
      ["archwizards-might", "spellbook-prodigy"],
    );
    // no other class has Knowledge is Power, so it carries no bracket; its id still ends -wizard
    assert.equal(wizardSource.find((feat) => feat.id === "knowledge-is-power-wizard").label, "Knowledge is Power");
    assert.ok(wizardSource.every((feat) => !/\(Wizard\)/u.test(feat.label)));
    // Spell Mastery is common in the remaster, so it carries no uncommon trait or lead
    assert.ok(!(wizardSource.find((feat) => feat.id === "spell-mastery").traits ?? []).includes("uncommon"));
    assert.ok(!/^Uncommon/u.test(wizardSource.find((feat) => feat.id === "spell-mastery").text));
    // Advanced School Spell is the only wizard feat that adds a Focus Point (a second school focus spell)
    assert.deepEqual(
      wizardSource.filter((feat) => feat.focusPoints).map((feat) => feat.id),
      ["advanced-school-spell"],
    );
    // feats the wizard shares with the bard, druid and witch: same label, text and level, an id ending -wizard
    const bardFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-bard.json"), "utf8"));
    const druidFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-druid.json"), "utf8"));
    const witchFeats = JSON.parse(await readFile(join(sourceDir, "feats", "class-witch.json"), "utf8"));
    for (const [from, id, mine] of [
      [bardFeats, "reach-spell", "reach-spell-wizard"],
      [druidFeats, "widen-spell", "widen-spell-wizard"],
      [bardFeats, "cantrip-expansion", "cantrip-expansion-wizard"],
      [druidFeats, "enhanced-familiar", "enhanced-familiar-wizard"],
      [bardFeats, "steady-spellcasting", "steady-spellcasting-wizard"],
      [druidFeats, "overwhelming-energy", "overwhelming-energy-wizard"],
      [bardFeats, "quickened-casting", "quickened-casting-wizard"],
      [bardFeats, "effortless-concentration", "effortless-concentration-wizard"],
      [witchFeats, "counterspell", "counterspell-wizard"],
      [witchFeats, "conceal-spell", "conceal-spell-wizard"],
      [witchFeats, "reflect-spell", "reflect-spell-wizard"],
    ]) {
      const theirs = from.find((feat) => feat.id === id);
      const copy = wizardSource.find((feat) => feat.id === mine);
      assert.equal(copy.label, theirs.label, mine);
      assert.equal(copy.text, theirs.text, mine);
      assert.equal(copy.level, theirs.level, mine);
      // a prerequisite on another feat names the wizard's own copy of it; the wizard's Enhanced Familiar keys
      // the wizard's Familiar feat, which the druid's and witch's copies have no class feat for
      assert.deepEqual(
        copy.prerequisites,
        theirs.prerequisites?.feat
          ? { ...theirs.prerequisites, feat: `${theirs.prerequisites.feat}-wizard` }
          : mine === "enhanced-familiar-wizard"
            ? { ...theirs.prerequisites, feat: "familiar" }
            : theirs.prerequisites,
        mine,
      );
      assert.deepEqual(copy.traits ?? [], theirs.traits ?? [], mine);
    }

    const wizardAt = (level, picks = {}) =>
      make({ fields: { level }, picks: { ancestry: ["human"], class: ["wizard"], ...picks } });
    const wizardOffer = (id, fields, ranks = {}, level = 20) => {
      const rule = entryOf("feats", id).offeredWhen;
      const build = { level, abilities: {}, ranks, fields: { class: "wizard", level, ...fields } };
      if (!rule) return true;
      const derived = evaluateSheet(definition, build).derived;
      return (rule.derived ? (derived.get(rule.derived) ?? 0) : (build.fields[rule.field] ?? 0)) > 0;
    };

    // the first wizard feat is at 2nd level; only wizard feats are offered
    assert.deepEqual(wizardAt(1).offers.class_feats ?? [], []);
    assert.ok(wizardAt(2).offers.class_feats.includes("energy-ablation"));
    assert.ok(!wizardAt(2).offers.class_feats.includes("split-slot"), "level 6");
    assert.ok(!wizardAt(2).offers.class_feats.includes("basic-lesson"), "no other class's feats");
    assert.ok(
      wizardAt(2, { class_feats: ["energy-ablation"] }).build.rows.some(
        (row) => row.values?.name === "Energy Ablation",
      ),
    );

    // the thesis grants Familiar once, whether or not the class step picks it, and the step shows it held
    const heldFeat = (made, id) => {
      const wanted = entryOf("feats", id).rows ?? [];
      return wanted.every((row) =>
        made.build.rows.some((each) => each.list === row.list && each._catalog === `feats/${id}`),
      );
    };
    const featRowCount = (made, name) =>
      made.build.rows.filter((row) => row.list === "features" && row.values.name === name).length;
    assert.deepEqual(entryOf("advancement", "wizard-01-thesis-improved-familiar-attunement").grants.entries.add, [
      { catalog: "feats", ids: ["familiar"] },
    ]);
    const attuned = wizardAt(2, { advancement: ["wizard-01-thesis-improved-familiar-attunement"] });
    assert.equal(attuned.build.fields.wizard_thesis, "improved-familiar-attunement");
    assert.equal(featRowCount(attuned, "Familiar"), 1, "one row");
    assert.ok(heldFeat(attuned, "familiar"), "held");
    assert.equal(
      featRowCount(
        wizardAt(2, { advancement: ["wizard-01-thesis-improved-familiar-attunement"], class_feats: ["familiar"] }),
        "Familiar",
      ),
      1,
      "picked too, one row",
    );
    // no other thesis and no school grants a feat (a school writes only its school spell); the school and thesis
    // fields are set as before
    for (const thesis of ["experimental-spellshaping", "spell-blending", "spell-substitution", "staff-nexus"])
      assert.equal(entryOf("advancement", `wizard-01-thesis-${thesis}`).grants.entries, undefined, thesis);
    for (const school of [
      "ars-grammatica",
      "battle-magic",
      "boundary",
      "civic-wizardry",
      "mentalism",
      "protean-form",
      "unified-magical-theory",
    ])
      assert.deepEqual(
        entryOf("advancement", `wizard-01-school-${school}`).grants.entries.add.map((each) => each.catalog),
        ["spells"],
        school,
      );
    // the two grants the Engine can't express (an extra 1st-level slot, a chosen spellshape feat) are text
    assert.match(
      entryOf("advancement", "wizard-01-school-unified-magical-theory").rows[0].values.text,
      /extra 1st-level/u,
    );
    assert.match(
      entryOf("advancement", "wizard-01-thesis-experimental-spellshaping").rows[0].values.text,
      /spellshape/u,
    );

    // a skill rank: Convincing Illusion (expert Deception); Spellbook Prodigy asks for trained Arcana
    assert.ok(wizardOffer("convincing-illusion", {}, { deception: "expert" }, 6));
    assert.ok(!wizardOffer("convincing-illusion", {}, { deception: "trained" }, 6), "only trained");
    assert.ok(wizardOffer("spellbook-prodigy", {}, { arcana: "trained" }, 1));
    assert.ok(!wizardOffer("spellbook-prodigy", {}, {}, 1), "untrained Arcana");
    // Spellbook Prodigy grants Magical Shorthand without its prerequisites
    assert.deepEqual(entryOf("feats", "spellbook-prodigy").grants.entries.add, [
      { catalog: "feats", ids: ["magical-shorthand"] },
    ]);
    assert.ok(entryOf("feats", "magical-shorthand"));
    // another feat: a picked feat sets its flag, and the feat that needs it reads the flag
    assert.equal(wizardAt(2, { class_feats: ["counterspell-wizard"] }).build.fields.feat_counterspell_wizard, 1);
    assert.ok(wizardOffer("reflect-spell-wizard", { feat_counterspell_wizard: 1 }, {}, 14));
    assert.ok(!wizardOffer("reflect-spell-wizard", {}, {}, 14), "without Counterspell");
    assert.ok(
      !wizardOffer("reflect-spell-wizard", { feat_counterspell: 1 }, {}, 14),
      "the witch's flag is not the wizard's",
    );
    // Clever Counterspell needs both Counterspell and Quick Recognition
    assert.ok(wizardOffer("clever-counterspell", { feat_counterspell_wizard: 1, feat_quick_recognition: 1 }, {}, 12));
    assert.ok(!wizardOffer("clever-counterspell", { feat_counterspell_wizard: 1 }, {}, 12), "needs Quick Recognition");
    assert.ok(!wizardOffer("clever-counterspell", { feat_quick_recognition: 1 }, {}, 12), "needs Counterspell");
    // the skill feat sets the flag the wizard feat reads
    assert.equal(entryOf("feats", "quick-recognition").grants.sets.feat_quick_recognition, 1);
    // Linked Focus needs a school with a curriculum: every school but unified magical theory
    for (const school of ["ars-grammatica", "battle-magic", "boundary", "civic-wizardry", "mentalism", "protean-form"])
      assert.ok(wizardOffer("linked-focus", { wizard_school: school }, {}, 4), school);
    assert.ok(!wizardOffer("linked-focus", { wizard_school: "unified-magical-theory" }, {}, 4), "no curriculum");
    assert.ok(!wizardOffer("linked-focus", { wizard_school: "none" }, {}, 4), "no school yet");
    assert.ok(wizardAt(4, { advancement: ["wizard-01-school-mentalism"] }).offers.class_feats.includes("linked-focus"));
    assert.ok(
      !wizardAt(4, { advancement: ["wizard-01-school-unified-magical-theory"] }).offers.class_feats.includes(
        "linked-focus",
      ),
    );
    // Enhanced Familiar needs a familiar: the Familiar feat, or the thesis that grants it
    assert.ok(!wizardAt(2).offers.class_feats.includes("enhanced-familiar-wizard"), "no familiar");
    assert.ok(wizardAt(2, { class_feats: ["familiar"] }).offers.class_feats.includes("enhanced-familiar-wizard"));
    assert.equal(attuned.build.fields.feat_familiar, 1, "the thesis sets the Familiar flag");
    assert.ok(attuned.offers.class_feats.includes("enhanced-familiar-wizard"), "attuned");
    // the attuned wizard's step still lists Familiar, as a muse's or doctrine's feat is listed: the Engine's
    // builder marks it held (its row is on the sheet by the entry's own mark) and won't let it take a slot
    // (checked against the Engine's rulesetBuilderOptions and rulesetBuilderEntryHeld)
    assert.ok(attuned.offers.class_feats.includes("familiar") && heldFeat(attuned, "familiar"));
    // class features every wizard has by then need no key: arcane bond, archwizard's spellcraft
    for (const [id, level] of [
      ["call-wizardly-tools", 4],
      ["bond-conservation", 8],
      ["bonded-focus", 14],
      ["superior-bond", 14],
      ["archwizards-might", 20],
    ])
      assert.ok(wizardOffer(id, {}, {}, level), id);

    // Archwizard's Might: one more 10th-rank slot than a 20th-level wizard has
    assert.equal(wizardAt(20).build.fields.slots_10_max, 1);
    assert.equal(wizardAt(20, { class_feats: ["archwizards-might"] }).build.fields.slots_10_max, 2);
    // Advanced School Spell adds a Focus Point: the pool goes from the school spell's 1 to 2
    const wizardPool = (made) => derivedOf(made).get("focus_pool_max");
    assert.equal(wizardPool(wizardAt(8)), 1);
    assert.equal(
      wizardPool(
        wizardAt(8, {
          advancement: ["wizard-01-school-battle-magic"],
          class_feats: ["advanced-school-spell-battle-magic"],
        }),
      ),
      2,
    );
    // Advanced School Spell has one option per school, offered only to a wizard of that school,
    // and it writes that school's spell
    const advancedOffered = (school) =>
      wizardAt(8, { advancement: [`wizard-01-school-${school}`] }).offers.class_feats.filter((id) =>
        id.startsWith("advanced-school-spell"),
      );
    assert.deepEqual(advancedOffered("battle-magic"), ["advanced-school-spell-battle-magic"]);
    assert.deepEqual(advancedOffered("unified-magical-theory"), ["advanced-school-spell-unified-magical-theory"]);
    assert.deepEqual(advancedOffered("mentalism"), ["advanced-school-spell-mentalism"]);

    // no feat of the wizard is repeatable
    assert.ok(wizardSource.every((feat) => !feat.repeatable));
    // the flags the feats read: three new feat fields (Quick Recognition's is shared with no earlier feat)
    for (const flag of ["counterspell_wizard", "quick_recognition", "familiar"])
      assert.ok(
        definition.sheet.fields.some((field) => field.id === `feat_${flag}`),
        `feat_${flag} is a field`,
      );
  }

  // ── class feats across the eight classes ──
  {
    const classIds = ["bard", "cleric", "druid", "fighter", "ranger", "rogue", "witch", "wizard"];
    const byClass = new Map();
    for (const id of classIds)
      byClass.set(id, JSON.parse(await readFile(join(sourceDir, "feats", `class-${id}.json`), "utf8")));
    // concentrate and manipulate don't matter to play, so no class feat carries them
    for (const [id, feats] of byClass)
      for (const feat of feats)
        assert.ok(
          !(feat.traits ?? []).some((trait) => trait === "concentrate" || trait === "manipulate"),
          `${id} feat ${feat.id} keeps a dropped trait`,
        );
    // a label keeps its class in brackets only when another class has a feat of the same base name
    const baseOf = (label) => label.replace(/ \([A-Za-z]+\)$/u, "");
    for (const [id, feats] of byClass)
      for (const feat of feats.filter((each) => baseOf(each.label) !== each.label)) {
        const others = classIds
          .filter((other) => other !== id)
          .flatMap((other) => byClass.get(other))
          .filter((each) => baseOf(each.label) === baseOf(feat.label));
        assert.ok(others.length > 0, `${feat.label} is bracketed but no other class has that name`);
      }
    // and the other way round: a base name whose feats differ between classes is bracketed in every one of them
    {
      const groups = new Map();
      for (const feats of byClass.values())
        for (const feat of feats) groups.set(baseOf(feat.label), [...(groups.get(baseOf(feat.label)) ?? []), feat]);
      for (const [name, copies] of groups)
        if (copies.some((copy) => copy.text !== copies[0].text))
          for (const copy of copies) assert.notEqual(copy.label, name, `${copy.id} needs a class bracket`);
    }
    // Dazing Blow's traits are the book's: press only (incapacitation is in the text)
    assert.deepEqual(byClass.get("fighter").find((feat) => feat.id === "dazing-blow").traits, ["press"]);
    // copyLevels (no source feat uses it since Major Lesson's lessons became options): on a copy of the source, a
    // repeatable feat's copies carry their own level, in the summary and the step's level filter
    {
      const leveled = await mkdtemp(join(temp, "copy-levels-"));
      await cp(sourceDir, leveled, { recursive: true });
      const path = join(leveled, "feats", "class-witch.json");
      const feats = JSON.parse(await readFile(path, "utf8"));
      feats.find((feat) => feat.id === "witchs-armaments").copyLevels = [4, 8];
      await writeFile(path, JSON.stringify(feats));
      const pkg = await buildPackage({ sourceDir: leveled, packageRoot: join(temp, "copy-levels-out") });
      for (const [id, level, said] of [
        ["witchs-armaments", 1, "1st"],
        ["witchs-armaments-2", 4, "4th"],
        ["witchs-armaments-3", 8, "8th"],
      ]) {
        const entry = pkg.catalogs.feats.entries.find((each) => each.id === id);
        assert.equal(entry.filters.level, level, id);
        assert.ok(entry.summary.startsWith(`${said}-level`), `${id} summary: ${entry.summary}`);
      }
    }
    // copyLevels: no level past 20, and only on a repeatable feat
    for (const [file, id, change, message] of [
      ["class-witch.json", "witchs-armaments", { copyLevels: [14, 21] }, /copyLevels stop at 20th level/u],
      ["class-rogue.json", "trap-finder", { copyLevels: [12] }, /copyLevels needs a repeatable feat/u],
    ]) {
      const badLevels = await mkdtemp(join(temp, "bad-copy-levels-"));
      await cp(sourceDir, badLevels, { recursive: true });
      const path = join(badLevels, "feats", file);
      const feats = JSON.parse(await readFile(path, "utf8"));
      Object.assign(
        feats.find((feat) => feat.id === id),
        change,
      );
      await writeFile(path, JSON.stringify(feats));
      await assert.rejects(
        () => buildPackage({ sourceDir: badLevels, packageRoot: join(temp, "bad-copy-levels-out") }),
        message,
      );
    }
  }

  // generator checks: bad subclass links, bad shared option groups and option subclasses, empty summaries and a patron
  // without familiar text
  {
    const badInputs = [
      [
        "feats/class-bard.json",
        (feats) => {
          const feat = feats.find((each) => each.id === "bardic-lore");
          delete feat.rows;
          feat.later = [{ level: 17, grants: { trained: { saves: ["will"], tier: "master" } } }];
        },
        /which has options, later steps or grants/u,
      ],
      [
        "feats/class-bard.json",
        (feats) => {
          const feat = feats.find((each) => each.id === "bardic-lore");
          delete feat.rows;
          feat.options = [
            { id: "one", label: "One" },
            { id: "two", label: "Two" },
          ];
        },
        /which has options, later steps or grants/u,
      ],
      // a feat's options name their own exclusive groups all together or not at all
      [
        "feats/class-witch.json",
        (feats) => {
          delete feats.find((each) => each.id === "basic-lesson").options[0].exclusive;
        },
        /either every option names its exclusive group or none does/u,
      ],
      // an option's subclass is one value of a subclass field
      [
        "feats/class-wizard.json",
        (feats) => {
          feats.find((each) => each.id === "advanced-school-spell").options[0].subclass.is = "necromancy";
        },
        /subclass is \{ field: a subclass field, is: one of its values \}/u,
      ],
      [
        "classes.json",
        (source) => {
          const witch = source.entries.find((each) => each.id === "witch");
          for (const patron of witch.patrons ?? []) delete patron.familiarText;
        },
        /needs familiarText/u,
      ],
      [
        "classes.json",
        (source) => {
          const increase = source.entries
            .flatMap((each) => each.progression?.increases ?? [])
            .find((each) => each.note);
          increase.text = "Extra effect.";
        },
        /cannot have both note and text/u,
      ],
      [
        "classes.json",
        (source) => {
          const bard = source.entries.find((each) => each.id === "bard");
          bard.muses[0].text = `${"A long first sentence ".repeat(30)}.`;
        },
        /over the 300-character summary limit/u,
      ],
      // sameCopy: a repeatable feat whose prerequisite feat has at least as many copies
      [
        "feats/class-druid.json",
        (feats) => {
          feats.find((each) => each.id === "order-magic").repeatable = 4;
        },
        /sameCopy is true/u,
      ],
      [
        "feats/class-ranger.json",
        (feats) => {
          const feat = feats.find((each) => each.id === "wardens-focus");
          feat.prerequisites.sameCopy = true;
        },
        /sameCopy is true/u,
      ],
      // an offer of more than 6 conditions
      [
        "feats/class-cleric.json",
        (feats) => {
          const feat = feats.find((each) => each.id === "magic-hands");
          const others = feats.filter((each) => each.id !== feat.id && each.level < feat.level).slice(0, 6);
          feat.prerequisites.feat = others.map((each) => each.id);
        },
        /magic-hands: its offer would multiply 7 conditions, over the Engine's 6/u,
      ],
      // two either-or prerequisites the 40-character cut gives one id
      [
        "feats/class-druid.json",
        (feats) => {
          const open = feats.filter((each) => !each.prerequisites && !each.options && each.level > 2).slice(0, 2);
          for (const [at, order] of [
            [0, "leaf"],
            [1, "storm"],
          ])
            open[at].prerequisites = {
              text: "x",
              anyOf: { feat: "mature-animal-companion-druid", subclass: { field: "druid_order", is: order } },
            };
        },
        /two either-or prerequisites share the id/u,
      ],
      // a stand-in skill is another skill; orFeat goes with an option's feat
      [
        "feats/class-bard.json",
        (feats) => {
          feats.find((each) => each.id === "versatile-performance").rankStandIn.for.push("performance");
        },
        /rankStandIn is/u,
      ],
      [
        "feats/skill.json",
        (feats) => {
          const lore = feats
            .find((each) => each.id === "automatic-knowledge")
            .options.find((each) => each.id === "lore");
          lore.orFeat = "assured-knowledge";
        },
        /orFeat is a known feat/u,
      ],
    ];
    for (const [file, change, message] of badInputs) {
      const badSource = await mkdtemp(join(temp, "bad-generator-input-"));
      await cp(sourceDir, badSource, { recursive: true });
      const path = join(badSource, file);
      const parsed = JSON.parse(await readFile(path, "utf8"));
      change(parsed);
      await writeFile(path, JSON.stringify(parsed));
      await assert.rejects(
        () => buildPackage({ sourceDir: badSource, packageRoot: join(temp, "bad-generator-input-out") }),
        message,
      );
    }
  }

  // a first sentence of exactly the summary limit is the whole summary
  {
    const edge = await mkdtemp(join(temp, "summary-edge-"));
    await cp(sourceDir, edge, { recursive: true });
    const path = join(edge, "classes.json");
    const source = JSON.parse(await readFile(path, "utf8"));
    const muse = source.entries.find((each) => each.id === "bard").muses[0];
    muse.text = `${"x".repeat(299)}. A second sentence.`;
    await writeFile(path, JSON.stringify(source));
    const out = await buildPackage({ sourceDir: edge, packageRoot: join(temp, "summary-edge-out") });
    const summary = out.catalogs?.advancement?.entries?.find((each) => each.id === `bard-01-muse-${muse.id}`)?.summary;
    assert.equal(summary, `${"x".repeat(299)}.`);
  }

  // ── spells: the catalog, the Spells list and the Spells steps, on fixture spells ──
  // These fixtures replace the real spell files in a copy of the source, so these checks don't move with spell
  // content. The copy keeps the real feats and classes (Initiate Warden, Domain Initiate and the wizard schools are
  // what the spells read).
  {
    const spell = (id, kind, rank, extra = {}) => ({
      id,
      label: id.replace(/-/gu, " "),
      kind,
      rank,
      text: `${id}.`,
      ...extra,
    });
    const fixtureSpells = {
      "cantrips.json": [spell("fixture-arcane-cantrip", "cantrip", 0, { traditions: ["arcane"] })],
      "rank-1-2.json": [
        spell("fixture-arcane-1", "spell", 1, { traditions: ["arcane"] }),
        spell("fixture-arcane-2", "spell", 2, { traditions: ["arcane"] }),
        // a row text of exactly the 1000-character limit builds
        spell("fixture-divine-1", "spell", 1, { traditions: ["divine"], text: `${"d".repeat(999)}.` }),
        spell("fixture-occult-1", "spell", 1, { traditions: ["occult"] }),
        spell("fixture-primal-1", "spell", 1, { traditions: ["primal"] }),
        spell("fixture-occult-primal-1", "spell", 1, { traditions: ["primal", "occult"], traits: ["mental"] }),
      ],
      "rituals.json": [spell("fixture-ritual", "ritual", 2)],
      "focus-wizard.json": [
        spell("fixture-school-spell", "focus", 1, {
          grantedBy: { subclass: { field: "wizard_school", is: "battle-magic" } },
        }),
      ],
      "focus-cleric.json": [
        spell("fixture-domain-spell", "focus", 1, { grantedBy: { feat: "domain-initiate", domain: "fire" } }),
        spell("fixture-sun-domain-spell", "focus", 1, { grantedBy: { feat: "domain-initiate", domain: "sun" } }),
        spell("fixture-advanced-domain-spell", "focus", 4, { grantedBy: { feat: "advanced-domain", domain: "fire" } }),
        spell("fixture-sun-advanced-spell", "focus", 4, { grantedBy: { feat: "advanced-domain", domain: "sun" } }),
      ],
      "focus-ranger.json": [spell("fixture-warden-spell", "focus", 1, { grantedBy: { feat: "initiate-warden" } })],
    };
    const writeSpells = async (root, files) => {
      await rm(join(root, "spells"), { recursive: true, force: true });
      await mkdir(join(root, "spells"));
      for (const [file, list] of Object.entries(files))
        await writeFile(join(root, "spells", file), JSON.stringify(list));
    };
    const spellSource = await mkdtemp(join(temp, "spells-src-"));
    await cp(sourceDir, spellSource, { recursive: true });
    await writeSpells(spellSource, fixtureSpells);
    // the real feats' and subclass picks' spell grants name real spells, which the fixtures replace: dropped
    for (const file of await readdir(join(spellSource, "feats"))) {
      if (!file.endsWith(".json")) continue;
      const path = join(spellSource, "feats", file);
      const feats = JSON.parse(await readFile(path, "utf8"));
      for (const feat of feats) for (const each of [feat, ...(feat.options ?? [])]) delete each.spells;
      await writeFile(path, JSON.stringify(feats));
    }
    // a wizard school grants its school spell outright
    const classesPath = join(spellSource, "classes.json");
    const classesSource = JSON.parse(await readFile(classesPath, "utf8"));
    for (const each of classesSource.entries)
      for (const options of Object.values(each))
        if (Array.isArray(options)) for (const option of options) delete option?.spells;
    const wizardSource = classesSource.entries.find((each) => each.id === "wizard");
    wizardSource.schools.find((each) => each.id === "battle-magic").spells = ["fixture-school-spell"];
    await writeFile(classesPath, JSON.stringify(classesSource));
    const sp = await buildPackage({ sourceDir: spellSource, packageRoot: join(temp, "spells-out") });
    const spCatalogs = Object.fromEntries(Object.entries(sp.catalogs).map(([id, document]) => [id, document.entries]));
    const spEntry = (catalog, id) => spCatalogs[catalog].find((each) => each.id === id);
    const caster = (cls, level, picks = {}, fields = {}) =>
      applyBuilder(sp.ruleset, spCatalogs, {
        fields: { level, ...fields },
        picks: { ancestry: ["human"], class: [cls], ...picks },
      });
    const offered = (made, step = "spells") => [...(made.offers[step] ?? [])].sort();
    const stepOf = (id) => sp.ruleset.sheet.builder.steps.find((step) => step.id === id);
    const spellRows = (made) => made.build.rows.filter((row) => row.list === "spells");

    // the catalog, its filters and its rows
    const declared = sp.ruleset.catalogs.find((catalog) => catalog.id === "spells");
    assert.deepEqual(
      declared.filters.map((filter) => filter.id),
      ["kind", "traditions", "rank", "focus_rank", "ritual_rank", "step"],
    );
    assert.deepEqual(declared.feeds, ["spells"]);
    assert.equal(spCatalogs.spells.length, 14);
    assert.deepEqual(spEntry("spells", "fixture-occult-primal-1").filters, {
      kind: "spell",
      rank: 1,
      step: "spells",
      traditions: ["occult", "primal"],
    });
    assert.equal(spEntry("spells", "fixture-arcane-cantrip").filters.rank, 0);
    assert.deepEqual(spEntry("spells", "fixture-school-spell").filters, {
      focus_rank: 1,
      kind: "focus",
      step: "spells",
    });
    assert.deepEqual(spEntry("spells", "fixture-ritual").filters, { kind: "ritual", ritual_rank: 2, step: "none" });
    assert.equal(spEntry("spells", "fixture-ritual").offeredWhen, undefined);
    assert.deepEqual(spEntry("spells", "fixture-occult-primal-1").rows, [
      {
        list: "spells",
        values: {
          kind: "spell",
          name: "fixture occult primal 1",
          prepared: false,
          rank: 1,
          repertoire: false,
          text: "fixture-occult-primal-1.",
        },
      },
    ]);
    // a focus spell's row is prepared wherever it is written (a step, a grant or the list's picker), so the fight
    // always offers it; a cantrip is offered by its kind, and a spell or ritual is written unprepared
    for (const entry of spCatalogs.spells) {
      assert.equal(entry.rows[0].values.prepared, entry.filters.kind === "focus", `${entry.id} prepared`);
      assert.equal(entry.rows[0].values.repertoire, false, `${entry.id} repertoire`);
    }
    assert.match(spEntry("spells", "fixture-occult-primal-1").summary, /^Rank 1 spell \(occult, primal; mental\)\./u);
    assert.equal(spEntry("spells", "fixture-divine-1").rows[0].values.text.length, 1000);
    // a spell of two traditions reads the larger of the two casters' values
    assert.deepEqual(spEntry("spells", "fixture-occult-primal-1").offeredWhen, { derived: "casts_occult_or_primal" });
    assert.deepEqual(spEntry("spells", "fixture-arcane-1").offeredWhen, { derived: "casts_arcane" });
    // the Spells list: a row per spell, its text up to 1000 characters, shown by rank and summed up by kind
    const list = sp.ruleset.sheet.lists.find((each) => each.id === "spells");
    assert.equal(list.maxItems, 80);
    assert.deepEqual(
      list.columns.map(({ id, type, maxLength, min, max }) => [id, type, maxLength ?? max, min]),
      [
        ["name", "text", 80, undefined],
        ["rank", "number", 10, 0],
        ["kind", "enum", undefined, undefined],
        ["prepared", "boolean", undefined, undefined],
        ["repertoire", "boolean", undefined, undefined],
        ["text", "longtext", 1000, undefined],
      ],
    );
    assert.deepEqual(list.columns[2].values, ["cantrip", "spell", "focus", "ritual"]);
    // prepared: a tick on the sheet, off unless a row says otherwise
    assert.deepEqual(list.columns[3], { id: "prepared", label: "Prepared", type: "boolean", default: false });
    // repertoire: the Repertoire step stamps it, and every catalog row writes it false, so the bard's Prepared spells
    // step (which reads a row's own cell) can leave repertoire picks out
    assert.deepEqual(list.columns[4], { id: "repertoire", label: "Repertoire", type: "boolean", default: false });
    assert.equal(list.display.mark, "prepared");
    assert.deepEqual(
      sp.ruleset.gm.sheetSummary.lists.find((each) => each.list === "spells"),
      { list: "spells", nameColumn: "name", columns: ["rank"], groupBy: "kind" },
    );
    // Armor Class reaches the sheet card and the Game Master's per-turn block through the sheet summary
    for (const id of ["armor_class", "armor_class_shield"])
      assert.ok(sp.ruleset.gm.sheetSummary.derived.includes(id), `${id} is in the sheet summary`);
    // the Spells step: after the feat steps, before skills; rituals are left to the plain list picker
    const ids = sp.ruleset.sheet.builder.steps.map((step) => step.id);
    assert.deepEqual(ids.slice(ids.indexOf("background_by_level")), [
      "background_by_level",
      "spells",
      "repertoire",
      "domain_spells",
      "advanced_domain_spells",
      "prepared",
      "granted_prepared",
      "gear",
      "skills",
    ]);
    // a prepared caster's spells (and a ranger's warden spells) are picked at the Spells step, written unprepared
    // but for focus spells; a spontaneous caster's (the bard's) at the Repertoire step, written prepared
    const { $comment: _spellsComment, ...spellsStep } = stepOf("spells");
    assert.deepEqual(spellsStep, {
      id: "spells",
      label: "Spells",
      kind: "catalog",
      catalog: "spells",
      min: 0,
      max: 60,
      filters: { kind: ["cantrip", "spell", "focus"], step: "spells" },
      upTo: { filter: "rank", value: { derived: "castable_rank" } },
      when: { derived: "has_prepared_spells" },
    });
    const { $comment: _repertoireComment, ...repertoireStep } = stepOf("repertoire");
    assert.deepEqual(repertoireStep, {
      id: "repertoire",
      label: "Spell repertoire",
      kind: "catalog",
      catalog: "spells",
      min: 0,
      max: 60,
      filters: { kind: ["cantrip", "spell", "focus"], step: "spells" },
      upTo: { filter: "rank", value: { derived: "castable_rank" } },
      stamp: { prepared: true, repertoire: true },
      when: { derived: "is_class_bard" },
    });
    {
      const bard = caster("bard", 1, { repertoire: ["fixture-occult-1"] });
      assert.ok(bard.visible.includes("repertoire") && !bard.visible.includes("spells"), "the bard's step only");
      assert.deepEqual(offered(bard, "repertoire"), ["fixture-occult-1", "fixture-occult-primal-1"]);
      assert.deepEqual(
        spellRows(bard).map((row) => [row.values.name, row.values.prepared]),
        [["fixture occult 1", true]],
      );
      const wizard = caster("wizard", 1, { spells: ["fixture-arcane-1", "fixture-arcane-cantrip"] });
      assert.ok(!wizard.visible.includes("repertoire"), "a prepared caster has no repertoire");
      assert.deepEqual(
        spellRows(wizard)
          .map((row) => [row.values.name, row.values.prepared])
          .sort(),
        [
          ["fixture arcane 1", false],
          ["fixture arcane cantrip", false],
        ],
      );
      // a witch whose patron teaches occult spells is a prepared caster: the Spells step
      const occultWitch = caster("witch", 1, { advancement: ["witch-01-patron-spite"] });
      assert.ok(occultWitch.visible.includes("spells") && !occultWitch.visible.includes("repertoire"));
      // a focus spell, granted or picked, is written prepared
      const school = caster("wizard", 1, { advancement: ["wizard-01-school-battle-magic"] });
      assert.deepEqual(
        spellRows(school).map((row) => row.values.prepared),
        [true],
      );
      const warden = caster("ranger", 1, { class_feats: ["initiate-warden"], spells: ["fixture-warden-spell"] });
      assert.deepEqual(
        spellRows(warden).map((row) => row.values.prepared),
        [true],
      );
    }

    // spells by tradition and rank: a 1st-level wizard gets arcane cantrips and 1st-rank spells, a 3rd-level one
    // 2nd rank too, and a cleric divine spells only
    assert.deepEqual(offered(caster("wizard", 1)), ["fixture-arcane-1", "fixture-arcane-cantrip"]);
    assert.deepEqual(offered(caster("wizard", 3)), ["fixture-arcane-1", "fixture-arcane-2", "fixture-arcane-cantrip"]);
    assert.deepEqual(offered(caster("cleric", 1)), ["fixture-divine-1"]);
    assert.equal(
      evaluateSheet(sp.ruleset, { fields: { class: "wizard", level: 19 } }).derived.get("castable_rank"),
      10,
    );
    assert.equal(
      evaluateSheet(sp.ruleset, { fields: { class: "fighter", level: 19 } }).derived.get("castable_rank"),
      0,
    );
    // a picked spell writes its row
    assert.deepEqual(
      spellRows(caster("wizard", 1, { spells: ["fixture-arcane-1"] })).map((row) => row.values.name),
      ["fixture arcane 1"],
    );

    // witch by patron: the patron's tradition is the one offered, and switching it swaps them
    const witch = (patron) => caster("witch", 1, { advancement: [`witch-01-patron-${patron}`] });
    assert.deepEqual(offered(witch("spite")), ["fixture-occult-1", "fixture-occult-primal-1"]);
    assert.deepEqual(offered(witch("winter")), ["fixture-occult-primal-1", "fixture-primal-1"]);
    assert.deepEqual(offered(witch("script")), ["fixture-arcane-1", "fixture-arcane-cantrip"]);
    assert.ok(!caster("witch", 1).visible.includes("spells"), "no patron, no tradition yet");

    // non-casters: no Spells step for a fighter, a rogue or a ranger; Initiate Warden opens it to warden spells only
    for (const cls of ["fighter", "rogue", "ranger"]) assert.ok(!caster(cls, 5).visible.includes("spells"), cls);
    const warden = caster("ranger", 1, { class_feats: ["initiate-warden"] });
    assert.ok(warden.visible.includes("spells"));
    assert.deepEqual(offered(warden), ["fixture-warden-spell"]);
    assert.equal(evaluateSheet(sp.ruleset, warden.build).derived.get("castable_rank"), 0);

    // a granted spell is held: the school's pick writes one Spells row and the step lists it as known
    const schoolPick = "wizard-01-school-battle-magic";
    assert.deepEqual(spEntry("advancement", schoolPick).grants.entries.add, [
      { catalog: "spells", ids: ["fixture-school-spell"] },
    ]);
    const school = caster("wizard", 1, { advancement: [schoolPick] });
    assert.deepEqual(
      spellRows(school).map((row) => row._catalog),
      ["spells/fixture-school-spell"],
    );
    assert.ok(school.offers.spells.includes("fixture-school-spell"));
    assert.deepEqual(school.known.spells, ["fixture-school-spell"]);
    assert.ok(!caster("wizard", 1).offers.spells.includes("fixture-school-spell"), "another school's spell");
    // picked at the step as well, it is still one row
    assert.equal(
      spellRows(caster("wizard", 1, { advancement: [schoolPick], spells: ["fixture-school-spell"] })).length,
      1,
    );
    // spell rows never count toward the focus pool
    const poolOf = (rows) => evaluateSheet(sp.ruleset, { ...school.build, rows }).derived.get("focus_pool_max");
    assert.equal(poolOf(school.build.rows), 1);
    assert.equal(poolOf(school.build.rows.filter((row) => row.list !== "spells")), 1);

    // choice gated: a domain spell is offered at the Domain spells step only, to a cleric holding Domain Initiate
    // whose first or second domain is the spell's
    const cleric = (doctrine, fields, level = 1, picks = {}) =>
      caster("cleric", level, { advancement: [`cleric-01-doctrine-${doctrine}`], ...picks }, fields);
    const holder = cleric("cloistered", { domain_1: "fire", domain_2: "air" });
    assert.ok(holder.visible.includes("domain_spells"));
    assert.deepEqual(offered(holder, "domain_spells"), ["fixture-domain-spell"]);
    assert.ok(!holder.offers.spells.includes("fixture-domain-spell"), "not at the Spells step");
    assert.deepEqual(offered(cleric("cloistered", { domain_1: "air", domain_2: "fire" }), "domain_spells"), [
      "fixture-domain-spell",
    ]);
    assert.deepEqual(offered(cleric("cloistered", { domain_1: "air", domain_2: "earth" }), "domain_spells"), []);
    assert.ok(!cleric("warpriest", { domain_1: "fire" }).visible.includes("domain_spells"), "no Domain Initiate");
    assert.deepEqual(spEntry("spells", "fixture-domain-spell").offeredWhen, { derived: "has_domain_fire" });
    assert.equal(spEntry("spells", "fixture-domain-spell").filters.step, "domain_spells");
    assert.ok(!cleric("cloistered", { domain_1: "fire" }).visible.includes("advanced_domain_spells"));
    const advanced = cleric("cloistered", { domain_1: "fire" }, 8, { class_feats: ["advanced-domain"] });
    assert.deepEqual(offered(advanced, "advanced_domain_spells"), ["fixture-advanced-domain-spell"]);
    for (const [id, feat] of [
      ["domain_spells", "feat_domain_initiate"],
      ["advanced_domain_spells", "feat_advanced_domain"],
    ]) {
      const { $comment: _domainComment, label: _domainLabel, ...step } = stepOf(id);
      assert.deepEqual(step, {
        id,
        kind: "catalog",
        catalog: "spells",
        min: 0,
        max: 2,
        countFrom: { derived: `${id}_count` },
        filters: { kind: "focus", step: id },
        when: { field: feat },
      });
    }
    // one domain spell per copy held: one Domain Initiate takes one of two, both copies take two
    const twoDomains = { domain_1: "fire", domain_2: "sun" };
    const domainPicks = ["fixture-domain-spell", "fixture-sun-domain-spell"];
    const domainRows = (made) =>
      spellRows(made)
        .map((row) => row._catalog)
        .sort();
    const oneCopy = cleric("cloistered", twoDomains, 1, { domain_spells: domainPicks });
    assert.deepEqual(offered(oneCopy, "domain_spells"), domainPicks);
    assert.equal(evaluateSheet(sp.ruleset, oneCopy.build).derived.get("domain_spells_count"), 1);
    assert.deepEqual(domainRows(oneCopy), ["spells/fixture-domain-spell"]);
    // (a cleric's first class feat slot is at 2nd level)
    const twoCopies = cleric("cloistered", twoDomains, 2, {
      class_feats: ["domain-initiate-2"],
      domain_spells: domainPicks,
    });
    assert.equal(evaluateSheet(sp.ruleset, twoCopies.build).derived.get("domain_spells_count"), 2);
    assert.deepEqual(domainRows(twoCopies), ["spells/fixture-domain-spell", "spells/fixture-sun-domain-spell"]);
    // Advanced Domain likewise, though its second copy has no flag: the copies are counted by their rows
    const advancedPicks = ["fixture-advanced-domain-spell", "fixture-sun-advanced-spell"];
    const advancedRows = (made) => domainRows(made).filter((ref) => /advanced/u.test(ref));
    const oneAdvanced = cleric("cloistered", twoDomains, 8, {
      class_feats: ["advanced-domain"],
      advanced_domain_spells: advancedPicks,
    });
    assert.equal(evaluateSheet(sp.ruleset, oneAdvanced.build).derived.get("advanced_domain_spells_count"), 1);
    assert.deepEqual(advancedRows(oneAdvanced), ["spells/fixture-advanced-domain-spell"]);
    const twoAdvanced = cleric("cloistered", twoDomains, 10, {
      class_feats: ["domain-initiate-2", "advanced-domain", "advanced-domain-2"],
      advanced_domain_spells: advancedPicks,
    });
    assert.equal(evaluateSheet(sp.ruleset, twoAdvanced.build).derived.get("advanced_domain_spells_count"), 2);
    assert.equal(advancedRows(twoAdvanced).length, 2);

    // a source change that should stop the build, and what the message names
    const refused = async (name, change, pattern) => {
      const root = await mkdtemp(join(temp, `bad-spells-${name}-`));
      await cp(spellSource, root, { recursive: true });
      await change(root);
      await assert.rejects(
        () => buildPackage({ sourceDir: root, packageRoot: join(temp, `bad-spells-${name}-out`) }),
        pattern,
      );
    };
    const withSpell = (changed) => async (root) => writeSpells(root, { ...fixtureSpells, "extra.json": [changed] });

    // spell row text limit: 1001 characters stop the build, naming the spell
    await refused(
      "long",
      withSpell(spell("fixture-too-long", "spell", 1, { traditions: ["arcane"], text: `${"l".repeat(1000)}.` })),
      /fixture-too-long.*1000/u,
    );
    // bad spell input: an unknown spell on a feat, a cantrip without traditions, a focus spell without grantedBy, a
    // grantedBy feat with no flag, and a spell no class can be offered
    await refused(
      "unknown",
      async (root) => {
        const path = join(root, "feats", "class-wizard.json");
        const feats = JSON.parse(await readFile(path, "utf8"));
        feats[0].spells = ["no-such-spell"];
        await writeFile(path, JSON.stringify(feats));
      },
      /no-such-spell/u,
    );
    await refused("bare-cantrip", withSpell(spell("fixture-bare", "cantrip", 0)), /fixture-bare.*traditions/u);
    await refused("ungranted", withSpell(spell("fixture-loose", "focus", 1)), /fixture-loose.*grantedBy/u);
    await refused(
      "no-flag",
      withSpell(spell("fixture-unflagged", "focus", 1, { grantedBy: { feat: "reach-spell" } })),
      /fixture-unflagged.*feat_reach_spell/u,
    );
    // has_prepared_spells is the Engine's maximum of at most 12 values: the 4 traditions (the occult one through the
    // witch alone), the fixture warden spell's gate and 8 more from fighter feats' flags make 13, which stops the build
    // with a named error
    await refused(
      "openers",
      async (root) => {
        const featIds = [
          "aggressive-block",
          "barreling-charge",
          "brutish-shove",
          "double-shot",
          "double-slice",
          "lunge",
          "slam-down",
          "vicious-swing",
        ];
        const openers = featIds.map((feat) => spell(`fixture-opener-${feat}`, "focus", 1, { grantedBy: { feat } }));
        await writeSpells(root, { ...fixtureSpells, "extra.json": openers });
      },
      /has_prepared_spells would read 13 values .*over a maximum's 12/u,
    );
    // the bard's Prepared spells step is gated on the one spontaneous caster class: a second (the cleric made
    // spontaneous) stops the build with a named error
    await refused(
      "second-spontaneous",
      async (root) => {
        const path = join(root, "classes.json");
        const classes = JSON.parse(await readFile(path, "utf8"));
        classes.entries.find((each) => each.id === "cleric").spellcasting.kind = "spontaneous";
        await writeFile(path, JSON.stringify(classes));
      },
      /Prepared spells step reads one spontaneous caster class, and the package has 2/u,
    );
    // the focus pool is a sum of focus_max and one term per 10 focus-feat rows, and a sum takes at most 12 terms:
    // giving every fighter feat a Focus Point makes more than 110 rows, which stops the build with a named error
    await refused(
      "focus-pool",
      async (root) => {
        const path = join(root, "feats", "class-fighter.json");
        const feats = JSON.parse(await readFile(path, "utf8"));
        for (const feat of feats) feat.focusPoints = 1;
        await writeFile(path, JSON.stringify(feats));
      },
      /focus_pool_sum would add \d+ terms .*over a sum's 12/u,
    );
    // a granted_<spell> sum id is cut to 40 characters: two spells the cut gives one id stop the build
    {
      const longSpell = (tail) =>
        spell(`fixture-lesson-granted-spell-with-a-long-${tail}`, "focus", 1, {
          grantedBy: { feat: ["basic-lesson", "greater-lesson"] },
        });
      await refused(
        "granted-cut",
        async (root) => {
          await writeSpells(root, { ...fixtureSpells, "extra.json": [longSpell("one"), longSpell("two")] });
          const path = join(root, "feats", "class-witch.json");
          const feats = JSON.parse(await readFile(path, "utf8"));
          for (const id of ["basic-lesson", "greater-lesson"])
            feats.find((feat) => feat.id === id).options.find((option) => option.id === "life").spells = [
              "fixture-lesson-granted-spell-with-a-long-one",
              "fixture-lesson-granted-spell-with-a-long-two",
            ];
          await writeFile(path, JSON.stringify(feats));
        },
        /two granted values share the id granted_fixture_lesson_granted_spell_wit/u,
      );
    }
    // an exclusive group on spells is a choice of two or more focus spells
    await refused(
      "lone-group",
      withSpell(spell("fixture-alone", "focus", 1, { grantedBy: { feat: "initiate-warden" }, exclusive: "alone" })),
      /exclusive group alone holds one spell/u,
    );
    await refused(
      "nobody",
      async (root) => {
        // no class casts primal spells: the druid's tradition and the primal patrons are moved to occult
        const path = join(root, "classes.json");
        const source = JSON.parse(await readFile(path, "utf8"));
        for (const each of source.entries) {
          if (each.spellcasting?.tradition === "primal") each.spellcasting.tradition = "occult";
          for (const patron of each.patrons ?? []) if (patron.tradition === "primal") patron.tradition = "occult";
        }
        await writeFile(path, JSON.stringify(source));
      },
      /fixture-primal-1.*no class/u,
    );
  }

  // spell budgets: the real package with its spells
  {
    const rulesetBytes = (await readFile(join(first, "ruleset.json"))).length;
    const spellsBytes = (await readFile(join(first, "catalogs", "spells.json"))).length;
    const { fields, derived, lists } = definition.sheet;
    console.log(
      `2e Remaster (ORC) spells: ${entriesOf("spells").length} entries; fields ${fields.length}, derived ${derived.length}, lists ${lists.length}, steps ${definition.sheet.builder.steps.length}, ruleset.json ${rulesetBytes} bytes, spells.json ${spellsBytes} bytes`,
    );
    // with armor_rank, feat_armor_proficiency_heavy, feat_unburdened_iron and the four weapon ranks
    assert.equal(fields.length, 239);
    assert.ok(fields.length <= 240, `${fields.length} fields, over the limit of 240`);
    // with the Spells, Repertoire, Domain spells, Advanced domain spells, Witch hex, both Prepared spells and Gear steps
    assert.equal(definition.sheet.builder.steps.length, 28);
    // the Engine takes ids of 40 characters at most (a generated offer or gate id is cut to fit)
    for (const each of derived) assert.ok(each.id.length <= 40, `derived id ${each.id} is over 40 characters`);
    // a cap of our own, under the Engine's limit of 800 derived values
    assert.ok(derived.length <= 700, `${derived.length} derived values, over the 700 cap`);
    assert.ok(lists.length <= 20);
    assert.ok(definition.sheet.builder.steps.length <= 32);
    assert.ok(rulesetBytes < 524288);
    assert.ok(spellsBytes < 2 * 1024 * 1024);
    assert.ok(entriesOf("spells").length <= 2000);
    for (const entry of entriesOf("spells")) assert.ok(entry.rows[0].values.text.length <= 1000, entry.id);
    // the caster's divine source is "your patron", as in the cleric's feats: the sheet holds no deity
    for (const entry of entriesOf("spells"))
      assert.doesNotMatch(entry.rows[0].values.text, /\byour (?:\w+ )?deity/iu, entry.id);
    // every catalog file is schemaVersion 1, the only catalog file version the Engine reads (a manifest's own
    // schemaVersion is a separate number)
    for (const [id, document] of Object.entries(built.catalogs))
      assert.equal(document.schemaVersion, 1, `catalogs/${id}.json schemaVersion`);
    // every focus spell's row is prepared, so the fight offers it however the row was written (a variant is
    // cast from its parent's row)
    for (const entry of entriesOf("spells").filter((each) => !each.variantOf))
      assert.equal(entry.rows[0].values.prepared, entry.filters.kind === "focus", `${entry.id} prepared`);
  }

  // spells in a fight: a spell's 2e facts (its source `fight`) become Engine mechanics on its catalog entry, and a
  // spell whose main effect the fight can't run stays text with the reason
  {
    const spell = (id) => entryOf("spells", id);
    const mech = (id) => spell(id).mechanics;
    const slot = (rank) => [{ pool: `slots_${rank}`, amount: 1 }];
    const byRank = (from) => Array.from({ length: 11 - from }, (_, at) => [from + at, at]);
    // a cantrip heightens off cantrip_rank: Electric Arc's 1d4 a rank from rank 2, with no cost
    const arc = mech("electric-arc");
    assert.deepEqual(arc.amount, { dice: "2d4" });
    assert.equal(arc.damageType, "electricity");
    assert.deepEqual(arc.save, { save: "reflex", onSuccess: "basic" });
    assert.equal(arc.targetCount, 2);
    assert.equal(arc.actions, 2);
    assert.equal(arc.range, 30);
    assert.deepEqual(arc.scales, { from: { derived: "cantrip_rank" }, table: byRank(1) });
    assert.equal(arc.cost, undefined);
    // 1 to 3 actions: one variant per count, each from a 1st-rank slot, a shard per action and one more per
    // action every 2 ranks
    // the Engine charges a variant to its parent's row, so the parent carries the cost as a utility nobody takes
    const barrage = spell("force-barrage");
    assert.deepEqual(barrage.mechanics, { kind: "utility", cost: slot(1) });
    assert.deepEqual(barrage.variants, ["force-barrage-1", "force-barrage-2", "force-barrage-3"]);
    for (const n of [1, 2, 3]) {
      const variant = spell(`force-barrage-${n}`);
      assert.equal(variant.variantOf, "force-barrage");
      assert.equal(variant.variants, undefined);
      assert.equal(variant.mechanics.actions, n);
      assert.equal(variant.mechanics.autoHit, true);
      assert.equal(variant.mechanics.targetCount, n);
      assert.deepEqual(variant.mechanics.cost, slot(1));
      assert.deepEqual(variant.mechanics.amount, { dice: "1d4", flat: 1 });
      assert.equal(variant.mechanics.damageType, "force");
      assert.equal(variant.mechanics.targetsPerCostStep, n);
      assert.equal(variant.mechanics.targetsPerCostStepsEvery, 2);
      // every shard may hit the same creature
      assert.equal(variant.mechanics.targetsRepeat, true);
      // a variant is never picked on its own: no builder step offers it
      assert.equal(variant.filters.step, "none");
    }
    // Heal: the living healed, the undead harmed, never both in one variant
    const heal = spell("heal");
    assert.deepEqual(heal.mechanics, { kind: "utility", cost: slot(1) });
    // the 3-action emanation heals the living and harms the undead in one cast, which two variants would not be:
    // it stays the Game Master's
    assert.deepEqual(heal.variants, ["heal-1", "heal-1-undead", "heal-2", "heal-2-undead"]);
    for (const id of ["heal-3", "heal-3-undead", "harm-3", "harm-3-living"]) assert.equal(spell(id), undefined, id);
    const heal1 = mech("heal-1");
    assert.equal(heal1.kind, "heal");
    assert.equal(heal1.actions, 1);
    assert.equal(heal1.range, 5);
    assert.equal(heal1.targets, "ally");
    assert.deepEqual(heal1.targetTypes, { is: { types: ["living"] }, not: { tags: ["void_healing"] } });
    assert.deepEqual(heal1.amount, { dice: "1d8" });
    assert.deepEqual(heal1.perCostStep, { dice: "1d8" });
    assert.deepEqual(heal1.cost, slot(1));
    const heal2 = mech("heal-2");
    assert.equal(heal2.actions, 2);
    assert.equal(heal2.range, 30);
    assert.deepEqual(heal2.amount, { dice: "1d8", flat: 8 });
    assert.deepEqual(heal2.perCostStep, { dice: "1d8", flat: 8 });
    for (const id of heal.variants) {
      const each = mech(id);
      assert.ok(!(each.kind === "heal" && each.damageType !== undefined), `${id} heals and harms`);
      assert.equal(each.kind === "heal", !id.endsWith("-undead"), id);
    }
    // untyped opponent is not harmed by vitality: a target the Game Master gave no type matches no `is`
    for (const id of heal.variants.filter((each) => mech(each).damageType !== undefined)) {
      assert.equal(mech(id).damageType, "vitality", id);
      assert.deepEqual(mech(id).targetTypes.is.types, ["undead"], id);
      assert.deepEqual(mech(id).save, { save: "fortitude", onSuccess: "basic" }, id);
      assert.deepEqual(mech(id).perCostStep, { dice: "1d8" }, id);
    }
    // Harm, the other way round: void harms the living, and mends the undead
    const harm = spell("harm");
    assert.deepEqual(harm.variants, ["harm-1", "harm-1-living", "harm-2", "harm-2-living"]);
    assert.deepEqual(harm.mechanics, { kind: "utility", cost: slot(1) });
    // a spell that is only that split stays text
    assert.deepEqual(
      spellMechanics({
        id: "x",
        label: "X",
        kind: "spell",
        rank: 1,
        fight: {
          actions: 3,
          area: { shape: "emanation", size: 30 },
          save: { save: "fortitude", basic: true },
          heal: { dice: "1d8" },
          damage: [{ dice: "1d8", type: "vitality" }],
          vs: "undead",
        },
      }),
      { text: "split-area" },
    );
    assert.deepEqual(mech("harm-2").targetTypes, { is: { types: ["undead"], tags: ["void_healing"] } });
    assert.deepEqual(mech("harm-2").amount, { dice: "1d8", flat: 8 });
    assert.equal(mech("harm-1-living").damageType, "void");
    assert.deepEqual(mech("harm-1-living").targetTypes, { is: { types: ["living"] }, not: { tags: ["void_healing"] } });
    // Fear: a condition for each result of a Will save; the mindless ignore it (it is mental)
    const fear = mech("fear");
    assert.equal(fear.kind, "debuff");
    assert.deepEqual(fear.save, { save: "will", onSuccess: "none" });
    assert.deepEqual(fear.applies, [
      { condition: "frightened", value: 1, on: ["success"], duration: "instant" },
      { condition: "frightened", value: 2, on: ["failure"], duration: "instant" },
      { condition: "frightened", value: 3, on: ["critical_failure"], duration: "instant" },
      { condition: "fleeing", on: ["critical_failure"], duration: { rounds: 1 } },
    ]);
    assert.deepEqual(fear.targetTypes, { not: { tags: ["mindless"] } });
    assert.equal(fear.targetCount, 1);
    assert.deepEqual(fear.cost, slot(1));
    // Heightened (3rd), up to five creatures, is recorded but not emitted: the Engine charges a variant its
    // parent's slot, so a rank variant would cast from a 1st-rank slot. Fear casts from any slot at its base
    assert.equal(spell("fear").variants, undefined);
    assert.equal(spell("fear-3"), undefined);
    {
      const modeling = await readFile(join(committedRoot, "MODELING.md"), "utf8");
      assert.match(modeling, /heightening that adds targets or area at a set rank is the Game Master's/u);
      // every rider the fight leaves out has its line
      assert.match(modeling, /3-action version[^.]*is the Game Master's/su);
      assert.match(modeling, /Force Barrage rolls and resists each shard on its own/u);
      assert.match(modeling, /Cry of Destruction always rolls d8s/u);
      assert.match(modeling, /An opponent with no creature type/u);
    }
    // Fireball: a 20-foot burst, 2d6 more a rank
    const fireball = mech("fireball");
    assert.deepEqual(fireball.area, { shape: "burst", size: 20 });
    assert.equal(fireball.targetCount, 4);
    assert.equal(fireball.range, 500);
    assert.deepEqual(fireball.amount, { dice: "6d6" });
    assert.deepEqual(fireball.perCostStep, { dice: "2d6" });
    assert.deepEqual(fireball.cost, slot(3));
    // Shield: +1 circumstance to AC until the caster's next turn starts; Shield Block stays text
    assert.deepEqual(mech("shield"), {
      kind: "buff",
      actions: 1,
      range: 0,
      targets: "self",
      applies: [{ condition: "shielded", duration: { rounds: 1, at: "turn-start" } }],
    });
    assert.deepEqual(definition.combat.conditions.find((each) => each.condition === "shielded").modifiers, [
      { to: "defense", flat: 1, kind: "circumstance" },
    ]);
    assert.match(spell("shield").rows[0].values.text, /Shield Block/u);
    // a focus spell spends a Focus Point and heightens off cantrip_rank
    const cry = mech("cry-of-destruction");
    assert.deepEqual(cry.cost, [{ pool: "focus_points", amount: 1 }]);
    assert.deepEqual(cry.area, { shape: "cone", size: 15 });
    // a cone holds one creature per 5 feet in a fight without a board, as a burst does
    assert.equal(cry.targetCount, 3);
    assert.deepEqual(cry.save, { save: "fortitude", onSuccess: "basic" });
    assert.deepEqual(cry.amount, { dice: "1d8" });
    assert.equal(cry.damageType, "sonic");
    assert.deepEqual(cry.scales, { from: { derived: "cantrip_rank" }, table: byRank(1) });
    // each spell with a fight either casts in the fight ("mechanics", with variants or not) or stays text with the
    // reason its source facts give; a spell with no fight has neither
    const fought = {
      "force-barrage": "mechanics",
      heal: "mechanics",
      harm: "mechanics",
      fear: "mechanics",
      fireball: "mechanics",
      // cantrips
      "caustic-blast": "mechanics",
      daze: "mechanics",
      "divine-lance": "mechanics",
      "electric-arc": "mechanics",
      frostbite: "mechanics",
      "gouging-claw": "mechanics",
      ignition: "mechanics",
      shield: "mechanics",
      stabilize: "mechanics",
      "tangle-vine": "attack-degree",
      "telekinetic-projectile": "mechanics",
      "vitality-lash": "mechanics",
      "void-warp": "mechanics",
      // bard, druid and ranger focus spells
      "hymn-of-healing": "fast-healing",
      cornucopia: "triggered",
      "tempest-surge": "mechanics",
      "rangers-bramble": "zone",
      // cleric domain spells
      "delusional-pride": "penalty",
      "creative-splash": "random-effect",
      "eradicate-undeath": "mechanics",
      "cry-of-destruction": "mechanics",
      "dreamers-call": "incapacitation",
      "hurtling-stone": "mechanics",
      "localized-quake": "mechanics",
      "fire-ray": "mechanics",
      "rebuke-death": "mechanics",
      overstuff: "mechanics",
      "take-its-course": "affliction",
      moonbeam: "mechanics",
      "vibrant-thorns": "triggered",
      "natures-bounty": "triggered",
      "waking-nightmare": "mechanics",
      "shared-nightmare": "incapacitation",
      "savor-the-sting": "mechanics",
      "charming-touch": "incapacitation",
      "captivating-adoration": "condition:fascinated",
      "dazzling-flash": "condition:dazzled",
      "vital-luminance": "triggered",
      "tricksters-twin": "illusion",
      "touch-of-obedience": "mechanics",
      "commanding-lash": "command",
      "touch-of-undeath": "mechanics",
      "malignant-sustenance": "fast-healing",
      "appearance-of-wealth": "condition:fascinated",
      "weapon-surge": "buff",
      // witch hexes
      "clinging-ice": "mechanics",
      "evil-eye": "mechanics",
      "life-boost": "fast-healing",
      "needle-of-vengeance": "triggered",
      "shroud-of-night": "condition:concealed",
      "veil-of-dreams": "penalty",
      "wilding-word": "penalty",
      "malicious-shadow": "sustained-damage",
      "personal-blizzard": "sustained-damage",
      "curse-of-death": "sustained-damage",
      // reactions, ally buffs, a wall and a spell with no fight effect
      prestidigitation: "no-fight-effect",
      "courageous-anthem": "mechanics",
      "rallying-anthem": "buff",
      "house-of-imaginary-walls": "zone",
      "untamed-shift": "buff",
      "gravity-weapon": "buff",
      "healers-blessing": "buff",
      "magics-vessel": "buff",
      "mystic-beacon": "buff",
      "touch-of-the-moon": "buff",
      "protectors-sphere": "buff",
      "precious-metals": "buff",
      "stoke-the-heart": "buff",
      "shifting-form": "buff",
      "ignite-ambition": "reaction",
      "deaths-call": "reaction",
      "retributive-pain": "reaction",
      "community-restoration": "reaction",
      "disperse-into-air": "reaction",
      "flame-barrier": "reaction",
      "enduring-might": "reaction",
      "protectors-sacrifice": "reaction",
      "phase-familiar": "reaction",
      "energy-absorption": "reaction",
      "pushing-gust": "forced-movement",
      "heal-animal": "target-kind",
      "heal-companion": "target-kind",
      "soothing-mist": "mechanics",
      // wizard school spells
      "charming-push": "incapacitation",
      "force-bolt": "mechanics",
      "hand-of-the-apprentice": "weapon-damage",
      "scramble-body": "mechanics",
      // rank 1 and 2 spells
      bane: "penalty",
      "breathe-fire": "mechanics",
      charm: "incapacitation",
      command: "command",
      "dizzying-colors": "incapacitation",
      enfeeble: "mechanics",
      "gentle-landing": "reaction",
      "goblin-pox": "affliction",
      "grim-tendrils": "mechanics",
      "gust-of-wind": "forced-movement",
      "hydraulic-push": "mechanics",
      "ill-omen": "penalty",
      "infuse-vitality": "buff",
      "pest-form": "buff",
      "phantom-pain": "save-degree",
      "pummeling-rubble": "mechanics",
      "runic-body": "buff",
      "runic-weapon": "buff",
      sleep: "incapacitation",
      soothe: "mechanics",
      "spider-sting": "affliction",
      "spirit-link": "fast-healing",
      thunderstrike: "mechanics",
      "acid-grip": "mechanics",
      "animal-form": "buff",
      "blood-vendetta": "reaction",
      calm: "incapacitation",
      "cleanse-affliction": "affliction",
      deafness: "condition:deafened",
      enlarge: "buff",
      "false-vitality": "mechanics",
      "floating-flame": "sustained-damage",
      "ghostly-carrier": "buff",
      "illusory-creature": "illusion",
      "laughing-fit": "mechanics",
      "noise-blast": "mechanics",
      "oaken-resilience": "buff",
      "one-with-plants": "no-fight-effect",
      paranoia: "illusion",
      "resist-energy": "buff",
      "revealing-light": "condition:dazzled",
      "share-life": "buff",
      shatter: "no-fight-effect",
      "sound-body": "counteract",
      "spiritual-armament": "sustained-damage",
      "blazing-bolt": "mechanics",
      stupefy: "mechanics",
      "telekinetic-maneuver": "attack-degree",
      // ten minutes to cast: no action count, and nothing a fight uses
      mending: "no-fight-effect",
      "marvelous-mount": "no-fight-effect",
      // rank 3 to 5 spells
      "aqueous-orb": "zone",
      blindness: "incapacitation",
      "chilling-darkness": "mechanics",
      "crisis-of-faith": "mechanics",
      earthbind: "target-kind",
      enthrall: "condition:fascinated",
      "holy-light": "mechanics",
      hypnotize: "condition:fascinated",
      "insect-form": "buff",
      "lightning-bolt": "mechanics",
      "mind-reading": "no-fight-effect",
      "one-with-stone": "no-fight-effect",
      paralyze: "incapacitation",
      "ring-of-truth": "no-fight-effect",
      "safe-passage": "no-fight-effect",
      slow: "mechanics",
      "vampiric-feast": "mechanics",
      "wall-of-thorns": "zone",
      "aerial-form": "buff",
      confusion: "condition:confused",
      "dinosaur-form": "buff",
      "divine-wrath": "save-degree",
      "fire-shield": "buff",
      flicker: "buff",
      "hydraulic-torrent": "mechanics",
      "mountain-resilience": "buff",
      nightmare: "no-fight-effect",
      "outcasts-curse": "penalty",
      "planar-tether": "counteract",
      "rewrite-memory": "no-fight-effect",
      suggestion: "incapacitation",
      "talking-corpse": "no-fight-effect",
      "vapor-form": "buff",
      "vision-of-death": "mechanics",
      "vital-beacon": "triggered",
      "wall-of-fire": "zone",
      "weapon-storm": "weapon-damage",
      banishment: "incapacitation",
      "breath-of-life": "reaction",
      "control-water": "no-fight-effect",
      "divine-immolation": "mechanics",
      "elemental-form": "buff",
      "howling-blizzard": "mechanics",
      "impaling-spike": "mechanics",
      "invoke-spirits": "sustained-damage",
      "mariners-curse": "mechanics",
      "mind-probe": "no-fight-effect",
      "moon-frenzy": "buff",
      "plant-form": "buff",
      "scouting-eye": "no-fight-effect",
      "shadow-blast": "save-choice",
      slither: "zone",
      "spiritual-guardian": "sustained-damage",
      "subconscious-suggestion": "incapacitation",
      "synaptic-pulse": "incapacitation",
      "toxic-cloud": "zone",
      "wall-of-ice": "zone",
      "wall-of-stone": "zone",
      "wave-of-despair": "penalty",
    };
    const sourceSpells = new Map();
    for (const file of (await readdir(join(sourceDir, "spells"))).filter((each) => each.endsWith(".json")))
      for (const each of JSON.parse(await readFile(join(sourceDir, "spells", file), "utf8")))
        sourceSpells.set(each.id, each);
    for (const [id, expected] of Object.entries(fought)) {
      assert.ok(sourceSpells.get(id)?.fight, `${id} has a fight in its source`);
      const { text } = spellMechanics(sourceSpells.get(id));
      assert.equal(text ?? "mechanics", expected, id);
    }
    for (const entry of entriesOf("spells").filter((each) => !each.variantOf))
      assert.equal(!!(entry.mechanics || entry.variants), fought[entry.id] === "mechanics", entry.id);
    for (const [id, each] of sourceSpells)
      if (each.fight) assert.ok(fought[id], `${id} has a fight but no expectation`);
    // a damaging cantrip heightens by its own dice off cantrip_rank, every 2 ranks for a Heightened (+2)
    assert.deepEqual(mech("caustic-blast").scales.table, [
      [1, 0],
      [3, 1],
      [5, 2],
      [7, 3],
      [9, 4],
    ]);
    assert.equal(mech("caustic-blast").targetCount, 1);
    assert.deepEqual(mech("daze").targetTypes, { not: { tags: ["mindless"] } });
    assert.equal(mech("daze").applies, undefined);
    assert.equal(mech("divine-lance").attackRoll, true);
    assert.equal(mech("divine-lance").damageType, "spirit");
    assert.deepEqual(mech("vitality-lash").targetTypes, { is: { types: ["undead"], tags: ["void_healing"] } });
    assert.deepEqual(mech("void-warp").targetTypes, { is: { types: ["living"] }, not: { tags: ["void_healing"] } });
    // enfeebled 1 on a critical failure, until the caster's next turn starts
    for (const id of ["vitality-lash", "void-warp"])
      assert.deepEqual(
        mech(id).applies,
        [
          {
            condition: "enfeebled",
            value: 1,
            on: ["critical_failure"],
            duration: { rounds: 1, at: "turn-start", of: "source" },
          },
        ],
        id,
      );
    // Soothing Mist, one action count: the heal and the harm each have an id of their own, not the parent's
    assert.deepEqual(spell("soothing-mist").variants, ["soothing-mist-living", "soothing-mist-undead"]);
    assert.equal(mech("soothing-mist-living").kind, "heal");
    assert.deepEqual(mech("soothing-mist-living").targetTypes, {
      is: { types: ["living"] },
      not: { tags: ["void_healing"] },
    });
    assert.equal(mech("soothing-mist-undead").damageType, "vitality");
    assert.deepEqual(mech("soothing-mist-undead").targetTypes, { is: { types: ["undead"] } });
    // no two catalog entries share an id
    for (const [id, document] of Object.entries(built.catalogs)) {
      const ids = document.entries.map((each) => each.id);
      assert.equal(new Set(ids).size, ids.length, `catalogs/${id}.json has a repeated id`);
    }
    assert.deepEqual(mech("tempest-surge").applies, [
      { condition: "clumsy", value: 2, on: ["failure"], duration: { rounds: 1 } },
      { condition: "clumsy", value: 2, on: ["critical_failure"], duration: { rounds: 1 } },
    ]);
    // a focus spell above rank 1 heightens from its own rank
    const eradicate = mech("eradicate-undeath");
    assert.deepEqual(eradicate.targetTypes, { is: { types: ["undead"] } });
    assert.equal(eradicate.targetCount, 6);
    assert.deepEqual(eradicate.scales, { from: { derived: "cantrip_rank" }, table: byRank(4) });
    assert.deepEqual(eradicate.cost, [{ pool: "focus_points", amount: 1 }]);
    // Rebuke Death: one living creature for each action, the Focus Point on the parent
    assert.deepEqual(spell("rebuke-death").mechanics, { kind: "utility", cost: [{ pool: "focus_points", amount: 1 }] });
    assert.deepEqual(spell("rebuke-death").variants, ["rebuke-death-1", "rebuke-death-2", "rebuke-death-3"]);
    for (const n of [1, 2, 3]) {
      const each = mech(`rebuke-death-${n}`);
      assert.equal(each.kind, "heal");
      assert.equal(each.targetCount, n);
      assert.deepEqual(each.amount, { dice: "3d6" });
      assert.deepEqual(each.targetTypes, { is: { types: ["living"] }, not: { tags: ["void_healing"] } });
      assert.equal(each.sparesWounded, true);
    }
    // no other heal spares wounded
    assert.deepEqual(
      entriesOf("spells")
        .filter((entry) => entry.mechanics?.sparesWounded)
        .map((entry) => entry.id),
      ["rebuke-death-1", "rebuke-death-2", "rebuke-death-3"],
    );
    // Stabilize ends dying and heals nothing
    assert.deepEqual(mech("stabilize"), {
      actions: 2,
      kind: "utility",
      range: 30,
      stabilizes: true,
      targetCount: 1,
      targets: "ally",
    });
    assert.deepEqual(mech("localized-quake").applies, [
      { condition: "prone", on: ["failure"], duration: "instant" },
      { condition: "prone", on: ["critical_failure"], duration: "instant" },
    ]);
    assert.deepEqual(mech("savor-the-sting").save, { save: "will", onSuccess: "basic" });
    assert.deepEqual(mech("touch-of-obedience").applies, [
      { condition: "stupefied", value: 1, on: ["success"], duration: { rounds: 1, of: "source" } },
      { condition: "stupefied", value: 2, on: ["failure"], duration: { rounds: 1, of: "source" } },
      { condition: "stupefied", value: 2, on: ["critical_failure"], duration: { rounds: 10 } },
      // prone ends when its holder stands, not with the spell's duration
      { condition: "prone", on: ["critical_failure"], duration: "instant" },
    ]);
    // a hex cantrip costs nothing
    assert.equal(mech("evil-eye").cost, undefined);
    assert.equal(mech("clinging-ice").cost, undefined);
    // Force Bolt hits without a roll, and heightens by 1d4 every 2 ranks
    assert.equal(mech("force-bolt").autoHit, true);
    assert.deepEqual(mech("force-bolt").amount, { dice: "1d4", flat: 1 });
    assert.deepEqual(mech("force-bolt").scales.table, [
      [1, 0],
      [3, 1],
      [5, 2],
      [7, 3],
      [9, 4],
    ]);
    assert.deepEqual(mech("scramble-body").targetTypes, { is: { types: ["living"] } });
    // its slowed goes when its sickened does
    assert.deepEqual(mech("scramble-body").applies, [
      { condition: "sickened", value: 1, on: ["failure"], duration: "instant" },
      { condition: "sickened", value: 2, on: ["critical_failure"], duration: "instant" },
      { condition: "slowed", value: 1, on: ["critical_failure"], duration: "instant", endsWith: "sickened" },
    ]);
    // rank 1 and 2: until the caster's next turn starts on a success, a minute on a failure
    assert.deepEqual(mech("enfeeble").applies, [
      { condition: "enfeebled", value: 1, on: ["success"], duration: { rounds: 1, at: "turn-start", of: "source" } },
      { condition: "enfeebled", value: 2, on: ["failure"], duration: { rounds: 10 } },
      { condition: "enfeebled", value: 3, on: ["critical_failure"], duration: { rounds: 10 } },
    ]);
    // a second damage rides on the first, and grows by nothing from a higher slot
    assert.deepEqual(mech("thunderstrike").plus, [{ dice: "1d4", type: "sonic" }]);
    assert.equal(mech("thunderstrike").perCostStep, undefined);
    // Heightened (+2) from slots: the dice every second rank above the spell's own
    assert.deepEqual(mech("acid-grip").perCostStep, { dice: "2d8" });
    assert.equal(mech("acid-grip").perCostStepsEvery, 2);
    assert.deepEqual(mech("grim-tendrils").targetTypes, { is: { types: ["living"] }, not: { tags: ["void_healing"] } });
    assert.equal(mech("grim-tendrils").targetCount, 1);
    assert.deepEqual(mech("soothe").amount, { dice: "1d10", flat: 4 });
    assert.deepEqual(mech("soothe").perCostStep, { dice: "1d10", flat: 4 });
    assert.deepEqual(mech("false-vitality").temporary, { flat: 10 });
    assert.equal(mech("false-vitality").targets, "self");
    assert.deepEqual(mech("false-vitality").perCostStep, { flat: 3 });
    // damage by the actions spent: each variant its own amount, targets and heightening
    assert.deepEqual(spell("blazing-bolt").variants, ["blazing-bolt-1", "blazing-bolt-2", "blazing-bolt-3"]);
    for (const [n, dice, more] of [
      [1, "2d6", "1d6"],
      [2, "4d6", "2d6"],
      [3, "4d6", "2d6"],
    ]) {
      const bolt = mech(`blazing-bolt-${n}`);
      assert.deepEqual(bolt.amount, { dice }, `blazing-bolt-${n}`);
      assert.deepEqual(bolt.perCostStep, { dice: more }, `blazing-bolt-${n}`);
      assert.equal(bolt.targetCount, n);
      assert.equal(bolt.targetsRepeat, undefined);
      assert.equal(bolt.attackRoll, true);
      assert.equal(bolt.damageType, "fire");
    }
    assert.deepEqual(spell("blazing-bolt").mechanics, { kind: "utility", cost: [{ pool: "slots_2", amount: 1 }] });
    // Laughing Fit: sustained conditions, and a critical failure that can't act for a round
    assert.deepEqual(mech("laughing-fit").sustains, { budget: "actions" });
    assert.deepEqual(mech("laughing-fit").applies, [
      { condition: "slowed", value: 1, on: ["failure"], duration: { rounds: 1, of: "source" } },
      { condition: "prone", on: ["critical_failure"], duration: "instant" },
      { condition: "paralyzed", on: ["critical_failure"], duration: { rounds: 1 } },
      { condition: "slowed", value: 1, on: ["critical_failure"], duration: { rounds: 1, of: "source" } },
    ]);
    // rank 3 to 5: a 120-foot line holds four creatures, and a ray's critical hit doubles by the attack's rule
    assert.equal(mech("lightning-bolt").targetCount, 4);
    assert.deepEqual(mech("lightning-bolt").perCostStep, { dice: "1d12" });
    assert.equal(mech("hydraulic-torrent").targetCount, 2);
    assert.equal(mech("chilling-darkness").attackRoll, true);
    assert.equal(mech("chilling-darkness").plus, undefined);
    assert.deepEqual(mech("vampiric-feast").targetTypes, {
      is: { types: ["living"] },
      not: { tags: ["void_healing"] },
    });
    assert.equal(mech("vampiric-feast").temporary, undefined);
    // a mental spell against the living passes over the mindless too
    assert.deepEqual(mech("vision-of-death").targetTypes, { is: { types: ["living"] }, not: { tags: ["mindless"] } });
    assert.deepEqual(mech("vision-of-death").save, { save: "will", onSuccess: "basic" });
    assert.deepEqual(mech("crisis-of-faith").applies, [
      { condition: "stupefied", value: 1, on: ["critical_failure"], duration: { rounds: 1 } },
    ]);
    // Slow's ten targets at 6th are recorded, not cast
    assert.equal(mech("slow").targetCount, 1);
    assert.equal(mech("slow").targetsPerCostStep, undefined);
    assert.deepEqual(mech("slow").applies, [
      { condition: "slowed", value: 1, on: ["success"], duration: { rounds: 1 } },
      { condition: "slowed", value: 1, on: ["failure"], duration: { rounds: 10 } },
      { condition: "slowed", value: 2, on: ["critical_failure"], duration: { rounds: 10 } },
    ]);
    // nothing in the fight ends Impaling Spike's hold (Escape ends only grabbed and restrained): damage only
    assert.equal(mech("impaling-spike").applies, undefined);
    assert.deepEqual(mech("impaling-spike").amount, { dice: "8d6" });
    assert.deepEqual(mech("mariners-curse").applies, [
      { condition: "sickened", value: 1, on: ["success"], duration: "instant" },
      { condition: "sickened", value: 1, on: ["failure"], duration: "instant" },
      { condition: "sickened", value: 2, on: ["critical_failure"], duration: "instant" },
    ]);
    assert.equal(mech("divine-immolation").targetCount, 4);
    assert.deepEqual(mech("divine-immolation").save, { save: "reflex", onSuccess: "basic" });
    // Howling Blizzard: a cone for 2 actions, a burst at range for 3, the slot on the parent
    assert.deepEqual(spell("howling-blizzard").variants, ["howling-blizzard-2", "howling-blizzard-3"]);
    assert.deepEqual(spell("howling-blizzard").mechanics, { kind: "utility", cost: [{ pool: "slots_5", amount: 1 }] });
    assert.deepEqual(mech("howling-blizzard-2").area, { shape: "cone", size: 60 });
    assert.equal(mech("howling-blizzard-2").range, undefined);
    assert.equal(mech("howling-blizzard-2").targetCount, 12);
    assert.deepEqual(mech("howling-blizzard-3").area, { shape: "burst", size: 30 });
    assert.equal(mech("howling-blizzard-3").range, 500);
    assert.equal(mech("howling-blizzard-3").targetCount, 6);
    for (const n of [2, 3]) {
      assert.deepEqual(mech(`howling-blizzard-${n}`).amount, { dice: "10d6" });
      assert.deepEqual(mech(`howling-blizzard-${n}`).perCostStep, { dice: "2d6" });
    }
    {
      const modeling = await readFile(join(committedRoot, "MODELING.md"), "utf8");
      for (const line of [
        /Force Bolt's heightening adds 1d4/u,
        /fast healing/u,
        /One hex a turn/u,
        /Localized Quake is always the cone/u,
        /Gouging Claw always deals slashing/u,
        /the package doesn't yet\s+give a spell one/u,
        /regenerates and the package doesn't yet use/u,
        /Phantom Pain/u,
        /Thunderstrike casts at its base damage/u,
        /the fight counts the cast\s+as one attack/u,
        /counting as\s+silver/u,
        /a buff for the caster or an ally/u,
        /only an animal or an animal companion/u,
        /Pushing Gust/u,
        /Slow's ten at 6th/u,
        /Shadow Blast, whose target rolls Reflex or Will/u,
        /Divine Wrath, which deals full damage, not double/u,
        /Vampiric Feast's temporary Hit Points/u,
        /no fight casts them/u,
      ])
        assert.match(modeling, line);
    }

    // the facts the generator refuses
    const conditionIds = new Set(definition.combat.conditions.map((each) => each.condition));
    const creatureTags = new Set(definition.combat.creatureTypes.tags.map((each) => each.id));
    const base = { id: "x", label: "X", kind: "spell", rank: 1, traditions: ["arcane"], text: "X." };
    const check = (fight) => checkSpellFight("fixture", { ...base, fight }, conditionIds, creatureTags);
    const blast = { actions: 2, range: 30, targets: 1, save: { save: "reflex", basic: true } };
    assert.doesNotThrow(() => check({ ...blast, damage: [{ dice: "2d6", type: "fire" }] }));
    assert.throws(() => check({ ...blast, damage: [{ dice: "2d6", type: "fire" }], blast: 1 }), /unknown key "blast"/u);
    assert.throws(() => check({ ...blast, actions: 4, damage: [{ dice: "2d6", type: "fire" }] }), /actions/u);
    assert.throws(
      () => check({ ...blast, save: { save: "will", basic: false }, byDegree: { failure: [{ condition: "dazed" }] } }),
      /unknown condition "dazed"/u,
    );
    assert.throws(() => check({ ...blast, damage: [{ dice: "2d6", type: "vitality" }] }), /vitality.*vs/u);
    const { targets: _targets, ...untargeted } = blast;
    assert.throws(
      () => check({ ...untargeted, repeat: true, damage: [{ dice: "1d4", type: "force" }] }),
      /repeat needs targets/u,
    );
    // targets for every action count it lists, or the missing one repeats nothing
    assert.throws(
      () =>
        check({
          actions: [1, 2],
          range: 30,
          targets: { 1: 1 },
          repeat: true,
          damage: [{ dice: "1d4", type: "force" }],
        }),
      /repeat needs targets/u,
    );
    // dice notation is a string: an array that reads "1d6" once stringified is refused
    assert.throws(() => check({ ...blast, damage: [{ dice: ["2d6"], type: "fire" }] }), /damage/u);
    // repeat checks each action count's own range: self at one count is refused
    assert.throws(
      () =>
        check({
          actions: [1, 2],
          range: { 1: "self", 2: 30 },
          targets: 2,
          repeat: true,
          attack: true,
          damage: [{ dice: "1d4", type: "force" }],
        }),
      /repeat is for creatures picked one by one/u,
    );
    // healing and temporary Hit Points in one cast would lose the temporary Hit Points: refused
    assert.throws(
      () => check({ actions: 2, range: 30, targets: 1, heal: { dice: "1d8" }, temporary: { flat: 2 } }),
      /heal and temporary in one cast/u,
    );
    // healing alone with a condition would lose the condition: refused; beside damage it goes on the harming variant
    assert.throws(
      () =>
        check({
          actions: 2,
          range: 30,
          targets: 1,
          save: { save: "will", basic: false },
          heal: { dice: "1d8" },
          byDegree: { failure: [{ condition: "frightened", value: 1 }] },
        }),
      /heal and a condition in one cast/u,
    );
    // healing alone rolls nothing: an attack or a save beside it is refused
    const mend = { actions: 2, range: 30, targets: 1, heal: { dice: "1d8" } };
    assert.doesNotThrow(() => check(mend));
    assert.throws(() => check({ ...mend, attack: true }), /heal and a roll in one cast/u);
    assert.throws(() => check({ ...mend, save: { save: "will", basic: false } }), /heal and a roll in one cast/u);
    // heightened temporary Hit Points beside damage would be lost: refused, and kept on a spell with none
    const buffer = { temporary: { flat: 2 }, heightened: { every: 1, add: { temporary: { flat: 2 } } } };
    assert.doesNotThrow(() => check({ actions: 2, range: "self", ...buffer }));
    assert.throws(
      () => check({ ...blast, damage: [{ dice: "2d6", type: "fire" }], ...buffer }),
      /add\.temporary is for a spell with no damage/u,
    );
    // endsWith names another condition of the same list
    const linked = (endsWith) => ({
      ...blast,
      save: { save: "will", basic: false },
      byDegree: {
        failure: [
          { condition: "sickened", value: 1 },
          { condition: "slowed", value: 1, endsWith },
        ],
      },
    });
    assert.doesNotThrow(() => check(linked("sickened")));
    for (const wrong of ["slowed", "frightened", "stunned"])
      assert.throws(() => check(linked(wrong)), /endsWith names another condition/u);
    // voidHealing widens damage to the undead, nothing else
    const lash = { ...blast, vs: "undead", voidHealing: true, damage: [{ dice: "2d6", type: "vitality" }] };
    assert.doesNotThrow(() => check(lash));
    assert.throws(() => check({ ...lash, vs: "living" }), /voidHealing is true/u);
    // vitality and void need the void healing tag to tell their targets apart
    assert.throws(
      () =>
        checkSpellFight(
          "fixture",
          { ...base, traits: ["void"], fight: { ...blast, vs: "living", damage: [{ dice: "2d6", type: "void" }] } },
          conditionIds,
          new Set(["mindless"]),
        ),
      /void_healing/u,
    );
    // a condition the fight runs is kept beside one it doesn't; one it doesn't run alone stays text
    const scare = { actions: 2, range: 30, targets: 1, save: { save: "will", basic: false } };
    const both = spellMechanics({
      ...base,
      fight: {
        ...scare,
        byDegree: {
          failure: [
            { condition: "frightened", value: 1 },
            { condition: "stunned", value: 1 },
          ],
        },
      },
    });
    assert.deepEqual(
      both.mechanics?.applies?.map((each) => each.condition),
      ["frightened"],
    );
    assert.deepEqual(
      spellMechanics({ ...base, fight: { ...scare, byDegree: { failure: [{ condition: "stunned", value: 1 }] } } }),
      {
        text: "condition:stunned",
      },
    );
    // an incapacitation spell stays text: no mechanics
    const sleepy = {
      ...base,
      fight: {
        ...blast,
        save: { save: "will", basic: false },
        byDegree: { failure: [{ condition: "unconscious", rounds: 10 }] },
        incapacitation: true,
      },
    };
    assert.doesNotThrow(() => checkSpellFight("fixture", sleepy, conditionIds, creatureTags));
    assert.deepEqual(spellMechanics(sleepy), { text: "incapacitation" });
    // refuse names a known reason, keeps only how the spell is cast, and may leave out a reaction's actions
    assert.doesNotThrow(() => check({ refuse: "reaction" }));
    // a refused spell that can't be cast within a turn (a minute or longer) leaves out its actions; a cast one never
    assert.doesNotThrow(() => check({ range: "self", refuse: "triggered" }));
    assert.doesNotThrow(() => check({ range: "touch", refuse: "no-fight-effect" }));
    assert.throws(
      () => check({ range: 30, targets: 1, damage: [{ dice: "2d6", type: "fire" }] }),
      /actions is 1, 2 or 3/u,
    );
    assert.deepEqual(spellMechanics({ ...base, fight: { refuse: "no-fight-effect" } }), { text: "no-fight-effect" });
    assert.doesNotThrow(() => check({ actions: 2, refuse: "save-choice" }));
    assert.doesNotThrow(() => check({ actions: 2, refuse: "buff" }));
    // damage by the actions spent takes the same per-count shape as range and the rest
    const bolt = { actions: [1, 2], range: 60, targets: 1, attack: true };
    assert.doesNotThrow(() =>
      check({ ...bolt, damage: { 1: [{ dice: "2d6", type: "fire" }], 2: [{ dice: "4d6", type: "fire" }] } }),
    );
    assert.throws(
      () => check({ ...bolt, damage: { 1: [{ dice: "2d6", type: "fire" }], 3: [{ dice: "4d6", type: "fire" }] } }),
      /damage names 3 actions/u,
    );
    assert.throws(
      () => check({ ...blast, damage: { 2: [{ dice: "4d6", type: "fire" }] } }),
      /damage by actions spent needs an actions list/u,
    );
    // every count the list names deals or heals something
    assert.throws(
      () => check({ ...bolt, damage: { 1: [{ dice: "2d6", type: "fire" }] } }),
      /damage leaves out the count 2/u,
    );
    assert.throws(
      () => check({ actions: [1, 2], range: 30, targets: 1, heal: { 2: { dice: "1d8" } } }),
      /heal leaves out the count 1/u,
    );
    assert.throws(
      () =>
        check({
          ...bolt,
          damage: { 1: [{ dice: "2d6", type: "fire" }], 2: [{ dice: "4d6", type: "fire" }] },
          heightened: { every: 1, add: { damage: { 2: [{ dice: "2d6" }] } } },
        }),
      /heightened.add.damage leaves out the count 1/u,
    );
    assert.throws(
      () =>
        check({
          actions: [1, 2],
          range: 30,
          targets: 1,
          heal: { 1: { dice: "1d8" }, 2: { dice: "2d8" } },
          heightened: { every: 1, add: { heal: { 1: { dice: "1d8" } } } },
        }),
      /heightened.add.heal leaves out the count 2/u,
    );
    assert.deepEqual(spellMechanics({ ...base, fight: { refuse: "reaction" } }), { text: "reaction" });
    assert.doesNotThrow(() => check({ ...blast, refuse: "condition:dying" }));
    assert.throws(() => check({ ...blast, refuse: "too-hard" }), /refuse names a reason id/u);
    // steadying the dying: one action count, a range and targets, and nothing else
    const steady = { actions: 2, range: 30, targets: 1, stabilizes: true };
    assert.doesNotThrow(() => check(steady));
    assert.throws(() => check({ ...steady, stabilizes: 1 }), /stabilizes is true or left out/u);
    assert.throws(
      () => check({ ...steady, heal: { dice: "1d8" } }),
      /stabilizes takes only actions, range and targets/u,
    );
    assert.throws(() => check({ ...steady, actions: [1, 2] }), /stabilizes needs one action count, range and targets/u);
    assert.throws(() => check({ actions: 2, range: 30, stabilizes: true }), /stabilizes needs one action count/u);
    assert.doesNotThrow(() =>
      check({ actions: 2, range: 30, targets: 1, heal: { dice: "1d8" }, vs: "living", sparesWounded: true }),
    );
    assert.throws(() => check({ ...blast, sparesWounded: true }), /sparesWounded is true, on a spell that heals/u);
    assert.throws(() => check({ ...blast, refuse: "condition:frightened" }), /refuse names a reason id/u);
    assert.throws(
      () => check({ ...blast, refuse: "buff", damage: [{ dice: "2d6", type: "fire" }] }),
      /refuses, so it records how it is cast and nothing it does \("damage"\)/u,
    );
  }

  // a stored sheet stays under the Engine's 64 KiB (RULESET_SHEET_MAX_BYTES, the UTF-8 bytes of the stored
  // envelope): a 20th-level wizard with every feat step filled and the Spells step's 60 picks, the offered spells
  // whose rows are nearest the catalog's mean row size
  {
    const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");
    const rowOf = (row) => ({ ...row.values, _catalog: row._catalog });
    const spellRowBytes = (entry) => bytes(rowOf({ ...entry.rows[0], _catalog: `spells/${entry.id}` }));
    const mean = entriesOf("spells").reduce((sum, entry) => sum + spellRowBytes(entry), 0) / entriesOf("spells").length;
    let picks = {
      ancestry: ["human"],
      heritage: ["human-skilled"],
      background: ["acrobat"],
      class: ["wizard"],
      advancement: ["wizard-01-school-battle-magic", "wizard-01-thesis-staff-nexus"],
    };
    const wizard = () => make({ fields: { level: 20 }, picks });
    // each feat step filled from what it offers, twice over (a feat can open another)
    const featSteps = ["background_feat", "ancestry_feats", "class_feats", "skill_feats", "general_feats"];
    for (let round = 0; round < 2; round += 1) {
      const made = wizard();
      for (const step of definition.sheet.builder.steps.filter((each) => featSteps.includes(each.id)))
        if (made.visible.includes(step.id))
          picks = {
            ...picks,
            [step.id]: [...new Set([...(picks[step.id] ?? []), ...(made.offers[step.id] ?? [])])].slice(
              0,
              2 * (step.max ?? 1),
            ),
          };
    }
    const before = wizard();
    const offeredSpells = before.offers.spells
      .filter((id) => !before.known.spells.includes(id))
      .map((id) => entryOf("spells", id));
    assert.ok(offeredSpells.length >= 60);
    picks.spells = offeredSpells
      .sort((a, b) => Math.abs(spellRowBytes(a) - mean) - Math.abs(spellRowBytes(b) - mean))
      .slice(0, 60)
      .map((entry) => entry.id);
    const made = wizard();
    const rows = made.build.rows;
    assert.equal(rows.filter((row) => row.list === "spells").length, 60 + before.known.spells.length);
    const lists = {};
    for (const row of rows) (lists[row.list] ??= []).push(rowOf(row));
    const saveIds = new Set(sheet.saves.map((each) => each.id));
    const ranked = Object.entries(made.build.ranks);
    const envelope = {
      v: definition.version,
      build: {
        abilities: made.build.abilities,
        skills: Object.fromEntries(ranked.filter(([id]) => !saveIds.has(id))),
        saves: Object.fromEntries(ranked.filter(([id]) => saveIds.has(id))),
        bonuses: {},
        fields: made.build.fields,
        lists,
      },
    };
    // the builder's picks travel in the envelope too
    const stored = bytes({ ...envelope, builder: { picks } });
    console.log(
      `2e Remaster (ORC) sheet size: a 20th-level wizard with ${rows.length} rows (${lists.features.length} features) (${lists.spells.length} spells, mean spell row ${Math.round(mean)} bytes) is ${bytes(envelope)} bytes as { v, build }, ${stored} bytes with its picks, of 65536`,
    );
    assert.ok(stored < 64 * 1024, `${stored} bytes, over the Engine's 64 KiB`);
  }

  // cantrips: the inventory's 25, each offered at 1st level to the classes of its traditions and to no other
  {
    const cantripSource = JSON.parse(await readFile(join(sourceDir, "spells", "cantrips.json"), "utf8"));
    assert.equal(cantripSource.length, 25);
    const cantrips = entriesOf("spells").filter((entry) => entry.filters.kind === "cantrip");
    assert.equal(cantrips.length, 25);
    for (const entry of cantrips) assert.equal(entry.filters.rank, 0, entry.id);
    const offeredTo = (cls, level, picks = {}) =>
      spellOffers(make({ fields: { level }, picks: { ancestry: ["human"], class: [cls], ...picks } }));
    // one cantrip of each tradition, and a two-tradition one offered to both classes
    for (const [id, yes, no] of [
      ["caustic-blast", ["wizard", "druid"], ["cleric", "bard"]], // arcane, primal
      ["divine-lance", ["cleric"], ["wizard", "bard", "druid"]], // divine
      ["figment", ["bard", "wizard"], ["cleric", "druid"]], // occult, arcane
      ["vitality-lash", ["cleric", "druid"], ["wizard", "bard"]], // divine, primal
    ]) {
      for (const cls of yes) assert.ok(offeredTo(cls, 1).includes(id), `${id} to a 1st-level ${cls}`);
      for (const cls of no) assert.ok(!offeredTo(cls, 1).includes(id), `${id} not to a ${cls}`);
    }
    // a witch by her patron's tradition: spite (occult) gets daze, winter (primal) does not
    assert.ok(offeredTo("witch", 1, { advancement: ["witch-01-patron-spite"] }).includes("daze"));
    assert.ok(!offeredTo("witch", 1, { advancement: ["witch-01-patron-winter"] }).includes("daze"));
    // a non-caster is offered none
    assert.deepEqual(offeredTo("fighter", 5), []);
    // the four-tradition cantrips reach every caster
    for (const cls of ["wizard", "cleric", "bard", "druid"]) assert.ok(offeredTo(cls, 1).includes("detect-magic"), cls);
  }

  // rank 1 and 2 spells: the inventory's 113 (58 + 55); rank 1 is offered at 1st level, rank 2 at 3rd and not at 2nd
  {
    const rankSource = JSON.parse(await readFile(join(sourceDir, "spells", "rank-1-2.json"), "utf8"));
    assert.equal(rankSource.length, 113);
    const ranked = entriesOf("spells").filter((entry) => entry.filters.kind === "spell" && entry.filters.rank <= 2);
    assert.equal(ranked.filter((entry) => entry.filters.rank === 1).length, 58);
    assert.equal(ranked.filter((entry) => entry.filters.rank === 2).length, 55);
    const offeredTo = (cls, level, picks = {}) =>
      spellOffers(make({ fields: { level }, picks: { ancestry: ["human"], class: [cls], ...picks } }));
    // one single-tradition rank 1 spell of each tradition, at 1st level, to its class only; a two-tradition one to both
    for (const [id, yes, no] of [
      ["summon-construct", ["wizard"], ["cleric", "bard", "druid"]], // arcane
      ["harm", ["cleric"], ["wizard", "bard", "druid"]], // divine
      ["ill-omen", ["bard"], ["wizard", "cleric", "druid"]], // occult
      ["vanishing-tracks", ["druid"], ["wizard", "cleric", "bard"]], // primal
      ["bless", ["cleric", "bard"], ["wizard", "druid"]], // divine, occult
    ]) {
      for (const cls of yes) assert.ok(offeredTo(cls, 1).includes(id), `${id} to a 1st-level ${cls}`);
      for (const cls of no) assert.ok(!offeredTo(cls, 1).includes(id), `${id} not to a ${cls}`);
    }
    // the level edge, per tradition: a rank 2 spell at 3rd level and not at 2nd; a two-tradition one reaches both
    for (const [id, classes] of [
      ["blazing-bolt", ["wizard", "druid"]], // arcane, primal
      ["share-life", ["cleric"]], // divine
      ["paranoia", ["bard"]], // occult
      ["animal-form", ["druid"]], // primal
    ]) {
      for (const cls of classes) {
        assert.ok(offeredTo(cls, 3).includes(id), `${id} to a 3rd-level ${cls}`);
        assert.ok(!offeredTo(cls, 2).includes(id), `${id} not to a 2nd-level ${cls}`);
      }
    }
    assert.ok(!offeredTo("cleric", 3).includes("paranoia"));
    // a witch by her patron: phantom pain (occult) through spite, not through winter (primal)
    assert.ok(offeredTo("witch", 1, { advancement: ["witch-01-patron-spite"] }).includes("phantom-pain"));
    assert.ok(!offeredTo("witch", 1, { advancement: ["witch-01-patron-winter"] }).includes("phantom-pain"));
    assert.deepEqual(offeredTo("rogue", 5), []);
  }

  // rank 3 to 5 spells: the inventory's 106 (34 + 33 + 39); rank 3 is offered at 5th level and not at 4th,
  // rank 5 at 9th and not at 8th
  {
    const rankSource = JSON.parse(await readFile(join(sourceDir, "spells", "rank-3-5.json"), "utf8"));
    assert.equal(rankSource.length, 106);
    const ranked = entriesOf("spells").filter(
      (entry) => entry.filters.kind === "spell" && entry.filters.rank >= 3 && entry.filters.rank <= 5,
    );
    assert.equal(ranked.filter((entry) => entry.filters.rank === 3).length, 34);
    assert.equal(ranked.filter((entry) => entry.filters.rank === 4).length, 33);
    assert.equal(ranked.filter((entry) => entry.filters.rank === 5).length, 39);
    const offeredTo = (cls, level) =>
      spellOffers(make({ fields: { level }, picks: { ancestry: ["human"], class: [cls] } }));
    // the level edge, per tradition; fireball (arcane, primal) reaches both classes
    for (const [id, classes, level] of [
      ["fireball", ["wizard", "druid"], 5], // arcane, primal
      ["crisis-of-faith", ["cleric"], 5], // divine
      ["hypercognition", ["bard"], 5], // occult
      ["mad-monkeys", ["druid"], 5], // primal
      ["banishment", ["wizard", "cleric", "bard", "druid"], 9], // all four, rank 5
    ]) {
      for (const cls of classes) {
        assert.ok(offeredTo(cls, level).includes(id), `${id} to a ${level}th-level ${cls}`);
        assert.ok(!offeredTo(cls, level - 1).includes(id), `${id} not to a ${level - 1}th-level ${cls}`);
      }
    }
    for (const [id, cls] of [
      ["crisis-of-faith", "wizard"],
      ["hypercognition", "druid"],
      ["fireball", "cleric"],
      ["mad-monkeys", "bard"],
    ]) {
      assert.ok(!offeredTo(cls, 9).includes(id), `${id} not to a ${cls}`);
    }
  }

  // rank 6 to 10 spells and rituals: the inventory's 81 (24 + 20 + 15 + 12 + 10) and 19; rank 6 is offered at 11th
  // level and not at 10th, rank 9 at 17th and not 16th, rank 10 at 19th and not 18th; rituals are in the catalog but
  // never offered by the Spells step
  {
    const rankSource = JSON.parse(await readFile(join(sourceDir, "spells", "rank-6-10.json"), "utf8"));
    const ritualSource = JSON.parse(await readFile(join(sourceDir, "spells", "rituals.json"), "utf8"));
    assert.equal(rankSource.length, 81);
    assert.equal(ritualSource.length, 19);
    const ranked = entriesOf("spells").filter((entry) => entry.filters.kind === "spell" && entry.filters.rank >= 6);
    assert.deepEqual(
      [6, 7, 8, 9, 10].map((rank) => ranked.filter((entry) => entry.filters.rank === rank).length),
      [24, 20, 15, 12, 10],
    );
    const rituals = entriesOf("spells").filter((entry) => entry.filters.kind === "ritual");
    assert.equal(rituals.length, 19);
    for (const entry of rituals) {
      assert.equal(entry.filters.step, "none", `${entry.id} is offered by no step`);
      assert.equal(entry.filters.traditions, undefined, `${entry.id} has no traditions`);
      assert.equal(entry.filters.rank, undefined, `${entry.id} is not capped by castable_rank`);
      assert.ok(entry.filters.ritual_rank >= 1, `${entry.id} has a ritual rank`);
      assert.equal(entry.offeredWhen, undefined, `${entry.id} has no gate`);
    }
    assert.equal(rituals.find((entry) => entry.id === "wish")?.filters.ritual_rank, 10);
    const offeredTo = (cls, level) =>
      spellOffers(make({ fields: { level }, picks: { ancestry: ["human"], class: [cls] } }));
    // the level edge, per tradition; chain lightning (arcane, primal) reaches both classes
    for (const [id, classes, level] of [
      ["chain-lightning", ["wizard", "druid"], 11], // arcane, primal
      ["disintegrate", ["wizard"], 11], // arcane
      ["raise-dead", ["cleric"], 11], // divine
      ["spirit-blast", ["cleric", "bard"], 11], // divine, occult
      ["tree-of-seasons", ["druid"], 11], // primal
      ["detonate-magic", ["wizard", "druid"], 17], // arcane, primal, rank 9
      ["seize-soul", ["cleric", "bard"], 17], // divine, occult
      ["unfathomable-song", ["bard"], 17], // occult
      ["wrathful-storm", ["druid"], 17], // primal
      ["cataclysm", ["wizard", "druid"], 19], // arcane, primal, rank 10
      ["avatar", ["cleric"], 19], // divine
      ["fabricated-truth", ["bard"], 19], // occult
      ["nature-incarnate", ["druid"], 19], // primal
    ]) {
      for (const cls of classes) {
        assert.ok(offeredTo(cls, level).includes(id), `${id} to a ${level}th-level ${cls}`);
        assert.ok(!offeredTo(cls, level - 1).includes(id), `${id} not to a ${level - 1}th-level ${cls}`);
      }
    }
    for (const [id, cls] of [
      ["disintegrate", "cleric"],
      ["raise-dead", "bard"],
      ["unfathomable-song", "druid"],
      ["tree-of-seasons", "wizard"],
    ]) {
      assert.ok(!offeredTo(cls, 20).includes(id), `${id} not to a ${cls}`);
    }
    // no class is offered a ritual at the Spells step, even at 20th level
    for (const cls of ["wizard", "cleric", "bard", "druid"]) {
      const offered = offeredTo(cls, 20);
      assert.ok(offered.length > 0, `a 20th-level ${cls} is offered spells`);
      for (const entry of rituals) assert.ok(!offered.includes(entry.id), `${entry.id} not offered to a ${cls}`);
    }
  }

  // bard, witch and wizard focus spells: the inventory's 19, 20 and 14, and the picks and feats that grant them
  {
    for (const [file, count] of [
      ["focus-bard.json", 19],
      ["focus-witch.json", 20],
      ["focus-wizard.json", 14],
    ]) {
      const source = JSON.parse(await readFile(join(sourceDir, "spells", file), "utf8"));
      assert.equal(source.length, count, file);
      for (const spell of source) {
        const entry = entryOf("spells", spell.id);
        assert.equal(entry.filters.kind, "focus", spell.id);
        assert.equal(entry.filters.step, spell.exclusive === "witch_familiar_hex" ? "witch_hex" : "spells", spell.id);
        assert.ok(entry.offeredWhen, `${spell.id} is offered only behind what grants it`);
      }
    }
    // a focus cantrip is rank 0 and says so; its AoN level opens its text
    assert.equal(entryOf("spells", "dirge-of-doom").filters.focus_rank, 0);
    assert.match(entryOf("spells", "dirge-of-doom").rows[0].values.text, /^Cantrip 3\./u);
    assert.match(entryOf("spells", "dirge-of-doom").summary, /^Focus cantrip/u);

    const hero = (cls, level, picks = {}) =>
      make({ fields: { level }, picks: { ancestry: ["human"], class: [cls], ...picks } });
    const spellRows = (made, name) =>
      made.build.rows.filter((row) => row.list === "spells" && row.values?.name === name).length;
    // a bard picks at the Repertoire step, every other caster at the Spells step
    const held = (made, id) => (made.known?.spells ?? made.known?.repertoire ?? []).includes(id);
    const offered = (made, id, step) => (step ? (made.offers[step] ?? []) : spellOffers(made)).includes(id);

    // a wizard's school grants its school spell: one row, held at the Spells step; another school's is not offered
    const battle = hero("wizard", 1, { advancement: ["wizard-01-school-battle-magic"] });
    assert.equal(spellRows(battle, "Force Bolt"), 1);
    assert.ok(held(battle, "force-bolt"), "force bolt held");
    assert.ok(!offered(battle, "charming-push"), "another school's spell");
    assert.equal(spellRows(hero("wizard", 1, { advancement: ["wizard-01-school-mentalism"] }), "Force Bolt"), 0);
    // its advanced school spell comes with Advanced School Spell's option for that school
    const advanced = hero("wizard", 8, {
      advancement: ["wizard-01-school-battle-magic"],
      class_feats: ["advanced-school-spell-battle-magic"],
    });
    assert.equal(spellRows(advanced, "Energy Absorption"), 1);
    assert.ok(held(advanced, "energy-absorption"));
    assert.ok(!offered(hero("wizard", 8, { advancement: ["wizard-01-school-battle-magic"] }), "energy-absorption"));

    // a bard's composition feat grants its composition; without the feat it is neither written nor offered (the
    // bard's first class feat slot is at 2nd level: the muse gives the 1st-level one)
    const hymn = hero("bard", 2, { advancement: ["bard-01-muse-enigma"], class_feats: ["hymn-of-healing"] });
    assert.equal(spellRows(hymn, "Hymn of Healing"), 1);
    assert.ok(held(hymn, "hymn-of-healing"));
    const plainBard = hero("bard", 1, { advancement: ["bard-01-muse-enigma"] });
    assert.equal(spellRows(plainBard, "Hymn of Healing"), 0);
    assert.ok(!offered(plainBard, "hymn-of-healing"));
    // every bard's muse writes counter performance and courageous anthem, and its muse spell, held
    for (const id of ["counter-performance", "courageous-anthem", "sure-strike"]) assert.ok(held(plainBard, id), id);
    // a granted row is written as the catalog has it (an Engine grant sets no row values, and a step's stamp
    // skips granted rows), so the muse spell comes in unprepared and MODELING and the README send the player to
    // the bard's Prepared spells step; the muse's focus spells come in prepared
    const preparedOf = (made, name) =>
      made.build.rows.find((row) => row.list === "spells" && row.values?.name === name)?.values.prepared;
    assert.equal(preparedOf(plainBard, "Sure Strike"), false, "the muse spell comes in unticked");
    assert.equal(preparedOf(plainBard, "Courageous Anthem"), true);
    assert.equal(preparedOf(plainBard, "Counter Performance"), true);
    // the bard's own Prepared spells step offers the rows a grant writes unprepared, and ticks the muse spell
    const markedBard = make({
      fields: { level: 1 },
      picks: { ancestry: ["human"], class: ["bard"], advancement: ["bard-01-muse-enigma"] },
      marks: { granted_prepared: ["spells/sure-strike"] },
    });
    assert.ok(markedBard.visible.includes("granted_prepared") && !markedBard.visible.includes("prepared"));
    assert.ok(markedBard.offers.granted_prepared.includes("spells/sure-strike"));
    assert.equal(preparedOf(markedBard, "Sure Strike"), true, "the muse spell is ticked at the mark step");
    // a bard 3 with repertoire picks: the step offers only the muse spell, never a repertoire row, and once the muse
    // spell is marked nothing is left to mark
    {
      const picks = {
        ancestry: ["human"],
        class: ["bard"],
        advancement: ["bard-01-muse-warrior"],
        repertoire: ["force-barrage", "soothe"],
      };
      const unmarked = make({ fields: { level: 3 }, picks });
      assert.deepEqual(unmarked.offers.granted_prepared, ["spells/fear"]);
      for (const id of ["force-barrage", "soothe"]) {
        const row = unmarked.build.rows.find((each) => each._catalog === `spells/${id}`);
        assert.deepEqual([row.values.prepared, row.values.repertoire], [true, true], id);
      }
      const remaining = (made) => {
        const step = definition.sheet.builder.steps.find((each) => each.id === "granted_prepared");
        const offered = made.offers.granted_prepared.length;
        const marked = made.build.rows.filter(
          (row) => made.offers.granted_prepared.includes(row._catalog) && row.values.prepared,
        ).length;
        return Math.min(offered, Math.floor(derivedOrRead(made, step.countFrom))) - marked;
      };
      const derivedOrRead = (made, ref) =>
        made.build.rows.filter(
          (row) => row.list === ref.listSum.list && row.values[ref.listSum.where.column] === ref.listSum.where.equals,
        ).length;
      assert.equal(remaining(unmarked), 1);
      const marked = make({ fields: { level: 3 }, picks, marks: { granted_prepared: ["spells/fear"] } });
      assert.equal(preparedOf(marked, "Fear"), true);
      assert.equal(remaining(marked), 0);
    }
    // the prepared caster's Prepared spells step needs spell slots: a ranger with Initiate Warden gets the Spells step
    // (has_prepared_spells reads 1) but no Prepared spells step, and a slotted wizard gets both
    {
      const warden = make({
        fields: { level: 2 },
        picks: { ancestry: ["human"], class: ["ranger"], class_feats: ["initiate-warden"] },
      });
      assert.equal(derivedOf(warden).get("has_prepared_spells"), 1);
      assert.ok(warden.visible.includes("spells") && !warden.visible.includes("prepared"), warden.visible.join(", "));
      const slotted = make({ fields: { level: 1 }, picks: { ancestry: ["human"], class: ["wizard"] } });
      assert.ok(slotted.visible.includes("spells") && slotted.visible.includes("prepared"));
    }
    // a prepared caster's Prepared spells step offers spells only (no cantrip, no focus spell) and ticks no more
    // than the spell slots the sheet has
    {
      const picked = ["fear", "force-barrage", "mystic-armor", "sleep", "grease"];
      const wizard = make({
        fields: { level: 1 },
        picks: {
          ancestry: ["human"],
          class: ["wizard"],
          advancement: ["wizard-01-school-battle-magic"],
          spells: ["electric-arc", ...picked],
        },
        marks: { prepared: ["spells/electric-arc", "spells/force-bolt", ...picked.map((id) => `spells/${id}`)] },
      });
      const slots = derivedOf(wizard).get("slots_total");
      assert.ok(slots > 0 && slots < picked.length, `a 1st-level wizard has ${slots} slots`);
      assert.deepEqual(
        wizard.offers.prepared,
        picked.map((id) => `spells/${id}`),
      );
      const ticked = wizard.build.rows.filter(
        (row) => row.list === "spells" && row.values.kind === "spell" && row.values.prepared,
      );
      assert.deepEqual(
        ticked.map((row) => row._catalog),
        picked.slice(0, slots).map((id) => `spells/${id}`),
      );
      assert.ok(!wizard.visible.includes("granted_prepared"));
    }
    {
      const modeling = await readFile(join(committedRoot, "MODELING.md"), "utf8");
      const readme = await readFile(join(committedRoot, "README.md"), "utf8");
      assert.match(
        modeling.replace(/\s+/gu, " "),
        /muse spell \(sure strike, soothe, phantasmal minion or fear\) comes in with \*\*Prepared\*\* unticked/u,
      );
      assert.match(
        readme.replace(/\s+/gu, " "),
        /muse spell \(sure strike, soothe, phantasmal minion or fear\) comes in unticked/u,
      );
    }
    // the maestro's Lingering Composition, granted with the muse, writes its spell too
    const maestro = hero("bard", 1, { advancement: ["bard-01-muse-maestro"] });
    assert.equal(spellRows(maestro, "Lingering Composition"), 1);
    assert.ok(held(maestro, "lingering-composition"));
    assert.ok(held(maestro, "soothe"), "the maestro's muse spell");
    // Rallying Anthem's composition reads the feat's existing flag
    assert.deepEqual(entryOf("spells", "rallying-anthem").offeredWhen, { field: "feat_rallying_anthem" });

    // a witch patron grants its hex cantrip and its familiar's spell, held; another patron's are not offered
    const winter = hero("witch", 1, { advancement: ["witch-01-patron-winter"] });
    assert.equal(spellRows(winter, "Clinging Ice"), 1);
    assert.equal(spellRows(winter, "Gust of Wind"), 1);
    assert.ok(held(winter, "clinging-ice") && held(winter, "gust-of-wind"));
    assert.ok(!offered(winter, "evil-eye"), "the spite patron's hex cantrip");
    // patron's puppet and phase familiar: every witch picks one of the two at the Witch hex step, which needs one
    // pick and offers exactly those two; the Spells step no longer offers them, and no other class sees the step
    const hexStep = definition.sheet.builder.steps.find((step) => step.id === "witch_hex");
    assert.equal(hexStep.min, 1);
    assert.equal(hexStep.max, 1);
    assert.ok(winter.visible.includes("witch_hex"));
    assert.deepEqual([...winter.offers.witch_hex].sort(), ["patrons-puppet", "phase-familiar"]);
    for (const id of ["patrons-puppet", "phase-familiar"]) {
      assert.ok(!offered(winter, id), `${id} not at the Spells step`);
      assert.equal(entryOf("spells", id).exclusive, "witch_familiar_hex", id);
    }
    for (const cls of ["bard", "cleric", "druid", "wizard", "fighter", "ranger", "rogue"])
      assert.ok(!hero(cls, 1).visible.includes("witch_hex"), `no Witch hex step for a ${cls}`);
    const puppet = hero("witch", 1, { advancement: ["witch-01-patron-winter"], witch_hex: ["patrons-puppet"] });
    assert.equal(spellRows(puppet, "Patron's Puppet"), 1);
    // one or the other: picking both keeps the later
    const bothHexes = hero("witch", 1, {
      advancement: ["witch-01-patron-winter"],
      witch_hex: ["patrons-puppet", "phase-familiar"],
    });
    assert.equal(spellRows(bothHexes, "Phase Familiar"), 1);
    assert.equal(spellRows(bothHexes, "Patron's Puppet"), 0);

    // a witch lesson's hexes come only with the lesson: the option writes its hex and its familiar spell
    const life = hero("witch", 2, { advancement: ["witch-01-patron-faith"], class_feats: ["basic-lesson-life"] });
    assert.equal(spellRows(life, "Life Boost"), 1);
    assert.equal(spellRows(life, "Spirit Link"), 1);
    assert.ok(held(life, "life-boost"));
    const dreams = hero("witch", 2, { advancement: ["witch-01-patron-faith"], class_feats: ["basic-lesson-dreams"] });
    assert.ok(!offered(dreams, "life-boost") && spellRows(dreams, "Life Boost") === 0, "another lesson's hex");
    assert.ok(!offered(hero("witch", 2, { advancement: ["witch-01-patron-faith"] }), "life-boost"), "no lesson");
    // any of the three lesson feats grants it, and a lesson taken twice keeps one row
    const greaterLife = hero("witch", 6, {
      advancement: ["witch-01-patron-faith"],
      class_feats: ["basic-lesson-life", "greater-lesson-life"],
    });
    assert.equal(spellRows(greaterLife, "Life Boost"), 1);
    assert.ok(held(greaterLife, "life-boost"));
    assert.equal(spellRows(hero("witch", 10, { class_feats: ["major-lesson-death"] }), "Curse of Death"), 1);

    // the focus pool counts the feats' Features rows, never the spell rows they write
    const pool = (made, rows) =>
      evaluateSheet(definition, { ...made.build, rows: rows ?? made.build.rows }).derived.get("focus_pool_max");
    for (const made of [life, hymn, advanced]) {
      const without = made.build.rows.filter((row) => row.list !== "spells");
      assert.equal(pool(made), pool(made, without));
      assert.equal(pool(made), 2);
    }
  }

  // cleric domain spells: the inventory's 74, an initial (rank 1) and an advanced (rank 4) spell for each of
  // the 37 domains, offered at the two domain steps behind "has domain d" and never at the Spells step
  {
    const source = JSON.parse(await readFile(join(sourceDir, "spells", "focus-cleric.json"), "utf8"));
    assert.equal(source.length, 74);
    const domainIds = definition.sheet.fields.find((field) => field.id === "domain_1").values.slice(1);
    assert.equal(domainIds.length, 37);
    for (const domain of domainIds) {
      const mine = source.filter((spell) => spell.grantedBy.domain === domain);
      assert.deepEqual(
        mine.map((spell) => [spell.grantedBy.feat, spell.rank]).sort(),
        [
          ["advanced-domain", 4],
          ["domain-initiate", 1],
        ],
        domain,
      );
    }
    for (const spell of source) {
      const entry = entryOf("spells", spell.id);
      assert.equal(entry.filters.kind, "focus", spell.id);
      assert.equal(entry.filters.step, spell.rank === 1 ? "domain_spells" : "advanced_domain_spells", spell.id);
      assert.deepEqual(entry.offeredWhen, { derived: `has_domain_${spell.grantedBy.domain}` }, spell.id);
    }

    const cleric = (level, doctrine, fields = {}, picks = {}) =>
      make({
        fields: { level, ...fields },
        picks: {
          ancestry: ["human"],
          class: ["cleric"],
          advancement: doctrine ? [`cleric-01-doctrine-${doctrine}`] : [],
          ...picks,
        },
      });
    const offered = (made, step) => [...(made.offers[step] ?? [])].sort();
    const domainRows = (made) =>
      made.build.rows
        .filter((row) => row.list === "spells" && row._catalog)
        .map((row) => row._catalog.replace(/^spells\//u, ""))
        .filter((id) => source.some((spell) => spell.id === id))
        .sort();
    const fireSun = { domain_1: "fire", domain_2: "sun" };

    // Domain Initiate (the cloistered doctrine's) offers only the initial spells of the patron's two domains
    const initiate = cleric(1, "cloistered", fireSun);
    assert.ok(initiate.visible.includes("domain_spells"));
    assert.deepEqual(offered(initiate, "domain_spells"), ["dazzling-flash", "fire-ray"]);
    assert.ok(!initiate.visible.includes("advanced_domain_spells"), "no Advanced Domain yet");
    for (const spell of source) assert.ok(!(initiate.offers.spells ?? []).includes(spell.id), `${spell.id} at Spells`);
    // either domain field counts
    assert.deepEqual(offered(cleric(1, "cloistered", { domain_1: "sun", domain_2: "air" }), "domain_spells"), [
      "dazzling-flash",
      "pushing-gust",
    ]);
    // one copy of Domain Initiate takes one of the two
    const oneCopy = cleric(1, "cloistered", fireSun, { domain_spells: ["dazzling-flash", "fire-ray"] });
    assert.equal(evaluateSheet(definition, oneCopy.build).derived.get("domain_spells_count"), 1);
    assert.equal(domainRows(oneCopy).length, 1);
    // both copies take both (a cleric's first class feat slot is at 2nd level)
    const twoCopies = cleric(2, "cloistered", fireSun, {
      class_feats: ["domain-initiate-2"],
      domain_spells: ["dazzling-flash", "fire-ray"],
    });
    assert.deepEqual(domainRows(twoCopies), ["dazzling-flash", "fire-ray"]);
    // a cleric whose domains are unset is offered none
    assert.deepEqual(offered(cleric(1, "cloistered"), "domain_spells"), []);
    // a warpriest without Domain Initiate, and a non-cleric, see neither domain step
    for (const made of [
      cleric(8, "warpriest", fireSun),
      make({ fields: { level: 10, ...fireSun }, picks: { ancestry: ["human"], class: ["fighter"] } }),
      make({ fields: { level: 10, ...fireSun }, picks: { ancestry: ["human"], class: ["wizard"] } }),
    ]) {
      assert.ok(!made.visible.includes("domain_spells"));
      assert.ok(!made.visible.includes("advanced_domain_spells"));
    }

    // Advanced Domain offers the advanced spells of the same two domains, one per copy held
    const advanced = cleric(8, "cloistered", fireSun, {
      class_feats: ["advanced-domain"],
      advanced_domain_spells: ["flame-barrier", "vital-luminance"],
    });
    assert.ok(advanced.visible.includes("advanced_domain_spells"));
    assert.deepEqual(offered(advanced, "advanced_domain_spells"), ["flame-barrier", "vital-luminance"]);
    assert.ok(!offered(advanced, "domain_spells").includes("flame-barrier"), "an advanced spell at the initial step");
    assert.equal(evaluateSheet(definition, advanced.build).derived.get("advanced_domain_spells_count"), 1);
    assert.equal(domainRows(advanced).length, 1);
    const twoAdvanced = cleric(10, "cloistered", fireSun, {
      class_feats: ["domain-initiate-2", "advanced-domain", "advanced-domain-2"],
      domain_spells: ["dazzling-flash", "fire-ray"],
      advanced_domain_spells: ["flame-barrier", "vital-luminance"],
    });
    assert.equal(evaluateSheet(definition, twoAdvanced.build).derived.get("advanced_domain_spells_count"), 2);
    assert.deepEqual(domainRows(twoAdvanced), ["dazzling-flash", "fire-ray", "flame-barrier", "vital-luminance"]);

    // the focus pool counts the feats' Features rows, never the domain spell rows
    const pool = (made, rows) =>
      evaluateSheet(definition, { ...made.build, rows: rows ?? made.build.rows }).derived.get("focus_pool_max");
    for (const [made, expected] of [
      [oneCopy, 1],
      [twoCopies, 2],
      [twoAdvanced, 3],
    ]) {
      assert.equal(pool(made), expected);
      assert.equal(
        pool(
          made,
          made.build.rows.filter((row) => row.list !== "spells"),
        ),
        expected,
      );
    }
  }

  // a hidden subclass field keeps its value after a class change: a cleric or fighter whose stored sheet still says
  // witch_patron (or wizard_school) is offered no witch or school focus spell and no other tradition's spells
  {
    const focusOf = async (file) =>
      JSON.parse(await readFile(join(sourceDir, "spells", file), "utf8")).map((s) => s.id);
    const witchFocus = await focusOf("focus-witch.json");
    const wizardFocus = await focusOf("focus-wizard.json");
    const leftover = (cls, fields, picks = {}) =>
      make({ fields: { level: 5, ...fields }, picks: { ancestry: ["human"], class: [cls], ...picks } });
    // every cast spell offered is of the tradition, and some are
    const onlyTradition = (made, tradition) => {
      const cast = (made.offers.spells ?? []).filter((id) => entryOf("spells", id).filters.traditions);
      assert.ok(cast.length, `${tradition} spells offered`);
      for (const id of cast)
        assert.ok(entryOf("spells", id).filters.traditions.includes(tradition), `${id}: ${tradition}`);
    };
    for (const { id: patron } of witchPatrons) {
      const cleric = leftover("cleric", { witch_patron: patron });
      assert.equal(cleric.build.fields.witch_patron, patron, "the leftover stays on the stored sheet");
      const witchy = (cleric.offers.spells ?? []).filter((id) => witchFocus.includes(id));
      assert.deepEqual(witchy, [], `cleric with a leftover ${patron} patron`);
      onlyTradition(cleric, "divine");
      const fighter = leftover("fighter", { witch_patron: patron });
      assert.ok(!fighter.visible.includes("spells"), `fighter with a leftover ${patron} patron has no Spells step`);
      assert.deepEqual(fighter.offers.spells ?? [], [], `fighter + ${patron}`);
      for (const made of [cleric, fighter])
        assert.ok(!made.visible.includes("witch_hex"), `a leftover ${patron} patron opens no Witch hex step`);
    }
    const schooled = leftover("cleric", { wizard_school: "battle-magic", bard_muse: "maestro", druid_order: "leaf" });
    assert.deepEqual(
      (schooled.offers.spells ?? []).filter((id) => entryOf("spells", id).filters.kind === "focus"),
      [],
      "no school, muse or order focus spell for a cleric",
    );
    assert.ok(!wizardFocus.some((id) => (schooled.offers.spells ?? []).includes(id)));
    // a real witch is unchanged: its patron's tradition and hex
    const witch = leftover("witch", {}, { advancement: ["witch-01-patron-winter"] });
    onlyTradition(witch, "primal");
    assert.ok(witch.offers.spells.includes("clinging-ice") && witch.offers.witch_hex.includes("phase-familiar"));
    const scriptWitch = leftover("witch", {}, { advancement: ["witch-01-patron-script"] });
    onlyTradition(scriptWitch, "arcane");
    assert.ok(scriptWitch.offers.spells.includes("discern-secrets"));
  }

  // druid and ranger focus spells and the exact spells our feats grant: the inventory's 9 and 11
  {
    for (const [file, count] of [
      ["focus-druid.json", 9],
      ["focus-ranger.json", 11],
    ]) {
      const source = JSON.parse(await readFile(join(sourceDir, "spells", file), "utf8"));
      assert.equal(source.length, count, file);
      for (const spell of source) {
        const entry = entryOf("spells", spell.id);
        assert.equal(entry.filters.kind, "focus", spell.id);
        assert.equal(entry.filters.step, "spells", spell.id);
        assert.ok(entry.offeredWhen, `${spell.id} is offered only behind what grants it`);
      }
    }
    const hero = (cls, level, picks = {}, ancestry = "human") =>
      make({ fields: { level }, picks: { ancestry: [ancestry], class: [cls], ...picks } });
    const spellRows = (made, name) =>
      made.build.rows.filter((row) => row.list === "spells" && row.values?.name === name).length;
    const held = (made, id) => (made.known?.spells ?? []).includes(id);
    const focusOffered = (made) =>
      [...(made.offers.spells ?? [])].filter((id) => entryOf("spells", id).filters.kind === "focus").sort();

    // an untamed druid's order grants untamed shift, and the Untamed Form feat it brings grants untamed form: one
    // row each. Untamed form is offered behind its feat's flag, so the step lists it as held; the own order's spell
    // is not offered at all (Order Magic offers only the other orders'), so it is just the row
    const untamed = hero("druid", 1, { advancement: ["druid-01-order-untamed"] });
    assert.equal(spellRows(untamed, "Untamed Shift"), 1);
    assert.equal(spellRows(untamed, "Untamed Form"), 1);
    assert.ok(held(untamed, "untamed-form"), "untamed form held");
    assert.deepEqual(focusOffered(untamed), ["untamed-form"], "no order spell offered without Order Magic");
    assert.equal(spellRows(hero("druid", 1, { advancement: ["druid-01-order-leaf"] }), "Untamed Shift"), 0);
    assert.equal(spellRows(hero("druid", 1, { advancement: ["druid-01-order-storm"] }), "Tempest Surge"), 1);
    // Order Magic offers the order spells of the orders other than the druid's own
    const orderMagic = hero("druid", 4, {
      advancement: ["druid-01-order-leaf"],
      class_feats: ["order-explorer", "order-magic"],
    });
    assert.deepEqual(focusOffered(orderMagic), ["heal-animal", "tempest-surge", "untamed-shift"]);
    assert.equal(spellRows(orderMagic, "Cornucopia"), 1, "the own order's spell, written once");
    // a spell picked through Order Magic writes its row
    const tempest = hero("druid", 4, {
      advancement: ["druid-01-order-leaf"],
      class_feats: ["order-explorer", "order-magic"],
      spells: ["tempest-surge"],
    });
    assert.equal(spellRows(tempest, "Tempest Surge"), 1);
    // a druid of another order is offered the other three: an untamed druid gets cornucopia, not untamed shift
    const untamedMagic = hero("druid", 4, {
      advancement: ["druid-01-order-untamed"],
      class_feats: ["order-explorer", "order-magic"],
    });
    assert.deepEqual(focusOffered(untamedMagic), ["cornucopia", "heal-animal", "tempest-surge", "untamed-form"]);
    assert.ok(held(untamedMagic, "untamed-form") && !held(untamedMagic, "cornucopia"));
    assert.equal(spellRows(untamedMagic, "Untamed Shift"), 1, "the own order's spell, written once");
    const explorerOnly = hero("druid", 4, { advancement: ["druid-01-order-leaf"], class_feats: ["order-explorer"] });
    assert.deepEqual(focusOffered(explorerOnly), [], "no Order Magic");
    // an order-spell feat writes its spell
    const windCaller = hero("druid", 8, { advancement: ["druid-01-order-storm"], class_feats: ["wind-caller"] });
    assert.equal(spellRows(windCaller, "Stormwind Flight"), 1);
    assert.ok(held(windCaller, "stormwind-flight"));

    // a ranger sees the Spells step only with Initiate Warden, which offers the initial warden spells and no others
    assert.ok(!hero("ranger", 1).visible.includes("spells"), "no warden feat");
    const warden = hero("ranger", 1, { class_feats: ["initiate-warden"] });
    assert.ok(warden.visible.includes("spells"));
    assert.deepEqual([...warden.offers.spells].sort(), ["gravity-weapon", "heal-companion", "magic-hide"]);
    const advancedWarden = hero("ranger", 4, { class_feats: ["initiate-warden", "advanced-warden"] });
    assert.deepEqual([...advancedWarden.offers.spells].sort(), [
      "animal-feature",
      "enlarge-companion",
      "gravity-weapon",
      "heal-companion",
      "hunters-luck",
      "magic-hide",
      "soothing-mist",
    ]);
    // each higher tier adds its own spells: Masterful Warden without Advanced Warden adds only the master ones,
    // Peerless Warden only the peerless ones
    const initial = ["gravity-weapon", "heal-companion", "magic-hide"];
    const masterfulWarden = hero("ranger", 6, { class_feats: ["initiate-warden", "masterful-warden"] });
    assert.deepEqual(
      [...masterfulWarden.offers.spells].sort(),
      [...initial, "ephemeral-tracking", "rangers-bramble"].sort(),
    );
    const peerlessWarden = hero("ranger", 10, { class_feats: ["initiate-warden", "peerless-warden"] });
    assert.deepEqual(
      [...peerlessWarden.offers.spells].sort(),
      [...initial, "hunters-vision", "terrain-transposition"].sort(),
    );
    const picked = hero("ranger", 1, { class_feats: ["initiate-warden"], spells: ["gravity-weapon"] });
    assert.equal(spellRows(picked, "Gravity Weapon"), 1);

    // an ancestry feat that grants an exact innate spell writes that spell's row; it opens no Spells step
    const stonewalker = hero("fighter", 9, { ancestry_feats: ["stonewalker"] }, "dwarf");
    assert.equal(spellRows(stonewalker, "One with Stone"), 1);
    assert.ok(!stonewalker.visible.includes("spells"));
    assert.equal(spellRows(hero("fighter", 9, {}, "dwarf"), "One with Stone"), 0);
    // Halo is a constant glow, not a spell the character casts: its Features row and no Light row
    const halo = hero("fighter", 1, { heritage: ["nephilim"], ancestry_feats: ["halo"] });
    assert.ok(halo.build.rows.some((row) => row.list === "features" && row.values.name === "Halo"));
    assert.equal(spellRows(halo, "Light"), 0);
    // so does a skill feat: Arcane Sense writes detect magic, and a wizard's Spells step lists it as held
    // (the wizard's Arcana comes from a one-skill class choice, made here)
    const sense = make({
      fields: { level: 2 },
      picks: { ancestry: ["human"], class: ["wizard"], skill_feats: ["arcane-sense"] },
      trainedChoices: { "class/wizard/wizard_arcana": ["arcana"] },
    });
    assert.equal(spellRows(sense, "Detect Magic"), 1);
    assert.ok(held(sense, "detect-magic"));
    assert.equal(spellRows(hero("wizard", 2), "Detect Magic"), 0);
    // two feats granting the same spell keep one row (a leshy leaf druid's Bark and Tendril and Grown of Oak)
    const oak = hero(
      "druid",
      9,
      { advancement: ["druid-01-order-leaf"], ancestry_feats: ["bark-and-tendril"], class_feats: ["grown-of-oak"] },
      "leshy",
    );
    for (const name of ["Bark and Tendril", "Grown of Oak"])
      assert.ok(
        oak.build.rows.some((row) => row.list === "features" && row.values.name === name),
        name,
      );
    assert.equal(spellRows(oak, "Oaken Resilience"), 1);
  }

  // ── gear: items, the armor rank, Armor Class, carrying and the Gear step, on fixture items ──
  // These fixtures replace the item files in a copy of the real source, so these checks don't move with gear content.
  {
    const armorItem = (id, label, armor_category, stats, tags) => ({
      id,
      label,
      category: "armor",
      tags,
      stats: { armor_category, ...stats },
      slots: { body: 1 },
      cost: { amount: 2, unit: "gp" },
      summary: `${label}, for the tests.`,
    });
    const fixtureItems = {
      "weapons.json": [
        {
          id: "fx-staff",
          label: "Fixture staff",
          category: "weapon",
          tags: ["simple", "melee"],
          stats: { bulk: 1, damage: "1d4", damage_type: "bludgeoning", hands: 1, traits: "Two-Hand d8" },
          slots: { hands: 1 },
          cost: { amount: 0, unit: "cp" },
          summary: "A walking stick.",
        },
        {
          id: "fx-dagger",
          label: "Fixture dagger",
          category: "weapon",
          tags: ["simple", "melee", "agile", "finesse"],
          stats: { bulk: 0.1, damage: "1d4", damage_type: "piercing", hands: 1 },
          slots: { hands: 1 },
          cost: { amount: 2, unit: "sp" },
          summary: "A short blade.",
        },
      ],
      "armor.json": [
        armorItem(
          "fx-full-plate",
          "Fixture full plate",
          3,
          { bulk: 4, ac_bonus: 6, dex_cap: 0, check_penalty: -3, speed_penalty: -10, strength: 4 },
          ["heavy"],
        ),
        armorItem("fx-leather", "Fixture leather", 1, { bulk: 1, ac_bonus: 1, dex_cap: 4, check_penalty: -1 }, [
          "light",
        ]),
        armorItem(
          "fx-hide",
          "Fixture hide",
          2,
          { bulk: 2, ac_bonus: 3, dex_cap: 2, check_penalty: -2, speed_penalty: -5, strength: 2 },
          ["medium"],
        ),
        {
          id: "fx-shield",
          label: "Fixture shield",
          category: "shield",
          stats: { bulk: 1, shield_bonus: 2, hands: 1, hardness: 5, shield_hp: 20, shield_bt: 10 },
          slots: { hands: 1 },
          cost: { amount: 2, unit: "gp" },
          summary: "A shield, for the tests.",
        },
        {
          id: "fx-tower",
          label: "Fixture tower shield",
          category: "shield",
          stats: { bulk: 4, shield_bonus: 2, speed_penalty: -5, hands: 1, hardness: 5, shield_hp: 20, shield_bt: 10 },
          slots: { hands: 1 },
          cost: { amount: 10, unit: "gp" },
          summary: "A tall shield, for the tests.",
        },
      ],
      "gear.json": [
        {
          id: "fx-rope",
          label: "Fixture rope",
          category: "gear",
          stats: { bulk: 0.1 },
          cost: { amount: 5, unit: "sp" },
          summary: "Fifty feet of rope.",
        },
        {
          id: "fx-meal",
          label: "Fixture meal",
          category: "service",
          service: true,
          cost: { amount: 3, unit: "cp" },
          summary: "A square meal.",
        },
      ],
      "kits.json": [
        {
          id: "wizard-kit",
          label: "Wizard kit",
          class: "wizard",
          lines: [{ item: "fx-staff" }, { item: "fx-rope" }, { coins: "gp", count: 14 }],
          choices: [
            {
              label: "A dagger",
              options: [
                { label: "None", lines: [{ coins: "sp", count: 2 }] },
                { label: "A dagger", lines: [{ item: "fx-dagger" }] },
              ],
            },
          ],
        },
        {
          id: "fighter-kit",
          label: "Fighter kit",
          class: "fighter",
          lines: [
            { item: "fx-full-plate", equip: true },
            { oneOf: ["fx-dagger", "fx-staff"] },
            { coins: "cp", count: 5 },
          ],
        },
        { id: "buy-your-own", label: "Buy your own", lines: [{ coins: "gp", count: 15 }] },
      ],
    };
    const gearSource = await mkdtemp(join(temp, "gear-src-"));
    await cp(sourceDir, gearSource, { recursive: true });
    const writeItems = async (root, files) => {
      for (const [file, list] of Object.entries(files))
        await writeFile(join(root, "items", file), JSON.stringify(list));
    };
    await writeItems(gearSource, fixtureItems);
    const g = await buildPackage({ sourceDir: gearSource, packageRoot: join(temp, "gear-out") });
    const gDef = g.ruleset;
    const gCatalogs = Object.fromEntries(Object.entries(g.catalogs).map(([id, document]) => [id, document.entries]));
    const gMake = (state) => applyBuilder(gDef, gCatalogs, state);
    const itemOf = (id) =>
      ["weapons", "armor", "gear"].map((catalog) => gCatalogs[catalog].find((each) => each.id === id)).find(Boolean);
    const worn = (...ids) => ids.map((id) => ({ item: itemOf(id).item, quantity: 1, worn: true }));
    const hero = (cls, level, advancement = []) =>
      gMake({ fields: { level }, picks: { ancestry: ["human"], class: [cls], advancement } });
    // the sheet of a built character with its attributes set and items held
    const sheetOf = (made, { abilities = {}, items = [] } = {}) =>
      evaluateSheet(gDef, { ...made.build, abilities: { ...made.build.abilities, ...abilities }, items }).derived;

    // the items block, the three item catalogs and the Gear step
    assert.deepEqual(
      gDef.catalogs.filter((catalog) => catalog.holds === "items").map((catalog) => catalog.id),
      ["weapons", "armor", "gear"],
    );
    for (const catalog of gDef.catalogs.filter((each) => each.holds === "items"))
      assert.equal(catalog.feeds, undefined);
    assert.deepEqual(gDef.items.carry, {
      stat: "bulk",
      encumberedAbove: { derived: "bulk_encumbered" },
      limit: { derived: "bulk_limit" },
      unit: "Bulk",
    });
    assert.deepEqual(
      gDef.items.currencies.map((family) => [family.perWeight, family.units.map((unit) => [unit.id, unit.value])]),
      [
        [
          1000,
          [
            ["cp", 1],
            ["sp", 10],
            ["gp", 100],
            ["pp", 1000],
          ],
        ],
      ],
    );
    assert.deepEqual(gDef.items.slots, [
      { id: "body", label: "Body (armor)", count: 1 },
      { id: "hands", label: "Hands", count: 2 },
    ]);
    const bulkStat = gDef.items.stats.find((stat) => stat.id === "bulk");
    assert.equal(bulkStat.integer, false);
    assert.ok(gDef.items.stats.length <= 24 && gDef.items.tags.length <= 48 && gDef.items.categories.length <= 24);
    assert.deepEqual(
      gDef.sheet.builder.steps.find((step) => step.kind === "startingGear"),
      {
        id: "gear",
        label: "Gear",
        kind: "startingGear",
        strict: true,
      },
    );
    const stepIds = gDef.sheet.builder.steps.map((step) => step.id);
    assert.deepEqual(stepIds.slice(-4), ["prepared", "granted_prepared", "gear", "skills"]);
    // an item entry: its item block, with the armor helper stats the generator works out
    const plate = itemOf("fx-full-plate");
    assert.equal(plate.summary, "Fixture full plate, for the tests.");
    assert.deepEqual(plate.item.cost, { amount: 2, unit: "gp" });
    assert.deepEqual(plate.item.slots, { body: 1 });
    assert.equal(plate.item.stats.category_neg, -3);
    assert.equal(plate.item.stats.strength_neg, -4);
    assert.equal(plate.item.stats.speed_relief, 5);
    assert.equal(itemOf("fx-leather").item.stats.speed_relief, undefined);
    assert.equal(itemOf("fx-tower").item.stats.speed_relief, undefined, "a shield's Speed penalty stays");
    assert.equal(itemOf("fx-meal").item.service, true);
    // the kits: class kits fit their class, all in group kit; item lines name their catalog
    const gear = gDef.items.startingGear;
    assert.deepEqual(
      gear.map((each) => [each.id, each.group, each.fits]),
      [
        ["wizard_kit", "kit", { value: { derived: "is_class_wizard" }, atLeast: 1 }],
        ["fighter_kit", "kit", { value: { derived: "is_class_fighter" }, atLeast: 1 }],
        ["buy_your_own", "kit", undefined],
      ],
    );
    assert.deepEqual(gear[1].lines, [
      { item: "armor/fx-full-plate", equip: true },
      { oneOf: ["weapons/fx-dagger", "weapons/fx-staff"] },
      { coins: "cp", count: 5 },
    ]);
    assert.deepEqual(gear[0].choices[0].options[1].lines, [{ item: "weapons/fx-dagger" }]);

    // ac examples: a 1st-level fighter in full plate with Dexterity +0 is AC 19; a 1st-level wizard with
    // Dexterity +2 is 15 with nothing worn, and 13 in leather armor, untrained in it
    const fighter1 = hero("fighter", 1, ["fighter-01-key-str"]);
    const wizard1 = hero("wizard", 1);
    assert.equal(sheetOf(fighter1, { abilities: { dex: 0 }, items: worn("fx-full-plate") }).get("armor_class"), 19);
    assert.equal(sheetOf(wizard1, { abilities: { dex: 2 } }).get("armor_class"), 15);
    assert.equal(sheetOf(wizard1, { abilities: { dex: 2 }, items: worn("fx-leather") }).get("armor_class"), 13);
    // the Dexterity cap holds, and a fighter is trained in medium armor too
    assert.equal(sheetOf(fighter1, { abilities: { dex: 4 }, items: worn("fx-hide") }).get("armor_class"), 18);
    // items only carried count for nothing
    assert.equal(
      sheetOf(fighter1, { abilities: { dex: 0 }, items: [{ ...worn("fx-full-plate")[0], worn: false }] }).get(
        "armor_class",
      ),
      13,
    );

    // ac without armor: 10, Dexterity, the rank's amount and the level
    for (const [cls, level, advancement, dex, expected] of [
      ["fighter", 1, ["fighter-01-key-str"], 3, 10 + 3 + 2 + 1],
      ["fighter", 11, ["fighter-01-key-str"], 3, 10 + 3 + 4 + 11],
      ["fighter", 17, ["fighter-01-key-str"], 1, 10 + 1 + 6 + 17],
      ["wizard", 13, [], 2, 10 + 2 + 4 + 13],
      ["wizard", 12, [], -1, 10 - 1 + 2 + 12],
    ])
      assert.equal(
        sheetOf(hero(cls, level, advancement), { abilities: { dex } }).get("armor_class"),
        expected,
        `${cls} ${level}`,
      );

    // shield raised: AC stays, AC with the shield raised is 2 more, with and without armor
    for (const items of [[], worn("fx-full-plate")]) {
      const bare = sheetOf(fighter1, { abilities: { dex: 0 }, items });
      const shielded = sheetOf(fighter1, { abilities: { dex: 0 }, items: [...items, ...worn("fx-shield")] });
      assert.equal(shielded.get("armor_class"), bare.get("armor_class"));
      assert.equal(shielded.get("armor_class_shield"), bare.get("armor_class") + 2);
      assert.equal(bare.get("armor_class_shield"), bare.get("armor_class"));
    }

    // armor rank by level: a fighter expert from 11th and master from 17th, a wizard expert from 13th, a ruffian rogue
    // trained in medium armor at 1st (other rogues are not) and master at 19th
    const rankAt = (made) => made.build.fields.armor_rank;
    assert.deepEqual(
      [1, 10, 11, 16, 17, 20].map((level) => rankAt(hero("fighter", level, ["fighter-01-key-str"]))),
      ["trained", "trained", "expert", "expert", "master", "master"],
    );
    assert.deepEqual(
      [1, 12, 13, 20].map((level) => rankAt(hero("wizard", level))),
      ["trained", "trained", "expert", "expert"],
    );
    const rogue = (level, racket) =>
      gMake({
        fields: { level },
        picks: { ancestry: ["human"], class: ["rogue"], advancement: [racket] },
        trainedChoices: { [`advancement/${racket}/${racket.replaceAll("-", "_")}_intimidation`]: ["intimidation"] },
      });
    const ruffian = (level) => rogue(level, "rogue-01-racket-ruffian-str");
    assert.deepEqual(
      [1, 13, 19].map((level) => rankAt(ruffian(level))),
      ["trained", "expert", "master"],
    );
    assert.equal(sheetOf(ruffian(1), { items: worn("fx-hide") }).get("armor_trained_for_worn"), 1);
    assert.equal(
      sheetOf(rogue(1, "rogue-01-racket-thief-dex"), { items: worn("fx-hide") }).get("armor_trained_for_worn"),
      0,
    );
    assert.equal(
      sheetOf(ruffian(1), { abilities: { dex: 2 }, items: worn("fx-hide") }).get("armor_class"),
      10 + 2 + 3 + 2 + 1,
    );
    // the heavy Armor Proficiency pick sets its flag, and the flag trains the heavy armor worn
    assert.deepEqual(gCatalogs.feats.find((each) => each.id === "armor-proficiency-heavy").grants, {
      sets: { feat_armor_proficiency_heavy: 1 },
    });
    const ranger = hero("ranger", 1);
    assert.equal(sheetOf(ranger, { abilities: { dex: 0 }, items: worn("fx-full-plate") }).get("armor_class"), 16);
    assert.equal(
      evaluateSheet(gDef, {
        ...ranger.build,
        abilities: { ...ranger.build.abilities, dex: 0 },
        fields: { ...ranger.build.fields, feat_armor_proficiency_heavy: 1 },
        items: worn("fx-full-plate"),
      }).derived.get("armor_class"),
      19,
    );

    // strike numbers by class and level (Str/Dex not included; these are the sheetBonus values): the proficiency
    // bonus of each weapon category, and its weapon specialization damage
    for (const [cls, level, bonuses, specs, advancement = []] of [
      ["wizard", 1, { simple: 3, unarmed: 3, martial: 0, advanced: 0 }, { simple: 0 }],
      ["wizard", 11, { simple: 15, unarmed: 15 }, { simple: 0 }],
      ["wizard", 13, { simple: 17 }, { simple: 2 }],
      ["fighter", 1, { simple: 5, martial: 5, unarmed: 5, advanced: 3 }, { martial: 0 }, ["fighter-01-key-str"]],
      // stays expert 5–12 (group mastery is text)
      ["fighter", 7, { martial: 11, advanced: 9 }, { martial: 2, advanced: 0 }, ["fighter-01-key-str"]],
      ["fighter", 12, { martial: 16 }, { martial: 2 }, ["fighter-01-key-str"]],
      ["fighter", 13, { martial: 19, advanced: 17 }, { martial: 3, advanced: 2 }, ["fighter-01-key-str"]],
      // greater weapon specialization doubles master's 3
      ["fighter", 15, { martial: 21 }, { martial: 6 }, ["fighter-01-key-str"]],
      ["fighter", 19, { martial: 27, advanced: 25 }, { martial: 8, advanced: 6 }, ["fighter-01-key-str"]],
      ["rogue", 7, { martial: 11 }, { martial: 2 }, ["rogue-01-racket-thief-dex"]],
      ["ranger", 6, { martial: 10 }, { martial: 0 }],
      // cloistered; the favored weapon is text
      ["cleric", 1, { simple: 3, martial: 0 }, {}, ["cleric-01-doctrine-cloistered"]],
      // a warpriest is trained in martial weapons from 3rd level and expert from 7th
      ["cleric", 2, { martial: 0 }, {}, ["cleric-01-doctrine-warpriest"]],
      ["cleric", 3, { martial: 5 }, {}, ["cleric-01-doctrine-warpriest"]],
      ["cleric", 7, { martial: 11, simple: 11 }, { martial: 0 }, ["cleric-01-doctrine-warpriest"]],
      ["cleric", 13, { martial: 17 }, { martial: 2 }, ["cleric-01-doctrine-warpriest"]],
    ]) {
      const sheet = sheetOf(hero(cls, level, advancement));
      for (const [category, expected] of Object.entries(bonuses))
        assert.equal(sheet.get(`strike_bonus_${category}`), expected, `${cls} ${level} strike_bonus_${category}`);
      for (const [category, expected] of Object.entries(specs))
        assert.equal(sheet.get(`strike_spec_${category}`), expected, `${cls} ${level} strike_spec_${category}`);
    }
    // the weapon ranks the class and its advancement write; the highest one a class reaches sticks
    assert.deepEqual(
      [1, 12, 13, 19].map((level) => {
        const { fields } = hero("fighter", level, ["fighter-01-key-str"]).build;
        return ["unarmed", "simple", "martial", "advanced"].map((each) => fields[`weapon_rank_${each}`]);
      }),
      [
        ["expert", "expert", "expert", "trained"],
        ["expert", "expert", "expert", "trained"],
        ["master", "master", "master", "expert"],
        ["legendary", "legendary", "legendary", "master"],
      ],
    );
    // the favored weapon stays a training row: no field of its own
    assert.equal(
      gDef.sheet.fields.find((each) => each.id === "weapon_rank_favored"),
      undefined,
    );
    // Weapon Proficiency lifts martial weapons to trained, and expert from 11th level
    const withMartialFeat = (level) =>
      evaluateSheet(gDef, {
        ...hero("wizard", level).build,
        fields: { ...hero("wizard", level).build.fields, feat_weapon_proficiency_martial: 1 },
      }).derived;
    assert.equal(withMartialFeat(1).get("strike_bonus_martial"), 3);
    assert.equal(withMartialFeat(10).get("strike_bonus_martial"), 12);
    assert.equal(withMartialFeat(11).get("strike_bonus_martial"), 15);
    assert.equal(withMartialFeat(13).get("strike_spec_martial"), 2);
    // picking the feat sets the flag the sheet reads
    const pickedMartial = gMake({
      fields: { level: 3 },
      picks: { ancestry: ["human"], class: ["wizard"], general_feats: ["weapon-proficiency-martial"] },
    });
    assert.equal(sheetOf(pickedMartial).get("strike_bonus_martial"), 5);
    // a sheet made before the weapon ranks: simple and unarmed read trained, martial and advanced untrained
    const oldSheet = evaluateSheet(gDef, { level: 5, abilities: {}, ranks: {}, fields: { level: 5 } }).derived;
    assert.deepEqual(
      ["simple", "unarmed", "martial", "advanced"].map((each) => oldSheet.get(`strike_bonus_${each}`)),
      [7, 7, 0, 0],
    );
    assert.equal(oldSheet.get("strike_spec_simple"), 0);

    // speed in armor: the penalty, 5 feet less of it once Strength meets the armor's, and a shield's own penalty
    const speedIn = (str, ...ids) => sheetOf(fighter1, { abilities: { str }, items: worn(...ids) }).get("speed_total");
    assert.equal(speedIn(0), 25);
    assert.equal(speedIn(3, "fx-full-plate"), 15);
    assert.equal(speedIn(4, "fx-full-plate"), 20);
    assert.equal(speedIn(1, "fx-hide"), 20);
    assert.equal(speedIn(2, "fx-hide"), 25);
    assert.equal(speedIn(4, "fx-full-plate", "fx-tower"), 15);
    assert.equal(speedIn(0, "fx-leather"), 25);

    // bulk limits: 5 and 10 plus Strength
    const strong = sheetOf(fighter1, { abilities: { str: 2 } });
    assert.equal(strong.get("bulk_encumbered"), 7);
    assert.equal(strong.get("bulk_limit"), 12);

    // gear step fits: a wizard is offered the wizard kit and the buy-your-own gear, not the fighter kit
    assert.deepEqual(wizard1.offers.gear, ["wizard_kit", "buy_your_own"]);
    assert.deepEqual(fighter1.offers.gear, ["fighter_kit", "buy_your_own"]);

    // bad item input stops the build, naming the entry
    const badGear = async (change, pattern) => {
      const root = await mkdtemp(join(temp, "bad-gear-"));
      await cp(gearSource, root, { recursive: true });
      const files = structuredClone(fixtureItems);
      change(files);
      await writeItems(root, files);
      await assert.rejects(() => buildPackage({ sourceDir: root, packageRoot: join(root, "out") }), pattern);
    };
    await badGear((files) => (files["gear.json"][0].cost.unit = "ep"), /fx-rope.*"ep"/u);
    await badGear((files) => files["kits.json"][0].lines.push({ item: "fx-nothing" }), /wizard-kit.*fx-nothing/u);
    await badGear((files) => (files["gear.json"][0].summary = "x".repeat(301)), /fx-rope.*300/u);
    await badGear((files) => (files["armor.json"][0].stats.category_neg = -3), /fx-full-plate.*category_neg/u);
    await badGear((files) => (files["kits.json"][1].class = "monk"), /fighter-kit.*monk/u);
    // only the blowgun deals a flat 1: any other weapon without its damage die stops the build
    await badGear((files) => delete files["weapons.json"][0].stats.damage, /fx-staff.*damage die/u);

    // gear budgets: the real source with the fixture items
    {
      const rulesetBytes = (await readFile(join(temp, "gear-out", "ruleset.json"))).length;
      const { fields, derived } = gDef.sheet;
      const steps = gDef.sheet.builder.steps.length;
      console.log(
        `2e Remaster (ORC) gear: fields ${fields.length}, derived ${derived.length}, steps ${steps}, catalogs ${gDef.catalogs.length}, ruleset.json ${rulesetBytes} bytes`,
      );
      assert.equal(fields.length, 239);
      assert.ok(fields.length <= 240, `${fields.length} fields, over the limit of 240`);
      // a cap of our own, under the Engine's limit of 800 derived values
      assert.ok(derived.length <= 700, `${derived.length} derived values, over the 700 cap`);
      assert.equal(steps, 28);
      assert.equal(gDef.catalogs.length, 10);
      assert.ok(rulesetBytes < 524288);
    }
  }

  // ── weapons: the real catalog, one entry per Player Core weapon and ammunition line ──
  {
    const weapons = entriesOf("weapons");
    const weapon = (id) => weapons.find((each) => each.id === id);
    assert.equal(weapons.length, 85, "weapons count");
    assert.ok(built.ruleset.catalogs.some((catalog) => catalog.id === "weapons" && catalog.holds === "items"));
    assert.equal(built.ruleset.catalogs.length, 10, "gear budgets: the package has 10 of the 12 catalogs");
    // one simple, one martial and one advanced weapon carry their numbers and traits
    const dagger = weapon("dagger");
    assert.deepEqual(dagger.item.tags, ["simple", "melee", "agile", "finesse"]);
    assert.deepEqual(
      { ...dagger.item.stats },
      {
        bulk: 0.1,
        group: "Knife",
        hands: 1,
        damage: "1d4",
        damage_type: "piercing",
        traits: "Agile, Finesse, Thrown 10 ft., Versatile S",
      },
    );
    assert.deepEqual(dagger.item.slots, { hands: 1 });
    assert.deepEqual(dagger.item.cost, { amount: 2, unit: "sp" });
    const greatsword = weapon("greatsword");
    assert.equal(greatsword.item.stats.damage, "1d12");
    assert.equal(greatsword.item.stats.damage_type, "slashing");
    assert.equal(greatsword.item.stats.hands, 2);
    assert.equal(greatsword.item.stats.traits, "Versatile P");
    assert.deepEqual(greatsword.item.slots, { hands: 2 });
    assert.deepEqual(greatsword.item.cost, { amount: 2, unit: "gp" });
    const necksplitter = weapon("orc-necksplitter");
    assert.equal(necksplitter.item.rarity, "uncommon");
    assert.deepEqual(necksplitter.item.tags, ["advanced", "melee", "forceful", "orc", "sweep"]);
    assert.equal(necksplitter.item.stats.damage, "1d8");
    assert.equal(necksplitter.item.stats.hands, 1);
    assert.equal(necksplitter.item.stats.traits, "Forceful, Orc, Sweep");
    // a ranged weapon: range and reload
    assert.equal(weapon("heavy-crossbow").item.stats.range, 120);
    assert.equal(weapon("heavy-crossbow").item.stats.reload, 2);
    assert.equal(weapon("longbow").item.stats.reload, 0);
    // ammunition counts one piece at a time: 0.01 Bulk each, a stack, and the bundle price in the summary
    for (const id of ["arrows", "bolts", "sling-bullets", "blowgun-darts"]) {
      const ammunition = weapon(id);
      assert.equal(ammunition.item.category, "ammunition", id);
      assert.equal(ammunition.item.stats.bulk, 0.01, id);
      assert.deepEqual(ammunition.item.cost, { amount: 1, unit: "cp" }, id);
      assert.ok(ammunition.item.stack > 1, id);
      assert.match(ammunition.summary, /\bten\b/u, id);
    }
    // the blowgun's flat 1 damage is text, with no dice stat
    assert.equal(weapon("blowgun").item.stats.damage, undefined);
    assert.equal(weapon("blowgun").item.stats.damage_type, "piercing");
    assert.match(weapon("blowgun").summary, /1 piercing/u);
    // weapons fight as Strikes: the category's proficiency bonus to hit and specialization to damage, on the
    // three-action budget
    const w = (id) => weapon(id).item.attack;
    assert.deepEqual(w("battle-axe").toHit.abilities, ["str"]);
    assert.deepEqual(w("battle-axe").toHit.sheetBonus, { derived: "strike_bonus_martial" });
    assert.deepEqual(w("battle-axe").damage.sheetBonus, { derived: "strike_spec_martial" });
    assert.deepEqual(w("battle-axe").damage.dice, { stat: "damage" });
    assert.deepEqual(w("battle-axe").damage.type, { stat: "damage_type" });
    assert.deepEqual(w("battle-axe").damage.abilities, ["str"]);
    assert.equal(w("battle-axe").budget, "actions");
    assert.equal(w("battle-axe").lighter, undefined);
    assert.equal(w("battle-axe").reach, 5);
    assert.equal(w("battle-axe").range, undefined);
    // finesse: the better of Str and Dex to hit, Str to damage
    assert.deepEqual(w("rapier").toHit.abilities, ["str", "dex"]);
    assert.deepEqual(w("rapier").damage.abilities, ["str"]);
    // agile: the lighter multiple attack penalty
    assert.equal(w("dagger").lighter, true);
    // ranged: Dex to hit, no Str to damage, the first range increment and nothing past it
    assert.deepEqual(w("shortbow").toHit.abilities, ["dex"]);
    assert.equal(w("shortbow").damage.abilities, undefined);
    assert.deepEqual(w("shortbow").range, { normal: { stat: "range" } });
    assert.equal(w("shortbow").reach, undefined);
    assert.equal(w("shortbow").clip, undefined);
    // a thrown ranged weapon adds Str to damage
    assert.deepEqual(w("javelin").toHit.abilities, ["dex"]);
    assert.deepEqual(w("javelin").damage.abilities, ["str"]);
    // reach weapons reach 10 feet
    assert.equal(w("glaive").reach, 10);
    assert.equal(w("whip").reach, 10);
    // spear (thrown, not finesse): the swing reads Str, and the throw is not offered, since the Engine's throw
    // reads the swing's abilities and 2e throws with Dex
    assert.deepEqual(w("spear").toHit.abilities, ["str"]);
    assert.equal(w("spear").range, undefined);
    assert.equal(w("spear").modes, undefined);
    // a finesse thrown weapon is only swung too: 2e throws with Dex alone
    assert.deepEqual(w("dagger").toHit.abilities, ["str", "dex"]);
    assert.equal(w("dagger").reach, 5);
    assert.equal(w("dagger").range, undefined);
    assert.equal(w("starknife").range, undefined);
    // Two-Hand keeps the one-handed die: the Engine's bigger die needs no grip change
    for (const entry of weapons) assert.equal(entry.item.attack?.versatile, undefined, entry.id);
    // reload 1: one loaded, and an action to load again; reload 0 has no clip
    assert.deepEqual(w("crossbow").clip, { max: 1, reload: "actions" });
    assert.deepEqual(w("sling").clip, { max: 1, reload: "actions" });
    assert.equal(w("longbow").clip, undefined);
    // the blowgun deals a flat 1
    assert.equal(w("blowgun").damage.dice, undefined);
    assert.equal(w("blowgun").damage.bonus, 1);
    // no ammunition kind is a tag, so ammunition is not spent
    for (const entry of weapons) assert.equal(entry.item.attack?.ammo, undefined, entry.id);
    // not offered: the heavy crossbow (its reload is two actions), and the shield boss and spikes (no hand of
    // their own); every other weapon has an attack whose bonuses match its category tag
    const noStrike = ["heavy-crossbow", "shield-boss", "shield-spikes"];
    for (const entry of weapons) {
      const { attack, tags, category } = entry.item;
      if (category === "ammunition" || noStrike.includes(entry.id)) {
        assert.equal(attack, undefined, entry.id);
        continue;
      }
      const kind = ["unarmed", "simple", "martial", "advanced"].filter((each) => tags.includes(each));
      assert.equal(kind.length, 1, entry.id);
      assert.deepEqual(attack.toHit.sheetBonus, { derived: `strike_bonus_${kind[0]}` }, entry.id);
      assert.deepEqual(attack.damage.sheetBonus, { derived: `strike_spec_${kind[0]}` }, entry.id);
      assert.equal(attack.budget, "actions", entry.id);
      assert.equal(attack.lighter, tags.includes("agile") ? true : undefined, entry.id);
      const thrown = /\bThrown\b/u.test(entry.item.stats.traits ?? "");
      if (tags.includes("ranged")) {
        assert.deepEqual(attack.toHit.abilities, ["dex"], entry.id);
        assert.equal(attack.reach, undefined, entry.id);
      } else {
        assert.deepEqual(attack.toHit.abilities, tags.includes("finesse") ? ["str", "dex"] : ["str"], entry.id);
        assert.equal(attack.reach, tags.includes("reach") ? 10 : 5, entry.id);
        // a melee weapon is never thrown
        assert.equal(attack.range, undefined, entry.id);
        assert.equal(attack.modes, undefined, entry.id);
      }
      // Str to damage unless a ranged weapon that is not thrown (bows, crossbows, slings, the blowgun)
      assert.deepEqual(attack.damage.abilities, tags.includes("ranged") && !thrown ? undefined : ["str"], entry.id);
    }
    assert.equal(weapons.filter((entry) => entry.item.attack).length, 85 - 4 - noStrike.length);
    // every weapon: no use; summaries within 300 characters; excluded rows stay out
    for (const entry of weapons) {
      assert.equal(entry.item.use, undefined, entry.id);
      assert.ok(entry.summary.length > 0 && entry.summary.length <= 300, entry.id);
      assert.ok(["weapon", "ammunition"].includes(entry.item.category), entry.id);
    }
    for (const id of ["alchemical-bomb", "shield-bash", "fist"]) assert.equal(weapon(id), undefined, id);
    assert.equal(weapons.filter((entry) => entry.item.category === "ammunition").length, 4);
    assert.equal(weapons.filter((entry) => entry.item.tags?.includes("advanced")).length, 4);
    assert.equal(weapons.filter((entry) => entry.item.tags?.includes("simple")).length, 20);
    assert.equal(weapons.filter((entry) => entry.item.tags?.includes("martial")).length, 57);
  }

  // ── armor and shields: the real catalog, with the Armor Class and Speed examples on real entries ──
  {
    const armors = entriesOf("armor");
    const armorOf = (id) => armors.find((each) => each.id === id);
    // a catalog lists its entries by id, so these lists are in that order
    assert.equal(armors.length, 16, "armor count");
    assert.equal(armors.filter((each) => each.item.category === "armor").length, 12);
    assert.equal(armors.filter((each) => each.item.category === "shield").length, 4);
    assert.ok(built.ruleset.catalogs.some((catalog) => catalog.id === "armor" && catalog.holds === "items"));
    assert.equal(built.ruleset.catalogs.length, 10, "gear budgets: the package has 10 of the 12 catalogs");
    for (const entry of armors) {
      assert.equal(entry.item.attack, undefined, entry.id);
      // only a shield is raised (Raise a Shield, pinned with the class features in fights)
      assert.equal(entry.item.use === undefined, entry.item.category === "armor", entry.id);
      assert.ok(entry.summary.length > 0 && entry.summary.length <= 300, entry.id);
      assert.ok(!/pathfinder/iu.test(entry.summary), entry.id);
      assert.deepEqual(entry.item.slots, entry.item.category === "armor" ? { body: 1 } : { hands: 1 }, entry.id);
    }

    // the numbers of the three armors Task 1's examples use, and the helper stats the generator works out
    assert.deepEqual(armorOf("full-plate").item.stats, {
      bulk: 4,
      group: "Plate",
      armor_category: 3,
      ac_bonus: 6,
      dex_cap: 0,
      check_penalty: -3,
      speed_penalty: -10,
      strength: 4,
      traits: "Bulwark",
      category_neg: -3,
      strength_neg: -4,
      speed_relief: 5,
    });
    assert.deepEqual(armorOf("full-plate").item.cost, { amount: 30, unit: "gp" });
    assert.deepEqual(armorOf("full-plate").item.tags, ["heavy", "bulwark"]);
    assert.deepEqual(armorOf("leather-armor").item.stats, {
      bulk: 1,
      group: "Leather",
      armor_category: 1,
      ac_bonus: 1,
      dex_cap: 4,
      check_penalty: -1,
      strength: 0,
      category_neg: -1,
    });
    assert.deepEqual(armorOf("explorers-clothing").item.stats, {
      bulk: 0.1,
      group: "Cloth",
      armor_category: 0,
      ac_bonus: 0,
      dex_cap: 5,
      traits: "Comfort",
    });
    // a speed penalty carries relief only on a body armor; a tower shield keeps its own penalty whole
    assert.deepEqual(
      armors.filter((each) => each.item.stats.speed_relief === 5).map((each) => each.id),
      ["breastplate", "chain-mail", "full-plate", "half-plate", "hide-armor", "scale-mail", "splint-mail"],
    );
    assert.deepEqual(
      armors
        .filter((each) => each.item.stats.speed_penalty < 0)
        .map((each) => [each.id, each.item.stats.speed_penalty]),
      [
        ["breastplate", -5],
        ["chain-mail", -5],
        ["full-plate", -10],
        ["half-plate", -10],
        ["hide-armor", -5],
        ["scale-mail", -5],
        ["splint-mail", -10],
        ["tower-shield", -5],
      ],
    );
    // armor category, Strength value and price, straight from the inventory
    for (const [id, category, strength, bonus, gp] of [
      ["explorers-clothing", 0, undefined, 0, 0.1],
      ["padded-armor", 1, 0, 1, 0.2],
      ["leather-armor", 1, 0, 1, 2],
      ["studded-leather-armor", 1, 1, 2, 3],
      ["chain-shirt", 1, 1, 2, 5],
      ["hide-armor", 2, 2, 3, 2],
      ["scale-mail", 2, 2, 3, 4],
      ["chain-mail", 2, 3, 4, 6],
      ["breastplate", 2, 3, 4, 8],
      ["splint-mail", 3, 3, 5, 13],
      ["half-plate", 3, 3, 5, 18],
      ["full-plate", 3, 4, 6, 30],
    ]) {
      const { stats, cost } = armorOf(id).item;
      assert.deepEqual([stats.armor_category, stats.strength, stats.ac_bonus], [category, strength, bonus], id);
      const copper = cost.amount * { cp: 1, sp: 10, gp: 100 }[cost.unit];
      assert.equal(copper, Math.round(gp * 100), id + " price");
    }
    // shields: the hands slot, the raised bonus, hardness, HP and Broken Threshold
    assert.deepEqual(armorOf("tower-shield").item.stats, {
      bulk: 4,
      hands: 1,
      shield_bonus: 2,
      hardness: 5,
      shield_hp: 20,
      shield_bt: 10,
      speed_penalty: -5,
    });
    assert.deepEqual(armorOf("buckler").item.stats, {
      bulk: 0.1,
      hands: 1,
      shield_bonus: 1,
      hardness: 3,
      shield_hp: 6,
      shield_bt: 3,
    });
    assert.deepEqual(armorOf("wooden-shield").item.stats.shield_hp, 12);
    assert.deepEqual(armorOf("steel-shield").item.stats.hardness, 5);
    assert.deepEqual(armorOf("tower-shield").item.cost, { amount: 10, unit: "gp" });

    // the check penalty: a requires on the Strength modifier, a flat modifier on the four skills otherwise
    const SKILLS = ["acrobatics", "athletics", "stealth", "thievery"];
    assert.deepEqual(armorOf("full-plate").item.requires, [
      {
        value: { abilityMod: "str" },
        atLeast: 4,
        otherwise: { modifiers: [{ to: "checks", skills: SKILLS, flat: -3 }] },
      },
    ]);
    for (const id of ["explorers-clothing", "padded-armor", "buckler", "wooden-shield", "steel-shield", "tower-shield"])
      assert.equal(armorOf(id).item.requires, undefined, id);
    // flexible armor leaves Acrobatics and Athletics alone, and noisy armor keeps its Stealth penalty whatever the Strength (so a shortfall adds only Thievery)
    for (const [id, strength, penalty] of [
      ["chain-shirt", 1, -1],
      ["chain-mail", 3, -2],
    ]) {
      assert.deepEqual(armorOf(id).item.requires, [
        {
          value: { abilityMod: "str" },
          atLeast: strength,
          otherwise: { modifiers: [{ to: "checks", skills: ["thievery"], flat: penalty }] },
        },
      ]);
      assert.deepEqual(armorOf(id).item.worn, { modifiers: [{ to: "checks", skills: ["stealth"], flat: penalty }] });
    }
    // the check penalty each requiring armor carries equals its stat
    for (const entry of armors.filter((each) => each.item.requires)) {
      assert.equal(entry.item.requires[0].atLeast, entry.item.stats.strength, entry.id);
      assert.equal(entry.item.requires[0].otherwise.modifiers[0].flat, entry.item.stats.check_penalty, entry.id);
    }
    // the shortfall rule the Engine applies (the regression's sheet helper does not run requires): the modifier a
    // check on a skill takes from armor worn by someone with this Strength modifier
    const penaltyOn = (id, str, skill) => {
      const { requires = [], worn: wornEffect } = armorOf(id).item;
      const lines = requires.filter((each) => str < each.atLeast).map((each) => each.otherwise);
      if (wornEffect) lines.push(wornEffect);
      return lines
        .flatMap((line) => line.modifiers)
        .filter((modifier) => modifier.skills.includes(skill))
        .reduce((sum, modifier) => sum + modifier.flat, 0);
    };
    for (const skill of SKILLS) {
      assert.equal(penaltyOn("full-plate", 3, skill), -3, "below full plate's Strength: " + skill);
      assert.equal(penaltyOn("full-plate", 4, skill), 0, "at full plate's Strength: " + skill);
      assert.equal(penaltyOn("full-plate", 5, skill), 0, skill);
    }
    for (const skill of ["perception", "arcana", "society", "intimidation"])
      assert.equal(penaltyOn("full-plate", -1, skill), 0, "no penalty on " + skill);
    assert.equal(penaltyOn("leather-armor", -1, "stealth"), -1);
    assert.equal(penaltyOn("leather-armor", 0, "stealth"), 0);
    assert.equal(penaltyOn("chain-mail", 3, "stealth"), -2, "noisy armor keeps its Stealth penalty");
    assert.equal(penaltyOn("chain-mail", 3, "thievery"), 0);
    assert.equal(penaltyOn("chain-mail", 2, "thievery"), -2);
    assert.equal(penaltyOn("chain-mail", 2, "stealth"), -2, "the Stealth penalty is not counted twice");
    assert.equal(penaltyOn("chain-mail", 0, "athletics"), 0, "flexible armor leaves Athletics alone");

    // Armor Class on the real entries: the examples of Task 1
    const realDef = built.ruleset;
    const realCatalogs = Object.fromEntries(
      Object.entries(built.catalogs).map(([id, document]) => [id, document.entries]),
    );
    const realHero = (cls, level, advancement = []) =>
      applyBuilder(realDef, realCatalogs, {
        fields: { level },
        picks: { ancestry: ["human"], class: [cls], advancement },
      });
    const realWorn = (...ids) => ids.map((id) => ({ item: armorOf(id).item, quantity: 1, worn: true }));
    const realSheet = (made, { abilities = {}, items = [], fields = {} } = {}) =>
      evaluateSheet(realDef, {
        ...made.build,
        abilities: { ...made.build.abilities, ...abilities },
        fields: { ...made.build.fields, ...fields },
        items,
      }).derived;
    const realFighter = realHero("fighter", 1, ["fighter-01-key-str"]);
    const realWizard = realHero("wizard", 1);
    // a fighter, Dexterity +0, in full plate (trained in heavy by its class): 10 + 0 + 6 + 2 + 1
    assert.equal(
      realSheet(realFighter, { abilities: { dex: 0 }, items: realWorn("full-plate") }).get("armor_class"),
      19,
    );
    // an 11th-level fighter (expert armor), Dexterity +1 capped to +0 by full plate: 10 + 0 + 6 + 4 + 11
    assert.equal(
      realSheet(realHero("fighter", 11, ["fighter-01-key-str"]), {
        abilities: { str: 4, dex: 1 },
        items: realWorn("full-plate"),
      }).get("armor_class"),
      31,
    );
    // a wizard, Dexterity +2: unarmored, and in leather armor (untrained: 10 + 2 + 1)
    assert.equal(realSheet(realWizard, { abilities: { dex: 2 } }).get("armor_class"), 15);
    assert.equal(
      realSheet(realWizard, { abilities: { dex: 2 }, items: realWorn("leather-armor") }).get("armor_class"),
      13,
    );
    assert.equal(
      realSheet(realWizard, { abilities: { dex: 2 }, items: realWorn("explorers-clothing") }).get("armor_class"),
      15,
    );
    // the shield raised adds its bonus beside Armor Class
    const shieldSheet = realSheet(realFighter, {
      abilities: { dex: 0 },
      items: realWorn("full-plate", "steel-shield"),
    });
    assert.equal(shieldSheet.get("armor_class"), 19);
    assert.equal(shieldSheet.get("armor_class_shield"), 21);

    // the Speed rule on speed_total: the penalty, 5 feet less of it at the Strength value, a tower shield's whole
    const speedIn = (str, ...ids) =>
      realSheet(realFighter, { abilities: { str }, items: realWorn(...ids) }).get("speed_total");
    const base = speedIn(0);
    assert.equal(speedIn(0, "leather-armor"), base);
    assert.equal(speedIn(3, "full-plate"), base - 10);
    assert.equal(speedIn(4, "full-plate"), base - 5);
    assert.equal(speedIn(1, "hide-armor"), base - 5);
    assert.equal(speedIn(2, "hide-armor"), base);
    assert.equal(speedIn(2, "splint-mail"), base - 10);
    assert.equal(speedIn(3, "splint-mail"), base - 5);
    assert.equal(speedIn(4, "full-plate", "tower-shield"), base - 10);
    assert.equal(speedIn(0, "tower-shield"), base - 5);
    assert.equal(speedIn(0, "steel-shield"), base);
    // Unburdened Iron: the feat sets its flag, and the flag gives back armor's Speed but not a shield's
    assert.deepEqual(realCatalogs.feats.find((each) => each.id === "unburdened-iron").grants, {
      sets: { feat_unburdened_iron: 1 },
    });
    const ironSpeed = (str, ...ids) =>
      realSheet(realFighter, { abilities: { str }, items: realWorn(...ids), fields: { feat_unburdened_iron: 1 } }).get(
        "speed_total",
      );
    assert.equal(ironSpeed(0, "full-plate"), base);
    assert.equal(ironSpeed(4, "full-plate"), base);
    assert.equal(ironSpeed(1, "hide-armor"), base);
    assert.equal(ironSpeed(0, "tower-shield"), base - 5);
    assert.equal(ironSpeed(0), base);
  }

  // ── adventuring gear, assistive items and services: the real catalog ──
  {
    const gearEntries = entriesOf("gear");
    const gearOf = (id) => gearEntries.find((each) => each.id === id);
    // 142 inventory rows, less explorer's clothing, which exists once as the armor entry (Ruling 12)
    assert.equal(gearEntries.length, 141, "gear count");
    assert.ok(built.ruleset.catalogs.some((catalog) => catalog.id === "gear" && catalog.holds === "items"));
    assert.equal(built.ruleset.catalogs.length, 10, "gear budgets: the package has 10 of the 12 catalogs");
    assert.equal(gearOf("clothing-explorers"), undefined);
    assert.ok(entriesOf("armor").some((each) => each.id === "explorers-clothing"));
    const byCategory = (category) => gearEntries.filter((each) => each.item.category === category);
    assert.equal(byCategory("service").length, 27);
    assert.equal(byCategory("assistive").length, 8);
    assert.equal(byCategory("gear").length + byCategory("tool").length, 106);
    // every service: service true, a cost, and nothing about carrying or using it
    for (const entry of byCategory("service")) {
      assert.equal(entry.item.service, true, entry.id);
      assert.ok(entry.item.cost.amount > 0, entry.id);
      for (const key of ["slots", "stack", "worn", "carried", "requires", "attack", "use", "charges"])
        assert.equal(entry.item[key], undefined, entry.id + " has " + key);
    }
    assert.equal(gearEntries.filter((each) => each.item.service).length, 27);
    assert.deepEqual(gearOf("spellcasting-1st-rank").item.cost, { amount: 3, unit: "gp" });
    assert.deepEqual(gearOf("lodging-bed-for-1").item.cost, { amount: 1, unit: "sp" });
    // a held item takes its hands, and an item with no hands entry takes none
    for (const entry of gearEntries.filter((each) => !each.item.service)) {
      const hands = entry.item.stats?.hands;
      assert.deepEqual(entry.item.slots, hands ? { hands } : undefined, entry.id + " slots");
    }
    // hands follow the book for items used while held, and are left out for what is never held in use
    for (const [id, hands] of [
      ["crowbar", 2],
      ["torch", 1],
      ["lantern-hooded", 1],
      ["lantern-bulls-eye", 1],
      ["musical-instrument-handheld", 2],
      ["musical-instrument-virtuoso-heavy", 2],
      ["religious-symbol-wooden", 1],
      ["tool-long", 2],
      ["tool-short", 1],
      ["survey-map-atlas", 2],
      ["scholarly-journal-compendium", 2],
    ]) {
      assert.deepEqual(gearOf(id).item.slots, { hands }, id);
      assert.equal(gearOf(id).item.stats.hands, hands, id);
    }
    for (const id of [
      "tent-pavilion",
      "tent-pup",
      "lock-good",
      "manacles-poor",
      "healers-toolkit",
      "thieves-toolkit",
      "disguise-kit-elite-cosmetics",
      "writing-set-extra-ink-and-paper",
      "backpack",
    ]) {
      assert.equal(gearOf(id).item.slots, undefined, id);
      assert.equal(gearOf(id).item.stats.hands, undefined, id);
    }
    // Bulk: light is 0.1 and negligible 0, whole numbers otherwise
    assert.equal(gearOf("backpack").item.stats.bulk, 0);
    assert.equal(gearOf("rope").item.stats.bulk, 0.1);
    assert.equal(gearOf("adventurers-pack").item.stats.bulk, 1);
    assert.equal(gearOf("tent-pavilion").item.stats.bulk, 12);
    assert.deepEqual(gearOf("rope").item.cost, { amount: 5, unit: "sp" });
    assert.deepEqual(gearOf("lock-superior").item.cost, { amount: 4500, unit: "gp" });
    assert.equal(gearOf("scholarly-journal").item.rarity, "uncommon");
    // the ids the class kits name
    for (const id of [
      "adventurers-pack",
      "backpack",
      "bedroll",
      "chalk",
      "flint-and-steel",
      "rope",
      "rations",
      "soap",
      "torch",
      "waterskin",
      "religious-symbol-wooden",
      "primal-symbol",
      "musical-instrument-handheld",
      "writing-set",
      "grappling-hook",
      "healers-toolkit",
      "thieves-toolkit",
      "cookware",
    ])
      assert.ok(gearOf(id), id);
    // no combat or use block, no armor numbers (barding is never worn), summaries within 300 characters
    for (const entry of gearEntries) {
      for (const key of ["attack", "use", "binds"]) assert.equal(entry.item[key], undefined, entry.id);
      assert.ok(entry.summary.length > 0 && entry.summary.length <= 300, entry.id);
      assert.ok(!/pathfinder/iu.test(entry.summary), entry.id);
      assert.equal(entry.item.stats?.ac_bonus, undefined, entry.id);
    }
    assert.equal(gearEntries.filter((each) => each.id.startsWith("barding-")).length, 4);
  }

  // ── class kits and the buy-your-own gear: the real startingGear ──
  {
    const gear = definition.items.startingGear;
    const kitOf = (id) => gear.find((each) => each.id === id);
    // copper value of a kit's lines: each item at its catalog price (cost units from the money block), coins as given
    const unitValue = { cp: 1, sp: 10, gp: 100, pp: 1000 };
    const catalogItem = (ref) => {
      const [catalogId, id] = ref.split("/");
      return built.catalogs[catalogId].entries.find((entry) => entry.id === id);
    };
    const coinsIn = (lines) =>
      lines.reduce((sum, line) => (line.coins ? sum + unitValue[line.coins] * (line.count ?? 1) : sum), 0);
    // Player Core page 268: each kit's printed price, in copper (Ruling 5)
    const printed = {
      bard: 752,
      cleric: 170,
      druid: 400,
      fighter: 580,
      ranger: 370,
      rogue: 620,
      witch: 182,
      wizard: 260,
    };
    assert.equal(gear.length, 9, "kits count: eight class kits and the buy-your-own gear");
    assert.ok(gear.every((each) => each.group === "kit"));
    // each kit's price plus its coins equals 15 gp, for every option of its Extras (Ruling 14)
    for (const [cls, price] of Object.entries(printed)) {
      const kit = kitOf(`${cls}_kit`);
      assert.deepEqual(kit.fits, { value: { derived: `is_class_${cls}` }, atLeast: 1 }, cls);
      const optionPrice = (option) =>
        option.lines.reduce((sum, line) => {
          if (!line.item) return sum;
          const { amount, unit } = catalogItem(line.item).item.cost;
          return sum + amount * unitValue[unit] * (line.count ?? 1);
        }, 0);
      if (!kit.choices) {
        assert.equal(price + coinsIn(kit.lines), 1500, `${cls} kit change`);
        continue;
      }
      assert.equal(kit.choices.length, 1);
      const [extras] = kit.choices;
      assert.equal(extras.label, "Extras");
      assert.ok(extras.options.length >= 2 && extras.options.length <= 6, cls);
      // the "none" option comes first and adds no item
      assert.equal(extras.options[0].label, "Nothing extra");
      assert.ok(
        extras.options[0].lines.every((line) => line.coins),
        `${cls} none option is coins only`,
      );
      for (const option of extras.options) {
        assert.equal(price + optionPrice(option) + coinsIn(option.lines), 1500, `${cls} kit change: ${option.label}`);
      }
    }
    // the printed rogue price (620) is 40 cp above its listed items (580); the formula above follows the printed price
    // change is written as the fewest coins: gp, then sp, then cp, each below the next coin's value
    for (const kit of gear)
      for (const lines of [kit.lines, ...(kit.choices ?? []).flatMap((choice) => choice.options.map((o) => o.lines))]) {
        const coinLines = lines.filter((line) => line.coins);
        assert.equal(new Set(coinLines.map((line) => line.coins)).size, coinLines.length, kit.id);
        for (const line of coinLines) {
          if (line.coins === "sp") assert.ok(line.count < 10, kit.id);
          if (line.coins === "cp") assert.ok(line.count < 10, kit.id);
        }
      }
    // the adventurer's pack is written as its contents, never as the bundle
    const packRefs = [
      "backpack",
      "bedroll",
      "chalk",
      "flint-and-steel",
      "rope",
      "rations",
      "soap",
      "torch",
      "waterskin",
    ];
    for (const cls of Object.keys(printed)) {
      const items = kitOf(`${cls}_kit`).lines.filter((line) => line.item);
      assert.ok(!items.some((line) => line.item === "gear/adventurers-pack"), `${cls} writes the pack as contents`);
      for (const id of packRefs)
        assert.ok(
          items.some((line) => line.item === `gear/${id}`),
          `${cls} pack holds ${id}`,
        );
      const count = (id) => items.find((line) => line.item === `gear/${id}`).count ?? 1;
      assert.equal(count("torch"), 5, cls);
      assert.equal(count("rations"), 2, cls);
    }
    // armor in a kit is put on; ammunition is counted per piece
    const wizardLines = kitOf("wizard_kit").lines;
    assert.deepEqual(
      wizardLines.find((line) => line.item === "armor/explorers-clothing"),
      { item: "armor/explorers-clothing", equip: true },
    );
    assert.equal(kitOf("bard_kit").lines.find((line) => line.item === "weapons/sling-bullets").count, 20);
    const bow = kitOf("fighter_kit").choices[0].options.find((option) => option.label === "Longbow and 20 arrows");
    assert.equal(bow.lines.find((line) => line.item === "weapons/arrows").count, 20);
    assert.equal(kitOf("fighter_kit").lines.find((line) => line.item === "armor/scale-mail").equip, true);
    // the buy-your-own gear: 15 gp, no items, no class
    assert.deepEqual(kitOf("buy_your_own"), {
      id: "buy_your_own",
      label: "Buy your own gear",
      group: "kit",
      lines: [{ coins: "gp", count: 15 }],
    });
    // no kit text carries the setting's reserved names
    for (const kit of gear) assert.ok(!/pathfinder/iu.test(JSON.stringify(kit)), kit.id);
    // the gear step: a wizard sees the wizard kit and buy-your-own, not the fighter kit
    const wizardOffers = make(wizardAt(1)).offers.gear;
    assert.deepEqual(wizardOffers, ["wizard_kit", "buy_your_own"]);
    assert.deepEqual(make(fighterAt(1)).offers.gear, ["fighter_kit", "buy_your_own"]);
    assert.equal(definition.sheet.builder.steps.length, 28, "gear budgets: 28 steps");
  }

  // ── the battle block ──
  const { battle } = definition;
  assert.deepEqual(battle.health, { pool: "hp" });
  assert.deepEqual(battle.energy, { pool: "focus_points" });
  // battle slots stop at 9
  assert.deepEqual(
    battle.slots.map(({ pool, level: rank }) => [pool, rank]),
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((rank) => [`slots_${rank}`, rank]),
  );
  // battle lends no skills, and only spells and the features a `fight` names carry fight mechanics
  assert.ok(battle.skills === undefined || battle.skills.length === 0);
  const withFight = new Set([
    "feats/shield-block",
    "feats/reactive-shield",
    "feats/reactive-shield-buckler",
    "feats/nimble-dodge",
    "classes/fighter",
    "classes/ranger",
    "advancement/ranger-01-edge-precision",
  ]);
  for (const [id, entries] of Object.entries(catalogs)) {
    if (id === "spells") continue;
    for (const entry of entries)
      assert.equal(entry.mechanics !== undefined, withFight.has(`${id}/${entry.id}`), `${id}/${entry.id} mechanics`);
  }

  // ── the combat block: a fight by 2e's rules ──
  {
    const c = definition.combat;
    assert.equal(c.kind, "attack-vs-defense");
    assert.deepEqual(c.health, { pool: "hp" });
    assert.deepEqual(c.defense, { derived: "armor_class" });
    // initiative: 1d20 plus the Perception modifier, rank and level included
    assert.deepEqual(c.initiative, { dice: { count: 1, sides: 20 }, modifier: { skillMod: "perception" } });
    assert.ok(definition.sheet.skills.some((skill) => skill.id === "perception"));
    assert.deepEqual(c.attackRoll.dice, { count: 1, sides: 20 });
    assert.deepEqual(c.attackRoll.naturals, { max: "none", min: "none" });
    assert.equal(c.attackRoll.outcomes, "resolution");
    assert.equal(c.attackRoll.critical, "double-total");
    assert.deepEqual(c.attackRoll.multipleAttack, { steps: [-5, -10], lighter: { steps: [-4, -8] } });
    // the four degrees the attacks read are the checks' own bands, by margin, shifted by a natural 20 or 1
    assert.equal(definition.resolution.outcomes.by, "margin");
    assert.equal(definition.resolution.outcomes.naturals, "shift");
    assert.deepEqual(
      c.economy.budgets.map((b) => [b.id, b.per, b.count]),
      [
        ["actions", "turn", 3],
        ["reaction", "turn", 1],
        // nobody's until Reactive Strike's condition gives one
        ["reactive_strike", "turn", 0],
      ],
    );
    assert.deepEqual(c.economy.movement, { derived: "speed_total" });
    assert.deepEqual(c.economy.movementCosts, { budget: "actions" });
    assert.equal(c.distance.perCell, 5);
    assert.equal(c.roundSeconds, 6);
    assert.deepEqual(c.standard, ["ready"]);
    assert.deepEqual(c.standardCosts, { ready: 2 });
    // a readied single action goes off as the reaction
    assert.deepEqual(c.readying, { budget: "reaction" });
    // Hide is not offered: the Engine's hidden is unseen and untargetable, 2e's is a flat check
    assert.equal(c.hiding, undefined);
    // dying is one value: the sheet works out where it kills and what a recovery check must meet, and hero points are
    // spent at the value that would kill
    assert.deepEqual(c.dying, {
      kind: "value",
      track: "dying",
      wounded: "wounded",
      doomed: "doomed",
      diesAt: { derived: "dies_at" },
      down: { normal: 1, critical: 2 },
      recovery: { dice: { count: 1, sides: 20 }, dc: { derived: "recovery_dc" } },
      damageWhileDown: { normal: 1, critical: 2 },
      condition: "unconscious",
      movesInitiative: true,
      rescue: { pool: "hero_points" },
    });
    // Diehard by its own row or a hold-scarred orc's, however many of them there are
    const rowsNamed = (...names) => ({ rows: names.map((name) => ({ list: "features", values: { name } })) });
    for (const [names, limit] of [
      [[], 4],
      [["Diehard"], 5],
      [["Scarred"], 5],
      [["Diehard", "Scarred"], 5],
      [["Diehard", "Diehard"], 5],
    ])
      assert.equal(evaluateSheet(definition, rowsNamed(...names)).derived.get("dies_at"), limit, names.join(" and "));
    const rowNames = (id, catalog) =>
      entriesOf(catalog)
        .find((entry) => entry.id === id)
        .rows.map((row) => row.values.name);
    assert.deepEqual(rowNames("diehard", "feats"), ["Diehard"]);
    assert.deepEqual(rowNames("defy-death", "feats"), ["Defy Death"]);
    assert.deepEqual(rowNames("orc-hold-scarred", "heritages"), ["Scarred"]);
    for (const [toughness, stoutness, names, dc] of [
      [0, 0, [], 10],
      [1, 0, [], 9],
      [0, 1, [], 9],
      [1, 1, [], 6],
      [0, 0, ["Defy Death"], 9],
      [1, 0, ["Defy Death"], 8],
      [0, 1, ["Defy Death"], 9],
      [1, 1, ["Defy Death"], 6],
      [1, 0, ["Defy Death", "Defy Death"], 8],
    ])
      assert.equal(
        evaluateSheet(definition, {
          ...rowsNamed(...names),
          fields: { feat_toughness: toughness, feat_mountains_stoutness: stoutness },
        }).derived.get("recovery_dc"),
        dc,
        JSON.stringify([toughness, stoutness, names]),
      );
    // Administer First Aid: two actions, next to a dying ally, with a toolkit carried; the expanded one adds 1
    assert.deepEqual(
      c.contests.find((each) => each.id === "first_aid"),
      {
        id: "first_aid",
        label: "Administer First Aid",
        budget: "actions",
        actions: 2,
        attacker: { checks: ["medicine"] },
        targets: "ally",
        targetDying: true,
        recoveryDc: 5,
        actorHolds: ["healers_toolkit"],
        onWin: { stabilizes: true },
        onCriticalLoss: { raisesDying: 1 },
      },
    );
    assert.deepEqual(
      entriesOf("gear")
        .filter((entry) => entry.item.carried)
        .map((entry) => [entry.id, entry.item.carried]),
      [
        ["healers-toolkit", { keepsOn: ["healers_toolkit"] }],
        ["healers-toolkit-expanded", { keepsOn: ["healers_toolkit", "healers_toolkit_expanded"] }],
      ],
    );
    assert.deepEqual(
      c.conditions.filter((each) => each.condition.startsWith("healers_toolkit")),
      [
        { condition: "healers_toolkit" },
        {
          condition: "healers_toolkit_expanded",
          modifiers: [{ to: "checks", skills: ["medicine"], flat: 1, kind: "item" }],
        },
      ],
    );
    // spells in a fight: the Spells list's prepared rows, cantrips whatever the tick says, and focus spells through
    // their always-prepared rows; on the action budget, with the spell attack and spell DC; never for an opponent
    // the Game Master invents
    assert.deepEqual(c.abilities, [
      {
        list: "spells",
        onlyWhen: "prepared",
        alwaysWhen: { column: "kind", equals: "cantrip" },
        invented: false,
        budget: "actions",
        toHit: { derived: "spell_attack" },
        saveDifficulty: { derived: "spell_dc" },
      },
      // the feats and class features a fight runs, likewise closed to an invented opponent
      { list: "features", budget: "actions", invented: false },
    ]);
    // what a combatant is: a character is living; an invented opponent takes the type and tags the Game Master gives
    assert.deepEqual(
      c.creatureTypes.types.map((type) => [type.id, type.label]),
      [
        ["living", "Living"],
        ["undead", "Undead"],
        ["construct", "Construct"],
      ],
    );
    assert.equal(c.creatureTypes.default, "living");
    assert.equal(c.creatureTypes.field, undefined);
    for (const tag of ["mindless", "fiend", "spirit", "void_healing"])
      assert.ok(
        c.creatureTypes.tags.some((each) => each.id === tag),
        `${tag} is a creature tag`,
      );
    assert.match(gmReference, /Opponents\.[^\n]*living, undead or construct/u);
    assert.match(gmReference, /Opponents\.[^\n]*mindless, fiend, spirit or void healing/u);
    assert.match(gmReference, /Opponents\.[^\n]*never casts? spells/u);
    assert.match(gmReference, /Opponents\.[^\n]*Give every opponent a type/u);
    // temporary Hit Points sit on top of the hp pool
    assert.equal(definition.sheet.live.pools.find((pool) => pool.id === "hp").allowTemp, true);
    // a heal brings a downed ally back into the fight; wounded is the Game Master's afterward
    assert.doesNotMatch(c.$comment ?? "", /nothing in it heals/u);
    assert.match(c.$comment, /healing above 0 brings them back into the fight/u);
    assert.match(c.$comment, /wounded/u);
    {
      const modeling = await readFile(join(committedRoot, "MODELING.md"), "utf8");
      const zero = modeling.split("\n").findIndex((line) => line.startsWith("- **0 Hit Points.**"));
      assert.ok(zero >= 0, "MODELING has its 0 Hit Points line");
      const entry = modeling
        .split("\n")
        .slice(zero, zero + 4)
        .join(" ");
      assert.doesNotMatch(entry, /Nothing in a fight\s+heals yet/u);
      assert.match(entry, /is dying/u);
      assert.match(modeling, /^### Dying$/mu);
    }
    // cantrips and focus spells heighten to half the level, rounded up
    for (const [level, rank] of [
      [1, 1],
      [2, 1],
      [9, 5],
      [20, 10],
    ])
      assert.equal(evaluateSheet(definition, { level }).derived.get("cantrip_rank"), rank, `level ${level}`);
    // the damage types: physical, energy, mental, poison, spirit and bleed, and every type a weapon deals
    assert.deepEqual(c.damageTypes, [
      "bludgeoning",
      "piercing",
      "slashing",
      "acid",
      "cold",
      "electricity",
      "fire",
      "force",
      "sonic",
      "vitality",
      "void",
      "mental",
      "poison",
      "spirit",
      "bleed",
    ]);
    for (const weapon of entriesOf("weapons")) {
      const type = weapon.item?.stats?.damage_type;
      if (type !== undefined) assert.ok(c.damageTypes.includes(type), `${weapon.id} deals ${type}`);
    }
    // every weapon's attack spends a budget the block declares
    const budgetIds = c.economy.budgets.map((b) => b.id);
    for (const weapon of entriesOf("weapons")) {
      if (weapon.item?.attack) assert.ok(budgetIds.includes(weapon.item.attack.budget), weapon.id);
    }
    // ── conditions in a fight ──
    {
      const cond = (id) => c.conditions.find((x) => x.condition === id);
      const status = (to, extra = {}) => ({ to, ...extra, perValue: -1, kind: "status" });
      const offGuard = { to: "defense", flat: -2, kind: "circumstance" };
      // every condition the fight runs is one the sheet lists, once
      const ids = c.conditions.map((x) => x.condition);
      assert.equal(new Set(ids).size, ids.length);
      const sheetIds = definition.sheet.live.conditions.map((x) => x.id);
      for (const id of ids) assert.ok(sheetIds.includes(id), `${id} is on the sheet`);
      assert.deepEqual(ids, [
        "off_guard",
        "frightened",
        "sickened",
        "clumsy",
        "enfeebled",
        "stupefied",
        "drained",
        "fatigued",
        "prone",
        "immobilized",
        "grabbed",
        "restrained",
        "unconscious",
        "paralyzed",
        "slowed",
        "fleeing",
        "shielded",
        "shield_raised",
        "shield_raised_buckler",
        "shield_block",
        "reactive_strike",
        "nimble_dodge",
        "courageous_anthem",
        "hunted",
        "precision_1",
        "precision_2",
        "precision_3",
        "healers_toolkit",
        "healers_toolkit_expanded",
      ]);
      // off-guard: -2 circumstance to AC
      assert.deepEqual(cond("off_guard").modifiers, [offGuard]);
      // frightened X: -X status to every check, save, attack and DC, AC included; falls by 1 as each of
      // its holder's turns ends
      assert.deepEqual(cond("frightened"), {
        condition: "frightened",
        value: { max: 4, decreases: { at: "turn-end", by: 1 } },
        modifiers: [status("attacks"), status("saves"), status("checks"), status("defense"), status("save-difficulty")],
      });
      // sickened X: the same penalty, which stays until retching or the effect ends it
      assert.deepEqual(cond("sickened"), {
        condition: "sickened",
        value: { max: 4 },
        modifiers: [status("attacks"), status("saves"), status("checks"), status("defense"), status("save-difficulty")],
      });
      // clumsy X: Dexterity's rolls and DCs: AC, Reflex, attacks made with Dexterity, Dexterity checks
      assert.deepEqual(cond("clumsy"), {
        condition: "clumsy",
        value: { max: 4 },
        modifiers: [
          status("defense"),
          status("saves", { saves: ["reflex"] }),
          status("attacks", { ability: "dex" }),
          status("checks", { abilities: ["dex"] }),
        ],
      });
      // enfeebled X: attacks and damage made with Strength, and Strength checks
      assert.deepEqual(cond("enfeebled"), {
        condition: "enfeebled",
        value: { max: 4 },
        modifiers: [
          status("attacks", { ability: "str" }),
          status("damage", { ability: "str" }),
          status("checks", { abilities: ["str"] }),
        ],
      });
      // stupefied X: Will, and checks with Intelligence, Wisdom or Charisma, Perception among them
      assert.deepEqual(cond("stupefied"), {
        condition: "stupefied",
        value: { max: 4 },
        modifiers: [status("saves", { saves: ["will"] }), status("checks", { abilities: ["int", "wis", "cha"] })],
      });
      assert.equal(definition.sheet.skills.find((s) => s.id === "perception").ability, "wis");
      // drained X: Fortitude; the hit points it takes stay the Game Master's
      assert.deepEqual(cond("drained"), {
        condition: "drained",
        value: { max: 4 },
        modifiers: [status("saves", { saves: ["fortitude"] })],
      });
      // fatigued: -1 status to AC and saves
      assert.deepEqual(cond("fatigued"), {
        condition: "fatigued",
        modifiers: [
          { to: "defense", flat: -1, kind: "status" },
          { to: "saves", flat: -1, kind: "status" },
        ],
      });
      // prone: off-guard's -2, -2 circumstance to its own attacks, and standing up before walking
      assert.deepEqual(cond("prone"), {
        condition: "prone",
        effects: ["half-move-to-stand"],
        modifiers: [offGuard, { to: "attacks", flat: -2, kind: "circumstance" }],
      });
      // immobilized: no walking; grabbed: off-guard and immobilized; restrained: that and no attacks but
      // contests that take no strike's place; a hold ends when whoever holds goes down
      assert.deepEqual(cond("immobilized"), { condition: "immobilized", effects: ["speed-zero"] });
      assert.deepEqual(cond("grabbed"), {
        condition: "grabbed",
        effects: ["speed-zero"],
        modifiers: [offGuard],
        endsWhenSourceDown: true,
      });
      assert.deepEqual(cond("restrained"), {
        condition: "restrained",
        effects: ["speed-zero"],
        modifiers: [offGuard],
        attacksPerTurn: 0,
        endsWhenSourceDown: true,
      });
      // unconscious: cannot act, -4 status to AC, Perception and Reflex, off-guard, falls prone; damage or
      // healing wakes them
      assert.deepEqual(cond("unconscious"), {
        condition: "unconscious",
        effects: ["cannot-act"],
        modifiers: [
          { to: "defense", flat: -4, kind: "status" },
          offGuard,
          { to: "checks", skills: ["perception"], flat: -4, kind: "status" },
          { to: "saves", saves: ["reflex"], flat: -4, kind: "status" },
        ],
        alsoApplies: ["prone"],
        endsWhen: ["damaged", "healed"],
      });
      // paralyzed: cannot act, off-guard
      assert.deepEqual(cond("paralyzed"), { condition: "paralyzed", effects: ["cannot-act"], modifiers: [offGuard] });
      // slowed X: X fewer actions as each turn starts
      assert.deepEqual(cond("slowed"), {
        condition: "slowed",
        value: { max: 3 },
        budgets: [{ budget: "actions", perValue: -1 }],
      });
      // fleeing: the turn holds only getting away from the source. "escape" takes effect once Escape is a `from`
      // contest; Escape is rolled against the target's own DC, which `from` refuses, so it isn't offered yet
      assert.deepEqual(cond("fleeing"), {
        condition: "fleeing",
        behavior: { only: ["move", "escape"], moves: "away" },
      });
      // blinded, dazzled and quickened are not run: they need flat checks or a per-source extra action
      for (const id of ["blinded", "dazzled", "quickened"]) assert.equal(cond(id), undefined);
      // the Game Master reads what each condition does, the parts the fight leaves to them included
      assert.match(gmReference, /Conditions\. /u);
      for (const words of [
        /Frightened X: -X status/u,
        /retching/u,
        /DC 5 flat check/u,
        /full night's rest lowers drained by 1/u,
        /blinded, dazzled, confused, controlled, stunned/u,
        /encumbered/u,
        /Strength damage of a Strike rolled with Dexterity/u,
        /immobilized's ban on Standing, Stepping and Crawling/u,
      ]) {
        assert.match(gmReference, words);
      }
    }
    // ── contests: grapple, trip, demoralize and the rest ──
    {
      // the checks a contest reads are the sheet's own skill modifiers
      assert.deepEqual(c.checks, [
        { id: "athletics", label: "Athletics", value: { skillMod: "athletics" } },
        { id: "acrobatics", label: "Acrobatics", value: { skillMod: "acrobatics" } },
        { id: "intimidation", label: "Intimidation", value: { skillMod: "intimidation" } },
        { id: "medicine", label: "Medicine", value: { skillMod: "medicine" } },
      ]);
      for (const check of c.checks)
        assert.ok(
          definition.sheet.skills.some((skill) => skill.id === check.id),
          check.id,
        );
      const k = (id) => c.contests.find((x) => x.id === id);
      assert.deepEqual(
        c.contests.map((x) => x.id),
        ["grapple", "shove", "trip", "escape", "demoralize", "first_aid"],
      );
      const athleticsVs = (save) => ({ attacker: { checks: ["athletics"] }, defenderDc: { save } });
      const proneOnActor = { appliesToActor: [{ condition: "prone" }] };
      // grapple: Athletics against Fortitude DC; grabbed on a success, restrained on a critical one, each
      // until the end of the target's next turn; a critical failure lands the grappler prone
      assert.deepEqual(k("grapple"), {
        id: "grapple",
        label: "Grapple",
        budget: "actions",
        strike: true,
        ...athleticsVs("fortitude"),
        onWin: { applies: [{ condition: "grabbed", rounds: 1 }] },
        onCriticalWin: {
          applies: [
            { condition: "grabbed", rounds: 1 },
            { condition: "restrained", rounds: 1 },
          ],
        },
        onCriticalLoss: proneOnActor,
      });
      // shove: Athletics against Fortitude DC; 5 feet away, 10 on a critical success
      assert.deepEqual(k("shove"), {
        id: "shove",
        label: "Shove",
        budget: "actions",
        strike: true,
        ...athleticsVs("fortitude"),
        onWin: { push: 5 },
        onCriticalWin: { push: 10 },
        onCriticalLoss: proneOnActor,
      });
      // trip: Athletics against Reflex DC; prone, and 1d6 bludgeoning too on a critical success
      assert.deepEqual(k("trip"), {
        id: "trip",
        label: "Trip",
        budget: "actions",
        strike: true,
        ...athleticsVs("reflex"),
        onWin: { applies: [{ condition: "prone" }] },
        onCriticalWin: { applies: [{ condition: "prone" }], damage: { dice: "1d6", type: "bludgeoning" } },
        onCriticalLoss: proneOnActor,
      });
      // escape: the better of Athletics and Acrobatics against the Athletics DC of the one picked, only
      // while grabbed; it ends grabbed and restrained. It takes no strike's place, so a restrained
      // character (no attacks) can still try it
      assert.deepEqual(k("escape"), {
        id: "escape",
        label: "Escape",
        budget: "actions",
        attacker: { checks: ["athletics", "acrobatics"] },
        defenderDc: { check: "athletics" },
        actorHolds: ["grabbed"],
        onWin: {
          ends: [
            { condition: "grabbed", on: "actor" },
            { condition: "restrained", on: "actor" },
          ],
        },
      });
      // demoralize: Intimidation against Will DC, within 30 feet; frightened 1, frightened 2 on a critical
      assert.deepEqual(k("demoralize"), {
        id: "demoralize",
        label: "Demoralize",
        budget: "actions",
        reach: 30,
        attacker: { checks: ["intimidation"] },
        defenderDc: { save: "will" },
        onWin: { applies: [{ condition: "frightened", value: 1 }] },
        onCriticalWin: { applies: [{ condition: "frightened", value: 2 }] },
      });
      // the attack-trait maneuvers count toward the multiple attack penalty; the rest do not
      for (const id of ["grapple", "shove", "trip"]) assert.equal(k(id).strike, true, id);
      for (const id of ["escape", "demoralize"]) assert.notEqual(k(id).strike, true, id);
      // the restrained cap on attacks blocks every strike contest but never Escape
      assert.equal(c.conditions.find((x) => x.condition === "restrained").attacksPerTurn, 0);
      // a critical success makes restrained ride with grabbed, so Escape, offered while grabbed, frees both
      assert.ok(k("grapple").onCriticalWin.applies.some((x) => x.condition === "grabbed"));
      // Disarm and Feint are not run: no result of either fits what a contest can hold
      for (const id of ["disarm", "feint"]) assert.equal(k(id), undefined, id);
      // every condition a contest names is one the fight runs
      const runs = new Set(c.conditions.map((x) => x.condition));
      for (const contest of c.contests) {
        const named = [
          ...[contest.onWin, contest.onCriticalWin].flatMap((result) => [
            ...(result?.applies ?? []),
            ...(result?.ends ?? []),
          ]),
          ...(contest.onCriticalLoss?.appliesToActor ?? []),
        ];
        for (const entry of named) assert.ok(runs.has(entry.condition), `${contest.id}: ${entry.condition}`);
      }
      // the Game Master reads what the contests leave to them
      assert.match(gmReference, /Contests\. /u);
      for (const words of [
        /free hand/u,
        /one size larger/u,
        /Disarm and Feint are not run/u,
        /same character again for 10 minutes/u,
        /Stride 5 feet/u,
        /already holds lets it go/u,
        // a fight overwrites a sheet change, so the Game Master can't end a hold mid-fight
        /cannot take the hold off/u,
        // Escape isn't a strike, so the fight neither applies nor counts its multiple attack penalty
        /which the fight does not, so account for that yourself/u,
        // Escape is offered only to a grabbed character
        /put grabbed on with it/u,
      ]) {
        assert.match(gmReference, words);
      }
    }
    // the Game Master is told how to write an invented opponent the threat scale holds faithfully: each Strike its
    // own one-action action (a sequence is summed and cut to one Strike's cap), and saves near its level's (the
    // clamp holds AC, to-hit, checks and save DCs, never the saves that Grapple, Shove, Trip and Demoralize read)
    assert.match(gmReference, /Opponents\. /u);
    for (const words of [
      /its own one-action action/u,
      /never as a sequence/u,
      /does not hold an opponent's saves/u,
      // Escape reads the holder's Athletics DC, which counts 0 on an opponent written without it
      /Athletics modifier as well/u,
    ]) {
      assert.match(gmReference, words);
    }
    // the threat scale: one tier a creature level from −1 to 24, off the creature-building tables
    {
      const t = c.threat;
      const rows = (await source("threat")).tiers;
      assert.equal(t.tiers.length, 26);
      assert.deepEqual(t.wildLevels, [1, 20]);
      assert.equal(t.budget, undefined);
      assert.deepEqual(
        t.tiers.map((tier) => [tier.id, tier.label]),
        Array.from({ length: 26 }, (_, i) => [
          i === 0 ? "level_m1" : `level_${i - 1}`,
          `Level ${i === 0 ? "−1" : i - 1}`,
        ]),
      );
      t.tiers.forEach((tier, i) => {
        const { level, ...row } = rows[i];
        const { id: _id, label: _label, ...numbers } = tier;
        assert.equal(level, i - 1);
        assert.deepEqual(numbers, row);
      });
      for (const read of [
        (tier) => tier.defense,
        (tier) => tier.toHit,
        (tier) => tier.saveDifficulty,
        (tier) => tier.health[1],
        (tier) => tier.damagePerRound[1],
      ]) {
        t.tiers.forEach((tier, i) => i === 0 || assert.ok(read(tier) >= read(t.tiers[i - 1]), `${tier.id} falls`));
      }
      // spot checks against GM Core's tables
      const at = (id) => t.tiers.find((tier) => tier.id === id);
      assert.deepEqual(at("level_m1"), {
        id: "level_m1",
        label: "Level −1",
        health: [5, 9],
        defense: 15,
        toHit: 8,
        damagePerRound: [3, 4],
        saveDifficulty: 16,
      });
      assert.deepEqual(at("level_1").health, [14, 26]);
      assert.deepEqual([at("level_10").defense, at("level_10").toHit, at("level_10").saveDifficulty], [30, 23, 29]);
      assert.deepEqual(at("level_24").health, [367, 633]);
      // Strike Damage: moderate 2d10+11 (22) to extreme 2d12+20 (33) at level 10; 4d10+22 (44) to 4d12+42 (68) at 24
      assert.deepEqual(at("level_10").damagePerRound, [22, 33]);
      assert.deepEqual(at("level_24").damagePerRound, [44, 68]);
    }
    assert.equal(definition.coverage.combat, true);
    // the Engine holds the coverage summary to 400 characters
    assert.ok(definition.coverage.summary.length <= 400, `${definition.coverage.summary.length} characters`);
  }

  // ── class features in fights: shields ──
  {
    const combat = definition.combat;
    // the features list is a combat ability source an invented opponent never gets
    assert.deepEqual(
      combat.abilities.find((each) => each.list === "features"),
      { list: "features", budget: "actions", invented: false },
    );
    // the three conditions are the fight's, not the sheet's to pick
    const conditionOf = (id) => combat.conditions.find((each) => each.condition === id);
    for (const [id, flat] of [
      ["shield_raised", 2],
      ["shield_raised_buckler", 1],
    ])
      assert.deepEqual(conditionOf(id).modifiers, [{ to: "defense", flat, kind: "circumstance" }], id);
    // the same kind as the Shield cantrip, so none of them stacks with another
    assert.equal(conditionOf("shielded").modifiers[0].kind, "circumstance");
    assert.deepEqual(conditionOf("shield_block").modifiers[0].onTypes, ["bludgeoning", "piercing", "slashing"]);
    assert.equal(conditionOf("shield_block").modifiers[0].add.itemStat.stat, "hardness");
    for (const id of ["shield_raised", "shield_raised_buckler", "shield_block"])
      assert.equal(sheet.live.conditions.find((each) => each.id === id).pickable, false, `${id} is picked by hand`);

    // every shield can be raised, for the condition its bonus names and only while it is in hand; nothing else can
    for (const entry of entriesOf("armor")) {
      const raised =
        entry.item.category === "shield"
          ? {
              condition: entry.item.stats.shield_bonus === 1 ? "shield_raised_buckler" : "shield_raised",
              duration: { rounds: 1, at: "turn-start" },
              whileItemWorn: true,
            }
          : undefined;
      assert.deepEqual(
        entry.item.use,
        raised && { label: "Raise a Shield", kind: "buff", targets: "self", budget: "actions", applies: [raised] },
        entry.id,
      );
    }
    assert.equal(entriesOf("armor").filter((each) => each.item.use).length, 4);

    // Shield Block and Reactive Shield: the feats' own mechanics
    assert.deepEqual(entryOf("feats", "shield-block").mechanics, {
      kind: "buff",
      targets: "self",
      budget: "reaction",
      userHolds: ["shield_raised", "shield_raised_buckler"],
      reaction: { on: "hit" },
      applies: [{ condition: "shield_block", duration: { rounds: 1 }, endsAfter: "attacked" }],
    });
    const reactive = entryOf("feats", "reactive-shield").mechanics;
    assert.equal(reactive.budget, "reaction");
    assert.deepEqual(reactive.reaction, { on: "hit", blow: "melee" });
    assert.deepEqual(reactive.applies, [{ condition: "shield_raised", duration: { rounds: 1, at: "turn-start" } }]);
    // two forms, each usable with its own kind of shield: +2 for a shield with that bonus, +1 for a buckler
    const shieldBonus = { stat: "shield_bonus", from: "worn", pick: "max", slot: "hands", default: 0 };
    assert.deepEqual(reactive.usableWhen, { value: { itemStat: shieldBonus }, atLeast: 2 });
    assert.deepEqual(entryOf("feats", "reactive-shield").variants, ["reactive-shield-buckler"]);
    const buckler = entryOf("feats", "reactive-shield-buckler");
    assert.equal(buckler.variantOf, "reactive-shield");
    assert.deepEqual(buckler.mechanics.usableWhen, { value: { itemStat: shieldBonus }, atLeast: 1, atMost: 1 });
    assert.deepEqual(buckler.mechanics.applies, [
      { condition: "shield_raised_buckler", duration: { rounds: 1, at: "turn-start" } },
    ]);
    assert.deepEqual(
      { ...buckler.mechanics, usableWhen: undefined, applies: undefined },
      {
        ...reactive,
        usableWhen: undefined,
        applies: undefined,
      },
    );
    // a variant is used from its parent's row, never offered on its own
    assert.ok(
      !make({ fields: { level: 3 }, picks: { ancestry: ["human"], class: ["fighter"] } }).offers.class_feats.includes(
        "reactive-shield-buckler",
      ),
    );

    // featureMechanics: one feature a fight key, and an unknown key stops the build
    assert.deepEqual(featureMechanics({ shieldBlock: true }, "x"), entryOf("feats", "shield-block").mechanics);
    assert.throws(() => featureMechanics({ nothing: true }, "feats/x entry y"), /feats\/x entry y.*"nothing"/u);
    assert.throws(() => featureMechanics({}, "x"), /x/u);
    assert.throws(() => featureMechanics({ shieldBlock: true, reactiveShield: true }, "x"), /x/u);
    assert.throws(() => featureMechanics({ shieldBlock: false }, "x"), /x/u);

    // a shield bonus no condition gives stops the build
    {
      const odd = await mkdtemp(join(temp, "odd-shield-"));
      await cp(sourceDir, odd, { recursive: true });
      const path = join(odd, "items", "armor.json");
      const armor = JSON.parse(await readFile(path, "utf8"));
      armor.find((each) => each.id === "buckler").stats.shield_bonus = 3;
      await writeFile(path, JSON.stringify(armor));
      await assert.rejects(
        () => buildPackage({ sourceDir: odd, packageRoot: join(temp, "odd-shield-out") }),
        /buckler.*shield_bonus 3/u,
      );
    }

    // the fighter and the druid are granted the feat as the warpriest is, and no longer carry a row of their own
    for (const id of ["fighter", "druid"]) {
      const entry = entryOf("classes", id);
      assert.deepEqual(entry.grants.entries.add, [{ catalog: "feats", ids: ["shield-block"] }], id);
      assert.equal(entry.grants.sets.feat_shield_block, 1, id);
      assert.ok(!JSON.stringify(entry.rows).includes("Shield Block"), `${id} keeps its own text`);
    }
    assert.equal(entryOf("classes", "cleric").grants.entries, undefined);
    const heldRows = (made) =>
      made.build.rows.filter((row) => row.list === "features" && row.values.name === "Shield Block");
    const newHero = (cls, advancement = []) =>
      make({
        fields: { level: 3 },
        picks: { ancestry: ["human"], class: [cls], advancement },
        trainedChoices: { "advancement/cleric-01-note-skill/cleric_note_skill": ["diplomacy"] },
      });
    for (const [cls, advancement] of [
      ["fighter", []],
      ["druid", []],
      ["cleric", ["cleric-01-doctrine-warpriest"]],
    ]) {
      const made = newHero(cls, advancement);
      assert.equal(heldRows(made).length, 1, `${cls} has one Shield Block row`);
      assert.equal(made.build.fields.feat_shield_block, 1, cls);
      // it is already held, so the general feat step does not offer it again
      assert.ok(!made.offers.general_feats.includes("shield-block"), `${cls} is offered Shield Block again`);
    }
    const cloistered = newHero("cleric", ["cleric-01-doctrine-cloistered"]);
    assert.equal(heldRows(cloistered).length, 0);
    assert.ok(cloistered.offers.general_feats.includes("shield-block"));
    assert.ok(newHero("wizard").offers.general_feats.includes("shield-block"));
    // with no class picked yet, nobody gives it, so it is offered
    assert.ok(
      make({ fields: { level: 3 }, picks: { ancestry: ["human"] } }).offers.general_feats.includes("shield-block"),
    );
  }

  // ── class features in fights: Reactive Strike, Hunt Prey and Precision ──
  {
    const combat = definition.combat;
    const conditionOf = (id) => combat.conditions.find((each) => each.condition === id);
    // Reactive Strike: a budget nobody has until its condition gives one, which is also the opportunity budget; it and
    // the one reaction are spent together
    assert.deepEqual(
      combat.economy.budgets.find((each) => each.id === "reactive_strike"),
      { id: "reactive_strike", label: "Reactive Strike", per: "turn", count: 0 },
    );
    assert.deepEqual(combat.opportunity, { budget: "reactive_strike" });
    assert.deepEqual(conditionOf("reactive_strike").budgets, [{ budget: "reactive_strike", flat: 1 }]);
    assert.deepEqual(conditionOf("reactive_strike").exclusive, ["reactive_strike", "reaction"]);
    // the prey, and one 1d8 for each of Precision's three dice, each once a turn and only on the prey
    // one mark for each ranger: a new prey ends only that ranger's own old one, and the number lets two marks hold
    const { $comment: _why, ...hunted } = conditionOf("hunted");
    assert.deepEqual(hunted, { condition: "hunted", value: { max: 1 }, onePerSource: true });
    for (const id of ["precision_1", "precision_2", "precision_3"])
      assert.deepEqual(
        conditionOf(id).modifiers,
        [{ to: "damage", dice: "1d8", targetHoldsFromSelf: ["hunted"], oncePer: "own-turn" }],
        id,
      );
    for (const id of ["reactive_strike", "hunted", "precision_1", "precision_2", "precision_3"])
      assert.equal(sheet.live.conditions.find((each) => each.id === id).pickable, false, `${id} is picked by hand`);
    // the levels past 10 and past 18, hidden on the sheet
    for (const [id, past] of [
      ["precision_from_11", -10],
      ["precision_from_19", -18],
    ]) {
      const derived = sheet.derived.find((each) => each.id === id);
      assert.deepEqual(derived.of, [{ field: "level" }, { const: past }], id);
      assert.deepEqual(derived.hideWhen, { field: "key_ability", in: ["str", "dex", "con", "int", "wis", "cha"] }, id);
      for (const [level, expected] of [
        [1, 1 + past],
        [11, 11 + past],
        [19, 19 + past],
      ])
        assert.equal(
          evaluateSheet(definition, { level, abilities: {}, ranks: {}, fields: { level } }).derived.get(id),
          expected,
        );
    }
    // Reactive Strike goes on the fighter alone, Hunt Prey on the ranger alone, Precision on its edge alone
    assert.deepEqual(entryOf("classes", "fighter").mechanics, { kind: "utility", keepsOn: ["reactive_strike"] });
    assert.deepEqual(entryOf("classes", "ranger").mechanics, {
      kind: "debuff",
      targets: "enemy",
      range: 1000,
      budget: "actions",
      applies: [{ condition: "hunted", duration: "until-dispelled" }],
    });
    assert.deepEqual(entryOf("advancement", "ranger-01-edge-precision").mechanics, {
      kind: "utility",
      keepsOn: [
        "precision_1",
        { condition: "precision_2", when: { derived: "precision_from_11" } },
        { condition: "precision_3", when: { derived: "precision_from_19" } },
      ],
    });
    // the rows a sheet already holds name these entries
    const rowOf = (entry, name) => entry.rows.filter((row) => row.values.name === name);
    assert.equal(rowOf(entryOf("classes", "fighter"), "Reactive Strike").length, 1);
    assert.equal(rowOf(entryOf("classes", "ranger"), "Hunt Prey").length, 1);
    assert.equal(rowOf(entryOf("advancement", "ranger-01-edge-precision"), "Hunter's edge: Precision").length, 1);
    // a new fighter and ranger hold those rows once
    const rowsOf = (made, name) => made.build.rows.filter((row) => row.list === "features" && row.values.name === name);
    assert.equal(
      rowsOf(make({ fields: { level: 3 }, picks: { ancestry: ["human"], class: ["fighter"] } }), "Reactive Strike")
        .length,
      1,
    );
    const ranger = make({
      fields: { level: 3 },
      picks: { ancestry: ["human"], class: ["ranger"], advancement: ["ranger-01-edge-precision"] },
    });
    assert.equal(rowsOf(ranger, "Hunt Prey").length, 1);
    assert.equal(rowsOf(ranger, "Hunter's edge: Precision").length, 1);

    // featureMechanics takes the three new keys, and the keys stay one to a fight
    for (const [key, entry] of [
      ["reactiveStrike", entryOf("classes", "fighter")],
      ["huntPrey", entryOf("classes", "ranger")],
      ["precisionEdge", entryOf("advancement", "ranger-01-edge-precision")],
    ])
      assert.deepEqual(featureMechanics({ [key]: true }, "x"), entry.mechanics, key);
    assert.throws(() => featureMechanics({ huntPrey: true, precisionEdge: true }, "x"), /x/u);

    // a class source or a subclass pick with a fight key the generator doesn't know stops the build
    const bad = (change) => async () => {
      const odd = await mkdtemp(join(temp, "odd-fight-"));
      await cp(sourceDir, odd, { recursive: true });
      const path = join(odd, "classes.json");
      const classes = JSON.parse(await readFile(path, "utf8"));
      change(classes);
      await writeFile(path, JSON.stringify(classes));
      await buildPackage({ sourceDir: odd, packageRoot: join(temp, "odd-fight-out") });
    };
    await assert.rejects(
      bad((classes) => (classes.entries.find((each) => each.id === "fighter").fight = { nothing: true })),
      /fighter.*"nothing"/u,
    );
    await assert.rejects(
      bad((classes) => (classes.entries.find((each) => each.id === "ranger").edges[0].fight = { nothing: true })),
      /ranger.*flurry.*"nothing"/u,
    );
  }

  // ── class features in fights: Nimble Dodge and Courageous Anthem ──
  {
    const combat = definition.combat;
    const conditionOf = (id) => combat.conditions.find((each) => each.condition === id);
    // +2 to AC against one attack; +1 to attack and damage rolls of every kind. Neither is picked by hand.
    assert.deepEqual(conditionOf("nimble_dodge").modifiers, [{ to: "defense", flat: 2, kind: "circumstance" }]);
    assert.deepEqual(conditionOf("courageous_anthem").modifiers, [
      { to: "attacks", flat: 1, kind: "status" },
      { to: "damage", flat: 1, kind: "status" },
    ]);
    for (const id of ["nimble_dodge", "courageous_anthem"])
      assert.equal(sheet.live.conditions.find((each) => each.id === id).pickable, false, `${id} is picked by hand`);
    // Nimble Dodge reacts before the roll, to an attack it sees, and lasts that attack
    assert.deepEqual(entryOf("feats", "nimble-dodge").mechanics, {
      kind: "buff",
      targets: "self",
      budget: "reaction",
      reaction: {
        on: "aimed",
        blow: "melee",
        seesSource: true,
        also: [{ on: "aimed", blow: "ranged", seesSource: true }],
      },
      applies: [{ condition: "nimble_dodge", duration: { rounds: 1 }, endsAfter: "attacked" }],
    });
    assert.deepEqual(featureMechanics({ nimbleDodge: true }, "x"), entryOf("feats", "nimble-dodge").mechanics);
    // it answers an attack roll, melee or ranged, never an effect that only targets: "aimed" alone would open for
    // a Reflex save, so the blow kind narrows both moments
    const dodge = entryOf("feats", "nimble-dodge").mechanics.reaction;
    assert.ok(dodge.blow && dodge.also.length === 1 && dodge.also[0].blow && dodge.blow !== dodge.also[0].blow);
    // the trigger is worded in the package's own words
    assert.ok(!/targets you with an attack/u.test(entryOf("feats", "nimble-dodge").rows[0].values.text));
    // Nimble Roll keeps its text: its Reflex-save use and its Stride are the Game Master's
    assert.equal(entryOf("feats", "nimble-roll").mechanics, undefined);
    // the anthem: one action, no Focus Point, a picked list of six (the bard and five allies) within 60 feet, over at
    // the start of the bard's next turn. A spell with a cost or an area would not be this one.
    assert.deepEqual(entryOf("spells", "courageous-anthem").mechanics, {
      kind: "buff",
      actions: 1,
      range: 60,
      targets: "ally",
      targetCount: 6,
      applies: [{ condition: "courageous_anthem", duration: { rounds: 1, at: "turn-start", of: "source" } }],
      targetTypes: { not: { tags: ["mindless"] } },
    });
    // Rallying Anthem is the same kind of spell for AC and saves and resistance, which the fight can't give
    assert.equal(entryOf("spells", "rallying-anthem").mechanics, undefined);
    // a sheet made before 0.8.0 names the same entries: the rows' names, and a bard's row already ticked Prepared
    assert.equal(entryOf("feats", "nimble-dodge").rows.filter((row) => row.values.name === "Nimble Dodge").length, 1);
    const anthemRows = entryOf("spells", "courageous-anthem").rows;
    assert.deepEqual(
      anthemRows.map((row) => [row.list, row.values.name, row.values.prepared]),
      [["spells", "Courageous Anthem", true]],
    );
    // the modelling notes say what stays with the Game Master
    const note = await readFile(join(committedRoot, "MODELING.md"), "utf8");
    assert.match(note, /Courageous Anthem[\s\S]*saves against fear/u);
    assert.match(note, /pick\s+themself among the six/u);
    assert.match(note, /adds the anthem's damage\s+only to attacks that hit/u);
    assert.match(note, /A new prey ends that ranger's old mark/u);
    assert.match(note, /Nimble Dodge[\s\S]*encumbered/u);
    const { gmReference } = definition;
    assert.match(gmReference, /Shields and class features\. /u);
    assert.match(gmReference, /Give every attack a damage type/u);
    assert.match(gmReference, /the damage a shield takes when it blocks/u);
    assert.match(gmReference, /holding two shields/u);
    assert.match(note, /the better Hardness of the two/u);
    assert.match(gmReference, /manipulate action, a ranged attack/u);
    assert.match(gmReference, /Courageous Anthem's[^.]*no attack roll/u);
    assert.match(gmReference, /The anthem's menu takes six/u);
    assert.ok(!/naming a new prey/u.test(gmReference));

    // `boost` on a spell's fight: checked like its neighbours, and a bad one stops the build
    const conditionIds = new Set(combat.conditions.map((each) => each.condition));
    const creatureTags = new Set((combat.creatureTypes?.tags ?? []).map((each) => each.id));
    const spell = (fight, change = {}) => ({
      id: "x",
      label: "X",
      kind: "focus",
      rank: 0,
      traits: [],
      text: "X.",
      grantedBy: { feat: "x" },
      fight,
      ...change,
    });
    const good = {
      actions: 1,
      range: 60,
      boost: { condition: "courageous_anthem", allies: 6 },
      duration: { rounds: 1, at: "turn-start", of: "caster" },
    };
    const check = (fight, change) => checkSpellFight("fixture", spell(fight, change), conditionIds, creatureTags);
    assert.doesNotThrow(() => check(good));
    assert.doesNotThrow(() => check(good, { kind: "cantrip", grantedBy: undefined, traditions: ["occult"] }));
    assert.throws(() => check({ ...good, boost: { condition: "nothing", allies: 6 } }), /boost.*condition/u);
    assert.throws(() => check({ ...good, boost: { condition: "courageous_anthem", allies: 1 } }), /boost.*allies/u);
    assert.throws(() => check({ ...good, boost: { condition: "courageous_anthem", allies: 6, flat: 1 } }), /boost/u);
    assert.throws(() => check({ ...good, boost: "courageous_anthem" }), /boost/u);
    const { range: _range, ...unranged } = good;
    assert.throws(() => check(unranged), /boost.*range/u);
    const { duration: _duration, ...endless } = good;
    assert.throws(() => check(endless), /boost.*duration/u);
    assert.throws(() => check({ ...good, actions: [1, 2] }), /boost/u);
    assert.throws(() => check(good, { rank: 1 }), /boost.*cantrip/u);
    for (const extra of [
      { area: { shape: "emanation", size: 60 } },
      { targets: 2 },
      { damage: [{ dice: "1d6", type: "fire" }] },
      { save: { save: "will", basic: false } },
      { refuse: "buff" },
    ])
      assert.throws(() => check({ ...good, ...extra }), /boost|refuses/u, JSON.stringify(extra));
    // a mental boost passes over the mindless, as any mental spell does, and one without the trait doesn't
    const anthemMechanics = entryOf("spells", "courageous-anthem").mechanics;
    assert.deepEqual(spellMechanics(spell(good, { traits: ["mental"] })).mechanics, anthemMechanics);
    const { targetTypes: _mindless, ...anyAlly } = anthemMechanics;
    assert.deepEqual(spellMechanics(spell(good)).mechanics, anyAlly);
  }

  // field budget: the Engine allows 240; the real feat flags come with the class feats
  const fieldCount = definition.sheet.fields.length;
  console.log(`2e Remaster (ORC) fields: ${fieldCount} of 240`);
  assert.ok(fieldCount <= 240, `${fieldCount} fields, over the limit of 240`);

  // the package asks for the Capability API its keys need: takesAll (1.766), unansweredAtDefault (1.788), items (1.791),
  // condition values and kinds (1.860), contests against the target's own DC (1.862), the threat scale's wildLevels
  // (1.863), walking that costs an action (1.864), and a spell list closed to invented opponents and extra
  // targets every few ranks (1.874), dying as a value (1.875), and First Aid, hero point rescue, Stabilize and wounded
  // spared (1.876)
  const manifest = JSON.parse(await readFile(join(committedRoot, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.capabilityApi, { major: 1, minor: 876 });
  assert.equal(manifest.engine.min, "2.5.2");
  // the Engine refuses a changed ruleset under a version it already holds, so each release raises it
  // (the first release shipped version 1); the sheet layout is at 3: the first migration ticks a sheet's old focus
  // rows Prepared and marks every old spell row as not from a bard's repertoire, and the second renames a fighter's old
  // Shield Block text row, which would share its name with the feat's row and leave the fight offering neither
  assert.equal(definition.version, 9);
  assert.equal(definition.sheet.version, 3);
  assert.deepEqual(
    definition.sheet.migrations.map(({ from, steps }) => [from, steps.map((step) => step.setColumn)]),
    [
      [
        1,
        [
          { list: "spells", where: { kind: ["focus"] }, column: "prepared", to: true },
          { list: "spells", where: { kind: ["cantrip", "spell", "focus", "ritual"] }, column: "repertoire", to: false },
        ],
      ],
      [
        2,
        [
          {
            list: "features",
            where: { name: ["Shield Block"], source: ["class"] },
            column: "name",
            to: "Shield Block (class text)",
          },
        ],
      ],
    ],
  );
  // no row a catalog writes today is one that migration would rename
  for (const { id } of definition.catalogs)
    for (const entry of entriesOf(id))
      for (const row of entry.rows ?? [])
        assert.ok(!(row.values?.name === "Shield Block" && row.values.source === "class"), `${id}/${entry.id}`);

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
