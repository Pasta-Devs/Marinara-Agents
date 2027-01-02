# Long-Term Memory Architecture

This is the implementation map. Product intent lives in `../src/engine/packages/client/src/features/long-term-memory/PRODUCT.md`; client interaction rules live in its sibling `DESIGN.md`.

## Boundaries

```text
shared  -> schemas, note types, scopes, settings, validation
server  -> persistence, extraction, retrieval, routes, runtime integration
client  -> vault, review queue, sources, settings, and injection summary
```

The server registers `long-term-memory:recall` (read-only memories for other
packages, from `services/`; see Services for Other Packages) and
`long-term-memory:runtime` (chat recall, receipts and the
vault lock for the Engine; registered host-only, so from Capability API 1.388
other packages get `null` from `services.get`) with the Engine and mounts
privileged routes under `/api/long-term-memory`. Registration is in
`server-entry.ts`; `routes.ts` composes one file per area under `routes/`
(notes, drafts, imports, maintenance, settings), with shared limits, errors and
the post-mutation rebuild in `routes/shared.ts`.

### Shared schema

The shared layer is in `src/engine/packages/shared/src/features/agents/long-term-memory/`.
`schema.ts` is a barrel that re-exports the ten area files in `schema/`, so
importers keep one specifier. A file imports only from the files above it in
this list, so the zod schemas are defined before use.

| File (`schema/`) | Defines                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `primitives`     | note types, statuses, modes, vault folders, ids, subjects, scopes, links and other building blocks the rest reuse |
| `settings`       | global, extraction, retrieval, retention and per-agent settings, and the defaults                                 |
| `debug`          | debug log statuses, phases, errors and events                                                                     |
| `recall`         | usage counts, the last-injection summary and recall attempts                                                      |
| `notes`          | notes, sections, evidence units, events, bulk actions, note transfer and fork, section rename and delete          |
| `indexes`        | index health, chunks, and the embedding, BM25 and graph indexes                                                   |
| `identity`       | identity-repair previews, candidates and conflicts                                                                |
| `drafts`         | drafts, extraction outcomes and diagnostics, rejected suggestions, draft review and preflight                     |
| `sources`        | Engine chat and lorebook previews, source details and source import                                               |
| `backup`         | the backup file                                                                                                   |

### Engine fields read directly

The package reads these Engine-owned values without a declared Engine API, so
`engine-boundary.json` cannot list them.
`tests/long-term-memory-engine-fields.regression.ts` checks them against an
Engine checkout and fails when one is renamed or removed. A failure means Sources
quietly stops finding those summaries, Game chat pieces lose their clock date,
or the built-in assistant starts appearing as a source and place.

| Field or constant                             | Feeds                                                   | Engine definition                                   |
| --------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
| `ChatMetadata.daySummaries`, `weekSummaries`  | day and week conversation summaries                     | `packages/shared/src/types/chat.ts`                 |
| `ChatMetadata.summaryEntries`                 | agent summary entries                                   | `packages/shared/src/types/chat.ts`                 |
| `ChatMetadata.summary`                        | the single legacy summary                               | `packages/shared/src/types/chat.ts`                 |
| `ChatMetadata.gamePreviousSessionSummaries`   | game session summaries                                  | `packages/shared/src/types/chat.ts`                 |
| `PROFESSOR_MARI_ID` (`__professor_mari__`)    | excludes the built-in assistant from sources and places | `packages/shared/src/constants/defaults.ts`         |
| `metadata.gameTime` (`day`, `hour`, `minute`) | the story date of a Game chat's newest piece            | `packages/server/src/services/game/time.service.ts` |

The reads are in `sources/interop.ts`. The long-term fix is an Engine API for chat
summaries, which needs a higher minimum Engine version.

## Server Modules

Server source is in `src/engine/packages/server/src/services/long-term-memory/`.
The top level holds the Engine entry points and helpers used everywhere; each
folder owns one area.

| Folder         | Owns                                                                                                                                                                                                                                                                                                                       | Files (`.ts`)                                                                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| top level      | Engine registration, runtime services, settings, route composition, shared errors and helpers                                                                                                                                                                                                                              | `server-entry`, `runtime`, `package-runtime`, `routes`, `settings`, `default-config`, `service-error`, `ltm-utils`                                                                                                                                      |
| `routes/`      | HTTP handlers, one file per area, the helpers they share (`shared`), and `router`, which serves them through the Engine's `api.registerRoutes` on standard Request and Response                                                                                                                                            | `notes`, `drafts`, `imports`, `maintenance`, `settings`, `shared`, `router`                                                                                                                                                                             |
| `persistence/` | vault storage, atomic writes, the vault lock, mutation journals, index state, the activity index, per-section source contributions, retention, backup and restore                                                                                                                                                          | `storage`, `mutation-transaction`, `atomic-json`, `paths`, `vault-lock`, `vault-snapshot`, `stored-note`, `index-state`, `index-quarantine`, `retention`, `backup-restore`, `restore-recovery`, `activity-index`, `section-contributions`, `story-time` |
| `recall/`      | chunking, keyword, BM25, graph and embedding indexes, ranking, budget, the recall prompt, generation injection, injection receipts and usage                                                                                                                                                                               | `chunking`, `bm25`, `keyword-extract`, `keyword-index`, `hangul-lexical`, `graph`, `metadata-index`, `ranking`, `budget`, `prompt`, `prompt-text`, `retrieval`, `rebuild`, `embedding-adapter`, `generation-injection`, `usage`                         |
| `extraction/`  | evidence-unit extraction, validation and compilation, source processing and hashes, candidate reconciliation, extraction settings                                                                                                                                                                                          | `evidence-unit-extraction`, `evidence-unit-validation`, `evidence-unit-compiler`, `structured-summary-normalizer`, `source-extraction`, `source-processing`, `source-hash`, `dedup`, `candidate-reconciliation`, `scoped-targets`, `extraction-config`  |
| `identity/`    | subject identity (`subject-names`: name text rules; `subject-matching`: the trusted catalog's types, index and matchers; `subject-catalog`: building and loading the catalog and checking stored notes against it; `subject-identity`: resolving a batch's subjects), chat scope and scope links, identity and fork repair | `subject-names`, `subject-matching`, `subject-catalog`, `subject-identity`, `subject-choice-review`, `subject-equality`, `identity-repair`, `note-fork-repair`, `chat-scope`, `scope-links`                                                             |
| `drafts/`      | the draft store, projection and review, applying drafts to notes, rejected suggestions                                                                                                                                                                                                                                     | `draft-store`, `draft-projector`, `draft-review`, `reconciliation`, `rejected-suggestions`                                                                                                                                                              |
| `maintenance/` | integrity checks and repair, note transfer, legacy agent-settings adoption and quarantine, the debug log                                                                                                                                                                                                                   | `maintenance`, `note-transfer`, `legacy-adoption`, `legacy-source-quarantine`, `debug-log`                                                                                                                                                              |
| `sources/`     | Engine chats, summaries and messages read as sources                                                                                                                                                                                                                                                                       | `interop`, `source-identity`                                                                                                                                                                                                                            |
| `services/`    | what other packages can look up through the Engine: recalled memories about the accounts they write as (`recall`), the shareable-memory rule, the reads switch and the reader list                                                                                                                                         | `recall`, `storage-read`                                                                                                                                                                                                                                |

The folders are areas, not enforced layers. `persistence/` still imports from
the areas above it: `storage.ts` uses `drafts/draft-projector`,
`extraction/source-hash`, `identity/chat-scope` and
`maintenance/legacy-source-quarantine`; `backup-restore.ts` uses the draft
store, rejected suggestions, extraction settings, maintenance and the index
rebuild; `retention.ts` and `vault-snapshot.ts` use `recall/`. No lint rule
checks import direction.

## Durable State

The package data root is the `long-term-memory/` folder inside the package's own folder, `package-data/long-term-memory/`
in the Engine's data folder. Every read and write goes through the Engine's `api.files` (Capability API 1.866;
`persistence/package-files.ts` wraps it), with paths relative to the package's folder, so the server imports no
`node:fs`. Only files exist there: a folder appears with its first file. At activation, before anything reads the
memory, `maintenance/legacy-adoption.ts` has the Engine copy the data folder's `long-term-memory/`, where 1.7.0 and
older kept it, into this root once (`files.adoptLegacyFolder`). The Engine checks every copy and leaves the old folder
as it was; a copy that fails its check stops activation, so the package never starts without the memory. Restore
staging and repair backups sit beside the root, inside the package's folder.

```text
vault/{sources,timeline,characters,relationships,scenes,world,threads,tone}/
events/log.jsonl             mutation history, without the text of deleted memories
events/receipts/             idempotency receipts
debug/log.jsonl              diagnostic events
debug/unclean.json           ids of deleted notes whose text that log can still hold, only while that is the case
indexes/                     rebuildable retrieval indexes
drafts/                      proposed changes awaiting review
transactions/                recovery journals
config/                      settings and rejected suggestions
```

Vault notes are the current durable state. The event log records mutation
history. Indexes are derived and rebuildable. Paths must pass the shared safe
path/schema checks; callers do not construct paths from unchecked user input.

A note can carry a story date (`storyTime`): where in the story it happened, in
the story's own words. On a chat piece (a source note) it is the piece's date;
a memory stores only a date the user typed. A chat piece can also carry
`storyTimeScan`, the time jumps found in its text. A date found in the text and
the scan keep the hash of the piece text they were read from, so a changed
piece is read again. When dates disagree, the stronger origin wins: a date the
user typed (`manual`), then a date the Engine holds for the piece's messages
(`world_state`, `game_clock`, `message_time`), then one found in the chat text
(`stated`). A counted date is never stored: `persistence/story-time.ts` works
it out when read, from the chat's pieces in order. While a source file is
damaged, a piece may be missing from the count, so Memories shows only stored
dates. The source hash ignores both fields, so dating a piece never makes it
look changed to extraction. The schema is strict, so an older LTM cannot read a
vault that holds these fields.

Importing a chat piece dates it from what the Engine saved for the piece's own
messages, with no model call (`stampPieceStoryTime` in `sources/interop.ts`). A
Conversation piece gets the real date of its first message, and of its last when
the day differs, in the server's time zone. A Roleplay or Game piece gets the
first and last World State date or time saved on its messages
(`listGameStates`). An Engine without that API offers only the newest snapshot
(`getGameState`), which dates the piece that holds its message when it was
saved on the swipe that message shows now. A Game piece
with no World State date gets the game clock, but only the piece that holds the
chat's newest message, since the clock stands there. Any other piece stays
undated; a date is never copied from a neighbouring piece.

A chat summary (`chat_summary` source note) is dated the same way when it says which messages it covers
(`stampSummaryStoryTime`): a numbered summary takes the date of the messages in its range by the rules above, a
Conversation day summary takes its day, and a week summary takes the seven days from the Monday in its key. A summary
with no range ("last N", an agent summary, an old single summary, a Game session summary) stays undated at import; Find
story dates can still read its text. The messages are loaded only for an imported summary, once per chat, and a failed
read leaves the summary undated without failing the import. `persistence/story-time.ts` counts the transcript pieces,
the ranged summaries and each rangeless summary as separate walks, so a time jump is never counted twice. Find story
dates gives a summary an Engine date only while the chat still holds the entry with the same id, text and range.

Find story dates (`maintenance/story-dates.ts`, routes `GET
/story-dates/scope`, `POST /story-dates/preview` and `POST /story-dates/apply`)
dates the pieces already in the vault. It runs like Tidy with AI: the preview
writes nothing and carries on from `next`, and apply writes the rows the user
keeps and rebuilds the index once. A piece the Engine dates gets an `engine`
row with no model call. The model reads the rest, at most 8 pieces per call,
and only their text: no note ids, no dates already found. Each date, time and
jump it reports must quote the piece. A date or time that is not in its quote is
dropped; a jump whose amount or unit is not in its quote is kept as a vaguer
jump. Each of these is listed under `rejected`, and nothing is filled in by
guessing. Apply checks every row again against the piece's current text and
skips a row whose text changed (`text_changed`), and a `scan` row never
replaces a date the user typed or the Engine holds. A piece that has been
scanned counts as checked even when nothing was found, so the next run skips it
until its text changes. The user sets or clears a piece's date, and removes a
wrong jump, through `PATCH /notes/:id`; a jump removal names the jump's index
and quote, and a jump that moved in between gives 409.

## Write Flow

```text
source material
  -> source extraction
  -> validated evidence units
  -> projected review drafts
  -> user accepts or skips
  -> validated mutation transaction
  -> atomic vault update and event/activity records
  -> index refresh or rebuild
```

Mutation transactions journal the intended file changes, mark indexes dirty,
apply JSON changes atomically, publish events, and leave recovery information
for interrupted work. Review remains mandatory: generation recall never writes
durable memory directly.

A journal that stays behind never undoes a later change:

- A `committed` journal has all its files written, so only its history is still
  to come. Nothing writes the files again, because a later change, or a draft
  saved without a journal, may have replaced them. The next change or the next
  start writes the history, each event where its date puts it in the log. The new
  change's own events always go at the end.
- Any other journal belongs to a failed change that could not be undone, for
  example on a full disk. The next change or the next start undoes it, the newest
  first. A file goes back only when it still holds what the failed change wrote,
  or cannot be read. A file that the change never reached, or that something else
  has written since, stays as it is. So does one that a later saved change also
  wrote, or that a saved change with any date changed in the same way.
- When undoing changed a file, `commitLtmMutation` refuses the new change once
  (`ltm_earlier_change_undone`), because the caller made it from what the failed
  one left. While undoing fails, every change fails. The identity and fork repairs
  do the same (`settleLtmMutations`) before they copy the vault, because putting
  that copy back would also put the failed change back.

Before compiling, source extraction recalls existing memories that match the
source, bounded by a fixed window (12 chunks, 4,096 tokens; the stored
`existingNoteMaxChunks` and `existingNoteMaxTokens` values are ignored). The server uses them to drop duplicate details and to pick
the memories a new unit updates. They are never sent to the model.

Memories from chats decides whether chats are imported in the background and
whether low-risk proposals are accepted. The global choice is the two extraction
settings `autoImportChatSources` and `autoAcceptSafeChanges`; a chat can
override it with the chat-metadata key `longTermMemoryChatMemories` (`manual`,
`review` or `save`; unset or unknown uses the global settings).
`resolveLtmChatMemories` in the shared `runtime-settings.ts` resolves the chat's
choice against the global settings for the arm check in `generation-injection.ts`,
the background job's re-check and accept step, a Sources import from one chat
and a source note's re-extract. The Engine passes only the recall keys to Chat
Settings, so `GET /chat-memories/:chatId` (`routes/settings.ts`) reads the
chat's choice for the panel.

Each background run records an `auto_import` event with the source ids it failed
on and the ones it read to the end (`details.failedSourceIds` and
`readSourceIds`). Activity calls a failure fixed only when later runs for the
same chat and source kind have read every id it failed on. The log cuts lists at
80 items, so a longer list of failures is left out, and an event without the
list keeps its Retry.

Hide remembered messages from the AI hides a piece's messages only after its
memories are saved: a source note with a pending draft keeps its not-yet-hidden
messages, and accepting, skipping or deleting that draft runs Hide again for the
note (`hideImportedMessagesAfterReview` in `sources/interop.ts`). The extraction
form saves the two flags of the shown choice, and an import follows a chat's
override only when every row comes from that chat.

## Backup and Restore

`backup-restore.ts` exports notes, drafts, rejected suggestions, and package
settings, and validates imports before publishing restored data. Restore stages
the replacement data and journals root swaps; `restore-recovery.ts` recovers
interrupted restores during storage initialization. The journal is written before
either hidden copy (`restore-staging`, `restore-previous`) exists, and both are
named by the journal's id, because a rollback finds them by nothing else. Delete
all data goes through the same path. Keep backup/restore changes
aligned with storage initialization and the storage and backup regression tests.

A restore reads the settings in a backup the way the settings files are read
(`splitUnknownLtmSettings`): it skips what this version does not know and brings
the memories back. The skipped values are written to the settings files, where a
version that knows them finds them again. Retention waits while its file holds a
limit this version cannot use, after a restore too. A damaged setting, a
different `version`, or an unknown field in a note or the backup itself still
refuses the whole backup. An unknown field in a draft is dropped and the rest of
the backup restores. 1.8.6 and older refuse one for an unknown setting as well.

Reset to defaults (`POST /settings/reset`) writes the default settings but keeps
the user's own prompt templates, no longer picked for any kind of chat, and a
retention setting it can read, which no page shows. An
`extraction.json` that cannot be opened stops the reset before it writes
anything. One that opens but is damaged (not JSON, or with a value the schema
rejects) is first copied to `config/extraction-damaged-<time>.json`; the reset
then keeps every template that is valid by itself, and the log names the copy.
Memory settings can offer this only when it was open before the damage: a page
opened later cannot load the settings and shows only Retry. After a restart a
damaged `config/settings.json` stops the route too, because `initializeLtmStore`
reads that file first.

## Recall Flow

```text
recent chat messages + chat settings
  -> chat mode and scope resolution
  -> direct metadata, keyword/BM25, and embedding lanes
  -> reciprocal-rank fusion
  -> scope/status filtering and token budgeting
  -> linked recall: near-miss memories behind explanatory links from recalled ones
  -> serialized prompt artifact at pre-generation
  -> receipt/debug/activity accounting
```

Recall reuses the parsed recall index while the index-state revision, the
`recall.json` file identity and the stop words are unchanged. Each package
mutation bumps the revision under the vault lock and `invalidateLtmVaultSnapshot`
drops the cached index, so a mutation or repair is never served stale. The cached
index is used only while the index state is clean. The integrity check clears a dirty flag, as that load does, when
the indexed text still matches the vault. Each process's first recall
checks the whole vault, which catches notes edited outside the package before it
started. Notes edited outside the package while it runs, or by a second process
on the same vault, are seen after a restart or that process's next mutation. A
rebuild embeds only chunks whose `textHash` is new when the previous index shares
the embedding space.

Draft apply and source extraction schedule the rebuild in the background
(`rebuild-job.ts`) instead of running it before they answer. The job starts 1 s
after the last request, or 10 s after the first one during a steady stream, and
holds the vault lock only to read the notes and to publish; while it embeds,
saves, recall and debug writes go ahead. A write in between moves the
index-state revision, so the job publishes nothing and builds again, reusing the
vectors it embedded. Recall, extraction, the Engine refresh and the integrity
check run a scheduled rebuild at once and wait for it before they take the vault
lock, so they never read an index older than the notes. Waiting for the job while
holding the vault lock would deadlock, so `flushLtmIndexRebuild` throws there.
Editor, settings, scope-link, repair, restore and explicit rebuilds still run
under the lock, because their responses carry the rebuild's result.

The retrieval entrypoint is `retrieval.ts`; ranking and budget behavior are in
`ranking.ts` and `budget.ts`; the linked-recall lookup is in `graph.ts`; host
injection and receipts are in `generation-injection.ts`.

While recall explanations are recorded, each reply's recall writes one
`recall_explanation` debug-log event. A request in the Engine's debug mode
writes one too. Only the user's own switch ("Record recall explanations", for
every chat or for this one) adds the two things the Activity page needs besides
the scores:

- `details.queryMessageId`: the chat message the reply answered, the newest one
  recall searched with. The Engine passes recall the text of the history without
  message ids, so `recalled-message.ts` finds the message in the stored chat by
  its text, allowing only for the time, name and day lines the Engine adds. Text
  that matches several messages, or not the last visible one, must also follow
  the same earlier messages. When that leaves any doubt, the chat cannot be
  read, or reading takes longer than 500 ms, the field is left out: the
  "Try again" button built on it must never open another message.
- `details.sentText`: the memory text the AI was sent, in pieces of 1,000
  characters to be joined as they are. It is cut at half the event size limit
  (32 KB), and `details.sentTextCut` then says so.

With the switch off no message is looked up and no memory text is kept, in debug
mode too. The lookup runs beside retrieval, so it holds the reply only for the
time it outlasts it (it stops at 500 ms), and it never fails a recall. An event
that has no room left for the text keeps its other details and goes without it.

Deleting notes for good rewrites the log in the same vault lock
(`removeLtmNotesFromDebugLog`, called by `deleteNotesPermanently`). Archiving a
note or taking it out of one chat leaves the log alone. Lines that need no change
stay byte for byte. Before it starts it writes the ids of the notes and of the
sources they came from, without any text, to `debug/unclean.json`, and removes that
file once the log is clean. So a clean-up that failed is done again by the next
delete or the daily retention run, also after a restart. While the file is there
`GET /debug-log` answers with `holdsDeletedText`, whoever deleted the notes; while a
clean-up runs it waits for the outcome. Two cases are left. A server that stops
between the delete and that first write forgets the clean-up. And a file that
cannot be read names nothing to look for, so it stays until the log is cleared.

- A recall that used a deleted memory loses all of `sentText`, because the text
  can be cut and so cannot be split per memory, and gets `sentTextRemoved`. The
  row of the memory loses its `reasons`, which quote matched names and keywords.
  Memories cut from the 80 listed rows are named in `sentTextNoteIds`, so that
  deleting one of those finds the text too.
- Every event of an extraction that wrote or dropped a deleted note, or read a
  source it came from, loses the model's words: the reply excerpt, the summary, the
  messages and quotes of dropped candidates, and the quoted start of a reply that
  could not be read. It gets `textRemoved`. Ids, codes and counts stay.
- An event recorded after the delete, by a reply or extraction that was still
  running, is checked against the vault first. A recall goes without its text when
  a memory it used is gone, an extraction when its source is gone.

Some text names no note, so it stays until the log is cleared or trimmed:
errors from the AI provider, errors of a tidy or repair run, and a deleted
memory's name inside the text of another memory. A memory that outlives one of
its sources keeps the text earlier replies were sent, with that source's part in
it. A run that only compared its candidates with the memory is left alone. If the
rewrite fails, the delete stands and its response says `activityLogCleaned:
false`, which the client shows as a warning. The next delete and the daily
retention run try again, as described above.

The same delete takes the text out of the mutation history, `events/log.jsonl`
and the activity index made from it (`removeDeletedLtmNotesFromHistory`):

- Every event of a deleted memory loses its payload, except the ids that say what
  it was called before and which memories were detached. The type and the date
  stay, so the History in Memories still lists what happened. A `.deleted` event
  is written without the memory's text.
- When a source is deleted, the older events of memories written from it lose
  theirs too, also for a memory the person chose to keep. What that memory says
  now is in its latest event.
- The log is read newest first, because an id can be used again and a rename
  moves a memory to another id. Only events from before a delete are about the
  memory that went.
- The log itself names what was deleted, so each run covers every delete in it.
  `retention.ts` runs it at every start and daily. That finishes a run that
  failed, and removes the text left by versions before this one. A failure is
  logged and shown nowhere, because a later run repairs it. When the event of the
  delete could not be written, that is the first run after the next change or
  start has written it.
- An append that stops halfway leaves part of an event and its journal. The next
  change or start removes that part when it writes the missing events, because the
  next event would join it and a delete recorded there would go unseen.

Copies outside the two logs keep their text: exported logs and backups, repair
backups, quarantined files, and suggestions in Review about the memory, which
expire after `auditWindowDays`. So does a line in the log that is not a readable
event.

`recallForReply` in `generation-injection.ts` is the one place that turns a chat,
its messages and the settings into a selection: which messages are searched, the
branch and its inherited notes, the chat's own recall settings, ranking and
budget. A real reply calls it, then writes the artifact, the receipt and the log.
`POST /settings/try` (`recall/try-settings.ts`) calls it with unsaved settings
and writes none of those. Like any search, it can refresh an index that is out
of date. The request names a chat and one of its messages, or
carries a typed text; it is strictly validated and limited to 128 KB. Hidden
messages are dropped first, then the chat's own Context Message Limit applies,
as in the Engine. The answer holds the selection, the nearest memories left out
with the reason, and what to compare with. A change that reaches the chat is
compared with the saved settings. With no such change, the comparison is the
logged reply, when Activity recorded one for that message (`queryMessageId`).
The log lists at most 80 memories of a reply; for a reply that got more there is
no comparison, as the rest would read as newly added.

What can still differ from a real reply:

- Text the Engine changes while it builds the prompt: macros and attachments.
- Which older messages the Engine sends when recall reads more of them than the
  chat's limit leaves: it adds up to ten pinned messages, can drop old ones in
  steps, and caps the already summarized messages of a roleplay.
- What the Engine adds to a Conversation chat before a reply: recall then searches
  messages that carry their date, time and speaker's name, and not those of days
  that a summary already covers. Try searches the plain messages.
- Unsaved words to skip, because the index holds the saved ones.

The recall style is stored as `longTermMemoryRecallStyle` with its weights. An
adjusted style is stored as `custom` plus `longTermMemoryRecallStyleBase`, the
style it started from. Recall ignores the base; only Memory settings reads it,
and settings saved without it show the closest style.

A backup leaves the base out, because 1.8.6 and older refuse a whole backup over
a setting they do not know. Restored settings show the closest style. Any other
new setting written to a backup makes those versions refuse it too.

## Embedding Source

Recall embeddings come from the Engine agent config for `long-term-memory`,
falling back to the default connection (Connections → Semantic Search
(Embeddings)). The package resolves that source through
`resolvePackageEmbeddingAdapter()`; the "Extraction connection" in Memory
Settings only drives extraction. The built-in fallback is MiniLM, which is
trained on English, so Korean, Japanese, Chinese or mixed-language vaults
should set a multilingual embedding model on that connection, such as
`BAAI/bge-m3` (which needs no query or document prefixes). Keyword and BM25 lanes only match within one language, so a
multilingual vector lane is the only cross-language bridge.

`GET /status` reports `indexes.embeddingSource` (the label of the source
recall would embed with now) and `indexes.indexedEmbeddingSource` (the label
stored with the vectors). `embeddingsAvailable` is true only while the stored
`spaceId` matches the current adapter's `spaceId`; after a source switch it
reads false. The next recall answers from the keyword lanes and schedules a
background job that re-embeds the vault; an Engine refresh or reindex re-embeds
it before answering and stops that job. The job also stops, without trying
again, when a write lands while it embeds. The labels
are display text only: the clients show the "source changed" note from
`embeddingsAvailable === false`, because a renamed connection keeps its
`spaceId` (vectors stay usable) while a switched sidecar model keeps its
label.

## Services for Other Packages

Other packages look these up with `api.runtime.services.get(key)`. The Engine
does not say who asks, so `caller` is the name a package gives itself. Each read
is a debug-log line ("Read by another agent" in Activity), and Memory settings
lists the ten names that read most lately, so Clear log empties that list.
Sharing is set per Agent (`longTermMemoryPackageAccess`, one `{ read, add }` row
per Agent id). Recall gives nothing to an Agent whose read switch is off, to an
Agent not in that map, and to a call without a valid `caller`. The map starts
from the two older global switches, once, at activation: each Agent LTM knows
(`LTM_PACKAGE_AGENTS`, Slurp and Noodle until the Engine can list installed
Agents) gets what the switches gave it. The settings file still carries the two
switches as a summary of the map: read is on only while every known and listed
Agent may read, and add only while Slurp may add. An older LTM version cannot tell Agents
apart, so it then lets any caller read, as it did before; turn reading off for
an Agent and the older version lets none read. A switch an older version turns
off stays off for every Agent after upgrading.

`long-term-memory:recall`, version 1:

```ts
recall({
  caller?: string,         // up to 64 letters, digits and . _ : -, else dropped
  queryText: string,       // 1-8,000 characters: what the package is about to write
  characterIds?: string[], // the accounts it writes as, up to 20
  personaId?: string,      // only when the persona's own account writes
  mode?: "roleplay" | "conversation",
  maxTokens?: number,      // 50-4,000, default 800
  whole?: boolean,         // default false: whole memories instead of ranked parts
  excludeFrom?: string[],  // callers whose intake records are left out, up to 10 names like `caller`
  signal?: AbortSignal,
}): Promise<{ version: 1; sections: { noteId; type; title?; text }[] } | null>
```

- `null` for invalid input (no query, or no character or persona), an aborted
  call or reads turned off; `{ version: 1, sections: [] }` when nothing matches.
  Other errors are thrown; malformed vault files are skipped, as in chat recall.
- Sections are memories available to the named characters or persona
  everywhere: never limited to a chat or group, archived, game-only or tone
  memories. A character or relationship memory comes back only when one of its
  subjects is a named account. Resolved threads and events are included.
- Order: thread, timeline_event, relationship, character, world, scene, and
  within a type the order chat recall ranks them in (the user's recall
  weights). `text` is the recalled part of each memory, within `maxTokens` and
  at most 20 recalled parts in all. Recall receipts and usage are not touched.
- `whole: true` returns every memory that passes the rules above with all its
  text instead of the parts that fit `queryText`: no ranking and no
  embeddings, but `queryText` is still required, so one call serves both
  modes. Order is the type order above, then newest first (`updatedAt`). A
  memory is added while its estimated tokens still fit `maxTokens`; one that
  does not fit is skipped, never cut, and later smaller ones can still fit.
  At most 20 sections. An older Long-Term Memory ignores `whole` and answers
  with ranked parts.
- Sections that only hold records the `excludeFrom` callers added through
  `long-term-memory:intake` are left out, and a memory with nothing else left
  is not returned. A section that also holds a chat memory or a manual edit
  stays. An older Long-Term Memory ignores `excludeFrom`; a malformed name
  makes the call invalid (`null`).
- A new section field can be added without a version change; removing or
  renaming one raises `version`.

`long-term-memory:intake`, version 1, lets a package add what it knows about a
character. Only `caller: "slurp2"` is accepted. The name is self-reported, so
Slurp's own "Can add" switch in the per-Agent map (off by default) is the real
gate; an Engine-supplied caller id is the upgrade path.

```ts
submit({
  caller: "slurp2",
  recordId: string,        // 1-100 characters, the package's own id for the record
  characterIds: string[],  // 1-2 distinct character ids the line is about
  text: string,            // 1-1,000 characters; line breaks become spaces
  signal?: AbortSignal,
}): Promise<{ version: 1; status: "applied" | "unchanged" } | null>

retract({ caller: "slurp2", recordId: string, signal?: AbortSignal }):
  Promise<{ version: 1; status: "retracted" | "missing" } | null>
```

- `null` for invalid input, another caller, a character the host does not
  have, an aborted call or adding turned off (also for `retract`: memories
  already added stay). The switch and the signal are checked inside the vault
  lock. `submit` is also `null` when every named character's `char_slurp2_`
  memory from an earlier record was archived or narrowed by the user: intake
  leaves those alone. Other errors are thrown.
- Each record is a source note `ltmPackageSourceNoteId(caller, recordId)`
  (`source_pkg_slurp2_` and a hash) with `package_record` provenance
  `slurp2:<recordId>`, scoped to the named characters. Its line goes through
  the usual draft and apply path into a `from_slurp2` section on each
  character's own character memory (one scoped to that character alone), or a
  new `char_slurp2_` memory when there is none.
- Submitting the same text for the same characters again is `unchanged`; new
  text or characters replace the old line everywhere it went. `retract`
  removes the line and keeps the memory's other sections; a memory left
  empty is deleted with its source. It checks the whole vault before its
  first write, so an unreadable note makes it throw without changing
  anything.

## Scope and Safety

Scope resolution is shared between chat context and server retrieval. Changes
must preserve isolation between chat, character, lorebook, persona, universe,
and global targets. Inspect shared `scope.ts`, `identity/chat-scope.ts`, and
`extraction/scoped-targets.ts` before changing identity or visibility behavior.

Any installed package can look up a registered service, so whatever `services/`
hands out lists only memories available to the named characters or persona
everywhere: never memories limited to a chat or group, imported sources,
archived or game-only memories, drafts, or the vault folder. The intake
service writes only `from_<caller>` lines on character memories scoped to the
named characters, through its own source notes.

For storage or recovery changes, inspect `paths.ts`, `atomic-json.ts`,
`mutation-transaction.ts`, `vault-lock.ts`, `restore-recovery.ts`, and the
storage regression tests. For extraction changes, inspect the evidence-unit,
draft, reconciliation, and source-processing modules. For recall changes,
inspect retrieval, ranking, indexes, budget, and generation injection together.

## Verification

Use the narrowest relevant LTM regression first, then run the complete LTM and
repository gates when release artifacts or package contracts change. The test
ownership matrix and commands are maintained in [`../../../tests/README.md`](../../../tests/README.md).
