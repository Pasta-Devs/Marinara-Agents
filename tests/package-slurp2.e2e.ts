import { createServer } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("MARINARA_ENGINE_ROOT is required");
const APP_VERSION = (
  JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")) as {
    version: string;
  }
).version;
const SLURP_VERSION = (JSON.parse(readFileSync("packages/slurp2/manifest.json", "utf8")) as { version: string })
  .version;

function collectUnexpectedErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const value = message.text();
    if (/favicon|ResizeObserver/i.test(value)) return;
    errors.push(value);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
  });
  return errors;
}

async function prepareFreshClient(page: Page) {
  await page.addInitScript(
    ({ appVersion, slurpVersion }) => {
      localStorage.setItem("marinara:whats-new:seen-version", appVersion);
      localStorage.setItem("slurp2:splash-seen-version", slurpVersion);
      if (!localStorage.getItem("marinara:slurp2:package-ui")) {
        localStorage.setItem("marinara:slurp2:package-ui", JSON.stringify({ onboardingState: "completed" }));
      }
      if (localStorage.getItem("marinara-engine-ui")) return;
      localStorage.setItem(
        "marinara-engine-ui",
        JSON.stringify({
          state: {
            hasCompletedOnboarding: true,
            seasonalThemesDisabled: true,
            rightPanelOpen: false,
            sidebarOpen: false,
          },
          version: 65,
        }),
      );
    },
    { appVersion: APP_VERSION, slurpVersion: SLURP_VERSION },
  );
}

async function openSlurp(page: Page) {
  const slurp = page.locator('[data-component="NoodleView"]');
  const tab = page.getByRole("tab", { name: "Open Slurp" });
  await expect(tab).toBeVisible();
  await expect
    .poll(
      async () => {
        if (await slurp.isVisible()) return true;
        if ((await tab.getAttribute("aria-selected")) !== "true") {
          await tab.click();
        }
        return false;
      },
      { timeout: 30_000, intervals: [250, 500, 1_000] },
    )
    .toBe(true);
}

async function getSlurpSettings(page: Page) {
  await expect
    .poll(
      async () => {
        const response = await page.request.get("/api/slurp2/settings");
        return response.ok();
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return page.request.get("/api/slurp2/settings");
}

test.beforeEach(async ({ page }) => {
  const resetUiSettings = await page.request.put("/api/app-settings/ui", {
    data: { value: "" },
  });
  expect(resetUiSettings.ok()).toBeTruthy();
  await prepareFreshClient(page);
});

test.describe("standalone Slurp package", () => {
  test("a missing Admin Secret tells remote readers how to set it", async ({ page }) => {
    // Package routes are privileged, so another device without the secret gets this 403 (#1136).
    await page.route(
      (url) => url.pathname.startsWith("/api/slurp2/"),
      (route) => route.fulfill({ status: 403, json: { error: "Invalid or missing X-Admin-Secret header" } }),
    );
    await page.goto("/");
    await openSlurp(page);
    await expect(
      page
        .locator('[data-component="NoodleView"]')
        .getByRole("alert")
        .filter({ hasText: "Slurp could not be loaded." }),
    ).toContainText("Settings → Advanced → Admin access");
  });

  test("background generation hours validate and persist", async ({ page }, testInfo) => {
    const original = await (await getSlurpSettings(page)).json();
    const settingsPath = "/api/slurp2/settings";
    try {
      expect(original.generationHours).toEqual({ enabled: false, ranges: [] });
      const invalid = await page.request.patch(settingsPath, {
        data: { generationHours: { enabled: true, ranges: [] } },
      });
      expect(invalid.status()).toBe(400);
      expect(
        (
          await page.request.patch(settingsPath, {
            data: { onboarding: "completed", generationHours: { enabled: false, ranges: [] } },
          })
        ).ok(),
      ).toBe(true);
      await page.addInitScript(() =>
        localStorage.setItem(
          "marinara:slurp2:package-ui",
          JSON.stringify({
            navigation: { mode: "creator-settings", section: "general" },
            onboardingState: "completed",
          }),
        ),
      );
      await page.goto("/");
      await openSlurp(page);
      const errors = collectUnexpectedErrors(page);
      const toggle = page.getByRole("switch", { name: "Background generation hours" });
      const stage = page.getByRole("button", { name: "Use these hours" });
      const add = page.getByRole("button", { name: "Add time range" });
      await page.setViewportSize({ width: 390, height: 900 });
      await page.getByText("Generation & prompts", { exact: true }).click();
      await expect(page.getByRole("group", { name: "Range 1", exact: true })).toBeVisible();
      await expect(page.getByRole("group", { name: "Range 2", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Remove range 1" })).toHaveCount(0);
      await expect(stage).toBeDisabled();
      await toggle.click();
      await expect(stage).toBeEnabled();
      await add.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("slurp2-generation-hours-one-range-390.png") });
      await add.click();
      await expect(page.getByRole("group", { name: "Range 2", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Remove range 2" }).click();
      await expect(page.getByRole("group", { name: "Range 2", exact: true })).toHaveCount(0);
      for (let index = 0; index < 4; index++) await add.click();
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(add).toHaveCount(0);
        const first = page.getByRole("group", { name: "Range 1", exact: true });
        await first.getByLabel("End").fill("22:00");
        await expect(stage).toBeDisabled();
        await first.getByLabel("End").fill("06:00");
        await expect(stage).toBeEnabled();
        await expect(page.getByText(/Engine time zone:/u)).toBeVisible();
        await toggle.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath(`slurp2-generation-hours-${width}.png`) });
      }
      await stage.click();
      await page.getByRole("button", { name: "Apply changes", exact: true }).click();
      await expect
        .poll(async () => (await (await page.request.get(settingsPath)).json()).generationHours)
        .toEqual({ enabled: true, ranges: Array.from({ length: 5 }, () => ({ start: "22:00", end: "06:00" })) });
      await page.reload();
      await openSlurp(page);
      if (!(await toggle.isVisible())) await page.getByText("Generation & prompts", { exact: true }).click();
      await expect(toggle).toBeChecked();
      await expect(page.getByRole("group", { name: "Range 5", exact: true })).toBeVisible();
      await page.getByRole("group", { name: "Range 1", exact: true }).getByLabel("End").fill("22:00");
      await expect(stage).toBeDisabled();
      await toggle.click();
      await expect(stage).toBeEnabled();
      await stage.click();
      await page.getByRole("button", { name: "Apply changes", exact: true }).click();
      await expect
        .poll(async () => (await (await page.request.get(settingsPath)).json()).generationHours)
        .toEqual({ enabled: false, ranges: Array.from({ length: 5 }, () => ({ start: "22:00", end: "06:00" })) });
      expect(errors).toEqual([]);
    } finally {
      await page.request.patch(settingsPath, {
        data: { onboarding: original.onboarding, generationHours: original.generationHours },
      });
    }
  });

  test("image context choices persist after Apply changes", async ({ page }, testInfo) => {
    const initialSettings = await (await getSlurpSettings(page)).json();
    try {
      expect(
        (
          await page.request.patch("/api/slurp2/settings", {
            data: { onboarding: "completed", imageContextMode: "auto" },
          })
        ).ok(),
      ).toBe(true);
      await page.addInitScript(() =>
        localStorage.setItem(
          "marinara:slurp2:package-ui",
          JSON.stringify({ navigation: { mode: "creator-settings", section: "images" }, onboardingState: "completed" }),
        ),
      );
      await page.goto("/");
      await openSlurp(page);
      const contextModes = {
        auto: /^Auto: prompt, then vision/u,
        imagePrompt: /^Stored image prompt only/u,
        vision: /^Vision description/u,
      } as const;
      await expect(page.getByRole("radio", { name: contextModes.auto })).toBeChecked();
      for (const mode of ["imagePrompt", "auto", "vision"] as const) {
        // The radio input is visually hidden, so click the label that wraps it.
        const choice = page.getByRole("radio", { name: contextModes[mode] });
        await page.locator("label", { has: choice }).click();
        await expect(choice).toBeChecked();
        await page.getByRole("button", { name: "Apply changes", exact: true }).click();
        await expect
          .poll(
            async () =>
              ((await (await page.request.get("/api/slurp2/settings")).json()) as { imageContextMode: string })
                .imageContextMode,
          )
          .toBe(mode);
      }
      await page.reload();
      await openSlurp(page);
      await expect(page.getByRole("radio", { name: contextModes.vision })).toBeChecked();
      await page.screenshot({ path: testInfo.outputPath("slurp2-image-context-settings.png") });
    } finally {
      await page.request.patch("/api/slurp2/settings", {
        data: { imageContextMode: initialSettings.imageContextMode, onboarding: initialSettings.onboarding },
      });
    }
  });

  test("creator refresh runs as a Pulse task and reports when it is done", async ({ page }, testInfo) => {
    const releases: Array<() => void> = [];
    let profileId: string | null = null;
    try {
      expect((await page.request.patch("/api/slurp2/settings", { data: { onboarding: "completed" } })).ok()).toBe(true);
      const profileResponse = await page.request.post("/api/slurp2/accounts/__professor_mari__/noodler", {
        data: {
          stageProfile: {
            displayName: "Refresh fixture",
            handle: `refresh_fixture_${Date.now()}`,
            bio: "Fixture",
            stagePersonality: "Concise",
            disclosureMode: "open",
            gender: "other",
            tags: ["art", "gaming", "cosplay"],
          },
        },
      });
      expect(profileResponse.ok()).toBe(true);
      profileId = ((await profileResponse.json()) as { id: string }).id;
      const profiles = (await (await page.request.get("/api/slurp2/slurp/accounts")).json()) as Array<
        Record<string, unknown>
      >;
      const profile = profiles.find(({ id }) => id === profileId)!;
      expect(profile).toBeTruthy();
      await page.route("**/api/slurp2/slurp/accounts", (route) =>
        route.fulfill({
          json: [0, 1, 2].map((index) => ({
            ...profile,
            id: `progress-${index}`,
            displayName: `Creator ${index + 1}`,
          })),
        }),
      );
      await page.route("**/api/slurp2/slurp/auto-post/refresh-targeted", async (route) => {
        const body = route.request().postDataJSON() as { accountIds: string[] };
        expect(body.accountIds).toHaveLength(1);
        await new Promise<void>((resolve) => releases.push(resolve));
        await route.fulfill({ json: { outcomes: [{ accountId: body.accountIds[0], status: "generated" }] } });
      });
      await page.addInitScript(() =>
        localStorage.setItem(
          "marinara:slurp2:package-ui",
          JSON.stringify({ navigation: { mode: "creator-settings", section: "images" }, onboardingState: "completed" }),
        ),
      );
      await page.goto("/");
      await openSlurp(page);
      if (testInfo.project.name.includes("mobile")) {
        // Phones go back to the settings list and open Basic from it.
        await page.getByRole("button", { name: "Settings", exact: true }).first().click();
        await page
          .getByRole("navigation", { name: "Settings", exact: true })
          .getByRole("button", { name: /^Basic/u })
          .click();
      } else {
        await page
          .getByRole("navigation", { name: "Creator settings sections" })
          .getByRole("button", { name: "Basic", exact: true })
          .click();
      }
      // Posting is Basic's "How busy" page now.
      await page.getByRole("button", { name: "More for How busy", exact: true }).click();
      await page.getByRole("button", { name: "Generate posts", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Generate posts", exact: true });
      await dialog.getByRole("button", { name: "Generate 3", exact: true }).click();
      // The modal closes at once. The three requests wait in the background, one per Creator.
      await expect(dialog).toBeHidden();
      await expect.poll(() => releases.length).toBe(3);
      await expect(page.getByText("Started. You can keep going.", { exact: true })).toBeVisible();
      releases.forEach((release) => release());
      await expect(page.getByText("New posts for 3 Creators: done", { exact: true })).toBeVisible();
    } finally {
      releases.forEach((release) => release());
      if (profileId) await page.request.delete(`/api/slurp2/slurp/accounts/${profileId}`);
    }
  });

  test("opens as an enabled pink Creator surface", async ({ page }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    const settingsResponse = await getSlurpSettings(page);
    const settings = (await settingsResponse.json()) as {
      onboarding: string;
    };
    expect(typeof settings.onboarding).toBe("string");
    // Without a viewer persona the phone shows the "Create a persona" state, and the header with its logo is absent.
    const personaName = `Surface viewer ${Date.now()}`;
    const persona = (await (
      await page.request.post("/api/characters/personas", { data: { name: personaName } })
    ).json()) as { id: string };
    await page.addInitScript(
      (personaId) =>
        localStorage.setItem(
          "marinara:slurp2:package-ui",
          JSON.stringify({ viewerPersonaId: personaId, onboardingState: "completed" }),
        ),
      persona.id,
    );

    try {
      await page.goto("/");
      await openSlurp(page);

      const slurp = page.locator('[data-component="NoodleView"]');
      await expect
        .poll(() => slurp.evaluate((element) => getComputedStyle(element).getPropertyValue("--noodle-accent").trim()))
        .toBe("#FF7EC1");
      // Both widths show the logo in the header, so check it before any drawer opens.
      const logo = slurp.locator('img[src^="data:image/png;base64,"]:visible').first();
      await expect(logo).toBeVisible();
      await expect.poll(() => logo.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
      if (testInfo.project.name.includes("mobile")) {
        await slurp.getByRole("button", { name: "More", exact: true }).click();
        // The drawer's account card and the switcher both carry the viewer persona's name.
        const drawer = page.getByRole("dialog", { name: "More" });
        await expect(drawer).toBeVisible();
        await expect(drawer.getByRole("button", { name: new RegExp(personaName) })).toBeVisible();
        await expect(page.locator('[data-component="NoodleView.AccountSwitcher"]')).toContainText(personaName);
      }
      if (testInfo.project.name.includes("desktop")) {
        await expect(page.getByRole("button", { name: "Back to Marinara Home" })).toBeVisible();
      }
      expect(errors).toEqual([]);
    } finally {
      await page.request.delete(`/api/characters/personas/${persona.id}`);
    }
  });

  test("renders the responsive settings overview in the Slurp theme", async ({ page }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    await getSlurpSettings(page);
    const settingsResponse = await page.request.patch("/api/slurp2/settings", {
      // A fresh install starts on Basic only; the Stir tab shows once Stir is on.
      data: { onboarding: "completed", extStir: true },
    });
    expect(settingsResponse.ok()).toBe(true);
    await page.addInitScript(() => {
      localStorage.setItem(
        "marinara:slurp2:package-ui",
        JSON.stringify({
          navigation: { mode: "creator-settings", section: "overview" },
          onboardingState: "completed",
        }),
      );
    });

    await page.goto("/");
    await openSlurp(page);

    const slurp = page.locator('[data-component="NoodleView"]');
    await expect(slurp.getByRole("heading", { name: /Slurp is live|Automatic publishing is paused/u })).toBeVisible();
    await expect(slurp.getByRole("button", { name: "Run generation now" })).toBeVisible();
    await expect(slurp.getByRole("button", { name: /^Publishing/u }).first()).toBeVisible();
    await expect
      .poll(() =>
        slurp.evaluate((element) => getComputedStyle(element).getPropertyValue("--slurp-hero").trim().toLowerCase()),
      )
      .toContain("linear-gradient");

    if (testInfo.project.name.includes("mobile")) {
      const mobileNavigation = slurp.getByRole("navigation", { name: "Slurp navigation" });
      for (const label of ["Hub", "Discover", "Stir", "Inbox", "More"]) {
        await expect(mobileNavigation.getByRole("button", { name: label, exact: true })).toBeVisible();
      }
      // A saved section opens its page; the Settings link above the title returns to the list.
      await expect(slurp.getByRole("button", { name: "Settings", exact: true }).first()).toBeVisible();
    } else {
      const sectionNavigation = slurp.getByRole("navigation", { name: "Creator settings sections" });
      await expect(sectionNavigation).toBeVisible();
      await expect(sectionNavigation.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    }

    expect(errors).toEqual([]);
  });

  test("Prompt Studio keeps outcomes, recipes, blocks, and preview in a focused responsive flow", async ({
    page,
  }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    await getSlurpSettings(page);
    expect((await page.request.patch("/api/slurp2/settings", { data: { onboarding: "completed" } })).ok()).toBe(true);
    await page.addInitScript(() => {
      localStorage.setItem(
        "marinara:slurp2:package-ui",
        JSON.stringify({
          navigation: { mode: "creator-settings", section: "prompts" },
          onboardingState: "completed",
        }),
      );
    });
    const previewRequests: string[] = [];
    page.on("request", (request) => {
      if (/\/settings\/prompt-blocks\/(?:preview|generate-preview)$/u.test(new URL(request.url()).pathname)) {
        previewRequests.push(request.url());
      }
    });

    await page.goto("/");
    await openSlurp(page);
    const slurp = page.locator('[data-component="NoodleView"]');
    // The page no longer has a "Prompt Studio" heading; its header carries this detail line.
    await expect(
      slurp.getByText("Shape how Slurp writes, speaks, and creates. Your prompts stay visible and easy to edit.", {
        exact: true,
      }),
    ).toBeVisible();
    for (const outcome of ["Voice and writing", "Post behavior", "Image direction"]) {
      await expect(slurp.getByRole("heading", { name: outcome, exact: true })).toBeVisible();
    }
    // The status strip and the outcome card both show this label.
    await expect(slurp.getByText("Generation guidance", { exact: true }).first()).toBeVisible();
    await expect(slurp.getByText("Public post direction", { exact: true })).toBeVisible();
    await expect(slurp.getByText("Locked post direction", { exact: true })).toBeVisible();
    await expect(slurp.getByRole("heading", { name: "Prompt recipes", exact: true })).toBeVisible();
    await expect(slurp.getByText("Try your changes", { exact: true })).toBeVisible();
    expect(previewRequests).toEqual([]);

    await slurp.getByRole("button", { name: /^Creator posts/u }).click();
    await expect(slurp.getByRole("heading", { level: 2, name: "Creator posts", exact: true })).toBeVisible();
    // Every block is readable and editable in place: no open or apply step.
    const pipeline = slurp.locator("ol:has(textarea)");
    await expect(pipeline.locator("textarea").first()).toBeVisible();
    await expect(pipeline.locator("> li").first().locator("pre, textarea").first()).not.toBeEmpty();
    expect(previewRequests.filter((url) => url.endsWith("/generate-preview"))).toEqual([]);

    if (testInfo.project.name.includes("mobile")) {
      await slurp.getByRole("button", { name: "Result", exact: true }).click();
      await expect(slurp.getByText("Try your changes", { exact: true })).toBeVisible();
      await slurp.getByRole("button", { name: "Sample post", exact: true }).click();
      await expect(slurp.getByRole("button", { name: "Run preview", exact: true })).toBeVisible();
    } else {
      await expect(slurp.getByRole("navigation", { name: "Recipe blocks" })).toBeVisible();
      await expect(slurp.getByText("Try your changes", { exact: true })).toBeVisible();
    }

    await expect.poll(() => slurp.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("slurp2-prompt-studio-workspace.png"), fullPage: true });
    expect(errors).toEqual([]);
  });

  test("requires the current release acknowledgement before entering", async ({ page }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    await page.addInitScript(() => localStorage.removeItem("slurp2:splash-seen-version"));
    await page.goto("/");
    await openSlurp(page);
    // A fresh install shows the welcome consent. It has no release history.
    const splash = page.getByRole("dialog", { name: `Slurp ${SLURP_VERSION}`, exact: true });
    await expect(splash).toBeVisible();
    const enter = splash.getByRole("button", { name: "Let me in" });
    await expect(enter).toBeDisabled();
    await expect(splash.getByRole("button", { name: /Show \d+ earlier releases/u })).toHaveCount(0);
    await splash.screenshot({ path: testInfo.outputPath("slurp2-release-acknowledgement.png") });
    // The checkbox input is visually hidden, so click its label.
    await splash.locator("label", { hasText: "I understand this is alpha software" }).click();
    await expect(splash.getByRole("checkbox", { name: /I understand this is alpha software/u })).toBeChecked();
    await enter.click();
    await expect(splash).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("slurp2:splash-seen-version"))).toBe(SLURP_VERSION);
    expect(errors).toEqual([]);
  });

  test("keeps older release notes collapsed after an update", async ({ page }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    // An update shows "What's new" for every release after the last one this browser saw.
    await page.addInitScript(() => localStorage.setItem("slurp2:splash-seen-version", "0.3.15"));
    await page.goto("/");
    await openSlurp(page);
    const whatsNew = page.getByRole("dialog", { name: `What's new in ${SLURP_VERSION}`, exact: true });
    await expect(whatsNew).toBeVisible();
    await expect(whatsNew.locator("#slurp2-earlier-releases")).toBeHidden();
    const history = whatsNew.getByRole("button", { name: /Show \d+ earlier releases/u });
    await history.click();
    await expect(whatsNew.locator("#slurp2-earlier-releases")).toBeVisible();
    await whatsNew.getByRole("button", { name: "Hide earlier releases" }).click();
    await expect(whatsNew.locator("#slurp2-earlier-releases")).toBeHidden();
    await whatsNew.screenshot({ path: testInfo.outputPath("slurp2-whats-new.png") });
    await whatsNew.getByRole("button", { name: "Got it", exact: true }).click();
    await expect(whatsNew).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("the first-run introduction displays translated copy", async ({ page }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    await getSlurpSettings(page);
    expect((await page.request.patch("/api/slurp2/settings", { data: { onboarding: "not_started" } })).ok()).toBe(true);
    await page.addInitScript(() => {
      localStorage.setItem("marinara:slurp2:package-ui", JSON.stringify({ onboardingState: "not_started" }));
    });
    await page.goto("/");
    await openSlurp(page);
    const introduction = page.getByRole("dialog", { name: "Slurp", exact: true });
    await expect(introduction.getByRole("heading", { name: "So, what is Slurp?" })).toBeVisible();
    await expect(introduction.getByText("The creator app where your favourites post just for you.")).toBeVisible();
    await expect(introduction).not.toContainText("ui.noodle.");
    await introduction.screenshot({ path: testInfo.outputPath("slurp2-first-run-introduction.png") });
    expect(errors).toEqual([]);
  });

  test("ad settings stay usable and older ads use the tame label", async ({ page }, testInfo) => {
    const errors = collectUnexpectedErrors(page);
    await getSlurpSettings(page);
    // A fresh install starts on Basic only; the ad settings show once Brands & ads is on.
    expect(
      (
        await page.request.patch("/api/slurp2/settings", {
          data: { onboarding: "completed", extAds: true, inlineAdsImagesEnabled: false },
        })
      ).ok(),
    ).toBe(true);
    await page.addInitScript(() => {
      localStorage.setItem(
        "marinara:slurp2:package-ui",
        JSON.stringify({
          navigation: { mode: "creator-settings", section: "ads" },
          onboardingState: "completed",
        }),
      );
    });
    // The Brands panel reads each brand with its products. An older ad has no rating, so it falls back to tame.
    await page.route("**/api/slurp2/slurp/ads/brands", async (route) => {
      const response = await route.fetch();
      const data = (await response.json()) as {
        items: Array<{ products: Array<{ id: string; contentRating?: string }> }>;
      };
      for (const brand of data.items) {
        for (const product of brand.products) {
          if (product.id === "nightjar-midnight-blend") delete product.contentRating;
        }
      }
      await route.fulfill({ response, json: data });
    });
    await page.goto("/");
    await openSlurp(page);
    const slurp = page.locator('[data-component="NoodleView"]');
    const imageToggle = slurp.getByRole("switch", { name: /^Ad images/u });
    await slurp.getByText("Ad images", { exact: true }).click({ force: true });
    await expect(imageToggle).toBeChecked();
    await slurp.getByRole("button", { name: "Apply changes", exact: true }).click();
    await expect
      .poll(async () => (await (await page.request.get("/api/slurp2/settings")).json()).inlineAdsImagesEnabled)
      .toBe(true);
    await expect(slurp.getByRole("heading", { name: "In your feed", exact: true })).toBeVisible();
    await slurp.getByText("Ad images", { exact: true }).click({ force: true });
    await expect(imageToggle).not.toBeChecked();
    await slurp.getByRole("button", { name: "Apply changes", exact: true }).click();
    await expect
      .poll(async () => (await (await page.request.get("/api/slurp2/settings")).json()).inlineAdsImagesEnabled)
      .toBe(false);
    // Brands start collapsed. Open the Nightjar group to reach its ad.
    await slurp.getByRole("button", { name: /^Nightjar Coffee/u }).click();
    const ad = slurp
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Edit the Midnight Blend ad" }) })
      .last();
    await expect(ad.getByText(/Anyone/u)).toBeVisible();
    await ad.getByRole("button", { name: "Edit the Midnight Blend ad" }).click();
    // The spice level is a radio group now. An older ad keeps the tame level.
    await expect(ad.getByRole("radio", { name: /^Anyone/u })).toBeChecked();
    await ad.getByRole("button", { name: "Save", exact: true }).click();
    await ad.getByRole("button", { name: "Hide the Midnight Blend ad" }).click();
    await expect(ad.getByText(/Retired/u)).toBeVisible();
    await ad.getByRole("button", { name: "Restore the Midnight Blend ad" }).click();
    await expect(ad.getByText(/Anyone/u)).toBeVisible();
    await ad.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("slurp2-ad-controls.png") });
    expect(errors).toEqual([]);
  });

  test("creates package-owned profiles and shows their viewer feed", async ({ page, request }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("desktop"),
      "The complete standalone Creator flow is covered on desktop.",
    );

    const errors = collectUnexpectedErrors(page);
    const suffix = Date.now();
    const personaName = `Slurp viewer ${suffix}`;
    const personaResponse = await page.request.post("/api/characters/personas", {
      data: {
        name: personaName,
        wardrobe: {
          items: [{ id: "red-coat", name: "Red coat", mode: "outfit", prose: "Wool coat", default: true }],
        },
      },
    });
    expect(personaResponse.ok()).toBe(true);
    const persona = (await personaResponse.json()) as { id: string };

    let stageProfileId: string | null = null;
    let personaStageProfileId: string | null = null;
    let postId: string | null = null;
    const imageConnectionIds: string[] = [];
    try {
      await getSlurpSettings(page);
      const settingsResponse = await page.request.patch("/api/slurp2/settings", {
        data: { onboarding: "completed" },
      });
      expect(settingsResponse.ok()).toBe(true);

      // Professor Mari is a built-in character; the standalone Slurp package
      // resolves a creator source directly by entity id.
      const stageProfileResponse = await page.request.post(`/api/slurp2/accounts/__professor_mari__/noodler`, {
        data: {
          stageProfile: {
            displayName: `Slurp Professor Mari ${suffix}`,
            handle: `slurp_mari_${suffix}`,
            bio: "Standalone Slurp package browser proof.",
            stagePersonality: "Knowing, playful, and scientifically precise.",
            disclosureMode: "open",
            gender: "female",
            tags: ["art", "gaming", "cosplay"],
          },
        },
      });
      expect(stageProfileResponse.ok()).toBe(true);
      const stageProfile = (await stageProfileResponse.json()) as {
        id: string;
        displayName: string;
      };
      stageProfileId = stageProfile.id;

      const personaStageProfileResponse = await page.request.post(`/api/slurp2/accounts/${persona.id}/noodler`, {
        data: {
          stageProfile: {
            displayName: personaName,
            handle: `slurp_persona_${suffix}`,
            bio: "Persona-owned Slurp profile proof.",
            stagePersonality: "Direct and self-authored.",
            disclosureMode: "open",
            gender: "other",
            tags: ["art", "gaming", "cosplay"],
          },
        },
      });
      expect(personaStageProfileResponse.ok(), await personaStageProfileResponse.text()).toBe(true);
      const personaStageProfile = (await personaStageProfileResponse.json()) as { id: string };
      personaStageProfileId = personaStageProfile.id;

      const personaWardrobe = await page.request.get(`/api/slurp2/slurp/accounts/${personaStageProfileId}/wardrobe`);
      expect(personaWardrobe.ok(), await personaWardrobe.text()).toBeTruthy();
      expect(await personaWardrobe.json()).toMatchObject({
        owner: { kind: "persona", entityId: persona.id },
        engineLooks: [{ name: "Red coat" }],
      });

      for (const [name, isDefault] of [
        [`Slurp image default ${suffix}`, true],
        [`Slurp image alternate ${suffix}`, false],
      ] as const) {
        const connectionResponse = await page.request.post("/api/connections", {
          data: {
            name,
            provider: "image_generation",
            baseUrl: "https://example.invalid",
            apiKey: "package-browser-test",
            model: "package-browser-image",
            defaultForAgents: isDefault,
          },
        });
        expect(connectionResponse.ok()).toBe(true);
        imageConnectionIds.push(((await connectionResponse.json()) as { id: string }).id);
      }

      const postContent = `Standalone Slurp viewer post ${suffix}`;
      const postResponse = await page.request.post("/api/slurp2/slurp/posts", {
        data: {
          targetAccountId: stageProfile.id,
          title: null,
          content: postContent,
          access: "public",
        },
      });
      expect(postResponse.ok()).toBe(true);
      postId = ((await postResponse.json()) as { id: string }).id;

      await page.addInitScript(
        ({ personaId }) => {
          const bootKey = "marinara:slurp2:test-bootstrapped";
          if (sessionStorage.getItem(bootKey)) return;
          localStorage.setItem(
            "marinara:slurp2:package-ui",
            JSON.stringify({
              navigation: { mode: "creator", view: "hub" },
              viewerPersonaId: personaId,
              // Skip the "So, what is Slurp?" first-run wizard; without a
              // "completed" onboardingState it renders an overlay that
              // intercepts pointer events on the creator hub tabs.
              onboardingState: "completed",
            }),
          );
          sessionStorage.setItem(bootKey, "true");
        },
        { personaId: persona.id },
      );

      const feedProbe = await page.request.get(
        `/api/slurp2/slurp/viewer/feed?personaId=${encodeURIComponent(persona.id)}&tab=all&limit=20`,
      );
      expect(feedProbe.ok(), `${feedProbe.status()} ${feedProbe.statusText()} ${await feedProbe.text()}`).toBe(true);
      const feedProbeBody = (await feedProbe.json()) as {
        items: Array<{ creatorAccountId: string; post: { id: string; content: string } }>;
      };
      expect(
        feedProbeBody.items.some((item) => item.post.id === postId && item.post.content === postContent),
        JSON.stringify(feedProbeBody),
      ).toBe(true);
      const shellProbe = await page.request.get(`/api/slurp2/slurp/viewer?personaId=${encodeURIComponent(persona.id)}`);
      expect(shellProbe.ok()).toBe(true);
      const shellProbeBody = (await shellProbe.json()) as {
        creators: Array<{ profile: { id: string } }>;
      };
      expect(
        shellProbeBody.creators.some((creator) => creator.profile.id === stageProfile.id),
        JSON.stringify(shellProbeBody),
      ).toBe(true);

      await page.goto("/");
      await openSlurp(page);
      const slurp = page.locator('[data-component="NoodleView"]');
      // The feed choice is a radio group, not tabs.
      await slurp.getByRole("radio", { name: "All creators" }).click();
      const postArticle = slurp.getByRole("article").filter({ hasText: postContent, visible: true });
      await expect(postArticle).toBeVisible();
      await expect(postArticle).toContainText(stageProfile.displayName);

      await page.evaluate(
        ({ personaId }) => {
          localStorage.setItem(
            "marinara:slurp2:package-ui",
            JSON.stringify({
              navigation: { mode: "creator-settings", section: "creators" },
              viewerPersonaId: personaId,
              onboardingState: "completed",
            }),
          );
        },
        { personaId: persona.id },
      );
      await page.reload();
      await openSlurp(page);

      const creatorRow = slurp
        .getByRole("button", { name: new RegExp(`^${stageProfile.displayName} @`) })
        .filter({ visible: true });
      await creatorRow.click();
      const creatorSettings = page.getByRole("dialog", { name: `${stageProfile.displayName}'s settings` });
      await expect(creatorSettings).toBeVisible();
      await creatorSettings.getByRole("tab", { name: "Profile", exact: true }).click();
      const profileName = creatorSettings.getByLabel("Stage name");
      const originalProfileName = await profileName.inputValue();
      await profileName.fill(`${originalProfileName} draft`);
      await creatorSettings.getByRole("tab", { name: "Posting", exact: true }).click();
      await creatorSettings.getByRole("tab", { name: "Profile", exact: true }).click();
      await expect(profileName).toHaveValue(`${originalProfileName} draft`);
      await profileName.fill(originalProfileName);
      await creatorSettings.getByRole("tab", { name: "Posting", exact: true }).click();
      const imageConnectionSelect = creatorSettings.getByRole("combobox", { name: /^Image connection/u });
      await expect(imageConnectionSelect).toBeEnabled({ timeout: 30_000 });
      // The Engine's Select: the field opens a picker window named after it, with one row per option.
      await imageConnectionSelect.click();
      const imageConnectionPicker = page.getByRole("dialog", { name: "Image connection", exact: true });
      await imageConnectionPicker
        .locator("[data-pick-row]")
        .filter({ has: page.getByText(`Slurp image alternate ${suffix}`, { exact: true }) })
        .click();
      await expect(imageConnectionPicker).toHaveCount(0);
      await expect
        .poll(async () => {
          const response = await page.request.get("/api/slurp2/slurp/image-connections");
          if (!response.ok()) return null;
          const mappings = (await response.json()) as { creatorConnectionIds: Record<string, string> };
          return mappings.creatorConnectionIds[stageProfile.id] ?? null;
        })
        .toBe(imageConnectionIds[1]);

      await creatorSettings.getByRole("tab", { name: "Posting", exact: true }).click();
      await expect(creatorSettings.getByText("Posting schedule", { exact: true })).toBeVisible();
      // The Engine's own Modal (Pasta-Devs/Marinara-Agents#1487) names its close button after the dialog.
      await creatorSettings.getByRole("button", { name: `Close ${stageProfile.displayName}'s settings` }).click();

      await slurp.getByRole("button", { name: "Writing", exact: true }).click();
      await slurp.getByRole("button", { name: "Edit prompt", exact: true }).first().click();
      const promptDialog = page.getByRole("dialog", { name: "Edit generation guidance" });
      const savePrompt = promptDialog.getByRole("button", { name: "Apply to draft" });
      await expect(savePrompt).toBeVisible();
      await expect
        .poll(() =>
          savePrompt.evaluate((element) => {
            const style = getComputedStyle(element);
            return style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.color !== "rgba(0, 0, 0, 0)";
          }),
        )
        .toBe(true);
      await expect
        .poll(() =>
          // The dialog is the Engine's Modal; its content keeps Slurp's scope and accent (sources/host-client-overlay).
          promptDialog
            .locator('[data-marinara-capability-scope="slurp2"]')
            .first()
            .evaluate((element) => getComputedStyle(element).getPropertyValue("--noodle-accent").trim().toLowerCase()),
        )
        .toBe("#ff7ec1");
      await page.keyboard.press("Escape");
      await expect(promptDialog).toBeHidden();

      await page.evaluate(
        ({ personaId, accountId }) => {
          localStorage.setItem(
            "marinara:slurp2:package-ui",
            JSON.stringify({
              navigation: { mode: "creator", view: "profile", accountId },
              viewerPersonaId: personaId,
              onboardingState: "completed",
            }),
          );
        },
        { personaId: persona.id, accountId: personaStageProfile.id },
      );
      await page.reload();
      await openSlurp(page);
      // Prove the persona view loaded before the absence checks below count for anything.
      await expect(slurp.getByRole("button", { name: "Back to Slurp", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Automation/u })).toHaveCount(0);
      // Viewer access was removed: every persona sees every Creator.
      await expect(page.getByRole("button", { name: "Access", exact: true })).toHaveCount(0);

      expect(errors).toEqual([]);
    } finally {
      if (postId) {
        await request.delete(`/api/slurp2/slurp/posts/${postId}`, { timeout: 5_000 }).catch(() => undefined);
      }
      if (stageProfileId) {
        await request
          .delete(`/api/slurp2/slurp/accounts/${stageProfileId}`, {
            timeout: 5_000,
          })
          .catch(() => undefined);
      }
      if (personaStageProfileId) {
        await request
          .delete(`/api/slurp2/slurp/accounts/${personaStageProfileId}`, {
            timeout: 5_000,
          })
          .catch(() => undefined);
      }
      for (const connectionId of imageConnectionIds) {
        const response = await request.delete(`/api/connections/${connectionId}`, { timeout: 5_000 });
        expect(response.ok()).toBe(true);
      }
      await request.delete(`/api/characters/personas/${persona.id}`, { timeout: 5_000 }).catch(() => undefined);
    }
  });
});

test("edits all messaging Details inline and persists overrides", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  test.skip(
    !testInfo.project.name.includes("desktop"),
    "This focused proof covers all three widths from one isolated session.",
  );
  const personaResponse = await page.request.post("/api/characters/personas", {
    data: { name: "Details editor viewer" },
  });
  expect(personaResponse.ok()).toBeTruthy();
  const persona = await personaResponse.json();
  await getSlurpSettings(page);
  const settings = await page.request.patch("/api/slurp2/settings", { data: { onboarding: "completed" } });
  expect(settings.ok()).toBeTruthy();
  const creatorResponse = await page.request.post("/api/slurp2/accounts/__professor_mari__/noodler", {
    data: {
      stageProfile: {
        displayName: "Details test Creator",
        handle: "details_test_creator",
        bio: "Details editing proof.",
        stagePersonality: "Friendly.",
        disclosureMode: "open",
        gender: "female",
        tags: ["art", "gaming", "cosplay"],
      },
    },
  });
  expect(creatorResponse.ok(), await creatorResponse.text()).toBeTruthy();
  const creator = await creatorResponse.json();
  const send = await page.request.post("/api/slurp2/messages/send", {
    data: { personaId: persona.id, creatorAccountId: creator.id, content: "Hello!" },
  });
  expect(send.ok(), await send.text()).toBeTruthy();
  const { thread } = await send.json();
  const detailsUrl = `/api/slurp2/messages/threads/${thread.id}`;
  const initial = await page.request.patch(`${detailsUrl}/details`, {
    data: {
      personaId: persona.id,
      creatorState: { energy: 60, modifiers: [] },
      threadState: { emotionalTrust: 60 },
      score: 25,
      spentCoins: 123,
      imageMode: "friendly",
      availability: {
        online: true,
        minutesUntilOnline: 0,
        activity: "Reading a very long book title that should wrap without widening the drawer",
      },
    },
  });
  expect(initial.ok(), await initial.text()).toBeTruthy();
  await page.addInitScript(
    ({ personaId, creatorId }) => {
      localStorage.setItem(
        "marinara:slurp2:package-ui",
        JSON.stringify({
          navigation: { mode: "creator", view: "messages", creatorAccountId: creatorId },
          viewerPersonaId: personaId,
          onboardingState: "completed",
        }),
      );
    },
    { personaId: persona.id, creatorId: creator.id },
  );
  await page.goto("/");
  await openSlurp(page);
  const errors = collectUnexpectedErrors(page);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByText("Details", { exact: true }).last().click();
  await page.getByRole("radio", { name: "Advanced", exact: true }).click();
  const toggle = page.getByRole("switch", { name: "Edit values and options", exact: true });
  await expect(toggle).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
  if (!(await toggle.isChecked())) await toggle.locator("..").click();
  const energy = page.getByRole("slider", { name: "Energy", exact: true }).first();
  await energy.fill("85");
  await energy.press("ArrowRight");
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`${detailsUrl}?personaId=${persona.id}`)).json()).relationship.creatorState
          .energy,
    )
    .toBe(86);
  await page.getByRole("combobox", { name: "Emotion", exact: true }).selectOption("playful");
  await expect(page.getByRole("combobox", { name: "Emotion", exact: true })).toHaveValue("playful");
  for (const title of ["Rapport breakdown", "Context", "Exact values"])
    await page.locator("summary").filter({ hasText: title }).click();
  const pictures = page.getByRole("combobox", { name: "Pictures", exact: true });
  await expect(pictures).toHaveValue("friendly");
  await pictures.selectOption("none");
  // Saving any field disables the sliders. Wait for the saved choice before sending keys to Spent.
  await expect(pictures).toHaveValue("none");
  await expect(pictures).toBeEnabled();
  const spent = page.getByRole("slider", { name: "Spent", exact: true }).first();
  await spent.fill("999");
  await spent.press("ArrowRight");
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`${detailsUrl}?personaId=${persona.id}`)).json()).relationship.spentCoins,
    )
    .toBe(1000);
  const vibe = page.getByRole("textbox", { name: "Day vibe", exact: true });
  await vibe.fill("A quiet afternoon with friends.");
  await vibe.press("Enter");
  await expect
    .poll(
      async () => (await (await page.request.get(`${detailsUrl}?personaId=${persona.id}`)).json()).relationship.dayVibe,
    )
    .toBe("A quiet afternoon with friends.");
  await expect(page.getByRole("listbox", { name: "True right now", exact: true })).toBeVisible();
  for (const section of await page.locator("details").all())
    if ((await section.getAttribute("open")) === null) await section.locator("summary").click();
  for (const name of [
    "Rapport",
    "Mood",
    "Energy",
    "Arousal",
    "Exposure",
    "Emotion intensity",
    "Familiarity",
    "Sexual comfort",
    "Emotional trust",
    "Respect",
    "Resentment",
    "Conversation desire",
    "Strikes",
    "Spent",
    "Back in",
  ])
    await expect(page.getByRole("slider", { name, exact: true }).first()).toBeVisible();
  for (const name of [
    "Emotion",
    "Intent",
    "Posture",
    "Adult level",
    "Tier",
    "Availability",
    "Audience tone",
    "Pictures",
  ])
    await expect(page.getByRole("combobox", { name, exact: true })).toBeVisible();
  for (const name of ["Activity", "Day vibe", "Creator updated at", "Conversation updated at", "Cool-off until"])
    await expect(page.getByRole("textbox", { name, exact: true })).toBeVisible();
  await page.reload();
  await openSlurp(page);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByText("Details", { exact: true }).last().click();
  await expect(toggle).toBeChecked();
  await expect(page.getByRole("slider", { name: "Energy", exact: true }).first()).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("radio", { name: "Advanced", exact: true }).click();
    await expect(toggle).toBeVisible();
    if (!(await toggle.isChecked())) await toggle.locator("..").click();
    await toggle.locator("..").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`details-edit-${width}.png`), fullPage: true });
    await page.getByRole("slider", { name: "Energy", exact: true }).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`details-controls-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  }
  await toggle.locator("..").click();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await page.reload();
  await openSlurp(page);
  const saved = await (await page.request.get(`${detailsUrl}?personaId=${persona.id}`)).json();
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByText("Details", { exact: true }).last().click();
  await page.getByRole("radio", { name: "Advanced", exact: true }).click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole("slider")).toHaveCount(0);
  expect(saved.relationship.spentCoins).toBe(1000);
  expect(saved.relationship.creatorState.emotion).toBe("playful");
  expect(saved.relationship.imageMode).toBe("none");
  expect(saved.relationship.dayVibe).toBe("A quiet afternoon with friends.");
  expect(errors).toEqual([]);
});

test("update sheet restores G and the alpha message", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("desktop"), "Three widths in one session.");
  await page.addInitScript(() => localStorage.setItem("slurp2:splash-seen-version", "0.2.75"));
  await page.goto("/");
  await openSlurp(page);
  const errors = collectUnexpectedErrors(page);
  const sheet = page.getByRole("dialog", { name: `What's new in ${SLURP_VERSION}`, exact: true });
  await expect(sheet.getByRole("heading", { name: "Hey, I’m G." })).toBeVisible();
  await expect(sheet.getByText(/The dude responsible for\s*all\s*most of the bugs\./)).toBeVisible();
  await expect(sheet.getByText(/You’re testing alpha software/)).toBeVisible();
  await expect(
    sheet.getByText(
      "Keep in mind: Slurp uses image and text generation in the background. Be sure you can afford that.",
    ),
  ).toBeVisible();
  const face = sheet.locator('img[src^="data:image/svg+xml"]');
  await expect(face).toBeVisible();
  expect(await face.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await sheet.screenshot({ path: testInfo.outputPath(`g-update-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await sheet.getByRole("button", { name: "Got it", exact: true }).click();
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

test("uses a live Engine wardrobe alongside Slurp looks", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("desktop"), "The server behavior is shared with mobile.");
  const suffix = Date.now();
  const outfit = { id: "raincoat", name: "Raincoat", mode: "outfit", prose: "Yellow raincoat", default: true };
  const form = { id: "silver", name: "Silver form", mode: "transformation", prose: "Silver skin and white hair" };
  const created = await page.request.post("/api/characters", {
    data: { data: { name: `Wardrobe test ${suffix}`, extensions: { wardrobe: { items: [outfit] } } } },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { id: cardId } = await created.json();
  await getSlurpSettings(page);
  const createdPage = await page.request.post(`/api/slurp2/accounts/${cardId}/noodler`, {
    data: {
      stageProfile: {
        displayName: "Wardrobe test Creator",
        handle: `wardrobe_test_${suffix}`,
        disclosureMode: "open",
        bio: "A photographer.",
        appearance: "Short brown hair and warm brown eyes.",
        stagePersonality: "Friendly.",
        gender: "other",
        tags: ["art", "gaming", "cosplay"],
      },
    },
  });
  expect(createdPage.ok(), await createdPage.text()).toBeTruthy();
  const { id: creatorId } = await createdPage.json();
  const url = `/api/slurp2/slurp/accounts/${creatorId}/wardrobe`;
  const manual = await page.request.post(url, {
    data: { name: "Jacket", summary: "Black jacket", description: "Black denim jacket" },
  });
  expect(manual.ok(), await manual.text()).toBeTruthy();
  const wardrobe = await (await page.request.get(url)).json();
  expect(wardrobe.looks).toMatchObject([{ name: "Jacket" }]);
  expect(wardrobe.engineLooks).toMatchObject([
    { id: expect.stringMatching(/^engine:/u), description: "Yellow raincoat" },
  ]);

  const updated = await page.request.patch(`/api/characters/${cardId}`, {
    data: { data: { extensions: { wardrobe: { items: [{ ...outfit, prose: "Blue raincoat" }, form] } } } },
  });
  expect(updated.ok(), await updated.text()).toBeTruthy();
  const fresh = await (await page.request.get(url)).json();
  expect(fresh.engineLooks).toMatchObject([{ id: wardrobe.engineLooks[0].id, description: "Blue raincoat" }]);

  const chat = await page.request.post("/api/chats", {
    data: { name: "Wardrobe roleplay", mode: "roleplay", characterIds: [cardId] },
  });
  expect(chat.ok(), await chat.text()).toBeTruthy();
  const { id: chatId } = await chat.json();
  expect((await page.request.put(`${url}/chat`, { data: { chatId: "unrelated" } })).status()).toBe(400);
  const saved = await page.request.put(`${url}/chat`, { data: { chatId } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  expect(await (await page.request.get(url)).json()).toMatchObject({ chatId, chatAvailable: true });
  const viewer = await page.request.post("/api/characters/personas", { data: { name: "Wardrobe test viewer" } });
  expect(viewer.ok(), await viewer.text()).toBeTruthy();
  await page.addInitScript(
    (viewerPersonaId) => {
      localStorage.setItem(
        "marinara:slurp2:package-ui",
        JSON.stringify({
          navigation: { mode: "creator-settings", section: "creators" },
          viewerPersonaId,
          onboardingState: "completed",
        }),
      );
    },
    (await viewer.json()).id,
  );
  await page.goto("/");
  await openSlurp(page);
  await page
    .getByRole("button", { name: /Wardrobe test Creator @/u })
    .filter({ visible: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Wardrobe test Creator's settings" });
  await dialog.getByRole("tab", { name: "Profile", exact: true }).click();
  const chatPicker = dialog.getByRole("combobox", { name: "Follow a chat’s wardrobe" });
  // The Engine's Select keeps the picked value on its field.
  await expect(chatPicker).toHaveAttribute("data-value", chatId);
  await expect(dialog.getByText("Raincoat", { exact: true })).toBeVisible();
  await chatPicker.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("slurp2-engine-wardrobe.png") });

  const captions: string[] = [];
  const pictures: string[] = [];
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2n0AAAAASUVORK5CYII=";
  const provider = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.url === "/v1/chat/completions") {
      captions.push(raw);
      const content = JSON.stringify({
        title: "Rainy day",
        content: "A walk in the rain.",
        imagePrompt: "A photographer walking down a rainy street.",
      });
      res.end(
        JSON.stringify({
          id: "wardrobe-proof",
          object: "chat.completion",
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
        }),
      );
    } else if (req.url === "/sdapi/v1/txt2img") {
      pictures.push(JSON.parse(raw).prompt);
      res.end(JSON.stringify({ images: [png] }));
    } else {
      res.writeHead(404).end("{}");
    }
  });
  await new Promise<void>((listen) => provider.listen(0, "127.0.0.1", listen));
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("Missing test provider address");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    const text = await page.request.post("/api/connections", {
      data: {
        name: "Wardrobe test writer",
        provider: "custom",
        baseUrl: `${baseUrl}/v1`,
        model: "fixture",
        apiKey: "fixture",
      },
    });
    expect(text.ok(), await text.text()).toBeTruthy();
    const image = await page.request.post("/api/connections", {
      data: {
        name: "Wardrobe test painter",
        provider: "image_generation",
        defaultForAgents: true,
        baseUrl,
        model: "automatic1111",
        imageGenerationSource: "automatic1111",
      },
    });
    expect(image.ok(), await image.text()).toBeTruthy();
    const settings = await page.request.patch("/api/slurp2/settings", {
      data: { generationConnectionId: (await text.json()).id, enableImageInterpretation: false },
    });
    expect(settings.ok(), await settings.text()).toBeTruthy();
    const draftUrl = "/api/slurp2/slurp/actions/draft-post";
    const draft = await page.request.post(draftUrl, { data: { accountId: creatorId, idea: "A walk in the rain." } });
    expect(draft.ok(), await draft.text()).toBeTruthy();
    const generated = await draft.json();
    expect(generated.imageError).toBeNull();
    expect(generated.image).toBeTruthy();
    expect(captions.at(-1)).toContain("Blue raincoat");
    expect(pictures.at(-1)).toContain("Blue raincoat");

    const guided = await page.request.post(draftUrl, {
      data: { accountId: creatorId, idea: "A walk in the city.", lookId: wardrobe.looks[0].id },
    });
    expect(guided.ok(), await guided.text()).toBeTruthy();
    expect((await guided.json()).imageError).toBeNull();
    expect(pictures.at(-1)).toContain("Black denim jacket");

    const chatPick = await page.request.patch(`/api/chats/${chatId}/metadata`, {
      data: { wardrobe: { [`character:${cardId}`]: { outfitOff: true, formId: form.id } } },
    });
    expect(chatPick.ok(), await chatPick.text()).toBeTruthy();
    const transformed = await page.request.post(draftUrl, { data: { accountId: creatorId, idea: "A walk at night." } });
    expect(transformed.ok(), await transformed.text()).toBeTruthy();
    expect((await transformed.json()).imageError).toBeNull();
    expect(pictures.at(-1)).toContain("Silver skin and white hair");
    expect(pictures.at(-1)).not.toContain("Blue raincoat");
    expect(pictures.at(-1)).not.toContain("Black denim jacket");

    const missingLook = await page.request.post(draftUrl, {
      data: { accountId: creatorId, idea: "A walk at night.", lookId: "engine:deleted" },
    });
    expect(missingLook.status()).toBe(400);
    expect(await missingLook.text()).toContain("Choose another look");
  } finally {
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }

  const removed = await page.request.delete(`/api/chats/${chatId}`);
  expect(removed.ok(), await removed.text()).toBeTruthy();
  expect(await (await page.request.get(url)).json()).toMatchObject({ chatId, chatAvailable: false });
});
