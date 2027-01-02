## 1.10.0 — 2027-01-02

- "Expand with AI" is now "AI tools" and does more. Edit places rewrites places you already have, such as "it is winter now". Link lore suggests lorebook entries for your places. Both show every change, and only what you tick goes on the map.
- Add places can put new places next to the chosen one, for example a second world.
- Everywhere inside: one lore link can count for every place inside a building or town. Tidy links finds links you can replace this way.
- Places on the maps are round markers with full names. The whole map fits on the screen.
- Double-click a place on the story map to go inside. The editor's More menu opens the World Maps settings.
- The story model gets up to 100 known places instead of 50, as a shorter list.
- On a phone, the first tap on a place in the editor selects it, and the second opens its details.

## 1.9.4 — 2026-12-30

- Map generation reads your lorebook entries, character cards, game setup and scenario whole. Before, each lorebook entry was cut after 1,000 characters and the setup with its cards after 16,000, so details near the end never reached the map. A map made from many long entries sends more text to your model. (#3145)
- A generation no longer stops because its prompt is longer than a fixed length. If the prompt does not fit your model, the character cards get shorter first, then the longest lorebook entries. An entry is left out only when shorter entries are not enough, and the instructions stay whole. (#3145)

## 1.9.3 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Connection override", "Pipeline phase". Nothing else changes.

## 1.9.2 — 2026-12-23

- World Maps also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the World Maps they have.

## 1.9.1 — 2026-12-18
- The last three dropdowns that were still the browser's own are now the one Marinara Engine uses, like the editor's in 1.9.0: Prompt option and each location type's semantic base kind on the agent page, and Show in bar in the Story Location bar's options. On a phone they open as a sheet from the bottom. The choices and what they save are unchanged. (#2987)

## 1.9.0 — 2026-12-17
- The dropdowns in the map editor and the map library are now the one Marinara Engine uses: a list next to the field on a computer and a sheet from the bottom on a phone, with a search box once a list has eight choices or more. The agent page's Connection Override changes with them, because it is the same field as the editor's AI connection. This needs a Marinara Engine with capability API 1.865 or newer, which opens these dropdowns above the full-screen editor; an older Engine keeps the World Maps it has. (#2966)

## 1.8.2 — 2026-12-15
- A tidy-up ahead of Marinara Engine's native app: World Maps now uses the value checks every package shares instead of its own copies, and drops code nothing used. Maps, travel and the editor work as before.
- A few icons are drawn slightly differently, because they now come from the newer icon set Marinara Engine ships.

## 1.8.1 — 2026-11-17
- World Maps reads and saves its agent settings again when Marinara was installed with its Android app. Before, the Engine there refused those requests with "401: Android local authentication required", so map building could not find its connection and its settings were not saved. They now carry the app's local secret, as the `mari` command's do.

## 1.8.0 — 2026-11-01
- **The Story Location bar always shows where you are.** In a deep map the bar used to show the path from the top, so the place you are actually in was cut off. It now shows as much of the path as fits, ending with your current place and starting with "…" when places above are left out. Open the bar to see the full path, and choose what the bar shows: as much as fits, your current place only, your place and the two above it, or the full path as before. The choice is kept on this device; hovering the bar still shows the full path.

## 1.7.1 — 2026-10-23
- Require the Engine version that supplies agent reference lorebooks, so an older Engine with a different capability update cannot accept an incompatible World Maps package. Update both the Engine and World Maps together.

## 1.7.0 — 2026-10-23
- World Maps can use the reference lorebook selected for it in Chat Settings. Matching entries help chat-specific map creation, replacement, expansion and prompt previews without changing the map builder's other lore sources or global templates. Update both the Engine and World Maps to use this setting.

## 1.6.0 — 2026-10-23
- When the Game Master moves the party to a place more than one step away on the map, such as a boat to the next town, the map now follows by the shortest route instead of staying put. Before, only a move to a place one step away (a place inside, the place around it, or a linked place) moved the map.

## 1.5.2 — 2026-10-20
- World Maps now uses Marinara Engine's own chat state, notifications and libraries instead of carrying copies of them. A pending map move you cleared no longer comes back, and its notifications appear where you put yours. The download is smaller. It needs a Marinara Engine release after 2.5.0. On 2.5.0 and older, the version you already have keeps working. (#1487)

## 1.5.1 — 2026-10-01
- The description now says what it does in plain words.

## 1.5.0 — 2026-09-30
- Maps can now hold up to 5,000 locations instead of 500, so a whole world fits with its buildings, floors and rooms. Game Mode uses these larger maps on Marinara Engine versions that include the matching update; older versions skip a map over 500 locations when a game starts.

## 1.4.3 — 2026-09-20
- Child-location maps now use the same square canvas in the editor and runtime, keeping square artwork aligned with the 100×100 coordinate grid. The background picker includes image size guidance.
