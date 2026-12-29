import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const engineRoot = process.env.MARINARA_ENGINE_ROOT!;
const version = JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")).version;

test("installed Calls package stays responsive when browser blocks voice playback", async ({
  page,
  request,
  isMobile,
}, info) => {
  const { UI_PERSISTENCE } = await import(
    pathToFileURL(resolve(engineRoot, "packages/client/src/lib/ui-persistence.ts")).href
  );
  const character = await (
    await request.post("/api/characters", { data: { data: { name: "Alice", first_mes: "" } } })
  ).json();
  const chat = await (
    await request.post("/api/chats", {
      data: { name: "Calls playback proof", mode: "conversation", characterIds: [character.id] },
    })
  ).json();
  const now = new Date().toISOString();
  const session = {
    id: "playback-proof",
    chatId: chat.id,
    status: "active",
    mode: "audio",
    initiator: "user",
    initiatorCharacterId: null,
    startedAt: now,
    endedAt: null,
    summary: null,
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };
  const userMessage = {
    id: "user-turn",
    callId: session.id,
    chatId: chat.id,
    role: "user",
    characterId: null,
    participantKind: "user",
    kind: "text",
    content: "Hello",
    extra: {},
    createdAt: now,
  };
  const assistantMessage = {
    ...userMessage,
    id: "voice-turn",
    role: "assistant",
    characterId: character.id,
    participantKind: "character",
    kind: "speech",
    content: "The experiment can begin.",
  };
  let ended = false;
  let sent = false;
  let inputMode = "local_whisper";
  try {
    await request.patch(`/api/chats/${chat.id}/metadata`, { data: { conversationCallsEnabled: true } });
    await page.route("**/api/conversation-calls/chat/*/status", (route) =>
      route.fulfill({ json: { activeCall: ended ? null : session, ringingCall: null } }),
    );
    await page.route(`**/api/conversation-calls/${session.id}/messages`, (route) => {
      if (route.request().method() === "POST") {
        sent = true;
        return route.fulfill({
          json: {
            session,
            userMessage,
            assistantMessages: [assistantMessage],
            turns: [
              {
                id: "voice-turn",
                speakerName: "Alice",
                characterId: character.id,
                mode: "voice",
                content: assistantMessage.content,
              },
            ],
          },
        });
      }
      return route.fulfill({ json: sent ? [userMessage, assistantMessage] : [] });
    });
    await page.route(`**/api/conversation-calls/${session.id}/end`, (route) => {
      ended = true;
      return route.fulfill({ json: { ...session, status: "ended", endedAt: now } });
    });
    await page.route("**/api/tts/config", (route) =>
      route.fulfill({
        json: {
          enabled: true,
          source: "openai",
          voice: "alloy",
          voiceMode: "single",
          voiceAssignments: [],
          progressivePlayback: false,
          callAudioEnabled: true,
          callAudioInputMode: inputMode,
        },
      }),
    );
    await page.route("**/api/tts/speak", (route) =>
      route.fulfill({ contentType: "audio/wav", body: Buffer.from("RIFF playback fixture") }),
    );
    await page.route("**/api/app-settings/ui", (route) => route.fulfill({ json: { value: "" } }));
    await page.addInitScript(
      ({ chatId, version, persistence }) => {
        localStorage.setItem("marinara:whats-new:seen-version", version);
        localStorage.setItem("marinara-active-chat-id", chatId);
        localStorage.setItem(
          persistence.name,
          JSON.stringify({
            version: persistence.version,
            state: {
              hasCompletedOnboarding: true,
              seasonalThemesDisabled: true,
              sidebarOpen: false,
              rightPanelOpen: false,
              chatHelpSeenModes: ["conversation"],
              chatWindowIntroDismissed: true,
              chibiProfessorMariEnabled: false,
            },
          }),
        );
        const proof = { plays: 0, ticks: 0 };
        Object.assign(window, { __callProof: proof });
        setInterval(() => {
          proof.ticks++;
        }, 20);
        HTMLMediaElement.prototype.play = function () {
          if (!this.src.startsWith("blob:")) return Promise.resolve();
          proof.plays++;
          return Promise.reject(new DOMException("User gesture required", "NotAllowedError"));
        };
      },
      { chatId: chat.id, version, persistence: UI_PERSISTENCE },
    );
    await page.goto("/");
    await page.getByRole("button", { name: "Open call", exact: true }).filter({ visible: true }).click();
    if (isMobile) await page.getByRole("button", { name: "Open call chat", exact: true }).click();
    const input = page.getByPlaceholder("Message in call").filter({ visible: true });
    await expect(input).toBeVisible();
    await input.fill("Hello");
    await input.press("Enter");
    const readProof = () =>
      page.evaluate(() => (window as unknown as { __callProof: { plays: number; ticks: number } }).__callProof);
    await expect.poll(async () => (await readProof()).plays).toBeGreaterThan(0);
    const before = await readProof();
    await expect.poll(async () => (await readProof()).ticks).toBeGreaterThan(before.ticks + 10);
    expect((await readProof()).plays).toBe(before.plays);
    await page.screenshot({ path: info.outputPath("calls-blocked-playback-responsive.png") });
    if (isMobile) await page.getByRole("button", { name: "Close call chat", exact: true }).click();
    // Use a silent Web Audio track so the installed package exercises capture without a real microphone.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async ({ audio }: MediaStreamConstraints) => {
            const context = new AudioContext();
            const stream = context.createMediaStreamDestination().stream;
            const track = stream.getAudioTracks()[0]!;
            const fixture = window as unknown as {
              captures: { track: MediaStreamTrack; audio: unknown; session?: string }[];
              grant?: () => void;
            };
            const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession?.type;
            (fixture.captures ??= []).push({ track, audio, session });
            if (fixture.captures.length === 2)
              await new Promise<void>((resolve) => {
                fixture.grant = resolve;
              });
            return stream;
          },
        },
      });
    });
    const tracks = () =>
      page.evaluate(
        () =>
          (window as unknown as { captures?: { track: MediaStreamTrack }[] }).captures?.map(
            ({ track }) => track.readyState,
          ) ?? [],
      );
    // WebKit alone has navigator.audioSession, and its "ambient" type, which the Engine sets, gives no microphone.
    const setSession = (type: string, refusesChanges = false) =>
      page.evaluate(
        ([type, refusesChanges]) => {
          const value = { type };
          if (refusesChanges) Object.freeze(value);
          Object.defineProperty(navigator, "audioSession", { configurable: true, value });
        },
        [type, refusesChanges] as const,
      );
    const readSession = () =>
      page.evaluate(() => (navigator as Navigator & { audioSession?: { type: string } }).audioSession?.type);
    const captureSessions = () =>
      page.evaluate(() =>
        (window as unknown as { captures: { session?: string }[] }).captures.map(({ session }) => session ?? "none"),
      );
    const controls = page.getByRole("button", { name: /Character volume:/ });
    await controls.click();
    const timeout = page.getByRole("slider", { name: /End turn after silence/ });
    await expect(timeout).toHaveValue("3");
    await timeout.fill("7");
    await page.getByLabel("Noise suppression").uncheck();
    await page.getByLabel("Pause mic during replies").check();
    await page.getByRole("slider", { name: /Resume after/ }).fill("0.8");
    await page.getByLabel("Push to talk").check();
    await page.getByLabel("Hold key or mic button").selectOption("B");
    await page.screenshot({ path: info.outputPath("calls-microphone.png") });
    await controls.click();
    const mic = page.getByRole("button", { name: "Hold to talk (B)" });
    await expect(mic).toBeVisible();
    if (isMobile) await page.getByRole("button", { name: "Open call chat", exact: true }).click();
    await input.fill("");
    await input.press("b");
    await expect(input).toHaveValue("b");
    expect(await tracks()).toEqual([]);
    if (isMobile) await page.getByRole("button", { name: "Close call chat", exact: true }).click();
    await mic.focus();
    await page.keyboard.press("Control+b");
    expect(await tracks()).toEqual([]);
    await page.keyboard.down("b");
    await expect.poll(tracks).toEqual(["live"]);
    expect(
      await page.evaluate(() => (window as unknown as { captures: { audio: unknown }[] }).captures[0]!.audio),
    ).toMatchObject({ echoCancellation: true, noiseSuppression: false });
    // A modifier or layout change can change the released letter without changing the physical key.
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { key: "ß", code: "KeyB" })));
    await expect.poll(tracks).toEqual(["ended"]);
    await page.keyboard.up("b");
    await page.keyboard.down("b");
    await expect.poll(tracks).toEqual(["ended", "live"]);
    await page.keyboard.up("b");
    await page.evaluate(() => (window as unknown as { grant: () => void }).grant());
    await expect.poll(tracks).toEqual(["ended", "ended"]);
    // So far as in a browser without audio sessions. From here the page has the Engine's.
    await setSession("ambient");
    await page.keyboard.down("b");
    await expect.poll(tracks).toEqual(["ended", "ended", "live"]);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect.poll(tracks).toEqual(["ended", "ended", "ended"]);
    await page.keyboard.up("b");
    // Between two recordings the session stays, so a character's voice is not cut. The Engine may take it back.
    expect(await readSession()).toBe("auto");
    await setSession("ambient");
    const box = (await mic.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(tracks).toEqual(["ended", "ended", "ended", "live"]);
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await expect.poll(tracks).toEqual(["ended", "ended", "ended", "ended"]);
    await page.keyboard.down("b");
    await expect.poll(tracks).toEqual(["ended", "ended", "ended", "ended", "live"]);
    await page.getByRole("button", { name: "End call", exact: true }).click();
    await expect.poll(tracks).toEqual(["ended", "ended", "ended", "ended", "ended"]);
    await page.keyboard.up("b");
    await expect.poll(() => ended).toBe(true);
    await expect(input).toHaveCount(0);
    expect(await captureSessions()).toEqual(["none", "none", "auto", "auto", "auto"]);
    await expect.poll(readSession).toBe("ambient");

    // A second call, which listens through the browser's speech recognition.
    inputMode = "transcribe";
    ended = false;
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "audioSession", { configurable: true, value: { type: "ambient" } });
      const recognitions: string[] = [];
      Object.assign(window, {
        recognitions,
        SpeechRecognition: class extends EventTarget {
          start() {
            recognitions.push((navigator as Navigator & { audioSession?: { type: string } }).audioSession!.type);
          }
          stop() {}
          abort() {}
        },
      });
    });
    await page.reload();
    await page.getByRole("button", { name: "Open call", exact: true }).filter({ visible: true }).click();
    await expect(mic).toBeVisible();
    const recognitions = () => page.evaluate(() => (window as unknown as { recognitions: string[] }).recognitions);
    await mic.focus();
    await page.keyboard.down("b");
    await expect.poll(recognitions).toEqual(["auto"]);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.keyboard.up("b");
    // A session that refuses the change does not stop the call.
    await setSession("ambient", true);
    await page.keyboard.down("b");
    await expect.poll(recognitions).toEqual(["auto", "ambient"]);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.keyboard.up("b");
    // Any other session is not the Engine's, so the call neither changes it nor gives it back.
    await setSession("playback");
    await page.keyboard.down("b");
    await expect.poll(recognitions).toEqual(["auto", "ambient", "playback"]);
    await page.getByRole("button", { name: "End call", exact: true }).click();
    await page.keyboard.up("b");
    await expect.poll(() => ended).toBe(true);
    await expect(mic).toHaveCount(0);
    expect(await readSession()).toBe("playback");
  } finally {
    await page.close();
    // A timed-out test has already closed the request context; don't let cleanup hide the step that hung.
    await request.delete(`/api/chats/${chat.id}?force=true`).catch(() => {});
    await request.delete(`/api/characters/${character.id}`).catch(() => {});
  }
});
