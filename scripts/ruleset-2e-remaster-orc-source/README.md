# 2e Remaster (ORC) source

Plain JSON that `scripts/build-2e-remaster-orc-catalogs.mjs` turns into `packages/ruleset-2e-remaster-orc/ruleset.json` and `catalogs/*.json`. Run it with `npm run build:2e-remaster-orc-catalogs`, then `npm run build:rulesets` to re-derive the manifest hashes, artifact and catalog entry. Never edit the generated files by hand.

## Files

| File | Holds | Written from |
| ---- | ----- | ------------ |
| `rules.json` | The ruleset body without its catalogs: `id`, `version`, `name`, `edition`, `license`, `coverage`, `resolution` (check dice, proficiency tiers, difficulty ladder), `sheet`, `rests`, `gm` | The Archives of Nethys pages on the core rules, degrees of success and difficulty classes, conditions and resting (filled in by the sheet task) |
| `ancestries.json` | Ancestry catalog | The ancestries pages (filled in by the catalog task) |
| `heritages.json` | Heritage catalog | The heritages listed on each ancestry page |
| `backgrounds.json` | Background catalog | The backgrounds pages |
| `classes.json` | Class catalog | The classes pages |

Each catalog file is `{ "catalog": { "id", "label", ... }, "entries": [ ... ] }`. The `catalog` object is the declaration `ruleset.json` carries (the generator adds `asset`). A file with no entries produces no catalog. The generator writes entries sorted by `id` and object keys sorted, so a rebuild is byte-identical.

## Own-words rule

Every sentence here is written fresh. Copy no rules text from the book or the Archives of Nethys, only names, numbers and facts, and keep paragraphs of rules text out of the data. Do not use Paizo Reserved Material: no deity, place, organisation or named-character names. The build fails on any string that matches `RESERVED_NAMES`, the list exported from `scripts/build-2e-remaster-orc-catalogs.mjs`; add to it there, not here.
