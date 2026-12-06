// Builds the 2e Remaster (ORC) ruleset package's data files from plain JSON sources in
// scripts/ruleset-2e-remaster-orc-source/ (see the README there):
//
//   packages/ruleset-2e-remaster-orc/ruleset.json
//   packages/ruleset-2e-remaster-orc/catalogs/<id>.json   (one per source file that has entries)
//
// The manifest, artifact and catalog entry are not written here: `npm run build:rulesets` derives
// them from these files. The build is deterministic, so a rebuild leaves the tree byte-identical.
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
// advancement.json holds only its catalog and the level rules: its entries come from classes.json.
const CATALOG_SOURCES = ["ancestries", "heritages", "backgrounds", "classes", "advancement"];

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

function backgroundEntry(source, skillLabels) {
  // skillChoice is a list to pick one from, or "any" with skillText saying which (the patron's skill). With no
  // boosts, boostText says what the two free boosts are for, when the builder cannot hold the rule.
  const { id, label, boosts, boostText, skills = [], skillChoice, skillText, lore, feat } = source;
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
    `Skill feat: ${feat.name}.`,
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
      sets: { background: label },
    },
    rows: [
      { list: "lore", values: { subject: lore, rank: "trained" } },
      feature("feat", feat),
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

function classEntry(source, skillLabels) {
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
  return finish("classes", {
    id,
    label,
    summary,
    filters: {
      key: keyAbility.map(attribute),
      hp,
      tradition: spellcasting ? (spellcasting.tradition ?? "chosen") : "none",
    },
    grants: {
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
        class_hp: hp,
        class_dc_rank: classDc,
        ...(keyAbility.length === 1 ? { key_ability: keyAbility[0] } : {}),
        spellcasting_ability: spellcasting?.ability ?? "none",
        spellcasting_rank: spellcasting?.rank ?? "untrained",
        focus_max: spellcasting?.focus ?? source.focus ?? 0,
        slots_1_max: spellcasting?.slots ?? 0,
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
  for (const { targets, note, feature: name } of increases) {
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

function advancementEntries(rules, classes, skillLabels, ancestries) {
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
          spellcaster: Boolean(spellcasting),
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
            summary: `${racket.text} Key attribute: ${attribute(attr)}.`,
            rows: [feature("class", { name: `Racket: ${racket.label}`, text: racket.text })],
          });
          pick.exclusive = `${id}_racket`;
          pick.grants.trained = {
            tier: "trained",
            choose: [
              ...racket.skills.map((each) => (skillLabel(skillLabels, each), fixedSkill(pick.id, each))),
              ...(racket.skillChoice ? [skillChoiceOf(`${racket.id}_${attr}_skill`, 1, racket.skillChoice, true)] : []),
            ],
          };
          entries.push(finish("advancement", pick));
        }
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
            sets: { witch_patron: patron.id },
          },
          rows: [
            feature("class", {
              name: `Patron: ${patron.label}`,
              text: `${capitalise(patron.tradition)} spells. ${text}`,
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
          grants: { trained: { tier: "trained", choose: [fixedSkill(orderId, order.skill)] } },
          rows: [feature("class", { name: `Order: ${order.label}`, text: order.text })],
        }),
      );
    }
    for (const [doctrine, increases] of Object.entries(progression.doctrines ?? {})) {
      const doctrineId = `${id}-01-doctrine-${doctrine}`;
      const text = source.doctrineText[doctrine];
      entries.push(
        finish("advancement", {
          id: doctrineId,
          label: `Doctrine: ${capitalise(doctrine)}`,
          exclusive: `${id}_doctrine`,
          summary: text,
          filters: { kind: "choice", level: 1, ...filters },
          // Domain Initiate gives a cloistered cleric a domain spell and a 1-point focus pool.
          ...(doctrine === "cloistered" ? { grants: { sets: { focus_max: 1 } } } : {}),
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

/** The catalog entries one source file builds, with what each transform needs from the others. */
function catalogEntries(name, entries, context) {
  switch (name) {
    case "ancestries":
      return entries.map(ancestryEntry);
    case "heritages":
      return entries.map((each) => heritageEntry(each, context.ancestryLabels));
    case "backgrounds":
      return entries.map((each) => backgroundEntry(each, context.skillLabels));
    case "classes":
      return entries.map((each) => classEntry(each, context.skillLabels));
    case "advancement":
      return advancementEntries(
        context.advancementRules,
        context.classSources,
        context.skillLabels,
        context.ancestrySources,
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
  ruleset.catalogs = [];
  const catalogs = {};
  const files = [];
  const context = {
    skillLabels: new Map(body.sheet.skills.map((skill) => [skill.id, skill.label])),
    ancestrySources: [],
    classSources: [],
    ancestryLabels: new Map(),
  };

  for (const name of CATALOG_SOURCES) {
    const { catalog, entries: listed, ...rules } = await readSource(sourceDir, name);
    if (name === "ancestries") for (const each of listed ?? []) context.ancestryLabels.set(each.id, each.label);
    if (name === "classes") context.classSources = listed ?? [];
    if (name === "ancestries") context.ancestrySources = listed ?? [];
    let sourceEntries = listed;
    if (name === "advancement") {
      context.advancementRules = rules;
      sourceEntries = [];
    }
    const entries = Array.isArray(sourceEntries) ? catalogEntries(name, sourceEntries, context) : sourceEntries;
    if (!catalog?.id || !Array.isArray(entries))
      throw new Error(`${name}.json needs a "catalog" with an id and an "entries" array`);
    if (entries.length === 0) continue;
    const ids = new Set();
    for (const entry of entries) {
      if (typeof entry?.id !== "string") throw new Error(`${name}.json has an entry with no id`);
      if (ids.has(entry.id)) throw new Error(`${name}.json repeats the id ${entry.id}`);
      ids.add(entry.id);
    }
    // the id becomes a file name under the package, so it may hold nothing that leaves the catalogs folder
    if (!/^[a-z0-9][a-z0-9-]*$/u.test(catalog.id))
      throw new Error(`${name}.json's catalog id must be lowercase letters, digits and dashes: ${catalog.id}`);
    const asset = `catalogs/${catalog.id}.json`;
    ruleset.catalogs.push({ ...catalog, asset });
    catalogs[catalog.id] = {
      schemaVersion: 1,
      catalog: catalog.id,
      entries: sortKeys([...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))),
    };
    files.push([asset, catalogs[catalog.id]]);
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
