# Feat source inventory (0.2.0 and 0.3.0)

Names, levels and prerequisites of every Player Core (2023 Remaster) ancestry, general and skill feat, read from the Archives of Nethys feat lists (https://2e.aonprd.com/Feats.aspx, trait pages for each ancestry and for the General and Skill traits, source Player Core, https://2e.aonprd.com/Sources.aspx?ID=216). The data files in this folder are empty arrays until the feat tasks fill them. The class feats (0.3.0) are in their own section at the end; archetype feats and feats from any other book are not listed.

## Own-words rule

The same rule as the parent README: write every sentence fresh, copy no rules text from the book or the Archives of Nethys, and use no Reserved Material (deity, place, organisation or named-character names, or the publisher's product line name). This inventory holds names, levels and short prerequisite facts only.

## Totals

| File                         | Feats   |
| ---------------------------- | ------- |
| `ancestry-dwarf.json`        | 18      |
| `ancestry-elf.json`          | 17      |
| `ancestry-gnome.json`        | 16      |
| `ancestry-goblin.json`       | 17      |
| `ancestry-halfling.json`     | 19      |
| `ancestry-human.json`        | 19      |
| `ancestry-leshy.json`        | 19      |
| `ancestry-orc.json`          | 18      |
| `versatile-changeling.json`  | 12      |
| `versatile-nephilim.json`    | 25      |
| `versatile-elf-blooded.json` | 4       |
| `versatile-orc-blooded.json` | 2       |
| `general.json`               | 20      |
| `skill.json`                 | 106     |
| `class-bard.json`            | 69      |
| `class-cleric.json`          | 69      |
| `class-druid.json`           | 63      |
| `class-fighter.json`         | 92      |
| `class-ranger.json`          | 61      |
| `class-rogue.json`           | 81      |
| `class-witch.json`           | 39      |
| `class-wizard.json`          | 44      |
| **All**                      | **830** |

The design estimate was near 270; the real count is 312 for 0.2.0. The eight class files (0.3.0) add 518: 830 in all.

## Notes

- `general.json` holds the general feats without the Skill trait; `skill.json` holds the feats with the Skill trait.
- The `ancestry-<id>.json` files hold feats whose ancestry trait is that ancestry. A versatile heritage file holds only feats carrying that heritage's own trait. AoN's Aiuvarin and Dromaar lists also show the Elf and Orc feats (a character with that heritage can take them); those are not repeated in `versatile-elf-blooded.json` and `versatile-orc-blooded.json`. AoN uses the Remaster names Aiuvarin and Dromaar for the elf-blooded and orc-blooded heritages.
- The human file carries Cooperative Nature and the other human feats; Adopted Ancestry is a general feat.
- Universal ancestry feats (AoN trait page Traits=467, 32 results) were checked: none comes from Player Core (the sources are Season of Ghosts, Impossible Lands and one adventure), so there is no `universal.json`.
- The elf-blooded (Aiuvarin) and orc-blooded (Dromaar) lists were read again by their own trait column: Aiuvarin has Earned Glory, Elf Atavism, Inspire Imitation, Supernatural Charm (4); Dromaar has Monstrous Peacemaker, Orc Sight (2), and nothing else from Player Core.
- Tusks is also printed in the Character Guide; it is listed because Player Core prints it.
- Prerequisites below are shortened and are facts only. "Trained in X" prerequisites of several skills read "any of" those skills.
- Names to rewrite: First World Magic (ancestry-gnome) and First World Adept (ancestry-gnome) name a plane (the First World), which is a setting place name; give them neutral ids and names (for example "fey-realm-magic") rather than the raw name. Call of the Green Man (ancestry-leshy) names a folkloric figure; rewrite it without the figure. No other name contains a deity, place, organisation, named character or the publisher's product line name. Blessed Blood (Nephilim) and Reckless Abandon (Goblin) carry the ancestry in brackets only to tell them from other feats of the same name; drop the brackets in the ids. Hellspawn (versatile-nephilim) holds the name of a plane (Hell), so it is Infernal Spawn (`infernal-spawn`) here, and the prerequisites of Fiendish Magic and Slip Sideways say so.

## ancestry-dwarf.json (18)

- Level 1 (7): Dwarven Doughtiness, Dwarven Lore, Dwarven Weapon Familiarity, Mountain Strategy, Rock Runner, Stonemason's Eye, Unburdened Iron
- Level 5 (3): Boulder Roll, Defy the Darkness, Dwarven Reinforcement
- Level 9 (4): Echoes in Stone, Mountain's Stoutness, Stone Bones, Stonewalker
- Level 13 (2): March the Mines, Telluric Power
- Level 17 (2): Stonegate, Stonewall

## ancestry-elf.json (17)

- Level 1 (7): Ancestral Longevity, Elven Lore, Elven Weapon Familiarity, Forlorn, Nimble Elf, Otherworldly Magic, Unwavering Mien
- Level 5 (3): Ageless Patience, Ancestral Suspicion, Martial Experience
- Level 9 (4): Elf Step, Expert Longevity, Otherworldly Acumen, Tree Climber
- Level 13 (2): Avenge Ally, Universal Longevity
- Level 17 (1): Magic Rider

## ancestry-gnome.json (16)

- Level 1 (8): Animal Accomplice, Animal Elocutionist, Fey Fellowship, First World Magic, Gnome Obsession, Gnome Weapon Familiarity, Illusion Sense, Razzle-Dazzle
- Level 5 (2): Energized Font, Project Persona
- Level 9 (4): Cautious Curiosity, First World Adept, Life Leap, Vivacious Conduit
- Level 13 (1): Instinctive Obfuscation
- Level 17 (1): Homeward Bound

## ancestry-goblin.json (17)

- Level 1 (9): Burn It!, City Scavenger, Goblin Lore, Goblin Scuttle, Goblin Song, Goblin Weapon Familiarity, Junk Tinker, Rough Rider, Very Sneaky
- Level 5 (3): Kneecap, Loud Singer, Vandal
- Level 9 (3): Cave Climber, Cling, Skittering Scuttle
- Level 13 (1): Very, Very Sneaky
- Level 17 (1): Reckless Abandon (Goblin)

## ancestry-halfling.json (19)

- Level 1 (10): Distracting Shadows, Folksy Patter, Halfling Lore, Halfling Luck, Halfling Weapon Familiarity, Prairie Rider, Sure Feet, Titan Slinger, Unfettered Halfling, Watchful Halfling
- Level 5 (2): Cultural Adaptability, Step Lively
- Level 9 (4): Dance Underfoot, Guiding Luck, Irrepressible, Unhampered Passage
- Level 13 (2): Ceaseless Shadows, Toppling Dance
- Level 17 (1): Shadow Self

## ancestry-human.json (19)

- Level 1 (7): Adapted Cantrip, Cooperative Nature, General Training, Haughty Obstinacy, Natural Ambition, Natural Skill, Unconventional Weaponry
- Level 5 (3): Adaptive Adept, Clever Improviser, Sense Allies
- Level 9 (5): Cooperative Soul, Group Aid, Hardy Traveler, Incredible Improvisation, Multitalented
- Level 13 (3): Advanced General Training, Bounce Back, Stubborn Persistence
- Level 17 (1): Heroic Presence

## ancestry-leshy.json (19)

- Level 1 (7): Grasping Reach, Harmlessly Cute, Leshy Lore, Leshy Superstition, Seedpod, Shadow of the Wilds, Undaunted
- Level 5 (4): Anchoring Roots, Leshy Glide, Ritual Reversion, Speak with Kindred
- Level 9 (4): Bark and Tendril, Lucky Keepsake, Solar Rejuvenation, Thorned Seedpod
- Level 13 (2): Call of the Green Man, Cloak of Poison
- Level 17 (2): Flourish and Ruin, Regrowth

## ancestry-orc.json (18)

- Level 1 (8): Beast Trainer, Hold Mark, Iron Fists, Orc Ferocity, Orc Lore, Orc Superstition, Orc Weapon Familiarity, Tusks
- Level 5 (4): Athletic Might, Bloody Blows, Defy Death, Scar-Thick Skin
- Level 9 (2): Pervasive Superstition, Undying Ferocity
- Level 13 (3): Ferocious Beasts, Incredible Ferocity, Spell Devourer
- Level 17 (1): Rampaging Ferocity

## versatile-changeling.json (12)

- Level 1 (7): Brine May, Callow May, Changeling Lore, Dream May, Hag Claws, Hag's Sight, Slag May
- Level 5 (2): Called, Mist Child
- Level 9 (2): Accursed Claws, Occult Resistance
- Level 13 (1): Hag Magic

## versatile-nephilim.json (25)

- Level 1 (11): Angelkin, Bestial Manifestation, Grimspawn, Halo, Hellspawn, Lawbringer, Musetouched, Nephilim Eyes, Nephilim Lore, Nimble Hooves, Pitborn
- Level 5 (5): Blessed Blood (Nephilim), Extraplanar Supplication, Nephilim Resistance, Scion of Many Planes, Skillful Tail
- Level 9 (4): Celestial Magic, Divine Countermeasures, Divine Wings, Fiendish Magic
- Level 13 (3): Celestial Mercy, Slip Sideways, Summon Nephilim Kin
- Level 17 (2): Divine Declaration, Eternal Wings

## versatile-elf-blooded.json (4)

- Level 1 (2): Earned Glory, Elf Atavism
- Level 5 (2): Inspire Imitation, Supernatural Charm

## versatile-orc-blooded.json (2)

- Level 1 (2): Monstrous Peacemaker, Orc Sight

## general.json (20)

- Level 1 (14): Adopted Ancestry, Armor Proficiency, Breath Control, Canny Acumen, Diehard, Fast Recovery, Feather Step, Fleet, Incredible Initiative, Pet, Ride, Shield Block, Toughness, Weapon Proficiency
- Level 3 (3): Ancestral Paragon, Prescient Planner, Untrained Improvisation
- Level 7 (2): Expeditious Search, Prescient Consumable
- Level 11 (1): Incredible Investiture

## skill.json (106)

- Level 1 (53): Additional Lore, Alchemical Crafting, Arcane Sense, Assurance, Bargain Hunter, Battle Medicine, Cat Fall, Charming Liar, Combat Climber, Courtly Graces, Dubious Knowledge, Experienced Professional, Experienced Smuggler, Experienced Tracker, Fascinating Performance, Forager, Group Coercion, Group Impression, Hefty Hauler, Hobnobber, Impressive Performance, Intimidating Glare, Lengthy Diversion, Lie to Me, Multilingual, Natural Medicine, No Cause for Alarm, Oddity Identification, Pickpocket, Quick Coercion, Quick Identification, Quick Jump, Quick Repair, Quick Squeeze, Read Lips, Recognize Spell, Schooled in Secrets, Seasoned, Sign Language, Skill Training, Specialty Crafting, Steady Balance, Streetwise, Student of the Canon, Subtle Theft, Survey Wildlife, Terrain Expertise, Terrain Stalker, Titan Wrestler, Train Animal, Trick Magic Item, Underwater Marauder, Virtuosic Performer
- Level 2 (21): Automatic Knowledge, Bonded Animal, Communal Crafting, Confabulator, Continual Recovery, Glad-Hand, Intimidating Prowess, Inventor, Lasting Coercion, Magical Crafting, Magical Shorthand, Nimble Crawl, Powerful Leap, Quick Disguise, Quiet Allies, Rapid Mantel, Robust Recovery, Unmistakable Lore, Unusual Treatment, Ward Medic, Wary Disarmament
- Level 7 (18): Advanced First Aid, Battle Cry, Bizarre Magic, Break Curse, Foil Senses, Impeccable Crafting, Kip Up, Monster Crafting, Planar Survival, Quick Climb, Quick Recognition, Quick Swim, Quick Unlock, Shameless Request, Slippery Secrets, Swift Sneak, Terrified Retreat, Wall Jump
- Level 15 (14): Cloud Jump, Craft Anything, Divine Guidance, Legendary Codebreaker, Legendary Linguist, Legendary Medic, Legendary Negotiation, Legendary Performer, Legendary Professional, Legendary Sneak, Legendary Survivalist, Legendary Thief, Scare to Death, Unified Theory

## How the builder reads these files

- An ancestry feat is offered to its ancestry, and to a character whose versatile heritage lists that ancestry in `featsOf` in `heritages.json` (elf-blooded takes elf feats, orc-blooded orc feats). An ancestry prerequisite is met the same way: an elf-blooded character counts as an elf.
- The class schedules in `classes.json` size the feat steps. A character whose class is "Other" (or not chosen) gets no class or skill feat slots; ancestry and general feat slots come from the level alone.

## Repeatable feats

Checked by opening each candidate's page on AoN and reading its Special line; candidates came from searching the feat lists for "more than once" and "multiple times". A feat that only says "twice" or similar would not have been found.

- Additional Lore (skill): unlimited; a new Lore subcategory each time
- Assurance (skill): once per skill
- Automatic Knowledge (skill): once per skill
- Multilingual (skill): no stated limit; adds languages each time
- Skill Training (skill): once per skill
- Terrain Expertise (skill): once per terrain type
- Terrain Stalker (skill): once per terrain type
- Copy counts used in `skill.json`: Additional Lore 3 and Multilingual 4 (no stated limit; the Lore and language lists have room: at 20th level with every language, worst case 3 ancestry, 6 for Intelligence, 16 from Multilingual and 1 sign language is 26 rows, under the languages list's 32), Assurance 16, Terrain Expertise 9, Terrain Stalker 3.
- Armor Proficiency (general): up to 3 times (next armor type each time)
- Weapon Proficiency (general): no stated limit; one advanced weapon each time
- General Training (ancestry-human): different feat each time
- Advanced General Training (ancestry-human): different feat each time

## Prerequisites the Engine could read

Each line is: feat (file, level): prerequisite. A feat with a mixed prerequisite appears under each kind it has.

### A skill rank

- Dwarven Reinforcement (ancestry-dwarf, level 5): Expert in Crafting
- Shadow Self (ancestry-halfling, level 17): Legendary in Stealth
- Occult Resistance (versatile-changeling, level 9): Expert in Occultism
- Expeditious Search (general, level 7): master in Perception
- Alchemical Crafting (skill, level 1): Trained in Crafting
- Arcane Sense (skill, level 1): Trained in Arcana
- Bargain Hunter (skill, level 1): Trained in Diplomacy
- Battle Medicine (skill, level 1): Trained in Medicine
- Cat Fall (skill, level 1): Trained in Acrobatics
- Charming Liar (skill, level 1): Trained in Deception
- Combat Climber (skill, level 1): Trained in Athletics
- Courtly Graces (skill, level 1): Trained in Society
- Experienced Professional (skill, level 1): Trained in Lore
- Experienced Smuggler (skill, level 1): Trained in Stealth
- Experienced Tracker (skill, level 1): Trained in Survival
- Fascinating Performance (skill, level 1): Trained in Performance
- Forager (skill, level 1): Trained in Survival
- Group Coercion (skill, level 1): Trained in Intimidation
- Group Impression (skill, level 1): Trained in Diplomacy
- Hefty Hauler (skill, level 1): Trained in Athletics
- Hobnobber (skill, level 1): Trained in Diplomacy
- Impressive Performance (skill, level 1): Trained in Performance
- Intimidating Glare (skill, level 1): Trained in Intimidation
- Lengthy Diversion (skill, level 1): Trained in Deception
- Lie to Me (skill, level 1): Trained in Deception
- Multilingual (skill, level 1): Trained in Society
- Natural Medicine (skill, level 1): Trained in Nature
- No Cause for Alarm (skill, level 1): Trained in Diplomacy
- Oddity Identification (skill, level 1): Trained in Occultism
- Pickpocket (skill, level 1): Trained in Thievery
- Quick Coercion (skill, level 1): Trained in Intimidation
- Quick Identification (skill, level 1): trained in Arcana, Nature, Occultism, or Religion
- Quick Jump (skill, level 1): Trained in Athletics
- Quick Repair (skill, level 1): Trained in Crafting
- Quick Squeeze (skill, level 1): Trained in Acrobatics
- Read Lips (skill, level 1): Trained in Society
- Recognize Spell (skill, level 1): Trained in Arcana, Nature, Occultism, or Religion
- Schooled in Secrets (skill, level 1): Trained in Occultism
- Seasoned (skill, level 1): Trained in Alcohol Lore, Cooking Lore, or Crafting
- Sign Language (skill, level 1): Trained in Society
- Specialty Crafting (skill, level 1): Trained in Crafting
- Steady Balance (skill, level 1): Trained in Acrobatics
- Streetwise (skill, level 1): Trained in Society
- Student of the Canon (skill, level 1): Trained in Religion
- Subtle Theft (skill, level 1): Trained in Thievery
- Survey Wildlife (skill, level 1): Trained in Survival
- Terrain Expertise (skill, level 1): Trained in Survival
- Terrain Stalker (skill, level 1): Trained in Stealth
- Titan Wrestler (skill, level 1): Trained in Athletics
- Train Animal (skill, level 1): Trained in Nature
- Trick Magic Item (skill, level 1): Trained in Arcana, Nature, Occultism, or Religion
- Underwater Marauder (skill, level 1): Trained in Athletics
- Virtuosic Performer (skill, level 1): Trained in Performance
- Bonded Animal (skill, level 2): Expert in Nature
- Communal Crafting (skill, level 2): Expert in Crafting
- Confabulator (skill, level 2): Expert in Deception
- Continual Recovery (skill, level 2): Expert in Medicine
- Glad-Hand (skill, level 2): Expert in Diplomacy
- Intimidating Prowess (skill, level 2): Strength +3; Expert in Intimidation
- Inventor (skill, level 2): Expert in Crafting
- Lasting Coercion (skill, level 2): Expert in Intimidation
- Magical Crafting (skill, level 2): Expert in Crafting
- Magical Shorthand (skill, level 2): Expert in Arcana, Nature, Occultism, or Religion
- Nimble Crawl (skill, level 2): Expert in Acrobatics
- Powerful Leap (skill, level 2): Expert in Athletics
- Quick Disguise (skill, level 2): Expert in Deception
- Quiet Allies (skill, level 2): Expert in Stealth
- Rapid Mantel (skill, level 2): Expert in Athletics
- Robust Recovery (skill, level 2): Expert in Medicine
- Unmistakable Lore (skill, level 2): Expert in Lore
- Unusual Treatment (skill, level 2): Expert in Medicine
- Ward Medic (skill, level 2): Expert in Medicine
- Wary Disarmament (skill, level 2): Expert in Thievery
- Advanced First Aid (skill, level 7): Master in Medicine
- Battle Cry (skill, level 7): Master in Intimidation
- Bizarre Magic (skill, level 7): Master in Occultism
- Break Curse (skill, level 7): Master in Occultism or Religion
- Foil Senses (skill, level 7): Master in Stealth
- Impeccable Crafting (skill, level 7): Master in Crafting; feat: Specialty Crafting
- Kip Up (skill, level 7): Master in Acrobatics
- Monster Crafting (skill, level 7): Master in Survival
- Planar Survival (skill, level 7): Master in Survival
- Quick Climb (skill, level 7): Master in Athletics
- Quick Recognition (skill, level 7): Master in Arcana, Nature, Occultism, or Religion; feat: Recognize Spell
- Quick Swim (skill, level 7): Master in Athletics
- Quick Unlock (skill, level 7): Master in Thievery
- Shameless Request (skill, level 7): Master in Diplomacy
- Slippery Secrets (skill, level 7): Master in Deception
- Swift Sneak (skill, level 7): Master in Stealth
- Terrified Retreat (skill, level 7): Master in Intimidation
- Wall Jump (skill, level 7): Master in Athletics
- Cloud Jump (skill, level 15): Legendary in Athletics
- Craft Anything (skill, level 15): Legendary in Crafting
- Divine Guidance (skill, level 15): Legendary in Religion
- Legendary Codebreaker (skill, level 15): Legendary in Society
- Legendary Linguist (skill, level 15): Legendary in Society; feat: Multilingual
- Legendary Medic (skill, level 15): Legendary in Medicine
- Legendary Negotiation (skill, level 15): Legendary in Diplomacy
- Legendary Performer (skill, level 15): Legendary in Performance; feat: Virtuosic Performer
- Legendary Professional (skill, level 15): Legendary in Lore
- Legendary Sneak (skill, level 15): Legendary in Stealth; feat: Swift Sneak
- Legendary Survivalist (skill, level 15): Legendary in Survival
- Legendary Thief (skill, level 15): Legendary in Thievery; feat: Pickpocket
- Scare to Death (skill, level 15): Legendary in Intimidation
- Unified Theory (skill, level 15): Legendary in Arcana

### An attribute modifier

- Fast Recovery (general, level 1): Constitution +2
- Feather Step (general, level 1): Dexterity +2
- Incredible Investiture (general, level 11): Charisma +3
- Skill Training (skill, level 1): Intelligence +1
- Intimidating Prowess (skill, level 2): Strength +3; Expert in Intimidation

### Another feat

- Boulder Roll (ancestry-dwarf, level 5): feat: Rock Runner
- Stonegate (ancestry-dwarf, level 17): feat: Stonewalker
- Expert Longevity (ancestry-elf, level 9): feat: Ancestral Longevity
- Universal Longevity (ancestry-elf, level 13): feat: Expert Longevity
- Loud Singer (ancestry-goblin, level 5): feat: Goblin Song
- Skittering Scuttle (ancestry-goblin, level 9): feat: Goblin Scuttle
- Very, Very Sneaky (ancestry-goblin, level 13): feat: Very Sneaky
- Dance Underfoot (ancestry-halfling, level 9): feat: Step Lively
- Guiding Luck (ancestry-halfling, level 9): feat: Halfling Luck
- Ceaseless Shadows (ancestry-halfling, level 13): feat: Distracting Shadows
- Toppling Dance (ancestry-halfling, level 13): feat: Dance Underfoot
- Adaptive Adept (ancestry-human, level 5): feat: Adapted Cantrip; can cast 3rd-level spells
- Lucky Keepsake (ancestry-leshy, level 9): feat: Leshy Superstition
- Thorned Seedpod (ancestry-leshy, level 9): feat: Seedpod
- Defy Death (ancestry-orc, level 5): feat: Orc Ferocity
- Pervasive Superstition (ancestry-orc, level 9): feat: Orc Superstition
- Undying Ferocity (ancestry-orc, level 9): feat: Orc Ferocity
- Ferocious Beasts (ancestry-orc, level 13): Bonded Animal, animal companion, or Pet; feat: Orc Ferocity
- Incredible Ferocity (ancestry-orc, level 13): feat: Orc Ferocity
- Spell Devourer (ancestry-orc, level 13): feat: Pervasive Superstition
- Rampaging Ferocity (ancestry-orc, level 17): feat: Orc Ferocity
- Eternal Wings (versatile-nephilim, level 17): feat: Divine Wings
- Prescient Consumable (general, level 7): feat: Prescient Planner
- Impeccable Crafting (skill, level 7): Master in Crafting; feat: Specialty Crafting
- Quick Recognition (skill, level 7): Master in Arcana, Nature, Occultism, or Religion; feat: Recognize Spell
- Legendary Linguist (skill, level 15): Legendary in Society; feat: Multilingual
- Legendary Performer (skill, level 15): Legendary in Performance; feat: Virtuosic Performer
- Legendary Sneak (skill, level 15): Legendary in Stealth; feat: Swift Sneak
- Legendary Thief (skill, level 15): Legendary in Thievery; feat: Pickpocket

### An ancestry or heritage

- Leshy Glide (ancestry-leshy, level 5): Leaf Leshy heritage or Cat Fall

### Not machine-readable (listed for completeness)

These prerequisites name a sense, a spell, a class feature, an age, a lineage family or an unarmed attack, which the sheet cannot check on its own.

- Defy the Darkness (ancestry-dwarf, level 5): darkvision
- Ancestral Longevity (ancestry-elf, level 1): at least 100 years old
- Otherworldly Acumen (ancestry-elf, level 9): at least one innate spell gained from an elf ancestry feat
- Energized Font (ancestry-gnome, level 5): focus pool, at least one innate spell from a gnome heritage or ancestry feat that shares a tradition with at least one of your focus spells
- Cautious Curiosity (ancestry-gnome, level 9): at least one arcane or occult innate spell gained from a gnome heritage or gnome ancestry feat
- First World Adept (ancestry-gnome, level 9): at least one primal innate spell
- Instinctive Obfuscation (ancestry-gnome, level 13): at least one arcane or occult innate spell gained from a gnome heritage or gnome ancestry feat
- Adapted Cantrip (ancestry-human, level 1): spellcasting class feature
- Accursed Claws (versatile-changeling, level 9): claw unarmed attack
- Nephilim Eyes (versatile-nephilim, level 1): low-light vision
- Celestial Magic (versatile-nephilim, level 9): Angelkin, Lawbringer, Musetouched, or another lineage feat associated with celestials
- Fiendish Magic (versatile-nephilim, level 9): Grimspawn, Pitborn, Hellspawn, or another lineage feat associated with fiends
- Celestial Mercy (versatile-nephilim, level 13): Angelkin, Lawbringer, Musetouched, or another lineage feat associated with celestials
- Slip Sideways (versatile-nephilim, level 13): Grimspawn, Pitborn, or Hellspawn, or another lineage feat associated with fiends or with chaos
- Summon Nephilim Kin (versatile-nephilim, level 13): any nephilim lineage feat
- Orc Sight (versatile-orc-blooded, level 1): low-light vision
- Assurance (skill, level 1): trained in at least one skill
- Dubious Knowledge (skill, level 1): trained in a skill with the Recall Knowledge action
- Automatic Knowledge (skill, level 2): expert in a skill with the Recall Knowledge action; Assurance in that skill

## Class feats (0.3.0)

Names and levels of every Player Core class feat of the eight core classes, read from the Archives of Nethys through its search index (category feat, the class trait, source Player Core; the book-level list is https://2e.aonprd.com/Sources.aspx?ID=216). Feats that carry the class trait and print in Player Core count even when another book prints them too (Reach Spell and Quick Draw, for example). Archetype and dedication feats, and feats whose source is only Player Core 2 or another book, are not listed. A feat several classes share (Reach Spell, Counterspell) appears in each class file. A feat AoN lists twice (a legacy and a Remaster entry: Ultimate Flexibility, Spell Mastery) is counted once. Apostrophes are straight here; AoN prints some curly.

### class-bard.json (69)

- Level 1 (7): Bardic Lore, Hymn of Healing, Lingering Composition, Martial Performance, Reach Spell, Versatile Performance, Well-Versed
- Level 2 (8): Cantrip Expansion, Directed Audience, Emotional Push, Esoteric Polymath, Loremaster's Etude, Multifarious Muse, Song of Strength, Uplifting Overture
- Level 4 (8): Combat Reading, Courageous Advance, In Tune, Melodious Spell, Rallying Anthem, Ritual Researcher, Triple Time, Versatile Signature
- Level 6 (7): Assured Knowledge, Defensive Coordination, Dirge of Doom, Educate Allies, Harmonize, Song of Marching, Steady Spellcasting
- Level 8 (7): Accompany, Call and Response, Eclectic Skill, Fortissimo Composition, Know-It-All, Reflexive Courage, Soulsight
- Level 10 (7): Annotate Composition, Courageous Assault, House of Imaginary Walls, Ode to Ouroboros, Quickened Casting, Symphony of the Unfettered Heart, Unusual Composition
- Level 12 (5): Eclectic Polymath, Enigma's Knowledge, Inspirational Focus, Reverberate, Shared Assault
- Level 14 (6): Allegro, Earworm, Soothing Ballad, Triumphant Inspiration, True Hypercognition, Vigorous Anthem
- Level 16 (4): Courageous Onslaught, Effortless Concentration, Resounding Finale, Studious Capacity
- Level 18 (5): All in my Head, Deep Lore, Discordant Voice, Eternal Composition, Impossible Polymath
- Level 20 (5): Fatal Aria, Perfect Encore, Pied Piping, Symphony of the Muse, Ultimate Polymath

### class-cleric.json (69)

- Level 1 (7): Deadly Simplicity, Divine Castigation, Domain Initiate, Harming Hands, Healing Hands, Premonition of Avoidance, Reach Spell
- Level 2 (8): Cantrip Expansion, Communal Healing, Emblazon Armament, Panic the Dead, Rapid Response, Sap Life, Versatile Font, Warpriest's Armor
- Level 4 (6): Channel Smite, Directed Channel, Divine Infusion, Raise Symbol, Restorative Strike, Sacred Ground
- Level 6 (6): Cast Down, Divine Rebuttal, Divine Weapon, Magic Hands, Selective Energy, Steady Spellcasting
- Level 8 (9): Advanced Domain, Cremate Undead, Emblazon Energy, Martyr, Restorative Channel, Sanctify Armament, Surging Focus, Void Siphon (Cleric), Zealous Rush
- Level 10 (5): Castigating Weapon, Heroic Recovery, Replenishment of War, Shared Avoidance, Shield of Faith
- Level 12 (6): Defensive Recovery, Domain Focus, Emblazon Antimagic, Fortunate Relief, Sapping Symbol, Shared Replenishment
- Level 14 (7): Channeling Block, Deity's Protection, Ebb and Flow, Fast Channel, Lasting Armament, Premonition of Clarity, Swift Banishment
- Level 16 (5): Eternal Bane, Eternal Blessing, Rebounding Smite, Remediate, Resurrectionist
- Level 18 (6): Divine Apex, Echoing Channel, Improved Swift Banishment, Inviolable, Miraculous Possibility, Shared Clarity
- Level 20 (4): Avatar's Audience, Avatar's Protection, Maker of Miracles, Spellshape Channel

### class-druid.json (63)

- Level 1 (9): Animal Companion, Animal Empathy (Druid), Leshy Familiar, Plant Empathy, Reach Spell, Storm Born, Untamed Form, Verdant Weapon, Widen Spell
- Level 2 (4): Call of the Wild, Enhanced Familiar, Order Explorer, Poison Resistance
- Level 4 (8): Anthropomorphic Shape, Elemental Summons, Forest Passage, Form Control, Leshy Familiar Secrets, Mature Animal Companion (Druid), Order Magic, Snowdrift Spell
- Level 6 (6): Current Spell, Grown of Oak, Insect Shape, Instinctive Support, Steady Spellcasting, Storm Retribution
- Level 8 (8): Deimatic Display, Ferocious Shape, Fey Caller, Floral Restoration, Incredible Companion (Druid), Raise Menhir, Soaring Shape, Wind Caller
- Level 10 (8): Elemental Shape, Healing Transformation, Overwhelming Energy, Plant Shape, Primal Howl, Pristine Weapon, Side by Side (Druid), Thunderclap Spell
- Level 12 (5): Dragon Shape, Garland Spell, Primal Focus, Primal Summons, Wandering Oasis
- Level 14 (5): Reactive Transformation, Sow Spell, Specialized Companion (Druid), Timeless Nature, Verdant Metamorphosis
- Level 16 (4): Effortless Concentration, Impaling Briars, Monstrosity Shape, Uplifting Winds
- Level 18 (3): Invoke Disaster, Perfect Form Control, Primal Aegis
- Level 20 (3): Hierophant's Power, Ley Line Conduit, True Shapeshifter

### class-fighter.json (92)

- Level 1 (8): Combat Assessment, Double Slice, Exacting Strike, Point Blank Stance, Reactive Shield, Snagging Strike, Sudden Charge, Vicious Swing
- Level 2 (11): Aggressive Block, Assisting Shot, Blade Brake, Brutish Shove, Combat Grab, Dueling Parry, Intimidating Strike, Lightning Swap, Lunge, Rebounding Toss, Sleek Reposition
- Level 4 (10): Barreling Charge, Double Shot, Dual-Handed Assault, Parting Shot, Powerful Shove, Quick Reversal, Shielded Stride, Slam Down, Swipe, Twin Parry
- Level 6 (12): Advanced Weapon Training, Advantageous Assault, Dazing Blow, Disarming Stance, Furious Focus, Guardian's Deflection, Reflexive Shield, Revealing Stab, Ricochet Stance (Fighter), Shatter Defenses, Shield Warden, Triple Shot
- Level 8 (10): Blind-Fight, Disorienting Opening, Dueling Riposte, Felling Strike, Incredible Aim, Mobile Shot Stance, Positioning Assault, Quick Shield Block, Resounding Bravery, Sudden Leap
- Level 10 (13): Agile Grace, Certain Strike, Crashing Slam, Cut from the Air, Debilitating Shot, Disarming Twist, Disruptive Stance, Fearsome Brute, Flinging Charge, Mirror Shield, Overpowering Charge, Tactical Reflexes, Twin Riposte
- Level 12 (8): Brutal Finish, Dashing Strike, Dueling Dance, Flinging Shove, Improved Dueling Riposte, Incredible Ricochet, Lunging Stance, Paragon's Guard
- Level 14 (8): Desperate Finisher, Determination, Guiding Finish, Guiding Riposte, Improved Twin Riposte (Fighter), Opening Stance, Two-Weapon Flurry, Whirlwind Strike
- Level 16 (6): Graceful Poise, Improved Reflexive Shield, Master of Many Styles, Multishot Stance, Overwhelming Blow, Twinned Defense
- Level 18 (3): Impossible Volley, Savage Critical, Smash from the Air
- Level 20 (3): Boundless Reprisals, Ultimate Flexibility, Weapon Supremacy

### class-ranger.json (61)

- Level 1 (6): Animal Companion, Crossbow Ace, Hunted Shot, Initiate Warden, Monster Hunter, Twin Takedown
- Level 2 (5): Animal Empathy (Ranger), Favored Terrain, Hunter's Aim, Monster Warden, Quick Draw
- Level 4 (8): Advanced Warden, Companion's Cry, Disrupt Prey, Far Shot, Favored Prey, Running Reload, Scout's Warning, Twin Parry
- Level 6 (6): Additional Recollection, Masterful Warden, Mature Animal Companion (Ranger), Skirmish Strike, Snap Shot, Swift Tracker
- Level 8 (5): Blind-Fight, Deadly Aim, Hazard Finder, Terrain Master, Warden's Boon
- Level 10 (7): Camouflage, Incredible Companion (Ranger), Master Monster Hunter, Peerless Warden, Penetrating Shot, Twin Riposte, Warden's Step
- Level 12 (5): Distracting Shot, Double Prey, Second Sting, Side by Side (Ranger), Warden's Focus
- Level 14 (4): Sense the Unseen, Shared Prey, Stealthy Companion, Warden's Guidance
- Level 16 (5): Greater Distracting Shot, Improved Twin Riposte (Ranger), Legendary Monster Hunter, Specialized Companion (Ranger), Warden's Reload
- Level 18 (6): Impossible Flurry, Impossible Volley, Manifold Edge, Masterful Companion, Perfect Shot, Shadow Hunter
- Level 20 (4): Legendary Shot, To the Ends of the Earth, Triple Threat, Ultimate Skirmisher

### class-rogue.json (81)

- Level 1 (7): Nimble Dodge, Overextending Feint, Plant Evidence, Trap Finder, Tumble Behind, Twin Feint, You're Next
- Level 2 (8): Brutal Beating, Clever Gambit, Distracting Feint, Mobility, Quick Draw, Strong Arm, Unbalancing Blow, Underhanded Assault
- Level 4 (11): Dread Striker, Head Stomp, Mug, Poison Weapon, Predictable!, Reactive Pursuit, Sabotage, Scoundrel's Surprise, Scout's Warning, The Harder They Fall, Twin Distraction
- Level 6 (10): Analyze Weakness, Anticipate Ambush, Far Throw, Gang Up, Light Step, Shove Down, Skirmish Strike, Sly Disarm, Twist The Knife, Watch Your Back
- Level 8 (13): Blind-Fight, Bullseye, Delay Trap, Improved Poison Weapon, Inspired Stratagem, Nimble Roll, Opportune Backstab, Predictive Purchase, Ricochet Stance (Rogue), Sidestep, Sly Striker, Swipe Souvenir, Tactical Entry
- Level 10 (6): Methodical Debilitations, Nimble Strike, Precise Debilitations, Sneak Adept, Tactical Debilitations, Vicious Debilitations
- Level 12 (8): Bloody Debilitation, Critical Debilitation, Fantastic Leap, Felling Shot, Preparation, Reactive Interference, Ricochet Feint, Spring from the Shadows
- Level 14 (5): Defensive Roll, Instant Opening, Leave An Opening, Sense the Unseen, Stay Down!
- Level 16 (7): Blank Slate, Cloud Step, Cognitive Loophole, Dispelling Slice, Perfect Distraction, Reconstruct The Scene, Swift Elusion
- Level 18 (3): Implausible Infiltration, Implausible Purchase, Powerful Sneak
- Level 20 (3): Hidden Paragon, Impossible Striker, Reactive Distraction

### class-witch.json (39)

- Level 1 (6): Cackle, Cauldron, Counterspell, Reach Spell, Widen Spell, Witch's Armaments
- Level 2 (5): Basic Lesson, Cantrip Expansion, Conceal Spell, Enhanced Familiar, Familiar's Language
- Level 4 (2): Rites of Convocation, Sympathetic Strike
- Level 6 (4): Ceremonial Knife, Greater Lesson, Steady Spellcasting, Witch's Charge
- Level 8 (5): Incredible Familiar, Murksight, Spirit Familiar, Stitched Familiar, Witch's Bottle
- Level 10 (4): Double, Double, Major Lesson, Quickened Casting, Witch's Communion
- Level 12 (3): Coven Spell, Hex Focus, Witch's Broom
- Level 14 (3): Patron's Presence, Reflect Spell, Rites of Transfiguration
- Level 16 (2): Effortless Concentration, Siphon Power
- Level 18 (2): Patron's Claim, Split Hex
- Level 20 (3): Hex Master, Patron's Truth, Witch's Hut

### class-wizard.json (44)

- Level 1 (5): Counterspell, Familiar, Reach Spell, Spellbook Prodigy, Widen Spell
- Level 2 (5): Cantrip Expansion, Conceal Spell, Energy Ablation, Enhanced Familiar, Nonlethal Spell
- Level 4 (4): Bespell Strikes, Call Wizardly Tools, Linked Focus, Spell Protection Array
- Level 6 (5): Convincing Illusion, Explosive Arrival, Irresistible Magic, Split Slot, Steady Spellcasting
- Level 8 (4): Advanced School Spell, Bond Conservation, Form Retention, Knowledge is Power
- Level 10 (3): Overwhelming Energy, Quickened Casting, Scroll Adept
- Level 12 (4): Clever Counterspell, Forcible Energy, Keen Magical Detection, Magic Sense
- Level 14 (4): Bonded Focus, Reflect Spell, Secondary Detonation Array, Superior Bond
- Level 16 (3): Effortless Concentration, Scintillating Spell, Spell Tinker
- Level 18 (3): Infinite Possibilities, Reprepare Spell, Second Thoughts
- Level 20 (4): Archwizard's Might, Spell Combination, Spell Mastery, Spellshape Mastery

### Class feat totals

| File                            | Feats   |
| ------------------------------- | ------- |
| `class-bard.json`               | 69      |
| `class-cleric.json`             | 69      |
| `class-druid.json`              | 63      |
| `class-fighter.json`            | 92      |
| `class-ranger.json`             | 61      |
| `class-rogue.json`              | 81      |
| `class-witch.json`              | 39      |
| `class-wizard.json`             | 44      |
| **Class feats**                 | **518** |
| **All with the 312 from 0.2.0** | **830** |

### Class feat slots

`classFeats` in `classes.json` already matches the book. Fighter, ranger and rogue gain a class feat at 1st level and every even level; bard, cleric, druid, witch and wizard gain their first at 2nd level (checked on each class page: Player Core says "at 2nd level" for those five). No class lacks a slot it should have, and nothing in `classes.json` needs changing for slot counts. The five casters' 1st-level feats come from their subclass instead (next section). The bard line in `classes.json` ("grants a 1st-level bard feat") matches.

### Feats a subclass grants

- Bard muse, at level 1 (all four have the same fixed feat): enigma gives Bardic Lore, maestro gives Lingering Composition, polymath gives Versatile Performance, warrior gives Martial Performance. Each also adds a spell to the repertoire (text).
- Druid order, at level 1: animal gives Animal Companion (Druid), leaf gives Leshy Familiar, storm gives Storm Born, untamed gives Untamed Form. Each order also adds an order spell and a trained skill.
- Cleric doctrine: cloistered gives Domain Initiate at level 1 (First Doctrine). Warpriest gives the Shield Block general feat at level 1, and Deadly Simplicity at level 1 only when the deity's favoured weapon is a simple weapon or an unarmed attack (a deity fact the sheet does not hold, so text).
- Ranger hunter's edge (flurry, precision, outwit): no feat. The edge changes how hunted prey works; Masterful Hunter at 17 is a feature.
- Rogue racket (mastermind, ruffian, scoundrel, thief): no feat. Rackets change sneak attack and trained skills; the racket-gated feats at level 2 and 10 are ordinary picks.
- Witch patron: no feat. A patron theme gives a lesson (hex and familiar spell) and a familiar ability, not a feat.
- Wizard arcane school: no feat. School of Unified Magical Theory instead adds one extra 1st-level wizard class feat slot and one spell in the spellbook (the other six Player Core schools have curriculum and school spells only). The seven schools are Ars Grammatica, Battle Magic, the Boundary, Civic Wizardry, Mentalism, Protean Form and Unified Magical Theory.
- Wizard arcane thesis: improved familiar attunement gives the Familiar feat at level 1; experimental spellshaping gives one 1st-level spellshape wizard feat of the player's choice at level 1 (and a daily one from level 4); spell blending, spell substitution and staff nexus give no feat.
- Granted feats that other feats name as a prerequisite (so a grant has to set their `feat_<id>` field too): Untamed Form, Animal Companion (Druid), Domain Initiate, Shield Block.

### Repeatable class feats

Read from each feat's Special line in the AoN data (all 518 feats checked for a Special line; every Special line was read).

- Multifarious Muse (bard): once per muse type other than the character's own (at most 3)
- Domain Initiate (cleric): a different domain each time
- Advanced Domain (cleric): a different advanced domain spell each time
- Order Explorer (druid): a different order other than the character's own (at most 3)
- Order Magic (druid): a different order taken with Order Explorer (at most 3)
- Specialized Companion (Druid) (druid): up to three times
- Initiate Warden, Advanced Warden, Masterful Warden, Peerless Warden (ranger): no stated limit; a different warden spell each time
- Specialized Companion (Ranger) (ranger): up to three times
- Witch's Armaments (witch): no stated limit; a different unarmed attack each time
- Major Lesson (witch): a second time from level 14, a third from level 18 (at most 3)
- Checked and not repeatable: Basic Lesson and Greater Lesson (no Special line), Cantrip Expansion, Scroll Adept.

### Names to rewrite for Reserved Material

- Deity's Protection (cleric, level 14) is written **Patron's Protection** (`patrons-protection`): the package has no deities. Void Siphon (Cleric) drops its tag (`void-siphon`); the cleric's Reach Spell, Cantrip Expansion and Steady Spellcasting get ids ending `-cleric` because the bard file already holds those ids.
- Ode to Ouroboros (bard, level 10) names a mythological serpent figure. Written as **Deathward Ode** (`deathward-ode`), after what the composition does.
- Pied Piping (bard, level 20) is a folkloric reference. Renamed **Enrapturing Refrain** (`enrapturing-refrain`), after what the composition does.
- Nineteen names carry a class in brackets on AoN only to tell them from the same-named feat of another class (Animal Empathy, Mature Animal Companion, Incredible Companion, Specialized Companion, Side by Side, Dueling Parry, Dueling Dance, Improved Twin Riposte, Twinned Defense, Opening Stance, Guardian's Deflection, Ricochet Stance, Tumble Behind, The Harder They Fall, Predictive Purchase, Implausible Purchase, Spirit Familiar, Knowledge is Power, Void Siphon): drop the brackets in the display name where the other class's feat is not also in the catalog, and keep ids unique per class (for example `animal-companion-druid` and `animal-companion-ranger`). Animal Companion itself is in both the druid and the ranger lists under one name.
- No other class feat name holds a deity, plane, place, organisation, named character or the publisher's product line name. Rules text on several cleric feats mentions a deity, a deity's domains and favoured weapon; those words are concepts, and the cleric's deity is built from parts (no deity names in the package).
- Uncommon feats: Ritual Researcher (bard) and Ultimate Flexibility (fighter). Keep them; mark them uncommon in the summary. Spell Mastery (wizard) is common in the Player Core remaster; only the older page carries the uncommon trait.

### Class feat prerequisites the Engine could read

Each line is: feat (file, level): prerequisite. A feat with a mixed prerequisite appears under each kind it has. A prerequisite AoN tags with another class's name ("[Druid] animal order" on a ranger feat) is dropped for the class it does not apply to.

#### A skill rank

- Ritual Researcher (class-bard, level 4): Expert in Occultism
- Eclectic Skill (class-bard, level 8): Master in Occultism
- Studious Capacity (class-bard, level 16): Legendary in Occultism
- Deep Lore (class-bard, level 18): Legendary in Occultism
- Impossible Polymath (class-bard, level 18): Trained in Arcana, Nature, or Religion
- Replenishment of War (class-cleric, level 10): expert in your deity's favored weapon
- Deimatic Display (class-druid, level 8): Trained in Intimidation
- Wandering Oasis (class-druid, level 12): Master in Survival
- Barreling Charge (class-fighter, level 4): Trained in Athletics
- Slam Down (class-fighter, level 4): Trained in Athletics
- Disarming Stance (class-fighter, level 6): Trained in Athletics
- Blind-Fight (class-fighter, level 8): master in Perception
- Disarming Twist (class-fighter, level 10): Trained in Athletics
- Swift Tracker (class-ranger, level 6): Expert in Survival
- Blind-Fight (class-ranger, level 8): master in Perception
- Terrain Master (class-ranger, level 8): Master in Survival
- Camouflage (class-ranger, level 10): Master in Stealth
- Master Monster Hunter (class-ranger, level 10): Master in Nature
- Warden's Step (class-ranger, level 10): Master in Stealth
- Legendary Monster Hunter (class-ranger, level 16): Legendary in Nature
- Legendary Shot (class-ranger, level 20): legendary in Perception
- To the Ends of the Earth (class-ranger, level 20): Legendary in Survival
- Overextending Feint (class-rogue, level 1): Trained in Deception
- You're Next (class-rogue, level 1): Trained in Intimidation
- Underhanded Assault (class-rogue, level 2): Trained in Stealth
- Anticipate Ambush (class-rogue, level 6): Expert in Stealth
- Shove Down (class-rogue, level 6): Trained in Athletics
- Watch Your Back (class-rogue, level 6): Trained in Intimidation
- Blind-Fight (class-rogue, level 8): master in Perception
- Tactical Entry (class-rogue, level 8): Master in Stealth
- Sneak Adept (class-rogue, level 10): Master in Stealth
- Bloody Debilitation (class-rogue, level 12): Trained in Medicine
- Stay Down! (class-rogue, level 14): Master in Athletics
- Blank Slate (class-rogue, level 16): Legendary in Deception
- Cloud Step (class-rogue, level 16): Legendary in Acrobatics
- Perfect Distraction (class-rogue, level 16): Legendary in Deception
- Swift Elusion (class-rogue, level 16): Legendary in Acrobatics
- Implausible Infiltration (class-rogue, level 18): Legendary in Acrobatics
- Hidden Paragon (class-rogue, level 20): Legendary in Stealth
- Reactive Distraction (class-rogue, level 20): Legendary in Deception
- Spellbook Prodigy (class-wizard, level 1): Trained in Arcana
- Convincing Illusion (class-wizard, level 6): Expert in Deception

#### An attribute modifier

- Perfect Form Control (class-druid, level 18): Strength +4

#### Another feat

A feat that a general, skill or ancestry feat file already holds (Shield Block, Pickpocket, Experienced Tracker, Quick Squeeze, Quick Recognition) is named by a class feat here too. Pickpocket already has a `feat_pickpocket` field; the other four do not.

- Defensive Coordination (class-bard, level 6): feat: Rallying Anthem
- Educate Allies (class-bard, level 6): feat: Well-Versed
- Eclectic Polymath (class-bard, level 12): feat: Esoteric Polymath
- Enigma's Knowledge (class-bard, level 12): feat: Assured Knowledge
- Shared Assault (class-bard, level 12): feat: Courageous Assault
- Courageous Onslaught (class-bard, level 16): feat: Courageous Advance
- Courageous Onslaught (class-bard, level 16): feat: Courageous Assault
- Impossible Polymath (class-bard, level 18): feat: Esoteric Polymath
- Symphony of the Muse (class-bard, level 20): feat: Harmonize
- Magic Hands (class-cleric, level 6): feat: Healing Hands
- Advanced Domain (class-cleric, level 8): feat: Domain Initiate
- Emblazon Energy (class-cleric, level 8): feat: Emblazon Armament
- Castigating Weapon (class-cleric, level 10): feat: Divine Castigation
- Shared Avoidance (class-cleric, level 10): feat: Premonition of Avoidance
- Shield of Faith (class-cleric, level 10): feat: Domain Initiate
- Emblazon Antimagic (class-cleric, level 12): feat: Emblazon Armament
- Sapping Symbol (class-cleric, level 12): feat: Raise Symbol
- Shared Replenishment (class-cleric, level 12): feat: Replenishment of War
- Channeling Block (class-cleric, level 14): feat: Shield Block
- Deity's Protection (class-cleric, level 14): feat: Advanced Domain
- Ebb and Flow (class-cleric, level 14): feat: Versatile Font
- Lasting Armament (class-cleric, level 14): feat: Sanctify Armament
- Rebounding Smite (class-cleric, level 16): feat: Channel Smite
- Improved Swift Banishment (class-cleric, level 18): feat: Swift Banishment
- Shared Clarity (class-cleric, level 18): feat: Premonition of Clarity
- Anthropomorphic Shape (class-druid, level 4): feat: Untamed Form
- Form Control (class-druid, level 4): feat: Untamed Form
- Mature Animal Companion (Druid) (class-druid, level 4): feat: Animal Companion
- Order Magic (class-druid, level 4): feat: Order Explorer
- Insect Shape (class-druid, level 6): feat: Untamed Form
- Instinctive Support (class-druid, level 6): feat: Animal Companion
- Ferocious Shape (class-druid, level 8): feat: Untamed Form
- Incredible Companion (Druid) (class-druid, level 8): feat: Mature Animal Companion (Druid)
- Soaring Shape (class-druid, level 8): feat: Untamed Form
- Elemental Shape (class-druid, level 10): feat: Untamed Form
- Plant Shape (class-druid, level 10): feat: leaf order or Untamed Form
- Primal Howl (class-druid, level 10): feat: Incredible Companion (Druid)
- Pristine Weapon (class-druid, level 10): feat: Verdant Weapon
- Side by Side (Druid) (class-druid, level 10): feat: Animal Companion
- Dragon Shape (class-druid, level 12): feat: Soaring Shape
- Primal Summons (class-druid, level 12): feat: Call of the Wild
- Reactive Transformation (class-druid, level 14): feat: Untamed Form
- Reactive Transformation (class-druid, level 14): feat: Dragon Shape, Elemental Shape, Plant Shape, or Soaring Shape
- Specialized Companion (Druid) (class-druid, level 14): feat: Incredible Companion (Druid)
- Monstrosity Shape (class-druid, level 16): feat: Untamed Form
- Invoke Disaster (class-druid, level 18): feat: Wind Caller
- Perfect Form Control (class-druid, level 18): feat: Form Control
- True Shapeshifter (class-druid, level 20): feat: Dragon Shape
- True Shapeshifter (class-druid, level 20): feat: Untamed Form
- Powerful Shove (class-fighter, level 4): feat: Aggressive Block or Brutish Shove
- Furious Focus (class-fighter, level 6): feat: Vicious Swing
- Shield Warden (class-fighter, level 6): feat: Shield Block
- Triple Shot (class-fighter, level 6): feat: Double Shot
- Dueling Riposte (class-fighter, level 8): feat: Dueling Parry
- Quick Shield Block (class-fighter, level 8): feat: Shield Block
- Crashing Slam (class-fighter, level 10): feat: Slam Down
- Overpowering Charge (class-fighter, level 10): feat: Barreling Charge
- Dueling Dance (class-fighter, level 12): feat: Dueling Parry
- Flinging Shove (class-fighter, level 12): feat: Aggressive Block or Brutish Shove
- Improved Dueling Riposte (class-fighter, level 12): feat: Dueling Riposte
- Incredible Ricochet (class-fighter, level 12): feat: Incredible Aim
- Lunging Stance (class-fighter, level 12): feat: Lunge
- Guiding Riposte (class-fighter, level 14): feat: Dueling Riposte
- Improved Twin Riposte (Fighter) (class-fighter, level 14): feat: Twin Riposte
- Graceful Poise (class-fighter, level 16): feat: Double Slice
- Improved Reflexive Shield (class-fighter, level 16): feat: Reflexive Shield
- Master of Many Styles (class-fighter, level 16): feat: Opening Stance
- Multishot Stance (class-fighter, level 16): feat: Triple Shot
- Twinned Defense (class-fighter, level 16): feat: Twin Parry
- Smash from the Air (class-fighter, level 18): feat: Cut from the Air
- Monster Warden (class-ranger, level 2): feat: Monster Hunter
- Advanced Warden (class-ranger, level 4): feat: Initiate Warden
- Masterful Warden (class-ranger, level 6): feat: Initiate Warden
- Mature Animal Companion (Ranger) (class-ranger, level 6): feat: Animal Companion
- Swift Tracker (class-ranger, level 6): feat: Experienced Tracker
- Terrain Master (class-ranger, level 8): feat: Favored Terrain
- Incredible Companion (Ranger) (class-ranger, level 10): feat: Mature Animal Companion (Ranger)
- Master Monster Hunter (class-ranger, level 10): feat: Monster Hunter
- Peerless Warden (class-ranger, level 10): feat: Initiate Warden
- Shared Prey (class-ranger, level 14): feat: Double Prey
- Shared Prey (class-ranger, level 14): feat: Warden's Boon
- Stealthy Companion (class-ranger, level 14): feat: Animal Companion
- Stealthy Companion (class-ranger, level 14): feat: Camouflage
- Greater Distracting Shot (class-ranger, level 16): feat: Distracting Shot
- Improved Twin Riposte (Ranger) (class-ranger, level 16): feat: Twin Riposte
- Legendary Monster Hunter (class-ranger, level 16): feat: Master Monster Hunter
- Specialized Companion (Ranger) (class-ranger, level 16): feat: Incredible Companion (Ranger)
- Masterful Companion (class-ranger, level 18): feat: Animal Companion
- Shadow Hunter (class-ranger, level 18): feat: Camouflage
- Legendary Shot (class-ranger, level 20): feat: Far Shot
- Triple Threat (class-ranger, level 20): feat: Shared Prey
- Plant Evidence (class-rogue, level 1): feat: Pickpocket
- Twin Distraction (class-rogue, level 4): feat: Twin Feint
- Improved Poison Weapon (class-rogue, level 8): feat: Poison Weapon
- Nimble Roll (class-rogue, level 8): feat: Nimble Dodge
- Nimble Strike (class-rogue, level 10): feat: Nimble Roll
- Ricochet Feint (class-rogue, level 12): feat: Ricochet Stance (Rogue)
- Implausible Infiltration (class-rogue, level 18): feat: Quick Squeeze
- Implausible Purchase (class-rogue, level 18): feat: Predictive Purchase
- Impossible Striker (class-rogue, level 20): feat: Sly Striker
- Reactive Distraction (class-rogue, level 20): feat: Perfect Distraction
- Sympathetic Strike (class-witch, level 4): feat: Witch's Armaments
- Incredible Familiar (class-witch, level 8): feat: Enhanced Familiar
- Witch's Bottle (class-witch, level 8): feat: Cauldron
- Double, Double (class-witch, level 10): feat: Cauldron
- Witch's Communion (class-witch, level 10): feat: Witch's Charge
- Reflect Spell (class-witch, level 14): feat: Counterspell
- Clever Counterspell (class-wizard, level 12): feat: Counterspell
- Clever Counterspell (class-wizard, level 12): feat: Quick Recognition
- Reflect Spell (class-wizard, level 14): feat: Counterspell

#### A subclass (muse, order, racket, doctrine, patron tradition)

Read from an enum field with a words table, no field per subclass.

- Bardic Lore (class-bard, level 1): enigma muse
- Lingering Composition (class-bard, level 1): maestro muse
- Martial Performance (class-bard, level 1): warrior muse
- Versatile Performance (class-bard, level 1): polymath muse
- Esoteric Polymath (class-bard, level 2): polymath muse
- Loremaster's Etude (class-bard, level 2): enigma muse
- Song of Strength (class-bard, level 2): warrior muse
- Uplifting Overture (class-bard, level 2): maestro muse
- Courageous Advance (class-bard, level 4): warrior muse
- In Tune (class-bard, level 4): maestro muse
- Ritual Researcher (class-bard, level 4): enigma muse
- Versatile Signature (class-bard, level 4): polymath muse
- Assured Knowledge (class-bard, level 6): enigma muse
- Defensive Coordination (class-bard, level 6): warrior muse
- Harmonize (class-bard, level 6): maestro muse
- Eclectic Skill (class-bard, level 8): polymath muse
- Fortissimo Composition (class-bard, level 8): maestro muse
- Know-It-All (class-bard, level 8): enigma muse
- Reflexive Courage (class-bard, level 8): warrior muse
- Courageous Assault (class-bard, level 10): warrior muse
- Unusual Composition (class-bard, level 10): polymath muse
- Triumphant Inspiration (class-bard, level 14): warrior muse
- True Hypercognition (class-bard, level 14): enigma muse
- Resounding Finale (class-bard, level 16): maestro muse
- Studious Capacity (class-bard, level 16): enigma muse
- Deep Lore (class-bard, level 18): enigma muse
- Eternal Composition (class-bard, level 18): maestro muse
- Ultimate Polymath (class-bard, level 20): polymath muse
- Warpriest's Armor (class-cleric, level 2): warpriest doctrine
- Animal Companion (class-druid, level 1): animal order
- Leshy Familiar (class-druid, level 1): leaf order
- Storm Born (class-druid, level 1): storm order
- Untamed Form (class-druid, level 1): untamed order
- Forest Passage (class-druid, level 4): leaf order
- Leshy Familiar Secrets (class-druid, level 4): leaf order
- Snowdrift Spell (class-druid, level 4): storm order
- Grown of Oak (class-druid, level 6): leaf order
- Storm Retribution (class-druid, level 6): storm order
- Floral Restoration (class-druid, level 8): leaf order
- Wind Caller (class-druid, level 8): storm order
- Thunderclap Spell (class-druid, level 10): storm order
- Garland Spell (class-druid, level 12): leaf order
- Verdant Metamorphosis (class-druid, level 14): leaf order
- Impaling Briars (class-druid, level 16): leaf order
- Uplifting Winds (class-druid, level 16): storm order
- Brutal Beating (class-rogue, level 2): ruffian racket
- Clever Gambit (class-rogue, level 2): mastermind racket
- Distracting Feint (class-rogue, level 2): scoundrel racket
- Unbalancing Blow (class-rogue, level 2): thief racket
- Methodical Debilitations (class-rogue, level 10): mastermind racket
- Precise Debilitations (class-rogue, level 10): thief racket
- Tactical Debilitations (class-rogue, level 10): scoundrel racket
- Vicious Debilitations (class-rogue, level 10): ruffian racket
- Spirit Familiar (class-witch, level 8): divine or occult patron
- Stitched Familiar (class-witch, level 8): arcane or primal patron
- Plant Shape (class-druid, level 10): leaf order, or feat: Untamed Form

#### A divine font or a sanctification

Read from the existing `divine_font` and `sanctification` enum fields.

- Divine Castigation (class-cleric, level 1): holy or unholy trait
- Harming Hands (class-cleric, level 1): harmful font
- Healing Hands (class-cleric, level 1): healing font
- Versatile Font (class-cleric, level 2): harmful font or healing font
- Sacred Ground (class-cleric, level 4): harmful font or healing font
- Restorative Channel (class-cleric, level 8): healing font
- Sanctify Armament (class-cleric, level 8): holy or unholy trait
- Heroic Recovery (class-cleric, level 10): healing font
- Fast Channel (class-cleric, level 14): harmful font or healing font
- Eternal Bane (class-cleric, level 16): unholy
- Eternal Blessing (class-cleric, level 16): holy

#### Not machine-readable (listed for completeness)

These name a class feature, a spell, a deity fact or a character state the sheet does not hold; they stay in the feat's text. Debilitating Strike, sneak attack, Reactive Strike, arcane bond, arcane school, masterful hunter and similar are class features the sheet has no value for; "a familiar" and "an animal companion" are things a pick grants.

- Discordant Voice (class-bard, level 18): _Courageous Anthem_
- Perfect Encore (class-bard, level 20): magnum opus
- Deadly Simplicity (class-cleric, level 1): deity with a simple or unarmed attack favored weapon, trained with your deity's favored weapon
- Versatile Font (class-cleric, level 2): deity that allows clerics to have both fonts
- Maker of Miracles (class-cleric, level 20): miraculous spell
- Enhanced Familiar (class-druid, level 2): a familiar
- Storm Retribution (class-druid, level 6): _tempest surge_ order spell
- Disorienting Opening (class-fighter, level 8): Reactive Strike
- Resounding Bravery (class-fighter, level 8): bravery
- Lunging Stance (class-fighter, level 12): Reactive Strike
- Companion's Cry (class-ranger, level 4): an animal companion
- Deadly Aim (class-ranger, level 8): weapon specialization
- Side by Side (Ranger) (class-ranger, level 12): an animal companion
- Warden's Focus (class-ranger, level 12): warden spells
- Manifold Edge (class-ranger, level 18): hunter's edge, masterful hunter
- Masterful Companion (class-ranger, level 18): masterful hunter
- Ultimate Skirmisher (class-ranger, level 20): unimpeded journey
- Analyze Weakness (class-rogue, level 6): sneak attack 2d6
- Sly Striker (class-rogue, level 8): sneak attack
- Methodical Debilitations (class-rogue, level 10): Debilitating Strike
- Precise Debilitations (class-rogue, level 10): Debilitating Strike
- Tactical Debilitations (class-rogue, level 10): Debilitating Strike
- Vicious Debilitations (class-rogue, level 10): Debilitating Strike
- Bloody Debilitation (class-rogue, level 12): Debilitating Strike
- Critical Debilitation (class-rogue, level 12): Debilitating Strike
- Enhanced Familiar (class-witch, level 2): a familiar
- Familiar's Language (class-witch, level 2): a familiar
- Patron's Truth (class-witch, level 20): patron's gift
- Enhanced Familiar (class-wizard, level 2): a familiar
- Call Wizardly Tools (class-wizard, level 4): arcane bond
- Linked Focus (class-wizard, level 4): arcane bond
- Linked Focus (class-wizard, level 4): arcane school
- Bond Conservation (class-wizard, level 8): arcane bond
- Bonded Focus (class-wizard, level 14): arcane bond
- Superior Bond (class-wizard, level 14): arcane bond
- Archwizard's Might (class-wizard, level 20): archwizard's spellcraft

### Field count (decides whether every feat prerequisite is enforced)

Counted in `packages/ruleset-2e-remaster-orc/ruleset.json`: 121 fields (121 distinct ids), 86 of them hidden `feat_<id>` flags. Of the subclass fields, `class`, `divine_font`, `sanctification` and `witch_patron` exist; `bard_muse`, `ranger_edge`, `wizard_school`, `wizard_thesis`, `druid_order`, `rogue_racket` and `cleric_doctrine` do not, so all seven are new (4 plus 3).

Class feats and other feats named as a prerequisite by a class feat, counting one `feat_<id>` flag per class (the same-named feat of two classes is two flags, because the two entries are separate picks):

| Class           | Flags  | Feats                                                                                                                                                                                                                                                    |
| --------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bard            | 7      | Rallying Anthem, Well-Versed, Esoteric Polymath, Assured Knowledge, Courageous Assault, Courageous Advance, Harmonize                                                                                                                                    |
| Cleric          | 13     | Healing Hands, Domain Initiate, Emblazon Armament, Divine Castigation, Premonition of Avoidance, Raise Symbol, Replenishment of War, Advanced Domain, Versatile Font, Sanctify Armament, Channel Smite, Swift Banishment, Premonition of Clarity         |
| Druid           | 13     | Untamed Form, Animal Companion, Order Explorer, Mature Animal Companion, Incredible Companion, Verdant Weapon, Soaring Shape, Call of the Wild, Dragon Shape, Elemental Shape, Plant Shape, Wind Caller, Form Control                                    |
| Fighter         | 17     | Aggressive Block, Brutish Shove, Vicious Swing, Double Shot, Dueling Parry, Slam Down, Barreling Charge, Dueling Riposte, Incredible Aim, Lunge, Twin Riposte, Double Slice, Reflexive Shield, Opening Stance, Triple Shot, Twin Parry, Cut from the Air |
| Ranger          | 14     | Monster Hunter, Initiate Warden, Animal Companion, Favored Terrain, Mature Animal Companion, Double Prey, Warden's Boon, Camouflage, Distracting Shot, Twin Riposte, Master Monster Hunter, Incredible Companion, Far Shot, Shared Prey                  |
| Rogue           | 8      | Twin Feint, Poison Weapon, Nimble Dodge, Nimble Roll, Ricochet Stance, Predictive Purchase, Sly Striker, Perfect Distraction                                                                                                                             |
| Witch           | 5      | Witch's Armaments, Enhanced Familiar, Cauldron, Witch's Charge, Counterspell                                                                                                                                                                             |
| Wizard          | 1      | Counterspell                                                                                                                                                                                                                                             |
| **Class feats** | **78** | 75 distinct names; Animal Companion, Counterspell and Twin Riposte are named in two classes                                                                                                                                                              |

Non-class feats a class feat names: Shield Block (cleric Channeling Block; fighter Shield Warden and Quick Shield Block), Experienced Tracker (Swift Tracker), Quick Squeeze (Implausible Infiltration) and Quick Recognition (Clever Counterspell) need a new flag each (4). Pickpocket (Plant Evidence) already has `feat_pickpocket`. So N = 78 + 4 = 82.

`121 + 4 (bard_muse, ranger_edge, wizard_school, wizard_thesis) + 3 (druid_order, rogue_racket, cleric_doctrine) + 82 = 210 <= 240`

That 210 is the planning estimate. The generated ruleset has 234 fields of the Engine's 240 (the regression prints the count): the repeat copies' flags, the feat flags a sheet number reads, and the later keys (Familiar, Assured Knowledge, Versatile Performance, and the third Order Explorer and second Domain Initiate copies that `sameCopy` reads) came after it.

Verdict: the definition fits (the estimate left 30 fields to spare; the built ruleset leaves 6), so every prerequisite the Engine can express is enforced and the fallback in the design's "If the fields run out" section is not needed. The design budgeted 112 flags for class feats after the seven subclass fields; the real need is 82. This binds Tasks 3 to 10: every feat in the table above gets a hidden `feat_<id>` field, and the four subclass-granted feats in the list above (Untamed Form, Animal Companion (Druid), Domain Initiate, Shield Block) set theirs when the subclass pick grants them. Nothing stays text for lack of fields; the prerequisites that stay text are the ones listed under "Not machine-readable" (they name a class feature or deity fact, not a field problem). The built ruleset leaves 6 fields: a later release that adds fields must find room first.
