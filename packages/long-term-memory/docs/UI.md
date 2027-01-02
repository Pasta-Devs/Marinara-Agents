# Long-Term Memory UI

This is the client behavior map. Use it for changes to screens, navigation,
loading, editing, review, onboarding, or chat settings. Use `DESIGN.md` for
visual and accessibility rules, and `ARCHITECTURE.md` for server and data flow.

## Surface Map

`LongTermMemoryDetail.tsx` owns the capability shell, destination changes,
the activation chip, vault-health feedback, recovery handoffs, and dirty navigation
guards; `Onboarding.tsx` owns setup. The shell's five destinations and
the separate Chat settings entry:

| Surface         | Owner                          | User task                                                                                                                                                                        |
| --------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memories        | `vault/MemoryVault.tsx`        | Browse, search, filter, edit, link, archive, restore, and manage memory availability.                                                                                            |
| Review          | `review/ReviewQueue.tsx`       | Inspect evidence, edit or preflight suggestions, then add them to memory or discard them.                                                                                        |
| Sources         | `sources/SourcesWorkspace.tsx` | Select source and destination scopes; import, refresh, re-extract, cancel, and inspect source results.                                                                           |
| Activity        | `settings/ActivityPage.tsx`    | Read what memory did and why; the "Record recall explanations" switch sits under it and saves on its own.                                                                        |
| Memory settings | `settings/MemorySettings.tsx`  | Configure recall and extraction, and try the settings on a message before saving; Troubleshooting holds setup and the tour again and delete all data.                            |
| Chat settings   | `ChatSettings.tsx`             | Set per-chat recall style, token budget and how memories from the chat get in; see what background import did today and what waits for review; inspect what the last reply used. |

Each screen lives in its own folder (`vault/`, `review/`, `sources/`, `settings/`)
with the components cut out of it; modules shared across screens stay at the
feature root.

`LongTermMemoryNavigation.tsx` owns the five destination buttons (Vault, Review, Sources, Activity, Settings) and their
memory, review, and source-task status badges. `settings/ActivityPage.tsx` is the Activity destination: it owns the record switch
(`PUT /settings` `{ longTermMemoryDebug }`, saved at once, locked while pending, a toast on failure), which
`settings/ActivityView.tsx` shows under the log, and as "Turn on" above the list while recording is off. The Vault's "View activity" opens it filtered to that memory, the chat drawer's "Open in
Activity" (an "activity" open request carrying the recall attempt id, only when Chat settings can open the Agent) opens it
with that recall selected. Its "Open Recall settings" button opens Settings on the Recall tab, and "Try again with
current settings" on a reply does the same with the reply's chat and message handed over (`LtmTryRequest`), so the
trying itself happens in Settings.

## Navigation Contract

The shell keeps destination state in `LongTermMemoryDetail`. Destination
changes first resolve unsaved work:

```text
clean surface -> destination changes
dirty surface -> save / discard / stay decision -> destination changes or remains
```

Opening a memory, review item, source target, activity view, or the Agents
panel uses the same guard. The in-page dialog names the destination ("Save your
changes before opening X, or discard them."); the `confirm()` fallback uses the
same nouns and the "Discard and continue" verb. A successful navigation clears
the relevant stale selection and closes transient menus. Save and discard decisions restore focus
to the control that initiated navigation.

Help and hints: a consequence of a control (cost, what it overrides, what it
cannot undo) shows as a visible one-line hint at the control, not only inside an
info popover. A popover keeps at most one background sentence. A hover or focus
popover never takes pointer events, so it cannot swallow the next click; a
pinned popover closes on an outside press or Escape (focus returns to its
trigger) and has no focus trap.

Setup is a dialog of four beats with Mari: Hello (turn memory on for the open
chat, leave it off, or pick a chat later), How (the three Memories from chats
choices as single-choice cards with an "After a reply" sample; the shown choice
is preselected and Next saves it), Head start ("Read my recent chats" reads
Chat summaries: the open chat's into that chat, or the newest ten with no chat
open; "Start fresh" skips it) and Done (a recap with a Change button per beat,
"Turn on" when the chat is still off, "Open the Vault", "Review them now"
when drafts wait, and "Show me around" until the tour has been finished or ended). Mari's lines appear one at a time (all at once under reduced
motion or after "Show all"); the answers show after the last line. Each tap
saves at once. The beat is kept in local storage (the old guide's key: its
`complete` reads as done and its `step:N` restarts at Hello), so closing with
Later and reopening resumes at that beat; reaching Done records done, and a
finished setup opened again never writes an earlier beat. Setup never opens on
its own. It opens from the empty Vault's "Set up memory" (or "Resume setup"
with ticks for the answered beats), which replaces the New memory button until
setup is done ("Create manually" stays in the Add menu); from the chat drawer's
"Off · Set up" chip, shown while the chat's memory is off and setup is not done;
and from "Run setup again", in the header's Help menu and in Memory settings'
Troubleshooting, at any time.

The tour is nine optional stops with Mari: Welcome, the Vault, Sources, Review,
Linked memories (the Vault's Graph), reading in the background, In the chat,
Activity and Settings for every chat. Linked memories presses the Vault's Graph
button itself and rings the graph; leaving the stop presses List again, and a
Vault already on Graph is left alone. Each stop opens its tab, scrolls its
control into view and rings it with a cut-out in a 50% scrim, so the control
stays at full strength; a stop whose control is not on screen centres the bubble with no ring. With no
memories in the place the Vault shows (sources do not count), Linked memories draws six made-up memories (tagged
"Example" in the filter row, `data-ltm-graph-example`, never saved; their cards
open nothing in the editor) and the bubble says it is an example. The reading stop rings
the header reading chip: while an extraction runs the page shows "Reading the
last reply…" with the 40px `archive-working-mini` icon beside the activation chip
(`data-ltm-reading-chip`, read from the debug log's `extract_source_note`
events, polled every 4 seconds; any running source-note extraction counts, not only this chat's, and a run
older than 10 minutes is treated as crashed), and when Mari is idle the stop shows the same chip
as a preview for its duration. The bubble holds the stop's archivist picture, "Stop N of 9", one
line, dots, End tour, Back and Next (Finish on the last stop); under 640px of
window it docks to the bottom and uses the 64x96 strip. In the chat cannot open
the chat, so the bubble itself shows the open chat's Long-Term Memory card
(without the buttons that would leave the tour) when memory is on for that chat,
and says where to look when it is off. Esc,
End tour and Finish end it and record it as done; focus stays in the bubble (Tab
wraps, the arrow keys step) and returns to Help afterwards.
Mari's pictures are 4-frame strips and `onboarding/Sprite.tsx` holds every motion
rule. The idle, working, Vault-browse, graph-model, activity-log,
reading-tape and head-start strips loop endlessly (`data-ltm-sprite-motion="loop"`, 3.2s a turn, 0.8s while
working); the hello, filed, fresh, welcome, sources, stamp, in-chat and settings
strips play once and hold their last frame (`"once"`, 2.4s). A sprite given a
`frame` prop is a still and has no motion attribute; one without it animates (the How beat's
mode picture always gets a frame, so it never does). Under
`prefers-reduced-motion` nothing animates: a loop holds its first frame (the
graph-model and activity-log loops their third), a play-once strip its last. `data-ltm-setup-sprite-frame`
carries that held frame. The setup and tour sprites are keyed so a play-once strip
plays again on each beat or stop.
Starting the tour with unsaved changes first leaves for the Vault, which asks
whether to keep or discard them; staying cancels the tour.
The tour starts from setup's Done beat, from Help's "Take the tour" and from
Troubleshooting's "Take the tour"; the Help button opens a two-item menu (Take the
tour, Run setup again) that Esc or a click outside closes.

## Responsive Contract

`LtmWorkspace` uses container width, not viewport width:

| Container width | Workspace                                                                              |
| --------------- | -------------------------------------------------------------------------------------- |
| `<48rem`        | One pane at a time with a pane tab rail.                                               |
| `>=48rem`       | Navigator and workbench are visible; pane tabs are hidden.                             |
| `>=72rem`       | The same two panes; the workbench has room for a detail column beside the open record. |

The Vault's Memory info is that detail column. Below `72rem` it opens above the memory's text, under its name. It is
never a pane or a tab of its own, so opening it never takes the memory away.

Pane state belongs to each destination. Pane tabs are the Engine's `Tabs`, which
use `ArrowLeft`, `ArrowRight`, `Home`, and `End` and move focus to the selected
pane control. Disabled panes are excluded from the tab sequence. The destination rail becomes
the mobile bottom navigation; reduced-motion behavior is defined in `DESIGN.md`.

Layout inside a destination also follows container width, so a narrow panel on
a wide window gets the phone layout. Below `48rem` of workspace, Vault and Sources
row actions collapse into a menu and the Review bulk bar and an open lorebook's Import bar stick
while rows scroll; from `48rem` they sit in the flow. Sources measures its own
column for this and has no pane switcher at any width. Review has no pane switcher either: below `48rem` it shows the
list or what was opened from it, and "All suggestions" goes back. Review also widens its fields and padding from
`40rem`, and from `72rem` Details sits in a column beside the suggestion (below that it is a block under the title).
The Sources scope row stacks until
its destination container reaches `40rem`. Vault note title and status share a
row from a `28rem` workbench, and the Vault list scrolls on its own from `48rem`. The Sources list pane takes the Vault list's width and height cap from the same constants (`ltmListColumn`, `ltmBoundedListCss` in `LtmWorkspace.tsx`), so a long list scrolls inside the pane in both.
Memory settings measures its own container (`ltm-memory-settings`): the tabs, the Try button and Save fill the
row below `36rem`, where each Agent's switches also carry their label; a setting's name and control sit side by side
from `48rem`; and from `72rem` the open Try panel stays in view beside the form. Each group of settings is a titled box
(`ltmBoxCss`): its name and one line about it on the title bar, then a row per setting. Activity shows its list beside the open event from a `44rem` container (narrower, the event covers the list and
"All events" goes back); from `69rem` an event's open Details sit in a column beside it. The header's add action drops
its label, and the Vault health pill hides, below `48rem` of the detail surface;
the health pill's detail text appears from `40rem`. The pill shows only when
something needs fixing (never for a vault that is not built yet). Below `48rem` the
header tightens its gaps and padding; below `22.5rem` it also hides the icon tile.
"Add memories" stays in the header on every tab. "No chat open" is a small chip
in the header beside it (`data-ltm-activation="no-chat"`), in both header modes; below
`48rem` it is the icon alone, named by its `aria-label` and `title`. With
a chat open the activation chip sits in the content row beside the tabs: "Recalling in
{chat}" with "Turn off", or "Not recalling in {chat}" with a primary "Turn on". The
desktop tabs show an icon, the name and, for Memories and Review, the count in
an accent pill; the Engine's tab rule drops the icons while the detail container is
between `56rem` and `96rem` wide, so the tabs stay on one row. Memories, Review and Activity open with
their heading and one subtitle line (`data-ltm-tab-subtitle`), the same words as the tab's `title`: "Saved memories",
"Proposals waiting for your OK" and "What memory did and why". Sources has a heading and no subtitle, and Memory
Settings has its reassurance line there instead. Choosing another tab starts it at the top of the page. The reindex notices are one slim line with a
Reindex now button and no (i). At phone width the tabs become a five-column bottom bar
(Memories, Review, Sources, Activity, Settings, with counts) and a running Sources task adds a one-line status
above it. Setup's pictures are 128x192 frames of the archivist strips, drawn at
1x so the pixel art stays sharp. The detail header's
icon shrinks and the content padding drops to `1rem` below `48rem` of the detail
container, not of the window. Buttons, fields and
tab rows share one height, `--ltm-control` (`ltmControlCss` in `LtmWorkspace.tsx`): `2.75rem` wherever there is a touch
screen or the window is under `48rem`, `2.25rem` in a wide window with only a mouse. The Engine's joined tab rows never go
under their own `2.5rem`, and the destination tabs keep `2.75rem`. Chat settings keeps the host drawer's own control sizes as named
exceptions: its three dropdowns and the number fields (`compactInputClass`,
`min-h-9`) match the drawer's neighbouring fields, and the compact Retry
(`min-h-7`) matches its action floor. The Vault and activity log lists cap at the window height minus `12rem`
(`dvh`, with a `vh` fallback and a `10rem` floor), so a zoomed or short window
scrolls the list instead of the page.

## Workflow Contracts

### Memories (the Memory Vault)

The header holds the page's name ("Memories") and count, then on the right List / Graph / Timeline (`JoinedSwitch`), New
memory and the "⋯" menu. The line under it
(`data-ltm-browser-controls`) holds the search, which all three views use, and, for the List, Filters and Source notes. The list
and the open memory share one frame below that.

The navigator resolves scope targets before loading notes. Search, status,
source-only, and sort filters apply to the visible note list; clearing filters
does not change the selected scope. Each type group renders at most 100 rows;
Show more adds the next 100 and moves focus to the first row it added. Group
counts, the shown total, and search still cover every memory, Select visible
covers every one that is not archived, and a new search, filter, sort, or place starts again at 100 rows. The
navigator leads with the place and Select. The Show and Sort selects, a second
place and the available-modes filter sit under a "Filters" disclosure (a button with
`aria-expanded` and `aria-controls="ltm-vault-filters"`, panel `data-ltm-refine-panel`,
`ListFilter` icon) that is closed until it is pressed. It is the same `FiltersButton` on Sources and Activity. The button counts what is set ("Filters · 2 on"), its tooltip
names it (such as "Archived · Sort: Title"), and Clear filters in the panel removes it.
Archived memories leave their type and sit in one closed Archived group at the end of the list, which Select visible
leaves alone (they can be ticked by hand); choosing one status under Show puts every match back under its type. With memories checked, the bulk rail is Edit selected…, then Archive and
Delete set apart; Edit selected… opens one sheet for status, modes and
availability that previews the outcome per memory and applies as one request.
Under "What Apply will do" a polite summary counts ready, unchanged and blocked
memories; Apply changes the ready ones and skips the rest, which stay selected.
Apply appears in the header and under the list, stays focusable when off
(`aria-disabled`, guarded handler) and names the reason beside it.
Save in the memory header works the same way: it keeps its label and primary
tone, stays focusable while off or running, and a polite status beside it says
Saving or Saved until the next edit. A save whose recall index rebuild is
deferred is a warning ("Saved. Recall will catch up…"), not a danger error,
because the memory is saved.
Every save and availability change of an open memory names the copy its edits started from
(`expectedVersion` and `expectedUpdatedAt`, since a restore can bring back another copy with the same version). The server refuses it with 409 `ltm_note_version_conflict` when the memory changed since. The
editor then loads the newer copy and puts the unsaved edits on top of it (`vault/rebase-edits.ts`): parts only one side
changed merge, a newer status wins, and text both sides rewrote keeps the user's version. The alert says the edits are
still there, names any newer text the next Save would replace, and gives the status when it is not the one the user had
picked. A choice of places is sent whole, so it is not merged: if the places changed meanwhile, the panel starts again
from the newest ones and says so. Any other change to the
open memory (Tidy, a batch, a story date, a rename) goes through the same merge, and a request that ends after another
memory was opened leaves that one's edits alone.
Back up and Restore (`vault/useVaultBackup.tsx`) sit behind a "⋯" button beside New memory in the Vault header
(`data-ltm-vault-more`, `aria-expanded`); it opens a menu (`ActionMenu`, `data-ltm-vault-more-menu`, on the Engine's `Popover`) over the page, on the side that has room, moves the focus to its first action, and closes when an action is chosen, on
Escape or on a click elsewhere. Each item says in one line what it does. Back up downloads
`long-term-memory-backup.json`; a damaged memory file is left out, and the toast says how many were, or that this could not be checked. Restore opens a panel under the header: Choose backup validates the file and shows the
current and incoming counts (memories, not source notes), then Replace with this backup asks the host "Replace
Long-Term Memory data?". That question names everything replaced (memories, Review suggestions, history and Memory
Settings), the backup's date and memory count, that it cannot be undone, and any unsaved edits that go with it. A restore
replaces the whole vault and the settings, so it drops the open draft and the selection and refetches everything
(Memory settings refills its forms when it opens). Their results are toasts; the Restore preview stays in the panel.
The same menu holds Tidy with AI, Link memories, People and Find story dates (`onboarding/FindStoryDates.tsx`,
`data-ltm-vault-story-dates`). When the place picker shows one chat (a chat with branches counts as one), Tidy with
AI, from this menu or from the Fix panel, checks only the memories whose availability matches that list's place. It
leaves out memories available everywhere and those the list borrows from other branches, and no other filter applies
except "Combine with place": with a second place, as the place or combined with one, Tidy checks only the memories
both places hold, as the list does. Its count line names the chat ("Checks 40 memories in Rika's story.", or both
places joined by AND), and Apply skips a memory outside that list.
When the suggestions sit in more than one availability, each names its own beside the reason (`data-ltm-tidy-place`),
worded as the Vault rows word it. Choose All memories to tidy the whole vault.
Find story dates opens a dialog like Tidy with AI's. It shows the connection it will use
and how many chat pieces are not checked yet (a chat summary counts and is listed as a piece). Start reads one batch. Each row names its piece, then
`date · where from · "quote"`, and each time jump reads `"quote" → +3 weeks → Day 23 · Friday`, with "(implied)" for a
new morning the text implies. Leave out drops a row from the save, and a folded list shows what the checks dropped, with
the reason. Save writes the kept rows, a toast gives the counts, and Check the next batch reads the next batch. Here
and in Tidy with AI that button waits until no suggestion is still ticked or kept, because a new batch replaces the list.
Leave out all (Clear selection in Tidy with AI) stands beside it, so a batch can be skipped in one press.
When the integrity check finds a problem, a warning bar above the memory list reads "N memories need fixing · Fix"
(`vault/useVaultFix.tsx`; N counts the memories the issues name, and a problem with no memory, such as a stale index,
reads "Recall data needs fixing"). A bar raised only because the background reindex had not finished goes away by
itself once it has. Fix opens the Vault maintenance panel under the header: the integrity state, each
issue (a memory's title opens that memory), and the three repair checkboxes (reindex recall data, quarantine malformed
notes, backfill source titles), each with a hint. Run selected maintenance asks the host "Run maintenance?", locks the
Vault while it runs, and then raises each action's result as a toast and keeps focus on the panel's Close button; a failed integrity check shows
"Integrity check could not load" with Retry. A memory's Memory info lists its History (up to 20 changes from the
per-memory events route) with a link to the debug log.
The first type group opens once per place (a group that later sorts above it does not close it); the others start closed (a search opens
them all). A row shows no type chip (the group heading it sits under names the type). Its chip line, shown only when it has
content, holds a status other than Active, the origin chip and where the memory is available as place pills (two,
then a "+N" chip; "Available everywhere", with a globe, when it has no place; the place being viewed gets no chip).
A quiet short age ("2 hr. ago", the Debug list's relative formatter, `data-ltm-row-updated`) ends the preview line under the title, and
its tooltip reads "Updated <date and time>". A Character or Relationship memory gets an "About …" subject line,
dropped when the title already names every subject. The preview is plain text with list markers stripped, and carries
a label ("Keyword", "Subject", "Linked to") only when it shows a search match. The row's Archive (Restore on
an archived memory) and Delete are icon buttons (`data-ltm-note-actions`). With only a mouse they
show while the row is pointed at, holds focus or is open (`ltmRowRevealCss`); with a touch screen they always show. They leave
while memories are being ticked, when the bulk rail does the same work.
The header carries New memory beside the List / Graph / Timeline switch (it opens the list view first; the empty Vault offers Set up memory
in its place until setup is done). "N selected" shows only in
select mode; the Source notes chip names its count ("Source notes · N") and hides when there are none and the filter is off; each
group heading shows its count at its right end. An empty list is one line with, when source notes exist, a
"Show source notes (N)" chip. When the place filter hides memories that exist elsewhere, the line says so ("Nothing
is available in …, but you have N saved elsewhere.") and Show all returns to every memory;
"No memories found" is never shown while memories exist. New memory starts on the current
character (the chosen place's, else the chat's when no place or All is chosen; a chosen persona or
group place keeps its own scope) as a Character memory about them, with an empty
Facts text under a placeholder; adding a detail adds a section and keeps the Facts text.
The open memory's row carries a light tint, a thin outline and a bold title (`openRowStyle`, the same in every list), and
`aria-current="true"` on its button, so it is marked beyond colour.
The open memory leads with its name and, under it, its type, its age and any chips (origin, conflicts, "Edited
manually"). Beside them are Memory info, Save and the "⋯" menu (`data-ltm-note-more`): Archive or Restore, Tidy sections,
View activity, Close and Delete. A new memory has Cancel in place of the menu. Below come the title, status and place
fields, then one box per section, with Rename and Remove in the section's own title bar.
Memory info is off until its button is pressed (`data-ltm-details-toggle`, `aria-expanded`, no `aria-label`, so its
accessible name is its visible label). It holds four boxes (`vault/InfoBox.tsx`, `data-ltm-info-box`): Importance and
date, Keywords and links, Where it came from, and History. From `72rem` all but History start open; below that they
start closed, and a closed box shows its value in its heading. Importance is read-only and comes from the sections.
Where it came from names the source once, closed or open, so Linked memories in the editor leaves "extracted from" out
(the Graph and Timeline cards still show it).
Keywords (`vault/KeywordBox.tsx`) is one box with the chips and the field in it. The ones the person added come first
with a pencil, the generated ones follow with a plain outline, and the heading counts both. Ten show, then "N more".
Enter, a comma or leaving the field adds what is typed; there is no Add button. A repeated keyword is named under the box.
Linked memories (`LinkedMemoryList` in `vault/LinkedMemories.tsx`) is a list of two-line rows: the title, then the link
type and the kind of memory. The memory's own links come first and have a remove button. A link stored on the other memory
has none and reads from this side ("Caused by" there is "Led to" here). Five show, then "Show all N".
"Link a memory" opens `vault/LinkMemoryDialog.tsx`: a search over title, keywords, text and type; one switch for the kind;
a sort (Suggested, Newest, A to Z); and "Other places too (N)" when the Vault shows one place. Suggested puts memories that
share rare words with this one first, names the shared words, and puts sources last (`vault/memory-links.ts`). Ticked
memories are listed under the results, each with the usual link type for its kind. Linking fills the draft; Save stores it.
Importance and date has a Story date row (`vault/StoryDateLine.tsx`, `data-ltm-record-story-date`): the date, then where it
came from (World State, Game clock, message date, found in the text with its quote, counted, typed by you, or not worked
out yet). Edit takes free text and saves it at once as the user's own date, apart from the editor's Save; Clear shows
only when the user typed the date.
A character memory's "⋯" menu has Tidy sections (`vault/TidySections.tsx`, `data-ltm-tidy-sections`); with unsaved edits it asks to save or discard first. Its dialog takes Tidy with AI's steps:
Start sends the memory's text to the extraction model, Cancel drops the request, and the results show each section
before and after (a new section reads "New section", a dropped one asks you to check the others) under the contradictions
the model found. A contradiction is listed, not settled: both statements stay in the text. Nothing is written before
Apply, which sends the preview's revision, so a memory changed since the preview is refused and Try again previews it
again. Apply also refuses while suggestions in Review add to a section it would remove. Only sections whose text
changed become hand-edited. Deleting the chat pieces it came from no longer removes its
details, and a piece it absorbed is not added again unless that piece's text changes. Sections left as they were,
including every kept section after a removal-only tidy, keep their chat pieces and keep updating from them. A
removal-only tidy also keeps a removed section's piece behind the lines a kept section already shows, so a fact both
pieces stated stays when the kept section's own piece changes; the removal and that record are one write. Items and
progression hold only the current value, so they do not keep those lines: the removed piece is recorded as absorbed
and the section follows its own piece. A cleanup that has no room left to record a removed piece refuses.
The workbench distinguishes read-only
source notes from editable memories and keeps validation, evidence, freshness,
confidence, subjects, links, keywords, and availability visible as applicable.
Archive supports undo through a toast action, whichever memory is open when it ends. A bulk Archive goes out in groups
of 100, leaves out memories that are already archived and counts them in the toast, and its Undo restores only the ones it
archived. When the memory list cannot load, the List, Graph and Timeline each say "Memories could not load." with Retry.
A damaged memory file is left out of the list, and the Fix bar reports it. Destructive actions and navigation away from edits use
explicit confirmation.

**Graph view.** One Vault header sits above all three views: the "Memories" title, the memory count, the List / Graph / Timeline
switch (one joined row, each name with its icon) and the search box, which filters the List and the Graph and only dims what the Timeline misses. It wraps at phone width. The
Graph and the Timeline each replace the List and its editor pane (the List stays mounted and hidden, so an open draft survives), so a phone
has no second pane switcher. The chosen view is not remembered: the Vault opens on the List.
`vault/MemoryGraph.tsx` draws `vault/graph-layout.ts` on an SVG canvas with pan, zoom and Fit. It opens on Focus: the
open memory and its links two hops out, with background links (involves, occurred in, affects) drawn only around the
memory pointed at; Whole Vault, off by default, shows every memory. Switching the open memory in the List and coming
back keeps Focus on it. The graph shows what the List would for the chosen place and search. One filter row, with no panel
around it, wraps onto more lines instead of scrolling, in groups split by a thin line (the lines go at phone width):
Whole Vault; the four family chips (People, Story, Threads, World; their dots are the colour key, so there is no legend
and each kind also has its own icon) with a count each; Importance as All, Hide minor and Major and up (the group is
labelled "Importance" for screen readers, with no visible word); Sources and Archived with an icon and a count each;
and "Used in the last reply", marked with a dashed ring. The counts are the memories in the current place and search,
before these chips filter them (a family counts its own memories, archived ones only while Archived is on). The ring
chip rings (dashed, primary) the memories the last reply in
the open chat used, read through the same query and attempt rule as the chat's last-injection panel (a failed,
cancelled or skipped attempt rings nothing, and a count says how many are in view); with no chat open it is locked and
says "Open a chat to see what was used". A hidden family hides its memories and so every link touching them. In Focus a
"Linked to {memory}" pill floats at the top of the canvas with a "Show everything" chip that turns Whole Vault on;
three icon buttons (zoom in, zoom out, Fit everything) stack at its top right; one line under the canvas gives the
hint on the left and the memory and link counts on the right. At phone width the canvas fills the pane, the pill
docks to the left edge and the page itself never scrolls sideways; every string has a Korean translation in the client's `locales/ko.json`. The canvas is a tinted
surface with a 22 px dot grid. The family colours (People, Story, Threads, World; Sources grey) are the approved
mock-up's own, with a second set under the Engine's dark theme, and live as `--ltm-graph-*` properties in the
component's `<style>` block. A node is a disc of its family colour at 20% over the surface, outlined in that colour,
with its kind icon inside. The open card's memory (in Focus, the anchor when no card is open) and the keyboard-focused
one have a primary ring, a recalled one a dashed ring outside it, a resolved one a dashed outline with a green check,
and one with a pending change an "!" badge. Every memory is keyboard reachable: Tab enters the canvas on one stop, the arrows move to the
nearest linked memory in that direction (any memory when none is linked), Enter opens its card, Esc closes the card
and returns to the node. The card is the mock-up's overlay: it floats over the canvas's bottom right (20rem wide, scrolling
inside, under the banner's height; a bottom sheet inside the canvas at phone width) and takes focus on its title. It
shows the memory's name with a small close chip, chips for its kind (icon and family colour), its status when not active,
its importance and "Used in the last reply" when recalled, the first line of its text, "Link to {subjects}" when it
applies, and "Linked memories N" as read-only rows of relation, kind icon and title (`LinkedMemories` in
`vault/LinkedMemories.tsx`): what it links to, where it was
extracted from and what links to it, at most six and then "N more", which opens the editor's Linked memories. A linked
memory the canvas shows becomes the card; one the two-hop window or a filter hides opens in the editor. Focus here (or
Show everything when it is the focus) and Open in editor are plain chips. Focus here, or a double-click on a node,
re-centres the Graph two hops around that memory; Open in editor returns to the List with it open. Labels and lines hold their size at any zoom (text and strokes are counter-scaled by the zoom, with a halo in the
canvas colour). Cause and payoff lines are neutral with an arrowhead showing the direction, payoff dashed; provenance
is dotted, context plain, and a relationship's line to its people is thick and People-coloured. Pointing at or arrowing
to a memory, or opening its card, lights its lines and names each on the line ("Caused by", "Between"; past ten, plain
context lines go unnamed). A memory's name shows for non-minor characters, the anchor, recalled and lit memories, and for every
memory once there are 40 or fewer in view or the zoom passes 1.45. Empty states use `EmptyState`: no memories; a Vault with no links ("Link memories to see them here");
a focused memory with no links ("No links yet"); both offer Link memories, which opens the editor on the memory with
Linked memories open. "Link to {subjects}" (for example "Link to Mira & Kael") appears in those empty states and in
the editor's Linked memories for a relationship whose people live only in its subject fields: it adds an `involves`
link to each person's character memory. In the Graph it saves at once through the note route; in the editor it fills
the draft and Save stores it.

**Timeline view.** The third view answers "what happened when". `vault/MemoryTimeline.tsx` draws `vault/timeline-layout.ts`
(pure layout, no React) as a pan and zoom canvas shaped like the Graph's, and reuses the Graph's node parts
(`vault/memory-node.tsx`: disc, kind icon, family colour and the family chips), so a memory looks the same in both. A
horizontal centre line carries bands, and the memories sit above and below it in turn, each with a short title (three lines
at most). It shows what the List would for the chosen place, with the Graph's filters (Sources and Archived start off), but a search
dims the memories it misses instead of removing them. The toolbar wraps onto more lines and holds the Order select, a thin
line, the four family chips (People, Story, Threads, World) with a count each, a thin line (both lines go at phone width),
Sources and Archived, "Used in the last reply" (the Graph's ring chip, locked with a hint until it has a chat to read) and
the search jumps. Two icon buttons (zoom in above zoom out) sit at the canvas's top right.

- **Order.** "Added to vault" is the default; each band is a day and the memories in it are ordered by when they were added.
  "Story date" lays them along the story's own dates: a band is a story date such as "Day 12" or "3rd of Frostfall". With
  several chats in view, one chat follows another, each under its chat name, oldest chat first; days of different chats
  are never merged. Memories with no story date sit at the end in a dashed "No story date" band, with the Vault's "Find
  story dates" action by its heading. The Story date option is disabled while the dates load or fail, and, with a one-line hint, once they
  have loaded and no memory in view has a story date.
- **Moving.** Drag the canvas, use the arrow keys on the canvas or a sideways wheel; a plain up-and-down wheel still
  scrolls the page. The canvas and every memory are Tab stops: Tab to an off-screen memory centres it, and on a memory
  Left and Right step to the neighbour. Zoom is the two buttons, the + and - keys, Ctrl or Cmd with the wheel, or a
  pinch; it never zooms out past the point where the band fills the canvas height, and panning stops at the first and
  last band. Icons and text follow the zoom, which opens large enough to read the titles. Oldest and Newest (Start and Latest in story order) jump to the ends.
- **Overview strip.** A strip under the canvas shows the whole timeline and the visible window; dragging it, or its arrow
  keys, Home and End, moves the view.
- **Search.** With a search typed, the matches are offered as "N matches" with Previous match and Next match, which centre
  each in turn.
- **Links.** Lines between memories are drawn only for the selected memory, as plain lines (the dock's rows name them). Clicking empty canvas
  deselects.
- **Details.** The selected memory's details are docked under the timeline, not floating over it, and the timeline and the
  dock are sized to fit one page; with nothing selected the canvas is taller. The dock shows the title (focus moves to it when Previous, Next or a linked row picks the memory), the kind, status, importance and "Used in the
  last reply" chips, the first section's text, "Added {date and time}", the Story date line (editable as in the editor), Previous
  and Next (the neighbour in time), Open in editor, and the memory's links as the Graph's read-only rows. Escape closes it.

At phone width (under `640px`, `matchMedia("(max-width: 639px)")`, about the Graph's `40rem` phone width) the Timeline is an upright
list instead: the toolbar wraps and the page never scrolls sideways at 390 px; the list scrolls natively (no pinch zoom in
this layout, no zoom buttons and no overview strip); each band heading sticks to the top while its rows pass; a row is a
node disc beside a title of three lines at most, at least `44px` tall; tapping a row opens the details in a bottom sheet
inside the Vault (grip, Close, the same details with Previous and Next) and scrolls that row into view above the sheet.
The sheet closes by swiping the grip down, with Close (focus returns to the row), by tapping the list away from a memory, or with Escape; tapping another row switches it. A scrubber on the
right edge (`role="slider"`, "Scroll through the timeline", a `48px` thumb) drags through the list (it is not drawn when the list does not scroll) and, while dragged, shows a bubble
that names the band the list has reached; its Up and Down arrows scroll by about a page and Home and End jump to the ends.
Every string, including the three phone ones, has a Korean translation in `locales/ko.json`.

### Review

Review is evidence-first. A draft can be unavailable, stale, missing its source,
invalid, superseded, or blocked by dependencies; these states remain visible
before acceptance.

The heading row carries one summary ("N sources · N pending · N ready", plus "· N blocked" only when something is
blocked; that count is a pressed filter that lists only the sources holding a blocked suggestion, which carry a
"Blocked" chip) and, when there is more than one, the views Waiting, Same person? and Rejected as one joined
row on the right, each with its count.
A run's outcome sits under the heading, as a warning while a change is ready to apply.

**The list** (`review/SuggestionList.tsx`) has All and Conflicts as a joined row, one row that holds Select all and, once
something is ticked, the bulk buttons (Add selected, Discard selected, Clear), and every waiting suggestion under its
source. With nothing waiting it shows neither the filters nor that row. A source heading selects and folds its
suggestions and carries a **Results** button; a source with nothing waiting has no checkbox. The bulk bar says when
ticked suggestions are out of sight (filtered out or under a folded source). A row is its title, one line naming what adding does and where, and only
the marks that need attention: Conflict, Low confidence (below 85%), a choice made, edited, or a draft that is no
longer fresh. Rows are set in under their source, and a stronger line closes each source.

**The suggestion** reads top to bottom: title, chips (type, what adding does, any known reason for care), a line of
facts (Saves to, with Open memory; Where; Importance), then any warning or conflict, the text, the evidence with
"From {source}" and Open source, and the decision: one "Add to memory", Edit and Discard. The line under them says what
adding will do, or why it cannot yet ("Can't add yet: an edited section is empty"). The new text, Changes, each conflict,
Evidence, the editor and Details are each a box with its name on a title band (`ReviewBox`), and so are the parts of
Results, each source in Rejected, and Same person. **Details** holds only what is
rarely needed (confidence, risk, keywords, links, a conflict's rule), starts closed and stays as left while the page is open. A conflict
is shown as existing and proposed text side by side with a button under each, and Add stays off until one is chosen. A
press on Add runs the preflight and, when every change is ready, adds in the same press; if any is blocked, nothing is
added, the first one needing attention opens and the batch button reads "Add selected (N)" for the ready ones. Add
selected leaves out suggestions that still need a text choice, and says so. Discard and Discard selected ask in place
of the buttons that raised the question. A bulk question goes away if the selection or the filter changes, or one of
the suggestions it named leaves the queue; the question about clearing a source's rejected suggestions goes when that
source's list changes.

A run over several suggestions sends one request per draft, each marked `bulk`, so the server applies its rules for a
bulk Add however the suggestions are spread over drafts. A suggestion it turns down only because it must be added on
its own says so, and its own "Add to memory" stays on. After a run that partly failed, "Review failed drafts" opens
the suggestion that failed, and "Retry failed actions" for a discard asks again on the waiting list, from any view.

The suggestion first shown stays open when the queue refreshes. After Add or Discard the next one in the list opens
(else the one before), unless the user has already opened another; on a phone with none left, the list comes back. A
link to a source opens its suggestion or Results there. A saved choice on a conflict never moves the user off a
suggestion they opened meanwhile.

**Results** (`review/SourceResults.tsx`) replaces the suggestion with what became of one source: how many memories the
AI offered, what is still waiting, what was not (with Recover manually and a way to the Rejected view), duplicates already
saved, run notes under Technical details, Discard report or Discard invalidated draft, and Re-extract. Run information
never appears on a single suggestion.

The identity-lock reason is one visible line at the top, and the Review tab badge counts the memories still waiting
(`mutations` from the pending-count route), including those a read could not save (placeholder drops excluded), not the
suggestion sources. Accept and skip use preflight and report applied, skipped, blocked, failed, and index-rebuild
results separately. A proposed link shows the linked memory's title ("Another memory" when it is not in the queue's
context) and the relation's label ("Caused by"), never a raw relation key or note id.

### Sources

Import and refresh require a source scope and a destination scope. Source and
destination target pickers support search, pinned current targets, grouped
target kinds, keyboard selection, and explicit capacity/validation feedback.
Place pickers and the destination rail render 100 places per list or memory
group, with a Show more row for the rest. The source search waits for a pause
in typing and keeps the current rows, marked busy, until its results arrive.
Long-running source tasks expose running, completed, cancelled, partial-failure,
and failed states through the Sources navigation and workspace feedback. A
running task can be cancelled and its latest result can be revisited.
The source tabs sit on the right of the Sources header, and the Last import link sits under its title on the left (when narrow the tabs take a full row of their own, four equal tabs with the icon above the name), in the order Chat messages,
Chat summaries, Characters, Lorebooks, each with its kind icon. Sources opens on Chat messages;
a caller that opens it for one kind (a memory's source) keeps that kind.
The search, Filters and Reload row sits above the card, at full width. Sources is one column inside its card below `48rem` of workspace. Choosing a row opens its
preview inline, right under it, as a region the row's button owns (`aria-expanded`,
`aria-controls`); choosing the row again or pressing Esc closes it and focus returns to the row. Each row there has its
own Import (or Retry) button and More actions menu. From `48rem` (Sources measures its own column, as the row actions
do) the card splits in two: the list on the left (the shell's `minmax(17rem, clamp(20rem, 23%, 28rem))` column), and the
chosen source's preview on the right. Choosing a row there marks it (`aria-current` and `openRowStyle`) and fills
the right pane without expanding the row; with nothing chosen the pane says "Choose a source to preview it", centred in the pane. The row
then trades its Import and More buttons for icon buttons side by side on its right: Import (or Retry, or
Re-extract once imported), then Hide from list (Show in list on a hidden row). The pane holds the same preview region an
open row shows inline. With a mouse the icons show only while the row is pointed at, holds focus or is chosen
(`ltmRowRevealCss` in `LtmWorkspace.tsx`, the Vault's rule); on touch they always show. The chosen row also holds a "Go to preview" button, visible only while focused, that moves focus to the pane's title
so the keyboard need not pass the later rows. Ticking stays separate from choosing, and the
one import bar sits under both panes at full width. Sources does this with its own container-query grid, not
`LtmWorkspace`, and shows no tab switcher at either width. The list pane scrolls on its own (capped like the Vault list) and holds no type name or count above the list. An
imported row's region also holds what the old Details pane held (Open source memory, Review related
drafts, Re-extract, Manage source). A chat piece's region also lists the time jumps Find story dates stored for it
(`sources/StoryJumps.tsx`), each with Remove. A lorebook opens the same way below `48rem`, with its entries under it. From `48rem` the lorebooks follow the same split: the books are listed on the left, choosing one marks it (`aria-current`, no expand chevron; choosing it again keeps it chosen) and its entries, ticks and import flow fill the right pane, which says "Choose a lorebook to see its entries", centred, until one is chosen. A lorebook still shows one muted line of counts above its list, because it has no group counts. One line sits above the list: search, the Filters button, which counts the choices that narrow the list ("Filters · 1 on"
from the start, because Sources opens on this chat's own sources) and names them in its tooltip, and an icon-only Reload
list. The button opens a panel (always mounted, hidden while closed; Esc closes it and returns focus to the button) with Mode, Branch and
Find sources in; they behave as before. There are no status tabs. The list is three groups with counts: "Ready to import · n"
(open), "Already imported · n" (closed, with an "n has an update" chip when some do) and, only when some are hidden,
"Hidden · n" (closed; its rows load when it opens). The page has no subtitle and no scope hint; the Last import button is a
quiet link at the end of the header row, and a running task's progress and Cancel sit under it.
One import bar closes every source list card. The card reaches the bottom of the screen however short its list is, so the bar
rests on the screen's bottom edge and pins there while the page scrolls. It sits after the last row, so it never covers one. Importing follows the ticks, and there is no
"Import all new". The bar reads "Saving source to: This chat ·
Standard detail" on its left, where the destination ("This chat") and the detail ("Standard detail") are underlined buttons with a chevron. Its right end holds the buttons for the ticks: with nothing ticked it shows "Tick the sources you want to import" there instead. With n ticked it shows a primary "Import n selected" (at most 100 parts per import;
the hint "You can choose up to 100 parts per import." shows only when the ticks reach 100), plus Clear, Refresh selected and
Hide / Show selected. The destination button opens the destination picker (one heading line with "Make memories available in", its info button and Close; then the chat types on one line; then the chosen places as removable chips, shown once; then the place list) and the detail button opens the
Import detail choice (Standard or Detailed, with a one-line hint for Detailed), each as a pop-up anchored to its button, not inside the bar. The pop-up
is drawn on the page body so the card cannot clip it, opens upward from the button (below only when it does not fit above and there is more room below),
lines up with the button's left edge, stays inside the window with a small margin, and scrolls inside itself when it is taller than the room. The destination pop-up is at most 32rem wide and the detail pop-up is as wide as its content; below 48rem both take the window's width, the destination still no wider than 32rem. Both start closed, only one is open at a time, focus moves into the pop-up, Esc or a press outside closes it (Esc returns focus to its button), Tab past its last control closes it and carries on from the button, and the bar neither grows nor moves while a pop-up is open. At every width the bar sits flush on the bottom of the screen, also when the page is scrolled to the end. A lorebook card's bar never shows that idle line: it keeps the same summary, and its own import buttons sit with the entries. With a chat open the destination starts as that chat.
With no chat open it starts as the source being browsed (character or persona), and when none can be derived (a source scope
of All) the bar reads "Saving source to: Choose". Import then stays focusable (`aria-disabled`) and its reason is
a screen-reader-only status in the bar that `aria-describedby` reads, with no warning sentence
and no second link. Changing the destination never clears the entries you
ticked: the selection key is the source, its target and the mode filter, not the destination.
The Last import panel, a Manage operation
and a finished import's result take over the card until they are closed.
A ready source row always shows its checkbox. Each group heading starts with a chevron that turns when the group is open. The Ready group opens with a "Select all" checkbox in line with the row ticks. It
ticks only the rows loaded so far, and at most the first 100 of them (it shows ticked after a capped Select all), shows a dash
when only some are ticked, and unticks them all when pressed again. With a mouse and no touch screen, the controls in the list
column are 2.25rem high and a row's icons 2rem; with a touch screen they keep 2.75rem. On a wide panel a row's icons sit side by side, so
a row is as tall as its text. The row also shows an avatar (initials of the chat's first
character, else of the chat or source title: the first letter or digit of each of the first two words that have one) and one meta line, "{who} · {n} messages". Each part comes from what the
preview and scope targets already carry, so a part the client does not have is left out: who needs exactly one chat with
that name, and the count (the span of message numbers) needs a message range. A row with no part keeps its summary.
Who uses each character's plain name, not the "(1)" a picker adds to tell same-name cards apart.
A row has one primary text button, "Import" (or "Retry" when its extraction did not finish); Hide from list, Re-extract,
Review drafts and Manage sit in its More actions menu. A chip shows only when it says something: Update available, Context
changed or Extraction incomplete. A hidden row has no Import button; when it can be imported, its More actions menu offers Import, and Show in list puts it back. After a menu action that keeps the row, focus returns to the row's More actions button.
A branch's summary is covered when a source memory of a related chat (one whose messages up to the
fork the branch shares) already holds every message it summarises. A covered row sits under Already imported with no
checkbox, Select all skips it, and its region shows "Already saved from
{memory}", which opens that memory. Its Import button still imports it on request.
Every source list (the lorebook browser and the flat lists) uses one navigator bar
(`SourceNavigatorBar`, above both columns): search, the Filters button with its panel and Reload. A list adds its own filters to the panel
(Branch, Find sources in). The messages summary note, outdated sources and the selection bar sit in the list's column. Only the lorebook browser keeps
a Select toggle. "Load more" sits under the list,
where the next rows appear, and the four Cancel buttons are one `SourceCancelButton`. The Last
import link reads "{n} source(s) · {status}".
A finished import puts its outcome first: "Done: {n} memories are waiting in Review." with a primary
"Open Review" button, and "Retry failed" beside it when some sources failed. The scope line, the
counts and each source's result sit under "Details", which is closed after a clean import and open
when anything failed, was cancelled or went missing. "Back to preview" stays visible.
"Open Review" and the "waiting in Review" line show only while this import made drafts and Review
still has a pending one; after that the outcome is the plain saved-source line, which still counts the
proposals as ready for review, and "Details" is open.
Leaving the result with "Back to preview" or "Open Review" closes it for the rest of the session, and
the Last import button reopens it.
The Chat messages tab imports a chat's own messages in pieces of up to 24,000
characters, or 12,000 when the Sources Import detail is
Detailed. Each chat keeps the piece size of its first import, and a branch
never imported uses its chat's size. When the selected chat also has summaries,
the Chat messages tab says in one muted line that importing both can repeat memories in review. A chat with branches
adds a Branch menu (this branch, each other branch, All branches); it filters
the list to a branch's history, and the destination stays the whole chat.
Messages hidden from the AI are read like visible ones, so a chat that hides its summarised messages still lists them;
only messages hidden from some characters and command-only messages are skipped. Messages you hid by hand are not
listed in Sources at all: only the Hidden messages window below shows them, and to import them you unhide them first, which
returns them to the list as ordinary message rows (a message with an empty body is the exception: the dialog lists it, but
Sources skips empty messages, so it does not come back). While the viewed chat has messages you hid by hand, a Hidden messages (n) button
sits next to the Hidden group. It opens a dialog with one row for each whole run ("Messages 18–28", "Message 73"), each showing its first message
on one line, with a tick, an eye button that unhides it from the AI and an arrow that opens all its lines, plus a
Select all and an Unhide selected (n). With a mouse and no touch screen, a row's eye and arrow show only while the row is
pointed at, holds focus or is open, as the Sources and Vault row icons do. The lines come from the package's read-only
`GET /hand-hidden-messages/:chatId`; the unhide is the Engine's own `PATCH /api/chats/:id/messages/bulk-hidden`, sent
from the client with `hidden: false`, so the messages stay the choice you made. The dialog reports how many the Engine
changed (messages already shown or gone are not counted), keeps its list current, and refreshes the Sources rows and
the chat's messages. It also lists a message you hid by hand that is also hidden
from some characters, or is blank, so you can show it. With Branch set to All branches the button is not offered, because the rows
then span chats the dialog does not cover. Its buttons wait while a Sources task runs. A branch's piece with no note of its own shows as already saved when one
other chat of its conversation holds active sources for every message of it inside the messages the two share (the
rule for chat summaries above). A hidden copy the chat's record lists under another chat's source note makes no
piece of its own in the branch. A branch's history also includes a parent's imported piece whose copies are recorded
as hidden in that branch. The row keeps the parent's name and actions. Background import lists only the branch's own
pieces. A piece that skips messages is titled by the runs it holds ("messages 1-4, 9-12"); its row
still shows the first and last number.
A branch recalls the memories saved from the messages it copied, and its parent
recalls the branch's memories of those messages; a memory from a piece crossing
the fork stays with its own chat.
A branch's Chat settings says "Remembers N from branch …" with a Show button; Show
opens the Vault on this chat's own place every time, with no filter. In that place
each inherited memory has a "From branch …" button below its title (a sibling of the
row's open button, 44px tall, named "From branch X: show only its memories"); tapping
it narrows the list to that branch and shows a bar naming it with Show all. Rows
show no chip while the bar is up, and choosing another place drops the filter.
The Extraction setting Hide remembered messages from the AI (off by default)
hides each extracted piece's messages from the chat's prompt, except the last
messages the chat's summary keeps (10 when unset). It records only the messages
it hid; turning it off or permanently deleting a piece's source note shows
those again, archiving keeps them hidden, and a message shown or hidden by hand
stays as set. A branch copies the hidden state. The next time messages from the
branch itself are imported, it takes over the copies of pieces that end within
the messages it copied, so turning Hide off or permanently deleting their source
note shows them in the branch too, and it shows again the copies of a piece that
runs past the fork (they hide again once the branch imports that piece). Until
that import, turning Hide off, deleting the source note or deleting the parent
chat leaves the branch's copies hidden, and a branch of that branch may keep a
copy hidden that its parent has shown. A piece not hidden yet whose
source note has a suggestion waiting in Review keeps its messages until
that draft is accepted, skipped or deleted; then Hide runs again for that piece
(messages already hidden stay hidden through a later re-extract; a branch
sharing the piece hides on its own next import). On an Engine without the host
call the toggle is disabled with a note.
When the unsearched first page finds imported notes whose character, lorebook
entry, chat summary or message piece no longer exists, a "Source unavailable (N)" group
above the source tabs lists them. Each row opens the memory or removes it with
its source (the usual delete confirmation); leaving a row alone keeps the
memory and lists it again on the next preview. Searching hides the group.

The Extraction tab runs in this order: As a chat grows (Memories from chats with the rows that depend on it, then the Hide
remembered messages from the AI switch with a one-line hint under it; it is global, and the hint says whether
remembered messages are hidden from the AI in every chat, that the latest ones always
stay, or that the setting is unavailable on this Engine), the model for extraction (the connection, where each option
reads "name · model" and the first option names the connection the host uses for Agents when its connection list marks one; What model to use?;
AI keyword extraction; Game mode), then two closed sections, Extraction prompts and Model tuning (which also holds Finish
cut-off answers). Extraction prompts has one select per mode (Conversation, Roleplay, Game)
labeled "{mode} active template", and one Edit button per mode, named "Edit instructions {mode}", that opens
the editor on the template that mode uses (the built-in default is read-only, with
Copy to edit). A copy made from a mode's editor (Copy to edit on its built-in default,
Duplicate of the template it uses) opens and becomes that mode's active template, and the line under the list says so
("Now used for Roleplay."). New prompt template has no mode: the blank template opens with focus on its name
but stays unused ("New template added …"). A name left blank goes back to the last one. A user's own template is edited or
deleted from the list of a mode that uses it.
Memory settings has one save model for both tabs: the header always shows Save and
a status word beside it ("No changes", "Unsaved changes", "Saving…", "Saved"); Save is
`aria-disabled` while nothing changed, any edit (a select included) enables it at once,
and Discard appears only while the form is unsaved. Discard asks in the header itself, with Discard and Keep editing.

Memories from chats is one select on its own row
with three choices: I add them myself (nothing is imported in the background),
Collect them, I'll review (background import, every suggestion waits in the
Review) and Save them for me (background import, low-risk suggestions are
accepted). The choice is stored as the two extraction settings
`autoImportChatSources` and `autoAcceptSafeChanges`; import off with accept on
shows as I add them myself, and the next save writes accept off. Its hint says
chats use this unless they choose otherwise, and an "After a reply" sample (a small label over the same status line, with example numbers) shows
what the choice does. Accepting low-risk suggestions covers new notes and
additions with no conflicts; rewrites, status changes, shared memories and
anything with warnings wait in Review, and a draft that mixes them
applies its safe part and keeps the rest pending. A Sources import follows the
global choice, or the chat's own choice when the import comes from one chat that
has one. Background import brings in each chat's new or changed finished message
pieces a couple of seconds after the chat's latest generation starts and never
the piece still being written, and each run is an "Imported automatically" row
in Activity. While background import is on, "Newest messages to leave for later" (0 by default) keeps back a finished
piece until that many newer messages follow it. A chat whose Read from is Summaries (its own choice, else the global one) reads its finished summaries instead (a fixed range, a Game previous session, a
Conversation day or week that has ended), never both; a summary that keeps changing is imported by hand from Sources. A selection whose import failed is not retried
until a source or the extraction connection changes.
When background import is on and has no extraction connection, Extraction shows a warning
(`StatusSurface` warning tone) with a Choose button that focuses the connection field; the same
warning appears in Chat settings, where Choose opens Extraction with that field focused. The warning
shows only while the newest background import ended for lack
of a language model: Automatic borrows the chat's own connection, so it stays hidden until a run
actually fails, and a later run of that source that works clears it. Extraction looks at every chat's
runs; Chat settings looks at the open chat's runs. Both read the newest 1000 import Activity rows.

### Settings and Chat settings

Global settings and per-chat settings are distinct. Chat settings shows whether
values inherit global defaults, disables edits when the host owns settings, and
shows last-injection loading, error, retry, and result states. Memories from this chat
picks one of the three Memories from chats choices for the open chat; it shows the global
choice with the "Default for all chats" chip until the chat has its own, then a "Use the default for all chats"
button clears it. The Engine passes only the recall keys to Chat settings, so the panel reads
the chat's choice from `GET /chat-memories/:chatId` and writes it through the host's chat
settings change. Memories from this chat is the first field. Under it, except for I add them myself, Read from (Messages by default, or
Summaries; stored as `longTermMemoryChatReadFrom` and returned as `readFrom` by the same route) picks what background
import reads in the chat. A chat with no stored choice follows the global Read from (`autoImportReadFrom`, Memory
Settings → Extraction, under Memories from chats, hidden for I add them myself) and shows the Default chip; a chat with its own
choice shows "Use the default for all chats", which clears it (`readFromOverride` in the route's response is that stored choice or `null`). Save new memories to
(`ChatDestinationField.tsx`, also hidden for I add them myself) picks where background import saves what it learns from
the chat: "This chat" until the user picks places with the Sources places picker (`AvailabilityTabRail`, without its
"All chats" row). The choice is stored as `longTermMemoryChatDestination` and returned as `destinationScope` by the same
route; "Save in this chat only" clears it. A character or persona pick says the memory is shared with every chat that has
it, and a pick that covers neither this chat, its group, a character in it nor its persona warns that this chat will not
recall the new memories. It applies only to memories made afterwards. Below these fields the drawer keeps one status line only for I add them myself
(`ChatMemoriesStatusLine` in `chat-memories.tsx`, shared with the "After a reply" sample): "Nothing is added on its own"
with an Import button that opens Sources. For Save them for me and Collect them, I'll review the counts moved onto the
Long-Term Memory card (part 3, below), so the drawer repeats nothing. Review and Import leave a short-lived open
request (`auto-import-status.ts`) that the detail view reads when it opens, because Chat settings is a separate host
view. The card's lines read the chat's `GET /chat-memories/:chatId` (polled every 5 s while background import is on, so
the card refreshes without a reopen; its `reading` flag is the "reading" state and its `hidden` range the hidden
line) and the `auto_import` Activity rows, which are re-read when the reading flag, the hidden stamp or the last recall
changes, not on a timer. It keeps one short explanation above the recall controls. The Memories from this chat mode and the Recall style
describe the selected choice in place (a `<p>` under the select, joined with `aria-describedby`; the Recall style
text is the same `recall-style.ts` description Memory settings shows), and the budget uses the Memory settings
label ("Memory budget") with the same "About N memories per reply" hint. The budget is the one limit on a recall:
whole memories are added until the next would not fit, and N comes from the vault's average memory size (the status
route's `averageMemoryTokens`, 80 tokens until it is known). A memory count stored by an older version caps the
budget until a budget is saved (`ltmRecallBudgetWithLegacyCount`). Each recall field either says
"Default for all chats · value" (inherited) or shows a compact "Use the default for all chats (value)" button that
sends `null` for that key, which the host and the package resolve to the global default. The status line has its own
states: "Checking this chat's memories…" while its first reads load, and a danger line with Retry when one fails. The
Long-Term Memory card (`LastInjectionSummary.tsx`) is the first thing in the section, above the per-chat controls: the
header "Long-Term Memory" with **Open** (opens the Memory Vault; the old bottom "Open Long-Term Memory" button is gone),
then part 1, what the last reply used. It says "Used N memories" with each title listed open (no fold; a title shows
that memory's text in place, read from the note when opened, with "Open in Vault", a "memory" open request with the
note id in `auto-import-status.ts`, read once by the detail view), "No memories used · N available" (N is
`availableCount` from `/last-injection`, left out when the server does not send it), or "Memory wasn't used this reply"
when the last recall attempt was skipped, cancelled, failed or not confirmed (`attemptOverrides`). Loading shows a busy
line, a failed read shows the danger line with Retry, and a background refetch keeps the shown answer (D27). The card
shows no token counts, recalled-at time, indexed/usable/added line or "Turn on" button; Activity shows those. Part 2
is one line at most, the most serious problem with the one button that fixes it, picked by `pickCardProblem`
(`card-problem.ts`) in this order: why memory wasn't used (amber, the reason alone since part 1 already says it, with
**Details**, which opens Activity on that recall attempt through an "activity" open request, offered only when the attempt recorded an explanation, since Activity has nothing to open otherwise), "Couldn't save new
memories" (amber, with the cause in brackets when the failed import event carries a short one, and **Retry**, the
existing retry that stays hidden until a newer run fails), "Not saving new memories" (no extraction model, with
**Set up**, which opens the Extraction tab) and "N more left out to fit the limit" (neutral, with **Raise limit**,
which scrolls to and focuses the token limit for a `budget` cut or the memory count for a `lower_rank` cut, the token
limit when unsure). N counts the closest-miss rows the recall's own explanation recorded, so it can undercount, and the
line shows nothing while "Record recall explanations" is off because the response cannot tell. The old "Needs an
extraction connection" and "Couldn't read the latest messages" boxes no longer sit under the card. Part 3 (what the chat saved) sits under part 2, each line only when true, with
`data-ltm-card-saved` marking it: "N memories to review" with **Review** (the pending drafts; opens Review through a
"review" open request; Collect and Save modes), "Saved N new memories" with **View** (the chat's `auto_import` rows
applied since the last recall, `autoImportSavedSince`; View opens this chat's memories in the Vault; Save mode),
"Messages A–B saved as memories and hidden" or "Message A saved as a memory and hidden" (the import hid messages
after the last recall, `hiddenSince`; no button; it goes once a later reply has used the chat) and "Reading new
messages…" (`reading`). "Since the last recall" is the later of the last-injection `dispatchedAt` and its attempt time
(`lastRecallAt`). The hidden sentence is also a toast, once per hide, from the Engine-mounted surface
(`useHiddenMessagesToast` in `BranchHiddenTail.tsx`, a 10 s poll of the same read); it stays silent while the card is
open (`markLtmCardOpen`), because the line is on screen then. The first read of a chat only records the current hide,
so opening a chat never toasts an old one. The same card (one shared component, `ActivityCard.tsx`) is mounted by the Engine's `chat-activity` slot (Capability API 1.820, `view="activity"`) in the Agent activity panel, where it reads the same data and its buttons open the agent's own page; the panel cannot focus the drawer's limit fields, so a left-out line shows there without Raise limit. The Agent activity icon follows the same facts (`activity-signal.ts`, `setPackageActivity`, feature-detected): it spins while memory reads new messages and shows a dot when saving failed (the card's save-failed rule, so Retry clears both); recall problems, set-up and left-out never light it. The conversation surface mount (`BranchHiddenTailPopup`) publishes it all the time, including while the panel and drawer are closed, adding no poll beyond its 10 s one, and the panel card publishes it too for a mode with no surface mount (Game: the icon moves only while the panel is open there); the last mount for a chat clears the entry, because the Engine never does. The save and set-up lines come from the import events and extraction settings, so they still show when the last-recall read fails or loads; only the recall and left-out lines wait for it. While the global
defaults have not arrived, an
inherited value shows "Loading default…" (or "Default unavailable" after a
failed load) instead of an invented number, and the controls stay usable.

Memory settings opens with its heading and one line ("Used by every chat unless it sets its own. The defaults suit most
chats. Reset to defaults"), then has Recall and Extraction tabs and, below them, a closed Troubleshooting section. While anything is
unsaved, the tab that holds the edit shows an "Edited" chip and the header row with Save, its status word and Discard
sticks to the top of the scrolling form. It stays there while a save runs and after it,
so "Saving…" and "Saved" are on screen. "Saved" shows only when everything was saved: if one of the two settings
files fails, the page stays unsaved and a toast says which part was saved. An empty prompt is refused on its own field.
Leaving with unsaved changes offers Save and continue; when that save fails, the dialog stays and says so. Pressed while
a save still runs, it waits for that one and then saves what was edited since. Every setting
is one row from `settings/settings-rows.tsx`: its name, a muted
hint read with `aria-describedby`, and its control. A changed row says "Was …" with Undo, which puts that one setting
back and returns focus to its control. The Agents' switches and the text of a prompt template have no such line: flip
the switch back, or use Discard. When a setting is turned back so that the rows under it disappear, those rows go back
to their saved values too, so the page is never unsaved with nothing on it to undo. The text of every value (in "Was …",
in the reset dialogs and in the notes of the Try panel) comes from the one list in `settings/settings-entries.ts`, so
add a new setting there too.

Recall has these sections:

- **In every reply:** Memory budget, with a live "About N memories per reply" hint; Match strictness, 0 is Off; Include
  resolved memories.
- **Matching:** a dropdown with four styles, the chosen style's description, and the four sliders (Meaning match, Exact
  words match, Linked memories match, Stored keywords match: the names Activity uses). The sliders always show. Moving
  one keeps the style chosen and marks it "Adjusted"; there is no separate Custom mode here. The line under the sliders
  says how many moved, and "Reset to Balanced" (or the style it started from) opens a dialog that lists each moved slider
  now and after; it changes the form only, so it still needs Save. A stored `custom` style keeps the style it started from
  in `longTermMemoryRecallStyleBase`; without that field the closest style is shown. Linked memories match at 0 turns links off.
  Chat settings still offers Custom as a choice of its own.
- **Other agents:** a list with a row per Agent: its name with what it used this week under it, counted from the activity
  log; a "Can read" switch; a "Can add" switch, or "Not offered" for an Agent that cannot add, which today is every Agent but
  Slurp; and a remove button, which leaves a line with Undo. "Add agent" lists the installed Agents this version knows that
  are not in the list, and a new row can read but not add. Rows are part of the form and need Save. Turning on Slurp's read or
  add asks under the whole list whether to turn on the matching switch in Slurp too. A yes waits for the Save that turns
  Long-Term Memory's own switch on, and one given after that Save is applied at once. Discard, turning the switch off or
  removing Slurp drops the question and its answer.
- **Messages and wording**, closed: recent messages, the text before the memories, words to skip and keeping them out of new
  memories' keywords. Its row sums up what is inside.

Extraction has As a chat grows (Memories from chats and the rows that depend on it, which show only when the choice uses
them), the model for extraction, AI keyword extraction and Game mode, then two closed sections whose rows sum up what is
inside: Extraction prompts and Model tuning. Troubleshooting holds Setup and tour (Run setup again, Take the tour), then
Delete (Delete all data in destructive tone; Delete all first offers "Export a backup first", then the host confirmation).
Record recall explanations lives on the Activity page. Sources holds Import detail (Standard or Detailed), opened from the
detail button in the import bar's summary; it saves on its own. Identity repair lives in Review (see "Review: same person
and Rejected").

Reset to defaults opens a dialog that lists every saved setting that is not at its default, now and after, the settings
of other pages it also resets included. Unsaved edits are not in the list. It saves at once, keeps memories and the
user's own prompt templates (no longer picked for a kind of chat) and the retention setting (no page shows it), drops unsaved edits and says so first. Focus returns
to the link once the forms reload.

**Try these settings** (`settings/TrySettingsPanel.tsx`) shows which memories a message brings up with the settings on
the page, saved or not. It saves no settings and records no reply; like any search, it can refresh the index. The button
is on the Recall tab; the panel opens beside the form, or above it on a narrow page, where a one-line result also shows
over the form. Pick a chat, then its latest message, an older one, or type one. Nothing is searched while the box for a
typed message is empty or the Extraction tab is open. A search that fails keeps the chosen chat and message, and Retry
repeats it; only a chat that is gone gives way to the newest one, and a line says so when the user or Activity had
chosen it. The panel says what recall searches with, then "Newly
added", "No longer added" and "Added both times", each memory with its match, or why it was left out. A change on the
page is compared with the saved settings. With no change that reaches the chat, a message whose reply is in the activity
log is compared with what that reply got, and the panel says that memories may have changed since. A chat with its own
recall settings keeps them, and the panel names the ones a change on this page will not reach. A chat with only the
older limit on the number of memories (`longTermMemoryMaxChunks`) has no budget of its own to name, so the panel says
that this limit holds. Hidden messages are left out, as in a reply. Edited words to skip are not part of the check until
they are saved, because the index holds the saved ones; the panel says so. Activity opens the panel on one reply through
`tryRequest`; the panel then takes focus once, and the page calls `onTryRequestHandled`.

Inline success messages (`StatusSurface` with the success tone) use the `--ltm-success` token (the accent mixed toward
the editor text, measured at no less than 10.0:1 in the light and 9.1:1 in the dark default theme) and a check
icon, never the bare accent color.
**Results are toasts.** A finished action and its retryable failure show as an Engine toast (`toast` from `sonner`; the
Engine mounts the one `<Toaster>`, the package never mounts one or styles `[data-sonner-toaster]`): `toast.success` for
done (saved, deleted, exported, imported, reset, copied, applied), `toast.error` for a failure the writer can retry, and
`toast.warning` (12 seconds) for "saved, but" results such as a deferred recall rebuild and for partial results (a batch
that only partly applied). Archive is a success toast with an
Undo action that stays 10 seconds; a failed Undo rolls back and the failure toast offers Undo again, and a new batch or a
change of place dismisses a stale Undo. The host announces a toast once, so the package keeps no hidden live copy
(`LiveResult` is gone). A toast outlives its render, so the callbacks behind it read refs for busy locks. When the control
that had focus leaves (a batch bar, an Undo button, a closed panel), focus lands on a control that is still mounted (the
vault search field, the panel's Close button, the review queue, the workbench heading), never `<body>`. These stay inline:
field and form validation, the rename dialog, load errors with Retry, guidance text, the Restore preview, the Vault Fix bar
and integrity status, busy surfaces, the editor's save status word, empty states, blocking reasons, and a
Review run that needs attention (failed, blocked or with messages, which holds Retry failed and Review failed) with the
per-memory results of the source workbench. Loading placeholders and spinners carry `motion-reduce:animate-none`. Counts use the One/Other catalog keys with
`selectLtmPluralForm`, name lists go through `Intl.ListFormat`, and stored codes map to catalog labels instead of
`replaceAll("_", " ")`. Add section refuses an empty key (a name with no letters A-Z or numbers) or a duplicate on
the name field itself: the reason is linked with `aria-describedby` and focus returns to the field.

The Activity page is a list and an inspector (`settings/ActivityView.tsx`; the open event is
`settings/ActivityDetail.tsx`, the sentences are in `settings/activity-text.ts`, and grouping log records into
events is in `settings/debug-activity.ts`). It stays quiet: rows are plain sentences under a heading per day, only an
event that needs attention has an icon, and one line above the list sums up the open problems with a Show button. That
line is about the whole loaded log, so it stays on every filter except Problems; Show clears the search, type and
memory filter. A problem leaves the count when the user hides it ("Hide from Problems", kept in this browser) or, for a
failed background import, when later background imports of the same chat have read every source it failed on; that event then reads
"Failed, fixed by a later run". Either way it stays in the list. An event without the ids of those sources (an older
log) never counts as fixed.

A run counts as a problem when a record in it failed, was cut off or warns about something still open. A warning the run
had already worked around (asking the model again in a simpler way, or finishing an answer that was cut off) does not
count (`eventNeedsAttention`). A failure that
the request, the parser and the run each logged shows once. All and Problems are one joined row; the type and memory filters are
the host's `Select` inside `[data-ltm-activity-type]` and `[data-ltm-debug-memory-filter]`, in a panel behind the Filters
button (`#ltm-activity-filters`). The panel opens by itself when "View activity" on a memory brings the user here, so the
memory it is narrowed to is in view. The open row carries `aria-current`.

Opening an event from the keyboard, or on a narrow page, moves focus to its heading; on a narrow page Back to the list
returns focus to the row.

Retry on a failed import runs one at a time: while one runs, Retry on the other events is unavailable. The page then
looks for the new event for a minute and says so when none arrived. The event on show stays open when the log is read
again, and when there is none to show (a link to an event the log no longer holds, or after Clear) a narrow page goes
back to the list.

The open event leads with its sentence, then the problems with what to try and the one button that helps, then what it
did. For a reply that is one table: the memories added and the ones left out, with relevance on the same percentage
scale as the match strictness and the reason in words; a row opens the memory. The log counts parts of memories
(sections), but the sentence and both headings count memories: a memory with several parts is one row with its parts
under it, and one that was used in part stands under "Added to the reply", where its other parts say "Not added". A line under it says that the memory text is the
one saved now, not the one at the time. Drafts show what was not kept, grouped by reason with optional quotes and
honest truncation counts, and can open Review through the shell's navigation guard. "What the AI was sent" is folded
at the end with Copy text; it says when the text was not kept (older events), was cut, or was removed because a memory
in it was deleted. Details, closed at first, holds the settings used, timings, token counts, the timeline and Copy
JSON. Missing data reads "Not recorded" and is never reconstructed; raw response snippets are only in Copy JSON, never
on screen.

Deleting a memory for good also takes its text out of the log (Archive does not). The event keeps its scores and
counts, and says that the text was removed instead of offering Copy text; an import says the same under "Not kept". If
the log cannot be rewritten, the memory is still deleted and a warning from the Vault or Sources says that the log may
hold its text until it is cleared. Activity keeps saying so above the list, with "Clear activity log…" beside it, until
a later clean-up works or the log is cleared (`[data-ltm-activity-holds-deleted]`). That also covers a delete by another
package, which shows no warning of its own. The notes beside Export and Copy JSON name the memory text.

## State Rules

Keep these states distinct in UI changes:

- loading versus empty
- unfiltered empty versus filtered empty
- request failure versus partial success
- stale, missing, invalid, superseded, and invalidated source evidence
- blocked mutation versus failed mutation
- unsaved changes versus saved navigation
- index building, degraded, stale, corrupt, and failed health
- status load failed (Retry beside the error, no health pill)
- lexical-recall-only warning (one slim line, its own Reindex now button, reachable by keyboard, no (i))
- source task running, cancelled, completed, and completed with failures

A control that starts work stays focusable while the work runs: spread
`lockedActionProps(locked, reasonId?)` from `shared-controls.tsx` (`aria-disabled`, plus
`aria-describedby` for a reason line; `Button` and `IconButton` dim on `aria-disabled`
themselves) and make its handler return early, because Enter and Space still fire
`onClick` and a submit button still submits (see the activation chip's Turn on and Turn off, Reindex, Chat
Settings, Troubleshooting and the activity log options). The same holds in the Vault and Review:
availability Save and Cancel, the rename dialog, and the Review re-extract,
clear-rejected, Retry and delete controls stay focusable while they run. While identity
edits are unsaved, re-extract and clear-rejected share one linked reason ("Re-extract and Clear rejected suggestions
wait until you save or discard your identity choices."), and a stale or blocked change names why Add to memory is unavailable beside it. In Sources a running task of
any kind holds one lock: Import, Refresh, Re-extract (rows, inspector and Retry), the source
picker and the Manage operations stay focusable, point at the always-mounted lock line ("Locked while an
import runs" or "...a re-extract runs"), and send nothing on Enter. Native `disabled` is for permanent
unavailability, such as a host that owns the setting, or input validity such as an empty
name or nothing selected, because it drops keyboard focus.

Every failure state needs its existing retry or recovery path where one exists.
Status and alert semantics, focus behavior, touch targets, labels, and reduced
motion follow `DESIGN.md`; do not create a second UI policy here.

## Change Routing and Proof

Start with the narrowest owner:

- Shell, navigation, dirty state: `LongTermMemoryDetail.tsx`, `LongTermMemoryNavigation.tsx`
- Setup and tour: `Onboarding.tsx` (beats), `onboarding/Tour.tsx` and `onboarding/tour-stops.ts` (tour), `onboarding/progress.ts` (saved beat), `onboarding/Sprite.tsx`
- Workspace layout or pane behavior: `LtmWorkspace.tsx`, then `DESIGN.md`
- Vault behavior: `vault/MemoryVault.tsx`
- Review behavior: `review/ReviewQueue.tsx`, `review/SuggestionList.tsx`, `review/SourceResults.tsx`,
  `review/IdentityRepairItem.tsx`, `review/SkippedSuggestions.tsx`, `review/review-state.ts`
- Source import and task behavior: `sources/SourcesWorkspace.tsx`, `source-task.ts`
- Settings: `settings/MemorySettings.tsx` (page), `settings/settings-rows.tsx` (rows and layout), `settings/settings-form.ts` (form and save data), `settings/settings-entries.ts` (names and values as text), `settings/ExtractionPromptTemplates.tsx`, `settings/ResetSettingsDialog.tsx`, `settings/TrySettingsPanel.tsx`
- Troubleshooting, activity or a chat's own settings: `settings/TroubleshootingPanel.tsx`, `settings/ActivityPage.tsx`, `settings/ActivityView.tsx`, `settings/ActivityDetail.tsx`, `ChatSettings.tsx`
- Shared controls or feedback: `shared-controls.tsx`

Use the narrowest matching regression from `tests/README.md`: loading for
deferred discovery, feedback-clarity for static UI contracts, browser for
interactive workflows, and lifecycle when the exact installed artifact is
part of the claim.

## Review: same person and Rejected

Two views beside Waiting appear only when they have something. "Same person?" lists duplicate trusted
identities, each with Merge and Keep both. Merge opens the real identity-repair preview for that pair (canonical
memory, duplicates to include, content to add, section conflicts) and applies it behind the host confirmation;
"Preview identity repairs" opens the same preview for every pair still offered. A merged repair says a backup was
saved first, with no folder path. The server has no "dismiss" for a pair, so Keep both is stored on this device
only (`localStorage` key `ltm-identity-keep-both`, newest 200 candidate ids) and a one-line hint says so; a pair that
changes gets a new id and is offered again. "Rejected" lists every suggestion the extraction rejected, under its
source, with "Clear rejected suggestions" (which asks in place). Each source is one box with its
name and the clear button on the title band, and each suggestion in it is one row (`RejectedSuggestionCard`): the
proposed content, why it was rejected, the suggested destination, the recommended fix, then Recover manually, Discard
and Open source. A rejection with nothing to recover (its content is only the error text, or the over-limit
`candidate_overflow` reason) offers Discard and Open source, with no Recover manually. Saved identity choices sit under
their source there too.
