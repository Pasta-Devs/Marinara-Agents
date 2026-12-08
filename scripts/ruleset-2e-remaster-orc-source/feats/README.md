# Feat source inventory (0.2.0)

Names, levels and prerequisites of every Player Core (2023 Remaster) ancestry, general and skill feat, read from the Archives of Nethys feat lists (https://2e.aonprd.com/Feats.aspx, trait pages for each ancestry and for the General and Skill traits, source Player Core, https://2e.aonprd.com/Sources.aspx?ID=216). The data files in this folder are empty arrays until the feat tasks fill them. Class feats (0.3.0), archetype feats, and feats from any other book are not listed.

## Own-words rule

The same rule as the parent README: write every sentence fresh, copy no rules text from the book or the Archives of Nethys, and use no Reserved Material (deity, place, organisation or named-character names, or the word "Pathfinder"). This inventory holds names, levels and short prerequisite facts only.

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
| **All**                      | **312** |

The design estimate was near 270; the real count is 312.

## Notes

- `general.json` holds the general feats without the Skill trait; `skill.json` holds the feats with the Skill trait.
- The `ancestry-<id>.json` files hold feats whose ancestry trait is that ancestry. A versatile heritage file holds only feats carrying that heritage's own trait. AoN's Aiuvarin and Dromaar lists also show the Elf and Orc feats (a character with that heritage can take them); those are not repeated in `versatile-elf-blooded.json` and `versatile-orc-blooded.json`. AoN uses the Remaster names Aiuvarin and Dromaar for the elf-blooded and orc-blooded heritages.
- The human file carries Cooperative Nature and the other human feats; Adopted Ancestry is a general feat.
- Universal ancestry feats (AoN trait page Traits=467, 32 results) were checked: none comes from Player Core (the sources are Season of Ghosts, Impossible Lands and one adventure), so there is no `universal.json`.
- The elf-blooded (Aiuvarin) and orc-blooded (Dromaar) lists were read again by their own trait column: Aiuvarin has Earned Glory, Elf Atavism, Inspire Imitation, Supernatural Charm (4); Dromaar has Monstrous Peacemaker, Orc Sight (2), and nothing else from Player Core.
- Tusks is also printed in the Character Guide; it is listed because Player Core prints it.
- Prerequisites below are shortened and are facts only. "Trained in X" prerequisites of several skills read "any of" those skills.
- Names to rewrite: First World Magic (ancestry-gnome) and First World Adept (ancestry-gnome) name a plane (the First World), which is a setting place name; give them neutral ids and names (for example "fey-realm-magic") rather than the raw name. Call of the Green Man (ancestry-leshy) names a folkloric figure; rewrite it without the figure. No other name contains a deity, place, organisation, named character or the word "Pathfinder". Blessed Blood (Nephilim) and Reckless Abandon (Goblin) carry the ancestry in brackets only to tell them from other feats of the same name; drop the brackets in the ids. Hellspawn (versatile-nephilim) holds the name of a plane (Hell), so it is Infernal Spawn (`infernal-spawn`) here, and the prerequisites of Fiendish Magic and Slip Sideways say so.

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
