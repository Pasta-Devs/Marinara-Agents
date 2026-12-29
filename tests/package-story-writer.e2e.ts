import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to a compatible Engine checkout");
const appVersion = JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")).version;

const OPENING = "It was a dark and stormy night.";
const PARAGRAPH =
  "The rain came sideways off the river and found every gap in Vimes's coat. He walked anyway, because walking was " +
  "the job, and because the city had a way of telling you things if you let your boots listen. Somewhere a gutter " +
  "sang *off key*, and somewhere further off a bell decided it was midnight, then thought better of it.";
// Long enough to fill several pages of the book on any screen.
const CHAPTER = [
  " Thunder rolled over the rooftops.",
  ...Array.from({ length: 14 }, () => PARAGRAPH),
  "***",
  "**Morning came** at last, grey and grudging.",
].join("\n\n");

function sseBody(content: string) {
  const pieces: string[] = [];
  for (let index = 0; index < content.length; index += 48) pieces.push(content.slice(index, index + 48));
  return [
    { type: "raw_started", data: { runId: "e2e" } },
    ...pieces.map((data) => ({ type: "token", data })),
    { type: "result", data: { content } },
    { type: "done", data: "" },
  ]
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join("");
}

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Everything shown in the action bar lies inside it without spilling over, and the bar inside Story Writer. */
function actionBarFits(bar: Locator) {
  return bar.evaluate((element) => {
    const inside = (inner: DOMRect, outer: DOMRect) =>
      inner.left >= outer.left - 0.5 &&
      inner.right <= outer.right + 0.5 &&
      inner.top >= outer.top - 0.5 &&
      inner.bottom <= outer.bottom + 0.5;
    const box = element.getBoundingClientRect();
    const shown = [...element.children].filter((child) => child.getClientRects().length > 0);
    return (
      inside(box, element.closest(".sw-root")!.getBoundingClientRect()) &&
      shown.every((child) => inside(child.getBoundingClientRect(), box) && child.scrollWidth <= child.clientWidth + 1)
    );
  });
}

async function engineRequest(
  request: APIRequestContext,
  baseURL: string,
  method: "GET" | "POST" | "PATCH",
  path: string,
  data?: unknown,
) {
  const response = await request.fetch(`${baseURL}/api${path}`, {
    method,
    data,
    headers: { "x-marinara-csrf": "1", origin: new URL(baseURL).origin },
  });
  expect(response.ok(), `${method} ${path} → ${response.status()} ${await response.text()}`).toBe(true);
  return response.json();
}

/** `engineUi`: more of the Engine's saved UI settings, such as its media prompt review. */
async function openStoryWriter(page: Page, engineUi: Record<string, unknown> = {}) {
  await page.route("**/api/app-settings/ui", (route) =>
    route.fulfill({ json: route.request().method() === "GET" ? { value: null } : { success: true } }),
  );
  await page.addInitScript(
    ({ version, settings }) => {
      localStorage.removeItem("marinara-active-chat-id");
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
            ...settings,
          },
          version: 65,
        }),
      );
    },
    { version: appVersion, settings: engineUi },
  );
  await page.goto("/");
  await page.getByRole("tab", { name: "Open Story Writer" }).click();
  const root = page.locator("marinara-capability-story-writer .sw-root");
  await expect(root).toBeVisible();
  return root;
}

/** A text connection the stream never reaches: each test answers /generate/raw itself. */
async function e2eConnection(request: APIRequestContext, base: string): Promise<{ id: string; name: string }> {
  const connections: Array<{ id: string; name: string }> = await engineRequest(request, base, "GET", "/connections");
  return (
    connections.find((row) => row.name === "Story Writer E2E") ??
    (await engineRequest(request, base, "POST", "/connections", {
      name: "Story Writer E2E",
      provider: "openai",
      baseUrl: "http://127.0.0.1:9/v1",
      apiKey: "story-writer-e2e-key",
      model: "e2e-model",
      isDefault: true,
    }))
  );
}

test("Story Writer writes, edits, turns pages, keeps stories and returns from the connection editor", async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  test.setTimeout(150_000);
  const base = baseURL!;
  const mobile = testInfo.project.name.includes("mobile");

  const connection = await e2eConnection(request, base);
  await engineRequest(request, base, "PATCH", "/story-writer/preferences", {
    theme: "book",
    colorMode: "light",
    sidebarSide: "left",
    noteSide: "right",
    streaming: true,
    pageAnimation: true,
    // One document per server run: a retry must not find the quick reply an earlier attempt saved.
    showQuickReplies: true,
    quickReplies: [],
  });
  // Each run starts on a fresh story, so earlier runs' stories never decide what opens.
  const fresh = await engineRequest(request, base, "POST", "/story-writer/stories", {
    settings: { title: "The Long Walk Home" },
  });
  await engineRequest(request, base, "PATCH", "/story-writer/preferences", { lastStoryId: fresh.story.id });

  const generations: Array<Record<string, unknown>> = [];
  const peeks: Array<Record<string, unknown>> = [];
  // Set to hold the mocked reply back, so a step can look at the page while the chapter is being written.
  let hold: Promise<void> | null = null;
  // What the mocked model writes next.
  let reply = CHAPTER;
  await page.route("**/api/generate/raw", async (route) => {
    const requestBody = route.request().postDataJSON();
    if (requestBody.returnPrompt === true) {
      // The Engine answers returnPrompt with the final messages and parameters, before any provider call.
      peeks.push(requestBody);
      await route.fulfill({
        json: {
          prompt: { messages: requestBody.messages },
          parameters: { provider: "openai", model: "e2e-model", maxTokens: requestBody.parameters.maxTokens },
        },
      });
      return;
    }
    generations.push(requestBody);
    await hold;
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sseBody(reply) });
  });

  const root = await openStoryWriter(page);
  await expect(root).toHaveAttribute("data-sw-theme", "book");
  await expect(root.locator(".sw-reader")).toHaveAttribute("data-pps", mobile ? "1" : "2");
  await expect(root.locator(".sw-title-text")).toContainText("The Long Walk Home");
  await page.screenshot({ path: testInfo.outputPath("01-empty-book.png") });

  // Click the empty page and start the story yourself. The first create and the first save fail as a dropped
  // connection would: the text must still reach the server, not vanish with the failed request.
  const failedOnce = new Set<string>();
  await page.route("**/api/story-writer/stories/*/chapters**", async (route) => {
    const method = route.request().method();
    if ((method === "POST" || method === "PATCH") && !failedOnce.has(method)) {
      failedOnce.add(method);
      await route.fulfill({ status: 503, json: { error: "Service unavailable" } });
      return;
    }
    await route.continue();
  });
  if (mobile) await root.getByRole("button", { name: "Start writing" }).click();
  const ghost = root.locator(".sw-block--ghost .sw-body");
  await ghost.click();
  const storyChapters = async () =>
    (await engineRequest(request, base, "GET", `/story-writer/stories/${fresh.story.id}`)).chapters;
  const firstHalf = "It was a dark";
  await page.keyboard.type(firstHalf);
  await expect
    .poll(storyChapters, { timeout: 30_000 })
    .toEqual([expect.objectContaining({ status: "draft", text: firstHalf })]);
  await page.keyboard.type(OPENING.slice(firstHalf.length));
  await expect
    .poll(storyChapters, { timeout: 30_000 })
    .toEqual([expect.objectContaining({ status: "draft", text: OPENING })]);
  expect([...failedOnce].sort()).toEqual(["PATCH", "POST"]);
  await page.unroute("**/api/story-writer/stories/*/chapters**");

  // The author's note, at depth 0, goes right before the continue message.
  await root.getByRole("button", { name: /^Open the author's note/ }).click();
  await root.getByLabel("Instructions for the next chapter").fill("Make it rain.");
  await expect(root.locator(".sw-note-depth input")).toHaveValue("0");
  await page.waitForTimeout(700);
  await page.screenshot({ path: testInfo.outputPath("02-note-open.png") });
  await page.keyboard.press("Escape");

  // Peek at the prompt shows what Write is about to send, as the Engine would send it, and writes nothing.
  await root.getByRole("button", { name: "Show story settings" }).click();
  const tools = root.getByRole("button", { name: /^Author tools/ });
  await tools.click();
  const peekButton = root.getByRole("button", { name: "Peek at the prompt" });
  await peekButton.click();
  const peek = root.getByRole("dialog", { name: "Peek at the prompt" });
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("What Write would send to continue chapter 1.");
  const meta = peek.locator(".sw-peek-meta");
  await expect(meta).toContainText("e2e-model");
  await expect(meta).toContainText((peeks[0]!.parameters as { maxTokens: number }).maxTokens.toLocaleString("en-US"));
  const peeked = peek.locator(".sw-peek-message");
  await expect(peeked).toHaveCount(5);
  // The long system message starts folded; the short ones are open.
  await expect(peeked.first()).not.toHaveAttribute("open");
  await expect(peeked.first().locator(".sw-peek-text")).toHaveCount(0);
  await peeked.first().locator("summary").click();
  await expect(peeked.first().locator(".sw-peek-text")).toContainText("You are an excellent writer for the user.");
  await expect(peeked.nth(3)).toHaveAttribute("open", "");
  await expect(peeked.nth(3)).toContainText("Make it rain.");
  await page.screenshot({ path: testInfo.outputPath("02a-peek.png") });
  await page.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await expect(peekButton).toBeFocused();
  await tools.click();
  await root.getByRole("button", { name: "Hide story settings" }).click();
  expect(peeks).toHaveLength(1);
  expect(generations).toHaveLength(0);
  await expect.poll(storyChapters).toEqual([expect.objectContaining({ status: "draft", text: OPENING })]);

  const write = root.getByRole("button", { name: "Continue chapter 1" });
  await expect(write).toBeEnabled();
  // Nothing has been generated yet, so there is nothing to redo.
  const redo = root.getByRole("button", { name: "Redo the latest generation" });
  await expect(redo).toHaveCount(0);
  await write.click();
  await expect(root.getByRole("button", { name: "Write next chapter" })).toBeEnabled({ timeout: 30_000 });
  expect(generations).toHaveLength(1);
  const body = generations[0]!;
  expect(body.connectionId).toBe(connection.id);
  expect(body.streaming).toBe(true);
  const messages = body.messages as Array<{ role: string; content: string }>;
  expect(messages[0]!.role).toBe("system");
  expect(messages[0]!.content).toContain("You are an excellent writer for the user.");
  expect(messages[0]!.content).toContain("Never use these words or phrases: ozone, jaws working, Elara");
  expect(messages[0]!.content).not.toContain("Make it rain.");
  expect(messages.slice(-3)).toEqual([
    { role: "assistant", content: OPENING },
    { role: "user", content: "Make it rain." },
    { role: "user", content: "Continue." },
  ]);
  // The peek asked for exactly this, with returnPrompt in place of a stream.
  expect(peeks[0]).toEqual({
    connectionId: connection.id,
    messages: body.messages,
    parameters: body.parameters,
    returnPrompt: true,
  });

  const saved = await engineRequest(request, base, "GET", `/story-writer/stories/${fresh.story.id}`);
  expect(saved.chapters).toHaveLength(1);
  expect(saved.chapters[0].status).toBe("complete");
  expect(saved.chapters[0].text.startsWith(`${OPENING} Thunder rolled over the rooftops.`)).toBe(true);
  await expect(root.locator(".sw-body").first()).toContainText("Morning came");

  // Redo takes back only what Continue wrote, after asking, and asks the model for the same thing again (#2375).
  await expect(redo).toBeVisible();
  expect(await actionBarFits(root.locator(".sw-actionbar"))).toBe(true);
  // A full-size tap target on a phone too: there the word count makes room for it.
  expect((await redo.boundingBox())!.width).toBeGreaterThanOrEqual(43.5);
  reply = CHAPTER.replace("Thunder rolled over the rooftops.", "Lightning split the sky.");
  await redo.click();
  await expect(
    page.getByText("Story Writer removes what it last wrote in chapter 1 and writes it again."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => generations.length).toBe(2);
  await expect(root.getByRole("button", { name: "Write next chapter" })).toBeEnabled({ timeout: 30_000 });
  // The chapter was back at the author's opening when the request was made.
  expect(generations[1]!.messages).toEqual(generations[0]!.messages);
  const redone = (await storyChapters()) as Array<{ text: string; status: string }>;
  expect(redone).toHaveLength(1);
  expect(redone[0]!.text.startsWith(`${OPENING} Lightning split the sky.`)).toBe(true);
  expect(redone[0]!.text).not.toContain("Thunder rolled");
  expect(redone[0]!.status).toBe("complete");
  await expect(root.locator(".sw-body").first()).toContainText("Lightning split the sky.");
  reply = CHAPTER;
  // Any edit to that chapter withdraws Redo, so it never throws away the author's own writing.
  await expect(redo).toBeVisible();
  await root
    .locator(".sw-block--chapter .sw-body")
    .first()
    .evaluate((body) => {
      body.focus();
      const range = document.createRange();
      range.selectNodeContents(body.lastElementChild!);
      range.collapse(false);
      const selection = document.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
  await page.keyboard.type(" Fin.");
  await expect(redo).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => ((await storyChapters()) as Array<{ text: string }>)[0]!.text)
    .toMatch(/grudging\.\s+Fin\.$/);

  // The chapter fills several pages; the arrows turn them.
  const indicator = root.locator(".sw-indicator");
  await expect(indicator).toContainText(/Page \d+ of \d+/);
  const total = Number(/of (\d+)/.exec((await indicator.textContent()) ?? "")?.[1]);
  expect(total).toBeGreaterThanOrEqual(mobile ? 3 : 2);
  // A loaded machine can finish the mocked stream before the pages are laid out, leaving the reader on page 1.
  const next = root.getByRole("button", { name: "Next page" });
  const before = await indicator.textContent();
  await ((await next.isEnabled()) ? next : root.getByRole("button", { name: "Previous page" })).click();
  await expect(indicator).not.toHaveText(before ?? "");
  await page.waitForTimeout(800);
  await page.screenshot({ path: testInfo.outputPath("03-book-written.png") });

  // A click on the peek's text keeps the keys in the dialog: they scroll the prompt, the book behind it keeps its
  // page, and Escape still closes it.
  await root.getByRole("button", { name: "Show story settings" }).click();
  await tools.click();
  await peekButton.click();
  await expect(peek.locator(".sw-peek-message")).not.toHaveCount(0);
  // aria-modal: Tab and Shift+Tab go round inside the dialog, never out to the Engine's tabs (where Escape would no
  // longer close it).
  const closePrompt = peek.getByRole("button", { name: "Close the prompt", exact: true });
  await closePrompt.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(peek.locator("summary").last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closePrompt).toBeFocused();
  const folded = peek.locator(".sw-peek-message:not([open]) summary");
  while (await folded.count()) await folded.first().click();
  const onPage = await indicator.textContent();
  await peek.locator(".sw-peek-text").first().click();
  await page.keyboard.press("PageDown");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => peek.locator(".sw-peek-body").evaluate((body) => body.scrollTop)).toBeGreaterThan(0);
  await expect(indicator).toHaveText(onPage ?? "");
  await page.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await tools.click();
  await root.getByRole("button", { name: "Hide story settings" }).click();

  // The chapter bar sits above the book, outside the reader, clear of the sticky note.
  const chapterBar = root.getByRole("navigation", { name: "Chapters" });
  await expect(chapterBar).toBeVisible();
  await expect(root.locator(".sw-reader").getByRole("navigation", { name: "Chapters" })).toHaveCount(0);
  await expect(root.locator(".sw-reader-footer")).toHaveCount(0);
  const barBox = (await chapterBar.boundingBox())!;
  const bookTop = (await root.locator(".sw-book").boundingBox())!.y;
  const noteBox = (await root.locator(".sw-note-collapsed").boundingBox())!;
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(bookTop);
  expect(overlaps(barBox, noteBox)).toBe(false);
  // On a phone it moves to the side away from the note (on the right here).
  if (mobile) expect(barBox.x + barBox.width).toBeLessThan(noteBox.x);

  // Hiding the author's note gives its band to the book; Appearance shows it again.
  const wide = (await root.boundingBox())!.width >= 1100;
  const slotHeight = async () => (await root.locator(".sw-reader-slot").boundingBox())!.height;
  const withNote = await slotHeight();
  await root.getByRole("button", { name: /^Open the author's note/ }).click();
  // From the keyboard: the note unmounts with its hide button, and focus moves to the action bar (#2364).
  await root.getByRole("button", { name: "Hide the author's note" }).focus();
  await page.keyboard.press("Enter");
  await expect(root.locator(".sw-note-anchor")).toHaveCount(0);
  // The action bar's toolbar, never one of its buttons: the next Enter must not write or stop a chapter.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.classList.contains("sw-actionbar") ?? false))
    .toBe(true);
  await expect(root).toHaveAttribute("data-sw-note-shown", "false");
  await expect
    .poll(async () => (await engineRequest(request, base, "GET", "/story-writer/preferences")).showAuthorNote)
    .toBe(false);
  // A wide screen reserves no band for the note: it sits beside the book.
  if (wide) expect(await slotHeight()).toBe(withNote);
  else await expect.poll(slotHeight).toBeGreaterThan(withNote);
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("03-book-note-hidden.png") });
  await root.getByRole("button", { name: "Show story settings" }).click();
  const appearance = root.getByRole("button", { name: "Appearance" });
  await appearance.click();
  await root.getByRole("button", { name: /^Show the author's note/ }).click();
  await appearance.click();
  await root.getByRole("button", { name: "Hide story settings" }).click();
  await expect(root.locator(".sw-note-collapsed")).toBeVisible();
  await expect.poll(slotHeight).toBe(withNote);

  // Quick replies: no bar until there is one to show.
  await expect(root.locator(".sw-quickbar")).toHaveCount(0);
  const slotBefore = (await root.locator(".sw-reader-slot").boundingBox())!;
  await root.getByRole("button", { name: "Show story settings" }).click();
  await root.getByRole("button", { name: /^Quick replies/ }).click();
  await root.getByLabel("Button label (optional)").fill("Pour");
  await root.getByLabel("Instruction", { exact: true }).fill("Make it pour.");
  await root.getByRole("button", { name: "Add quick reply" }).click();
  // Clearing an instruction to retype it keeps the reply.
  const instruction = root.getByLabel("Instruction of quick reply 1");
  await expect(instruction).toHaveValue("Make it pour.");
  await instruction.fill("");
  await instruction.pressSequentially("Make it pour.");
  await expect(root.locator(".sw-quick-item")).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath("03a-quick-replies-editor.png") });
  await expect
    .poll(async () => (await engineRequest(request, base, "GET", "/story-writer/preferences")).quickReplies)
    .toEqual([expect.objectContaining({ label: "Pour", text: "Make it pour." })]);
  // The quick reply's chapter then clears the note, which Redo has to put back.
  await tools.click();
  const clearNote = root.getByRole("button", { name: /^Clear after the next chapter/ });
  await clearNote.click();
  await expect(clearNote).toHaveAttribute("aria-pressed", "true");
  await tools.click();
  await root.getByRole("button", { name: "Hide story settings" }).click();

  const quickBar = root.getByRole("toolbar", { name: "Quick replies" });
  await expect(quickBar).toBeVisible();
  const quickBox = (await quickBar.boundingBox())!;
  const actionBox = (await root.locator(".sw-actionbar").boundingBox())!;
  await expect.poll(async () => overlaps(quickBox, (await root.locator(".sw-book").boundingBox())!)).toBe(false);
  expect(overlaps(quickBox, actionBox)).toBe(false);
  const slotAfter = (await root.locator(".sw-reader-slot").boundingBox())!;
  if (wide) {
    // Beside the actions: the book keeps its height.
    expect(Math.abs(quickBox.y + quickBox.height / 2 - (actionBox.y + actionBox.height / 2))).toBeLessThanOrEqual(1);
    expect(slotAfter.height).toBe(slotBefore.height);
  } else {
    // Above the actions: the book gives up exactly the bar and its gap.
    expect(quickBox.y + quickBox.height).toBeLessThanOrEqual(actionBox.y);
    expect(slotBefore.height - slotAfter.height).toBeCloseTo(quickBox.height + 6, 0);
  }
  if (!mobile) {
    // The row shows no scrollbar, so an ordinary mouse wheel scrolls it sideways when it overflows.
    const row = quickBar.locator(".sw-quickbar-list");
    await row.evaluate((element) => {
      element.style.maxWidth = "40px";
    });
    await row.hover();
    await page.mouse.wheel(0, 120);
    await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    // A wheel that counts lines, as Firefox's does (deltaMode 1, three lines a notch), moves it as far.
    const lines = await row.evaluate((element) => {
      element.scrollLeft = 0;
      element.dispatchEvent(new WheelEvent("wheel", { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true }));
      return { moved: element.scrollLeft, room: element.scrollWidth - element.clientWidth };
    });
    // Three lines are ~48px, not 3: the row moves as far as it can go, up to that (#2160).
    expect(lines.room).toBeGreaterThan(10);
    expect(lines.moved).toBeGreaterThanOrEqual(Math.min(40, lines.room));
    await row.evaluate((element) => {
      element.style.maxWidth = "";
    });
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("03b-quick-replies.png") });

  // A quick reply writes the next chapter with its instruction in place of the continue message, after the note.
  let release = () => {};
  hold = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  const pour = quickBar.getByRole("button", { name: "Pour" });
  await pour.click();
  // The third request: Continue and Redo came first.
  await expect.poll(() => generations.length).toBe(3);
  // Mid-run the chips wait, and the bar stays put so the book does not re-paginate.
  await expect(pour).toBeDisabled();
  await expect(quickBar).toBeVisible();
  release();
  hold = null;
  const writeNext = root.getByRole("button", { name: "Write next chapter" });
  await expect(writeNext).toBeEnabled({ timeout: 30_000 });
  expect((generations[2]!.messages as unknown[]).slice(-2)).toEqual([
    { role: "user", content: "Make it rain." },
    { role: "user", content: "Make it pour." },
  ]);
  const requests = async () => (await storyChapters()).map((chapter: { request: string }) => chapter.request);
  expect(await requests()).toEqual(["", "Make it pour."]);
  const poured = await engineRequest(request, base, "GET", `/story-writer/stories/${fresh.story.id}`);
  expect(poured.story.settings.continueMessage).toBe("Continue.");
  await expect(root.getByRole("button", { name: "Open the author's note", exact: true })).toBeVisible();

  // Redo after a new chapter writes that chapter again in its place, with the quick reply it was written from and
  // the note that chapter cleared, shown on the note again. The bar still fits, now with a four-digit word count.
  expect(await actionBarFits(root.locator(".sw-actionbar"))).toBe(true);
  await redo.click();
  await expect(
    page.getByText("Story Writer removes what it last wrote in chapter 2 and writes it again."),
  ).toBeVisible();
  hold = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => generations.length).toBe(4);
  await expect(root.getByRole("button", { name: "Open the author's note: Make it rain." })).toBeVisible();
  release();
  hold = null;
  await expect(writeNext).toBeEnabled({ timeout: 30_000 });
  expect(generations[3]!.messages).toEqual(generations[2]!.messages);
  expect(await requests()).toEqual(["", "Make it pour."]);
  expect((await storyChapters())[1].id).not.toBe(poured.chapters[1].id);

  // Rewriting that chapter asks for the same thing again.
  await root.getByRole("button", { name: "Rewrite the last chapter" }).click();
  await page.getByRole("button", { name: "Rewrite", exact: true }).click();
  await expect.poll(() => generations.length).toBe(5);
  await expect(writeNext).toBeEnabled({ timeout: 30_000 });
  expect((generations[4]!.messages as unknown[]).at(-1)).toEqual({ role: "user", content: "Make it pour." });
  expect(await requests()).toEqual(["", "Make it pour."]);

  // "Edit quick replies" opens the section; "Show quick replies" hides the bar and gives the room back.
  await quickBar.getByRole("button", { name: "Edit quick replies" }).click();
  const showQuick = root.getByRole("button", { name: /^Show quick replies/ });
  await expect(showQuick).toBeInViewport();
  await showQuick.click();
  await expect(root.locator(".sw-quickbar")).toHaveCount(0);
  await expect.poll(async () => (await root.locator(".sw-reader-slot").boundingBox())!.height).toBe(slotBefore.height);
  await showQuick.click();
  await expect(quickBar).toBeVisible();
  await root.getByRole("button", { name: "Hide story settings" }).click();

  // Appearance: dark book, then the e-book, from the sidebar.
  await root.getByRole("button", { name: "Show story settings" }).click();
  await root.getByRole("button", { name: "Appearance" }).click();
  await root.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(root).toHaveAttribute("data-sw-mode", "dark");
  await page.screenshot({ path: testInfo.outputPath("04-sidebar-dark.png") });
  await root.getByRole("button", { name: "Hide story settings" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("05-book-dark.png") });
  await root.getByRole("button", { name: "Show story settings" }).click();
  await root.getByRole("button", { name: "E-book", exact: true }).click();
  await expect(root).toHaveAttribute("data-sw-theme", "ebook");
  await root.getByRole("button", { name: "Hide story settings" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("06-ebook-dark.png") });
  await root.getByRole("button", { name: "Show story settings" }).click();
  await root.getByRole("button", { name: "Light", exact: true }).click();
  await root.getByRole("button", { name: "Book", exact: true }).click();
  await root.getByRole("button", { name: "Hide story settings" }).click();

  // Document: no pages, the chapters one under another in a column that scrolls down, so a selection runs on past
  // where a page used to end (#2356).
  await root.getByRole("button", { name: "Show story settings" }).click();
  const pageTurn = root.getByRole("button", { name: /^Page-turn animation/ });
  await expect(pageTurn).toBeVisible();
  await root.getByRole("button", { name: "Document", exact: true }).click();
  await expect(root).toHaveAttribute("data-sw-theme", "document");
  await expect(pageTurn).toHaveCount(0);
  await expect
    .poll(async () => (await engineRequest(request, base, "GET", "/story-writer/preferences")).theme)
    .toBe("document");
  await root.getByRole("button", { name: "Hide story settings" }).click();
  const documentView = root.locator(".sw-document");
  await expect(documentView).toBeVisible();
  await expect(root.locator(".sw-page, .sw-viewport, .sw-columns, .sw-nav-arrow, .sw-page-number")).toHaveCount(0);
  // The shown note sits beside the column or above it, never over the text or the scrollbar.
  await expect
    .poll(async () =>
      overlaps((await root.locator(".sw-note-collapsed").boundingBox())!, (await documentView.boundingBox())!),
    )
    .toBe(false);
  const scroll = () =>
    documentView.evaluate((element) => ({
      top: element.scrollTop,
      height: element.scrollHeight,
      view: element.clientHeight,
    }));
  // Where a block's top and bottom are, measured from the top of the visible document.
  const blockSpan = (index: number) =>
    root
      .locator(".sw-block--chapter")
      .nth(index)
      .evaluate((block) => {
        const box = block.getBoundingClientRect();
        const view = block.closest(".sw-document")!.getBoundingClientRect();
        return { top: box.top - view.top, bottom: box.bottom - view.top };
      });
  // The story opens at the end of its last chapter.
  await expect(indicator).toContainText("Chapter 2 of 2");
  const opened = await scroll();
  expect(opened.height).toBeGreaterThan(opened.view * 3);
  const lastEnd = (await blockSpan(1)).bottom;
  expect(lastEnd).toBeGreaterThan(0);
  expect(lastEnd).toBeLessThanOrEqual(opened.view);
  await page.screenshot({ path: testInfo.outputPath("06a-document.png") });

  // It scrolls up and down: a swipe on a phone, the wheel on a desktop.
  const viewBox = (await documentView.boundingBox())!;
  if (mobile) {
    // A finger dragged down the text, one touch point at a time. Input.synthesizeScrollGesture's touch swipe scrolls
    // nothing in Chromium on Linux, where it arrives as a tap (touchstart, then touchend, with no touchmove).
    const cdp = await page.context().newCDPSession(page);
    const x = viewBox.x + viewBox.width / 2;
    const y = viewBox.y + viewBox.height / 4;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 10; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + step * 40 }] });
    }
    // The finger stops before it lifts, so Chromium does not fling on past the later jumps to a chapter.
    await page.waitForTimeout(150);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 400 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await documentView.hover();
    await page.mouse.wheel(0, -800);
  }
  await expect.poll(async () => (await scroll()).top).toBeLessThan(opened.top - 200);

  // Author tools → Chapters jumps to a chapter's heading.
  await root.getByRole("button", { name: "Show story settings" }).click();
  await tools.click();
  await root.getByRole("button", { name: /^Go to chapter 1:/ }).click();
  // On a phone the drawer closes itself.
  if (!mobile) await root.getByRole("button", { name: "Hide story settings" }).click();
  await expect.poll(async () => Math.abs((await blockSpan(0)).top)).toBeLessThan(1);
  await expect(root.locator(".sw-block--chapter .sw-chapter-head").first()).toBeInViewport();
  await expect(indicator).toContainText("Chapter 1 of 2");

  // A selection from the start of chapter 1 runs on down the column, which scrolls with it, past a whole screen.
  const firstBody = root.locator(".sw-block--chapter .sw-body").first();
  await firstBody.evaluate((body) => {
    body.focus();
    const range = document.createRange();
    range.setStart(body.firstElementChild!, 0);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  const beforeSelecting = (await scroll()).top;
  for (let line = 0; line < 60; line += 1) await page.keyboard.press("Shift+ArrowDown");
  const selected = await page.evaluate(() => {
    const selection = document.getSelection()!;
    return { text: selection.toString(), height: selection.getRangeAt(0).getBoundingClientRect().height };
  });
  expect(selected.text.startsWith(OPENING)).toBe(true);
  expect(selected.height).toBeGreaterThan(opened.view);
  expect((await scroll()).top).toBeGreaterThan(beforeSelecting + opened.view / 2);
  await page.screenshot({ path: testInfo.outputPath("06b-document-selection.png") });

  // When the on-screen keyboard opens, the Engine's hook would show this long chapter from its top, far from the
  // caret. Here the document stays where it is.
  await page.evaluate(() => document.getSelection()!.collapseToEnd());
  const typingAt = (await scroll()).top;
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("marinara:chat-visual-viewport-change", {
        detail: { height: 400, offsetTop: 0, keyboardOpen: true },
      }),
    ),
  );
  await page.waitForTimeout(300);
  expect(Math.abs((await scroll()).top - typingAt)).toBeLessThanOrEqual(2);
  await page.keyboard.press("Escape");
  // Escape leaves the chapter for the document itself, whose keys then scroll it (not the page, which can't).
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.classList.contains("sw-document") ?? false))
    .toBe(true);
  const escapedAt = (await scroll()).top;
  await page.keyboard.press("Home");
  await expect.poll(async () => (await scroll()).top).toBe(0);
  await page.keyboard.press("PageDown");
  await expect.poll(async () => (await scroll()).top).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await documentView.evaluate((element, top) => element.scrollTo({ top, behavior: "instant" }), escapedAt);
  await expect.poll(async () => Math.abs((await scroll()).top - escapedAt)).toBeLessThanOrEqual(1);

  // The chapter bar moves between chapter headings.
  await chapterBar.getByRole("button", { name: "Next chapter" }).click();
  await expect(indicator).toContainText("Chapter 2 of 2");
  await expect.poll(async () => Math.abs((await blockSpan(1)).top)).toBeLessThan(1);
  await chapterBar.getByRole("button", { name: "Previous chapter" }).click();
  await expect(indicator).toContainText("Chapter 1 of 2");
  await expect.poll(async () => Math.abs((await blockSpan(0)).top)).toBeLessThan(1);

  // A click on the bar's label is not a click in the margin: no caret, no scroll.
  const atChapterOne = (await scroll()).top;
  await indicator.click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => !!document.activeElement?.closest(".sw-document"))).toBe(false);
  expect((await scroll()).top).toBe(atChapterOne);

  // At either end, the button that has nowhere to go is off, and the label says where the reader is.
  const previousChapter = chapterBar.getByRole("button", { name: "Previous chapter" });
  const nextChapter = chapterBar.getByRole("button", { name: "Next chapter" });
  await previousChapter.click();
  await expect(indicator).toContainText("Title page");
  await expect(previousChapter).toBeDisabled();
  await expect(nextChapter).toBeEnabled();
  // From the very top too, the first Next goes to Chapter 1, not to the title block below the column's padding.
  await documentView.evaluate((element) => element.scrollTo({ top: 0 }));
  await expect.poll(async () => (await scroll()).top).toBe(0);
  await nextChapter.click();
  await expect(indicator).toContainText("Chapter 1 of 2");
  await expect.poll(async () => Math.abs((await blockSpan(0)).top)).toBeLessThan(1);
  await documentView.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await expect(indicator).toContainText("Chapter 3 · Not started yet");
  await expect(nextChapter).toBeDisabled();
  await expect(previousChapter).toBeEnabled();
  await previousChapter.click();
  await expect(indicator).toContainText("Chapter 2 of 2");
  await expect(nextChapter).toBeEnabled();

  // A new chapter is followed down the column as it is written.
  await writeNext.click();
  await expect(writeNext).toBeEnabled({ timeout: 30_000 });
  await expect(indicator).toContainText("Chapter 3 of 3");
  await expect
    .poll(async () => {
      const end = (await blockSpan(2)).bottom;
      return end > 0 && end <= (await scroll()).view;
    })
    .toBe(true);

  await root.getByRole("button", { name: "Show story settings" }).click();
  await tools.click();
  await root.getByRole("button", { name: "Book", exact: true }).click();
  await expect(root).toHaveAttribute("data-sw-theme", "book");
  await expect(pageTurn).toBeVisible();
  await root.getByRole("button", { name: "Hide story settings" }).click();

  // The library: start a new story, then come back to this one.
  await root.getByRole("button", { name: "Your stories" }).click();
  const list = root.getByRole("list", { name: "Your stories" });
  await expect(list).toBeVisible();
  await expect(list).toBeInViewport();
  await page.waitForTimeout(700);
  await page.screenshot({ path: testInfo.outputPath("07-library.png") });

  const downloadPromise = page.waitForEvent("download");
  await root.getByRole("button", { name: "Download the story as Markdown" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.md$/);
  expect(readFileSync((await download.path())!, "utf8")).toContain(OPENING);

  // Redo belongs to the story it was written in, and opening another story forgets it.
  await expect(redo).toBeVisible();
  await root.getByRole("button", { name: "New story" }).click();
  await expect(root.locator(".sw-title-text")).toContainText("Untitled");
  await expect(root.getByRole("button", { name: "Write next chapter" })).toBeVisible();
  await expect(redo).toHaveCount(0);
  await root.getByRole("button", { name: "Your stories" }).click();
  await list.getByRole("button", { name: /The Long Walk Home/ }).click();
  await expect(root.locator(".sw-title-text")).toContainText("The Long Walk Home");
  await expect(root.locator(".sw-body").first()).toContainText(OPENING);
  await expect(redo).toHaveCount(0);

  // Edit connection opens the Engine's editor and comes back to this tab when it closes.
  const show = root.getByRole("button", { name: "Show story settings" });
  if (await show.isVisible()) await show.click();
  const writing = root.getByRole("button", { name: "Writing" });
  if ((await writing.getAttribute("aria-expanded")) !== "true") await writing.click();
  await root.getByRole("button", { name: "Edit connection" }).click();
  await expect
    .poll(() => page.evaluate(() => (globalThis as any).__MARINARA_HOST__.stores.ui.getState().connectionDetailId))
    .toBe(connection.id);
  await page.evaluate(() => (globalThis as any).__MARINARA_HOST__.stores.ui.getState().closeConnectionDetail());
  await expect(page.getByRole("tab", { name: "Open Story Writer" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("marinara-capability-story-writer .sw-root")).toBeVisible();

  if (mobile) {
    // Landscape phones get the two-page spread. iPhones report the camera inset on both sides.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: 59, right: 59, bottom: 21 } });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("marinara-capability-story-writer .sw-reader")).toHaveAttribute("data-pps", "2");
    // The sticky note never covers the upright action bar's Write button.
    const host = page.locator("marinara-capability-story-writer");
    if (await host.locator(".sw-drawer[data-open='true']").count()) {
      await host.getByRole("button", { name: "Hide story settings" }).click();
    }
    // The Engine shell already keeps Home clear of the camera, so a closed drawer leaves only its handle.
    const hostBox = await host.boundingBox();
    await expect
      .poll(async () => {
        const drawer = await host.locator(".sw-drawer").boundingBox();
        return drawer ? Math.round(drawer.x + drawer.width - hostBox!.x) : null;
      })
      .toBeLessThanOrEqual(0);
    await expect
      .poll(() => host.locator(".sw-drawer-panel").evaluate((panel) => getComputedStyle(panel).boxShadow))
      .toBe("none");
    // With Redo shown too, the upright action bar holds every button.
    await host.getByRole("button", { name: "Write next chapter" }).click();
    await expect(host.getByRole("button", { name: "Redo the latest generation" })).toBeVisible({ timeout: 30_000 });
    expect(await actionBarFits(host.locator(".sw-actionbar"))).toBe(true);
    const note = (await host.locator(".sw-note-collapsed").boundingBox())!;
    const writeButton = (await host.locator(".sw-action-primary").boundingBox())!;
    expect(overlaps(note, writeButton)).toBe(false);
    // The chapter bar in the top band and the quick replies at the bottom keep clear of the note, the upright
    // actions and the book.
    const box = async (selector: string) => (await host.locator(selector).boundingBox())!;
    expect(overlaps(await box(".sw-chapterbar"), note)).toBe(false);
    await expect
      .poll(async () => {
        const quick = await box(".sw-quickbar");
        return [note, await box(".sw-actionbar"), await box(".sw-book")].some((other) => overlaps(quick, other));
      })
      .toBe(false);
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath("08-landscape.png") });
    // Short landscape lays the dock out as display: contents. Hiding the note from the keyboard still leaves focus
    // on the toolbar, not on the page or on Write (#2364).
    await host.locator(".sw-note-collapsed").click();
    await host.getByRole("button", { name: "Hide the author's note" }).focus();
    await page.keyboard.press("Enter");
    await expect(host.locator(".sw-note-anchor")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("sw-actionbar") ?? false))
      .toBe(true);
    await host.getByRole("button", { name: "Show story settings" }).click();
    const appearance = host.getByRole("button", { name: "Appearance" });
    if ((await appearance.getAttribute("aria-expanded")) !== "true") await appearance.click();
    await host.getByRole("button", { name: /^Show the author's note/ }).click();
    await host.getByRole("button", { name: "Hide story settings" }).click();
    await expect(host.locator(".sw-note-collapsed")).toBeVisible();

    // In the Document theme the column, which scrolls under the note's corner, starts below that note.
    await host.getByRole("button", { name: "Show story settings" }).click();
    const appearanceSection = host.getByRole("button", { name: "Appearance" });
    if ((await appearanceSection.getAttribute("aria-expanded")) !== "true") await appearanceSection.click();
    await host.getByRole("button", { name: "Document", exact: true }).click();
    await host.getByRole("button", { name: "Hide story settings" }).click();
    await expect(host.locator(".sw-document")).toBeVisible();
    await expect.poll(async () => overlaps(await box(".sw-note-collapsed"), await box(".sw-document"))).toBe(false);
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath("09-landscape-document.png") });
  }
});

test("With Chapter length Off, Generate and a quick reply write into the selected chapter, and Generate on the blank page starts one (#2479, #2567)", async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const base = baseURL!;
  await e2eConnection(request, base);
  await engineRequest(request, base, "PATCH", "/story-writer/preferences", {
    theme: "book",
    streaming: true,
    showAuthorNote: true,
    showQuickReplies: true,
    quickReplies: [{ id: "reply-more-dialogue", label: "More dialogue", text: "More dialogue." }],
  });
  const fresh = await engineRequest(request, base, "POST", "/story-writer/stories", {
    settings: { title: "The Writer Decides", writerDecides: true, chapterTitles: false },
  });
  const storyId = fresh.story.id;
  const chapterPath = `/story-writer/stories/${storyId}/chapters`;
  // Chapter 1 was finished with a chapter length; chapter 2 the author started. Generate changes neither status.
  await engineRequest(request, base, "POST", chapterPath, { text: "Chapter one begins.", status: "complete" });
  await engineRequest(request, base, "POST", chapterPath, { text: "Chapter two begins.", status: "draft" });
  await engineRequest(request, base, "PATCH", "/story-writer/preferences", { lastStoryId: storyId });
  const storyChapters = async () =>
    (
      (await engineRequest(request, base, "GET", `/story-writer/stories/${storyId}`)).chapters as Array<{
        text: string;
        status: string;
      }>
    ).map(({ text, status }) => ({ text, status }));

  const generations: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  let reply = "Rain hammered the bridge.";
  await page.route("**/api/generate/raw", async (route) => {
    generations.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sseBody(reply) });
  });

  const root = await openStoryWriter(page);
  // One Generate button, naming the chapter it continues: the last one, where the story opens.
  const generate = root.getByRole("button", { name: "Generate in chapter 2" });
  await expect(generate).toBeEnabled();
  for (const gone of ["Write next chapter", "Continue chapter 2", "Continue the last chapter"]) {
    await expect(root.getByRole("button", { name: gone })).toHaveCount(0);
  }
  await expect(root.getByRole("button", { name: /^Finish chapter/ })).toHaveCount(0);
  await generate.click();
  await expect.poll(() => generations.length).toBe(1);
  await expect.poll(storyChapters, { timeout: 30_000 }).toEqual([
    { text: "Chapter one begins.", status: "complete" },
    { text: "Chapter two begins. Rain hammered the bridge.", status: "draft" },
  ]);
  await expect(generate).toBeEnabled({ timeout: 30_000 });
  const first = generations[0]!.messages;
  expect(first.at(-2)).toEqual({ role: "assistant", content: "Chapter two begins." });
  expect(first[0]!.content).toContain("Write the next passage of chapter 2, as much as the author asks for");
  expect(first[0]!.content).not.toContain("at about 2,000 words");

  // Back to chapter 1: the button follows the chapter shown, and a quick reply writes into it too.
  const toChapterOne = root.getByRole("button", { name: "Generate in chapter 1" });
  for (let step = 0; step < 3 && !(await toChapterOne.count()); step += 1) {
    await root.getByRole("button", { name: "Previous chapter" }).click();
  }
  await expect(toChapterOne).toBeEnabled();
  reply = "Vimes listened to the river.";
  await root.getByRole("toolbar", { name: "Quick replies" }).getByRole("button", { name: "More dialogue" }).click();
  await expect.poll(() => generations.length).toBe(2);
  await expect.poll(storyChapters, { timeout: 30_000 }).toEqual([
    { text: "Chapter one begins. Vimes listened to the river.", status: "complete" },
    { text: "Chapter two begins. Rain hammered the bridge.", status: "draft" },
  ]);
  const second = generations[1]!.messages;
  expect(second.at(-1)).toEqual({ role: "user", content: "More dialogue." });
  expect(second.at(-2)).toEqual({ role: "assistant", content: "Chapter one begins." });
  // The model reads the story up to the chapter it continues, not the chapters after it.
  expect(second.some((message) => message.content.includes("Rain hammered the bridge."))).toBe(false);
  await page.screenshot({ path: testInfo.outputPath("10-writer-decides.png") });

  // #2567: on the blank page after the last chapter, Generate starts chapter 3 there instead of continuing chapter 2,
  // and the next press continues the chapter it started.
  const nextChapter = root.getByRole("button", { name: "Next chapter" });
  for (let step = 0; step < 4 && (await nextChapter.isEnabled()); step += 1) await nextChapter.click();
  const toChapterThree = root.getByRole("button", { name: "Generate in chapter 3" });
  if (testInfo.project.name.includes("mobile")) {
    // One page at a time: paging onto the blank page is enough.
    await expect(root.locator(".sw-indicator")).toContainText("Chapter 3 · A blank page");
  } else {
    // Two pages: chapter 2 shares the last spread with the blank page, so the author clicks into it.
    await root.locator(".sw-block--ghost .sw-body").click();
  }
  await expect(toChapterThree).toBeEnabled();
  reply = "Morning came grey.";
  await toChapterThree.click();
  await expect.poll(() => generations.length).toBe(3);
  await expect.poll(storyChapters, { timeout: 30_000 }).toEqual([
    { text: "Chapter one begins. Vimes listened to the river.", status: "complete" },
    { text: "Chapter two begins. Rain hammered the bridge.", status: "draft" },
    { text: "Morning came grey.", status: "draft" },
  ]);
  expect(generations[2]!.messages[0]!.content).toContain("You are writing the start of chapter 3.");
  await expect(toChapterThree).toBeEnabled({ timeout: 30_000 });
  reply = "Vimes yawned.";
  await toChapterThree.click();
  await expect.poll(() => generations.length).toBe(4);
  await expect.poll(storyChapters, { timeout: 30_000 }).toEqual([
    { text: "Chapter one begins. Vimes listened to the river.", status: "complete" },
    { text: "Chapter two begins. Rain hammered the bridge.", status: "draft" },
    { text: "Morning came grey. Vimes yawned.", status: "draft" },
  ]);
  await page.screenshot({ path: testInfo.outputPath("11-generate-new-chapter.png") });
});

/** A PNG of `width` × `height` pixels, a soft gradient, as base64: what the fake image backend paints. */
function gradientPng(width: number, height: number): string {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x += 1) {
      raw[row + 1 + x * 3] = 60 + Math.round((140 * x) / width);
      raw[row + 2 + x * 3] = 80 + Math.round((110 * y) / height);
      raw[row + 3 + x * 3] = 150;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

/** Puts the author's selection on a chapter paragraph, as a drag over it would, and waits for Story Writer to see it. */
async function selectParagraph(page: Page, paragraph: Locator) {
  await paragraph.evaluate((element) => {
    // As a click on it would: the reader turns to the selection, and nothing else scrolls.
    (element.closest(".sw-body") as HTMLElement).focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

const PICTURE_PROMPT =
  "A tall watchman in a battered helmet and a thin coat stands on wet cobbles at dawn, grey light over the rooftops.";

test("Illustrate paints a passage with the image connection, beside its paragraph, and keeps it through Continue (#2478)", async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  const base = baseURL!;
  const mobile = testInfo.project.name.includes("mobile");
  // A picture's button losing focus while the pictures are placed again once threw from the chapter's blur handler.
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  // An AUTOMATIC1111 backend on this machine: the Engine paints through it, and nothing leaves the test.
  // With a reference picture the Engine asks AUTOMATIC1111 for img2img, starting from the first one.
  const painted: Array<{
    endpoint: string;
    prompt: string;
    negative_prompt: string;
    width: number;
    height: number;
    init_images?: string[];
  }> = [];
  const picture = gradientPng(448, 576);
  const painter = createServer((incoming, response) => {
    let body = "";
    incoming.on("data", (chunk) => (body += chunk));
    incoming.on("end", () => {
      if (incoming.method === "POST" && /^\/sdapi\/v1\/(?:txt2img|img2img)$/.test(incoming.url ?? "")) {
        painted.push({ ...JSON.parse(body), endpoint: incoming.url });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ images: [picture] }));
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise<void>((resolveListen) => painter.listen(0, "127.0.0.1", resolveListen));
  try {
    const painterUrl = `http://127.0.0.1:${(painter.address() as AddressInfo).port}`;
    await e2eConnection(request, base);
    const connections: Array<{ id: string; name: string }> = await engineRequest(request, base, "GET", "/connections");
    const existing = connections.find((row) => row.name === "Story Writer E2E Painter");
    const imageConnection = existing
      ? await engineRequest(request, base, "PATCH", `/connections/${existing.id}`, { baseUrl: painterUrl })
      : await engineRequest(request, base, "POST", "/connections", {
          name: "Story Writer E2E Painter",
          provider: "image_generation",
          baseUrl: painterUrl,
          apiKey: "",
          model: "automatic1111",
          imageGenerationSource: "automatic1111",
        });
    await engineRequest(request, base, "PATCH", "/story-writer/preferences", {
      theme: "book",
      streaming: true,
      showAuthorNote: true,
      showQuickReplies: false,
    });
    // No image connection yet: Illustrate must send nothing at all.
    const fresh = await engineRequest(request, base, "POST", "/story-writer/stories", {
      settings: { title: "Pictures in the Rain", chapterTitles: false },
    });
    const storyId = fresh.story.id;
    await engineRequest(request, base, "POST", `/story-writer/stories/${storyId}/chapters`, {
      text: CHAPTER.trim(),
      status: "complete",
    });
    await engineRequest(request, base, "PATCH", "/story-writer/preferences", { lastStoryId: storyId });
    const savedChapter = async () =>
      (await engineRequest(request, base, "GET", `/story-writer/stories/${storyId}`)).chapters[0] as {
        text: string;
        illustrations: Array<{ id: string; image: string; url: string; prompt: string; paragraph: number }>;
      };
    const galleryIds = async () =>
      ((await engineRequest(request, base, "GET", "/global-gallery")) as Array<{ id: string }>).map((row) => row.id);

    const generations: Array<{ streaming?: boolean; messages: Array<{ role: string; content: string }> }> = [];
    await page.route("**/api/generate/raw", async (route) => {
      const body = route.request().postDataJSON();
      generations.push(body);
      if (body.streaming === false) {
        await route.fulfill({ json: { content: `<think>Who is in it?</think>\n"${PICTURE_PROMPT}"` } });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: sseBody(" The rain stopped at last."),
      });
    });

    // The Engine's "Expose media prompts before sending" is on: the writer sees the prompt before anything is painted.
    const root = await openStoryWriter(page, { reviewImagePromptsBeforeSend: true });
    const paragraphs = root.locator(".sw-block--chapter .sw-body > p");
    await expect(paragraphs.last()).toContainText("Morning came");
    const illustrate = root.getByRole("button", { name: "Illustrate", exact: true });
    const wordCount = root.locator(".sw-actionbar .sw-wordcount");
    if (mobile) {
      // A phone bar stays as it was for a writer without an image connection: no Illustrate, and the word count.
      await expect(illustrate).toBeHidden();
      await expect(wordCount).toBeVisible();
      await root.getByRole("button", { name: "Show story settings" }).click();
      const writing = root.getByRole("button", { name: "Writing" });
      if ((await writing.getAttribute("aria-expanded")) !== "true") await writing.click();
    } else {
      await selectParagraph(page, paragraphs.last());
      await illustrate.click();
      await expect(page.getByText(/^Illustrate needs an image connection\./)).toBeVisible();
      expect(generations).toHaveLength(0);
      expect(painted).toHaveLength(0);
      // Its "Choose one" opens the settings, where Image connection lists only the image connections.
      await page.getByRole("button", { name: "Choose one" }).click();
    }
    const picker = root.getByLabel("Image connection");
    await expect(picker).toHaveValue("");
    await expect(picker.locator("option")).toHaveText(["None (no pictures)", /^Story Writer E2E Painter/]);
    await picker.selectOption(imageConnection.id);
    await expect
      .poll(
        async () =>
          (await engineRequest(request, base, "GET", `/story-writer/stories/${storyId}`)).story.settings
            .imageConnectionId,
      )
      .toBe(imageConnection.id);
    // Beside it (#2488): prefixes for every picture prompt and its negative prompt, and the cast's pictures as
    // references, on by default. This story has no cast, so none is sent.
    await expect(root.getByRole("button", { name: /^Use character pictures as references/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await root.getByLabel("Picture prompt prefix").fill("masterpiece, ink wash");
    await root.getByLabel("Negative prompt prefix").fill("lowres");
    await root.getByRole("button", { name: "Hide story settings" }).click();
    // With one, the phone's word count makes room for Illustrate.
    await expect(illustrate).toBeVisible();
    if (mobile) await expect(wordCount).toBeHidden();

    const pagesBefore = Number(/of (\d+)/.exec((await root.locator(".sw-indicator").textContent()) ?? "")?.[1]);
    await selectParagraph(page, paragraphs.last());
    await illustrate.click();
    const review = page.getByRole("dialog", { name: "Picture prompt" });
    await expect(review).toBeVisible();
    const prompt = review.getByLabel("What the picture shows");
    // The review shows the prefix too, exactly as it will be painted.
    await expect(prompt).toHaveValue(`masterpiece, ink wash, ${PICTURE_PROMPT}`);
    await expect(prompt).toBeFocused();
    expect(painted).toHaveLength(0);
    // The one text call: the story's own connection, with the selected passage and no streaming.
    expect(generations).toHaveLength(1);
    const call = generations[0]!;
    expect(call.streaming).toBe(false);
    expect(call.messages[0]!.content).toContain("You write the prompt an image generator paints one illustration");
    expect(call.messages[1]!.content).toContain("<passage>\nMorning came at last, grey and grudging.\n</passage>");
    expect(call.messages[1]!.content).toContain("<before_the_passage>");
    await page.screenshot({ path: testInfo.outputPath("11-picture-prompt.png") });
    await prompt.fill(`${PICTURE_PROMPT} Puddles shine.`);
    await review.getByRole("button", { name: "Paint" }).click();
    await expect(review).toHaveCount(0);

    // The image connection paints exactly the reviewed prompt, with no text in the picture.
    await expect.poll(() => painted.length, { timeout: 30_000 }).toBe(1);
    // The story has no cast, so no reference picture goes with it.
    expect(painted[0]!.endpoint).toBe("/sdapi/v1/txt2img");
    expect(painted[0]!.prompt).toBe(`${PICTURE_PROMPT} Puddles shine.`);
    expect(painted[0]!.negative_prompt).toContain("lowres, text, letters, words");
    expect([painted[0]!.width, painted[0]!.height]).toEqual([896, 1152]);
    await expect.poll(async () => (await savedChapter()).illustrations.length, { timeout: 30_000 }).toBe(1);
    const stored = (await savedChapter()).illustrations[0]!;
    expect(stored.image).toMatch(/^global-gallery:/);
    expect(stored.prompt).toBe(`${PICTURE_PROMPT} Puddles shine.`);
    const firstImageId = stored.image.slice("global-gallery:".length);
    expect(await galleryIds()).toContain(firstImageId);

    // In the chapter, before its paragraph: loaded, beside the text on a wide page and full width on a phone.
    const figure = root.locator(".sw-block--chapter .sw-body > figure.sw-illustration");
    await expect(figure).toHaveCount(1);
    await expect(figure).toHaveAttribute("data-float", mobile ? "false" : "true");
    await expect(figure.locator("img")).toHaveAttribute("alt", `${PICTURE_PROMPT} Puddles shine.`);
    await expect.poll(() => figure.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(448);
    const placement = await figure.evaluate((element) => {
      const reader = element.closest(".sw-reader") as HTMLElement;
      const style = getComputedStyle(reader);
      const textWidth = parseFloat(style.getPropertyValue("--sw-text-w"));
      const textHeight = parseFloat(style.getPropertyValue("--sw-text-h"));
      const gap = parseFloat(style.getPropertyValue("--sw-gap"));
      const track = reader.querySelector(".sw-track")!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const page = Math.floor((box.left - track.left + gap / 2) / (textWidth + gap));
      const pageLeft = track.left + page * (textWidth + gap);
      const next = element.nextElementSibling!;
      // The paragraph's first line of text (its block box runs under the picture; its lines do not).
      const text = document.createRange();
      text.selectNodeContents(next);
      const line = text.getClientRects()[0]!;
      return {
        nextText: next.textContent,
        insidePage: box.left >= pageLeft - 1 && box.right <= pageLeft + textWidth + 1,
        insideHeight: box.top >= track.top - 1 && box.bottom <= track.top + textHeight + 1,
        tallest: box.height <= Math.floor(textHeight * 0.6) + 1,
        width: box.width,
        textWidth,
        lineRight: line.right,
        lineTop: line.top,
        left: box.left,
        bottom: box.bottom,
        page,
        linePage: Math.floor((line.left - track.left + gap / 2) / (textWidth + gap)),
        pageTop: track.top,
        lineHeight: parseFloat(getComputedStyle(next).lineHeight),
        roomBelow: track.top + textHeight - box.bottom - parseFloat(getComputedStyle(element).marginBottom),
      };
    });
    expect(placement.nextText).toBe("Morning came at last, grey and grudging.");
    // Never cut by a page edge or the bottom of a page.
    expect(placement.insidePage).toBe(true);
    expect(placement.insideHeight).toBe(true);
    expect(placement.tallest).toBe(true);
    if (mobile) {
      // Between paragraphs: the text starts below it, or at the top of the next page when the picture ends its page.
      // Where it ends depends on the fonts: Linux's serif leaves room for one line under it, and the book keeps two
      // lines of a paragraph together (orphans: 2), so the two-line paragraph starts on the next page.
      if (placement.linePage === placement.page) {
        expect(placement.lineTop).toBeGreaterThanOrEqual(placement.bottom - 1);
      } else {
        // It moved only because two lines no longer fit under the picture.
        expect(placement.roomBelow).toBeLessThan(placement.lineHeight * 2);
        expect(placement.linePage).toBe(placement.page + 1);
        expect(placement.lineTop).toBeLessThan(placement.pageTop + placement.lineHeight);
      }
    } else {
      // Beside the text: the paragraph's first line ends before the picture starts.
      expect(placement.width).toBeLessThan(placement.textWidth * 0.5);
      expect(placement.lineRight).toBeLessThanOrEqual(placement.left + 1);
    }
    // The pages were measured again with the picture in them.
    await expect
      .poll(async () => Number(/of (\d+)/.exec((await root.locator(".sw-indicator").textContent()) ?? "")?.[1]))
      .toBeGreaterThanOrEqual(pagesBefore);
    await figure.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath("12-picture-in-the-book.png") });

    // Continue writes the chapter on, and the picture stays in it.
    await root.getByRole("button", { name: "Continue the last chapter" }).click();
    await expect
      .poll(async () => (await savedChapter()).text, { timeout: 30_000 })
      .toMatch(/The rain stopped at last\.$/);
    await expect(root.getByRole("button", { name: "Write next chapter" })).toBeEnabled({ timeout: 30_000 });
    expect((await savedChapter()).illustrations).toEqual([stored]);
    await expect(figure).toHaveCount(1);

    // The story gets a character with an avatar (#2488): a prompt that names him sends his avatar as a reference.
    const avatar = gradientPng(64, 96);
    const vimes = await engineRequest(request, base, "POST", "/characters", { data: { name: "Sam Vimes" } });
    await engineRequest(request, base, "POST", `/characters/${vimes.id}/avatar`, {
      avatar: `data:image/png;base64,${avatar}`,
    });
    await engineRequest(request, base, "PATCH", `/story-writer/stories/${storyId}`, {
      settings: { characterIds: [vimes.id] },
    });
    const againPrompt = `${PICTURE_PROMPT} Sam Vimes watches.`;

    // Illustrate again paints from its own prompt (no text call) in its place; the old picture stays in the gallery.
    await figure.scrollIntoViewIfNeeded();
    await figure.hover();
    await figure.getByRole("button", { name: "Illustrate again" }).click();
    await expect(review).toBeVisible();
    await expect(review.getByLabel("What the picture shows")).toHaveValue(`${PICTURE_PROMPT} Puddles shine.`);
    const textCalls = generations.filter((body) => body.streaming === false).length;
    await review.getByLabel("What the picture shows").fill(againPrompt);
    await review.getByRole("button", { name: "Paint" }).click();
    await expect.poll(() => painted.length, { timeout: 30_000 }).toBe(2);
    expect(painted[1]!.endpoint).toBe("/sdapi/v1/img2img");
    expect(painted[1]!.init_images).toEqual([avatar]);
    await expect
      .poll(async () => (await savedChapter()).illustrations.map((item) => item.prompt), { timeout: 30_000 })
      .toEqual([againPrompt]);
    expect(generations.filter((body) => body.streaming === false)).toHaveLength(textCalls);
    const secondImageId = (await savedChapter()).illustrations[0]!.image.slice("global-gallery:".length);
    expect(await galleryIds()).toEqual(expect.arrayContaining([firstImageId, secondImageId]));
    await expect(figure.locator("img")).toHaveAttribute("alt", againPrompt);

    // A reload shows it from the server; the Document theme puts it beside the column when the window has room.
    await engineRequest(request, base, "PATCH", "/story-writer/preferences", { theme: "document" });
    if (!mobile) await page.setViewportSize({ width: 2000, height: 1000 });
    await openStoryWriter(page, { reviewImagePromptsBeforeSend: true });
    const documentFigure = root.locator(".sw-document .sw-body > figure.sw-illustration");
    await expect(documentFigure).toHaveCount(1);
    await documentFigure.scrollIntoViewIfNeeded();
    const besideColumn = await documentFigure.evaluate((element) => {
      const column = element.closest(".sw-document-column")!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return {
        beside: box.left >= column.right - 1,
        within: box.left >= column.left - 1 && box.right <= column.right + 1,
        // By the chapter's short last paragraph, it still ends inside the chapter.
        held: box.bottom <= element.closest(".sw-block")!.getBoundingClientRect().bottom + 1,
      };
    });
    expect(besideColumn).toEqual(
      mobile ? { beside: false, within: true, held: true } : { beside: true, within: false, held: true },
    );
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath("13-picture-in-the-document.png") });

    // Backspace at the start of its paragraph joins the paragraphs; the picture is not the text's to delete.
    const pictureBody = root.locator(".sw-document .sw-block--chapter .sw-body");
    const blocksBefore = await pictureBody.evaluate((body) => body.children.length);
    await documentFigure.evaluate((figure) => {
      const body = figure.parentElement as HTMLElement;
      body.focus();
      const range = document.createRange();
      range.setStart(figure.nextElementSibling!, 0);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
    });
    await page.keyboard.press("Backspace");
    await expect(documentFigure).toHaveCount(1);
    expect(await pictureBody.evaluate((body) => body.children.length)).toBe(blocksBefore - 1);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await savedChapter()).text).toContain("grudging.");
    await expect.poll(async () => (await savedChapter()).text).not.toMatch(/\*\*\*\n\n\*\*Morning came\*\*/);
    expect((await savedChapter()).illustrations).toHaveLength(1);

    // Remove asks first, takes the picture out of the chapter and deletes it from the Global Gallery.
    await documentFigure.hover();
    await documentFigure.getByRole("button", { name: "Remove this picture" }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(documentFigure).toHaveCount(0);
    expect((await savedChapter()).illustrations).toEqual([]);
    await expect.poll(galleryIds).not.toContain(secondImageId);
    await expect.poll(async () => (await savedChapter()).text).toMatch(/The rain stopped at last\.$/);
    expect(pageErrors).toEqual([]);
  } finally {
    await engineRequest(request, base, "PATCH", "/story-writer/preferences", { theme: "book" });
    await new Promise((resolveClose) => painter.close(resolveClose));
  }
});

test("Profiles keep a story's Writing settings, apply them to another story and start new stories (#2558)", async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const base = baseURL!;
  await e2eConnection(request, base);
  const preferences = () => engineRequest(request, base, "GET", "/story-writer/preferences");
  const storySettings = async (id: string) =>
    (await engineRequest(request, base, "GET", `/story-writer/stories/${id}`)).story.settings;
  const tuning = {
    systemPrompt: "Write tight prose.",
    continueMessage: "Next.",
    bannedPhrases: "ozone, sudden",
    chapterWords: 1000,
  };
  // A retry must not find the profiles an earlier attempt saved.
  await engineRequest(request, base, "PATCH", "/story-writer/preferences", { profiles: [], defaultProfileId: null });
  const tuned = await engineRequest(request, base, "POST", "/story-writer/stories", {
    settings: { title: "Prompt testing", ...tuning },
  });
  const plain = await engineRequest(request, base, "POST", "/story-writer/stories", {
    settings: { title: "Plain story" },
  });
  await engineRequest(request, base, "PATCH", "/story-writer/preferences", { lastStoryId: tuned.story.id });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  try {
    const root = await openStoryWriter(page);
    const openSettings = async () => {
      const show = root.getByRole("button", { name: "Show story settings" });
      if (await show.isVisible()) await show.click();
    };
    await openSettings();
    await root.getByRole("button", { name: /^Profiles/ }).click();
    await expect(root.getByText("No profiles yet.")).toBeVisible();

    // Save the open story's Writing settings as a profile; its title is not one of them.
    await root.getByLabel("New profile from this story").fill("Tight prose");
    await root.getByRole("button", { name: "Save as profile" }).click();
    await expect(root.getByLabel("Profile name")).toHaveValue("Tight prose");
    await expect
      .poll(async () => (await preferences()).profiles)
      .toEqual([expect.objectContaining({ name: "Tight prose", settings: expect.objectContaining(tuning) })]);
    const [{ id: profileId, settings: saved }] = (await preferences()).profiles;
    expect(saved.title).toBeUndefined();

    // Rename it and make it the default for new stories.
    await root.getByLabel("Profile name").fill("Tight prose v2");
    await root.getByRole("button", { name: /^Use for new stories/ }).click();
    await expect(root.getByRole("button", { name: /^Use for new stories/ })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await preferences()).defaultProfileId).toBe(profileId);
    await expect.poll(async () => (await preferences()).profiles[0].name).toBe("Tight prose v2");
    await page.screenshot({ path: testInfo.outputPath("profiles-01-saved.png") });

    // Apply it to another story: the Writing fields change, the story's title does not.
    await root.getByRole("button", { name: /^Plain story/ }).click();
    await expect(root.locator(".sw-title-text")).toContainText("Plain story");
    await openSettings();
    await root.getByRole("button", { name: "Apply to this story" }).click();
    await expect(root.getByLabel("Prompt", { exact: true })).toHaveValue(tuning.systemPrompt);
    await expect.poll(() => storySettings(plain.story.id)).toEqual(expect.objectContaining(tuning));
    expect((await storySettings(plain.story.id)).title).toBe("Plain story");

    // A new story starts with the default profile.
    await root.getByRole("button", { name: "New story" }).click();
    await expect(root.locator(".sw-title-text")).toContainText("Untitled");
    await openSettings();
    await expect(root.getByLabel("Prompt", { exact: true })).toHaveValue(tuning.systemPrompt);
    await expect.poll(async () => (await preferences()).lastStoryId).not.toBe(plain.story.id);
    const created = (await preferences()).lastStoryId;
    expect(created).not.toBe(tuned.story.id);
    await expect.poll(() => storySettings(created)).toEqual(expect.objectContaining(tuning));

    // Update it from a story, then delete it: Story Writer asks first, and stories keep what they have.
    await root.getByLabel("Continue message").fill("Onward.");
    await root.getByRole("button", { name: "Update from this story" }).click();
    await expect.poll(async () => (await preferences()).profiles[0].settings.continueMessage).toBe("Onward.");
    await root.getByRole("button", { name: "Delete profile" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete profile" }).click();
    await expect(root.getByText("No profiles yet.")).toBeVisible();
    await expect.poll(async () => (await preferences()).profiles).toEqual([]);
    expect((await preferences()).defaultProfileId).toBeNull();
    expect((await storySettings(plain.story.id)).systemPrompt).toBe(tuning.systemPrompt);
    expect(pageErrors).toEqual([]);
  } finally {
    await engineRequest(request, base, "PATCH", "/story-writer/preferences", { profiles: [], defaultProfileId: null });
  }
});
