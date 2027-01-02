// Otome Hearth in the Engine's Home tab: the setup wizard (with stubbed /api/otome-forge routes, connections, personas
// and cards), the 18+ gate when Explicit is picked, forging with Retry and paint consent, the stage at desktop and phone
// sizes, and one visit to the real package server (beside Gacha Forge when MARINARA_PACKAGE_IDS installs it).
// #2570: Content comes before You; a protagonist made new with the quiz and the sheet (on a 360 px phone too), whose
// card and bible lead Your cast; and Create your bible for a story from before the protagonist had one, whose quiz is
// kept through a tap outside, Escape and a reload until a bible is written (#2576). What is typed while a bible edit
// saves stays to be saved, and a picture saved meanwhile neither takes another nor drops the bible. #2594: on the real
// server, a provider that refuses Surprise me (no credit left) is shown with its reason and the connection's name, and
// the forge's failed step shows a provider's refusal the same way. #2925: Remove the file drops a Bibles file still
// being read, so it never comes back once it arrives.
// Run: node scripts/run-package-browser-tests.mjs otome-forge tests/package-otome-forge.e2e.ts
import { expectCustomLimitFits } from "./fixtures/otome-forge-limits.ts";
import { expect, test, type Locator, type Page } from "./fixtures/package-browser.ts";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to a compatible Engine checkout");
const appVersion = JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")).version;
const GATE_TEXT = "I am 18 or older. Love interests are always adults. This is fiction.";
const PREMISE = "In a city of clockwork canals, an apprentice sees a murder at the masked ball.";
const CREDIT = "Anthropic API error 400: Your credit balance is too low to access the Anthropic API.";

type Json = Record<string, any>;
interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: Json | undefined;
}

/** #2570: the protagonist's bible as the server writes it (S/schemas/player.ts PlayerBibleSchema). */
const playerBible = (): Json => ({
  age: 27,
  description: "A night-ferry pilot who knows every canal by its sound.",
  appearance: "Wind-tangled dark hair and a ferryman's coat two sizes too big.",
  personality: "Quiet until she trusts you, then impossible to stop.",
  temperament: ["More at ease with one person than with a crowd", "Slow to let anyone in", "Bold once she decides"],
  backstory: "She grew up on the night ferries and inherited one.",
  traumas: ["The night her mother's ferry did not come back"],
  fears: ["Being left behind"],
  strengths: ["Steady hands"],
  flaws: ["Keeps her worries to herself"],
  likes: ["Fog at dawn"],
  dislikes: ["Being hurried"],
  goal: "To buy back her mother's ferry.",
  love: {
    gives: "By doing things for them",
    wants: "Time together",
    whenDrawn: "Stays close and hopes they notice",
    whenHurt: "Goes quiet and pulls back",
    inConflict: "Walks out and comes back later",
  },
  voice: { register: "Dry and brief", tics: ["Mm."] },
  look: {
    identityLine: "dark tangled hair, grey eyes",
    outfitLine: "oversized ferryman's coat",
    presentation: "woman",
  },
});

/**
 * The setup and forge routes, answered in memory. One step fails once, so Retry is exercised: a love interest's bible, or (#2570,
 * `failPlayerBible`) the protagonist's own, which then holds the world plan and everything after it. `older` makes the
 * story one from before #2570: its forge has no `player-bible` step and its protagonist no bible.
 */
function createOtomeStub({ failPlayerBible = false, older = false } = {}) {
  const calls: Call[] = [];
  const index: Json = { version: 1, runs: [], activeRun: null, ageGate: null, lastOpenedAt: null };
  let run: Json | null = null;
  let failed = false;
  const failing = failPlayerBible ? "player-bible" : "bible:li-b-0002";
  const now = () => new Date().toISOString();

  // Each poll finishes the running step and starts the next one.
  const advance = () => {
    if (!run) return;
    const steps: Json[] = run.forge.steps;
    const running = steps.find((step) => step.state === "running");
    if (running) {
      if (running.id === failing && !failed) {
        failed = true;
        running.state = "failed";
        // #2594: as the server keeps a provider's refusal, with the connection that failed and its reason.
        running.error = "provider";
        running.provider = { job: "narration", connectionId: "conn-text", reason: CREDIT };
      } else {
        running.state = "done";
        // As the server does: the step that writes the protagonist's bible saves it with them.
        if (running.id === "player-bible") run.player.bible = playerBible();
      }
    }
    // As the server does: a failed protagonist's bible holds every step after it until its Retry.
    const held = steps.some((step) => step.id === "player-bible" && step.state === "failed");
    const next = held ? undefined : steps.find((step) => step.state === "pending");
    if (next) next.state = "running";
    const textDone = steps.filter((step) => !step.id.startsWith("paint:")).every((step) => step.state === "done");
    run.forge.phase = textDone ? "ready" : "forging";
  };

  const answer = (call: Call): { status: number; json: unknown } => {
    calls.push(call);
    const path = call.path.replace(/^\/api\/otome-forge/u, "");
    if (path === "/index") return { status: 200, json: { index } };
    if (path === "/index/opened") return { status: 200, json: { index: { ...index, lastOpenedAt: now() } } };
    if (path === "/age-gate") {
      index.ageGate = { confirmedAt: now() };
      return { status: 200, json: { ageGate: index.ageGate } };
    }
    if (path === "/premise/suggest") return { status: 200, json: { premise: PREMISE } };
    if (path === "/runs" && call.method === "POST") {
      const setup = call.body!.setup;
      const gated = setup.content.heat !== "sfw" || setup.content.darkness === "dark" || setup.images.rating !== "sfw";
      if (gated && !index.ageGate) return { status: 403, json: { error: "18+ gate", code: "age-gate" } };
      const lis = setup.lis.map((li: Json, i: number) => ({
        id: `li-${"abcde"[i]}-000${i + 1}`,
        name: li.source === "card" ? (li.cardId === "card-ilvar" ? "Ilvar Thorne" : "Dottore") : li.name,
        pronouns: li.pronouns,
        source: li.source,
        accent: "#E7A6B8",
        level: 1,
        stage: 1,
      }));
      // As the server does: looks paint by themselves unless Ask before painting or prompt review holds them.
      const paint = setup.images.ask || call.body!.reviewImagePrompts ? "waiting-consent" : "pending";
      const forge = {
        phase: "forging",
        steps: [
          ...(older ? [] : [{ id: "player-bible", state: "pending" }]),
          { id: "world-plan", state: "pending" },
          ...lis.map((li: Json) => ({ id: `bible:${li.id}`, state: "pending" })),
          ...lis.map((li: Json) => ({ id: `paint:${li.id}`, state: paint })),
          { id: "paint:player", state: paint },
        ],
      };
      run = {
        runKey: "r-e2e-abc123",
        world: {
          version: 1,
          title: "The Clockwork Masquerade",
          premise: setup.premise,
          language: setup.language,
          createdAt: now(),
          setting: "",
          mystery: { question: "Who killed the duke?" },
          web: [],
          openingSituation: "",
          content: setup.content,
          images: setup.images,
          connections: setup.connections,
          // The server's world view always carries its audio settings (normalizeWorld); the haptics read them.
          audio: {},
          forge,
        },
        // #2570: from a persona, or made new (no persona; an uploaded picture is their look).
        player:
          setup.protagonist.source === "quiz"
            ? {
                personaId: "",
                name: setup.protagonist.name,
                pronouns: setup.protagonist.pronouns,
                origin: "quiz",
                ...(setup.protagonist.avatar ? { portrait: setup.protagonist.avatar } : {}),
              }
            : { personaId: setup.protagonist.personaId, name: "Mira Vale", pronouns: setup.protagonist.pronouns },
        lis,
        forge,
        starlight: 2000,
      };
      index.runs.push({ runKey: run.runKey, title: run.world.title, createdAt: now(), lastPlayedAt: null });
      return { status: 200, json: { run: run.runKey, view: structuredClone(run) } };
    }
    if (run && path === `/runs/${run.runKey}`) {
      advance();
      return { status: 200, json: { view: structuredClone(run) } };
    }
    if (run && path === `/runs/${run.runKey}/activate`) {
      index.activeRun = run.runKey;
      return { status: 200, json: { index } };
    }
    if (run && path === `/runs/${run.runKey}/forge/retry`) {
      run.forge.steps.find((step: Json) => step.id === call.body!.step).state = "pending";
      run.forge.phase = "forging";
      return { status: 200, json: { forge: run.forge } };
    }
    if (run && path.startsWith(`/runs/${run.runKey}/lis/`) && path.endsWith("/bible")) {
      return { status: 200, json: { bible: { web: {} } } };
    }
    if (run && path === `/runs/${run.runKey}/player/bible` && call.method === "POST") {
      if (run.player.bible) return { status: 409, json: { error: "Already has a bible", code: "conflict" } };
      run.player.bible = playerBible();
      return { status: 200, json: { bible: run.player.bible } };
    }
    if (run && path === `/runs/${run.runKey}/player/bible/edit`) {
      run.player.bible = call.body!.bible;
      run.player.bibleEdited = true;
      return { status: 200, json: { bible: run.player.bible } };
    }
    if (run && path === `/runs/${run.runKey}/player/voice`) {
      const { voice } = call.body!;
      run.player = { ...run.player, ttsVoice: voice ?? undefined };
      return { status: 200, json: { voice } };
    }
    if (run && path === `/runs/${run.runKey}/player/avatar`) {
      const image = call.body!.image;
      run.player = { ...run.player, portrait: image, art: { state: "ready", at: now(), url: image } };
      return { status: 200, json: { player: structuredClone(run.player), forge: structuredClone(run.forge) } };
    }
    if (run && path === `/runs/${run.runKey}/forge/consent`) {
      for (const id of call.body!.steps) run.forge.steps.find((step: Json) => step.id === id).state = "pending";
      return { status: 200, json: { forge: run.forge } };
    }
    return { status: 404, json: { error: `No stub for ${call.method} ${call.path}`, code: "not-found" } };
  };
  return { calls, index, answer };
}

async function stubEngine(page: Page, stub: ReturnType<typeof createOtomeStub>) {
  await page.route("**/api/connections", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: [
            { id: "conn-text", name: "Story fixture", provider: "custom", model: "fixture", isDefault: "true" },
            { id: "conn-image", name: "Image fixture", provider: "image_generation", model: "fixture-image" },
          ],
        })
      : route.continue(),
  );
  await page.route("**/api/characters/personas/list**", (route) =>
    // #2365: two personas share a name; the second's title / comment tells them apart.
    route.fulfill({
      json: [
        { id: "persona-mira", name: "Mira Vale", avatarPath: null },
        { id: "persona-mira-au", name: "Mira Vale", comment: "Modern AU", avatarPath: null },
      ],
    }),
  );
  // Two pages, so the picker has to follow hasMore.
  await page.route("**/api/characters/catalog**", (route) => {
    const offset = Number(new URL(route.request().url()).searchParams.get("offset") ?? 0);
    return route.fulfill({
      json:
        offset === 0
          ? { items: [{ id: "card-ilvar", name: "Ilvar Thorne", avatarPath: null }], hasMore: true }
          : {
              items: [
                { id: "card-dottore", name: "Dottore", avatarPath: null },
                { id: "card-dottore-au", name: "Dottore", comment: "Doctor AU", avatarPath: null },
              ],
              hasMore: false,
            },
    });
  });
  await page.route("**/api/otome-forge/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { status, json } = stub.answer({
      method: request.method(),
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: request.method() === "POST" ? request.postDataJSON() : undefined,
    });
    await route.fulfill({ status, json });
  });
}

/** `draft`: a setup draft already kept on this device, as the wizard stored it. */
async function openOtomeForge(page: Page, draft?: Json): Promise<Locator> {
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
  await page.addInitScript(
    ({ version, stored }) => {
      // Once per browser tab, so a draft the wizard clears stays cleared when the page loads again.
      if (sessionStorage.getItem("otome-e2e-draft")) return;
      sessionStorage.setItem("otome-e2e-draft", "1");
      if (stored) localStorage.setItem("otome-forge:setup-draft:v1", stored);
      else localStorage.removeItem("otome-forge:setup-draft:v1");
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
    },
    { version: appVersion, stored: draft ? JSON.stringify(draft) : null },
  );
  await page.goto("/");
  await page.getByRole("tab", { name: "Open Otome Hearth" }).click();
  const root = page.locator("marinara-capability-otome-forge .of-root");
  await expect(root).toBeVisible({ timeout: 60_000 });
  return root;
}

/** Picks a radio drawn as a pill or card (the input itself is visually hidden). */
const pick = (scope: Locator, label: string | RegExp) =>
  scope.locator("label").filter({ hasText: label }).first().click();

test("Otome Forge: the wizard makes a world, asks the 18+ gate for Explicit, and forges with Retry and consent", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const mobile = testInfo.project.name.includes("mobile");
  const stub = createOtomeStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubEngine(page, stub);
  const root = await openOtomeForge(page);

  // The stage: 9:16 and centred on desktop, full-bleed on a phone.
  const stage = (await root.locator(".of-stage").boundingBox())!;
  const viewport = page.viewportSize()!;
  // Full-bleed on a phone: the stage spans the viewport but for its 1px edge on each side.
  if (mobile) expect(Math.abs(stage.width - viewport.width)).toBeLessThanOrEqual(2);
  else expect(Math.abs(stage.width / stage.height - 9 / 16)).toBeLessThan(0.01);
  await page.screenshot({ path: testInfo.outputPath("01-picker.png") });

  // 1. Story: Surprise me asks the story connection.
  await root.getByRole("button", { name: "Begin a new story" }).click();
  await expect(root.getByRole("heading", { name: "Where does it begin?" })).toBeVisible();
  await root.getByRole("button", { name: "Surprise me" }).click();
  await expect(root.getByLabel("Premise")).toHaveValue(PREMISE);
  const suggest = stub.calls.find((call) => call.path.endsWith("/premise/suggest"))!;
  expect(suggest.body).toMatchObject({ language: "English", connectionId: "conn-text" });
  await root.getByRole("button", { name: "Next" }).click();

  // 2. Content, before You (#2570): Explicit asks the 18+ gate with the exact text; Not now keeps SFW, I confirm
  // stores it.
  await expect(root.getByRole("heading", { name: "How tender, how dark?" })).toBeFocused();
  await pick(root, "NSFW: Explicit");
  const gate = page.getByRole("dialog", { name: "Before we go further" });
  await expect(gate).toContainText(GATE_TEXT);
  await page.screenshot({ path: testInfo.outputPath("03-age-gate.png") });
  await gate.getByRole("button", { name: "Not now" }).click();
  await expect(gate).toBeHidden();
  await expect(root.getByRole("radio", { name: /NSFW: Explicit/ })).not.toBeChecked();
  expect(stub.index.ageGate).toBeNull();
  await pick(root, "NSFW: Explicit");
  await gate.getByRole("button", { name: "I confirm" }).click();
  await expect(gate).toBeHidden();
  await expect(root.getByRole("radio", { name: /NSFW: Explicit/ })).toBeChecked();
  expect(stub.index.ageGate?.confirmedAt).toEqual(expect.any(String));
  // A repeated name shows the stricter level. Editing the built-in limit resolves the duplicate.
  const gore = root.getByRole("group", { name: "Gore", exact: true });
  const addOwn = root.getByRole("button", { name: "Add your own", exact: true });
  const ownText = root.getByRole("textbox", { name: "Your limit 1", exact: true });
  // An explicit choice that matches today's default still applies under tomorrow's defaults.
  await pick(root, "Gentle");
  await addOwn.click();
  await ownText.fill("gore");
  await ownText.blur();
  await pick(root, "Dark romance");
  await expect(gore.getByRole("radio", { name: "Line" })).toBeChecked();
  await pick(root, "Angst");
  await pick(gore, "Allow");
  await addOwn.click();
  await ownText.fill("Gore");
  await ownText.blur();
  await expect(gore.getByRole("radio", { name: "Line" })).toBeChecked();
  await pick(gore, "Veil");
  await expect(gore.getByRole("radio", { name: "Veil" })).toBeChecked();
  await expect(ownText).toHaveCount(0);

  // A duplicate Line also changes the Dark romance notice and survives a round trip through SFW.
  await pick(root, "Dark romance");
  const consent = root.getByRole("group", { name: "Non-consent", exact: true });
  await pick(root.getByRole("group", { name: "Dubious consent", exact: true }), "Line");
  await pick(consent, "Allow");
  await expect(root.getByText(/may not take no for an answer/)).toBeVisible();
  await addOwn.click();
  await ownText.fill("Non-consent");
  await expect(consent.getByRole("radio", { name: "Line" })).toBeChecked();
  await expect(root.getByText(/the story honours what you pick/)).toBeVisible();
  await pick(root, /^SFW/);
  await pick(root, "NSFW: Explicit");
  await expect(consent.getByRole("radio", { name: "Line" })).toBeChecked();
  await expect(ownText).toHaveCount(0);
  // A new custom Line during a temporary lock must supersede the earlier Allow.
  await pick(consent, "Allow");
  await pick(root, /^SFW/);
  await addOwn.click();
  await ownText.fill("Non-consent");
  await ownText.blur();
  await pick(root, "NSFW: Explicit");
  await expect(consent.getByRole("radio", { name: "Line" })).toBeChecked();
  await expect(root.getByText(/the story honours what you pick/)).toBeVisible();
  await pick(root, "Angst");

  // A matching prefix must leave the field focused so the player can finish a longer name.
  await addOwn.click();
  await expect(ownText).toHaveAttribute("placeholder", "Name a theme…");
  await ownText.fill("gore");
  await page.keyboard.type(" in flashbacks");
  await expect(ownText).toHaveValue("gore in flashbacks");
  await expect(gore.getByRole("radio", { name: "Veil" })).toBeChecked();
  await ownText.fill("Infidelity");
  const own = root.getByRole("group", { name: "Level of your limit 1", exact: true });
  await expect(own.locator(".of-pill")).toHaveText(["Allow", "Veil", "Line"]);
  await expect(own.getByRole("radio", { name: "Line", exact: true })).toBeChecked();
  await pick(own, "Allow");
  await expect(own.getByRole("radio", { name: "Allow", exact: true })).toBeChecked();
  await expectCustomLimitFits(page, root.locator(".of-custom-limit"), (name) => testInfo.outputPath(name));
  // A looser custom entry cannot show Allow for a built-in Line, even before the input loses focus.
  const second = root.getByRole("textbox", { name: "Your limit 2", exact: true });
  const secondLevel = root.getByRole("group", { name: "Level of your limit 2", exact: true });
  await pick(gore, "Line");
  await addOwn.click();
  await pick(secondLevel, "Allow");
  await second.fill("gore");
  await expect(secondLevel.getByRole("radio", { name: "Line" })).toBeChecked();
  await second.blur();
  await expect(second).toHaveCount(0);
  await expect(gore.getByRole("radio", { name: "Line" })).toBeChecked();

  // Two custom rows also collapse to their stricter level on blur.
  await addOwn.click();
  await pick(secondLevel, "Veil");
  await second.fill("Infidelity");
  await expect(own.getByRole("radio", { name: "Veil" })).toBeChecked();
  await second.blur();
  await expect(second).toHaveCount(0);
  await expect(ownText).toHaveValue("Infidelity");
  await expect(own.getByRole("radio", { name: "Veil" })).toBeChecked();
  await root.getByRole("button", { name: "Next" }).click();

  // 3. You: a persona and pronouns the player chooses; Heat is NSFW, so Kinks and turn-ons is offered too (#2570).
  await expect(root.getByRole("heading", { name: "Who are you here?" })).toBeFocused();
  await expect(
    root.getByRole("group", { name: "Who do you play?" }).getByRole("radio", { name: /From a persona/ }),
  ).toBeChecked();
  // #2365: a persona's title shows under its name, so two of the same name can be told apart.
  const miraTiles = root.locator("label.of-tile").filter({ hasText: "Mira Vale" });
  await expect(miraTiles).toHaveCount(2);
  await expect(miraTiles.nth(0).locator(".of-tile-title")).toHaveCount(0);
  await expect(miraTiles.nth(1).locator(".of-tile-name")).toHaveText("Mira Vale");
  await expect(miraTiles.nth(1).locator(".of-tile-title")).toHaveText("Modern AU");
  await pick(root, "Mira Vale");
  await pick(root.getByRole("group", { name: "Your pronouns" }), "she/her");
  await root.getByLabel("Kinks and turn-ons").fill("  Being praised  ");
  await root.getByRole("button", { name: "Next" }).click();

  // 4. Cast: the card picker pages until hasMore clears; Next needs two LIs with pronouns.
  await expect(root.getByRole("heading", { name: "Who waits for you?" })).toBeVisible();
  await root.getByRole("button", { name: "Ilvar Thorne" }).click();
  // #2365: the card's title shows under its name, and picks the card it names.
  const dottoreAu = root.locator("button.of-tile").filter({ hasText: "Doctor AU" });
  await expect(dottoreAu.locator(".of-tile-name")).toHaveText("Dottore");
  await expect(dottoreAu.locator(".of-tile-title")).toHaveText("Doctor AU");
  await root.locator("button.of-tile").filter({ hasText: "Dottore" }).filter({ hasNotText: "Doctor AU" }).click();
  for (const name of ["Ilvar Thorne", "Dottore"]) {
    await pick(root.getByRole("group", { name: `Pronouns for ${name}` }), "he/him");
  }
  await page.screenshot({ path: testInfo.outputPath("02-cast.png") });
  await root.getByRole("button", { name: "Next" }).click();

  // 5. Connections: the Engine default; images optional. Ask before painting holds the looks for the tap below.
  await expect(root.getByLabel("Story", { exact: true })).toHaveValue("conn-text");
  await root.getByLabel("Image connection").selectOption("conn-image");
  await root.getByRole("switch", { name: "Ask before painting" }).check();
  await root.getByRole("button", { name: "Next" }).click();

  // 6. Review shows the paint cost, then the world is made.
  await expect(root.getByText("Paints 3 images · base looks, only when you tap Paint the cast")).toBeVisible();
  await root.getByRole("button", { name: "Forge our story" }).click();
  await expect(root.getByRole("heading", { name: "Forging your story" })).toBeVisible();
  const created = stub.calls.find((call) => call.path.endsWith("/runs") && call.method === "POST")!.body!;
  expect(created.setup).toMatchObject({
    premise: PREMISE,
    language: "English",
    protagonist: {
      source: "persona",
      personaId: "persona-mira",
      pronouns: { subject: "she", object: "her", possessive: "her" },
      kinks: "Being praised",
    },
    lis: [
      { source: "card", cardId: "card-ilvar", pronouns: { subject: "he", object: "him", possessive: "his" } },
      { source: "card", cardId: "card-dottore", pronouns: { subject: "he", object: "him", possessive: "his" } },
    ],
    content: {
      heat: "explicit",
      darkness: "angst",
      limits: { gore: "line" },
      custom: [{ text: "Infidelity", level: "veil" }],
    },
    images: { connectionId: "conn-image", rating: "sfw", ask: true },
    connections: { narration: "conn-text" },
  });
  expect(await page.evaluate(() => localStorage.getItem("otome-forge:setup-draft:v1"))).toBeNull();

  // ForgeProgress: a failed step waits for Retry; looks wait for the paint tap.
  const retry = root.getByRole("button", { name: "Try Dottore’s bible again" });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await expect(root.locator(".of-forge-why")).toHaveText(
    `Your Story connection (Story fixture) couldn’t answer: ${CREDIT}`,
  );
  await page.screenshot({ path: testInfo.outputPath("04-forge-failed.png") });
  await retry.click();
  await expect(root.getByRole("heading", { name: "Your story is ready" })).toBeVisible({ timeout: 30_000 });
  expect(stub.calls.some((call) => call.path.endsWith("/forge/consent"))).toBe(false);
  await root.getByRole("button", { name: "Paint the cast (3 images)" }).click();
  // click() resolves once the tap is dispatched, not once its request reaches the stub.
  await expect
    .poll(() => stub.calls.find((call) => call.path.endsWith("/forge/consent"))?.body?.steps)
    .toEqual(["paint:li-a-0001", "paint:li-b-0002", "paint:player"]);
  // #2570: the protagonist's bible was written first, and their own card leads Your cast.
  const you = root.locator(".of-cast-card").first();
  await expect(you).toContainText("Mira Vale");
  await expect(you).toContainText("You · she/her");
  await expect(you.getByRole("button", { name: "Open your bible" })).toBeVisible();
  // Once their look is painted, its Repaint is on their card as it is on its step.
  await expect(you.getByRole("button", { name: "Repaint Your look" })).toBeVisible({ timeout: 30_000 });
  await expect(root.getByRole("button", { name: "Repaint Your look" })).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("05-ready.png") });
  // #3017: exercise the Engine's actual download with a policy that disallows blob URL fetches.
  await page.evaluate(() => {
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "connect-src http: https: ws: wss:";
    document.head.append(policy);
  });
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10_000 }),
    root.getByRole("button", { name: "Export bibles", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^otome-hearth-bibles.*\.json$/u);
  const exported = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(exported.format).toBe("otome-hearth-bibles");
  expect(exported.player.name).toBe("Mira Vale");
  expect(exported.lis).toHaveLength(2);
  expect(pageErrors).toEqual([]);
});

/** #2570: a setup draft kept on this device with the story, the cast and the connections chosen, open on You. */
const keptDraft = (protagonist: Json = {}): Json => ({
  version: 1,
  step: "protagonist",
  reached: "review",
  premise: PREMISE,
  language: "English",
  protagonist,
  lis: [
    { key: "li-1", source: "card", cardId: "card-ilvar", name: "Ilvar Thorne", pronouns: { preset: "he" } },
    { key: "li-2", source: "card", cardId: "card-dottore", name: "Dottore", pronouns: { preset: "he" } },
  ],
  connections: { narration: "conn-text" },
});

/** A 1×1 PNG, as a picture the player uploads. */
const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("Otome Hearth: someone new from the quiz and the sheet, whose card and bible lead Your cast (#2570)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  // The narrowest phone the wizard is made for.
  if (testInfo.project.name.includes("mobile")) await page.setViewportSize({ width: 360, height: 780 });
  const stub = createOtomeStub({ failPlayerBible: true });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubEngine(page, stub);
  // #3137: the Engine's voice settings and the voices of the service they use.
  let voicesFail = true;
  let voiceService = "conn-tts";
  await page.route("**/api/tts/config", (route) =>
    route.fulfill({ json: { enabled: true, connectionId: voiceService, connectionProfiles: {} } }),
  );
  await page.route("**/api/tts/voices*", (route) =>
    voicesFail
      ? route.fulfill({ status: 502, json: { error: "Could not load voices." } })
      : route.fulfill({
          json: {
            voices: ["voice-b", "voice-a"],
            voiceOptions: [
              { id: "voice-b", name: "Brook" },
              { id: "voice-a", name: "Amber" },
            ],
          },
        }),
  );
  const root = await openOtomeForge(page, keptDraft());
  const width = page.viewportSize()!.width;
  const noSideways = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await root.getByRole("button", { name: "Continue your new story" }).click();
  await expect(root.getByRole("heading", { name: "Who are you here?" })).toBeVisible();
  await pick(root.getByRole("group", { name: "Who do you play?" }), "Create someone new");

  // The basics: a name, pronouns and a picture, made small on this device before it is sent.
  await expect(root.getByText("Part 1 of 9")).toBeVisible();
  await root.getByLabel("Your name").fill("Wren Hollis");
  await pick(root.getByRole("group", { name: "Your pronouns" }), "she/her");
  await root.getByLabel("Upload a picture").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PICTURE });
  await expect(root.getByRole("button", { name: "Remove picture" })).toBeVisible();
  await expect(root.getByText("Picture added.")).toBeAttached();
  await noSideways();
  await page.screenshot({ path: testInfo.outputPath("quiz-1-basics.png") });

  // Finish the sentence: radio groups, any of them skipped; a second press on an answer clears it. Each part opens at
  // its heading.
  await root.getByRole("button", { name: "Next part" }).click();
  await expect(root.getByRole("heading", { name: "Finish the sentence" })).toBeFocused();
  const hurt = root.getByRole("group", { name: "When someone hurts you, you…" });
  await pick(hurt, "joke it off and stew later");
  await expect(hurt.getByRole("radio", { name: "joke it off and stew later" })).toBeChecked();
  await pick(hurt, "joke it off and stew later");
  await expect(hurt.getByRole("radio", { name: "joke it off and stew later" })).not.toBeChecked();
  await pick(hurt, "go quiet and pull back");
  await expect(hurt.getByRole("radio", { name: "go quiet and pull back" })).toBeChecked();
  await noSideways();
  await page.screenshot({ path: testInfo.outputPath("quiz-2-picks.png") });
  await root.getByRole("button", { name: "Next part" }).click();
  await root.getByRole("button", { name: "Next part" }).click();
  await root.getByRole("button", { name: "Next part" }).click();

  // How true is this of you?: the 1 to 5 scale, with the six traits scored as the player answers.
  await expect(root.getByRole("heading", { name: "How true is this of you?" })).toBeFocused();
  await expect(root.getByText("Part 5 of 9")).toBeVisible();
  const results = root.getByRole("region", { name: "Your traits so far" });
  await expect(results.getByRole("listitem")).toHaveCount(6);
  await expect(results.getByRole("listitem").first()).toContainText("No answers yet");
  await pick(root.getByRole("group", { name: "A night in with one person beats a party." }), "5");
  await pick(root.getByRole("group", { name: "I will take the risk and deal with what follows." }), "4");
  await expect(
    root
      .getByRole("group", { name: "A night in with one person beats a party." })
      .getByRole("radio", { name: "5: Strongly agree" }),
  ).toBeChecked();
  await expect(results.getByRole("listitem").first()).toContainText("Introverted, strongly");
  await expect(results.getByRole("listitem").filter({ hasText: "Bold, strongly" })).toHaveCount(1);
  await noSideways();
  await results.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("quiz-3-statements.png") });
  for (let part = 6; part <= 9; part += 1) await root.getByRole("button", { name: "Next part" }).click();

  // The sheet: all optional, but an age must be an adult's; no kinks field in an SFW story.
  await expect(root.getByRole("heading", { name: "Your sheet" })).toBeFocused();
  await expect(root.getByLabel("Kinks and turn-ons")).toHaveCount(0);
  await root.getByLabel("Age", { exact: true }).fill("16");
  await root.getByLabel("Old wounds").fill("The night her mother's ferry did not come back.");
  // Next says what is missing (it is aria-disabled, so pressed from the keyboard).
  await root.getByRole("button", { name: "Next", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(root.locator(".of-foot-status")).toHaveText(
    "Your character is always an adult. Enter a whole number, 18 or older, or leave the age blank.",
  );
  await expect(root.getByLabel("Age", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await root.getByLabel("Age", { exact: true }).fill("29");
  await noSideways();
  await page.screenshot({ path: testInfo.outputPath("quiz-4-sheet.png") });
  await root.getByRole("button", { name: "Next", exact: true }).click();
  await expect(root.getByRole("heading", { name: "Who waits for you?" })).toBeFocused();
  await root.getByRole("button", { name: "Next", exact: true }).click();
  await root.getByRole("button", { name: "Next", exact: true }).click();

  // Review: how they were made, and their traits.
  const reviewYou = root.locator(".of-review").filter({ hasText: "Wren Hollis" });
  await expect(reviewYou).toContainText("Made new with the quiz");
  await expect(reviewYou).toContainText("Introverted, strongly");
  await noSideways();
  await root.getByRole("button", { name: "Forge our story" }).click();
  const created = stub.calls.find((call) => call.path.endsWith("/runs") && call.method === "POST")!.body!;
  expect(created.setup.protagonist).toEqual({
    source: "quiz",
    name: "Wren Hollis",
    age: 29,
    quiz: { picks: { hurt: "quiet" }, statements: { social1: 5, nerve1: 4 } },
    sheet: { traumas: "The night her mother's ferry did not come back." },
    avatar: expect.stringMatching(/^data:image\/(webp|jpeg);base64,/u),
    pronouns: { subject: "she", object: "her", possessive: "her" },
    traits: [],
    goal: "",
  });

  // Their bible is written first; a failed one holds the world until its Retry.
  const retry = root.getByRole("button", { name: "Try Your bible again" });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await expect(root.locator(".of-forge-step").filter({ hasText: "The world and its mystery" })).toContainText(
    "Waiting",
  );
  await retry.click();
  await expect(root.getByRole("heading", { name: "Your story is ready" })).toBeVisible({ timeout: 30_000 });

  // Your cast starts with their card: the picture they gave, and their bible, with no spoiler gate.
  const you = root.locator(".of-cast-card").first();
  await expect(you).toContainText("Wren Hollis");
  await expect(you).toContainText("You · she/her");
  await expect(you.locator("img")).toHaveAttribute("src", /^data:image\//u);
  await expect(you.getByLabel("Upload a picture")).toBeAttached();
  // With no image connection there is nothing to repaint, on their card or anywhere.
  await expect(root.getByRole("button", { name: "Repaint Your look" })).toHaveCount(0);
  await noSideways();
  await page.screenshot({ path: testInfo.outputPath("quiz-5-cast.png") });

  // #3137: they have no persona, so their voice is picked here from the Engine's voice service, whose list failed once.
  const voices = () => stub.calls.filter((call) => call.path.endsWith("/player/voice")).map((call) => call.body!.voice);
  const voiceForm = you.getByRole("form", { name: "Your voice" });
  const voiceSelect = voiceForm.getByLabel("Voice", { exact: true });
  await expect(voiceSelect).toHaveValue("");
  await expect(voiceForm.getByText("The voices couldn’t be loaded.")).toBeVisible({ timeout: 30_000 });
  await expect(voiceSelect.locator("option")).toHaveText(["Automatic", "Silent"]);
  voicesFail = false;
  await voiceForm.getByRole("button", { name: "Try again" }).click();
  await expect(voiceSelect.locator("option")).toHaveText(["Automatic", "Silent", "Amber", "Brook"]);
  await voiceSelect.selectOption({ label: "Brook" });
  await voiceForm.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(voiceForm.getByText("Voice saved.")).toBeVisible();
  expect(voices()).toEqual([{ id: "voice-b", source: "conn-tts" }]);
  await voiceForm.scrollIntoViewIfNeeded();
  await noSideways();
  await page.screenshot({ path: testInfo.outputPath("quiz-5-voice.png") });
  await voiceSelect.selectOption({ label: "Silent" });
  await voiceForm.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect.poll(voices).toEqual([{ id: "voice-b", source: "conn-tts" }, { silent: true }]);
  // A pick not saved yet when the Engine's voice settings, read again, name another service: dropped, as its id is the
  // old service's. (They are read again on a reconnect once they are 30 seconds old.)
  await voiceSelect.selectOption({ label: "Amber" });
  voiceService = "conn-other";
  await page.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 60_000;
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await expect(voiceSelect).toHaveValue("silent");
  await expect(voiceForm.getByRole("button", { name: "Save changes", exact: true })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await you.getByRole("button", { name: "Open your bible" }).click();
  await expect(root.getByRole("heading", { name: "Your bible" })).toBeFocused();
  await expect(root.getByText("A night-ferry pilot who knows every canal by its sound.")).toBeVisible();
  await expect(root.getByRole("button", { name: "Show spoilers" })).toHaveCount(0);

  // Editable, and always an adult.
  await root.getByRole("button", { name: "Edit", exact: true }).click();
  await root.getByLabel("Age", { exact: true }).fill("17");
  await root.getByRole("button", { name: "Save", exact: true }).click();
  await expect(root.getByText("You are always an adult here", { exact: false })).toBeVisible();
  expect(stub.calls.some((call) => call.path.endsWith("/player/bible/edit"))).toBe(false);
  // What is typed while a save is on its way stays, still open to save; the editor closes on what was sent.
  let releaseSave!: () => void;
  const saveHeld = new Promise<void>((resolve) => (releaseSave = resolve));
  await page.route("**/player/bible/edit**", async (route) => {
    await saveHeld;
    await route.fallback();
  });
  const edits = () => stub.calls.filter((call) => call.path.endsWith("/player/bible/edit"));
  await root.getByLabel("Age", { exact: true }).fill("28");
  await root.getByRole("button", { name: "Save", exact: true }).click();
  await expect(root.getByRole("button", { name: "Saving…", exact: true })).toBeVisible();
  await root.getByLabel("Description", { exact: true }).fill("NEWER-DESCRIPTION");
  releaseSave();
  await expect.poll(() => edits()[0]?.body?.bible?.age).toBe(28);
  await expect(root.getByText("Saved. The story follows your edits from now on.")).toBeVisible();
  await expect(root.getByLabel("Description", { exact: true })).toHaveValue("NEWER-DESCRIPTION");
  await root.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => edits()[1]?.body?.bible?.description).toBe("NEWER-DESCRIPTION");
  expect(edits()[1]!.body!.bible.age).toBe(28);
  await expect(root.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await noSideways();
  await page.screenshot({ path: testInfo.outputPath("quiz-6-bible.png") });

  // #3137: with the Engine on another voice service, which lists the same id, the picked voice waits and the card says so.
  stub.answer({
    method: "POST",
    path: "/api/otome-forge/runs/r-e2e-abc123/player/voice",
    query: {},
    body: { voice: { id: "voice-b", source: "conn-tts" } },
  });
  voiceService = "conn-other";
  await page.reload();
  await page.getByRole("tab", { name: "Open Otome Hearth" }).click();
  await root.getByRole("button", { name: "Settings", exact: true }).click();
  await root.getByRole("tab", { name: "Stories", exact: true }).click();
  await root.getByRole("tabpanel").getByRole("button", { name: "Open your cast", exact: true }).click();
  await expect(
    voiceForm.getByText("The voice you picked belongs to another voice service", { exact: false }),
  ).toBeVisible();
  await expect(voiceSelect.locator("option")).toHaveText([
    "Automatic",
    "Silent",
    "voice-b (not in the list now)",
    "Amber",
    "Brook",
  ]);
  await expect(voiceSelect.locator("option:checked")).toHaveText("voice-b (not in the list now)");
  expect(pageErrors).toEqual([]);
});

test("Otome Hearth: a story from before the protagonist's bible offers Create your bible on their card (#2570)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const stub = createOtomeStub({ older: true });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubEngine(page, stub);
  const root = await openOtomeForge(
    page,
    keptDraft({ mode: "persona", personaId: "persona-mira", name: "Mira Vale", pronouns: { preset: "she" } }),
  );
  await root.getByRole("button", { name: "Continue your new story" }).click();
  for (let step = 0; step < 3; step += 1) await root.getByRole("button", { name: "Next", exact: true }).click();
  await root.getByRole("button", { name: "Forge our story" }).click();
  await root.getByRole("button", { name: "Try Dottore’s bible again" }).click({ timeout: 30_000 });
  await expect(root.getByRole("heading", { name: "Your story is ready" })).toBeVisible({ timeout: 30_000 });
  await expect(root.locator(".of-forge-step").filter({ hasText: "Your bible" })).toHaveCount(0);

  let you = root.locator(".of-cast-card").first();
  await expect(you).toContainText("You have no bible of your own yet.");
  await you.getByRole("button", { name: "Create your bible" }).click();
  const dialog = page.getByRole("dialog", { name: "Create your bible" });
  await page.screenshot({ path: testInfo.outputPath("older-create.png") });
  // Take the quiz asks their name first, the story's own to keep or change (it keeps their pronouns), then the
  // wizard's quiz and sheet, opening at its heading.
  await dialog.getByRole("button", { name: "Take the quiz" }).click();
  await expect(dialog.getByRole("heading", { name: "The basics" })).toBeFocused();
  await expect(dialog.getByText("Part 1 of 9")).toBeVisible();
  await expect(dialog.getByLabel("Your name")).toHaveValue("Mira Vale");
  await expect(dialog.getByRole("group", { name: "Your pronouns" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("older-quiz.png") });

  // #2576: what they answer is kept for the story on this device. A tap outside closes the dialog; it opens again on
  // the quiz, at the part they were on, and so it does after a reload.
  await dialog.getByLabel("Your name").fill("Wren Hollis");
  await dialog.getByRole("button", { name: "Next part" }).click();
  const hurt = dialog.getByRole("group", { name: "When someone hurts you, you…" });
  await pick(hurt, "go quiet and pull back");
  await dialog.getByRole("button", { name: "Next part" }).click();
  await expect(dialog.getByText("Part 3 of 9")).toBeVisible();
  const kept = async () => {
    await expect(dialog.getByText("Part 3 of 9")).toBeVisible();
    await dialog.getByRole("button", { name: "Previous part" }).click();
    await expect(hurt.getByRole("radio", { name: "go quiet and pull back" })).toBeChecked();
    await dialog.getByRole("button", { name: "Previous part" }).click();
    await expect(dialog.getByLabel("Your name")).toHaveValue("Wren Hollis");
  };
  // The tap lands beside the dialog, halfway down the stage's edge.
  const backdrop = (await page.locator(".of-dialog-backdrop").boundingBox())!;
  await page.mouse.click(backdrop.x + 6, backdrop.y + backdrop.height / 2);
  await expect(dialog).toHaveCount(0);
  await you.getByRole("button", { name: "Create your bible" }).click();
  await kept();
  await dialog.getByRole("button", { name: "Next part" }).click();
  await dialog.getByRole("button", { name: "Next part" }).click();
  await page.reload();
  await page.getByRole("tab", { name: "Open Otome Hearth" }).click();
  await root.getByRole("button", { name: "Settings", exact: true }).click();
  await root.getByRole("tab", { name: "Stories", exact: true }).click();
  await root.getByRole("tabpanel").getByRole("button", { name: "Open your cast", exact: true }).click();
  you = root.locator(".of-cast-card").first();
  await you.getByRole("button", { name: "Create your bible" }).click();
  await kept();
  const keptQuiz = () => page.evaluate(() => localStorage.getItem("otome-forge:bible-quiz:v1:r-e2e-abc123"));
  expect(await keptQuiz()).not.toBeNull();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // A picture on its way, answered as the server read them before the bible below was written: while it saves, the
  // upload takes no other (aria-disabled, and its click opens no file picker). The story is not read again meanwhile,
  // so only the two answers change what is shown.
  let releaseRun!: () => void;
  const runHeld = new Promise<void>((resolve) => (releaseRun = resolve));
  await page.route(
    (url) => url.pathname.endsWith("/runs/r-e2e-abc123"),
    async (route) => {
      await runHeld;
      await route.fallback();
    },
  );
  let releaseUpload!: () => void;
  const uploadHeld = new Promise<void>((resolve) => (releaseUpload = resolve));
  await page.route("**/player/avatar**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { status, json } = stub.answer({
      method: request.method(),
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: request.postDataJSON(),
    });
    await uploadHeld;
    await route.fulfill({ status, json });
  });
  const upload = you.locator('input[type="file"]');
  await upload.setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PICTURE });
  await expect(upload).toHaveAttribute("aria-disabled", "true");
  expect(
    await upload.evaluate((input) => input.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))),
    "its click is cancelled, so no file picker opens",
  ).toBe(false);
  // Escape kept it too, and the bible written from the persona instead clears it.
  await you.getByRole("button", { name: "Create your bible" }).click();
  await expect(dialog.getByLabel("Your name")).toHaveValue("Wren Hollis");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByRole("button", { name: "From my persona" }).click();
  await expect(root.getByRole("heading", { name: "Your bible" })).toBeFocused();
  await expect(root.getByText("A night-ferry pilot who knows every canal by its sound.")).toBeVisible();
  expect(stub.calls.find((call) => call.path.endsWith("/player/bible"))?.body).toMatchObject({ source: "persona" });
  expect(await keptQuiz()).toBeNull();

  // The picture's answer comes after the bible, without it: the bible stays, and the picture is theirs.
  releaseUpload();
  await expect(root.locator(".of-page-head img")).toHaveAttribute("src", /^data:image\//u);
  await expect(root.getByText("A night-ferry pilot who knows every canal by its sound.")).toBeVisible();
  await expect(root.getByRole("button", { name: "Create your bible" })).toHaveCount(0);
  releaseRun();
  expect(pageErrors).toEqual([]);
});

test("Otome Hearth: Remove the file drops a bibles file still being read (#2925)", async ({ page }) => {
  test.setTimeout(120_000);
  const stub = createOtomeStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubEngine(page, stub);
  // POST /bibles/read answers with the file it was sent (the server checks it whole); the second waits to be let go.
  let reads = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/otome-forge/bibles/read", async (route) => {
    reads += 1;
    if (reads === 2) await held;
    await route.fulfill({ json: { bibles: route.request().postDataJSON().file } });
  });
  const he = { subject: "he", object: "him", possessive: "his" };
  const biblesFile = (names: string[]) => ({
    name: `${names[0]}.json`,
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "otome-hearth-bibles",
        version: 1,
        lis: names.map((name) => ({ name, pronouns: he, bible: {} })),
      }),
    ),
  });
  const root = await openOtomeForge(page);
  await root.getByRole("button", { name: "Begin a new story" }).click();
  const input = root.locator('input[type="file"][accept="application/json,.json"]');
  await input.setInputFiles(biblesFile(["Ilse", "Rook"]));
  await expect(root.getByText("Imported 2 love interests.")).toBeVisible();

  await input.setInputFiles(biblesFile(["Cass", "Dorian", "Emil"]));
  await expect(root.getByText("Reading the file…")).toBeVisible();
  await root.getByRole("button", { name: "Remove the file" }).click();
  await expect(root.getByText("Imported 2 love interests.")).toBeHidden();
  release();
  await expect(root.getByText("Reading the file…")).toBeHidden();
  await expect(root.getByText(/^Imported \d love interests\.$/u)).toHaveCount(0);
  await expect(root.getByRole("button", { name: "Remove the file" })).toHaveCount(0);
  expect(reads).toBe(2);
  expect(pageErrors).toEqual([]);
});

test("Otome Forge opens on its real server, beside Gacha Forge when that is installed", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/otome-forge/") && response.status() >= 400) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  const withGachaForge = (process.env.MARINARA_PACKAGE_IDS ?? "").split(",").includes("gacha-forge");
  if (withGachaForge) {
    // Gacha Forge keeps its run index in the unprefixed `index` document, and a first visit alone never writes it:
    // marking a guide seen does. Otome Hearth then writes `otome-forge:index` beside it on the real Engine.
    const seeded = await page.request.post("/api/gacha-forge/guide/seen", { data: { id: "welcome" } });
    expect(seeded.ok()).toBe(true);
    expect(await seeded.json()).toMatchObject({ ok: true, guidesSeen: expect.arrayContaining(["welcome"]) });
  }
  const root = await openOtomeForge(page);
  // The picker renders only once GET /index answered; the visit is recorded through POST /index/opened.
  await expect(root.getByRole("button", { name: /Begin a new story|Continue your new story/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("real-server.png") });
  expect(failures).toEqual([]);
});

test("Otome Hearth: a provider's refusal reaches the player with its reason and the connection's name (#2594)", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  // A real endpoint whose account has no credit left: it refuses every request with a 400, as Anthropic's does.
  const said =
    "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";
  const upstream = createServer((_incoming, response) => {
    response
      .writeHead(400, { "content-type": "application/json" })
      .end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: said } }));
  });
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done));
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("Fixture endpoint did not open a TCP port");
  const headers = { "x-marinara-csrf": "1", origin: new URL(baseURL!).origin };
  const name = `Otome credit fixture ${Date.now()}`;
  let connectionId = "";
  try {
    const created = await page.request.post("/api/connections", {
      headers,
      data: {
        name,
        provider: "custom",
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        apiKey: "local-fixture-only",
        model: "fixture",
        maxContext: 128_000,
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    connectionId = ((await created.json()) as { id: string }).id;
    // The wizard's Surprise me asks its default text connection: this one.
    await page.route("**/api/connections", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: [{ id: connectionId, name, provider: "custom", model: "fixture", isDefault: "true" }] })
        : route.continue(),
    );
    const root = await openOtomeForge(page);
    await root.getByRole("button", { name: "Begin a new story" }).click();
    await root.getByRole("button", { name: "Surprise me" }).click();
    const notice = root.locator(".of-notice--error");
    await expect(notice).toContainText(`Your Story connection (${name}) couldn’t answer:`);
    await expect(notice).toContainText(said);
  } finally {
    try {
      if (connectionId) {
        const removed = await page.request.delete(`/api/connections/${connectionId}`, { headers });
        expect(removed.ok(), await removed.text()).toBe(true);
      }
    } finally {
      upstream.closeAllConnections();
      await new Promise<void>((done, reject) => upstream.close((error) => (error ? reject(error) : done())));
    }
  }
});
