## 1.0.7 — 2026-12-29

- The description writes Marinara's menu names with a capital only at the start, as Marinara does now: "Chat settings". Nothing else changes.

## 1.0.6 — 2026-12-23

- Blackjack also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the Blackjack they have.

## 1.0.5 — 2026-12-17

- Nothing changes in play. Character hooks the game never used are gone from the shared host code it builds from.

## 1.0.4 — 2026-12-15

- Nothing changes in play. The game's client code now comes from code the other turn games share, in place of its own copies.

## 1.0.3 — 2026-12-15

- Changed: on the setup screen, Dealer and "Decks in the shoe" open Marinara's own dropdown in place of the browser's.

## 1.0.2 — 2026-11-19

- Changed: "End game" asks in Marinara's own dialog in place of the browser's.

## 1.0.1 — 2026-11-15
- Fixed: the setup screen lists characters by name again on Marinara Engine versions that load the character list one page at a time. (#2318)

## 1.0.0 — 2026-10-22
- New Conversation game: play Blackjack against the house with up to six characters, from /blackjack or the games picker.
- Pick a character to deal and call each round in their own voice, or let the house deal silently.
- Hit, stand, double down, and split a pair once. Blackjack pays 3 to 2, and the dealer can hit or stand on soft 17.
- Set the starting chips, minimum bet, decks in the shoe, and an optional round limit.
