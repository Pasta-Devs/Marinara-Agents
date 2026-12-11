# 2e Remaster (ORC): how each rule is modelled

This file sorts the package's rules into three groups:

- **Enforced**: the Engine rolls, counts or applies the rule from the sheet.
- **Game Master text for now**: the rule is written in the Game Master's guidance or on a catalog
  entry, and the Game Master applies it in the story.
- **Waiting on an Engine feature**: the Engine has no way to hold the rule yet. Nothing in this
  package pretends to play it.

See the [README](README.md) for what the package holds and how to install it.

## Enforced

### Checks and saves

- A check is a d20 plus an attribute modifier plus a proficiency bonus. Untrained adds 0. Trained,
  expert, master and legendary add the level plus 2, 4, 6 or 8.
- Outside a fight, every skill, Perception and the three saves use this. The class DC and spell DC are 10 plus the
  same bonus, and the spell attack is the bonus itself.
- The result is one of four degrees. 10 or more over the DC is a critical success, meeting it is a
  success, missing it is a failure, and 10 or more under is a critical failure.
- A natural 20 moves the result one degree better and a natural 1 one degree worse, never past the
  ends.
- A task tied to no level takes its DC from the proficiency ladder: untrained 10, trained 15,
  expert 20, master 30, legendary 40.

### The sheet

- Hit points maximum: ancestry hit points plus the class's hit points and Constitution modifier for
  each level.
- Hit points, hero points (at most 3, starting at 1), focus points and spell slots of ranks 1 to 10
  are pools the Engine counts.
- Dying, wounded and doomed are tracks the Engine counts.

### Rests

- **Rest for 8 hours** restores every spell slot and every focus point, and lowers doomed by 1.
- **Refocus for 10 minutes** restores 1 focus point.

### The guided builder

- Ancestry boosts and flaw, or the alternative of two free boosts and no flaw.
- A background's boost from its two attributes, its free boost to a different attribute, and its
  trained skill.
- The class's key attribute boost. A fighter or ranger picks the key attribute, and a rogue's
  racket sets it.
- The four free boosts at 1st level, and four boosts at 5th, 10th, 15th and 20th level. One set
  never raises an attribute twice, and a boost to an attribute at +4 or more is a partial boost.
- Ranks above trained at 1st level, and every class table increase up to the level, for Perception,
  saves, class DC and spellcasting.
- A cleric's doctrine table: cloistered cleric or warpriest. A cloistered cleric's focus pool is 1, through the Domain Initiate row the doctrine grants.
- Skill increases at the levels the class lists. Master is offered from 7th level and legendary
  from 15th.
- Trained skills: the class's count, plus the Intelligence modifier as built, plus the background's
  skill. A skill trained twice opens a choice of another skill, and Perception is never offered.
- A heritage's hit points or Speed in place of the ancestry's.
- A witch's patron skill, a druid's order skill and a cleric's divine skill.
- Spell slots by level for every caster.

### Feats

- **Feats with mechanics.** Some feats change the sheet: 227 entries set a flag or a value a
  derived value reads (Fleet's Speed, Toughness's hit points, a class feat another feat needs), 50 train a skill, save or Perception,
  17 add the entries a feat's later steps write or a feat grants (Multilingual's languages, Canny Acumen's master rank, Spellbook Prodigy's feat),
  and 92 write spells: 73 the focus spells they give and 19 an innate spell (see Spells and Focus spells).
  The rest are text on the feat's row, and the Game Master applies them. The lists under "Feats the
  Engine can't apply yet" name the ones whose effect the sheet cannot hold.
- **Enforced prerequisites.** A feat is offered only when the sheet meets what it can read: a skill
  rank, an attribute modifier, another feat, an ancestry or heritage, a subclass (muse, order, doctrine, racket, patron),
  a cleric's divine font or sanctification, or an either-or of feats. A
  prerequisite naming several skills, a Lore, a sense, a spell or a class feature stays in the text.
  Quick Recognition is half enforced: the Recognize Spell gate is enforced, but "master in one of four
  skills" is text.
- **Repeatable feats.** A feat that can be taken more than once is a set of numbered copies, offered one
  at a time: copy 2 once copy 1 is held. A repeatable feat's options stack. A copy can have its own
  minimum level (`copyLevels` in the feat source): Major Lesson's second pick from 14th level, its third from 18th.
- **Feats whose options share groups.** The witch's three lesson feats offer each lesson as an option.
  A lesson's options on Basic, Greater and Major Lesson share one group, so a lesson is taken once: a
  later pick replaces the earlier one. How often each feat is taken is a limit on the class feats step
  (Basic and Greater once, Major three times). Major Lesson has an entry per lesson for each of its
  three picks, at 10th, 14th and 18th level, and the step keeps one pick of each: a 12th-level witch
  holds one Major Lesson, a 14th-level one two.
- **Spells.** A spell is a row on the **Spells** list: its name, rank, kind and rules text, grouped by
  rank, up to 80 rows. The Engine groups a list by one number column, so a focus spell or a ritual sits
  under its rank with the other spells (a focus cantrip under Cantrips), and the Kind column marks it. The **Spells** step comes after the feat steps and offers the cantrips and spells
  of the character's tradition: arcane for a wizard, divine for a cleric, occult for a bard, primal for a
  druid, and the patron's tradition for a witch, so a new patron changes what is offered. A spell is
  offered up to the highest rank the class casts at the character's level: rank 1 at 1st level, rank 2
  at 3rd, one more every two levels, rank 10 at 19th. A spell on several traditions' lists is offered to
  each of them. The step takes up to 60 picks and does not count how many spells a class knows or
  prepares at a level: the player picks the repertoire or spellbook, and the slot pools count what is
  cast. A fighter or rogue gets no Spells step, and a ranger gets one only with Initiate Warden (see
  Focus spells). No step offers a ritual, or a spell of another tradition that a feat or the Game
  Master allows: the player adds those from the Spells list's own picker. That picker lists every
  entry and checks none of this (see Known gaps in the guided builder).
- **Focus spells.** A focus spell is a row on the **Spells** list. What grants it writes it, and the Spells
  step shows it as held:
  - a bard's muse writes counter performance, courageous anthem and its muse spell;
  - a witch's patron writes its hex cantrip and its familiar's spell;
  - a wizard's school writes its school spell;
  - each composition feat writes its composition, and Cackle writes cackle;
  - each lesson option writes its hex and its familiar spell;
  - each Advanced School Spell option writes that school's advanced spell. The option is offered only for
    the wizard's own school;
  - a druid's order writes its order spell (heal animal, cornucopia, tempest surge or untamed shift), and
    Untamed Form (which the untamed order brings) writes untamed form;
  - Wind Caller, Primal Summons, Impaling Briars and Invoke Disaster write their order spells.

  The rows are spells, not feats, so they never add to the focus pool. A feat that writes a spell gates
  that spell by its own Features row, which costs no field (Rallying Anthem, Untamed Form and Wind Caller
  keep their existing flags). Every witch picks patron's puppet or phase familiar at the **Witch hex**
  step, which shows for a witch only and waits on one pick. The two share a group, so a later pick
  replaces the earlier one. Text, not rows: the
  wilds patron's and the elements lesson's familiar spell (a choice from a list the sheet does not hold).

  Two kinds of focus spell are picked at the Spells step. **Order Magic** offers the order spells of the
  three orders other than the druid's own (the druid's own is already written). The book limits it to an
  order taken with Order Explorer, and the sheet holds one `druid_order` value, so the player picks one the
  druid explored. **Warden spells** are offered by the warden feats: the initial ones with Initiate Warden,
  the advanced ones with Advanced Warden, the master ones with Masterful Warden and the peerless ones with
  Peerless Warden. A ranger casts no other spell, so the Spells step shows for a ranger only once Initiate
  Warden is held. Neither step counts copies: the player takes one spell per copy of Order Magic or of a
  warden feat.

  **Innate spells.** A feat that grants one exact spell writes that spell's row, the same row the
  Spells step would: Stonewalker, Stonegate, Cautious Curiosity, Fey-Realm Adept, Homeward Bound,
  Unhampered Passage, Bark and Tendril, Call of the Wild Spirits, Flourish and Ruin, Regrowth, Supernatural
  Charm, Celestial Mercy, Slip Sideways, Divine Declaration, Grown of Oak, Avatar's Audience, Rites of
  Transfiguration, True Shapeshifter and Arcane Sense. The row is the spell's own: it does not say the
  spell is innate, how often it can be cast or at what rank (the feat's Features row says that), and two
  feats granting the same spell leave one row. A spell picked from a list (Otherworldly Magic, Fey-Realm
  Magic, Hag Magic, Adapted Cantrip, Celestial Magic and the like) is added by hand from the Spells list's
  own picker. Two druid feats stay text: Plant Shape gives plant form only to a druid without untamed
  form, a condition a grant cannot read, so the player adds it by hand when it applies; Fey Caller puts
  illusory disguise, illusory object and illusory scene on the druid's list, but the Spells step offers a
  druid primal spells only, so the player adds them by hand too.

  A cleric's domain spells are picked at two steps of their own, after the Spells step: **Domain spells**
  shows while the cleric holds Domain Initiate and offers the initial spell of each of the patron's two
  domains (`domain_1`, `domain_2`); **Advanced domain spells** shows with Advanced Domain and offers those
  domains' advanced spells. Each step takes one spell per copy of its feat, counted by the feat's Features
  rows, so a cleric with one Domain Initiate picks one of the two. A cleric whose domains are unset is
  offered none, and the Spells step never offers a domain spell. These choices need no sheet field: a
  cleric with one copy of Domain Initiate is offered both domains' spells and takes one. The step does
  not check that an advanced spell's domain is one whose initial spell the cleric knows: the player
  keeps the two matched. The patron has no deity, so spell text says "your patron" where the book names
  the deity (a religious symbol is the patron's symbol), and Pulse of Civilization's Lore is the one
  named for the settlement.

  **Added by hand.** A spell added from the Spells list's picker is not checked against the tradition,
  the rank or what grants it. A feat added by hand from the Features picker writes no spell row, so
  the player adds its spell from the Spells list's picker too.

  **No combat mechanics.** A spell's row is text, and no spell carries combat mechanics. In a fight the
  Game Master reads the spell's text, and the battle borrows only the slot and focus pools.

## Game Master text for now

The Engine's sheet, rest and check formats cannot hold these rules yet. Each is written as Game
Master guidance in `ruleset.json` or as text on a catalog entry.

- **Hit points from a night's rest.** A rest step restores a fixed amount or a share of the
  maximum, never a value from the sheet. The sheet works out the amount as **Night's rest
  healing**, and the Game Master restores that number.
- **Recovery checks and other flat checks.** The Engine has no plain d20 roll without a sheet
  number. A dying character stays dying until an ally heals or stabilises them, or a hero point
  saves them.
- **Gaining dying and wounded when knocked out.** A table in the Game Master text gives the dying
  value by wounded value, and the value for a critical hit.
- **Doomed lowering the dying value that kills.** The dying track's maximum cannot read another
  track, so it is 5 for everyone (Diehard needs the fifth step). The Game Master text gives the value that kills at each doomed value, with and without Diehard.
- **Wounded ending.** Wounded ends with Treat Wounds, or at full hit points after 10 minutes of
  rest. No rest step clears it, and the Game Master text says when to set it to 0.
- **Damage while dying.** Raising dying when a dying character is hit is a table in the Game Master
  text.
- **Hero points.** Rerolling a check and avoiding death are Game Master text. The pool only counts
  the points.
- **Lore checks.** A Lore row is not rolled as a check. The Game Master calls the closest skill at
  an easier DC instead.
- **Trained-only skill actions.** The Game Master text says an untrained character cannot try them.
  The sheet does not mark which actions they are.
- **Focus pool size and extra slots.** The focus pool starts at its 1st-level size and grows only through feats marked for it (see Class feats), up to 3. A wizard's
  curriculum slot and a cleric's divine font are text on the class.
- **Ranks a class gets in part.** An increase for one weapon group only, or for warden spells only,
  is a feature row, and the rank on the sheet stays as it was.
- **Weapon and armor ranks.** Each increase adds a row to the **Weapon and armor training** list.
  The earlier row stays, and the highest rank listed applies.
- **Class features and feats.** Features are text rows on the **Features** list.
- **Spell effects.** A spell's effect, heightening, duration and save are text on its row. The Game
  Master's sheet summary lists the spells by kind and rank, and the row holds the text.

## Waiting on an Engine feature

### Combat

Fights use the Engine's generic battle rules. A battle borrows hit points, focus points as the
energy bar and spell slots of ranks 1 to 9 from the sheet. It does not play by the 2e combat rules,
and the package has no `combat` block and no creatures until the Engine can hold these:

1. **The multiple attack penalty.** The second attack in a turn takes −5 and the third and later
   −10, or −4 and −8 with an agile weapon.
2. **Criticals by margin on attacks and saves.** A hit 10 or more over the target's AC is a
   critical hit, and a save 10 or more over or under the DC is a critical result, not only on a
   natural 20 or 1.
3. **Basic saves with four results.** A critical success takes no damage, a success half, a failure
   full and a critical failure double.
4. **Valued conditions.** Conditions such as frightened 2 or clumsy 1 change numbers by their value,
   and some count down at the end of a turn.
5. **Multi-action costs.** Activities that cost one, two or three actions in a turn of three.

Each will be an Engine issue with worked rolls, and then its own Engine change, before the `combat`
block ships.

### Known gaps in the guided builder

- **The slot's level.** A feat slot has a level, and the builder offers feats of any level up to the
  character's. Fill each slot with a feat of that slot's level or lower; the builder doesn't check this.
  The step's offer can set the lowest level of a feat but not the highest.

- **A negative Intelligence modifier.** It should cost the character a trained skill. The builder's
  count of extra skills has a floor of 0.
- **Raising a skill at a later level from an earlier pick.** A skilled human's skill should become
  expert at 5th level. The heritage text says so, but the builder does not raise the skill.
- **A feat taken once, picked again in another step.** The builder keeps one pick of an `exclusive`
  group per step, and across steps it compares entry ids. Specialty Crafting (Blacksmithing) at the
  Background feat step and Specialty Crafting (Woodworking) at a Skill feats slot have different ids,
  so both apply. The player takes one craft.
- **One grant of a feat per sheet.** The builder writes a granted entry once, however many sources
  grant it. The Emissary background and Angelkin both grant Multilingual, so the sheet gets two of its
  languages instead of four. Angelkin's text tells the player to add the other two.
- **A feat gained through another feat.** Scion of Many Planes gives a second nephilim lineage, which
  the player adds to the Features list. It sets no flag, so feats that need that lineage are not
  offered. Its text tells the player to add them by hand.
- **Heritages that change a feat.** Nomadic Halfling learns one more language each time it takes
  Multilingual. The heritage has no row for it, and its text tells the player to add the language.
- **A background added from the catalog by hand.** The Engine's manual catalog picker writes an
  entry's own rows and not the entries it grants, so a background added that way comes without its
  skill feat. The guided builder adds both. The README tells the player to add the feat from the
  Feats catalog.

- **By-level entries in the manual Feats picker.** What a feat gives at a later level (Canny Acumen's
  master rank at 17th level) is an entry in the Feats catalog with type "advancement". The guided
  builder takes it on its own, but the Features list's manual picker lists it among the feats, since
  the Engine hides catalog entries only through game layers and an entry has no builder-only flag. The
  type filter narrows the picker to real feats. The Class advancement catalog (boosts, skill increases,
  the level table and the subclass picks) has the same problem. A subclass pick added by hand writes its
  own rows but not the feat it grants (a muse's, an order's or a doctrine's), the same
  gap as a background added by hand; the player adds that feat from the Feats catalog.
- **Class feat slots follow the level only.** A slot has no level of its own and none can be added by a
  feat, so Unified Magical Theory's extra 1st-level class feat, Natural Ambition and Experimental
  Spellshaping's 1st-level spellshape feat are text: the player adds the feat by hand.
- **A second subclass for prerequisites.** Multifarious Muse and Order Explorer cannot open the feats of
  another muse or order, since the sheet reads one value (see Class feats).
- **The Spells list's own picker.** It reads neither an entry's `offeredWhen` nor the Spells step's rank
  cap. It lists all 491 entries and checks no spell added from it. The package relies on it for rituals
  and for spells of another tradition.
- **Spells by copy.** The Spells step does not count Order Magic or warden spells by copies held: the
  player takes one spell per copy of the feat. A quota's maximum is a fixed number, so it cannot read
  the copies (see engine-issues.md).
- **Domain spells on their own steps.** An entry's offer reads one value, and folding "holds Domain
  Initiate" and "has this domain" into one value for every domain would cost more derived values than
  the package keeps free. Domain spells are offered at the **Domain spells** and **Advanced domain
  spells** steps, each shown by its feat.

### Class kits

- **Extras and the change.** The Engine cannot take an option's price out of fixed change, so each kit with optional extras has one choice, Extras, and every option carries its own change in coins: 15 gp less the kit's price less the option's. "Nothing extra" is always first. A kit with two or three extras lists each alone, and the cleric's and witch's pairs together; mixing any other combination is not offered, and a player who wants one buys it from the change.
- **The cleric's favored weapon** is not in the kit. Its price depends on the patron's weapon, and one pick over every simple and martial weapon is more than a list may hold, so the player buys it from the cleric's change.
- **Chain mail in the cleric kit** goes in the bag, not on: the kit already wears explorer's clothing.
- **The rogue kit** follows the printed price, 6 gp 2 sp, and 8 gp 8 sp of change. The listed items add up to 5 gp 8 sp (580 cp), a gap of 4 sp the book does not explain. The printed kit price wins for every kit; the other kits' items differ from it by 10 to 28 cp.
- **The adventurer's pack** is written as its contents, with the book's counts: a bundle of chalk, one 50 ft rope, two weeks of rations (two week-long portions) and five torches.
- **Buy your own gear** gives 15 gp and no items, and it shares the kit group, so a character takes it or a class kit.

### Gear and armor class

Enforced:

- **Armor Class** is 10 plus the Dexterity modifier (capped by the worn armor's cap) plus the worn
  armor's bonus plus a proficiency amount. The amount is the armor rank's 2, 4, 6 or 8 plus the level,
  and only when the worn armor's kind is one the class or a feat trains. Unarmored counts as always
  trained. **AC with a shield raised** adds the held shield's bonus. Both are in the Game Master's sheet summary.
- **The armor rank** is one field, set to trained by the class and raised by the advancement entries
  that raise armor or unarmored defense. The heavy Armor Proficiency pick has its own flag.
- **Speed.** Worn armor's Speed penalty reaches Speed, less 5 ft when the Strength modifier meets
  the armor's Strength value. A shield's own penalty applies while it is held.
- **Flexible and Noisy armor.** Flexible armor (chain shirt, chain mail) leaves Acrobatics and
  Athletics out of its check penalty. Noisy armor takes its Stealth penalty whatever the Strength.
- **Check penalty.** Armor below its Strength value takes its penalty off Acrobatics, Athletics,
  Stealth and Thievery.
- **Bulk and coins.** The inventory counts Bulk. A character is encumbered above 5 plus the Strength
  modifier and can carry at most 10 plus it. Coins weigh 1 Bulk per 1,000. The Engine only flags the load: clumsy 1 and the 10 ft Speed penalty
  of being encumbered are not applied. Light items count 0.1 each with no rounding down, so 5 Bulk
  plus one light item reads encumbered, where the book drops the fraction.

Known gaps and text:

- **The one-rank gap.** One rank serves all armor. A ranger with heavy armor by feat is trained in
  it at 11th and 12th level and at 19th and 20th, while the sheet counts expert or master, so Armor
  Class is 2 high in those levels. A rogue with medium or heavy armor by feat has the same gap at
  19th and 20th level.
- **The 5 ft Speed floor** is not enforced, and no core book ancestry goes below 5 ft today (the
  slowest, Speed 20 less a 10 ft armor penalty and 5 ft more, is exactly 5).
- **Unburdened Iron** (the dwarf feat) is text. Since 0.5.0 the sheet's Speed takes armor's Speed
  penalty, so a dwarf with the feat in medium or heavy armor reads 5 to 10 ft low. The Game Master
  ignores the armor's penalty for that dwarf. Fixing it needs derived values the 650 cap leaves no
  room for.
- **Armor Class reads unarmored in the builder and the sheet editor**, because nobody holds items
  outside a game.
- **Weapons have no attacks or Strikes** until a `combat` block exists. A weapon is an item with its
  price, Bulk, hands, damage text, range and traits.
- **Shield block, shield damage and Bulwark** are text. A shield's Hardness and hit points are stats
  the Game Master reads.
- **Ammunition** is priced per piece. Pieces that cost under 1 cp each (blowgun darts and sling
  bullets) cost 1 cp, and the summary gives the bundle price.
- **Starting gear** is first-level only. Each kit's extras are one choice, so a player takes one
  extra or a listed pair, and the cleric's favored weapon is left out of the kit.
- **Broken armor and Take Cover** are text.

### Feats the Engine can't apply yet

These general feats change something the sheet or the builder would need a new Engine feature to
hold. Each is text on the feat's row, and the Game Master applies it.

- **Ancestral Paragon's extra ancestry feat.** A builder step that offers it would be shown by a
  field Ancestral Paragon sets. The Engine refuses that, because the step's own catalog holds the
  feat that sets the field. A grant that chooses a feat writes the feat's row but not what the feat
  grants. The player adds the extra 1st-level ancestry feat to the Features list by hand.
- **Diehard.** The dying value that kills cannot read the sheet, so the dying track stays the same
  for every character. The Game Master text gives the values with Diehard.
- **Incredible Initiative.** The sheet has no initiative until the `combat` block ships.
- **Dream May's rest.** A rest step lowers a track by a fixed amount for everyone, so **Rest for 8
  hours** lowers doomed by 1, not 2. The feat's text tells the player to lower it one more step.
- **Toughness's easier recovery checks and Fast Recovery's afflictions and drained.** The Engine has
  no recovery checks, afflictions or drained condition yet. The hit point parts of both feats are
  enforced.
- **Incredible Investiture.** The sheet does not count invested items.

Level 1 skill feats whose effect is text only, because the sheet holds nothing for it:

- **Hefty Hauler.** The sheet has no Bulk or encumbrance, so the 2 extra Bulk are on the row.
- **Alchemical Crafting.** The four starting formulas have no list to land in.
- **Assurance, Specialty Crafting, Terrain Expertise, Terrain Stalker, Virtuosic Performer and the
  other situational bonuses.** They change a check only in certain cases (a fixed result, a
  circumstance bonus to a kind of action or terrain), and the sheet's checks are not split that way.
  The choice is recorded in the row's name: Assurance has one option per skill, offered only while
  the character is trained in that skill, and the other four list their choices as options too.
- **Skill-rank scaling (Cat Fall, Group Coercion and the like).** Numbers that grow with a skill rank
  are in the text. Only Multilingual's extra languages are enforced by rank.

Skill feats of 2nd level and up are text on the feat's row. None changes a number or list the sheet
holds, so none grants anything. The ones worth naming:

- **Quick Climb and Quick Swim at legendary.** They give a climb or swim Speed equal to Speed, and the
  sheet holds one Speed only.
- **Magical Crafting and Inventor.** The formulas they give have no list to land in (the same gap as
  Alchemical Crafting).
- **Ward Medic, Nimble Crawl, Unusual Treatment, Confabulator and the other rank-scaled ones.** The
  numbers that grow with Medicine, Acrobatics or Deception rank are in the text.
- **Automatic Knowledge** is one option per skill that has Recall Knowledge and that the sheet can name,
  offered only with expert rank and the Assurance option for that skill, or the bard's Assured Knowledge
  in its place. A Lore option is offered to anyone, and the player checks the rank.

Ancestry feats are text on the feat's row, except where the sheet holds the effect:

- **Weapon familiarity feats** write a Features row naming the weapons that count as simple (advanced
  as martial). The rank on those weapons follows the class's own simple and martial rows, and a training
  row cannot follow another row, so the player reads it from those rows (see engine-issues.md,
  "A row's rank that follows another row"). The critical specialization effect from 5th level is text.
- **Dwarf.** Mountain's Stoutness adds the level to maximum Hit Points (its easier recovery check is
  text). Stonewalker and Stonegate write their innate spells (see Innate spells).
  Stonemason's Eye trains Crafting; for a character already trained the sheet gives no
  extra skill, and the player adds the Specialty Crafting feat for stonemasonry by hand.
- **Elf.** Nimble Elf adds 5 feet to Speed. Martial Experience adds an "All weapons" training row at
  11th level (a step after the ancestry feat step writes it); its level-as-proficiency part is text.
  Tree Climber gives a climb Speed, and the sheet holds one Speed only, like Quick Climb. Otherworldly
  Magic and Otherworldly Acumen give an innate spell picked from a list, which the player adds by hand.
- **Gnome.** Animal Accomplice gives a familiar, which the sheet has no place for. Gnome Obsession writes
  its Lore row (rank rising as Additional Lore does); the matching Assurance is the player's to note.
  Fey-Realm Adept, Cautious Curiosity and Homeward Bound write their innate spells; Fey-Realm Magic's is
  picked from a list, so the player adds it by hand. Energized Font regains a Focus Point, so it is an action on the player's own count.
- **Goblin.** Cave Climber gives a climb Speed, which the sheet cannot hold beside one Speed. Rough Rider
  grants the Ride feat's row, but not the Ride feat's flag, and no other feat reads it. Junk Tinker,
  City Scavenger and Vandal change downtime and checks only in certain cases, so they are text.
- **Halfling.** Halfling Lore and Prairie Rider train their skills (another skill of the player's choice
  where the character was already trained); Halfling Lore also writes its Lore row. Cultural Adaptability
  gives Adopted Ancestry and an extra 1st-level ancestry feat. Neither is written: Adopted Ancestry would set
  `adopted_ancestry`, which the ancestry flags read, and the Engine refuses an entry whose `sets` write a field
  its own offer reads (and a halfling who already holds Adopted Ancestry would write it twice). The player
  notes the adopted ancestry and adds the extra feat by hand (see engine-issues.md). Unhampered Passage writes its
  innate spell. The luck, cover and escape feats are situational text.
- **Human.** Natural Skill trains two skills of the player's choice. Clever Improviser grants the Untrained
  Improvisation row and turns on its bonus. General Training and Advanced General Training, Natural
  Ambition and Multitalented each give a feat from another list (a general feat, a class feat, an
  archetype feat), and the sheet cannot add the feat slot (the same gap as Ancestral Paragon), so the
  player adds that feat by hand. The two general-feat feats are numbered copies (5 and 3), one offered
  after the other. Adapted Cantrip's cantrip (and Adaptive Adept's) is picked from a list, so the player adds it by hand;
  Heroic Presence gives zealous conviction's effect, not the spell, so it is text.
  Hardy Traveler's Bulk and overland Speed have no place on the sheet.
- **Leshy.** Leshy Lore trains its two skills and writes its Lore row. Harmlessly Cute and Anchoring Roots
  grant the Shameless Request and Steady Balance skill feat rows. Leshy Glide's "Cat Fall or Leaf Leshy"
  is enforced as an either-or (`anyOf` in the source, a `max` of the Cat Fall flag and the Leaf Leshy
  heritage). Seedpod is an unarmed attack, and the sheet holds no attack list. Bark and Tendril, Call of
  the Wild Spirits, Flourish and Ruin and Regrowth write their innate spells. Solar
  Rejuvenation's healing is rest time, which the sheet does not track.
- **Orc.** Orc Lore trains its two skills and writes its Lore row. Beast Trainer trains Nature and grants
  either the Pet or the Train Animal row (one option each). Hold Mark is one option per emblem, each
  training its skill; the +1 status bonus to saves against that tradition's spells is text. Tusks and
  Iron Fists change unarmed attacks, and the sheet holds no attack list. Orc Ferocity, Defy Death,
  Undying Ferocity and the rest are reactions, recovery checks and temporary Hit Points the sheet does
  not track, so they are text. Ferocious Beasts enforces Orc Ferocity only: "Bonded Animal, Pet or animal
  companion" is text, because an animal companion is not on the sheet.

Versatile heritage feats follow the same rules. A character whose heritage is a versatile one is offered that
heritage's feats beside the ancestry's own (the `heritage` field is read, as the ancestry field is for an
ancestry's feats).

- **Changeling.** Changeling Lore trains Deception and Occultism (another skill of the player's choice where
  already trained) and writes the Hag Lore row. Callow May grants the Charming Liar row. Dream May doubles the
  night's rest healing the sheet works out. Fast Recovery doubles it too; that the two do not stack (two doublings
  are not four times) is this package's ruling, not a line of the book. Occult
  Resistance needs expert Occultism, which the sheet checks. Hag Magic gives an innate spell picked from a
  list, which the player adds by hand. Slag May, Hag Claws and Accursed Claws change unarmed attacks, and the sheet holds no attack list,
  so Accursed Claws' "claw unarmed attack" prerequisite is text. The saves, off-guard and flat-check parts of
  Brine May, Callow May, Dream May, Called and Mist Child are situational, so they are text. The lineage
  feats (Brine May, Callow May, Dream May, Slag May) share one exclusive group with the nephilim ones, so a
  character keeps one. That a lineage feat can be taken only at 1st level is not enforced: an offer can set the
  lowest level of a feat but not the highest (see engine-issues.md, "Offer an entry only in a step's first slot").
- **Nephilim.** Hellspawn is Infernal Spawn here, because the book's name holds a plane's name. Angelkin trains
  Society, writes the Empyrean row and grants the Multilingual row, setting the Multilingual flag so Legendary
  Linguist can read it; the Multilingual languages it gives at master and legendary Society are Angelkin's own
  later steps, since the Multilingual skill feat step does not take them for a granted copy. Infernal Spawn trains Deception, writes a Legal Lore row that stays trained (the book grants no Additional Lore) and grants Lie to Me;
  Grimspawn grants Diehard (itself text, see above). Pitborn trains Athletics and is one option for each of the
  five 1st-level Athletics skill feats, each granting that feat's row. Nephilim Lore trains Religion and one of
  Diplomacy or Intimidation (another skill where already trained) and writes a plane's Lore row for the player
  to name. Nimble Hooves adds 5 feet to Speed, and the larger of it and Nimble Elf counts, as the feat says
  its bonus does not add to another ancestry feat's. Eternal Wings needs Divine Wings, which the sheet checks.
  Nephilim Resistance and Bestial Manifestation are one option per energy type or attack, which records the
  pick in the row's name; the sheet holds no resistances and no attack list. Celestial Magic, Fiendish Magic,
  Celestial Mercy, Slip Sideways and Summon Nephilim Kin need a lineage feat of the right kind. The sheet
  checks it as an either-or of feats (`anyOf.feats` in the source): Angelkin, Lawbringer or Musetouched for the
  celestial ones, Grimspawn, Infernal Spawn or Pitborn (held through any of its options) for the fiendish ones,
  any of the six for Summon Nephilim Kin. Celestial Mercy, Slip Sideways and Divine Declaration write their innate spells; Celestial Magic,
  Fiendish Magic, Summon Nephilim Kin and Extraplanar Supplication pick theirs from a list, so the player adds
  them by hand. Halo gives a constant glow, not a spell the character casts, so it writes no light row. Scion of Many Planes
  gives an extra lineage feat the sheet has no slot for and whose grants would not apply (the gap listed
  for Ancestral Paragon in engine-issues.md); the player adds it by hand. Halo's dimming, Divine Wings, Blessed Blood,
  Skillful Tail and the save bonuses of Lawbringer, Musetouched and Divine Countermeasures are situational
  or temporary, so they are text, and so is Nephilim Eyes' darkvision.
- **Elf-blooded.** The book calls the heritage Aiuvarin. An elf-blooded character is offered the elf feats and the
  four elf-blooded feats. Earned Glory trains Performance (another skill of the player's choice where already
  trained) and grants the Impressive Performance row. Elf Atavism gives the benefit of an elf heritage, and
  the sheet does not write it: a heritage entry sets the `heritage` field, which the elf-blooded feats' offers
  read, so granting one would take the character's elf-blooded feats away. The player adds the heritage's row
  by hand. Supernatural Charm writes charm as its innate spell, and Inspire Imitation is a reaction, which is text.
- **Orc-blooded.** The book calls the heritage Dromaar. An orc-blooded character is offered the orc feats and the
  two orc-blooded feats. Monstrous Peacemaker's bonuses depend on who the Game Master counts as marginalized,
  and Orc Sight's darkvision is a sense; both are text.

### Class feats

Class feats are text on the feat's row except where the sheet holds the effect. Each class's feats open at the class step to that class only, up to the character's level, and a subclass pick that names a feat grants its row.

- **Prerequisites left as text.** The sheet cannot read a class feature (sneak attack, Debilitating Strike, hunter's edge, arcane bond), a weapon or armor proficiency, a spell or a Lore, so a prerequisite of those kinds is in the feat's text and the builder may offer the feat early. Where a feat or a subclass is what gives the prerequisite, it is keyed: the ranger's animal companion feats need the ranger's Animal Companion, Warden's Focus needs Initiate Warden, the wizard's Enhanced Familiar needs Familiar (which the improved familiar attunement thesis grants), and Linked Focus needs an arcane school with a curriculum. The witch's and the druid's Enhanced Familiar keep "a familiar" as text (a witch always has one, and a druid's can come from more than one place), and other focus spell prerequisites stay text. Master or legendary Perception, a saving throw rank and the class's own rank increases come with the class by the feat's level, so they carry no key. A prerequisite naming several skills stays text.
- **Spell slots.** Five feats set the 10th-rank slot count to 2 (Perfect Encore, Maker of Miracles, Hierophant's Power, Patron's Truth, Archwizard's Might).

- **Bard.** Eclectic Skill raises the untrained bonus to the level (the larger of it and Untrained Improvisation counts, so the two never add). Perfect Encore sets the 10th-rank slot count to 2. A muse grants its 1st-level feat as that feat's own entry, so the class step shows it as held; Bardic Lore's Lore row comes with it, and the muse writes its spells (see Focus spells). Versatile Performance lets the Performance rank meet a skill feat's Deception, Diplomacy or Intimidation rank (`rankStandIn` in the feat source: the larger of the two rank amounts counts, and only for skill feats), and Assured Knowledge does instead of Assurance for Automatic Knowledge. The compositions are focus spell rows the feats write. The rest are text: repertoire and spellbook changes, spellshapes, reactions and senses (Soulsight's spiritsense) have no place on the sheet.
- **Focus Points a feat adds.** The focus pool's size is the class's `focus_max` plus a count of the Features rows of each feat marked `focusPoints` in the source (a feat added by hand counts too), never past 3. Inspirational Focus (Refocus refills the pool) is text: the Refocus rest restores 1.
- **Multifarious Muse.** It grants a 1st-level feat of another muse and lets the bard count as that muse. The sheet reads one `bard_muse` value, so it can't offer the feats the extra muse opens. The player adds the 1st-level feat and takes those feats from the Features list's picker. It is three numbered copies, one per muse other than the bard's own. A feat added by hand from the Features picker writes its row but applies none of its sheet effects except a focus feat's Focus Point (the pool counts the row, so don't add that point again) and opens no feat that needs it: Eclectic Skill's untrained bonus, for one, is not added, so apply it yourself.
- **Renamed.** Two feats were renamed for what they do: Deathward Ode and Enrapturing Refrain.
- **Cleric.** The patron has no deity, so feat text says "your patron". Font and sanctification are read from the patron fields: Harming Hands and Healing Hands (and Restorative Channel, Heroic Recovery) follow the font, Divine Castigation and Sanctify Armament need a holy or unholy sanctification, Eternal Bane and Eternal Blessing the matching one. Warpriest's Armor needs the warpriest doctrine, adds a heavy armor training row (expert from 13th level) and closes the heavy option of Armor Proficiency. Maker of Miracles sets the 10th-rank slot count to 2. The doctrine grants its feat as that feat's own entry (Domain Initiate for cloistered, Shield Block for warpriest) and sets its flag. Domain Initiate and Advanced Domain each add a Focus Point and are two copies each (the patron has two domains); Advanced Domain's second copy needs Domain Initiate's second copy (`sameCopy` in the feat source), which the cloistered doctrine's granted first copy does not give. The patron's domains are sheet fields (`domain_1`, `domain_2`); no cleric feat names a domain as a prerequisite, but the domain spell steps read them (see Focus spells). Text only: the favored weapon (a text field, so Deadly Simplicity and Replenishment of War's weapon rank are not checked), a patron that allows both fonts (Versatile Font), spell-slot and prepared-spell rules (Cantrip Expansion, Miraculous Possibility, Restorative Channel), and Divine Apex's attribute (a patron has none on the sheet; the table agrees on one). Deity's Protection is Patron's Protection; the Reach Spell, Cantrip Expansion and Steady Spellcasting ids end in `-cleric` because the bard has the same names.
- **Order Explorer.** It grants a 1st-level feat of another order and lets the druid count as that order for feat prerequisites. The sheet reads one `druid_order` value, so the extra order opens none of its feats on its own: the player adds that 1st-level feat and the other feats of the order by hand from the Features list, as with Multifarious Muse. Three copies, one per order other than the druid's own. A feat added by hand from the Features picker writes its row but applies none of its sheet effects except a focus feat's Focus Point (the pool counts the row, so don't add that point again) and opens no feat that needs it: after Order Explorer's Animal Companion, add Mature Animal Companion and the rest of the line by hand too. A druid who takes Untamed Form this way adds the untamed form spell by hand from the Spells list's picker as well: a feat added by hand writes no spell row, and the Spells step does not offer the spell without the feat's flag. Order Magic (also three copies, one Focus Point each) needs Order Explorer, copy for copy: the second Order Magic needs a second Order Explorer, the third a third. With Order Magic the Spells step offers the other orders' spells (see Focus spells).
- **Druid.** The order grants its 1st-level feat as that feat's own entry (Animal Companion for animal, Leshy Familiar for leaf, Storm Born for storm, Untamed Form for untamed) and sets its flag, so the shapes and the companion line read it. Order-gated feats read `druid_order`; Plant Shape takes the leaf order or Untamed Form, and Reactive Transformation takes Untamed Form plus any one of four shape feats. Perfect Form Control reads Strength +4, Deimatic Display trained Intimidation and Wandering Oasis master Survival. Hierophant's Power sets the 10th-rank slot count to 2. Feats that give an order spell (Wind Caller, Primal Summons, Impaling Briars, Invoke Disaster, Order Magic) each add a Focus Point, and so does Untamed Form (the untamed order has untamed shift as its order spell and the feat's untamed form as a second focus spell, so an untamed druid starts with 2). Primal Focus refills the pool, but the sheet's Refocus rest gives back 1, so refill by hand. The order spells are rows (see Focus spells). Text only: the shape lists and their resistances, companions and familiars (Mature, Incredible and Specialized Companion, Leshy Familiar Secrets), spellshapes, the storm and leaf effects, and Storm Retribution's tempest surge. Animal Companion has a copy for the ranger (`animal-companion-ranger`) with identical text. Animal Empathy, Mature Animal Companion, Incredible Companion, Side by Side and Specialized Companion keep "(Druid)" and ids ending `-druid` because the ranger has different feats under those names. Reach Spell, Steady Spellcasting and Effortless Concentration end in `-druid` as the bard's copies hold the bare ids; Widen Spell, Overwhelming Energy and Enhanced Familiar keep bare ids for the classes that come later.
- **Fighter.** Every fighter feat is text, because the sheet holds none of their effects: attack penalties and bonuses, reactions, stances, flourishes and presses, the weapon-group and advanced-weapon proficiency of Advanced Weapon Training, and the level-dependent numbers (the extra dice of Vicious Swing and Brutal Finish, Resounding Bravery's temporary Hit Points, Determination's counteract rank) have no place on it. Prerequisites that name another fighter feat are enforced (seventeen feat flags): Aggressive Block or Brutish Shove for Powerful Shove and Flinging Shove, the Dueling Parry, Dueling Riposte, Twin Parry (Twinned Defense) and Twin Riposte lines, the Double Shot and Double Slice lines, Lunge, Incredible Aim, Cut from the Air, Reflexive Shield, Vicious Swing, Slam Down, Barreling Charge and Opening Stance. Trained Athletics is enforced for Barreling Charge, Slam Down, Disarming Stance and Disarming Twist. Shield Block, Reactive Strike, bravery, master Perception and improved flexibility are class features every fighter has by the level of the feats that name them, so those feats carry no key. Ricochet Stance and Improved Twin Riposte keep "(Fighter)" because the rogue or ranger has a different feat under the same name; Dueling Parry, Dueling Dance, Guardian's Deflection, Opening Stance and Twinned Defense have no namesake in the package, so they carry no bracket, though their ids still end `-fighter`. Twin Parry, Twin Riposte, Blind-Fight and Impossible Volley have copies with identical text in the ranger's file (and the rogue's for Blind-Fight), with ids ending `-ranger` or `-rogue`. Ultimate Flexibility (uncommon) follows the fighter's combat flexibility, which the sheet does not model.
- **Ranger.** Every ranger feat is text: Hunt Prey, hunter's edge, companions, reactions, flourishes and the level-dependent numbers (Deadly Aim's damage bonus) have no place on the sheet. Hunter's edge grants no feat, so `classes.json` has no feat link for it. Prerequisites that name another ranger feat are enforced (fourteen feat flags): Monster Hunter, Initiate Warden, Favored Terrain, Camouflage, Far Shot, Distracting Shot, Double Prey, Warden's Boon, Shared Prey, Master Monster Hunter, and the companion line and the twin line below. Swift Tracker also needs the Experienced Tracker skill feat (a feat flag, set by the feat and by the Bounty Hunter background). Trained ranks are enforced for Swift Tracker (expert Survival), Terrain Master (master Survival), Camouflage and Warden's Step (master Stealth), Master and Legendary Monster Hunter (Nature) and To the Ends of the Earth (legendary Survival). Companion's Cry and Side by Side (Ranger) need the ranger's Animal Companion, and Warden's Focus needs Initiate Warden. Weapon specialization, hunter's edge, masterful hunter and unimpeded journey are class features, and master or legendary Perception comes with the class, so those prerequisites stay text. The four warden feats each add a Focus Point (three, four, two and two copies, one per warden spell of that rank in the book; the Spells step offers each tier's warden spells once its feat is held), which counts toward the pool of 3. Specialized Companion (Ranger) is three copies. Animal Companion (`animal-companion-ranger`), Twin Parry, Twin Riposte, Blind-Fight and Impossible Volley are copies of the druid's and fighter's entries with identical text; the ranger's Animal Companion has no prerequisite, and Twin Riposte has no feat key in either class (the book requires only that you benefit from Twin Parry, which the text states as a Requirement). Animal Empathy, Mature Animal Companion, Incredible Companion, Side by Side, Specialized Companion and Improved Twin Riposte keep "(Ranger)" and ids ending `-ranger`. Quick Draw, Scout's Warning, Skirmish Strike and Sense the Unseen keep bare ids for the rogue to copy.
- **Rogue.** Every rogue feat is text: reactions, flourishes, stances, sneak attack and Debilitating Strike options and the level-dependent numbers (Analyze Weakness's extra dice, Sly Striker's second step) have no place on the sheet. Racket-gated feats read `rogue_racket` (Brutal Beating and Vicious Debilitations for the ruffian, Clever Gambit and Methodical Debilitations for the mastermind, Distracting Feint and Tactical Debilitations for the scoundrel, Unbalancing Blow and Precise Debilitations for the thief). The ruffian's medium armor is modelled: the racket pick adds trained medium armor, and its rank rows raise it to expert at 13th and master at 19th with light armor (the rows are filtered on the racket pick the way a cleric doctrine's are). Prerequisites that name another feat are enforced (nine new feat flags): Twin Feint, Poison Weapon, the Nimble Dodge and Nimble Roll line, Ricochet Stance (Rogue), Sly Striker, Predictive Purchase, Quick Squeeze and Perfect Distraction; Plant Evidence reads the Pickpocket flag the skill feats already had. Ranks are enforced in Deception, Intimidation, Stealth, Athletics, Medicine and Acrobatics. Sneak attack, Debilitating Strike and master Perception come with the class, so those prerequisites stay text. Predictive Purchase says it gives Prescient Planner and Prescient Consumable but grants no rows, so the player adds those two general feats by hand. Only Ricochet Stance keeps "(Rogue)", because the fighter has a different feat of that name; Tumble Behind, The Harder They Fall, Predictive Purchase and Implausible Purchase carry no bracket. All five ids end `-rogue`. Quick Draw, Scout's Warning, Skirmish Strike, Sense the Unseen and Blind-Fight are copies of the ranger's (and fighter's) entries with identical text, ids ending `-rogue`.
- **Witch.** Every witch feat is text except Patron's Truth, which sets the extra 10th-rank slot on the sheet. The sheet cannot hold Ceremonial Knife's growing spell rank, the Shed Spirit and Stitching Strike damage (+2d6 at 9th level and every 2 levels after), or the limits on Witch's Charge and Witch's Communion (one charge, or as many as the Intelligence modifier). Each lesson is an option of the lesson feats that offer it, and it writes its hex and its familiar's spell (see Feats whose options share groups). Cackle and each lesson pick add a Focus Point toward the pool of 3. Patron gates are enforced: Spirit Familiar needs a divine or occult patron (faith, spite, fate, night) and Stitched Familiar an arcane or primal one (script, winter, wilds). Prerequisites that name another feat are enforced (six feat flags): Witch's Armaments, Cauldron, Witch's Charge, Counterspell and Enhanced Familiar (Witch), plus the repeat copies of Witch's Armaments. Reach Spell, Widen Spell, Cantrip Expansion, Enhanced Familiar, Steady Spellcasting, Quickened Casting and Effortless Concentration are copies of the bard's and druid's entries with identical text, ids ending `-witch`. Counterspell, Reflect Spell and Conceal Spell are the first copies, with the bare ids `counterspell`, `reflect-spell` and `conceal-spell`, for the wizard to copy with ids ending `-wizard`. Spirit Familiar carries no bracket (no other class has that name) but its id ends `-witch`.
- **Wizard.** Every wizard feat is text except two. Archwizard's Might sets the 10th-rank slot count to 2, and Spellbook Prodigy grants the Magical Shorthand skill feat as that feat's own entry (a granted entry carries no prerequisites). The thesis improved familiar attunement grants the Familiar feat as its own entry, so the class step shows it as held and it is written once. Two thesis and school grants stay text: Unified Magical Theory's extra 1st-level class feat (the sheet's class feat slots follow the level only, the same gap as Natural Ambition, and a slot has no level of its own) and Experimental Spellshaping's 1st-level spellshape feat (not modelled in 0.3.0: wizards have no class feat slot at 1st level, so the player adds the chosen 1st-level spellshape feat by hand from the Features list). Linked Focus reads `wizard_school`: it is offered for any school with a curriculum, never unified magical theory. No wizard feat reads `wizard_thesis` (Reprepare Spell only mentions spell substitution). Prerequisites that name another feat are enforced (three new feat flags): Counterspell for Reflect Spell and Clever Counterspell, with Quick Recognition (a skill feat) for the latter, and Familiar for Enhanced Familiar (the improved familiar attunement thesis sets the Familiar flag too); trained Arcana for Spellbook Prodigy and expert Deception for Convincing Illusion. Arcane bond and archwizard's spellcraft come with the class, so those prerequisites stay text. Advanced School Spell is one option per school, offered for the wizard's own school; it writes that school's advanced spell and adds a Focus Point (up to the pool of 3); Linked Focus and Bonded Focus only refill points, and the sheet's Refocus rest gives back 1, so refill by hand. Text only: the school and bonded-item mechanics (Drain Bonded Item uses, Bond Conservation, Superior Bond), Spell Mastery's four chosen spells and extra slots, Spell Combination's combination slots, Split Slot and Infinite Possibilities (what is prepared), Scroll Adept's temporary scrolls, Reprepare Spell, and the level-scaled damage and ranks of the spellshapes. Reach Spell, Widen Spell, Cantrip Expansion, Enhanced Familiar, Steady Spellcasting, Overwhelming Energy, Quickened Casting, Effortless Concentration, Counterspell, Conceal Spell and Reflect Spell are copies of the bard's, druid's and witch's entries with identical text, ids ending `-wizard`. Knowledge is Power carries no bracket (no other class has that name) but its id ends `-wizard`. Overwhelming Energy's text was reworded in the druid entry and the wizard copy alike.

### Background feats

A background grants its skill feat as the feat's own catalog entry, so the feat's row is the one the sheet gets and
the skill feat step treats it as held. All forty of the book's backgrounds name a feat in the catalog, so none keeps an inline text row.

- **A granted entry brings its row and nothing else.** It sets no `feat_<id>` flag and carries no later steps, so the
  background sets the flag where the sheet reads one (Emissary's Multilingual, Street Urchin's Pickpocket) and Emissary has its own later steps: the Multilingual languages at master and
  legendary Society, taken by the **Background feat by level** step, as Angelkin's are.
- **Options the book names are granted outright.** Farmhand is Assurance (Athletics), Nomad is Assurance
  (Survival) and Miner is Terrain Expertise (Underground).
- **Options the player picks are chosen at the Background feat step.** It is a step of the feats catalog shown
  only to the backgrounds that pick, offering only the entries that list that background. Artisan, Artist and
  Tinker pick a craft of Specialty Crafting. Scholar picks Assurance in Arcana, Nature, Occultism or Religion, and
  Raised by Belief in any skill (the skill the patron favors, which the sheet cannot read). Martial Disciple picks
  Cat Fall or Quick Jump. A pick is offered only while the character is trained in its skill. A picked entry
  applies its own flag, so a Scholar's Assurance (Arcana) unlocks Automatic Knowledge and a Martial Disciple's Cat
  Fall counts for Leshy Glide.
- **The pick is not tied to the skill chosen at the background.** The book gives a Scholar Assurance in the skill
  they chose, and a Martial Disciple the feat that matches the skill they chose. The sheet only knows a skill
  is trained from any source, so a Scholar trained in two of the four skills is offered Assurance in either, and a
  Martial Disciple trained in both Acrobatics and Athletics is offered both feats. The same goes for Raised by Belief
  and the patron's skill, and the player keeps to the book's skill. Listing the four skills for Scholar and offering only a skill the character trains
  narrows it, but no further.
