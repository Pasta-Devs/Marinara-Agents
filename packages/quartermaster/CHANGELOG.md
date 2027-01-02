# Quartermaster changelog

## 0.5.0 — 2026-12-31

- Kits: saved sets of items and outfits to import into any chat. Kits… at the top right of the dock
  lists them. New kit from this chat…, and Add to kit… in an item's or outfit's ⋯ menu, save into one.
  Kits are kept in Quartermaster's own data, never on a card, and export and import as files.
- A kit can be offered to personas and characters: the dock offers it in an empty chat, or after you
  switch who you play, when it also asks whether to keep or reset the inventory.
- Importing: pick what to bring in, then Merge or review the conflicts, shown in colour, then a list of
  exactly what is added, equipped, unequipped, deleted or overwritten. Quantities are never added
  together. Items and one outfit can be equipped on import.
- Undo kit import and Undo reset are in Kits…. Reset inventory is in Settings → Data. (#3159)

## 0.4.1 — 2026-12-30

- Build wardrobe reads your whole persona and your whole style direction. Before, each persona field was cut after 2,000 characters and the style direction after 4,000. (#3145)

## 0.4.0 — 2026-12-30

- Generate missing images: one window lists items and saved outfits without an image. Tick the ones you want, and they are drawn and saved one after another. You find it in Settings → Image generation and at the end of Build wardrobe.
- When an image can't be made, that window shows the reason the image service gave.

## 0.3.10 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Inner clothing (torso)", "Weapon (left hand)". Nothing else changes.

## 0.3.9 — 2026-12-23

- Quartermaster also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the Quartermaster they have.

## 0.3.8 — 2026-12-20
- You can retry a portrait change after a failed persona save, even after a restart.
  A delayed save now uses the latest appearance setting for the next reply.

## 0.3.7 — 2026-12-20
- A rejected settings save now leaves your persona's avatar in place. If another edit
  reached the sheet first, reload Marinara before changing portrait replacement again.

## 0.3.6 — 2026-12-20
- Two chats that share a persona now restore the original avatar when you turn off
  portrait replacement, even after a failed outfit save and a restart.
- If you leave the tab during an avatar change, the warning gets its full four seconds
  when the browser displays it.

## 0.3.5 — 2026-12-20
- Overlapping tracker replies now use the items and outfits each request saw. A malformed tag
  like `[1] [2]` can no longer remove item 12.
- If the sheet rejects a portrait replacement or outfit deletion, chat keeps the saved
  appearance. The dock warns you if your persona's avatar already changed. Reload Marinara
  and check the avatar before trying again.

## 0.3.4 — 2026-12-20
- The Agent's changes land on the items and outfits it was shown, even if you changed the sheet
  while it answered; a change aimed at one you deleted meanwhile is skipped.

## 0.3.3 — 2026-12-20
- Chats where you play a character card instead of a persona show that character's avatar, and
  portrait prompts and Build Wardrobe use its name and appearance. "Replace persona's real avatar
  on equip" can't be turned on there.
- The Agent's changes apply when the model writes tags with brackets ("[3]", "[A]").
- An outfit portrait is kept when replacing it or deleting its outfit doesn't save, and the dock
  is told the change didn't go through.

## 0.3.2 — 2026-12-19
- Build Wardrobe keeps each chat's waiting result apart, and a review left open while the chat
  changed is added only to its own chat.
- Between outfits made of the same items, the one equipped or saved most recently stays marked.
- With "replace persona's real avatar on equip" on, saving or updating an outfit and the agent
  equipping one change the avatar too, and a portrait that can't be read brings back the persona's
  own avatar.

## 0.3.1 — 2026-12-18
- Build Wardrobe keeps its result if you close the dock while it works; the review opens by itself.
- Only one outfit shows as equipped when several share the same items, and the appearance feed and
  the avatar swap follow the same one.
- Item and outfit names sit on their own row, so long names are readable. Click, tap, Enter or
  Space unfolds a long name.

## 0.3.0 — 2026-12-18 [quiet]
- With "replace persona's real avatar on equip" on, Marinara now saves the copy of the outfit
  portrait that becomes the persona's avatar, and removes it again. Quartermaster no longer writes into
  Marinara's avatars folder itself, and the setting works as before.
- A chat's copy from before this update stays in data/avatars/npc, because Marinara removes only
  the copies it saved for Quartermaster.
- Needs a Marinara release after 2.5.3 (Capability API 1.867). Older versions of Marinara keep
  the Quartermaster they have.

## 0.2.0 — 2026-12-17
- Item images and outfit portraits move to Quartermaster's own folder in Marinara's data folder,
  `data/package-data/quartermaster`. The first start after the update copies them there from
  `data/gallery/quartermaster`, checks every copy, and leaves the old folder as it was.
- If that copy fails, 0.2.0 doesn't start and the old folder stays as it was. Marinara then goes
  back to the Quartermaster you had, or shows the reason in **Agent Organizer**. If the reason
  names a file, rename or move that file before you try again.
- Image packs now go in `data/package-data/quartermaster/items`. Quartermaster no longer reads
  `data/gallery/quartermaster`, which stays as it was.
- Needs a Marinara release after 2.5.3. Older versions of Marinara keep Quartermaster 0.1.38.

## 0.1.38 — 2026-12-16
- On Marinara 2.5.1 and later, Quartermaster's dialogs open in Marinara's own dialog: the item and
  outfit editors, Save Current Outfit, Add Item, Build Wardrobe, the image dialog and the Pending
  Item Changes popup. Escape closes only the dialog on top. On a phone they open as a sheet on
  Marinara 2.5.3 and later, and as a panel in the middle of the screen on 2.5.1 and 2.5.2.
- Older versions of Marinara keep Quartermaster's own dialogs.

## 0.1.37 — 2026-12-16
- On Marinara 2.5.3 and later, Quartermaster's dropdowns and checkboxes are Marinara's own. A
  dropdown opens Marinara's picker, which is a sheet on a phone.
- On Marinara 2.5.1 and later, Delete, removing an outfit portrait, Import… and Restore Inventory
  ask in Marinara's confirm dialog.
- Older versions of Marinara keep the browser's controls.

## 0.1.36 — 2026-12-15
- No changes you'll notice: the server makes ids with the web-standard crypto API instead of
  Node's, and two code comments were corrected.

## 0.1.35 — 2026-12-15
- No changes you'll notice: code comments were tidied and unused code was removed.

## 0.1.34 — 2026-11-17
- Item and outfit pictures paint when Marinara was installed with its Android app. The Engine
  there refused Quartermaster's requests with "401: Android local authentication required"; they
  now carry the app's local secret, as the `mari` command's do.

## 0.1.33 — 2026-11-01
- The item editor's Delete file / Unlink choice closes if the item's image changes while it's
  open, so Delete never removes a different file than the one it names.
- A failed Unlink in the item editor can be tried again.
- The [i] details on bag cards stay inside the dock after they load.

## 0.1.32 — 2026-10-28 [highlight]
- Attempted fix for item images going missing. An uploaded or generated image now stays with its
  item, even after a rename. Images uploaded before this update are kept on rename too.
- A dropped connection no longer hides item images until you reload.
- Item editor: a line under the name shows which image file the item uses. Unlink sends this
  chat's item back to matching by name without deleting the file.
- Bag cards have an [i] on the image with the same details. Deleting an image file moved to the
  × in the item editor, which says the file is shared by every chat and offers Unlink instead.
- A new image never replaces another item's file: it's saved as "apple (1).png" and so on.
- Item names with characters like "/" upload correctly.

## 0.1.31 — 2026-10-25
- No changes you'll notice: a code comment was corrected.

## 0.1.30 — 2026-10-25
- Accepting or keeping a pending item change and then switching chats before it finishes no
  longer shows that chat's result in the chat you switched to.
- The "Only you can change it — becomes shown" help now says removals are skipped too.

## 0.1.29 — 2026-10-25 [highlight]
- Hide items and outfits from their ⋯ menu. Hidden ones get their own Bag tab and are kept from
  the agent: it only sees a hidden item while you're wearing it.
- New Hidden Items settings choose what the agent may do to a hidden item, and whether it asks
  first. Asking shows the change side by side so you can accept it or keep the old details.
- Lock an item's description from the item editor so the agent can't change it.
- Feed appearance has seven options, including equipped item names and descriptions. Outfit
  portraits follow the same setting.
- Build Wardrobe can use hidden items when you allow it, and always asks you about each one first.
- Optional Delete button on item and outfit cards (Settings → Display, saved per device).
- Re-equipping an outfit whose item was deleted now brings the item back with its default slot.

## 0.1.28 — 2026-10-17
- Build Wardrobe layers clothing properly: when two pieces of an outfit share a layer (tights and a
  skirt over them), the outer one moves up a layer instead of being left out.
- New artwork for the clothing layers, socks and Extra Wearable slots; the inner torso and legs
  icons are now a shirt and leggings.

## 0.1.27 — 2026-10-16
- Clothing layers on the portrait ring are now a stack of cards, so the dock stays about as wide as
  before. Use the arrows on the card or tap a layer's tab to switch; worn layers keep their
  highlighted outline.

## 0.1.26 — 2026-10-12 [highlight]
- Layered clothing: torso and legs each have Inner, Mid and Outer clothing slots, so a shirt,
  waistcoat and jacket (or tights under shorts) can be worn together. Existing clothing becomes the
  Inner layer.
- New Socks slot, plus three Extra Wearable slots for anything no other slot fits.
- The tracker agent and Build Wardrobe use the new slots. If you customized the tracker prompt,
  reset it to the default to pick them up.

## 0.1.25 — 2026-10-11
- With an Admin Secret saved, each image now loads once and is reused, instead of reloading after
  every change in the dock.
- An image that failed to load for a reason other than having no image tries again when the dock is
  reopened, and changing the saved Admin Secret retries every image.

## 0.1.24 — 2026-10-10 [highlight]
- Works from other devices and remote access: Quartermaster now sends the Admin Secret saved in
  Settings → Advanced → Admin Access, fixing "Invalid or missing X-Admin-Secret header".
- Item images, outfit portraits and slot icons also load from other devices.
- A missing or mismatched Admin Secret now explains how to fix it.

## 0.1.23 — 2026-10-01
- The description now says what it does in plain words.

## 0.1.22 — 2026-09-27
- Image uploads and outfit saves report their own result when other edits finish at the same time.
- A completed upload cannot close a newer dialog or show its error in another chat.
- Late inventory refreshes no longer undo a completed edit or replace a newer refresh.

## 0.1.21 — 2026-09-26
- Detached tracker elements wait until mounted before starting subscriptions or changing the active chat.
- Late image-connection checks and failed mutations no longer overwrite another dialog or chat's state.
- Failed image deletions preserve the image even when another request finishes at the same time.
- Closing the active chat clears its old error from the tracker panel.

## 0.1.20 — 2026-09-26
- Rebuilding the dock now closes its dialogs and clears their pending sessions.
- A late wardrobe confirmation cannot replace a newly opened dialog or another chat's view.

## 0.1.19 — 2026-09-26
- Available from the official staging Download Agents catalog with Professor Mari's armored
  Quartermaster cover and installation guidance.
- Closing the dock also closes its dialogs; an old image-prompt preview cannot replace a later
  dialog or another chat's preview. Failed inventory exports now report their error.
- A failed outfit save cannot overwrite an existing outfit's portrait.

## 0.1.18 — 2026-09-19
- Fixed the Settings avatar-swap toggle showing a stale value from the previous chat after a
  failed reload.
- Fixed a failed image delete permanently hiding an item's picture instead of just the delete.
- Fixed the Build Wardrobe and Generate Image modals letting a stale, still-running generation
  overwrite what a later session in the same modal was showing.
- Fixed the tracker panel briefly reappearing over the toolbar button in a rare mount-reuse case.
- Corrected the README's stated minimum Engine version to 2.4.6, matching the manifest.

## 0.1.17 — 2026-09-18
- Raised the minimum required Engine version to 2.4.6, matching what this has actually been
  tested against recently.

## 0.1.16 — 2026-09-16
- Brief toast notifications now appear when the tracker agent adds, updates, equips, or removes
  an item -- visible even with the dock closed.
- Items can now be favorited with a star, which sorts them to the top of the Bag.

## 0.1.15 — 2026-09-15
- Fixed the Recent Agent Update box leak for real this time — 0.1.13 and 0.1.14 were both
  attempted fixes that didn't fully resolve it.
- Widened the info tooltip box so long macro tokens read on one line.

## 0.1.14 — 2026-09-15
- Attempted fix for the Recent Agent Update collapsed-box leak (0.1.13's attempt didn't fully
  resolve it either).
- Fixed tooltip text overflowing outside its own box.

## 0.1.13 — 2026-09-14
- Attempted fix for Recent Agent Update's collapsed box showing a sliver of Restore Inventory
  underneath.
- Info tooltips and card overflow menus no longer clip against the dock's edge.
- Shrank the item card's quantity field to match the "⋯" button beside it.
- "+ Add Item" is now green, matching Save Current Outfit.

## 0.1.12 — 2026-09-14 [highlight]
- Settings moved to its own tab instead of an accordion pushing inventory below the fold.
- Settings regrouped into Appearance/Display/Image Generation/Data, with hover-and-tap tooltips
  replacing permanent explanation text.
- Recent Automatic Update (renamed Recent Agent Update) moved next to Restore Inventory, with a
  colored +N/↑N/−N count summary and visible reasoning even on quiet turns.
- Item and outfit cards collapse Edit/Update/Delete into a "⋯" menu, giving descriptions more
  room.
- Delete confirmations now also cover the item-image and outfit-portrait remove buttons.
- Add Item is now a modal instead of an always-open form.

## 0.1.11 — 2026-09-13 [highlight]
- The tracking agent now targets specific changes instead of re-listing the whole inventory every
  turn, so nothing gets dropped or cut off.
- Added a "Recent Automatic Update" view showing what the last turn changed, with a per-item
  Revert button.

## 0.1.10 — 2026-09-13
- Rewrote the README's Features section for readability and documented several
  previously-undocumented features.
- Updated the in-app description to mention saved outfits, AI-generated art, and the tracker
  agent.

## 0.1.9 — 2026-09-11
- Fixed equip-slot quick-fill only searching the Wearables tab, missing stashed wearable items.

## 0.1.8 — 2026-09-11
- Confirmed fix: Generate Image no longer shows a person in item images.
- Bag column now splits into Items, Wearables, and Stored tabs.

## 0.1.7 — 2026-09-09
- Attempted fix for Generate Image sending the persona's appearance into item/outfit image
  requests instead of a clean product shot.
- Build script now refuses to silently overwrite an already-released version's artifact.

## 0.1.6 — 2026-09-08 [highlight]
- Added Generate Image: an AI-generated alternative to uploading, for both item images and
  outfit portraits.
- New Settings section to pick the image connection and edit the two prompt templates.
- Fixed the portrait prompt leaking a raw appearance-macro token into the image request.
- Export/import now carry the two prompt templates.

## 0.1.5 — 2026-09-08
- Fixed Build Wardrobe producing no debug-log output.
- Replaced the dock's 5-second inventory poll with an event-driven refresh.

## 0.1.4 — 2026-09-08 [highlight]
- Added Build Wardrobe: describe a style and get a proposed set of items and outfits to review
  before adding.
- Outfits it builds can reuse existing wearable items instead of always creating new ones.
- Fixed non-wearable items sometimes turning up in a generated outfit.

## 0.1.3 — 2026-09-07 [highlight]
- Fixed inventory silently wiping every turn due to a misconfigured result type.
- Outfits now stay equipped when extra items are added alongside them.
- Added a "Restore Inventory" safety net and a "Refresh Images" button.
- Fixed a rendering bug hiding an equip slot's labels behind its fallback icon.

## 0.1.2 — 2026-09-05 [highlight]
- Added a decorated portrait frame and bundled artwork for every equip slot.
- Redesigned item/outfit cards to size themselves to their own content.
- Outfits got a reworked save/edit flow.
- Columns can collapse to narrow the dock.
- Added delete confirmations and Escape-to-close.

## 0.1.1 — 2026-08-30
- Theme-aware dropdowns and real button hover/press states.
- Fixed a portrait-ring shift with the underwear toggle.
- Added an animated Settings section and click-outside-to-close.

## 0.1.0 — 2026-08-28 [highlight]
- Equip slots around a portrait, item locations, and saved outfits.
- Export/import, the appearance macro, and the narrator context feed.
- An agent that keeps inventory in sync automatically from the story.
