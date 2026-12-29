# 2e Remaster (ORC)

## 0.9.1 - 2026-12-29

- The description writes the mode's name as Marinara does now: "Game mode". The rules do not change.

## 0.9.0 - 2026-12-20

- Dying runs by the 2e rules: recovery checks, worse when hurt, wounded and doomed counted, and death at dying 4, or 5 with Diehard. Toughness, Mountain's Stoutness and Defy Death lower the recovery DC.
- When dying would kill a character, the Engine spends all their hero points to leave them stable. It doesn't ask first.
- Administer First Aid, for anyone carrying a healer's toolkit, and Stabilize steady a dying ally. Rebuke Death heals without raising wounded.
- For the Game Master: the Engine sets dying and wounded after damage and healing. Critical hits outside a fight, massive damage, nonlethal blows and feats such as Orc Ferocity are yours.
- Sheets made before 0.9.0: heal anyone left at 0 Hit Points and dying 0 before their next fight, or they start it dying. Nothing else needs doing.

## 0.8.0 - 2026-12-19

- Shields act in fights: Raise a Shield for anyone holding one, Shield Block for whoever has the feat, and the fighter's Reactive Shield.
- Class features act too: the fighter's Reactive Strike, the ranger's Hunt Prey and Precision edge, the rogue's Nimble Dodge and the bard's Courageous Anthem. Sneak attack and the other features and feats stay text.
- For the Game Master: give every opponent's attack a damage type, or Shield Block can't reduce it. MODELING.md names what each feature leaves to you.
- Sheets made before 0.8.0: a fighter or druid made in the guided builder changes anything there to get Shield Block, and a warpriest made there has it. On a sheet filled in by hand, add it from the Features list's own picker if it is missing. If it is there twice, delete one. A fighter's old row is renamed Shield Block (class text) and can be deleted. Other features work unless their rows were typed by hand.

## 0.7.0 - 2026-12-18

- Spells cast in fights: 59 cantrips, focus spells and spells of ranks 1 to 5, with spell attacks, saves, slots, Focus Points and heightening. The rest stay text.
- Casting is 5e style: cantrips and spells ticked Prepared, from any slot of their rank or higher. A Prepared spells step ticks them; a bard's repertoire comes in ticked.
- Invented opponents never cast spells. Healing brings a character at 0 Hit Points back.
- A warden ranger's spells use Wisdom and rise in rank at 9th and 17th.
- For the Game Master: give every opponent a creature type, and run what MODELING.md leaves out.
- Sheets made before 0.7.0: focus spells come in ticked; tick the rest at Prepared spells. A bard's old picks drop when the builder reopens; pick them again at Spell repertoire. A warden ranger takes a warden spell off in the builder and picks it again before casting, which sets Wisdom and the spell rank.

## 0.6.0 - 2026-12-17

- Fights follow the 2e rules: three actions and a reaction a turn, walking costs an action, and Initiative is Perception.
- Weapons are Strikes against Armor Class, with the multiple attack penalty, criticals at 10 over and weapon specialization. The sheet gains weapon ranks.
- Sixteen conditions change the numbers, by value where they have one. Grapple, Shove, Trip, Escape and Demoralize roll against the target's own DC.
- Invented opponents are held to their level's creature-building numbers, saves excepted.
- Casters only Strike until the spells release.
- No dying yet (Pasta-Devs/Marinara-Engine#11045): at 0 Hit Points a character is out for the rest of the fight, and the Game Master restores Hit Points once it ends.
- A chat moving to version 6 starts at the default weapon ranks, trained in simple weapons and unarmed attacks. For the class's ranks, open the builder, end describing if it asks, then remove the class and pick it again.

## 0.5.0 - 2026-12-10

- Three item catalogs: 81 weapons and 4 kinds of ammunition, 16 armors and shields, and 141 gear entries and services, each with price and Bulk. Armor also carries its bonus, Dexterity cap, Strength value, and Speed and check penalties.
- A Gear step offers each class's kit, with its extras and change in coins, or 15 gp to buy your own.
- The sheet shows Armor Class and AC with a shield raised. They read unarmored in the builder and sheet editor, where nobody holds items. Worn armor also changes Speed and skill checks.
- Weapons have no attacks until a combat block exists.
- A chat moving to version 5 starts at the trained armor rank. Run the builder again at the character's level. Until then an expert or master character's Armor Class reads 2 or 4 low, and one with heavy Armor Proficiency loses proficiency in heavy armor.

## 0.4.0 - 2026-12-09

- A Spells list and catalog: the core book's 25 cantrips, 300 spells, 19 rituals and the 147 focus spells of six of its eight classes.
- The builder's Spells step offers the cantrips and spells of the class's tradition (a witch's by its patron) up to the rank it casts. A ranger gets warden spells with the warden feats. Clerics pick domain spells at two steps of their own, and a witch picks its first hex at a Witch hex step.
- A muse, patron, school, order or feat that gives a focus or innate spell writes it, shown as held. Rituals and other spells are added from the Spells list's own picker, which doesn't check them.
- A chat moving to version 4 gains the Spells step; run the builder again to get granted spells. A 0.3.0 witch or wizard loses its lesson picks or its Advanced School Spell pick, as each lesson and school is now its own entry, and picks them again once under Class feats.

## 0.3.0 - 2026-12-08

- The Class feats step covers all eight classes: 518 feats (69 bard, 69 cleric, 63 druid, 92 fighter, 61 ranger, 81 rogue, 39 witch, 44 wizard).
- New subclass picks: a bard's muse, a ranger's hunter's edge, a wizard's school and thesis. Doctrine, order and racket are now recorded too.
- The builder checks prerequisites on another feat, a subclass, a divine font, a sanctification, a skill rank and an attribute.
- A muse, order, doctrine or the familiar thesis grants its feat, shown as held. Feats that give a Focus Point raise the pool, up to 3. Five feats (such as Hierophant's Power) set 10th-rank slots to 2. A ruffian's medium armor rises with light armor.
- A chat moving to version 3 keeps its built rows. The builder asks for the new muse, hunter's edge, school or thesis pick under Class advancement. A cleric, druid or rogue built before 0.3.0 removes its doctrine, order or racket there and picks it again, which records it and grants its feat.

## 0.2.0 - 2026-12-08

- The builder gains feat steps for background, ancestry, skill and general feats, each with a by-level step that applies the later benefits the sheet can hold, such as Canny Acumen's master rank. Others, such as a feat's spell at a higher level, stay in the feat's text. The class step stays hidden until 0.3.0, when class feats arrive.
- A feats catalog with 186 ancestry feats (versatile heritages included), 106 skill feats and 20 general feats. The 40 backgrounds now grant their skill feat from it.
- The builder checks the prerequisites the sheet can read (a skill rank, an attribute, an ancestry or heritage, another feat); the rest stay in the feat's text. Repeatable feats appear as numbered copies.
- Base Speed (feet) is the field you set. The Speed shown in play adds feats such as Fleet.
- A wizard's curriculum slots now stop at rank 9. Languages holds up to 32 rows. Weapon familiarity feats write a text row on Features.

## 0.1.0 - 2026-12-05

- First release, staging only: d20 checks with proficiency ranks against a DC, read as four degrees of success; a character sheet with saves, Perception, the sixteen skills, Lore, class and spell DCs, hit points, hero and focus points, spell slots and the dying, wounded and doomed tracks; the 8-hour rest and Refocus; and a DC-by-level table for the Game Master.
- Catalogs of the core book's 8 ancestries, 49 heritages, 40 backgrounds and 8 classes.
- A guided builder for any level from 1 to 20. It takes the class table's ranks, boosts, skill increases and spell slots up to the level.
- It needs Marinara Engine 2.5.2 or later, with Capability API 1.788.
- Fights use the Engine's generic battle rules for now. They borrow hit points, focus points and spell slots from the sheet, but the 2e combat rules are not enforced yet.
