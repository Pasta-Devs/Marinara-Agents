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

## Start your first life

You need a text connection in Marinara, a persona, and at least one character card.

1. On the title screen, choose **NEW LIFE**.
2. **You**: name the life, pick the persona you play, and say whether you are a woman or a man. You can also share out starting skill points and choose how much money you begin with.
3. **The world**: pick the connection whose model writes the story. The town's name, its setting and the starting season are up to you.
4. **The cast**: pick the people who live in the town. Then choose **READ CARDS**, and the model works out from each card who that person is, where they live and what their week looks like. You can change what it proposes.
5. **Your home**, **Rules** and **Pictures** have sensible defaults. Choose **SKIP TO START** to leave them as they are.
6. On the last step, choose **START**. A card on the town map then tells you where you stand: your home, your money and the job you still need.

From there you walk to a place on the map to meet people, and use the round phone button for everything else. **JOBS** finds you work, **CONTACTS** shows who you know, and **GUIDE** explains how each part of the game works. Your life saves as you play. **CONTINUE** on the title screen opens it again.

## What you can do

- **Get close to people.** Everyone has traits read from their card, remembers what you did together, and grows closer or drifts away. You can date, move in together, marry, argue and break up, always in a scene.
- **Keep a life going.** Find a job, pay bills, cook, buy or rent a home, and look after your energy and hunger.
- **Live in a town that notices.** People talk about what you do, the news comes out every Monday, and birthdays and parties happen on the calendar.
- **Collect pictures.** With an image connection, key moments, places and outfits get pictures. You can make each kind by hand or automatically.
- **Add modules.** They are extras that stay off until you switch them on for a life. **Adult** is for mature content and asks you to confirm that you are an adult.

All generation (cast readings, scene lines, backgrounds and outfit pictures) runs through the Engine profile's own configured model and image connections. The package adds no external services and sends nothing anywhere else. The numbers (bonds, money, time, outcomes) are always decided by the package's code; the model only writes the words. [The changelog](CHANGELOG.md) lists what each version changed.

## Requirements

- A Marinara Engine release after 2.5.4 (Capability API 1.877), below 4.0.0. An older one keeps the version it has.
- A text connection for the model. An image connection is optional: without one, places show their illustrated cards instead of generated backgrounds.

## If you want to pick it up

This repository holds the finished files the game runs from, not the source they were made from:

- `client.js` and `server.mjs` are finished bundles. Nobody can rebuild them from here.
- `bundle-patches.json` lists every edit made to these two files in this repository since version 0.3.2. `scripts/build-modern-life-sim-package.mjs` applies the edits, makes `phone-server.js` from `server.mjs`, and writes the package and the catalogs.

So a small fix is a new edit in `bundle-patches.json`. Bigger work needs the source, or new source written from these files. See [Contributing](../../CONTRIBUTING.md) for how to send a change.
