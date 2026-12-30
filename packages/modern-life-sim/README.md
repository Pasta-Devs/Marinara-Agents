# Modern Life Sim

> **Abandonware for now.** Modern Life Sim won't get updates until its maintainer is back or someone else picks it up. You can install and play it as it is. Problems may stay unfixed.

Modern Life Sim is a life simulation in its own Home tab. You live in a small town on a clock — a job to find and keep, bills to pay, energy and hunger to look after — and the people around you are a cast drawn from your own character cards. Each of them has a personality of their own, keeps a week of their own, remembers what you did together, and grows closer (or drifts away) scene by scene.

## Install and open it

1. Open **Agents → Agent organizer** and install **Modern Life Sim**.
2. Restart Marinara Engine when it asks you to.
3. Open **Home → Life Sim**.

To remove it, uninstall it in the same place and restart Marinara Engine. The tab goes away. Your lives stay on the server, so they are there again if you install it later.

Some screens are still rough, and money, jobs and friendships aren't balanced. If someone updates the game one day, a life from an older version may not load. The game then says so, and you can start a new life or continue at your own risk.

## Play from another device

If Marinara runs on another computer or in Docker, the browser you play in needs access first. Either sign in to Marinara there, or do this once:

1. On the computer that runs Marinara, open **Settings → Advanced → Server & updates → Admin access** and make the admin secret. With Docker, set `ADMIN_SECRET` in the server's `.env` file instead.
2. In the browser you play in, open the same place, enter the secret and save it.
3. Open **Life Sim** again, or choose **TRY AGAIN** if the game already says it could not load.

## What this release contains

0.1.0 was the first release, and a whole life rather than a slice: creating a life from your persona and character cards, a town with opening hours, day and night and four seasons, a job, a home, shops, three bonds per person, scenes told by a visual-novel narrator, sleep and visits, and the phone.

0.2.0 is everything since:

- **It plays more like a game**: a title screen with your saved lives dealt out as cards, a welcome the first time, a first-day card, the **GUIDE** (a searchable app on your phone that explains how everything works), a relationship chart in Contacts, and a redone profile and character sheet.
- **Personalities**: each character gets their own mix of traits, read from their card (how jealous, faithful, shy or quick-tempered they are…), instead of twelve fixed archetypes. You discover them as you spend time together, and can change them in Settings.
- **Relationships all the way**: dating, moving in, engagement and weddings (with more than one partner if every one agrees), jealousy, open relationships, secrets, and breakups — always in a scene, never on a pop-up.
- **A town that talks**: people notice what you do and pass it on, NEWS every Monday, and friends with opinions. Outings are one long scene, plans go on a calendar, and birthdays happen.
- **Work and money**: you start without a job and find one in JOBS; BILLS, debt and eviction; HOMES to move; five districts, and a motorbike or a car.
- **Pictures**: key moments get their own picture in the GALLERY, outfits by season, and every kind of picture is manual or automatic per life.
- **Modules**: optional extras, off unless you switch them on for a life. The first one, **Adult**, is for mature content and asks the player to confirm they are an adult.

0.2.1 gives models that think before they answer (GLM, DeepSeek) room to do it, retries once with more room when an answer is still cut off, adds a Reasoning option of none, stops pictures flickering while others are being painted, and makes text sharp again in lists that scroll (the phone, the Guide).

0.2.3 makes people look like themselves in their pictures, lets you choose how big pictures of one person are drawn, picks each season's new clothes for who you play, makes three screens easier to use (the shops, the backpack, the clothes store), and finds Marinara however you run it, even from another device or on a secure connection.

0.2.4 lets you use your own pictures for people's season and work outfits and for you in your outfits, lets you rename someone (by hand, or from their card), keeps scene turns when a model's reply has small mistakes, makes the clothes store's rack sharp again, keeps the phone's shop apart from a store's, and fixes something in the optional Adult Module.

0.2.5 stops Contacts from freezing: it opens without loading your life again, and a part of someone's sheet that can't be shown no longer stops the whole screen.

0.3.0 adds cooking and food, a home of your own (Hillcrest, buying, furniture, people noticing where you live), people dropping by and parties at home, living with friends and family, family, partners, exes and rivals from the day you start, scenes that do what the story says (favours where they're told, money asked in your own words, outings that follow the talk, a memory for everyone in the scene), clearer Special Actions, working from home, a way on whenever the model can't answer, and many fixes, with more in the optional Adult Module.

0.3.1 makes NPCs a rule for each life (off by default in a new one), lets you stay the night once you're dating, and fixes the places where a life could get stuck, starting with the end of someone's party.

0.3.2 fixes plans landing on a party, dating more than one person, dragging the phone button on a phone, and pictures while a new season's outfits are painted.

0.3.3 fixes pictures, personas, cards and connections on a Marinara installed with its Android app.

0.3.4 also runs in the Marinara phone apps when Marinara runs on the phone itself. Nothing changes on a computer.

0.3.5 brings the game back for everyone, as abandonware. It opens again when Marinara runs on another computer or in Docker, and when it can't load it says why and lets you try again.

All generation — cast readings, scene lines, backgrounds and outfit pictures — runs through the Engine profile's own configured model and image connections. The package adds no external services and sends nothing anywhere else. The numbers (bonds, money, time, outcomes) are always decided by the package's code; the model only writes the words.

## Requirements

- A Marinara Engine release after 2.5.4 (Capability API 1.877), below 4.0.0. An older one keeps the version it has.
- A text connection for the model. An image connection is optional: without one, places show their illustrated cards instead of generated backgrounds.

## If you want to pick it up

This repository holds the finished files the game runs from, not the source they were made from:

- `client.js` and `server.mjs` are finished bundles. Nobody can rebuild them from here.
- `bundle-patches.json` lists every edit made to these two files in this repository since version 0.3.2. `scripts/build-modern-life-sim-package.mjs` applies the edits, makes `phone-server.js` from `server.mjs`, and writes the package and the catalogs.

So a small fix is a new edit in `bundle-patches.json`. Bigger work needs the source, or new source written from these files. See [Contributing](../../CONTRIBUTING.md) for how to send a change.
