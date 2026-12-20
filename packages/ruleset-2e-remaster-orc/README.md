# 2e Remaster (ORC)

A downloadable Game Mode **ruleset** (capability package, `ruleset` kind). It plays the 2e Remaster
rules, written in this package's own words from material released under the ORC License. "The core
book" below means the Remaster's Player Core. This version (0.9.0) covers checks, the character sheet, rests, the core book's ancestries,
heritages, backgrounds and classes, its ancestry, general, skill and class feats, its spells, its weapons, armor, shields and gear, Armor Class, a guided builder, and fights by the 2e rules, in which
61 spells of ranks up to 5 are cast, shields and some class features act, and characters at 0 Hit Points are dying.

It is pure data: no server entrypoint, no client entrypoint and no Agent, so nothing here runs code
and no restart is needed after install.

**Requires** an Engine with Capability API 1.876, which is Engine `staging` until the next release.
Older Engines refuse the manifest and cannot install it. The package is listed for Engine `staging` users only while it is
being tested.

Not affiliated with or endorsed by Paizo Inc.

This README is the guide to what the package holds and how it plays. [MODELING.md](MODELING.md)
lists each rule as enforced by the Engine, written as Game Master text for now, or waiting on an
Engine feature, and what a fight runs. [CHANGELOG.md](CHANGELOG.md) is the release history.

## Installing

Install it from **Agents** and **Download Agents** in Marinara Engine. After installing, choose it
under **Rules** in the Game Mode setup wizard when you create a new game. The ruleset ships in
English only.

To try it, open the character sheet in the new game, make a character on the **Guided** view, and
ask the Game Master for something risky, such as climbing a wet wall. The Engine rolls the check,
and the dice card shows the total, the DC and one of four results: critical success, success,
failure or critical failure.

## What the ruleset declares

`ruleset.json` declares:

- A d20 check: the die plus an attribute modifier and a proficiency bonus, against a DC. Untrained
  adds nothing; trained, expert, master and legendary add the character's level plus 2, 4, 6 or 8.
- Four degrees of success. Beating the DC by 10 or more is a critical success, and missing it by
  10 or more is a critical failure. A natural 20 makes the result one degree better, and a natural
  1 one degree worse.
- A difficulty ladder by proficiency, from untrained (DC 10) to legendary (DC 40), for tasks tied
  to no level.
- A character sheet: six attributes, Fortitude, Reflex and Will, Perception and the sixteen skills,
  Lore, class DC, spell attack and spell DC, hit points from ancestry, class and level, Speed and
  size, a cleric's patron and a witch's patron.
- A **Spells** list: each spell the character knows or keeps in a spellbook, with its rank, kind and
  rules text, grouped by rank.
- Live play state: hit points, hero points, focus points, spell slots for ranks 1 to 10, and the
  dying, wounded and doomed tracks.
- Two rests. **Rest for 8 hours** restores spell slots and focus points and lowers doomed by 1.
  **Refocus for 10 minutes** restores 1 focus point.
- Game Master guidance on when to call for a check and how to pick a DC, with a DC-by-level table
  for creatures, hazards, spells and items.
- A `combat` block: how a fight is played. See [Fights](#fights).
- A `battle` block, used only when a game is not fighting by the `combat` block: what a fight
  borrows from the sheet (hit points, focus points as the energy bar, and spell slots of ranks 1 to
  9).

## Catalogs

A catalog is a collection of ready-made entries the sheet editor offers in a picker, so you do not
type a class's features row by row. This package ships ten:

| Catalog           | Entries | Fills                               | Ships as                    |
| ----------------- | ------- | ----------------------------------- | --------------------------- |
| Ancestries        | 8       | Features, Languages                 | `catalogs/ancestries.json`  |
| Heritages         | 49      | Features                            | `catalogs/heritages.json`   |
| Backgrounds       | 40      | Features, Lore                      | `catalogs/backgrounds.json` |
| Classes           | 8       | Features, Weapon and armor training | `catalogs/classes.json`     |
| Class advancement | 233     | Features, Weapon and armor training | `catalogs/advancement.json` |
| Feats             | 1032    | Features, Languages, skills         | `catalogs/feats.json`       |
| Spells            | 512     | Spells                              | `catalogs/spells.json`      |
| Weapons           | 85      | Inventory                           | `catalogs/weapons.json`     |
| Armor and shields | 16      | Inventory                           | `catalogs/armor.json`       |
| Gear and services | 141     | Inventory                           | `catalogs/gear.json`        |

- **Ancestries**: the core book's eight, with their boosts and flaw, hit points, size, Speed,
  languages and senses.
- **Heritages**: each ancestry's heritages, plus the versatile heritages any ancestry can take. Two
  versatile heritages have plain names here: **Elf-Blooded** and **Orc-Blooded**.
- **Backgrounds**: the core book's forty, with their two attribute choices, trained skill, Lore and
  skill feat.
- **Classes**: the core book's eight (bard, cleric, druid, fighter, ranger, rogue, witch and
  wizard), with key attribute, hit points per level, starting ranks, trained skills, weapon and
  armor training and main 1st-level features.
- **Class advancement**: what a class and level give, for the guided builder to take: ranks above
  trained at 1st level, every rank increase on the class table, attribute boosts, skill increases,
  spell slots, and the picks a class makes at 1st level (a fighter's or ranger's key attribute, a
  rogue's racket, a witch's patron, a druid's order, a cleric's doctrine, a bard's muse, a
  ranger's hunter's edge, a wizard's school and thesis).

- **Feats**: the core book's ancestry, general, skill and class feats, plus the entries the builder
  writes for a feat's later steps and for background picks. Counting options and numbered copies as
  entries, that is 206 ancestry, 188 skill, 35 general and 586 class entries, and 17 entries for later
  steps. The 586 class entries are 514 feats, 50 entries for the lessons of Basic, Greater and Major
  Lesson and the schools of Advanced School Spell (Major Lesson's later picks included), 21 numbered
  copies of repeatable feats, and the buckler version of Reactive Shield. The book's 518 class feats are 69 bard, 69 cleric, 63 druid, 92 fighter,
  61 ranger, 81 rogue, 39 witch and 44 wizard.
- **Spells**: the core book's 25 cantrips, 300 spells of ranks 1 to 10, 19 rituals and the 147 focus
  spells of its classes (19 bard, 74 cleric, 9 druid, 11 ranger, 20 witch and 14 wizard). Each fills
  one row of the Spells list. 61 of them cast in a fight, and 21 more entries are the versions a fight
  offers for a spell cast with 1 to 3 actions or at more than one kind of target.
- **Weapons**: 81 simple, martial and advanced weapons and 4 kinds of ammunition, each with
  its price, Bulk, hands, damage, range and traits. Every weapon but the heavy crossbow, shield boss
  and shield spikes is a Strike in a fight.
- **Armor and shields**: 12 armors and 4 shields, with Armor Class bonus, Dexterity cap, check
  penalty, Speed penalty and Strength value, or a shield's bonus, Hardness and hit points.
- **Gear and services**: 106 adventuring gear and tool entries, 8 assistive items and 27 services
  such as lodging and passage. Services are paid for and never carried.

Items fill the inventory, not a sheet list. Open it and use **From the ruleset** to add an item.
There are no creatures yet: the Game Master invents opponents, and the Engine holds each to its
level's numbers, saves excepted.

## Gear and armor class

- **The inventory.** It counts coins (copper, silver, gold and platinum, 1,000 coins to a Bulk) and
  Bulk. A character is encumbered above 5 plus the Strength modifier in Bulk and can carry no more
  than 10 plus it. Hands and the body are slots, so a worn armor and a held shield are separate.
- **The Gear step.** The builder's **Gear** step offers one class kit, the book's own list for
  the class (page 268 of the core book), or **15 gp, buy your own**, which gives the coins and no
  items. A kit and the 15 gp are one choice. A kit with optional extras has one **Extras** pick,
  and the change is worked out for it. The cleric's favored weapon is not in the kit: buy it with
  the change.
- **Armor Class** (**Armor Class** and **AC with a shield raised**, beside the saves) is 10 plus
  the Dexterity modifier (capped by the worn armor), plus the armor's bonus, plus your proficiency
  in it. Proficiency counts only for a kind of armor the class or a feat trains you in. The shield
  value adds the held shield's bonus. Both numbers are in the sheet card and the Game Master's sheet
  summary.
- **Armor Class reads unarmored in the builder and the sheet editor.** Nobody holds items outside a
  game, so it reads as unarmored there. Put the armor on in the game's inventory and
  the number changes.
- **Higher-level wealth.** The package gives first-level gear only. The Game Master Core's table of
  starting wealth for a higher-level character is mostly magic items, so the Game Master settles it.

A shield's bonus and Hardness count in a fight, through Raise a Shield and Shield Block. Damage to the
shield itself is text. MODELING.md lists what the gear enforces and what stays
text.

## The guided builder

The sheet editor opens on a **Guided** view (beside **All fields**) that makes a character at any
level from 1 to 20. Its steps are **Ancestry**, **Heritage**, **Ancestry boosts**, **Background**,
**Class**, **Level**, **Cleric patron** (clerics only), **Class advancement**, **Subclass features**,
**Attribute boosts**, the feat steps (including **Class feats**), **Spells** (**Spell repertoire**
for a bard), **Witch hex** (witches only), **Domain spells** and **Advanced domain spells** (clerics
only), **Prepared spells**, **Gear** and **Skills**. Each step says how many choices it still waits
on, and none of them blocks the next.

- **Ancestry boosts** offers the standard boosts and flaw, or two free boosts and no flaw.
- **Class advancement** and **Subclass features** (a cleric's doctrine table, a ruffian rogue's armor training) take every entry for the class up to the level you set:
  Perception, save, class DC and spellcasting ranks, weapon and armor ranks, and spell slots. It
  also holds the class's subclass pick: a bard's muse, a druid's order, a ranger's hunter's edge,
  a rogue's racket, a witch's patron, and a wizard's school and thesis.
- **Attribute boosts** is where every boost is chosen: ancestry, background, class, the four free
  boosts at 1st level, and four more at 5th, 10th, 15th and 20th level. One set never raises the
  same attribute twice, and a boost to an attribute already at +4 or more is a partial boost.
- **Skills** trains one skill for each point of Intelligence modifier, on top of the class's own
  count and the background's skill. When a background or class trains a skill you already have,
  the builder asks you to pick another.
- Skill increases appear at the levels the class gets them. Master is offered from 7th level and
  legendary from 15th. Perception is never offered as a skill.

### Feat steps

The feat steps are **Background feat**, **Ancestry feats**, **Class feats**, **Skill feats** and
**General feats**, with a **by level** step for each of the others. You choose every feat, at any level, in the five feat steps. A
**by level** step has nothing to pick: it applies the later benefits of your feats that the sheet
can hold, such as Canny Acumen's master rank at 17th level. A later benefit it can't hold, such as
Call of the Wild Spirits's stronger spell from 17th level, stays in the feat's text for you to track.

- **Slot level.** Fill each slot with a feat of that slot's level or lower; the builder doesn't
  check this.
- **Prerequisites.** The builder checks only the prerequisites the sheet can read: a skill rank, an
  ancestry or heritage, an attribute, another feat, a subclass (muse, order, doctrine, racket,
  patron), a cleric's divine font or a cleric's sanctification. A feat can be offered while a
  prerequisite the sheet cannot read is unmet, such as Accursed Claws's claw attack or a class
  feature, so check the text before you pick.
- **Class feats.** The step offers your class's feats, up to your level. A subclass can grant a
  feat: a muse's or an order's 1st-level feat, a doctrine's feat, or the wizard's improved familiar
  attunement thesis. The step then shows it as held. A feat that gives a Focus Point raises the
  focus pool, up to 3. Five feats set the 10th-rank spell slots to 2: Perfect Encore, Maker of
  Miracles, Hierophant's Power, Patron's Truth and Archwizard's Might. A feat you can take more
  than once, such as Major Lesson, comes as numbered copies, and a later copy has its own minimum
  level.
- **Repeatable feats** appear as numbered copies, offered one after another.
- **Background feat.** A background grants its skill feat. Where the book lets you pick, such as an
  Artisan's craft, the **Background feat** step offers the choices. The guided builder adds the feat
  for you. If you add a background from the catalog by hand instead, add its feat from the **Feats**
  catalog too.
- **Speed.** **Base Speed (feet)** is the field you set, from the ancestry or heritage. The Speed
  shown in play is the derived total, which adds feats such as Fleet and takes off worn armor's
  penalty (none for a dwarf with Unburdened Iron).

### Spells

The **Spells** step offers the cantrips and spells of the character's tradition, up to the highest
rank the class casts at its level: rank 1 at 1st level, rank 2 at 3rd and one more every two levels.

- **Who is offered what.** A wizard is offered arcane spells, a cleric divine and a druid primal. A
  witch is offered the tradition of its patron. A bard picks its occult spells at **Spell repertoire**
  instead, the same offer. A fighter or rogue gets no Spells step, and a ranger gets one only with
  Initiate Warden, for warden spells alone.
- **Prepared.** A fight offers only the spells ticked **Prepared** on the Spells list, plus cantrips;
  focus spells come in ticked. The bard's Spell repertoire step ticks the spells it picks. A bard's muse spell
  (sure strike, soothe, phantasmal minion or fear) comes in unticked, so mark it at the bard's
  **Prepared spells** step. A wizard, cleric, druid or witch marks the day's spells at its own
  **Prepared spells** step, up to its spell slots. A spell a feat or patron grants comes in unticked too,
  and the same step marks it.
- **How many.** The step does not count how many spells a class knows or prepares at a level. Pick
  the repertoire or spellbook you want, and the spell slots count what you cast.
- **Spells you already have.** A muse, patron, school, order or feat that gives a focus spell or an
  innate spell writes it on the Spells list, and the step shows it as held.
- **Focus spells you pick.** With Order Magic the step offers the other orders' spells, and the warden
  feats offer their warden spells. Take one spell for each copy of the feat; the step doesn't check
  this. A cleric picks domain spells at **Domain spells** (with Domain Initiate) and **Advanced domain
  spells** (with Advanced Domain), one for each copy of the feat, from the patron's two domains.
- **A witch's hex.** Every witch picks patron's puppet or phase familiar at **Witch hex**. The step
  waits on that one pick.
- **Rituals and other spells.** No step offers a ritual, or a spell of another tradition that a feat
  or the Game Master allows. Add those from the Spells list's own picker. That picker lists every
  spell and checks neither tradition nor rank, so check the spell before you add it.
- **Sheet size.** The Engine keeps a sheet under 64 KB. A full spellbook of average spells fits, but
  a sheet with many of the longest spells can reach the limit, and saving the change then fails with a
  message from the Engine.

## Enforced rules and gaps

Outside a fight, the Engine rolls and grades every skill check, Perception check and save that comes from the sheet. It works out the
totals, DCs, hit points and slots from the sheet and the builder's picks.

Some rules are written as Game Master text for now, because the Engine's sheet and rest format
cannot hold them yet. The main ones:

- Hit points from a night's rest. The sheet shows the amount as **Night's rest healing**, and the
  Game Master restores it.
- Recovery checks outside a fight, and other flat checks.
- When doomed or wounded ends.
- Hero point rerolls.
- Lore checks, which the Game Master calls as the closest skill.
- Focus pools past 3 points, and Inspirational Focus refilling the pool on Refocus.
- A negative Intelligence modifier costing a trained skill.
- What a spell does outside a fight, and in a fight for a spell that doesn't cast there. Its row on the
  Spells list holds the text, and the Game Master applies it.

## Fights

A fight is played by the 2e rules. To try one, put a weapon in the character's hands from the
inventory and start a fight in the game. The menu offers its Strikes, Move and the contests. Set the
game's combat style to **Tactical** for movement, reach and ranges: a **Turn-Based** fight has no
board, so it reads none of them and anyone can be aimed at anyone. Cover stays with the Game Master
in either style.

- **The turn.** Three actions and one reaction. Walking up to your Speed costs one action, and
  **Ready** costs two. Initiative is Perception.
- **Strikes.** Each weapon in hand is a Strike against Armor Class: the d20, Strength (or Dexterity
  for a ranged weapon, or the better of the two for a finesse weapon), and your proficiency in the
  weapon's category. 10 or more over AC is a critical hit, which doubles the damage. The second
  attack in a turn takes -5 and later ones -10, or -4 and -8 with an agile weapon. Weapon
  specialization adds its damage.
- **Weapon ranks.** The sheet has a rank for unarmed, simple, martial and advanced weapons, which the
  class and its advancement set. The fighter's weapon group and a favored weapon are text, so their
  Strikes read the category's rank. Weapon specialization reads that rank too, so the fighter's group
  deals 1 damage less from 7th to 14th level and 2 less from 15th to 18th.
- **Conditions.** Frightened, sickened, clumsy, prone, grabbed and the other common conditions change
  the numbers, by their value where they have one. Of two status penalties only the worse counts,
  and the same goes for circumstance penalties.
- **Contests.** **Grapple**, **Shove**, **Trip**, **Escape** and **Demoralize** roll a skill against
  the target's own DC, with four results.
- **Shields.** **Raise a Shield** costs one action and adds the shield's bonus to AC until your next turn.
  Once it is up, **Shield Block** is a reaction that takes the shield's Hardness off bludgeoning, piercing
  or slashing damage. The guided builder gives Shield Block to fighters, druids and warpriests, and others can
  take it as a general feat. On a sheet filled in by hand, add it from the **Features** list's own picker.
- **Class features.** These act in a fight too, and MODELING.md says what each leaves to the Game Master:
  - a fighter's **Reactive Strike** when an opponent leaves their reach, on the **Tactical** board, and the
    Reactive Shield feat;
  - a ranger's **Hunt Prey**, and the Precision edge's extra damage on the prey;
  - a rogue's Nimble Dodge feat;
  - a bard's Courageous Anthem. Pick yourself among the six it reaches.
- **Opponents.** The Game Master invents them, and the Engine holds each to its level's numbers from
  the creature-building tables (levels -1 to 24), except its saves. Write each of an opponent's
  Strikes as its own one-action action, and give it saves near its level's: Grapple, Shove, Trip
  and Demoralize roll against them. Give one that can grab or restrain an Athletics modifier too,
  since Escape rolls against its Athletics DC.
- **Spells.** Casters cast cantrips and the spells and focus spells ticked **Prepared**. See
  [Spells in fights](#spells-in-fights).
- **At 0 Hit Points** a character is dying. They roll a recovery check at the start of each turn, get worse
  when hurt, and die at dying 4, or 5 with Diehard. Healing brings them back into the fight, wounded.
  - **Hero points are spent for you.** When dying would kill a character who has any, the Engine spends them
    all and leaves the character stable at 0 Hit Points. It doesn't ask first.
  - **Administer First Aid** appears for anyone carrying a healer's toolkit who stands next to a dying ally.
    It takes two actions and rolls Medicine. Stabilize does the same from 30 feet with no roll.
  - If nobody in the party is left standing, the fight ends lost and the Game Master carries on from there.

Fist attacks, cover, flanking, sneak attack, Hide, Disarm and Feint are among what the Game Master still runs.
MODELING.md lists everything a fight runs and what it leaves out.

## Spells in fights

A caster's fight menu shows each spell it can cast now, with the slot or Focus Point it costs. Pick a
higher slot to heighten a spell that grows by rank: Fireball from a 5th-rank slot deals 10d6. A spell
attack rolls the sheet's spell attack modifier against Armor Class and counts toward the multiple
attack penalty, and a save rolls against the sheet's spell DC.

- **What casts.** 61 spells: 12 cantrips, 30 spells of ranks 1 to 5 and 19 focus spells, among them
  Electric Arc, Stabilize, Fear, Force Barrage, Heal, Harm, Fireball and False Vitality. Each spell's own text
  says what it does. The rest, along with every spell of rank 6 or higher, rituals, summons and
  counteracting, stay text for the Game Master to run.
- **Prepared.** A fight offers cantrips, and the spells and focus spells ticked **Prepared** on the
  Spells list. A focus spell comes in ticked. 2e fills each slot with one spell at daily preparations; the Engine can't hold that yet, so
  this package plays prepared casting the way 5e does. A wizard, cleric, druid or witch marks the
  spells readied for the day, then casts any of them from any slot of the spell's rank or higher while
  slots last.
- **The Prepared spells step.** After the spell steps, the builder offers the spells on your sheet and
  ticks the ones you mark. A prepared caster marks up to its spell slots in all, of any rank it casts. A
  bard's step offers only the spells a grant wrote unticked, such as the muse spell or a spell a feat
  grants, and you can mark them all. Reopening the builder keeps your marks.
- **Changing the list in play.** Tick or clear **Prepared** on the Spells list, or ask the Game Master
  to prepare a spell. The Game Master can't prepare more than the step allows. A spell (not a focus
  spell) added from the Spells list's own picker comes in unticked.
- **Versions.** A spell cast with 1 to 3 actions shows once for each count, such as **Force Barrage (2
  actions)**. Heal and Harm show a version for each kind of target: Heal mends an ally and burns the
  undead. Their 3-action area version is the Game Master's.
- **Areas.** On the **Tactical** board an area reaches whoever stands in it.
- **Opponents never cast.** An opponent the Game Master invents gets no spells, boss or not. A spell
  named for one is dropped, and the fight says so.
- **A ranger's warden spells** use Wisdom for their attack and DC.

MODELING.md names what each spell leaves to the Game Master, grouped by cause.

## Sheets made before 0.9.0

Heal a character left at 0 Hit Points and dying 0 before their next fight. The Engine doesn't know they were
stabilized, so the fight would start them dying again. Nothing else needs doing: Diehard, Defy Death and a
healer's toolkit already on the sheet count as they stand.

## Sheets made before 0.8.0

A fighter or druid made before 0.8.0 needs the Shield Block feat before a fight offers Shield Block. A
warpriest made in the guided builder already has it, and one filled in by hand may not. Add it one way:

- If you made the character in the guided builder, change anything there and the builder adds it.
- If you filled in the sheet by hand, add **Shield Block** from the **Features** list's own picker. A row you
  type yourself does nothing in a fight.

If Shield Block is there twice, delete one, and keep a row the builder or the picker wrote. The extra row
does no harm in a fight. A fighter's old row now reads **Shield Block (class text)**. It does nothing in a
fight, so you can delete it.

## Sheets made before 0.7.0

A sheet made before 0.7.0 has its focus spells ticked **Prepared**. Its other spell rows stay
unticked, and a fight offers only ticked rows: reopen the builder and mark the character's spells at
**Prepared spells**, a bard's muse spell or other granted spell included. A bard's spells picked at the
old **Spells** step drop from the sheet when the builder reopens, and can't be carried over: pick them
again at **Spell repertoire**, and they come in ticked.

A ranger with Initiate Warden needs one step before casting: in the builder, take a warden spell off and
pick it again. Opening the builder isn't enough. That sets the spellcasting attribute to Wisdom and the
spell rank for the level. On a sheet filled in by hand, set both on the full sheet.

## Sheets made before 0.6.0

A chat moving to version 6 gains the four weapon ranks at their defaults: trained in simple weapons
and unarmed attacks, untrained in martial and advanced weapons. To get the class's ranks, open the builder; if it says it
is describing the character, choose **Done: let picks change the sheet**. Then remove the pick under
**Class** and pick the same class again. Until then martial and advanced Strikes read untrained, and
a fighter's simple Strikes read trained.

## Sheets made before 0.5.0

A chat moving to version 5 gains the **Gear** step and the armor rank Armor Class reads. A sheet
built before it starts at the trained rank, so Armor Class counts trained until a class step raises
it. To raise it, open the builder; if it says it is describing the character, choose **Done: let
picks change the sheet**. Then remove the pick under **Class** and pick the same class again. Until
then the Armor Class of an expert or master character reads low by 2 or 4. A character who took the
heavy Armor Proficiency feat also lacks its new flag, so in heavy armor Armor Class drops its
proficiency entirely until the feat is removed and picked again the same way.

## Sheets made before 0.4.0

A chat moving to version 4 keeps its built rows and gains the **Spells** step. Run the builder again:
the focus spells and innate spells your muse, patron, school, order and feats give appear on the
Spells list, and the step offers the rest.

A witch or wizard built on 0.3.0 loses its lesson picks or its Advanced School Spell pick, because each
lesson and each school is now its own entry. Pick them again once under **Class feats**.

## Sheets made before 0.3.0

A chat moving to version 3 keeps its built rows. Running the builder again asks for the new muse,
hunter's edge, school or thesis pick under **Class advancement**. Until it is made, feats that need
that pick are not offered.

A cleric, druid or rogue built before 0.3.0 keeps its doctrine, order or racket row, so the builder
asks for nothing, but the sheet's Cleric doctrine, Druid order or Rogue racket stays "Not chosen". Under
**Class advancement**, remove the doctrine, order or racket and pick it again. That records it and
grants its feat.

## When something goes wrong

- **The builder's sheet will not save.** A game needs a player persona, or another game character
  card, for the sheet to attach to. Without one the Engine says "There is no game card for <name>
  yet, so the sheet was not saved." Create the persona or card, then build the character again.
- **A step shows a count badge.** The badge is the number of picks that step still waits on, such as
  a skill or a boost. Open the step and make them.
- **The key attribute shows Strength.** A class with a choice of key attribute (fighter, ranger,
  rogue) shows Strength, and a Strength class DC, until the pick is made. Pick the key attribute and
  it changes.

## License

The rules text is this package's own, written from material released under the ORC License. See
[LICENSE-ORC.md](LICENSE-ORC.md) for the required ORC notice and attribution.

`ruleset.json` and `catalogs/` are generated by `scripts/build-2e-remaster-orc-catalogs.mjs` from
`scripts/ruleset-2e-remaster-orc-source/`. Do not edit them by hand.
