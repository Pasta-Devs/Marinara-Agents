// Exercise the shipped custom element with the same mobileCompact contract used by RoleplayHUD.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const client = readFileSync(resolve("packages/relationship-tracker/client.js"), "utf8");
const tag = "marinara-capability-relationship-tracker";

test("Relationship Tracker phone toolbar opens its web and restores focus without running a model", async ({
  page,
}) => {
  const writes: string[] = [];
  await page.route("http://tracker.test/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") writes.push(request.url());
    if (request.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main></main>',
      });
    return route.fulfill({ json: { configured: false, characters: [], relationships: [], persona: null } });
  });
  await page.goto("http://tracker.test/");
  await page.evaluate(() => localStorage.setItem("marinara.relationship-tracker.trackerPanelCollapsed", "true"));
  await page.addScriptTag({ content: client });
  await page.evaluate((name) => {
    const element = document.createElement(name) as HTMLElement & { capabilityProps: unknown };
    element.setAttribute("view", "toolbar");
    element.capabilityProps = { chatId: "chat-phone", mobileCompact: true, toolbarButtonClass: "host-button" };
    document.querySelector("main")!.append(element);
  }, tag);
  const opener = page.getByRole("button", { name: "Relationship Tracker", exact: true });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Relationship Tracker", exact: true });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("All relationships", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
  await opener.click();
  await page.getByRole("button", { name: "Close Relationship Tracker", exact: true }).click();
  await expect(opener).toBeFocused();
  await opener.click();
  await page.mouse.click(1, 1);
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
  await opener.click();
  await page.evaluate((name) => {
    const element = document.querySelector(name) as HTMLElement & { capabilityProps: Record<string, unknown> };
    element.capabilityProps = { ...element.capabilityProps, chatId: "chat-new" };
  }, tag);
  await expect(sheet).not.toBeVisible();
  await opener.click();
  await expect(sheet).toBeVisible();
  const bounds = await sheet.boundingBox();
  expect(bounds).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
  await page.evaluate((name) => document.querySelector(name)!.remove(), tag);
  await expect(sheet).not.toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Relationship Tracker desktop miniature stays passive inside its host drawer", async ({ page }) => {
  await page.setContent('<button id="host" type="button">Open host drawer</button>');
  await page.addScriptTag({ content: client });
  await page.evaluate((name) => {
    const element = document.createElement(name) as HTMLElement & { capabilityProps: unknown };
    element.setAttribute("view", "toolbar");
    element.capabilityProps = { mobileCompact: false, toolbarButtonClass: "host-button" };
    document.querySelector("#host")!.append(element);
  }, tag);
  await expect(page.getByRole("img", { name: "Relationship Tracker", exact: true })).toBeVisible();
  await expect(page.locator(tag).getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const failure of ["missing-show", "throwing-show", "throwing-close"] as const) {
  test(`Relationship Tracker recovers from ${failure} without leaving a dialog or polling behind`, async ({ page }) => {
    const errors: string[] = [];
    const statusReads: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("http://tracker.test/**", (route) => {
      if (route.request().isNavigationRequest())
        return route.fulfill({
          contentType: "text/html",
          body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main></main>',
        });
      if (new URL(route.request().url()).pathname.endsWith("/status")) {
        statusReads.push(route.request().url());
        return route.fulfill({ json: { processing: false, completedRevision: 0 } });
      }
      return route.fulfill({ json: { configured: false, characters: [], relationships: [], persona: null } });
    });
    await page.goto("http://tracker.test/");
    await page.clock.install();
    await page.addScriptTag({ content: client });
    await page.evaluate((name) => {
      const element = document.createElement(name) as HTMLElement & { capabilityProps: unknown };
      element.setAttribute("view", "toolbar");
      element.capabilityProps = { chatId: "chat-fault", mobileCompact: true, toolbarButtonClass: "host-button" };
      document.querySelector("main")!.append(element);
    }, tag);
    const opener = page.getByRole("button", { name: "Relationship Tracker", exact: true });
    if (failure === "throwing-close") {
      await opener.click();
      await expect(page.getByRole("dialog", { name: "Relationship Tracker", exact: true })).toBeVisible();
      await expect.poll(() => statusReads.length).toBe(1);
    }
    await page.evaluate((mode) => {
      const method = mode === "throwing-close" ? "close" : "showModal";
      const descriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, method)!;
      (globalThis as any).restoreTrackerModal = () =>
        Object.defineProperty(HTMLDialogElement.prototype, method, descriptor);
      Object.defineProperty(HTMLDialogElement.prototype, method, {
        configurable: true,
        writable: true,
        value:
          mode === "missing-show"
            ? undefined
            : () => {
                throw new DOMException("Fixture modal failure", "InvalidStateError");
              },
      });
    }, failure);
    const readsBefore = statusReads.length;
    if (failure === "throwing-close")
      await page.getByRole("button", { name: "Close Relationship Tracker", exact: true }).click();
    else await opener.click();
    await expect(opener).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(page.locator(`${tag}[view="tracker"]`)).toHaveCount(0);
    await page.clock.runFor(5_000);
    expect(statusReads).toHaveLength(readsBefore);
    expect(errors).toEqual([]);
    await page.evaluate(() => (globalThis as any).restoreTrackerModal());
    await opener.click();
    const sheet = page.getByRole("dialog", { name: "Relationship Tracker", exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("All relationships", { exact: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Close Relationship Tracker", exact: true }).click();
    await expect(opener).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test("Relationship Tracker web lines open in their editors without losing unsaved changes", async ({ page }, info) => {
  const writes: string[] = [];
  const line = (characterAId: string, characterBId: string, label: string, description: string) => ({
    characterAId,
    characterBId,
    state: "defined",
    label,
    description,
    colorCategory: "positive",
    manuallyLocked: false,
  });
  const perception = (characterId: string, label: string, description: string) => ({
    characterId,
    personaId: "persona-sol",
    state: "defined",
    label,
    description,
    colorCategory: "neutral",
    manuallyLocked: false,
  });
  await page.route("http://tracker.test/**", (route) => {
    if (route.request().method() !== "GET") writes.push(route.request().url());
    if (route.request().isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main></main>',
      });
    return route.fulfill({
      json: {
        configured: true,
        settings: { injectionMode: "all", presenceLookbackMessages: 15 },
        characters: [
          { characterId: "card-kai", name: "Kai" },
          { characterId: "card-mira", name: "Mira" },
          { characterId: "card-ren", name: "Ren" },
          { characterId: "card-tess", name: "Tess" },
        ],
        relationships: [
          line("card-kai", "card-mira", "Old rivals", "Kai and Mira compete for every contract"),
          line("card-ren", "card-tess", "Sworn allies", "Ren and Tess guard each other's backs"),
        ],
        persona: { id: "persona-sol", name: "Sol" },
        showPersona: true,
        personaPerceptions: [
          perception("card-kai", "Wary", "Kai keeps Sol at arm's length"),
          perception("card-tess", "Trusts Sol", "Tess trusts Sol with her secrets"),
        ],
        processing: false,
        completedRevision: 0,
      },
    });
  });
  await page.goto("http://tracker.test/");
  await page.addScriptTag({ content: client });
  await page.evaluate((name) => {
    const element = document.createElement(name) as HTMLElement & { capabilityProps: unknown };
    element.setAttribute("view", "tracker");
    element.capabilityProps = { chatId: "chat-web" };
    document.querySelector("main")!.append(element);
  }, tag);
  const pairA = page.locator("[data-editor-character-a]");
  const pairB = page.locator("[data-editor-character-b]");
  const pairLabel = page.locator("[data-editor-label]");
  const personaCharacter = page.locator("[data-persona-character]");
  const allies = page.getByRole("button", { name: "Ren and Tess: Sworn allies", exact: true });
  const rivals = page.getByRole("button", { name: "Kai and Mira: Old rivals", exact: true });
  const tessView = page.getByRole("button", { name: "Tess's perception of Sol: Trusts Sol", exact: true });
  const kaiView = page.getByRole("button", { name: "Kai's perception of Sol: Wary", exact: true });
  await expect(pairA).toHaveValue("card-kai");
  await expect(personaCharacter).toHaveValue("card-kai");

  await allies.click();
  await expect(pairA).toHaveValue("card-ren");
  await expect(pairB).toHaveValue("card-tess");
  await expect(pairLabel).toHaveValue("Sworn allies");
  await expect(page.locator("[data-editor-description]")).toHaveValue("Ren and Tess guard each other's backs");
  await expect(allies).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-line-group="card-ren--card-tess"]')).toHaveClass(/line-selected/u);
  await expect(allies).toBeFocused();

  await tessView.focus();
  await page.keyboard.press("Enter");
  await expect(personaCharacter).toHaveValue("card-tess");
  await expect(page.locator("[data-persona-label]")).toHaveValue("Trusts Sol");
  await expect(page.locator("[data-persona-description]")).toHaveValue("Tess trusts Sol with her secrets");
  await expect(tessView).toHaveAttribute("aria-pressed", "true");
  await expect(allies).toHaveAttribute("aria-pressed", "false");
  await expect(tessView).toBeFocused();

  // An edited editor keeps its changes until the same line is selected a second time.
  await pairLabel.fill("Uneasy allies");
  await rivals.focus();
  await page.keyboard.press(" ");
  await expect(page.getByRole("status").filter({ hasText: "You have unsaved changes here." })).toBeVisible();
  await expect(pairA).toHaveValue("card-ren");
  await expect(pairLabel).toHaveValue("Uneasy allies");
  await rivals.click();
  await expect(pairA).toHaveValue("card-kai");
  await expect(pairLabel).toHaveValue("Old rivals");
  await expect(page.getByText("You have unsaved changes here.")).toHaveCount(0);

  // A draft in the other editor is kept too, and its note is scrolled into view.
  await pairLabel.fill("Rivals no more");
  await kaiView.click();
  await expect(page.getByRole("status").filter({ hasText: "You have unsaved changes here." })).toBeInViewport();
  await expect(pairLabel).toHaveValue("Rivals no more");
  await expect(personaCharacter).toHaveValue("card-tess");
  await kaiView.click();
  await expect(personaCharacter).toHaveValue("card-kai");
  await expect(pairLabel).toHaveValue("Old rivals");

  if (info.project.use.hasTouch) {
    await kaiView.tap();
    await expect(personaCharacter).toHaveValue("card-kai");
    await expect(page.locator('[data-line-group="persona--card-kai--persona-sol"]')).toHaveClass(
      /line-label-active.*line-selected|line-selected.*line-label-active/u,
    );
  }
  expect(writes).toEqual([]);
});
