# Spell source inventory (0.4.0)

Every Player Core (2023 Remaster) cantrip, spell, ritual and the focus spells of its eight classes, read from the Archives of Nethys search index (`POST https://elasticsearch.aonprd.com/aon/_search`, categories `spell` and `ritual`, source exactly "Player Core"). The content files named below are filled by the 0.4.0 spell tasks; until then this file is the list they work from. Spells from Player Core 2 or any other book, and the focus spells of other classes, are not listed.

## Own-words rule

The same rule as the parent README: write every sentence fresh, copy no rules text from the book or the Archives of Nethys (at most 8 consecutive words shared, closed lists and numeric phrases exempt), and use no Reserved Material (deity, plane, place, organisation, creature or named-character names, or the word "Pathfinder"). This inventory holds names, ranks, traditions and grants only.

## Which AoN entries count

- An entry counts when it lists "Player Core" as a source and is a remaster entry: it carries `legacy_id` (484 entries), or it has neither `legacy_id` nor `remaster_id` and its primary source is Player Core (7 spells new in the remaster with no older version: Planar Displacement, Summon Monitor, Patron's Puppet, Spiral of Horrors, Earthworks, Community Restoration, Interdisciplinary Incantation).
- Ignored: legacy entries without `remaster_id` that still list Player Core. One exists, the Gods & Magic Ill Omen (`spell-578`); the remaster Ill Omen is `spell-1566`.
- No Player Core entry also lists Player Core 2.
- AoN tags 37 of these spells with an `Elemental` tradition from another book; it is dropped. The four traditions are arcane, divine, occult and primal.

## Totals

| Kind                        | Count   | By rank                                                                             |
| --------------------------- | ------- | ----------------------------------------------------------------------------------- |
| Cantrip (`cantrip`, rank 0) | 25      | all rank 0                                                                          |
| Spell (`spell`)             | 300     | 1: 58, 2: 55, 3: 34, 4: 33, 5: 39, 6: 24, 7: 20, 8: 15, 9: 12, 10: 10               |
| Focus spell (`focus`)       | 131     | 1: 64, 2: 4, 3: 5, 4: 46, 5: 6, 6: 1, 7: 1, 8: 1, 9: 1, 10: 2                       |
| Focus cantrip (`focus`)     | 16      | AoN level 1: 10, 2: 2, 3: 2, 5: 1, 7: 1 (bard compositions 9, witch hex cantrips 7) |
| Ritual (`ritual`)           | 19      | 2: 3, 3: 2, 4: 3, 5: 3, 6: 4, 7: 2, 8: 1, 10: 1                                     |
| **All**                     | **491** |                                                                                     |

By class, focus spells and focus cantrips together: bard 19, cleric 74 (37 domains, an initial and an advanced spell each), druid 9, ranger 11, witch 20, wizard 14. Fighter and rogue have none.

Spells and cantrips by tradition (a spell counts once for each of its traditions): spells arcane 210, divine 120, occult 176, primal 151; cantrips arcane 19, divine 16, occult 16, primal 15. The Step 4 section lists the tradition combinations.

The design guessed 41 cantrips, about 130 focus spells and 32 rituals. AoN's 41 cantrips are the 25 cantrips here plus the 16 focus cantrips; the 32 rituals included other books, and Player Core has 19.

## Content files

| File                       | Task | Holds                                         | Entries |
| -------------------------- | ---- | --------------------------------------------- | ------- |
| `spells/cantrips.json`     | 2    | Cantrips                                      | 25      |
| `spells/rank-1-2.json`     | 3    | Spells of ranks 1 and 2                       | 113     |
| `spells/rank-3-5.json`     | 4    | Spells of ranks 3 to 5                        | 106     |
| `spells/rank-6-10.json`    | 5    | Spells of ranks 6 to 10                       | 81      |
| `spells/rituals.json`      | 5    | Rituals                                       | 19      |
| `spells/focus-bard.json`   | 6    | Bard compositions (focus spells and cantrips) | 19      |
| `spells/focus-witch.json`  | 6    | Witch hexes (focus spells and hex cantrips)   | 20      |
| `spells/focus-wizard.json` | 6    | Wizard school spells                          | 14      |
| `spells/focus-cleric.json` | 7    | Cleric domain spells                          | 74      |
| `spells/focus-druid.json`  | 8    | Druid order spells                            | 9       |
| `spells/focus-ranger.json` | 8    | Ranger warden spells                          | 11      |

Task 8 also writes the innate spells granted by our existing ancestry and class feats (below); those spells are entries of the rank files, so it adds grants, not entries.

In the tables, `rank` is the spell's rank (0 for a cantrip); a focus cantrip shows `C` and the level AoN prints for it (`C2`), which the focus entry keeps in its text. `AoN` is the index document id (`spell-1762` is `https://2e.aonprd.com/Spells.aspx?ID=1762`, `ritual-119` is `Rituals.aspx?ID=119`).

## Grants

Kinds used in the tables:

- **fixed: feat X** — the feat writes the spell's row with a `spells` key (`grants.entries.add`), so the step shows it as held. The feat needs no flag field for this.
- **fixed: class / patron / school / order pick X** — the class or subclass pick writes the row.
- **option grant** — the spell is written by one option of a feat (ruling 1); the feat gets `options` (one per lesson, or one per school), each with a `spells` key. Options set no field, so none is added.
- **choice** — the Spells step offers the spell behind an `offeredWhen` that reads the named flag or derived value. Every flag named exists today (ruling 2), except where noted.

### Flags the choice groups read

| Group                                                    | Reads                                                                                                                                                                                                                                                                                           | Exists      |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Cleric initial domain spell                              | the Domain spells step's `when` reads `feat_domain_initiate`; entries read "has domain d" over `domain_1`, `domain_2` (Step 4)                                                                                                                                                                  | yes         |
| Cleric advanced domain spell                             | the Advanced domain spells step's `when` reads `feat_advanced_domain` (the second copy has no flag; the first is enough); entries read "has domain d"                                                                                                                                           | yes         |
| Druid Order Magic                                        | `feat_order_magic` (copies 2 and 3 have no flag; copy 1 is enough), `druid_order` (offers every order but the own)                                                                                                                                                                              | yes         |
| Ranger initial, advanced, master, peerless warden spells | `feat_initiate_warden`, `feat_advanced_warden`, `feat_masterful_warden`, `feat_peerless_warden`                                                                                                                                                                                                 | yes         |
| Witch patron's puppet or phase familiar                  | `is_class_witch` (every witch picks one at 1st level)                                                                                                                                                                                                                                           | yes         |
| Witch lessons                                            | option grants on `basic-lesson`, `greater-lesson`, `major-lesson`; no flag needed (`feat_basic_lesson` and `feat_greater_lesson` do not exist; `feat_major_lesson` does)                                                                                                                        | n/a         |
| Wizard advanced school spell                             | option grant on `advanced-school-spell`, each option gated by a per-school derived value (`is_wizard_school_<id>`, 7 new derived, `enumTable` on `wizard_school`). The gate-instead route would need a `feat_advanced_school_spell` field (235 of 240), so the option route is the one to take. | derived new |

### Spells our existing feats grant (Task 8)

Every feat file (ancestry, versatile heritage, general, skill and class) was swept for a feat that grants one exact Player Core spell; a skill or general feat is in scope like an ancestry feat (controller ruling). Each feat below grants exactly these spells, and its `spells` key writes them. None needs a flag, except Plant Shape's condition.

| Feat                     | File                  | Spells (id, rank, AoN)                                                                                                                                   |
| ------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| stonewalker              | ancestry-dwarf        | `one-with-stone` (3, spell-1619)                                                                                                                         |
| stonegate                | ancestry-dwarf        | `magic-passage` (5, spell-1591)                                                                                                                          |
| cautious-curiosity       | ancestry-gnome        | `disguise-magic` (1, spell-1491), `silence` (2, spell-1674)                                                                                              |
| fey-realm-adept          | ancestry-gnome        | `invisibility` (2, spell-1577), `revealing-light` (2, spell-1653)                                                                                        |
| homeward-bound           | ancestry-gnome        | `interplanar-teleport` (7, spell-1576)                                                                                                                   |
| unhampered-passage       | ancestry-halfling     | `unfettered-movement` (4, spell-1732)                                                                                                                    |
| bark-and-tendril         | ancestry-leshy        | `entangling-flora` (2, spell-1515), `oaken-resilience` (2, spell-1617)                                                                                   |
| call-of-the-wild-spirits | ancestry-leshy        | `plant-form` (5, spell-1637)                                                                                                                             |
| flourish-and-ruin        | ancestry-leshy        | `field-of-life` (6, spell-1526), `tangling-creepers` (6, spell-1714)                                                                                     |
| regrowth                 | ancestry-leshy        | `regenerate` (7, spell-1648)                                                                                                                             |
| supernatural-charm       | versatile-elf-blooded | `charm` (1, spell-1463)                                                                                                                                  |
| halo                     | versatile-nephilim    | `light` (0, spell-1585)                                                                                                                                  |
| celestial-mercy          | versatile-nephilim    | `cleanse-affliction` (2, spell-1467)                                                                                                                     |
| slip-sideways            | versatile-nephilim    | `translocate` (4, spell-1724)                                                                                                                            |
| divine-declaration       | versatile-nephilim    | `divine-decree` (7, spell-1495)                                                                                                                          |
| grown-of-oak             | class-druid           | `oaken-resilience` (2, spell-1617)                                                                                                                       |
| avatars-audience         | class-cleric          | `interplanar-teleport` (7, spell-1576)                                                                                                                   |
| rites-of-transfiguration | class-witch           | `cursed-metamorphosis` (6, spell-1479); the familiar learns it even off the witch's tradition, so this grant is its only way onto a divine witch's sheet |
| true-shapeshifter        | class-druid           | `nature-incarnate` (10, spell-1612)                                                                                                                      |
| plant-shape              | class-druid           | `plant-form` (5, spell-1637), **conditional**: only without untamed form; with it the shapes join untamed form instead (see below)                       |
| arcane-sense             | skill                 | `detect-magic` (0, spell-1485)                                                                                                                           |

Plant Shape's condition: a feat's `spells` key writes its rows whatever the sheet holds, so the condition needs feat options. Plant Shape gets one option that writes `plant-form`, gated by a "lacks untamed form" derived value (`stepTable` on `feat_untamed_form`: 0 reads 1, 1 reads 0; 1 derived; the sheet can read it, since `feat_untamed_form` exists), and one that writes nothing, gated by `feat_untamed_form`. The cheaper alternative is to leave Plant Shape's spell as text.

Found in the sweep but not grants of one spell to cast, so they write no row:

- Spell list access, not a known spell: fey-caller (druid; illusory disguise, illusory object, illusory scene join the druid's list). The Spells step reads the class tradition, so it will not offer these three to a druid; MODELING.md should say so.
- A constant effect, not a spell the character casts: eternal-blessing and eternal-bane (cleric), magic-sense (wizard), and anything that "works like" a spell (perfect-distraction, ritual-reversion).
- A swap of a prepared spell or a pick from a list: call-of-the-wild, elemental-summons (druid), rites-of-convocation (witch), restorative-channel (cleric).
- Untamed form shape feats (anthropomorphic-, insect-, ferocious-, soaring-, elemental-, dragon-, monstrosity-shape) add shapes to untamed form; they grant no spell.

These pick from a list, so their spells stay text (design: "innate spells chosen from a list stay text"): otherworldly-magic, otherworldly-acumen (elf), fey-realm-magic (gnome), extraplanar-supplication, celestial-magic, fiendish-magic, summon-nephilim-kin (nephilim), hag-magic (changeling), adapted-cantrip (human). Heritages are not feats and are out of scope; one grants an exact spell (Seer Elf, `detect-magic`), the others (Fey-Touched and Wellspring Gnome) pick from a list.

### Exact non-focus spells that subclass picks and lessons grant (for Tasks 6 and 8 to decide)

The rules give these picks one exact ordinary spell in the repertoire or the familiar's spells. They are not focus spells, so the design does not require them; writing them is the same mechanism as a fixed grant.

- Bard muse pick: enigma `sure-strike`, maestro `soothe`, polymath `phantasmal-minion`, warrior `fear` (all rank 1).
- Witch patron pick (familiar learns): faith `command`, script `runic-weapon`, spite `enfeeble`, winter `gust-of-wind`, fate `sure-strike`, night `fear` (rank 1); wilds picks `summon-animal` or `summon-plant-or-fungus` (stays text).
- Witch lesson option (familiar learns): dreams `sleep`, life `spirit-link`, protection `mystic-armor`, vengeance `phantom-pain` (rank 1); mischief `mad-monkeys`, shadow `chilling-darkness`, snow `wall-of-wind` (rank 3); death `raise-dead`, renewal `field-of-life` (rank 6); elements picks one of `breathe-fire`, `gust-of-wind`, `hydraulic-push`, `pummeling-rubble` (stays text).
- Cleric divine font (`heal` or `harm`) is a slot pool, not a pick that writes a row; it stays text.

## Names to rewrite for Reserved Material

Spell names:

- Ode to Ouroboros (bard focus, rank 5) names a mythological serpent. Written as **Deathward Ode** (`deathward-ode`), matching the 0.3.0 feat that grants it.
- Pied Piping (bard focus, rank 10) is a folkloric reference. Written as **Enrapturing Refrain** (`enrapturing-refrain`), matching its 0.3.0 feat.

No other spell or ritual name holds a deity, plane, place, organisation, creature or named-character name, or "Pathfinder".

Spell texts that name Reserved Material (checked against AoN's deity and plane names after removing each entry's "Deities" metadata; the tasks recheck every entry as they write it):

- Avatar (rank 10): a list of per-deity forms. Write one generic form description, with no deity names.
- Consecrate (ritual 2): deity examples; drop them.
- Raise Dead (6) and Resurrect (ritual 5): a named afterlife plane and a named deity of death; write "the afterlife" and "the powers of death".
- Interplanar Teleport (7): three named planes as examples; write "another plane".
- Planar Displacement (ritual 7): two named planes as examples; write generic planes.
- Shadow Blast (5) and Umbral Journey (5): a named shadow plane; write "the shadow realm".
- Summon Celestial (5) and Summon Monitor (5): a deity as an example of a restriction; drop the example.
- Vitality Lash (cantrip): a named source of life energy; drop the name.
- Pulse of Civilization (cleric cities, 4): a city's Lore as the example; use a generic city Lore.
- Nature Incarnate (10): an incarnation named for a folkloric figure; name it for what it is (the plant incarnation).
- Binding Circle (ritual 6): the cosmology's capitalised "Universe"; write "the world".

## Step 4: derived values and size estimate

Tradition combinations among the 325 spells and cantrips (14 in all):

| Traditions     | Count | Traditions                     | Count |
| -------------- | ----- | ------------------------------ | ----- |
| arcane         | 3     | arcane, divine, occult         | 32    |
| divine         | 18    | arcane, divine, primal         | 10    |
| occult         | 13    | arcane, occult, primal         | 10    |
| primal         | 20    | divine, occult, primal         | 9     |
| arcane, occult | 72    | arcane, divine, occult, primal | 33    |
| arcane, primal | 69    | divine, occult                 | 21    |
| divine, primal | 13    | occult, primal                 | 2     |

Derived values the release needs (estimate, revised in fix round 1 for Ruling 4: at most 650 derived after 0.4.0, so at most 209 new):

Engine facts that set the shape (`packages/shared/src/schemas/ruleset.schema.ts` in Marinara-Engine):

- A catalog entry's `offeredWhen` is one value reference (`const`, `field`, `derived` and the like, exactly one); it cannot multiply inline, so a gate that combines two values needs a derived value of its own.
- `enumTable` reads exactly one field, so "has domain d" over `domain_1` and `domain_2` takes two tables and a `max` (or `sum`): 3 derived. No op reads both fields at once.
- A builder step has `when` (one value reference) for its visibility, and a catalog step has fixed `filters` and `max`.

Domain gate shape (chosen): one "has domain d" value per domain (`enumTable` on `domain_1`, `enumTable` on `domain_2`, their `max`: 3 derived), shared by the domain's initial and advanced spells as their `offeredWhen`. The feat part of the gate moves to the step: two extra catalog steps on the spells catalog, **Domain spells** (`when`: `feat_domain_initiate`, filter: initial domain spells, `max` 2) and **Advanced domain spells** (`when`: `feat_advanced_domain`, filter: advanced domain spells, `max` 2). The main Spells step's filters leave domain spells out. Cost: 37 x 3 = 111 derived, 2 builder steps (23 of 32), no field. A Domain Initiate cleric sees both patron domains' initial spells, as the design already allows.

Rejected shape: all domain spells in the one Spells step. Each spell then needs its own feat-and-domain value (`multiply` of the feat flag and "has domain d"), so 5 derived per domain, 185 in all, and the total reaches about 666, over 650. With one step, 5 per domain is the minimum: initial and advanced spells read different feats, and "has domain d" alone costs 3.

| Purpose                                  | Derived | How                                                                                                                                                                                    |
| ---------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Casts <tradition>"                      | 8       | 4 `enumTable` on `witch_patron` (the patron's tradition) and 4 `max` with the matching `is_class_<id>` (bard occult, cleric divine, druid primal, wizard arcane)                       |
| Tradition combinations                   | 10      | one `max` per combination of two or more traditions above                                                                                                                              |
| Castable rank                            | 3       | `stepTable` on `level` (1 at 1st, 2 at 3rd ... 10 at 19th), a caster flag (sum of the five casters' `is_class_<id>`), their `multiply`                                                 |
| Cleric domain spells                     | 111     | per domain (37): "has domain d" as above; the feat gate is the two domain steps' `when`                                                                                                |
| Druid Order Magic                        | 8       | per order (4): `enumTable` on `druid_order` (1 unless it is this order), `multiply` with `feat_order_magic`. Could drop to 4 with a third step gated by `feat_order_magic`; not needed |
| Wizard advanced school spell options     | 7       | `enumTable` on `wizard_school`, one per school                                                                                                                                         |
| Plant Shape condition                    | 1       | `stepTable` on `feat_untamed_form` (only if the conditional option route is taken)                                                                                                     |
| Warden tiers                             | 0       | `offeredWhen` takes a `field` reference, so the four warden feat flags are read directly                                                                                               |
| Witch patron's puppet and phase familiar | 0       | `is_class_witch` exists                                                                                                                                                                |
| **Total**                                | **148** | 441 + 148 = 589 of 650 (Ruling 4) and of 800                                                                                                                                           |

- Fields: none added (234 of 240). Every gate reads an existing field or a derived value; lesson, advanced school spell and Plant Shape grants are feat options, which set no field.
- `spells.json`: 491 entries. At the brief's 1 KB an entry that is about 490 KB; with a 1000-character row text plus a summary of up to 300 characters, about 1.6 KB an entry, so 0.8 MB, and at most about 1.3 MB if every row were full. The limit is 2 MiB and 2000 entries.
- `ruleset.json`: about 260 KB now, pretty-printed, where a derived value takes about 436 bytes. 148 derived values add about 65 KB and the list, three steps and catalog declaration a few KB more: about 330 KB of 512 KiB.
- Lists 5 of 20, builder steps 23 of 32 (Spells, Domain spells, Advanced domain spells), catalogs 7 of 12, each step at most 60 picks.

No limit is passed, and the derived total stays under Ruling 4's 650.

## Inventory by content file

### cantrips.json (Task 2): 25

#### Cantrips: 25

| id                     | label                  | rank | traditions                     | AoN        |
| ---------------------- | ---------------------- | ---- | ------------------------------ | ---------- |
| caustic-blast          | Caustic Blast          | 0    | arcane, primal                 | spell-1461 |
| daze                   | Daze                   | 0    | arcane, divine, occult         | spell-1482 |
| detect-magic           | Detect Magic           | 0    | arcane, divine, occult, primal | spell-1485 |
| divine-lance           | Divine Lance           | 0    | divine                         | spell-1498 |
| electric-arc           | Electric Arc           | 0    | arcane, primal                 | spell-1509 |
| figment                | Figment                | 0    | arcane, occult                 | spell-1528 |
| forbidding-ward        | Forbidding Ward        | 0    | divine, occult                 | spell-1535 |
| frostbite              | Frostbite              | 0    | arcane, primal                 | spell-1539 |
| gouging-claw           | Gouging Claw           | 0    | arcane, primal                 | spell-1546 |
| guidance               | Guidance               | 0    | divine, occult, primal         | spell-1549 |
| ignition               | Ignition               | 0    | arcane, primal                 | spell-1565 |
| know-the-way           | Know the Way           | 0    | divine, occult, primal         | spell-1582 |
| light                  | Light                  | 0    | arcane, divine, occult, primal | spell-1585 |
| message                | Message                | 0    | arcane, divine, occult         | spell-1598 |
| prestidigitation       | Prestidigitation       | 0    | arcane, divine, occult, primal | spell-1639 |
| read-aura              | Read Aura              | 0    | arcane, divine, occult, primal | spell-1646 |
| shield                 | Shield                 | 0    | arcane, divine, occult         | spell-1671 |
| sigil                  | Sigil                  | 0    | arcane, divine, occult, primal | spell-1673 |
| stabilize              | Stabilize              | 0    | divine, primal                 | spell-1689 |
| summon-instrument      | Summon Instrument      | 0    | arcane, divine, occult         | spell-1703 |
| tangle-vine            | Tangle Vine            | 0    | arcane, primal                 | spell-1713 |
| telekinetic-hand       | Telekinetic Hand       | 0    | arcane, occult                 | spell-1715 |
| telekinetic-projectile | Telekinetic Projectile | 0    | arcane, occult                 | spell-1718 |
| vitality-lash          | Vitality Lash          | 0    | divine, primal                 | spell-1744 |
| void-warp              | Void Warp              | 0    | arcane, divine, occult         | spell-1745 |

### rank-1-2.json (Task 3): 113

#### Rank 1: 58

| id                     | label                  | rank | traditions                     | AoN        |
| ---------------------- | ---------------------- | ---- | ------------------------------ | ---------- |
| air-bubble             | Air Bubble             | 1    | arcane, divine, primal         | spell-1438 |
| alarm                  | Alarm                  | 1    | arcane, divine, occult, primal | spell-1439 |
| ant-haul               | Ant Haul               | 1    | arcane, primal                 | spell-1442 |
| bane                   | Bane                   | 1    | divine, occult                 | spell-1447 |
| bless                  | Bless                  | 1    | divine, occult                 | spell-1451 |
| breathe-fire           | Breathe Fire           | 1    | arcane, primal                 | spell-1457 |
| charm                  | Charm                  | 1    | arcane, occult, primal         | spell-1463 |
| cleanse-cuisine        | Cleanse Cuisine        | 1    | divine, primal                 | spell-1468 |
| command                | Command                | 1    | arcane, divine, occult         | spell-1470 |
| create-water           | Create Water           | 1    | arcane, divine, primal         | spell-1476 |
| detect-poison          | Detect Poison          | 1    | divine, primal                 | spell-1486 |
| disguise-magic         | Disguise Magic         | 1    | arcane, occult                 | spell-1491 |
| dizzying-colors        | Dizzying Colors        | 1    | arcane, occult                 | spell-1500 |
| enfeeble               | Enfeeble               | 1    | arcane, divine, occult         | spell-1513 |
| fear                   | Fear                   | 1    | arcane, divine, occult, primal | spell-1524 |
| fleet-step             | Fleet Step             | 1    | arcane, primal                 | spell-1531 |
| force-barrage          | Force Barrage          | 1    | arcane, occult                 | spell-1536 |
| gentle-landing         | Gentle Landing         | 1    | arcane, primal                 | spell-1542 |
| goblin-pox             | Goblin Pox             | 1    | arcane, primal                 | spell-1545 |
| grease                 | Grease                 | 1    | arcane, primal                 | spell-1547 |
| grim-tendrils          | Grim Tendrils          | 1    | arcane, occult                 | spell-1548 |
| gust-of-wind           | Gust of Wind           | 1    | arcane, primal                 | spell-1550 |
| harm                   | Harm                   | 1    | divine                         | spell-1552 |
| heal                   | Heal                   | 1    | divine, primal                 | spell-1554 |
| hydraulic-push         | Hydraulic Push         | 1    | arcane, primal                 | spell-1561 |
| ill-omen               | Ill Omen               | 1    | occult                         | spell-1566 |
| illusory-disguise      | Illusory Disguise      | 1    | arcane, occult                 | spell-1568 |
| illusory-object        | Illusory Object        | 1    | arcane, occult                 | spell-1569 |
| infuse-vitality        | Infuse Vitality        | 1    | divine                         | spell-1574 |
| item-facade            | Item Facade            | 1    | arcane, occult                 | spell-1579 |
| jump                   | Jump                   | 1    | arcane, primal                 | spell-1580 |
| lock                   | Lock                   | 1    | arcane, divine, occult         | spell-1589 |
| mending                | Mending                | 1    | arcane, divine, occult, primal | spell-1597 |
| mindlink               | Mindlink               | 1    | arcane, occult                 | spell-1603 |
| mystic-armor           | Mystic Armor           | 1    | arcane, divine, occult, primal | spell-1611 |
| pest-form              | Pest Form              | 1    | arcane, primal                 | spell-1626 |
| pet-cache              | Pet Cache              | 1    | arcane, divine, occult, primal | spell-1627 |
| phantasmal-minion      | Phantasmal Minion      | 1    | arcane, occult                 | spell-1631 |
| phantom-pain           | Phantom Pain           | 1    | occult                         | spell-1632 |
| protection             | Protection             | 1    | divine, occult                 | spell-1641 |
| pummeling-rubble       | Pummeling Rubble       | 1    | arcane, primal                 | spell-1642 |
| runic-body             | Runic Body             | 1    | arcane, divine, occult, primal | spell-1657 |
| runic-weapon           | Runic Weapon           | 1    | arcane, divine, occult, primal | spell-1658 |
| sanctuary              | Sanctuary              | 1    | divine, occult                 | spell-1660 |
| sleep                  | Sleep                  | 1    | arcane, occult                 | spell-1675 |
| soothe                 | Soothe                 | 1    | occult                         | spell-1678 |
| spider-sting           | Spider Sting           | 1    | arcane, primal                 | spell-1684 |
| spirit-link            | Spirit Link            | 1    | divine, occult                 | spell-1686 |
| summon-animal          | Summon Animal          | 1    | arcane, primal                 | spell-1694 |
| summon-construct       | Summon Construct       | 1    | arcane                         | spell-1696 |
| summon-fey             | Summon Fey             | 1    | occult, primal                 | spell-1700 |
| summon-plant-or-fungus | Summon Plant or Fungus | 1    | primal                         | spell-1705 |
| summon-undead          | Summon Undead          | 1    | arcane, divine, occult         | spell-1706 |
| sure-strike            | Sure Strike            | 1    | arcane, occult                 | spell-1709 |
| tailwind               | Tailwind               | 1    | arcane, primal                 | spell-1711 |
| thunderstrike          | Thunderstrike          | 1    | arcane, primal                 | spell-1721 |
| vanishing-tracks       | Vanishing Tracks       | 1    | primal                         | spell-1737 |
| ventriloquism          | Ventriloquism          | 1    | arcane, divine, occult, primal | spell-1740 |

#### Rank 2: 55

| id                      | label                   | rank | traditions                     | AoN        |
| ----------------------- | ----------------------- | ---- | ------------------------------ | ---------- |
| acid-grip               | Acid Grip               | 2    | arcane, primal                 | spell-1436 |
| animal-form             | Animal Form             | 2    | primal                         | spell-1440 |
| animal-messenger        | Animal Messenger        | 2    | primal                         | spell-1441 |
| augury                  | Augury                  | 2    | divine, occult                 | spell-1445 |
| blazing-bolt            | Blazing Bolt            | 2    | arcane, primal                 | spell-1450 |
| blood-vendetta          | Blood Vendetta          | 2    | arcane, divine, occult         | spell-1454 |
| blur                    | Blur                    | 2    | arcane, occult                 | spell-1455 |
| calm                    | Calm                    | 2    | divine, occult                 | spell-1458 |
| cleanse-affliction      | Cleanse Affliction      | 2    | divine, occult, primal         | spell-1467 |
| clear-mind              | Clear Mind              | 2    | divine, occult, primal         | spell-1469 |
| create-food             | Create Food             | 2    | arcane, divine, primal         | spell-1475 |
| darkness                | Darkness                | 2    | arcane, divine, occult, primal | spell-1480 |
| darkvision              | Darkvision              | 2    | arcane, divine, occult, primal | spell-1481 |
| deafness                | Deafness                | 2    | arcane, divine, occult, primal | spell-1483 |
| dispel-magic            | Dispel Magic            | 2    | arcane, divine, occult, primal | spell-1493 |
| embed-message           | Embed Message           | 2    | arcane, occult                 | spell-1511 |
| enlarge                 | Enlarge                 | 2    | arcane, primal                 | spell-1514 |
| entangling-flora        | Entangling Flora        | 2    | arcane, primal                 | spell-1515 |
| environmental-endurance | Environmental Endurance | 2    | arcane, divine, primal         | spell-1517 |
| everlight               | Everlight               | 2    | arcane, divine, occult, primal | spell-1518 |
| false-vitality          | False Vitality          | 2    | arcane, occult                 | spell-1523 |
| floating-flame          | Floating Flame          | 2    | arcane, primal                 | spell-1533 |
| gecko-grip              | Gecko Grip              | 2    | arcane, primal                 | spell-1541 |
| ghostly-carrier         | Ghostly Carrier         | 2    | arcane, occult                 | spell-1543 |
| humanoid-form           | Humanoid Form           | 2    | arcane, occult, primal         | spell-1560 |
| illusory-creature       | Illusory Creature       | 2    | arcane, occult                 | spell-1567 |
| invisibility            | Invisibility            | 2    | arcane, occult                 | spell-1577 |
| knock                   | Knock                   | 2    | arcane, occult                 | spell-1581 |
| laughing-fit            | Laughing Fit            | 2    | arcane, occult                 | spell-1583 |
| marvelous-mount         | Marvelous Mount         | 2    | arcane, divine, occult, primal | spell-1594 |
| mist                    | Mist                    | 2    | arcane, primal                 | spell-1606 |
| noise-blast             | Noise Blast             | 2    | arcane, divine, occult         | spell-1616 |
| oaken-resilience        | Oaken Resilience        | 2    | arcane, primal                 | spell-1617 |
| one-with-plants         | One with Plants         | 2    | primal                         | spell-1618 |
| paranoia                | Paranoia                | 2    | occult                         | spell-1623 |
| peaceful-rest           | Peaceful Rest           | 2    | arcane, divine, occult, primal | spell-1625 |
| resist-energy           | Resist Energy           | 2    | arcane, divine, occult, primal | spell-1651 |
| revealing-light         | Revealing Light         | 2    | arcane, divine, occult, primal | spell-1653 |
| see-the-unseen          | See the Unseen          | 2    | arcane, divine, occult         | spell-1663 |
| shape-wood              | Shape Wood              | 2    | arcane, primal                 | spell-1668 |
| share-life              | Share Life              | 2    | divine                         | spell-1669 |
| shatter                 | Shatter                 | 2    | occult, primal                 | spell-1670 |
| shrink                  | Shrink                  | 2    | arcane, primal                 | spell-1672 |
| silence                 | Silence                 | 2    | divine, occult                 | spell-1674 |
| sound-body              | Sound Body              | 2    | divine, occult, primal         | spell-1679 |
| speak-with-animals      | Speak with Animals      | 2    | primal                         | spell-1680 |
| spiritual-armament      | Spiritual Armament      | 2    | divine, occult                 | spell-1687 |
| status                  | Status                  | 2    | divine, occult, primal         | spell-1690 |
| stupefy                 | Stupefy                 | 2    | arcane, occult                 | spell-1691 |
| summon-elemental        | Summon Elemental        | 2    | arcane, primal                 | spell-1698 |
| sure-footing            | Sure Footing            | 2    | divine, occult, primal         | spell-1708 |
| telekinetic-maneuver    | Telekinetic Maneuver    | 2    | arcane, occult                 | spell-1717 |
| translate               | Translate               | 2    | arcane, divine, occult         | spell-1723 |
| water-breathing         | Water Breathing         | 2    | arcane, divine, primal         | spell-1755 |
| water-walk              | Water Walk              | 2    | arcane, divine, primal         | spell-1756 |

### rank-3-5.json (Task 4): 106

#### Rank 3: 34

| id                | label             | rank | traditions                     | AoN        |
| ----------------- | ----------------- | ---- | ------------------------------ | ---------- |
| aqueous-orb       | Aqueous Orb       | 3    | arcane, primal                 | spell-1443 |
| bind-undead       | Bind Undead       | 3    | arcane, divine, occult         | spell-1449 |
| blindness         | Blindness         | 3    | arcane, divine, occult, primal | spell-1453 |
| chilling-darkness | Chilling Darkness | 3    | divine                         | spell-1464 |
| clairaudience     | Clairaudience     | 3    | arcane, occult                 | spell-1465 |
| cozy-cabin        | Cozy Cabin        | 3    | arcane, occult                 | spell-1474 |
| crisis-of-faith   | Crisis of Faith   | 3    | divine                         | spell-1478 |
| dream-message     | Dream Message     | 3    | arcane, divine, occult         | spell-1503 |
| earthbind         | Earthbind         | 3    | arcane, primal                 | spell-1506 |
| enthrall          | Enthrall          | 3    | arcane, occult                 | spell-1516 |
| feet-to-fins      | Feet to Fins      | 3    | arcane, primal                 | spell-1525 |
| fireball          | Fireball          | 3    | arcane, primal                 | spell-1530 |
| ghostly-weapon    | Ghostly Weapon    | 3    | arcane, occult                 | spell-1544 |
| haste             | Haste             | 3    | arcane, occult, primal         | spell-1553 |
| heroism           | Heroism           | 3    | divine, occult                 | spell-1555 |
| holy-light        | Holy Light        | 3    | divine, primal                 | spell-1557 |
| hypercognition    | Hypercognition    | 3    | occult                         | spell-1563 |
| hypnotize         | Hypnotize         | 3    | arcane, occult                 | spell-1564 |
| insect-form       | Insect Form       | 3    | arcane, primal                 | spell-1575 |
| levitate          | Levitate          | 3    | arcane, occult                 | spell-1584 |
| lightning-bolt    | Lightning Bolt    | 3    | arcane, primal                 | spell-1586 |
| locate            | Locate            | 3    | arcane, divine, occult         | spell-1588 |
| mad-monkeys       | Mad Monkeys       | 3    | primal                         | spell-1590 |
| mind-reading      | Mind Reading      | 3    | arcane, occult                 | spell-1602 |
| one-with-stone    | One with Stone    | 3    | arcane, primal                 | spell-1619 |
| paralyze          | Paralyze          | 3    | arcane, occult                 | spell-1622 |
| ring-of-truth     | Ring of Truth     | 3    | divine, occult                 | spell-1656 |
| safe-passage      | Safe Passage      | 3    | arcane, divine, primal         | spell-1659 |
| slow              | Slow              | 3    | arcane, occult, primal         | spell-1677 |
| speak-with-plants | Speak with Plants | 3    | divine, occult, primal         | spell-1681 |
| vampiric-feast    | Vampiric Feast    | 3    | arcane, divine, occult         | spell-1736 |
| veil-of-privacy   | Veil of Privacy   | 3    | arcane, occult, primal         | spell-1739 |
| wall-of-thorns    | Wall of Thorns    | 3    | arcane, primal                 | spell-1752 |
| wall-of-wind      | Wall of Wind      | 3    | arcane, primal                 | spell-1753 |

#### Rank 4: 33

| id                  | label               | rank | traditions                     | AoN        |
| ------------------- | ------------------- | ---- | ------------------------------ | ---------- |
| aerial-form         | Aerial Form         | 4    | arcane, primal                 | spell-1437 |
| clairvoyance        | Clairvoyance        | 4    | arcane, occult                 | spell-1466 |
| confusion           | Confusion           | 4    | arcane, occult                 | spell-1471 |
| creation            | Creation            | 4    | arcane, primal                 | spell-1477 |
| detect-scrying      | Detect Scrying      | 4    | arcane, occult                 | spell-1487 |
| dinosaur-form       | Dinosaur Form       | 4    | primal                         | spell-1489 |
| dispelling-globe    | Dispelling Globe    | 4    | arcane, divine, occult         | spell-1494 |
| divine-wrath        | Divine Wrath        | 4    | divine                         | spell-1499 |
| fire-shield         | Fire Shield         | 4    | arcane, primal                 | spell-1529 |
| flicker             | Flicker             | 4    | arcane, occult                 | spell-1532 |
| fly                 | Fly                 | 4    | arcane, divine, occult, primal | spell-1534 |
| honeyed-words       | Honeyed Words       | 4    | occult                         | spell-1558 |
| hydraulic-torrent   | Hydraulic Torrent   | 4    | primal                         | spell-1562 |
| liminal-doorway     | Liminal Doorway     | 4    | arcane, occult                 | spell-1587 |
| mirage              | Mirage              | 4    | arcane, occult, primal         | spell-1604 |
| mountain-resilience | Mountain Resilience | 4    | arcane, primal                 | spell-1610 |
| nightmare           | Nightmare           | 4    | arcane, occult                 | spell-1615 |
| outcasts-curse      | Outcast's Curse     | 4    | arcane, divine, occult         | spell-1620 |
| peaceful-bubble     | Peaceful Bubble     | 4    | arcane, occult                 | spell-1624 |
| planar-tether       | Planar Tether       | 4    | arcane, divine, occult         | spell-1636 |
| read-omens          | Read Omens          | 4    | divine, occult                 | spell-1647 |
| rewrite-memory      | Rewrite Memory      | 4    | occult                         | spell-1655 |
| shape-stone         | Shape Stone         | 4    | arcane, primal                 | spell-1667 |
| suggestion          | Suggestion          | 4    | arcane, occult                 | spell-1693 |
| talking-corpse      | Talking Corpse      | 4    | divine, occult                 | spell-1712 |
| telepathy           | Telepathy           | 4    | arcane, occult                 | spell-1719 |
| translocate         | Translocate         | 4    | arcane, occult                 | spell-1724 |
| unfettered-movement | Unfettered Movement | 4    | arcane, divine, primal         | spell-1732 |
| vapor-form          | Vapor Form          | 4    | arcane, occult, primal         | spell-1738 |
| vision-of-death     | Vision of Death     | 4    | arcane, occult                 | spell-1742 |
| vital-beacon        | Vital Beacon        | 4    | divine, primal                 | spell-1743 |
| wall-of-fire        | Wall of Fire        | 4    | arcane, primal                 | spell-1748 |
| weapon-storm        | Weapon Storm        | 4    | arcane, primal                 | spell-1758 |

#### Rank 5: 39

| id                      | label                   | rank | traditions                     | AoN        |
| ----------------------- | ----------------------- | ---- | ------------------------------ | ---------- |
| banishment              | Banishment              | 5    | arcane, divine, occult, primal | spell-1448 |
| breath-of-life          | Breath of Life          | 5    | divine                         | spell-1456 |
| control-water           | Control Water           | 5    | arcane, primal                 | spell-1473 |
| divine-immolation       | Divine Immolation       | 5    | divine                         | spell-1496 |
| dreaming-potential      | Dreaming Potential      | 5    | occult                         | spell-1504 |
| elemental-form          | Elemental Form          | 5    | arcane, primal                 | spell-1510 |
| false-vision            | False Vision            | 5    | arcane, occult                 | spell-1522 |
| hallucination           | Hallucination           | 5    | arcane, occult                 | spell-1551 |
| howling-blizzard        | Howling Blizzard        | 5    | arcane, primal                 | spell-1559 |
| illusory-scene          | Illusory Scene          | 5    | arcane, occult                 | spell-1570 |
| impaling-spike          | Impaling Spike          | 5    | arcane, primal                 | spell-1571 |
| invoke-spirits          | Invoke Spirits          | 5    | arcane, divine, occult         | spell-1578 |
| magic-passage           | Magic Passage           | 5    | arcane, primal                 | spell-1591 |
| mariners-curse          | Mariner's Curse         | 5    | arcane, occult, primal         | spell-1593 |
| mind-probe              | Mind Probe              | 5    | arcane, occult                 | spell-1601 |
| moon-frenzy             | Moon Frenzy             | 5    | primal                         | spell-1609 |
| natures-pathway         | Nature's Pathway        | 5    | primal                         | spell-1613 |
| plant-form              | Plant Form              | 5    | primal                         | spell-1637 |
| scouting-eye            | Scouting Eye            | 5    | arcane, divine, occult         | spell-1661 |
| sending                 | Sending                 | 5    | arcane, divine, occult         | spell-1665 |
| shadow-blast            | Shadow Blast            | 5    | divine, occult                 | spell-1666 |
| slither                 | Slither                 | 5    | arcane, occult                 | spell-1676 |
| speak-with-stones       | Speak with Stones       | 5    | divine, occult, primal         | spell-1682 |
| spiritual-guardian      | Spiritual Guardian      | 5    | divine                         | spell-1688 |
| subconscious-suggestion | Subconscious Suggestion | 5    | arcane, occult                 | spell-1692 |
| summon-celestial        | Summon Celestial        | 5    | divine                         | spell-1695 |
| summon-dragon           | Summon Dragon           | 5    | arcane, divine, occult, primal | spell-1697 |
| summon-entity           | Summon Entity           | 5    | occult                         | spell-1699 |
| summon-fiend            | Summon Fiend            | 5    | divine                         | spell-1701 |
| summon-giant            | Summon Giant            | 5    | primal                         | spell-1702 |
| summon-monitor          | Summon Monitor          | 5    | divine                         | spell-1704 |
| synaptic-pulse          | Synaptic Pulse          | 5    | occult                         | spell-1710 |
| telekinetic-haul        | Telekinetic Haul        | 5    | arcane, occult                 | spell-1716 |
| toxic-cloud             | Toxic Cloud             | 5    | arcane, primal                 | spell-1722 |
| truespeech              | Truespeech              | 5    | arcane, divine, occult         | spell-1728 |
| umbral-journey          | Umbral Journey          | 5    | arcane, occult                 | spell-1729 |
| wall-of-ice             | Wall of Ice             | 5    | arcane, primal                 | spell-1750 |
| wall-of-stone           | Wall of Stone           | 5    | arcane, primal                 | spell-1751 |
| wave-of-despair         | Wave of Despair         | 5    | arcane, occult                 | spell-1757 |

### rank-6-10.json and rituals.json (Task 5): 100

#### Rank 6: 24

| id                      | label                   | rank | traditions                     | AoN        |
| ----------------------- | ----------------------- | ---- | ------------------------------ | ---------- |
| blessed-boundary        | Blessed Boundary        | 6    | divine                         | spell-1452 |
| chain-lightning         | Chain Lightning         | 6    | arcane, primal                 | spell-1462 |
| cursed-metamorphosis    | Cursed Metamorphosis    | 6    | arcane, occult, primal         | spell-1479 |
| disintegrate            | Disintegrate            | 6    | arcane                         | spell-1492 |
| dominate                | Dominate                | 6    | arcane, divine, occult         | spell-1501 |
| dragon-form             | Dragon Form             | 6    | arcane, divine, occult, primal | spell-1502 |
| field-of-life           | Field of Life           | 6    | divine, primal                 | spell-1526 |
| mislead                 | Mislead                 | 6    | arcane, occult                 | spell-1605 |
| never-mind              | Never Mind              | 6    | arcane, occult                 | spell-1614 |
| petrify                 | Petrify                 | 6    | arcane, primal                 | spell-1628 |
| phantasmal-calamity     | Phantasmal Calamity     | 6    | arcane, occult                 | spell-1630 |
| raise-dead              | Raise Dead              | 6    | divine                         | spell-1645 |
| repulsion               | Repulsion               | 6    | arcane, divine, occult         | spell-1650 |
| scrying                 | Scrying                 | 6    | arcane, occult                 | spell-1662 |
| spellwrack              | Spellwrack              | 6    | arcane, divine, occult         | spell-1683 |
| spirit-blast            | Spirit Blast            | 6    | divine, occult                 | spell-1685 |
| tangling-creepers       | Tangling Creepers       | 6    | arcane, primal                 | spell-1714 |
| teleport                | Teleport                | 6    | arcane, occult                 | spell-1720 |
| tree-of-seasons         | Tree of Seasons         | 6    | primal                         | spell-1725 |
| truesight               | Truesight               | 6    | arcane, divine, occult, primal | spell-1727 |
| vampiric-exsanguination | Vampiric Exsanguination | 6    | arcane, divine, occult         | spell-1735 |
| vibrant-pattern         | Vibrant Pattern         | 6    | arcane, occult                 | spell-1741 |
| wall-of-force           | Wall of Force           | 6    | arcane, occult                 | spell-1749 |
| zealous-conviction      | Zealous Conviction      | 6    | divine, occult                 | spell-1760 |

#### Rank 7: 20

| id                   | label                | rank | traditions                     | AoN        |
| -------------------- | -------------------- | ---- | ------------------------------ | ---------- |
| contingency          | Contingency          | 7    | arcane                         | spell-1472 |
| divine-decree        | Divine Decree        | 7    | divine                         | spell-1495 |
| duplicate-foe        | Duplicate Foe        | 7    | arcane, occult                 | spell-1505 |
| eclipse-burst        | Eclipse Burst        | 7    | arcane, divine, primal         | spell-1508 |
| energy-aegis         | Energy Aegis         | 7    | arcane, divine, occult, primal | spell-1512 |
| execute              | Execute              | 7    | divine, primal                 | spell-1519 |
| fiery-body           | Fiery Body           | 7    | arcane, primal                 | spell-1527 |
| interplanar-teleport | Interplanar Teleport | 7    | arcane, divine, occult, primal | spell-1576 |
| mask-of-terror       | Mask of Terror       | 7    | arcane, occult, primal         | spell-1595 |
| planar-palace        | Planar Palace        | 7    | arcane, occult                 | spell-1634 |
| planar-seal          | Planar Seal          | 7    | arcane, divine, occult         | spell-1635 |
| possession           | Possession           | 7    | occult                         | spell-1638 |
| project-image        | Project Image        | 7    | arcane, occult                 | spell-1640 |
| regenerate           | Regenerate           | 7    | divine, primal                 | spell-1648 |
| retrocognition       | Retrocognition       | 7    | arcane, occult                 | spell-1652 |
| sunburst             | Sunburst             | 7    | divine, primal                 | spell-1707 |
| true-target          | True Target          | 7    | arcane, occult                 | spell-1726 |
| unfettered-pack      | Unfettered Pack      | 7    | primal                         | spell-1733 |
| volcanic-eruption    | Volcanic Eruption    | 7    | primal                         | spell-1746 |
| warp-mind            | Warp Mind            | 7    | arcane, occult                 | spell-1754 |

#### Rank 8: 15

| id                            | label                         | rank | traditions             | AoN        |
| ----------------------------- | ----------------------------- | ---- | ---------------------- | ---------- |
| arctic-rift                   | Arctic Rift                   | 8    | arcane, primal         | spell-1444 |
| canticle-of-everlasting-grief | Canticle of Everlasting Grief | 8    | divine, occult         | spell-1459 |
| desiccate                     | Desiccate                     | 8    | arcane, primal         | spell-1484 |
| disappearance                 | Disappearance                 | 8    | arcane, occult         | spell-1490 |
| divine-inspiration            | Divine Inspiration            | 8    | divine                 | spell-1497 |
| earthquake                    | Earthquake                    | 8    | arcane, primal         | spell-1507 |
| hidden-mind                   | Hidden Mind                   | 8    | arcane, occult         | spell-1556 |
| migration                     | Migration                     | 8    | primal                 | spell-1600 |
| moment-of-renewal             | Moment of Renewal             | 8    | divine, primal         | spell-1607 |
| monstrosity-form              | Monstrosity Form              | 8    | arcane, primal         | spell-1608 |
| pinpoint                      | Pinpoint                      | 8    | arcane, divine, occult | spell-1633 |
| punishing-winds               | Punishing Winds               | 8    | primal                 | spell-1643 |
| quandary                      | Quandary                      | 8    | arcane, occult         | spell-1644 |
| uncontrollable-dance          | Uncontrollable Dance          | 8    | arcane, occult         | spell-1730 |
| unrelenting-observation       | Unrelenting Observation       | 8    | arcane, occult         | spell-1734 |

#### Rank 9: 12

| id                    | label                 | rank | traditions             | AoN        |
| --------------------- | --------------------- | ---- | ---------------------- | ---------- |
| detonate-magic        | Detonate Magic        | 9    | arcane, primal         | spell-1488 |
| falling-stars         | Falling Stars         | 9    | arcane, primal         | spell-1521 |
| foresight             | Foresight             | 9    | arcane, divine, occult | spell-1537 |
| implosion             | Implosion             | 9    | arcane, primal         | spell-1572 |
| massacre              | Massacre              | 9    | arcane, divine, primal | spell-1596 |
| metamorphosis         | Metamorphosis         | 9    | arcane, primal         | spell-1599 |
| overwhelming-presence | Overwhelming Presence | 9    | divine, occult         | spell-1621 |
| phantasmagoria        | Phantasmagoria        | 9    | arcane, occult         | spell-1629 |
| seize-soul            | Seize Soul            | 9    | divine, occult         | spell-1664 |
| unfathomable-song     | Unfathomable Song     | 9    | occult                 | spell-1731 |
| wails-of-the-damned   | Wails of the Damned   | 9    | divine, occult         | spell-1747 |
| wrathful-storm        | Wrathful Storm        | 9    | primal                 | spell-1759 |

#### Rank 10: 10

| id                | label             | rank | traditions                     | AoN        |
| ----------------- | ----------------- | ---- | ------------------------------ | ---------- |
| avatar            | Avatar            | 10   | divine                         | spell-1446 |
| cataclysm         | Cataclysm         | 10   | arcane, primal                 | spell-1460 |
| fabricated-truth  | Fabricated Truth  | 10   | occult                         | spell-1520 |
| freeze-time       | Freeze Time       | 10   | arcane, occult                 | spell-1538 |
| gate              | Gate              | 10   | arcane, divine, occult         | spell-1540 |
| indestructibility | Indestructibility | 10   | arcane, divine, occult, primal | spell-1573 |
| manifestation     | Manifestation     | 10   | arcane, divine, occult, primal | spell-1592 |
| nature-incarnate  | Nature Incarnate  | 10   | primal                         | spell-1612 |
| remake            | Remake            | 10   | arcane, divine, occult, primal | spell-1649 |
| revival           | Revival           | 10   | divine, primal                 | spell-1654 |

#### Rituals (rituals.json): 19

| id                  | label               | rank | grant                     | AoN        |
| ------------------- | ------------------- | ---- | ------------------------- | ---------- |
| animate-object      | Animate Object      | 2    | ritual: plain picker only | ritual-107 |
| consecrate          | Consecrate          | 2    | ritual: plain picker only | ritual-115 |
| create-undead       | Create Undead       | 2    | ritual: plain picker only | ritual-117 |
| geas                | Geas                | 3    | ritual: plain picker only | ritual-118 |
| rune-trap           | Rune Trap           | 3    | ritual: plain picker only | ritual-124 |
| atone               | Atone               | 4    | ritual: plain picker only | ritual-108 |
| blight              | Blight              | 4    | ritual: plain picker only | ritual-111 |
| plant-growth        | Plant Growth        | 4    | ritual: plain picker only | ritual-121 |
| call-spirit         | Call Spirit         | 5    | ritual: plain picker only | ritual-112 |
| planar-servitor     | Planar Servitor     | 5    | ritual: plain picker only | ritual-120 |
| resurrect           | Resurrect           | 5    | ritual: plain picker only | ritual-123 |
| awaken-animal       | Awaken Animal       | 6    | ritual: plain picker only | ritual-109 |
| binding-circle      | Binding Circle      | 6    | ritual: plain picker only | ritual-110 |
| commune             | Commune             | 6    | ritual: plain picker only | ritual-114 |
| primal-call         | Primal Call         | 6    | ritual: plain picker only | ritual-122 |
| collective-memories | Collective Memories | 7    | ritual: plain picker only | ritual-113 |
| planar-displacement | Planar Displacement | 7    | ritual: plain picker only | ritual-119 |
| control-weather     | Control Weather     | 8    | ritual: plain picker only | ritual-116 |
| wish                | Wish                | 10   | ritual: plain picker only | ritual-125 |

### focus-bard.json, focus-witch.json, focus-wizard.json (Task 6): 53

#### Bard (focus-bard.json): 19

| id                               | label                                  | rank | grant                                                            | AoN        |
| -------------------------------- | -------------------------------------- | ---- | ---------------------------------------------------------------- | ---------- |
| counter-performance              | Counter Performance                    | 1    | fixed: class pick bard                                           | spell-1762 |
| courageous-anthem                | Courageous Anthem                      | C1   | fixed: class pick bard                                           | spell-1763 |
| hymn-of-healing                  | Hymn of Healing                        | 1    | fixed: feat hymn-of-healing                                      | spell-1768 |
| lingering-composition            | Lingering Composition                  | 1    | fixed: feat lingering-composition (maestro muse grants the feat) | spell-1769 |
| loremasters-etude                | Loremaster's Etude                     | 1    | fixed: feat loremasters-etude                                    | spell-1770 |
| song-of-strength                 | Song of Strength                       | C1   | fixed: feat song-of-strength                                     | spell-1775 |
| uplifting-overture               | Uplifting Overture                     | C1   | fixed: feat uplifting-overture                                   | spell-1779 |
| rallying-anthem                  | Rallying Anthem                        | C2   | fixed: feat rallying-anthem                                      | spell-1773 |
| triple-time                      | Triple Time                            | C2   | fixed: feat triple-time                                          | spell-1778 |
| dirge-of-doom                    | Dirge of Doom                          | C3   | fixed: feat dirge-of-doom                                        | spell-1764 |
| song-of-marching                 | Song of Marching                       | C3   | fixed: feat song-of-marching                                     | spell-1774 |
| fortissimo-composition           | Fortissimo Composition                 | 4    | fixed: feat fortissimo-composition                               | spell-1766 |
| deathward-ode                    | Deathward Ode (AoN: Ode to Ouroboros)  | 5    | fixed: feat deathward-ode                                        | spell-1771 |
| house-of-imaginary-walls         | House of Imaginary Walls               | C5   | fixed: feat house-of-imaginary-walls                             | spell-1767 |
| symphony-of-the-unfettered-heart | Symphony of the Unfettered Heart       | 5    | fixed: feat symphony-of-the-unfettered-heart                     | spell-1777 |
| allegro                          | Allegro                                | C7   | fixed: feat allegro                                              | spell-1761 |
| soothing-ballad                  | Soothing Ballad                        | 7    | fixed: feat soothing-ballad                                      | spell-1776 |
| enrapturing-refrain              | Enrapturing Refrain (AoN: Pied Piping) | 10   | fixed: feat enrapturing-refrain                                  | spell-1772 |
| fatal-aria                       | Fatal Aria                             | 10   | fixed: feat fatal-aria                                           | spell-1765 |

#### Witch (focus-witch.json): 20

| id                  | label               | rank | grant                                                                             | AoN        |
| ------------------- | ------------------- | ---- | --------------------------------------------------------------------------------- | ---------- |
| blood-ward          | Blood Ward          | 1    | option grant: lesson of protection (basic-lesson, greater-lesson, major-lesson)   | spell-1874 |
| cackle              | Cackle              | 1    | fixed: feat cackle                                                                | spell-1875 |
| clinging-ice        | Clinging Ice        | C1   | fixed: patron pick winter                                                         | spell-1887 |
| discern-secrets     | Discern Secrets     | C1   | fixed: patron pick script                                                         | spell-1888 |
| elemental-betrayal  | Elemental Betrayal  | 1    | option grant: lesson of the elements (basic-lesson, greater-lesson, major-lesson) | spell-1878 |
| evil-eye            | Evil Eye            | C1   | fixed: patron pick spite                                                          | spell-1889 |
| life-boost          | Life Boost          | 1    | option grant: lesson of life (basic-lesson, greater-lesson, major-lesson)         | spell-1879 |
| needle-of-vengeance | Needle of Vengeance | 1    | option grant: lesson of vengeance (basic-lesson, greater-lesson, major-lesson)    | spell-1881 |
| nudge-fate          | Nudge Fate          | C1   | fixed: patron pick fate                                                           | spell-1890 |
| patrons-puppet      | Patron's Puppet     | 1    | choice: every witch, one of the two (`is_class_witch`)                            | spell-1882 |
| phase-familiar      | Phase Familiar      | 1    | choice: every witch, one of the two (`is_class_witch`)                            | spell-1884 |
| shroud-of-night     | Shroud of Night     | C1   | fixed: patron pick night                                                          | spell-1891 |
| stoke-the-heart     | Stoke the Heart     | C1   | fixed: patron pick faith                                                          | spell-1892 |
| veil-of-dreams      | Veil of Dreams      | 1    | option grant: lesson of dreams (basic-lesson, greater-lesson, major-lesson)       | spell-1886 |
| wilding-word        | Wilding Word        | C1   | fixed: patron pick wilds                                                          | spell-1893 |
| deceivers-cloak     | Deceiver's Cloak    | 3    | option grant: lesson of mischief (greater-lesson, major-lesson)                   | spell-1877 |
| malicious-shadow    | Malicious Shadow    | 3    | option grant: lesson of shadow (greater-lesson, major-lesson)                     | spell-1880 |
| personal-blizzard   | Personal Blizzard   | 3    | option grant: lesson of snow (greater-lesson, major-lesson)                       | spell-1883 |
| curse-of-death      | Curse of Death      | 5    | option grant: lesson of death (major-lesson)                                      | spell-1876 |
| restorative-moment  | Restorative Moment  | 5    | option grant: lesson of renewal (major-lesson)                                    | spell-1885 |

#### Wizard (focus-wizard.json): 14

| id                            | label                         | rank | grant                                                       | AoN        |
| ----------------------------- | ----------------------------- | ---- | ----------------------------------------------------------- | ---------- |
| charming-push                 | Charming Push                 | 1    | fixed: school pick mentalism                                | spell-1902 |
| earthworks                    | Earthworks                    | 1    | fixed: school pick civic-wizardry                           | spell-1900 |
| force-bolt                    | Force Bolt                    | 1    | fixed: school pick battle-magic                             | spell-1896 |
| fortify-summoning             | Fortify Summoning             | 1    | fixed: school pick boundary                                 | spell-1898 |
| hand-of-the-apprentice        | Hand of the Apprentice        | 1    | fixed: school pick unified-magical-theory                   | spell-1906 |
| protective-wards              | Protective Wards              | 1    | fixed: school pick ars-grammatica                           | spell-1894 |
| scramble-body                 | Scramble Body                 | 1    | fixed: school pick protean-form                             | spell-1904 |
| community-restoration         | Community Restoration         | 4    | option grant: advanced-school-spell, civic-wizardry         | spell-1901 |
| energy-absorption             | Energy Absorption             | 4    | option grant: advanced-school-spell, battle-magic           | spell-1897 |
| interdisciplinary-incantation | Interdisciplinary Incantation | 4    | option grant: advanced-school-spell, unified-magical-theory | spell-1907 |
| invisibility-cloak            | Invisibility Cloak            | 4    | option grant: advanced-school-spell, mentalism              | spell-1903 |
| rune-of-observation           | Rune of Observation           | 4    | option grant: advanced-school-spell, ars-grammatica         | spell-1895 |
| shifting-form                 | Shifting Form                 | 4    | option grant: advanced-school-spell, protean-form           | spell-1905 |
| spiral-of-horrors             | Spiral of Horrors             | 4    | option grant: advanced-school-spell, boundary               | spell-1899 |

### focus-cleric.json (Task 7): 74

#### Cleric domain spells: 74

| id                     | label                  | rank | grant                                                                                                                           | AoN        |
| ---------------------- | ---------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| pushing-gust           | Pushing Gust           | 1    | choice: air domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`         | spell-1780 |
| disperse-into-air      | Disperse into Air      | 4    | choice: air domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                  | spell-1781 |
| ignite-ambition        | Ignite Ambition        | 1    | choice: ambition domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`    | spell-1782 |
| competitive-edge       | Competitive Edge       | 4    | choice: ambition domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                             | spell-1783 |
| face-in-the-crowd      | Face in the Crowd      | 1    | choice: cities domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`      | spell-1784 |
| pulse-of-civilization  | Pulse of Civilization  | 4    | choice: cities domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                               | spell-1785 |
| veil-of-confidence     | Veil of Confidence     | 1    | choice: confidence domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`  | spell-1786 |
| delusional-pride       | Delusional Pride       | 4    | choice: confidence domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                           | spell-1787 |
| creative-splash        | Creative Splash        | 1    | choice: creation domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`    | spell-1788 |
| artistic-flourish      | Artistic Flourish      | 4    | choice: creation domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                             | spell-1789 |
| cloak-of-shadow        | Cloak of Shadow        | 1    | choice: darkness domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`    | spell-1790 |
| darkened-sight         | Darkened Sight         | 4    | choice: darkness domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                             | spell-1791 |
| deaths-call            | Death's Call           | 1    | choice: death domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`       | spell-1792 |
| eradicate-undeath      | Eradicate Undeath      | 4    | choice: death domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                | spell-1793 |
| cry-of-destruction     | Cry of Destruction     | 1    | choice: destruction domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2` | spell-1794 |
| destructive-aura       | Destructive Aura       | 4    | choice: destruction domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                          | spell-1795 |
| sweet-dream            | Sweet Dream            | 1    | choice: dreams domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`      | spell-1796 |
| dreamers-call          | Dreamer's Call         | 4    | choice: dreams domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                               | spell-1797 |
| hurtling-stone         | Hurtling Stone         | 1    | choice: earth domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`       | spell-1798 |
| localized-quake        | Localized Quake        | 4    | choice: earth domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                | spell-1799 |
| soothing-words         | Soothing Words         | 1    | choice: family domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`      | spell-1800 |
| unity                  | Unity                  | 4    | choice: family domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                               | spell-1801 |
| read-fate              | Read Fate              | 1    | choice: fate domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`        | spell-1802 |
| tempt-fate             | Tempt Fate             | 4    | choice: fate domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                 | spell-1803 |
| fire-ray               | Fire Ray               | 1    | choice: fire domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`        | spell-1804 |
| flame-barrier          | Flame Barrier          | 4    | choice: fire domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                 | spell-1805 |
| unimpeded-stride       | Unimpeded Stride       | 1    | choice: freedom domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`     | spell-1806 |
| word-of-freedom        | Word of Freedom        | 4    | choice: freedom domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                              | spell-1807 |
| healers-blessing       | Healer's Blessing      | 1    | choice: healing domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`     | spell-1808 |
| rebuke-death           | Rebuke Death           | 4    | choice: healing domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                              | spell-1809 |
| overstuff              | Overstuff              | 1    | choice: indulgence domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`  | spell-1810 |
| take-its-course        | Take its Course        | 4    | choice: indulgence domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                           | spell-1811 |
| scholarly-recollection | Scholarly Recollection | 1    | choice: knowledge domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`   | spell-1812 |
| know-the-enemy         | Know the Enemy         | 4    | choice: knowledge domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                            | spell-1813 |
| bit-of-luck            | Bit of Luck            | 1    | choice: luck domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`        | spell-1814 |
| lucky-break            | Lucky Break            | 4    | choice: luck domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                 | spell-1815 |
| magics-vessel          | Magic's Vessel         | 1    | choice: magic domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`       | spell-1816 |
| mystic-beacon          | Mystic Beacon          | 4    | choice: magic domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                | spell-1817 |
| athletic-rush          | Athletic Rush          | 1    | choice: might domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`       | spell-1818 |
| enduring-might         | Enduring Might         | 4    | choice: might domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                | spell-1819 |
| moonbeam               | Moonbeam               | 1    | choice: moon domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`        | spell-1820 |
| touch-of-the-moon      | Touch of the Moon      | 4    | choice: moon domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                 | spell-1821 |
| vibrant-thorns         | Vibrant Thorns         | 1    | choice: nature domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`      | spell-1822 |
| natures-bounty         | Nature's Bounty        | 4    | choice: nature domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                               | spell-1823 |
| waking-nightmare       | Waking Nightmare       | 1    | choice: nightmares domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`  | spell-1824 |
| shared-nightmare       | Shared Nightmare       | 4    | choice: nightmares domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                           | spell-1825 |
| savor-the-sting        | Savor the Sting        | 1    | choice: pain domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`        | spell-1826 |
| retributive-pain       | Retributive Pain       | 4    | choice: pain domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                 | spell-1827 |
| charming-touch         | Charming Touch         | 1    | choice: passion domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`     | spell-1828 |
| captivating-adoration  | Captivating Adoration  | 4    | choice: passion domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                              | spell-1829 |
| perfected-mind         | Perfected Mind         | 1    | choice: perfection domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`  | spell-1830 |
| perfected-body         | Perfected Body         | 4    | choice: perfection domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                           | spell-1831 |
| protectors-sacrifice   | Protector's Sacrifice  | 1    | choice: protection domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`  | spell-1832 |
| protectors-sphere      | Protector's Sphere     | 4    | choice: protection domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                           | spell-1833 |
| whispering-quiet       | Whispering Quiet       | 1    | choice: secrecy domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`     | spell-1834 |
| safeguard-secret       | Safeguard Secret       | 4    | choice: secrecy domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                              | spell-1835 |
| dazzling-flash         | Dazzling Flash         | 1    | choice: sun domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`         | spell-1836 |
| vital-luminance        | Vital Luminance        | 4    | choice: sun domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                  | spell-1837 |
| agile-feet             | Agile Feet             | 1    | choice: travel domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`      | spell-1838 |
| travelers-transit      | Traveler's Transit     | 4    | choice: travel domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                               | spell-1839 |
| sudden-shift           | Sudden Shift           | 1    | choice: trickery domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`    | spell-1840 |
| tricksters-twin        | Trickster's Twin       | 4    | choice: trickery domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                             | spell-1841 |
| word-of-truth          | Word of Truth          | 1    | choice: truth domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`       | spell-1842 |
| glimpse-the-truth      | Glimpse the Truth      | 4    | choice: truth domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                | spell-1843 |
| touch-of-obedience     | Touch of Obedience     | 1    | choice: tyranny domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`     | spell-1844 |
| commanding-lash        | Commanding Lash        | 4    | choice: tyranny domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                              | spell-1845 |
| touch-of-undeath       | Touch of Undeath       | 1    | choice: undeath domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`     | spell-1846 |
| malignant-sustenance   | Malignant Sustenance   | 4    | choice: undeath domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                              | spell-1847 |
| tidal-surge            | Tidal Surge            | 1    | choice: water domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`       | spell-1848 |
| downpour               | Downpour               | 4    | choice: water domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                | spell-1849 |
| appearance-of-wealth   | Appearance of Wealth   | 1    | choice: wealth domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`      | spell-1850 |
| precious-metals        | Precious Metals        | 4    | choice: wealth domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                               | spell-1851 |
| weapon-surge           | Weapon Surge           | 1    | choice: zeal domain, initial (Domain Initiate: `feat_domain_initiate`, `feat_domain_initiate_2`) + `domain_1`/`domain_2`        | spell-1852 |
| zeal-for-battle        | Zeal for Battle        | 4    | choice: zeal domain, advanced (Advanced Domain: `feat_advanced_domain`) + `domain_1`/`domain_2`                                 | spell-1853 |

### focus-druid.json, focus-ranger.json (Task 8): 20

#### Druid (focus-druid.json): 9

| id               | label            | rank | grant                                                                                             | AoN        |
| ---------------- | ---------------- | ---- | ------------------------------------------------------------------------------------------------- | ---------- |
| cornucopia       | Cornucopia       | 1    | fixed: order pick leaf; choice: Order Magic (`feat_order_magic`) when the order is not leaf       | spell-1856 |
| heal-animal      | Heal Animal      | 1    | fixed: order pick animal; choice: Order Magic (`feat_order_magic`) when the order is not animal   | spell-1855 |
| tempest-surge    | Tempest Surge    | 1    | fixed: order pick storm; choice: Order Magic (`feat_order_magic`) when the order is not storm     | spell-1860 |
| untamed-form     | Untamed Form     | 1    | fixed: feat untamed-form (untamed order grants the feat)                                          | spell-1861 |
| untamed-shift    | Untamed Shift    | 1    | fixed: order pick untamed; choice: Order Magic (`feat_order_magic`) when the order is not untamed | spell-1862 |
| stormwind-flight | Stormwind Flight | 4    | fixed: feat wind-caller                                                                           | spell-1859 |
| primal-summons   | Primal Summons   | 6    | fixed: feat primal-summons                                                                        | spell-1854 |
| impaling-briars  | Impaling Briars  | 8    | fixed: feat impaling-briars                                                                       | spell-1857 |
| storm-lord       | Storm Lord       | 9    | fixed: feat invoke-disaster                                                                       | spell-1858 |

#### Ranger (focus-ranger.json): 11

| id                    | label                 | rank | grant                                                                        | AoN        |
| --------------------- | --------------------- | ---- | ---------------------------------------------------------------------------- | ---------- |
| gravity-weapon        | Gravity Weapon        | 1    | choice: initiate warden spell (feat initiate-warden, `feat_initiate_warden`) | spell-1863 |
| heal-companion        | Heal Companion        | 1    | choice: initiate warden spell (feat initiate-warden, `feat_initiate_warden`) | spell-1864 |
| magic-hide            | Magic Hide            | 1    | choice: initiate warden spell (feat initiate-warden, `feat_initiate_warden`) | spell-1865 |
| animal-feature        | Animal Feature        | 2    | choice: advanced warden spell (feat advanced-warden, `feat_advanced_warden`) | spell-1866 |
| enlarge-companion     | Enlarge Companion     | 2    | choice: advanced warden spell (feat advanced-warden, `feat_advanced_warden`) | spell-1867 |
| hunters-luck          | Hunter's Luck         | 2    | choice: advanced warden spell (feat advanced-warden, `feat_advanced_warden`) | spell-1868 |
| soothing-mist         | Soothing Mist         | 2    | choice: advanced warden spell (feat advanced-warden, `feat_advanced_warden`) | spell-1869 |
| ephemeral-tracking    | Ephemeral Tracking    | 3    | choice: master warden spell (feat masterful-warden, `feat_masterful_warden`) | spell-1870 |
| rangers-bramble       | Ranger's Bramble      | 3    | choice: master warden spell (feat masterful-warden, `feat_masterful_warden`) | spell-1871 |
| hunters-vision        | Hunter's Vision       | 5    | choice: peerless warden spell (feat peerless-warden, `feat_peerless_warden`) | spell-1872 |
| terrain-transposition | Terrain Transposition | 5    | choice: peerless warden spell (feat peerless-warden, `feat_peerless_warden`) | spell-1873 |
