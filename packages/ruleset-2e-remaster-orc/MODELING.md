# 2e Remaster (ORC): how each rule is modelled

This file sorts the package's rules into three groups:

- **Enforced**: the Engine rolls, counts or applies the rule from the sheet.
- **Game Master text for now**: the rule is written in the Game Master's guidance or on a catalog
  entry, and the Game Master applies it in the story.
- **Waiting on an Engine feature**: the Engine has no way to hold the rule yet. Nothing in this
  package pretends to play it.

Fights have a section of their own, [Combat](#combat): what the Engine runs in a fight, then its
known limits.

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
- Dying, wounded and doomed are tracks. The Engine moves dying and wounded itself as a character is hurt
  and healed, in a fight and out of one. See [Dying](#dying).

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

- **Feats with mechanics.** Some feats change the sheet: 228 entries set a flag or a value a
  derived value reads (Fleet's Speed, Toughness's hit points, a class feat another feat needs), 50 train a skill, save or Perception,
  17 add the entries a feat's later steps write or a feat grants (Multilingual's languages, Canny Acumen's master rank, Spellbook Prodigy's feat),
  and 92 write spells: 73 the focus spells they give and 19 an innate spell (see Spells and Focus spells).
  Shield Block, Reactive Shield and Nimble Dodge act in a fight (see
  [Class features and feats in a fight](#class-features-and-feats-in-a-fight)).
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
  of the character's tradition: arcane for a wizard, divine for a cleric, primal for a druid, and the
  patron's tradition for a witch, so a new patron changes what is offered. A bard, who casts spontaneously,
  picks occult cantrips and spells at the **Spell repertoire** step instead. It offers the same as the Spells
  step would and writes each row with **Prepared** ticked, since a bard can cast any spell it knows. A
  prepared caster's rows come in unticked: mark the day's spells at the **Prepared spells** step (see How
  prepared casting works). A spell is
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
  - a bard's muse writes counter performance, courageous anthem and its muse spell. The muse spell (sure
    strike, soothe, phantasmal minion or fear) comes in with **Prepared** unticked: the Engine writes a
    granted row as the catalog has it, and only a step's own picks take the Repertoire step's tick. Mark it
    at the bard's **Prepared spells** step so a fight offers it;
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

  **Fight mechanics.** A spell's row is text. A spell that casts in a fight carries its numbers on its
  catalog entry, and the fight reads them through the row's reference (see
  [Spells in a fight](#spells-in-a-fight)).

## Game Master text for now

The Engine's sheet, rest and check formats cannot hold these rules yet. Each is written as Game
Master guidance in `ruleset.json` or as text on a catalog entry.

- **Hit points from a night's rest.** A rest step restores a fixed amount or a share of the
  maximum, never a value from the sheet. The sheet works out the amount as **Night's rest
  healing**, and the Game Master restores that number.
- **Recovery checks outside a fight, and other flat checks.** A fight rolls the recovery checks. In the
  story the Game Master asks for a plain d20 roll and holds it against the recovery DC the sheet shows.
- **Wounded ending.** Wounded ends with Treat Wounds, or at full hit points after 10 minutes of
  rest. No rest step clears it, and the Game Master text says when to set it to 0.
- **Hero points.** Rerolling a check is Game Master text. The Engine spends every point itself when
  dying would kill, and nothing asks the player first.
- **Lore checks.** A Lore row is not rolled as a check. The Game Master calls the closest skill at
  an easier DC instead.
- **Trained-only skill actions.** The Game Master text says an untrained character cannot try them.
  The sheet does not mark which actions they are.
- **Focus pool size and extra slots.** The focus pool starts at its 1st-level size and grows only through feats marked for it (see Class feats), up to 3. A wizard's
  curriculum slot and a cleric's divine font are text on the class.
- **Ranks a class gets in part.** An increase for one weapon group only is a feature row, and the rank
  on the sheet stays as it was. A ranger's rank in spell attacks and DCs is trained from 1st level, expert
  from 9th and master from 17th, whether or not it has warden spells; it shows and counts only once
  Initiate Warden sets the spellcasting attribute to Wisdom.
- **Weapon and armor ranks.** Each increase adds a row to the **Weapon and armor training** list.
  The earlier row stays, and the highest rank listed applies. The armor rank and the four weapon ranks
  Armor Class and Strikes read are sheet fields the same increases set.
- **Class features and feats.** Features are text rows on the **Features** list. A few of them act in a
  fight: see [Class features and feats in a fight](#class-features-and-feats-in-a-fight).
- **Spell effects.** A spell's effect, heightening, duration and save are text on its row. The Game
  Master's sheet summary lists the spells by kind and rank, and the row holds the text. Outside a fight,
  and for a spell that doesn't cast in one, the Game Master applies that text.

## Combat

A fight follows the `combat` block in `ruleset.json`. The first list below is what the Engine runs.
Class features and feats come next, then spells: what casts, how prepared casting works, and what each
spell leaves out. The last list is what the fight leaves out or runs differently, for the Game Master to handle. The Game
Master's text in `ruleset.json` spells out the conditions, contests and opponents among them.

### Enforced in a fight

- **The turn.** Everyone gets three actions and one reaction a turn, and the reaction comes back
  when their own turn starts. Walking up to the Speed costs one action. **Ready** costs two actions
  and keeps one single action to spend as the reaction before the next turn. A readied attack keeps
  the multiple attack penalty from when it was readied.
- **Initiative** is a d20 plus the Perception modifier.
- **Strikes.** Every weapon is a Strike, except the heavy crossbow, the shield boss and the shield
  spikes. The roll is a d20 plus an attribute modifier plus the proficiency bonus for the weapon's
  category (simple, martial or advanced), against Armor Class. The unarmed rank is on the sheet for a
  fist Strike to read later:
  - a melee weapon adds Strength, a finesse melee weapon the better of Strength and Dexterity, and a
    ranged weapon Dexterity;
  - damage is the weapon's die, plus Strength for melee and thrown weapons, plus weapon
    specialization (2, 3 or 4 at expert, master or legendary, twice that with greater weapon
    specialization);
  - a reach weapon reaches 10 feet, and a ranged weapon shoots out to its first range increment;
  - a reload 1 weapon spends an action to load before it shoots again, and the blowgun deals 1.
- **Four results.** A Strike reads its margin over Armor Class the way a check does: 10 or more over
  is a critical hit, and a natural 20 or 1 moves the result one step. A critical hit doubles the
  whole damage.
- **The multiple attack penalty.** The second attack in a turn takes -5 and every later one -10, or
  -4 and -8 with an agile weapon. Grapple, Shove and Trip count as attacks.
- **Weapon ranks.** The sheet holds a rank for unarmed, simple, martial and advanced weapons. The
  class sets them and its advancement raises them. Weapon Proficiency makes martial weapons trained,
  and expert from 11th level.
- **Conditions.** Sixteen conditions change a fight's numbers: off-guard, frightened, sickened,
  clumsy, enfeebled, stupefied, drained, fatigued, prone, immobilized, grabbed, restrained,
  unconscious, paralyzed, slowed and fleeing.
  - A condition with a value changes numbers by that value: frightened 2 is -2.
  - Each penalty is a status or circumstance penalty, and of two penalties of one kind only the
    worse counts. Frightened 2 and sickened 1 together are -2.
  - Clumsy lowers AC, Reflex, and Strikes and checks rolled with Dexterity. Enfeebled lowers Strikes
    and checks rolled with Strength, and the Strength damage of a Strike rolled with Strength.
  - Frightened drops by 1 at the end of each of its holder's turns. A prone character spends an
    action to stand before walking. Restrained blocks Strikes. Slowed takes actions off the turn.
    An unconscious character stays prone after waking.
- **Contests.** Grapple, Shove, Trip, Escape and Demoralize roll against the target's own DC, 10 plus
  its modifier, with four results. The target's conditions count in that DC.
  - Grapple, Shove and Trip roll Athletics: Grapple and Shove against the Fortitude DC, Trip against
    the Reflex DC. A Grapple grabs, or also restrains on a critical success. A Shove pushes 5 feet,
    or 10 on a critical success. A Trip knocks the target prone, and adds 1d6 bludgeoning on a
    critical success. A critical failure on any of the three leaves the attacker prone.
  - Escape rolls the better of Athletics and Acrobatics against the Athletics DC, and ends grabbed
    and restrained.
  - Demoralize rolls Intimidation against the Will DC within 30 feet, and frightens 1, or 2 on a
    critical success.
- **Shields and class features.** Raise a Shield, Shield Block, Reactive Shield, Reactive Strike, Hunt
  Prey, the Precision edge, Nimble Dodge and Courageous Anthem. See
  [Class features and feats in a fight](#class-features-and-feats-in-a-fight).
- **Damage types.** Bludgeoning, piercing and slashing; acid, cold, electricity, fire, force, sonic,
  vitality and void; and mental, poison, spirit and bleed. The Engine drops any other type from an
  invented opponent.
- **Invented opponents.** The Engine holds an opponent the Game Master invents to its level's numbers
  from the creature-building tables, for levels -1 to 24:
  - Hit Points between the low and high columns;
  - AC, Strike bonus and save DCs at most 2 over the high AC, high Strike attack bonus and high
    spell DC columns, and contest checks at most 2 over the high Strike attack bonus;
  - its heaviest action's average damage at most the Extreme column.
- **Spells.** Cantrips, focus spells and the spells ticked **Prepared** cast with the sheet's spell
  attack and spell DC, from slots or Focus Points. See [Spells in a fight](#spells-in-a-fight).
- **0 Hit Points.** A character at 0 Hit Points is dying, and healing that lifts them above 0 brings them
  back in. See [Dying](#dying). An opponent, or a party member with no sheet, is
  out of the fight at 0.

### Dying

This is what a fight runs. Outside one, the Game Master's damage and healing also move dying and wounded, and
hero points are spent the same way. What the Game Master does by hand there is in
[Known limits in a fight](#known-limits-in-a-fight), under dying and hero points.

- **Dropping.** A character at 0 Hit Points falls unconscious at dying 1, or 2 from a critical hit or a
  critically failed save, plus their wounded value. Their turn moves to just before the one that dropped
  them.
- **Recovery checks.** At the start of each turn a dying character rolls a d20 against 10 plus their dying
  value. A success takes dying down 1 and a critical success 2, a failure puts it up 1 and a critical
  failure 2.
- **Getting hurt.** Damage to a dying character puts dying up 1, or 2 from a critical hit or a critically
  failed save.
- **Coming back.** At dying 0 the character is stable and their wounded value goes up 1. Healing a
  dying character above 0 Hit Points ends dying, puts wounded up 1 and wakes them.
- **Death.** Dying 4 kills, and doomed lowers that by its value. The sheet shows the limit and the recovery
  DC, as in "Dying 2 of 4 (recovery DC 12)".
- **Feats.** Each works from its row on the Features list, so on an older sheet as well:
  - Diehard makes it dying 5. A hold-scarred orc and a nephilim with Grimspawn have it too;
  - the DC's 10 becomes 9 with Toughness, Mountain's Stoutness or Defy Death, 8 with Defy Death and
    Toughness, and 6 with Mountain's Stoutness and Toughness. With all three the lowest counts. Toughness
    and Mountain's Stoutness read the mark the builder sets, as their Hit Points do.
- **Hero points.** When dying would kill a character with any hero points, the Engine spends them all: the
  character is stable at 0 Hit Points and wounded stays as it was.
- **Administer First Aid.** Two actions, on a dying ally next to you, for anyone carrying a healer's toolkit.
  It rolls Medicine against 5 over the ally's recovery DC. A success makes them stable, and a critical
  failure puts dying up 1. The expanded toolkit adds its +1.
- **Stabilize** makes a dying ally within 30 feet stable. **Rebuke Death** heals without raising wounded.

### Class features and feats in a fight

The fight reads these from the character's Features rows, and Raise a Shield from the shield in hand. An
opponent the Game Master invents gets none of them.

- **Raise a Shield** costs one action for anyone holding a shield, trained or not. It gives +2 to Armor
  Class, or +1 with a buckler, until the start of the holder's next turn. Left to the Game Master:
  - a shield lost in the middle of a fight. A lost shield protects nobody, but no fight action puts one
    away, so the fight goes on counting its bonus until the holder's next turn. If the story takes the
    shield, the Game Master leaves that bonus out, Reactive Shield's too;
  - a shield raised outside a fight, from the item's **Use** button. No turns pass there, so it stays raised
    on the sheet until it is put away, and a fight begins with it up. Raising it again in the fight gives it
    the usual one round;
  - a tower shield gives +2. The +4 it gives with Take Cover is text.
- **Shield Block** is a reaction, offered when a blow hits a character whose shield is raised. Bludgeoning,
  piercing and slashing damage drops by the shield's Hardness. The guided builder gives the feat to a
  fighter, a druid and a warpriest, and anyone else can take it as a general feat. On a sheet filled in by
  hand, add it from the **Features** list's own picker. Left to the Game Master:
  - the shield's own damage, and when it breaks, since a fight doesn't track a shield's Hit Points;
  - two different shields in hand: the fight uses the better Hardness of the two, whichever is raised;
  - the reaction is also offered against fire and other damage it can't reduce. Using it there spends the
    reaction for nothing;
  - an opponent's attack written with no damage type isn't reduced, so every attack needs a type.
- **Reactive Shield** (fighter feat) is a reaction to a melee hit. The shield goes up in time for its bonus
  to count, which can turn the hit into a miss. A buckler has its own version, for its +1.
  - It is also offered to a fighter whose shield is already up. Using it there does nothing and spends the
    reaction.
- **Reactive Strike** (fighter) is a melee Strike, with no multiple attack penalty, when an opponent moves
  out of the fighter's reach. It shares the round's one reaction with Shield Block and the others. Left to
  the Game Master:
  - the other triggers: a manipulate action, a ranged attack, and movement that stays within reach or
    starts by standing up;
  - disrupting a manipulate action on a critical hit;
  - a fighter with no melee weapon in hand gets none, since a fight has no fist Strike;
  - a **Turn-Based** fight has no reach to leave, so the fight offers none there;
  - an opponent's own Reactive Strike.
- **Hunt Prey** (ranger) costs one action and marks one opponent until the fight ends. Each ranger has their
  own prey, and two can hunt the same one. A new prey ends that ranger's old mark and nobody else's. A marked
  opponent may show as "Hunted 1"; the number means nothing. A ranger the computer plays never chooses Hunt
  Prey, so it gets no Precision dice. Left to the Game Master:
  - the bonuses to Seek and Track the prey;
  - whether the ranger can see or hear the prey: the fight offers any opponent;
  - the other prey that Double Prey and Triple Threat allow: the fight keeps only the newest mark.
- **The Precision edge** (ranger) adds 1d8 to the first hit on the prey on each of the ranger's own turns,
  2d8 from 11th level and 3d8 from 19th. Left to the Game Master:
  - any attack roll that hits counts, a spell attack included, and a critical hit doubles the extra dice with
    the rest, as in 2e. Damage from a save gets no extra dice and doesn't use them up;
  - a hit on another creature's turn, such as a readied Strike, adds nothing and doesn't use up the next
    turn's extra dice;
  - the later hits: 1d8 on the second hit from 17th level, and from 19th 2d8 on the second and 1d8 on the
    third;
  - a creature with no vital organs or weak points, which takes no extra damage in 2e. The fight adds the
    dice anyway.
- **Nimble Dodge** (rogue feat) is a reaction before an attack roll, melee or ranged, by an attacker the
  rogue sees: +2 to Armor Class against that attack. A save isn't an attack, so it isn't offered there.
  The Game Master checks that the rogue isn't encumbered.
  - It adds nothing beside a raised shield of +2, since circumstance bonuses don't add together. Using it
    there still spends the reaction.
- **Courageous Anthem** (bard) is a spell, so its limits are with the [spells](#spells-in-a-fight).

Every other class feature and class feat is text in a fight. These are the ones most asked for, and why:

- **Sneak Attack.** The Engine can't yet add damage that needs both an off-guard target and the right kind
  of weapon. It doesn't run flanking either, the usual way to make a target off-guard.
- **Twin Takedown, Hunted Shot and Double Slice.** The Engine can't yet grant two Strikes for the cost of
  one activity: the granted Strikes would spend the turn's own actions.
- **The Flurry edge and Exacting Strike.** The multiple attack penalty is the same for everyone, and every
  attack counts once toward it.
- **The thief's damage.** The Engine can't yet give Dexterity to damage with finesse melee weapons alone.
- **Vicious Swing.** The fight would count it as one attack toward the multiple attack penalty, where 2e
  counts two.
- **Intimidating Strike.** The fight would charge its second action only after a hit, where 2e spends both
  first.
- **The Outwit edge** and the remaining features and feats aren't modelled yet.

### Spells in a fight

A spell casts in a fight when its catalog entry carries fight mechanics: 61 of the 491 spells, 12 cantrips,
30 spells of ranks 1 to 5 and 19 focus spells. The rest stay text, and the Game Master runs them from their
rows. The row on the sheet keeps only the name, rank, kind, **Prepared** and the text. The fight looks up the
spell's numbers in the catalog by the row's reference when it starts, so a spellbook full of spells that
fight is no bigger than one of spells that don't.

- **Rolls.** A spell attack is the d20 plus the sheet's spell attack modifier against Armor Class, with the
  four results and the multiple attack penalty a Strike has: cast after a Strike, it takes -5. A save rolls
  against the sheet's spell DC, and a basic save deals none, half, full or double damage. A ranger's warden
  spells read Wisdom for both, since Initiate Warden sets the spellcasting attribute to Wisdom.
- **Costs.** A spell costs a slot of its rank, or of any higher rank the caster has left, and its actions.
  A spell with heightening by steps grows by each rank paid above its own: Fireball from a 5th-rank slot
  deals 10d6. A cantrip costs no slot, and it and a focus spell heighten to half the level, rounded up. A
  focus spell costs a Focus Point, and an empty pool refuses it.
- **Versions by actions.** A spell cast with 1 to 3 actions is offered once for each count the fight can
  run, as Force Barrage (1 action), (2 actions) and (3 actions). Heal and Harm are also offered once for
  each kind of target: Heal's healing version reaches the living, and its other version deals vitality
  damage to the undead.
- **Temporary Hit Points** from a spell, such as False Vitality's, sit on top of the hit point pool. What
  is left when the fight ends stays on the sheet, for the next fight too. Nothing takes it off when the
  spell's 8 hours are up, a rest included, so the Game Master does.
- **Areas.** On the **Tactical** board a burst, cone, line or emanation reaches whoever is in it. A
  **Turn-Based** fight has no board, so the spell takes as many targets as its area is written to hold.
- **Not cast yet.** Spells of ranks 6 to 10, rituals, summons and counteracting stay text.
- **Opponents never cast.** The Spells list is closed to opponents the Game Master invents
  (`invented: false`). A spell named in an invented opponent's sheet or attacks is dropped, and the
  fight says so. A boss is no exception.

**How prepared casting works**

- A 2e prepared caster puts one spell in each slot at its daily preparations and casts only what it put
  there. The Engine can't prepare a spell into a given slot yet, so this package casts the way a 5e caster
  does: a wizard, cleric, druid or witch marks the day's spells and casts any of them from any slot of its
  rank or higher, while slots last.
- The builder's **Prepared spells** step, after the spell steps, offers the spells on the Spells list that
  a step or a grant wrote and ticks **Prepared** on each one marked. A prepared caster marks up to its spell
  slots in all, counted across ranks: a 1st-level wizard with two slots marks two spells, of any rank it
  casts. The step counts no slot of a given rank and marks a spell once, so the Game Master holds the player
  to a spell per slot of its rank, and to a spell prepared twice. The count leaves out a wizard's
  curriculum slot and a cleric's divine font, which stay text, as they are in the slot pools. Reopening the
  builder keeps the marks.
- In play, the player ticks or clears **Prepared** on the Spells list, with no limit, or the Game Master
  prepares a spell with the sheet's prepare command, which never goes past the step's count.
- Cantrips are offered whether ticked or not. Focus spells come in ticked. Neither is offered at the
  Prepared spells step.
- A bard's Spell repertoire step writes each spell it picks ticked, since a bard can cast any spell it
  knows, and marks it as a repertoire pick. A bard has its own **Prepared spells** step, which offers only
  the spells a grant wrote, such as its muse spell (see Focus spells above) or a spell a feat grants, and
  lets the bard mark every one.
- A spell a feat or patron grants, such as an ancestry feat's innate spell, a lesson's spell or a witch
  familiar's spell, comes in unticked: an Engine grant writes the row as the catalog has it, and can't set
  **Prepared** yet. The Prepared spells step marks it. A character with no spell slots gets no such step,
  and couldn't cast that spell in a fight anyway. A spell added from the Spells list's picker comes in
  unticked too, and the step marks it when the builder reopens.
- An innate spell is the same row as the spell cast from a slot, so a fight charges it a slot of its rank
  like any other spell. The Game Master runs an innate spell's daily cast from its text.

**Heightening, actions and sustaining**

- In a fight, heightening that adds targets or area at a set rank is the Game Master's: a spell with it
  (Fear's five targets at 3rd, Slow's ten at 6th) casts at its base effect from any slot. The Engine charges
  a version of a spell by its own catalog entry, so a Fear (3rd) version would cast from a 1st-rank slot. The
  Engine can't price a version by its rank yet.
- Force Bolt's heightening adds 1d4 every 2 ranks. The +1 that comes with each 1d4 is the Game Master's,
  because the fight can only grow a focus spell or cantrip by its own dice so far.
- Thunderstrike casts at its base damage from any slot: the fight would add each rank's 1d12 to its sonic
  damage as well, since the Engine can't yet grow an extra damage part by dice of its own. Its heightening,
  and its save penalty and clumsy against a metal target, are the Game Master's.
- Heal and Harm are cast with 1 or 2 actions in a fight. The 3-action version, which reaches every living
  and undead creature in the emanation (the caster too, if they choose), is the Game Master's. One cast
  would have to heal one kind and harm the other, and the Engine can't yet cast one version at two kinds.
- Force Barrage rolls and resists each shard on its own; 2e adds the shards that hit one creature together
  before bonuses, penalties, resistances and weaknesses. The Game Master adjusts a resisted total.
- Blazing Bolt's rays all take the same multiple attack penalty, as in 2e, but the fight counts the cast
  as one attack where 2e counts each ray. The Game Master raises the penalty on the caster's later attacks.
- One hex a turn is the Game Master's: the fight doesn't stop a witch casting two in one turn.
- A sustained spell (Laughing Fit) is offered again as a one-action Sustain while the condition it put on
  lasts. Each casting is kept up on its own, so a caster can keep two going at an action each, as in 2e.
  Laughing Fit's lost reactions are the Game Master's. Its critical failure puts on prone and paralyzed for
  1 round, for a target that can't act, then slowed 1 while the caster sustains.

**Riders left out, by cause**

Each spell below casts in a fight with its main effect. The part named is left out, and the Game Master
applies it.

- _Persistent damage_, which the Engine can't run yet: an amount the spell sets, ended by a flat check
  with no modifier, and not stacking with persistent damage of its type:
  - Caustic Blast's, Gouging Claw's, Ignition's, Savor the Sting's, Acid Grip's and Divine Immolation's
    persistent damage is the Game Master's, as all persistent damage is. So is Grim Tendrils' bleed, and the
    bleed its heightening adds, and the persistent damage Divine Immolation doubles on a critical failure and
    adds when heightened.
  - Soothing Mist's end to one persistent damage on a living target, and its persistent vitality damage on
    an undead one, are the Game Master's.
- _Resistance and weakness_, which 2e writes as a flat amount. A creature's `resist` and weakness lists
  halve or double damage and can't take a flat amount yet. No spell here gives either. The Game Master
  gives an invented opponent none and applies a resistance or weakness to the damage by hand.
  Frostbite's weakness and Impaling Spike's cold iron weakness are below.
- _Creature kinds the fight doesn't name:_
  - The fight's creature types name no holy or unholy creature and no divine caster. Chilling Darkness's
    spirit damage against a holy target and Holy Light's against an unholy one are the Game Master's, and so
    are Crisis of Faith's d8s, its stupefied on a failure and its ban on divine spells against a divine
    caster. Divine Immolation always deals fire: the spirit damage the Game Master picks when it would hurt
    more is theirs. Chilling Darkness's counteracting of magical light along its ray, and Holy Light's of
    magical darkness, are the Game Master's too.
  - A creature that isn't undead but has void healing keeps its own type and takes the void healing tag.
    Vitality Lash then reaches it, vitality healing and void damage don't, and Harm mends it. The sheet has
    no such tag, so the Game Master runs these spells by hand on a character who gains void healing.
  - An opponent with no creature type is reached by no spell that tests for one: Heal and Harm neither mend
    nor hurt it. The Game Master gives every opponent a type.
- _Pushes and ground:_ Hydraulic Push's knockback, Pummeling Rubble's push on a failure, Hydraulic
  Torrent's push and Acid Grip's drag, which moves a target that succeeds too, are the Game Master's. So is
  Howling Blizzard's difficult terrain.
- _Conditions and effects the fight doesn't run:_
  - Daze's stunned 1, Noise Blast's deafened and stunned 1, Moonbeam's dazzled and its damage counting as
    silver, Frostbite's weakness to bludgeoning and Hurtling Stone's push are the Game Master's, as is Fire
    Ray's burning ground.
  - Vision of Death's fleeing on a critical failure is the Game Master's. So is its death at 0 Hit Points:
    the fight counts a target it drops as out until healed above 0, and the Game Master rules it dead, so no
    healing brings it back.
  - Impaling Spike deals only its damage in a fight. Its immobilized, and its off-guard on a critical
    failure, are the Game Master's: 2e lets the target Escape against the spell DC, and the fight's Escape
    ends only grabbed and restrained. So is the cold iron weakness damage while the spike holds it.
  - Scramble Body's slowed ends with its sickened, but retching is the Game Master's and nothing else in a
    fight lowers sickened, so both last the fight. Afterwards the Game Master takes the slowed off when the
    sickened reaches 0.
- _Damage written one way:_
  - Cry of Destruction always rolls d8s. The d12s it rolls once its caster has already damaged an enemy that
    turn are the Game Master's.
  - Gouging Claw always deals slashing and Telekinetic Projectile bludgeoning. A piercing claw, or a thrown
    object that pierces or slashes, is the Game Master's.
  - Ignition is always the ranged attack. The melee version with d6s is the Game Master's.
  - Localized Quake is always the cone. The emanation, and sparing a creature that isn't on solid ground,
    are the Game Master's.
- _Hit Points the fight can't count:_ Vampiric Feast's temporary Hit Points, half the damage its target
  takes, are the Game Master's.
- _Other riders:_ Speed penalties are the Game Master's: Clinging Ice's, Acid Grip's while its
  persistent damage lasts, and Overstuff's while sickened. So are Mariner's Curse's sickened staying at
  1 or more after a failed save until the curse lifts, its end on a success once the sickened is gone,
  its slowed far out on the water, Soothe's bonus to saves against mental effects, Overstuff's easy end
  to sickened on a success, Evil Eye's hold on sickened 1, Waking Nightmare's extra mental damage and
  waking a sleeper paralyzed, Savor the Sting's bonus against its target, Touch of Undeath's halved
  vitality healing, and Touch of Obedience's immunity for an hour.
- _Courageous Anthem:_ the fight gives up to six picked creatures within 60 feet +1 to attack rolls and
  damage. The bard must pick themself among the six, since the fight doesn't add the caster on its own. It
  adds the anthem's damage only to attacks that hit. Left to the Game Master:
  - a spell's damage that has no attack roll, such as Electric Arc's or Force Barrage's: add 1 to it, before
    a save halves or doubles it;
  - the bonus to saves against fear;
  - an ally within 60 feet past the limit of six.

  The anthem is mental, so a mindless ally can't be picked.

**Spells that stay text, by cause**

- These spells stay text, for the Game Master to run, until the package or the Engine can do what
  they need:
  - a reaction: the Engine can cast a catalog entry on its reaction budget, but the package doesn't yet
    give a spell one: Ignite Ambition, Death's Call, Retributive Pain, Community Restoration, Disperse into
    Air, Flame Barrier, Enduring Might, Protector's Sacrifice, Phase Familiar, Energy Absorption, Gentle
    Landing, Blood Vendetta and Breath of Life;
  - a buff for the caster or an ally (a bonus, resistance, form or extra damage), which no fight condition
    gives: Rallying Anthem, Stoke the Heart, Gravity Weapon, Weapon Surge, Healer's
    Blessing, Magic's Vessel, Mystic Beacon, Touch of the Moon, Protector's Sphere, Precious Metals,
    Untamed Shift, Shifting Form, Infuse Vitality, Pest Form, Runic Body, Runic Weapon, Animal Form,
    Enlarge, Ghostly Carrier, Oaken Resilience, Resist Energy, Share Life, Insect Form, Aerial Form,
    Dinosaur Form, Elemental Form, Plant Form, Fire Shield, Flicker, Mountain Resilience, Vapor Form and
    Moon Frenzy;
  - healing that reaches only an animal or an animal companion, a kind the fight's creature types don't
    name: Heal Animal and Heal Companion. Earthbind reaches only a flying creature, which a fight doesn't
    have either;
  - a push the fight can't give as 2e does, since it pushes one distance on any failed save: Pushing Gust,
    which pushes on a success as well, and Gust of Wind, which pushes and deals damage on a critical
    failure only;
  - fast healing, which the Engine runs as a condition that regenerates and the package doesn't yet use:
    Hymn of Healing, Life Boost and Malignant Sustenance, and Spirit Link, which also takes what it gives
    from the caster;
  - a condition set by an attack roll's result, where the fight sets them only by a save: Tangle Vine,
    and Telekinetic Maneuver's Disarm, Reposition, Shove or Trip;
  - an area or wall that lasts, or one moved on later turns: the Engine runs lasting zones and walls, but
    the package doesn't map these yet: Ranger's Bramble, House of Imaginary Walls, Aqueous Orb, Wall of
    Thorns, Wall of Fire, Slither, Toxic Cloud, Wall of Ice, Wall of Stone and Floating Flame;
  - a penalty no fight condition gives: Delusional Pride, Veil of Dreams, Wilding Word, Bane, Ill Omen's
    and Outcast's Curse's worse of two rolls, and Wave of Despair's lost reactions and new save each turn;
  - damage that follows the save's results in a way the fight's saves don't: Phantom Pain, which deals its
    full damage on a success too, and Divine Wrath, which deals full damage, not double, on a critical
    failure;
  - a save its target picks: Shadow Blast, whose target rolls Reflex or Will;
  - an effect picked by a die roll: Creative Splash;
  - an affliction, an illusion or a command: Take its Course, Goblin Pox, Spider Sting and Cleanse
    Affliction; Trickster's Twin, Illusory Creature and Paranoia; Commanding Lash and Command;
  - counteracting: Sound Body and Planar Tether;
  - healing or damage that comes later, when something else happens: Cornucopia, Nature's Bounty, Vibrant
    Thorns, Needle of Vengeance, Vital Luminance and Vital Beacon, which takes a minute to cast and heals
    whoever lays hands on its caster;
  - damage again on each Sustain, or by stages: Malicious Shadow, Personal Blizzard, Curse of Death,
    Spiritual Armament, Invoke Spirits and Spiritual Guardian;
  - a weapon's own damage: Hand of the Apprentice's thrown weapon and Weapon Storm's copies;
  - the incapacitation trait, which the Engine can't run yet: Dreamer's
    Call, Shared Nightmare, Charming Touch, Charming Push, Charm, Dizzying Colors, Sleep, Calm, Blindness,
    Paralyze, Suggestion, Banishment, Subconscious Suggestion and Synaptic Pulse;
  - fascinated, confused, dazzled, blinded, concealed and deafened, which the fight doesn't run:
    Captivating Adoration, Appearance of Wealth, Dazzling Flash, Shroud of Night, Revealing Light,
    Deafness, Enthrall, Hypnotize and Confusion.
- One with Plants and Shatter, which harms only an unattended object, do nothing a fight uses, so they stay
  text. Nor do Mind Reading, One with Stone, Ring of Truth, Safe Passage, Rewrite Memory and Control Water.
  Mending, Marvelous Mount, Nightmare and Talking Corpse take 10 minutes to cast, and Mind Probe and
  Scouting Eye a minute, so no fight casts them.

### Known limits in a fight

**The turn and the board**

- Initiative always rolls Perception, never Stealth or another skill the Game Master calls for. A tie
  goes to the higher modifier, then to the order of setup, and not to the adversary first.
- A readied action fires only when an opponent comes into reach or is seen using something. Any
  other trigger the player names is the Game Master's.
- Moving away draws an attack only from a fighter, whose Reactive Strike it is. 2e has no general attack
  when someone moves away. The fight has no Step, so a 5-foot move out of reach draws the Strike too,
  where a 2e Step wouldn't.
- Hide is not offered. The Engine's hidden is unseen and untargetable, closer to 2e's undetected,
  where 2e's hidden only adds a DC 11 flat check; and 2e's Hide needs cover or concealment. Hide,
  Sneak and Seek stay narrated.
- No flanking. Off-guard from two allies on opposite sides of a target is the Game Master's.
- No cover. The +2 or +4 circumstance bonus to AC, Reflex and Stealth is the Game Master's.
- Shots past the first range increment are not offered, so no shot takes the -2 per increment.
- Immobilized stops walking but not Stand, Step or Crawl, which 2e forbids with every move action.
  The Game Master enforces it.

**Strikes**

- A thrown melee weapon (club, dagger, filcher's fork, hatchet, light hammer, spear, starknife and
  trident) is only swung. The Engine throws with the swing's attributes, and 2e throws with Dexterity
  alone, even for a finesse weapon.
- A thrown ranged weapon (bola, dart, javelin and shuriken) never leaves the hand in the Engine. It
  can be thrown every action, and drawing the next costs nothing.
- There is no fist (unarmed Strike) in a fight yet.
- The heavy crossbow has no Strike: its reload is two actions, and the Engine's reload is one.
- The shield boss and shield spikes have no Strike, and Shield Bash isn't offered.
- Ammunition is not spent or required: a bow shoots without arrows. A reload 1 weapon still spends
  an action to load.
- Two-Hand weapons deal their one-handed die. The Engine's larger die would apply whenever a hand is
  free, with no action to change grip, so Two-Hand is text.
- These weapon traits are text: Backstabber, Backswing, Deadly, Disarm, Fatal, Forceful, Free-Hand,
  Jousting, Monk, Nonlethal, Parry, Propulsive, Ranged Trip, Shove, Sweep, Trip, Twin, Two-Hand,
  Versatile B/P/S and Volley. Deadly can't be a die added on a critical only, because the Engine
  doubles such dice too.
- Weapon familiarity and other feats that treat a weapon as another category don't change its
  Strike: it reads its own category's rank.
- **The fighter's weapon group.** Weapon mastery (master with one group at 5th level) and the
  legendary group at 13th level are text, so the fighter's Strikes with that group read one rank low,
  2 less, from 5th to 12th level and from 13th to 18th. Weapon specialization reads that rank too, so
  the group's damage is 1 low from 7th to 14th level (2 for 3, then 3 for 4) and 2 low from 15th to
  18th (6 for 8).
- **A favored weapon.** Its Strike uses its category's rank. A cleric's martial favored weapon is
  untrained until the doctrine trains martial weapons (a warpriest at 3rd level), and a cloistered
  cleric's stays untrained.
- Enfeebled does not lower the Strength damage of a Strike rolled with Dexterity (a finesse weapon
  with Dexterity, or a thrown weapon). The Game Master applies it.
- A finesse Strike picks Strength or Dexterity by the sheet's modifiers, before conditions. With
  clumsy, Dexterity can be picked when Strength would now be higher; the Game Master rolls it with
  Strength instead.
- Encumbered (clumsy 1 and 10 feet off Speed from Bulk) is not run. The Game Master applies it.

**Conditions**

- Confused, controlled and stunned are not fight conditions.
- Persistent damage, blinded, dazzled and quickened are the Game Master's. Blinded and dazzled need
  flat checks the Engine lacks, and quickened's extra action depends on its source.
- Drained: only the Fortitude penalty is run. The lost Hit Points, the lower maximum and the drop of
  1 for each night's rest are the Game Master's.
- Sickened: the penalty is run. The ban on eating and drinking and the retching action are the Game
  Master's.
- Stupefied: the Will and Intelligence, Wisdom and Charisma check penalties are run. The penalties to
  spell attacks and spell DCs, and the flat check to keep a spell, are the Game Master's.
- Grabbed: the DC 5 flat check on manipulate actions is the Game Master's.
- Restrained blocks Strikes and the contests that count as attacks, and leaves other manipulate
  actions open, though 2e forbids those too. After a critical Grapple the sheet shows grabbed and
  restrained both, where 2e says restrained replaces grabbed.
- Immobilized: a check to resist being moved is text, and a fight's push ignores immobilized.
- Prone: Crawl, and Take Cover's +4 against ranged attacks, are the Game Master's.
- Unconscious: being blinded and dropping held items are not run, and waking from noise or a shake is
  the Game Master's.
- Paralyzed blocks everything, Recall Knowledge and other mental actions too.
- Fatigued: the ban on exploration activities and the cure by a night's rest are the Game Master's.
- Fleeing: only moving away is offered. Escape is not, and other ways out, such as opening a door,
  are the Game Master's. A fleeing character who is also grabbed or restrained can do nothing until one of
  them ends.
- Frightened, sickened, clumsy, enfeebled, stupefied and drained stop at 4, and slowed at 3.

**Contests**

- Grapple, Shove and Trip need a free hand and a target no more than one size larger. The Engine
  checks neither, so both are Game Master text.
- A grab lasts until the end of the target's next turn, not the end of the grappler's next turn. It
  doesn't end when the grappler moves away.
- A Grapple's critical failure always leaves the grappler prone: the target's choice to grab the
  grappler instead is text. A Grapple that fails or critically fails against a creature already held
  doesn't end its grabbed or restrained in the fight, and the Game Master can't take them off: a fight
  overwrites a change to the sheet at its next step. The hold stays until it runs out or the target
  Escapes.
- Shove pushes exactly 5 feet, or 10, where 2e lets the shover push up to that far. The shover can't
  follow, and in a fight with no board Shove moves nobody.
- Escape:
  - the fight neither applies the multiple attack penalty to it nor counts it toward the penalty, where
    2e does both; the Game Master accounts for it. It isn't a strike, so a restrained character can
    still use it;
  - it may be aimed at any adjacent enemy's Athletics DC, not only the grappler's;
  - it picks Athletics or Acrobatics by the sheet's modifiers, before conditions, so with clumsy it
    can roll Acrobatics when Athletics would now be higher;
  - it ends grabbed and restrained from every source;
  - it isn't offered while fleeing;
  - there is no unarmed attack modifier option, no 5-foot Stride on a critical success, and no
    lockout on a critical failure.
- Demoralize: the -4 for not sharing a language and the 10-minute immunity are text.
- Disarm and Feint are not run. The Game Master's text has both in full.
- Reposition and Create a Diversion are not offered. Reposition needs a chosen square, and Create a
  Diversion needs the hidden condition this block leaves out.

**Opponents**

- Each level's damage band runs from the moderate to the Extreme Strike Damage column. The Engine
  holds an invented opponent's heaviest action, or the summed steps of a written sequence, to the
  Extreme value, averaged as if every hit lands. Write an invented opponent's Strikes as separate
  one-action actions and never as a `sequence`: a sequence is summed and cut down to the size of one
  Strike.
- An opponent the Engine builds from a level alone Strikes for a flat floor((low+high)/2) each action.
  At level 10 that is 27.
- The Engine does not hold an invented opponent's saves to its level, so the Game Master gives it
  saves near its level's. Grapple, Shove, Trip and Demoralize roll against them. One that can grab or
  restrain needs an Athletics modifier as well, since Escape rolls against its Athletics DC.
- There is no bestiary and no encounter budget. The Game Master picks each opponent's level, and XP
  by level difference is not run.
- `wildLevels` (1 to 20) is declared for the world map's random encounters, which the Engine does not
  run yet.

**Dying and hero points**

- Outside a fight the Game Master rolls the recovery checks and First Aid, and applies Stabilize and Rebuke
  Death. The rules text gives the commands for each.
- Outside a fight the Engine counts a critical hit or a critically failed save as an ordinary one, so the Game
  Master sets dying to the higher value.
- Massive damage is the Game Master's: one blow of at least double a character's maximum Hit Points kills
  outright in 2e, and here they drop as usual.
- A nonlethal blow should leave a character unconscious without dying. Here it starts dying like any other.
- The Engine spends hero points only when dying would kill, and never asks. Spending them earlier, at the
  start of a turn, is the Game Master's. So is a reroll.
- Orc Ferocity, Bounce Back, Deathward Ode and Breath of Life are the Game Master's.
- A fight overwrites a change to the sheet at its next step, so for anything above that comes up in a fight,
  the Game Master sets the result once the fight ends.
- A dead character comes back only when one reply sets dying to 0 and restores Hit Points. To undo a death and
  leave the character down, as Deathward Ode or a nonlethal blow would, the Game Master writes these in one
  reply: dying to 0, heal 1, wounded to 0, 1 damage, dying to the value the rule gives, wounded back.
- Deathward Ode on a drop that would kill, from wounded 3 or more: wounded to 0, the damage, dying to one below
  the limit, wounded back.
- A nonlethal drop at doomed 3 or more still kills, or spends hero points, because dying 1 is already the limit.
- When a stable character at 0 Hit Points wakes on their own is the Game Master's.
- First Aid asks only that the toolkit is carried. A free hand, and wearing or holding the toolkit, are the
  Game Master's. So is First Aid to stop bleeding.
- The fight is lost once nobody in the party is standing, even with somebody still dying, and the Game
  Master carries on from there.
- A party member the Engine plays doesn't choose First Aid on their own.

**Sheets made before 0.9.0**

- Heal a character at 0 Hit Points and dying 0 above 0 before their next fight. The Engine doesn't know they
  were stabilized, so the fight would start them dying again.
- Nothing else needs doing. Diehard, Defy Death and a healer's toolkit already on the sheet count as they stand,
  if the builder or a picker put them there. A character left dying walks into the next fight at that value.

**Sheets made before 0.8.0**

- Reactive Strike, Reactive Shield, Hunt Prey, the Precision edge, Nimble Dodge and Courageous Anthem work on
  an older sheet as it stands, if the builder or a picker wrote their rows. A row typed by hand does nothing
  in a fight.
- A fighter or druid made before 0.8.0 lacks the Shield Block feat's row, so a fight offers no Shield Block.
  A warpriest made in the guided builder has it, and one filled in by hand may not.
  Add the row one way:
  - on a character made in the guided builder, change anything there and the builder adds it. The **General
    feats** step doesn't offer the feat to a class that gives it;
  - on a sheet filled in by hand, add **Shield Block** from the **Features** list's own picker. A row typed by
    hand does nothing in a fight.

  If Shield Block is there twice, delete one, and keep a row the builder or the picker wrote. The extra row
  does no harm: a fight reads the feat once.

- A fighter's old Shield Block row came from the class and was text. It now reads **Shield Block (class
  text)**, because the old name matched the feat's row, and a fight offers neither of two entries with one name. The
  old row does nothing for Shield Block, and can be deleted.

**Sheets made before 0.6.0**

- A chat moving to version 6 starts at the default weapon ranks: trained in simple weapons and
  unarmed attacks, untrained in martial and advanced. Until the player picks the class again in the
  builder, martial and advanced Strikes read untrained and a fighter's simple Strikes read trained.
  A described character's picks don't write the sheet, and ending describing records the class's
  ranks as given without writing them, so the player ends describing, then removes the class and
  picks it again.

**Sheets made before 0.7.0**

- A sheet made before 0.7.0 has its focus spell rows ticked **Prepared**, as 0.7.0 writes them, and
  every spell row marked as not from a bard's repertoire.
- Its other spell rows stay unticked, and the fight offers only a ticked row (a cantrip excepted).
  Reopen the builder and mark the character's spells at the **Prepared spells** step. A bard marks a
  muse spell or other granted spell at its own Prepared spells step.
- A bard's spells picked at the old **Spells** step drop from the sheet once the builder reopens, since a
  bard now picks at **Spell repertoire**, a step of its own. The builder keeps a step's picks by the
  step, and no step reads another's, so the package can't carry them over. Pick them again at Spell
  repertoire, and they come in ticked.
- A warden ranger's sheet still has no spellcasting attribute, so its spell attack and DC read too low.
  Opening the builder doesn't change that: the sheet is written at the next change made there. Take a warden
  spell off and pick it again, which sets Wisdom and the rank for the level. A sheet filled in by hand sets
  both on the full sheet. A migration can't: it fills only number and text fields, and these are choices.

## Waiting on an Engine feature

### Known gaps in the guided builder

- **Shield Block taken before the class.** A character who picks Shield Block at **General feats** and then
  becomes a fighter, druid or warpriest keeps one working Shield Block row, but the pick still fills its
  general feat slot. Take it off and pick another feat: the class gives Shield Block again.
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
  trained. **AC with a shield raised** adds the held shield's bonus, which a fight adds only while the shield is raised. Both are in the Game Master's sheet summary.
- **The armor rank** is one field, set to trained by the class and raised by the advancement entries
  that raise armor or unarmored defense. The heavy Armor Proficiency pick has its own flag.
- **Speed.** Worn armor's Speed penalty reaches Speed, less 5 ft when the Strength modifier meets
  the armor's Strength value. A shield's own penalty applies while it is held. **Unburdened Iron**
  (the dwarf feat) gives back what armor takes, but not a shield's penalty; its 5 ft off other Speed
  penalties is text.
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
- **Armor Class reads unarmored in the builder and the sheet editor**, because nobody holds items
  outside a game.
- **Weapons are Strikes in a fight** (see [Combat](#combat)). Out of a fight a weapon is an item with
  its price, Bulk, hands, damage text, range and traits.
- **Shield damage and Bulwark** are text. A fight reads a shield's bonus and Hardness for Raise a Shield and
  Shield Block, and the Game Master keeps count of its hit points.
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
- **Incredible Initiative.** A fight rolls initiative as plain Perception and doesn't add the feat's +2, so the
  Game Master adds it.
- **Dream May's rest.** A rest step lowers a track by a fixed amount for everyone, so **Rest for 8
  hours** lowers doomed by 1, not 2. The feat's text tells the player to lower it one more step.
- **Fast Recovery's afflictions and drained.** The Engine runs no afflictions, and drained's recovery is the
  Game Master's. The feat's hit point part is enforced.
- **Incredible Investiture.** The sheet does not count invested items.

Level 1 skill feats whose effect is text only, because the sheet holds nothing for it:

- **Hefty Hauler.** The inventory counts Bulk, but its limits read only the Strength modifier, so the 2 extra
  Bulk are text on the row.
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
- **Dwarf.** Mountain's Stoutness adds the level to maximum Hit Points and lowers the
  recovery DC. Unburdened Iron undoes armor's Speed penalty (see Gear and armor class). Stonewalker and
  Stonegate write their innate spells (see Innate spells).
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
  Iron Fists change unarmed attacks, and the sheet holds no attack list. Defy Death lowers the recovery DC.
  Orc Ferocity, Undying Ferocity and the rest are reactions and temporary Hit Points a fight does not run,
  so they are text. Ferocious Beasts enforces Orc Ferocity only: "Bonded Animal, Pet or animal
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
  Grimspawn grants Diehard. Pitborn trains Athletics and is one option for each of the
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
- **Fighter.** Reactive Shield acts in a fight, as do the class's Reactive Strike and Shield Block (see [Class features and feats in a fight](#class-features-and-feats-in-a-fight)). Every other fighter feat is text, because the sheet holds none of their effects: attack penalties and bonuses, reactions, stances, flourishes and presses, the weapon-group and advanced-weapon proficiency of Advanced Weapon Training, and the level-dependent numbers (the extra dice of Vicious Swing and Brutal Finish, Resounding Bravery's temporary Hit Points, Determination's counteract rank) have no place on it. Prerequisites that name another fighter feat are enforced (seventeen feat flags): Aggressive Block or Brutish Shove for Powerful Shove and Flinging Shove, the Dueling Parry, Dueling Riposte, Twin Parry (Twinned Defense) and Twin Riposte lines, the Double Shot and Double Slice lines, Lunge, Incredible Aim, Cut from the Air, Reflexive Shield, Vicious Swing, Slam Down, Barreling Charge and Opening Stance. Trained Athletics is enforced for Barreling Charge, Slam Down, Disarming Stance and Disarming Twist. Shield Block, Reactive Strike, bravery, master Perception and improved flexibility are class features every fighter has by the level of the feats that name them, so those feats carry no key. Ricochet Stance and Improved Twin Riposte keep "(Fighter)" because the rogue or ranger has a different feat under the same name; Dueling Parry, Dueling Dance, Guardian's Deflection, Opening Stance and Twinned Defense have no namesake in the package, so they carry no bracket, though their ids still end `-fighter`. Twin Parry, Twin Riposte, Blind-Fight and Impossible Volley have copies with identical text in the ranger's file (and the rogue's for Blind-Fight), with ids ending `-ranger` or `-rogue`. Ultimate Flexibility (uncommon) follows the fighter's combat flexibility, which the sheet does not model.
- **Ranger.** Hunt Prey and the Precision edge act in a fight (see [Class features and feats in a fight](#class-features-and-feats-in-a-fight)). Every ranger feat is text, as are the Flurry and Outwit edges: companions, reactions, flourishes and the level-dependent numbers (Deadly Aim's damage bonus) have no place on the sheet. Hunter's edge grants no feat, so `classes.json` has no feat link for it. Prerequisites that name another ranger feat are enforced (fourteen feat flags): Monster Hunter, Initiate Warden, Favored Terrain, Camouflage, Far Shot, Distracting Shot, Double Prey, Warden's Boon, Shared Prey, Master Monster Hunter, and the companion line and the twin line below. Swift Tracker also needs the Experienced Tracker skill feat (a feat flag, set by the feat and by the Bounty Hunter background). Trained ranks are enforced for Swift Tracker (expert Survival), Terrain Master (master Survival), Camouflage and Warden's Step (master Stealth), Master and Legendary Monster Hunter (Nature) and To the Ends of the Earth (legendary Survival). Companion's Cry and Side by Side (Ranger) need the ranger's Animal Companion, and Warden's Focus needs Initiate Warden. Weapon specialization, hunter's edge, masterful hunter and unimpeded journey are class features, and master or legendary Perception comes with the class, so those prerequisites stay text. The four warden feats each add a Focus Point (three, four, two and two copies, one per warden spell of that rank in the book; the Spells step offers each tier's warden spells once its feat is held), which counts toward the pool of 3. Specialized Companion (Ranger) is three copies. Animal Companion (`animal-companion-ranger`), Twin Parry, Twin Riposte, Blind-Fight and Impossible Volley are copies of the druid's and fighter's entries with identical text; the ranger's Animal Companion has no prerequisite, and Twin Riposte has no feat key in either class (the book requires only that you benefit from Twin Parry, which the text states as a Requirement). Animal Empathy, Mature Animal Companion, Incredible Companion, Side by Side, Specialized Companion and Improved Twin Riposte keep "(Ranger)" and ids ending `-ranger`. Quick Draw, Scout's Warning, Skirmish Strike and Sense the Unseen keep bare ids for the rogue to copy.
- **Rogue.** Nimble Dodge acts in a fight (see [Class features and feats in a fight](#class-features-and-feats-in-a-fight)). Every other rogue feat is text: reactions, flourishes, stances, sneak attack and Debilitating Strike options and the level-dependent numbers (Analyze Weakness's extra dice, Sly Striker's second step) have no place on the sheet. Racket-gated feats read `rogue_racket` (Brutal Beating and Vicious Debilitations for the ruffian, Clever Gambit and Methodical Debilitations for the mastermind, Distracting Feint and Tactical Debilitations for the scoundrel, Unbalancing Blow and Precise Debilitations for the thief). The ruffian's medium armor is modelled: the racket pick adds trained medium armor, and its rank rows raise it to expert at 13th and master at 19th with light armor (the rows are filtered on the racket pick the way a cleric doctrine's are). Prerequisites that name another feat are enforced (nine new feat flags): Twin Feint, Poison Weapon, the Nimble Dodge and Nimble Roll line, Ricochet Stance (Rogue), Sly Striker, Predictive Purchase, Quick Squeeze and Perfect Distraction; Plant Evidence reads the Pickpocket flag the skill feats already had. Ranks are enforced in Deception, Intimidation, Stealth, Athletics, Medicine and Acrobatics. Sneak attack, Debilitating Strike and master Perception come with the class, so those prerequisites stay text. Predictive Purchase says it gives Prescient Planner and Prescient Consumable but grants no rows, so the player adds those two general feats by hand. Only Ricochet Stance keeps "(Rogue)", because the fighter has a different feat of that name; Tumble Behind, The Harder They Fall, Predictive Purchase and Implausible Purchase carry no bracket. All five ids end `-rogue`. Quick Draw, Scout's Warning, Skirmish Strike, Sense the Unseen and Blind-Fight are copies of the ranger's (and fighter's) entries with identical text, ids ending `-rogue`.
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
