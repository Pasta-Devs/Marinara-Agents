# Calls release notes

## 1.6.3 — 2026-12-30

- When you interrupt a reply, the character is told everything they had said, not only the first 1,200 characters. (#3145)
- A selfie in a call uses the whole appearance text of the character instead of its first 1,400 characters. (#3145)

## 1.6.2 — 2026-12-29

- Buttons, titles and labels use a capital only at the start and for names, as the rest of Marinara does: "Call chat", "Default for videos". Nothing else changes.

## 1.6.1 — 2026-12-24

- Fixed: the microphone in calls on an iPhone or iPad. The mic button turned off again, or speech-to-text heard nothing, because Marinara's page used a sound mode that leaves another app's music playing, and an iPhone or iPad gives no microphone in that mode. A call now leaves that mode when you turn the mic on and goes back to it when the call ends. Music from another app may pause in between. (#3097)

## 1.6.0 — 2026-12-19

- Open Character volume in a call to set up Push to talk. Hold the mic button or a letter key while you speak and release it to send. Open mic still works as before. (#3018)
- To keep the mic from picking up replies, turn on Pause mic during replies and choose how long to wait afterward. Local Whisper and provider audio also let you set noise suppression and the length of a pause that ends your turn. Calls asks compatible versions of the Engine to keep playing replies in a background tab. (#3018)

## 1.5.0 — 2026-12-18

- Changed: Calls now asks Marinara Engine for the character or persona avatar a call video starts from, instead of opening the Engine's avatars folder itself, another step toward a Marinara app that runs without Node.js. Call videos are made from the same avatar as before, and your clips and sounds stay where they are. Needs a Marinara Engine with capability API 1.867 or newer; an older Engine keeps the Calls it has. (#3002)
- Fixed: on another device that entered only the admin secret, or that Marinara lets in without its login (an allowed network address or Tailscale), character clips and soundboard sounds play again, as they did before 1.4.0. They now load wherever Marinara's own avatars and gallery pictures load. Needs capability API 1.869; with an older Engine they still need Marinara's login on another device, as in 1.4.0. (#3002)

## 1.4.0 — 2026-12-17

- Calls keeps its character clips and soundboard sounds in its own folder in Marinara's data folder, `package-data/conversation-calls`, which backups copy. Backups did not include soundboard sounds before. The first start after the update copies both old folders, `conversation-call-character-videos` and `conversation-call-sounds`, into it and checks every file. The old folders stay as they were. If the copy fails, Calls 1.4.0 does not start, Marinara goes back to the Calls you had, and the server log says why. Updating again tries the copy again. Deleting a clip or a sound after the update deletes it from the new folder only. Needs capability API 1.866; older Engines keep Calls 1.3.1. (#2971)
- Changed: on another device, Calls needs you signed in with Marinara's login, as Noodle and Slurp do. With only the admin secret entered there, calls connect but character clips and soundboard sounds do not play, because a video or audio player cannot send the secret. (#2971)

## 1.3.1 — 2026-12-17

- Nothing changes in calls. Character hooks Calls never used are gone from the shared host code it builds from. (#2956)

## 1.3.0 — 2026-12-17

- Added: what you say shows as a caption on the call screen, so you can tell when speech-to-text heard a word wrong (bed as bet) and when a character misunderstood you. The caption is the text the character is sent, and it appears as soon as your speech is transcribed, before the reply. With **Browser speech recognition**, your words also show while you speak. Captions work with **Mic recording + Local Whisper** (or the speech-to-text server in Connections) and **Browser speech recognition**. Provider-native audio and system dictation send no transcript, so they show none. The captions button beside the microphone turns them off, and this browser remembers your choice. (#2941)

## 1.2.2 — 2026-12-16

- Call summary connection and Audio input mode in the chat's Calls settings use Marinara's own dropdown, as Call reasoning already did: a list on desktop and a sheet on a phone. On an Engine before capability API 1.831 they stay the browser's dropdown. (#2896)

## 1.2.1 — 2026-12-15

- Nothing changes in calls. Calls' code was tidied: a helper that reads stored settings has a new name, and one comment lost its divider lines. (#2836)

## 1.2.0 — 2026-12-14

- Added: **Call model** and **Call reasoning** in the chat's Calls settings, so calls can use a faster model and think less. Both start as the same as the chat. A deleted Call model falls back to the chat's. (#2798)
- Changed: calls follow the chat's reasoning setting, as its replies do. If calls now answer more slowly, set **Call reasoning** to Off or Low. (#2798)
- Characters start speaking while the reply is still being written, one sentence at a time, with the next sentence prepared while one plays. Interrupting or hanging up stops the reply, and an ended call saves nothing more. (#2798)
- Call speech is cleaned the way **Speak** cleans a message, with your TTS settings, so calls stop reading Markdown, links and code aloud. Needs capability API 1.858; older Engines keep the call's own cleanup. (#2798)

## 1.1.12 — 2026-12-14

- A call now answers with the model you picked for the chat in the model selector, as the chat's replies do. Before, a call used the model saved on that Model, so a pick you had not starred was ignored: an audio model picked for Provider Native audio input failed with "cannot receive provider-native audio input". (Pasta-Devs/Marinara-Engine#10793)

## 1.1.11 — 2026-12-01 [highlight]

- Important: please install this update before your next Marinara Engine update. That Engine update hands packages each persona in the same card format as characters, and older Calls versions would read a persona's appearance, backstory, About Me and avatar there as blank in calls, call prompts and persona videos. Calls now reads personas in both formats. Your personas and chats stay as they are. (#2554)

## 1.1.10 — 2026-11-11

- Changed: Calls reads characters through Marinara Engine instead of a bundled copy of its storage, so a later change to how the Engine stores characters can't leave them blank. The `[memory]` command saves only the character's memories, so a card edit made at the same time is kept. Needs a Marinara Engine with capability API 1.819 or newer. (#2242)

## 1.1.9 — 2026-11-10 [highlight]

- Important: please install this update before your next Marinara Engine update. That Engine update stores personas in a new format, and older Calls versions read every persona there as blank: no name, description, appearance or About Me in calls, call prompts and persona videos. Calls now reads personas through Marinara Engine, which reads both formats. Your personas and chats stay as they are. (#2230)

## 1.1.8 — 2026-11-06

- A call video that has just finished generating no longer shows as missing. Before, a call's video tile could show the clip as missing right after it finished, and keep showing that until the clips were checked again. (#2132)

## 1.1.7 — 2026-10-20

- When a character changes their status or activity during a call, the change now goes on their character card, as it does after a chat reply, so it shows in every chat and lasts for the time they gave. Before, the call changed only this chat's copy of their schedule, and the change was soon lost. (#1498)

## 1.1.6 — 2026-10-20

- Opening a call no longer changes the volume of, or mutes, a reply Marinara is reading aloud in another chat. The call's voice volume and mute apply only to the call's own voices.
- A call in a chat that uses the Local Model now answers through Marinara's Local Model, as the chat does. Before, it stayed silent and showed no error.

## 1.1.5 — 2026-10-20

- Calls now uses Marinara Engine's own settings, dialogs, voice playback, Local Model, Local Whisper, haptics, Spotify and chat saving instead of carrying copies of them. It no longer resets your Engine settings, starts a second Local Model, or overwrites chat changes saved while a call runs. The download is smaller. It needs a Marinara Engine release after 2.5.0. On 2.5.0 and older, the version you already have keeps working. (#1478, #1487)
- During a call, the connection switcher and the sticker and emoji settings change the call's chat, not another chat.

## 1.1.4 — 2026-10-13

- On phones, the Chat Settings bubble no longer covers the close button in Call Chat. It hides while Call Chat is open and comes back when you close it. (#1338)

## 1.1.3 — 2026-10-13

- With a Claude (Subscription) connection, Calls no longer makes a hidden second request to name each session, and a request now stops with an error if Claude Code turns on claude.ai connectors. With a Marinara Engine release after 2.5.0, Claude Code also no longer adds your account email, the date or this computer's details to the prompt. Engine 2.5.0's Claude Code still adds them, and the server log warns about it until you update Marinara. (#1313)

## 1.1.2 — 2026-10-12 [highlight]

- Characters can call you on their own again. With the call command on, a character who decides to call you now rings with an incoming call. Before this, nothing happened.

## 1.1.1 — 2026-10-09 [highlight]

- Mic recording calls no longer lose some of your speech with "Selected provider/model cannot receive provider-native audio input."
- A call left in a background tab or behind other windows no longer cuts a sentence into pieces at short pauses. It now waits until it has heard about 3 seconds of quiet, so replies there can take a little longer.

## 1.1.0 — 2026-10-09

- Mic recording calls use your own speech-to-text server when it is turned on in Connections → Speech to Text (newer Engines). Local Whisper still handles speech when the server is off or fails.
- Speech you record while an earlier clip is still being transcribed now waits its turn instead of being dropped.

## 1.0.17 — 2026-09-19

- Keep calls responsive when Safari blocks voice playback: wait for a new touch or key press, and let stopping a call cancel pending playback.

## 1.0.16 — 2026-09-13 [highlight]

- SwarmUI video connections now generate character call clips using their saved workflow, resolution, frame rate, and LoRAs. Backup SwarmUI connections keep their own workflow settings.

## 1.0.15 — 2026-09-13

- Keep required reasoning enabled for GLM 5.3 on NanoGPT and Z.AI when the selected effort is None.
