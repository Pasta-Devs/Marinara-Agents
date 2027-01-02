# Slurp release notes

## 0.7.11 — 2027-01-02

- Fixed: new posts arriving or a comment on an older post no longer reload the feed from the top and drop the posts you had loaded. The loaded posts stay, along with your place in the feed and the comment form, and fresh posts wait behind the New posts button. A post action's refresh walks every loaded page and merges fresh posts in place, keeping the backlog and its cursor. (#3220)

## 0.7.10 — 2027-01-01

- Changed: on a Marinara Engine that supports it, Slurp keeps each table in 32 files instead of one file per row, so large tables open faster (#3204). Existing data is converted once in the background. The old rows stay in an archive in the storage folder. It takes extra disk space and keeps posts and messages that you delete later. That Engine update changes the storage format, so you cannot go back to an older Engine on the same data. On an older Engine nothing changes.

## 0.7.9 — 2027-01-01

- Fixed: posts you make or request, comments, replies, likes, votes and story views now get the date of the Slurp world instead of the real date, and so do new creators. After restoring a checkpoint, a post you made could drop the waiting posts of that creator. After a skip, new posts and comments appeared below older ones. (#3198)
- Fixed: story rings, story poll results, posts per week and "Now" lines on a creator page use the date of the Slurp world too.
- Fixed: when the world is far behind the real date, automatic cleanup no longer treats new posts as old.

## 0.7.8 — 2026-12-31

- Fixed: switching the posting schedule on after restoring a checkpoint no longer drops prepared posts that are not due yet. Slurp now compares them with its own world date instead of the real date. After a skip, posts that are already overdue are dropped as intended. (#3196)

## 0.7.7 — 2026-12-31

- Fixed: the server start and a backup restore no longer read all Slurp messages once for every chat while looking for old Support lines. With many messages and chats this blocked the server for seconds. (#3192)

## 0.7.6 — 2026-12-31

- Changed: Slurp stores fewer records, so there are fewer files to read at startup. It now removes finished content plans and old entries of the posting queue on its own, along with pictures that only a dropped post still used. It keeps finished queue entries for 2 days, before it was 30. (#3193)
- Changed: Slurp no longer rewrites records that did not change.

## 0.7.5 — 2026-12-30

- Fixed: a persona with its own creator page got a second account with a number, such as @ryusho_2, after viewing a story or commenting. The two now share one handle, and an existing number from _2 to _9 goes away, also in mentions. Two different people with the same name still get a number. (#3160)
- Fixed: under a comment, creators treated the persona behind a creator page as a stranger. They now know its subscription, ties and messages, and see the name of its page.
- Fixed: activity of an account that was lost and made again belongs to the persona again, so its comments can be edited and deleted.
- Fixed: a persona that had liked, commented or viewed a story can be picked as a new creator again.
- Changed: Stir, creator ties and the cast of a post list a persona and its page once. A running couple or drama keeps its people.
- A page that hides who runs it stays separate from the persona. When its persona comments, the public answer no longer uses their messages.

## 0.7.4 — 2026-12-30

- Fixed: Slurp cut many texts at a fixed length before the model read them. These texts now arrive whole: character cards (also those of invited fans and of the other creator in a collab), chat lines, comments, memories, lorebook entries, the picture descriptions of earlier posts, a player persona's About me, and the ideas, briefs and guidance you type. (#3144)
- Changed: lorebook context in posts and messages follows each lorebook's own Token budget. Slurp no longer adds a budget of 1,500 tokens on top.
- Changed: when a request is larger than the connection's Context size, Slurp shortens the longest background texts. Its own rules, the chat and your direction stay complete.
- Long cards, lorebooks and picture prompts make each request larger, so it can cost more. Slurp reads a long card again once for its Life details, and it renews ads made from a long lorebook once.

## 0.7.3 — 2026-12-29

- Added: "Life details: entries per list", under Backstage → Basic → How busy → What gets posted, sets how many entries each list in a creator's Life details can hold: people, places, work, things, habits, running jokes and what is always true. It goes from 6, as before, to 30, and a full list links to it. To fill longer lists from a card, press "Read card again", which clears your edits there as it always did. Lowering the number deletes nothing that is saved. More "Always true" facts make every AI request longer, because each request carries all of them. (#3131)

## 0.7.2 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Add story", "Search creators". Nothing else changes.

## 0.7.1 — 2026-12-18

- Changed: Slurp's background work (automatic refreshes and posts, the audience, messages and follow-ups, the world clock, payment recovery and the automatic purge) no longer uses the Engine's web server. The automatic refresh asks Slurp's own refresh route directly, and everything stops through Slurp's own cleanup when Slurp is turned off or Marinara closes. No behaviour changes. (#3004)

## 0.7.0 — 2026-12-18

- Changed: Slurp asks the Engine for the Engine's own pictures instead of opening its folders. That covers character and persona avatars (for the small copies the feed shows), the gallery pictures a post links to (when a model looks at them) and Professor Mari's sprites (references for her pictures).
- Changed: new backup archives, restore uploads waiting for Apply and timeline checkpoints are again readable only by the account that runs Marinara, as they were before 0.6.0. Files that 0.6.0 wrote keep the access they have. On Windows they keep the data folder's access rules.
- Changed: Slurp's routes now run on the Engine's standard web routes. Their addresses, answers and size limits stay the same: a backup upload still takes up to 2 GB, a picture upload up to 20 MB.
- Needs a Marinara Engine with capability API 1.868 or newer; an older Engine keeps the Slurp it has.

## 0.6.0 — 2026-12-17

- Changed: Slurp keeps its pictures, timeline checkpoints and backup archives in its own folder, `package-data/slurp2` in the data folder. On its first start it copies `gallery/slurp2-media` and `slurp2-checkpoints` there, checks every copy and leaves both old folders as they were, so everything saved before the update keeps working. If a copy fails its check, Slurp does not start and names the folder; nothing is removed, and the next start tries again. Links in the old folders are not copied; Slurp's log names each one. Once 0.6.0 works for you, copy the files those links point to into the same place under `package-data/slurp2`, then delete the two old folders to free the space.
- Changed: the Engine's file store sends the pictures, so a request for part of one gets only those bytes. An Engine avatar at a width Slurp does not keep now opens from the Engine's own avatar address.
- Needs a Marinara Engine with capability API 1.866 or newer; an older Engine keeps 0.5.0.

## 0.5.0 — 2026-12-17

- Changed: the Posts, Media, Stories, Subscribers and Followers tabs on a Creator's profile are now the ones Marinara Engine hands to packages, like Stir's tabs since 0.4.45. They keep their counts, the line before Subscribers and the Creator's colour under the selected tab, and they still stick under the top as you scroll. Opening a profile or moving between its tabs with the arrow keys, Home and End no longer scrolls the page; only the tab row scrolls sideways when it is wider than the screen.
- Needs a Marinara Engine with capability API 1.865 or newer; an older Engine does not load this version.

## 0.4.47 — 2026-12-17

- Changed: character hooks and gallery path helpers that Slurp never used are gone from the shared host code it builds from. No behaviour changes. (#2956)

## 0.4.46 — 2026-12-16

- Added: two image styles for Pony-family SDXL models, Pony and Pony (AutismMix), in the Image style lists under Backstage → Basic → Pictures and in Creator settings → Images. Pony starts the prompt with score_9, score_8_up, score_7_up, masterpiece, best quality, absurdres, and its negative prompt holds score_5 to score_1 with the usual quality negatives. Pony (AutismMix) starts with the same score tags, and its negative prompt holds only text, watermark, logo and signature, since its author says generic quality negatives make pictures worse. Thanks to Teashrock for the request.
- Changed: with a tag model, a drawn Creator's art style (such as "anime illustration, cel-shaded, 2D") now follows the image style's tags instead of leading the prompt, so score and quality tags come first. Natural-language prompts are unchanged.

## 0.4.45 — 2026-12-16

- Changed: the Love, Work, Drama, Life and World tabs above Stir's deck, the section list beside Creator settings and Slurp's search fields are now the ones Marinara Engine hands to packages, so they look and work like the Engine's own. The arrow keys, Home and End move between those tabs and sections. A search field shows a clear button once you type, and in a dialog Escape empties the field before it closes the dialog. Searching a conversation still closes on Escape, and Find a setting still opens with Ctrl K and walks its results with the arrow keys. The tabs on a Creator's profile stay as they were.

## 0.4.44 — 2026-12-16

- Changed: the rest of the interface text that was written in English inside the code now has locale keys, so it can be translated. That covers a conversation's overview panel (its sections, figure names, values, hints and status lines, while the edit fields keep saving under the same names), the field names in the Creator workshop's proposals, and the errors shown when a backup or restore fails, a wardrobe file does not load, a post image cannot be edited, a sign-up stops, a Ties action fails or an audience configuration has the wrong version. A few errors and the "Not enough coins" message used the Engine's translations instead of Slurp's and now use Slurp's. English text stays the same, except that the overview shows the coins spent as the amount and the coin glyph, like the rest of Slurp, and "1 strike" now reads right for one. The start screen is unchanged.

## 0.4.43 — 2026-12-16

- Changed: the Summary, Flowchart and Canvas views of a post's Deep details now take their text from locale keys, so they can be translated. That covers the story of how the post was made, the step and data source names, row labels, notes, the "where it came from" lines and the Canvas controls. English text stays the same, except that "1 message" and "1 character" now read right for one. The conversation overview and some error messages are still English only.

## 0.4.42 — 2026-12-16

- Changed: interface text that was written in English inside the code now has locale keys, so it can be translated. That covers Story Packs, the All data view of a post's Deep details, a message's Deep details, the thread's connection switcher and follow-up times, the Creator workshop, the prompt recipe names and descriptions, picture and photo tools in messages, and a few errors, labels and screen-reader names elsewhere. English text stays the same, except that a few counts now read right for one, such as "1 arc" and "1 field change selected". The Summary, Flowchart and Canvas views of Deep details, the conversation overview and some error messages are still English only.

## 0.4.41 — 2026-12-16

- Changed: most dropdowns in Backstage, Creator settings and the Creator profile form are now the ones Marinara Engine hands to packages, so they look and work like the Engine's own: a list on desktop and, outside Creator settings, a sheet on a phone. That includes the profile form's relationship and connection pickers and the section picker in Creator settings on a phone. Dropdowns inside Slurp's own sheets, the ones that pick several items and a few others stay as they were. Your settings stay as they are.

## 0.4.40 — 2026-12-16

- Changed: the server makes its ids with the Web Crypto API instead of Node's crypto module, and the gamble unlock's coin flip uses the shared helper kit's `randomInt`, which gives the same 0 or 1. Ids keep their format. Nothing changes for users.

## 0.4.39 — 2026-12-16

- Changed: client helpers Slurp carried word for word like Noodle (the poll emoji split, the markdown syntax readers, the crop geometry and the Long-Term Memory status check) now come from the same shared copy, the social kit. No behaviour changes.

## 0.4.38 — 2026-12-16

- Changed: server code Slurp carried word for word like Noodle (the refresh schedule, response-format parts, shared prompt lines, image and vision limits, handles and sampling options) now comes from one shared copy, the social kit. No behaviour changes.

## 0.4.37 — 2026-12-16

- Changed: Slurp's stylesheet drops 34 classes that only unused copies of Engine files named. No behaviour changes.

## 0.4.36 — 2026-12-16

- Changed: Slurp's client code no longer carries unused imports, locals and parameters, screens, components and hooks that nothing mounted or called (among them the old Stir drama view, the post composer shell and two popover hooks), helpers and types that nothing used, or plan codes in comments. No behaviour changes.
- Changed: the client's two copies of the record check are gone. The package store and the prompt presets use the shared helper kit's `isRecord`, which returns the same for every input.

## 0.4.35 — 2026-12-16

- Changed: Slurp's server features and modules no longer carry unused imports, locals and parameters, helpers and types that nothing called, the leftovers of the retired timeline generation pipeline, or task-letter plan codes in comments. No behaviour changes.
- Changed: the server's remaining copies of the record and string-list readers are gone. The storage model, image generation, settings, continuity routes and generated activity read with the shared helper kit's readers, which return the same for every input.

## 0.4.34 — 2026-12-15

- Changed: Slurp's storage code no longer carries unused imports and context members, helpers and types that nothing used, or date arguments that the canon anchor and tracker readers never read. No behaviour changes.
- Changed: the storage files read records and string lists with the shared helper kit's readers in place of Slurp's own copies, which return the same for every input. Two readers that read some values differently keep their own code under new names, `parseNestedRecord` and `parseJsonOr`.

## 0.4.33 — 2026-12-03

- Linked Marinara card outfits join Slurp’s photo rotation and Guided picker. In Creator settings, you can follow a chat’s wardrobe for new photos.
- Requires Marinara Engine 2.5.3 with Capability API 1.842.

## 0.4.32 — 2026-12-01

- Added: Backstage → Publishing → Background generation hours. Choose up to five daily ranges for automatic text and image generation.

## 0.4.31 — 2026-12-01 [highlight]

- Important: please install this update before your next Marinara Engine update. That Engine update hands packages each persona in the same card format as characters, and older Slurp versions would read a persona's creator profile, appearance and avatar there as blank. Slurp now reads personas in both formats. Your personas and chats stay as they are. (#2554)

## 0.4.30 — 2026-11-28

- With **Lorebook context** on, Slurp sends images from matching lorebook entries to compatible image connections.

## 0.4.29 — 2026-11-23

- Changed: when a Marinara chat with a Creator carries Slurp activity, that Creator stops writing to you first on Slurp while you roleplay. The quiet ends 20 minutes after the last reply in that chat.
- Fixed: the Slurp activity carried into a Marinara chat no longer lists texts a Creator sent first that you have not answered yet, so the Creator no longer remarks that you ignore their DMs.
- Added: Backstage > Messaging > "Pause Creator DMs". While it is on, no Creator writes to you first.
- During both pauses, openers, check-ins, recurring updates, partner texts and drama questions are dropped, not saved for later, so nothing arrives in a burst afterwards. Promises, reminders and task updates a Creator owes you wait and arrive after the pause. Replies to your own messages and finished commissions still arrive.

## 0.4.28 — 2026-11-19

- Changed: the search fields on the Backstage Creators, Prompts and Continuity pages are now Marinara's own search field. Escape clears the text first, and a button clears it.
- Needs a Marinara Engine with capability API 1.832 or newer; an older Engine does not load this version.

## 0.4.27 — 2026-11-17

- Changed: 23 copied helpers now come from two shared modules, `slp-hash.ts` and `slp-coerce.ts`, with the same output. A new regression freezes the hash values, so stored picks and rotations stay put.
- Changed: the drama service uses the drama cast's `pairKey`, and earnings call `slurpDayKey` directly. No behaviour changes.

## 0.4.26 — 2026-11-17

- Changed: Slurp's switches, checkboxes and loading rings are now the ones Marinara Engine hands to packages (capability API 1.830), so they look and work like the Engine's own. The setting rows keep their name and note.
- Changed: deleting an audience profile, a fan type, a storyline type or a content pack asks in Marinara's own dialog in place of the browser's.
- Needs a Marinara Engine with capability API 1.830 or newer; an older Engine does not load this version.

## 0.4.25 — 2026-11-16

- Fixed: a hairstyle the card says is "worn" a certain way ("hair worn in a high ponytail") was read as clothing and left out of the picture.
- Fixed: with Storylines off, explicit posts and occasions still brought in collab and couple partners from saved pairs and old collabs.
- Added: Images › "One person per picture". Post pictures then show the Creator alone, with no partner, guest or collab partner drawn in.
- Added: Backstage › Creators › "Refresh looks from cards". Slurp drafts each ticked Creator's look again from the card, as a Pulse task. One AI call per Creator.
- Fixed: switching back to the Slurp tab no longer counts ad impressions again and rotates the ads.
- Fixed: a fast second toggle in the events list no longer undoes the first one.
- Fixed: a persona's Stir play can only be undone by that persona, also when no persona is sent.
- Fixed: a double tap on a Life panel condition adds it once.

## 0.4.24 — 2026-11-16

- Fixed: cut-off post checks skip bracketed labels before the JSON object, schedule refresh rejects parsed non-object cards, and a relation denial no longer cancels an affirmed bond in a later clause.

## 0.4.23 — 2026-11-16

- Fixed: a post no longer stops in the middle of a sentence when the model runs out of output tokens. Slurp now sees that the answer was cut off and asks the model once more for a shorter post, in place of publishing the cut text.
- Fixed: a card line that denies a relation, such as "not established friends" or "they aren't friends yet", no longer makes the two Creators friends.
- Changed: the Creator settings tab that holds Delete is now called "Tools & delete", so you can find it.
- Fixed: a double tap on "Resolve" for a Support ticket writes one line and gets one Creator reply.
- Fixed: two subscription prices saved at the same time both stay saved.
- Fixed: one damaged stored row no longer stops a Creator's request list or a scheduled follow-up, and a damaged character card gives a clear error when you refresh a conversation schedule.
- Fixed: "Save to Slurp" from a chat checks that the chat has that character.

## 0.4.22 — 2026-11-13

- Fixed: A collab or couple post now shows every partner in its picture. A nude picture no longer gets clothes from the Creator's card, the Stage appearance or a saved look. "Completely naked" counts as no clothes. (#2274)
- Changed: A joint post draws its partners in only at a clothed level; a nude or explicit picture still needs the spice consent check. A viewpoint the written scene names now wins over the weighted camera pick. A rewritten prompt that kept a viewpoint phrase is not given a second one. The image connection's own instructions now win on style and format; Slurp keeps who is in the picture, nude or clothed, and the outfit.

## 0.4.21 — 2026-11-12

- Added: Backstage > World clock. Slurp now has its own date. You can skip it forward by whole days, and you can go back only by restoring a checkpoint. A skip changes the date and nothing else: no posts, messages, events, stipends, income or cleanups are made for the days you skipped, and queued replies keep the wait they had left. Slurp saves a checkpoint before every skip and keeps the newest five by default. Manual checkpoints are never deleted. A restore saves a safety checkpoint first, brings back the data, settings, pictures and world date, keeps Slurp paused if it was paused, and puts the old state back if anything fails.

## 0.4.20 — 2026-11-11

- Changed: Slurp reads characters and character groups through Marinara Engine instead of a bundled copy of its storage, so a later change to how the Engine stores characters can't leave them blank. Refreshing a Creator's conversation schedule saves only the schedule keys, so a card edit made at the same time is kept. Needs a Marinara Engine with capability API 1.819 or newer. (#2242)

## 0.4.19 — 2026-11-10 [highlight]

- Important: please install this update before your next Marinara Engine update. That Engine update stores personas in a new format, and older Slurp versions read every persona there as blank: no name, description, appearance or About Me in feeds, profiles, messages and pictures. Slurp now reads personas through Marinara Engine, which reads both formats. Your personas and chats stay as they are. (#2230)

## 0.4.18 — 2026-11-05

- Added: Backstage > Live shows has a Tip goals group. "Goal size" makes the room's goals and menu prices smaller or bigger. "Own goals" sets up to three goals for one Creator: an amount and what happens. They replace the made goals in that Creator's next shows, and the Creator acts out the text when the room hits the goal. Viewers cannot tip for an own goal's reward directly.

## 0.4.17 — 2026-11-02

- Fixed: refreshing a Creator's conversation schedule read only the card description and personality. An Engine card split (Engine #8543) moves scenario and backstory into their own fields, so the schedule lost them. It now reads description, scenario and backstory (top-level or `extensions.backstory`). The canon reading, picture look and flavour brief already read the split fields.

## 0.4.16 — 2026-11-02

- Fixed: Pulse kept a made first post as "Creating first post… running" for a day. The server reports a made first post as `generated`, and Pulse now counts that as done.
- Fixed: a second Creator in a picture lost their reference picture when the posting Creator had none of their own (no linked card, or no picture). Their picture now goes along when avatar references are on and the provider takes them.
- Fixed: Professor Mari's page asked for attention whenever the Engine updated her built-in card, and the player could not act on it. Her page now follows her card without a "card changed" or appearance review flag.

## 0.4.15 — 2026-11-01

- Slurp can tell Long-Term Memory what is true about your Creators, so chats know it too. A new "Tell Long-Term Memory about your Creators" switch in Backstage (Engine link) is off by default. From then on, facts you write or promote, couples and friendships between Creators, and how storylines end become memories. Nothing from fans or DM threads is sent. Turning it on asks whether to turn on Long-Term Memory's "Other Agents can add memories" when that is off.
- Slurp's own facts no longer come back to Creators as memories, so they are not told twice.

## 0.4.14 — 2026-10-31

- Fixed: nude and explicit pictures showed everyday clothes. A post at the nudity or explicit level (after access and intent) now picks only intimate wardrobe looks (lingerie, swimwear, a towel, nude and similar by name, summary, description or tag), never falls back to an everyday look, and the writer may return no look.
- At those levels the writer is told the outfit is nothing or only what the scene needs, the Creator's usual wardrobe note is not a fallback, and an outfit of "nothing" adds no `Wearing` line to the picture prompt. Clothed and suggestive posts are unchanged.

## 0.4.13 — 2026-10-31

- Wardrobe looks can be exported and imported as JSON. Export the whole wardrobe or a single look, and import a file back into the same review list as the AI import. No model call is needed, and {{random}} in a description stays as written.
- Rewritten commission requests keep up to 1000 characters instead of being cut off at 400.
- A scene's setting, action and visual direction may be up to 1500 characters, so a long visual direction no longer fails "Post now" on a collab.

## 0.4.12 — 2026-10-30

- Wardrobe import finds looks again. It accepts untidy model replies (other list names, extra fields, long summaries, tags as one line) and has room for long replies and thinking models.
- The "Legacy wardrobe note" source says "(empty)" when the Creator has no old note, so it is clear why you cannot pick it.
- Long-Term Memory no longer turns people from your chats into collabs. Creators keep those people out of posts and DMs unless the brief names them, and new installs recall only the relevant memories.

## 0.4.11 — 2026-10-29

- Backstage (Engine link) no longer says Long-Term Memory isn't sharing after its "Other Agents can read memories" switch is turned on. The line clears at once after Slurp's offer, and the next time the panel loads after Long-Term Memory's offer or Memory Settings.

## 0.4.10 — 2026-10-29

- Turning on "What your other Agents know" now asks whether to turn on Long-Term Memory's "Other Agents can read memories" when that switch is off. "Turn it on" changes only that switch; "Not now" leaves it alone.

## 0.4.9 — 2026-10-29

- Creators' posts and DM replies now use what Long-Term Memory remembers about them, through its recall service. A new "Long-term memory" choice in Backstage (Engine link) sets whether they get whole memories (the default) or only the parts that fit the post or message. It shows while "What your other Agents know" is on.
- Backstage says when Long-Term Memory is missing, or is not sharing ("Other Agents can read memories" is off in its Memory Settings).
- A DM brings in the persona's memories only when that persona's Slurp page uses Linked identity. A hinted or concealed page never does.
- The Creator brief no longer reads Long-Term Memory's storage; the Character Tracker, World State and Persona Stats lines are unchanged.

## 0.4.8 — 2026-10-28

- World lens: the canon-anchor reading also returns `world` (era, device, money, festivals). Cache version v4 → v5, so each card is read once more in the background. A modern card has no lens and nothing changes.
- The Creator brief (posts, DMs, comment replies, scenes, Stir suggestions, rewritten fan lines) and both live show prompts get one "Your world" line for a non-modern lens. Drama and Support desk prompts do not use the brief and are unchanged.
- Pictures: a non-modern Creator never gets the mirror, desk or screenshot camera source, so no phone or screen appears. The image model gets no world words.
- Holidays: when events run, a non-modern Creator is told to play them as their world's nearest festival.
- Culture-shock fans: about 1 in 4 regular fan comments under a non-modern Creator's post comes from a free bank per era.
- Backstage: the canon-anchor editor shows and edits the world (era, device, money, festivals); a player's fix survives a new reading.

## 0.4.7 — 2026-10-28

- Fan comments see the post: a short title (40 characters or fewer) gets quoted in some questions and reactions, the question bank has 16 more lines, and a fan line is skipped when the same text is already under the post.
- Fan questions as callbacks: a top-level fan question under the Creator's recent posts (1–30 days old) is a new callback kind, `question`, so a later post may answer it.
- Five business arcs join the built-in arc library: sale week, burnout and comeback, new gear, leak scare and page anniversary. Saved libraries get them through the existing normalize step.

## 0.4.6 — 2026-10-28

- Niches: the card reading now names each Creator's page niche (main + up to two side niches, from a fixed list). The reading refreshes once for every Creator.
- Post jobs: each ordinary post gets a kind (try-on haul, gym set, finished commission, stream setup, fan request, teaser, …). The niche weighs the jobs, the main niche keeps at most half of the last 8 posts, and a Creator never repeats one of their last 3 jobs. Spice is not changed.
- Card notes edits keep the niche.
- Jobs fit the post: a job with its own place (gym, kitchen, stage) only goes on a post with no place yet, intimate jobs need a card heat of at least flirty, and avoided topics drop the job.
- The card reading refreshes once for every Creator; on a card you never edited, the heat range may shift a little with the new reading.

## 0.4.5 — 2026-10-28

- Outfits change: a Creator who never had a wardrobe gets one filled from the card once (a closet you emptied stays empty), so pictures stop showing the same clothes.
- Pictures follow your image style: a painted style no longer gets "personal photograph" words. In the story it is still a photo.
- Automatic captions are short lines under the picture (about 40–160 characters, cut at a sentence end above 280).
- Halloween costume contest in October (Settings › Stir › Drama): three Creators post costumes, you pick the winner, the winner posts a reward set.
- Live recaps are built from the show (what you got, goals, coins, top tipper), so two shows never post the same text.
- The daily world tick sees the recent themes, so the feed no longer gets "Cozy" trends day after day.
- Fewer wasted slots: the planner stops adding post slots past posts per day, and one slot opens one campaign.

## 0.4.4 — 2026-10-26

- Live shows, rebuilt: code runs every show minute by minute (fans, tips, menu orders, goals); while you watch, the model writes the host and the chat, and the host answers you by name.
- Live pictures about once per minute, and private shows at the Backstage price and length.
- Go live yourself as your persona's Creator, or as any Creator from Stir; the room reacts and suggests your next move.
- "X is live" notices, a thank-you post after each show, and a Backstage > Live shows page.
- The cam is told in words on the stage, so a show works without pictures; pictures follow those words. A live Creator's Moments tile opens the show. Live is portrait on every screen, with a slim top bar.

## 0.4.3 — 2026-10-26

- Slurp starts again on Engine builds with zod 4. The feed post and Creator generation routes no longer stop at load with "Right-hand side of 'instanceof' is not an object" (zod 4 has no `ZodEffects`); they extend the plain object schemas instead.

## 0.4.2 — 2026-10-26 [highlight]

- Slurp starts again on Engine builds with zod 4. Settings sections with nested defaults are filled in again, so the server no longer stops at load with "Cannot read properties of undefined (reading 'curve')".
- On zod 4 Engines, saving part of the Slurp settings, a Garnish ad or a creator account no longer resets the fields you did not send to their defaults. Creator access and auto-posting defaults are filled in again too.

## 0.4.1 — 2026-10-24 [highlight]

- Fixed Story viewer clicks passing through to the feed or Engine behind it. Close, Creator profile, menu, navigation and picture controls respond again.

## 0.4.0 — 2026-10-23

One release for everything built since 0.3.53 (unreleased 0.3.54 to 0.3.65 folded in):

- Storylines: arcs, dramas and situations run on one storyline engine; Story Packs import v2 files, one JSON `fit`, one Packs list with a gate and Remove, topic switches `<pack>:<topic>`.
- Packs (off by default): Family pack and five kink packs (Lingerie, Cosplay, Feet, Dom/sub, Exhibition).
- Intimacy ladder: rapport tiers open doors in DMs (`slurpRapportDoors`), the highest tier is kept.
- Paid sexting sessions (`SlpSextingBar`); Stir as a slide-up sheet (`SlpStirDeck`); Stories in Slurp's own layer.
- Fixes: DM prompts know the player's latest public posts, @tagged Creators join the picture cast, tag-list looks go over whole, picture prompt rewrite floor 8192, wardrobe tag commas, neutral wording; Images > Advanced "Keep original picture files".

## 0.3.53 — 2026-10-21

- Image failures marked nonretryable by the Engine no longer start automatic replacement requests. Slurp also stops later background retries for posts and Creator artwork, and keeps post prompts for a deliberate retry.

## 0.3.52 — 2026-10-20

- Fixed: an automatic post no longer reads a Creator's card or refreshes shared ideas with the AI while one of your chats on the same connection is replying, and an automatic post no longer makes your other automatic work (Noodle's too) wait 30 seconds. A new Creator's first automatic post no longer refuses itself.
- Fixed: Write, Improve, Draft voice, Generate schedule, the page style and "Let <Creator> design it", a plan you ask for, an appearance you generate and picture descriptions for replies now take their turn on your connection like your chats, so automatic work waits for them.

## 0.3.51 — 2026-10-20

- Changed: Slurp now uses Marinara Engine's own settings, dialogs, notifications, Local Model and connection queue instead of carrying copies of them. It no longer resets your Engine settings or starts a second Local Model, its background work waits while a chat on the same connection is replying, and its notifications appear where you put yours. The download is smaller. It needs a Marinara Engine release after 2.5.0. On 2.5.0 and older, the version you already have keeps working. (#1478, #1487)
- Changed: the sticker and emoji pickers no longer show the chat emoji-selection settings. Those belong to a chat, and Slurp has none.

## 0.3.50 — 2026-10-19

- Added: tapping an ad (the button, the picture or a wall tile) opens an ad sheet with the picture, brand, product, copy and price feel, and still records the tap. The old "Opening … promotion" toast is gone.
- Added: Settings › Fans & money › Collect has a "Daily limit on Collect" switch (`walletPayoutDailyLimit`, on by default). Off, Collect moves every whole coin of your Creator earnings at once.
- Added: Messaging › "What fans ask for" is an editable list for the wish in a commission request (`messagesCommissionAsks`); empty keeps the built-in asks.

## 0.3.49 — 2026-10-19

- Fixed: restoring a backup checks each media file more closely. Only PNG, JPEG, WebP, GIF and AVIF pictures whose file extension matches their contents come back; anything else is skipped and listed with the skipped entries (#1476).
- Fixed: AVIF pictures in a backup were dropped on restore. They now come back like the other formats.
- Changed: Slurp sends every stored picture (posts, messages, avatars, banners, ads) as the image type its contents show (#1476).

## 0.3.48 — 2026-10-19 [highlight]

- Changed: Creators whose character has a Conversation Schedule now follow it. Slurp only read a bare "06:00" and the Engine stores ranges ("06:00-08:00"), so every block was dropped and availability was guessed from the last post. Ranges, including ones past midnight, are now read as the Engine reads them. Time between blocks is free time, online; a block's status decides (offline and dnd are away, online and idle answer); a block without one falls back to its activity words. The post brief's day plan reads the same ranges (#1436).
- Fixed: a promised follow-up could be postponed forever while the Creator read as away. More than 12 hours past its first due time, it now goes out at its next check even if they are away. A fan waiting for a reply, a cool-off and night quiet still hold it (#1436).
- Fixed: a name only matches inside one tag or line ("summer, rain" is not "Summer Rain"), and companion reference pictures come only from the companions found in the scene.

## 0.3.47 — 2026-10-16

- Fixed: in tag mode, a Creator's identity tags ("Always in their pictures" or the card name) stayed where the prompt writer put them, often behind the count and body tags. Whole tags now move to the front of the Creator's part, once, in the writer's spelling (#1428).
- Fixed: "The image model knows this character" added the card name a second time when the writer used tag order ("ryuuzaki umi" for "Umi Ryuuzaki"). Names now match in any word order.
- Fixed: a companion the writer named by their card or tag name got no look, no reference picture, and kept the one-person rule. Companions now match on display or card name, whole words in any order (#1429).

## 0.3.46 — 2026-10-15

- Added: Creators react to each other. Each hour a character Creator may like or comment on another Creator's public post (about two a day), persona Creators' posts included. Free canned copy; no messages, tips or subscriptions between Creators.
- Fixed: the browsing persona was saved per browser, so one install could show an empty Inbox on one device and 87 unread on another. The pick is now a Slurp setting shared by every device; an older per-browser pick is saved once.
- Fixed: the custom tag field greyed out with no reason when a draft had filled all eight tags. It now says so.
- Fixed: Hinted profiles checked tags joined with the bio, so words from separate fields could add up to a copied source detail. Tags are checked one at a time, and the save error names the tag that leaks.

## 0.3.45 — 2026-10-15

- Fixed: picture prompts carried the style profile's tags twice. The prompt writer now gets the bare draft; the style is compiled onto its result once.
- Fixed: the gallery fallback picked the first gallery image every time. It now picks the image this Creator showed least recently.
- Added: "Draw missing avatars and banners" in Settings › Images. Off stops background drawing; Open Creators still copy their card's pictures. On for existing installs; first-run setup sets it from its images choice.
- Added: "Caption instructions" in Settings › Images. Blank uses a Slurp default that describes people, clothes, pose, place and text, and leaves out the art style.
- Added: "Always in their pictures" per Creator. The text opens the Creator's part of every picture prompt, after the style tags, in place of the card name.
- Fixed: the post writer no longer dresses Creators in worn-out, faded or shabby clothes unless the card or caption asks for it.

## 0.3.44 — 2026-10-15

- Added: trends. A post that takes off (shown likes; your likes, unlocks and tips count most), your own page's hits, a platform trend, or Stir "Start a trend" (ready-made trends, a starter, what to lean into) starts one. Stir "Steer a trend" changes what it leans into. The right Creators join, each at their own spice level and limits, quote the origin post, peak, then cool; some roast it, some never join. The starter gains followers.
- Added: Discover "Trending on Slurp" row, a trend chip on posts, and trend search.
- Changed: the invented "silly trend" daily-life moment is gone; trend posts skip the feed spice damping.

## 0.3.43 — 2026-10-15

- Fixed: long DMs end at a sentence or word (up to 2400 characters), and commission quotes use the Creator's own prices.
- Fixed: Cancel ends a subscription to a removed Creator at once.
- Fixed: fans react to what a picture shows, not its art style.
- Fixed: post drift. Tips no longer teach a guessed taste, and a spicy kind or taste that other Creators posted that day steps aside, so the whole feed is not in the shower at once. Spice level is unchanged.
- Changed: family is never paired up on its own. Cards that say they are lovers, or the player in Stir, still can.
- Fixed: clearer "monogamous" message in Stir, with the Relationships switch on the Creator sheet.
- Fixed: work mode no longer blurs the coin and G's face; Couples pages are not a missing source; the sign-up scene names an unreachable connection.
- Fixed: a scheduled post goes up once, and a shared-page post waits its turn.

## 0.3.42 — 2026-10-15

- Added: chats with "Carryover to chats" on also learn the character's Slurp storyline, love life, how well they know you, and the Slurp memories a chat with you may read.
- Added: Carryover settings show in how many chats with your Creators "Include Slurp activity" is on.
- Fixed: a scene started from a DM runs on the connection Slurp planned it with, not the Engine's plain default.
- Fixed: an unreadable scene plan is asked for once more before "The scene plan got lost" shows.
- Fixed: "Start the scene" shows an error when the Engine's scene host is missing.
- Fixed: lorebook entries set to "At Depth" reach Slurp DMs and posts.
- Added: Deep details has a "Lore" section with the entries a reply used or had no room for.

## 0.3.41 — 2026-10-14

- Faster: Slurp shows character and persona avatars as small copies instead of the full card picture. On opening Slurp the feed downloaded about 16 MB of avatar pictures (1–2.5 MB each, shown 44 px wide), and Discover about 14 MB more; those downloads also held up the feed's other requests. The small copies are made once and kept in Slurp's own media folder.
- Faster: the "Report" sheet of a post or a reply is built only when you open it. Before, every post card and reply built a closed copy, which made the feed and Creator pages slower to open.
- Faster: the ambient background colour measures the pictures on screen only after the screen has drawn, so opening a screen no longer forces extra layout work.

## 0.3.40 — 2026-10-14

- Changed: Slurp follows a Creator's gender instead of calling everyone "she". Drama packs use the gender of whoever plays each role ("{her:he}" tokens), and pack names and descriptions no longer assume a woman. Post, DM and scene prompts tell the model the Creator's pronouns. A Creator without a gender is "they".
- Added: a "Clothing style" choice in the Creator's stage profile: Auto, Feminine, Masculine or Neutral. Auto follows gender. It decides what a "lingerie" spice post is: lingerie for feminine, an underwear shoot with briefs for masculine, either for neutral. Male Creators no longer get bra-and-panties shoots unless their style is Feminine. The post prompt also names the style.
- Added: a picture of a Creator whose appearance text does not say their sex starts with "Male." or "Female." from their gender, so the image model stops defaulting to a woman.
- Changed: the stage profile field hints read "he", "she" or "they" from the gender you picked.

## 0.3.39 — 2026-10-14

- Fixed: on Android, choosing a picture for a post (in the composer, or "replace" while editing a post) no longer opens the system photo picker, which lists only a few albums such as Camera, Screenshots and Downloads. Android now offers its full file browser, so every folder is reachable. A file that is not a picture still gets "Choose an image file.". Other platforms keep the picture-only file dialog. (#1378)

## 0.3.38 — 2026-10-13

- Added: in a Creator's settings, "Appearance for pictures" has a new button, "Use the card's image tags". It shows only while the linked character or persona has the Image Appearance Override switched on and filled in, and it saves those tags as the Creator's own appearance. It asks first when that replaces an appearance you wrote. "Use linked appearance" (or "Clear override") removes it again. (#1366)

## 0.3.37 — 2026-10-13

- With a Claude (Subscription) connection, Slurp no longer makes a hidden second request to name each session, and a request now stops with an error if Claude Code turns on claude.ai connectors. With a Marinara Engine release after 2.5.0, Claude Code also no longer adds your account email, the date or this computer's details to the prompt. Engine 2.5.0's Claude Code still adds them, and the server log warns about it until you update Marinara. (#1313)
- Changed: avatar references are allowed for SpicyAPI edit models (model IDs ending in /edit) and still left out for its text-to-image models. Slurp's bundled image code cannot call SpicyAPI yet, so SpicyAPI pictures do not work in Slurp until it can. (#1337)

## 0.3.36 — 2026-10-13

- Fixed: a Creator's bio and stage voice now steer what she posts about. The post planner reads them beside the character card (hidden identities stay hidden), so a hobby named only in the bio, such as cosplay, becomes post subjects. The post prompt also says that interests named in the bio and stage voice count. (#1358)
- Changed: the no-repeat rule no longer blocks a theme that the bio, stage voice, or card names as what the Creator does. A new setting, framing, and look each time is still required, and the same outfit or wording is still a repeat. (#1358)

## 0.3.35 — 2026-10-13

- Added: "The image model knows this character" can be chosen while adding a Creator, in Quick setup, in the customise path, in the role-play sign-up and in the manual Create flow. It starts on, like before, and is saved with the new Creator. You can still change it later in the Creator's settings. (#1353)

## 0.3.34 — 2026-10-13

- Fixed: in a chat, a Creator could not see what was inside her own locked posts: the message prompt replaced the body with "[paid post, contents not repeated here]". She now gets the real text, and the existing locked and already-unlocked fields still say whether this fan has seen it. (#1351)
- Fixed: lorebook entries never reached messages. A reply now gets matching entries from the recent conversation the way posts do (same setting, same Creator scoping), and they show in the message Deep details. A failed scan never fails the message. (#1351)
- Changed: the fan's own Deep details view masks the body of a locked post that fan has not unlocked; the Creator's view shows it. (#1351)

## 0.3.33 — 2026-10-13

- Fixed: on a reasoning model (for example GLM) the picture writer and seven other short model calls (Page design, Page style, look reading, fan voice, Stir plans, writing help) sent a small fixed output limit and ignored the max tokens set on the connection, so the model spent it all thinking and returned nothing ("Image prompt rewrite unusable"). They now use the connection's max tokens when it is larger than their small default. The warning also names the limit that was sent. (#1349)

## 0.3.32 — 2026-10-13

- Fixed: the picture writer's result was thrown away as "broke the scene's content level" when it only repeated a word from the Creator's own look or the draft (for example "breasts") on a clothed scene. A word the writer was handed in those two no longer counts as an escalation; limits and the content policy do not count as a source. (#1347)
- Fixed: when the writer's result was unusable, a long look filled the whole length cap of the fallback prompt, so the picture got an appearance and no scene. The look now keeps a bounded share and the scene keeps the rest.

## 0.3.31 — 2026-10-13

- Changed: the guided post (New post, and Stir's "Draft post") is now written by the same generator as the page's own posts, with your wish as the direction. The draft gets the bio, stage voice, brief, spice level, image directions and live events, and comes back as a title, a text and a picture of its own. Before, your wish went word for word into the picture.
- Changed: one composer. The picture is on top, then who sees the post, then one switch for the text: "Write it myself" or "Guided". A guided draft fills the normal title, text and picture; the separate preview and its "Edit" step are gone. A photo you add stays, and the text is written to go with it.
- Added: "Add from Slurp" on Guided: a storyline of the page, a saved idea (posting the draft uses it up) and a wardrobe look for the picture. Brand deals and collabs stay.
- Known limit: posting a draft written for a storyline does not move the storyline to its next chapter.

## 0.3.30 — 2026-10-12

- Fixed: Write, Improve, the guided post and "Draw" gave a Creator with a hidden or hinted identity no brief at all, so the text was written "in their voice" with nothing about them. They now get the same brief as an open Creator, read at their own disclosure level (no backstory) and with the real name and handle replaced before it reaches the model.
- Changed: Write, Improve and the guided post now also read the page's bio and stage voice, the way a normal post does.

## 0.3.29 — 2026-10-12

- Changed: when the image prompt rewrite gives nothing, the "Image prompt rewrite unusable" server warning now says why: an empty answer, an answer cut off at the token limit, an answer that is not valid JSON or has no "prompt" field (with a short quote of it and the model name), no text connection, a failed request, or a rewrite that broke the scene's content level. Before, every case said "the rewrite did not run or returned nothing".

## 0.3.28 — 2026-10-12

- Added: Deep details for chat messages. Hold a Creator's reply (or right-click it) and choose "Deep details" in the Message menu to see what went into it: the chat facts the reply was built from (relationship, stance, heat, memories), the model, the full prompt and the raw answer. It opens in the same window as a post's Deep details.
- Slurp keeps these details for the newest 50 replies of each chat. Older replies, and replies written before this update, do not offer the item. Clearing a chat removes its details.

## 0.3.27 — 2026-10-12

- Added: "Page style" in a Creator's Posting settings says in plain words how they post (for example "Polished · nearly always pictures · automatic"). The Overview's Posting tile shows the same line. It replaces "Posting strategy"; the number fields are under "Fine-tune page style".
- Added: "Suggest from card" under Page style reads the Character card and proposes a fitting page style, with a short reason and "See exact changes". "Use this page style" applies it; "Keep current" changes nothing. A page note you wrote is never replaced, and Use is refused if a setting changed in the meantime.
- Changed: "Posts without pictures" is now "Lean towards words", without a percent sign: it was never a share of posts. Saved values work as before.

## 0.3.26 — 2026-10-12

- Added: Creators keep what is always true about them. When Slurp reads a card it also notes the few facts that must hold everywhere (how they communicate, senses and body, languages, firm limits, who runs a shared page), and every post, Story, chat and reply carries them, with no extra AI call. Before, a fact late in the card was missing from most requests.
- Added: "Always true" in a Creator's Life details, to see and correct those facts. Life details also show with "Model's choice" post ideas.
- Changed: your Life details edits stay when the card changes: what you added stays, what you removed stays out, the rest follows the card. "Read card again" still clears them.
- Changed: the card reading covers more of a long card, and cards with 。！？ sentence ends or long one-line attribute lists are no longer cut off.
- Fixed: a failed read of stored Life details could erase every Creator's details; saving now reports the error.

## 0.3.25 — 2026-10-12

- Fixed: "Enhance image prompts" no longer drops a usable answer from the prompt model. An answer with a line break inside the prompt, a trailing comma, or text around the JSON object was read as "no prompt", and the picture went out with the capped draft. An answer that is cut off still falls back.
- Fixed: when the AI budget is Off, the "Enhance image prompts" row is off, or its daily limit is reached, the picture now goes out with the full draft, as with enhancing switched off. Before, each such picture logged "Image prompt rewrite unusable" and its draft was cut to 1,500 characters (player report).

## 0.3.24 — 2026-10-11

- Changed: in a picture with a second Creator (a partner, a collab), that person now gets their own look in the picture prompt, labelled with their name and placed after the posting Creator's look. Before, their look reached only "Enhance image prompts", so with it off the image model had nothing to draw them from.
- Changed: the second Creator's "The image model knows this character" switch now applies to pictures on somebody else's page too: their card name goes along (as a tag for tag models) when their identity is open.

## 0.3.23 — 2026-10-11

- Changed: with "The image model knows this character" on, the name now comes after your style profile's tags and in front of the character's look, instead of at the very start of the picture prompt. The inserted look follows the style tags too.

## 0.3.22 — 2026-10-11

- Fixed: reports are now included in backups and restores.
- Fixed: "Create posts now" names the Creators it skipped or could not post for again, instead of only a count.
- Fixed: accepting a commission twice in a row (a double tap, or a retry) no longer draws the picture twice.
- Fixed: chat and commission responses to the fan no longer include a picture's stored file location.
- Fixed: the settings search box in a settings section now stays reachable on a phone instead of disappearing.
- Internal: a Slurp Support desk tick checks its throttle against the tick's own time instead of the wall clock.

## 0.3.21 — 2026-10-11

- Stir's Recent plays follows a collab you suggested or pushed: waiting for an answer, agreed, coming up, turned down (with the reason), blocked, or up on both pages. A posted collab opens its joint post; a deleted post or a collab Slurp no longer keeps says so.
- A collab request still waiting shows Make it happen, which opens the usual preview before anything changes.
- Undo is no longer offered once the joint post is on its way or up; published posts are not taken back.

## 0.3.20 — 2026-10-10

- Choose what a breakup leaves behind: keep the usual history, move on while remembering the relationship without ongoing pining or breakup drama, or forget the relationship in future posts and chats. Stir can also move on or forget an existing ex relationship. Published posts and messages stay; Undo restores the previous choice.

## 0.3.19 — 2026-10-10

Stop a Creator from texting again after being left on read.

- New Settings › Messaging toggle, off by default: "Stop after one unanswered text." A Creator may write first once (an opener, a check-in, a recurring update, a drama question), then nothing more until you actually reply. Replies to your messages, and anything a Creator already owes you (a promise, a reminder, a finished commission), still arrive on schedule.

## 0.3.18 — 2026-10-08

Engine macros in Slurp, fewer recycled pictures.

- Character cards and wardrobe looks resolve Engine macros such as `{{random::red::green::blue}}`, `{{char}}`, `{{user}}` and `{{#if}}`. A wardrobe look rolls again for each post.
- Macros that need a chat, such as `{{input}}` or chat variables, resolve to nothing in Slurp.
- Picture reuse: each earlier picture goes up again at most once, and a repost is never the source of another repost. New setting in Settings › Publishing: Off, Rare or Regular (the old behavior). Off stops automatic reuse; a reuse the player picks still works.

## 0.3.17 — 2026-10-06

Spice in one place, user reports, speed.

- Spice: one level (Clean, Flirty, Suggestive, Explicit) for text and pictures, set in Settings › Spice, per Creator in Content rules or Stir. New Language: soft, frank or dirty. Writing keeps only the house style; old presets move over.
- Romance per Creator (Collaborations): off, or only with chosen Creators.
- Collabs: the partner's look and identity reach the post and picture; agreed collabs get Post it now and Drop it.
- Stir: End it works; leaving a Support chat returns to Desk. Send a photo: the whole button picks a file.
- Faster: chat typing, profiles, notifications, feed, inbox; less polling; no blur on chat bubbles.
- Fixes: a profile no longer marks its chat read; bulk add no longer hangs; scenes keep Keep out recaps private and hold tips and drama questions; failed pictures retry.

## 0.3.16 — 2026-10-05

- The shared guide explicitly offers image generation with an on/off toggle and direct image upload; uploading switches generation off so drafting preserves the photo.
- Stir on your persona page and Write a post in an NPC Creator’s Stir use the same simple one-idea draft, with caption and picture preview together. Edit opens the full composer without losing your draft.

## 0.3.15 — 2026-10-05

- Start real Engine roleplay scenes from character-backed Creator DMs, or accept a Creator invite. Choose availability and how the recap can reach Slurp.
- Lock the DM and pause the Creator while a locking scene runs; return the recap to the thread on conclude and recover missed releases after discard, convert, delete, or restart.
- Draft a post from one idea for review in the same composer on every page; Stir hands its draft to the composer.
- Requires Engine Capability API 1.66 for native scene origins.

## 0.3.12 — 2026-10-01

- Fix: the follow-up scheduler no longer logs "No text connection configured" on every poll. It checks for due follow-ups first, and warns once per outage only when work is waiting.

## 0.3.11 — 2026-10-01

Your relationship with a Creator, and a story-first Stir.

- Your chats move your relationship: crush, dating, official, fights, making up. She calls you her boyfriend or girlfriend, sends you free pictures, texts about dates and anniversaries, and can keep it secret.
- Details › You two shows the stage, the dates that matter and the moves, with Undo. Notifications and the main chat know about it.
- Stir: Stir | Desk, your relationship on top, Now showing, Start a story with drama packs you can lead and end. Each persona sees only its own pages.
- Fans leave notes on your page instead of chats. Settings › Overview › Pause all stops all of Slurp.
- Adding many Creators at once: taken handles get the next free one instead of failing, the sign-up runs in the background with progress (close Slurp if you like), and first posts work for batches over 24.
- Fixes: Backstage menu scrolls on short screens, reunions with you are official, a few couple and label bugs.

## 0.3.10 — 2026-09-30

- If Slurp cannot load because this device has no Admin Secret, it now explains how to set one instead of asking you to check your connection.

## 0.3.8 — 2026-09-30

Drama, friends and a People map. Design: `docs/DRAMA.md`.

- Drama (off until switched on in Settings › Stir › Drama): situations and dramas from Story Packs, cast from the Creators on Slurp now, with choices you answer in a DM. Stir › Drama shows what runs; start or end one.
- Starter set: Your partner is a Creator, Roommates, Rivals, Top fan, Friends to lovers, Love triangle, Getting bolder, Open relationship, The secret, You are the other one, Spoiled, She spoils you.
- You as a partner: a couple with your own page starts together and only you or a drama changes it; she texts you like a partner a few times a day, and your chat starts close.
- Bonds: friends, roommates, coworkers and exes, from cards and from the world; they show up in posts and on Pages.
- Stir › People: a living map of everyone's ties and why each one exists.

## 0.3.7 — 2026-09-30

Two-layer economy, faster rewrites, partners in pictures.

- Economy: earnings are platform dollars. A paying fan stands for "People per paying fan" (5) in subscribers and earnings, less a 20% fee; Collect pays 1 coin per 5 dollars, 15–60 coins a day per persona. Old balances convert once.
- Fixes: no Slurp coins for your own Creators from the desk; milestones use shown followers.
- Rewrites: 10 per tick, a waiting count and "Rewrite all now".
- Couple and collab pictures may show the partner when the post calls for it.
- Messaging: quote delay and your own first lines. "Blur pictures until tapped".

## 0.3.6 — 2026-09-30

Faster (measured on a slowed phone), and your own taps never spend the AI budget.

- Speed: a fast scroll no longer restyles the whole feed or shows black gaps; Hub and profiles draw a few cards at a time; fewer polls, cached server work; Settings loads only what is open; other languages load on demand; new pictures are stored as WebP.
- AI budget: only the world's own writing counts; anything you ask for never uses it and "Off" never blocks it. New AI limits page and a Creator Pages connection.
- Slurp Support: attach or order an image, link a post or Story, ask for photo verification; a staff-console menu, no Commissions, one grey console, pictures that load.
- Fixes: Stir's Support tools no longer grey out "Do it"; Creator Pages keep their blocks.

## 0.3.5 — 2026-09-29

Support desk, polyamory, character names in pictures. Design: `docs/SUPPORT-DESK.md`.

- Support is no fan: each Creator gets a desk record (trust, suspicion and the risk of being caught, badges, feature or throttle, favours, a challenge, a contract, a ticket, leaving). Support is always "Slurp Support".
- Stir gets a Support desk and eight desk actions; Support threads leave persona inboxes. Support chats get offers the Creator answers, perks, warnings, rumours, private notes and a ticket bar.
- The world clock runs the desk on templates. New Settings › Stir.
- Polyamory (off by default): couples of up to four, polyamorous Creators in several couples; each Creator is monogamous or polyamorous.
- Pictures of a known character lead with their card name ("The image model knows this character", on by default); the enhancer learns who they are. See `docs/IMAGE-PROMPTS.md`.
- Fixes: persona switcher hidden on desktop; Inbox badge disagreed with Messages; Inbox listed only three chats.

## 0.3.4 — 2026-09-29

Creator Pages, and Stir built out.

- Profiles get a Page above the posts: six looks and ten blocks (quote, now, collage, list, this or that, Q&A, facts, prices, people, latest poll). It stores only choices and words; pictures, prices, facts, people and polls come from real data, and locked posts only appear as the server's teaser.
- New character Creators design their own Page on a later open; any Creator can be asked to (one AI call, new "Creator pages" budget row) or the player builds it. A week-old AI Page may refresh after real news; a player's Page never changes by itself.
- Stir: new levers (storyline, crossover, tip goal, new look, events), Recent plays with Undo that stays safe when the world moved on, steering what is in play, and suggestions of who would click.
- Fixes: brand deals marked done too early, events started twice, plays twice in Pulse, lost Undo answers, Polish plurals, accessibility.

## 0.3.3 — 2026-09-29

- Renamed from Slurp Remastered to Slurp. The Home tab reads "Slurp" without the trailing period.
- New catalog description; it states that the default guidance is tuned for an adult experience.
- Slurp Legacy (`slurp`) is retired and no longer in the catalog. Its backups still restore here.

## 0.3.2 — 2026-09-29

- Fix "Viewer access could not be loaded" and an empty Home: the viewer feed listed character fan accounts (0.3.0 audience characters) as Creators without a profile, and the client threw on `creator.profile.id`. The feed now lists only accounts with a stage profile.
- Fix "Slurp core storage factory is required" on "Start over, keep Creators" and on the Stir routes: both built the messages storage without its core factory.

## 0.3.1 — 2026-09-29

- New Backstage action "Start over, keep Creators" (`DELETE /api/slurp2/data/activity`): clears posts, post media, comments, messages, fans, world events, queued and stuck work, and the continuity and content plans built on them. It first refunds commissions that were paid and not delivered. Creators, their artwork and projects, follows, the wallet and every Slurp setting stay. For installs that stay empty or stuck after an update.
- "Delete all Slurp data" now also clears post deep details, reports, message follow-ups, world claims and Creator planning rows, which it used to leave behind.
- The empty Home feed says why: automatic posting is off (with a one-tap "Turn on automatic posting"), first posts are still being written, no Creators yet, or no persona yet.

## 0.3.0 — 2026-09-29

Small changes.

- Stir, a new tab: make crushes, collabs, rivalries and events happen between your Creators, in your own words or with a card. Every play shows a preview first and has Undo.
- Life and spice: collabs, couples with an optional shared page, rivalries, brand deals, teases that lead to drops, fan polls, steering with flavour and spice levels.
- A new look for the whole app: floating phone nav, Hub, Stories, profiles, Discover, Wallet, the Dashboard, a role-play onboarding and a What's new sheet.
- Messages rebuilt: a real inbox, full-screen chats, write as Slurp Support, AI fans sometimes get an answer, and promised messages arrive.
- Pulse shows what runs, what is queued, what failed and why, and what comes next. Long actions run in the background and never lock the screen.
- The AI budget grows with your Creators; limits you set yourself stay. Pictures keep their viewpoint and art style better, with an optional prompt enhancer.
- 215 fixes.

## 0.2.78 — 2026-09-27

- bugfixing
- Restyle the update sheet header with a larger animated G face, accent tint and integrated alpha reminder.
- Replace the cost warning with a direct reminder that Slurp uses background image and text generation.

## 0.2.77 — 2026-09-27

- Restore G’s animated face, introduction and alpha reminder in the themed update sheet.
- Remember Details edit mode per conversation and viewer in this browser. Turning it off keeps saved edits.
- Expose the displayed state timestamps and conversation cooldown for inline editing too.

## 0.2.76 — 2026-09-27

- Added an edit toggle at the bottom of messaging Details → Advanced. Numbers become inline sliders, options become selectors, and context can be edited directly. Calculated values use saved overrides without changing payment records.

## 0.2.75 — 2026-09-26

- Fewer selfies and mirror shots: posts now use a propped-up phone, video stills or a friend with the camera more often. Mirror shots are rare, because the image model drew the Creator twice.
- Pictures no longer show the phone: phone and selfie words are removed from every picture prompt, and the negative prompt names phones and doubled people.
- Creators copy each other less: a post sees what the other Creators' pictures showed (clothes, room), and its own history lists subjects instead of camera words.
- More variety: more places, moments, company and post ideas to draw from.
- From staging 0.2.41: the world tick blocks the Engine much less. Slurp settings are validated once per change instead of on every read, and the tick now pauses between Creators, commissions, and actions so other pages and packages can respond.

## 0.2.74 — 2026-09-26

- Settings are rows: what a setting does on the left, its control on the right. Each page says its name once; Reset is at the bottom and resets only that page.
- Overview is the only summary page, with fan and schedule buttons and more tiles. New names: Connections, Storylines (a Story is the short image post) and Writing. Maintenance is one page.
- On a phone, settings open on a list of sections.
- Connections has one row per job and the chat carryover. Creator pictures now sets the connection Creator pictures really use.
- Images uses picture shapes instead of number fields. Story images moved to Publishing. Storyline types, ads and events are compact lists; long explanations fold under How this works.
- Writing starts with Spice level and How far pictures go.

## 0.2.73 — 2026-09-26

- Your own messages no longer use the AI budget: a Creator answers a message you send or a tip you give at once, even when the hourly or daily limit is reached. Only answers that arrive while you are away count against it. The mode and the DM replies switch still apply.

## 0.2.72 — 2026-09-26

- Storylines, Publishing, Images, Audience, Messaging and Prompts show their current settings as a row of chips under the page title. Tap a chip to jump to that setting, even inside a folded block.
- Creator settings tabs with several parts start with a "Jump to" row.

## 0.2.71 — 2026-09-25

- Bounded numbers are sliders with a value chip: weeks between storylines, storylines at once, wallet day start, weekly price change and creator revenue share. A slider saves when you let go.
- Posts per day, storyline check interval and carryover limits have − and + buttons.
- Messaging reply and away delays are four min–max rows instead of eight separate fields; the lower value can never pass the upper one.

## 0.2.70 — 2026-09-25

- Settings have new sections in order of use: Overview, Models & connections, Creators, Posting, Stories, World, Fans & money, Writing & content level, Maintenance.
- Models & connections holds Connections and Image generation, right under Overview. World holds Events and Calendar; Fans & money holds Audience, Messaging rules, Coins and access, Ads and Discovery; Stories holds Storylines, Storyline types and Packs.
- Old links and saved places open the page in its new section.

## 0.2.69 — 2026-09-25

- A Creator's posting schedule is a day list: each upcoming post shows its time, which you change in place and which saves when you leave the field. "Another day" moves a post to a new day at the same time. The 8 Save buttons are gone.

## 0.2.68 — 2026-09-25

- Creator settings open on an Overview status page: what needs review, whether the Creator posts (with a live Auto-post switch), the next post, running storylines, notes waiting in Memory, and a way into each part.

## 0.2.67 — 2026-09-25

- Creator settings have 7 tabs instead of 14: Overview, Profile (identity, appearance, wardrobe), Posting (automation, production, storylines, collaborations), Content rules, Fans & messages, Memory and Tools. Each merged tab shows its parts under their own headings.
- Links and search results that named an old tab open the new tab and scroll to the right part.

## 0.2.66 — 2026-09-25

- Publishing, Images, Ads and Messaging show fixed choices as button rows instead of dropdowns: story rate, post ideas, free teasers, generation mode, image context, appearance updates, ad frequency, steering, content ceiling, era, tone and the default DM policy.
- Every folded block in settings looks and works the same, and shows how many settings it holds.
- The "Set Slurp's pace" wizard is gone from Publishing; the preset cards on the same page do the same job.

## 0.2.65 — 2026-09-25

- Life details sit right after "Waiting for you" in a Creator's Memory tab. People, places, work, things, habits and running jokes are chips: type and press Enter to add, tap the cross to remove.
- The heat range of a card is picked with button rows, and the note filters fold away behind the search box, with the number of active filters shown.

## 0.2.64 — 2026-09-25

- A Creator's Storylines tab follows the Slurp settings by default and shows their values. Turn on "Own value" on a row to set it for this Creator; turn it off to follow Slurp again.
- Storyline types for one Creator are picked with tappable chips, and all controls in the tab have full-size touch targets.

## 0.2.63 — 2026-09-25

- Storylines settings show every choice at once: story activity presets are cards with a short description, and the start, pace and source settings are button rows instead of dropdowns.
- Audience presets, scale, tone and world activity use the same button rows.

## 0.2.62 — 2026-09-25

- The Identity tab in Creator settings uses the full width again; the Save bar sits at the bottom of the tab.
- Memory shows readable names instead of raw ids such as multi_image_set, in Recent plans, filters, proposals and signals.

## 0.2.61 — 2026-09-25

- The Creator settings window no longer shows "{{name}}'s settings" while it loads.

## 0.2.60 — 2026-09-25

- The Storylines card in Posting and the storyline button in the Calendar now open the new Storylines page, and the Advanced block shows an arrow.

## 0.2.59 — 2026-09-25

- New Story activity preset on the Storylines page: Calm, Lively, or Hands-off sets events, storylines, and shared ideas in one step; your own mix shows as Custom.
- Creator settings have a Storylines tab for that Creator's storyline overrides. The daily routine now says it sets where the Creator is and when they reply, not post times. Life details show only when post ideas come from the Creator's life, and the old audience mix appears only while it differs from the defaults.

## 0.2.58 — 2026-09-25

- Settings are easier to find: Stories & events has a new Storylines page with one "Start things by themselves" card for events and storylines, the storyline rules, and Shared ideas; Posting has a new "What gets posted" group with post ideas and free teaser posts.
- Settings that have no effect right now stay visible and say why, for example "Only for automatic posting", instead of disappearing. Rarely needed storyline settings sit under Advanced.

## 0.2.57 — 2026-09-25

- Clearer names in Settings: arcs, plans, and projects are now called storylines, occasions are events, and the post planner is "Post ideas come from". Several help texts were corrected, among them the event automation text, which wrongly said it also starts storylines.

## 0.2.56 — 2026-09-25

- A Creator's limits and saved notes no longer drop out of post and message prompts after a week of Beats posts; only the newest few post notes stay active.
- Beats no longer rejects correct short names such as Mia or Kai, or people an arc chapter or a callback names, so fewer posts are rewritten.
- Posts that answer a promise or a campaign step keep it when they are retried or rewritten, and prepared posts are only rewritten when the character card or schedule really changed.
- Several moments saved from one chat without a message id are all kept, and Canon anchors you edited are not replaced by a background read.
- Smaller Beats fixes: the heat floor matches the card, a named person is never told to be alone, an arc teaser gets no second subject, and a locked post's moment is never a callback in a public post.

## 0.2.55 — 2026-09-25

- Beats is now the default post planner. Ordinary posts are built from each Creator's own card, day, and history instead of letting the model choose the subject. Classic stays available under Prompts.

## 0.2.54 — 2026-09-25

- Hinted and Secret Creators without an avatar or banner get their artwork drawn again. The automatic backfill failed for them every minute with a "creatorDetails" error in the log.

## 0.2.53 — 2026-09-25

- Each Creator's Continuity tab now lists their recent signals: everything around them in the last two weeks from every source (posts, notes, messages, promises, their schedule, platform events, and other Creators' posts) in one place. Private messages show only what kind of thing happened.

## 0.2.52 — 2026-09-25

- Posts prepared ahead of time are written again when the Creator's character card, Conversation Schedule, disclosure, or stage voice changes before they go out, instead of publishing what was true when they were prepared.

## 0.2.51 — 2026-09-25

- Each Creator's Continuity tab now shows what the Beats planner read from their card: people, places, work, things, habits, running jokes, their typical day, and their heat range. You can correct it, and your version is used until the card changes; Read card again starts over.

## 0.2.50 — 2026-09-25

- With Beats on, about one post in three may refer back to something real: an earlier post, an earlier set, a moment saved from a chat, or a request the Creator delivered. Slurp passes the fact itself, never an old caption, and Deep details show it.

## 0.2.49 — 2026-09-25

- With Beats on, each post plans how far it goes: most posts go as far as the Creator's explicit-level dial allows, some are softer, and none go below what the character's card is like. Caption and picture use the same level, and Deep details show it.

## 0.2.48 — 2026-09-25

- With Beats on, a Creator's schedule decides where they are: moments at the place or work they are at right now come first, and a moment about somewhere else is posted as a plan, a memory, or a wish.
- A post due while the Creator sleeps or drives is written as if posted just before, and never mentions being awake or on the road. Gym, set, class, and similar blocks stay good post material.
- On an arc's big day, such as moving day, the arc chapter decides what the Creator does, not the usual weekly schedule.

## 0.2.47 — 2026-09-25

- Slurp can now take a moment saved from an Engine chat and keep it as a private note for that character's Creator pages. The button in chats comes with a later Engine update.

## 0.2.46 — 2026-09-25

- Life-event arcs such as moving house, a new job, or a breakup now happen at most once per Creator when Slurp starts arcs by itself.
- With Beats on, a post that continues an arc is about the arc's current chapter, instead of an unrelated moment beside it.

## 0.2.45 — 2026-09-25

- New with Beats: Shared ideas (off by default). Once a day Slurp collects a few seasonal and platform moments, and once a week typical moments per topic tag. Beats fill them in with each Creator's own places and work, and each idea is used by at most two Creators a day.
- New with Shared ideas: Slurp-wide events (off by default). The daily idea call may start one short themed event for all Creators; it shows under Platform events and ends by itself.

## 0.2.44 — 2026-09-25

- With Beats on, each post knows where the Creator's day stands when it goes out and what they did just before, from their Conversation Schedule or, without one, from a typical day read once from their card.
- Beats reads each card one more time after this update, to add that typical day.

## 0.2.43 — 2026-09-25

- With Beats on, what a published post was about becomes a note Slurp remembers for a week, so the next post can follow on from it without copying its caption.
- With Beats on, no earlier caption is quoted to the writer any more; recent posts appear only as subjects.

## 0.2.42 — 2026-09-25

- New experimental post planner in Prompts: Beats. It picks what an ordinary post is about from the Creator's own card (a person, a place, their work, a running joke) instead of letting every Creator drift to the same subjects. Classic stays the default.
- With Beats on, Slurp reads each Creator's card once in the background and reads it again only after the card changes. Until then, and whenever something goes wrong, posts use the classic planner.
- Beats vary the kind of moment (a win, a showcase, a moment with someone, an opinion, a small mishap, and more) per Creator and across the whole feed, so no single kind takes over.
- Beats tell the writer who is there, where, and when, and that it must not invent other people, past events, or life changes. If a post does anyway, it gets one rewrite; Deep details show the result.
- Deep details now show the planner, the beat with its anchor and cast, the claim check, the picture's shot, and the subject a kept promise delivers.

## 0.2.41 — 2026-09-25

- Casual posts are no longer told to be dull; they share one thing from the Creator's day in their own way.
- Camera choices describe framing instead of equipment, so pictures stop showing a phone unless it is a mirror shot.
- The label you type on a fulfilled, teased, or delayed request now tells the promised post what to deliver.
- Posts no longer see their own older captions word for word: only the last post is quoted, older ones appear as subjects, and other Creators' recent subjects are listed so the feed stops repeating one topic.
- Pictures now vary their angle and crop with composition tags image models know (upper body, cowboy shot, from side, and more), chosen to fit who could have taken the shot.
- The post prompt's timing, repetition, and scene rules are shorter, and the last texts that put a phone into scenes are gone.

## 0.2.40 — 2026-09-25

- Retained Moments use bounded Story reads and follow feed search and pagination rules.

## 0.2.39 — 2026-09-25

- Moments now remain available for the configured retention period even when newer feed posts fill the first page.
- Follow-ups no longer retry forever when a Creator has no known return time.

## 0.2.38 — 2026-09-24

- Generated audience names now draw from one merged, much larger word bank (184,512 combinations, up from ~18,800) instead of a single fixed set of moody handles.
- Generated names are CamelCase with no digits, spaces, or underscores (for example `MothHour` instead of `moth_hour_77`), so they read as a single word and two people never blur together in a dense list.

## 0.2.37 — 2026-09-24

- NanoGPT, xAI, and connections recognised only by their base URL now receive avatar reference images again.
- Persona Creators can set Messages & Pricing again; the tab now uses the same viewer persona as the rest of Slurp.
- Post cards, the picture viewer, and the redraw box show the exact prompt the picture was drawn from. A prompt you edit or keep in the redraw box is sent as written, not rewritten again.
- Multi-picture posts plan every picture as its own complete scene, so a photo dump, a shoot, or a day out each gets pictures that make sense on their own.

## 0.2.36 — 2026-09-24

- Deep details opens as a flowchart of the whole generation: each step shows what happens, why, which connection and model ran it, and the exact text that went in and came out. A Canvas view shows the same diagram to drag and zoom in every direction.
- Image runs now also record the prompt-rewrite model and its full chat, the fallback image connection, and which connection actually drew the picture.

## 0.2.35 — 2026-09-24

- Deep details shows each post as numbered steps. Every image run records its settings, style profile, prompt rewrite, final prompt, and provider attempts in order.
- The Connections panel includes the AI writing connection used for replies, messages, and audience activity.

## 0.2.34 — 2026-09-23

- Manage text and image connections in one place. Missing saved connections stay visible until you choose a replacement, and connection load errors can be retried.
- Image briefs now follow the Creator's production style, and future automatic posts survive Engine restarts and source snapshot changes.
- Prompt Studio describes its output clearly, image appearance settings apply consistently, and valid model responses can include extra fields.

## 0.2.29 — 2026-09-23

- Scheduled timeline refresh uses the saved daily setting again.
- Delayed chat replies finish during a cool-off, and strict model output supports comment threads and invited posts.
- Pulse shows failed first posts and audience failure details. Arc edits keep imported story fields.

## 0.2.28 — 2026-09-23

- Creator settings now have a status overview and a mobile section picker.
- Profile edits use the modal's shared save bar, and each Creator settings view has one scroll area.

## 0.2.27 — 2026-09-23

- Creator settings now keep profile drafts when you change sections and confirm before discarding them.
- Creator settings are grouped by task, and the Creator roster shows attention reasons and bulk-change previews.

## 0.2.26 — 2026-09-23

- Image prompts preserve each Creator's appearance and follow the selected image guidance.
- Choose an image style for each Creator, or let them use the global style.
- Settings sections now use the shorter names Content and World.
- Posts, messages, audience activity, story events, and image generation use clearer state and feedback handling.
- Locked posts use each Creator's configured level, and occasions and story events reach posts and chats.
- Owned posts are not sold again, audience activity reports results, and manual occasions can be started.
- Callback posts preserve their shoot context, picture sets vary poses, and follow-ups handle reasoning models.

## 0.2.25 — 2026-09-22

- Every generated picture keeps the Creator's appearance, planned action, expression, and mood even when image-prompt interpretation is unavailable.
- Creator personality and stage voice now shape visual presentation without being copied as private prompt text.

## 0.2.24 — 2026-09-22

- Payments: recovery no longer refunds a tip or unlock that is still going through, a refund is never marked paid again, and cancelling a commission with the wallet off no longer creates coins. A persona can no longer tip its own Creator.
- Promised follow-ups arrive with default settings, stop after a second failure, and read "1.5 hours" and "2 days" correctly.
- Locked content is hidden in every reply. A second unlock no longer triggers a second reaction. "Let them answer" works for a Creator you play.
- Desktop chats no longer leak drafts, pending messages, tools or older pages into the next conversation. Editing a failed message sends the new text.
- Enter no longer sends during input-method composition, in-chat search scrolls to its match, and a pending commission cancellation can be retried.

## 0.2.23 — 2026-09-22

- Restore after deleting a post now works. The feed reloaded on a timer and dropped the deleted post, taking the Restore row with it mid-countdown.
- Share asks which chat to send a post to, with a search and a New chat button, instead of sending it to the Creator who wrote it. The chat card names the author; a locked post travels as a teaser.
- "Download post card" includes the post image again when started from the opened post.
- Reporting offers a real social network's range of reasons plus Slurp's own, and the menu item has its icon.
- "Request a reply" now works on both sides of a chat: playing a Creator, ask the fan to write back.
- Avatar references and source appearance are used by default, so a Creator looks like herself. Both stay switches in Backstage.

## 0.2.22 — 2026-09-22

- Everyday Slurp loading now requests feed data only on feed surfaces and defers profile-source and model-connection data until profile work starts.
- Shell notification and message badges use lightweight count routes instead of loading full notification and inbox payloads.
- Feed seen, follow, subscription, and unlock actions update visible cached state immediately and reconcile in the background.

## 0.2.21 — 2026-09-22

- Wardrobe import can scan whole selected lorebooks or only individually selected enabled entries, while retaining the same evidence-backed review before anything is saved.
- Prompt Studio shows the exact final positive prompt sent to the image provider after appearance, selected clothing, camera, visual policy, style, and interpretation are applied.
- Successful immediate and scheduled automatic images record that exact provider prompt only in the Creator-private Deep Details record, never public post metadata.
- Scheduled posts now pass the same typed visual brief into image interpretation as immediate posts.

## 0.2.20 — 2026-09-22

- Creators now own up to 64 complete wardrobe looks with model summaries, exact image descriptions, tags, public/locked suitability, provenance, and timestamps.
- AI imports from the linked character, selected lorebooks, pasted text, or the legacy wardrobe note stay in an editable evidence-backed review until confirmed.
- Automatic image posts return a scene plan with wardrobe ID, setting, action, expression, and visual direction. Slurp validates the choice, falls back to the least-recent compatible look, and then expands its exact clothing.
- Prompt Studio and Deep Details show the scene, fallback, typed visual brief, and assembled image brief. Expert overrides can rewrite or disable every prompt block.
- Random variations no longer invent loneliness, interruption, sleeplessness, or a low-income mood. Real events and character traits still affect tone.

## 0.2.19 — 2026-09-22

- A Creator has her own appearance, usual wardrobe, and regular places, edited on her profile.
- The appearance is sent with every picture. It used to be borrowed from the linked character card, which needed the Creator to be linked, the card to have an Appearance field, and "include descriptions" to be on. With any of those missing the image model got a scene with nobody in it and invented somebody new each post.
- An appearance left blank is seeded from the linked card when the Creator is created.
- Wardrobe and places reach both the caption and the picture, so clothes are hers and "somewhere other than where she usually posts" has something to be other than.

## 0.2.18 — 2026-09-22

- How far a Creator's pictures go is now a setting, globally and per Creator. Locked posts deliver that level, public posts sit one step below, and housekeeping posts stay non-sexual. Every locked post used to be briefed as non-sexual.
- The image prompt no longer asks for a bad picture. "Badly framed, poorly lit, dull" meant candid rather than staged, but an image model reads it as an instruction and returns exactly that.
- No point-of-view framing, and nobody in the picture the scene did not pay for.
- Camera mix rebalanced: arm's-length self-shots drop from about two thirds of posts to about 45%.
- Posts with no picture drop from about one in six to about one in twenty-five.
- The image provider no longer receives personality traits or an "Appearance:" label in the prompt.
- Removed the framing axis, drawn on every post and discarded before the prompt.

## 0.2.17 — 2026-09-22

- The opened post viewer now shows every picture of a multi-image post, with arrows, a counter, and mini previews. It used to show the first one only.
- Feed cards mark multi-image posts with position dots beside the existing arrows.
- Prompt Studio: every block can be switched off, not only the ones marked optional.
- Prompt Studio: required blocks can be rewritten. The override starts from the text the preview Creator actually gets, and says plainly that a fixed text replaces what Slurp would have composed per Creator. Context blocks stay read-only because their text is the runtime data itself.
- The prompt preview no longer discards a finished result when the settings query refetches in the background, and a run it cannot perform now says why instead of doing nothing.
- Prompt Studio on a phone: the preview panel is reachable without scrolling past every recipe, recipe rows no longer wrap four lines of block chips, and the preset picker fits the width.

## 0.2.16 — 2026-09-21

- Restoring a deleted post no longer waits on a full feed refetch, so the card comes back at once instead of sitting on its countdown.
- The server now keeps a deleted post for twice the undo window it offers, so a Restore near the end of the countdown no longer fails.
- The share card is drawn in the browser instead of on the server. The server render needed fonts installed on the host, which most installs do not have, so cards came out as the bare post image with no name, title, or caption.
- Share post no longer does nothing when no viewer persona is active: it falls back to downloading the share card.
- The post viewer's side card no longer draws the picture the viewer already shows.

## 0.2.15 — 2026-09-21

- Exposed restore pending state through the Home screen model so restore feedback renders immediately.

## 0.2.14 — 2026-09-21

- Restored posts now return to the visible feed as soon as the restore response succeeds.

## 0.2.13 — 2026-09-21

- Restore now gives immediate progress feedback.
- The restore countdown pauses while the server restores the post.

## 0.2.12 — 2026-09-21

- Fixed the deleted-post panel crash caused by missing restore state.
- Wired post sharing to the active viewer persona.
- Restored the report action on feed posts.

## 0.2.11 — 2026-09-21

- Deleted posts can be restored again, with pending and failure feedback.
- Restore now pulls the deleted post's sparkles into the restore action.

## 0.2.10 — 2026-09-21

- Normal, locked, profile, media, Story, and reply surfaces now use consistent three-dot action menus.
- Posts now support direct sharing to Slurp messages and durable post or reply reports with snapshots.
- Slurp now uses one canonical post card renderer.

## 0.2.9 — 2026-09-21

- Post image prompts now use a typed visual brief and preserve the planned scene through image interpretation.
- Deleted posts now leave a sparkling restore slot for 60 seconds before permanent cleanup.

## 0.2.8 — 2026-09-21

- Feed loading has a softer status animation, older drops show a progress state, and deleted posts leave the timeline with a short gentle exit.

## 0.2.7 — 2026-09-21

- The feed loads its first page first, older posts load on demand, and post edits and deletes update the visible feed without a full reload.

## 0.2.6 — 2026-09-21

- Creator posts now use the Engine's live Capability API generation integrations for text providers, image generation, fallback handling, and staged media writes.

## 0.2.5 — 2026-09-21

- Locked posts no longer tease what the reader already owns, and housekeeping posts stay public. The composer offers only the purposes that fit the post's audience.

## 0.2.4 — 2026-09-21

- Who holds the camera now follows what the post is for: a planned shoot is rarely a selfie, an ordinary day usually is.
- Two Creators who shoot the same way no longer have identical effort on the same day.
- Conversations start between strangers instead of as friends.
- Creators answer a new message within the hour instead of after two, so the inbox no longer needs Reply now.

## 0.2.3 — 2026-09-21

- Every post's menu has Deep details: the plan, the draws, the full prompt, the model's raw answer, the picture brief, and every tag behind that post.

## 0.2.2 — 2026-09-21

- Removed viewer access. Every persona now sees every Creator; the per-Creator hide list is no longer used.

## 0.2.1 — 2026-09-21

- Posts no longer read private notes from direct messages.
- Teasers, callbacks, and ordinary days stay short; only behind-the-scenes posts run long.
- Stories can now be thank-yous and requests too, and a callback with nothing to continue becomes an ordinary post.
- Prompt Studio shows every block in full and lets you edit it in place, with live text for the preview Creator and the compiled prompt kept current.

## 0.2.0 — 2026-09-21

- Creators now plan posts: teasers, photo sets of up to three images, Stories, cropped previews, reused pictures, text on purpose, and quiet slots. Classic mode became a prompt preset.
- Shoots keep a set consistent, and a set can open a teaser-and-callback campaign.
- Each Creator has a Posting strategy; the composer picks a one-off purpose and delivery.
- Fan requests can be answered from the conversation, and the planner keeps promises.
- Creators remember what they said and did; fan-private details never leak. Review it in the new Continuity tab or the Backstage queue.
- Prompt Studio was redesigned, and Pulse shows background work.

## 0.1.3 — 2026-09-20

- Slurp HTTP routes now use Slurp naming. Existing avatars, banners, ad images, post images and backups keep working.

## 0.1.2 — 2026-09-19

- Fixed Creator filters, profile expansion, and settings tabs not responding after the 0.1.1 update.

## 0.1.1 — 2026-09-19

- Slurp now carries its own vocabulary instead of borrowing names from the Engine.
- Cleaned up a leftover wording slip in the setup wizard intro.
- Fixed SwarmUI image generation: prompt images and LoRAs are now sent when you do not use a custom workflow.
- Nothing else changes. Your creators, posts and settings are untouched.

## 0.1.0 — 2026-09-19

- Completed the backend file split and modularisation.
- You should not feel any difference. If you do, tell me in Discord.

## 0.0.22 — 2026-09-17

- Invite Engine characters to the Slurp audience from character groups or per-character controls.
- Audience characters are now available as a first expansion step. The current setup is still limited and needs clearer guidance and simpler controls.
- Invited characters use their own card voice and tags in comments, audience activity, and messages.
- Invited characters can follow, subscribe, spend, hold ties, and appear in fan cards.
- Added a New Chat picker for owned Creators and invited characters.
- Added prompt-cost limits and deterministic character rotation.
- Fixed feed ads, image prompt display, and the configured subscription price.
- Added configurable image Stories and platform-style message actions.
- Added backend groundwork for the next expansion and bug-fix updates, with clearer service boundaries for safer iteration.

## 0.0.21 — 2026-09-17

- Messages: the composer is shorter on one-line messages and still grows for longer text.
- Messages: away replies use a centered Creator status block with a quiet Get reply now action.
- Messages: sent messages now show separate delivered and seen receipts.
- Messages: mobile headers keep the Creator name visible and move the relationship label into an icon and meter.
- Messages: fixed the transparent mobile header menu with an opaque surface.
- Messages: desktop uses the compact connection switcher.
- Messages: every sent message shows one check when delivered and two when seen.
- Messages: away Creators show a status card with a sleeping animation, not typing dots.
- Creators stay online 5 minutes after replying and 10 after delivering a commission.
- Messages: tier icons are back in the desktop header; tap one to see the full tier scale.
- Messages: Back returns to the profile or activity a chat was opened from.
- Fixed see-through menus and pickers.

## 0.0.20 — 2026-09-17

- Fixed Restart Setup stuck on "How will people recognize them?".
- Fixed "Needs attention" on Creators with a Conversation Schedule. Older schedules now repeat weekly, like in Engine chats.
- Ads: new Ad image connection setting.
- Stories: wider viewer, backdrop, show whole image, likes, unlock price.
- Messages: cleaner message bar that grows with your text.
- Messages: sending scrolls to your message; a button jumps to the latest.
- Messages: header buttons fold into one menu on phones.
- Messages: a "New messages" line marks where you stopped.
- Creators keep a separate draft for each fan thread.
- Side menu: Creator card shows the full banner and a clean name.
- Create posts now: no Stories, waits for busy Creators, names any that did not post.

## 0.0.19 — 2026-09-17

- Fixed Force reply now doing nothing when the hourly model budget was used up.

## 0.0.18 — 2026-09-16

- Messages: Force reply now answers a queued reply at once.
- Fixed Creators sometimes never answering a message.
- Posts are no longer cut off. New settings: Longest post, Show more after 300 characters.
- New Backstage section Prompts, with a prompt block builder.
- New image prompt style: Danbooru tags (experimental).
- Image prompts put style tags first, then the Creator's appearance.
- Edit the image prompt when you regenerate an image or retry a failed one.
- Automation -> Manual actions: run posts, audience activity and schedules yourself.
- Like, comment, vote and subscribe without a Creator profile.
- Mobile Backstage: no section tabs, full-width search.
- Fixed Prompts reset, turned-off prompt blocks, and Slurp loading after an Engine restart.
- Creators no longer mention the time or weekday in every post.

## 0.0.17 — 2026-09-16

- Settings is now Backstage: Overview, Creators, Features, Automation, and Maintenance, with setting search and live previews.
- Creators shows metrics and totals for every Creator. Click one to open its settings, content menu, message prices, and collab partners.
- Features -> Events and holidays: yearly events that Creators mention in posts, replies, and messages.
- Free teaser posts: some automatic posts go out free to win subscribers.
- Featured, buried, and viral weeks change post reach, and viral posts bring a rush of followers.
- Fans who spend a lot and show up constantly can become Too attached.
- Crossovers prefer collab partners, and commissions get a quote by default.
- Feed posts have Edit, Delete, and Show image context in the post menu again.

## 0.0.16 — 2026-09-15

- Settings -> Audience is simpler: one Activity choice (Off, Quiet, Realistic, Lively, Generous), crowd size and tone up front, and fan types, AI writing and advanced numbers in folded sections. Off also stops commissions, DMs and the activity pulse.
- A fan type's tone override now changes how those fans write their comments.
- Settings -> Tags is rebuilt: tags show as chips in their groups, with usage counts and a filter. Click a tag to rename it, merge it into another tag, move it to another group, or delete it.
- Settings -> Creators: select many Creators and change gender, add or remove tags, or turn auto-post and images on or off in one step. The selected Creator also has a quick gender and tag editor.
- Fix: toggles in Settings no longer black out the screen in Firefox.

## 0.0.15 — 2026-09-15

- Fixed a wide post or story pushing the left and right sidebars off the screen.
- The follow button on a Creator profile now shows whether you follow that Creator.

## 0.0.14 — 2026-09-15

- Fixed commissions drawing a new picture on every retry when the fan could not pay.
- Fixed locked pay-per-view messages sending what their picture shows before the fan paid.
- Pictures in messages, commissions and your recent posts now reach the AI as stored prompts or descriptions, with an optional image description model. Each picture is described once, and models that cannot read images are skipped.
- Characters can remember their Slurp posts, messages, commissions, subscriptions and tips in Engine chats: turn on Carryover to chats in Settings and Include Slurp activity in the chat's settings.
- Added lorebook context for Creator posts, prompt presets with import and export, a changed count and Reset section for each settings section, gallery images when no picture is generated, a Professor Mari Creator switch, and a per-character choice for chat image instructions.
- Deleting all Slurp data now asks you to type DELETE, and the mobile bottom bar is smaller.

## 0.0.13 — 2026-09-15

- Fixed Creator management (profile, goal, subscription price, projects, arcs, payout, and Story viewers) rejecting edits with "Only the Creator's owner can..." — Slurp is single-player, so any Creator is now always yours to manage.
- Fixed direct-message replies crashing when two reply attempts collided, along with other duplicate-safe storage operations that crossed the package boundary.
- Persona Creators can now like and reply to their own posts as their public Creator identity.

## 0.0.12 — 2026-09-15

- AI Creator drafts are repaired instead of failing: long text is shortened, gender and tag spellings are understood, broken JSON is fixed, and the form lists what still needs a choice.
- Persona Creators now have the same drafting tools as character Creators: AI post drafts from your own text, and an AI image toggle in the composer for drafted and manual posts.
- Fixed bulk Creator creation skipping open-mode Creators with a wrong gender and tags reason, and draft errors now show the real cause.

## 0.0.11 — 2026-09-14

- Fixed AI Creator drafts that failed or could not be saved because the model left out gender or gave fewer than three tags.

## 0.0.10 — 2026-09-14

- Rebuilt the audience as a deterministic simulation with editable fan types, presets, a seven-day estimate, and JSON import and export.
- Added separate free-simulation and AI-text clocks with call limits, a shared model budget, weekly fan spending limits, and a multi-process world lease.
- Added Creator pricing: own subscription, post, and commission prices with suggestions, commission quotes that follow the brief, haggling, and weekly dynamic prices for character Creators.
- Long posts and long comment threads now collapse, and replies nest under the comment they answer.
- Fixed doubled subscriber totals, lost followers after an ended subscription, tips missing from fan relationships, thin like pacing, and silent subscription lapses.
- Fixed Slurp images failing with an X-Admin-Secret error on remote installs, and sent image connection custom parameters such as LoRA settings.

## 0.0.9 — 2026-09-14

- Added Autopurge with configurable day, week, or month retention; media-only or full-post cleanup; optional direct-message media cleanup; an immediate purge action; and restart-safe scheduling for overdue purges.

## 0.0.8 — 2026-09-14

- Bug fixes for discovery filters and translations, subscription prices, image references, fan privacy, rapport details, message fees, arc editing and generation, profile validation, regression tests, and test-output handling.

## 0.0.7 — 2026-09-13

- Rebuilt Discover around direct subscription actions, persistent grid and list views, and filters for subscription status, gender, weekly price, and Creator tags.
- Added Recommended, Newest, Most liked, and Most subscribed sorting with stable results.
- Added editable Creator gender and tags, including safe custom tags and AI-suggested curated tags during profile creation and redrafting.
- Added Arcs with automatic suggestions, pacing, focus, allowed kinds, and delivery to posts, messages, fan comments, and notifications.
- Moved message, photo, subscription, and tip prices from the profile information box to the action that uses each price.
- Hid the Follow control for subscribed Creators because a subscription already includes following.
- Made Open the default Creator identity mode and removed the Secret identity tier.
- Fixed persona Creator creation when Slurp already has the persona's viewer identity.

## 0.0.6 — 2026-09-13

- Added image context options for reactions: stored prompts, vision descriptions, or automatic selection. Public fan reactions keep locked images hidden and respect Creator identity privacy.
- Generation now shows how many Creators remain, including skipped or failed requests.
- Restored visible success and error notifications for Slurp actions.
- Fixed persona Creator creation when Slurp already has the persona's viewer identity. The viewer and Creator accounts can now coexist for one persona.

## 0.0.5 — 2026-09-13

- Made the welcome screen shorter, put Gunterlie beside the greeting, linked Slurp General, and tucked older release notes behind an expander.
- Corrected older ad ratings, fallback handles, onboarding text, and invalid digest account errors.

## 0.0.4 — 2026-09-12 [highlight]

- Fixed Refresh Conversation Schedule failing with "chatComplete is not a function". It now creates the schedule.
- Fixed the Conversation Schedule refresh dialog and the settings loading screen showing raw text keys instead of words.
- Fixed the header logo not loading. The logo is now built into Slurp and no longer depends on the package asset address.
- Added Reply timing settings under Messaging: the longest wait, the wait when the return time is unknown, check-in waits for close and regular fans, and away times for Creators without a schedule.
- Added Always reachable without a schedule. With it on, a Creator with no Conversation Schedule counts as online.
- Corrected the Creator settings text that said a Creator without a Conversation Schedule is always reachable. Slurp guesses from their last post unless the new setting is on.

## 0.0.3 — 2026-09-12 [highlight]

- Fixed Create post and Add story doing nothing on a Creator profile with a tip goal set. The goal used to hide the post composer.
- Slurp Remastered now shows its color artwork in the Agents browser. The gray artwork is for Slurp Legacy only.

## 0.0.2 — 2026-09-12 [highlight]

- Added a way to write your own ad in Settings. Give it a brand, a product, ad copy, and a rating, and it joins the pool.
- Fixed feed ads stopping after the first server batch, content-rating limits being dropped, and one odd rating rejecting a whole batch.
- Fixed ad actions paying out for ads that were never served, and restored read tracking on the default Following feed.
- Fixed audience churn, relationship arcs, and subscription billing being starved by the world tick.
- Fixed recent Creator activity being ignored when replies and follow-ups decide whether a Creator is online. Drafts no longer count as activity.
- Stopped backups, restores, and deletion from overlapping world or Creator writes, and persona-operated Creators from speaking on their own.
- Creators no longer write first when you have turned their proactive messages off.
- Corrected the logo and the welcome screen's close control and keyboard focus.
- A restore now says plainly that it overrides your settings.

## 0.0.1 — 2026-09-12 [highlight]

- First release of the Slurp remaster as its own package. It installs beside Slurp Legacy and keeps its own separate data.
- Added direct messages, scheduled follow-ups, commissions, an audience funnel, and creator earnings kept apart from spending money.
- Added a backup export and restore. A Slurp Legacy backup can be restored here, which is how you move your data across.
- Added a welcome screen. It appears after the install and after every update, warns that this is alpha software, and lists what changed.
