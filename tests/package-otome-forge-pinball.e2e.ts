// Otome Hearth's Pinball in the Engine's Home tab, with /api/otome-forge/** stubbed. The game's seed is one
// the test picks (the page's next 32-bit random number), so his three balls play as the shared physics plays them in
// Node (C/lib/pinball-physics.ts partnerInput): the test knows his total before the page shows it. Desktop and phone
// (the two projects) each play a whole game from Games: her balls launched (held Space on the desktop, a held Launch
// on the phone), his sped up, and the game saved once with both totals, which the result and High scores then show.
// On a short phone (320×440) the table, its scores and Launch share one screen, and during her ball Enter on the
// focused Back still goes back: the table's keys never take a key from a control outside the game.
// Sounds and lines: a game plays the Engine's sounds (the launch, his flips, the drain, the end) at the world's
// sound-effect volume, and his start line shows over the table and is voiced under Pinball's own ref; while it shows,
// Launch and the table stay where they are, on the desktop, the phone and the short phone. His lines are his own pack's
// (GET /play `lines.pinball`) when he has them, the end screen's too, and the catalog's until then. Enter on the
// focused Sound toggle turns it off (the table's keys leave it alone), and then nothing plays; Space held on the table
// still launches when it is let go with focus on that toggle.
// Run: node scripts/run-package-browser-tests.mjs otome-forge tests/package-otome-forge-pinball.e2e.ts
import { expect, test, type Locator, type Page } from "./fixtures/package-browser.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ballStream,
  newBall,
  newHands,
  partnerInput,
  stepTable,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/pinball-physics";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to a compatible Engine checkout");
const appVersion = JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")).version;

type Json = Record<string, any>;
interface Call {
  method: string;
  path: string;
  body: Json | undefined;
}

const RUN = "r-e2e-pinball1";
const KAI = "li-kai-0001";
/** A seed whose three balls for him drain in about 21 seconds of table time (7 sped up). */
const SEED = 270;

/** His total for the game dealt from `seed`: balls 2, 4 and 6 (turns 1, 3 and 5), played by partnerInput. */
function hisTotal(seed: number): number {
  let total = 0;
  for (const turn of [1, 3, 5]) {
    const next = ballStream(seed, turn);
    const table = newBall();
    const hands = newHands(next);
    while (!stepTable(table, partnerInput(table, hands, next), next).some((event) => event.kind === "drained"));
    total += table.score;
  }
  return total;
}

/** His own Pinball lines, as his fixed pack holds them (none of them the catalog's). */
const HIS_LINES = {
  start: ["My table, my rules. Mostly.", "Three balls each, and I go easy on none."],
  turn: ["My turn. Watch closely.", "Step aside, the table missed me."],
  cheer: ["Keep it up there.", "That bumper never stood a chance."],
  good: ["Not bad at all.", "Fine, that was a good ball.", "You made that look easy."],
  proud: ["Did you see that one.", "That is how it is done."],
  oops: ["The table cheated.", "I meant to do that."],
  win: ["You won this one, fair and square.", "Fine, the crown is yours tonight.", "Enjoy it while it lasts."],
  lose: ["Mine, as promised.", "Better luck on the next table.", "I did warn you."],
  draw: ["Even, for now.", "A tie suits us."],
};

/** `pinball`: his own Pinball lines in GET /play, as a pack holding them serves them; none, as an older pack's. */
function createPinballStub({ pinball }: { pinball?: typeof HIS_LINES } = {}) {
  const calls: Call[] = [];
  const now = () => new Date().toISOString();
  const they = { subject: "they", object: "them", possessive: "their" };
  const she = { subject: "she", object: "her", possessive: "her" };
  const view: Json = {
    runKey: RUN,
    world: {
      version: 1,
      title: "The Clockwork Masquerade",
      premise: "A city of clockwork canals.",
      language: "English",
      createdAt: now(),
      setting: "",
      mystery: { question: "Who stopped the clocks?" },
      web: [],
      openingSituation: "",
      content: { heat: "sfw", darkness: "angst", limits: {}, custom: [] },
      images: { connectionId: null, rating: "sfw", ask: false, expressions: false },
      connections: { narration: "conn-text" },
      forge: { phase: "ready", steps: [] },
      // Voices on (Settings → Audio), so his lines are voiced through the Engine's voice service.
      audio: { tts: true, sfxVolume: 0.3 },
    },
    player: {
      personaId: "persona-mira",
      name: "Mira Vale",
      pronouns: she,
      traits: [],
      goal: "",
      look: { identityLine: "", outfitLine: "" },
    },
    lis: [
      {
        id: KAI,
        name: "Kai Ardent",
        pronouns: they,
        source: "card",
        cardId: "card-kai",
        voiceGender: "",
        accent: "#9DB8F0",
        level: 2,
        stage: 1,
      },
    ],
    forge: { phase: "ready", steps: [] },
    starlight: 2000,
  };
  const index = {
    version: 1,
    runs: [{ runKey: RUN, title: "The Clockwork Masquerade", createdAt: now(), lastPlayedAt: null }],
    activeRun: RUN,
    ageGate: null,
    lastOpenedAt: null,
  };
  const best = { me: 0, lis: {} as Record<string, number> };

  const answer = (call: Call): { status: number; json: unknown } => {
    calls.push(call);
    const path = call.path.replace(/^\/api\/otome-forge/u, "");
    const base = `/runs/${RUN}`;
    if (path === "/index" || path === "/index/opened") return { status: 200, json: { index } };
    if (path === base) return { status: 200, json: { view: structuredClone(view) } };
    if (path === `${base}/home`) {
      return { status: 200, json: { li: KAI, show: "him", note: null, look: null, faces: {}, lines: { ready: true } } };
    }
    if (path === `${base}/play`) {
      return {
        status: 200,
        json: {
          dayKey: now().slice(0, 10),
          starlight: { earned: 0, cap: 400 },
          affection: { earned: {}, cap: 150 },
          plush: {},
          lis: {
            [KAI]: {
              cheat: "nudge",
              style: "",
              rupture: false,
              lines: { claw: null, cold: [], ...(pinball ? { pinball } : {}) },
            },
          },
          pinball: { best: structuredClone(best), table: null },
        },
      };
    }
    if (path === `${base}/pinball/finish`) {
      const body = call.body!;
      best.me = Math.max(best.me, body.me);
      best.lis[body.li] = Math.max(best.lis[body.li] ?? 0, body.partner);
      view.starlight += 20;
      return {
        status: 200,
        json: {
          grants: [
            { source: "pinball", starlight: 20 },
            { source: "pinball", li: body.li, affection: 30 },
          ],
          capped: false,
          replay: false,
          starlight: view.starlight,
        },
      };
    }
    return { status: 404, json: { error: `No stub for ${call.method} ${call.path}`, code: "not-found" } };
  };
  return { calls, answer };
}

type Stub = ReturnType<typeof createPinballStub>;

async function openOtome(page: Page, stub: Stub): Promise<Locator> {
  await page.route("**/api/otome-forge/**", async (route) => {
    const request = route.request();
    const { status, json } = stub.answer({
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: request.method() === "POST" ? request.postDataJSON() : undefined,
    });
    await route.fulfill({ status, json });
  });
  await page.addLocatorHandler(
    page
      .getByRole("dialog", { name: "Happy Halloween!", exact: true })
      .filter({ has: page.getByRole("button", { name: "Keep it", exact: true }) }),
    async (dialog) => {
      await dialog.getByRole("button", { name: "Keep it", exact: true }).click();
    },
  );
  await page.route("**/api/app-settings/ui", (route) =>
    route.fulfill({ json: route.request().method() === "GET" ? { value: null } : { success: true } }),
  );
  // His card's voice and a silent clip for each line (the Engine's voice routes).
  await page.route("**/api/tts/config", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        connectionId: "conn-tts",
        connectionProfiles: {
          "conn-tts": {
            voiceAssignments: [{ characterId: "card-kai", voice: "Kai Voice" }],
            npcDefaultMaleVoices: ["Pool Male"],
            npcDefaultFemaleVoices: ["Pool Female"],
          },
        },
      },
    }),
  );
  await page.route("**/api/tts/voices*", (route) => route.fulfill({ json: { voices: ["Kai Voice", "Pool Male"] } }));
  await page.route("**/api/tts/speak", (route) =>
    route.fulfill({ status: 200, contentType: "audio/wav", body: Buffer.alloc(44) }).catch(() => undefined),
  );
  await recordSounds(page);
  await page.addInitScript((version) => {
    localStorage.setItem("marinara:whats-new:seen-version", version);
    localStorage.setItem(
      "marinara-engine-ui",
      JSON.stringify({
        state: {
          hasCompletedOnboarding: true,
          seasonalThemesDisabled: true,
          sidebarOpen: false,
          rightPanelOpen: false,
          appAccentPulseMode: false,
        },
        version: 65,
      }),
    );
    // The next game's seed: the page's next 32-bit random number, once the test sets one.
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T): T => {
      const seed = (window as { __pinballSeed?: number }).__pinballSeed;
      if (seed !== undefined && array instanceof Uint32Array && array.length === 1) {
        delete (window as { __pinballSeed?: number }).__pinballSeed;
        array[0] = seed;
        return array;
      }
      return random(array);
    }) as typeof crypto.getRandomValues;
  }, appVersion);
  await page.goto("/");
  await page.getByRole("tab", { name: "Open Otome Hearth" }).click();
  const root = page.locator("marinara-capability-otome-forge .of-root");
  await expect(root).toBeVisible({ timeout: 60_000 });
  await expect(root.getByRole("heading", { level: 1, name: "Kai Ardent" })).toBeVisible();
  return root;
}

/**
 * Records each sound the page plays through the Engine's audio player (as package-otome-forge-claw.e2e.ts does): the
 * Engine defines its host namespace once, frozen, so the recorder wraps the audio service as it is defined.
 */
async function recordSounds(page: Page) {
  await page.addInitScript(() => {
    const sounds: string[] = [];
    const volumes: unknown[] = [];
    Object.defineProperty(window, "__otomeSounds", { value: sounds });
    Object.defineProperty(window, "__otomeVolumes", { value: volumes });
    const define = Object.defineProperty;
    const wrap = (host: Json) => {
      const audio = host?.services?.audio;
      if (!audio || typeof audio.createPlayer !== "function") return host;
      const createPlayer = (...args: unknown[]) => {
        const player = audio.createPlayer(...args);
        return Object.freeze({
          ...player,
          playSfx: (tag: string, ...rest: unknown[]) => {
            sounds.push(tag);
            return player.playSfx(tag, ...rest);
          },
          setVolumes: (value: unknown) => {
            volumes.push(value);
            return player.setVolumes(value);
          },
        });
      };
      return Object.freeze({
        ...host,
        services: Object.freeze({ ...host.services, audio: Object.freeze({ ...audio, createPlayer }) }),
      });
    };
    Object.defineProperty = function (target: object, key: PropertyKey, descriptor: PropertyDescriptor) {
      if (target === globalThis && key === "__MARINARA_HOST__" && descriptor && "value" in descriptor) {
        Object.defineProperty = define;
        return define(target, key, { ...descriptor, value: wrap(descriptor.value) });
      }
      return define(target, key, descriptor);
    } as typeof Object.defineProperty;
  });
}
const soundsPlayed = (page: Page) =>
  page.evaluate(() => (window as unknown as { __otomeSounds?: string[] }).__otomeSounds ?? []);
const volumesSet = (page: Page) =>
  page.evaluate(() => (window as unknown as { __otomeVolumes?: unknown[] }).__otomeVolumes ?? []);

/** Records every line the Engine's voice service is asked to speak, with its voice and cache key. */
async function recordSpeech(page: Page) {
  await page.evaluate(() => {
    const service = (globalThis as any).__MARINARA_HOST__.services.tts.ttsService;
    const speak = service.speakSequence.bind(service);
    (window as any).__spoken = [];
    service.speakSequence = (requests: any[], id: string, options: any) => {
      (window as any).__spoken.push(...requests);
      return speak(requests, id, options);
    };
  });
}
const voiced = (page: Page) => page.evaluate(() => ((window as any).__spoken ?? []) as Json[]);

const START_LINES = ["Three balls each. Try to keep up.", "The table’s ready. Show me those flippers."];

/**
 * `play` starts the game, and one of his `starts` shows over the table; Launch and the table do not move while it shows,
 * nor once it is gone. The page watches it frame by frame from before Play: the line goes 3 s after it came, by the
 * clock, and her turn begins after 1.1 s of game time, which slow frames stretch, so on a slow runner the line can be gone
 * before her turn begins or before the next test step reaches the page.
 */
async function lineMovesNothing(root: Locator, starts: readonly string[], play: () => Promise<void>) {
  const watched = root.evaluate(async (game) => {
    const boxes = () => ({
      launch: game.querySelector(".of-pinball-launch")!.getBoundingClientRect().toJSON(),
      table: game.querySelector(".of-pinball-canvas")!.getBoundingClientRect().toJSON(),
    });
    let text: string | null | undefined;
    let shown: unknown;
    const frame = () => new Promise((next) => requestAnimationFrame(next));
    for (const until = performance.now() + 30_000; performance.now() < until; await frame()) {
      const line = game.querySelector(".of-pinball-line-text");
      if (line) [text, shown] = [line.textContent, boxes()];
      else if (shown) return { text, shown, gone: boxes() };
    }
    return { text, shown, gone: null };
  });
  const [{ text, shown, gone }] = await Promise.all([watched, play()]);
  expect(starts).toContain(text);
  // The last frame it shows is long after Launch's hover lift (420 ms, where Play left the pointer on it) has settled.
  expect(gone).toEqual(shown);
}

async function startPinball(page: Page, root: Locator) {
  await root.getByRole("navigation", { name: "Game menu" }).getByRole("button", { name: "Games" }).click();
  await root.getByRole("button", { name: "Play: Pinball with Kai Ardent" }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Pinball" })).toBeFocused();
  await page.evaluate((seed) => {
    (window as { __pinballSeed?: number }).__pinballSeed = seed;
  }, SEED);
  await root.getByRole("button", { name: "Play", exact: true }).click();
}

const finishes = (stub: Stub) => stub.calls.filter((call) => call.method === "POST" && call.path.endsWith("/finish"));

test("Otome Hearth Pinball from Games: six balls, his sped up, the game saved once with both totals", async ({
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  const mobile = testInfo.project.name.includes("mobile");
  // His pack holds his own Pinball lines: those are the ones he says, not the catalog's.
  const stub = createPinballStub({ pinball: HIS_LINES });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const root = await openOtome(page, stub);
  await recordSpeech(page);
  await lineMovesNothing(root, HIS_LINES.start, () => startPinball(page, root));
  // His own start line in his card's voice, cached under Pinball's own ref for its words.
  await expect.poll(async () => (await voiced(page)).length).toBe(1);
  const [start] = await voiced(page);
  expect(HIS_LINES.start).toContain(start!.text);
  expect(start).toMatchObject({ voice: "Kai Voice", characterId: "card-kai" });
  expect(start!.cacheKey).toMatch(new RegExp(`^otome-forge:${RUN}:pinball:${KAI}:[0-9a-z]+$`, "u"));

  const launch = root.getByRole("button", { name: "Launch" });
  const speedUp = root.getByRole("button", { name: "Speed up" });
  const sound = root.getByRole("button", { name: "Sound" });
  for (let ball = 1; ball <= 3; ball += 1) {
    await expect(root.getByText(`Ball ${ball} of 3`)).toBeVisible({ timeout: 60_000 });
    // Her ball: held, then let go, once it waits in the lane.
    await expect(launch).toHaveAttribute("aria-disabled", "false", { timeout: 10_000 });
    if (mobile) {
      const box = (await launch.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(400);
      await page.mouse.up();
    } else if (ball === 1) {
      // Space held on the table and let go once focus has moved to the Sound toggle: the game took Space on its way
      // down, so its key-up still launches, and the toggle stays as it was.
      await page.keyboard.down("Space");
      await page.waitForTimeout(400);
      await sound.focus();
      await page.keyboard.up("Space");
      await expect(sound).toHaveAttribute("aria-pressed", "true");
      await sound.blur();
    } else {
      await page.keyboard.down("Space");
      await page.waitForTimeout(400);
      await page.keyboard.up("Space");
    }
    await expect(launch).toHaveAttribute("aria-disabled", "true");
    // His ball, sped up from his first.
    await expect(speedUp).toBeVisible({ timeout: 30_000 });
    if (ball === 1) await speedUp.click();
    await expect(speedUp).toHaveAttribute("aria-pressed", "true");
  }

  // The game is saved once, with the totals the page shows: his is the one the physics gives his balls.
  const partner = hisTotal(SEED);
  await expect(root.getByRole("heading", { name: /^(You won!|Kai Ardent won|A draw!)$/u })).toBeVisible({
    timeout: 90_000,
  });
  await expect.poll(() => finishes(stub).length).toBe(1);
  const { timeZone: _zone, debugMode: _debug, ...sent } = finishes(stub)[0]!.body!;
  expect(sent).toEqual({ li: KAI, round: expect.stringMatching(/^p-/u), me: expect.any(Number), partner });
  await expect(
    root.getByText(`You ${sent.me.toLocaleString("en-US")} · Kai Ardent ${partner.toLocaleString("en-US")}`),
  ).toBeVisible();
  await expect(root.getByText("+20 Starlight")).toBeVisible();
  // His own word on the end screen, as a quote: one of his lines for how the game ended.
  const quote = root.locator(".of-claw-quote");
  await expect(quote).toContainText("Kai Ardent:");
  const ending = sent.me > partner ? HIS_LINES.win : sent.me < partner ? HIS_LINES.lose : HIS_LINES.draw;
  const words = (await quote.textContent()) ?? "";
  expect(ending.filter((line) => words.includes(line))).toHaveLength(1);
  await page.waitForTimeout(500);
  expect(finishes(stub)).toHaveLength(1);

  // The game's sounds, his balls' included, at the world's sound-effect volume, and one for the end.
  const sounds = await soundsPlayed(page);
  expect(sounds).toContain("sfx:ui:latch");
  expect(sounds).toContain("sfx:exploration:footstep-3");
  expect(sounds).toContain("sfx:ui:menu-cancel");
  expect(
    sounds.filter((tag) => ["sfx:ui:coin-pickup", "sfx:exploration:door-close", "sfx:ui:page-turn"].includes(tag)),
  ).toHaveLength(1);
  expect(await volumesSet(page)).toContainEqual({ music: 0, sfx: 0.3 });
  expect(pageErrors).toEqual([]);
});

test("Otome Hearth Pinball on a short phone: the table and Launch fit together, his line moves neither, Sound off is silent, Enter on Back leaves", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 440 });
  const stub = createPinballStub();
  const root = await openOtome(page, stub);
  await recordSpeech(page);
  // His pack predates his Pinball lines: the catalog's start line shows, and is voiced, until it has them.
  await lineMovesNothing(root, START_LINES, () => startPinball(page, root));
  await expect.poll(async () => (await voiced(page)).length).toBe(1);
  expect(START_LINES).toContain((await voiced(page))[0]!.text);
  const launch = root.getByRole("button", { name: "Launch" });
  await expect(launch).toHaveAttribute("aria-disabled", "false", { timeout: 10_000 });
  // Nothing to scroll between the table and its buttons: both inside the frame as it opens.
  const frame = (await root.locator(".of-frame").boundingBox())!;
  const table = (await root.getByRole("img", { name: "The pinball table" }).boundingBox())!;
  const button = (await launch.boundingBox())!;
  expect(table.y).toBeGreaterThanOrEqual(frame.y);
  expect(button.y + button.height).toBeLessThanOrEqual(frame.y + frame.height);
  // Enter on the focused Sound toggle turns it off, rather than launching; ↓ there still launches, and plays nothing.
  const sound = root.getByRole("button", { name: "Sound" });
  await sound.focus();
  await page.keyboard.press("Enter");
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await expect(launch).toHaveAttribute("aria-disabled", "false");
  const heard = (await soundsPlayed(page)).length;
  await page.keyboard.down("ArrowDown");
  await page.waitForTimeout(300);
  await page.keyboard.up("ArrowDown");
  await expect(launch).toHaveAttribute("aria-disabled", "true");
  await page.waitForTimeout(800);
  expect(await soundsPlayed(page)).toHaveLength(heard);
  await root.getByRole("button", { name: "Back" }).first().focus();
  await page.keyboard.press("Enter");
  await expect(root.getByRole("button", { name: "Play: Pinball with Kai Ardent" })).toBeVisible();
  expect(finishes(stub)).toHaveLength(0);
});
