# Memory-nag release notes

## 1.3.2 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Create memories", "Memory nags". Nothing else changes.

## 1.3.1 — 2026-12-23

- Memory Nag also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the Memory Nag they have.

## 1.3.0 — 2026-12-17

Memory Nag now saves open threads by default: promises not yet kept, errands, debts and deadlines, planned visits, secrets, unanswered questions. It no longer fills the vault with things that already happened. Each memory says what is pending and what would settle it, and threads are resolved once the story settles them. Chats that kept the old default prompt switch to the new one; a prompt you wrote yourself stays. Scans no longer show the model when each message was sent, so memories stop taking the real date as the story's date. Older memories stay in the vault until a scan resolves them. (#2949)

## 1.2.4 — 2026-12-16

The Vault, the expanded memory and prompt editors, the macro reference and the Creating Memories window now open as Marinara Engine's own dialogs. Escape, the back button and a press outside close only the window on top, so pressing Escape in a delete confirmation no longer closes the Vault behind it too. The Messages to process and Vault character dropdowns use the Engine's dropdown on Engines that have one.

## 1.2.3 — 2026-12-15

Memory Nag now sends its requests through Marinara Engine's own request code, so they carry the headers the Engine expects. On an Engine that keeps admin access in a browser cookie, the vault, recalls and message-range scans now load in a remote browser instead of failing with an access error.

## 1.2.2 — 2026-12-07

Vault scan connection in Chat Settings now opens Marinara Engine's shared searchable model picker instead of a plain browser dropdown, matching the rest of the settings interface. Older Engine builds keep the previous dropdown fallback.

## 1.2.1 — 2026-10-20

Memory Nag now uses Marinara Engine's own libraries and data cache for its screens instead of carrying copies of them, so the download is smaller. It needs a Marinara Engine release after 2.5.0. On 2.5.0 and older, the version you already have keeps working. (#1487)

## 1.2.0 — 2026-10-13

Scans now read Roleplay whispers the way the Engine's own agents do, marked private with who they were for, so a promise made in a whisper can become a memory. A message that is only a whisper is no longer read as empty. This needs a Marinara Engine that shares whispers with Agents; older versions keep reading public messages only.

## 1.1.3 — 2026-10-01

The description now says what it does in plain words.

## 1.1.2 — 2026-09-13

Automatic scans wait while a manual message-range scan is active, avoiding duplicate model charges between batches. Finished, stopped, failed, and abandoned scans release the guard without losing checkpoint progress.

## 1.1.1 — 2026-09-11

Send the saved admin secret on plain-HTTP remote clients too, matching the Engine, so Create Memories no longer fails with an X-Admin-Secret error on LAN and Termux setups.

## 1.1.0 — 2026-09-09

Choose all unprocessed messages or a specific message range when creating vault memories, so long chats can skip stale history. Closing the progress or prompt window keeps the underlying chat settings open.
