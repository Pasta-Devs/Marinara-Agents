# Slurp

Slurp is the local creator and fan roleplay feed. Create local creator profiles from Engine characters or personas, publish public or locked Slurp posts, and simulate subscriptions, unlocks, replies, and audience activity.

If an image service says a failed request must not be repeated, Slurp stops automatic retries and keeps the prompt. You can still deliberately retry the picture.

The shipped default guidance is adult-first. It can produce flirty, suggestive, sensual, and explicit posts when they fit the creator. Review generated content and edit the guidance for a different balance.

Find the package in **Agents → Agent organizer**. After installation and an Engine restart, Slurp appears as its own tab in **Home**. Slurp starts with empty package-owned state.

Slurp uses direct Engine source references. It does not import Noodle account identifiers or Noodle storage. Viewer state is scoped to an Engine persona. A deleted source pauses its Slurp profile and posts.

All profiles, posts, subscriptions, unlocks, and audience actions are local roleplay state. Prices are fictional. They do not represent real payments, identity, or access control.

## Life details

Open a creator's settings and choose **Memory** to see what Slurp took from their card: what is always true about them, and the people, places, work, things, habits and running jokes that post ideas start from. You can correct every list, and your edits stay when the card changes.

Each list holds up to 6 entries. For a creator with a larger circle, raise **Life details: entries per list** under **Backstage → Basic → How busy**, up to 30. You can then add entries yourself, or press **Read card again** to have the longer lists filled from the card. That button also clears your edits. Lowering the number later deletes nothing that is saved. More **Always true** facts make every AI request longer, because each request carries all of them.

## Wardrobe

Linked Marinara card outfits appear alongside Slurp looks in Guided and in the automatic photo rotation. Edit those outfits on the card. Slurp still supports its own looks, imports, and exports. Under **Creator settings → Profile → Wardrobe**, choose a chat to use its current outfit for new shoots by default.

Slurp 0.7.0 needs Capability API 1.868, which comes with the first Marinara Engine release after 2.5.3. An Engine without it keeps the Slurp it has: 0.6.0 needs Capability API 1.866, 0.5.0 needs 1.865. For Engine 2.5.2, use the [Slurp 0.4.32 package](https://github.com/Pasta-Devs/Marinara-Agents/raw/main/artifacts/slurp2-0.4.32.zip).

## Image styles

Choose the style for Slurp's pictures under **Backstage → Basic → Pictures → Image style**, or a different one for a single creator under **Creator settings → Images → Image style**. The list holds Marinara Engine's style profiles from **Settings → Generation**, plus two of Slurp's own for Pony-family SDXL models:

- **Pony** starts the prompt with `score_9, score_8_up, score_7_up, masterpiece, best quality, absurdres`. Its negative prompt holds `score_5` to `score_1` and the usual quality tags, such as `worst quality`, `lowres` and `bad composition`.
- **Pony (AutismMix)** starts with the same score tags. Its negative prompt holds only `text, watermark, logo, signature`, because AutismMix's author says generic quality negatives make its pictures worse.

A chosen style replaces the image connection's own prompt prefixes. For a tag model, the style's tags stay at the front of the prompt, ahead of a drawn creator's art style.

## Lorebook pictures

Turn on **Lorebook context** under **Backstage → Engine link** to use lorebook reference images in Slurp pictures. When an entry matches the caption or image prompt, Slurp can send its **Reference images** to an image service that accepts them. Existing avatar and companion references get the first slots, with up to six images in total.

## Background generation hours

In **Backstage → Publishing**, open **Generation & prompts** and turn on **Background generation hours**. Edit the first range. Use **Add time range** to add more, up to five total. Select **Use these hours**, then review and apply the change. The times use the Engine time zone shown next to the editor. A range such as 22:00 to 06:00 continues past midnight.

**Prepare ahead of time** fills the reserve during these hours. Prepared posts still publish at their scheduled times. **Generate on demand** can generate a due post during the next allowed range. Actions you start yourself can run anytime. Turn the setting off to return to the usual schedule and keep your saved ranges.

## Autopurge

Open **Slurp Settings → Autopurge** to remove old Slurp media before it fills local storage. Autopurge is off by default with a four-week retention window. It keeps posts, prompts, comments, and message history by default; you can instead remove complete old posts and optionally include old direct-message media.

When Marinara Engine converts Slurp's tables to grouped files, it keeps the old rows in archives named `tables/<table>.json.pre-v14` in its storage folder. Autopurge does not change these archives, so posts and messages from before the conversion stay in them after you delete them in Slurp.

Use **Purge now** for a confirmed one-time cleanup, or turn on **Schedule automatic purges** and choose the next run date and time. If Marinara Engine is offline when a purge is due, Slurp runs it when the package next starts.

Rebuild and validate from the repository root:

```bash
node scripts/build-feature-packages.mjs slurp2
node scripts/test-catalog-lanes.mjs
node scripts/validate-package-locales.mjs
node scripts/validate-catalog.mjs
```
