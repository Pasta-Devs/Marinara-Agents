## 0.3.5 — 2026-12-30 [highlight]

- Modern Life Sim is back, and everyone can install it. It is abandonware for now: it won't get updates until its maintainer is back or someone else picks it up.
- The game no longer stays on its logo when Marinara runs on another computer or in Docker. Save Marinara's admin secret in this browser once, or sign in to Marinara, and it opens.
- When the game can't load, it says why and gives you a TRY AGAIN button. It gives up after a minute if Marinara doesn't answer.
- The lives you already have are still there.

## 0.3.4 — 2026-12-23

- Modern Life Sim also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.
- Needs a Marinara release after 2.5.4 (Capability API 1.877). Older versions of Marinara keep the Modern Life Sim they have.

## 0.3.3 — 2026-11-17
- If you installed Marinara with its Android app, pictures paint and your personas, cards and connections load again. The Engine there refused Modern Life Sim's requests with "401: Android local authentication required". They now carry the app's local secret, as the `mari` command's do, and only to the Engine on the same device.

## 0.3.2 — 2026-10-02
- If someone is throwing a party or going to one, they won't make plans with you for those hours, even if you said you can't come. When you invite someone out, you can see the hours they have a party.
- If someone starts dating you knowing you already have a partner, they're okay with it. This also fixes the lives you're already playing.
- On a phone, you can drag the phone button with your finger.
- When a new season starts, people keep last season's outfit until the new one is ready.
- Fixes in the optional Adult Module.

## 0.3.1 — 2026-10-01
- NPCs is a rule now, life by life: people who aren't in your cast, like a club's staff and its regulars. It's off by default in a new life; a life that already had them keeps it on. Off, they step aside with their pictures, nothing deleted.
- Once you're dating, you can stay the night at theirs, or have them stay at yours.
- No more getting stuck at the end of someone's party, after a lunch break that already went by, with a money request in the middle of an outing, or after reloading during a honeymoon night.
- In the optional Adult Module, the club's dancers and regulars are options that need NPCs.

## 0.3.0 — 2026-09-30
- Cooking and food: a kitchen at home, twelve recipes, a Cooking skill, and dinner on a date at your place.
- A home of your own: Hillcrest on the hill, buying or a mortgage, furniture for each home, and people noticing where you live.
- People drop by, and you throw parties at home, lived room by room; friends throw theirs, and birthdays are parties now.
- Friends and family can live with you, as many as your home has rooms for.
- Anyone in the cast can be your family, partner, ex or rival from day one.
- Scenes do what's said: favours where they're told, money asked in your own words, outings that follow the talk, a memory for everyone there.
- Clearer Special Actions, work from home, half the practice for skills, and always a way on when the model can't answer.
- Many fixes, and more in the optional Adult Module.

## 0.2.5 — 2026-09-29
- Contacts no longer freezes: opening it doesn't load your whole life again, and each part of someone's sheet is drawn on its own, so one that can't be shown is just missing and the rest is there.
- If a whole screen can't be shown, it says so, with a button to go back to the map, instead of leaving the game stuck.

## 0.2.4 — 2026-09-28
- You can use your own pictures for what people wear each season or at work, and for you in any of your outfits: pick one and frame it yourself. Yours stays until you ask for a drawn one again.
- You can rename someone in Settings, and updating from their card brings a new name from the card too.
- When a model puts quotes in the wrong place or leaves part of a line out, the game still reads its reply, so turns in scenes aren't lost.
- The names on the clothes store's rack are sharp again. The phone's shop opens on its own inside a store, and going back returns you to the store with your cart.
- A fix in the optional Adult Module.

## 0.2.3 — 2026-09-27
- People look like themselves in their pictures: their name, and whether they're a woman or a man, now go with every picture of them, so a character from a series looks like the one you know.
- You can choose how big pictures of one person are drawn, in Settings, right below the size of the other pictures.
- This season's new clothes are for who you play. A character who got dresses they'd never wear gets the season's clothes picked again.
- In the shops, only the things for sale move when you scroll. Eating from your backpack shows up on top of it. The clothes store shows the store behind the clothes again.
- The game finds Marinara however you run it, even from another device or on a secure connection.

## 0.2.1 — 2026-09-27
- Models that think before they answer, like GLM or DeepSeek, no longer get cut off halfway: every call leaves them room to think, and one that still runs out gets a second try with more room.
- Reasoning has a new option, none, for models that can answer without thinking first.
- Pictures no longer flicker or load again while others are being painted, in Settings and on every other screen.
- Text on the phone, in the Guide and in What's New is sharp again.

## 0.2.0 — 2026-09-27
- It looks more like a game: a new title screen, a welcome, a first-day card, the GUIDE (a searchable how-it-works app on your phone), a relationship chart in Contacts, and a redone profile.
- Everyone gets their own personality, read from their card, instead of twelve fixed types.
- Relationships go all the way: dating, moving in, engagement and weddings (with more than one partner if all agree), jealousy, open relationships and breakups, each in a scene.
- The town talks: people notice what you do, NEWS every Monday, and friends have opinions.
- Outings are one long scene; plans go on a calendar; birthdays.
- You start without a job: find one in JOBS, interview, get promoted.
- Money: BILLS, debt and eviction; HOMES to move. Five districts, and a motorbike or a car.
- Pictures of key moments, outfits by season, and manual or automatic pictures per life.
- Modules: optional extras you switch on for each life.

## 0.1.0 — 2026-09-23
- First release, staging only: a modern life sim in its own Home tab.
- A town on a clock with places, opening hours, day and night, and four seasons of thirty days.
- A job, rent, needs and skills; a home with furniture, cooking and a closet; shops, a mall and online orders.
- A cast from your character cards: their weeks, archetypes and gift tastes read by the model, three bonds each, tier events, relationship steps and memories.
- Scenes told by a visual-novel narrator; sleep, knocking on doors and things to do together.
- Alpha: a save from before a change it depends on warns when opened.
