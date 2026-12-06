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
const CATALOG_SOURCES = ["ancestries", "heritages", "backgrounds", "classes"];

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

/** Throws, naming `where`, when `text` holds a reserved name. */
export function assertNoReservedNames(text, where) {
  for (const pattern of RESERVED_NAMES) {
    const match = pattern.exec(text);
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
  const add = Object.fromEntries([...boosts.map((each) => [each, 1]), ...flaws.map((each) => [each, -1])]);
  const boostWords = [...boosts.map(attribute), ...(freeBoosts === 1 ? ["one free"] : [`${freeBoosts} free`])];
  const summary = [
    `${hp} Hit Points, ${capitalise(size)}, Speed ${speed} feet.`,
    `Boosts: ${listWords(boostWords)}${flaws.length ? `; flaw: ${listWords(flaws.map(attribute))}` : "; no flaw"}.`,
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
    grants: {
      abilities: {
        ...(Object.keys(add).length ? { add } : {}),
        choose: [{ id: "ancestry_free", count: freeBoosts, amount: 1, ...(boosts.length ? { except: boosts } : {}) }],
      },
      sets: { ancestry: label, ancestry_hp: hp, size, speed },
    },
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
      ...(trained ? { trained: { tier: "trained", ...trained } } : {}),
    },
    rows: features.map((each) => feature("heritage", each)),
  });
}

function backgroundEntry(source, skillLabels) {
  // skillChoice is a list to pick one from, or "any" with skillText saying which (the patron's skill).
  const { id, label, boosts, skills = [], skillChoice, skillText, lore, feat } = source;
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
    boosts ? `Boosts: ${attribute(boosts[0])} or ${attribute(boosts[1])}, and one free.` : "Boosts: two free.",
    `Trained in ${listWords(skillWords)}. Lore: ${lore}.`,
    `Skill feat: ${feat.name}.`,
  ].join(" ");
  const choice = anySkill ? {} : { from: skillChoice };
  const free = { id: "free", count: 1, amount: 1 };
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
              { id: "restricted", count: 1, amount: 1, from: boosts },
              { ...free, excludeChoices: ["background/restricted"] },
            ]
          : [{ ...free, count: 2 }],
      },
      trained: {
        tier: "trained",
        ...(skills.length ? { skills } : {}),
        ...(skillChoice ? { choose: [{ id: "background_skill", what: "skills", count: 1, ...choice }] } : {}),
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
  const trainedSkills = [...(perception === "trained" ? ["perception"] : []), ...skills.trained];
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
      abilities:
        keyAbility.length === 1
          ? { add: { [keyAbility[0]]: 1 } }
          : { choose: [{ id: "class_key", count: 1, amount: 1, from: keyAbility }] },
      trained: {
        tier: "trained",
        ...(trainedSkills.length ? { skills: trainedSkills } : {}),
        ...(trainedSaves.length ? { saves: trainedSaves } : {}),
        choose: [
          ...(skills.choose ? [{ id: "class_skill", what: "skills", count: 1, from: skills.choose }] : []),
          { id: "class_skills", what: "skills", count: skills.additional },
        ],
      },
      sets: {
        class: label,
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
  const ruleset = { schemaVersion: 1, ...body, gmReference: renderGmReference(gmReference, $dcByLevel, $dcSteps) };
  ruleset.catalogs = [];
  const catalogs = {};
  const files = [];
  const context = {
    skillLabels: new Map(body.sheet.skills.map((skill) => [skill.id, skill.label])),
    ancestryLabels: new Map(),
  };

  for (const name of CATALOG_SOURCES) {
    const { catalog, entries: sourceEntries } = await readSource(sourceDir, name);
    if (name === "ancestries") for (const each of sourceEntries ?? []) context.ancestryLabels.set(each.id, each.label);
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
