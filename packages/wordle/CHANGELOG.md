## 1.2.1 — 2026-12-29

- The description writes Marinara's menu names with a capital only at the start, as Marinara does now: "Chat settings". Nothing else changes.

## 1.2.0 — 2026-12-28

- New name: Five Letters. Nothing changes in play, and your streaks, results and saved games stay.
- The command is /fiveletters now. Quick replies that use the earlier command keep working.

## 1.1.5 — 2026-12-23

- Five Letters also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the Five Letters they have.

## 1.1.4 — 2026-12-17

- Nothing changes in play. Character hooks the game never used are gone from the shared host code it builds from.

## 1.1.3 — 2026-12-15

- Nothing changes in play. The game's client code now comes from code the other turn games share, in place of its own copies.

## 1.1.2 — 2026-12-15

- Nothing changes in play. Two small checks in the code now come from a helper other packages share, in place of Five Letters' own copies.

## 1.1.1 — 2026-11-19

- Changed: "End game" asks in Marinara's own dialog in place of the browser's.

## 1.1.0 — 2026-11-15
- With the chat's Five Letters switch on in Chat Settings, a character can start today's Five Letters by asking you to play. The game is set up like one you start yourself: this chat's word of the day, everyone's streak, and only the characters who haven't played yet. Nothing starts if you've already had your go today.
- Characters' guesses no longer each post a chat line, so a full table doesn't flood the chat while it races. Needs Marinara Engine with Capability API 1.827; older versions behave as before.
- Fixed: the setup screen lists characters by name again on Marinara Engine versions that load the character list one page at a time.

## 1.0.0 — 2026-11-14
- New Conversation game: a daily word race for you and up to seven characters, from its slash command or the games picker.
- Each chat has its own word of the day, and the day rolls over at your local midnight.
- Everyone guesses the same word on their own board, one guess per turn. The table sees each player's colors but not their letters until the game is over, and the fewest guesses wins.
- Each seat gets one go a day. Today's results and daily streaks are kept per chat, and characters can talk about how their own game went.
