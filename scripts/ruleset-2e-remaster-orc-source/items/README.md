# Gear source inventory (0.5.0)

Every Player Core (2023 Remaster) weapon, armor, shield, adventuring gear entry, assistive item, service and class kit, read from the Archives of Nethys search index (`POST https://elasticsearch.aonprd.com/aon/_search`; categories `weapon`, `armor`, `shield`, `equipment` and `class-kit`). The content files built from it (Task 1 onward) hold one catalog entry for each row below. This file holds names, numbers and closed lists only; item summaries are written fresh.

## Own-words rule

The same rule as the parent README: write every sentence fresh, copy no rules text from the book or the Archives of Nethys (at most 8 consecutive words shared, closed lists and numeric phrases exempt), and use no Reserved Material. Item names and numbers are exempt; descriptions, kit notes and rules sentences are not.

## Which AoN entries count

- An entry counts when its source is exactly "Player Core" (any position in AoN's `source` list) and it is a remaster entry: it carries `legacy_id`, or it has neither `legacy_id` nor `remaster_id` and its primary source is Player Core. Arbalest (`weapon-432`) is the one such weapon.
- AoN files the 19 weapons below under another primary source (the Tian Xia book's reprint) while still listing Player Core pages 277 to 280. They carry `legacy_id`, so they count: Spear, Staff, Katar, Bo Staff, Glaive, Starknife, Sword Cane, Kama, Katana, Khakkhara, Kukri, Nunchaku, Sai, Temple Sword, Wakizashi, Heavy Crossbow, Composite Longbow, Shortbow, Shuriken. A search on primary source alone reports 69 weapons and misses them; with them the catalog has 85.
- Bola exists twice: `weapon-433` (primary Player Core, no `legacy_id`) and `weapon-331` (the Treasure Vault remaster copy, listing Player Core page 280, carrying `legacy_id`). One Bola is kept, the one with `legacy_id` (`weapon-331`); the other is dropped.
- Ignored: every legacy Core Rulebook entry (no `remaster_id`); entries whose source is Player Core 2, Treasure Vault only or any other book; variant rows that repeat a base row.
- AoN lists each variant item as its own document, sharing a numeric stem with a header row that has no price (Lantern, Lock, Manacles, Tent and so on). Header rows are dropped; a variant row is kept when it has a price. Where the first variant repeats the base row (same name and price) the repeat is dropped.

## Counts per catalog

| Catalog (Task 1 name) | Kinds held                                                                    | Count                |
| --------------------- | ----------------------------------------------------------------------------- | -------------------- |
| `weapons`             | 20 simple, 57 martial, 4 advanced, 4 ammunition lines                         | 85                   |
| `armor`               | 12 armors, 4 shields                                                          | 16                   |
| `gear`                | 106 adventuring gear rows (variants included), 8 assistive items, 27 services | 141                  |
| class kits            | 8 (one per class, Player Core page 268)                                       | 8 starting-gear kits |

Three item catalogs, so the package would use 10 of the Engine's 12. Every catalog is far below 2000 entries and 2 MiB.

## Excluded

- Alchemical Bomb (an alchemical item), Shield Bash and Fist (unarmed attacks and shield bashes wait for a combat block): not items a character buys and carries, so left out of the weapons catalog.
- Clothing (Explorer's) (Gear): explorer's clothing exists once, as the armor entry `explorers-clothing`; a second copy in the gear catalog would give the picker and the name lookup two items with one meaning. The gear catalog therefore holds 141 entries (106 gear and tools, 8 assistive items, 27 services).
- Unarmored (`armor-1`, the placeholder row for no armor): not an item. No armor worn reads defaults (AC bonus 0, Dexterity cap 99, category 0).
- Hearing Aid (Magical) (5 gp): a magical item. The plain Hearing Aid (5 sp) is kept.
- Every alchemical, magic, GM Core, Player Core 2 and Treasure Vault-only item. The seven item-bonus rows (`...-bonus-NNNN`) under the higher-quality toolkit variants are rules tables and are not items.
- The 5 services and 3 assistive/gear header rows with no price (Beverages, Lodging, Meals, Transportation and Spellcasting headers, Wheelchair and Hearing Aid headers, Barding): the variants under them are kept.
- Higher-level variants and uncommon items stay in (the Level and Rarity columns say which). They are mundane Player Core entries, not magic: Sterling, Expanded, Virtuoso and Superb kits, the Good and Superior locks and manacles, and the uncommon Scholarly Journal and Survey Map. Task 1 may drop the uncommon ones from the starting-gear pick; the catalog keeps them.
- Not Player Core 1, so not here: the dragonhide, Holy Chain and other armors of Player Core 2; Khopesh, Mambele, Thunder Sling, Breaching Pike, Daikyu and the other weapons whose Player Core 2 or Tian Xia-only copies show up in a loose search.

## Rules found on AoN (own words, with the numbers)

**Armor Speed penalty** (Player Core, armor statistics). A suit lowers its wearer's Speed by the listed number of feet, and the same cut applies to every other movement type the wearer has (climb, swim). Speed can't be cut below 5 ft. A wearer whose Strength modifier is at least the armor's Strength value cuts the penalty by 5 ft: a -5 ft penalty vanishes and a -10 ft penalty becomes -5 ft. A shield has its own Speed penalty (the tower shield's -5 ft), which applies while it is held, raised or not, and is not reduced by Strength.

**Armor check penalty.** Worn armor subtracts its check penalty from skill checks keyed to Strength or Dexterity, except checks that carry the attack trait. The skills keyed to those two scores here are Acrobatics, Athletics, Stealth and Thievery. A wearer whose Strength modifier is at least the armor's Strength value takes no check penalty at all. (The book applies the penalty to those skills' DCs as well; the sheet has no skill DCs, so only checks are modeled.)

**The Strength entry** is a modifier, not a score (leather +0, full plate +4); it is met when the wearer's Strength modifier is at least that number.

**Bulk.** An item's Bulk is a whole number, "L" (light) or a dash (negligible). Light items add up ten to the Bulk, and fractions are dropped (9 light items are 0 Bulk, 11 are 1). Negligible items count for nothing unless the GM decides a vast pile matters. The sheet stores L as 0.1 and negligible as 0.

**Carrying.** A character carries up to 5 + Strength modifier Bulk freely; above that they are encumbered (clumsy 1 and -10 ft to every Speed), and can't carry more than 10 + Strength modifier.

**Ammunition.** Sold in bundles priced and weighed per bundle, normally 10 pieces (arrows, bolts, sling bullets) for the listed price and 1 light Bulk. Counted one piece at a time that is Bulk 0.01 each, so 20 arrows are 0.2 Bulk and the starting kits' "20 arrows" is two bundles. Blowgun darts are 5 cp for 10, bullets 1 cp for 10, arrows and bolts 1 sp for 10, so per piece the price is 0.5 cp, 0.1 cp or 1 cp. The Engine's cost is a whole coin, so every piece costs at least 1 cp (Ruling 6): blowgun darts and sling bullets cost 1 cp a piece, and the summary gives the bundle price. Firing destroys the ammunition.

**Coins.** 1 sp = 10 cp, 1 gp = 100 cp = 10 sp, 1 pp = 1,000 cp = 10 gp. A thousand coins of any mix count as 1 Bulk; round down fractions of 1,000 (999 coins weigh nothing, 1,999 weigh 1). Starting characters have 15 gp (1,500 cp).

**Shields.** A shield's AC bonus is a circumstance bonus that applies only while it is raised (Raise a Shield). A tower shield raised gives +2, or +4 when its holder also uses Take Cover. A buckler can be raised with its hand free or holding a light non-weapon object. Hardness reduces damage the shield takes; HP and Broken Threshold (BT) are its health.

**Broken armor** keeps its AC bonus but adds a status penalty to AC: -1 light, -2 medium, -3 heavy. (Not modeled; the GM tracks it.)

## Tags (38, of the 48 allowed)

Categories (9): `simple`, `martial`, `advanced`, `unarmed` (weapon categories); `light`, `medium`, `heavy` (armor categories); `melee`, `ranged`.

Weapon traits (25): `agile`, `attached`, `backstabber`, `backswing`, `concealable`, `disarm`, `finesse`, `forceful`, `free-hand`, `monk`, `nonlethal`, `parry`, `propulsive`, `ranged-trip`, `reach`, `shove`, `sweep`, `trip`, `twin`, and the ancestry traits `dwarf`, `elf`, `gnome`, `goblin`, `halfling`, `orc`.

Armor traits (4): `bulwark`, `comfort`, `flexible`, `noisy`.

Parameterised traits are text, not tags: Deadly d6/d8/d10, Fatal 1d8/1d10/1d12, Jousting 1d6, Thrown (with or without 10 ft. or 20 ft.), Two-Hand d8/d10/d12, Versatile B/P/S, Volley 30 ft. Unarmed (a trait) is the `unarmed` category tag. Uncommon is the item's rarity, not a tag. Attached (to a shield) is the `attached` tag.

## Stats the data needs (at most 24 allowed)

Bulk (carry stat); hands; damage dice and damage type; range; reload; weapon group and trait text; armor AC bonus, Dexterity cap, check penalty, speed penalty, Strength value, armor category number (0 unarmored, 1 light, 2 medium, 3 heavy); shield AC bonus, hardness, HP, Broken Threshold, speed penalty. For the Task 1 derived values below the armor also carries three helper stats: its category as a negative number (`category_neg`), its Strength value as a negative number (`strength_neg`), and the feet its Strength value takes off the speed penalty (`speed_relief`: 5 when the armor has a speed penalty, else 0). No weapon has a `use`; each weapon's Strike is an `attack` the generator writes (see Strikes below).

## Strikes

The generator gives every weapon except the heavy crossbow, shield boss and shield spikes an `attack` on the `actions` budget, built from its tags and stats; the source files hold no attack of their own.

- **To hit:** Strength for a melee weapon, the better of Strength and Dexterity for a finesse one, and Dexterity for a ranged one, plus the proficiency bonus of the weapon's category (`strike_bonus_simple`, `_martial`, `_advanced` or `_unarmed`, read off the sheet).
- **Damage:** the weapon's damage dice and type stats, plus Strength for a melee or thrown weapon (a bow or crossbow adds none), plus weapon specialization for its category (`strike_spec_<category>`). The blowgun has no dice and deals a flat 1.
- **Agile** weapons take the lighter multiple attack penalty (-4 and -8). **Reach** weapons reach 10 feet; other melee weapons reach 5.
- **Range:** a ranged weapon reads its range stat as its first range increment. The Engine's long range is plain or disadvantage, never 2e's -2 for each increment past the first, so nothing past the first increment is offered.
- **Thrown melee weapons** (club, dagger, filcher's fork, hatchet, light hammer, spear, starknife, trident) are only swung. The Engine throws a weapon with the abilities it swings with, and a 2e throw uses Dexterity alone, even for a finesse weapon.
- **Two-Hand** weapons deal their one-handed die. The Engine would give the larger die whenever the other hand is free, with no action to change grip.
- **Reload 1** (crossbow, hand crossbow, arbalest, sling, halfling sling staff, blowgun) is a clip of one shot, and loading it again takes an action. The heavy crossbow (reload 2) has no Strike, since the Engine's reload is one action. Shield boss and shield spikes have no Strike either: they take no hand of their own and are never held.
- **Not modeled** (the trait text stays on the item): ammunition (no tag names an ammunition kind, so shots draw nothing), thrown weapons running out (a thrown javelin, dart, bola or shuriken never leaves the hand, so one can be thrown every action and drawing the next costs nothing), Two-Hand, Backstabber, Backswing, Deadly, Disarm, Fatal, Forceful, Free-Hand, Jousting, Monk, Nonlethal, Parry, Propulsive, Ranged Trip, Shove, Sweep, Trip, Twin, Versatile B/P/S and Volley, plus weapon familiarity and other feats that change a weapon's category. The fist is not an item and has no Strike yet.

## Heavy Armor Proficiency flag

Checked: there is no flag for the heavy pick. `rules.json` declares `feat_armor_proficiency_light`, `feat_armor_proficiency_medium` and `feat_warpriests_armor`, and the derived `armor_before_heavy` is max(class `armor_trained`, light feat, medium feat x 2, Warpriest's Armor x 3). The third Armor Proficiency pick (the `heavy` option in `feats/general.json`) writes only a training row, so nothing records that the character is trained in heavy armor. The generator sets a `feat_<feat>_<option>` field only when `rules.json` declares it, so Task 1 declares **one second field**, `feat_armor_proficiency_heavy` (fields 232 + `armor_rank` + this = 234 of 240). The heavy option is offered only while `armor_before_heavy` is 2, so the highest armor category trained is exactly `armor_before_heavy` + `feat_armor_proficiency_heavy` (a sum, no `max` needed, and no circular read because `armor_before_heavy` ignores this field).

## Derived values Task 1 needs (14 new; 635 + 14 = 649, cap 650)

Reused: `armor_before_heavy`, `speed_total` (gains terms), `level`, the Strength and Dexterity modifiers (`abilityMod`), the `class_dc_rank_flat` / `class_dc_rank_level` pattern for the rank amounts. Item stats read with `itemStat` sit directly inside a `sum`, `min` or `multiply` and need no derived value of their own.

Armor Class (9):

1. `armor_category_gap`: sum of `armor_before_heavy`, field `feat_armor_proficiency_heavy`, itemStat `category_neg` (worn, slot body, default 0). At or above 0 means trained in the worn category.
2. `armor_trained_for_worn`: stepTable of item 1 with thresholds [-3 -> 0, 0 -> 1].
3. `armor_rank_flat`: enumTable of `armor_rank` (untrained 0, trained 2, expert 4, master 6, legendary 8).
4. `armor_rank_trained`: enumTable of `armor_rank` (untrained 0, otherwise 1).
5. `armor_prof_flat`: multiply of items 2 and 3.
6. `armor_prof_level`: multiply of items 2 and 4 and the level.
7. `armor_dex_capped`: min of the Dexterity modifier and itemStat `dex_cap` (worn, slot body, default 99).
8. `armor_class`: sum of the constant 10, item 7, itemStat `ac_bonus` (worn, slot body, default 0), and items 5 and 6.
9. `armor_class_shield`: sum of item 8 and itemStat `shield_bonus` (the held shield's own stat, default 0).

Speed (5), so `speed_total` reads armor exactly (Ruling 1: Task 1 owns it):

10. `armor_strength_gap`: sum of the Strength modifier and itemStat `strength_neg` (worn, slot body, default 0).
11. `armor_strength_met`: stepTable of item 10 with thresholds [-20 -> 0, 0 -> 1].
12. `armor_speed_relief`: multiply of item 11 and itemStat `speed_relief` (worn, slot body, default 0).

13. `armor_speed`: sum of itemStat `speed_penalty` (armor, slot body, a negative number, default 0) and item 12.
14. `unburdened_iron_speed`: multiply of the `feat_unburdened_iron` flag, item 13 and -1, which gives armor's Speed back to a dwarf with the feat.

`speed_total` gains items 13 and 14 and the held shield's `speed_penalty`. To stay within 650 derived values, Nimble Elf and Nimble Hooves share one 5 ft value (`ancestry_speed_feat`, the larger of their two flags).

Carry (2), `carry.encumberedAbove` and `carry.limit` read the sheet like `binding.max`:

13. `bulk_encumbered`: sum of 5 and the Strength modifier.
14. `bulk_limit`: sum of 10 and the Strength modifier.

A tool or other gear that does something while it is only in the bag has `carried`, passed to the Engine as it stands: the two healer's toolkits keep on the conditions Administer First Aid asks for. A service takes none.

The check penalty is not a derived value: each armor item carries `requires` (Strength modifier at least its Strength value) with an `otherwise` modifier on the four skills above. Flexible armor (chain shirt, chain mail) leaves Acrobatics and Athletics out of it, and noisy armor (the same two) takes its penalty on Stealth whatever the Strength, as a `worn` modifier, so its `requires` names Thievery alone. In the builder and the sheet editor nobody holds items, so every itemStat reads its default and AC shows the unarmored value.

The armor Speed term does not clamp at 5 ft; an ancestry Speed of 25 in -10 ft armor is 15. The book's floor of 5 ft would need one more derived value (a max of 5 and the sum), the 650th; Task 1 may spend it or list the gap in MODELING.md.

## Weapons (85)

Price is in copper pieces; ammunition prices are per bundle of 10. Bulk: 0.1 is light, 0 negligible.

| Name                 | Category   | Type   | Group    | Damage | Hands | Range   | Reload | Traits                                                                    | Bulk | Price (cp)  |
| -------------------- | ---------- | ------ | -------- | ------ | ----- | ------- | ------ | ------------------------------------------------------------------------- | ---- | ----------- |
| Dwarven Waraxe       | Advanced   | Melee  | Axe      | 1d8 S  | 1     |         |        | Uncommon, Dwarf, Sweep, Two-Hand 1d12                                     | 2    | 300         |
| Gnome Flickmace      | Advanced   | Melee  | Flail    | 1d6 B  | 1     |         |        | Uncommon, Gnome, Reach, Sweep                                             | 1    | 300         |
| Orc Necksplitter     | Advanced   | Melee  | Axe      | 1d8 S  | 1     |         |        | Uncommon, Forceful, Orc, Sweep                                            | 1    | 200         |
| Sawtooth Saber       | Advanced   | Melee  | Sword    | 1d6 S  | 1     |         |        | Uncommon, Agile, Finesse, Twin                                            | 0.1  | 500         |
| Arrows               | Ammunition | Ranged | Bow      |        |       |         |        |                                                                           | 0.1  | 10 (per 10) |
| Blowgun Darts        | Ammunition | Ranged | Dart     |        |       |         |        |                                                                           | 0.1  | 5 (per 10)  |
| Bolts                | Ammunition | Ranged | Crossbow |        |       |         |        |                                                                           | 0.1  | 10 (per 10) |
| Sling Bullets        | Ammunition | Ranged | Sling    |        |       |         |        |                                                                           | 0.1  | 1 (per 10)  |
| Arbalest             | Martial    | Ranged | Crossbow | 1d10 P | 2     | 110 ft. | 1      | Backstabber                                                               | 2    | 800         |
| Bastard Sword        | Martial    | Melee  | Sword    | 1d8 S  | 1     |         |        | Two-Hand 1d12                                                             | 1    | 400         |
| Battle Axe           | Martial    | Melee  | Axe      | 1d8 S  | 1     |         |        | Sweep                                                                     | 1    | 100         |
| Bo Staff             | Martial    | Melee  | Club     | 1d8 B  | 2     |         |        | Monk, Parry, Reach, Trip                                                  | 2    | 20          |
| Bola                 | Martial    | Ranged | Sling    | 1d6 B  | 1     | 20 ft.  |        | Nonlethal, Ranged Trip, Thrown                                            | 0.1  | 50          |
| Composite Longbow    | Martial    | Ranged | Bow      | 1d8 P  | 1+    | 100 ft. | 0      | Deadly d10, Propulsive, Volley 30 ft.                                     | 2    | 2000        |
| Composite Shortbow   | Martial    | Ranged | Bow      | 1d6 P  | 1+    | 60 ft.  | 0      | Deadly d10, Propulsive                                                    | 1    | 1400        |
| Dogslicer            | Martial    | Melee  | Sword    | 1d6 S  | 1     |         |        | Uncommon, Agile, Backstabber, Finesse, Goblin                             | 0.1  | 10          |
| Elven Curve Blade    | Martial    | Melee  | Sword    | 1d8 S  | 2     |         |        | Uncommon, Elf, Finesse, Forceful                                          | 2    | 400         |
| Falchion             | Martial    | Melee  | Sword    | 1d10 S | 2     |         |        | Forceful, Sweep                                                           | 2    | 300         |
| Filcher's Fork       | Martial    | Melee  | Spear    | 1d4 P  | 1     |         |        | Uncommon, Agile, Backstabber, Deadly d6, Finesse, Halfling, Thrown 20 ft. | 0.1  | 100         |
| Flail                | Martial    | Melee  | Flail    | 1d6 B  | 1     |         |        | Disarm, Sweep, Trip                                                       | 1    | 80          |
| Glaive               | Martial    | Melee  | Polearm  | 1d8 S  | 2     |         |        | Deadly d8, Forceful, Reach                                                | 2    | 100         |
| Gnome Hooked Hammer  | Martial    | Melee  | Hammer   | 1d6 B  | 1     |         |        | Uncommon, Gnome, Trip, Two-Hand 1d10, Versatile P                         | 1    | 200         |
| Greataxe             | Martial    | Melee  | Axe      | 1d12 S | 2     |         |        | Sweep                                                                     | 2    | 200         |
| Greatclub            | Martial    | Melee  | Club     | 1d10 B | 2     |         |        | Backswing, Shove                                                          | 2    | 100         |
| Greatpick            | Martial    | Melee  | Pick     | 1d10 P | 2     |         |        | Fatal 1d12                                                                | 2    | 100         |
| Greatsword           | Martial    | Melee  | Sword    | 1d12 S | 2     |         |        | Versatile P                                                               | 2    | 200         |
| Guisarme             | Martial    | Melee  | Polearm  | 1d10 S | 2     |         |        | Reach, Trip                                                               | 2    | 200         |
| Halberd              | Martial    | Melee  | Polearm  | 1d10 P | 2     |         |        | Reach, Versatile S                                                        | 2    | 200         |
| Halfling Sling Staff | Martial    | Ranged | Sling    | 1d10 B | 2     | 80 ft.  | 1      | Uncommon, Halfling, Propulsive                                            | 1    | 500         |
| Hatchet              | Martial    | Melee  | Axe      | 1d6 S  | 1     |         |        | Agile, Sweep, Thrown 10 ft.                                               | 0.1  | 40          |
| Horsechopper         | Martial    | Melee  | Polearm  | 1d8 S  | 2     |         |        | Uncommon, Goblin, Reach, Trip, Versatile P                                | 2    | 90          |
| Kama                 | Martial    | Melee  | Knife    | 1d6 S  | 1     |         |        | Uncommon, Agile, Monk, Trip                                               | 0.1  | 100         |
| Katana               | Martial    | Melee  | Sword    | 1d6 S  | 1     |         |        | Uncommon, Deadly d8, Two-Hand 1d10, Versatile P                           | 1    | 200         |
| Khakkhara            | Martial    | Melee  | Club     | 1d6 B  | 1     |         |        | Uncommon, Monk, Shove, Two-Hand d10, Versatile P                          | 1    | 200         |
| Kukri                | Martial    | Melee  | Knife    | 1d6 S  | 1     |         |        | Uncommon, Agile, Finesse, Trip                                            | 0.1  | 60          |
| Lance                | Martial    | Melee  | Spear    | 1d8 P  | 2     |         |        | Deadly d8, Jousting 1d6, Reach                                            | 2    | 100         |
| Light Hammer         | Martial    | Melee  | Hammer   | 1d6 B  | 1     |         |        | Agile, Thrown 20 ft.                                                      | 0.1  | 30          |
| Light Pick           | Martial    | Melee  | Pick     | 1d4 P  | 1     |         |        | Agile, Fatal 1d8                                                          | 0.1  | 40          |
| Longbow              | Martial    | Ranged | Bow      | 1d8 P  | 1+    | 100 ft. | 0      | Deadly d10, Volley 30 ft.                                                 | 2    | 600         |
| Longsword            | Martial    | Melee  | Sword    | 1d8 S  | 1     |         |        | Versatile P                                                               | 1    | 100         |
| Main-gauche          | Martial    | Melee  | Knife    | 1d4 P  | 1     |         |        | Agile, Disarm, Finesse, Parry, Versatile S                                | 0.1  | 50          |
| Maul                 | Martial    | Melee  | Hammer   | 1d12 B | 2     |         |        | Shove                                                                     | 2    | 300         |
| Nunchaku             | Martial    | Melee  | Club     | 1d6 B  | 1     |         |        | Uncommon, Backswing, Disarm, Finesse, Monk                                | 0.1  | 20          |
| Orc Knuckle Dagger   | Martial    | Melee  | Knife    | 1d6 P  | 1     |         |        | Uncommon, Agile, Disarm, Orc                                              | 0.1  | 70          |
| Pick                 | Martial    | Melee  | Pick     | 1d6 P  | 1     |         |        | Fatal 1d10                                                                | 1    | 70          |
| Ranseur              | Martial    | Melee  | Polearm  | 1d10 P | 2     |         |        | Disarm, Reach                                                             | 2    | 200         |
| Rapier               | Martial    | Melee  | Sword    | 1d6 P  | 1     |         |        | Deadly d8, Disarm, Finesse                                                | 1    | 200         |
| Sai                  | Martial    | Melee  | Knife    | 1d4 P  | 1     |         |        | Uncommon, Agile, Disarm, Finesse, Monk, Versatile B                       | 0.1  | 60          |
| Sap                  | Martial    | Melee  | Club     | 1d6 B  | 1     |         |        | Agile, Nonlethal                                                          | 0.1  | 10          |
| Scimitar             | Martial    | Melee  | Sword    | 1d6 S  | 1     |         |        | Forceful, Sweep                                                           | 1    | 100         |
| Scythe               | Martial    | Melee  | Polearm  | 1d10 S | 2     |         |        | Deadly d10, Trip                                                          | 2    | 200         |
| Shield Boss          | Martial    | Melee  | Shield   | 1d6 B  | 1     |         |        | Attached to Shield                                                        | 0    | 50          |
| Shield Spikes        | Martial    | Melee  | Shield   | 1d6 P  | 1     |         |        | Attached to Shield                                                        | 0    | 50          |
| Shortbow             | Martial    | Ranged | Bow      | 1d6 P  | 1+    | 60 ft.  | 0      | Deadly d10                                                                | 1    | 300         |
| Shortsword           | Martial    | Melee  | Sword    | 1d6 P  | 1     |         |        | Agile, Finesse, Versatile S                                               | 0.1  | 90          |
| Shuriken             | Martial    | Ranged | Dart     | 1d4 P  | 1     | 20 ft.  | 0      | Uncommon, Agile, Monk, Thrown                                             | 0    | 1           |
| Spiked Chain         | Martial    | Melee  | Flail    | 1d8 S  | 2     |         |        | Uncommon, Disarm, Finesse, Trip                                           | 1    | 300         |
| Starknife            | Martial    | Melee  | Knife    | 1d4 P  | 1     |         |        | Agile, Deadly d6, Finesse, Thrown 20 ft., Versatile S                     | 0.1  | 200         |
| Sword Cane           | Martial    | Melee  | Sword    | 1d6 P  | 1     |         |        | Agile, Concealable, Finesse                                               | 1    | 500         |
| Temple Sword         | Martial    | Melee  | Sword    | 1d8 S  | 1     |         |        | Uncommon, Monk, Trip                                                      | 1    | 200         |
| Trident              | Martial    | Melee  | Spear    | 1d8 P  | 1     |         |        | Thrown 20 ft.                                                             | 1    | 100         |
| Wakizashi            | Martial    | Melee  | Sword    | 1d4 S  | 1     |         |        | Uncommon, Agile, Deadly d8, Finesse, Versatile P                          | 0.1  | 100         |
| War Flail            | Martial    | Melee  | Flail    | 1d10 B | 2     |         |        | Disarm, Sweep, Trip                                                       | 2    | 200         |
| Warhammer            | Martial    | Melee  | Hammer   | 1d8 B  | 1     |         |        | Shove                                                                     | 1    | 100         |
| Whip                 | Martial    | Melee  | Flail    | 1d4 S  | 1     |         |        | Disarm, Finesse, Nonlethal, Reach, Trip                                   | 1    | 10          |
| Blowgun              | Simple     | Ranged | Dart     | 1 P    | 1     | 20 ft.  | 1      | Agile, Nonlethal                                                          | 0.1  | 10          |
| Clan Dagger          | Simple     | Melee  | Knife    | 1d4 P  | 1     |         |        | Uncommon, Agile, Dwarf, Parry, Versatile B                                | 0.1  | 200         |
| Club                 | Simple     | Melee  | Club     | 1d6 B  | 1     |         |        | Thrown 10 ft.                                                             | 1    | 0           |
| Crossbow             | Simple     | Ranged | Crossbow | 1d8 P  | 2     | 120 ft. | 1      |                                                                           | 1    | 300         |
| Dagger               | Simple     | Melee  | Knife    | 1d4 P  | 1     |         |        | Agile, Finesse, Thrown 10 ft., Versatile S                                | 0.1  | 20          |
| Dart                 | Simple     | Ranged | Dart     | 1d4 P  | 1     | 20 ft.  |        | Agile, Thrown                                                             | 0.1  | 1           |
| Gauntlet             | Simple     | Melee  | Brawling | 1d4 B  | 1     |         |        | Agile, Free-Hand                                                          | 0.1  | 20          |
| Hand Crossbow        | Simple     | Ranged | Crossbow | 1d6 P  | 1     | 60 ft.  | 1      |                                                                           | 0.1  | 300         |
| Heavy Crossbow       | Simple     | Ranged | Crossbow | 1d10 P | 2     | 120 ft. | 2      |                                                                           | 2    | 400         |
| Javelin              | Simple     | Ranged | Dart     | 1d6 P  | 1     | 30 ft.  |        | Thrown                                                                    | 0.1  | 10          |
| Katar                | Simple     | Melee  | Knife    | 1d4 P  | 1     |         |        | Uncommon, Agile, Deadly d6, Monk                                          | 0.1  | 30          |
| Light Mace           | Simple     | Melee  | Club     | 1d4 B  | 1     |         |        | Agile, Finesse, Shove                                                     | 0.1  | 40          |
| Longspear            | Simple     | Melee  | Spear    | 1d8 P  | 2     |         |        | Reach                                                                     | 2    | 50          |
| Mace                 | Simple     | Melee  | Club     | 1d6 B  | 1     |         |        | Shove                                                                     | 1    | 100         |
| Morningstar          | Simple     | Melee  | Club     | 1d6 B  | 1     |         |        | Versatile P                                                               | 1    | 100         |
| Sickle               | Simple     | Melee  | Knife    | 1d4 S  | 1     |         |        | Agile, Finesse, Trip                                                      | 0.1  | 20          |
| Sling                | Simple     | Ranged | Sling    | 1d6 B  | 1     | 50 ft.  | 1      | Propulsive                                                                | 0.1  | 0           |
| Spear                | Simple     | Melee  | Spear    | 1d6 P  | 1     |         |        | Monk, Thrown 20 ft.                                                       | 1    | 10          |
| Spiked Gauntlet      | Simple     | Melee  | Brawling | 1d4 P  | 1     |         |        | Agile, Free-Hand                                                          | 0.1  | 30          |
| Staff                | Simple     | Melee  | Club     | 1d4 B  | 1     |         |        | Monk, Two-Hand 1d8                                                        | 1    | 0           |

## Armor (12, plus the Unarmored placeholder, not an item)

Dex cap and Strength are modifiers; a dash means none. Price in copper pieces; Bulk 0.1 is light.

| Name                  | Category  | Group     | AC bonus | Dex cap | Check penalty | Speed penalty | Strength | Bulk | Price (cp) | Traits          |
| --------------------- | --------- | --------- | -------- | ------- | ------------- | ------------- | -------- | ---- | ---------- | --------------- |
| Explorer's Clothing   | Unarmored | Cloth     | +0       | +5      | —             | —             | —        | 0.1  | 10         | Comfort         |
| Padded Armor          | Light     | Cloth     | +1       | +3      | —             | —             | +0       | 0.1  | 20         | Comfort         |
| Leather Armor         | Light     | Leather   | +1       | +4      | -1            | —             | +0       | 1    | 200        |                 |
| Studded Leather Armor | Light     | Leather   | +2       | +3      | -1            | —             | +1       | 1    | 300        |                 |
| Chain Shirt           | Light     | Chain     | +2       | +3      | -1            | —             | +1       | 1    | 500        | Flexible, Noisy |
| Hide Armor            | Medium    | Leather   | +3       | +2      | -2            | -5 ft.        | +2       | 2    | 200        |                 |
| Scale Mail            | Medium    | Composite | +3       | +2      | -2            | -5 ft.        | +2       | 2    | 400        |                 |
| Chain Mail            | Medium    | Chain     | +4       | +1      | -2            | -5 ft.        | +3       | 2    | 600        | Flexible, Noisy |
| Breastplate           | Medium    | Plate     | +4       | +1      | -2            | -5 ft.        | +3       | 2    | 800        |                 |
| Splint Mail           | Heavy     | Composite | +5       | +1      | -3            | -10 ft.       | +3       | 3    | 1300       |                 |
| Half Plate            | Heavy     | Plate     | +5       | +1      | -3            | -10 ft.       | +3       | 3    | 1800       |                 |
| Full Plate            | Heavy     | Plate     | +6       | +0      | -3            | -10 ft.       | +4       | 4    | 3000       | Bulwark         |

## Shields (4)

| Name          | AC bonus              | Speed penalty | Hardness | HP (BT) | Bulk | Price (cp) |
| ------------- | --------------------- | ------------- | -------- | ------- | ---- | ---------- |
| Buckler       | 1                     | —             | 3        | 6 (3)   | 0.1  | 100        |
| Wooden Shield | 2                     | —             | 3        | 12 (6)  | 1    | 100        |
| Steel Shield  | 2                     | —             | 5        | 20 (10) | 1    | 200        |
| Tower Shield  | 2 (4 with Take Cover) | -5 ft.        | 5        | 20 (10) | 4    | 1000       |

## Adventuring gear (107)

Price in copper pieces, for the quantity in Per (blank: one item). Bulk: 0.1 is light, 0 negligible (Backpack, Candle, Chalk and the like list no Bulk). Hands is the hands the item takes when held and used.

| Name                                   | Level | Rarity   | Bulk | Price (cp) | Per       | Hands |
| -------------------------------------- | ----- | -------- | ---- | ---------- | --------- | ----- |
| Adventurer's Pack                      | 0     |          | 1    | 150        |           |       |
| Alchemist's Lab                        | 0     |          | 6    | 500        |           | 2     |
| Alchemist's Lab (Expanded)             | 3     |          | 6    | 5500       |           | 2     |
| Alchemist's Toolkit                    | 0     |          | 1    | 300        |           |       |
| Artisan's Toolkit                      | 0     |          | 2    | 400        |           |       |
| Artisan's Toolkit (Sterling)           | 3     |          | 2    | 5000       |           |       |
| Backpack                               | 0     |          | 0    | 10         |           |       |
| Basic Crafter's Book                   | 0     |          | 0.1  | 10         |           | 2     |
| Bedroll                                | 0     |          | 0.1  | 2          |           |       |
| Brass Ear                              | 0     |          | 0    | 100        |           | 1     |
| Caltrops                               | 0     |          | 0.1  | 30         |           | 1     |
| Candle                                 | 0     |          | 0    | 1          |           | 1     |
| Chain                                  | 0     |          | 1    | 400        | 10 ft.    | 2     |
| Chalk                                  | 0     |          | 0    | 1          | 10 pieces | 1     |
| Chest                                  | 0     |          | 2    | 60         |           | 2     |
| Climbing Kit                           | 0     |          | 1    | 50         |           | 2     |
| Climbing Kit (Extreme)                 | 3     |          | 1    | 4000       |           | 2     |
| Concealed Sheath                       | 3     |          | 0    | 2500       |           |       |
| Clothing (Ordinary)                    | 0     |          | 0    | 10         |           |       |
| Clothing (Fine)                        | 0     |          | 0.1  | 200        |           |       |
| Clothing (High-Fashion Fine)           | 3     |          | 0.1  | 5500       |           |       |
| Clothing (Cold-Weather)                | 0     |          | 0.1  | 40         |           |       |
| Compass                                | 0     |          | 0    | 100        |           | 1     |
| Compass (Lensatic)                     | 3     |          | 0    | 2000       |           | 1     |
| Cookware                               | 0     |          | 2    | 100        |           | 2     |
| Crowbar                                | 0     |          | 0.1  | 50         |           | 2     |
| Crowbar (Levered)                      | 3     |          | 0.1  | 2000       |           | 2     |
| Detective's Kit                        | 3     |          | 1    | 2500       |           |       |
| Disguise Kit                           | 0     |          | 0.1  | 200        |           | 2     |
| Disguise Kit (Replacement Cosmetics)   | 0     |          | 0.1  | 10         |           |       |
| Disguise Kit (Elite)                   | 3     |          | 0.1  | 4000       |           | 2     |
| Disguise Kit (Elite Cosmetics)         | 3     |          | 0.1  | 50         |           |       |
| Dueling Cape                           | 0     |          | 0.1  | 50         |           | 1     |
| Fishing Tackle                         | 0     |          | 1    | 80         |           | 2     |
| Fishing Tackle (Professional)          | 3     |          | 1    | 2000       |           | 2     |
| Flint and Steel                        | 0     |          | 0    | 5          |           | 2     |
| Formula Book (Blank)                   | 0     |          | 0.1  | 100        |           | 1     |
| Grappling Hook                         | 0     |          | 0.1  | 10         |           | 1     |
| Hammer                                 | 0     |          | 0.1  | 10         |           | 1     |
| Healer's Toolkit                       | 0     |          | 1    | 500        |           |       |
| Healer's Toolkit (Expanded)            | 3     |          | 1    | 5000       |           |       |
| Hourglass                              | 0     |          | 0.1  | 300        |           | 1     |
| Ladder (10 ft.)                        | 0     |          | 3    | 3          |           | 2     |
| Lantern (Bull's-Eye)                   | 0     |          | 1    | 100        |           | 1     |
| Lantern (Hooded)                       | 0     |          | 0.1  | 70         |           | 1     |
| Lock (Poor)                            | 0     |          | 0    | 20         |           |       |
| Lock (Simple)                          | 1     |          | 0    | 200        |           |       |
| Lock (Average)                         | 3     |          | 0    | 1500       |           |       |
| Lock (Good)                            | 9     |          | 0    | 20000      |           |       |
| Lock (Superior)                        | 17    |          | 0    | 450000     |           |       |
| Magnifying Glass                       | 3     |          | 0    | 4000       |           | 1     |
| Manacles (Poor)                        | 0     |          | 0    | 30         |           |       |
| Manacles (Simple)                      | 1     |          | 0    | 300        |           |       |
| Manacles (Average)                     | 3     |          | 0    | 2000       |           |       |
| Manacles (Good)                        | 9     |          | 0    | 25000      |           |       |
| Manacles (Superior)                    | 17    |          | 0    | 500000     |           |       |
| Merchant's Scale                       | 0     |          | 0.1  | 20         |           | 2     |
| Mirror                                 | 0     |          | 0    | 100        |           | 1     |
| Mug                                    | 0     |          | 0    | 1          |           | 1     |
| Musical Instrument (Handheld)          | 0     |          | 1    | 80         |           | 2     |
| Musical Instrument (Virtuoso Handheld) | 3     |          | 1    | 5000       |           | 2     |
| Musical Instrument (Heavy)             | 0     |          | 16   | 200        |           | 2     |
| Musical Instrument (Virtuoso Heavy)    | 3     |          | 16   | 10000      |           | 2     |
| Net                                    | 0     |          | 1    | 100        |           | 2     |
| Oil                                    | 0     |          | 0    | 1          |           | 2     |
| Parrying Scabbard                      | 0     |          | 0.1  | 50         |           | 1     |
| Periscope                              | 2     |          | 0.1  | 2500       |           | 2     |
| Piton                                  | 0     |          | 0    | 1          |           | 1     |
| Primal Symbol                          | 0     |          | 0    | 0          |           | 1     |
| Rations                                | 0     |          | 0.1  | 40         | 1 week    | 1     |
| Religious Symbol (Wooden)              | 0     |          | 0.1  | 10         |           | 1     |
| Religious Symbol (Silver)              | 0     |          | 0.1  | 200        |           | 1     |
| Religious Text                         | 0     |          | 0.1  | 100        |           | 1     |
| Repair Toolkit                         | 0     |          | 1    | 200        |           |       |
| Repair Toolkit (Superb)                | 3     |          | 1    | 2500       |           |       |
| Rope                                   | 0     |          | 0.1  | 50         | 50 ft.    | 2     |
| Sack                                   | 0     |          | 0.1  | 1          |           | 1     |
| Saddlebags                             | 0     |          | 0.1  | 20         |           | 2     |
| Signal Whistle                         | 0     |          | 0    | 8          |           | 1     |
| Soap                                   | 0     |          | 0    | 2          |           | 1     |
| Spellbook (Blank)                      | 0     |          | 0.1  | 100        |           | 1     |
| Spyglass                               | 0     |          | 0.1  | 2000       |           | 2     |
| Spyglass (Fine)                        | 4     |          | 0.1  | 8000       |           | 2     |
| Tack                                   | 0     |          | 1    | 400        |           |       |
| Ten-Foot Pole                          | 0     |          | 1    | 1          |           | 2     |
| Tent (Pup)                             | 0     |          | 0.1  | 80         |           |       |
| Tent (Four-Person)                     | 0     |          | 1    | 500        |           |       |
| Tent (Pavilion)                        | 2     |          | 12   | 4000       |           |       |
| Thieves' Toolkit                       | 0     |          | 0.1  | 300        |           |       |
| Thieves' Toolkit (Replacement Picks)   | 0     |          | 0.1  | 30         |           |       |
| Thieves' Toolkit (Infiltrator)         | 3     |          | 0.1  | 5000       |           |       |
| Thieves' Toolkit (Infiltrator Picks)   | 3     |          | 0.1  | 300        |           |       |
| Tool (Long)                            | 0     |          | 1    | 100        |           | 2     |
| Tool (Short)                           | 0     |          | 0.1  | 40         |           | 1     |
| Torch                                  | 0     |          | 0.1  | 1          |           | 1     |
| Waterskin                              | 0     |          | 0.1  | 5          |           | 1     |
| Writing Set                            | 0     |          | 0.1  | 100        |           | 2     |
| Writing Set (Extra Ink and Paper)      | 0     |          | 0.1  | 10         |           |       |
| Scholarly Journal                      | 3     | uncommon | 0.1  | 600        |           | 1     |
| Scholarly Journal (Compendium)         | 3     | uncommon | 0.1  | 3000       |           | 2     |
| Survey Map                             | 3     | uncommon | 0.1  | 1000       |           |       |
| Survey Map (Atlas)                     | 3     | uncommon | 0.1  | 5000       |           | 2     |
| Barding (Light; Small or Medium)       | 0     |          | 2    | 1000       |           |       |
| Barding (Light; Large)                 | 0     |          | 4    | 2000       |           |       |
| Barding (Heavy; Small or Medium)       | 2     |          | 4    | 2500       |           |       |
| Barding (Heavy; Large)                 | 3     |          | 8    | 5000       |           |       |

Barding (animal armor) rows are in the table. AoN gives them armor numbers: Light (Small or Medium: 10 gp, Bulk 2; Large: 20 gp, Bulk 4) AC +1, Dex cap +5, check -1, speed -5 ft, Strength +3; Heavy (Small or Medium: 25 gp, Bulk 4; Large: 50 gp, Bulk 8) AC +3, Dex cap +3, check -3, speed -10 ft, Strength +5. They are gear, never worn by a character, so they carry no armor stats.

## Assistive items (8)

| Name                          | Bulk | Price (cp) | Hands |
| ----------------------------- | ---- | ---------- | ----- |
| Cane                          | 0.1  | 50         | 1     |
| Corrective Lenses             | 0    | 50         |       |
| Crutch                        | 0.1  | 50         | 1     |
| Hearing Aid                   | 0    | 50         |       |
| Prosthesis                    | 0    | 50         |       |
| Wheelchair                    | 2    | 50         |       |
| Wheelchair (Traveler's Chair) | 3    | 500        |       |
| Wheelchair (Chair Storage)    | 0    | 100        |       |

## Services (27)

Services are paid for, never carried. Spellcasting prices are the base fee; the spell's own cost is extra.

| Name                                | Price (cp) | Per or note                                       |
| ----------------------------------- | ---------- | ------------------------------------------------- |
| Beverages (Mug of Ale)              | 1          |                                                   |
| Beverages (Keg of Ale)              | 20         |                                                   |
| Beverages (Pot of Coffee or Tea)    | 2          |                                                   |
| Beverages (Bottle of Wine)          | 10         |                                                   |
| Beverages (Bottle of Fine Wine)     | 100        |                                                   |
| Lodging (Floor Space)               | 3          | per day                                           |
| Lodging (Bed, for 1)                | 10         | per day                                           |
| Lodging (Private Room, for 2)       | 80         | per day                                           |
| Lodging (Extravagant Suite, for 6)  | 1000       | per day                                           |
| Meal (Poor)                         | 1          |                                                   |
| Meal (Square)                       | 3          |                                                   |
| Meal (Fine Dining)                  | 100        |                                                   |
| Stabling                            | 2          | per day                                           |
| Toll                                | 1          |                                                   |
| Transportation (Caravan)            | 3          | per 5 miles                                       |
| Transportation (Carriage)           | 20         | per 5 miles                                       |
| Transportation (Ferry or Riverboat) | 4          | per 5 miles                                       |
| Transportation (Sailing Ship)       | 6          | per 5 miles                                       |
| Spellcasting (1st rank)             | 300        | plus any cost required to cast the specific spell |
| Spellcasting (2nd rank)             | 700        | plus any cost required to cast the specific spell |
| Spellcasting (3rd rank)             | 1800       | plus any cost required to cast the specific spell |
| Spellcasting (4th rank)             | 4000       | plus any cost required to cast the specific spell |
| Spellcasting (5th rank)             | 8000       | plus any cost required to cast the specific spell |
| Spellcasting (6th rank)             | 16000      | plus any cost required to cast the specific spell |
| Spellcasting (7th rank)             | 36000      | plus any cost required to cast the specific spell |
| Spellcasting (8th rank)             | 72000      | plus any cost required to cast the specific spell |
| Spellcasting (9th rank)             | 180000     | plus any cost required to cast the specific spell |

## Class kits (8, Player Core page 268)

AoN lists each kit's items, price and leftover from 15 gp. Every Adventurer's Pack is 1 Bulk (150 cp) and holds a backpack, a bedroll, 10 pieces of chalk, flint and steel, 50 feet of rope, 2 weeks' rations, soap, 5 torches and a waterskin; write it as those contents. Quantities below are pieces. "Options" become `choices`, each with a "none" option, paid out of the change; "bulk" is AoN's stated total.

| Kit     | Price (cp) | Left over (cp) | Armor                 | Weapons                                     | Gear                                             | Options (price)                                                                                                                   |
| ------- | ---------- | -------------- | --------------------- | ------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Bard    | 752        | 748            | Studded Leather Armor | Sling with 20 Sling Bullets, Rapier, Dagger | Adventurer's Pack, Musical Instrument (Handheld) | none                                                                                                                              |
| Cleric  | 170        | 1330           | Explorer's Clothing   | none                                        | Adventurer's Pack, Religious Symbol (Wooden)     | Chain Mail (600), Healer's Toolkit (500) |
| Druid   | 400        | 1100           | Hide Armor            | 4 Javelin, Spear                            | Adventurer's Pack, Primal Symbol                 | Healer's Toolkit (500)                                                                                                            |
| Fighter | 580        | 920            | Scale Mail            | Dagger                                      | Grappling Hook, Adventurer's Pack                | Greatsword (200); Longbow with 20 Arrows (620); Longsword and Steel Shield (300)                                                  |
| Ranger  | 370        | 1130           | Leather Armor         | Dagger                                      | Adventurer's Pack                                | Longbow with 20 Arrows (620); Longsword and Steel Shield (300); 2 Shortswords (180)                                               |
| Rogue   | 620        | 880            | Leather Armor         | Rapier, Dagger                              | Adventurer's Pack                                | Thieves' Toolkit (300)                                                                                                            |
| Witch   | 182        | 1318           | Explorer's Clothing   | Sickle, Sling with 20 Sling Bullets, Staff  | Adventurer's Pack                                | Cookware (100), Healer's Toolkit (500)                                                                                            |
| Wizard  | 260        | 1240           | Explorer's Clothing   | Staff                                       | Writing Set, Adventurer's Pack                   | Crossbow with 20 Bolts (320)                                                                                                      |

Checked by adding the listed items' catalog prices: every kit's total matches AoN's price except the **Rogue**. Its listed items (Leather Armor 200, Rapier 200, Dagger 20, and the pack written as its contents 160) add to 580 cp, and AoN says 620 cp (880 left over), a gap with no item to explain it (the items add to 580 cp, a 40 cp gap). The kit follows the printed price (880 change; Ruling 5). The cleric's favored weapon is left out of the kit (Ruling 14). A Sling is free (price 0), so the Bard's and Witch's slings cost nothing beyond their bullets.

Bulk as AoN states it: Bard 4 and 4 light, Cleric 1 and 2 light, Druid 4 and 4 light, Fighter 2 and 2 light, Ranger 2 and 1 light, Rogue 4 and 1 light, Witch 2 and 5 light, Wizard 2 and 2 light.

## Buy your own

A "15 gp, buy your own" gear for anyone, in the same `kit` group as the class kits (Ruling 2): 1,500 cp of coins, no items.
