# Procedural Music

Procedural Music is a music player that composes its own soundtrack instead of playing files. Music DJ picks a mood, energy, tension, tempo, mode and palette from the scene, and the package turns them into a seeded melody, chords, bass and soft percussion. In Game Mode it follows the scene without the Music DJ: fights get faster and darker as the encounter tier rises, and rests and dialogue settle down.

Every chat gets its own seed, so two stories do not sound the same. Changes arrive as short fades, so moving from a calm room into a fight thickens the music rather than starting a new track.

## Before you start

- Requires the **Marinara Engine** release that ships **Capability API 1.857**, the one after 2.5.3. Older Engines cannot install it.
- Install the **Music DJ** agent and keep it updated. The Music DJ package 1.0.4 adds the **Procedural DJ** prompt template this player expects.
- No connection, account or audio files are used. The package ships no media and makes no network requests.
- Browsers start audio only after a tap or keypress. If the page has not been touched yet, the first click on the chat starts the music.

## Install and open

1. Open **Agents → Download Agents** and install **Procedural Music**. It starts working without a restart.
2. In a chat, open **Chat Settings → Agents**, find the Music DJ card and choose **Procedural** in its player control. You can also cycle the mini player's source button until it reads **Procedural**.
3. Turn the music player on in **Settings → General** if it is off. The mini player shows the **Procedural** label and **Ready**.

## Try it

Open a Roleplay chat with Music DJ enabled and send a scene, such as walking into a crowded market. The Music DJ returns a procedural intent and the music moves to fit it. Then open a Game Mode chat and start a fight: the music switches to the combat mood by itself, and the tempo and weight rise with the encounter tier. The mini player's volume slider and **Stop music** button control it.

## Settings

- **Volume and mute** live in the mini player, on the desktop top bar and in the phone widget.
- **Game Mode** uses the game's own scene. Combat, a boss fight, dialogue, exploration and rest each map to a different intent; the Music DJ does not have to speak every turn.
- **Chat seeds** come from the chat you are in. Switching chats starts that chat's own progression; switching back returns to its seed.

## When something goes wrong

- **No sound**: click or press a key on the page, check that the music player is on in **Settings → General**, and check that the mini player reads **Procedural**.
- **Procedural is not offered**: the Engine lacks **Capability API 1.857**. Update the Engine.
- **The music stays calm during a fight**: check that the Music DJ card uses **Procedural** and that the Music DJ package is 1.0.4 or newer, then retry the Music DJ pick.
- **Stopping the music**: the **Stop music** button in the mini player fades it out. Choosing another source later starts it again.

## More help

- [Marinara Engine's agent guide](https://github.com/Pasta-Devs/Marinara-Engine/blob/staging/docs/agents/built-in-agents.md#music-dj) explains how Music DJ is set up.
