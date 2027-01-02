# Long-Term Memory

Long-Term Memory is a server-backed Agent package that proposes durable memory
changes for review, stores accepted notes in a package-owned vault, and recalls
scoped context during pre-generation.

## Start Here

- [`manifest.json`](manifest.json): package, capability, permission, and artifact contract.
- [`src/engine/packages/client/src/features/long-term-memory/PRODUCT.md`](src/engine/packages/client/src/features/long-term-memory/PRODUCT.md): product behavior and boundaries.
- [`src/engine/packages/client/src/features/long-term-memory/DESIGN.md`](src/engine/packages/client/src/features/long-term-memory/DESIGN.md): client layout, accessibility, and local UI patterns.
- [`docs/UI.md`](docs/UI.md): client surfaces, workflows, states, and UI test routing.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): server, shared-domain, storage, extraction, and recall flow.
- [`../../tests/README.md`](../../tests/README.md): test ownership and Engine-backed commands.
- [`CHANGELOG.md`](CHANGELOG.md): released package behavior.

## Automatic Memories

Memories from chats (Memory settings → Extraction) turns on background import:
Collect them, I'll review imports new message pieces into the Review, and Save
them for me also accepts the low-risk suggestions. Chat summaries are not read
in the background unless Read from is Summaries, in Memory settings for every
chat or in one chat's Chat settings; then a chat reads its finished summaries
instead of its messages, never both. A chat's own choice wins over the global
one, and Mari's setup asks about Memories from chats in its How step. A chat's
Chat settings also has Save new memories to: new memories stay in that chat
unless you pick other chats, characters or personas there, and the pick applies
only to memories made afterwards.

In Sources, Chat messages does not list messages you hid from the AI by hand. They
appear only in the "Hidden messages" window for the chat or branch you are viewing, where you can unhide them; once unhidden
they are listed and imported like any other message.

To take a chat piece, chat summary or character off a Sources list without importing it, press "Hide from list"
on its row (the crossed-out eye on a wide panel, or in More actions on a narrow one), or tick several rows and press Hide selected. Hidden rows leave "Ready to import" and
"Already imported", their counts and background import. They wait in the "Hidden" group at the foot of the list, where
you can press "Show in list" to put them back, or import one from its row. Lorebook entries cannot be hidden.

## Review

Suggestions wait in Review until you add or discard them. They are listed by source, and the one you pick opens beside
the list, or in place of it on a phone. "Results" on a source shows what the AI kept, left out and found already saved.
"Details" holds a suggestion's confidence, risk, keywords and links.

Each section of a memory can hold up to 20,000 characters and details from up to 100 chat pieces, and a memory can have
up to 250 links. When a new detail does not fit, it waits in Review and says that the memory is full. Changes that rely
on it wait with it, and the rest of that chat piece is saved. Remove some of the memory's text or links in Memories,
then add the suggestion.

## Activity

Activity lists what memory did, by day. Open a reply to see which memories it used and which were left out. "Try again
with current settings" opens the message it answered in Memory settings. You can retry a failed background import, and
hide a problem you have dealt with.

While "Record recall explanations" is on, the activity log also keeps a copy of the memory text sent with each reply.
Deleting a memory for good removes the text of replies that used it, and the memory's own text from its change history.
If the activity log cannot be updated at that moment, Activity says so and it is tried again once a day.
"Export full log" and "Clear activity log" are under Log options; read an exported log before you share it, because it
can contain story text.

## Memory settings

Memory settings holds the defaults every chat uses unless it has its own. Pick one of four recall styles, then move the
four sliders under it if you want something in between. A changed setting shows what it was, with Undo.

"Try these settings" shows which memories a message brings up with the settings on the page, before you save them. Pick
a chat and one of its messages, or type one. It does not save your settings or write a reply.

"Reset to defaults" lists what it will change first. It keeps your memories and your own prompt templates.

## Setup and Tour

Mari, the archivist, walks you through setup in four short beats (Hello, How, Head start, Done). Setup never opens on
its own: it starts from the empty Vault's "Set up memory", the chat drawer's "Off · Set up" chip, or "Run setup again" in
the Help menu and in Memory settings' Troubleshooting, and closing it with Later resumes at the same beat. An optional eight-stop tour then shows the Vault, Sources, Review,
linked memories, background reading, what the last reply used in the chat, and Settings. While a chat is being read, the Memory page header
shows a "Reading the last reply…" chip. Mari animates, and holds a still picture when your system asks for reduced
motion. See [`docs/UI.md`](docs/UI.md) for the details.

## Memory Vault

The Memories page (the Memory Vault) lists every stored memory and has a List / Graph / Timeline switch in its header. The Graph opens on one memory
and the memories linked with it, two steps out, with "Whole Vault" for everything, filters for the kind of memory
(People, Story, Threads, World), importance, sources and archived memories, and a "Used in the last reply" filter that rings what
the last reply in the open chat used. The Timeline lays the memories out by when they were added or by their story date (an upright list on a phone), with a details
panel under it (a bottom sheet on a phone). It works at phone width, in both themes and in Korean. See
[`docs/UI.md`](docs/UI.md) for the details.

Each memory shows its story date (where it sits in the story's timeline) and where that date came from, and you can
type your own. Find story dates, in the Vault's ⋯ menu, dates the chat pieces and chat summaries that have no date
yet: it reads what the Engine saved (World State, the game clock, message times) and asks the AI for dates and time
jumps in the text, and you choose which rows to save. Timeline memories reach the AI with their dates.

A character memory has Tidy sections in its ⋯ menu. Your extraction model rewrites the sections so each
detail appears once, in the section it belongs to, and lists the contradictions it finds. It does not pick a side:
both statements stay in the text until you edit one out. You see each section before and after, and nothing changes
until you choose Apply. A section whose text the rewrite changed counts as edited by hand, so deleting the chat
pieces it came from no longer removes its details, and reading those pieces again does not bring the repeats back
unless their text changed. Sections the rewrite left as they were stay linked to their chat pieces and keep updating
from them. Leaving a section out of the rewrite removes it, and its chat pieces are not added back unless their text
changed, so check that its details appear elsewhere before you apply. When
suggestions waiting in Review add to a section the rewrite removes, Apply refuses until you review them.

## Source Layout

```text
src/engine/packages/
├── client/   React capability UI and chat settings
├── server/   storage, extraction, retrieval, routes, and runtime services
└── shared/   schemas, scope rules, constants, and shared types
```

`assets/onboarding/` holds the archivist pictures for setup and the tour. The
package ships every `.webp` in that folder as a served asset.

The root `client.js`, `server.mjs`, and `agents.json` files are generated
artifacts. Change source under `src/`, rebuild the package, and validate the
result; do not edit generated files directly.

## Package Contract

The package contributes an Agent in the `pre_generation` phase through the
`chat-settings` slot, and shows what the last reply used and saved in the chat's Agent activity panel (`chat-activity` slot). It supports Conversation, Roleplay, and Game modes,
requires Engine `>=2.5.3 <4.0.0` with Capability API 1.877 (the first Engine
release after v2.5.4), and requires restart after installation or runtime
changes. It keeps the memory in `package-data/long-term-memory/long-term-memory`
in the Engine's data folder, through the Engine's `api.files`. Its first start
copies the data folder's `long-term-memory` folder, where 1.7.0 and older kept
the memory, into it once and leaves that folder as it was.
