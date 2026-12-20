# Marinara Agents

Official downloadable agents and capability packages for [Marinara Engine](https://github.com/Pasta-Devs/Marinara-Engine).

Marinara Engine starts lightweight: a fresh installation contains no optional agents. Open **Agents → Download Agents** on desktop or mobile to browse this catalog, read what each package does, and install only the features you want. Installed packages appear in the normal Agents panel and the chat modes they support. You can update or uninstall them from the same catalog. Restart Marinara Engine when the installer asks you to do so.

Across its Engine compatibility lanes, the stable catalog currently contains **46 first-party packages**, grouped below by the sections in Agent Organizer. Staging-only previews below are additional and are not included in these stable counts. Most packages support **Marinara Engine v2.3.0+**; Storyboard requires **v2.4.2**; Haptic Feedback requires **v2.4.3**; Beholder and Relationship Tracker require **v2.4.4**; Story Writer requires **v2.5.1** and Capability API **1.386**; Otome Hearth and Wordle need Capability API **1.386**, so they install on **v2.5.2** or newer; Saucelings needs Capability API **1.341** (**v2.5.1** or newer); Quartermaster needs Capability API **1.867** and Gacha Forge and Slurp need **1.868**, so all three install on the first Engine release after **v2.5.3**; and 2D Avatars and 3D Avatars need Capability API 1.73, so they install on the first Engine release after **v2.5.0**. Noodle, Slurp, Calls, World Maps, Long-Term Memory, Memory Nag and the eight Conversation games use the Engine's own code instead of carrying copies of it, so most current versions need Capability API 1.341 and also install on the first Engine release after **v2.5.0**; an older Engine keeps the version it already has. World Maps needs Capability API **1.865**, which opens the Engine's dropdowns above its full-screen editor, so it installs on the first Engine release after **v2.5.3**. Noodle and Calls need Capability API **1.867**, which hands packages the Engine's pictures by the address it serves them at, so they install on the first Engine release after **v2.5.3** too. Every package accepts compatible Engine v2 and v3 releases below **v4.0.0**. Each Engine release sees only the packages compatible with its major version. Users upgrading from an older Engine keep every feature that was available before the package split. Migration downloads matching packages once and preserves existing chat selections, agent settings, runtime data, and history.

The current Character Tracker, Custom Tracker, Inventory Tracker and World State packages require **Engine v2.5.3** with **Capability API 1.852** or newer; Persona Stats 1.2.0 requires **Capability API 1.854**. Older hosts keep their installed versions; these updates use one incremental output contract. Long-Term Memory 1.8.0 requires **Capability API 1.866**, which the first Engine release after **v2.5.3** brings; an older Engine keeps the Long-Term Memory it has.

## Official catalog

<!-- Preserve links to the former category headings. These compatibility categories now share the store-section listing below. -->
<a id="writer-agents"></a>
<a id="tracker-agents"></a>
<a id="misc-agents"></a>

### Apps

| Agent | Package | What it does |
| --- | --- | --- |
| Gacha Forge | [`gacha-forge`](packages/gacha-forge/manifest.json) | A complete gacha game mode: describe a world and it builds the rest — banners to pull on, a generated cast, story chapters told by a visual-novel narrator, and the battles, gear, bonds and events that grow around them, all from **Home → Gacha Forge**. |
| Noodle | [`noodle`](packages/noodle/manifest.json) | A pretend social network where your characters post, share photos, and talk about your chats, available after installation from **Home → Noodle**. |
| Otome Hearth | [`otome-forge`](packages/otome-forge/manifest.json) | An otome game in its own Home tab, made from your own characters: love interests who remember what you chose, their texts on your phone, dates and mini-games, and wishes for outfits and memories paid for only with Starlight you earn. Set up a story from a premise, a persona and two to five love interests of any gender, with content settings, Lines & Veils and an 18+ gate. Play main chapters that build to a confrontation or a warm Closer, and a route for each love interest; each one remembers only what they saw or were told. Home shows the one you pick with a message of the day, each has a private phone thread, wishes bring their Memories and looks to the Wardrobe and Album, the Shop sells gifts to give on dates and a figurine of each love interest, and Games offers Read Them, Read Me, Tarot night, a Photo Shoot, a Claw Machine and Kitty Cards. Remind Me keeps their days, with an opt-in period tracker kept only in your browser. Works without images or sound; see the [play guide](packages/otome-forge/README.md) for what each action costs. From **Home → Otome Hearth**. Needs Capability API 1.386. |
| Saucelings | [`saucelings`](packages/saucelings/manifest.json) | A Tamagotchi-style pet in **Home → Saucelings** and on the Home widget grid: pick a character to look after an egg, let their personality drive their care schedule, cover the gaps they miss, and watch its temperament shift. Keep paintings in an Album, retire elders to a Menagerie, and find eggs while you chat. |
| Slurp | [`slurp2`](packages/slurp2/manifest.json) | A private social app for your characters: turn characters and personas into Creators, post public or locked photos, and watch a simulated audience follow, subscribe, unlock, comment, and message them, from **Home → Slurp**. Tuned for an adult experience by default. |
| Story Writer | [`story-writer`](packages/story-writer/manifest.json) | A co-writing book in its own Home tab: pick a connection, your characters, personas and lorebooks, describe the story, and the model writes it chapter by chapter while you guide it with an author's note and edit anything on the page. Book or e-book look, light or dark; every story is saved so you can start new ones and come back to old ones, from **Home → Story Writer**. Needs an Engine with Capability API 1.386. |

### Chat games

| Agent | Package | What it does |
| --- | --- | --- |
| 8-Ball Pool | [`eightball`](packages/eightball/manifest.json) | Adds a complete Conversation-mode 8-Ball Pool table and `/8ball` command. |
| Blackjack | [`blackjack`](packages/blackjack/manifest.json) | Adds a Conversation-mode blackjack table and the `/blackjack` command: you and up to six characters play against the house, with an optional character dealer who calls the rounds. On an Engine with Capability API 1.827 or newer, characters can start a game while its switch under Chat Settings → Agents → Commands is on. |
| Chess | [`chess`](packages/chess/manifest.json) | Adds a Conversation-mode chess board and `/chess` command. |
| Poker | [`poker`](packages/poker/manifest.json) | Adds No-Limit Texas Hold'em for Conversation chats and the `/poker` command. |
| Rock-Paper-Scissors | [`rock-paper-scissors`](packages/rock-paper-scissors/manifest.json) | Adds best-of-three, five, or seven Conversation matches and the `/rps` command. |
| Tic-Tac-Toe | [`tic-tac-toe`](packages/tic-tac-toe/manifest.json) | Adds one-on-one Conversation matches and the `/tictactoe` command. |
| UNO | [`uno`](packages/uno/manifest.json) | Adds a complete Conversation-mode UNO table and `/uno` command. |
| Wordle | [`wordle`](packages/wordle/manifest.json) | Adds a daily Conversation-mode Wordle and the `/wordle` command: each chat has one word a day, and you and up to seven characters race for it on your own boards, seeing each other's colors but not the letters until the game is over. Results and daily streaks are kept per chat, and each seat gets one go a day. On an Engine with Capability API 1.827 or newer, characters can start today's game while its switch under Chat Settings → Agents → Commands is on. Needs Capability API 1.386. |

### Writing help

| Agent | Package | What it does |
| --- | --- | --- |
| Card Evolution Auditor | [`card-evolution-auditor`](packages/card-evolution-auditor/manifest.json) | Suggests character card updates when the story changes a character, for you to approve. |
| Continuity Checker | [`continuity`](packages/continuity/manifest.json) | Fixes mistakes about places, time, and physical details in AI messages without changing the story. |
| Narrative Director | [`director`](packages/director/manifest.json) | Gives the story a push in a new direction when you ask for it. |
| Prose Guardian | [`prose-guardian`](packages/prose-guardian/manifest.json) | Removes banned words, repetition, and unwanted writing habits from AI messages without changing what they say. |

### Memory & lore

| Agent | Package | What it does |
| --- | --- | --- |
| Knowledge Retrieval | [`knowledge-retrieval`](packages/knowledge-retrieval/manifest.json) | Finds what matters for the current scene in your lorebooks and gives the AI a short summary of it. |
| Knowledge Router | [`knowledge-router`](packages/knowledge-router/manifest.json) | A cheaper Knowledge Retrieval: picks the lorebook entries that fit the scene and gives them to the AI as they are. Works best with big lorebooks whose entries have short descriptions. |
| Memory Nag | [`memory-nag`](packages/memory-nag/manifest.json) | Remembers loose ends from your roleplay, like promises and open questions, and reminds the AI when they matter. |
| Lorebook Keeper | [`lorebook-keeper`](packages/lorebook-keeper/manifest.json) | Saves important story facts, characters, places, and world changes to the chat's lorebook as you play. |
| Long-Term Memory | [`long-term-memory`](packages/long-term-memory/manifest.json) | Remembers important things from your chats, characters, and lorebooks, and brings them back when they matter. |

### Trackers

| Agent | Package | What it does |
| --- | --- | --- |
| Beholder | [`beholder`](packages/beholder/manifest.json) | Keeps track of what each character is wearing and holding, plus any injuries, so the story stays consistent. You can check it on a paper doll from the roleplay toolbar. Works with big online models, or with the free Beholder model that runs privately on your computer. |
| Character Tracker | [`character-tracker`](packages/character-tracker/manifest.json) | Tracks who is in the scene and how each character looks, feels, and acts, plus stats like HP. |
| Custom Tracker | [`custom-tracker`](packages/custom-tracker/manifest.json) | Tracks anything you want during the roleplay, like money, counters, or flags. |
| Inventory Tracker | [`inventory-tracker`](packages/inventory-tracker/manifest.json) | Keeps track of your money, gear, and what you're carrying. |
| Persona Stats | [`persona-stats`](packages/persona-stats/manifest.json) | Tracks your persona's status bars and current condition, and optionally RPG pools, outfit and custom fields, as the story goes on. |
| Quest Tracker | [`quest`](packages/quest/manifest.json) | Keeps track of your quests, their goals, and their rewards. |
| Quartermaster | [`quartermaster`](packages/quartermaster/manifest.json) | An RPG character sheet and inventory for Roleplay: equip gear around your persona's portrait, save outfits, get AI art for items, and let it keep everything in step with the story. |
| Relationship Tracker | [`relationship-tracker`](packages/relationship-tracker/manifest.json) | Tracks how the characters and your persona feel about each other. |
| World State | [`world-state`](packages/world-state/manifest.json) | Tracks date, time, weather, location, temperature, and custom world details. |

### Adventure tools

| Agent | Package | What it does |
| --- | --- | --- |
| World Maps | [`hierarchical-maps`](packages/hierarchical-maps/manifest.json) | Adds world maps to Roleplay and Game, from whole regions down to single rooms, with art and travel between places. |
| Combat | [`combat`](packages/combat/manifest.json) | Manages combat encounters, initiative, HP tracking, and turn-based actions. |
| CYOA Choices | [`cyoa`](packages/cyoa/manifest.json) | Offers a few choices after each AI message, like a Choose Your Own Adventure book. Click one to send it as your reply. |

### Pictures & sound

| Agent | Package | What it does |
| --- | --- | --- |
| Background | [`background`](packages/background/manifest.json) | Selects the best existing scene background from your library. |
| Illustrator | [`illustrator`](packages/illustrator/manifest.json) | Creates images and videos, with optional automatic Roleplay backgrounds for new scene locations. |
| Immersive HTML | [`html`](packages/html/manifest.json) | Adds HTML/CSS/JS visual effects to AI messages. |
| Music DJ | [`spotify`](packages/spotify/manifest.json) | Plays music that fits the mood of the story, from Spotify, YouTube, or your own Game Assets music. |
| Procedural Music | [`procedural-music`](packages/procedural-music/manifest.json) | Composes an endless soundtrack with Web Audio instead of playing files, with Music DJ picking the mood and Game Mode changing it for combat and calm scenes. |
| Storyboard | [`storyboard`](packages/storyboard/manifest.json) | Turns Game and Roleplay scenes into storyboards of still images or short animations. |

### Characters come alive

| Agent | Package | What it does |
| --- | --- | --- |
| Expression Engine | [`expression`](packages/expression/manifest.json) | Changes character sprites to match how they feel. |
| 2D Avatars | [`2d-avatars`](packages/2d-avatars/manifest.json) | Shows your characters and personas as animated 2D avatars that blink, talk, and change faces with each reply, from your sprites or a mesh avatar file. |
| 3D Avatars | [`3d-avatars`](packages/3d-avatars/manifest.json) | Shows your characters and personas as animated 3D models that blink, talk, and change faces with each reply, from VRM model files, such as ones made in VRoid Studio. |
| Calls | [`conversation-calls`](packages/conversation-calls/manifest.json) | Adds live audio/video calls, microphone transcription with captions of what you say, and character video presence. |
| Echo Chamber | [`echo-chamber`](packages/echo-chamber/manifest.json) | Simulates a streaming-style audience chat reacting to Roleplay in real time. |
| Haptic Feedback | [`haptic`](packages/haptic/manifest.json) | Controls connected intimate toys to match what happens in the story. Needs Intiface Central running on your computer, with your toy connected there first. |

For complete mode, lifecycle, and settings documentation for every package, see the Engine's [Downloadable Agents Reference](https://github.com/Pasta-Devs/Marinara-Engine/blob/staging/docs/agents/built-in-agents.md).

To give World Maps a reference lorebook for one chat, update both the Engine and World Maps, then open **Chat Settings → Agents → World Maps** and turn on **Attach lorebook for the specific agent**. Matching entries are supplied only to that chat's map creation, replacement, expansion and prompt previews. The map builder's explicit lore sources still apply; global map templates have no chat attachment.

For manual-only Illustrator on the updated Engine staging build, set **Run Interval** to **0** in its setup or when adding it to a chat. This stops automatic Illustrator runs, including automatic scene backgrounds, while keeping the **Gallery → Illustrate** and **Background** actions available. The default remains **5**; choose a positive interval to resume automatic runs. This is an Engine scheduling option, so no Illustrator package update is required.

Slurp offers **Image context for reactions** in settings for fan reactions and creator replies: **Auto** prefers the stored image prompt and falls back to vision, **Stored image prompt only** uses that prompt only, and **Vision** describes the image. Public fans do not receive locked images. Manual creator refresh shows how many requests remain.

When breaking a Slurp couple up, choose whether they keep the usual breakup history, **Move on** without dwelling on it, or **Forget the relationship** in future posts and chats. For existing exes, **Stir → Nudge a couple** can move them on or forget the relationship. Published posts and messages stay. Where Undo is offered, use **Recent plays → Undo** to restore the previous choice.

### In development

These packages are being built in this repository but are not ready for the stable catalog yet. A package is either **in development** (hidden from every Engine channel) or **staging only** (offered to Engine `staging` testers, hidden from stable `main` users). See [Contributing § Packages that are not ready for everyone](CONTRIBUTING.md#packages-that-are-not-ready-for-everyone).

| Package | ID | Availability | Status |
| --- | --- | --- | --- |
| Modern Life Sim | [`modern-life-sim`](packages/modern-life-sim/manifest.json) | Staging only | A modern life sim in its own Home tab: a town on a clock, a job, rent and needs, and a cast drawn from your character cards whose relationships grow scene by scene, with a visual-novel narrator for the scenes that matter. Alpha; offered to Engine `staging` testers from **Home → Life Sim**. |
| Pixelforge | [`pixelforge`](packages/pixelforge/manifest.json) | In development | A pixel-art RPG world for Game Mode that you walk around in. Pick a setting, like a cozy village or a sci-fi colony, then explore, talk to NPCs, and let the Game Master narrate. Under active development; not yet listed for users. |
| 2e Remaster (ORC) | [`ruleset-2e-remaster-orc`](packages/ruleset-2e-remaster-orc/manifest.json) | Staging only | Play Game Mode by the 2e Remaster rules: checks with proficiency ranks and four degrees of success, a character sheet, the core book's ancestries, heritages, backgrounds, classes, feats, spells and gear, and a guided builder for levels 1 to 20. Fights use three actions a turn, Strikes against Armor Class, shields, some class features, 61 castable spells and dying, against opponents the Game Master invents; there is no bestiary yet. Ships only data, no Agent and no code. Needs Capability API 1.876, which today means the Engine `staging` branch. Not affiliated with or endorsed by Paizo Inc. See its [README](packages/ruleset-2e-remaster-orc/README.md). |
| 5e (SRD 5.1) | [`ruleset-5e-2014`](packages/ruleset-5e-2014/manifest.json) | Staging only | Play Game Mode by the 5e rules (SRD 5.1): ability checks, saving throws, a full character sheet with spells and class features, and 5e combat against 323 monsters, on a battle board or without positions, in 12 languages. Ships only data, no Agent and no code. Needs Engine 2.5.1 with Capability API 1.812, which today means the Engine `staging` branch. See its [README](packages/ruleset-5e-2014/README.md). |

### Localization sources

Every downloadable package keeps its canonical user-visible metadata in `packages/<id>/locales/en.json`. These catalogs cover package and Agent names and descriptions plus selectable named prompt options, while deliberately excluding model instructions. Translators can add partial BCP 47 catalogs such as `ko.json`; untranslated fields fall back to English once Engine-side catalog localization support consumes them. See [Contributing](CONTRIBUTING.md#localizing-package-metadata) for the format and validation workflow.

Package-owned interfaces maintain their UI catalogs separately. The metadata catalogs prepared here do not change the Engine's catalog schema or runtime behavior on their own.

## Package trust and storage

The Engine downloads only entries from its Engine-major lane in this official HTTPS catalog, validates the catalog schema, checks Engine version compatibility, verifies the archive SHA-256 checksum, rejects unsafe archive paths and undeclared files, validates each declared file hash and size, and installs atomically into the Engine data directory. Installed packages remain available offline. Server-capability packages run with their declared permissions and require a restart when their runtime changes.

Package source and reproducible build scripts live in this repository instead of the base Engine distribution. Generated artifacts are published under [`artifacts/`](artifacts/), package manifests under [`packages/`](packages/), and machine-readable catalogs under [`catalog/`](catalog/). Engine 2 uses [`catalog/v2/catalog.json`](catalog/v2/catalog.json), Engine 3 uses [`catalog/v3/catalog.json`](catalog/v3/catalog.json), and [`catalog/catalog.json`](catalog/catalog.json) remains the legacy Engine 2 alias.

Catalog entries retain the compatibility categories `writer`, `tracker`, and `misc`. Agent Organizer groups packages by the store sections used above, with banners, icons and optional preview screenshots published from [`store/`](store/) through a separate `store.json` sidecar. The square Professor Mari covers under [`artwork/agent-covers/`](artwork/agent-covers/) still supply catalog `iconUrl` values for consumers that use them. Both asset sets remain maintained; changing catalog artwork does not require repackaging agent code. See [Store data](CONTRIBUTING.md#store-data) for the image layout and rebuild instructions.

Conversation mode's About Me profile and `update_about_me` tool are built into Marinara Engine. They are not agents and must not be published in this catalog.

## Contributing

Agent ideas, bugs, documentation corrections, and package improvements are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before starting: contributions begin with an issue and target the `staging` branch. Engine staging users automatically consume Agents staging for package testing. Every ready PR must pass validation and Dottore Review; outside and first-time contributors also need an approving review from `SpicyMarinara`. Only `SpicyMarinara` promotes tested staging work to `main`.

## Maintainer build

Build the shared package snapshot and all feature bundles from a neighboring Marinara Engine checkout:

```bash
node scripts/build-agent-catalog.mjs
node scripts/build-feature-packages.mjs
node scripts/build-ruleset-packages.mjs
node scripts/test-catalog-lanes.mjs
node scripts/validate-package-locales.mjs
node scripts/validate-catalog.mjs
```

The build records generic Engine source dependencies needed by feature packages under `sources/engine`. Package-owned implementations stay with their package; for example, World Maps, Long-Term Memory, and Noodle source live under their respective `packages/<id>/src/engine/` trees and are overlaid on those generic dependencies during each build. Package clients and servers take the Engine's stores, libraries and services from the running Engine instead of bundling copies (see [Using the Engine's host](CONTRIBUTING.md#using-the-engines-host)). Noodle and Slurp compile only the utility classes their own interfaces use, against the Engine's live theme, so they follow it when it changes.

---

## Community & Support

- [**Join our Discord**](https://discord.com/invite/KdAkTg94ME) — Chat, get help, share characters, and give feedback
- [**Support on Ko-fi**](https://ko-fi.com/marinara_spaghetti) — Help keep the project alive

---

## Contributors

<p align="left">
  <a href="https://github.com/Pasta-Devs/Marinara-Agents/graphs/contributors">
    <img src="https://contrib.rocks/image?repo=Pasta-Devs/Marinara-Agents" alt="Marinara Agents contributors" />
  </a>
</p>

<p align="left">
  Made with <a href="https://contrib.rocks">contrib.rocks</a>.
</p>

---

## License

[AGPL-3.0](LICENSE)
