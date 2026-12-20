// Builds the 2e Remaster (ORC) ruleset package's data files from plain JSON sources in
// scripts/ruleset-2e-remaster-orc-source/ (see the README there):
//
//   packages/ruleset-2e-remaster-orc/ruleset.json
//   packages/ruleset-2e-remaster-orc/catalogs/<id>.json   (one per source file that has entries; the feats and
//                                                          spells catalogs come from feats/*.json and spells/*.json,
//                                                          the weapons, armor and gear item catalogs from items/*.json)
//
// rules.json's items block gets the class kits of items/kits.json as its startingGear (see Items, below).
//
// The manifest, artifact and catalog entry are not written here: `npm run build:rulesets` derives
// them from these files. The build is deterministic, so a rebuild leaves the tree byte-identical.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import prettier from "prettier";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultSourceDir = join(repoRoot, "scripts", "ruleset-2e-remaster-orc-source");
const defaultPackageRoot = join(repoRoot, "packages", "ruleset-2e-remaster-orc");

// The ruleset file takes at most 12 catalogs, and its own size limit is 512 KB.
const MAX_CATALOGS = 12;
const MAX_RULESET_BYTES = 524288;

// Source files that become catalogs, in the order the ruleset lists them.
// advancement.json holds only its catalog and the level rules: its entries come from classes.json. feats.json
// holds only its catalog: its entries come from feats/*.json, and the feats catalog is written even when empty,
// because the feat steps read it. spells.json likewise: its entries come from spells/*.json, and the Spells step
// reads it.
const CATALOG_SOURCES = ["ancestries", "heritages", "backgrounds", "classes", "advancement", "feats", "spells"];

// Names that are Paizo Reserved Material (or the publisher's own setting words) and may not appear in
// anything this package ships: the setting, its capital, and the core deities. Whole words, any case.
// The source README points here; extend this list, not the README.
export const RESERVED_NAMES = Object.freeze(
  [
    "pathfinder",
    "golarion",
    "absalom",
    "abadar",
    "asmodeus",
    "calistria",
    "cayden cailean",
    "desna",
    "erastil",
    "gorum",
    "gozreh",
    "iomedae",
    "irori",
    "lamashtu",
    "nethys",
    "norgorber",
    "pharasma",
    "rovagug",
    "sarenrae",
    "shelyn",
    "torag",
    "urgathoa",
    "zon-kuthon",
    // Met while writing the catalogs: setting planes, places, peoples and region-named languages.
    "first world",
    "magnimar",
    "drathnelar",
    "sakvroth",
    "wildsong",
    "taldane",
    "kelish",
    "osiriani",
    "mwangi",
    "varisian",
    "vudrani",
    "hallit",
    // Coined language names, replaced by plain ones (Giant, Hyena-folk, Earth tongue).
    "jotun",
    "kholo",
    "petran",
    "pyric",
    "thalassic",
    "muan",
    "sussuran",
  ].map((name) => new RegExp(`\\b${name.replace(/[-\s]/gu, "[-\\s]")}\\b`, "iu")),
);

// The ORC attribution the package must ship, word for word. It names the books by their full titles,
// so it is the one text allowed to hold a reserved name. rules.json's license.attribution is "$orcAttribution",
// which the build replaces with this, and the manifest description quotes it whole (the regression checks).
export const ORC_ATTRIBUTION =
  "This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations. All warranties are disclaimed as set forth therein. This product is based on the following Licensed Material: Pathfinder Player Core, © 2023 Paizo Inc., Designed by Logan Bonner, Jason Bulmahn, Stephen Radney-MacFarland, and Mark Seifter; Pathfinder GM Core, © 2023 Paizo Inc., Designed by Logan Bonner and Mark Seifter. Not affiliated with or endorsed by Paizo Inc.";

// The ORC Reserved Material notice the installed copy carries after the attribution (the repo's LICENSE-ORC.md
// has the same facts); the regression pins the two together.
export const ORC_RESERVED_NOTICE =
  "Reserved Material in this product includes the names and logos of Marinara Engine and Marinara-Agents, this package's store icon, banner and catalog cover, and all elements designated as Reserved Material under the ORC License. This product designates no Reserved Material as Licensed Material.";

/** Throws, naming `where`, when `text` holds a reserved name outside an exact copy of ORC_ATTRIBUTION. */
export function assertNoReservedNames(text, where) {
  const scanned = text.split(ORC_ATTRIBUTION).join(" ");
  for (const pattern of RESERVED_NAMES) {
    const match = pattern.exec(scanned);
    if (match) throw new Error(`Reserved name "${match[0]}" in ${where}`);
  }
}

function assertStringsClean(value, where) {
  if (typeof value === "string") assertNoReservedNames(value, where);
  else if (Array.isArray(value)) value.forEach((item, index) => assertStringsClean(item, `${where}[${index}]`));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      assertNoReservedNames(key, `${where} (key)`);
      assertStringsClean(item, `${where}.${key}`);
    }
  }
}

// ── Catalog entries from source data ──
//
// Each catalog source lists plain facts (hit points, boosts, ranks, the class table), and the functions
// below turn one source entry into the catalog entry the Engine reads: its picker summary, its filters,
// what a guided-builder pick grants, and the rows it writes. The source keeps facts the catalog format
// cannot hold (a class's level table), for the guided builder to read; nothing here copies them out.

const ATTRIBUTE_NAMES = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};
const RANKS = ["untrained", "trained", "expert", "master", "legendary"];
const SUMMARY_MAX = 300;
const ROWS_MAX = 6;

const capitalise = (word) => word[0].toUpperCase() + word.slice(1);
const attribute = (id) => {
  if (!ATTRIBUTE_NAMES[id]) throw new Error(`Unknown attribute "${id}"`);
  return ATTRIBUTE_NAMES[id];
};
/** "a", "a and b", "a, b and c" (or "or"). */
function listWords(words, last = "and") {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;
}
function skillLabel(skillLabels, id) {
  if (!skillLabels.has(id)) throw new Error(`Unknown skill "${id}"`);
  return skillLabels.get(id);
}
// A builder choice id must be unique across every entry of one step, so each carries its entry's id.
const choiceId = (entryId, name) => `${entryId.replace(/-/gu, "_")}_${name}`;
// The sixteen skills a choice may train: every skill but Perception, which only a class trains.
let SKILLS = [];
/** Training in one named skill, as a choice: picking a skill the character already has opens a choice of
 *  another (the rules' replacement), which an outright grant cannot do. */
const fixedSkill = (entryId, skill) => ({
  id: choiceId(entryId, skill),
  what: "skills",
  count: 1,
  from: [skill],
  onDuplicate: "replace",
  replacementFrom: SKILLS,
});
/** A free choice of skills, never Perception; a skill already trained may be replaced when `replace`. */
const skillChoiceOf = (id, count, from = SKILLS, replace = false) => ({
  id,
  what: "skills",
  count,
  from,
  ...(replace ? { onDuplicate: "replace", replacementFrom: SKILLS } : {}),
});
const feature = (source, { name, text }) => ({ list: "features", values: { name, source, text } });

function finish(name, entry) {
  if (entry.summary.length > SUMMARY_MAX) {
    throw new Error(
      `${name}.json entry ${entry.id} has a ${entry.summary.length}-character summary, over ${SUMMARY_MAX}`,
    );
  }
  if (entry.rows && entry.rows.length > ROWS_MAX) {
    throw new Error(`${name}.json entry ${entry.id} writes ${entry.rows.length} rows, over ${ROWS_MAX}`);
  }
  return entry;
}

const SENSES = {
  darkvision: {
    name: "Darkvision",
    text: "Sees normally in dim light and in darkness, though without color in darkness.",
  },
  "low-light": {
    name: "Low-light vision",
    text: "Dim light is as good as bright light to this character, so dim light never conceals a target from them.",
  },
};

function ancestryEntry(source) {
  const { id, label, hp, size, speed, boosts, freeBoosts, flaws = [], languages, extraLanguages, senses } = source;
  const boostWords = [...boosts.map(attribute), ...(freeBoosts === 1 ? ["one free"] : [`${freeBoosts} free`])];
  const summary = [
    `${hp} Hit Points, ${capitalise(size)}, Speed ${speed} feet.`,
    `Boosts: ${listWords(boostWords)}${flaws.length ? `; flaw: ${listWords(flaws.map(attribute))}` : "; no flaw"}${boosts.length || flaws.length ? ", or two free boosts and no flaw" : ""}.`,
    senses ? `${SENSES[senses].name}.` : "",
    `Languages: ${listWords(languages)}.`,
  ]
    .filter(Boolean)
    .join(" ");
  return finish("ancestries", {
    id,
    label,
    summary,
    filters: { size, hp, speed },
    // The boosts are the Ancestry boosts step's: the standard set, or two free boosts and no flaw.
    grants: { sets: { ancestry: label, ancestry_hp: hp, size, speed } },
    rows: [
      ...languages.map((name) => ({ list: "languages", values: { name } })),
      ...(senses ? [feature("ancestry", SENSES[senses])] : []),
      ...(source.features ?? []).map((each) => feature("ancestry", each)),
      feature("ancestry", { name: "More languages", text: extraLanguages }),
    ],
  });
}

function heritageEntry(source, ancestryLabels) {
  const { id, label, ancestries, summary, features, sets, trained } = source;
  const labels = ancestries.map((each) => {
    if (!ancestryLabels.has(each)) throw new Error(`heritages.json entry ${id} names unknown ancestry "${each}"`);
    return ancestryLabels.get(each);
  });
  return finish("heritages", {
    id,
    label,
    summary,
    filters: { ancestries: labels, ancestry_ids: ancestries, kind: source.versatile ? "versatile" : "ancestry" },
    grants: {
      sets: { heritage: label, ...sets },
      ...(trained
        ? {
            trained: {
              tier: "trained",
              ...trained,
              ...(trained.choose ? { choose: trained.choose.map((each) => ({ from: SKILLS, ...each })) } : {}),
            },
          }
        : {}),
    },
    rows: features.map((each) => feature("heritage", each)),
  });
}

function backgroundEntry(source, skillLabels, feats) {
  // skillChoice is a list to pick one from, or "any" with skillText saying which (the patron's skill). With no
  // boosts, boostText says what the two free boosts are for, when the builder cannot hold the rule.
  const { id, label, boosts, boostText, skills = [], skillChoice, skillText, lore, feat } = source;
  // feat is the id of the feats entry the background grants, or { choose: [ids] } for one of several (the option of
  // a feat, or one of two feats). The feat's own row is the one the sheet gets, and a granted entry sets no flag
  // and carries no later steps of its own, so the flags are set here and the later steps are the feats' (below).
  const { add, flags, words: featWords } = feats.grant(id, feat);
  const anySkill = skillChoice === "any";
  const skillWords = skills.map((each) => skillLabel(skillLabels, each));
  if (anySkill) skillWords.push(skillText);
  else if (skillChoice)
    skillWords.push(
      listWords(
        skillChoice.map((each) => skillLabel(skillLabels, each)),
        "or",
      ),
    );
  const summary = [
    boosts
      ? `Boosts: ${attribute(boosts[0])} or ${attribute(boosts[1])}, and one free.`
      : `Boosts: ${boostText ?? "two free"}.`,
    `Trained in ${listWords(skillWords)}. Lore: ${lore}.`,
    `Skill feat: ${featWords}.`,
  ].join(" ");
  const free = { id: choiceId(id, "free"), count: 1, amount: 1 };
  return finish("backgrounds", {
    id,
    label,
    summary,
    filters: {
      skills: [...skills, ...(anySkill ? [] : (skillChoice ?? []))].map((each) => skillLabel(skillLabels, each)),
    },
    grants: {
      abilities: {
        choose: boosts
          ? [
              { id: choiceId(id, "restricted"), count: 1, amount: 1, from: boosts },
              { ...free, excludeChoices: [`background/${choiceId(id, "restricted")}`] },
            ]
          : [{ ...free, count: 2 }],
      },
      trained: {
        tier: "trained",
        choose: [
          ...skills.map((each) => fixedSkill(id, each)),
          ...(skillChoice ? [skillChoiceOf(choiceId(id, "skill"), 1, anySkill ? SKILLS : skillChoice, true)] : []),
        ],
      },
      // a pick among feats is made at the Background feat step, not inside the grant
      ...(add ? { entries: { add: [{ catalog: "feats", ids: [add] }] } } : {}),
      sets: { background: label, ...flags },
    },
    rows: [
      { list: "lore", values: { subject: lore, rank: "trained" } },
      ...(source.features ?? []).map((each) => feature("background", each)),
    ],
  });
}

// Weapon and armor categories in the order a class lists them, and what a training row calls them.
const ATTACKS = {
  simple: "simple weapons",
  martial: "martial weapons",
  advanced: "advanced weapons",
  unarmed: "unarmed attacks",
  favored: "the patron's favored weapon",
};
const DEFENSES = { unarmored: "unarmored defense", light: "light armor", medium: "medium armor", heavy: "heavy armor" };
const ARMOR_TIERS = { light: 1, medium: 2, heavy: 3 };
// The weapon categories with a rank field of their own (weapon_rank_<category>), which Strikes read. The favored
// weapon is one weapon, not a category: it stays a training row.
const WEAPON_RANK_CATEGORIES = ["unarmed", "simple", "martial", "advanced"];
/** The weapon_rank_<category> sets for the categories given a rank. */
const weaponRankSets = (ranks) =>
  Object.fromEntries(
    WEAPON_RANK_CATEGORIES.filter((each) => ranks[each] !== undefined).map((each) => [
      `weapon_rank_${each}`,
      ranks[each],
    ]),
  );

/** The armor_trained and martial_trained fields Armor Proficiency and Weapon Proficiency read, for the
 *  categories a class or doctrine trains: the heaviest armor type, and 1 for martial weapons. */
function trainingSets(categories) {
  const armor = Math.max(0, ...categories.map((each) => ARMOR_TIERS[each] ?? 0));
  return {
    ...(armor ? { armor_trained: armor } : {}),
    ...(categories.includes("martial") ? { martial_trained: 1 } : {}),
  };
}

/** One training row per rank, its categories in the class's order: "Simple weapons, martial weapons and unarmed attacks". */
function trainingRows(ranks, names) {
  const rows = [];
  for (const rank of RANKS.slice(1).reverse()) {
    const held = Object.keys(names).filter((each) => ranks[each] === rank);
    if (held.length)
      rows.push({ list: "training", values: { name: capitalise(listWords(held.map((each) => names[each]))), rank } });
  }
  return rows;
}

function classEntry(source, skillLabels, classFeats, featFlags) {
  const { id, label, keyAbility, hp, perception, saves, skills, attacks, defenses, classDc, spellcasting } = source;
  for (const rank of [
    perception,
    classDc,
    ...Object.values(saves),
    ...Object.values(attacks),
    ...Object.values(defenses),
  ]) {
    if (!RANKS.includes(rank)) throw new Error(`classes.json entry ${id} has an unknown rank "${rank}"`);
  }
  const saveWords = Object.entries(saves).map(([save, rank]) => `${capitalise(save)} ${rank}`);
  const skillWords = [
    ...skills.trained.map((each) => skillLabel(skillLabels, each)),
    ...(skills.choose
      ? [
          listWords(
            skills.choose.map((each) => skillLabel(skillLabels, each)),
            "or",
          ),
        ]
      : []),
    ...(skills.note ? [skills.note] : []),
  ];
  const summary = [
    `Key attribute: ${listWords(keyAbility.map(attribute), "or")}${source.keyNote ? ` ${source.keyNote}` : ""}. ${hp} Hit Points a level, with Constitution.`,
    `Perception ${perception}; ${listWords(saveWords)}.`,
    `Trained in ${listWords([...skillWords, `${skills.additional} more skills`])}, plus one per point of Intelligence modifier.`,
    spellcasting
      ? `${capitalise(spellcasting.kind)} ${spellcasting.tradition ? `${spellcasting.tradition} spells` : `spells of ${spellcasting.traditionText}`}, with ${attribute(spellcasting.ability)}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const trainedSaves = Object.keys(saves).filter((save) => saves[save] === "trained");
  const trainedSkills = perception === "trained" ? ["perception"] : [];
  // feats the class gives outright (a fighter's Shield Block), as a doctrine's feat is given
  const given = (source.grantsFeats ?? []).map((feat) =>
    grantedFeat(`classes.json entry ${id}`, feat, id, classFeats, featFlags),
  );
  return finish("classes", {
    id,
    label,
    summary,
    ...(source.fight ? { mechanics: featureMechanics(source.fight, `classes.json entry ${id}`) } : {}),
    filters: {
      key: keyAbility.map(attribute),
      hp,
      tradition: spellcasting ? (spellcasting.tradition ?? "chosen") : "none",
    },
    grants: {
      ...(given.length ? { entries: { add: [{ catalog: "feats", ids: source.grantsFeats }] } } : {}),
      // A class with two or more key attributes gives its boost through the key attribute or racket pick
      // in the advancement catalog, which also writes the key attribute field.
      ...(keyAbility.length === 1 ? { abilities: { add: { [keyAbility[0]]: 1 } } } : {}),
      trained: {
        tier: "trained",
        ...(trainedSkills.length ? { skills: trainedSkills } : {}),
        ...(trainedSaves.length ? { saves: trainedSaves } : {}),
        choose: [
          ...skills.trained.map((each) => fixedSkill(id, each)),
          ...(skills.choose ? [skillChoiceOf(choiceId(id, "skill"), 1, skills.choose, true)] : []),
          skillChoiceOf(choiceId(id, "skills"), skills.additional),
        ],
      },
      sets: {
        class: id,
        ...Object.assign({}, ...given.map((each) => each.sets)),
        class_hp: hp,
        class_dc_rank: classDc,
        // every class is at least trained in unarmored defense; the advancement entries raise it (Armor Class)
        armor_rank: "trained",
        ...weaponRankSets(attacks),
        ...(keyAbility.length === 1 ? { key_ability: keyAbility[0] } : {}),
        spellcasting_ability: spellcasting?.ability ?? "none",
        // a class without slots whose focus spells have a rank of their own (a ranger's warden spells) starts at spellRank
        spellcasting_rank: spellcasting?.rank ?? source.spellRank ?? "untrained",
        focus_max: spellcasting?.focus ?? source.focus ?? 0,
        slots_1_max: spellcasting?.slots ?? 0,
        ...trainingSets(
          Object.keys({ ...attacks, ...defenses }).filter((each) => RANKS.indexOf(attacks[each] ?? defenses[each]) > 0),
        ),
      },
    },
    rows: [
      ...trainingRows(attacks, ATTACKS),
      ...trainingRows(defenses, DEFENSES),
      ...source.features.map((each) => feature("class", each)),
    ],
  });
}

// ── Class advancement: what a class and level give, from classes.json and advancement.json ──

const SAVES = ["fortitude", "reflex", "will"];
const ordinal = (n) =>
  `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const pad = (n) => String(n).padStart(2, "0");
const TARGET_NAMES = {
  perception: "Perception",
  class_dc: "class DC",
  spell: "spell attacks and DCs",
  fortitude: "Fortitude",
  reflex: "Reflex",
  will: "Will",
};

/**
 * One advancement entry for a set of rank increases that take effect together: skills and saves are trained
 * to the rank, class DC and spellcasting ranks are written to their fields, and weapon and armor ranks go on
 * the training list. A target the class gets only in part (its `note`) is written as a feature row instead.
 */
function rankEntry({ id, label, level, rank, increases, filters, spellcaster }) {
  const trained = { tier: rank };
  const sets = {};
  const rows = [];
  const words = [];
  for (const { targets, note, text, feature: name } of increases) {
    // an increase may also carry effects beyond its rank, written as a feature row of their own
    if (text) {
      if (note) throw new Error(`advancement ${id}: ${name} cannot have both note and text`);
      rows.push(feature("class", { name, text }));
    }
    const weaponsOrArmor = targets.filter((each) => ATTACKS[each] || DEFENSES[each]);
    const others = targets.filter((each) => !ATTACKS[each] && !DEFENSES[each]);
    for (const each of others)
      if (!TARGET_NAMES[each]) throw new Error(`advancement ${id} has an unknown target "${each}"`);
    const named = [
      ...others.map((each) => TARGET_NAMES[each]),
      ...weaponsOrArmor.map((each) => ATTACKS[each] ?? DEFENSES[each]),
    ];
    words.push(`${listWords(named)}${note ? ` (${note})` : ""}`);
    if (note) {
      rows.push(feature("class", { name, text: `${capitalise(rank)} in ${listWords(named)}, ${note}.` }));
      continue;
    }
    for (const each of others) {
      if (each === "perception") (trained.skills ??= []).push(each);
      else if (SAVES.includes(each)) (trained.saves ??= []).push(each);
      else if (each === "class_dc") sets.class_dc_rank = rank;
      else if (each === "spell" && spellcaster) sets.spellcasting_rank = rank;
    }
    rows.push(
      ...trainingRows(Object.fromEntries(weaponsOrArmor.map((each) => [each, rank])), { ...ATTACKS, ...DEFENSES }),
    );
    // an increase in armor or unarmored defense raises the armor rank Armor Class reads (a class entry already
    // sets trained; the highest rank a class reaches is the one that sticks because the last entry applied per
    // class writes it, and the ruffian regression pins that order, since ruffian ids do not sort by level)
    if (rank !== "trained" && weaponsOrArmor.some((each) => DEFENSES[each])) sets.armor_rank = rank;
    // a whole weapon category's increase writes its rank field the same way: the class entry writes the starting
    // ranks, and the entries apply in id order, which is level order within a class or a doctrine (a class's own
    // ids sort before its doctrines'; no doctrine raises a category its class also raises). The fighter regression
    // pins the order. A trained-rank entry writes too: a warpriest's martial weapons at 3rd level.
    Object.assign(sets, weaponRankSets(Object.fromEntries(weaponsOrArmor.map((each) => [each, rank]))));
    // a doctrine that trains armor or martial weapons (a warpriest's) raises what Armor and Weapon Proficiency read
    if (rank === "trained")
      for (const [id, value] of Object.entries(trainingSets(weaponsOrArmor))) sets[id] = Math.max(sets[id] ?? 0, value);
  }
  const grants = {
    ...(trained.skills || trained.saves ? { trained } : {}),
    ...(Object.keys(sets).length ? { sets } : {}),
  };
  return finish("advancement", {
    id,
    label,
    summary: `From ${ordinal(level)} level: ${rank} in ${words.join("; ")}.`,
    filters: { kind: "feature", level, ...filters },
    ...(Object.keys(grants).length ? { grants } : {}),
    ...(rows.length ? { rows } : {}),
  });
}

/**
 * Weapon specialization on the sheet, from classes.json's progression.weaponSpecialization ({ level, greater? }):
 * strike_spec_<category> is the damage it adds to that category's Strikes, 2 at expert, 3 at master and 4 at
 * legendary, from the class's level, doubled from its greater level; 0 for a class that never gets it.
 * ponytail: one class-to-shift table lines every class's level up with the earliest one, so a single step table
 * reads the level; a class whose greater level sits a different gap after its level (or one without greater that
 * would reach the shared greater level by the top level) makes this throw. Past that ceiling, give each distinct
 * { level, greater } a step table on the level and multiply it by the class's flag.
 */
function weaponSpecializationDerived(classes, maxLevel) {
  const specs = classes.map(({ id, progression }) => {
    const { level, greater } = progression?.weaponSpecialization ?? {};
    if (!Number.isInteger(level) || (greater !== undefined && !(Number.isInteger(greater) && greater > level)))
      throw new Error(`classes.json entry ${id} needs progression.weaponSpecialization { level, greater? after it }`);
    return { id, level, greater };
  });
  if (!specs.length) return [];
  const first = Math.min(...specs.map((each) => each.level));
  const greaterAt = [...new Set(specs.flatMap((each) => (each.greater ? [each.greater - each.level + first] : [])))];
  if (greaterAt.length > 1)
    throw new Error(`weapon specialization: greater comes a different number of levels after it for some classes`);
  for (const each of specs)
    if (!each.greater && greaterAt.length && maxLevel - each.level + first >= greaterAt[0])
      throw new Error(`weapon specialization: ${each.id} would reach greater weapon specialization on the sheet`);
  const spec = (entry) => ({ ...entry, hideWhen: HIDDEN });
  return [
    spec({
      id: "strike_spec_shift",
      label: "Weapon specialization level shift",
      op: "enumTable",
      from: { field: "class" },
      table: Object.fromEntries(specs.map((each) => [each.id, first - each.level])),
      // no class: never
      default: -100,
    }),
    spec({
      id: "strike_spec_level",
      label: "Weapon specialization level",
      op: "sum",
      of: [{ field: "level" }, { derived: "strike_spec_shift" }],
    }),
    spec({
      id: "strike_spec_times",
      label: "Weapon specialization multiple",
      op: "stepTable",
      from: { derived: "strike_spec_level" },
      table: [[0, 0], [first, 1], ...greaterAt.map((at) => [at, 2])],
    }),
    ...WEAPON_RANK_CATEGORIES.flatMap((category) => [
      spec({
        id: `strike_spec_rank_${category}`,
        label: `Weapon specialization by rank (${ATTACKS[category]})`,
        op: "stepTable",
        from: { derived: `strike_flat_${category}` },
        table: [
          [0, 0],
          [4, 2],
          [6, 3],
          [8, 4],
        ],
      }),
      spec({
        id: `strike_spec_${category}`,
        label: `Weapon specialization (${ATTACKS[category]})`,
        op: "multiply",
        of: [{ derived: `strike_spec_rank_${category}` }, { derived: "strike_spec_times" }],
      }),
    ]),
  ];
}

/** Rank increases grouped by level and rank, in level order. */
function byLevelAndRank(increases) {
  const groups = new Map();
  for (const step of increases) {
    if (!RANKS.includes(step.rank)) throw new Error(`increase ${step.feature} has an unknown rank "${step.rank}"`);
    const key = `${pad(step.level)}-${step.rank}`;
    if (!groups.has(key)) groups.set(key, { level: step.level, rank: step.rank, increases: [] });
    groups.get(key).increases.push(step);
  }
  return [...groups.values()];
}

// A subclass pick (a bard's muse, a druid's order ...) writes its id to its family's enum field, which a feat's
// subclass prerequisite reads. A pick may name a class feat of its class (feat: <id>), which it then grants. A
// class's doctrines (the cleric's) take theirs from classes.json's doctrineFeats: { <doctrine id>: <class feat id> }.
// A pick with spells: [ids] (a wizard's school spell, a patron's hex cantrip) writes those spells' rows, and so do the
// spells of the feat it grants, which a granted entry would not write itself.
const SUBCLASS_FIELDS = {
  muses: "bard_muse",
  orders: "druid_order",
  edges: "ranger_edge",
  rackets: "rogue_racket",
  patrons: "witch_patron",
  schools: "wizard_school",
  theses: "wizard_thesis",
  doctrines: "cleric_doctrine",
};
/** The sentences of a text that fit a catalog summary, whole. */
const wholeSentences = (text, limit = 300) => {
  let summary = "";
  for (const part of text.split(/(?<=\.)\s+/u)) {
    // the joining space counts only once there is a sentence to join
    if (summary.length + (summary ? 1 : 0) + part.length > limit) break;
    summary = summary ? `${summary} ${part}` : part;
  }
  if (!summary)
    throw new Error(`the first sentence of "${text.slice(0, 40)}..." is over the ${limit}-character summary limit`);
  return summary;
};
// The ids in spells/*.json, which a feat's, a feat option's or a subclass pick's `spells` key names.
let SPELL_IDS = new Set();
/** The `entries.add` part that writes the named spells' rows (a fixed focus or innate spell), checked. */
function spellGrants(ids, where) {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
    throw new Error(`${where}: spells is a list of distinct spell ids`);
  for (const id of ids) if (!SPELL_IDS.has(id)) throw new Error(`${where} grants unknown spell "${id}"`);
  return [{ catalog: "spells", ids: [...ids] }];
}
/**
 * What granting a feat outright needs: its source entry, and the feat_<id> flag another feat reads, set as picking
 * the feat would. A granted entry brings its rows only, so a feat with options, later steps or grants beyond its
 * own flag can't be granted.
 */
function grantedFeat(where, featId, classId, classFeats, featFlags) {
  const linked = classFeats.get?.(`${classId}:${featId}`) ?? classFeats.get?.(`general:${featId}`);
  if (!linked) throw new Error(`${where} grants "${featId}", which is not a feat`);
  const flag = `feat_${featId.replace(/-/gu, "_")}`;
  const extra =
    Object.keys(linked.grants ?? {}).some((key) => key !== "sets") ||
    Object.keys(linked.grants?.sets ?? {}).some((key) => key !== flag);
  if (linked.options || linked.later || extra)
    throw new Error(`${where} grants "${featId}", which has options, later steps or grants beyond its own flag`);
  return { linked, sets: featFlags.has(flag) ? { [flag]: 1 } : {} };
}
function subclassGrants(classId, family, option, classFeats, featFlags = new Set()) {
  // a doctrine may also grant a general feat (the warpriest's Shield Block)
  if (
    option.feat !== undefined &&
    !classFeats.has(`${classId}:${option.feat}`) &&
    !(family === "doctrines" && classFeats.has(`general:${option.feat}`))
  )
    throw new Error(
      `${classId} ${family} "${option.id}" names "${option.feat}", which is not a class feat of ${classId}`,
    );
  // the pick's own spells (a wizard's school spell), and those of the feat it grants, which a granted entry
  // would not write itself
  const where = `${classId} ${family} "${option.id}"`;
  const { linked, sets: flags } =
    option.feat === undefined ? { sets: {} } : grantedFeat(where, option.feat, classId, classFeats, featFlags);
  const add = [
    ...(option.feat !== undefined ? [{ catalog: "feats", ids: [option.feat] }] : []),
    ...spellGrants(option.spells, where),
    ...spellGrants(linked?.spells, `${where} (through ${option.feat})`),
  ];
  return {
    sets: {
      [SUBCLASS_FIELDS[family]]: option.id,
      ...flags,
    },
    ...(add.length ? { entries: { add } } : {}),
  };
}

function advancementEntries(rules, classes, skillLabels, ancestries, classFeats = new Map(), featFlags = new Set()) {
  const entries = [];
  if (classes.length === 0) return entries;
  // Ancestry boosts: the standard set (taken until the player picks otherwise), or two free boosts and no flaw.
  for (const { id, boosts, freeBoosts, flaws = [] } of ancestries) {
    const add = Object.fromEntries([...boosts.map((each) => [each, 1]), ...flaws.map((each) => [each, -1])]);
    const alternative = boosts.length > 0 || flaws.length > 0;
    const words = [...boosts.map(attribute), `${freeBoosts} free`];
    entries.push(
      finish("advancement", {
        id: `${id}-boosts-standard`,
        label: "Standard ancestry boosts",
        ...(alternative ? { exclusive: `${id}_boosts`, exclusiveDefault: true } : {}),
        summary: `Boosts: ${listWords(words)}${flaws.length ? `; flaw: ${listWords(flaws.map(attribute))}` : ""}.`,
        filters: { kind: "ancestry", ancestry_ids: [id] },
        grants: {
          abilities: {
            ...(Object.keys(add).length ? { add } : {}),
            choose: [
              { id: choiceId(id, "free"), count: freeBoosts, amount: 1, ...(boosts.length ? { except: boosts } : {}) },
            ],
          },
        },
      }),
    );
    if (alternative)
      entries.push(
        finish("advancement", {
          id: `${id}-boosts-alternative`,
          label: "Two free boosts, no flaw",
          exclusive: `${id}_boosts`,
          summary:
            "In place of the ancestry's boosts and flaw: two free boosts, each to a different attribute, and no flaw.",
          filters: { kind: "ancestry", ancestry_ids: [id] },
          grants: { abilities: { choose: [{ id: choiceId(id, "alternative"), count: 2, amount: 1 }] } },
        }),
      );
  }
  const allIds = classes.map((each) => each.id);
  for (const source of classes) {
    const { id, label, perception, saves, keyAbility, spellcasting, progression } = source;
    const filters = { class_ids: [id] };
    // Ranks above trained at 1st level: a fighter's expert Perception, Fortitude and Reflex.
    const firstLevel = RANKS.slice(2).flatMap((rank) => {
      const targets = [...(perception === rank ? ["perception"] : []), ...SAVES.filter((save) => saves[save] === rank)];
      return targets.length ? [{ level: 1, rank, feature: label, targets }] : [];
    });
    for (const group of byLevelAndRank([...firstLevel, ...progression.increases])) {
      const names = [...new Set(group.increases.map((each) => each.feature))];
      entries.push(
        rankEntry({
          id: `${id}-${pad(group.level)}-${group.rank}`,
          label:
            group.level === 1
              ? `${label}: ${group.rank} at 1st level`
              : `${listWords(names)} (${ordinal(group.level)} level)`,
          ...group,
          filters,
          spellcaster: Boolean(spellcasting || source.spellRank),
        }),
      );
    }
    // The skill a class trains by a choice its own text names: a cleric's divine skill, a druid's order skill.
    if (source.skills.noteChoice) {
      entries.push(
        finish("advancement", {
          id: `${id}-01-note-skill`,
          label: capitalise(source.skills.note.replace(/^your /u, "")),
          summary: `Trained in ${source.skills.note}, a skill of your choice.`,
          filters: { kind: "feature", level: 1, ...filters },
          grants: { trained: { tier: "trained", choose: [skillChoiceOf(`${id}_note_skill`, 1, SKILLS, true)] } },
        }),
      );
    }
    const keyPick = (entryId, attr, extra) => ({
      id: entryId,
      exclusive: `${id}_key`,
      filters: { kind: "choice", level: 1, ...filters },
      grants: { abilities: { add: { [attr]: 1 } }, sets: { key_ability: attr } },
      ...extra,
    });
    if (source.rackets) {
      // A rogue's racket decides its key attribute: Dexterity, or the one the racket allows.
      for (const racket of source.rackets) {
        for (const attr of [...new Set(["dex", source.keyByRacket[racket.id]])].sort()) {
          const pick = keyPick(`${id}-01-racket-${racket.id}-${attr}`, attr, {
            label: `${racket.label}, key ${attribute(attr)}`,
            summary: `${wholeSentences(racket.text, 260)} Key attribute: ${attribute(attr)}.`,
            rows: [feature("class", { name: `Racket: ${racket.label}`, text: racket.text })],
          });
          pick.exclusive = `${id}_racket`;
          const racketGrants = subclassGrants(id, "rackets", racket, classFeats, featFlags);
          pick.grants.sets = { ...pick.grants.sets, ...racketGrants.sets };
          if (racketGrants.entries) pick.grants.entries = racketGrants.entries;
          pick.grants.trained = {
            tier: "trained",
            choose: [
              ...racket.skills.map((each) => (skillLabel(skillLabels, each), fixedSkill(pick.id, each))),
              ...(racket.skillChoice ? [skillChoiceOf(`${racket.id}_${attr}_skill`, 1, racket.skillChoice, true)] : []),
            ],
          };
          entries.push(finish("advancement", pick));
        }
        // A racket that trains or raises armor (the ruffian's medium armor) rides on the doctrine step: its rank rows
        // are filtered on the racket's picks, one per key attribute.
        const racketPicks = [...new Set(["dex", source.keyByRacket[racket.id]])]
          .sort()
          .map((attr) => `${id}-01-racket-${racket.id}-${attr}`);
        for (const group of byLevelAndRank(progression.rackets?.[racket.id] ?? []))
          entries.push(
            rankEntry({
              id: `${id}-${racket.id}-${pad(group.level)}-${group.rank}`,
              label: `${listWords([...new Set(group.increases.map((each) => each.feature))])} (${ordinal(group.level)} level)`,
              ...group,
              filters: { doctrine_ids: racketPicks },
              spellcaster: false,
            }),
          );
      }
    } else if (keyAbility.length > 1) {
      for (const attr of keyAbility) {
        entries.push(
          finish(
            "advancement",
            keyPick(`${id}-01-key-${attr}`, attr, {
              label: `Key attribute: ${attribute(attr)}`,
              summary: `Your class boost goes to ${attribute(attr)}, and your class DC uses it.`,
            }),
          ),
        );
      }
    }
    for (const patron of source.patrons ?? []) {
      if (!patron.familiarText) throw new Error(`witch patron "${patron.id}" needs familiarText`);
      const text = `Hex cantrip: ${patron.hexCantrip}. ${patron.lesson.text} Familiar ability: ${patron.familiarAbility}.`;
      entries.push(
        finish("advancement", {
          id: `${id}-01-patron-${patron.id}`,
          label: `Patron: ${patron.label} (${patron.tradition})`,
          exclusive: `${id}_patron`,
          summary: `Your patron teaches ${patron.tradition} spells and trains you in ${skillLabel(skillLabels, patron.skill)}. ${text}`,
          filters: { kind: "choice", level: 1, ...filters },
          grants: {
            trained: { tier: "trained", choose: [fixedSkill(`${id}-01-patron-${patron.id}`, patron.skill)] },
            ...subclassGrants(id, "patrons", patron, classFeats, featFlags),
          },
          rows: [
            feature("class", {
              name: `Patron: ${patron.label}`,
              text: `${capitalise(patron.tradition)} spells. ${text} ${patron.familiarText}`,
            }),
          ],
        }),
      );
    }
    for (const order of source.orders ?? []) {
      const orderId = `${id}-01-order-${order.id}`;
      entries.push(
        finish("advancement", {
          id: orderId,
          label: `Order: ${order.label} (${skillLabel(skillLabels, order.skill)})`,
          exclusive: `${id}_order`,
          summary: `Your order trains you in ${skillLabel(skillLabels, order.skill)}. ${order.text}`,
          filters: { kind: "choice", level: 1, ...filters },
          grants: {
            trained: { tier: "trained", choose: [fixedSkill(orderId, order.skill)] },
            ...subclassGrants(id, "orders", order, classFeats, featFlags),
          },
          rows: [feature("class", { name: `Order: ${order.label}`, text: order.text })],
        }),
      );
    }
    // A pick with no grants of its own besides its family field: a bard's muse, a ranger's hunter's edge, a
    // wizard's school and thesis.
    for (const [family, group, noun] of [
      ["muses", "muse", "Muse"],
      ["edges", "edge", "Hunter's edge"],
      ["schools", "school", "Arcane school"],
      ["theses", "thesis", "Arcane thesis"],
    ])
      for (const option of source[family] ?? [])
        entries.push(
          finish("advancement", {
            id: `${id}-01-${group}-${option.id}`,
            label: `${noun}: ${option.label}`,
            exclusive: `${id}_${group}`,
            summary: wholeSentences(option.text),
            filters: { kind: "choice", level: 1, ...filters },
            grants: subclassGrants(id, family, option, classFeats, featFlags),
            ...(option.fight ? { mechanics: featureMechanics(option.fight, `${id} ${family} "${option.id}"`) } : {}),
            rows: [feature("class", { name: `${noun}: ${option.label}`, text: option.text })],
          }),
        );
    for (const [doctrine, increases] of Object.entries(progression.doctrines ?? {})) {
      const doctrineId = `${id}-01-doctrine-${doctrine}`;
      const text = source.doctrineText[doctrine];
      entries.push(
        finish("advancement", {
          id: doctrineId,
          label: `Doctrine: ${capitalise(doctrine)}`,
          exclusive: `${id}_doctrine`,
          summary: wholeSentences(text),
          filters: { kind: "choice", level: 1, ...filters },
          // A doctrine's feat (the cloistered cleric's Domain Initiate, the warpriest's Shield Block) is granted
          // like a muse's; Domain Initiate's own row adds the focus point.
          grants: subclassGrants(
            id,
            "doctrines",
            { id: doctrine, feat: source.doctrineFeats?.[doctrine] },
            classFeats,
            featFlags,
          ),
          rows: [feature("class", { name: `Doctrine: ${capitalise(doctrine)}`, text })],
        }),
      );
      for (const group of byLevelAndRank(increases)) {
        const names = [...new Set(group.increases.map((each) => each.feature))];
        entries.push(
          rankEntry({
            id: `${id}-${doctrine}-${pad(group.level)}-${group.rank}`,
            label: `${listWords(names)} (${ordinal(group.level)} level)`,
            ...group,
            filters: { doctrine_ids: [doctrineId] },
            spellcaster: true,
          }),
        );
      }
    }
  }

  // Attribute boosts at 1st level and at each later boost level.
  const { boosts, skillIncreases, slots } = rules;
  const levels = (key) => [...new Set(classes.flatMap((each) => each.progression[key] ?? []))].sort((a, b) => a - b);
  const classesAt = (key, level) =>
    allIds.filter((id) => classes.find((each) => each.id === id).progression[key]?.includes(level));
  for (const level of levels("attributeBoosts")) {
    const first = level === 1;
    entries.push(
      finish("advancement", {
        id: `boosts-${pad(level)}`,
        label: `Attribute boosts (${ordinal(level)} level)`,
        summary: first
          ? `${boosts.count} free boosts, each to a different attribute. No attribute goes past +${boosts.levelOneCap} at 1st level.`
          : `${boosts.count} boosts, each to a different attribute. A boost to an attribute already at +${boosts.partialFrom} or more is partial: it takes two partial boosts to raise it by 1.`,
        filters: { kind: "boosts", level, class_ids: classesAt("attributeBoosts", level) },
        grants: {
          abilities: {
            choose: [
              {
                id: `boosts_${pad(level)}`,
                count: boosts.count,
                amount: 1,
                ...(first ? { upTo: boosts.levelOneCap } : { partialFrom: boosts.partialFrom }),
              },
            ],
          },
        },
      }),
    );
  }

  // Skill increases: one exclusive group per level, picked as a new skill or a rank on a trained one.
  const raises = [
    { rank: "trained", from: 1, text: "Become trained in a skill you are untrained in." },
    { rank: "expert", from: 1, held: "trained", text: "Raise a trained skill to expert." },
    { rank: "master", from: skillIncreases.master, held: "expert", text: "Raise an expert skill to master." },
    { rank: "legendary", from: skillIncreases.legendary, held: "master", text: "Raise a master skill to legendary." },
  ];
  for (const level of levels("skillIncreases")) {
    for (const raise of raises.filter((each) => level >= each.from)) {
      entries.push(
        finish("advancement", {
          id: `skill-increase-${pad(level)}-${raise.rank}`,
          label: `Skill increase (${ordinal(level)} level): ${raise.rank}`,
          exclusive: `skill_increase_${pad(level)}`,
          summary: `One skill increase at ${ordinal(level)} level. ${raise.text}`,
          filters: { kind: "skill", level, class_ids: classesAt("skillIncreases", level) },
          grants: {
            trained: {
              tier: raise.rank,
              choose: [
                {
                  id: `skill_increase_${pad(level)}_${raise.rank}`,
                  what: "skills",
                  count: 1,
                  from: SKILLS,
                  tier: raise.rank,
                  ...(raise.held ? { held: raise.held } : {}),
                },
              ],
            },
          },
        }),
      );
    }
  }

  // Spell slots by level, for the classes that cast from slots. 1st level's come with the class pick.
  const casters = classes.filter((each) => each.spellcasting?.slots).map((each) => each.id);
  const slotSets = new Map();
  const slotAt = (level, rank, count) => {
    if (!slotSets.has(level)) slotSets.set(level, {});
    slotSets.get(level)[rank] = count;
  };
  for (let rank = 1; rank * 2 - 1 < slots.top.level; rank += 1) {
    if (rank > 1) slotAt(rank * 2 - 1, rank, slots.first);
    slotAt(rank * 2, rank, slots.then);
  }
  slotAt(slots.top.level, slots.top.rank, slots.top.count);
  for (const [level, ranks] of [...slotSets].sort(([a], [b]) => a - b)) {
    const words = Object.entries(ranks).map(([rank, count]) => `${count} of rank ${rank}`);
    entries.push(
      finish("advancement", {
        id: `slots-${pad(level)}`,
        label: `Spell slots (${ordinal(level)} level)`,
        summary: `From ${ordinal(level)} level, spell slots each day: ${listWords(words)}.`,
        filters: { kind: "slots", level, class_ids: casters },
        grants: {
          sets: Object.fromEntries(Object.entries(ranks).map(([rank, count]) => [`slots_${rank}_max`, count])),
        },
      }),
    );
  }
  return entries;
}

// ── Feats: the catalog, the slot counts, the prerequisites and the four feat steps ──
//
// A source feat, in feats/<file>.json (each file an array):
//   { id, label, level, type: "ancestry" | "class" | "general" | "skill", class?: <class id>, ancestry?: <ancestry or versatile heritage id>,
//     skill?: <skill id>, traits?: [string], prerequisites?: { text, skill?: { id, rank }, attribute?: { id, min },
//     feat?: <feat id> or [feat ids] (all required), ancestry?: <ancestry or heritage id>, anyOf?: { feat, ancestry } (either one) or { feat, subclass }
//     (either one) or { feats: [feat ids] } (any one of them), subclass?: { field: <subclass field id>, is: <id> | [ids] },
//     font?: "heal" | "harm", sanctification?: "holy" | "unholy" or a list of them (any one), sameCopy?: true },
//     repeatable?: <copies>, text, grants?, rows?, later?: [{ level, grants?, rows?, skill?: { id, rank } }], copyLevels?: [levels],
//     rankStandIn?: { skill: <skill id>, for: [skill ids] }, spells?: [spell ids],
//     options?: [{ id, label, skill?, rank?, feat?: <entry id>, orFeat?: <feat id>, grants?, rows?, offeredWhen?, repeatable?,
//       later?: [{ level, grants?, rows?, skill? }], spells?: [spell ids] }] }
// spells (on the feat or one option): the spells the feat grants outright, written to the Spells list (see Spells).
//
// sameCopy: copy n of a repeatable feat needs copy n of its one prerequisite feat, not just the first (Order Magic's
// second copy needs a second Order Explorer, Advanced Domain's second a second Domain Initiate). Both feats are
// repeatable without options and the prerequisite has at least as many copies, or the build stops. Each copy past
// the first of the prerequisite then has a flag of its own, set when that copy is picked.
//
// orFeat: an option's feat entry may be stood in for by another feat (Automatic Knowledge's Assurance option, or
// the bard's Assured Knowledge): the offer reads the larger of the two flags.
//
// rankStandIn: while the feat is held, its skill's rank meets a skill feat's rank prerequisite in each skill of
// `for` (Versatile Performance: Performance for Deception, Diplomacy and Intimidation). The skill feat's offer reads
// the larger of the skill's own rank amount and the stand-in's amount times the feat's flag; class feats read the
// skill's own rank only. One feat per skill stands in.
//
// The Engine's multiply takes 6 references at most, so checkFeat stops the build when an entry's offer would have
// more conditions (its class or ancestry, each prerequisite part, its option's parts and the copy before it).
// general.json holds general feats, skill.json skill feats, class-<id>.json the feats of that class (each with
// type "class" and class: <id>, and no ancestry), ancestry-<id>.json and versatile-<id>.json the feats
// of that ancestry or versatile heritage. A trained-skill grant with onDuplicate "replace" gets replacementFrom
// (the skill list) from the generator unless it names one. prerequisites.text is always written on the row; the other keys are
// the parts the sheet can check, and each one gates the offer. A prerequisite naming several skills ("trained
// in Arcana, Nature, Occultism or Religion") or anything else stays in the text only.
//
// copyLevels: a repeatable feat whose later copies need a higher level than the first (Major Lesson: a second copy at
// 14th, a third at 18th). One level per copy after the first; copy n's entry carries that level, so the feat step's
// level filter hides it until the character gets there. On a feat whose options name their own groups (Major Lesson's
// lessons), each option gets one entry per copy, <id>-<option>, then -2 and -3, all in the option's group; the step
// holds the feat to one pick per copy by a quota on the copy's feat_ids value (<feat id>-<n>), so a 12th-level witch
// keeps one Major Lesson, a 14th-level one two.
//
// Feat mechanics. A sheet number a feat changes (Fleet's Speed, Toughness's hit points) is a derived value in
// rules.json that reads a hidden feat_<id> field rules.json declares; the entry with that id sets the field to
// 1, as a prerequisite feat does. A feat with options (Canny Acumen's save, Armor Proficiency's armor type) is
// one entry per option, <id>-<option id>, each with its own grants, extra rows and offer (an offeredWhen ANDed
// with the feat's prerequisites). Options of a feat taken once share an exclusive group, so the latest pick
// counts; a repeatable feat's options stack, and its repeatable must equal their copies. What an option gives
// at a later level (later) is an entry of type "advancement" naming the copy in feat_ids, which a takesAll
// "<step> by level" step after the feat steps takes up to the character's level. A later step with a skill is
// offered only while the sheet holds that rank too (Multilingual's extra languages at master Society). A feat
// without options may carry rows and later itself, as one implicit option (Additional Lore's Lore rows).
//
// A skill rank: the Engine has no value reference for a skill's proficiency rank (sheet-math.ts resolves const,
// field, derived, ability scores and modifiers, skillMod, saveMod, live reads, listSum and itemStat; the 5e
// package has none either). So the rank is worked out: a skill's modifier less its attribute modifier and the
// level is the rank's flat amount, 2, 4, 6 or 8 from trained to legendary, and minus the level untrained (an
// untrained check adds no level). A step table on that reads 1 from the rank asked for. Its ceiling: a bonus
// written by hand on the sheet's skill counts toward the rank (a +2 there reads an untrained skill as trained),
// and so does an item's proficiency bonus (sheet-math.ts itemProficiencyBonus adds it to the level the ranks
// read, so a held item with a +2 proficiency bonus reads a trained skill as expert). The guided builder writes
// neither, and nothing in this package grants such an item. Untrained Improvisation adds at most the level to an
// untrained skill, which reads 0, still below trained's 2.
//
// Focus Points: a feat with focusPoints: 1 adds a point to the focus pool. The pool's maximum is a derived value, the
// smaller of 3 and focus_max (what the class and subclass picks set) plus a count of the feats' rows on the Features
// list by name, one term per such feat (per option and copy for a feat with options), so a feat added by hand counts
// too. The focus spells a feat writes go on the Spells list and never count.
//
// Another feat: a feat another one names sets a hidden number field, feat_<id>, to 1 when picked, and the feat
// that needs it reads the field. The features list can't be read for it: a feat's own row goes there, and the
// Engine refuses an offeredWhen that reads a list its entry writes to. A focus spell writes the Spells list, not
// Features, so a spell a feat writes (spells) is gated by a count of that feat's Features rows instead of a new field.
//
// An ancestry feat's offer reads a flag per ancestry, is_<id>: a words table on the ancestry field (the label
// the ancestry pick writes, "Dwarf"), or on the heritage field for a versatile heritage ("Changeling"). A
// versatile heritage whose source lists featsOf (elf-blooded, orc-blooded) also opens that ancestry's feats.
// Every condition an entry has is ANDed by multiply into one value its offeredWhen reads.

const FEAT_TYPES = ["ancestry", "class", "general", "skill"];
const FEAT_ROW_SOURCES = {
  ancestry: "ancestry_feat",
  class: "class_feat",
  general: "general_feat",
  skill: "skill_feat",
};
// What a feature does in a fight. A feat, class or subclass pick with a `fight` ({ <feature>: true }) gets the Engine
// mechanics here; a feature the Engine can't run has none and stays text (MODELING.md names each). The conditions
// are the combat block's in rules.json: a raised shield is shield_raised (a buckler's, shield_raised_buckler).
const FEATURE_FIGHTS = {
  // A reaction once the shield is raised and a blow lands: bludgeoning, piercing and slashing damage drops by the
  // worn shield's Hardness, for that blow only.
  shieldBlock: () => ({
    kind: "buff",
    targets: "self",
    budget: "reaction",
    userHolds: ["shield_raised", "shield_raised_buckler"],
    reaction: { on: "hit" },
    applies: [{ condition: "shield_block", duration: { rounds: 1 }, endsAfter: "attacked" }],
  }),
  // A reaction to a melee hit: the shield goes up in time to count against that blow. This form is for a shield
  // of +2; a buckler's +1 is its variant below, and each is usable only with its own kind of shield.
  reactiveShield: () => reactiveShieldWay("shield_raised", { atLeast: 2 }),
  // The fighter's class feature: its holder gets a Reactive Strike budget of one a round, shared with the one
  // reaction (reactive_strike in rules.json), and the fight offers a Strike when a foe leaves their reach. The other
  // triggers (a manipulate action, a ranged attack) stay text.
  reactiveStrike: () => ({ kind: "utility", keepsOn: ["reactive_strike"] }),
  // The ranger's class feature: one action names an opponent the prey, for the rest of the fight. Its Seek and Track
  // bonuses stay text.
  huntPrey: () => ({
    kind: "debuff",
    targets: "enemy",
    range: 1000,
    budget: "actions",
    applies: [{ condition: "hunted", duration: "until-dispelled" }],
  }),
  // A reaction when a creature you see aims an attack roll at you, before it rolls: +2 circumstance to AC against that
  // attack alone. The Engine opens "aimed" for anything that targets its holder and narrows it to attacks only by the
  // kind of blow, so it answers a melee attack and, as a second moment, a ranged one (a spell attack is one or the
  // other). The requirement that its holder isn't encumbered stays with the Game Master.
  nimbleDodge: () => ({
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
  }),
  // The Precision edge: the first hit each turn on the prey adds 1d8, a second die from 11th level and a third from
  // 19th (the derived values are the levels past 10 and past 18).
  precisionEdge: () => ({
    kind: "utility",
    keepsOn: [
      "precision_1",
      { condition: "precision_2", when: { derived: "precision_from_11" } },
      { condition: "precision_3", when: { derived: "precision_from_19" } },
    ],
  }),
};
function reactiveShieldWay(condition, bounds) {
  return {
    kind: "buff",
    targets: "self",
    budget: "reaction",
    usableWhen: {
      value: { itemStat: { stat: "shield_bonus", from: "worn", pick: "max", slot: "hands", default: 0 } },
      ...bounds,
    },
    reaction: { on: "hit", blow: "melee" },
    applies: [{ condition, duration: { rounds: 1, at: "turn-start" } }],
  };
}
// The other ways to use a feature, each an entry of its own in the feat's catalog (Capability API 1.769): an id
// suffix, a label and mechanics.
const FEATURE_VARIANTS = {
  reactiveShield: () => [
    {
      suffix: "buckler",
      label: "Reactive Shield (buckler)",
      mechanics: reactiveShieldWay("shield_raised_buckler", { atLeast: 1, atMost: 1 }),
    },
  ],
};

/** The Engine mechanics of one feature's `fight`, which names one feature in FEATURE_FIGHTS as true. */
export function featureMechanics(fight, where) {
  if (!fight || typeof fight !== "object" || Array.isArray(fight)) throw new Error(`${where}: fight is an object`);
  const keys = Object.keys(fight);
  for (const key of keys)
    if (!Object.hasOwn(FEATURE_FIGHTS, key)) throw new Error(`${where} has an unknown fight key "${key}"`);
  if (keys.length !== 1) throw new Error(`${where}: fight names one feature, not ${keys.length}`);
  if (fight[keys[0]] !== true) throw new Error(`${where}: fight "${keys[0]}" is true`);
  return FEATURE_FIGHTS[keys[0]]();
}

/** The variants of one feature's `fight` ({ suffix, label, mechanics }), none for most. */
export function featureVariants(fight, where) {
  featureMechanics(fight, where);
  return FEATURE_VARIANTS[Object.keys(fight)[0]]?.() ?? [];
}

const FEAT_KEYS = new Set([
  "id",
  "label",
  "level",
  "type",
  "ancestry",
  "class",
  "skill",
  "traits",
  "prerequisites",
  "repeatable",
  "copyLevels",
  "focusPoints",
  "text",
  "grants",
  "rows",
  "later",
  "options",
  "rankStandIn",
  "spells",
  "fight",
]);
const OPTION_KEYS = new Set([
  "id",
  "label",
  "grants",
  "rows",
  "offeredWhen",
  "repeatable",
  "later",
  "skill",
  "rank",
  "feat",
  "orFeat",
  "spells",
  "exclusive",
  "subclass",
]);
const LATER_KEYS = new Set(["level", "grants", "rows", "skill"]);
const PREREQUISITE_KEYS = new Set([
  "text",
  "skill",
  "attribute",
  "feat",
  "ancestry",
  "anyOf",
  "subclass",
  "font",
  "sanctification",
  "sameCopy",
]);
// The enum fields a font and a sanctification prerequisite read, and the values each may ask for.
const ENUM_PREREQUISITES = {
  font: ["divine_font", ["heal", "harm"]],
  sanctification: ["sanctification", ["holy", "unholy"]],
};
const ROW_TEXT_MAX = 1000;
// Never shown: key_ability always holds one of the six attributes. The sheet's other helpers hide the same way.
const HIDDEN = { field: "key_ability", in: Object.keys(ATTRIBUTE_NAMES) };
const snake = (id) => id.replace(/-/gu, "_");
const sentence = (text) => `${text.trim().replace(/\.$/u, "")}.`;
// The four feat steps, just before the skills step: one per feat type, sized by the class's schedule for it.
const FEAT_STEPS = [
  { id: "ancestry_feats", label: "Ancestry feats", schedule: "ancestryFeats", slots: "slots_ancestry_feats" },
  { id: "class_feats", label: "Class feats", schedule: "classFeats", slots: "slots_class_feats" },
  { id: "skill_feats", label: "Skill feats", schedule: "skillFeats", slots: "slots_skill_feats" },
  { id: "general_feats", label: "General feats", schedule: "generalFeats", slots: "slots_general_feats" },
];

/**
 * The Features rows a feat's entries write: one per option (or the feat itself) and copy, as
 * { entryId, name, spells }, named as the feat entries name them ("Domain Initiate (2)", "Basic Lesson (Lesson of
 * Dreams)"), with the spells the entry grants. The focus pool and a spell granted by a feat without a flag count them.
 */
function featRows(feat) {
  return (feat.options ?? [{ repeatable: feat.repeatable }]).flatMap((option) => {
    const optionId = option.id ? `${feat.id}-${option.id}` : feat.id;
    const optionLabel = option.label ? `${feat.label} (${option.label})` : feat.label;
    return Array.from({ length: entryCopies(feat, option) }, (_, at) => ({
      entryId: at === 0 ? optionId : `${optionId}-${at + 1}`,
      name: at === 0 ? optionLabel : `${optionLabel} (${at + 1})`,
      spells: [...(feat.spells ?? []), ...(option.spells ?? [])],
    }));
  });
}
/** How many entries an option (or a feat without options) gets: its own copies, or, for a grouped option of a feat
 *  with copyLevels, one per copy of the feat. */
const entryCopies = (feat, option) =>
  option.exclusive !== undefined && feat.copyLevels ? feat.repeatable : (option.repeatable ?? 1);
/** How many Features rows carry this name: a feat held, read without a flag field. */
const featRowCount = (name) => ({
  listSum: { list: "features", count: true, where: { column: "name", equals: name } },
});

/** A trained choice that replaces a duplicate skill draws the replacement from every skill unless it says otherwise. */
function withReplacement(grants) {
  const choose = grants?.trained?.choose;
  if (!choose?.some((choice) => choice.onDuplicate === "replace" && !choice.replacementFrom)) return grants;
  return {
    ...grants,
    trained: {
      ...grants.trained,
      choose: choose.map((choice) =>
        choice.onDuplicate === "replace" && !choice.replacementFrom ? { ...choice, replacementFrom: SKILLS } : choice,
      ),
    },
  };
}

/** A copy past the first renames the choices its grants ask for: the Engine wants each choice id once. */
function numbered(grants, copy) {
  if (copy === 1) return grants;
  const rename = (choices) => choices?.map((choice) => ({ ...choice, id: `${choice.id}_${copy}` }));
  return {
    ...grants,
    ...(grants.trained?.choose ? { trained: { ...grants.trained, choose: rename(grants.trained.choose) } } : {}),
    ...(grants.abilities?.choose
      ? { abilities: { ...grants.abilities, choose: rename(grants.abilities.choose) } }
      : {}),
    ...(grants.entries?.choose ? { entries: { ...grants.entries, choose: rename(grants.entries.choose) } } : {}),
  };
}

/** The file a feat must sit in: its type, and for an ancestry feat the ancestry or versatile heritage. */
function featFileOwner(file) {
  const stem = file.replace(/\.json$/u, "");
  if (stem === "general" || stem === "skill") return { type: stem };
  const byClass = /^class-(.+)$/u.exec(stem);
  if (byClass) return { type: "class", class: byClass[1] };
  const match = /^(?:ancestry|versatile)-(.+)$/u.exec(stem);
  if (!match)
    throw new Error(
      `feats/${file} is not a feat file name (general, skill, class-<id>, ancestry-<id>, versatile-<id>)`,
    );
  return { type: "ancestry", ancestry: match[1] };
}

/** A "later" step: a level past the feat's, what it grants or writes, and optionally a skill rank it needs too. */
function checkLater(at, feat, later, known) {
  if (!Number.isInteger(later?.level) || later.level <= feat.level || later.level > 20 || !(later.grants || later.rows))
    throw new Error(`${at}: a later step is a level past the feat's and what it grants or writes`);
  for (const key of Object.keys(later))
    if (!LATER_KEYS.has(key)) throw new Error(`${at} has an unknown later key "${key}"`);
  if (later.skill && (!known.skills.has(later.skill.id) || !RANKS.slice(1).includes(later.skill.rank)))
    throw new Error(`${at}: a later step's skill is a skill and a rank from trained to legendary`);
}

function checkFeat(file, feat, known) {
  const where = `feats/${file} entry ${feat?.id}`;
  if (typeof feat?.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/u.test(feat.id))
    throw new Error(`${where}: an id is lowercase letters, digits and single hyphens`);
  for (const key of Object.keys(feat)) if (!FEAT_KEYS.has(key)) throw new Error(`${where} has an unknown key "${key}"`);
  if (typeof feat.label !== "string" || !feat.label.trim()) throw new Error(`${where} needs a label`);
  if (typeof feat.text !== "string" || !feat.text.trim()) throw new Error(`${where} needs its text`);
  if (!Number.isInteger(feat.level) || feat.level < 1 || feat.level > 20)
    throw new Error(`${where} needs a level from 1 to 20`);
  if (!FEAT_TYPES.includes(feat.type)) throw new Error(`${where} has an unknown type "${feat.type}"`);
  const owner = featFileOwner(file);
  if (feat.type !== owner.type || feat.ancestry !== owner.ancestry || feat.class !== owner.class)
    throw new Error(
      `${where} is a ${feat.type} feat${feat.ancestry ? ` of ${feat.ancestry}` : ""}${feat.class ? ` of ${feat.class}` : ""}, not this file's`,
    );
  if (owner.class && !known.classes.has(owner.class)) throw new Error(`${where} names unknown class "${owner.class}"`);
  if (owner.ancestry && !known.ancestries.has(owner.ancestry) && !known.versatile.has(owner.ancestry))
    throw new Error(`${where} names unknown ancestry or versatile heritage "${owner.ancestry}"`);
  if (feat.skill !== undefined && !known.skills.has(feat.skill))
    throw new Error(`${where} names unknown skill "${feat.skill}"`);
  if (
    feat.traits !== undefined &&
    !(Array.isArray(feat.traits) && feat.traits.every((each) => typeof each === "string"))
  )
    throw new Error(`${where}: traits are a list of words`);
  if (feat.fight !== undefined) {
    if (feat.options || feat.repeatable) throw new Error(`${where}: fight is for a feat with no options and no copies`);
    featureMechanics(feat.fight, where);
  }
  if (feat.repeatable !== undefined && !(Number.isInteger(feat.repeatable) && feat.repeatable >= 2))
    throw new Error(`${where}: repeatable is how many copies, 2 or more`);
  if (feat.copyLevels !== undefined) {
    if (!feat.repeatable) throw new Error(`${where}: copyLevels needs a repeatable feat`);
    const grouped = feat.options?.every((option) => option?.exclusive !== undefined);
    if (
      (feat.options && !grouped) ||
      !Array.isArray(feat.copyLevels) ||
      feat.copyLevels.length !== (feat.repeatable ?? 1) - 1
    )
      throw new Error(
        `${where}: copyLevels is one level per copy after the first, on a feat without options or whose options name their groups`,
      );
    if (feat.copyLevels.some((each, at) => !Number.isInteger(each) || each < (feat.copyLevels[at - 1] ?? feat.level)))
      throw new Error(`${where}: copyLevels are whole levels, none below the one before`);
    if (feat.copyLevels.some((each) => each > 20)) throw new Error(`${where}: copyLevels stop at 20th level`);
  }
  if (feat.options !== undefined) {
    if (!Array.isArray(feat.options) || feat.options.length < 2)
      throw new Error(`${where}: options are a list of 2 or more`);
    const ids = new Set();
    for (const option of feat.options) {
      const at = `${where} option ${option?.id}`;
      if (typeof option?.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/u.test(option.id) || ids.has(option.id))
        throw new Error(`${at}: an option id is a distinct lowercase id`);
      ids.add(option.id);
      for (const key of Object.keys(option))
        if (!OPTION_KEYS.has(key)) throw new Error(`${at} has an unknown key "${key}"`);
      if (typeof option.label !== "string" || !option.label.trim()) throw new Error(`${at} needs a label`);
      if (option.repeatable !== undefined && !(Number.isInteger(option.repeatable) && option.repeatable >= 2))
        throw new Error(`${at}: repeatable is how many copies, 2 or more`);
      if (option.skill !== undefined && !known.skills.has(option.skill))
        throw new Error(`${at} names unknown skill "${option.skill}"`);
      if (option.rank !== undefined && (option.skill === undefined || !RANKS.slice(1).includes(option.rank)))
        throw new Error(`${at}: rank is trained to legendary and goes with a skill`);
      if (option.feat !== undefined && !known.entryIds.has(option.feat))
        throw new Error(`${at} needs unknown feat entry "${option.feat}"`);
      // orFeat: a feat that does instead of the option's feat entry (Assured Knowledge for Assurance)
      if (
        option.orFeat !== undefined &&
        (option.feat === undefined || !known.feats.has(option.orFeat) || option.orFeat === feat.id)
      )
        throw new Error(`${at}: orFeat is a known feat that stands in for the option's feat`);
      for (const later of option.later ?? []) checkLater(at, feat, later, known);
      spellGrants(option.spells, at);
      if (
        option.exclusive !== undefined &&
        (typeof option.exclusive !== "string" || !/^[a-z][a-z0-9_]*$/u.test(option.exclusive) || option.repeatable)
      )
        throw new Error(`${at}: exclusive is a group id (lowercase, underscores) on an option taken once`);
      // an option for one subclass only (Advanced School Spell's school)
      const values = option.subclass === undefined ? [] : known.subclassValues.get(option.subclass?.field);
      if (
        option.subclass !== undefined &&
        (!values || Object.keys(option.subclass).length !== 2 || !values.includes(option.subclass.is))
      )
        throw new Error(`${at}: subclass is { field: a subclass field, is: one of its values }`);
    }
    // Options that name their own exclusive group (a witch's lesson, taken once whichever lesson feat takes it)
    // leave the feat's own group, and the feat's step keeps the feat to `repeatable` picks (1 if unset) by a quota.
    const grouped = feat.options.filter((option) => option.exclusive !== undefined).length;
    if (grouped && grouped !== feat.options.length)
      throw new Error(`${where}: either every option names its exclusive group or none does`);
    // A repeatable feat with options is taken once per option copy; one without takes one option.
    const copies = feat.options.reduce((total, option) => total + (option.repeatable ?? 1), 0);
    if (!grouped && feat.repeatable !== undefined && feat.repeatable !== copies)
      throw new Error(`${where}: repeatable must equal its options' copies (${copies})`);
  }
  // A feat without options may write rows and have later steps itself, as one implicit option
  if (feat.options && (feat.rows || feat.later))
    throw new Error(`${where}: rows and later belong to the feat or to its options, not both`);
  for (const later of feat.later ?? []) checkLater(where, feat, later, known);
  spellGrants(feat.spells, where);
  if (feat.focusPoints !== undefined && feat.focusPoints !== 1)
    throw new Error(`${where}: focusPoints is 1 (a feat adds one point to the pool)`);
  // rankStandIn: while the feat is held, the rank in its skill meets skill feats' rank prerequisites in the others
  // (Versatile Performance: Performance for Deception, Diplomacy and Intimidation)
  const standIn = feat.rankStandIn;
  if (
    standIn !== undefined &&
    (feat.options ||
      Object.keys(standIn).sort().join() !== "for,skill" ||
      !known.skills.has(standIn.skill) ||
      !Array.isArray(standIn.for) ||
      !standIn.for.length ||
      standIn.for.some((each) => !known.skills.has(each) || each === standIn.skill))
  )
    throw new Error(`${where}: rankStandIn is { skill, for: [other skills] } on a feat without options`);
  // The Engine's multiply takes at most 6 references, and every condition of an entry's offer is one of them.
  const needed = feat.prerequisites ?? {};
  const shared =
    (feat.class ? 1 : 0) +
    (feat.ancestry ? 1 : 0) +
    ["skill", "attribute", "ancestry", "subclass", "anyOf", ...Object.keys(ENUM_PREREQUISITES)].filter(
      (key) => needed[key] !== undefined,
    ).length +
    [needed.feat ?? []].flat().length;
  for (const option of feat.options ?? [{ repeatable: feat.repeatable }]) {
    const copies = option.repeatable ?? 1;
    const references =
      shared +
      ["offeredWhen", "skill", "feat", "subclass"].filter((key) => option[key] !== undefined).length +
      (copies > 1 ? 1 + (needed.sameCopy ? 1 : 0) : 0);
    if (references > 6)
      throw new Error(`${where}: its offer would multiply ${references} conditions, over the Engine's 6`);
  }
  const prerequisites = feat.prerequisites;
  if (prerequisites === undefined) return;
  if (typeof prerequisites?.text !== "string" || !prerequisites.text.trim())
    throw new Error(`${where}: prerequisites need their text`);
  for (const key of Object.keys(prerequisites))
    if (!PREREQUISITE_KEYS.has(key)) throw new Error(`${where} has an unknown prerequisite "${key}"`);
  const { skill, attribute: needs, feat: other, ancestry, anyOf, subclass } = prerequisites;
  // a subclass prerequisite: one of the subclass family fields and one id or several of its values
  const checkSubclass = (given, at) => {
    const values = known.subclassValues.get(given?.field);
    const ids = [given?.is].flat();
    if (!values || Object.keys(given).length !== 2 || !ids.length || ids.some((each) => !values.includes(each)))
      throw new Error(`${at}: a subclass is { field: a subclass field, is: one of its values or a list of them }`);
  };
  if (subclass !== undefined) checkSubclass(subclass, `${where}: subclass`);
  for (const [key, [, allowed]] of Object.entries(ENUM_PREREQUISITES))
    if (
      prerequisites[key] !== undefined &&
      !([prerequisites[key]].flat().length && [prerequisites[key]].flat().every((each) => allowed.includes(each)))
    )
      throw new Error(`${where}: ${key} is one of ${allowed.join(", ")} (or a list of them)`);
  // anyOf: an either-or of one feat and one ancestry or heritage ("Cat Fall or Leaf Leshy heritage")
  if (anyOf?.feats !== undefined) {
    if (
      Object.keys(anyOf).length !== 1 ||
      !Array.isArray(anyOf.feats) ||
      anyOf.feats.length < 2 ||
      anyOf.feats.some((each) => !known.feats.has(each) || each === feat.id)
    )
      throw new Error(`${where}: anyOf.feats is a list of 2 or more known feats`);
  } else if (anyOf?.subclass !== undefined) {
    // a feat or a subclass ("Order Explorer, or the animal order")
    if (Object.keys(anyOf).length !== 2 || !known.feats.has(anyOf.feat) || anyOf.feat === feat.id)
      throw new Error(`${where}: anyOf with a subclass needs a known feat and nothing else`);
    checkSubclass(anyOf.subclass, `${where}: anyOf.subclass`);
  } else if (anyOf !== undefined) {
    if (!known.feats.has(anyOf.feat) || anyOf.feat === feat.id) throw new Error(`${where}: anyOf needs a known feat`);
    if (!known.ancestries.has(anyOf.ancestry) && !known.heritages.has(anyOf.ancestry))
      throw new Error(`${where}: anyOf needs a known ancestry or heritage`);
  }
  if (skill && (!known.skills.has(skill.id) || !RANKS.slice(1).includes(skill.rank)))
    throw new Error(`${where}: a skill prerequisite is a skill and a rank from trained to legendary`);
  if (needs && (!ATTRIBUTE_NAMES[needs.id] || !Number.isInteger(needs.min) || needs.min < 1))
    throw new Error(`${where}: an attribute prerequisite is an attribute and a minimum of +1 or more`);
  for (const each of [other ?? []].flat())
    if (!known.feats.has(each) || each === feat.id) throw new Error(`${where} needs unknown feat "${each}"`);
  if (Array.isArray(other) && other.length < 2) throw new Error(`${where}: a list of feats holds 2 or more`);
  // sameCopy: copy n of this feat needs copy n of its prerequisite feat (Order Magic's second copy needs a second
  // Order Explorer), so both are repeatable without options and the prerequisite has at least as many copies
  if (prerequisites.sameCopy !== undefined) {
    const target = known.feats.get(other);
    if (
      prerequisites.sameCopy !== true ||
      typeof other !== "string" ||
      !feat.repeatable ||
      feat.options ||
      !target?.repeatable ||
      target.options ||
      target.repeatable < feat.repeatable
    )
      throw new Error(
        `${where}: sameCopy is true, on a repeatable feat without options whose one prerequisite feat has at least as many copies`,
      );
  }
  if (ancestry !== undefined && !known.ancestries.has(ancestry) && !known.heritages.has(ancestry))
    throw new Error(`${where} needs unknown ancestry or heritage "${ancestry}"`);
}

/**
 * The derived values, steps, fields and catalog entries the feats need: the slot counts from the class
 * schedules, a flag per ancestry and versatile heritage that has feats, one value per distinct prerequisite,
 * and one per entry that has more than one condition.
 */
function featParts(sourceFeats, context, definition) {
  const { sheet, resolution } = definition;
  const ancestries = new Map(context.ancestrySources.map((each) => [each.id, each]));
  const heritages = new Map(context.heritageSources.map((each) => [each.id, each]));
  const skills = new Map(sheet.skills.map((each) => [each.id, each]));
  const classLabels = new Map(context.classSources.map((each) => [each.id, each.label]));
  const subclassValues = new Map(
    sheet.fields
      .filter((each) => Object.values(SUBCLASS_FIELDS).includes(each.id))
      .map((each) => [each.id, each.values.filter((value) => value !== "none")]),
  );
  const known = {
    subclassValues,
    ancestries,
    heritages,
    classes: new Set(context.classSources.map((each) => each.id)),
    versatile: new Set(context.heritageSources.filter((each) => each.versatile).map((each) => each.id)),
    skills,
    feats: new Map(sourceFeats.map(([, feat]) => [feat?.id, feat])),
    // every catalog entry id a feat's options write (an option needs the entry of another feat's option)
    entryIds: new Set(
      sourceFeats.flatMap(([, feat]) =>
        (feat?.options ?? [{}]).map((option) => (option.id ? `${feat.id}-${option.id}` : feat?.id)),
      ),
    ),
  };
  for (const heritage of context.heritageSources)
    for (const id of heritage.featsOf ?? [])
      if (!ancestries.has(id))
        throw new Error(`heritages.json entry ${heritage.id} opens feats of unknown ancestry "${id}"`);
  for (const [file, feat] of sourceFeats) checkFeat(file, feat, known);
  const derived = [];
  const add = (entry) => {
    derived.push({ ...entry, hideWhen: HIDDEN });
    return { derived: entry.id };
  };
  const memo = new Map();
  const once = (key, make) => {
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key);
  };

  // Slot counts: one step table on the level per distinct schedule; where classes differ, each schedule is
  // counted only for its own classes (an enum table on the class), and the slot count is the largest.
  const steps = [];
  for (const { id, label, schedule, slots } of FEAT_STEPS) {
    const groups = new Map();
    for (const each of context.classSources) {
      const levels = each.progression[schedule].filter((level) => level <= 20);
      const key = levels.join(",");
      if (!groups.has(key)) groups.set(key, { levels, classes: [] });
      groups.get(key).classes.push(each.id);
    }
    const tables = [...groups.values()].map(({ levels, classes }, index) => {
      const table = levels.map((level, at) => [level, at + 1]);
      // Below the first threshold a step table reads the first value, so a schedule starting past 1st level
      // needs its 0 first.
      if (levels[0] !== 1) table.unshift([1, 0]);
      return { table, classes, index, most: levels.length };
    });
    const slotsLabel = `${label} slots`;
    if (tables.length === 1) {
      add({ id: slots, label: slotsLabel, op: "stepTable", from: { field: "level" }, table: tables[0].table });
    } else {
      const parts = tables.map(({ table, classes, index }) => {
        const by = `${slots}_${index + 1}`;
        const named = `${slotsLabel}, schedule ${index + 1}`;
        add({ id: `${by}_levels`, label: named, op: "stepTable", from: { field: "level" }, table });
        add({
          id: `${by}_classes`,
          label: `${named} classes`,
          op: "enumTable",
          from: { field: "class" },
          table: Object.fromEntries(classes.map((each) => [each, 1])),
          default: 0,
        });
        return add({
          id: by,
          label: `${named} count`,
          op: "multiply",
          of: [{ derived: `${by}_levels` }, { derived: `${by}_classes` }],
        });
      });
      add({ id: slots, label: slotsLabel, op: "max", of: parts });
    }
    steps.push({
      id,
      label,
      kind: "catalog",
      catalog: "feats",
      filters: { type: id === "general_feats" ? ["general", "skill"] : id.replace(/_feats$/u, "") },
      max: Math.max(...tables.map((each) => each.most)),
      countFrom: { derived: slots },
      upTo: { filter: "level", value: { field: "level" } },
      when: { derived: slots },
    });
    // A feat whose options share groups with other feats' (a witch lesson) is held to its own count here: at most
    // `repeatable` (1 if unset) of its options, counted by the feat_ids filter its option entries carry.
    const types = [steps.at(-1).filters.type].flat();
    const quotas = sourceFeats
      .filter(([, feat]) => types.includes(feat.type) && feat.options?.some((option) => option.exclusive))
      .flatMap(([, feat]) => [
        { filter: "feat_ids", value: feat.id, min: 0, max: feat.repeatable ?? 1 },
        // with copyLevels, one pick per copy, so a copy's level holds
        ...(feat.copyLevels
          ? Array.from({ length: feat.repeatable }, (_, at) => ({
              filter: "feat_ids",
              value: `${feat.id}-${at + 1}`,
              min: 0,
              max: 1,
            }))
          : []),
      ]);
    if (quotas.length > 12)
      throw new Error(`the ${label} step would hold ${quotas.length} quotas, over the Engine's 12`);
    if (quotas.length) steps.at(-1).quotas = quotas;
  }
  steps[0] = {
    $comment:
      "The feat steps: one per feat type, each as many picks as the class's schedule gives at the character's level, offering feats up to that level. An ancestry feat is offered to its ancestry or versatile heritage, and a feat with a prerequisite the sheet can check only once the sheet meets it. The general step offers skill feats too.",
    ...steps[0],
  };

  // A skill's rank amount assumes every rank past untrained adds the level once and untrained adds nothing.
  const [untrained, ...ranked] = resolution.proficiencyTiers;
  if (
    resolution.proficiency?.bonus?.field !== "level" ||
    (untrained.multiplier ?? 0) !== 0 ||
    ranked.some((tier) => tier.multiplier !== 1)
  )
    throw new Error("skill rank prerequisites need the level as the proficiency bonus, added once from trained");
  const tierFlats = new Map(resolution.proficiencyTiers.map((tier) => [tier.id, tier.flat ?? 0]));

  // Prerequisite values, each emitted once.
  const isAncestry = (id) =>
    once(`is:${id}`, () => {
      const flag = `is_${snake(id)}`;
      const words = (field, labels) =>
        add({
          id: flag,
          label: `Is ${labels[0]}`,
          op: "wordsTable",
          from: { field },
          table: Object.fromEntries(labels.map((each) => [each, 1])),
        });
      if (heritages.has(id)) return words("heritage", [heritages.get(id).label]);
      const { label } = ancestries.get(id);
      const openers = context.heritageSources.filter((each) => each.featsOf?.includes(id));
      // Adopted Ancestry writes the ancestry it opens to the adopted_ancestry field, by the same label.
      const adoptable = sheet.fields.some((each) => each.id === "adopted_ancestry");
      if (!openers.length && !adoptable) return words("ancestry", [label]);
      const ways = [
        add({
          id: `${flag}_by_ancestry`,
          label: `Is ${label} by ancestry`,
          op: "wordsTable",
          from: { field: "ancestry" },
          table: { [label]: 1 },
        }),
      ];
      if (openers.length)
        ways.push(
          add({
            id: `${flag}_by_heritage`,
            label: `Takes ${label} feats by heritage`,
            op: "wordsTable",
            from: { field: "heritage" },
            table: Object.fromEntries(openers.map((each) => [each.label, 1])),
          }),
        );
      if (adoptable)
        ways.push(
          add({
            id: `${flag}_by_adoption`,
            label: `Takes ${label} feats by adoption`,
            op: "wordsTable",
            from: { field: "adopted_ancestry" },
            table: { [label]: 1 },
          }),
        );
      return add({ id: flag, label: `Takes ${label} feats`, op: "max", of: ways });
    });
  // A class feat's offer reads a flag per class that has feats: an enum table on the class field.
  const isClass = (id) =>
    once(`class:${id}`, () =>
      add({
        id: `is_class_${snake(id)}`,
        label: `Is ${classLabels.get(id)}`,
        op: "enumTable",
        from: { field: "class" },
        table: { [id]: 1 },
        default: 0,
      }),
    );
  const minus = (key, label, of) =>
    once(`minus:${key}`, () => add({ id: `minus_${key}`, label: `Minus ${label}`, op: "scale", of, multiplier: -1 }));
  const rankAmount = (id) =>
    once(`rank:${id}`, () => {
      const { label, ability } = skills.get(id);
      return add({
        id: `rank_${id}`,
        label: `${label} rank amount`,
        op: "sum",
        of: [
          { skillMod: id },
          ...(ability ? [minus(ability, attribute(ability), { abilityMod: ability })] : []),
          minus("level", "the level", { field: "level" }),
        ],
      });
    });
  const rankStep = (id, label, rank, from) => {
    const flat = tierFlats.get(rank);
    return add({
      id,
      label: `${label} ${rank} or better`,
      op: "stepTable",
      from,
      table: [
        [flat - 1, 0],
        [flat, 1],
      ],
    });
  };
  const skillAtLeast = ({ id, rank }) =>
    once(`skill:${id}:${rank}`, () => rankStep(`${id}_${rank}`, skills.get(id).label, rank, rankAmount(id)));
  // A skill feat's rank prerequisite, where a held feat lets another skill's rank stand in (rankStandIn): the
  // larger of the two amounts, the stand-in's counted only while the feat's flag is 1. Untrained amounts are 0
  // or less, so a stand-in multiplied by 0 never lifts a skill to trained.
  const standIns = new Map();
  for (const [, feat] of sourceFeats)
    for (const each of feat.rankStandIn?.for ?? []) {
      if (standIns.has(each))
        throw new Error(`two feats stand in for the ${each} rank: ${standIns.get(each).id}, ${feat.id}`);
      standIns.set(each, feat);
    }
  const skillFeatAtLeast = ({ id, rank }) => {
    const by = standIns.get(id);
    if (!by) return skillAtLeast({ id, rank });
    const other = by.rankStandIn.skill;
    const label = `${skills.get(id).label} or ${skills.get(other).label}`;
    return once(`skill:${id}:${rank}:${by.id}`, () => {
      const amount = once(`rank:${id}:${by.id}`, () =>
        add({
          id: `rank_${id}_or_${other}`,
          label: `${label} rank amount`,
          op: "max",
          of: [
            rankAmount(id),
            once(`stand-in:${by.id}`, () =>
              add({
                id: `stand_in_${snake(by.id)}`,
                label: `${skills.get(other).label} rank amount with ${by.label}`,
                op: "multiply",
                of: [rankAmount(other), { field: featField(by.id) }],
              }),
            ),
          ],
        }),
      );
      return rankStep(`${id}_${rank}_or_${other}`, label, rank, amount);
    });
  };
  const attributeAtLeast = ({ id, min }) =>
    once(`attribute:${id}:${min}`, () =>
      add({
        id: `${id}_at_least_${min}`,
        label: `${attribute(id)} +${min} or more`,
        op: "stepTable",
        from: { abilityMod: id },
        table: [
          [min - 1, 0],
          [min, 1],
        ],
      }),
    );
  // A subclass, font or sanctification prerequisite: an enum table on the field, 1 for the values asked for.
  // One value per distinct field and value set; an id over 40 characters names the values by their place.
  const enumIs = (field, ids, label) =>
    once(`enum:${field}:${ids.join(",")}`, () => {
      const values = subclassValues.get(field) ?? ENUM_PREREQUISITES[field === "divine_font" ? "font" : field][1];
      const short = field === "divine_font" ? "font" : field;
      const named = `is_${short}_${ids.map(snake).join("_")}`;
      // a label is 80 characters at most: a long list is named by the values it leaves out
      const others = values.filter((each) => !ids.includes(each));
      const said = [`${label} is ${ids.join(" or ")}`, `${label} is set, not ${others.join(" or ")}`].find(
        (each) => each.length <= 80,
      );
      if (!said) throw new Error(`${label}: the values asked for make a label over 80 characters`);
      return add({
        id: named.length <= 40 ? named : `is_${short}_${ids.map((each) => values.indexOf(each)).join("_")}`,
        label: said,
        op: "enumTable",
        from: { field },
        table: Object.fromEntries(ids.map((each) => [each, 1])),
        default: 0,
      });
    });
  const subclassIs = ({ field, is }) =>
    enumIs(field, [is].flat().sort(), sheet.fields.find((each) => each.id === field).label);
  const featField = (id) => `feat_${snake(id)}`;
  // a list of feats is named by its first and how many more (ids are 40 characters at most); two lists that
  // would share a name are refused by the Engine's own check for a repeated id
  const anyOfId = (ids) => `any_${snake(ids[0])}_or_${ids.length - 1}_more`;
  const labels = new Map(sourceFeats.map(([, feat]) => [feat.id, feat.label]));
  // an either-or of a feat and an ancestry, or a feat and a subclass's values, is named by all of it, cut to the
  // Engine's 40 characters; two conditions the cut makes one name stop the build
  const eitherIds = new Map();
  const eitherId = (feat, ...rest) => {
    const key = JSON.stringify([feat, ...rest]);
    const id = `either_${snake(feat)}_or_${rest.flat().map(snake).join("_")}`.slice(0, 40);
    if (eitherIds.has(id) && eitherIds.get(id) !== key)
      throw new Error(`two either-or prerequisites share the id ${id}: ${eitherIds.get(id)} and ${key}`);
    eitherIds.set(id, key);
    return id;
  };
  // any one of several feats (or feat entries: an Assurance option, or Assured Knowledge in its place)
  const anyOfFeats = (ids) =>
    once(`any:${ids.join(",")}`, () =>
      add({
        id: anyOfId(ids),
        // an option id (assurance-society) has no label of its own: name the first id that does
        label: `Has ${labels.get(ids.find((each) => labels.has(each)) ?? ids[0]) ?? ids[0]} or ${ids.length - 1} more`,
        op: "max",
        of: ids.map((each) => ({ field: featField(each) })),
      }),
    );
  const neededFeats = [
    ...new Set([
      ...sourceFeats.flatMap(([, feat]) => [feat.prerequisites?.feat ?? []].flat()),
      ...sourceFeats.map(([, feat]) => feat.prerequisites?.anyOf?.feat),
      ...sourceFeats.flatMap(([, feat]) => feat.prerequisites?.anyOf?.feats ?? []),
      ...sourceFeats.flatMap(([, feat]) => (feat.options ?? []).flatMap((option) => [option.feat, option.orFeat])),
      ...sourceFeats.filter(([, feat]) => feat.rankStandIn).map(([, feat]) => feat.id),
      // sameCopy: copy n of the feat reads copy n of its prerequisite (the first copy is the feat itself)
      ...sourceFeats.flatMap(([, feat]) =>
        feat.prerequisites?.sameCopy
          ? Array.from({ length: feat.repeatable - 1 }, (_, at) => `${feat.prerequisites.feat}-${at + 2}`)
          : [],
      ),
    ]),
  ]
    .filter(Boolean)
    .sort();
  // rules.json may declare a feat_<id> field a sheet number reads (Fleet's Speed, Toughness's hit points); the
  // entry with that id sets it as a prerequisite's field is set
  const declared = new Set(sheet.fields.map((each) => each.id).filter((each) => each.startsWith("feat_")));
  // A repeatable feat or option is offered one copy at a time: copy n once copy n-1 is held, which the copy
  // before it records in its own feat_<id> field.
  const copiesOf = (option) => option.repeatable ?? 1;
  const chained = new Set();
  for (const [, feat] of sourceFeats)
    for (const option of feat.options ?? [{ repeatable: feat.repeatable }]) {
      const optionId = option.id ? `${feat.id}-${option.id}` : feat.id;
      for (let copy = 1; copy < copiesOf(option); copy += 1) chained.add(copy === 1 ? optionId : `${optionId}-${copy}`);
    }
  const fields = [...new Set([...neededFeats, ...chained])]
    .sort()
    .filter((id) => !declared.has(featField(id)))
    .map((id) => ({
      id: featField(id),
      label: `Has ${labels.get(id) ?? id}`,
      type: "number",
      min: 0,
      max: 1,
      default: 0,
      hideWhen: HIDDEN,
    }));
  const flagged = (entryId) =>
    neededFeats.includes(entryId) || declared.has(featField(entryId)) || chained.has(entryId);

  // A general feat a class or doctrine gives outright (the fighter's Shield Block) is held already, so the general
  // feat step stops offering it. The offer reads who gives it, not the feat's own flag, which picking it would change.
  const givenGeneral = new Set(
    context.classSources.flatMap((each) => [...(each.grantsFeats ?? []), ...Object.values(each.doctrineFeats ?? {})]),
  );
  const unheld = (feat) =>
    once(`unheld:${feat.id}`, () => {
      const givers = context.classSources.flatMap((each) => [
        ...((each.grantsFeats ?? []).includes(feat.id) ? [isClass(each.id)] : []),
        ...Object.entries(each.doctrineFeats ?? {})
          .filter(([, given]) => given === feat.id)
          .map(([doctrine]) =>
            add({
              id: `${snake(each.id)}_${snake(doctrine)}_gives_${snake(feat.id)}`.slice(0, 40),
              label: `${each.label} (${doctrine}) gives ${feat.label}`,
              op: "multiply",
              of: [isClass(each.id), subclassIs({ field: SUBCLASS_FIELDS.doctrines, is: doctrine })],
            }),
          ),
      ]);
      const gives = add({
        id: `gives_${snake(feat.id)}`.slice(0, 40),
        label: `Class gives ${feat.label}`,
        op: "max",
        // the Engine's maximum takes two operands at least, so a single giver is padded with a zero
        of: [...givers, { const: 0 }, { const: 0 }].slice(0, Math.max(2, givers.length)),
      });
      return add({
        id: `lacks_${snake(feat.id)}`.slice(0, 40),
        label: `Lacks ${feat.label}`,
        op: "stepTable",
        from: gives,
        table: [
          [0, 1],
          [1, 0],
        ],
      });
    });

  const entries = [];
  const laterTypes = new Set();
  // what a background that grants a first copy of a feat entry needs of it: its name, its feat when the entry is
  // an option of one, and the later steps it carries
  const held = new Map();
  const offerIds = new Set();
  for (const [, feat] of sourceFeats) {
    const { id, label, level, type, skill, traits, prerequisites: needs, text, grants } = feat;
    const conditions = [
      ...(feat.ancestry ? [isAncestry(feat.ancestry)] : []),
      ...(feat.class ? [isClass(feat.class)] : []),
      ...(needs?.skill ? [type === "skill" ? skillFeatAtLeast(needs.skill) : skillAtLeast(needs.skill)] : []),
      ...(needs?.attribute ? [attributeAtLeast(needs.attribute)] : []),
      ...[needs?.feat ?? []].flat().map((each) => ({ field: featField(each) })),
      ...(needs?.ancestry ? [isAncestry(needs.ancestry)] : []),
      ...(needs?.subclass ? [subclassIs(needs.subclass)] : []),
      ...Object.entries(ENUM_PREREQUISITES).flatMap(([key, [field]]) =>
        needs?.[key]
          ? [enumIs(field, [needs[key]].flat().sort(), sheet.fields.find((each) => each.id === field).label)]
          : [],
      ),
      ...(needs?.anyOf?.subclass
        ? [
            once(
              `either:${needs.anyOf.feat}:${needs.anyOf.subclass.field}:${[needs.anyOf.subclass.is].flat().sort()}`,
              () =>
                add({
                  id: eitherId(needs.anyOf.feat, needs.anyOf.subclass.field, [needs.anyOf.subclass.is].flat().sort()),
                  label: `Has ${labels.get(needs.anyOf.feat) ?? needs.anyOf.feat} or the subclass`,
                  op: "max",
                  of: [{ field: featField(needs.anyOf.feat) }, subclassIs(needs.anyOf.subclass)],
                }),
            ),
          ]
        : []),
      ...(needs?.anyOf?.feats ? [anyOfFeats(needs.anyOf.feats)] : []),
      ...(needs?.anyOf?.feat && !needs.anyOf.subclass
        ? [
            once(`either:${needs.anyOf.feat}:${needs.anyOf.ancestry}`, () =>
              add({
                id: eitherId(needs.anyOf.feat, needs.anyOf.ancestry),
                label: `Has ${labels.get(needs.anyOf.feat) ?? needs.anyOf.feat} or is ${(heritages.get(needs.anyOf.ancestry) ?? ancestries.get(needs.anyOf.ancestry)).label}`,
                op: "max",
                of: [{ field: featField(needs.anyOf.feat) }, isAncestry(needs.anyOf.ancestry)],
              }),
            ),
          ]
        : []),
    ];
    const offeredWhenOf = (entryId, entryLabel, more) => {
      const all = [...conditions, ...more];
      return all.length > 1
        ? once(`offer:${JSON.stringify(all)}`, () => {
            // an id is 40 characters at most (Advanced School Spell's Unified Magical Theory option is longer): cut,
            // and two offers the cut makes one name stop the build
            const offerId = `offer_${snake(entryId)}`.slice(0, 40);
            if (offerIds.has(offerId)) throw new Error(`two feat offers share the id ${offerId}`);
            offerIds.add(offerId);
            return add({ id: offerId, label: `${entryLabel} offered`, op: "multiply", of: all });
          })
        : all[0];
    };
    const owner = feat.ancestry ? (ancestries.get(feat.ancestry) ?? heritages.get(feat.ancestry)).label : undefined;
    const kind =
      owner ??
      (feat.class ? classLabels.get(feat.class) : undefined) ??
      (type === "skill" && skill ? `${skills.get(skill).label} skill` : type);
    const headAt = (at) => `${ordinal(at)}-level ${kind} feat${traits?.length ? ` (${traits.join(", ")})` : ""}.`;
    const prerequisiteText = needs ? `Prerequisites: ${sentence(needs.text)}` : "";
    const rowText = [prerequisiteText, text.trim()].filter(Boolean).join(" ");
    if (rowText.length > ROW_TEXT_MAX) throw new Error(`feat ${id}'s text is over ${ROW_TEXT_MAX} characters`);
    // The summary is the head (with the level the copy is offered from), the prerequisites and as many whole
    // sentences of the text as fit.
    const summaryAt = (at) => {
      let summary = [headAt(at), prerequisiteText].filter(Boolean).join(" ");
      for (const part of text.trim().split(/(?<=\.)\s+/u)) {
        if (summary.length + 1 + part.length > SUMMARY_MAX) break;
        summary = `${summary} ${part}`;
      }
      return summary;
    };
    // A feat with options (Canny Acumen's save, Armor Proficiency's armor type) is one entry per option, each
    // with its own grants, rows and offer. A feat taken once keeps one option: the options share an exclusive
    // group. A repeatable one is taken once per option copy.
    const choices = feat.options ?? [{ repeatable: feat.repeatable, rows: feat.rows, later: feat.later }];
    for (const option of choices) {
      const optionId = option.id ? `${id}-${option.id}` : id;
      const optionLabel = option.label ? `${label} (${option.label})` : label;
      // ponytail: a repeatable feat or option is a fixed number of numbered copies (its id, then <id>-2,
      // <id>-3 ...), each offered once the one before is held, so it can be taken at most that many times.
      // Upgrade path: an Engine flag letting one catalog
      // entry be picked again at another slot would replace the copies.
      for (let copy = 1; copy <= entryCopies(feat, option); copy += 1) {
        const entryId = copy === 1 ? optionId : `${optionId}-${copy}`;
        const copyLevel = copy > 1 && feat.copyLevels ? feat.copyLevels[copy - 2] : level;
        const name = copy === 1 ? optionLabel : `${optionLabel} (${copy})`;
        // the spells the feat or this option grants outright (a fixed focus or innate spell)
        const spells = [...(feat.spells ?? []), ...(option.spells ?? [])];
        if (copy === 1)
          held.set(entryId, {
            label: name,
            parent: feat.options ? id : undefined,
            parentLabel: label,
            later: option.later,
            spells,
          });
        const offeredWhen = offeredWhenOf(entryId, name, [
          ...(option.offeredWhen ? [option.offeredWhen] : []),
          // an option for a skill is offered only while the character holds the rank in it (trained unless
          // the option says more), and while it holds the feat entry the option names
          ...(option.skill ? [skillAtLeast({ id: option.skill, rank: option.rank ?? "trained" })] : []),
          ...(option.subclass ? [subclassIs(option.subclass)] : []),
          ...(option.feat && !option.orFeat ? [{ field: featField(option.feat) }] : []),
          ...(option.orFeat ? [anyOfFeats([option.feat, option.orFeat])] : []),
          // a grouped option's copies stand alone: its copy n is one of the feat's n-th picks, whatever lesson came first
          ...(copy > 1 && !option.exclusive
            ? [{ field: featField(copy === 2 ? optionId : `${optionId}-${copy - 1}`) }]
            : []),
          ...(needs?.sameCopy && copy > 1 ? [{ field: featField(`${needs.feat}-${copy}`) }] : []),
          ...(type === "general" && givenGeneral.has(id) && entryId === id ? [unheld(feat)] : []),
        ]);
        const sets = {
          ...grants?.sets,
          ...option.grants?.sets,
          ...(flagged(entryId) ? { [featField(entryId)]: 1 } : {}),
          // a feat with options is held through any one of them
          ...(feat.options && flagged(id) ? { [featField(id)]: 1 } : {}),
        };
        let allGrants = numbered(
          withReplacement({ ...grants, ...option.grants, ...(Object.keys(sets).length ? { sets } : {}) }),
          copy,
        );
        if (spells.length) {
          const add = [...(allGrants.entries?.add ?? []), ...spellGrants(spells, `feats entry ${entryId}`)];
          allGrants = { ...allGrants, entries: { ...allGrants.entries, add } };
        }
        const variants = feat.fight ? featureVariants(feat.fight, `feats entry ${entryId}`) : [];
        const featRows = [
          { list: "features", values: { name, source: FEAT_ROW_SOURCES[type], text: rowText } },
          ...(option.rows ?? []),
        ];
        const featFilters = {
          type,
          level: copyLevel,
          ...(owner ? { ancestry: owner } : {}),
          ...(skill ? { skill: skills.get(skill).label } : {}),
          // the feat the option belongs to, which its step's quota counts
          ...(option.exclusive ? { feat_ids: feat.copyLevels ? [id, `${id}-${copy}`] : [id] } : {}),
        };
        entries.push(
          finish("feats", {
            id: entryId,
            label: name,
            summary: summaryAt(copyLevel),
            filters: featFilters,
            ...(offeredWhen ? { offeredWhen } : {}),
            // a lineage feat shares one group with every other: a character keeps one. An option naming its own
            // group shares it with other feats' options (a witch lesson, taken once by whichever lesson feat).
            ...(traits?.includes("lineage")
              ? { exclusive: "lineage" }
              : option.exclusive
                ? { exclusive: option.exclusive }
                : feat.options && !feat.repeatable
                  ? { exclusive: snake(id) }
                  : {}),
            ...(Object.keys(allGrants).length ? { grants: allGrants } : {}),
            ...(feat.fight ? { mechanics: featureMechanics(feat.fight, `feats entry ${entryId}`) } : {}),
            ...(variants.length ? { variants: variants.map((each) => `${entryId}-${each.suffix}`) } : {}),
            rows: featRows,
          }),
        );
        // each variant is used from the feat's own row and never picked on its own
        for (const variant of variants)
          entries.push(
            finish("feats", {
              id: `${entryId}-${variant.suffix}`,
              label: variant.label,
              summary: `${variant.label}: one way to use ${name}.`,
              filters: featFilters,
              rows: featRows,
              mechanics: variant.mechanics,
              variantOf: entryId,
            }),
          );
        // What the option gives at a later level (Canny Acumen's master rank at 17th): an entry the feat
        // step's "by level" step takes once this copy is picked and the character reaches that level.
        for (const later of option.later ?? []) {
          laterTypes.add(type);
          entries.push(
            finish("feats", {
              id: `${entryId}-at-${later.level}`,
              label: `${name} at ${ordinal(later.level)} level`,
              summary: `What ${name} gives from ${ordinal(later.level)} level.`,
              filters: { type: "advancement", level: later.level, feat_ids: [entryId] },
              ...(later.skill ? { offeredWhen: skillAtLeast(later.skill) } : {}),
              ...(later.grants ? { grants: withReplacement(later.grants) } : {}),
              ...(later.rows ? { rows: later.rows } : {}),
            }),
          );
        }
      }
    }
  }
  // What a feat gives at a later level, for the background that grants it: a granted entry carries no later
  // steps, so the background has its own entries (Emissary's Multilingual at 7th and 15th level), which the
  // background's by-level step takes. A choice of feats with later steps would need one per option: refused.
  // A feat granted outright (by a background or another feat) writes its rows only, so its spells would be lost:
  // refused. A subclass pick takes its granted feat's spells on itself (subclassGrants).
  for (const entry of entries)
    for (const given of entry.grants?.entries?.add ?? [])
      for (const id of given.catalog === "feats" ? given.ids : [])
        if (held.get(id)?.spells.length)
          throw new Error(`feats entry ${entry.id} grants ${id}, whose spells a granted entry does not write`);
  let backgroundLater = false;
  for (const background of context.backgroundSources ?? []) {
    const ids = typeof background.feat === "string" ? [background.feat] : (background.feat?.choose ?? []);
    if (!ids.length) throw new Error(`background ${background.id} names no skill feat`);
    for (const id of ids) {
      const grantedFeat = held.get(id);
      if (!grantedFeat) throw new Error(`background ${background.id}: ${id} is not a feats entry`);
      if (grantedFeat.spells.length && typeof background.feat === "string")
        throw new Error(`background ${background.id} grants ${id}, whose spells a granted entry does not write`);
      if (grantedFeat.later?.length && typeof background.feat !== "string")
        throw new Error(`background ${background.id} picks among feats with later steps; name one feat instead`);
      for (const later of typeof background.feat === "string" ? (grantedFeat.later ?? []) : []) {
        backgroundLater = true;
        entries.push(
          finish("feats", {
            id: `${background.id}-${id}-at-${later.level}`,
            label: `${background.label}: ${grantedFeat.label} at ${ordinal(later.level)} level`,
            summary: `What ${grantedFeat.label} gives from ${ordinal(later.level)} level through the ${background.label} background.`,
            filters: { type: "advancement", level: later.level, feat_ids: [background.id] },
            ...(later.skill ? { offeredWhen: skillAtLeast(later.skill) } : {}),
            ...(later.grants ? { grants: withReplacement(later.grants) } : {}),
            ...(later.rows ? { rows: later.rows } : {}),
          }),
        );
      }
    }
  }
  // One "by level" step after each feat step that offers a feat with something at a later level, taking it.
  for (const step of [...steps]) {
    if (![step.filters.type].flat().some((each) => laterTypes.has(each))) continue;
    steps.push({
      ...(steps.length === FEAT_STEPS.length
        ? {
            $comment:
              "What a feat picked at the step before gives from a later level, taken without asking: Canny Acumen's master rank at 17th level, Armor Proficiency's expert armor at 13th.",
          }
        : {}),
      id: `${step.id}_by_level`,
      label: `${step.label} by level`,
      kind: "catalog",
      catalog: "feats",
      filters: { type: "advancement" },
      takesAll: true,
      within: { step: step.id, filter: "feat_ids" },
      upTo: { filter: "level", value: { field: "level" } },
    });
  }
  if (backgroundLater)
    steps.push({
      $comment:
        "What the feat a background grants gives from a later level, taken without asking: Emissary's Multilingual languages at 7th and 15th level.",
      id: "background_by_level",
      label: "Background feat by level",
      kind: "catalog",
      catalog: "feats",
      filters: { type: "advancement" },
      takesAll: true,
      within: { step: "background", filter: "feat_ids" },
      upTo: { filter: "level", value: { field: "level" } },
    });
  // A background that gives a pick among feats (an Assurance skill, a craft) has the player pick it at a catalog
  // step of its own, shown only to those backgrounds and offering only their feats (the `backgrounds` filter). A
  // picked entry applies its own sets and later steps, which a choice inside a grant (`entries.choose`) would not.
  const choosers = (context.backgroundSources ?? []).filter((each) => typeof each.feat !== "string");
  if (choosers.length) {
    const byEntry = new Map();
    for (const background of choosers)
      for (const id of background.feat.choose) byEntry.set(id, [...(byEntry.get(id) ?? []), background.id]);
    for (const entry of entries)
      if (byEntry.has(entry.id)) entry.filters = { ...entry.filters, backgrounds: byEntry.get(entry.id) };
    steps.unshift({
      id: "background_feat",
      label: "Background feat",
      kind: "catalog",
      catalog: "feats",
      when: add({
        id: "background_picks_feat",
        label: "Background picks its feat",
        op: "wordsTable",
        from: { field: "background" },
        table: Object.fromEntries(choosers.map((each) => [each.label, 1])),
      }),
      within: { step: "background", filter: "backgrounds" },
    });
  }
  // the feat flags the sheet has, and what a background granting a feat sets
  const flagFields = new Set([...declared, ...fields.map((each) => each.id)]);
  const flagOf = (id) => [featField(id)].filter((each) => flagFields.has(each));
  const backgroundFeats = {
    /** `{ add }` the entry id or `{ choose }` the ids, the flags the grant sets, and the words for the summary. */
    grant(backgroundId, feat) {
      if (typeof feat === "string") {
        const entry = held.get(feat);
        return {
          add: feat,
          flags: Object.fromEntries(
            [...flagOf(feat), ...(entry.parent ? flagOf(entry.parent) : [])].map((each) => [each, 1]),
          ),
          words: entry.label,
        };
      }
      const options = feat.choose.map((each) => held.get(each));
      // a pick among options of one feat holds that feat whichever it is; a pick of different feats sets neither
      const parents = new Set(options.map((each) => each.parent));
      const parent = parents.size === 1 ? [...parents][0] : undefined;
      return {
        // a picked entry applies its own sets, so no flag is set here
        choose: feat.choose,
        flags: {},
        words:
          feat.words ??
          (parent
            ? `${options[0].parentLabel}, an option of your pick`
            : listWords(
                options.map((each) => each.label),
                "or",
              )),
      };
    },
  };
  // what the spells reuse: the same derived list and cache, so a value the feats made is not made twice
  const tools = { add, once, isClass, subclassIs, anyOfFeats, featField, feats: known.feats, subclassValues };
  return { entries, derived, fields, steps, backgroundFeats, flagFields, tools };
}

// ── Spells: the catalog, the Spells list rows, who can cast what, and the Spells steps ──
//
// A source spell, in spells/<file>.json (each file an array; the file names are the source README's):
//   { id, label, kind: "cantrip" | "spell" | "focus" | "ritual", rank: 0-10, traditions?: ["arcane" | "divine" |
//     "occult" | "primal"], traits?: [string], grantedBy?: { feat?: <feat id> | [feat ids], subclass?: { field, is },
//     domain?: <domain id>, order?: <druid order id> }, text }
// A cantrip is rank 0; a spell and a ritual rank 1 to 10; a focus spell keeps its base rank (0 for a focus cantrip).
// traditions is required for a cantrip and a spell and refused on the others; grantedBy is required for a focus
// spell and refused on the others (an innate spell is written by the feat that grants it, with `spells`). text is
// the Spells-list row's text, at most 1000 characters: the build stops on a longer one, naming the spell.
//
// Each entry writes one Spells row (name, rank, kind, prepared, text): prepared is true on a focus spell's row, so a
// fight offers it however the row was written, and false on the others. Its filters: kind, traditions (cantrips and spells),
// rank (cantrips and spells, which the Spells step's upTo caps), focus_rank or ritual_rank (never capped), and step,
// the builder step that offers it ("spells", "domain_spells", "advanced_domain_spells", a choice step such as
// "witch_hex" for its exclusive group, or "none" for a ritual).
//
// Who casts what: casts_<tradition> is the larger of the class flag of each class of that tradition (is_class_<id>)
// and witch_casts_<tradition>: an enum table on witch_patron, 1 for each patron of that tradition, times
// is_class_witch, so a patron left on a sheet that changed class teaches nothing. A spell of two or more traditions reads
// one casts_<a>_or_<b>... value (all four: casts_any_tradition), one per combination that occurs. castable_rank is
// the highest spell rank from the level (a new rank at each odd level, rank 10 at 19th, from advancement.json's
// slots) times casts_any_tradition, so a non-caster's is 0.
//
// A focus spell is offered by its grantedBy: a feat's feat_<id> flag, or, for a feat without one, the count of
// its Features rows that write the spell (a new flag would spend a field; a feat with neither is refused), or the
// larger of several feats; a subclass value times its class flag; and for Order Magic a druid order other than the
// druid's own. Several parts are multiplied into one value. A domain spell (grantedBy.domain with Domain Initiate or Advanced
// Domain) is offered at its own step, which that feat's flag shows, behind has_domain_<id>: the larger of an enum
// table on domain_1 and one on domain_2. A focus spell whose gate no caster class implies (a ranger's warden spell)
// also opens the Spells step: has_prepared_spells is the larger of casts_<tradition> and those gates. A spontaneous
// class (the bard) picks at the Repertoire step instead, which writes its rows prepared; has_prepared_spells reads a
// tradition such a class casts through its other parts (the witch patrons of that tradition).
//
// A feat, a feat option or a subclass pick with `spells: [ids]` writes those spells' rows (`grants.entries.add`), so
// the step shows them as held. A feat granted outright by a background or another feat would not write them: refused.
const TRADITIONS = ["arcane", "divine", "occult", "primal"];
const SPELL_KINDS = ["cantrip", "spell", "focus", "ritual"];
const SPELL_KEYS = new Set([
  "id",
  "label",
  "kind",
  "rank",
  "traditions",
  "traits",
  "grantedBy",
  "exclusive",
  "text",
  "fight",
]);
const GRANTED_BY_KEYS = new Set(["feat", "subclass", "domain", "order"]);
// The steps a domain spell is offered at, by the feat that grants it; each takes one spell per copy of it held.
const DOMAIN_STEPS = [
  { id: "domain_spells", label: "Domain spells", feat: "domain-initiate" },
  { id: "advanced_domain_spells", label: "Advanced domain spells", feat: "advanced-domain" },
];
// A choice every member of a class makes once, between the focus spells of one exclusive group, at its own step
// with one pick required: every witch learns patron's puppet or phase familiar.
const CHOICE_STEPS = [{ id: "witch_hex", label: "Witch hex", exclusive: "witch_familiar_hex", class: "witch" }];

function checkSpell(file, spell, seen) {
  const where = `spells/${file} entry ${spell?.id}`;
  if (typeof spell?.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/u.test(spell.id))
    throw new Error(`${where}: an id is lowercase letters, digits and single hyphens`);
  if (seen.has(spell.id)) throw new Error(`${where} repeats an id`);
  seen.add(spell.id);
  for (const key of Object.keys(spell))
    if (!SPELL_KEYS.has(key)) throw new Error(`${where} has an unknown key "${key}"`);
  if (typeof spell.label !== "string" || !spell.label.trim() || spell.label.length > 80)
    throw new Error(`${where} needs a label of at most 80 characters`);
  if (!SPELL_KINDS.includes(spell.kind)) throw new Error(`${where} has an unknown kind "${spell.kind}"`);
  const lowest = spell.kind === "spell" || spell.kind === "ritual" ? 1 : 0;
  const highest = spell.kind === "cantrip" ? 0 : 10;
  if (!Number.isInteger(spell.rank) || spell.rank < lowest || spell.rank > highest)
    throw new Error(`${where}: a ${spell.kind}'s rank is ${lowest === highest ? lowest : `${lowest} to ${highest}`}`);
  if (typeof spell.text !== "string" || !spell.text.trim()) throw new Error(`${where} needs its text`);
  if (spell.text.length > ROW_TEXT_MAX)
    throw new Error(`${where}: its text is ${spell.text.length} characters, over the ${ROW_TEXT_MAX} a row holds`);
  if (
    spell.traits !== undefined &&
    !(Array.isArray(spell.traits) && spell.traits.every((each) => typeof each === "string"))
  )
    throw new Error(`${where}: traits are a list of words`);
  const cast = spell.kind === "cantrip" || spell.kind === "spell";
  if (cast) {
    const { traditions } = spell;
    if (
      !Array.isArray(traditions) ||
      !traditions.length ||
      new Set(traditions).size !== traditions.length ||
      traditions.some((each) => !TRADITIONS.includes(each))
    )
      throw new Error(`${where}: a ${spell.kind} needs traditions, a list of ${TRADITIONS.join(", ")}`);
  } else if (spell.traditions !== undefined) throw new Error(`${where}: a ${spell.kind} has no traditions`);
  if (spell.kind === "focus") {
    const given = spell.grantedBy;
    if (!given || typeof given !== "object" || !Object.keys(given).length)
      throw new Error(`${where}: a focus spell needs grantedBy, the feat or pick that grants it`);
    for (const key of Object.keys(given))
      if (!GRANTED_BY_KEYS.has(key)) throw new Error(`${where} has an unknown grantedBy key "${key}"`);
  } else if (spell.grantedBy !== undefined)
    throw new Error(`${where}: only a focus spell has grantedBy (a feat's spells key grants the others)`);
  // a choice between focus spells (a witch's patron's puppet or phase familiar): one pick per group
  if (
    spell.exclusive !== undefined &&
    (spell.kind !== "focus" || typeof spell.exclusive !== "string" || !/^[a-z][a-z0-9_]*$/u.test(spell.exclusive))
  )
    throw new Error(`${where}: exclusive is a group id (lowercase, underscores) on a focus spell`);
}

// A spell's `fight` holds its 2e facts (README, "Spells in fights"); spellMechanics turns them into the Engine's
// mechanics, or names why the spell stays text. A later Engine feature is a change here, not a reread of the spells.
const FIGHT_KEYS = new Set([
  "actions",
  "range",
  "area",
  "targets",
  "repeat",
  "attack",
  "save",
  "damage",
  "heal",
  "vs",
  "voidHealing",
  "byDegree",
  "duration",
  "sustained",
  "temporary",
  "persistent",
  "incapacitation",
  "heightened",
  "heightenedAt",
  "boost",
  "stabilizes",
  "sparesWounded",
  "refuse",
]);
// why a spell stays text (README, "Spells in fights"): `refuse` names one, or spellMechanics reads it from the facts
const REFUSE_REASONS = new Set([
  "affliction",
  "attack-degree",
  "buff",
  "command",
  "counteract",
  "fast-healing",
  "forced-movement",
  "illusion",
  "no-fight-effect",
  "penalty",
  "random-effect",
  "reaction",
  "save-choice",
  "save-degree",
  "summon",
  "sustained-damage",
  "target-kind",
  "triggered",
  "weapon-damage",
  "zone",
]);
// the facts a refused spell may still record: how it is cast, never what it does
const REFUSE_KEEPS = new Set(["refuse", "actions", "range", "area", "targets", "attack", "save", "sustained"]);
// the keys that may differ by the actions spent, written { "1": …, "2": …, "3": … } beside an actions list
const BY_ACTIONS_KEYS = new Set(["range", "area", "targets", "heal", "damage"]);
const FIGHT_SAVES = ["fortitude", "reflex", "will"];
const FIGHT_SHAPES = ["burst", "cone", "line", "emanation"];
const FIGHT_TYPES = ["living", "undead"];
const DEGREE_BANDS = {
  criticalSuccess: "critical_success",
  success: "success",
  failure: "failure",
  criticalFailure: "critical_failure",
};
// 2e conditions the fight does not run: a spell naming only these, with no damage, healing, temporary Hit Points or
// condition the fight runs, stays text, and beside any of those it is left out
const UNRUN_CONDITIONS = new Set([
  "blinded",
  "broken",
  "concealed",
  "confused",
  "controlled",
  "dazzled",
  "deafened",
  "doomed",
  "dying",
  "encumbered",
  "fascinated",
  "hidden",
  "invisible",
  "observed",
  "petrified",
  "quickened",
  "stunned",
  "undetected",
  "unnoticed",
  "wounded",
]);
// conditions with their own way of ending (prone ends when its holder stands), which never take a spell's duration
const SELF_ENDING = new Set(["prone"]);
const FIGHT_DICE = /^[1-9]\d?d(?:4|6|8|10|12)$/u;
// a regex test turns an array into a string (["1d6"] reads "1d6"), so the type is checked first
const isFightDice = (value) => typeof value === "string" && FIGHT_DICE.test(value);
const isPlain = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const byActions = (value) =>
  isPlain(value) && Object.keys(value).length > 0 && Object.keys(value).every((key) => /^[1-3]$/u.test(key));
const atActions = (value, count) => (byActions(value) ? value[count] : value);
const onlyKeys = (value, allowed) => isPlain(value) && Object.keys(value).every((key) => allowed.includes(key));
const isAmount = (value) =>
  onlyKeys(value, ["dice", "flat"]) &&
  (value.dice !== undefined || value.flat !== undefined) &&
  (value.dice === undefined || isFightDice(value.dice)) &&
  (value.flat === undefined || (Number.isInteger(value.flat) && value.flat > 0));
const isFeet = (value) => Number.isInteger(value) && value > 0 && value % 5 === 0 && value <= 10000;
const isArea = (value) =>
  onlyKeys(value, ["shape", "size"]) && FIGHT_SHAPES.includes(value.shape) && isFeet(value.size);
const diceCount = (dice) => Number(dice.split("d")[0]);
const dieOf = (dice) => dice.split("d")[1];
// how many creatures an area holds in a fight without a board: a burst, emanation or cone one per 5 feet, a line one
// per 30, at least 1 and at most 20
const areaTargetCount = (shape, size) => Math.min(20, Math.max(1, Math.floor(size / (shape === "line" ? 30 : 5))));

/**
 * Checks a spell's `fight` facts. `conditionIds` are the fight's conditions, `creatureTags` its creature tags and
 * `damageTypes` (when given) its damage types. Throws on an unknown key, a bad value, an unknown condition or tag,
 * or an action count outside 1 to 3.
 */
export function checkSpellFight(where, spell, conditionIds, creatureTags, damageTypes) {
  const { fight } = spell;
  const fail = (message) => {
    throw new Error(`${where}: fight ${message}`);
  };
  if (!isPlain(fight)) fail("is an object of 2e facts");
  for (const key of Object.keys(fight)) if (!FIGHT_KEYS.has(key)) fail(`has an unknown key "${key}"`);
  if (fight.refuse !== undefined) {
    const unrun = /^condition:(.+)$/u.exec(fight.refuse)?.[1];
    if (!REFUSE_REASONS.has(fight.refuse) && !UNRUN_CONDITIONS.has(unrun))
      fail(
        `refuse names a reason id: ${[...REFUSE_REASONS].join(", ")} or condition:<a condition the fight doesn't run>`,
      );
    const extra = Object.keys(fight).find((key) => !REFUSE_KEEPS.has(key));
    if (extra) fail(`refuses, so it records how it is cast and nothing it does ("${extra}")`);
  }
  const listed = Array.isArray(fight.actions);
  // a refused spell that can't be cast within a turn (a reaction, or a minute or longer to cast) has no action
  // count; every other spell names its actions
  const counts = fight.refuse !== undefined && fight.actions === undefined ? [1] : [fight.actions].flat();
  if (
    !counts.length ||
    counts.some((count) => ![1, 2, 3].includes(count)) ||
    (listed && (counts.length < 2 || counts.some((count, at) => at > 0 && count <= counts[at - 1])))
  )
    fail("actions is 1, 2 or 3, or a rising list of them such as [1, 2, 3]");
  const check = (key, test, words) => {
    const value = fight[key];
    if (value === undefined) return;
    if (!byActions(value)) {
      if (!test(value)) fail(`${key} is ${words}`);
      return;
    }
    if (!listed || !BY_ACTIONS_KEYS.has(key))
      fail(`${key} by actions spent needs an actions list, and only range, area, targets, heal and damage take one`);
    for (const [count, each] of Object.entries(value)) {
      if (!counts.includes(Number(count))) fail(`${key} names ${count} actions, which actions does not list`);
      if (!test(each)) fail(`${key} for ${count} actions is ${words}`);
    }
    // every variant deals or heals something: no count may go without
    if (key === "damage" || key === "heal")
      for (const count of counts)
        if (!(count in value)) fail(`${key} leaves out the count ${count}, which actions lists`);
  };
  check("range", (value) => value === "touch" || value === "self" || isFeet(value), 'feet, "touch" or "self"');
  check("area", isArea, `{ shape: ${FIGHT_SHAPES.join(", ")}; size in feet }`);
  check("targets", (value) => Number.isInteger(value) && value >= 1 && value <= 20, "a count from 1 to 20");
  check("heal", isAmount, "{ dice, flat }, either or both");
  // several of its own targets may be one creature (a shard each), so it needs targets, and never an area or self
  if (fight.repeat !== undefined) {
    if (fight.repeat !== true) fail("repeat is true or left out");
    if (counts.some((count) => atActions(fight.targets, count) === undefined))
      fail("repeat needs targets, the picks that may be the same creature, for every action count");
    // each action count's own range and area, where they vary by actions spent
    if (counts.some((count) => atActions(fight.area, count) !== undefined || atActions(fight.range, count) === "self"))
      fail("repeat is for creatures picked one by one, not an area or self");
  }
  // Stabilize: it ends dying and does nothing else
  if (fight.stabilizes !== undefined) {
    if (fight.stabilizes !== true) fail("stabilizes is true or left out");
    const extra = Object.keys(fight).find((key) => !["stabilizes", "actions", "range", "targets"].includes(key));
    if (extra) fail(`stabilizes takes only actions, range and targets ("${extra}")`);
    if (listed || fight.range === undefined || fight.targets === undefined)
      fail("stabilizes needs one action count, range and targets");
  }
  if (fight.sparesWounded !== undefined && !(fight.sparesWounded === true && fight.heal))
    fail("sparesWounded is true, on a spell that heals");
  if (fight.attack !== undefined && fight.attack !== true) fail("attack is true or left out");
  const { save } = fight;
  if (
    save !== undefined &&
    !(onlyKeys(save, ["save", "basic"]) && FIGHT_SAVES.includes(save.save) && typeof save.basic === "boolean")
  )
    fail(`save is { save: ${FIGHT_SAVES.join(", ")}; basic: true or false }`);
  if (fight.attack && save) fail("rolls an attack or a save, not both");
  const isDamage = (each) =>
    onlyKeys(each, ["dice", "flat", "type"]) &&
    isAmount({ dice: each.dice, flat: each.flat }) &&
    typeof each.type === "string" &&
    (!damageTypes || damageTypes.includes(each.type));
  const { damage } = fight;
  check(
    "damage",
    (value) => Array.isArray(value) && value.length >= 1 && value.length <= 2 && value.every(isDamage),
    "one or two { dice, flat, type }, of the fight's damage types",
  );
  // every damage it can deal, whatever the actions spent
  const damages = (byActions(damage) ? Object.values(damage) : damage ? [damage] : []).flat();
  if (fight.vs !== undefined && !FIGHT_TYPES.includes(fight.vs)) fail(`vs is ${FIGHT_TYPES.join(" or ")}`);
  if (damages.some((each) => each.type === "vitality") && !fight.vs)
    fail("deals vitality damage, so it needs vs (whom it harms): a target with no type matches nothing");
  if (fight.voidHealing !== undefined && !(fight.voidHealing === true && damage && fight.vs === "undead"))
    fail("voidHealing is true, on damage to the undead that also reaches other creatures with void healing");
  if (damage && fight.heal && !fight.vs) fail("heals and harms, so it needs vs (whom it harms; the others are healed)");
  if (fight.byDegree !== undefined) {
    if (!isPlain(fight.byDegree) || !Object.keys(fight.byDegree).length) fail("byDegree is an object of results");
    if (fight.attack) fail("byDegree needs a save: the fight puts nothing on by the result of an attack roll");
    for (const [degree, list] of Object.entries(fight.byDegree)) {
      if (!DEGREE_BANDS[degree]) fail(`byDegree has an unknown result "${degree}"`);
      if (!save && degree !== "success") fail("byDegree without a save or an attack is its effect, under success");
      if (!Array.isArray(list) || !list.length) fail(`byDegree.${degree} is a list of conditions`);
      for (const each of list) {
        if (!onlyKeys(each, ["condition", "value", "rounds", "untilTurnStart", "endsWith"]))
          fail(`byDegree.${degree} holds { condition, value, rounds, untilTurnStart, endsWith }`);
        if (!conditionIds.has(each.condition) && !UNRUN_CONDITIONS.has(each.condition))
          fail(`byDegree.${degree} names an unknown condition "${each.condition}"`);
        if (each.value !== undefined && !(Number.isInteger(each.value) && each.value >= 1 && each.value <= 4))
          fail(`byDegree.${degree}: a condition's value is 1 to 4`);
        if (each.rounds !== undefined && !(Number.isInteger(each.rounds) && each.rounds >= 1 && each.rounds <= 100))
          fail(`byDegree.${degree}: rounds is 1 to 100`);
        if (each.untilTurnStart !== undefined && each.untilTurnStart !== true)
          fail(`byDegree.${degree}: untilTurnStart is true or left out`);
        if (
          each.endsWith !== undefined &&
          (each.endsWith === each.condition ||
            !conditionIds.has(each.endsWith) ||
            !list.some((other) => other.condition === each.endsWith))
        )
          fail(`byDegree.${degree}: endsWith names another condition of the same list, one the fight runs`);
      }
    }
  }
  const { duration } = fight;
  if (
    duration !== undefined &&
    !(
      (onlyKeys(duration, ["rounds"]) &&
        Number.isInteger(duration.rounds) &&
        duration.rounds >= 1 &&
        duration.rounds <= 100) ||
      (onlyKeys(duration, ["rounds", "of"]) && duration.rounds === 1 && duration.of === "caster") ||
      (onlyKeys(duration, ["rounds", "at"]) && duration.rounds === 1 && duration.at === "turn-start") ||
      (onlyKeys(duration, ["rounds", "at", "of"]) &&
        duration.rounds === 1 &&
        duration.at === "turn-start" &&
        duration.of === "caster")
    )
  )
    fail(
      'duration is { rounds }, { rounds: 1, of: "caster" }, { rounds: 1, at: "turn-start" } or { rounds: 1, at: "turn-start", of: "caster" }',
    );
  if (fight.sustained !== undefined && fight.sustained !== true) fail("sustained is true or left out");
  if (fight.sustained && duration) fail("is sustained or has a duration, not both");
  if (fight.temporary !== undefined && !isAmount(fight.temporary)) fail("temporary is { dice, flat }, either or both");
  // a healing cast is written without temporary Hit Points, so a spell giving both would lose them: refused
  if (fight.temporary !== undefined && fight.heal !== undefined)
    fail("heal and temporary in one cast: the healing version drops the temporary Hit Points, so leave it text");
  // a heal with no damage is written as healing alone, so a condition beside it would be lost: refused (with damage,
  // the conditions go on the harming variant)
  if (fight.heal !== undefined && fight.damage === undefined && Object.values(fight.byDegree ?? {}).flat().length)
    fail("heal and a condition in one cast: the healing version drops the condition, so leave it text with refuse");
  // nor does the healing version roll anything: an attack or a save beside it would be lost
  if (fight.heal !== undefined && fight.damage === undefined && (fight.attack || save))
    fail("heal and a roll in one cast: the healing version drops the attack or save, so leave it text with refuse");
  const { persistent } = fight;
  if (
    persistent !== undefined &&
    !(
      onlyKeys(persistent, ["dice", "type"]) &&
      isFightDice(persistent.dice) &&
      typeof persistent.type === "string" &&
      (!damageTypes || damageTypes.includes(persistent.type))
    )
  )
    fail("persistent is { dice, type }");
  if (fight.incapacitation !== undefined && fight.incapacitation !== true) fail("incapacitation is true or left out");
  if (fight.boost !== undefined) {
    const { boost } = fight;
    if (!(
      onlyKeys(boost, ["condition", "allies"]) &&
      conditionIds.has(boost.condition) &&
      Number.isInteger(boost.allies) &&
      boost.allies >= 2 &&
      boost.allies <= 20
    ))
      fail("boost is { condition: one the fight runs, allies: 2 to 20, the caster among them }");
    if (!(
      isFeet(fight.range) &&
      duration !== undefined &&
      !listed &&
      ["cantrip", "focus"].includes(spell.kind) &&
      spell.rank === 0
    ))
      fail("boost is for a cantrip that costs nothing, with one action count, a range in feet and a duration");
    const extra = [
      "area",
      "targets",
      "repeat",
      "attack",
      "save",
      "damage",
      "heal",
      "vs",
      "byDegree",
      "temporary",
      "persistent",
      "sustained",
    ].find((key) => fight[key] !== undefined);
    if (extra) fail(`boost puts a condition on picked allies and nothing else ("${extra}")`);
  }
  if (
    fight.vs !== undefined &&
    (spell.traits ?? []).some((trait) => trait === "vitality" || trait === "void") &&
    !creatureTags.has("void_healing")
  )
    fail('tells the living from the undead by vitality or void, and the fight has no "void_healing" tag');
  if ((spell.traits ?? []).includes("mental") && !creatureTags.has("mindless"))
    fail('is mental, which the mindless ignore, and the fight has no "mindless" tag');
  const automatic = spell.kind === "cantrip" || spell.kind === "focus";
  if (fight.heightened !== undefined) {
    const { every, add } = fight.heightened;
    if (!onlyKeys(fight.heightened, ["every", "add"]) || !Number.isInteger(every) || every < 1 || every > 4)
      fail("heightened is { every: 1 to 4 ranks, add }");
    if (!onlyKeys(add, ["damage", "heal", "temporary", "targets", "area"]) || !Object.keys(add).length)
      fail("heightened.add holds damage, heal, temporary, targets or area");
    const addAmount = (value) => isAmount(value);
    if (add.damage !== undefined) {
      if (!damage) fail("heightened adds damage to a spell that deals none");
      const addsOne = (value) => Array.isArray(value) && value.length === 1 && addAmount(value[0]);
      if (byActions(add.damage)) {
        if (!listed) fail("heightened.add.damage by actions spent needs an actions list");
        for (const [count, one] of Object.entries(add.damage))
          if (!counts.includes(Number(count)) || !addsOne(one))
            fail(`heightened.add.damage for ${count} actions is one { dice, flat }, added to the first damage`);
        for (const count of counts)
          if (!(count in add.damage)) fail(`heightened.add.damage leaves out the count ${count}, which actions lists`);
      } else if (!addsOne(add.damage)) fail("heightened.add.damage is one { dice, flat }, added to the first damage");
    }
    for (const key of ["heal", "targets"]) {
      const value = add[key];
      if (value === undefined) continue;
      if (fight[key] === undefined) fail(`heightened adds ${key} to a spell that has none`);
      const test = key === "heal" ? addAmount : (one) => Number.isInteger(one) && one >= 1 && one <= 10;
      const each = byActions(value) ? Object.entries(value) : [[null, value]];
      if (byActions(value) && !listed) fail(`heightened.add.${key} by actions spent needs an actions list`);
      for (const [count, one] of each)
        if ((count !== null && !counts.includes(Number(count))) || !test(one)) fail(`heightened.add.${key} is bad`);
      if (key === "heal" && byActions(value))
        for (const count of counts)
          if (!(count in value)) fail(`heightened.add.heal leaves out the count ${count}, which actions lists`);
    }
    if (add.temporary !== undefined && !(fight.temporary && addAmount(add.temporary)))
      fail("heightened.add.temporary is { dice, flat } on a spell that grants temporary Hit Points");
    // a slot's extra ranks grow one amount, and a damaging spell's is its damage
    if (add.temporary !== undefined && damage)
      fail("heightened.add.temporary is for a spell with no damage: the fight would grow the damage alone");
    if (add.area !== undefined && !(fight.area && isFeet(add.area) && every === 1))
      fail("heightened.add.area is feet added each rank to a spell with an area");
    if (automatic) {
      // a cantrip or focus spell heightens by itself, and the Engine's scales adds only more of the amount's own die
      const grows = (base, more) =>
        base?.dice && more?.dice && more.flat === undefined && dieOf(base.dice) === dieOf(more.dice);
      const healGrows = (count) => grows(atActions(fight.heal, count), atActions(add.heal, count));
      if (
        Object.keys(add).some((key) => key !== "damage" && key !== "heal") ||
        (add.damage &&
          !counts.every((count) => grows(atActions(damage, count)?.[0], atActions(add.damage, count)?.[0]))) ||
        (add.heal && !counts.every(healGrows))
      )
        fail(`heightened: a ${spell.kind} grows only by more of its own damage or healing dice`);
    }
  }
  if (fight.heightenedAt !== undefined) {
    if (spell.kind !== "spell") fail("heightenedAt is for a spell cast from slots");
    if (!isPlain(fight.heightenedAt) || !Object.keys(fight.heightenedAt).length)
      fail('heightenedAt is { "<rank>": what changes }');
    for (const [rank, change] of Object.entries(fight.heightenedAt)) {
      const at = Number(rank);
      if (!/^\d+$/u.test(rank) || at <= spell.rank || at > 10)
        fail(`heightenedAt rank ${rank} is above ${spell.rank}, at most 10`);
      if (!onlyKeys(change, ["targets", "area", "damage"]) || !Object.keys(change).length)
        fail(`heightenedAt.${rank} holds targets, area or damage`);
      if (
        change.targets !== undefined &&
        !(Number.isInteger(change.targets) && change.targets >= 1 && change.targets <= 20)
      )
        fail(`heightenedAt.${rank}.targets is a count from 1 to 20`);
      if (change.area !== undefined && !(fight.area && isFeet(change.area)))
        fail(`heightenedAt.${rank}.area is the area's size in feet`);
      if (change.damage !== undefined && !(damage && Array.isArray(change.damage) && change.damage.every(isDamage)))
        fail(`heightenedAt.${rank}.damage is a damage list`);
    }
  }
}

// The tags a spell passes over for its traits: a mental one does nothing to the mindless.
const sparedByTraits = (spell) => ((spell.traits ?? []).includes("mental") ? ["mindless"] : []);

/**
 * The Engine mechanics a spell's `fight` maps to: `mechanics` for one way to cast it, `variants` ({ id, label,
 * mechanics }) for several (actions spent, or heal and harm), or `text` naming why it stays text.
 * A spell with no `fight` gives {}.
 */
export function spellMechanics(spell) {
  const { fight } = spell;
  if (!fight) return {};
  if (fight.refuse) return { text: fight.refuse };
  if (fight.incapacitation) return { text: "incapacitation" };
  if ((spell.traits ?? []).includes("summon")) return { text: "summon" };
  // a condition on the caster and the allies it picks within range, for as long as the duration says (Courageous Anthem)
  if (fight.boost) {
    const { duration } = fight;
    const spared = sparedByTraits(spell);
    return {
      mechanics: {
        kind: "buff",
        actions: fight.actions,
        range: fight.range,
        targets: "ally",
        targetCount: fight.boost.allies,
        applies: [
          { condition: fight.boost.condition, duration: duration.of ? { ...duration, of: "source" } : duration },
        ],
        ...(spared.length ? { targetTypes: { not: { tags: spared } } } : {}),
      },
    };
  }
  const effects = Object.values(fight.byDegree ?? {}).flat();
  const steadies = fight.stabilizes;
  const effect = steadies || fight.damage || fight.heal || fight.temporary;
  const unrun = effects.find((each) => UNRUN_CONDITIONS.has(each.condition));
  const run = effects.filter((each) => !UNRUN_CONDITIONS.has(each.condition));
  if (!effect && unrun && !run.length) return { text: `condition:${unrun.condition}` };
  if (!effect && !effects.length) return { text: fight.persistent ? "persistent-only" : "no-fight-effect" };

  const counts = [fight.actions].flat();
  const automatic = spell.kind === "cantrip" || spell.kind === "focus";
  const cost =
    spell.kind === "spell"
      ? [{ pool: `slots_${spell.rank}`, amount: 1 }]
      : spell.kind === "focus" && spell.rank > 0
        ? [{ pool: "focus_points", amount: 1 }]
        : undefined;
  const { every = 1, add = {} } = fight.heightened ?? {};
  // what a heightened cantrip or focus spell adds: its own dice, by cantrip_rank from its own rank
  const scales = (more) => {
    const from = Math.max(spell.rank, 1);
    const table = [];
    for (let rank = from; rank <= 10; rank += 1) {
      const dice = Math.floor((rank - from) / every) * diceCount(more.dice);
      if (!table.length || table.at(-1)[1] !== dice) table.push([rank, dice]);
    }
    return { from: { derived: "cantrip_rank" }, table };
  };
  const other = { living: "undead", undead: "living" };
  // one way to cast it: `count` actions, its healing (`heals`) or the rest
  const way = (count, heals) => {
    const range = atActions(fight.range, count);
    const area = atActions(fight.area, count);
    const targets = atActions(fight.targets, count);
    const mechanics = {
      kind: heals ? "heal" : steadies ? "utility" : fight.damage ? "attack" : fight.save ? "debuff" : "buff",
      actions: count,
    };
    if (range !== undefined) mechanics.range = range === "self" ? 0 : range === "touch" ? 5 : range;
    if (area)
      mechanics.area =
        area.shape === "emanation"
          ? { shape: "burst", size: area.size, around: true }
          : { shape: area.shape, size: area.size };
    if (range === "self" && !area) mechanics.targets = "self";
    else if (heals || steadies || (fight.temporary && !fight.damage)) mechanics.targets = "ally";
    if (steadies) mechanics.stabilizes = true;
    if (heals && fight.sparesWounded) mechanics.sparesWounded = true;
    const damage = atActions(fight.damage, count);
    const amount = heals ? atActions(fight.heal, count) : damage?.[0];
    if (amount) mechanics.amount = { dice: amount.dice, flat: amount.flat };
    if (!heals && damage) {
      mechanics.damageType = damage[0].type;
      if (damage[1]) mechanics.plus = [damage[1]];
    }
    if (!heals) {
      if (fight.attack) mechanics.attackRoll = true;
      else if (fight.save) mechanics.save = { save: fight.save.save, onSuccess: fight.save.basic ? "basic" : "none" };
      else if (fight.damage) mechanics.autoHit = true;
      const applies = Object.entries(fight.byDegree ?? {}).flatMap(([degree, list]) =>
        list
          .filter((each) => !UNRUN_CONDITIONS.has(each.condition))
          .map((each) => ({
            condition: each.condition,
            value: each.value,
            on: fight.save ? [DEGREE_BANDS[degree]] : undefined,
            duration: each.untilTurnStart
              ? { rounds: each.rounds ?? 1, at: "turn-start" }
              : each.rounds
                ? { rounds: each.rounds }
                : SELF_ENDING.has(each.condition)
                  ? "instant"
                  : fight.sustained
                    ? { rounds: 1, of: "source" }
                    : fight.duration
                      ? { ...fight.duration, of: fight.duration.of && "source" }
                      : "instant",
            endsWith: each.endsWith,
          })),
      );
      if (applies.length) mechanics.applies = applies;
      if (fight.temporary) mechanics.temporary = { dice: fight.temporary.dice, flat: fight.temporary.flat };
    }
    // whom it reaches: vs is whom the damage harms, and a heal beside it mends the other kind
    const whom = heals && fight.damage ? other[fight.vs] : fight.vs;
    // A creature with void healing, whatever its type: vitality doesn't mend it, void doesn't harm it, and void that
    // mends the undead mends it too. Damage to the undead reaches it only where the spell says so (voidHealing).
    const traits = spell.traits ?? [];
    const energy = traits.includes("vitality") || traits.includes("void");
    const widened = whom === "undead" && (heals ? energy : fight.voidHealing);
    const spared = [...sparedByTraits(spell), ...(energy && whom === "living" ? ["void_healing"] : [])];
    const targetTypes = {
      is: whom ? { types: [whom], tags: widened ? ["void_healing"] : undefined } : undefined,
      not: spared.length ? { tags: spared } : undefined,
    };
    if (whom || targetTypes.not) mechanics.targetTypes = targetTypes;
    if (area) mechanics.targetCount = areaTargetCount(area.shape, area.size);
    else if (targets) mechanics.targetCount = targets;
    if (fight.repeat) mechanics.targetsRepeat = true;
    if (cost) mechanics.cost = cost;
    // heightening
    const more = heals ? atActions(add.heal, count) : fight.damage ? atActions(add.damage, count)?.[0] : add.temporary;
    if (automatic) {
      if (more) mechanics.scales = scales(more);
    } else {
      if (more) {
        mechanics.perCostStep = { dice: more.dice, flat: more.flat };
        if (every > 1) mechanics.perCostStepsEvery = every;
      }
      const moreTargets = atActions(add.targets, count);
      if (moreTargets) {
        mechanics.targetsPerCostStep = moreTargets;
        if (every > 1) mechanics.targetsPerCostStepsEvery = every;
      }
      if (add.area && mechanics.area) mechanics.area.sizePerCostStep = add.area;
    }
    if (fight.sustained) mechanics.sustains = { budget: "actions" };
    return JSON.parse(JSON.stringify(mechanics));
  };

  const split = !!(fight.damage && fight.heal);
  // One cast that heals one kind and harms the other over an area (Heal's 3 actions) can't be split: each half
  // would be a cast of its own, paid twice, and the area never takes in its caster. Those counts stay text.
  const castable = split ? counts.filter((count) => !atActions(fight.area, count)) : counts;
  if (!castable.length) return { text: "split-area" };
  const ways = castable.flatMap((count) =>
    (split ? [true, false] : [!!fight.heal]).map((heals) => {
      // with one action count the heal names whom it mends, or it would take its parent's id
      const healsWhom = split && heals && counts.length === 1 ? other[fight.vs] : "";
      const words = [
        counts.length > 1 ? `${count} action${count > 1 ? "s" : ""}` : "",
        split && !heals ? `against the ${fight.vs}` : "",
        healsWhom ? `healing the ${healsWhom}` : "",
      ].filter(Boolean);
      const suffix = [counts.length > 1 ? count : "", split && !heals ? fight.vs : "", healsWhom]
        .filter(Boolean)
        .join("-");
      return {
        id: suffix ? `${spell.id}-${suffix}` : spell.id,
        label: words.length ? `${spell.label} (${words.join(", ")})` : spell.label,
        mechanics: way(count, heals),
      };
    }),
  );
  // The Engine charges a variant to the row it is cast from, that is to its parent's cost: the parent carries the
  // cost as a utility nobody takes, and each variant names it too, so it is upcast from the same pool family.
  if (ways.length > 1) return { ...(cost ? { mechanics: { kind: "utility", cost } } : {}), variants: ways };
  // Heightened (Xth) is recorded, not emitted: a variant's own cost is not what the Engine charges, so a variant
  // per rank would be cast from the base slot. MODELING leaves that heightening to the Game Master.
  return { mechanics: ways[0].mechanics };
}

/**
 * The spells catalog's entries, the derived values that gate them, and the Spells steps. `tools` are the feat
 * parts' own (featParts), so the class flags and subclass values are shared.
 */
function spellParts(sourceSpells, context, definition, tools) {
  const { sheet } = definition;
  const { add, once, isClass, subclassIs, anyOfFeats, featField, feats, subclassValues } = tools;
  const seen = new Set();
  const { combat } = definition;
  const conditionIds = new Set(combat.conditions.map((each) => each.condition));
  const creatureTags = new Set((combat.creatureTypes?.tags ?? []).map((each) => each.id));
  for (const [file, spell] of sourceSpells) {
    checkSpell(file, spell, seen);
    if (spell.fight !== undefined)
      checkSpellFight(`spells/${file} entry ${spell.id}`, spell, conditionIds, creatureTags, combat.damageTypes);
  }
  const groups = Object.groupBy(
    sourceSpells.filter(([, spell]) => spell.exclusive),
    ([, spell]) => spell.exclusive,
  );
  for (const [group, members] of Object.entries(groups))
    if (members.length < 2) throw new Error(`spells: the exclusive group ${group} holds one spell; a choice needs two`);
  const flags = context.featFlags;
  const fieldValues = (id) => sheet.fields.find((each) => each.id === id)?.values.filter((value) => value !== "none");

  // casts_<tradition>: each class of the tradition, and the witch patrons that teach it. Every value that reads a
  // subclass field is also multiplied by its class's flag: a hidden field keeps its value when the class changes
  // (a cleric's stored sheet may still say witch_patron "faith"), so the field alone never opens a spell.
  const casters = context.classSources.filter((each) => each.spellcasting);
  const castsOf = new Map();
  // each tradition's parts, which the Spells step's gate reads without the spontaneous classes
  const partsOf = new Map();
  for (const tradition of TRADITIONS) {
    const classes = casters.filter((each) => each.spellcasting.tradition === tradition);
    const patronClasses = casters.filter((each) =>
      (each.patrons ?? []).some((patron) => patron.tradition === tradition),
    );
    const parts = [
      ...classes.map((each) => isClass(each.id)),
      ...patronClasses.map((each) =>
        add({
          id: `${snake(each.id)}_casts_${tradition}`,
          label: `${each.label} whose patron teaches ${tradition} spells`,
          op: "multiply",
          of: [
            add({
              id: `${snake(each.id)}_patron_${tradition}`,
              label: `Patron teaches ${tradition} spells`,
              op: "enumTable",
              from: { field: SUBCLASS_FIELDS.patrons },
              table: Object.fromEntries(
                each.patrons.filter((patron) => patron.tradition === tradition).map((patron) => [patron.id, 1]),
              ),
              default: 0,
            }),
            isClass(each.id),
          ],
        }),
      ),
    ];
    // a max takes two values at least: padded with 0, so a tradition no class casts reads 0 (a spell of only
    // that tradition stops the build below)
    const casts = add({
      id: `casts_${tradition}`,
      label: `Casts ${tradition} spells`,
      op: "max",
      of: [...parts, { const: 0 }, { const: 0 }].slice(0, Math.max(2, parts.length)),
    });
    if (parts.length) castsOf.set(tradition, casts);
    partsOf.set(tradition, parts);
  }
  const castsAny = add({
    id: "casts_any_tradition",
    label: "Casts spells",
    op: "max",
    of: TRADITIONS.map((each) => ({ derived: `casts_${each}` })),
  });
  const castsAll = (where, traditions) => {
    const nobody = traditions.filter((each) => !castsOf.get(each));
    if (nobody.length === traditions.length)
      throw new Error(`${where}: no class casts ${listWords(traditions, "or")} spells, so no class can be offered it`);
    const sorted = TRADITIONS.filter((each) => traditions.includes(each) && castsOf.get(each));
    if (sorted.length === 1) return castsOf.get(sorted[0]);
    if (sorted.length === TRADITIONS.length) return castsAny;
    return once(`casts:${sorted}`, () =>
      add({
        id: `casts_${sorted.join("_or_")}`,
        label: `Casts ${listWords(sorted, "or")} spells`,
        op: "max",
        of: sorted.map((each) => castsOf.get(each)),
      }),
    );
  };

  // castable_rank: the highest rank a caster casts at its level, 0 for a non-caster
  const { slots } = context.advancementRules;
  const rankTable = [];
  for (let rank = 1; rank * 2 - 1 < slots.top.level; rank += 1) rankTable.push([rank * 2 - 1, rank]);
  rankTable.push([slots.top.level, slots.top.rank]);
  add({
    id: "castable_rank",
    label: "Highest spell rank to cast",
    op: "multiply",
    of: [
      add({
        id: "spell_rank_by_level",
        label: "Spell rank by level",
        op: "stepTable",
        from: { field: "level" },
        table: rankTable,
      }),
      castsAny,
    ],
  });

  // a focus spell's gate: its feat (or the larger of several), its subclass value, and Order Magic's other orders
  const casterIds = new Set(casters.map((each) => each.id));
  const fieldOwner = (field) => {
    const family = Object.keys(SUBCLASS_FIELDS).find((key) => SUBCLASS_FIELDS[key] === field);
    return context.classSources.find((each) =>
      family === "doctrines" ? each.progression?.doctrines : each[family]?.length,
    );
  };
  // a subclass value, with its class: a list of every value is the class alone
  const subclassGate = (subclass) => {
    const owner = fieldOwner(subclass.field);
    if (!owner) throw new Error(`no class picks ${subclass.field}`);
    const ids = [subclass.is].flat();
    const all = subclassValues.get(subclass.field).every((value) => ids.includes(value));
    return all ? [isClass(owner.id)] : [subclassIs(subclass), isClass(owner.id)];
  };
  const gateIds = new Map();
  const grantedIds = new Set();
  const openers = [];
  const focusGate = (where, given, spellId) => {
    const featIds = [given.feat ?? []].flat();
    // A feat without a flag is read by the Features rows of its entries that write this spell (Hymn of Healing's
    // row, or each lesson feat's Lesson of Life row), so a spell a feat writes outright shows as held without a
    // field spent. A feat that neither has a flag nor writes the spell would need a new field: refused.
    const rowsOf = (id) =>
      featRows(feats.get(id))
        .filter((row) => row.spells.includes(spellId))
        .map((row) => featRowCount(row.name));
    for (const id of featIds) {
      if (!feats.has(id)) throw new Error(`${where}: grantedBy names unknown feat "${id}"`);
      if (!flags.has(featField(id)) && !rowsOf(id).length)
        throw new Error(
          `${where}: grantedBy reads ${featField(id)}, which the sheet does not have (a new flag spends a field), and the feat does not write the spell with spells`,
        );
    }
    const unflagged = featIds.some((id) => !flags.has(featField(id)));
    if (unflagged && (given.subclass || given.domain || given.order))
      throw new Error(`${where}: a feat read by its Features rows goes alone in grantedBy`);
    if (given.subclass !== undefined) {
      const values = subclassValues.get(given.subclass?.field);
      const ids = [given.subclass?.is].flat();
      if (
        !values ||
        Object.keys(given.subclass).length !== 2 ||
        !ids.length ||
        ids.some((each) => !values.includes(each))
      )
        throw new Error(`${where}: grantedBy.subclass is { field: a subclass field, is: one of its values or a list }`);
    }
    if (given.domain !== undefined) {
      const step = DOMAIN_STEPS.find((each) => each.feat === given.feat);
      if (!step || given.subclass || given.order)
        throw new Error(
          `${where}: a domain spell is granted by ${DOMAIN_STEPS.map((each) => each.feat).join(" or ")} and a domain only`,
        );
      if (!fieldValues("domain_1")?.includes(given.domain) || !fieldValues("domain_2")?.includes(given.domain))
        throw new Error(`${where}: grantedBy.domain "${given.domain}" is not a domain`);
      const domain = snake(given.domain);
      const on = (field) =>
        add({
          id: `${field}_is_${domain}`,
          label: `${sheet.fields.find((each) => each.id === field).label} is ${given.domain}`,
          op: "enumTable",
          from: { field },
          table: { [given.domain]: 1 },
          default: 0,
        });
      const offeredWhen = once(`domain:${given.domain}`, () =>
        add({
          id: `has_domain_${domain}`,
          label: `Has the ${given.domain} domain`,
          op: "max",
          of: [on("domain_1"), on("domain_2")],
        }),
      );
      return { offeredWhen, step: step.id };
    }
    if (given.order !== undefined) {
      if (featIds.length !== 1 || !fieldValues("druid_order")?.includes(given.order))
        throw new Error(
          `${where}: grantedBy.order is a druid order, with the one feat that opens other orders' spells`,
        );
    }
    const rowRefs = featIds.flatMap((id) => (flags.has(featField(id)) ? [{ field: featField(id) }] : rowsOf(id)));
    if (rowRefs.length > 12) throw new Error(`${where}: grantedBy reads ${rowRefs.length} rows, over a sum's 12`);
    const parts = [
      ...(unflagged
        ? [
            rowRefs.length === 1
              ? rowRefs[0]
              : once(`rows:${spellId}`, () => {
                  // an id is 40 characters at most: cut, and two spells the cut gives one id stop the build
                  const grantedId = `granted_${snake(spellId)}`.slice(0, 40);
                  if (grantedIds.has(grantedId))
                    throw new Error(`${where}: two granted values share the id ${grantedId}`);
                  grantedIds.add(grantedId);
                  return add({
                    id: grantedId,
                    label: `Holds a feat that grants ${spellId}`.slice(0, 80),
                    op: "sum",
                    of: rowRefs,
                  });
                }),
          ]
        : featIds.length === 1
          ? [{ field: featField(featIds[0]) }]
          : featIds.length
            ? [anyOfFeats([...featIds].sort())]
            : []),
      ...(given.subclass ? subclassGate(given.subclass) : []),
      ...(given.order
        ? [
            once(`not-order:${given.order}`, () =>
              add({
                id: `druid_order_not_${snake(given.order)}`,
                label: `Druid order is not ${given.order}`,
                op: "enumTable",
                from: { field: "druid_order" },
                table: { [given.order]: 0 },
                default: 1,
              }),
            ),
          ]
        : []),
    ];
    const offeredWhen =
      parts.length === 1
        ? parts[0]
        : once(`gate:${JSON.stringify(parts)}`, () => {
            // named by what it reads besides the class flag
            const id = `gate_${parts
              .filter((part) => !/^is_class_/u.test(part.derived ?? ""))
              .map((part) => (part.field ?? part.derived).replace(/^feat_/u, ""))
              .join("_")}`.slice(0, 40);
            if (gateIds.has(id)) throw new Error(`${where}: two spell gates share the id ${id}`);
            gateIds.set(id, true);
            return add({
              id,
              label: `Granted by ${featIds.join(" or ") || "the subclass"}`,
              op: "multiply",
              of: parts,
            });
          });
    // a gate no caster class implies opens the Spells step (a ranger's Initiate Warden)
    const implied =
      (featIds.length && featIds.every((id) => casterIds.has(feats.get(id).class))) ||
      (given.subclass && casterIds.has(fieldOwner(given.subclass.field)?.id));
    if (!implied && !openers.some((each) => JSON.stringify(each) === JSON.stringify(offeredWhen)))
      openers.push(offeredWhen);
    return { offeredWhen, step: "spells" };
  };

  const entries = [];
  const domainSteps = new Set();
  for (const [file, spell] of sourceSpells) {
    const { id, label, kind, rank, traditions, traits, grantedBy, text } = spell;
    const where = `spells/${file} entry ${id}`;
    const cast = kind === "cantrip" || kind === "spell";
    const gate = kind === "focus" ? focusGate(where, grantedBy, id) : undefined;
    if (gate && gate.step !== "spells") domainSteps.add(gate.step);
    const offeredWhen = cast ? castsAll(where, [...traditions].sort()) : gate?.offeredWhen;
    const kindWords =
      kind === "cantrip"
        ? "Cantrip"
        : kind === "focus" && rank === 0
          ? "Focus cantrip"
          : `Rank ${rank} ${kind === "focus" ? "focus spell" : kind}`;
    const about = [cast ? [...traditions].sort().join(", ") : "", (traits ?? []).join(", ")].filter(Boolean).join("; ");
    let summary = `${kindWords}${about ? ` (${about})` : ""}.`;
    for (const part of text.trim().split(/(?<=\.)\s+/u)) {
      if (summary.length + 1 + part.length > SUMMARY_MAX) break;
      summary = `${summary} ${part}`;
    }
    const { mechanics, variants = [] } = spellMechanics(spell);
    // repertoire: false on every catalog row, since the bard's Prepared spells step filters on it and the Engine's mark
    // step reads a row's own cell, never the column's default; the Repertoire step stamps it true
    const rows = [
      { list: "spells", values: { name: label, rank, kind, prepared: kind === "focus", repertoire: false, text } },
    ];
    entries.push(
      finish("spells", {
        id,
        label,
        summary,
        filters: {
          kind,
          ...(cast ? { traditions: [...traditions].sort(), rank } : {}),
          ...(kind === "focus" ? { focus_rank: rank } : {}),
          ...(kind === "ritual" ? { ritual_rank: rank } : {}),
          step:
            CHOICE_STEPS.find((each) => each.exclusive === spell.exclusive)?.id ??
            gate?.step ??
            (kind === "ritual" ? "none" : "spells"),
        },
        ...(offeredWhen ? { offeredWhen } : {}),
        ...(spell.exclusive ? { exclusive: spell.exclusive } : {}),
        // a focus spell's row is always prepared, so the fight offers it however the row was written
        rows,
        ...(mechanics ? { mechanics } : {}),
        ...(variants.length ? { variants: variants.map((each) => each.id) } : {}),
      }),
    );
    // each way to cast it is a variant on the menu, cast from this spell's row; no step offers a variant
    for (const variant of variants)
      entries.push(
        finish("spells", {
          id: variant.id,
          label: variant.label,
          summary: `${variant.label}: one way to cast ${label}.`,
          filters: { step: "none" },
          rows,
          mechanics: variant.mechanics,
          variantOf: id,
        }),
      );
  }

  // A prepared caster (and a ranger with a warden spell) picks at the Spells step, whose rows are written unprepared
  // but for focus spells; a spontaneous caster (the bard) at the Repertoire step, which stamps its rows prepared, since
  // it casts any spell it knows. The Spells step's gate is each tradition's casts_<tradition>, or, for a tradition a
  // spontaneous class casts, that tradition's other parts (the occult witch patrons), and the gates no caster class
  // implies. The Engine's maximum takes at most 12 values.
  const spontaneous = new Set(
    casters.filter((each) => each.spellcasting.kind === "spontaneous").map((each) => JSON.stringify(isClass(each.id))),
  );
  const preparedParts = TRADITIONS.flatMap((tradition) => {
    const parts = partsOf.get(tradition);
    const kept = parts.filter((part) => !spontaneous.has(JSON.stringify(part)));
    return kept.length === parts.length ? [{ derived: `casts_${tradition}` }] : kept;
  });
  const openingValues = preparedParts.length + openers.length;
  if (openingValues > 12)
    throw new Error(
      `has_prepared_spells would read ${openingValues} values (${preparedParts.length} of the casters and ${openers.length} gates no caster class implies), over a maximum's 12`,
    );
  const hasPreparedSpells = add({
    id: "has_prepared_spells",
    label: "Has spells to pick at the Spells step",
    op: "max",
    of: [...preparedParts, ...openers],
  });
  const spontaneousGate = [...spontaneous].map((each) => JSON.parse(each));
  const spellStep = {
    min: 0,
    max: 60,
    filters: { kind: ["cantrip", "spell", "focus"], step: "spells" },
    upTo: { filter: "rank", value: { derived: "castable_rank" } },
  };
  // The Prepared spells steps' counts and gates. The prepared caster's step needs spell slots (a warden ranger picks
  // focus spells only and has none), and a bard, who has slots, marks at its own step.
  const slotsTotal = add({
    id: "slots_total",
    label: "Spell slots in all",
    op: "sum",
    of: Array.from({ length: 10 }, (_, rank) => ({ field: `slots_${rank + 1}_max` })),
  });
  const preparesIntoSlots = add({
    id: "prepares_into_slots",
    label: "Prepares spells into slots",
    op: "min",
    of: [hasPreparedSpells, slotsTotal],
  });
  // The bard's step is written for one spontaneous caster class; a second would need its own gate.
  if (spontaneousGate.length > 1)
    throw new Error(
      `the bard's Prepared spells step reads one spontaneous caster class, and the package has ${spontaneousGate.length}`,
    );
  const steps = [
    {
      $comment:
        "The spells a prepared caster can cast, picked by hand: cantrips and spells of the class's tradition (a witch's by the patron) up to the highest rank it casts at its level, and focus spells behind the feat or pick that grants them. A spell a feat or pick grants outright is already on the sheet and shows as held. Rituals are added from the Spells list's own picker.",
      id: "spells",
      label: "Spells",
      kind: "catalog",
      catalog: "spells",
      ...spellStep,
      when: hasPreparedSpells,
    },
    // a spontaneous caster's step, when the package has one
    ...(spontaneousGate.length
      ? [
          {
            $comment:
              "The spells a spontaneous caster knows, picked as at the Spells step. Each is written prepared, since the caster can cast any spell it knows, and marked as a repertoire pick so the bard's Prepared spells step leaves it out.",
            id: "repertoire",
            label: "Spell repertoire",
            kind: "catalog",
            catalog: "spells",
            ...spellStep,
            stamp: { prepared: true, repertoire: true },
            when:
              spontaneousGate.length === 1
                ? spontaneousGate[0]
                : add({
                    id: "casts_spontaneously",
                    label: "Casts spells spontaneously",
                    op: "max",
                    of: spontaneousGate,
                  }),
          },
        ]
      : []),
    // a choice step only when its group's spells are there, as a domain step only when a domain spell is
    ...CHOICE_STEPS.filter((each) => groups[each.exclusive]).map(({ id, label, class: cls }) => ({
      $comment: `Every ${cls} picks one of these focus spells; another class never sees the step.`,
      id,
      label,
      kind: "catalog",
      catalog: "spells",
      min: 1,
      max: 1,
      filters: { kind: "focus", step: id },
      when: isClass(cls),
    })),
    ...DOMAIN_STEPS.filter((each) => domainSteps.has(each.id)).map(({ id, label, feat }) => {
      if (!flags.has(featField(feat)))
        throw new Error(`the ${label} step reads ${featField(feat)}, which the sheet does not have`);
      // One spell per copy held. A later copy has no flag of its own unless another feat needs it (Advanced
      // Domain's second copy has none), so the copies are counted by their Features rows, "Domain Initiate" and
      // "Domain Initiate (2)", as the focus pool counts them: no field spent, and a copy added by hand counts too.
      const { label: featLabel, repeatable: copies = 1 } = feats.get(feat);
      const count = add({
        id: `${id}_count`,
        label: `${label} to pick`,
        op: "sum",
        of: Array.from({ length: copies }, (_, copy) => ({
          listSum: {
            list: "features",
            count: true,
            where: { column: "name", equals: copy === 0 ? featLabel : `${featLabel} (${copy + 1})` },
          },
        })),
      });
      return {
        $comment: `A domain spell for each copy of ${featLabel} held, offered for the patron's two domains.`,
        id,
        label,
        kind: "catalog",
        catalog: "spells",
        min: 0,
        max: copies,
        countFrom: count,
        filters: { kind: "focus", step: id },
        when: { field: featField(feat) },
      };
    }),
    // Prepared marks the spells a fight offers. A prepared caster marks up to one spell per spell slot it has
    // (the Engine has no slot-by-slot preparation, so a marked spell casts from any slot of its rank or higher). The
    // repertoire already stamps a bard's picks, so the bard's own step, uncapped, is for the rows a grant writes
    // unprepared, such as the muse's spell. Cantrips are always offered and focus spells come in prepared, so only
    // spells are offered. Marks come after every step that writes a spell row.
    {
      $comment:
        "Mark the spells prepared for the day, up to one per spell slot the character has. A fight offers the marked spells, cantrips and focus spells; a marked spell casts from any slot of its rank or higher.",
      id: "prepared",
      label: "Prepared spells",
      kind: "mark",
      list: "spells",
      column: "prepared",
      where: { kind: "spell" },
      countFrom: slotsTotal,
      when: preparesIntoSlots,
    },
    ...(spontaneousGate.length === 1
      ? [
          {
            $comment:
              "A bard's repertoire picks come in prepared and marked as repertoire, so this offers only the spells a grant writes unprepared: the muse's spell and a spell a feat grants.",
            id: "granted_prepared",
            label: "Prepared spells",
            kind: "mark",
            list: "spells",
            column: "prepared",
            where: { kind: "spell", repertoire: false },
            // as many as the rows not from the repertoire, so every granted spell can be marked
            countFrom: { listSum: { list: "spells", count: true, where: { column: "repertoire", equals: false } } },
            when: spontaneousGate[0],
          },
        ]
      : []),
  ];
  return { entries, steps };
}

// ── Items: the weapons, armor and gear catalogs, and the class kits ──

// An item in items/weapons.json, items/armor.json or items/gear.json (each file an array):
//   { id, label, category, rarity?, tags?, stats, slots?, stack?, cost: { amount, unit: "cp" | "sp" | "gp" | "pp" },
//     service?, requires?, worn?, summary }
// category, rarity, tags, stats and slots name rules.json's items block. The generator adds three hidden stats an
// armor's Armor Class and Speed read (the Engine has no subtraction): category_neg (minus armor_category), strength_neg
// (minus strength) and, on a body-slot item with a speed_penalty, speed_relief 5 (what meeting its Strength takes
// off). The source never writes them. summary is at most 300 characters. requires and worn go into the item as
// written (the Engine checks them). Item ids are unique across the three files, because a kit names an item alone.
//
// A kit in items/kits.json is starting gear: { id, label, class?, lines, choices?: [{ label, options: [{ label,
// lines }] }] }, each line { item | coins | oneOf, count?, equip? } with item ids, a coin id, or 2 to 48 item ids.
// A kit with a class fits that class (is_class_<id>) and one without fits anyone (buy your own); all of them share
// the group "kit", so a character takes one. Kits put the Gear step (strict) before the skills step; with no kits
// there is no starting gear and no Gear step. An item file with no entries makes no catalog.
const ITEM_FILES = [
  { file: "weapons", id: "weapons", label: "Weapons" },
  { file: "armor", id: "armor", label: "Armor and shields" },
  { file: "gear", id: "gear", label: "Adventuring gear and services" },
];
const ITEM_KEYS = new Set([
  "id",
  "label",
  "category",
  "rarity",
  "tags",
  "stats",
  "slots",
  "stack",
  "cost",
  "service",
  "requires",
  "worn",
  "carried",
  "summary",
]);
const ITEM_HELPER_STATS = new Set(["category_neg", "strength_neg", "speed_relief"]);
const KIT_KEYS = new Set(["id", "label", "class", "lines", "choices"]);
const KIT_LINE_KEYS = new Set(["item", "coins", "oneOf", "count", "equip"]);
const ITEM_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

function checkKeys(object, allowed, where) {
  if (!object || typeof object !== "object" || Array.isArray(object)) throw new Error(`${where} is not an object`);
  for (const key of Object.keys(object)) if (!allowed.has(key)) throw new Error(`${where} has unknown key "${key}"`);
}

/** One item source entry as the catalog entry the Engine reads, checked against the items block. */
function itemEntry(source, where, items, raised) {
  const {
    id,
    label,
    category,
    rarity,
    tags,
    stats = {},
    slots,
    stack,
    cost,
    service,
    requires,
    worn,
    carried,
    summary,
  } = source;
  const named = (list, value) => (list ?? []).some((each) => each.id === value);
  if (typeof label !== "string" || !label.trim()) throw new Error(`${where} needs a label`);
  if (!named(items.categories, category)) throw new Error(`${where} has an unknown category "${category}"`);
  if (rarity !== undefined && !named(items.rarities, rarity))
    throw new Error(`${where} has an unknown rarity "${rarity}"`);
  if (tags !== undefined && (!Array.isArray(tags) || new Set(tags).size !== tags.length))
    throw new Error(`${where}: tags is a list of distinct tag ids`);
  for (const tag of tags ?? []) if (!named(items.tags, tag)) throw new Error(`${where} has an unknown tag "${tag}"`);
  for (const [stat, value] of Object.entries(stats)) {
    if (ITEM_HELPER_STATS.has(stat)) throw new Error(`${where} sets ${stat}, which the generator works out`);
    const declared = items.stats.find((each) => each.id === stat);
    if (!declared) throw new Error(`${where} has an unknown stat "${stat}"`);
    const fits =
      declared.type === "number"
        ? typeof value === "number" &&
          value >= declared.min &&
          value <= declared.max &&
          (declared.integer === false || Number.isInteger(value))
        : declared.type === "enum"
          ? declared.values.includes(value)
          : declared.type === "text"
            ? typeof value === "string" && value.length <= declared.maxLength
            : /^\d+d\d+$/u.test(value);
    if (!fits) throw new Error(`${where} has a ${stat} its stat cannot hold: ${JSON.stringify(value)}`);
  }
  for (const [slot, count] of Object.entries(slots ?? {})) {
    const declared = items.slots.find((each) => each.id === slot);
    if (!declared) throw new Error(`${where} has an unknown slot "${slot}"`);
    if (!Number.isInteger(count) || count < 1 || count > declared.count)
      throw new Error(`${where} takes ${count} of slot ${slot}, which has ${declared.count}`);
  }
  if (stack !== undefined && (!Number.isInteger(stack) || stack < 1 || stack > 999999))
    throw new Error(`${where} has a stack of ${stack}, not 1 to 999999`);
  if (!Number.isInteger(cost?.amount) || cost.amount < 0) throw new Error(`${where} needs a cost with a whole amount`);
  if (!items.currencies.some((family) => family.units.some((unit) => unit.id === cost.unit)))
    throw new Error(`${where} has an unknown coin unit "${cost.unit}"`);
  if (service !== undefined && service !== true) throw new Error(`${where}: service is true or left out`);
  if (service && (slots || stack !== undefined || requires || worn || carried))
    throw new Error(`${where} is a service, which takes no slots, stack, requires, worn or carried`);
  if (typeof summary !== "string" || !summary.trim()) throw new Error(`${where} needs a summary`);
  if (summary.length > SUMMARY_MAX)
    throw new Error(`${where}'s summary is ${summary.length} characters, over ${SUMMARY_MAX}`);
  // the helper stats the Armor Class and Speed derived values read (a value of 0 is the itemStat default)
  const worked = { ...stats };
  if (stats.armor_category > 0) worked.category_neg = -stats.armor_category;
  if (stats.strength > 0) worked.strength_neg = -stats.strength;
  if (stats.speed_penalty < 0 && slots?.body) worked.speed_relief = 5;
  // a shield is raised for one action, which puts on the condition its bonus names; on the sheet, where no turns
  // run it out, it ends when the shield is put away
  let use;
  if (category === "shield") {
    const condition = raised.get(stats.shield_bonus);
    if (!condition)
      throw new Error(
        `${where} has shield_bonus ${stats.shield_bonus}, which no shield_raised condition in the combat block gives`,
      );
    use = {
      label: "Raise a Shield",
      kind: "buff",
      targets: "self",
      budget: "actions",
      applies: [{ condition, duration: { rounds: 1, at: "turn-start" }, whileItemWorn: true }],
    };
  }
  return {
    id,
    label,
    summary,
    item: {
      category,
      ...(rarity !== undefined ? { rarity } : {}),
      ...(tags?.length ? { tags } : {}),
      ...(Object.keys(worked).length ? { stats: worked } : {}),
      ...(slots ? { slots } : {}),
      ...(stack !== undefined ? { stack } : {}),
      cost: { amount: cost.amount, unit: cost.unit },
      ...(service ? { service } : {}),
      ...(requires !== undefined ? { requires } : {}),
      ...(worn !== undefined ? { worn } : {}),
      ...(carried !== undefined ? { carried } : {}),
      ...(use ? { use } : {}),
    },
  };
}

/** A kit's line, its item ids named as <catalog>/<entry>. */
function kitLine(line, where, catalogOf, items) {
  checkKeys(line, KIT_LINE_KEYS, `${where}'s line`);
  const kinds = ["item", "coins", "oneOf"].filter((key) => line[key] !== undefined);
  if (kinds.length !== 1)
    throw new Error(`${where} has a line that names none or more than one of item, coins and oneOf`);
  const ref = (id) => {
    const catalog = catalogOf.get(id);
    if (!catalog) throw new Error(`${where} names item "${id}", which no item file has`);
    if (catalog.service) throw new Error(`${where} names "${id}", a service, which is never carried`);
    return `${catalog.id}/${id}`;
  };
  if (line.count !== undefined && (!Number.isInteger(line.count) || line.count < 1 || line.count > 999))
    throw new Error(`${where} has a count of ${line.count}, not 1 to 999`);
  if (line.equip !== undefined && (line.equip !== true || line.coins !== undefined))
    throw new Error(`${where}: equip is true, on an item or a oneOf line`);
  if (
    line.coins !== undefined &&
    !items.currencies.some((family) => family.units.some((unit) => unit.id === line.coins))
  )
    throw new Error(`${where} has an unknown coin unit "${line.coins}"`);
  if (line.oneOf !== undefined && (!Array.isArray(line.oneOf) || line.oneOf.length < 2 || line.oneOf.length > 48))
    throw new Error(`${where}: oneOf lists 2 to 48 items`);
  return {
    ...(line.item !== undefined ? { item: ref(line.item) } : {}),
    ...(line.coins !== undefined ? { coins: line.coins } : {}),
    ...(line.oneOf !== undefined ? { oneOf: line.oneOf.map(ref) } : {}),
    ...(line.count !== undefined ? { count: line.count } : {}),
    ...(line.equip ? { equip: true } : {}),
  };
}

/**
 * A weapon's Strike, in the Engine's item attack shape, or undefined for a weapon the Engine can't swing as the
 * book does. To hit: Str, the better of Str and Dex for finesse, Dex for a ranged weapon, plus the category's
 * proficiency bonus off the sheet. Damage: the weapon's dice, Str for a melee or thrown weapon, and the
 * category's weapon specialization. Agile takes the lighter multiple attack penalty, a reach weapon reaches
 * 10 feet, and a ranged weapon carries its first range increment only (the Engine's long range is not 2e's -2
 * an increment). A melee weapon is never thrown: the Engine throws with the swing's abilities and 2e throws with
 * Dex alone. Two-Hand keeps the one-handed die: the Engine's bigger die needs no grip change. Reload 1 is a
 * clip of one; the heavy crossbow's reload 2 has no such action, so it has no Strike, and nor does a shield
 * boss or spikes, which take no hand of their own.
 */
function weaponAttack(source, where, derivedIds) {
  const tags = source.tags ?? [];
  const stats = source.stats ?? {};
  if (tags.includes("attached") || stats.reload > 1) return undefined;
  const kinds = WEAPON_RANK_CATEGORIES.filter((each) => tags.includes(each));
  if (kinds.length !== 1) throw new Error(`${where}: a weapon is tagged with exactly one of ${WEAPON_RANK_CATEGORIES}`);
  const [kind] = kinds;
  for (const id of [`strike_bonus_${kind}`, `strike_spec_${kind}`])
    if (!derivedIds.has(id)) throw new Error(`${where}: the sheet has no ${id} for its Strike`);
  const traits = stats.traits ?? "";
  const ranged = tags.includes("ranged");
  const finesse = tags.includes("finesse");
  const thrown = /\bThrown\b/u.test(traits);
  if (ranged === tags.includes("melee")) throw new Error(`${where}: a weapon is tagged melee or ranged`);
  if (ranged && !(stats.range > 0)) throw new Error(`${where}: a ranged weapon has a range`);
  // The blowgun is the one weapon without a damage die: it deals a flat 1. Any other weapon needs its die.
  if (stats.damage === undefined && source.id !== "blowgun") throw new Error(`${where}: a weapon has a damage die`);
  return {
    budget: "actions",
    toHit: {
      abilities: ranged ? ["dex"] : finesse ? ["str", "dex"] : ["str"],
      sheetBonus: { derived: `strike_bonus_${kind}` },
    },
    damage: {
      ...(stats.damage !== undefined ? { dice: { stat: "damage" } } : { bonus: 1 }),
      ...(!ranged || thrown ? { abilities: ["str"] } : {}),
      type: { stat: "damage_type" },
      sheetBonus: { derived: `strike_spec_${kind}` },
    },
    ...(ranged ? { range: { normal: { stat: "range" } } } : { reach: tags.includes("reach") ? 10 : 5 }),
    ...(tags.includes("agile") ? { lighter: true } : {}),
    ...(stats.reload === 1 ? { clip: { max: 1, reload: "actions" } } : {}),
  };
}

/**
 * The item catalogs (only those with entries) and the starting gear, from items/*.json. `classIds` are the
 * classes a kit may name; `derivedIds` the sheet's derived values, for each kit's is_class_<id>.
 */
function itemParts(files, kits, items, classIds, derivedIds, combatConditions = []) {
  // the bonus each shield_raised condition gives, which a shield's shield_bonus picks
  const raised = new Map(
    combatConditions
      .filter((each) => each.condition.startsWith("shield_raised"))
      .map((each) => [each.modifiers[0].flat, each.condition]),
  );
  const catalogs = [];
  const catalogOf = new Map();
  for (const { file, id: catalogId, label } of ITEM_FILES) {
    const entries = (files[file] ?? []).map((source) => {
      const where = `items/${file}.json entry ${source?.id}`;
      checkKeys(source, ITEM_KEYS, where);
      if (typeof source.id !== "string" || !ITEM_ID.test(source.id))
        throw new Error(`${where}: an item id is lowercase words joined by dashes`);
      if (catalogOf.has(source.id)) throw new Error(`${where} repeats an item id`);
      catalogOf.set(source.id, { id: catalogId, service: source.service === true });
      const entry = itemEntry(source, where, items, raised);
      const attack = source.category === "weapon" ? weaponAttack(source, where, derivedIds) : undefined;
      if (attack) entry.item.attack = attack;
      return entry;
    });
    if (entries.length)
      catalogs.push({
        catalog: {
          $comment: `Generated by scripts/build-2e-remaster-orc-catalogs.mjs from items/${file}.json.`,
          id: catalogId,
          label,
          holds: "items",
        },
        entries,
      });
  }
  const gearIds = new Set();
  const startingGear = kits.map((kit) => {
    const where = `items/kits.json entry ${kit?.id}`;
    checkKeys(kit, KIT_KEYS, where);
    if (typeof kit.id !== "string" || !ITEM_ID.test(kit.id))
      throw new Error(`${where}: a kit id is lowercase words joined by dashes`);
    const id = snake(kit.id);
    if (gearIds.has(id)) throw new Error(`${where} repeats a kit id`);
    gearIds.add(id);
    if (typeof kit.label !== "string" || !kit.label.trim()) throw new Error(`${where} needs a label`);
    if (kit.class !== undefined && !classIds.has(kit.class))
      throw new Error(`${where} names unknown class "${kit.class}"`);
    if (kit.class !== undefined && !derivedIds.has(`is_class_${kit.class}`))
      throw new Error(`${where}: the sheet has no is_class_${kit.class} for its fit`);
    const lines = (kit.lines ?? []).map((line) => kitLine(line, where, catalogOf, items));
    const choices = (kit.choices ?? []).map((choice) => {
      checkKeys(choice, new Set(["label", "options"]), `${where}'s choice`);
      if (!Array.isArray(choice.options) || choice.options.length < 2 || choice.options.length > 6)
        throw new Error(`${where}'s choice "${choice.label}" has 2 to 6 options`);
      return {
        label: choice.label,
        options: choice.options.map((option) => {
          checkKeys(option, new Set(["label", "lines"]), `${where}'s option`);
          if (!option.lines?.length) throw new Error(`${where}'s option "${option.label}" has no lines`);
          return { label: option.label, lines: option.lines.map((line) => kitLine(line, where, catalogOf, items)) };
        }),
      };
    });
    if (choices.length > 8) throw new Error(`${where} has ${choices.length} choices, over 8`);
    if (!lines.length && !choices.length) throw new Error(`${where} gives nothing: no lines or choices`);
    return {
      id,
      label: kit.label,
      group: "kit",
      ...(kit.class !== undefined ? { fits: { value: { derived: `is_class_${kit.class}` }, atLeast: 1 } } : {}),
      lines,
      ...(choices.length ? { choices } : {}),
    };
  });
  if (startingGear.length > 40) throw new Error(`${startingGear.length} kits, over the 40 starting gear allowed`);
  return { catalogs, startingGear };
}

/** The catalog entries one source file builds, with what each transform needs from the others. */
function catalogEntries(name, entries, context) {
  switch (name) {
    case "ancestries":
      return entries.map(ancestryEntry);
    case "heritages":
      return entries.map((each) => heritageEntry(each, context.ancestryLabels));
    case "backgrounds":
      return entries.map((each) => backgroundEntry(each, context.skillLabels, context.feats));
    case "classes":
      return entries.map((each) => classEntry(each, context.skillLabels, context.classFeats, context.featFlags));
    case "advancement":
      return advancementEntries(
        context.advancementRules,
        context.classSources,
        context.skillLabels,
        context.ancestrySources,
        context.classFeats,
        context.featFlags,
      );
    default:
      return entries;
  }
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  }
  return value;
}

// Resolved from the repository root, never from the output directory, so a build into a temporary
// folder is formatted exactly like the committed one.
const prettierOptions = await prettier.resolveConfig(join(defaultPackageRoot, "ruleset.json"));

async function format(value) {
  return prettier.format(JSON.stringify(value), { ...prettierOptions, parser: "json" });
}

/** Every feat file under feats/, in file-name order, as [file, feat] pairs. */
async function readFeats(sourceDir) {
  const files = (await readdir(join(sourceDir, "feats"))).filter((file) => file.endsWith(".json")).sort();
  const feats = [];
  for (const file of files) {
    const list = JSON.parse(await readFile(join(sourceDir, "feats", file), "utf8"));
    if (!Array.isArray(list)) throw new Error(`feats/${file} must be an array of feats`);
    assertStringsClean(list, `feats/${file}`);
    for (const feat of list) feats.push([file, feat]);
  }
  return feats;
}

/** Every spell file under spells/, in file-name order, as [file, spell] pairs. */
async function readSpells(sourceDir) {
  const files = (await readdir(join(sourceDir, "spells"))).filter((file) => file.endsWith(".json")).sort();
  const spells = [];
  for (const file of files) {
    const list = JSON.parse(await readFile(join(sourceDir, "spells", file), "utf8"));
    if (!Array.isArray(list)) throw new Error(`spells/${file} must be an array of spells`);
    assertStringsClean(list, `spells/${file}`);
    for (const spell of list) spells.push([file, spell]);
  }
  return spells;
}

async function readSource(sourceDir, name) {
  const path = join(sourceDir, `${name}.json`);
  const document = JSON.parse(await readFile(path, "utf8"));
  assertStringsClean(document, `${name}.json`);
  return document;
}

// The Game Master reference is one line of text: rules.json gives its parts, and "$dcTable" stands for
// the DC-by-level table, every level's DCs written out step by step so the Game Master picks a number
// and never works one out.
function renderGmReference(parts, dcByLevel, steps) {
  if (!Array.isArray(parts) || !Array.isArray(dcByLevel) || !Array.isArray(steps)) {
    throw new Error("rules.json needs gmReference, $dcByLevel and $dcSteps arrays");
  }
  const table = dcByLevel
    .map((dc, level) => `Level ${level}: ${steps.map(([label, by]) => `${label} ${dc + by}`).join(", ")}.`)
    .join(" ");
  return parts.map((part) => (part === "$dcTable" ? table : part)).join(" ");
}

// threat.json gives one row a creature level, -1 first and none skipped; each becomes a tier named by its level.
function threatScale({ wildLevels, tiers }) {
  if (!Array.isArray(tiers)) throw new Error("threat.json needs a tiers array");
  return {
    wildLevels,
    tiers: tiers.map(({ level, ...numbers }, index) => {
      if (level !== index - 1) throw new Error(`threat.json's row ${index} should be level ${index - 1}`);
      return {
        id: level < 0 ? `level_m${-level}` : `level_${level}`,
        label: `Level ${level < 0 ? `\u2212${-level}` : level}`,
        ...numbers,
      };
    }),
  };
}

async function writeOut(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

/**
 * Reads every source file, checks it, and writes ruleset.json and catalogs/*.json under `packageRoot`.
 * Returns what it wrote, as objects.
 */
export async function buildPackage({ sourceDir = defaultSourceDir, packageRoot = defaultPackageRoot } = {}) {
  const { $comment: _comment, $dcByLevel, $dcSteps, gmReference, ...body } = await readSource(sourceDir, "rules");
  SKILLS = body.sheet.skills.map((skill) => skill.id).filter((id) => id !== "perception");
  if (body.license?.attribution !== "$orcAttribution") {
    throw new Error('rules.json license.attribution must be "$orcAttribution"');
  }
  body.license.attribution = `${ORC_ATTRIBUTION} ${ORC_RESERVED_NOTICE}`;
  const ruleset = { schemaVersion: 1, ...body, gmReference: renderGmReference(gmReference, $dcByLevel, $dcSteps) };
  ruleset.combat.threat = threatScale(await readSource(sourceDir, "threat"));
  ruleset.catalogs = [];
  const catalogs = {};
  const files = [];
  const context = {
    skillLabels: new Map(body.sheet.skills.map((skill) => [skill.id, skill.label])),
    ancestrySources: [],
    heritageSources: [],
    classSources: [],
    ancestryLabels: new Map(),
  };

  /** Adds one catalog: its declaration to the ruleset, and its file, entries sorted by id. */
  const addCatalog = (where, catalog, entries) => {
    const ids = new Set();
    for (const entry of entries) {
      if (typeof entry?.id !== "string") throw new Error(`${where} has an entry with no id`);
      if (ids.has(entry.id)) throw new Error(`${where} repeats the id ${entry.id}`);
      ids.add(entry.id);
    }
    // the id becomes a file name under the package, so it may hold nothing that leaves the catalogs folder
    if (!/^[a-z0-9][a-z0-9-]*$/u.test(catalog.id))
      throw new Error(`${where}'s catalog id must be lowercase letters, digits and dashes: ${catalog.id}`);
    const asset = `catalogs/${catalog.id}.json`;
    ruleset.catalogs.push({ ...catalog, asset });
    catalogs[catalog.id] = {
      schemaVersion: 1,
      catalog: catalog.id,
      entries: sortKeys([...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))),
    };
    files.push([asset, catalogs[catalog.id]]);
  };

  // The feat parts come first: a background names the feats entry it grants, and the flags the sheet reads of it.
  for (const name of ["ancestries", "heritages", "classes", "backgrounds"]) {
    const { entries: listed } = await readSource(sourceDir, name);
    if (name === "ancestries") {
      context.ancestrySources = listed ?? [];
      for (const each of listed ?? []) context.ancestryLabels.set(each.id, each.label);
    }
    if (name === "heritages") context.heritageSources = listed ?? [];
    if (name === "classes") context.classSources = listed ?? [];
    if (name === "backgrounds") context.backgroundSources = listed ?? [];
  }
  context.advancementRules = await readSource(sourceDir, "advancement");
  // weapon specialization reads the Strike rank amounts rules.json works out, so it comes after them
  const levelField = ruleset.sheet.fields.find((each) => each.id === "level");
  ruleset.sheet.derived.push(...weaponSpecializationDerived(context.classSources, levelField?.max ?? 20));
  // the spell ids come first: a feat or subclass pick that grants a spell names it
  const sourceSpells = await readSpells(sourceDir);
  SPELL_IDS = new Set(sourceSpells.map(([, spell]) => spell?.id));
  const sourceFeats = await readFeats(sourceDir);
  context.classFeats = new Map(
    sourceFeats
      .filter(([, feat]) => feat?.type === "class" || feat?.type === "general")
      .map(([, feat]) => [`${feat.class ?? "general"}:${feat.id}`, feat]),
  );
  context.featParts = featParts(sourceFeats, context, ruleset);
  context.featFlags = context.featParts.flagFields;
  context.feats = context.featParts.backgroundFeats;
  context.spellParts = spellParts(sourceSpells, context, ruleset, context.featParts.tools);
  for (const name of CATALOG_SOURCES) {
    const { catalog, entries: listed, ...rules } = await readSource(sourceDir, name);
    let sourceEntries = listed;
    if (name === "advancement") sourceEntries = [];
    let entries;
    if (name === "feats") {
      const feats = context.featParts;
      ruleset.sheet.derived.push(...feats.derived);
      // The focus pool: focus_max plus a count of each focus feat's row, never past 3.
      const focusFeats = sourceFeats.filter(([, feat]) => feat.focusPoints);
      if (focusFeats.length) {
        const pool = ruleset.sheet.live.pools.find((each) => each.id === "focus_points");
        if (pool?.max?.field !== "focus_max") throw new Error("rules.json's focus_points pool must read focus_max");
        // a repeatable feat's copies are rows of their own ("Domain Initiate", "Domain Initiate (2)"), and so are a
        // feat's options ("Basic Lesson (Lesson of Dreams)")
        const rowCounts = focusFeats.flatMap(([, feat]) => featRows(feat).map(({ name }) => featRowCount(name)));
        // a derived sum holds at most 12 terms: the row counts go in groups of 10, and the pool sums the groups
        const groups = [];
        for (let at = 0; at < rowCounts.length; at += 10) {
          const id = `focus_feats_${groups.length + 1}`;
          groups.push({
            id,
            label: `Focus feats held, group ${groups.length + 1}`,
            op: "sum",
            of: rowCounts.slice(at, at + 10),
            hideWhen: HIDDEN,
          });
        }
        if (groups.length + 1 > 12)
          throw new Error(
            `focus_pool_sum would add ${groups.length + 1} terms (focus_max and ${groups.length} groups of focus feat rows, ${rowCounts.length} rows), over a sum's 12`,
          );
        ruleset.sheet.derived.push(
          ...groups,
          {
            id: "focus_pool_sum",
            label: "Focus pool before the limit",
            op: "sum",
            of: [{ field: "focus_max" }, ...groups.map((group) => ({ derived: group.id }))],
            hideWhen: HIDDEN,
          },
          {
            id: "focus_pool_max",
            label: "Focus pool size",
            op: "min",
            of: [{ const: 3 }, { derived: "focus_pool_sum" }],
            hideWhen: HIDDEN,
          },
        );
        pool.max = { derived: "focus_pool_max" };
      }
      ruleset.sheet.fields.push(...feats.fields);
      // Before the skills step, not after it: the Engine refuses a choice count (the skills step's Intelligence
      // count) followed by a catalog step whose entries are in a separate file ("A choice count cannot depend
      // on unread later catalog files").
      const steps = ruleset.sheet.builder.steps;
      const skillsAt = steps.findIndex((step) => step.id === "skills");
      if (skillsAt < 0) throw new Error("rules.json's builder needs its skills step");
      // the Spells steps after the feat steps, so a feat that grants a spell or opens a choice of them is picked first
      steps.splice(skillsAt, 0, ...feats.steps, ...context.spellParts.steps);
      entries = feats.entries;
    } else if (name === "spells") entries = context.spellParts.entries;
    else entries = Array.isArray(sourceEntries) ? catalogEntries(name, sourceEntries, context) : sourceEntries;
    if (!catalog?.id || !Array.isArray(entries))
      throw new Error(`${name}.json needs a "catalog" with an id and an "entries" array`);
    if (entries.length === 0 && name !== "feats" && name !== "spells") continue;
    addCatalog(`${name}.json`, catalog, entries);
  }
  // The item catalogs and the class kits (see Items): the kits' Gear step goes just before the skills step, after
  // the feat and Spells steps.
  const itemFiles = {};
  for (const file of [...ITEM_FILES.map((each) => each.file), "kits"]) {
    const path = join(sourceDir, "items", `${file}.json`);
    const list = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(list)) throw new Error(`items/${file}.json must be an array`);
    assertStringsClean(list, `items/${file}.json`);
    itemFiles[file] = list;
  }
  const itemsMade = itemParts(
    itemFiles,
    itemFiles.kits,
    ruleset.items,
    new Set(context.classSources.map((each) => each.id)),
    new Set(ruleset.sheet.derived.map((each) => each.id)),
    ruleset.combat?.conditions,
  );
  for (const { catalog, entries } of itemsMade.catalogs) addCatalog(`items/${catalog.id}.json`, catalog, entries);
  if (itemsMade.startingGear.length) {
    ruleset.items.startingGear = itemsMade.startingGear;
    const steps = ruleset.sheet.builder.steps;
    steps.splice(
      steps.findIndex((step) => step.id === "skills"),
      0,
      { id: "gear", label: "Gear", kind: "startingGear", strict: true },
    );
  }
  if (ruleset.catalogs.length === 0) delete ruleset.catalogs;
  if (files.length > MAX_CATALOGS) throw new Error(`${files.length} catalogs, over the limit of ${MAX_CATALOGS}`);
  assertStringsClean(ruleset, "ruleset.json");

  const rulesetText = await format(ruleset);
  if (Buffer.byteLength(rulesetText) >= MAX_RULESET_BYTES) {
    throw new Error(`ruleset.json is ${Buffer.byteLength(rulesetText)} bytes, over the ${MAX_RULESET_BYTES} limit`);
  }
  await writeOut(join(packageRoot, "ruleset.json"), rulesetText);
  for (const [asset, document] of files) await writeOut(join(packageRoot, asset), await format(document));
  return { ruleset, catalogs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { ruleset, catalogs } = await buildPackage();
  console.log(`built ruleset ${ruleset.id} with ${Object.keys(catalogs).length} catalog(s)`);
}
