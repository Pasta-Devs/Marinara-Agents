## In the phone apps (1.29.2)

Gacha Forge also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.

This release requires Engine Capability API 1.877, so it installs on the first Engine release after v2.5.4. Older Engines keep the Gacha Forge they have.

## Reading a conversation while Home updates (1.29.1)

A conversation stays on the newest message when its text wraps during a Vigor refill or a message notice. If you scroll up to read older messages, you keep your place.

## The game's server on standard web routes (1.29.0)

Gacha Forge's server answers the game through Marinara's standard web routes instead of the older route system. Every route keeps its address and answers as before, so nothing changes in play and your worlds, units, saved clips and voice lines stay as they are.

This release requires Engine Capability API 1.868, so it installs on the first Engine release after v2.5.3. Older Engines keep Gacha Forge 1.28.0.

## Saved clips and voice lines in Gacha Forge's own folder (1.28.0)

Banner animations and combat voice lines are kept in `data/package-data/gacha-forge`, Gacha Forge's own folder in Marinara's data folder. The first start after updating from an earlier version copies them there from `data/capability-package-data/gacha-forge`, checks every copy, and leaves the old folder as it was. Saved clips keep their links, so nothing is generated or paid for again. If the copy fails, 1.28.0 doesn't start: Marinara goes back to the Gacha Forge you had, or shows the reason in **Agent Organizer**.

This release requires Engine Capability API 1.866, so it installs on the first Engine release after v2.5.3. Older Engines keep Gacha Forge 1.27.11.

## Faces and worn outfits as image references (1.27.1)

Scene, banner and Bond art now sends two references for each character in the picture: who they are, then what they wear. Who they are is their Engine character card's avatar, your persona's avatar for the protagonist, or, without either, the unit's saved portrait. What they wear is the image of the outfit they have on, sent only when the picture paints them in it, so the image never contradicts the prompt. Gacha banners and Bond backgrounds now paint a unit in the outfit it has on while **Outfits** is on, as chat photos already did unless the message says what they wear; a unit with nothing on keeps its whole look. Story scenes, key images and story event art paint the outfit, and send it, only when **The story uses worn outfits** is on (it is off by default) and the scene does not dress them itself; otherwise they paint the default clothes and send the face alone. Before, a character card's unit sent only its card avatar, so its outfit never reached the painter, and a unit without a card sent its outfit in place of its face, even in a picture that painted its default clothes.

Every face goes before any outfit, and at most four images are sent, which is what the Engine's image route keeps. A provider may keep fewer (for example xAI and NanoGPT three; Stability, Together, Atlas Cloud, Automatic1111 and OpenRouter's image models other than GPT Image only the first; NovelAI models other than V4.5 none), so faces are what survive. When the limit leaves out an outfit or a face, the server log says how many. A new portrait, an enemy portrait or a new outfit is painted from the character's face alone, so the outfit they have on now no longer leaks into a new look. Expression portraits still edit the image the story shows. Art already painted is unchanged.

## Hard and Very Hard for finished story events (1.27.0)

A story event is still played on Normal first. Once all its scenes and fights are played, its map opens **Hard**, and once every fight is won on Hard, **Very Hard**, with the same pills, locks and **Recommended BP** as a main chapter. Hard and Very Hard list only the event's fights. They are the fights designed when you played Normal, so no new fight is designed and no model is asked for one, calibrated like the main chapter after the one the event followed: 1.5 and 2 times Normal's power. Each costs 5 Vigor to start, and its first win on each difficulty pays what a main chapter's Hard or Very Hard fight pays: 750 Funds and 150 Aether, or 1,000 and 200, with 300 rank XP and the Hard clear achievements and pass tasks. A fight won on its difficulty does not load or start again, so it pays once. Each difficulty keeps its own progress, and a save from before 1.27.0 opens Hard straight away for an event it finished. The event's own rewards are still Normal's.

They can be played while the event runs and Seasonal events is on. Once the event ends or Seasonal events is turned off, their fights close as Normal's new progress does, and what you won stays. Hard never holds the main story.

In **Chapters**, a finished event shows a cleared chapter's N, H and V marks, and **Enter event** while its Hard fights are open. **Events → Story events** counts its Hard and Very Hard wins. A story event's Normal nodes no longer list a chapter's Funds, Aether and rank, which an event never paid: they show their Vigor cost, and the event's rewards stay on its card. Opening a played event's map no longer waits for a scene being written elsewhere in the world.

## Played story events in Chapters, and fights that say why they can't start (1.26.3)

A story event you have played now sits in **Chapters** right after the chapter it followed, the way a finished Character Story does. Before, it was listed only under **Played story events** below the next chapter, so a finished event seemed to be missing from the timeline. Its card reads **Story event · Done** once all seven scenes and three fights are played, **Ended** when its run closed first, or **Paused** while Seasonal events is off and the event is still running. **Revisit played scenes** opens its map to read the played scenes again; reading changes nothing. Events and Character Stories that followed the same chapter appear in the order you opened them, which is the order the story remembers them in; a Character Story part from before 1.8.12, which has no opening time, comes first. Before, several Character Stories after one chapter were sorted by name. **Events → Story events** also offers **Revisit played scenes** for a finished event instead of **Continue event**. The list below the next chapter now keeps only an event that can start but is not offered in **What happens next**, and an open event while a Character Story holds the main story.

Story events are played on Normal only: their progress, fights and rewards have no Hard. Since 1.18.0 the event's map was meant to hide the Normal, Hard and Very Hard pills, but they stayed visible, so once the event was finished, Hard unlocked and listed its fights with **Start**. Those fights were already cleared on Normal, so the server refused to start them, and **Start battle** on their briefing did nothing. The event's map now draws no difficulty pills, and a cleared event fight is turned away before its briefing, with the reason on screen.

Any fight whose start is refused, in a chapter, Character Story, story event, Materials or the Tower, now shows why on the fight screen, with **Retry**, which loads the fight again, and **Back**. Before, only a lack of Vigor was shown, and any other refusal left an enabled **Start battle** that did nothing.

Two older ways for **Start battle** to do nothing are fixed too. A start refused for lack of Vigor kept that fight's cost on every later briefing until some start succeeded, so a cheaper fight read, say, "7 of 10" with **Start battle** disabled; each briefing now reads its own fight's cost. And a chapter, Character Story or story event start still waiting for its answer when you switched worlds left every **Start battle** in the new world doing nothing until a reload; switching worlds now drops the old start, and its late answer, or that of a Materials or Tower start, no longer reaches the new world.

## A forged chapter waits for an open story event (1.26.1)

A chapter you forged before starting the season's story event no longer keeps pre-forging while the event holds it. The scene being written when the event started is kept; after it, the chapter's pre-forge reads as off until the event is finished, ends or Seasonal events is turned off. Then the chapter's map shows its pre-forge as stopped. Press **Continue** there to pick up where it stopped (after a reload, opening the chapter picks it up by itself). A big choice that chapter had already written no longer stops you from starting the event from **Events → Story events**, pauses the event's pre-forge or refuses the event's scenes. Once the event is done, that choice waits for you in the chapter and holds the main story as before.

While story memory is not ready and the full story history stands in for it, a companion chat, a character's message, a Character Story's plan and its scenes now know only what you have played. Before, that history read every scene document that existed, so scenes pre-forge wrote ahead, and a **Compress** summary of a chapter or Character Story that was written but not yet played, reached them. Chapters you finished, their summaries, and the scenes you played of the current one are unchanged. A Compress merge now refuses a Character Story that is not played to its end, as it already refused a chapter.

## Story events in What happens next, pre-forged (1.26.0)

When the season's story event can start and the next chapter is not forged yet, **Chapters → What happens next** offers it beside the next chapter and any Character Story offer, so you can choose it there instead of the next chapter. **Events → Story events** still opens it too, and is where you start it when the next chapter is already forged but not started, or a Character Story is open. It can start once no main chapter or Character Story part is half played. Starting it works like starting a Character Story: the loader names the event, its chapter map opens, and the next chapter waits. While the event is open, its card (Story event · Open) takes the next chapter's place, and opening a chapter or Character Story it holds takes you to the event.

With **Pre-forge story** on, a started event is pre-forged like a chapter. Its scenes are written ahead in the background at no Vigor cost, each fight is designed right after the scene before it, and **Story and images** also paints each scene's places and key image. The event's map shows the pre-forge bar with **Cancel**, **Continue** and **Resume**, and written scenes can be played while the rest is written. Opening a scene or fight that pre-forge is writing joins that work instead of asking for it twice. A pending big choice pauses it, as it pauses a chapter's. Once the event ends or Seasonal events is turned off, pre-forge stops and paints nothing more; played scenes stay readable.

## Fight loading, Formation swaps and memory that keeps going (1.25.2)

A seasonal story event's fights load again in a world where a chapter or Character Story was regenerated. Before, every event fight in such a world stopped at "Couldn't set up the battle.", and Retry repeated the same refusal, because the fight's request was the one event request sent without the story's version. A fight that can't be set up now also shows the reason the server gave, and a story changed in another tab says to reopen it.

Backing out of a fight while it is still loading and entering another one now loads the new fight. Before, the first fight's late reply replaced it, so the fight you left was shown and could be started. A fight request that never answers no longer blocks every later fight either, and Back from a loading Materials or event fight frees those screens at once.

In Formation, a two-unit move (a planned swap, or a Swap effect) seats both units before either one's passive fires, so a revive, Swap, Shuffle or Echo it sets off never sees the seat the mover left as free, and no row ever holds four. A revive returns the fallen unit to the row it fell in when that row has room, otherwise to the other row, or not at all when both are full; a unit revived in another row, or moved by a Shuffle and then defeated, is now drawn where it really is. Fights started before 1.25.2 are scored by the rules they started under.

While the shared overview is behind or set aside, the chapters it does not cover are sent as their summaries. On a small model these could leave too little room for the reply, which then failed. Now older chapter summaries are left out, oldest first, only when the reply would otherwise get less than its 8,192-token minimum. The newest chapter summary, and every Character Story and story event, always stay. A prompt that fits keeps every summary, unchanged.

When an earlier chapter has no summary yet (memory is still catching up, or waits for Retry), the full story history is sent instead. It grew with every chapter, so after a few dozen chapters most models refused it. Now its oldest chapters are left out first, then its oldest Character Stories and story events, only when the reply would otherwise get less than its 8,192-token minimum. The previous chapter and everything after it, the scene so far and your saved decisions always stay, and a history that fits is sent unchanged. Without a known context window the history is still sent whole.

Story memory also no longer stops for good when a chapter, Character Story or event it already summarized reads differently later, for example after an update changes how stored scenes are rendered. Before, it stopped summarizing at that source, so a few chapters later every prompt fell back to the full history. Now the first memory of that source stays canon, the overview built over it stays valid, and later chapters keep being summarized. A replay still never rewrites first play, and a chapter reset on purpose (regenerating an unfinished chapter) still replaces its memory.

## Play while pre-forging and smoother upgrades (1.25.1)

While pre-forge writes a chapter, its map stays playable. Cleared scenes keep **Read again**, the current fight can be started, and the current scene can be played as soon as it is written; later scenes show Written, Writing… or Queued under the pre-forge bar. A scene you reach before it is written waits for pre-forge, which writes it at no Vigor cost. Coming back to the map picks up the progress, so that scene turns into Play once it is written. Pre-forge Cancel stays available until the last scene is written.

Opening a weapon's page from a character's Gear tab, or a relic's **Upgrade** from Gear or Inventory, keeps the current view until the new one has loaded and then crossfades, instead of cutting to an empty loader while the server is busy. The relic being upgraded is shown at full strength in the feed grid. Weapons still have no artwork of their own; their page shows the weapon-type silhouette.

## Story memory recall (1.25.0)

Story memory recalls by meaning as well as by words. When the Engine has an embedding model, each saved memory gets a vector in the background and recall compares meaning alongside words; without one, recall uses words alone. Recall waits at most 1.5 seconds for the embedder, then continues on words.

Recall searches with what was just played or said: the end of the current chapter so far (or of the previous chapter before the first scene), the last fight's outcome, and in a chat the messages you sent since the companion last replied. The chapter plan is only a weak extra cue. Names count for more than common words, except the names of whoever is talking.

Only clearly relevant memories are recalled: up to three chapter summaries and up to three side memories (Character Stories, story events and chats together), within a tenth of the model's context alongside the overview. Conversations a prompt already lists among its newest are not recalled a second time.

A unit's chats stay private and are no longer folded into the shared overview. They are recalled in that unit's own chats, its Character Story planning, scenes and story events it is in, and when a main chapter is planned; never in another unit's chat or in a fight. Another unit's Character Story reaches a chat only once the shared overview covers it, and its decisions are not listed there. An overview saved before 1.25.0 that already holds chats is rebuilt in the background and is not sent to chats or scenes until then.

Every story writer and chat follows a knowledge boundary: a character knows only what they saw, took part in, or learned inside the story from the protagonist or another in-world source. They never know another character's private conversations unless they learned of them that way, and nothing outside the fiction.

## Faster chapter forging and background memory (1.24.9)

A new chapter opens as soon as its plan is written. Its fights are no longer designed before the chapter map appears. Each fight is designed in the background right after the scene before it is written, so it is ready, with its enemy art, when you reach it. With pre-forge on, the write-ahead chain designs it between scenes. With pre-forge off, opening the scene starts it. A fight neither path reached is designed when its battle opens. Pre-forge Cancel, switching to Off, or a pending big choice stops the chain before its next fight or scene.

Automatic continuity summarizes only in the background, so writing a plan, scene, fight or chat no longer waits for it to catch up. Prompts use the overview saved so far, recalled chapter summaries, the previous chapter in full and the current chapter. Canon the overview does not cover yet goes in beside it, in story order: as its saved summary, or as written for a Character Story, story event or chat not summarized yet. Only an earlier chapter with no summary at all falls back to the full history. A summary request already running on the same connection still finishes first; choosing a separate compression connection avoids sharing it. A failed summary waits for **Retry** in Continuity instead of being retried before every generation. The overview is sized once for the smallest of the story, narration and chat models, and Continuity asks for configuration when one of them has no known context size. Each summary gets at least 10k tokens of output room, or the model's maximum, never below 8,192, so long chapters can be summarized by thinking models.

## Voices for everyone else and combat voice lines in every fight (1.24.6)

**Settings → World → Sources → Audio → Voice other characters**, next to Read character dialogue, is off by default. It gives a voice to every speaker without an assigned Engine voice: NPCs, units without a linked character card, and units whose card has no voice. Voices come from the Engine's **Male NPC defaults** and **Female NPC defaults** lists. The Engine shows them only while its switch is on: open Engine **Connections → Text to Speech**, turn on **Use default voices for random NPCs** under **Random NPC Voices**, and pick voices in both lists. Gacha Forge keeps using the lists even if that switch is turned off later. A unit uses its recorded sex. For NPCs, the scene writer notes male or female in the same request that writes the scene, so no extra model request is made. When the gender is unknown, both lists are used. With both lists empty, any voice of the current voice connection is used. A name always keeps the same voice. Assigned voices still win, and your persona only ever uses its own assigned voice. Messages you send in character chats are still not read aloud.

Combat voice lines now play in Classic and Formation fights. Preparation starts when the battle screen opens, not when the fight starts. Your persona speaks its lines in its assigned voice. With Voice other characters on, every other team member can speak too. When combat voice lines are on but nobody in the team can be voiced, a short notice says so; it costs nothing. Classic battle rules are unchanged.

## Expression portraits (1.24.7)

**Settings → World → Sources → Images → Expression portraits** sits with the other image toggles and appears once an image connection is set. It is off by default. When it is on, story portraits follow each line: the scene writer tags a dialogue or thought line with anger, fear, sadness or joy in the same request that writes the scene, and the normal portrait is the neutral face. Untagged lines, including every scene written before 1.24.7, stay neutral.

Each look gets one set of four faces: a character's worn outfit, or their default portrait, and your persona's Engine avatar. Every face is painted from that image as the only reference, with a prompt that changes only the expression; on a connection that cannot take a reference picture it is a fresh drawing instead. Painting runs in the background on the image connection's low-priority queue, never delays a scene, and starts only for characters who speak in a scene that is written, pre-forged or opened. Portraits are painted at the portrait size; a persona avatar is painted square at the portrait width. The busy pill shows **Painting expressions**, and the normal portrait shows until a set is ready.

A set is saved on its character, so switching outfits back never paints again. Redrawing a portrait or an outfit replaces only that look's set: the old faces are deleted from the gallery, and deleting the world deletes them all. A failed or interrupted set is never retried on its own; turn **Expression portraits** off and on again to try once more, which paints only the missing faces. Turning it off stops new painting and keeps saved sets.

## Keep playing and pre-forged places (1.23.0)

A main chapter's forge loader offers **Keep playing**. It returns Home without cancelling: the chapter keeps forging, the busy pill shows its progress, and an Engine notice says when it is ready, could not be forged or was interrupted. Pre-forging starts once it is ready. Opening the chapter before then rejoins the same generation; nothing is requested twice. Cancel on any story loader still stops all story generation for the world, other story requests queue behind the chapter, switching worlds waits until it is ready, entering a seasonal event stops tracking it without a notice (the chapter still finishes), and a reload brings its loader back. Deleting a world stops its story and art work. The prologue, Character Stories and seasonal events keep their loaders.

**Settings → Story → Continuity → Pre-forge story** now offers **Story and images** (formerly "Story and key images"). With **Look → Backgrounds** on and an image connection set, it also paints the places each pre-forged scene visits, in main chapters, Character Stories and (since 1.26.0) story events, so those scenes open without a painting wait. Worlds already on this setting start painting places ahead after updating. Art paints on its own queue beside the text, so it never holds back the chapter map; a scene opened before its art is ready waits for the paint already in progress instead of starting another. Art may keep painting for a while after the text is written; to stop it, switch to Story only or Off, or use the story Cancel. Pre-forge Cancel (while the text is still being written), switching to Story only or Off, no image connection or the story Cancel stops before the next paid image; turning Backgrounds off stops painting places ahead, while key images keep painting as before. A failed connection, or two failed images in a row, stops painting ahead; those scenes paint when opened. Painting ahead unlocks nothing on Home.

## Stable unit artwork (1.21.2)

Unit tab changes reuse the current successfully decoded portrait when the unit and artwork URL stay the same. Opening another unit or changing its artwork still replaces the portrait. Returning to Units keeps cached cards in place when the refresh returns the same data.

## Banner animation diagnostics (1.21.1)

When a banner animation cannot be generated, its status now explains whether the saved source image, selected connection, provider response or local storage needs attention. Provider failures show a safe HTTP status when available; private URLs, provider response bodies and credentials stay out of the status.

The illustration remains available, and a failed replacement keeps the previous saved clip. Reopening does not automatically repeat a failed generation. **Retry animation** is an explicit request and may use provider credits. Keep Marinara Engine updated for its video-provider fixes.

## Home background downloads and scene unlocks (1.21.0)

Open **Home → Background → Change**. Each image in **Story**, **Story CG**, **Banners** and **Bond** has its own download button. Downloading keeps the picker open and leaves the selected background unchanged. On iPhone, images prepare before the button becomes available; tapping opens the same native share sheet as Engine’s galleries. Cancelling does not report a failure. This feature requires Engine Capability API 1.385 or newer.

Story backgrounds and key images become available after their scenes are viewed, including Character Stories and Seasonal events. A brief **New background unlocked** notice confirms newly seen artwork. Generating future chapters does not unlock their images. Existing completed scenes and chosen backgrounds stay available; replacing generated art does not overwrite a previously unlocked snapshot.

## Daily unit messages and mobile Writing help (1.20.0)

Set **Daily unit messages** during setup or in **Settings → Story → Continuity**. The default is **0**, which turns this off. Enter a nonnegative whole number for a daily total across randomly chosen units whose conversations are unlocked. Up to that many message attempts run per local day while this world is open. Messages use the story connection and its provider credits, begin after a short delay, and are spaced through the day without an offline catch-up burst. Failed or interrupted attempts count toward the daily budget so reopening cannot repeat an ambiguous paid request.

Incoming messages stay in each unit’s existing scrollable conversation. A notice lets you read a new message; background delivery preserves drafts and your position in older history. Writing → Advanced help opens above Settings on mobile and stays until you tap outside it or press Escape. The question-mark controls retain their compact size.

All text generation, including character messages and retries, requests at least **8,192 output tokens**. Additional reasoning headroom is retained when the selected connection has room. If its configured context or hard output override cannot fit that minimum, generation reports the capacity problem before making a model request instead of silently using a smaller cap.

## Optional Formation combat (1.19.0)

Choose **Classic** or **Formation** while creating a playthrough. Existing worlds keep Classic. For a saved world, open **Settings → Story → Continuity → Combat mode**. The confirmation explains the model requests needed to remake every character's kit. Characters convert one at a time; progress, individual failures, explicit retry and cancellation remain available after reopening. The world stays in its current mode until every current character kit is ready and one atomic transaction activates the change.

Since 1.20.0, both setup choices include their own readable descriptions. Formation kit creation, conversion and retries request at least 8,192 answer tokens plus the existing reasoning allowance, subject to the selected model's context and provider limits.

Character identity, authored cards, portraits, classic kits, levels, equipment, inventory, conversations, chapters and earned rewards stay saved. Formation kits are additive; switching back to Classic restores its original kit. Finish a pending battle before switching. Newly generated characters receive their Formation kits before their next battle.

Since 1.24.0 a Formation team seats up to six: one to three Front Row fighters and up to three Back Row supports. Living supports add one energy of their own element at the start of each team turn, cannot be attacked and carry passives. Energy never expires; a team with no supports gains one every other turn. Each turn, tap a Front Row fighter, choose its Normal skill, Ultimate, Move / Swap or Hold, and tap its target. The plan lists every fighter's action and the energy it spends; change or clear any of them, then press **Fight** to carry it out in order. A fallen target is replaced by the weakest enemy fighter, and an action that can no longer be paid or reached holds. Auto plays whole turns.

Normal skills cost 0–4 energy of any element; Ultimates cost 2–8 with a share of the user's element, which Light or Dark can pay one for one. Every point spent adds its element's bonus. Moving into the Front Row means acting next turn. When a Front Row fighter falls, a support steps into its seat, and a team loses only when it has nobody left. Since 1.25.2 a swap seats both units before either one's passive fires, so no row ever holds four. Kits follow the character's preferred row: front fighters hit and protect, supports have weak actions, strong passives and situational Ultimates, and hybrids are rewarded for switching. Five-stars may have a solo-frontline bonus or Echo tokens. Kits written for the older rules are remade automatically before the next battle; battles wait for the remake, and cancelling it keeps the old kits. A fight started before 1.24.0 is still scored by the engine it was played on; a Formation fight saved since 1.24.5 is scored by the rules it was started under, while fights saved before 1.24.5 carry no revision and are scored by the earlier rule, where a team whose Front Row fell lost, and a game left open on older rules is asked to reload before its next fight.

Formation Ultimates show the acting character's portrait with the existing element's visual treatment, respecting reduced motion. **Settings → World → Sources → Audio → Combat voice lines** optionally prepares four fixed lines per character: defeat, kill and two Ultimate variants, in Classic and Formation fights (since 1.24.6). Characters with an explicitly assigned Engine voice are eligible, including your persona with its own voice; with Voice other characters on, the rest of the team is too. Text and generated clips are saved and reused; mute and dialogue volume apply. Failed or interrupted paid attempts require an explicit retry. Enemies keep their existing contextual combat speech.

## Seasonal story events (1.18.0)

Enable **Seasonal events** beside **Player choices** during world setup or in **Settings → Story → Continuity**. It is off for existing worlds until you opt in. These substantial optional adventures complement the existing banner-linked box gacha and minigames.

An enabled world prepares one event’s title, seasonal theme, familiar cast, reward schedule and optional artwork before you start. Each event lasts **21 local calendar days**. Its dates are saved; refreshing or restarting does not create another event, and returning after a long absence creates only the current event, without generating a paid backlog. The world’s language and established character canon apply; a festival can introduce one new guest without replacing authored relationships.

Open **Events → Story events** to inspect the banner and rewards. Once the current main chapter and any open Character Story are finished, choose the event in **Chapters → What happens next** (since 1.26.0) or **Play event** in Events, instead of the next main chapter. Its confined ten-node story and combat chapter is generated then, against the story as it currently stands. It uses the usual Vigor rules and the existing story, choice and battle interfaces. Complete it before continuing the main story, or disable Seasonal events to return to the main chapter.

Rewards can include Funds, Insight, Aether, a four-star character or a themed outfit. They are granted once with progress; replay never grants them again. Outfits require working image generation and otherwise become a displayed Aether reward. Images, animated banners and the event’s own soundtrack use their existing generation settings and providers; the soundtrack has no summon or five-star unlock requirement. Media/provider failures preserve the event’s readable story and existing assets.

When its run ends, an event closes new progress and rewards. Scenes already played remain in **Chapters**, right after the chapter the event followed (since 1.26.3), including after opting out. Unplayed expired events disappear. No world, unit, completed chapter or independent conversation is reset by enabling or disabling events.

## Regenerate an ongoing story (1.17.0)

At the bottom of an ongoing chapter or the current open Character Story, choose **Regenerate chapter**. The **Are you sure?** confirmation names the selected story and explains what will be discarded. **Keep chapter** leaves its content, choices, reading position and progress unchanged. Confirming starts that story again using the current story settings and linked character cards.

Completed chapters and completed Character Story parts cannot be regenerated. Finish an open Character Story before resetting the main chapter. Other chapters, your cast, authored cards, conversations and earned items stay saved. First-clear rewards already earned remain claimed; regenerating does not pay them again. Newly generated beats use the usual Vigor costs.

Installing an update never resets a saved story. A reset happens only after you confirm the selected ongoing chapter.

## Soundtrack collection (1.15.0)

Settings → Look → Visual includes **Home page menu music**, listing this world's available generated songs. **Automatic soundtrack** restores the usual Home music. Collected songs remain playable with generation off; mute and volume still apply. If a saved song is missing, the existing soundtrack plays.

With music generation on, opening a summon banner generates its own theme through the selected audio connection. Pulling any 5-star from that banner adds the theme to your Home choices, including an off-banner result or a duplicate. Each featured rotation has its own theme; an unsuccessful pull never unlocks one. No past pulls are guessed from the owned roster.

## Banner animations (1.15.0)

Settings → World → Sources includes an optional **Animations** connection, listing Engine video connections. Selecting one animates generated banner illustrations as those banners are opened. A banner image and connection reuse their saved clip, including after reload. A featured rotation or redrawn image gets its own clip. Portraits remain still.

Clips play muted on a loop, with Pause and Play controls. Reduced-motion preferences keep the illustration and skip automatic generation; hidden banners pause playback. Loading, provider failures and unsupported playback keep the illustration visible. A failed or interrupted generation requires **Retry animation**, which may use provider credits again. Since 1.16.1, playback failures and stale clips also offer that explicit recovery action. A replacement keeps the previous saved clip until the new one succeeds; reopening a banner never automatically retries a failed paid attempt.

The Engine handles video provider settings, credentials, queues and fallback connections. Matching first and last frames are requested where the provider supports them; duration and loop quality depend on the model. This feature requires Engine Capability API 1.384 or newer.

# Gacha Forge

## Story and chat recovery (1.16.1)

Character conversations keep saved messages in the same window after **Close and remember**. Use **Earlier messages** to scroll back through older sessions. Closing still prepares a memory of the current session. A failed reply retains the sent message, and an explicit retry reuses it.

Initial forging and later story writing read the current linked character card’s complete Description, Personality, Backstory and Appearance. Card Scenario, greetings and example dialogue are excluded. Existing saved scenes stay as written.

Writing’s question mark controls keep their compact size. On mobile, tap to read the explanation in a separate overlay above Settings, then tap outside it to dismiss it.

## Automatic continuity (1.14.0)

Gacha Forge automatically keeps memories from the world's completed canonical chapters, Character Stories and character conversations. Original records stay saved. Later writing receives the constant overview, up to three relevant detailed chapter summaries, separate relevant character memories, the entire previous chapter, and the current chapter so far, in that order. The full previous chapter does not consume a recall slot. Saved first-play choices remain canonical; replaying an alternative does not replace them.

The overview uses at most 10% of the selected generation model's context window, measured with the Engine's token estimator. If the generation or compression connection's context window is unknown, configure it in **Engine Connections**. Gacha Forge reports the missing configuration instead of guessing a model limit.

Completed Character Stories and story events contribute to the overview; since 1.25.0 a unit's conversations stay private to it (see above). Relevant Character Story, event and conversation details are recalled separately from the three chapters. When space is tight, whole optional recall blocks are removed in relevance order; the complete previous chapter and current played content remain intact. Since 1.25.2, while the overview is behind, older chapter summaries standing in for it may be left out when the reply would not fit otherwise (see above). If required history alone still exceeds the model's context, generation reports the overflow instead of silently shortening it.

**Settings → Story → Continuity** shows automatic memory's status and offers a retry when an update needs attention. Memory work runs in the background; a failure keeps previous memories and original records and does not block play. Existing manual compression and editing controls remain optional tools.

## Artwork references and mobile controls (1.13.1)

Character scenes, gacha banners, portraits and outfits now attach available avatar references from their selected Engine character cards or persona. A unit’s own saved artwork is the fallback when its source avatar is unavailable. Reference support and limits still depend on the configured image provider and model. Existing generated artwork remains unchanged; the references apply when generating new art. In 1.16.1, loaded story portraits hide their neutral silhouette correctly; missing or failed artwork still shows the neutral fallback.

Story artwork begins below the chapter controls and retains the top of the image. On short mobile screens, ordinary and expanded text editors adapt to the space left by the keyboard. Expanded editors keep Close available beside the text and preserve their draft when the settings refresh.

The dot beside Home → Units indicates the existing next-step recommendation. Units now explains whether to level a character, equip a signature weapon or ascend, with the relevant Stats or Gear path. The recommendation refreshes after successful progression actions.

Combat dialogue moves keyboard focus to Continue when it blocks the fight and returns focus to the combat controls afterward.

## Story bosses and combat dialogue (1.13.0)

Enemies now have a Soldier, Elite or Boss tier, separate from their combat role and affinity. Enemy cards and details identify that tier. Newly planned chapters reserve their final fight for a boss confrontation before the closing story scene. Story bosses use the existing boss health bar and mechanics, including warned strikes and phase changes.

The encounter writer prepares contextual enemy dialogue alongside a significant fight. Lines can play at its introduction, during attacks or health transitions, and when the player wins or loses. Each line plays once per battle. Combat uses the saved lines without another model request on each turn. Continue advances a line manually; Auto waits for the line and its assigned voice, then resumes with the same combat preference. The pause follows Settings → Look → Visual's autoplay setting.

Enemies matching a known world character can use that character's assigned Engine voice when world TTS is enabled. Muting silences combat dialogue alongside the existing music and effects. Enemies without an assigned voice still display their lines.

Existing generated chapters and encounters keep their saved content and progress. An older ordinary enemy without a tier is shown as a Soldier; existing Tower boss mechanics still identify bosses. New tiers and dialogue appear as encounters are newly generated, without rewriting earlier fights.

In 1.12.2, combat keeps one mute control, Auto resumes after you select a small choice, and character communication keeps its composer available when a mobile keyboard reduces the game height. Home adds a compact affinity matchup diagram below the communication button and frames selected background artwork from its top.

In 1.12.1, Home, story moods and Character Stories use their own music cues. Tracks are generated as those contexts are visited and reused within that world. Loading a scene keeps the current track until its music cue is ready. Short audio notices let taps reach the game stage; long provider reasons can be scrolled and stay visible while focused with a keyboard.

## Soundtrack briefs and achievement repairs (1.12.0)

With generated audio enabled, the world's narration connection writes an original musical brief for each soundtrack context: Home, combat, bosses, happy/tense/sad story scenes and Character Stories. It translates world references into instrumentation and mood rather than requesting existing songs. Briefs are saved per world and reused; writing a new brief uses the configured model connection. Generated music still uses the selected audio connection and its provider credits. A provider can reject a prompt; newer Engine versions show its reason, while older compatible hosts show the HTTP status and keep playing stock audio.

Level and relic achievements now count the levels actually gained, and facet achievements count only successful gains, including Tower-shop duplicates. Existing worlds recover a conservative lifetime minimum from their current units and relics when loaded. Higher saved totals, claimed rewards and pass progress are preserved.

## Audio and pacing (1.11.0)

Assign a voice to your persona in Engine Connections → Text-to-Speech using the same voice list as characters. With Gacha Forge dialogue audio enabled, this voice reads the protagonist’s story dialogue. Messages you send in character chats are not read aloud.

Gacha Forge 1.11.0 adds optional dialogue using voices assigned in the Engine, stock Game music and sound effects, and optional generated audio through a dedicated audio connection. In world creation, open Lore to opt in. For an existing world, use Settings → World → Sources; Settings → Look → Visual has independent music, dialogue and effects levels and an autoplay pause (three seconds by default). The compact mute button silences all three channels. Autoplay waits for the revealed text and spoken line, and choices still wait for the player. Home and story portraits include their bottom frame edge. This version requires Engine Capability API 1.381 or newer.

Welcome Gift in 1.10.1 keeps its rewards above Claim on short mobile screens. Scroll the event when needed; the Claim button has a full touch target.

## In-app fullscreen and fluid screens (1.9.0)

The fullscreen button beside Settings expands Gacha Forge inside the Engine. Outward arrows enter;
inward arrows return to the Home browser. Home's tabs, address bar and bookmarks hide while the Engine
topbar stays available. Screens without the shared Settings bar keep a floating toggle. This also works
on mobile browsers without native element fullscreen. The game stage fills the available width and
height in both modes rather than fitting a fixed 16:9 frame. The existing portrait rotation prompt
remains; landscape phones gain the width previously left in the gutters.

Chapter scenes in 1.9.1 use a small fullscreen icon in the top-right header fade, with a full touch target. Unit cards also show their affinity symbol; unit portrait decoding and favorite/help button alignment are improved.

### Player choices (1.10.0)

In 1.10.2, newly generated dialogue options paraphrase intent, such as “Apologize” or “Say that you trust them”. The selected spoken line then appears as protagonist dialogue; a selected physical action appears as narration. Existing saved choices keep their labels and decisions, with untyped selections displayed as narration rather than guessing that they were spoken.

Settings → Story → Continuity includes **Allow choices**, enabled by default. Newly written chapters and Character Stories can offer two to four dialogue or action intents for your protagonist above the dialogue box, using the current game theme.

Narration is written in sections. Small choices include every alternative branch in the same response, followed by shared narration. Playback pauses for your selection, then plays the stored branch without another model call. In 1.12.1, later shared sections and optional pre-forging can continue before you select a small choice. First-play selections are saved as canon; replay can show the other small branches without changing that history. Reloading or resuming restores the canonical selections. Completion and compression still wait for pending selections so their records and summaries include the chosen branches.

A chapter or Character Story may end with one optional big choice. It is always the final beat, and the model stops before its outcome. Selecting it permanently records your fate; replay cannot change it. Later chapters use the chosen outcome, even after story compression or summary folding, and generation remains locked until it is selected. Pre-forging pauses at unresolved big decisions and lets you enter the chapter to choose.

Turning choices off affects newly written scenes. Existing choice points and saved decisions remain intact. Previously written linear scenes stay playable.

Requires Engine Capability API 1.877 since 1.29.2 (1.868 in 1.29.0, 1.866 in 1.28.0, 1.376 before it). Earlier releases described below retain their historical behavior.

Gacha Forge is a standalone gacha game mode: describe a world and it builds the rest — banners to pull on, a cast the model writes and paints for you, and the story, battles and events that grow around them. Lorebooks feed the forge when you have them; a hand-written scenario is enough.

Find the package in **Agents → Download Agents**. Installation requires a restart: once installed and Marinara Engine restarts, **Gacha Forge** appears as a second tab in Home's browser shell. Uninstalling the package removes that tab and stops its routes after restart.

Since 1.8.0 the package is listed in the repository README's Misc catalogue for every Engine channel; from 1.2.0 to 1.7.0 it was **staging only** while the game mode was exercised.

## What this release contains

1.0.0 shipped the Collection slice: world forging with lorebook-driven casts, the founding and featured banners with pity, portrait and banner-art generation, the Units browser with each unit's sheet, and the Home scene with its background and unit pickers.

1.1.0 added Farming, so the collected units had somewhere to go: the Materials modes with their three difficulties, a Formation board with presets, the deterministic combat simulation and its result screen, and unit growth — levelling and ascension — on the unit sheet.

1.2.0 added Story, which is what the collection and the farming were being built toward: chapters whose nodes the model plans, a visual-novel narrator that reads each beat out segment by segment with its speakers framed beside the text, generated backgrounds per location, chapter combat that runs the same simulation the farming does, and the context controls — a compression pass and its threshold — that keep a long run inside the model's window.

1.3.0 completed the game: Progression (the Inventory screen, and each unit's Gear, Form and Facets tabs, which open the Relic Vault and the Tenet Trial) and Events (the events tab, a 7 Day Login Event and a 30-day battle pass), leaving nothing in the interface drawn locked and 60 routes registered.

**1.5.0 rounds the game out.** With the core game loop in place, this release is about what a run gives back — the economy that closes its own loops, the systems that reward staying, and the author's controls over the story. It registers 73 routes.

- **Glimmer and the Shop.** 94% of pulls used to grant nothing new; now every pull pays something. Duplicates mint Glimmer, and a Shop spends it — Vigor potions in three sizes (stored in the bag and used from the Vigor menu, now a centered modal), plus locked slots that name what is coming.
- **Outfits.** The world owes its laggards an alternate look: each banner rotation mints outfits for the units that have been offered and not bought, themed by a per-world author directive, and sells them in the Shop from rank 15. A unit's sheet gains a wardrobe tab, and the Home picker can dress the scene with one. A per-world switch (on by default, off only by the author) turns the system off entirely.
- **A seasonal box gacha.** Ten boxes with a fixed inventory instead of probabilities — the tenth repeats as an Aether faucet — funded by three event fights, rotating with the featured banner and named after it.
- **Achievements.** Ladders that watch what the player already does and pay Aether, with a claim dot that updates the moment a rung is reached.
- **The author's four directives.** Chapter-plan, story-beat, outfit-theme and — new in this line — a story-arc directive that governs the sequence of chapters itself: the planner reads a running ledger of what every previous chapter did and records one line about its own, so a rule like "someone dies every three chapters" is counted, not guessed.
- **The tutorial, both halves.** Screens unlock on a rank schedule with a 1,600 Aether welcome gift, and the Home always names the next step — the one action that moves a new player forward.
- **A summon history.** Every pull is recorded with the pity it landed on, paginated ten to a page, one page per 10-pull.
- **Relics grow like the genre expects.** Sub-stats reveal as a relic levels, rolls vary around the average, and a 5★ reaches +20 in five ticks. The day-7 login relic shows its four rolled subs in a pop-up when claimed.
- **Story polish.** The prologue is the first beat of chapter 1, free by construction; a beat segment can be a thought and is painted as one; backgrounds follow the scene; the loading screen names the place it is painting; and forging a chapter no longer pre-paints its locations — art is painted when the player reaches it.
- **Connections per job.** Prose (45% of measured spend) and chapter compression can run on a cheaper model than the structured calls, per world; world lorebooks can opt into feeding story scenes.

**1.5.1** is a hotfix: the world-creation escape now reaches all four creation screens. Creation ends by reading the prologue, so its chapter forge and prologue beat are as barless as the founding cast and its art — a player from an old world could sit on "Forging the first chapter" with no way out. The cancel is gated on the prologue debt, so a later chapter's forge never grows a world-killing button beside its Retry.

**1.6.0 is about the story's pictures, and about what the model is asked for.** It registers 75 routes.

- **Key images.** A beat may mark one moment as illustrated: a single picture that replaces the scene's background for the span it covers, with the cast sprites hidden because they are in the image. How often a world may spend one is a per-world slider, from off to every beat, and the rarity is enforced at both ends — the prompt only offers the field when the window is open, and the validator discards one that arrives outside it. The beat names who is **in the frame** rather than who is present, what each body is doing, and, only when the scene changes it, what they are wearing.
- **A character's clothes are canon.** Minting writes one prose appearance, and a small translation derives the tag lists from it: the permanent traits, the clothes the character normally wears, and the same person seen from behind. A key image dresses them the way they always are unless the scene says otherwise, and a character drawn from behind travels without the face they cannot show. An outfit the player has equipped counts as story canon only if the world opts in — off by default, because a bought costume is not something the story agreed to.
- **Image prompts are always English.** The rule used to be written eight times and the weakest copy decided; it is one constant now, and a scene written in the world's language is translated rather than dropped.
- **World creation tolerates other models.** Measured against 32 legitimate ways of answering the same thing, the forge accepted 22 and now accepts 30 — role and affinity were the only fields still compared as exact strings. When it does fail the player is told why, the cancel button responds, and a half-made world offers to continue instead of starting over.
- **Chapters no longer spoil themselves.** The planner's hook and the titles of nodes the player has not reached stay hidden until they are earned.
- **Heroes take turns.** The chapter cast is half the roster rather than all of it, with ceilings per node and per chapter, and the beat writes only who its guide named — several scenes with no hero at all are normal.
- **Long runs compress further.** Chapters already compressed can be combined again, recursively, so the context ceiling stops being a wall.
- **Home.** The background picker gains a **Story CG** category listing the world's key images, newest first, and both pickers now page ten at a time instead of drawing every picture a world ever painted.

Fixes in this line: levelling with no Funds no longer consumes Insight; deleting a world now takes its key images and outfits with it; the seasonal event pays 100 Aether a stack instead of 50; models that reason no longer run out of room mid-answer; and the changelog opens five versions at a time.

One of those is worth naming, because it was not cosmetic. The forge's loading screen printed the
world description in full, and the field accepts 4,000 characters. Measured against that: the block
ran 680px tall, the centre column overflowed its box by 374px, and **Cancel ended up 309px outside
the stage** — so a world with a long description had no way to cancel its own creation, which is the
escape 1.5.1 had just finished wiring to all four creation screens. The description is gone from that
screen; the heading, the live status and a foot that mentions it without printing it remain.

**1.7.0 is about waiting less and having somewhere to spend a session.** It registers 85 routes.

- **A chapter can be written ahead of you.** Ask once and the remaining beats of the chapter are written in the background, in order, so they open with no wait; the chapter screen counts them as they land and you can stop it or start it again at any point. The chain runs behind whatever you are doing: a beat you open yourself always takes the connection first, and the chain loses its turn rather than its place.
- **A scene remembers where you stopped.** Leave a beat halfway and coming back offers to carry on from that page instead of reading it from the start. The mark is written when you leave, and only offered when there is enough left to be worth it.
- **Mini events run alongside every banner.** Each featured banner now draws three smaller events with windows inside its own fourteen days: **Tidewalk**, a ring of prizes you move around with a die that arrives every six hours; **Salvage Bingo**, where Materials runs earn marks that turn over squares on a card; and **Supply Line**, where the first three Materials runs of a day come back with double the loot. The schedule is sealed into the world when the banner opens, so adding events later never reshuffles one already in progress.
- **The seasonal event is finished.** Ten box draws at once, a boss beatable once a day, 25% more event coin for each character from the banner in your party, and rewards for the total coin earned at five milestones. The event's boxes now hold Tenets as well as the Mandate that unlocks what Tenets pay for — the ladder used to sell the key and not the steps.
- **One generation at a time, per connection, and yours goes first.** Background work — the chapter chain, banner art, portraits — no longer queues in front of the thing you are waiting for.
- **Items and rewards show their own art.** Nine screens that drew a symbol now draw the item: the pass ladder, the login week, the seasonal stacks and boss, the shop, the inventory, the summon results, and both mini-event boards.
- **What a screen promises, it now shows.** The login week names what each day pays before you claim it, and the event box shows what is inside each stack and how much of it is left.
- **Author and connection controls.** A fifth author directive says how key images should be described; cast books can name a character's role and element; and the Reasoning Effort and Verbosity configured on a connection are used.

Fixes in this line, all reported from play: the top bar no longer cuts off the buttons on its right; the Home no longer sends you back to Chapter One; your persona can be moved around the party and taken out of it; character names are capitalised; the settings control is a gear rather than something closer to a brightness icon; world creation follows the letter size you chose, shows that its options list scrolls, and keeps the arrow on its dropdowns; a Home decoration and a context-warning threshold no longer revert on their own; and the battle screen no longer slides sideways.

One of those is worth naming. Two routes answered `ok` with a value they had not saved: `documents.update` returns `null` on a revision conflict rather than throwing, so an unchecked write is lost in silence. Both now re-read and retry, and answer `write-conflict` rather than a number that is not on disk.

The side rails were also given room. They used to be whatever was left beside a 16:9 stage — 152px on a 1920x1080 window, below the width at which they hide their own text — so the stage now yields width to them on a wide screen: 272px per rail at 1920x1080, and 281px at 2560x1440. The reserve switches itself off where the rails do not exist (fullscreen, and any window narrow enough to drop them), because yielding width to a rail that is not drawn only letterboxes the game.

### It also reworks screens that already shipped

This release is not only additive; the reworks it carries to interfaces already in staging are listed in the pull request body and summarised here:

- **Summon** (shipped in 1.0.0): the featured 4★ rate-up is 1/3; a retired featured enters the permanent pool; the 5★ splash escapes the generated name (an XSS fix); a double click can no longer charge twice; and the next featured banner is pre-minted a day before the current one ends, so its art is ready the moment it opens.
- **Combat** (shipped in 1.1.0): the party band now fits a phone in landscape (the fullscreen button also moved out from over Skip); the card frame contains its art in all five HUD styles; hostile passives no longer hit their own team and poison ignores shields, both matching what the ability text always said; and enemies spread their attacks instead of obsessing over one unit.
- **Materials** (shipped in 1.1.0): tier drops halved and Insight XP doubled, from measured progression; and the difficulty a chapter allows is clamped server-side — it used to carry over from the previous chapter, which was an economy leak, not a cosmetic bug.
- **Story and the VN** (shipped in 1.2.0): the backlog opens at the bottom; a shortened or surname-first speaker still finds their portrait; and `/complete` checks that its write landed before paying.
- **Server-side economy hardening** across routes that pay: `/summon` validates every lock the screen draws (it validated none), `/battle/start` clamps difficulty before charging, and six unchecked writes that could lose an already-paid reward now conflict instead.
- **Home** (shipped in 1.0.0): the scene background survives a banner-art repaint, deleting a world asks first and says what is lost (and deletes its art, its key images and its outfits), and the picker gains the outfit switch, the Story CG category and pagination. Resolving the chosen background is one read rather than three whole catalogues, which used to run on every state refresh and grew with the story.
- **Settings and the changelog** (shipped in 1.3.0): the key-images slider fills its row and keeps the number the player set, and the changelog opens five versions at a time instead of all of them.

**1.8.0 is the game played by hand, and what a unit becomes when you keep fighting with it.** It registers 113 routes.

- **Combat is manual.** On each of your units' turns you choose what it does — attack, its Ultimate, its weapon skill, defend, or change row — and who it hits. The unit acting steps out in full size with its actions beside it, the next five turns sit on the right, every unit shows what it is under, and tapping an enemy opens its sheet: its next turn, its Ultimate and passive, a boss's rules and what it carries. Auto still plays the fight exactly as before and can be switched in the middle of a battle.
- **The Tower** opens at Rank 20: a hundred floors that cost no Vigor. The first seventy are climbed once; from 71 up the Tower is built from the story's own enemies, comes back every month with new bosses, and each floor is two battles with two different teams. Its bosses enrage, wind up warned strikes, carry guard bars, call reinforcements, act twice, shrug off stuns, counter Ultimates or drain energy. Every floor pays Tower Coin, and the Shop has a Tower shelf for it — materials, Insight, Aether, Funds, Glimmer and one 5★ unit a month of your choosing.
- **Bonds.** Every fight a unit wins raises its bond, on a ladder of ten. The levels pay Aether, open a conversation with that unit (a chat on the Home, named by the world, with pictures where the world can paint them), a story chapter of their own at 4 and 8, a Home background at 6 and an outfit at 10.
- **Your own cast and your own themes.** Character cards can be the banner cast, each with a rarity, their combat kit and hero art written from what the card says, and their avatar as the portrait from the first moment. Outfit themes are written by you, kept in one library shared by every world, and exported or imported as a set.
- **Every skill and action has its own painted icon** — 148 of them — and **every screen has a ? that explains it**, opening by itself the first time, with a welcome the first time the game is opened.
- **The unit sheet is split by what you want to know** — Stats, Skills, Gear, Facets, Outfits and Story — and the Gear tab shows a piece whole: Change and Upgrade are screens of their own that compare stat by stat and BP, and Auto-select picks the cheapest spare relics.
- **Battle Power (BP, formerly Combat Power) measures how a unit really fights**, from the numbers the battle runs on, and every fight asks the BP its enemies are worth. Weapons grow to Lv 90, a relic's SPD is flat, a 5★ relic's main stat starts at half, DEF softens every blow, any blow can crit, and a stun, a poison or a DEF drop is a chance rather than a certainty.
- **Materials is a row of illustrated cards**, and moving between screens is animated: the screen you leave slides away and the new one comes in, its cards one after another.

Fixes in this line, all measured against the fight: passives now do what they say — react to Ultimates, fire the moment health drops, hit harder with ATK raised, and auras that hit, poison, stun or heal actually fire; skill figures on the sheet are the ones a fight uses, training raises every skill, and Facets quote the unit's own figures; healing, Effect RES and Radiance work as described; the game keeps your place in Units, the Shop, the Battle Pass and the chapter you were reading; and changing banners, opening a unit or entering a menu no longer flashes a loading panel.

The two side rails of 1.6.0 are gone: Help and the changelog live only in Settings, and the game takes the width the rails used to have. And from this release the package is listed in the Misc catalogue for every Engine channel; from 1.2.0 to 1.7.0 it was staging only while the game mode was exercised.

### 1.8.0 also reworks screens that already shipped

- **Combat and pre-battle** (1.1.0): manual by default, with Auto remembered per mode; the enemy sheet before and during a fight; a defeat says what it cost; easier fights no longer slow the enemies down.
- **The unit sheet** (1.0.0): tabs, the Gear screens, skill training from each skill's own page, and the portrait redo as the Edit button on the Default outfit.
- **Materials, Ascension Materials and Tenet Trial** (1.1.0): decks of cards with their own pictures, BP and Vigor side by side, the Vault's odds, and the deck stays where you left it after a run.
- **The Seasonal Event** (1.5.0): pays less — 40, 60 and 80 coin, 250 for the boss — and its boxes are smaller.
- **Achievements** (1.5.0): a Bonds category with five new ladders, and the summon, Facet, Materials and rank ladders run to thirteen steps.
- **Shop and Inventory** (1.5.0): item pictures stand on their card instead of a black square, group names look like the ones in Units, and the Glimmer icon is Glimmer's.
- **World creation and Settings** (1.0.0): a Characters step for the cast, the art size and the outfits per rotation as settings, expandable lists, the changelog in one column as patch notes, and outfit directives are gone.
- **Modes** (1.3.0): no cards for modes that are not out, and a closed mode says the Rank it needs.

**1.8.1 is the first week of 1.8.0 played, and what it turned up.** The chapter written ahead is now written by the server, so a tab change, closing Gacha Forge or switching worlds no longer stops it, and coming back never restores a loading screen for a scene the chain is writing -- it used to drop the player on "Generating story" and then inside a scene they had not reached; a scene being read stays on its line when the tab comes back. The cards you pick can be reordered in place, the Cast lorebook list expands like World lorebooks (and the expanded list keeps its rows in Settings, where it opened as bare text), the cast counter counts the featured banner's two cards, and the record prompts say that prose keeps the language's own spelling -- units written in Spanish had come back without accents. Measured and fixed in Firefox: the top bar spilled out of the game at 175% text (105px), and the creator's scrollbars sat on the content (0px). It registers 113 routes.

**1.8.2 is the kits, and four bugs players reported.** Measured on three real worlds, 22 of 24 passives were ATK up, DEF down or a shield, and every character carried one: in the fight a buff was ATK up and nothing else, a debuff DEF down and nothing else, and the prompts that write units never said what the other effects do. A buff and a debuff now name their stat -- ATK, DEF, SPD (it moves the turn order) or crit chance up; DEF, ATK or SPD down -- through the fight, the unit sheet, the status chips and the power score, and a kit written before this fights byte for byte as it did. Every prompt that writes a unit or an enemy carries what each effect does as an Ultimate and as a passive, what each target reaches and when a weapon's skill fires, and a new character is told what the cast already has. Fixed: an outfit rotation with a theme from the Theme library was painted, lost at the save and minted again on every visit (a paid loop); a scene lost its line when the browser reloaded the tab; an unreadable connection list opened as an empty dropdown with no reason. A shared theme set is weighed before it is read. It registers 113 routes.

**1.8.5 is world creation, and the models that think.** Creating a world ended on the opening story -- chapter one's plan, its fights and its first scene: more than half of the wait and the heaviest calls of the whole creation -- and when that forge failed the only ways out were Retry and deleting the world. "Forge this world" now asks _are you sure?_ and then _now or later_: later, the world opens on the Home as soon as its cast stands, with Summon unlocked and its starting gift to claim, nothing forges by itself, and Modes > Story asks before writing chapter one, whose first scene is still free; a failed opening forge grows a third way out, "Skip the story for now", which keeps the world. The wizard is saved: a draft kept on the server without asking and mounted back the next time world creation opens (held while the world it became is being created, back if that creation is cancelled, spent when it ends well), and up to 30 named presets -- saved from the wizard or from a world that already exists -- that carry every source and, when loaded, drop and name whatever the Engine no longer has. A player's GLM 5.3 ledger (149 calls) measured the other half: 82% of what came back was reasoning, 12 of 15 scenes and 3 of 3 chapter plans were cut at exactly their cap with no answer, and every doubled retry landed under 9.6k. The room to think goes from a fixed 6,000 to 16,000 and is then learned per connection from the ledger (half as much again for a call that finished thinking, double for one cut off, never over 64,000), it stays inside the connection's declared context window, the first budget cut of a generation spends no attempt, and the ledger records each call's duration and cap. Fixed: cards, lorebooks, connections, image options and personas were read once per screen and went stale while the player worked in Marinara; at minting, World lorebook keys were matched against the premise alone, so a card's own name never woke the entry about them. It registers 121 routes.

**1.8.6 is one photo from a phone.** Gacha Forge's own "Landscape only" notice was covering Marinara itself: with the game open, the Characters panel and anything else the Engine puts over it were unreachable behind the notice. Measured at 412x915 with a coarse pointer, against the Engine's own panel (fixed, z-50, top = safe-area + 3rem): the notice was anchored to the VIEWPORT, because the arena it hangs from was position: static and container-type: size does not make an element the containing block of an absolute; and its z-index outranked the panel, because a shadow root does not isolate stacking by itself. The arena now declares the package's box twice -- position, so everything absolute is contained, and isolation, so no z-index the package writes can leave it -- and the notice fills that box with inset: 0, which drops the two constants that were copied from the Engine's own layout. The package's rule was "no sheet may declare position: fixed"; it now also proves both declarations, reading the body of each rule.

**1.8.7 is one player's library of 200 cards.** Their cast list stopped around the letter M, and every card past it showed up as “No longer in your library” — deleting a character from the Engine made exactly one more appear. The package asked the catalog route for `limit=500`; the Engine caps any limit at `LIBRARY_PAGE_LIMIT` (100) and answered with a first page, which is where the library ended. Reading is now a walk: every page, by `offset`, until `hasMore` clears, and a walk that cannot finish REJECTS — half a library is indistinguishable from a whole one, so handing it over is worse than handing over none, and the wizard keeps the list already on screen. The same single page fed the preset pruning, whose guard (a page that came back full is not the whole library) compared against the 500 that was asked for rather than the 100 that arrived, so loading a preset silently dropped every card past the hundredth as gone from the Engine. Nothing else moved: no route, no stored data, no art.

**1.8.8 is a lock that shut more than it meant to.** A Character Story holds the main story until it ends, by design: a chapter left half played next to an unfinished Character Story was a state that should not exist. But the three routes that advance the main story (`/chapter-plan`, `/story/start`, `/battle/start`) asked whether a Character Story was open without saying which chapter they were serving, so they also refused chapters already cleared on Normal — while the chapter list drew those as openable, and the client, reading the refusal as "go to the Character Story", bounced the click there. Replaying Hard and Very Hard, or re-reading an old chapter, advances nothing. The lock now takes the chapter: one cleared on Normal is past story and is never held, and the next chapter still waits. There is no chapter in progress to hold: a Character Story is only offered once the chapter before it is cleared.

**1.8.9 is a character drawn a woman and narrated a man.** The portrait is painted from the unit's `appearance`, and a field derived from it (`identitySex`) tells a group scene how to count its subjects. The narrator never received it: the one cast formatter — the planner's, the beat's and the Character Story's — sent name, role, description, personality and clothes, so an ambiguous description let each side guess. That formatter had already solved this for clothes, by sending the same derived line the picture paints from; the sex was simply left out. The sheet and the planner's index line now carry `(she/her)` or `(he/him)` from that one field. The field is binary — the derivation asks male or female only, and a stored `other` reads female, which is how every group picture already counted it, so no drawing changes. And it no longer depends on art: the two prompts that mint a character ask for it in the same call that writes the sheet, and characters created before that are filled in by one call per world the first time the story is told. Its answer is keyed by character number — a bare list is only trusted at its exact length, because one that comes back short would hand a character somebody else's sex — and is saved on each unit; once every character has one, the call is never made again. It cannot stop a plan or a scene, whatever goes wrong inside it, and one rule covers every way a character can be left without a saved answer (the call failing, the model leaving them out, a write losing its revision, an error): the fill waits ten minutes before it is tried again, so the same answer is never paid for on every scene.

**1.8.11 is art paid for twice and a boss that healed off its whole bar.** Every painter asked "is this already painted?" when it was queued, then waited for the image connection's turn; on a slow connection the queue outlived the 20-minute dedupe ceiling, the next request found the lock expired and nothing filed yet, and painted it again. Now every painter — a chapter's backgrounds and enemies, banner art, portraits, key images, Bond backgrounds, the outfit rotation and the Bond outfit — re-reads what is filed with that turn held, and only then paints and files (`paintOnce`). The rotation files each outfit as it lands, merged by unit, instead of all at the end; the banner, key image and portrait writes are checked and retried; a Bond outfit already in the wardrobe with its rung unsettled is settled and handed over. The chat photo is asked once and was left alone. And every heal scales off the healer's max HP, which for a Tower boss is inflated by its boss shape and floor weight: the floor 40 Mender healed 22.5% of that bar per Ultimate. A boss now heals from one of its escorts' bodies (`healAs`, relative to its power), in the fight, the CP and the enemy sheet alike; `healAs` is frozen with the fight so the claim replays what the screen played. The Mender's weight was re-fitted on both Tower benches, 1.54 to 1.15.

**1.8.12 is a Character Story that could only be compressed once.** Compressed chapters can be merged into one entry, as long as they are contiguous; Character Stories arrived later, got their own compression, and were left out of the merge — a comment even decided it the other way. Now the Continuity rows come from one builder (`continuityRows`), in the order the story happened: each Character Story after the chapter it followed, and several after the same chapter in the order they were opened (a part stamps `opened` once; older ones keep the previous order). The merge takes the ticked rows by key, rebuilds those rows and refuses anything that is no longer contiguous (`stale`), not compressed, not played to the end (a chapter with a fight still owed), or concurrent in the same world. It anchors on the first chapter it holds, else on the first story's key, and lists every story it swallowed in `bonds`, carried over from merged rows. `absorbedBonds` is built before any walk and asked first by every reader, so a swallowed story is never sent again — not as its summary, and not as its raw beats, which is what a story without a summary falls back to — and is not offered for compression again. The merge prompt labels each piece and names each story once with its part; the merged text must name each story (a whole word of the name, particles aside), or it is refused, the screen says which story was left out, and nothing changes.

**1.8.13 is a world named in Korean, and a phone held sideways.** A location's ID was its name lowercased with everything outside `a-z0-9` turned into dashes (`gs` on the server, `oc` on the client), so `달빛 숲` became an empty ID: the server skipped the place and `/background` refused it, and `숲 1` and `동굴 1` both became `1` and shared one picture. Both sides now keep Unicode letters, marks and digits after NFC (marks too, or Hindi `काला` and `किला` would collide), and cap at 60 code points instead of UTF-16 units; an ASCII name keeps exactly the ID it had. A place already painted under its old lossy ID is still found: the locations document is read through `gsPlaces`, which also answers to each stored place's new ID (from its stored name) without rewriting anything, so nothing is painted twice and two names that used to collide stop sharing. `/background` refuses a slug carrying a path separator, `..` or a control character (`bgSlug`). On iPhone, the package's `:host { all: initial }` undid the Engine's `-webkit-text-size-adjust: 100%`, so Safari enlarged the game's text in landscape; the arena sets it back. The arena caps at `100dvh` (with a `100vh` fallback), a fullscreen arena pads by the safe-area insets, a short landscape screen (`max-height: 500px`) drops the frame's padding, border and shadow and tightens the Settings plates, and a fullscreen toggle the browser cannot honour (iPhone Safari has no element fullscreen) is removed rather than left doing nothing. The 16:9 stage and the orientation handling are unchanged.

**1.8.14 is world creation on a phone held sideways, and a field iPhone zoomed into.** Every screen lives in the 16:9 stage, so on a landscape phone (~874×402) the creator was a 533px-wide box with gutters either side, and its pinned brand row, step tabs, error line and nav took about 250px, leaving the field grid (its only scroll region) 30–70px. On a short landscape screen (`max-height: 500px`) the setup sheet now widens the stage to the arena (`.gf-stage:has(.ob-root)`) and makes `.ob-frame` the one scroll region: the brand and tabs scroll away with the fields, the mark is hidden, the textarea is shorter, and the nav sticks to the bottom on the creator’s `--ink` until a text field has focus (the keyboard is up), when it rejoins the page. Changing step scrolls the frame back to the top and an error scrolls it to the end, where the error sits above the nav (`obScroll`); a desktop frame never scrolls, so both are no-ops there. iOS zooms into any focused field under 16px, and the game’s ramp drew them at 7–9px; the Engine’s own 16px floor stops at the package’s `:host { all: initial }`, so on a coarse pointer the arena sets typed fields to 16px. A mouse keeps the ramp, and the Settings readout and in-game changelog now say 1.8.14.

**1.8.15 is a list that stays where you left it.** Ticking a card for the cast, or a theme for outfits, re-renders the whole list (the cast's `.cs-list` in `bi()`'s `w()`, the theme list in `vi()`) through `innerHTML`. Chromium keeps a scroll box's position across that, but WebKit (every iPhone browser, and Safari on a Mac) resets the list to the top, and every scrolling ancestor with it; on a sideways phone, where 1.8.14 made `.ob-frame` the one scroll region, the whole creator page jumped too. Both renders now note the `scrollTop` of the list and each scrolling ancestor before the rebuild and put them back after it. Changing step still lands at the top (`obScroll`), and the Settings readout and in-game changelog now say 1.8.15.

All generation — world text, cast sheets, portraits, banner art — runs through the Engine profile's own configured model and image connections. The package adds no external services and sends nothing anywhere else.

## Payloads

`client.js` and `server.mjs` are single-file esbuild bundles contributed from the package's own source tree, which is maintained outside this repository. The artifact zip, manifest hashes, and catalog entry are re-derived from the committed payload bytes by the package builder, so they cannot drift from what ships.

From 1.8.13 on, `client.js` and `server.mjs` have been edited by hand here. For each, `bundle-patches.json` names the last contributed bundle (its commit, sha256 and size) and records each later edit, in order, as a find-and-replace pair; `tests/gacha-forge-location-ids.regression.mjs` undoes them on the committed bundle to reach those base bytes and redoes them to reach the manifest's hash, and fails if a new hand edit is not recorded. A new upstream drop should carry these edits, and then becomes the new base with an empty patch list.

Rebuild the artifact and catalog entry from the repository root:

```bash
node scripts/build-gacha-forge-package.mjs
node scripts/test-catalog-lanes.mjs
node scripts/validate-package-locales.mjs
node scripts/validate-catalog.mjs
```
