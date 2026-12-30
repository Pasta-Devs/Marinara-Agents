// Otome Hearth's Remind Me and period tracker in the Engine's Home tab, with /api/otome-forge/** stubbed: the
// calendar with his birthday, the story's first day and the month grid by keyboard; the tracker off by default with
// its agreed copy; opting in and logging a first day; filled "logged" and outlined "predicted" hearts; a stubbed
// Caring message, pressed in the Rough day window (#2587: the window holds it on a day the tracker marks, and nothing
// is sent before the press), that carries exactly one line about today (no other request, query string or body says
// anything about the cycle), kept for the day with no second request and voiced in his voice through Otome's audio with
// no cacheKey (a spy on the host's voice service); "Keep it off the model" sending nothing; and Delete all. Then, with
// Otome Hearth's storage blocked (a private window), Remind Me and the tracker still render and say what they could not
// keep. Across midnight, a caring message that shows gives way to its button rather than ask again, one still on its
// way is not kept for yesterday, and its part of the window goes with the day. In two tabs, a mode, a change or a
// Delete all made in the other one is what counts, and focus waits on the window's Close when the part goes while it
// holds focus. In the Marinara app (#3121) a saved "Send today's line" sends nothing, and every text says so. At common phone sizes and on a desktop, on Home with a painted look and place or with neither, with long
// names, a four-word mood and a two-sentence note: the rail's order (#2587) and its four round buttons (Remind Me, Your
// thoughts…, Goodnight and the Hearth's door, side by side at the foot of the rail) are wholly on screen, and no rail
// button covers the note, the nameplate, the top bar, the dock or his tap zones. Over his painted look, in Midnight and
// Pearl, any label they show keeps 4.5:1 and each icon 3:1.
// Run: node scripts/run-package-browser-tests.mjs otome-forge tests/package-otome-forge-remind.e2e.ts
import { expect, test, type Locator, type Page } from "./fixtures/package-browser.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to a compatible Engine checkout");
const appVersion = JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")).version;
const catalog: Record<string, string> = JSON.parse(
  readFileSync(
    resolve(__dirname, "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/locales/en.json"),
    "utf8",
  ),
);
const comfortFallback = Object.entries(catalog)
  .filter(([key]) => key.startsWith("ui.otomeForge.fallback.comfort"))
  .map(([, text]) => `“${text}”`);

type Json = Record<string, any>;
interface Call {
  method: string;
  path: string;
  body: Json | undefined;
  /** The request's `timeZone` (query or body): the conversation's zone. */
  zone: string | null;
}

const RUN = "r-e2e-remind1";
const ILVAR = "li-ilvar-0001";
const CASSIAN = "li-cassian-0002";
const CARE_NOTE = "Blanket, tea, and no arguments tonight. I’ll keep the kettle warm.";
const CYCLE_KEY = "otome-forge:cycle:v1";
const CARE_KEY = "otome-forge:care-note:v1";

/** The local date in the conversation's zone, which every request names. */
const dayIn = (zone: string, date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
/** The first instant after `from` (ms) when the local date in `zone` changes. */
function nextMidnight(zone: string, from: number): number {
  const day = dayIn(zone, new Date(from));
  let [low, high] = [from, from + 48 * 3_600_000];
  while (high - low > 1_000) {
    const middle = Math.floor((low + high) / 2);
    if (dayIn(zone, new Date(middle)) === day) low = middle;
    else high = middle;
  }
  return high;
}
const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const longDate = (day: string) =>
  new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));

/** A flat image of `width` × `height` (a data: URL, which the Engine's CSP allows), for a look or a place. */
const flat = (width: number, height: number, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${fill}"/></svg>`,
  )}`;
const LOOK_FILL = "#8c96c8";
const PLACE = flat(768, 1344, "#3c466e");
const TWO_SENTENCES =
  "The lab light was on again past midnight. I left you the last of the plum tea on the second shelf and a warm scarf by the door.";

/**
 * `images`: his painted look (a full-body figure with tap zones over it, in `lookFill`) before a painted place, as Home
 * has it. `name`, `noteText` and `mood` change Ilvar's nameplate and note.
 */
function createRemindStub({
  images = false,
  lookFill = LOOK_FILL,
  name = "Ilvar Thorne",
  noteText = "The lab light was on again.",
  mood = { word: "calm", reason: "quiet morning" },
} = {}) {
  const LOOK = flat(832, 1216, lookFill);
  const calls: Call[] = [];
  /** While set, the care-note answer waits for it (a slow provider). */
  let careGate: Promise<void> | null = null;
  const now = () => new Date().toISOString();
  let zone = "UTC";
  const today = () => dayIn(zone, new Date());
  const pronouns = { subject: "he", object: "him", possessive: "his" };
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
      images: { connectionId: null, rating: "sfw", ask: false, expressions: true },
      connections: { narration: "conn-text" },
      forge: { phase: "ready", steps: [] },
      // Voices on (Settings → Audio), so the note and the caring message can be played (Otome's audio).
      audio: { tts: true },
    },
    player: {
      personaId: "persona-mira",
      name: "Mira Vale",
      pronouns: { subject: "she", object: "her", possessive: "her" },
      traits: [],
      goal: "",
      look: { identityLine: "", outfitLine: "" },
    },
    lis: [
      {
        id: ILVAR,
        name,
        pronouns,
        source: "card",
        accent: "#9DB8F0",
        level: 2,
        stage: 2,
        ...(images ? { portrait: LOOK } : {}),
      },
      { id: CASSIAN, name: "Cassian", pronouns, source: "archetype", accent: "#E7A6B8", level: 1, stage: 1 },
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
  const home = { li: ILVAR as string, show: "him" as "him" | "me" };
  const note = (li: string) => ({
    li,
    dayKey: today(),
    text: li === ILVAR ? noteText : "The canals froze at dawn.",
    face: "",
    mood,
    at: now(),
  });

  const answer = (call: Call): { status: number; json: unknown; headers?: Record<string, string> } => {
    calls.push(call);
    if (call.zone) zone = call.zone;
    const path = call.path.replace(/^\/api\/otome-forge/u, "");
    const base = `/runs/${RUN}`;
    if (path === "/index" || path === "/index/opened") return { status: 200, json: { index } };
    if (path === base) return { status: 200, json: { view: structuredClone(view) } };
    if (path === `${base}/home`) {
      return {
        status: 200,
        json: {
          li: home.li,
          show: home.show,
          note: note(home.li),
          look: images && home.li === ILVAR ? { url: LOOK, source: "look", cutoutState: "uncut" } : null,
          faces: {},
          lines: { ready: true },
          rupture: false,
          unread: 0,
          backdrop: images ? { url: PLACE, kind: "place" } : null,
        },
      };
    }
    if (path === `${base}/home/set`) {
      if (call.body!.li) home.li = call.body!.li;
      return { status: 200, json: { home } };
    }
    if (path === `${base}/home/note`) return { status: 200, json: { note: note(call.body!.li) } };
    const lines = /^\/runs\/[^/]+\/lis\/([^/]+)\/lines$/u.exec(path);
    if (lines) {
      // Cassian's comfort lines aren't written yet: the catalog's stand in.
      return {
        status: 200,
        json: {
          ready: true,
          stage: 2,
          rupture: false,
          tap: null,
          annoyed: [],
          cold: [],
          comfort: lines[1] === ILVAR ? ["Sit. Tea first, then everything else."] : [],
          claw: null,
        },
      };
    }
    if (path === `${base}/calendar`) {
      return {
        status: 200,
        json: {
          birthdays: [
            { li: ILVAR, md: shift(today(), 3).slice(5) },
            { li: "li-gone-9999", md: today().slice(5) },
            { li: CASSIAN, md: "02-31" },
          ],
          anniversaries: [
            { md: today().slice(5), label: "The Clockwork Masquerade", year: Number(today().slice(0, 4)) },
          ],
          bannerEnds: [],
        },
      };
    }
    if (path === `${base}/care-note`) {
      return { status: 200, json: { note: CARE_NOTE, source: "model" }, headers: { "cache-control": "no-store" } };
    }
    return { status: 404, json: { error: `No stub for ${call.method} ${call.path}`, code: "not-found" } };
  };
  /** Holds the next care-note answers until the returned function is called. */
  const holdCare = () => {
    let release = () => {};
    careGate = new Promise<void>((resolve) => (release = resolve));
    return () => {
      careGate = null;
      release();
    };
  };
  return { calls, answer, zone: () => zone, holdCare, careGate: () => careGate };
}

type Stub = ReturnType<typeof createRemindStub>;

/** Every request to the Engine's /api, Otome Hearth's or not: its path with the query string, and its raw body. */
interface Seen {
  method: string;
  url: string;
  body: string;
}

async function stubRoutes(page: Page, stub: Stub, spoken: string[]): Promise<Seen[]> {
  const seen: Seen[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) {
      seen.push({ method: request.method(), url: url.pathname + url.search, body: request.postData() ?? "" });
    }
  });
  await page.route("**/api/otome-forge/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const body = request.method() === "POST" ? request.postDataJSON() : undefined;
    const gate = url.pathname.endsWith("/care-note") ? stub.careGate() : null;
    if (gate) await gate;
    const { status, json, headers } = stub.answer({
      method: request.method(),
      path: url.pathname,
      body,
      zone: url.searchParams.get("timeZone") ?? body?.timeZone ?? null,
    });
    await route.fulfill({ status, json, headers });
  });
  await page.route("**/api/connections", (route) =>
    route.fulfill({ json: [{ id: "conn-text", name: "Nocturne", provider: "openai", model: "night-1" }] }),
  );
  // The Engine's voice routes (Otome's voice picking reads them): the pool's voice for him, and a silent clip a line.
  await page.route("**/api/tts/config", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        connectionId: "conn-tts",
        connectionProfiles: {
          "conn-tts": { npcDefaultMaleVoices: ["Pool Male"], npcDefaultFemaleVoices: ["Pool Female"] },
        },
      },
    }),
  );
  await page.route("**/api/tts/voices*", (route) => route.fulfill({ json: { voices: ["Pool Male", "Pool Female"] } }));
  await page.route("**/api/tts/speak", async (route) => {
    spoken.push(String(route.request().postDataJSON()?.text ?? ""));
    await route.fulfill({ status: 200, contentType: "audio/wav", body: Buffer.alloc(44) });
  });
  return seen;
}

/**
 * Records what the host's voice service is asked to say, and with which cacheKey, by wrapping the Engine's own
 * ttsService.speakSequence (what Otome's audio controller calls). Fails when there is no such service to watch, never
 * skips.
 */
async function spyOnVoice(page: Page) {
  const found = await page.evaluate(() => {
    const host = (globalThis as unknown as { __MARINARA_HOST__?: any }).__MARINARA_HOST__;
    const service = host?.services?.tts?.ttsService;
    if (!service || typeof service.speakSequence !== "function") return false;
    const speak = service.speakSequence.bind(service);
    const asked: Array<{ text: string; voice: string; cacheKey: string | null }> = [];
    (window as unknown as { __voiceAsked: typeof asked }).__voiceAsked = asked;
    service.speakSequence = (
      requests: Array<{ text: string; voice: string; cacheKey?: string }>,
      id: string,
      options: unknown,
    ) => {
      for (const request of requests) {
        asked.push({ text: request.text, voice: request.voice, cacheKey: request.cacheKey ?? null });
      }
      return speak(requests, id, options);
    };
    return true;
  });
  expect(found, "the host's voice service to watch").toBe(true);
  return () =>
    page.evaluate(
      () =>
        (window as unknown as { __voiceAsked: Array<{ text: string; voice: string; cacheKey: string | null }> })
          .__voiceAsked,
    );
}

/** Seeds the tracker (and nothing else), then goes to Remind Me and back so Home reads it as it opens. */
async function seedTracker(page: Page, root: Locator, value: Json) {
  await page.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
    key: CYCLE_KEY,
    data: value,
  });
  await root.getByRole("button", { name: "Remind me" }).click();
  await root.getByRole("button", { name: "Back", exact: true }).click();
}

const tracker = (starts: string[], patch: Json = {}) => ({
  version: 1,
  enabled: true,
  mode: "send-today",
  cycleLength: 28,
  periodLength: 5,
  irregular: false,
  starts,
  ...patch,
});

async function openHome(page: Page): Promise<Locator> {
  // Engine's calendar greeting can appear after startup. Keep its theme through the normal, specific dialog action.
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
  }, appVersion);
  await page.goto("/");
  await page.getByRole("tab", { name: "Open Otome Hearth" }).click();
  const root = page.locator("marinara-capability-otome-forge .of-root");
  await expect(root).toBeVisible({ timeout: 60_000 });
  return root;
}

const stored = (page: Page, key: string) => page.evaluate((name) => localStorage.getItem(name), key);

/**
 * #2587: the caring message lives in the Rough day window. Home's Rough day button, the window, the part it holds on
 * a day the tracker marks, that part's Caring message button (by its exact name: the note's Play names the caring
 * message too) and the window's Close.
 */
function roughDay(page: Page, root: Locator) {
  const sheet = page.getByRole("dialog", { name: "For a rough day" });
  const part = sheet.getByRole("region", { name: "A caring message" });
  return {
    rough: root.getByRole("button", { name: "Rough day", exact: true }),
    sheet,
    part,
    caring: part.getByRole("button", { name: "Caring message", exact: true }),
    close: sheet.getByRole("button", { name: "Close" }),
  };
}
const posts = (stub: Stub, suffix: string) =>
  stub.calls.filter((call) => call.method === "POST" && call.path.endsWith(suffix));
const aboutCycle = (entry: Seen) => /period|cycle|starts/iu.test(entry.url + entry.body);

/** No horizontal scroll anywhere on the stage (390 px included). */
async function expectNoSideways(root: Locator) {
  const overflow = await root.evaluate((element) =>
    [...element.querySelectorAll<HTMLElement>(".of-page, .of-month, .of-month-grid")]
      .filter((node) => node.scrollWidth > node.clientWidth + 1)
      .map((node) => node.className),
  );
  expect(overflow).toEqual([]);
}

test("Otome Forge Remind me: the calendar, the tracker off by default, hearts, a Caring message and Delete all", async ({
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ colorScheme: "dark" });
  const stub = createRemindStub();
  const spoken: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const seen = await stubRoutes(page, stub, spoken);
  const root = await openHome(page);
  const voiceAsked = await spyOnVoice(page);

  // Off by default: the Rough day window has no caring message, and nothing is stored.
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  const zone = stub.zone();
  const today = dayIn(zone, new Date());
  const { rough, sheet, part, caring, close } = roughDay(page, root);
  await expect(root.getByRole("button", { name: "Caring message" })).toHaveCount(0);
  await rough.click();
  await expect(sheet.locator(".of-comfort-line")).toBeVisible();
  await expect(part).toHaveCount(0);
  await close.click();
  expect(await stored(page, CYCLE_KEY)).toBeNull();

  // Remind Me: focus lands on its heading; his birthday is coming up, the story began today.
  await root.getByRole("button", { name: "Remind me" }).click();
  const heading = root.getByRole("heading", { level: 1, name: "Remind me" });
  await expect(heading).toBeFocused();
  const grid = root.getByRole("grid");
  const todayCell = grid.locator(`[data-day="${today}"]`);
  await expect(todayCell).toHaveAttribute("aria-current", "date");
  await expect(todayCell).toHaveAttribute("aria-selected", "true");
  await expect(todayCell).toHaveAccessibleName(`${longDate(today)}: “The Clockwork Masquerade” began`);
  const upcoming = root.getByRole("region", { name: "Coming up" });
  await expect(upcoming).toContainText("Ilvar Thorne’s birthday");
  await expect(upcoming).toContainText("in 3 days");
  // A birthday for someone not in the cast, or on a day no year has, is never drawn.
  await expect(root.locator(".of-day-events")).not.toContainText("li-gone");
  await expect(root.getByText("Period tracker — for anyone who has periods. Off by default.")).toBeVisible();
  await expect(root.getByRole("group", { name: "What the hearts mean" })).toHaveCount(0);
  await expectNoSideways(root);
  await page.screenshot({ path: testInfo.outputPath("01-remind-off.png") });

  // The grid by keyboard: a day on, a week down, a month on and back, then home again.
  await todayCell.focus();
  await page.keyboard.press("ArrowRight");
  const tomorrow = grid.locator(`[data-day="${shift(today, 1)}"]`);
  await expect(tomorrow).toBeFocused();
  await expect(tomorrow).toHaveAttribute("aria-selected", "true");
  await expect(root.getByRole("heading", { level: 2, name: longDate(shift(today, 1)) })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(todayCell).toBeFocused();
  const monthTitle = root.locator(".of-month-title");
  const thisMonth = await monthTitle.textContent();
  await page.keyboard.press("PageDown");
  await expect(monthTitle).not.toHaveText(thisMonth!);
  await page.keyboard.press("PageUp");
  await expect(monthTitle).toHaveText(thisMonth!);
  await expect(grid.locator('[aria-selected="true"]')).toBeFocused();

  // The tracker, opened from Remind Me: off, with the agreed copy word for word.
  await root.getByRole("button", { name: "Open the tracker" }).click();
  const trackerTab = root.getByRole("tab", { name: "Tracker" });
  await expect(trackerTab).toHaveAttribute("aria-selected", "true");
  // Brought into the tab strip, even at phone width.
  const [tabBox, stripBox] = [await trackerTab.boundingBox(), await root.getByRole("tablist").boundingBox()];
  expect(tabBox!.x).toBeGreaterThanOrEqual(stripBox!.x - 1);
  expect(tabBox!.x + tabBox!.width).toBeLessThanOrEqual(stripBox!.x + stripBox!.width + 1);
  const toggle = root.getByRole("switch", { name: "Period tracker — for anyone who has periods. Off by default." });
  await expect(toggle).not.toBeChecked();
  await expect(root.getByText("Stored only in Otome Hearth's storage on this device.")).toBeVisible();
  await toggle.check();
  await expect(
    root.getByText(
      "One line about today (e.g. 'day 2 of their period') goes to your model provider (Nocturne). With a cloud provider it leaves your device. Pressing Play also sends the note to your voice provider.",
    ),
  ).toBeVisible();
  await expect(root.getByRole("radio", { name: /Send today’s line/ })).toBeChecked();
  expect(JSON.parse((await stored(page, CYCLE_KEY))!)).toMatchObject({ enabled: true, mode: "send-today", starts: [] });

  // Yesterday was the first day, so today is day 2.
  const yesterday = shift(today, -1);
  await root.getByLabel("Log an earlier first day").fill(yesterday);
  await root.getByRole("button", { name: "Add", exact: true }).click();
  await expect(root.getByText("Today is day 2 of your period.")).toBeVisible();
  expect(JSON.parse((await stored(page, CYCLE_KEY))!).starts).toEqual([yesterday]);
  await page.screenshot({ path: testInfo.outputPath("02-tracker-on.png") });

  // Back on Remind Me: filled hearts for the logged days, outlined ones labelled "predicted" for the rest.
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await expect(heading).toBeFocused();
  await expect(root.getByRole("group", { name: "What the hearts mean" })).toContainText("Logged");
  await expect(root.getByRole("group", { name: "What the hearts mean" })).toContainText("Predicted");
  await expect(todayCell).toHaveAttribute("data-cycle", "logged");
  await expect(todayCell.locator('.of-cycle-heart[data-mark="logged"]')).toHaveAttribute("fill", "currentColor");
  const predictedDay = shift(today, 1);
  if (predictedDay.slice(0, 7) !== today.slice(0, 7)) await root.getByRole("button", { name: "Next month" }).click();
  const predictedCell = grid.locator(`[data-day="${predictedDay}"]`);
  await expect(predictedCell).toHaveAttribute("data-cycle", "predicted");
  await expect(predictedCell).toHaveAccessibleName(/Period day \(predicted\)/);
  await expect(predictedCell.locator('.of-cycle-heart[data-mark="predicted"]')).toHaveAttribute("fill", "none");
  await expect(upcoming).toContainText("Period predicted to start");
  await expectNoSideways(root);
  await page.screenshot({ path: testInfo.outputPath("03-remind-hearts.png") });

  // Home: the Rough day window holds the caring message now, with what a press sends. Nothing is sent as it opens.
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await rough.click();
  await expect(part).toContainText(
    "One line about today (e.g. 'day 2 of their period') goes to your model provider (Nocturne). With a cloud provider it leaves your device. Pressing Play also sends the note to your voice provider.",
  );
  await expect(caring).toBeInViewport();
  expect(posts(stub, "/care-note")).toHaveLength(0);
  await page.screenshot({ path: testInfo.outputPath("04-rough-day-caring.png") });
  // Caring message, once: the note shows there, in the window, and focus waits on its part as the button gives way.
  // The request carries exactly one line about today and nothing else.
  await caring.click();
  await expect(part).toContainText(CARE_NOTE);
  await expect(part).toBeFocused();
  const sent = posts(stub, "/care-note");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body).toEqual({
    li: ILVAR,
    careLine: "Mira Vale has told you: today is day 2 of her period.",
    timeZone: zone,
    debugMode: false,
  });
  // No other request to the Engine, Otome Hearth's or not, ever carried anything about the cycle: not in its path,
  // its query string or its body. Only the one care-note POST names it, and no request names a logged day.
  expect(seen.filter(aboutCycle).map((entry) => `${entry.method} ${entry.url}`)).toEqual([
    `POST /api/otome-forge/runs/${RUN}/care-note`,
  ]);
  expect(seen.filter((entry) => (entry.url + entry.body).includes(yesterday))).toEqual([]);
  await expect(sheet).not.toContainText("Reply");

  // Its own Play (the comfort line's is "Hear Ilvar Thorne say it") voices it in his voice (Otome's voice picking: the
  // pool's, for him) with no cacheKey, so its audio never lands in the Engine's audio cache.
  await part.getByRole("button", { name: "Hear Ilvar Thorne read the caring message" }).click();
  await expect.poll(() => spoken).toContain(CARE_NOTE);
  const voiced = (await voiceAsked()).filter((entry) => entry.text === CARE_NOTE);
  expect(voiced.length).toBeGreaterThan(0);
  expect(voiced.every((entry) => entry.cacheKey === null && entry.voice === "Pool Male")).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("05-caring-message.png") });
  await close.click();
  await expect(rough).toBeFocused();

  // Kept for today: the window opens with the button again, and pressing it asks nothing more.
  expect(JSON.parse((await stored(page, CARE_KEY))!)).toMatchObject({ dayKey: today });
  await rough.click();
  await caring.click();
  await expect(part).toContainText(CARE_NOTE);
  expect(posts(stub, "/care-note")).toHaveLength(1);
  await close.click();

  // Keep it off the model: Cassian answers with a catalog comfort line, and no request is made.
  await root.getByRole("button", { name: "Settings" }).click();
  await root.getByRole("tab", { name: "Tracker" }).click();
  await root.getByText("Keep it off the model", { exact: true }).click();
  await expect(root.getByRole("radio", { name: /Keep it off the model/ })).toBeChecked();
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await root.getByRole("button", { name: "Who’s home" }).click();
  await page
    .getByRole("dialog", { name: "Who’s home" })
    .getByRole("button", { name: /Cassian/ })
    .click();
  await expect(root.getByRole("heading", { level: 1, name: "Cassian" })).toBeVisible();
  await rough.click();
  await expect(part).toContainText(
    "Nothing about your cycle leaves this browser. Love interests answer with comfort lines written in advance.",
  );
  await caring.click();
  await expect(part).toContainText("Kept off the model: one of Cassian’s comfort lines, written in advance.");
  expect(comfortFallback).toContain(await part.locator(".of-comfort-line").textContent());
  expect(posts(stub, "/care-note")).toHaveLength(1);
  await close.click();

  // Delete all cycle data: one click, both keys gone, the tracker off again, and no caring message in the window.
  await root.getByRole("button", { name: "Settings" }).click();
  await root.getByRole("tab", { name: "Tracker" }).click();
  await root.getByRole("button", { name: "Delete all cycle data" }).click();
  await expect(
    root.getByText("You deleted all cycle data from this browser, with today’s caring messages."),
  ).toBeVisible();
  await expect(root.getByRole("switch", { name: /Period tracker/ })).not.toBeChecked();
  expect(await stored(page, CYCLE_KEY)).toBeNull();
  expect(await stored(page, CARE_KEY)).toBeNull();
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Cassian" })).toBeVisible();
  await rough.click();
  await expect(sheet.locator(".of-comfort-line")).toBeVisible();
  await expect(part).toHaveCount(0);
  expect(posts(stub, "/care-note")).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test("Otome Forge Remind me with its storage blocked, at reduced motion in Pearl: everything renders and says what it can't keep", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  // A private window that refuses Otome Hearth's storage: every access to its keys throws.
  await page.addInitScript(() => {
    for (const method of ["getItem", "setItem", "removeItem"] as const) {
      const original = Storage.prototype[method] as (...args: string[]) => unknown;
      Storage.prototype[method] = function (this: Storage, ...args: string[]) {
        if (String(args[0]).startsWith("otome-forge:")) throw new DOMException("Blocked", "SecurityError");
        return original.apply(this, args);
      } as never;
    }
  });
  const stub = createRemindStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);

  await root.getByRole("button", { name: "Remind me" }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Remind me" })).toBeFocused();
  await expect(root.getByRole("grid")).toBeVisible();
  await expect(root.getByRole("region", { name: "Coming up" })).toContainText("Ilvar Thorne’s birthday");
  // In Pearl the selected day keeps a 2 px border in its deeper champagne (Pearl's champagne-text, 4.5:1 or more on any
  // of its glass), with focus elsewhere.
  await root.getByRole("button", { name: "Next month" }).focus();
  const selectedBorder = await root
    .locator('.of-day[aria-selected="true"]')
    .evaluate((cell) => `${getComputedStyle(cell).borderTopWidth} ${getComputedStyle(cell).borderTopColor}`);
  expect(selectedBorder).toBe("2px rgb(124, 90, 29)");

  // The birthday's status region is there before anything goes wrong, so the notice is announced as it fills in.
  const birthdayStatus = root.getByRole("region", { name: "Your birthday" }).getByRole("status");
  await expect(birthdayStatus).toHaveCount(1);
  await expect(birthdayStatus).toBeEmpty();

  // The birthday form takes focus as it opens and gives it back to Change as it closes.
  await root.getByRole("button", { name: "Add your birthday" }).click();
  const month = root.getByLabel("Month", { exact: true });
  await expect(month).toBeFocused();
  await month.selectOption("03");
  await root.getByLabel("Day", { exact: true }).selectOption("14");
  await root.getByRole("button", { name: "Save", exact: true }).click();
  await expect(root.getByRole("button", { name: "Change" })).toBeFocused();
  await expect(birthdayStatus).toHaveText(
    "This browser didn’t keep that change: it lasts only while this screen is open.",
  );

  // The tracker turns on for this screen and says it wasn't kept; Delete all says the browser refused.
  await root.getByRole("button", { name: "Open the tracker" }).click();
  const toggle = root.getByRole("switch", { name: /Period tracker/ });
  await toggle.check();
  await expect(toggle).toBeChecked();
  await expect(
    root.getByText("This browser didn’t keep that change: it lasts only while this screen is open."),
  ).toBeVisible();
  await root.getByRole("button", { name: "Delete all cycle data" }).click();
  await expect(root.getByText(/Cleared here. This browser blocks Otome Hearth’s storage/)).toBeVisible();
  await expect(toggle).not.toBeChecked();
  const breathe = await root.locator(".of-screen").evaluate((element) => getComputedStyle(element).animationName);
  expect(breathe).toBe("none");
  await page.screenshot({ path: testInfo.outputPath("06-blocked-storage.png") });
  expect(posts(stub, "/care-note")).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});

test("Otome Forge Caring message across midnight: one that shows gives way to its button rather than ask again, and the day's note goes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // The page's clock: real time flows on from here, and the test jumps it past midnight.
  await page.clock.install({ time: new Date("2026-11-10T11:00:00Z") });
  const stub = createRemindStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  const zone = stub.zone();
  const pageNow = await page.evaluate(() => Date.now());
  const today = dayIn(zone, new Date(pageNow));

  // Yesterday was a first day (so today is day 2 and tomorrow day 3), and yesterday's caring message is still stored.
  await page.evaluate(
    ({ cycle, care, stale }) => {
      localStorage.setItem(cycle.key, JSON.stringify(cycle.value));
      localStorage.setItem(care, JSON.stringify(stale));
    },
    {
      cycle: {
        key: CYCLE_KEY,
        value: {
          version: 1,
          enabled: true,
          mode: "send-today",
          cycleLength: 28,
          periodLength: 5,
          irregular: false,
          starts: [shift(today, -1)],
        },
      },
      care: CARE_KEY,
      stale: {
        version: 1,
        dayKey: shift(today, -1),
        notes: { [`${RUN} ${ILVAR}`]: { text: "Old.", source: "model", at: "" } },
      },
    },
  );
  // Home reads the tracker as it opens.
  await root.getByRole("button", { name: "Remind me" }).click();
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await expect.poll(() => stored(page, CARE_KEY)).toBeNull();

  const { rough, part, caring } = roughDay(page, root);
  await rough.click();
  await caring.click();
  await expect(part).toContainText(CARE_NOTE);
  expect(posts(stub, "/care-note").map((call) => call.body!.careLine)).toEqual([
    "Mira Vale has told you: today is day 2 of her period.",
  ]);

  // Midnight passes with the note showing: the button comes back in its place, nothing is asked for the new day, and
  // today's note goes. Focus stays where it waited, on the part.
  const midnight = nextMidnight(zone, await page.evaluate(() => Date.now()));
  await page.clock.fastForward(midnight - (await page.evaluate(() => Date.now())) + 61_000);
  await expect(caring).toBeVisible();
  await expect(part).not.toContainText(CARE_NOTE);
  expect(posts(stub, "/care-note")).toHaveLength(1);
  await expect.poll(() => stored(page, CARE_KEY)).toBeNull();
  await expect(part).toBeFocused();

  // Pressed again on the new day: one request, with the new day's line.
  await caring.click();
  await expect(part).toContainText(CARE_NOTE);
  expect(posts(stub, "/care-note").map((call) => call.body!.careLine)).toEqual([
    "Mira Vale has told you: today is day 2 of her period.",
    "Mira Vale has told you: today is day 3 of her period.",
  ]);
  expect(pageErrors).toEqual([]);
});

test("Otome Forge Caring message on the last period day: one still on its way at midnight is not kept, and focus stays in the window", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date("2026-11-10T11:00:00Z") });
  const stub = createRemindStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  const zone = stub.zone();
  const today = dayIn(zone, new Date(await page.evaluate(() => Date.now())));
  // Day 5 of 5: tomorrow the tracker has nothing to say, so the caring message's part goes at midnight.
  await seedTracker(page, root, tracker([shift(today, -4)]));
  const { rough, sheet, part, caring, close } = roughDay(page, root);

  // A slow provider: the note is still on its way when midnight passes.
  const release = stub.holdCare();
  await rough.click();
  await caring.click();
  await expect(part).toContainText("Ilvar Thorne is writing to you…");
  const midnight = nextMidnight(zone, await page.evaluate(() => Date.now()));
  await page.clock.fastForward(midnight - (await page.evaluate(() => Date.now())) + 61_000);
  await expect(part).toHaveCount(0);
  // The part went with the day while it held focus: the window stays, and focus waits on its Close rather than fall
  // to the page.
  await expect(sheet.locator(".of-comfort-line")).toBeVisible();
  await expect(close).toBeFocused();

  const answered = page.waitForResponse((response) => response.url().includes("/care-note"));
  release();
  await answered;
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(await stored(page, CARE_KEY), "yesterday's note is not kept after the day changed").toBeNull();
  expect(posts(stub, "/care-note")).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test("Otome Forge in two tabs: a mode, a change or a Delete all made in the other one is what counts", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createRemindStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  const zone = stub.zone();
  const today = dayIn(zone, new Date());
  const yesterday = shift(today, -1);
  await seedTracker(page, root, tracker([yesterday]));
  const { rough, sheet, part, caring, close } = roughDay(page, root);
  await rough.click();
  await expect(caring).toBeVisible();
  // The other tab: the same origin, so the same storage; changes there reach this one as storage events.
  const other = await page.context().newPage();
  await other.goto("/");
  const deleteAllThere = () =>
    other.evaluate((keys) => keys.forEach((key) => localStorage.removeItem(key)), [CYCLE_KEY, CARE_KEY]);

  // Delete all in the other tab while a caring message is on its way here: its part leaves the window, focus waits on
  // the window's Close, and the note that lands afterwards is not kept.
  const release = stub.holdCare();
  await caring.click();
  await expect(part).toContainText("Ilvar Thorne is writing to you…");
  await deleteAllThere();
  await expect(part).toHaveCount(0);
  await expect(sheet.locator(".of-comfort-line")).toBeVisible();
  await expect(close).toBeFocused();
  const answered = page.waitForResponse((response) => response.url().includes("/care-note"));
  release();
  await answered;
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(await stored(page, CARE_KEY)).toBeNull();
  expect(await stored(page, CYCLE_KEY)).toBeNull();

  // Turned on again over there: Caring message comes back here, in the open window, without a reload.
  await other.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
    key: CYCLE_KEY,
    data: tracker([yesterday]),
  });
  await expect(caring).toBeVisible();

  // "Keep it off the model" chosen where this tab never heard of it (no event): the press reads it and sends nothing.
  await page.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
    key: CYCLE_KEY,
    data: tracker([yesterday], { mode: "keep-off-model" }),
  });
  await caring.click();
  await expect(part).toContainText("Kept off the model: one of Ilvar Thorne’s comfort lines, written in advance.");
  expect(posts(stub, "/care-note")).toHaveLength(1);
  await close.click();

  // Remind Me logs a start on the tracker as stored now: a change it never heard of (irregular) stays.
  await root.getByRole("button", { name: "Remind me" }).click();
  await page.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
    key: CYCLE_KEY,
    data: tracker([yesterday], { mode: "keep-off-model", irregular: true }),
  });
  const grid = root.getByRole("grid");
  const earlier = shift(today, -30);
  while (!(await grid.locator(`[data-day="${earlier}"]`).count())) {
    await root.getByRole("button", { name: "Previous month" }).click();
  }
  await grid.locator(`[data-day="${earlier}"]`).click();
  await root.getByRole("button", { name: "My period started this day" }).click();
  expect(JSON.parse((await stored(page, CYCLE_KEY))!)).toMatchObject({
    mode: "keep-off-model",
    irregular: true,
    starts: [earlier, yesterday],
  });

  // Delete all over there: this screen follows at once, and nothing it held is written back.
  await deleteAllThere();
  await expect(root.getByRole("button", { name: /My period started this day|Remove this first day/ })).toHaveCount(0);
  await expect(root.getByRole("group", { name: "What the hearts mean" })).toHaveCount(0);
  expect(await stored(page, CYCLE_KEY)).toBeNull();
  await other.close();
  expect(pageErrors).toEqual([]);
});

test.describe("in the Marinara app", () => {
  test.use({ userAgent: async ({ userAgent }, use) => use(`${userAgent} MarinaraEngineApp`) });

  test("Otome Forge Caring message with a saved “Send today’s line” sends nothing, and every text says so (#3121)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const stub = createRemindStub();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const seen = await stubRoutes(page, stub, []);
    const root = await openHome(page);
    await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
    const today = dayIn(stub.zone(), new Date());
    const yesterday = shift(today, -1);
    await seedTracker(page, root, tracker([yesterday]));
    const { rough, part, caring, close } = roughDay(page, root);
    const keptOff = "Kept off the model: one of Ilvar Thorne’s comfort lines, written in advance.";

    await rough.click();
    await caring.click();
    await expect(part.locator(".of-comfort-line")).toBeVisible();
    expect(posts(stub, "/care-note")).toHaveLength(0);
    await expect(part.locator(".of-comfort-line")).toHaveText("“Sit. Tea first, then everything else.”");
    await expect(part).toContainText(keptOff);
    await close.click();

    // A note the model wrote earlier today is not shown again: its Play would send it to the voice provider.
    await page.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
      key: CARE_KEY,
      data: {
        version: 1,
        dayKey: today,
        notes: { [`${RUN} ${ILVAR}`]: { text: CARE_NOTE, source: "model", state: "day:2", at: "" } },
      },
    });
    const appText =
      "In the Marinara app, nothing about your cycle is sent to a model. Love interests answer with comfort lines written in advance.";
    await rough.click();
    await expect(part).toContainText(appText);
    await page.screenshot({ path: testInfo.outputPath("07-app-rough-day.png") });
    await caring.click();
    await expect(part).toContainText(keptOff);
    await expect(part).not.toContainText(CARE_NOTE);
    await close.click();

    // Settings → Tracker: nothing to choose, the tracker itself as ever, and the same words while it is off.
    await root.getByRole("button", { name: "Settings" }).click();
    await root.getByRole("tab", { name: "Tracker" }).click();
    await expect(root.getByText("Today is day 2 of your period.")).toBeVisible();
    await expect(root.getByText(appText)).toBeVisible();
    await expect(root.locator(".of-tracker").getByRole("radio")).toHaveCount(0);
    await expect(root.locator(".of-tracker")).not.toContainText(/one line/iu);
    await root.getByRole("switch", { name: "My cycle is irregular" }).check();
    expect(JSON.parse((await stored(page, CYCLE_KEY))!)).toMatchObject({ irregular: true, starts: [yesterday] });
    await root.getByText(appText).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("08-app-tracker.png") });
    await root.getByRole("switch", { name: /Period tracker/ }).uncheck();
    await expect(root.getByText(appText)).toBeVisible();

    await root.getByRole("tab", { name: "Privacy & data" }).click();
    await expect(root.getByText(/In the app, nothing about your cycle is sent to a model/)).toBeVisible();
    await expect(root.getByText(/one line about today/iu)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("09-app-privacy.png") });

    expect(posts(stub, "/care-note")).toHaveLength(0);
    expect(seen.filter(aboutCycle)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});

test("Otome Forge Caring message that goes while it holds focus in the Rough day window: focus waits on Close", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createRemindStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  const yesterday = shift(dayIn(stub.zone(), new Date()), -1);
  await seedTracker(page, root, tracker([yesterday]));
  const { rough, part, caring, close } = roughDay(page, root);
  const other = await page.context().newPage();
  await other.goto("/");

  // Read, with focus on the note's own Play: its part then goes with the tracker turned off in the other tab.
  await rough.click();
  await caring.click();
  await expect(part).toContainText(CARE_NOTE);
  await part.getByRole("button", { name: "Hear Ilvar Thorne read the caring message" }).focus();
  await other.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
    key: CYCLE_KEY,
    data: tracker([yesterday], { enabled: false }),
  });
  await expect(part).toHaveCount(0);
  await expect(close).toBeFocused();

  // Back on, its button focused by keyboard, then Delete all over there: the same.
  await other.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
    key: CYCLE_KEY,
    data: tracker([yesterday]),
  });
  await expect(caring).toBeVisible();
  // Caring message is the window's first stop, so Tab goes round to it from Close, its last.
  await page.keyboard.press("Tab");
  await expect(caring).toBeFocused();
  await other.evaluate((keys) => keys.forEach((key) => localStorage.removeItem(key)), [CYCLE_KEY, CARE_KEY]);
  await expect(part).toHaveCount(0);
  await expect(close).toBeFocused();
  await other.close();
  expect(posts(stub, "/care-note")).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

/** The lowest WCAG contrast of `color` against the pixels of a PNG (base64), worked out in the page. */
function lowestContrast(page: Page, png: string, color: string) {
  return page.evaluate(
    async ({ png, color }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      const channel = (value: number) => {
        const s = value / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (r: number, g: number, b: number) =>
        0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      const [r, g, b] = (color.match(/\d+(\.\d+)?/g) ?? []).map(Number);
      const own = luminance(r!, g!, b!);
      let lowest = Infinity;
      for (let i = 0; i < pixels.length; i += 4) {
        const other = luminance(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
        lowest = Math.min(lowest, (Math.max(own, other) + 0.05) / (Math.min(own, other) + 0.05));
      }
      return lowest;
    },
    { png, color },
  );
}

// Over his painted look, a mid-tone outfit and a pale one, in both moods: any label the rail's round buttons show
// keeps 4.5:1 against what is behind it, and each icon, which alone carries the meaning of a round button, 3:1 (WCAG
// 1.4.3 and 1.4.11), Your thoughts…' drawn bubble (#2127) included. (#2587: the rose Caring message button is gone;
// Goodnight and the Hearth's door are locked here, greyed as a control that leads nowhere is.)
for (const scheme of ["dark", "light"] as const) {
  for (const lookFill of [LOOK_FILL, "#d9d3e6"]) {
    test(`Otome Forge Remind me and Your thoughts… over his painted look (${lookFill}) in ${scheme === "dark" ? "Midnight" : "Pearl"}: labels keep 4.5:1 and icons 3:1`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 375, height: 667 });
      const stub = createRemindStub({ images: true, lookFill });
      await stubRoutes(page, stub, []);
      const root = await openHome(page);
      await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
      await expect(root.locator('.of-home-l0[data-backdrop="place"]')).toBeVisible();
      /** The lowest contrast of `part`'s own colour against its box with it hidden (an icon's strokes are currentColor). */
      const contrastOf = async (part: Locator, hide: "visibility" | "color") => {
        const color = await part.evaluate((element) => getComputedStyle(element).color);
        const box = (await part.boundingBox())!;
        await part.evaluate(
          (element, hide) => ((element as HTMLElement).style[hide] = hide === "color" ? "transparent" : "hidden"),
          hide,
        );
        const png = (await page.screenshot({ clip: box })).toString("base64");
        await part.evaluate((element, hide) => ((element as HTMLElement).style[hide] = ""), hide);
        return lowestContrast(page, png, color);
      };
      for (const name of ["Remind me", "Your thoughts…"]) {
        const button = root.getByRole("button", { name });
        await expect(button).toBeVisible();
        for (const label of await button.locator("span:not(.of-visually-hidden)").all()) {
          expect(await contrastOf(label, "color"), `${name}'s label against what is behind it`).toBeGreaterThanOrEqual(
            4.5,
          );
        }
        expect(
          await contrastOf(button.locator("svg"), "visibility"),
          `${name}'s icon against what is behind it`,
        ).toBeGreaterThanOrEqual(3);
      }
    });
  }
}

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

// Phone browsers' common sizes (with their bars), the smallest first, on Home with and without art; then long names and
// a four-word mood (the nameplate wraps inside itself) and a two-sentence note (the note's row giving way to the rail),
// and a desktop window.
const PHONES = [
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 664 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
];
const FOUR_WORDS = { word: "wistful", reason: "missing the harbour lights" };
const LAYOUTS: Array<{
  width: number;
  height: number;
  images: boolean;
  name?: string;
  mood?: { word: string; reason: string };
  noteText?: string;
}> = [
  ...[false, true].flatMap((images) => PHONES.map((size) => ({ ...size, images }))),
  { width: 360, height: 640, images: true, mood: FOUR_WORDS },
  { width: 390, height: 664, images: true, mood: FOUR_WORDS },
  { width: 360, height: 640, images: true, name: "Lucien Delacroix" },
  { width: 375, height: 667, images: true, name: "Lucien Delacroix" },
  { width: 390, height: 664, images: true, name: "Maximilian Ashgrove", mood: FOUR_WORDS },
  { width: 390, height: 664, images: false, name: "Maximilian Ashgrove", mood: FOUR_WORDS },
  { width: 375, height: 667, images: true, noteText: TWO_SENTENCES },
  { width: 390, height: 664, images: true, noteText: TWO_SENTENCES },
  { width: 360, height: 640, images: false, noteText: TWO_SENTENCES },
  { width: 1280, height: 720, images: true, name: "Lucien Delacroix", mood: FOUR_WORDS },
];
for (const layout of LAYOUTS) {
  const { width, height, images, name = "Ilvar Thorne", mood, noteText } = layout;
  const what = [
    images ? "with a painted look and place" : "without images",
    layout.name ? `“${name}”` : "",
    mood ? "a four-word mood" : "",
    noteText ? "a two-sentence note" : "",
  ]
    .filter(Boolean)
    .join(", ");
  test(`Otome Forge Home at ${width} × ${height} ${what}: the rail, with its four round buttons at its foot, leaves the note, the nameplate and his tap zones free`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // His figure holds still (no drift, breath or parallax), so the hit test below is exact rather than a snapshot.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    const stub = createRemindStub({ images, name, noteText, mood });
    const spoken: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await stubRoutes(page, stub, spoken);
    const root = await openHome(page);
    await expect(root.getByRole("heading", { level: 1, name })).toBeVisible();
    // On a day the tracker marks, as on any other: the caring message is in the Rough day window (#2587), so the rail
    // is the same.
    await seedTracker(page, root, tracker([shift(dayIn(stub.zone(), new Date()), -1)]));
    await expect(root.getByRole("button", { name: "Caring message" })).toHaveCount(0);
    await expect(root.locator(".of-home")).toHaveAttribute("data-figure", images ? "look" : "medallion");
    if (images) await expect(root.locator('.of-home-l0[data-backdrop="place"]')).toBeVisible();

    // Clicked where it is drawn: Playwright refuses when another element would take the click.
    await root.getByRole("button", { name: `Hear ${name} read the note` }).click();
    await expect.poll(() => spoken).toContain(noteText ?? "The lab light was on again.");
    const note = (await root.locator(".of-note").first().boundingBox())!;

    // The rail with its row of round buttons at its foot: one column under the note (never a second one over his figure), every
    // button wholly on screen and clear of the note (its Play and Reply inside it), the nameplate, the top bar and the
    // dock. #2587, top to bottom: Him / Me, Messages, Rough day and Who's home, then the round buttons side by side:
    // Remind Me, Your thoughts… (#2127), Goodnight and, last, the Hearth's door (#2542).
    const rail = root.locator(".of-home-rail");
    const items = rail.locator(":scope > :not(.of-home-rail-row), .of-home-rail-row > *");
    await expect(items).toHaveCount(8);
    const remind = root.getByRole("button", { name: "Remind me" });
    const hearth = root.getByRole("button", { name: "Hearth", exact: true });
    await expect(items.nth(0)).toHaveAccessibleName("Who stands on Home");
    await expect(items.nth(1)).toHaveAccessibleName("Messages");
    await expect(items.nth(2)).toHaveAccessibleName("Rough day");
    await expect(items.nth(3)).toHaveAccessibleName("Who’s home");
    await expect(items.nth(4)).toHaveAccessibleName("Remind me");
    await expect(items.nth(5)).toHaveAccessibleName("Your thoughts…");
    await expect(items.nth(6)).toHaveAccessibleName("Goodnight");
    await expect(items.nth(7)).toHaveAccessibleName("Hearth");
    const covers = await root.evaluate((element) =>
      [...element.querySelectorAll(".of-note, .of-home-plate, .of-topbar, .of-dock, .of-dock-item")].map((node) => {
        const rect = node.getBoundingClientRect();
        const name = node.getAttribute("aria-label") ?? node.className.split(" ")[0]!;
        return { name, box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
      }),
    );
    for (const item of await items.all()) {
      await expect(item).toBeInViewport({ ratio: 1 });
      const box = (await item.boundingBox())!;
      const label = (await item.getAttribute("aria-label")) ?? (await item.textContent());
      for (const cover of covers) expect(overlaps(box, cover.box), `${cover.name} and ${label}`).toBe(false);
    }
    const [remindBox, hearthBox] = [(await remind.boundingBox())!, (await hearth.boundingBox())!];
    expect(Math.abs(remindBox.y - hearthBox.y), "Remind me and the Hearth's door share a row").toBeLessThan(1.5);
    const railBoxes: Box[] = [];
    for (const button of await rail.locator(":scope > *").all()) railBoxes.push((await button.boundingBox())!);
    expect(new Set(railBoxes.map((box) => Math.round(box.x))).size, "the rail keeps to one column").toBe(1);
    const railBox = (await rail.boundingBox())!;
    expect(railBox.y, "the rail stays under the note").toBeGreaterThanOrEqual(note.y + note.height - 1);

    // His tap zones: no tap meant for one ever lands on the rail (every point of each zone's own rounded shape, every
    // 3 px, is checked by hit testing), the round buttons included, whatever his name.
    const zones = root.getByRole("group", { name: `Touch ${name}` }).getByRole("button");
    // #2152: head, cheek, chest and hand (an SFW story has no fifth).
    await expect(zones).toHaveCount(4);
    const taken = await root.evaluate((element) => {
      const scope = element.getRootNode() as Document | ShadowRoot;
      const found: string[] = [];
      for (const zone of element.querySelectorAll<HTMLElement>(".of-tap-zone, .of-tap-pill")) {
        const box = zone.getBoundingClientRect();
        const label = zone.getAttribute("aria-label") ?? zone.textContent?.trim() ?? "";
        for (let x = box.left + 1; x < box.right; x += 3) {
          for (let y = box.top + 1; y < box.bottom; y += 3) {
            const stack = scope.elementsFromPoint(x, y);
            if (!stack.includes(zone)) continue;
            const over = stack[0]?.closest(".of-home-rail button, .of-home-rail .of-himme");
            if (over) found.push(`${over.getAttribute("aria-label") ?? over.textContent?.trim()} over ${label}`);
          }
        }
      }
      return [...new Set(found)];
    });
    expect(taken, "no tap meant for his zones lands on the rail").toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
