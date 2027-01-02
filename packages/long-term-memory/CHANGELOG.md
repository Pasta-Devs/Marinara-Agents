# Long-Term Memory changelog

## 1.8.19 — 2027-01-02

- Importing a long chat no longer fails with "A projected section exceeds the 20,000-character text limit." When a memory is full, only the change that does not fit waits in Review, which tells you why. The rest of that chat piece is saved. Pieces that failed this way can be imported again.

## 1.8.18 — 2027-01-01

- Memories opens faster when you have many chats and source notes. Since 1.8.12 it collected every name in your source notes each time you opened the page or saved a memory, and the whole Engine waited for that.
- Opening a character or relationship memory no longer holds up the Engine for as long.

## 1.8.17 — 2027-01-01

- Activity: a reply's headings count memories, as its title does. A memory with several parts is listed once, with its parts under it.
- If the text of a deleted memory could not be removed from the activity log, this is now tried again after a restart too, and Activity tells you until it worked.

## 1.8.16 — 2027-01-01

- Memory settings has a new layout with the same settings. One you changed shows what it was, with Undo.
- Memory settings: "Try these settings" shows which memories a message brings up with your changes before you save them. It saves no settings and records no reply.
- Activity: "Try again with current settings" opens a past reply in Memory settings.
- Memory settings: the four matching sliders are always visible, and you can adjust any style directly.
- Memory settings: "Reset to defaults" shows what it will change first and keeps your own prompt templates.
- Memory settings: "Saved" shows only when everything was saved. If only part of it was, the page says which part.

## 1.8.15 — 2027-01-01

- Activity is now a short list by day with the open event beside it. Only events that need attention have an icon, and one line sums up the problems.
- Activity: a reply shows which memories it used, and which were left out and why.
- Activity: see and copy the memory text the AI was sent with a reply. "Record recall explanations" now keeps a copy of that text in the activity log.
- Activity: retry a failed background import, and hide a problem you have dealt with. A failure is marked fixed once later background imports have read everything it failed on.
- Deleting a memory for good also removes its text from the activity log.

## 1.8.14 — 2027-01-01

- "Review queue" is now called Review, as in its tab, and has a new layout. Your suggestions are listed by source, and the one you pick opens beside the list, or in place of it on a phone.
- Review: each source has a Results button that shows what the AI kept, left out and found already saved.
- Review: confidence, risk, keywords and links are under a Details button. Shaky suggestions are labelled "Low confidence".
- Review: "Add selected" adds the suggestions that are ready and leaves out those that still need you to choose a text.
- Review: discarding waiting suggestions and clearing rejected ones ask you right where you pressed.

## 1.8.13 — 2027-01-01

- Memories: a memory's keywords are in one compact box you type in. The ones you added come first and have a pencil. After ten, "more" shows the rest.
- Memories: linked memories are short rows with the link type and the kind of memory. After five, "Show all" shows the rest.
- "Link a memory" opens a picker that lists memories with words in common first. You can search, choose a type, sort, include other places, and link several at once.

## 1.8.12 — 2026-12-31

- "Memory vault" is now called Memories, as in its tab, and has a new layout that uses the full width of the screen. Search, Filters and Source notes share one row, and each section of a memory is its own box.
- Memories: "Memory info" holds importance, story date, keywords, links, origin and history.
- Memories: archived memories are in one closed group at the end of the list, each with a Restore button.
- Memories: saving no longer silently overwrites a change made to the same memory elsewhere. Your edits stay, and you are told which newer text the next save would replace.
- Memories: archiving more than 100 at once works.
- Memories: people who exist only in the story show by name in the list.
- A backup leaves out a damaged memory and says so. Before a restore you see the backup's date and everything it replaces.
- Timeline opens large enough to read.
- Tidy with AI and Find story dates: "Check the next batch" appears once no suggestion is ticked or kept. One button clears all.

## 1.8.11 — 2026-12-31

- Sources: search and Filters sit in one row above the list, and the row you open has a light tint with a thin outline.
- Search boxes, pop-up windows, tick boxes and spinners are Marinara's own, so they look and act as in the rest of the app. Escape clears a search box.
- With a mouse in a wide window, buttons and fields are smaller, so more fits. Touch screens and narrow windows keep the larger ones.

## 1.8.10 — 2026-12-31

- Fixed: keywords the AI had generated were labelled as added by you. Those the change history proves are relabelled once, after a backup that is kept for 90 days. The words you chose to skip when matching now apply to them. Other keywords keep their label, and skipped words still do not apply to them.

## 1.8.9 — 2026-12-31

- Fixed: a chat's own recall settings, such as a smaller memory budget, were ignored when a reply was made. If you once set some in Chat settings, they apply now.
- Fixed: when a restore or "Delete all data" failed near the end, your memories were not put back.
- Fixed: a memory you had deleted could come back, or a later edit could be lost, after a save that was cut short, such as on a full disk.
- Fixed: one damaged memory file no longer empties the memory list.
- Fixed: a backup from a newer version is no longer refused because of a setting this version does not have.
- Fixed: extracting a source could fail when it found a relationship between two people.
- Fixed: the search index is updated in the background again after you change a memory. This had failed since 1.8.0.
- Deleting a memory for good also removes its text from the change history.

## 1.8.8 — 2026-12-30

- Tidy with AI, Link memories and People read each memory to its end. Before, they read its first 600 characters, or 200 for a person, so they could miss what a long memory says. These checks send more text to your model now. (#3145)
- When a chat import names people you already have memories of, the model sees everything saved about them instead of 6,000 characters in all, so it repeats fewer details. (#3145)
- If something does not fit your model, the longest memories get shorter first. The instructions and the text being imported stay whole. (#3145)

## 1.8.7 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Memory settings", "Memory vault". Nothing else changes.

## 1.8.6 — 2026-12-23

- Long-Term Memory also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the Long-Term Memory they have.

## 1.8.5 — 2026-12-23

- Sources: rows are only as tall as their text, and with a mouse the search box and buttons are smaller, so the list fits more. Touch screens keep the larger buttons.
- Sources: "Select all" is now a checkbox at the top of the ready list. Avatars sit evenly between checkbox and text, with a border so they show in dark mode.
- Sources: the Ready to import, Already imported and Hidden headings have an arrow, so you can see they collapse.
- Sources: the "Saving source to" window shows the chosen places once, with its title, info button and Close on one line. A "Default agent connection" line that had nothing to do with saving is gone.
- Chat types: "Enable another chat type before disabling the last one" now shows for a few seconds when you try to turn off the last one, not all the time.
- Hidden messages: with a mouse, a row's buttons show only while you point at it, tab to it or have it open. (#3076)

## 1.8.4 — 2026-12-23

- On a wide screen, Long-Term Memory now fills the whole width instead of stopping at 1440px with empty space on both sides. The lists on the left of Memories, Review, Sources and Activity get wider too, so longer titles fit.

## 1.8.3 — 2026-12-23

- Sources: when importing a hidden source fails, its row is no longer ticked for "Show selected". Retry it with "Retry failed" on the results or with the row's own Import or Re-extract button.
- Sources: the Hidden group's Retry button is off while the list loads. (#3071)

## 1.8.2 — 2026-12-22

- Sources is now one tidy column. Tick the sources you want and press "Import n selected"; "Import all new" is gone. One button opens the filters, and hidden and already imported sources sit in their own groups under the list.
- The import bar shows where sources are saved and in how much detail. Press either one to change it.
- On a wide panel, the list and the chosen source's preview (or a lorebook's entries) sit side by side.
- Hidden messages: each row shows its first message, and an eye button unhides it from the AI.
- With a mouse, row icons in the Vault and on wide Sources show only on the row you point at, tab to or open. On a touch screen they stay visible.
- Sources rows show a character's plain name, without the "(1)" that tells two same-named cards apart, and avatars use the first letter of each word. (#3064)

## 1.8.1 — 2026-12-22

- Vault: a memory from another branch names that branch once on its row, and a row's place pills stay on one line. Long chat and branch names are cut to share the line; hover a pill for the full name.
- Vault: a branch you never renamed shows with its chat's name, as in "Dragon Story - New Branch 2", instead of "New Branch - New Branch (472)".
- Vault editor: linked memories show their titles when the linked memory is saved somewhere else, and each arrow in the side panel turns only with its own section.
- Review: cards show a risk label only for medium- and high-risk suggestions, no longer quote internal source tags as evidence, and say what a suggestion does once instead of twice.
- Review: you can now edit a new memory's keywords and links, and a suggested link's relation and target, before adding it. (#3063)

## 1.8.0 — 2026-12-17

- Your memories move to Long-Term Memory's own folder in Marinara's data folder, data/package-data/long-term-memory/long-term-memory. The first start after the update copies everything there from data/long-term-memory, checks every copy, and leaves the old folder as it was. Long-Term Memory no longer reads or writes the old folder, so you can delete it yourself once your memories are all there.
- If that copy fails, 1.8.0 doesn't start, says why, and the old folder stays as it was. Marinara then goes back to the Long-Term Memory you had, or shows the reason in Agent Organizer. Updating again tries the copy again.
- Needs a Marinara release after 2.5.3 (Capability API 1.866). Older versions of Marinara keep Long-Term Memory 1.7.0. (#2978)

## 1.7.0 — 2026-12-17

- Long-Term Memory now needs the first Marinara Engine release after 2.5.3. Engine 2.5.3 and older keep the Long-Term Memory they have.
- The last dropdowns that were still the browser's own are now the Engine's: Memories from this chat, Read from and Recall style in a chat's Long-Term Memory panel, the identity choice and Importance in Review, Mode and Branch in Sources, and Order on the Vault's Timeline. When Story date cannot be picked yet, or an identity is already chosen for another name, its line in the list says why.
- The switches in Memory Settings and Activity, and every tab row (Memory Settings, the model guide, the workspace panes on a narrow window, Sources and its status filters, and the place lists), now use the Engine's own switch and tabs.
- Requests now go through the Engine's own connection, so they carry the Engine's admin access the same way its own pages do.

## 1.6.34 — 2026-12-16

- After you press "Clear linked memory" in a memory's Linked memories, keyboard focus now stays in the "Search for a memory to link" box, so you can pick another memory. It used to move on to "Record info".

## 1.6.33 — 2026-12-16

- Removing the last person from a memory's people now moves keyboard focus to the "Choose a character or persona" search box that takes its place, instead of skipping past it to "Add new memory section".
- Clicking from an open place list into another field, such as Search memories, now keeps focus in that field, so what you type next is no longer lost.
- After you merge the last duplicate person in Review, focus now always moves to the review queue. On a slow device it could drop to the page and stay there.

## 1.6.32 — 2026-12-16

- Most dropdowns in Long-Term Memory are now Marinara Engine's own: in Memory Settings, in the Vault's Filters, memory editor and Edit selected, in Review's link target choice, and in Manage source in Sources. They open the Engine's list, or a sheet on a phone, with a search box for long lists. What each one sets is unchanged.

## 1.6.31 — 2026-12-16

- Nothing changes for users. Long-Term Memory drops code nothing used and two dates from its comments, and reads stored settings with the shared helper kit instead of its own copy.

## 1.6.30 — 2026-12-16

- Nothing changes for users. Long-Term Memory's server now makes its ids with the web's standard crypto function instead of Node's own, a step toward running without Node.

## 1.6.29 — 2026-12-15

- On a remote browser signed in with admin access, Long-Term Memory no longer fails to load its pages with a 403 error.

## 1.6.28 — 2026-12-15

- After a failed reload following Tidy sections, a story date, Availability or rename save that began before the tidy no longer lifts the "reload failed" block, and the "reload failed" notice now goes away when the block lifts, even after you change the interface language.

## 1.6.27 — 2026-12-15

- Tidy sections no longer loses a statement the model kept for you to settle. It matches whole statements, wrapped ones too, so "Wren is a pilot" is not counted as kept by "Wren is a pilot's assistant".
- Tidy sections refuses to remove a section that still holds a pending conflict, or one a pending new-memory draft for the same memory adds to. It also reports an unusable model reply as such, instead of failing after it logs success.
- After a failed reload following Tidy sections, saving Availability, a story date or a rename on an untouched memory no longer leaves the "reload failed" block, and keeps other errors.
- Tidy sections no longer lets a removed section return when the kept one's records are full; it refuses. Items and progression keep their own value.
- Tidy no longer changes memories that are already archived when it archives a duplicate's linked memories, and a damaged memory file now skips the archives instead of failing the whole request.

## 1.6.26 — 2026-12-15

- After you review an import's drafts, Sources no longer brings back the finished import panel or its Open Review button.
- Tidy with AI now checks only the chat the Vault is filtered to, and each suggestion shows where its memories are available.
- A chat's Long-Term Memory panel has a new "Save new memories to" choice, so several chats can share the memories they make.
- Importing a long chat repeats fewer details in a character's memory, because each part of the import now sees what is already saved.
- Character memories now file details under a standard set of section names instead of near-duplicates such as "trait" and "traits".
- A character memory has a new "Tidy sections" action that rewrites repeated details into one place and lists contradictions for you to settle.

## 1.6.25 — 2026-12-12

- List, Graph, Timeline, Select and the filter buttons now use the same text size as the buttons beside them, not the larger page text.
- The bars pinned over the Sources lists no longer let the rows show through them.
- Keyword, place and subject chips are shorter, and the "Reset to defaults" line in Memory Settings no longer has extra space above and below it. Both keep their full-size tap areas.
- On a phone, the memory count in the bottom bar now sits on the Memories icon's top-right corner instead of over the icon, and shows 999+ above 999.

## 1.6.24 — 2026-12-12

- Sources rows can now be hidden from the list. "Hide from list" moves a chat piece, chat summary or character to a new Hidden tab, where it is left out of the counts, Import all new and background import. You can still import it from the Hidden tab, or press "Show in list" to put it back.

## 1.6.23 — 2026-12-12

- Sources, Chat Messages no longer lists the messages you hid from the AI by hand. They appear only in the Hidden messages window for the chat or branch you are viewing, where you can unhide them, and an unhidden message is listed like any other.

## 1.6.22 — 2026-12-10

- The Vault's "need fixing" bar now goes away on its own once the background reindex has finished, and no longer asks for a reindex after a change that left the memories' text as it was, such as restoring a rejected suggestion.

## 1.6.21 — 2026-12-09

- Reindex no longer fails for good when a memory's text has a very long run of letters with no spaces. That run is left out of the keywords and the memory is indexed with the rest.

## 1.6.20 — 2026-12-05

- Editing more than 100 selected memories at once now works. The edit goes out in groups of 100 instead of failing.

## 1.6.19 — 2026-12-04

- You can now settle a conflict with a saved memory on the Review page by choosing which text to keep.
- Risky suggestions on the Review page now say why they are risky.
- "Add to memory" now adds on the first press, and says what is stopping it when it can't.
- The Review page can show only blocked suggestions, and marks the sources that hold one.
- Rejected suggestions now look and work the same everywhere on the Review page.
- Rejection reasons on the Review page are written in plain words.
- Rejected suggestions that need extracting again now carry the Re-extract button.
- When a name matches two characters, the Review page shows enough of each to tell them apart.

## 1.6.18 — 2026-12-04

- Review no longer asks you to discard unsaved changes after you add or discard suggestions, or re-extract a source. Leaving Review asks only when an identity choice is unsaved or an edit could not be stored.

## 1.6.17 — 2026-12-04

- A later piece of a chat import now adds to the character, relationship, world and tone memories earlier pieces saved instead of creating a second one, even when it calls someone by first name, and for world and tone memories still in Review. A first name two of those characters share is left for you to choose.
- A later piece can now continue or close a thread any earlier piece opened. A new thread that depends only on a dropped event is dropped too; you can still recover it in Review.
- An event from a chat import now links the characters who take part in it and keeps one link to its message.
- The built-in extraction prompt now saves one event for each moment that changes something, no character memory for someone who appears only once, a character's claim about someone as the speaker's belief unless the narration confirms it, and memories from before the story as backstory. Reset a copied prompt to get these changes.
- A doubled full stop in memory text is now made single.

## 1.6.16 — 2026-12-03

- Keywords from extraction are saved as generated, so the Vault no longer labels them "Added manually", and keywords you typed stay manual after a later import.
- A memory that many import pieces update no longer fails to save when its keywords pass 30.
- A memory is found by its own keywords instead of up to 30 words from its text, so ordinary words in a chat no longer recall it; one with no keywords gets a few from its text. The memory index rebuilds once after the update.
- One ordinary word, or a word on many memories such as a main character's name, no longer recalls a memory by itself; it takes a second uncommon keyword or a name. A keyword phrase that appears whole in the chat, such as "music box", counts as a full match.
- A character's name alone recalls that character's own memory instead of every memory that mentions the name, and a word is no longer treated as a name just because it starts with a capital letter.

## 1.6.15 — 2026-12-02

- The Memory Vault has a Timeline view: memories laid out in the order they were added, or by story date.

## 1.6.14 — 2026-12-01

- Sources, Chat Messages now lists messages hidden from the AI, such as the ones a chat hides after summarising them. Messages you hid yourself are listed apart, one row for each unbroken run of them, marked "Hidden from AI" and not ticked, and Import all new and auto-import leave them out. A Hidden messages button lists those runs and shows them to the AI again, one run or the ticked ones at a time. A branch's message piece shows as already saved when another chat of its conversation holds memories of all its messages, none of them is hidden by hand there now, and none is long enough to be split into parts. A part of a split message doesn't show as saved this way either. Pieces imported earlier around such hidden messages may show as changed and be read once more.
- In the Hidden messages window, each row now opens to show who sent each message and what it says. Show full text reads a cut message whole. Rows start closed.

## 1.6.13 — 2026-11-28

- In Sources, filtering Chat Messages to a branch now also lists the imported pieces from a parent chat whose messages are hidden in that branch. You can extract them again or delete them from there. A piece that skips messages now names only the message numbers it holds in its title, such as "messages 1-4, 9-12". The count and range on its row still run from its first message to its last.

## 1.6.12 — 2026-11-28

- The Review count now includes memories that a read could not save, so it may go up after this update on installs that already have some in Review. The memories the read did save still apply as before.

## 1.6.11 — 2026-11-27

- If an error says your connection doesn't serve your extraction model, an import now tells you to check the model name. A plain "Not Found" error doesn't count, because a wrong connection address can cause it too. After the model-name error an import starts no new pieces and leaves them for a later run, though pieces already being read still finish. It stops the same way when a login or quota error arrives with an error code Long-Term Memory recognizes.

## 1.6.10 — 2026-11-27

- If you extract a source again after saving memories from it, and its text hasn't changed, a read that would create new memories now waits in Review so you can catch reworded copies. This lasts while the earlier draft is kept. By default, a finished draft is removed after 30 days.

## 1.6.9 — 2026-11-27

- Extraction no longer drops a memory because the model wrote its subject ID with capitals, spaces or punctuation. It cleans up the ID and keeps the memory.

## 1.6.8 — 2026-11-27

- A branch's chat summary no longer shows as new in Sources when another chat of its conversation already saved memories from the same messages. It shows under Imported with "Already saved from" and a link to that memory, and Import all new and auto-import skip it.

## 1.6.7 — 2026-11-20

- Chat summaries get a story date when they say which messages they cover, and Conversation day and week summaries get their own days. Find story dates dates the ones imported before.

## 1.6.6 — 2026-11-20

- The Vault and Sources open and respond quickly with a very large character library (tens of thousands of cards) instead of freezing for minutes.

## 1.6.5 — 2026-11-19

- New memories from Roleplay and Game chats carry the story date the World State tracker saved, and Conversation memories carry the real date.
- Find story dates reads your existing memories' chat text for in-story dates and time skips, shows what it found with the exact words it relied on, and saves only what you apply.
- Memories show their story date in the Vault, where you can correct it, and the story's timeline reaches the AI with its dates.

## 1.6.4 — 2026-11-19

- Read from, the choice between reading messages or finished summaries in the background, can be set once for every chat in Memory Settings under "Memories from chats". A chat follows it until you pick its own in Chat Settings, and "Use the default for all chats" there goes back. The default stays Messages, so no chat changes until you pick Summaries.

## 1.6.3 — 2026-11-16

- A chat can read its summaries instead of its messages in the background. Set "Read from" to Summaries in Chat Settings under "Memories from this chat". A summary is read once it covers a finished stretch, and one that keeps changing stays in Sources. The default stays Messages, so no chat changes until you pick Summaries.

## 1.6.2 — 2026-11-16

- Background import no longer reads a message piece that failed again each time a later piece closes; it is read again on Retry in Chat Settings, after a change of the extraction connection, or on the first reply after ten minutes.

## 1.6.1 — 2026-11-14

- "Checked N of M" in the three AI checks counts only memories the model actually reviewed, and a check that stops at its limit has a "Check the next batch" button, so every memory can be reviewed.

## 1.6.0 — 2026-11-14

- The Memory Vault has a Graph view of your memories and their links.
- Each reply has a Long-Term Memory card in the chat's Agent activity panel and drawer, and Activity has its own page.
- Branched chats remember what their other branches saved and keep their latest messages visible.
- Recall is set by one token budget, uses whole memories only and matches the meaning of the latest messages.
- Extraction saves fewer, story-level memories, and "Newest messages to leave for later" keeps it off a scene that is still going. Background import now reads messages only; import chat summaries by hand from Sources.
- Sharing is set per Agent, with "Can read" and "Can add" switches.
- New: setup and a tour with Mari, a one-time "What's new", and three AI checks for older memories ("Tidy with AI", "Link older relationships", "Find duplicate people") that change only what you tick.
- Memory Settings, Sources, Review and the Vault are simpler to read.
- Needs an Engine with Capability API 1.820.

## 1.5.29 — 2026-11-01

- Long-Term Memory no longer imports Advanced Memory scene recaps. Chats that use Advanced Memory are extracted from their own summaries and messages, so their memories get keywords, links and threads, and "Hide remembered messages" works for them. Memories already imported from recaps stay.

## 1.5.28 — 2026-11-01

- In a hands-off mode, one memory worded like a scene action now waits in Review on its own while the rest of that batch is still saved. Everyday habits such as "keeps", "carries" or "wears" no longer trigger the warning.

## 1.5.27 — 2026-11-01

- Memory Settings → Sharing shows how many memories each other Agent added this week, and lists an Agent that has only added memories.

## 1.5.26 — 2026-11-01

- The Memory Vault shows a Slurp or Advanced Memory chip on memories that Slurp or Advanced Memory added, in the list and at the top of the editor.

## 1.5.25 — 2026-11-01

- Chat Settings puts "Memories from this chat" first and shows what happened in plain parts (saved today with a check, waiting for you with a clock, Review only when something waits), with clear lines when nothing is new or memories are added by hand; the "After a reply" sample in Extraction and the setup guide looks the same.
- The setup guide's import step says new messages are already being collected when you chose a hands-off mode, and "Hide imported messages from the AI" is now "Hide remembered messages from the AI" with a short note that your latest messages always stay.

## 1.5.24 — 2026-11-01

- An Agent that adds memories can ask recall to leave out what it added itself, so its own facts do not come back as new.

## 1.5.23 — 2026-11-01

- Slurp can add memories when you allow it in Memory Settings → Sharing. Off by default.

## 1.5.22 — 2026-10-31

- Clearer hands-off wording: the background import help says it covers every chat, intro and re-extract text is right when safe changes are accepted automatically, and Advanced Memory scene recaps are disabled with a note on Engines that cannot provide them.
- Chat Settings shows what background import did today and what waits for review, and both Chat Settings and Extraction warn with a "Choose" button when background import has no extraction connection.
- Reading older Advanced Memory recaps is one button with progress, Stop and resume, instead of a batch-size field and repeated presses.
- Memory Settings, Chat Settings and the setup guide offer one "Memories from chats" choice (I add them myself; Collect them, I'll review; Save them for me) with a per-chat override, and Hide imported messages now waits until a message's memories are saved.

## 1.5.21 — 2026-10-31

- Whole-number settings (memory budget, maximum memories, recall context messages and the Extraction token and note limits, including the per-chat budget and maximum memories) now round a typed decimal like `2.5` instead of failing to save.

## 1.5.20 — 2026-10-31

- Memory Settings → Extraction gains "Use Advanced Memory recaps". A chat that uses Advanced Memory is imported from its scene recaps instead of its summaries and messages, without an AI call, and with "Import new chat sources automatically" on this happens while you chat. A recap reaches only the characters who were in that scene, and a chat does not recall memories made from its own recaps. Import → Chats gains "Backfill Advanced Memory" for older recaps: it reads them in batches and skips recaps an earlier chat import already covers. This needs a Marinara version with Capability API 1.391; on older versions nothing changes.

## 1.5.19 — 2026-10-31

- Memory Settings → Extraction gains "Accept safe changes automatically", which accepts low-risk proposed memories after an import or extraction and now applies the safe part of a draft that also holds a rewrite.
- Memory Settings → Extraction gains "Import new chat sources automatically", which imports a chat's new summaries and finished message stretches in the background while you chat.

## 1.5.18 — 2026-10-30

- The memory page now uses the same header as every other agent page: store banner, logo, name, the Active switch for the open chat and Manage package. Add memories and the setup guide stay in that header. This needs a Marinara version with Capability API 1.390; on older versions nothing changes.

## 1.5.17 — 2026-10-30

- Other packages can no longer read Long-Term Memory's internal runtime service, which only Marinara itself uses. This needs a Marinara version with Capability API 1.388; on older versions nothing changes. Recall for Slurp and Noodle is unaffected.

## 1.5.16 — 2026-10-30

- Review: a later chat piece's thread and relationship updates apply together with the rest of the draft instead of one at a time.

## 1.5.15 — 2026-10-30

- Settings → Extraction adds Hide imported messages from the AI, off by default. Once a Chat Messages piece is imported and extracted, its messages stop being sent to the AI, like the chat summary's Hide summarised messages, so a long chat no longer sends the same history twice. The chat's last messages stay visible, as many as its summary keeps. Turning it off, or permanently deleting a piece's source note, shows exactly the messages it hid; messages you show or hide by hand stay as you set them. A branch made while it is on keeps its copies hidden; show those by hand. It needs a Marinara version that lets packages hide chat messages, and the package now asks for the chat-write permission.

## 1.5.14 — 2026-10-30

- Settings → Extraction adds Chat import detail. Detailed imports a chat's messages in pieces half the size (12,000 characters instead of 24,000), giving finer memories for about twice the extraction cost. It applies to chats imported from now on; a chat already imported keeps its size.

## 1.5.13 — 2026-10-30

- When a chat calls one of Long-Term Memory's own characters by part of their name ("Preston" for "Preston Farraday", or the other way round), the memory joins that character's note instead of starting a second one. If the name fits more than one character, it waits for you in review.

## 1.5.12 — 2026-10-30

- Sources → Chat Summaries keeps the range visible when a chat has a long name: the name is cut, and the message range, day, week or game session stays whole beside it.

## 1.5.11 — 2026-10-30

- A memory whose score (salience or confidence) the model writes in quotes ("0.5") is kept instead of dropped, and a chat piece whose every memory is malformed fails with Retry instead of reporting success with nothing kept.

## 1.5.10 — 2026-10-29

- Long-Term Memory no longer offers the older way other Agents read memories. Slurp 0.4.8 and earlier stop adding memories to Creator posts; update Slurp to keep them.

## 1.5.9 — 2026-10-29

- After you turn on "Other Agents can read memories" and save, Memory Settings offers to turn on Slurp's "What your other Agents know" switch too, since Slurp's Creators need both before they use memories.

## 1.5.8 — 2026-10-29

- Other Agents that read memories, such as Slurp and Noodle, can ask for whole memories instead of the parts that fit what they are writing. The same memories are shared either way.

## 1.5.7 — 2026-10-28

- Memory Settings → Recall → Sharing lists each Agent that has read memories with when it last did, how many times it read this week and how many memories it got, so you can tell whether an Agent such as Slurp is using them. The counts come from the Debug activity log, so clearing it or a very busy install can lower them.

## 1.5.6 — 2026-10-28

- In Sources → Chat Messages, a row with a long chat name cuts the name and keeps the message range visible, so pieces of one chat can be told apart. The range label is also translated (English and Korean).

## 1.5.5 — 2026-10-28

- A long chat imported from Chat Messages is read in order, one piece after another. From the second piece on, the model sees the end of the piece before it, that piece's events and its open threads, so a memory can say what caused an event or continue a thread across the cut. Different chats still import side by side.

## 1.5.4 — 2026-10-28

- Re-extract says why it is waiting while settings load, and Run maintenance keeps your place after it finishes.
- Loading placeholders stop pulsing when reduced motion is on, source tool results are announced to screen readers, and a save waiting on recall no longer ends in a stray colon.

## 1.5.3 — 2026-10-27

- Long-Term Memory now has a Korean interface. It follows the Engine's language setting and shows English for any text without a Korean version. The translation is machine-made and awaits review by a Korean speaker.

## 1.5.2 — 2026-10-27

- The Chat Messages tab in Sources has a Branch menu for a chat with branches. It starts on this branch, so another branch's messages no longer mix into the list. Choose a branch or All branches; importing still goes to the whole chat.

## 1.5.1 — 2026-10-27

- Sources lists imported memories whose character, lorebook entry, chat summary or chat message was deleted under "Source gone", so you can remove them with their source or leave them as they are.

## 1.5.0 — 2026-10-27

- Sources has a Chat Messages tab that learns from a chat's own messages, so a chat without summaries can have memories too. It warns when the chat also has summaries, because importing both can repeat memories in review.
- Whispers, and messages hidden from the AI or from some characters, are left out of chat messages, because a memory can reach every character.
- Needs Marinara Engine 2.5.1 with capability API 1.387, which no longer runs its own memory recall in chats where Long-Term Memory is on.
- Chats with Long-Term Memory on and nothing imported in Sources have no memories on that Engine. Import their messages or summaries from Sources.
- If you used the Engine's old built-in memory, switch Long-Term Memory on in each chat's settings; the package no longer turns it on for those chats.
- The package no longer asks to change chat settings.

## 1.4.95 — 2026-10-26

- Maintenance, Debug, setup and Chat Settings buttons keep keyboard focus while their work runs, so the result appears where you are.
- Vault and Review controls stay reachable while they save or while identity edits are unsaved, and say why they are locked.
- Sources re-extract and re-import buttons stay reachable during a run and explain why they are waiting.
- Debug, Maintenance and source results are announced to screen readers, and Add section explains why a name was not accepted.
- The setup guide picture and detail header follow the panel's width, and navigation and availability tabs are easier to tap.
- Loading spinners stop spinning when reduced motion is on, and typing in Debug search stays smooth on long logs.

## 1.4.94 — 2026-10-26

- Long-Term Memory loads settings written by a newer version instead of failing to start, on Engines that use zod 4 or check a list's length before its entries.

## 1.4.93 — 2026-10-25

- Blocked and running controls in Review and Sources stay reachable by keyboard, so the reason beside them can be read.
- Memory Settings, the activation switch and the setup guide now follow the panel's width instead of the window, and the Vault and Debug lists fit a zoomed or short screen.
- The retry and clear actions in Memory Settings are large enough to tap.
- Typing in Review and the Memory Vault no longer rebuilds every row's text and the whole search index.
- The activation switch's shadow follows the theme, and the success colour is documented at its measured contrast.

## 1.4.92 — 2026-10-25

- Sources tells re-importing from the source apart from reloading the list: "Re-import from source" and "Reload list".
- The lorebook tab in Sources reads "Entries", and a single entry no longer says "1 entries".
- When Import is blocked for lack of a destination, Sources offers a "Choose destination" button.
- While an import runs, Sources keeps its locked controls focusable and says why they are locked.
- Tabs, filters and action buttons in Sources, Memory Settings and Debug are 2.75rem tall for touch.
- Maintenance groups Backup, Repair and Delete or reset, and offers a backup export before Delete all data.
- Recall settings are grouped under Budget, Ranking, Text filters and Sharing, and show when edits make the style Custom.
- Maintenance success messages are readable in the light theme and carry a check icon, unsaved Memory Settings tabs show a dot, and an identity repair says which backup it made.

## 1.4.91 — 2026-10-24

- Review rows now say what each button does: "Check" then "Apply" (with a Ready or Blocked chip on narrow panels), and engine terms like preflight and source_deleted read as plain sentences.
- Reviewing who a memory is about now says "Skip this memory" and lists each person by name and a distinguishing detail instead of a raw key.
- Freshness labels, draft counts and the Change and Source lines in the Review Queue are now easier to read in both themes.
- The Review Queue drops a redundant frame and duplicate progress line, and shows the run summary inside the workbench on narrow panels.

## 1.4.90 — 2026-10-24

- The Undo banner after archiving keeps saying how many memories it will restore, even when you save another memory while it is showing.

## 1.4.89 — 2026-10-24

- The Memory Vault shows your memories sooner: rarer filters sit under Refine and open by themselves while in use, and changing several memories happens in one Edit selected sheet, with Archive and Delete kept apart.
- Changing availability for several memories now says how many will change, stay the same or be blocked, explains why Apply is off, and repeats Apply under the list.
- Saving a memory now confirms beside the Save button, and a save that waits on a recall rebuild says so as a warning instead of an error.
- The memory you have open is now marked with an edge bar and announced to screen readers, not only by a tint.
- The memory info panel now has one name everywhere you open it.

## 1.4.88 — 2026-10-24

- Switching Long-Term Memory on or off, changing a chat's recall settings and running Reindex no longer drop keyboard focus while they work.
- The unsaved-changes prompt now says where you are going, and the Chat Settings panel is shorter, names the right button and no longer shows made-up defaults while loading.

## 1.4.87 — 2026-10-23

- The setup guide now stays on the Memory Vault and shrinks to a one-line bar elsewhere, steps out of the way when one of its buttons takes you to another screen, and lets you choose Not now, Don't show again or Done. Later steps follow the source type you picked.
- The lexical-recall warning now has its own Reindex button you can reach by keyboard, and a failed status load offers Retry instead of a dead end.

## 1.4.86 — 2026-10-23

- Keyboard focus now moves somewhere sensible after you act in Review, the Memory Vault, Sources, the setup guide, Settings and Debug, and field errors sit under their fields and are read with them.
- Results show beside the action that made them. Sources names a failed or partial import as such, and Review and Sources say why Accept or Import is off.
- Long-Term Memory lays out by the width of its own panel, so a narrow side panel gets the phone layout. Batch bars stay in view while you scroll, and checkboxes, toggles, links and info buttons are easier to tap.
- Long lists stay responsive: Sources searches once you pause typing and keeps the current rows meanwhile, and place pickers show 100 places at a time with a Show more row.
- Warning notices show a warning icon and a stronger border instead of relying on color, and error notices show their border and have room inside.

## 1.4.85 — 2026-10-22

- Five keyboard and focus fixes. In Sources, Tab now reaches the name of each chat or character source in the list, and Enter or Space opens it, so Re-extract, Manage, Review and Open memory work without a mouse. Accepting a change in the Review Queue no longer hides the queue while the memories it shows reload: the list, your place in it and the keyboard position stay, a small spinner shows beside "Review Queue", and Accept waits until the memories have reloaded. On a narrow panel, the Memory Vault's "Rename details" and unsaved-changes dialogs now show instead of leaving the screen frozen. Arrow keys in the place picker keep the highlighted place in view. In Memory Settings, Tab after "Choose backup" goes straight to "Reset settings", and screen readers name "Choose backup" once.

## 1.4.84 — 2026-10-22

- Other Agents can now ask Long-Term Memory for memories about the characters they write as, ranked against what they are about to write. They get only memories available to that character everywhere: never memories limited to a chat or group, archived memories or suggestions, and they can't change anything. A new setting in Memory Settings, "Other Agents can read memories" (on by default), turns this off, also for Slurp's "What your other Agents know", and names the Agents that read memories lately. Each read shows in Activity as "Read by another Agent".

## 1.4.83 — 2026-10-22

- Other installed Agents can no longer reach the memory vault itself. The storage service Long-Term Memory shares with other packages now offers one read, the memories available to a character everywhere, which is what Slurp's flavour brief uses. Memories limited to a chat or group, imported sources, archived and game-only memories, suggestions and the vault folder stay private.

## 1.4.82 — 2026-10-22

- Once the debug log reaches its 2 MB limit, Long-Term Memory now trims it to the newest 1.5 MB instead of to just under 2 MB. Before, every new debug line rewrote the whole file from then on, and saves and recalls waited for each rewrite. Now the lines after a trim are added to the end of the file again. The log keeps between 1.5 and 2 MB of the newest lines.

## 1.4.81 — 2026-10-22

- Memory Settings has a new setting beside "Maximum output tokens", "Finish cut-off answers", off by default. With it on, when the model's extraction answer stops at the output limit, Long-Term Memory asks the model for the rest, with up to 3 extra requests for that source, each sending the source again. With it off, a source cut off this way now says that Retry will stop at the same place and names the setting.

## 1.4.80 — 2026-10-22

- No change in what Long-Term Memory does. Internally, the server file that matches names in chats and summaries to memories is split into four files.

## 1.4.79 — 2026-10-22

- Extraction from a structured chat summary now reads a character name that starts with "Char", such as "Char Aznable", or a relationship pair whose first name starts with "Rel", as a name instead of an id when the summary writes the name out, as in "- Char Aznable | …", "character: Char Aznable", "- Rel Varga, Sayla Mass | …" or "characters: Rel Varga, Sayla Mass". The section the summary gives that character, such as Profile, now reaches their memory, those lines are saved instead of being dropped as not in the chat's roster, and a relationship that only the summary mentions is kept. The event made for a relationship's cause names the pair as the summary wrote it, as in "Rel Varga and Sayla Mass relationship changed after the hangar fire.", instead of splitting the names into words. A line that writes an id made from the name instead, such as "subject: char_aznable", is still read as an id.

## 1.4.78 — 2026-10-22

- Two more places no longer show raw error text, which could include file paths. In the integrity list in memory settings, a note file or event log that cannot be read now says "Note file vault/… could not be read or validated." or "Event log could not be read.", followed by "Details are in the server log."; a note whose contents are broken still says what is wrong with it. When importing or re-extracting a source fails because the memory model or its settings could not be loaded for a server reason, Sources and Review show their usual "could not be imported" or "could not be re-extracted" message and the error goes to the server log. Messages that tell you how to fix the model setup, such as "Choose a language model connection before generating content.", show as before.

## 1.4.77 — 2026-10-21

- Extraction now saves facts about a character whose name starts with "Char", such as "Char Aznable", or a relationship whose first name starts with "Rel", to the memory chosen for them instead of a second memory under a shorter id, and no longer drops events about them as linked to a missing memory. The same holds for any chosen memory whose id repeats its prefix, such as an imported char_char_mara. A memory already saved under the shorter id keeps receiving facts only while it is linked to the character or titled with its full name; if you have two memories for one character, merge them in the app.

## 1.4.76 — 2026-10-21

- A few more unexpected failures no longer show their raw error text, which could include file paths. In Sources, a source that could not be saved or extracted now says "Failed to write imported source note." or "Failed to extract imported source.", followed by "Details are in the server log."; this includes the model provider rejecting the request during an import. In Review, a change that could not be checked says "Long-term memory preflight failed. Details are in the server log." An identity repair in settings whose backup could not be restored says so without the cause. The full error is written to the server log. Messages written for you, such as a model reply that was cut off, show as before.

## 1.4.75 — 2026-10-21

- In the Memory Vault, opening another memory while an archive Undo, a save or a permanent delete is still running no longer leaves it half-finished: the buttons work again, the list reloads, an Undo that could only restore some memories archives them again, a memory reopened during its own save shows what was saved, and deleted memories leave the list and the selection, closing one you had opened with a message that says so. Escape no longer closes the Rename detail dialog while the rename is still running.

## 1.4.74 — 2026-10-21

- After a recall index rebuild fails, the integrity check in Maintenance and the package status no longer show the raw error, which could include the vault's file paths. They now say that the latest index rebuild failed and to see the server log, which records the full error. A rebuild that fails while the Engine switches to a new embedding connection is now logged there too.

## 1.4.73 — 2026-10-21

- An extraction no longer fails as a whole when it leaves out a memory about a note whose id has a digit right after its prefix. This hit older notes with ids such as rel_96dfe1cd8f75, and new characters whose name starts with a digit, such as "2B". The left-out suggestion couldn't be saved, so nothing from that source was kept. The left-out memory now appears as a rejected suggestion, like any other.

## 1.4.72 — 2026-10-21

- No change in what Long-Term Memory does. Internally, the shared file that defines settings, memories, drafts and backups is split into ten files by area.

## 1.4.71 — 2026-10-21

- A memory you open, or already have open, while a bulk change in the Memory Vault is running now shows the new availability once the change finishes, so saving the memory then no longer puts the old places back, and the bulk buttons no longer stay disabled. An open memory without unsaved changes also shows its new status after a bulk change and after an archive Undo, so saving it does not change the status back.

## 1.4.70 — 2026-10-21

- When a chat adds to a memory you shared with a character or persona, Review now offers the change on that memory, with a note that accepting adds it everywhere the memory is shared. Before, extraction silently made a private copy for that chat, so the chat recalled two versions and the shared memory never changed. These changes are never applied automatically. Accepting writes only the rows you selected, plus the link and timeline event those rows need, so a change you accept on a shared memory can add that link or event too. If you reject one, the chat no longer keeps that fact as a memory (it stays in the chat summary). Memories from before 1.3.14 that picked up a character or group automatically count as shared too. A chat that already has its own copy keeps updating that copy; delete the copy to get suggestions on the shared memory instead. Memories from other chats and global memories still get a private copy, as before.

## 1.4.69 — 2026-10-21

- Long-Term Memory now starts after a rollback when a newer version saved a setting this version can't use: a new field inside a settings group (such as a prompt template), a new choice (such as a reasoning effort or chat mode), or a value above this version's limit. That setting uses its default, a list keeps the entries this version knows, and the server log names it once, without its value. The file usually keeps the newer value, and saving Settings or Delete all keeps it unless you change that setting. While the retention settings hold such a value, automatic cleanup of old receipts, logs and drafts pauses, so no limit you didn't choose deletes anything. It resumes when the newer version returns, or when you reset the settings or restore a backup made during the rollback, whose limits then apply. Before, activation failed. Wrong types, prompt templates too long for this version, more templates than it allows while one is active, and backups from a newer version are still refused.

## 1.4.68 — 2026-10-21

- Extraction no longer drops a memory that cites the chat summary or import it came from, for example as its evidence.

## 1.4.67 — 2026-10-21

- Applying several Review suggestions in a row, and extraction that applies memories, no longer rebuild the recall index after each one. One rebuild runs in the background a second after the last change (at most 10 seconds after the first). While it embeds, other saves and debug log entries no longer wait, unless new changes interrupt it three times in a row; it then finishes under the vault lock, as before. Recall still sees every applied memory, because it waits for that rebuild first. After you switch the embedding source, recall answers straight away from keyword matching while the vault is embedded again in the background, then uses the new embeddings; before, the first recall waited for the whole vault to be embedded again. Review no longer says the index rebuild failed after you accept a suggestion. The index status shows stale or building until it is next loaded, then failed (or stale if the embedding source could not be loaded), and the next change or recall rebuilds it.

## 1.4.66 — 2026-10-21

- Extraction from a prose summary (a summary written as a narrative rather than under the memory-stream headings, whether from a custom summary prompt, another app's summary or a transcript recap) now keeps each narrated beat as its own timeline event, keeps a quoted line with its event when the summary presents it as memorable, and records recurring motifs and the durable register the prose states. Before, the prompt told the model to omit incidental actions and prefer a few substantial units for prose, which dropped about a third of the events and the quotes that a summary with headings kept. Summaries with headings, character cards and lorebooks are extracted as before.

## 1.4.65 — 2026-10-21

- Extraction requests are about 3,100 characters (about 775 tokens) shorter. They no longer repeat the link rules three times, ask the model to copy the source's hash and evidence, or send the chat, character and persona ids. In a test with Claude Haiku the answers were also about a fifth shorter, so fewer of them run into the model's output limit. A suggested memory is no longer left out because the model sent an empty evidence list, a blank title or an empty value for an optional field. An imported character card is now described to the model as the character's sheet, so its backstory is kept as facts about the character instead of a timeline event, and its scenario no longer becomes an open thread. The model is also told to write a known character's name exactly as the Memory Vault lists it, so fewer facts from chats and cards are dropped as an unknown character when the text calls the character by a longer or different name.

## 1.4.64 — 2026-10-21

- The Vault stays responsive in places with many memories. Each letter you type into the search now appears at once and the list follows, instead of waiting for every memory's row to be redrawn. Each type shows its first 100 memories, with a Show more button for the next 100. The counts, search, the filters and Select visible still include every memory. With 8,000 memories on a desktop, the worst letter took about 3 seconds to appear and now takes about 50 ms, the list follows in about a third of a second, and the Vault opens in about 0.7 to 1.1 seconds instead of about 1.7.

## 1.4.63 — 2026-10-21

- When the settings fail to reload after Reset settings or a backup import, leaving Memory Settings and coming back now waits for the new settings. Before, the forms filled with the settings from before the reset or import, so the next Save wrote them back. A backup import that refreshed the settings but not the integrity check now says the backup was imported and shows only the integrity check's load error with Retry, instead of "settings could not be refreshed" and the report from before the import. After the settings reload, keyboard focus returns to Reset settings, or to Choose backup after an import, instead of the page.

## 1.4.62 — 2026-10-21

- A relationship or character change from a chat summary no longer links to the wrong event because a short event name happens to sit inside a word. A cause such as "the training" could link to an event named "rain", a change whose cause matched nothing could take an event named "art show" from the words "start showing", and a cause that named an event from the same summary in several words could lose its link when a shorter event name appeared inside one of its words. Event names now match whole words, and the last word may still be plural ("the training sessions" finds "training session").

## 1.4.61 — 2026-10-21

- Saving several imported or re-extracted sources into a large memory vault is faster, and recall and other memory actions wait less while it happens. Each source used to re-read and re-check every memory in the vault while it saved; now a batch reads the vault once and re-reads only the memories that changed. The same memories are matched as before.

## 1.4.60 — 2026-10-21

- When something unexpected goes wrong on the server, the message now names what you were doing, such as "Could not reset memory settings.", instead of the raw server error. Before, it could show a file path or a library error, or just "Internal Server Error". The full error is written to the server log. Messages written for you, such as "Every memory detail needs text.", show as before. The help text for the existing-note token budget in Memory Settings now says those memories are used to match and merge extracted details; they are not sent to the model.

## 1.4.59 — 2026-10-21

- A character fact that extraction adds from a structured chat summary is no longer dropped when its "because of" note is written in words, such as `caused_by: the night lesson`. The note now links to a matching event, from the same extraction or already in memory, or to none, and the fact is kept. A fact about a change still needs its event and is dropped without one. Before, the words were turned into an event id that didn't exist and the fact was dropped as linking to a memory the extraction could not find.

## 1.4.58 — 2026-10-21

- Long-Term Memory warnings in the server log now include the error that caused them. Before, the Engine's log dropped that error, so a warning such as a failed index rebuild gave no cause, and a warning that names a chat, draft or file showed the error's message in place of that name.

## 1.4.57 — 2026-10-20

- Professor Mari's setup guide shows its pictures again. Marinara Engine renamed them, and the guide still asked for the old files.

## 1.4.56 — 2026-10-20

- Long-Term Memory now uses Marinara Engine's own libraries and data cache for its screens instead of carrying copies of them, so the download is smaller. It needs a Marinara Engine release after 2.5.0. On 2.5.0 and older, the version you already have keeps working. (#1487)

## 1.4.55 — 2026-10-19

- Behind-the-scenes fixes from a stricter code check; nothing you see changes. Extraction can no longer be started without knowing where your memories are stored, which would have failed. Characters who share a name now keep their other names in the same form as every other character.

## 1.4.54 — 2026-10-19

- Recall is faster when a chat's memories have many keywords. The keyword search no longer builds a new pattern for every keyword on every recall, which took most of the recall time, and it no longer runs at all when the keyword weight is 0. The same memories are recalled as before.
- A memory that shares one uncommon word with the chat is now recalled when full-text search also rates it a good match. Before, a single shared keyword that is not a name always stayed under the default threshold, so a memory such as "Elena's violin was smashed in the storm" was never recalled when the chat mentioned the violin. Everyday words, names, phrases and memories that share two keywords score as before.

## 1.4.53 — 2026-10-18

- When the settings fail to reload after Reset settings or a backup import, Retry on the Memory Settings load error now loads the new settings. Before, Retry brought back the settings from before the reset or import, so a later Save could write them back. Reset settings also shows the loading message while it reloads the settings, instead of the old ones.

## 1.4.52 — 2026-10-18

- A suggestion that extraction leaves out because it links to a memory the extraction could not find or did not keep now says so. Before, it said the suggestion "used the wrong memory stream". The low-overlap warning now checks the whole source, not only its start, and is no longer added to a suggestion that validation leaves out straight away.
- A relationship memory whose text starts with "Summary:" now keeps that sentence in the chat prompt. Before, the relationship scores line pushed it out.
- After a reload, Retry failed on a finished import retries the same sources as before the reload. Before, it also retried sources that were not found, which are still not found.

## 1.4.51 — 2026-10-18

- The debug log now records a "Candidate reconciliation" entry for every extracted source, even when nothing matched. It counts the target memories (other than characters and relationships) that reused an existing memory, matched no other existing memory, were ambiguous, or were left for review because the search window was incomplete. Copy JSON shows the counts. Before, the entry was recorded only when a candidate matched or warned, so a source whose candidates all became new memories left no entry.

## 1.4.50 — 2026-10-18

- The Vault and Activity rows now show the Marinara focus ring when you tab to them, and the Review freshness chip and the Vault "Edited manually" chip show their soft accent border, on every supported Marinara Engine version. Before, Engine 2.4.1 to 2.4.6 showed the browser's default focus ring on those rows, and Engine 2.4.1 to 2.4.4 showed a full-strength border on those chips.

## 1.4.49 — 2026-10-18

- Extraction now saves a fact to the character it names. The extraction model was also shown each character's stored key, and a key it returned won over the name, so a fact about Alice could be saved to Bob with only a warning and be applied automatically. The model no longer sees stored keys, and any key it returns is ignored.
- An extraction no longer fails, and Review no longer blocks a suggestion with an error, when a memory links to another memory from the same source that extraction then leaves out. The link is removed, with a warning in the extraction details, and the memory is kept. A relationship change whose cause was left out is left out too. Before, a source whose suggestions were applied automatically failed every time it was retried.
- A prompt template that contains only spaces now falls back to the mode's default prompt. Before, a blank template active for Conversation or Game extracted with the Roleplay prompt.

## 1.4.48 — 2026-10-17

- The daily cleanup now also deletes invalidated drafts that nobody discarded once they are older than the audit window (30 days by default), counted from when they were invalidated. A draft is invalidated when the memory or detail it targets is deleted, so Review can only discard it. Pending drafts still stay until you review them.
- `usage.json` stays small: it now keeps the id of each reply that injected memories for one to two days instead of 180. The id only stops a repeat of the same reply from being recorded twice, and a repeat arrives within moments.
- The daily cleanup now clears the per-memory usage counters that versions before 1.4.42 left in `usage.json`, including in vaults that haven't injected a memory since. Permanently deleting a memory no longer rewrites `usage.json`. A retention audit window longer than 180 days no longer requires the unused `usageRetentionDays` to be raised too.

## 1.4.47 — 2026-10-17

- In the place dropdown, either answer to the unsaved-changes prompt now returns focus to the place button. Changing tabs during a search keeps "No memories" open. While closed, that group is a "Show N places with no memories" row that arrow keys and Enter reach like a place.
- A chat imported with "All branches" now shows one chip in the availability editors, not one per branch, and unticking or removing it removes its branches too. Removing a chat in bulk "Remove availability" removes its branches from every selected memory. It also lists chats, characters and personas that no longer exist, so you can remove them.
- If the shared-history lookup fails, a branch now recalls its own memories instead of none. `/search` given only a chat returns the shared memories a reply recalls. In Game and Conversation chats, only rolling summaries count toward shared-history recall. Day, week and game-session summaries don't, because each branch can write its own under the same name.

## 1.4.46 — 2026-10-17

- Recall now finds memories about a character or persona with a one-syllable Korean name, such as 린, when a particle such as 이, 은, 을 or 에게 follows the name. A memory that says 린이 웃었다 now comes up when you ask 린은 뭐 했지?, and 린에게, 린을 and 린 on its own match too. Other endings, such as 린아 or 린이가, still don't. This works when the vault has a character memory with that name in its title, and only in text search. Other one-syllable words still don't match across particles, so 나는 doesn't match 나를. Existing vaults rebuild their recall index once.

## 1.4.45 — 2026-10-17

- The place pickers no longer have a Branches tab. The Vault filter, its second "and" filter, "Find sources in", the import destination and both availability editors now share two pickers with the same four tabs: All, Chats, Characters and Personas. A chat with branches is one Chats entry, named after the chat with "All branches" under it, that covers every branch as "All branches" did before. The Vault filters now open as a search dropdown like "Find sources in", still split into places with and without memories, on a solid background. The availability editors open on All, with tabs two across on narrow screens and four across from 22rem. Memories already assigned to one branch keep that assignment: the availability editor shows it as a chip named after the chat and the branch, saving other changes keeps it, and it can still be removed there or with bulk "Remove availability". The Vault filter for a whole chat still includes them. Help text no longer mentions branches.

## 1.4.44 — 2026-10-17

- A new branch now recalls the memories made from the history it shares with the chat it came from. When Marinara Engine creates a branch, it copies the rolling summaries whose messages all come before the branch point. A memory saved to another branch of the same chat is now recalled in the branch too, as long as every chat summary it was made from is one of the branch's own. Memories made or updated from a summary written after the branch point, and memories from lorebooks, characters or typed in by hand, stay in the branch they were saved to. Memories never cross into another conversation. This changes recall only: where memories are saved, how they are edited and what the availability editor shows stay the same, and no stored data changes.

## 1.4.43 — 2026-10-17

- The Long-Term Memory server routes now live in one file per area (notes, drafts, imports, maintenance and settings) instead of one 1,600-line file. Every endpoint keeps its path, size limit and response, so nothing changes in the app.

## 1.4.42 — 2026-10-16

- Long-Term Memory no longer keeps finished extraction drafts forever. The daily cleanup now deletes accepted, auto-applied and superseded drafts once they are older than the audit window (30 days by default). Pending and invalidated drafts stay, so Review and Activity show the same items as before. Opening the Long-Term Memory screen and creating a new draft read fewer files as a result.
- A reply that injects memories no longer rewrites per-memory usage counters in `usage.json`, because nothing read them. The next such reply removes the counters already stored there. Duplicate replies are still recorded only once.

## 1.4.41 — 2026-10-16

- The memory extraction instructions no longer use real-looking character names in their example timeline ids, so the model can no longer mix those example names up with characters in your chat who share them. Nothing else about extraction changes.

## 1.4.40 — 2026-10-16

- The Long-Term Memory server modules no longer import each other in a loop. The helper that compares two lists of memory subjects moved to its own module. Recall, extraction and storage behave exactly as before.

## 1.4.39 — 2026-10-16

- Long-Term Memory now starts when its settings files contain a field from a newer version, for example after a failed update rolls the package back. Until now such a field stopped the package from activating, so no chat had recall or extraction, and backup export failed too. The field is now ignored and named in one warning in the server log, and saving settings keeps it in the file, so updating again restores it. This applies to the memory, extraction, agent and retention settings. Settings sent from the app are still checked strictly, a known setting with an invalid value still fails, and settings fields from older versions are still removed.

## 1.4.38 — 2026-10-15

- Switching between the Vault, Review, Sources and Settings screens no longer shows a brief "Loading" panel, because the screens ship in the one bundle the package already loads. Importing a backup, resetting memory settings and deleting all memory data now read each setting and the integrity report once instead of two or three times. Nothing else changes in what the screens show or how they behave. Internally the duplicated tab-key handling, scope labels, confirm dialog, availability copy and shared queries are now one copy each, and 155 unused interface strings were removed.

## 1.4.37 — 2026-10-15

- Reorganised the Long-Term Memory screens without changing how they work. The Vault, Review queue, Sources and Settings screens each live in their own folder, and the setup guide and the Maintenance tab are components of their own. One visible difference is that the result of a Maintenance action now appears at the top of the Maintenance tab instead of below the tab bar, so it no longer shows on the other tabs and saving settings no longer replaces it.
- Reset settings now shows the reset values in the settings forms straight away. Before, the forms kept the values from before the reset until Memory Settings was opened again.

## 1.4.36 — 2026-10-14

- Fix glued-together sentences and raw server errors in the Long-Term Memory screens. The Review summary after Apply or Discard now reads as separate complete sentences with correct spacing and punctuation, for example "Applied 2 mutations; 1 failed. 1 blocked before Apply.", instead of fragments run together. The Debug separators between metadata parts and the "chunk" label now come from the locale, so a translation can change them. When a request fails with only an HTTP status such as "Not Found" and no message from the server, the screens show their own localized message instead of the raw status text; a message the server does send is still shown as before. Recall, extraction and storage are unchanged.

## 1.4.34 — 2026-10-14

- Long-Term Memory now uses only styles the app already provides, so its screens look the same in the app as they were designed. Sources → Manage source no longer shows the imported-source preview under the workbench, the Review and Sources action bars sit inline on wide screens, selected Review rows and Vault notes are highlighted, tab focus rings use the editor focus colour, info popovers keep their size, and checkboxes are one size in Vault, Sources and Review. Screen readers now announce the Vault place lists as single-choice, and the arrow keys move between places.

## 1.4.33 — 2026-10-14

- A character's name now keeps full keyword credit when the chat does not capitalise it in the middle of a sentence. Until now a single keyword match counted as a name only when it was capitalised in the middle of a sentence, so a name at the start of a sentence, in lowercase, or in a script without letter case such as Korean was capped at half credit. Recall now also treats each word of a character memory's title as a name, ignoring case and common stop words. A single ordinary keyword is still capped, and nothing else changes: no new lane and no change to the threshold, text search or vector scores. Only the words of the title are matched; nicknames and aliases are not.

## 1.4.32 — 2026-10-13

- Make recall do less work on a large vault. A turn no longer re-reads and re-hashes every memory when nothing in the vault has changed since the last recall; the first recall after a restart still checks the whole vault, so memories you edit outside Marinara are picked up after a restart. Editing a memory re-embeds only the memories whose text changed instead of the whole vault, and the first rebuild after this update still re-embeds everything once. Extraction that applied no changes no longer rebuilds the recall index.

## 1.4.31 — 2026-10-13

- Extraction now asks for a `caused_by` link from an event to the event that directly caused it when both are in the same response, and linked recall follows that link in either direction, as well as a thread's `paid_off_in` link to the event that paid it off. The seed rule and the 0.2 own-relevance floor are unchanged, and a graph weight of 0 still turns linked recall off. Existing vaults gain these links only after a chat is extracted again; nothing is backfilled.

## 1.4.30 — 2026-10-13

- Recall can now include a memory that nearly matches the chat when a recalled memory links to it with an explanatory link: an evidence link, a thread and the event that caused or triggered it, or a relationship and the event that caused it. The linked memory must match the chat on its own at least a little (relevance 0.2), and links from memories that were not recalled add nothing. Recalled memories keep their places, and the memory cap and token budget still apply. This applies in the balanced, broad and story styles. A memory reached only through a link, with no match of its own, is no longer recalled, even at a threshold of 0. A saved `custom` graph weight now turns linked recall on or off and no longer scales a score, and the Memory Settings help text says so.

## 1.4.29 — 2026-10-12

- Clean up how Long-Term Memory behaves around damaged or old data, with no change to recall scoring or extraction. Delete all data now also removes the vault copies that identity and fork repairs keep, and those copies are limited to the newest three. Extraction no longer stops for good at 10,000 rejected suggestions: the least recently seen ones make room and saved identity decisions are kept. A malformed `usage.json` or injection receipt no longer blocks activation, and one note with an unknown field no longer stops recall of the others; writes still refuse to run over a vault they cannot fully read. An out-of-date recall index is rebuilt in place instead of leaving a full copy in quarantine. Identity and fork repairs now redirect rejected suggestions to the surviving memory, as renaming a memory already did.

## 1.4.28 — 2026-10-12

- Finish the Memory Settings → Debug details pane. Each event row shows how long ago it last logged, Result reads as counts (for example "17 candidates found → 9 kept → 9 changes" or "148 indexed → 131 usable in this chat → 2 added"), recall candidates are flat rows with a score bar marking the minimum relevance and a reason that names the limit that applied, a recall that added nothing says why, recall settings read as labelled terms, and What happened lists one sentence per step with its offset from the start. Durations over a second read in seconds or minutes, and a note says what Copy JSON includes.

## 1.4.27 — 2026-10-12

- Make the open event visible in Memory Settings → Debug. The selected row keeps a background and accent bar wherever the pointer is, the active filter chip reads pressed, and muted row text stays readable on hovered and selected rows. Rows now show the outcome ("7 of 12 kept", "1 added · 6 not added", "1 saved · 1 skipped") instead of repeating their title, and a failed row keeps its error. A compile-evidence warning says how many candidates failed checks. Result counts use the right singular and read "kept"; applied changes show saved and skipped counts rather than raw IDs, and a failed apply reports none; the Details heading appears only when it has content and recall counts are no longer repeated there. The health line drops "Log size unavailable", the Vault "Open debug log" link has a 44 px target, and the recall-failed message names Memory Settings → Debug.

## 1.4.26 — 2026-10-12

- Ask the embedding model for a query embedding when recall searches the vault, instead of treating the search text like an indexed memory. On Engines that pass the input type through, models that distinguish the two, such as multilingual E5 and nomic-embed-text, apply their query prefix to the search. No reindex is needed, because stored vectors were already document embeddings.

## 1.4.25 — 2026-10-11

- Show which embedding source Long-Term Memory uses. The semantic search health line now names the source (for example "Built-in local MiniLM"), says when the saved vectors were built with a different source and will be re-embedded on the next recall or reindex, and no longer reports semantic search as available after the source changed. Memory Settings explains that the Extraction connection only drives extraction, and the vault health panel explains which connection drives recall embeddings, that the built-in model is English-only, and to use a multilingual embedding model for Korean, Japanese, Chinese or mixed-language vaults.

## 1.4.24 — 2026-10-11

- Refresh the recall index when a connection or agent save changes Long-Term Memory's embedding source. The Engine rebuilds the vault for the new source during the save instead of re-embedding it inside the next chat's recall, and a source that still cannot embed the vault reports failure instead of a false success.

## 1.4.23 — 2026-10-10

- Recall Korean memories that use short words or particles. Two-syllable Korean nouns such as `반지`, `서래` or `선물` are no longer dropped from keyword extraction, a query written with a particle (`반지를`) now matches the stored noun (`반지`) in both the keyword and lexical lanes, and a compound written with or without a space (`그림 선물` and `그림선물`) matches either way. Existing vaults rebuild their recall indexes once after the update.

## 1.4.22 — 2026-10-10

- Resolve Korean character names written with a particle. A Hangul name followed directly by a whole particle such as `은`, `가`, `를`, `에게` or `한테` now counts as present in the source, a returned name with a trailing particle binds to the known name before the particle, and a 2-syllable name that is the tail of a known 3-syllable name goes to Review Queue instead of becoming a separate character.

## 1.4.21 — 2026-10-09

- Keep extraction results that should be kept. An explicitly empty `subjectKeys` array now behaves like an omitted field instead of falling back to name matching, and a relationship change whose dimension deltas are all zero is no longer treated as a change. A nameless candidate can also borrow the identity a named sibling in the same batch resolved for the same subjectId, so it lands on the right memory instead of being rejected; borrowed identities stay in Review Queue.

## 1.4.20 — 2026-10-09

- Polish the Debug controls: unsaved cues and inline save beside Record recall explanations, pending spinners with focus held on the action, clearer full-log export with an honest privacy warning, and a compact health line. Localize count, weight and action labels, pluralize scanned-message wording, space metadata consistently, and report timeline steps with their own Started/Succeeded/Warning/Failed/Skipped wording. Confirm that clearing the log removes every chat's debug events without touching memories or settings.

## 1.4.19 — 2026-10-09

- Show extraction results and grouped candidates not kept, recall candidates added or not added with their recorded reasons and settings, and skipped apply changes in Debug. Explain recorded problems with guidance, and link pending extraction drafts to Review Queue without duplicating recovery actions.

## 1.4.18 — 2026-10-08

- Open the Memory Vault and switch back to it quickly in large libraries. The place pickers worked out which chats, branches, characters and personas have memories by comparing every place with every memory on each redraw; they now look places up in an index built once, so a library of about 800 places and 180 memories redraws in milliseconds instead of most of a second.

## 1.4.17 — 2026-10-08

- Make `/search` resolve the scoped chat's recall settings and prompt budget like generation, while preserving explicit request overrides.
- Show fused rank beside relevance in Debug and remove unused cooldown behavior.

## 1.4.16 — 2026-10-08 [highlight]

- Stop one everyday word from deciding recall alone. A single exact keyword counts for half the keyword lane unless the chat uses it as a name; two distinct keywords or a phrase still count in full.
- Make BM25 count on real chat windows: normalize against the query's eight highest-idf indexed terms instead of every term, so narration padding no longer drives a matching memory toward zero.
- Choose the bounded fuzzy keyword catalog by query overlap, not alphabetically, so a keyword past the first 512 in a vault can still match.
- Rescale the recall presets by 0.7 and retune balanced so the default 0.35 threshold keeps the previous 0.5 selection. A saved threshold above 0.4 now reads as 0.4; re-check custom weights.

## 1.4.15 — 2026-10-08

- Rename the Vault memory's "View all activity" link to "Open debug log" and open the Debug tab filtered to that memory, with no operation selected.
- Match whole operations against explicit memory-id references in the loaded debug events (extraction source and produced target notes, recall selected/rejected candidates), composing with search and the existing chips. The filter is clearable and states that apply operations log change IDs, not memory IDs, so some are not shown.

## 1.4.14 — 2026-10-07

- Rebuild the Debug tab as a two-pane workspace: an event navigator with search and counted All / Problems / Recall / Extraction chips, plus a details pane for the selected operation. Raw records move behind Copy JSON; the response snippet is no longer shown on screen.
- Record every recall as an ordinary history row that names its source chat. Selected and rejected memory names continue to open the Vault memory they belong to.
- Show each operation's status as an icon with hidden text, keep steps that share an operation in one timeline, and group rows under Today / Earlier.

## 1.4.13 — 2026-10-07

- Put every recall lane on one comparable 0-1 scale. BM25 is now scaled against a reference document that contains each query term once at average length, instead of saturating near 1, so raising the score threshold removes progressively weaker memories in every style instead of dropping from many to almost none. Keyword matches use the best match on a chunk and count for less when a keyword is shared by much of what the chat can recall, and the graph lane's half-weight ceiling is now documented.
- Retune the recall presets on that scale. Each style's strongest lane now carries full weight, so a threshold filters the same strength of match in every style, and recall defaults to 12 memories at a score threshold of 0.35. A threshold saved under the old scale (for example 0.25) now means something different, so re-check it after updating.
- Remove the per-mode recall style defaults, which never applied because resolved global settings always carry a style.

## 1.4.12 — 2026-10-07

- Filter the Debug tab by whole operation on the client. A phase or "Errors only" filter no longer queries a subset of events, so a truncated extraction cannot read "Completed" and a partial import cannot flip to "Failed".
- Replace only whole-token memory ids in debug text. An id that is only a prefix of another id (for example `character_mara_missing`) is no longer rewritten as `Mara Quill_missing`.
- Note when the Debug tab shows only the newest 200 events and offer "Show up to 1,000".
- Keep the "Latest recall workflow" on the newest retrieval-phase explanation.
- Read "No completion recorded" instead of "Running" when a started run has no completion after an hour.
- Resolve Debug tab memory titles for the ids on screen with `requestNotesByIds` instead of downloading the whole vault, and stop refetching the lookup on window focus.
- Render Technical details JSON only while its section is open.
- Clear a stale export or clear error when Refresh succeeds.

## 1.4.11 — 2026-10-07

- Stop losing selected memories while building the recall prompt. The budget counted only chunk text, so the framing and preamble pushed the assembled prompt past the limit and the serializer dropped its last chunks without reconsidering the smaller ones it had skipped; a high-scoring memory could be dropped while one that fit was left out. The fixed prompt overhead is now reserved in the recall budget, and a chunk that no longer fits is skipped so later chunks that still fit are kept.

## 1.4.10 — 2026-10-07

- Count only in-scope memories toward the recall caps. Keyword, tag and note buckets were truncated to 128 entries before the chat's scope, status and mode filter ran, so 128+ out-of-scope chunks sharing a popular keyword or `#tag` could crowd an in-scope memory out of the exact keyword hit, the direct hit, and the graph seeds those hits produce. The fuzzy keyword scan had the same flaw at 512 vault-wide keywords, which could leave a late-alphabet keyword unmatchable; both caps now count only what the current chat may recall.

## 1.4.9 — 2026-10-07

- Let lane weights and rank fusion decide recall order again. An unbounded BM25 raw score was added as a bonus on top of the fused score, which let a deep lexical hit outrank the best semantic hit of a higher-weighted lane; fusion now uses only the bounded per-lane score.
- Give keyword matches an absolute relevance. A partial or fuzzy keyword match used to be normalized against the best hit of the same query, so a weak match could reach full keyword relevance; it is now measured against the exact-phrase ceiling. Fuzzy keyword matches also require whole-token or word-boundary containment, so a keyword like "king" no longer triggers on "looking".

## 1.4.8 — 2026-10-07

- Ignore an invalid saved recall setting instead of letting it break settings, recall, and search. A null recall weight or an unknown recall style saved by another build used to make every settings read throw until settings.json was edited by hand. Both now fall back to the defaults, and the invalid value is no longer written back.

## 1.4.7 — 2026-10-06

- Make Sources re-extract use the availability modes currently selected instead of the ones saved earlier on the source, and save them on the source like a fresh import does. "Retry failed" still repeats the original attempt, and now says which modes it will use. Each import result shows the extraction mode it imports as, plus every availability mode, instead of only the first availability mode.

## 1.4.6 — 2026-10-06

- Stop a newly met minor character from failing the whole import when Conversation or Game is selected alongside Roleplay. Local character memories are available only in Roleplay, so such a memory is now restricted to Roleplay with a warning; when Roleplay is not selected it is skipped with an explanation. The other memories from the same source are still proposed.

## 1.4.5 — 2026-10-05

- Stop a short or partial name for a known character or persona from creating a duplicate local character memory. A first-name form with no explicit alias now waits in review for an explicit identity choice instead of being bound by first name alone or forking a new identity; when more than one trusted character shares the name, the ambiguous candidates are never merged. Once the choice is made it is saved and reused, and relationship memories resolve both participants with the same subjects as their character memories.
- Review Queue offers bind-existing, different-character, and skip choices for each participant. Decisions are remembered within the chat or group and included in backups. Saved decisions are listed per source; deleting one undoes it, so the next extraction asks again. Recovered content becomes a pending draft without renaming existing memories, replacing other pending proposals, or applying changes automatically.

## 1.4.4 — 2026-10-04

- Complete recall explanations. Each recorded recall now states the parameters that actually applied (mode, resolved eligibility, character targeting, and how many recent messages were scanned), a snapshot of the index that served it (how it was obtained — loaded, upgraded, or rebuilt; indexed, eligible, and embedded chunk counts; and when it was built), and a semantic outcome that tells disabled, unavailable, incompatible, no-matches, and contributed apart. The Activity recall workflow shows a concise explanation of those facts — the effective parameters, the index snapshot including its build time and embedded count, and the semantic outcome — and labels the rejected list as bounded: recorded rejected candidates up to the cap, not the full set.

## 1.4.3 — 2026-10-03

- Correlate recall selection with the confirmed injection through one attempt id, and record the outcomes the package actually observes: completed, skipped with a reason, cancelled, or failed. The last-injection panel now distinguishes a cancelled, failed, skipped, or completed-but-unconfirmed recall from one that never ran, instead of collapsing them all into "no recall recorded". Host-side non-invocation stays unknown.

## 1.4.2 — 2026-10-03

- Make the debug activity toggle honest: it now says it records recall explanations, notes that a chat override or host debug mode can also turn them on, states that extraction, draft, and apply activity is always recorded separately, and notes that the setting takes effect after saving settings.

## 1.3.41 — 2026-10-03

- Make extraction debug reporting trustworthy: show estimated input tokens and provider-reported usage distinctly, surface the failing step and warnings in collapsed activity entries, flag truncated model responses, and keep preflight failures when context metadata is missing.
- Stop showing a duration for activity entries that recorded no timing.

## 1.3.40 — 2026-10-03

- Recall activity now reports the memories that were actually injected and their token use, and separates the fused rank score from the weighted-lane threshold in each candidate's details. When the prompt budget drops a selected memory, it now appears as a bounded prompt-budget rejection instead of being hidden behind the ranking rejections. The threshold help text now states that the value filters on the strongest weighted lane score, not the fused rank score.

## 1.3.39 — 2026-10-02 [highlight]

- In a group chat, a targeted responder now recalls only memories scoped to that character. Global, chat-only, persona-only, mixed-character, and other characters' shared-chat memories are no longer injected into a single responder's prompt; a non-targeted or single-character recall keeps its existing chat-wide behavior.

## 1.3.38 — 2026-10-02

- Rebuild the recall index during a settings save when a stop-word or "filter generated" change alters what it contains, and report the save as saved-but-index-failed instead of a plain success when that rebuild fails. A recall queued behind that save no longer republishes an index built with the old stop words, and extraction edits made while the rebuild is in flight stay unsaved instead of being discarded.

## 1.3.37 — 2026-10-02

- The description now says what it does in plain words.

## 1.3.36 — 2026-10-02

- Drop the cached vault scan as official maintenance quarantines a malformed note, so full reads and recall stop serving the removed note's id and text without a package restart.
- Add a private runtime vault-mutation boundary that keeps the vault lock across a trusted host publication and its rollback and resets the package initialization and snapshot caches on both paths.

## 1.3.35 — 2026-10-02

- Check recall-index freshness and rebuild it under the vault lock so two concurrent stale recalls rebuild once instead of twice. Forward recall cancellation into rebuild, semantic-upgrade embedding, and caller-supplied index recall, so a timed-out recall stops instead of holding the vault lock, ranking an abandoned index, or publishing a cancelled dispatch receipt.

## 1.3.34 — 2026-09-30 [highlight]

- Stop Long-Term Memory from failing to activate when the vault contains a note that no longer passes validation. The invalid note is skipped by the note index and still surfaces as a vault read error, so the package no longer rolls back to an old version.

## 1.3.33 — 2026-09-29

- Offer the planted_in and paid_off_in timeline link relations during extraction, so foreshadowing and payoff links between events are captured instead of being treated as invalid.

## 1.3.32 — 2026-09-29

- Keep timeline events extracted from flat summaries without recognized headings instead of dropping them as invalid, so a valid event and any memory that links to it survive normalization.
- Stop the structured backfill from adding character memory units the provider already returned for the same source, and stop text under an unrecognized structured heading from falling into the previous section.

## 1.3.31 — 2026-09-28

- Keep character facts whose wording looks event-shaped for review instead of deleting them, so durable abilities, roles, and possessions phrased in past-tense narrative are not lost before a human decides.
- Block low-risk auto-apply when that review warning is present, including when the warning falls outside the retained diagnostic list.

## 1.3.30 — 2026-09-28

- Add a second optional place selector to the Memory Vault. When two places are selected they combine with AND, so the list and bulk selection show only memories available in both; clearing the second place restores the normal single-place view.

## 1.3.29 — 2026-09-27

- Align the bulk Change Availability workbench with the single-memory Memory Availability editor: same Available in heading and pills, collapsible place picker, and clearer chat-mode eligibility versus place-scope copy. Add/Remove still drives incremental `enableModes` / `disableModes` and `addScope` / `removeScope`.

## 1.3.28 — 2026-09-27

- Keep the Sources navigation tab labeled Sources while a source task runs or reports its result; show import, refresh, re-extract, cancelled, failed, and completed state as a separate status indicator instead of replacing the destination name.

## 1.3.27 — 2026-09-27

- Use All / Chats / Branches / Characters / Personas tabs in the Sources "Find sources in" picker so it matches Memory Vault and availability scope pickers.
- Collapse the Sources "Make memories available in" destination search, tab rail, and result list under a summary that shows the current destination, matching the Memory Vault picker.
- Show one spinner and one source count while a source task runs instead of a duplicated loader and a repeated count.

## 1.3.26 — 2026-09-27

- Render the Memory Vault unsaved-changes and rename-details dialogs as small centred cards again; both used a width class the Engine never emits, so they stretched across the screen.

## 1.3.24 — 2026-09-27

- Reconcile extracted candidates against notes committed after the extraction snapshot, so importing several sources at once (or two imports running at the same time) reuses the first memory instead of creating a duplicate under a second ID.
- Never revive an archived or resolved memory as a reconciliation target, including when a stale batch projection still shows it active.

## 1.3.23 — 2026-09-27

- Stop sending the whole vault's existing notes to the extraction model: the prompt now carries only the source, and the server matches extracted candidates against existing memories after extraction, so prompt size no longer grows with the vault.
- Remove the now-unused existing-note prompt-token setting from Memory Settings; stale saved values are discarded on load instead of blocking the settings.

## 1.3.22 — 2026-09-26

- Reuse an existing memory when an extracted candidate names the same subject as a note already in the vault, instead of creating a second note under a different ID.
- Leave a candidate unattached and require review when it plausibly matches more than one existing note, so an ambiguous duplicate is never created or applied automatically.

## 1.3.21 — 2026-09-26

- Filter more common filler, modal, and discourse words from keyword extraction and recall matching, and normalize curly apostrophes so contractions such as `I’m` are recognized as stop words.
- Add a Memory Settings stop-word list and a default-on toggle that keeps listed words out of generated keywords; listed words also cannot trigger recall, and stored or manual keywords are never rewritten or removed.

## 1.3.20 — 2026-09-25

- Show spinning import progress only on source rows included in the running task; keep other import icons visible and disabled until it finishes.

## 1.3.19 — 2026-09-24

- Keep distinct trusted characters and relationship pairs on separate memory targets, preserve resolved target identities through normalization, and bound provider-generated event IDs after server naming.

## 1.3.18 — 2026-09-24

- Surface conflicting legacy ID/title and duplicate subject notes during extraction instead of selecting one automatically; leave identity merges to the existing explicit preview and confirmation flow. Block ambiguous link application until the draft's link is explicitly edited to a scoped candidate.

## 1.3.17 — 2026-09-24

- Record bounded diagnostics for invalid recovery candidate subject IDs when draft validation fails, without logging candidate memory text.

## 1.3.16 — 2026-09-23

- Stop automatically binding short names and fuzzy spelling variants to characters; keep those matches reviewable instead of assigning a subject without evidence. A reviewed subject-bound alias choice can rename the existing canonical character note to the chosen alias.

## 1.3.15 — 2026-09-23

- Normalize rejected recovery candidate subject IDs before validation and storage so mixed-case names remain available for review without changing canonical identity checks.

## 1.3.14 — 2026-09-23

- Keep current-chat source destinations exclusive to that chat, including chats in a group. Explicit persona, character, and group destinations remain shared across their matching chats.
- Fork new chat-only evidence instead of adding it to a previously broader memory.

## 1.3.13 — 2026-09-22

- Stop imported source notes from forking short, first-name, and full-name variants of one character into separate local memories, and keep a roster character's full name from being dropped as ambiguous when its variants appear in the source.
- Keep genuinely ambiguous names failing closed against the trusted identities that compete for them.

## 1.3.12 — 2026-09-22

- Compare extraction candidates against the canonical scoped target notes even when ranked retrieval did not return them, so equivalent memories under abbreviated or full-name subject variants deduplicate instead of forking repeated notes, while distinct subjects, scopes, sections, and genuinely additive facts remain separate.

## 1.3.11 — 2026-09-22

- Canonicalize character name variants during extraction so short names, first-name-only forms, and minor spelling variations resolve to one trusted identity instead of forking duplicate memories, while shared or ambiguous names keep failing closed with the competing identities listed.

## 1.3.10 — 2026-09-21

- Read and parse each vault note once per fresh storage state, shared by scope targets, note lists, paged reads, and helper callers instead of rescanning the whole vault for every request.
- Drop the shared snapshot on mutations, backups, restores, and repairs so updated memories stay immediately visible.

## 1.3.9 — 2026-09-21

- Collapsed identical chat summaries shared across branch chat records into one ready-to-import Sources preview row, while preserving conflicting same-ID summaries, distinct summaries, and branch-specific import provenance.

## 1.3.8 — 2026-09-21

- Resolve character and relationship extraction candidates by trusted subject keys before matching names, while preserving rejection of invalid keys and ambiguous keyless identities.
- Reconcile structured-summary backfill with batch-established subject keys, keep same-name local characters isolated to their own chat family, and map short participant names to their established full-name identity instead of forking duplicate character or relationship notes.

## 1.3.7 — 2026-09-20

- Added review-only warnings for suspicious resolved-thread creates and strict event identifiers, plus backed-up preview/apply maintenance for divergent thread and world notes.
- Repaired fork review scope, provenance, stale-preview, conflict, and rollback guardrails.
- Corrected resolved-thread diagnostics and character-alias validation.

## 1.3.6 — 2026-09-20

- Preserved actionable extraction error codes and retryability, and reused one deterministic vault snapshot for Game Mode batch imports.
- Classified permanent provider quota failures as non-retryable and kept deterministic snapshot failures within their batch results.

## 1.3.5 — 2026-09-20

- Recover complete memory candidates from token-limited output without marking incomplete extractions current.
- Surface recovered output as an incomplete, retryable draft and bound rejection diagnostics for review.
- Retain candidates within the processing limit and report overflow instead of rejecting the entire response.
- Generate memory IDs and source hashes on the server, and default omitted evidence from the trusted source note.

## 1.3.4 — 2026-09-18

- Kept a source note's extraction context unbound until its extraction succeeds, so a failed or cancelled preparation no longer rewrites the source note.
- Rejected concurrent source-context changes again at the final commit, so a late writer cannot be overwritten after extraction validation.
- Marked extractions whose only non-kept candidates were duplicates as current, so re-running them no longer churns.
- Kept error-diagnostic extractions from being marked current, including direct Game Mode preparation with requested context bound to draft and persistence metadata.

## 1.3.3 — 2026-09-18

- Kept static character and world facts static when their wording contains incidental narrative verbs, and stopped rejecting character facts that establish lasting status or affiliation.

## 1.3.2 — 2026-09-18

- Preserved all structured relationship participants and reused local identities when names arrive in short-name-first order.

## 1.3.1 — 2026-09-17

- Fixed duplicate and conflicting source ID handling during source import.
- Fixed updateNote call signature in source extraction.
- Removed undeclared and unused batch extraction scope argument in import interop.

## 1.3.0 — 2026-09-13

- Load additional pages of chat summaries, characters, and lorebook sources without losing filters, selections, or import status.
- Keep retention cleanup recoverable when activity-index pruning fails.

## 1.2.27 - 2026-09-12

- Displayed and searched renamed chat branches consistently in Sources and imported summary evidence.

## 1.2.26 - 2026-09-10

- Added persistent chat-mode availability selection to Sources for memory imports.

## 1.2.25 - 2026-09-10

- Added a confirmed discard action for invalidated drafts, removing old proposals without changing saved memories.

## 1.2.24 - 2026-09-09 [highlight]

- Kept drafts with missing source notes visibly blocked without preventing review of other sources.
- Showed context-loading error details alongside Retry and kept orphaned rejected suggestions accessible.

## 1.2.23 — 2026-09-06 [highlight]

- Restored responsive Memory Vault and Sources loading by deferring local-character discovery.
- Reused one aggregate local-character catalog and kept its loading and retry state visible.

## 1.2.22 — 2026-09-06

- Kept user-selected source targets valid while isolating parent chat context transitions.
- Prevented stale source previews and details from rendering during scope changes.

## 1.2.21 — 2026-09-05

- Reduced redundant vault scans across Review Queue, Memory Vault, and Sources loading.
- Preserved local-character scope targets while reusing the existing note snapshot.

## 1.2.20 — 2026-09-04

- Added conversation-family-scoped Roleplay local-character memories and reviewable first-use mutations.
- Kept Game Mode dynamic NPC metadata out of Long-Term Memory subjects and targets.

## 1.2.19 — 2026-09-04

- Bound the Sources destination panel and restored page scrolling when its list is hovered.
- Restricted Already imported counts and rows to the selected source scope.
