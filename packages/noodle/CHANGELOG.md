# Noodle release notes

## 1.8.3 — 2026-12-30

- A timeline refresh reads chat messages whole. Before, each one was cut after 900 characters. (#3145)
- Lorebook context sends every matching entry within each lorebook's own token budget. Noodle's limit of 1,500 to 8,192 tokens is gone, so a refresh with much lore sends more text to your model. (#3145)
- Carryover tells your chats the whole post or reply instead of its first 1,200 characters. How many posts it carries stays your setting. (#3145)
- Image instructions, appearances and picture descriptions are read whole when Noodle writes an image prompt. (#3145)
- If a refresh does not fit your model, the oldest chat messages are left out first and the instructions stay whole. (#3145)

## 1.8.2 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Image generation", "Context size". Nothing else changes.

## 1.8.1 — 2026-12-18

- Nothing changes in Noodle. Its automatic refresh now stops only through Noodle's own cleanup when you turn Noodle off or close Marinara, instead of also through a hook on the Engine's web server, another step toward a Marinara app that runs without Node.js. (#3008)

## 1.8.0 — 2026-12-18

- Changed: Noodle now asks Marinara Engine for the gallery pictures it shows the model during a timeline refresh, instead of opening the Engine's data folder itself, another step toward a Marinara app that runs without Node.js. The automatic refresh also calls Noodle's own refresh directly. Noodle looks and works as before, and your timeline, profiles and pictures stay where they are. Needs a Marinara Engine with capability API 1.867 or newer; an older Engine keeps the Noodle it has. (#2994)

## 1.7.0 — 2026-12-17

- Changed: Noodle's server now answers through the routes Marinara Engine hands packages on standard web requests and responses, a step toward a Marinara app that runs without Node.js. Noodle looks and works as before, and your timeline, profiles and pictures stay where they are. Needs a Marinara Engine with capability API 1.866 or newer; an older Engine keeps the Noodle it has. (#2974)

## 1.6.0 — 2026-12-17

- Changed: Noodle's tab bars and search fields are now the ones Marinara Engine hands to packages, so they look and work like the Engine's own. Tabs switch with the arrow keys, Home and End, and a search field with text has a clear button and empties when you press Escape. Needs a Marinara Engine with capability API 1.832 or newer; an older Engine keeps the Noodle it has. (#2960)

## 1.5.26 — 2026-12-17

- Nothing changes in Noodle. Character hooks and gallery path helpers it never used are gone from the shared host code it builds from, and the record check there now comes from the helper kit other packages share. (#2956)

## 1.5.25 — 2026-12-16

- Changed: the dropdowns in Noodle's settings and in a character's profile editor are now the ones Marinara Engine hands to packages, so they look and work like the Engine's own: a list on desktop and a sheet on a phone. On an older Marinara Engine they stay the browser's own. Your settings stay as they are. (#2890)

## 1.5.24 — 2026-12-16

- Nothing changes in Noodle. Client helpers it carried word for word like Slurp now come from the same shared copy, the social kit. (#2888)

## 1.5.23 — 2026-12-16

- Nothing changes in Noodle. Server code it carried word for word like Slurp now comes from one shared copy, the social kit. (#2877)

## 1.5.22 — 2026-12-16

- Nothing changes in Noodle. Its stylesheet drops 46 classes that only unused copies of Engine files named. (#2870)

## 1.5.21 — 2026-12-15

- Nothing changes in Noodle. Its code was tidied: code nothing used is gone, a few small checks now come from a helper other packages share, and two comments were cleaned up. (#2847)

## 1.5.20 — 2026-12-01 [highlight]

- Important: please install this update before your next Marinara Engine update. That Engine update hands packages each persona in the same card format as characters, and older Noodle versions would read a persona's profile, appearance and avatar there as blank on Noodle. Noodle now reads personas in both formats. Your personas and chats stay as they are. (#2554)

## 1.5.19 — 2026-11-17

- Changed: Noodle's switches, checkboxes and loading rings are now the ones Marinara Engine hands to packages, so they look and work like the Engine's own. Needs a Marinara Engine with capability API 1.830 or newer.

## 1.5.18 — 2026-11-15

- Fixed: on Marinara Engine versions that load the character list one page at a time, Noodle found none of your characters, so there was nobody to invite. (#2318)

## 1.5.17 — 2026-11-14

- Fixed: "Edit image instructions" on a character's Noodle profile opens the character's Selfie instructions in the Images tab, where Marinara Engine keeps them now, instead of the Convo tab. Needs a Marinara Engine with capability API 1.826 or newer. (#2296)

## 1.5.16 — 2026-11-13

- Fixed: A profile now loads and pages all of that account's posts, not only the ones already loaded in the main timeline. Activity links to older posts now open the post, or show an error when it is gone. The Likes tab loads every post the account liked and has a "Load more" button. Activity also covers older posts that got recent likes, replies and reposts, and older posts that mention you. (#2273)

## 1.5.15 — 2026-11-11

- Changed: Noodle reads characters and character groups through Marinara Engine instead of a bundled copy of its storage, so a later change to how the Engine stores characters can't leave them blank. Needs a Marinara Engine with capability API 1.819 or newer. (#2242)

## 1.5.14 — 2026-11-10 [highlight]

- Important: please install this update before your next Marinara Engine update. That Engine update stores personas in a new format, and older Noodle versions read every persona there as blank: no name, description, appearance or About Me in posts, profiles and pictures. Noodle now reads personas through Marinara Engine, which reads both formats. Your personas and chats stay as they are. (#2230)

## 1.5.13 — 2026-11-08

- With Include descriptions on, a character's Image Generation Appearance Override now reaches Noodle's images word for word. Interpret image prompts no longer rewords or drops it, and with Interpret image prompts off it now replaces the character's Appearance instead of being left out. (#2182)
- A character's post image that names your persona or @mentions it now includes your persona: its appearance, Image Generation Appearance Override first, with Include descriptions on, and its avatar with Use avatar references on. (#2182)

## 1.5.12 — 2026-10-30

- The "Long-Term Memory isn't sharing memories" line now clears as soon as sharing is turned back on.
- Turning on "Use memories from Long-Term Memory" now offers to turn on Long-Term Memory's sharing when it is off.

## 1.5.11 — 2026-10-29

- New, off by default: Advanced → "Use memories from Long-Term Memory". Posts can draw on what Long-Term Memory remembers about each account's character, as whole memories or only the parts that fit the posts. Turning it on asks first, and a note appears if Long-Term Memory isn't installed or isn't sharing memories.

## 1.5.10 — 2026-10-25

- Posts, replies, and expanded prompt editors keep the text you are typing visible above the mobile landscape keyboard. Noodle hides its mobile navigation while the keyboard is open and restores it when you finish typing.

## 1.5.9 — 2026-10-21

- Image failures marked nonretryable by the Engine no longer start automatic replacement requests.

## 1.5.8 — 2026-10-20

- The sticker, emoji, picture and poll menus now open inside Noodle. That hides the chat emoji-selection settings, which 1.5.7 meant to hide but still showed, and the menus are no longer see-through.

## 1.5.7 — 2026-10-20

- Noodle now uses Marinara Engine's own settings, dialogs, notifications, Local Model and connection queue instead of carrying copies of them. It no longer resets your Engine settings or starts a second Local Model, its background refreshes wait while a chat on the same connection is replying, and its notifications appear where you put yours. The download is smaller. It needs a Marinara Engine release after 2.5.0. On 2.5.0 and older, the version you already have keeps working. (#1478, #1487)
- The sticker and emoji pickers no longer show the chat emoji-selection settings. Those belong to a chat, and Noodle has none.

## 1.5.6 — 2026-10-13

- With a Claude (Subscription) connection, Noodle no longer makes a hidden second request to name each session, and a request now stops with an error if Claude Code turns on claude.ai connectors. With a Marinara Engine release after 2.5.0, Claude Code also no longer adds your account email, the date or this computer's details to the prompt. Engine 2.5.0's Claude Code still adds them, and the server log warns about it until you update Marinara. (#1313)

## 1.5.5 — 2026-10-11

- Each character can now use their own image generation connection for Noodle images. Open the character's Noodle profile, choose Edit profile and pick it under Image connection. The choice saves right away. Use Noodle image connection keeps the connection from Noodle's settings. Noodle still needs an image connection in its settings or a default image connection before it makes images.

## 1.5.4 — 2026-10-11

- The switch that adds a character's image instructions to their Noodle images is now in Noodle. Open the character's Noodle profile, choose Edit profile and find it under the profile fields. Edit image instructions opens the character's Convo tab, where you write the instructions. Your current choice carries over. The link needs Marinara Engine with capability API 1.67; on an older Engine, the switch works without the link.

## 1.5.3 — 2026-10-09 [highlight]

- Interpret image prompts now works without an Agents default connection. When none is set under Settings → Connections → Defaults, Noodle's own text connection rewrites the image prompt. Before, the rewrite was skipped, so your image connection's Image Prompting Instructions had no effect and the style profile's Style text was pasted into the prompt.
- Include descriptions now gives the character's appearance notes to the AI that rewrites the image prompt instead of leaving them in the prompt it edits, where they reached ComfyUI as plain text. With Interpret image prompts off, the notes are still added as written.
- Style text you write into Auto or a copy of it now guides the rewrite too.
- If the rewrite copies a full sentence of your Image Prompting Instructions, the Style text or the character's image habits, Noodle removes it. Short phrases and tag lists such as "masterpiece, best quality" stay.
- The help texts now say what happens when Interpret image prompts is off.

## 1.5.2 — 2026-10-09 [highlight]

- Image prompts no longer include text meant for the AI that writes them. The poster's Personality and image habits and your image connection's Image Prompting Instructions now only guide the rewrite that Interpret image prompts runs. Before, Noodle pasted them word for word into the prompt sent to ComfyUI and other image services, which broke tag-only prompts. With Interpret image prompts off, or when the rewrite fails, the image service gets the prompt without them.
- A style profile's Style text now reaches the rewrite once, as guidance, instead of also sitting in the prompt it edits. The Auto profile's note "Infer a consistent visual style from the character, game, scene, and selected image model" never ends up in the image prompt. Style text from the other profiles still applies when no rewrite runs.

## 1.5.1 — 2026-10-04

- New Show images to the writer switch in Settings → Advanced → Image Understanding. Turn it off and Noodle never sends timeline images to the model that writes your timeline. Image captioning, when on, still sends them to the captioning connection, which is the Noodle generation connection unless you choose another. The switch is on by default, so nothing changes unless you turn it off.
- The Image captioning help now says what happens when it is off: the writer model gets up to 8 recent timeline images, if Show images to the writer is on and the model accepts them.

## 1.5.0 — 2026-10-03

- Noodle can now translate posts and comments for you. Turn on Translate posts automatically in Settings → General. It uses the translator defaults you saved in a chat's Translation settings and leaves what your personas wrote alone. Posts already in your language get no extra copy, and turning the switch off stops the translations still waiting.
- Translations now stay after you refresh the timeline, leave Noodle or reload the page, and a translation you hide stays hidden. This browser keeps them, so another device translates again.

## 1.4.1 — 2026-10-02 [highlight]

- Fixed timeline refreshes on local models that failed after a short, empty-looking answer. When the prompt plus the room Noodle keeps for its answer did not fit the connection's context window, Noodle cut your characters, chats and timeline out of the prompt before sending. It now keeps the whole prompt and lowers the answer limit instead. If too little room is left for an answer, the refresh stops and says what to turn down.

## 1.4.0 — 2026-10-01

- You can now translate posts and comments, your own included. Pick Translate in a post's menu or under a comment, and use the same button to hide it again. Noodle uses the translator defaults you saved in a chat's Translation settings, or Google Translate into English if you have not saved any.
- In Chrome on Android, adding a picture to a post or comment now offers the camera as well as your files. The Marinara Android app doesn't offer the camera yet.
- Noodle's description now says what it is in plain words.

## 1.3.1 — 2026-09-30

- When Noodle cannot load, it now says so instead of showing an empty timeline. If Marinara Engine blocked it because this device has no Admin Secret, it explains how to set one.

## 1.2.25 — 2026-09-24

- Widgets on Homescreen now available.

## 1.2.24 — 2026-09-15

- Search icons and post menus keep Noodle's selected accent when Engine Chroma animates.

## 1.2.23 — 2026-09-13

- Applying a saved prompt asks before replacing the current prompt, including edits already saved as the active prompt.
- Cancel works immediately in Delete All Noodle Data; only deletion requires typing DELETE.
- A running timeline refresh blocks duplicate refresh requests instead of queuing extra generations.
- GLM 5.3 on NanoGPT and Z.AI keeps its required reasoning enabled when the selected effort is None.

## 1.2.22 — 2026-09-13

- Maintenance: simplify the inline composer's visibility checks and remove unused code.

## 1.2.21 — 2026-09-07

- Fixed "Load more" on the timeline, which failed on every page after the first.
- Fixed a manually chosen profile avatar being replaced by the character card image.
- Applying a saved prompt now asks before it discards unsaved prompt changes.
- Ambient accounts no longer post images.
- Removed leftover NoodleR wording from the image generation settings.

## 1.2.20 — 2026-09-03

- Added independent image width and height settings to Noodle settings.

## 1.2.19 — 2026-09-03

- Fixed automatic timeline refresh when Marinara requires an admin secret on loopback.

## 1.2.18 — 2026-09-03 [highlight]

- Test the agent changelog feature with a highlighted patch release. No features were added.
