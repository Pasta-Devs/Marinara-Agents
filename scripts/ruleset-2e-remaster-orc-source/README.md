# 2e Remaster (ORC) source

Plain JSON that `scripts/build-2e-remaster-orc-catalogs.mjs` turns into `packages/ruleset-2e-remaster-orc/ruleset.json` and `catalogs/*.json`. Run it with `npm run build:2e-remaster-orc-catalogs`, then `npm run build:rulesets` to re-derive the manifest hashes, artifact and catalog entry. Never edit the generated files by hand.

## Files

| File               | Holds                                                                                                                                                                                                                                                                                                                                          | Written from                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `rules.json`       | The ruleset body without its catalogs: `id`, `version`, `name`, `edition`, `license`, `coverage`, `resolution` (check dice, proficiency tiers, difficulty ladder), `sheet`, `rests`, `gm`, and `gmReference` as a list of parts, where `"$dcTable"` stands for the DC-by-level table the generator writes out from `$dcByLevel` and `$dcSteps` | The Archives of Nethys pages on the core rules, degrees of success and difficulty classes, conditions and resting (filled in by the sheet task) |
| `ancestries.json`  | Ancestry catalog                                                                                                                                                                                                                                                                                                                               | The ancestries pages (filled in by the catalog task)                                                                                            |
| `heritages.json`   | Heritage catalog                                                                                                                                                                                                                                                                                                                               | The heritages listed on each ancestry page                                                                                                      |
| `backgrounds.json` | Background catalog                                                                                                                                                                                                                                                                                                                             | The backgrounds pages                                                                                                                           |
| `classes.json`     | Class catalog                                                                                                                                                                                                                                                                                                                                  | The classes pages                                                                                                                               |

Each catalog file is `{ "catalog": { "id", "label", ... }, "entries": [ ... ] }`. The `catalog` object is the declaration `ruleset.json` carries (the generator adds `asset`). A file with no entries produces no catalog. The generator writes entries sorted by `id` and object keys sorted, so a rebuild is byte-identical.

A catalog source entry holds facts, not a catalog entry: the generator turns each one into the entry the Engine reads (summary, filters, builder `grants` and `rows`) in `ancestryEntry`, `heritageEntry`, `backgroundEntry` and `classEntry`. Facts the catalog format has no place for stay in the source for the guided builder to read:

- `classes.json`: each class's starting ranks (`perception`, `saves`, `attacks`, `defenses`, `classDc`, `skills`), `spellcasting`, and `progression`: `increases` (level, feature, targets, rank, and a `note` when it applies only in part), the cleric's `doctrines`, `weaponSpecialization`, and the levels of skill increases, skill, general, ancestry and class feats, attribute boosts and new spell ranks. The cleric's `patron` lists the parts a patron is chosen by, and the witch's `patrons` the seven patron themes (tradition, skill, hex cantrip, lesson, familiar ability); the sheet's Cleric patron fields and Witch patron field hold the choice.
- `ancestries.json`: `boosts`, `freeBoosts`, `flaws`, `traits`; the alternative of two free boosts and no flaw is not written as a grant.

## Own-words rule

Every sentence here is written fresh. Copy no rules text from the book or the Archives of Nethys, only names, numbers and facts, and keep paragraphs of rules text out of the data. Do not use Paizo Reserved Material: no deity, place, organisation or named-character names. The build fails on any string that matches `RESERVED_NAMES`, the list exported from `scripts/build-2e-remaster-orc-catalogs.mjs`; add to it there, not here.

## Not enforced yet

Rules the Engine's sheet, rest and check format cannot hold yet. Each is written as Game Master text in `rules.json` (`gm` or `gmReference`) instead; MODELING.md will carry this list.

- **Hit points from a night's rest.** A rest step restores a fixed amount or a share of the maximum, never a value off the sheet. The sheet works the amount out as Night's rest healing (`rest_hp`), and the Game Master restores that number.
- **Recovery checks and other flat checks.** The Engine has no plain d20 roll without a sheet number. A dying character stays dying until an ally heals or stabilises them, or a hero point saves them.
- **Gaining dying and wounded when knocked out.** Written as a table to pick from: the dying value by wounded, and the critical version.
- **Doomed lowering the dying value that kills.** The dying track's maximum cannot read another track, so it stays 4 and the Game Master text gives the value that kills at each doomed value.
- **Wounded ending.** Wounded ends with Treat Wounds, or at full hit points after 10 minutes of rest. No rest step clears it, and the Game Master text says when to set it to 0.
- **Damage while dying.** Raising dying when a dying character is hit is a pick table in the Game Master text.
- **Hero points.** Rerolling a check and avoiding death are Game Master text; the pool only counts the points.
- **Lore checks.** A Lore row is not rolled as a check; the Game Master calls the closest skill at an easier DC.
- **Spell slots and focus pool size by class.** Typed in as fields (0 by default) until the class tables arrive.
- **Ranks above trained at 1st level.** A class pick trains only what the class trains to trained; a fighter's expert Perception, Fortitude and Reflex, and every class's expert or better starting weapons and saves, are in the source for the guided builder.
- **Extra skills from Intelligence.** A class's skill choice offers its fixed count; the extra skills an Intelligence modifier gives are not counted for the player.
- **Two picks setting one field.** A heritage that changes the ancestry's hit points or Speed (unbreakable goblin, root leshy, hold-scarred orc, seaweed leshy) sets the field too; which pick wins depends on the guided builder.
- **Trained-only skill actions.** The Game Master text says an untrained character cannot try them; the sheet does not mark which actions they are.
