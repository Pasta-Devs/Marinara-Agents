// Otome Hearth's Home and phone in the Engine's Home tab, with /api/otome-forge/** stubbed: the layered Home with his
// figure and face before a painted place, the message of the day written once (and never asked for again by itself
// after a failure), his mood, tap lines that need no Otome request (and annoy him after too many, his face showing it),
// each voiced with his card's Engine voice under a cache key and cut short by Me, Play (cached), Him / Me, Home read
// again on each visit under the Engine's 30 s cache (a rupture that opens brings a curt note, its repair a new warm one
// the same day), Reply into his thread with the note quoted; a thread with typing, his messages one by one, his
// sticker, no suggested replies, a sticker of hers, read receipts and Close and remember, which shows only that he
// remembers it and the line he keeps (#2044: her five and his chibi stickers
// in the picker, his bracketed sticker in a bubble, an old face sticker as before, and "You unlocked a new sticker");
// Home without images at reduced motion,
// during a rupture, with Rough day voiced with no cache key; and his faces' cut-outs arriving while Home is open.
// What the Wardrobe's Wear at home put on stands on Home (his look's cut-out, her look on Me), with the line he
// noticed about hers arriving while Home is open; on a small phone the longest line stands beside the rail without
// pushing it up, clear of the note, and at every phone size and on desktop it covers no rail button, the note (its Play
// and Reply), her name, the top bar or the dock.
// #2127: Your thoughts… beside Remind Me sends what the protagonist is thinking for the next chapter (Enter starts a new
// line, a failure says so, the window opens with them to change, Clear lets them go), with a dot while they wait.
// #2152: touch on Home at 1280x800 and 390x844: head, cheek, chest and hand, Cheek bringing its own face, voiced; under
// NSFW Heat a Crotch zone by Tab and Enter and by pointer over the middle of the hand band, with Hand on its side, gone
// during a rupture and for a cached pack once Heat is SFW; four or five zones or pills at every phone size.
// #2504: his selfie in his message shows as a picture once painted, or Paint until then, never his bracketed command;
// painted, it keeps the thread at its newest line, and one on an earlier page shows painted, on a tap or painted
// elsewhere.
// #2592: Home's guide, from the question mark between Starlight and fullscreen: each control lit in turn (a missing one
// passed over), Next, Back, a tap anywhere and the arrows, Escape and focus back, inside the stage down to 320x568, and
// still there after the Engine hides Otome Hearth and shows it again.
// Run: node scripts/run-package-browser-tests.mjs otome-forge tests/package-otome-forge-home.e2e.ts
import { expect, test, type Locator, type Page } from "./fixtures/package-browser.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";

const engineRoot = process.env.MARINARA_ENGINE_ROOT;
if (!engineRoot) throw new Error("Set MARINARA_ENGINE_ROOT to a compatible Engine checkout");
const appVersion = JSON.parse(readFileSync(resolve(engineRoot, "package.json"), "utf8")).version;
const catalog: Record<string, string> = JSON.parse(
  readFileSync(
    resolve(__dirname, "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/locales/en.json"),
    "utf8",
  ),
);
const fallback = (prefix: string) =>
  Object.entries(catalog)
    .filter(([key]) => key.startsWith(`ui.otomeForge.fallback.${prefix}`))
    .map(([, text]) => text);

type Json = Record<string, any>;
interface Call {
  method: string;
  path: string;
  body: Json | undefined;
}

const RUN = "r-e2e-home01";
const ILVAR = "li-ilvar-0001";
const CASSIAN = "li-cassian-0002";
const NOTE = "You left the lab light on again. I turned it off. Don’t thank me.";
/** His notes later the same day: during a rupture, then after its repair. */
const CURT_NOTE = "The audit will not wait.";
const WARM_AGAIN = "The lab is quiet again. Come by when you can.";
const HIS_LINES = {
  head: ["Careful with the hair.", "Again. Fine.", "You are bold today."],
  cheek: ["My face is not a canvas.", "Warm hands. Noted.", "Do not look so pleased."],
  hand: ["Cold hands. Stay a moment.", "Hold on, then.", "Fine. Just this once."],
  heart: ["That is my heart.", "Steady. It only beats.", "Too close. Stay."],
  // #2152: written only under NSFW Heat.
  crotch: ["Bold. Keep going and see.", "Your hand is wandering.", "Lower and I stop pretending."],
};
/** #2152: the face his pack names for each zone (his cheek's is not painted, so his figure names it). */
const HIS_FACES = { head: "tender", cheek: "hurt", heart: "flustered", hand: "tender", crotch: "flustered" };
const ANNOYED = ["Enough. I mean it.", "I am not a bell.", "Patience. Mine is thinning.", "One more and I leave."];

/** A tiny solid PNG as a data: URL (the CSP allows data: images). */
function png(width: number, height: number, [r, g, b]: [number, number, number]): string {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (data: Buffer) => {
    let c = 0xffffffff;
    for (const byte of data) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows: number[] = [];
  for (let y = 0; y < height; y++) {
    rows.push(0);
    for (let x = 0; x < width; x++) rows.push(r, g, b);
  }
  const image = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${image.toString("base64")}`;
}

const PORTRAIT = png(13, 19, [150, 160, 210]);
const PORTRAIT_CUT = png(13, 19, [140, 150, 200]);
const TENDER = png(13, 19, [230, 170, 190]);
const TENDER_CUT = png(13, 19, [220, 160, 180]);
const PLACE = png(16, 9, [60, 70, 110]);
/** #2087: a Photo Shoot photo with Ilvar, a square print. */
const PHOTO = png(16, 16, [240, 200, 160]);
const FLUSTERED = png(13, 19, [240, 140, 170]);
const AVATAR = png(8, 8, [231, 166, 184]);
/** The looks the Wardrobe's Wear at home put on, his cut out. */
const HIS_WORN = png(13, 19, [90, 110, 170]);
const HIS_WORN_CUT = png(13, 19, [80, 100, 160]);
const HER_WORN = png(13, 19, [200, 150, 90]);
// #2044: her painted laugh sticker and two chibi stickers of his (cut-outs).
const HER_LAUGH = png(16, 16, [250, 210, 150]);
const HIS_SMUG = png(16, 16, [120, 150, 220]);
const HIS_PENSIVE = png(16, 16, [110, 130, 200]);
const NOTICED_LINE = "Amber suits you. Do not let it go to your head.";
// The longest of each (P16 writes up to 30 words, P19 up to 20): on a small phone they still leave the rail its room.
const LONG_NOTE = "You left the lab light on again tonight, so I turned it off and locked up after you. Sleep, please.";
const LONG_NOTICED =
  "Amber suits you more than I expected, and I keep looking, which is a problem. Do not tell anyone else.";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
/** Exactly one of `lines`. */
const anyOf = (lines: string[]) => new RegExp("^(?:" + lines.map(escapeRegExp).join("|") + ")$", "u");

/**
 * The Home and phone routes, answered in memory by the server's rules (S/routes/home.ts, S/routes/phone.ts). `state.rupture` is
 * the story's (the reader opens and repairs one), and a note written on the other side of it is stale, as noteFits
 * says; `faceCutouts` has his tender face's cut-out land on the second read of Home. On the phone, `state.hold` keeps
 * his reply back until it resolves (the thread and the list say `busy` meanwhile), and `sendFailures` and
 * `closeFailures` fail that many sends (with nothing saved) or closes (409 busy).
 */
function createHomeStub({
  images = true,
  rupture = false,
  noteFailures = 0,
  faceCutouts = false,
  worn = false,
  firstNote = NOTE,
  noticedLine = NOTICED_LINE,
  photo = false,
  // The story memory's status (GET .../memory/status); without it the route is a 404 and no memory banner shows.
  memory = null as Json | null,
  // #2152: the world's Heat; his lines hold crotch under NSFW Heat, or with `crotchLines` (a pack cached from before
  // Heat was lowered). `cameo` stands his look as an Engine card avatar (a cameo with pills).
  heat = "sfw" as "sfw" | "fade" | "explicit",
  crotchLines = false,
  cameo = false,
} = {}) {
  const calls: Call[] = [];
  const state = {
    rupture,
    speakDelayMs: 0,
    hold: null as Promise<void> | null,
    replying: false,
    sendFailures: 0,
    closeFailures: 0,
    // A close accepted and remembered in the background (its session's start), held until `closeHold` resolves.
    remembering: null as number | null,
    closeHold: null as Promise<void> | null,
    // How many of those fail as they land (the mark keeps "declined", Try again closes again), and Ilvar's level once
    // one lands (the run view's affection).
    backgroundFailures: 0,
    landedLevel: null as number | null,
    // #2127: Your thoughts… waiting for the next chapter, and how many sends fail first.
    thoughts: null as Json | null,
    thoughtsFailures: 0,
  };
  let homeReads = 0;
  // The reads of Me before the line he noticed about her look lands (it is written in the background).
  let meReads = 0;
  const now = () => new Date().toISOString();
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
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
      content: { heat, darkness: "angst", limits: {}, custom: [] },
      images: { connectionId: images ? "conn-image" : null, rating: "sfw", ask: false, expressions: true },
      connections: { narration: "conn-text" },
      forge: { phase: "ready", steps: [] },
      // Voices on (Settings → Audio), so Home's lines are voiced through the Engine's voice service.
      audio: { tts: true },
    },
    player: {
      personaId: "persona-mira",
      name: "Mira Vale",
      pronouns: { subject: "she", object: "her", possessive: "her" },
      traits: [],
      goal: "",
      look: { identityLine: "", outfitLine: "" },
      // The look she wears at home (her base look is her persona's avatar).
      ...(worn
        ? {
            outfits: [
              { id: "my-wardrobe-0-f", name: "Lantern Dress", outfitLine: "amber silk", url: HER_WORN, at: now() },
            ],
            wornOutfit: "my-wardrobe-0-f",
          }
        : {}),
    },
    lis: [
      {
        id: ILVAR,
        name: "Ilvar Thorne",
        pronouns,
        source: "card",
        cardId: "card-ilvar",
        accent: "#9DB8F0",
        level: 2,
        stage: 2,
        ...(images ? { portrait: PORTRAIT, expressions: { tender: TENDER, flustered: FLUSTERED } } : {}),
        // The look he wears, whose faces are not painted yet (the run view's faces are the worn look's).
        ...(worn ? { worn: { id: "his-wardrobe-0-f", url: HIS_WORN }, expressions: undefined } : {}),
      },
      { id: CASSIAN, name: "Cassian", pronouns, source: "archetype", accent: "#E7A6B8", level: 1, stage: 1 },
    ],
    forge: { phase: "ready", steps: [] },
    starlight: 2000,
    // #2044: her five (the laugh painted; the rest the built-in set) and his level 2 sticker.
    stickers: [
      ...["laugh", "love", "shy", "sad", "pout"].map((emotion) => ({
        id: `you:${emotion}`,
        owner: "you",
        emotion,
        name: `mira_vale_${emotion}`,
        ...(emotion === "laugh" ? { url: HER_LAUGH } : {}),
      })),
      {
        id: `${ILVAR}:smug`,
        owner: ILVAR,
        emotion: "smug",
        name: "ilvar_thorne_smug",
        label: "Smug",
        level: 2,
        url: HIS_SMUG,
      },
    ],
  };
  // #2044: POST .../stickers (the phone opened with images on); with `unlock`, the next read brings his level 3 sticker.
  const stickerState = { unlock: false, starts: 0 };
  const index = {
    version: 1,
    runs: [{ runKey: RUN, title: "The Clockwork Masquerade", createdAt: now(), lastPlayedAt: null }],
    activeRun: RUN,
    ageGate: null,
    lastOpenedAt: null,
  };
  const home = { li: ILVAR as string, show: "him" as "him" | "me" };
  const notes = new Map<string, Json>();
  const written = new Map<string, number>();
  const fits = (note: Json | undefined) => !!note && note.curt === state.rupture;
  const noteText = (li: string, count: number) =>
    li !== ILVAR
      ? "The canals froze at dawn. I thought of you."
      : count === 1
        ? firstNote
        : state.rupture
          ? CURT_NOTE
          : WARM_AGAIN;
  let failuresLeft = noteFailures;

  // Ilvar's thread: one remembered conversation, then a message of his the player hasn't seen.
  const messages: Json[] = [
    { id: "m-a1", who: "player", text: "Are you still at the lab?", at: minutesAgo(300) },
    { id: "m-a2", who: "li", text: "Where else would I be.", at: minutesAgo(299) },
    { id: "m-a3", who: "li", text: "The light was on again.", at: minutesAgo(5) },
  ];
  const sessions: Json[] = [
    {
      start: 0,
      count: 2,
      memory: { text: "She asked where he was; he pretended not to be pleased.", quote: "Where else would I be." },
      closedAt: minutesAgo(298),
    },
  ];
  let seenAt: string | null = minutesAgo(200);
  let replies = 0;
  const archived = () => sessions.reduce((sum, session) => sum + session.count, 0);
  const unread = () => messages.filter((m) => m.who === "li" && (!seenAt || m.at > seenAt)).length;
  let held = false;
  let closeError: string | null = null;
  /**
   * What the list and the page say of a close: remembering while held, then landed with its affection, or
   * failed (`backgroundFailures`).
   */
  const closeView = () => {
    if (state.remembering !== null && !held && state.backgroundFailures > 0) {
      state.backgroundFailures -= 1;
      state.remembering = null;
      closeError = "declined";
    } else if (state.remembering !== null && !held) {
      if (state.landedLevel !== null) view.lis[0].level = state.landedLevel;
      sessions.push({
        start: state.remembering,
        count: messages.length - state.remembering,
        memory: { text: "She wrote late; he admitted he had not slept.", quote: "Barely." },
        closedAt: now(),
        affection: 5,
      });
      state.remembering = null;
    }
    const newest = sessions.at(-1);
    return {
      ...(state.remembering !== null ? { closing: {} } : closeError ? { closing: { error: closeError } } : {}),
      ...(newest
        ? { remembered: { start: newest.start, ...(newest.affection ? { affection: newest.affection } : {}) } }
        : {}),
    };
  };
  const historyPage = () => ({
    ...closeView(),
    messages: messages.map((m, i) => ({ ...m, archived: i < archived() })),
    page: 1,
    pages: 1,
    from: 0,
    past: sessions.length,
    activeCount: messages.length - archived(),
    busy: state.replying,
    retry: messages.at(-1)?.who === "player",
    sessions,
    seenAt,
  });

  const answer = async (call: Call): Promise<{ status: number; json: unknown }> => {
    calls.push(call);
    const path = call.path.replace(/^\/api\/otome-forge/u, "");
    const base = `/runs/${RUN}`;
    if (path === "/index" || path === "/index/opened") return { status: 200, json: { index } };
    if (memory && path === `${base}/memory/status`) return { status: 200, json: { status: memory } };
    if (path === base) {
      if (stickerState.unlock && stickerState.starts > 0) {
        stickerState.unlock = false;
        view.stickers.push({
          id: `${ILVAR}:pensive`,
          owner: ILVAR,
          emotion: "pensive",
          name: "ilvar_thorne_pensive",
          label: "Pensive",
          level: 3,
          url: HIS_PENSIVE,
        });
      }
      return { status: 200, json: { view: structuredClone(view) } };
    }
    if (path === `${base}/stickers`) {
      stickerState.starts += 1;
      view.player.stickers = {};
      return { status: 200, json: { started: true } };
    }
    if (path === `${base}/home`) {
      const look =
        home.show === "me"
          ? worn
            ? { url: HER_WORN, source: "look", cutoutState: "uncut" }
            : images
              ? { url: AVATAR, source: "avatar", cutoutState: "uncut" }
              : null
          : worn && home.li === ILVAR
            ? { url: HIS_WORN, source: "look", cutout: HIS_WORN_CUT, cutoutState: "ready" }
            : images && home.li === ILVAR
              ? cameo
                ? { url: PORTRAIT, source: "avatar", cutoutState: "uncut" }
                : faceCutouts
                  ? { url: PORTRAIT, source: "look", cutout: PORTRAIT_CUT, cutoutState: "ready" }
                  : { url: PORTRAIT, source: "look", cutoutState: "uncut" }
              : null;
      homeReads += 1;
      if (home.show === "me") meReads += 1;
      const noticedNow = worn && meReads >= 2;
      const faces =
        faceCutouts && home.li === ILVAR
          ? {
              tender:
                homeReads === 1
                  ? { url: TENDER, cutoutState: "pending" }
                  : { url: TENDER, cutout: TENDER_CUT, cutoutState: "ready" },
            }
          : {};
      const stored = notes.get(home.li);
      return {
        status: 200,
        json: {
          li: home.li,
          show: home.show,
          note: fits(stored) ? stored : null,
          look,
          faces,
          lines: { ready: images },
          rupture: state.rupture,
          unread: unread(),
          backdrop: images ? { url: PLACE, kind: "place" } : null,
          // #2087: the newest Photo Shoot photo with him, taped into his note.
          photo: photo && home.li === ILVAR ? { url: PHOTO, at: now() } : null,
          noticed: noticedNow ? { li: ILVAR, text: noticedLine, look: "my-wardrobe-0-f", at: now() } : null,
          noticing: worn && meReads >= 1 && !noticedNow,
          thoughts: state.thoughts,
        },
      };
    }
    if (path === `${base}/home/thoughts`) {
      if (state.thoughtsFailures > 0) {
        state.thoughtsFailures -= 1;
        return { status: 500, json: { error: "Otome Hearth could not complete the request." } };
      }
      const text = String(call.body!.text ?? "").trim();
      state.thoughts = text ? { text, at: now() } : null;
      return { status: 200, json: { thoughts: state.thoughts } };
    }
    if (path === `${base}/home/set`) {
      if (call.body!.li) home.li = call.body!.li;
      if (call.body!.show) home.show = call.body!.show;
      return { status: 200, json: { home } };
    }
    if (path === `${base}/home/note`) {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return { status: 503, json: { error: "No connection for the note.", code: "no-connection" } };
      }
      const li = call.body!.li;
      if (!fits(notes.get(li))) {
        const count = (written.get(li) ?? 0) + 1;
        written.set(li, count);
        notes.set(li, {
          li,
          dayKey: now().slice(0, 10),
          text: noteText(li, count),
          // A curt note names no face, so his face is the rupture's (cold).
          face: state.rupture && count > 1 ? "" : "tender",
          mood: { word: "irritable", reason: "audit" },
          curt: state.rupture,
          at: new Date(Date.now() + count).toISOString(),
        });
      }
      return { status: 200, json: { note: notes.get(li) } };
    }
    const lines = /^\/runs\/[^/]+\/lis\/([^/]+)\/lines$/u.exec(path);
    if (lines) {
      const tap = (pool: string[]) => ({ morning: pool, day: pool, night: pool });
      const crotch = heat !== "sfw" || crotchLines;
      return {
        status: 200,
        json: images
          ? {
              ready: true,
              stage: 2,
              rupture: state.rupture,
              tap: state.rupture
                ? null
                : {
                    head: tap(HIS_LINES.head),
                    cheek: tap(HIS_LINES.cheek),
                    hand: tap(HIS_LINES.hand),
                    heart: tap(HIS_LINES.heart),
                    ...(crotch ? { crotch: tap(HIS_LINES.crotch) } : {}),
                  },
              faces: state.rupture ? {} : HIS_FACES,
              annoyed: state.rupture ? [] : ANNOYED,
              cold: ["Not now.", "Leave it."],
              comfort: ["Sit. Tea first, then everything else."],
              claw: null,
            }
          : {
              ready: false,
              stage: 1,
              rupture: state.rupture,
              tap: null,
              faces: {},
              annoyed: [],
              cold: [],
              comfort: [],
              claw: null,
            },
      };
    }
    if (path === `${base}/phone`) {
      return {
        status: 200,
        json: {
          threads: [
            { li: ILVAR, last: messages.at(-1), unread: unread(), busy: state.replying, ...closeView() },
            { li: CASSIAN, last: null, unread: 0, busy: false },
          ],
        },
      };
    }
    if (path === `${base}/phone/${ILVAR}`) return { status: 200, json: historyPage() };
    if (path === `${base}/phone/${CASSIAN}`) {
      return {
        status: 200,
        json: { ...historyPage(), messages: [], past: 0, activeCount: 0, sessions: [], retry: false },
      };
    }
    if (path === `${base}/phone/${ILVAR}/seen`) {
      const last = messages.find((m) => m.id === call.body!.last);
      if (last && (!seenAt || last.at > seenAt)) seenAt = last.at;
      return { status: 200, json: {} };
    }
    if (path === `${base}/phone/${ILVAR}/send`) {
      if (state.sendFailures > 0) {
        state.sendFailures -= 1;
        return { status: 500, json: { error: "The line went quiet.", code: "failed" } };
      }
      const { text = "", sticker, quote, id } = call.body!;
      const mine: Json = {
        id,
        who: "player",
        text,
        at: now(),
        ...(sticker ? { sticker } : {}),
        ...(quote ? { quote } : {}),
      };
      messages.push(mine);
      // The model takes a moment; his reply is two messages, the second a sticker.
      state.replying = true;
      await new Promise((done) => setTimeout(done, 500));
      await state.hold;
      state.replying = false;
      replies += 1;
      const reply: Json[] = [
        {
          id: `m-r${replies}a`,
          who: "li",
          text: replies === 1 ? "Barely. The data kept me company." : "Noted.",
          at: now(),
        },
        // His first sticker is an old face (a message from before #2044), his second his own chibi sticker.
        { id: `m-r${replies}b`, who: "li", text: "", sticker: replies === 1 ? "tender" : `${ILVAR}:smug`, at: now() },
      ];
      messages.push(...reply);
      return { status: 200, json: { messages: [mine, ...reply] } };
    }
    if (path === `${base}/phone/${ILVAR}/close`) {
      if (state.closeFailures > 0) {
        state.closeFailures -= 1;
        return { status: 409, json: { error: "Ilvar Thorne is still writing.", code: "busy" } };
      }
      // Accepted at once; the memory lands once `closeHold` resolves (the next read after it).
      closeError = null;
      state.remembering = archived();
      held = !!state.closeHold;
      void state.closeHold?.then(() => (held = false));
      return { status: 200, json: { remembering: true, start: state.remembering } };
    }
    return { status: 404, json: { error: `No stub for ${call.method} ${call.path}`, code: "not-found" } };
  };
  return { calls, answer, notes, state, stickerState };
}

type Stub = ReturnType<typeof createHomeStub>;

async function stubRoutes(page: Page, stub: Stub, spoken: string[]) {
  await page.route("**/api/otome-forge/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { status, json } = await stub.answer({
      method: request.method(),
      path: url.pathname,
      body: request.method() === "POST" ? request.postDataJSON() : undefined,
    });
    await route.fulfill({ status, json });
  });
  // The Engine's voice routes: his card's assigned voice, the pools, and a silent clip for each line.
  await page.route("**/api/tts/config", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        connectionId: "conn-tts",
        connectionProfiles: {
          "conn-tts": {
            voiceAssignments: [{ characterId: "card-ilvar", voice: "Ilvar Voice" }],
            npcDefaultMaleVoices: ["Pool Male"],
            npcDefaultFemaleVoices: ["Pool Female"],
          },
        },
      },
    }),
  );
  await page.route("**/api/tts/voices*", (route) => route.fulfill({ json: { voices: ["Ilvar Voice", "Pool Male"] } }));
  // A clip can take a while (state.speakDelayMs), so a line is still playing when the player moves on.
  await page.route("**/api/tts/speak", async (route) => {
    spoken.push(String(route.request().postDataJSON()?.text ?? ""));
    if (stub.state.speakDelayMs) await new Promise((done) => setTimeout(done, stub.state.speakDelayMs));
    await route.fulfill({ status: 200, contentType: "audio/wav", body: Buffer.alloc(44) }).catch(() => undefined);
  });
}

/** Records every line the Engine's voice service is asked to speak, with its voice and cache key, and its signal. */
async function recordSpeech(page: Page) {
  await page.evaluate(() => {
    const service = (globalThis as any).__MARINARA_HOST__.services.tts.ttsService;
    const speak = service.speakSequence.bind(service);
    (window as any).__spoken = [];
    (window as any).__signals = [];
    service.speakSequence = (requests: any[], id: string, options: any) => {
      (window as any).__spoken.push(...requests);
      (window as any).__signals.push(options?.signal);
      return speak(requests, id, options);
    };
  });
}
const voiced = (page: Page) => page.evaluate(() => (window as any).__spoken as Json[]);
/** Whether the newest voiced line was cut short. */
const lastLineStopped = (page: Page) =>
  page.evaluate(() => !!((window as any).__signals as (AbortSignal | undefined)[]).at(-1)?.aborted);

/** The Engine's own React Query cache keeps an answer fresh for 30 s (lib/query-client.ts); the stand-in's does not. */
const engineStaleTime = (page: Page) =>
  page.evaluate(() => {
    const client = (globalThis as any).__MARINARA_HOST__.queryClient;
    const defaults = client.getDefaultOptions();
    client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, staleTime: 30_000 } });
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

const posts = (stub: Stub, suffix: string) =>
  stub.calls.filter((call) => call.method === "POST" && call.path.endsWith(suffix));

/**
 * Every request Otome Hearth makes to its own routes from now on. The voice service's (a voiced line) and the Engine
 * shell's own traffic (its polls and late first loads) are left out.
 */
/**
 * The API requests a step makes. The memory banner's status poll (every 30 s, C/lib/memory-notice.ts memoryPollMs) runs
 * on its own clock, not the step's, so it is left out: counted, it failed a "no request" step whenever it came due.
 */
function apiRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/otome-forge/") && !url.pathname.endsWith("/memory/status")) {
      seen.push(`${request.method()} ${url.pathname}`);
    }
  });
  return seen;
}

test("Otome Forge Home: his note once a day, taps with no request, Play, Him / Me, and Reply into his thread", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  // Midnight here and in the phone test; Pearl in the last.
  await page.emulateMedia({ colorScheme: "dark" });
  const stub = createHomeStub();
  const answer = stub.answer;
  stub.answer = async (call) => {
    const response = await answer(call);
    // This positive presentation fixture represents faces whose cleanup is already complete.
    if (call.path === `/api/otome-forge/runs/${RUN}`) (response.json as Json).view.lis[0].cut = [TENDER, FLUSTERED];
    return response;
  };
  const spoken: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, spoken);
  const root = await openHome(page);
  await recordSpeech(page);
  await engineStaleTime(page);

  // Home opens on him: the layers fill the stage behind the top bar and the dock, his face from the note's mood, a
  // painted place behind him.
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  const home = root.locator(".of-home");
  const note = root.getByRole("article", { name: "A note from Ilvar Thorne" });
  await expect(note).toContainText(NOTE);
  await expect(root.getByRole("img", { name: "Ilvar Thorne, tender" })).toBeVisible();
  await expect(root.locator(".of-mood-chip")).toContainText("irritable: audit");
  for (const layer of ["place", "tint", "light"]) {
    await expect(root.locator(`.of-home [data-layer="${layer}"]`)).toHaveCount(1);
  }
  await expect(root.locator('.of-home-l0[data-backdrop="place"] img.of-home-backdrop')).toHaveAttribute("src", PLACE);
  const [layers, front, body] = await Promise.all([
    root.locator(".of-home-layers").boundingBox(),
    root.locator(".of-home-front").boundingBox(),
    root.locator(".of-stage-body").boundingBox(),
  ]);
  expect(layers).toEqual(body);
  expect(front).toEqual(body);
  // His stars twinkle (motion is on) within the sky's own opacity: none at dawn or by day, bright at night.
  const sky = await home.getAttribute("data-sky");
  const starsUnder = async (value: string) => {
    await home.evaluate((element, phase) => {
      (element as HTMLElement).dataset.sky = phase;
    }, value);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    return root.locator(".of-home-stars").evaluate((element) => Number(getComputedStyle(element).opacity));
  };
  expect(await root.locator(".of-home-stars").evaluate((element) => getComputedStyle(element).animationName)).not.toBe(
    "none",
  );
  // The Engine's "Reduce Ambient Animations & Effects" stills them as reduced motion does, and drops the glass blur.
  const reducedEffects = (on: boolean) =>
    page.evaluate((value) => {
      if (value) document.documentElement.dataset.marinaraReducedEffects = "true";
      else delete document.documentElement.dataset.marinaraReducedEffects;
    }, on);
  await reducedEffects(true);
  expect(await root.locator(".of-home-stars").evaluate((element) => getComputedStyle(element).animationName)).toBe(
    "none",
  );
  expect(await root.locator(".of-home-plate").evaluate((element) => getComputedStyle(element).backdropFilter)).toBe(
    "none",
  );
  await reducedEffects(false);
  // #2141: hidden by day and at dawn, they hold still until dusk rather than twinkle unseen.
  const homeStars = root.locator(".of-home-stars");
  expect(await starsUnder("day")).toBe(0);
  await expect(homeStars).toHaveCSS("animation-play-state", "paused");
  expect(await starsUnder("dawn")).toBe(0);
  await expect(homeStars).toHaveCSS("animation-play-state", "paused");
  expect(await starsUnder("night")).toBeGreaterThan(0.4);
  await expect(homeStars).toHaveCSS("animation-play-state", "running");
  await home.evaluate((element, phase) => {
    (element as HTMLElement).dataset.sky = phase;
  }, sky ?? "night");
  // #2141: Home's room is opaque and fills the stage, so the stage's own scene holds still under it (his thread, at the
  // end, shows that scene, and it moves again there).
  const sceneLoops = root.locator(".of-scene :is(.of-scene-glow, .of-scene-stars)");
  await expect(sceneLoops).toHaveCount(3);
  for (const loop of await sceneLoops.all()) await expect(loop).toHaveCSS("animation-play-state", "paused");
  // #2141: once Home has faded in, that scene is not drawn at all (opacity 0), and not before: it shows through the fade.
  const scene = root.locator(".of-scene");
  await expect(scene).toHaveCSS("opacity", "0");
  const [coveredAfter, fadeTakes] = await root.evaluate((element) => {
    const timing = (selector: string, name: string) =>
      element
        .querySelector(selector)!
        .getAnimations()
        .find((animation) => (animation as CSSAnimation).animationName === name)!
        .effect!.getTiming();
    return [Number(timing(".of-scene", "of-covered").delay), Number(timing(".of-screen", "of-fade-in").duration)];
  });
  expect(coveredAfter).toBeGreaterThan(fadeTakes);
  // Each drifting glow carries no blur of its own: its blur is on a still ::before, drawn once, not every frame.
  for (const glow of await root.locator(".of-scene-glow").all()) {
    const filters = await glow.evaluate((element) => [
      getComputedStyle(element).filter,
      getComputedStyle(element, "::before").filter,
    ]);
    expect(filters).toEqual(["blur(0px)", "blur(46px)"]);
  }
  // Midnight's light layer draws first in the front's own group, over nothing: it no longer blends (screen there is
  // normal), and the front keeps a no-op filter so it is drawn as before.
  await expect(root.locator(".of-home-l3")).toHaveCSS("mix-blend-mode", "normal");
  await expect(root.locator(".of-home-front")).toHaveCSS("filter", "blur(0px)");
  await expect(root.getByRole("button", { name: /Messages/ })).toContainText("1");
  await page.screenshot({ path: testInfo.outputPath("01-home.png") });
  expect(posts(stub, "/home/note")).toHaveLength(1);

  // Taps answer at once from his own lines, with no request; a sixth tap within 20 s annoys him.
  const requests = apiRequests(page);
  const zones = root.getByRole("group", { name: "Touch Ilvar Thorne" });
  const head = zones.getByRole("button", { name: "Head" });
  await head.focus();
  await page.keyboard.press("Enter");
  const bubble = root.locator(".of-home-bubble");
  await expect(bubble).toHaveText(anyOf(HIS_LINES.head));
  await expect(root.locator('.of-home > p[aria-live="polite"]')).toContainText("Ilvar Thorne:");
  // His tender face while the line shows (painted), and the line in his card's voice, cached under its own words.
  await expect(root.getByRole("img", { name: "Ilvar Thorne, tender" })).toBeVisible();
  await expect.poll(async () => (await voiced(page)).length).toBe(1);
  const tapVoice = (await voiced(page))[0]!;
  expect(tapVoice).toMatchObject({ text: await bubble.textContent(), voice: "Ilvar Voice", characterId: "card-ilvar" });
  expect(tapVoice.cacheKey).toMatch(new RegExp(`^otome-forge:${RUN}:tap:${ILVAR}:[0-9a-z]+$`, "u"));
  // A real pointer on his chest (he breathes, so the zone never holds still for a locator click): the rows over him
  // let the tap through.
  const heart = (await zones.getByRole("button", { name: "Chest" }).boundingBox())!;
  await page.mouse.click(heart.x + heart.width / 2, heart.y + heart.height / 2);
  await expect(bubble).toHaveText(anyOf(HIS_LINES.heart));
  await zones.getByRole("button", { name: "Chest" }).focus();
  await expect(zones.getByRole("button", { name: "Chest" })).toBeFocused();
  for (let tap = 0; tap < 4; tap++) await page.keyboard.press("Enter");
  await expect(bubble).toHaveAttribute("data-mode", "annoyed");
  expect(ANNOYED).toContain(await bubble.textContent());
  // Annoyed, he is flustered: that face is painted too.
  await expect(root.getByRole("img", { name: "Ilvar Thorne, flustered" })).toHaveAttribute("src", FLUSTERED);
  expect(requests).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("02-tap.png") });

  // Play reads the note aloud in his voice, cached under the note itself (taps' lines no longer play by then).
  await expect(bubble).toHaveCount(0, { timeout: 10_000 });
  await note.getByRole("button", { name: "Hear Ilvar Thorne read the note" }).click();
  await expect.poll(async () => (await voiced(page)).at(-1)?.text).toBe(NOTE);
  const noteVoice = (await voiced(page)).at(-1)!;
  expect(noteVoice).toMatchObject({ voice: "Ilvar Voice", characterId: "card-ilvar" });
  expect(noteVoice.cacheKey).toMatch(new RegExp(`^otome-forge:${RUN}:note:${ILVAR}:`, "u"));
  await expect.poll(() => spoken.includes(NOTE)).toBe(true);

  // A tap's line goes with its bubble: Me cuts it short while it still plays.
  stub.state.speakDelayMs = 8_000;
  const before = (await voiced(page)).length;
  await zones.getByRole("button", { name: "Hand" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await voiced(page)).length).toBe(before + 1);
  expect((await voiced(page)).at(-1)!.cacheKey).toMatch(new RegExp(`:tap:${ILVAR}:`, "u"));
  expect(await lastLineStopped(page)).toBe(false);

  // Me: the player in her own look (her persona's avatar), saved; then him again, by the keyboard.
  const him = root.getByRole("radio", { name: "Ilvar" });
  await him.focus();
  await page.keyboard.press("ArrowRight");
  await expect(root.getByRole("heading", { level: 1, name: "Mira Vale" })).toBeVisible();
  await expect.poll(() => lastLineStopped(page)).toBe(true);
  stub.state.speakDelayMs = 0;
  await expect(root.getByRole("img", { name: "You, Mira Vale" })).toBeVisible();
  expect(posts(stub, "/home/set").at(-1)!.body).toMatchObject({ show: "me" });
  await expect(root.locator('.of-figure[data-art="avatar"]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath("03-me.png") });
  await page.keyboard.press("ArrowLeft");
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();

  // Leaving Home and coming back reads the same note: it is never written twice.
  const visitHome = async () => {
    await root.getByRole("navigation", { name: "Game menu" }).getByRole("button", { name: "Story" }).click();
    await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
  };
  await visitHome();
  const noteCard = root.getByRole("article", { name: "A note from Ilvar Thorne" });
  await expect(noteCard).toContainText(NOTE);
  expect(posts(stub, "/home/note")).toHaveLength(1);

  // A rupture opens in the story while Home is away, within the Engine's 30 s cache: the next visit reads Home again,
  // so the warm note gives way to a curt one and his face is cold.
  stub.state.rupture = true;
  await visitHome();
  await expect(noteCard).toContainText(CURT_NOTE);
  await expect(root.getByRole("img", { name: "Ilvar Thorne, cold" })).toBeVisible();
  expect(posts(stub, "/home/note")).toHaveLength(2);
  // It is repaired the same day: a new warm note is written, never the one from before the rupture.
  stub.state.rupture = false;
  await visitHome();
  await expect(noteCard).toContainText(WARM_AGAIN);
  expect(posts(stub, "/home/note")).toHaveLength(3);

  // Reply opens his thread with the note quoted, focus on its heading; the quote goes with the first message.
  await noteCard.getByRole("button", { name: "Reply" }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();
  await expect(root.locator(".of-quote-chip")).toContainText(WARM_AGAIN);
  await root.getByRole("textbox", { name: "Message Ilvar Thorne" }).fill("I left it on for you.");
  await root.getByRole("button", { name: "Send", exact: true }).click();
  await expect(root.getByText("Barely. The data kept me company.", { exact: true })).toBeVisible();
  expect(posts(stub, "/send")[0]!.body).toMatchObject({ text: "I left it on for you.", quote: WARM_AGAIN });
  await expect(root.locator(".of-quote-chip")).toHaveCount(0);
  // Settings and back: the phone opens on his thread again, and the quote that went with her message stays spent.
  await root.getByRole("button", { name: "Settings", exact: true }).click();
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();
  await expect(root.getByText("Barely. The data kept me company.", { exact: true })).toBeVisible();
  await expect(root.locator(".of-quote-chip")).toHaveCount(0);
  for (const loop of await sceneLoops.all()) await expect(loop).toHaveCSS("animation-play-state", "running");
  await expect(scene).toHaveCSS("opacity", "1");
  const scrolled = await root.evaluate((element) =>
    [element, ...element.querySelectorAll(".of-frame, .of-stage, .of-stage-body")]
      .filter((box) => box.scrollTop || box.scrollLeft)
      .map((box) => box.className),
  );
  expect(scrolled).toEqual([]);
  expect(pageErrors).toEqual([]);
});

// #2152: touch on Home on a desktop and an iPhone-sized window. Cheek by pointer brings his pack's face for it, voiced;
// under NSFW Heat a Crotch zone stands over the middle of the hand band, reached by Tab and Enter and by a pointer,
// while Hand still takes its sides; a pack cached from before Heat was lowered brings no Crotch, nor does a rupture.
for (const size of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`Otome Hearth Home touch at ${size.width}x${size.height}: Cheek with its face, and Crotch only under NSFW Heat`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    const stub = createHomeStub({ heat: "explicit" });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await stubRoutes(page, stub, []);
    const root = await openHome(page);
    await recordSpeech(page);
    await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(NOTE);
    const zones = root.getByRole("group", { name: "Touch Ilvar Thorne" });
    await expect(zones.getByRole("button")).toHaveCount(5);
    expect(await zones.getByRole("button").evaluateAll((nodes) => nodes.map((node) => node.ariaLabel))).toEqual([
      "Head",
      "Cheek",
      "Chest",
      "Hand",
      "Crotch",
    ]);
    const requests = apiRequests(page);
    const bubble = root.locator(".of-home-bubble");
    const figure = root.locator(".of-figure");
    // A real pointer on his cheek (he breathes, so the zone never holds still for a locator click).
    const cheek = (await zones.getByRole("button", { name: "Cheek" }).boundingBox())!;
    await page.mouse.click(cheek.x + cheek.width / 2, cheek.y + cheek.height / 2);
    await expect(bubble).toHaveText(anyOf(HIS_LINES.cheek));
    await expect(figure).toHaveAttribute("data-face", HIS_FACES.cheek);
    await expect(root.getByRole("img", { name: "Ilvar Thorne, hurt" })).toBeVisible();
    await expect.poll(async () => (await voiced(page)).at(-1)?.text).toBe(await bubble.textContent());
    expect((await voiced(page)).at(-1)!.cacheKey).toMatch(new RegExp(`:tap:${ILVAR}:`, "u"));

    // Tab from Hand reaches Crotch, and Enter touches it.
    await zones.getByRole("button", { name: "Hand" }).focus();
    await page.keyboard.press("Tab");
    await expect(zones.getByRole("button", { name: "Crotch" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(bubble).toHaveText(anyOf(HIS_LINES.crotch));
    await expect(figure).toHaveAttribute("data-face", HIS_FACES.crotch);
    await page.screenshot({ path: testInfo.outputPath("touch-crotch.png") });
    // A pointer in the middle of the hand band touches the crotch; one on its side touches his hand.
    const hand = (await zones.getByRole("button", { name: "Hand" }).boundingBox())!;
    await page.mouse.click(hand.x + hand.width / 2, hand.y + hand.height / 2);
    await expect(bubble).toHaveText(anyOf(HIS_LINES.crotch));
    await page.mouse.click(hand.x + hand.width * 0.9, hand.y + hand.height / 2);
    await expect(bubble).toHaveText(anyOf(HIS_LINES.hand));
    expect(requests).toEqual([]);

    // A rupture: no warm lines, so no Crotch, and the others answer coldly.
    stub.state.rupture = true;
    await root.getByRole("navigation", { name: "Game menu" }).getByRole("button", { name: "Story" }).click();
    await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
    await expect(zones.getByRole("button")).toHaveCount(4);
    await expect(zones.getByRole("button", { name: "Crotch" })).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

test("Otome Hearth Home touch: a pack cached from before Heat was lowered brings no Crotch in an SFW story", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub({ heat: "sfw", crotchLines: true });
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(NOTE);
  const zones = root.getByRole("group", { name: "Touch Ilvar Thorne" });
  await expect(zones.getByRole("button")).toHaveCount(4);
  await expect(zones.getByRole("button", { name: "Crotch" })).toHaveCount(0);
});

test("Otome Forge phone: a thread with typing, his sticker, her sticker and Close and remember", async ({
  page,
}, testInfo) => {
  // #2044's sticker steps (the unlock notice's 4 s, the picker by touch and keyboard) make this the longest phone walk.
  test.setTimeout(180_000);
  await page.emulateMedia({ colorScheme: "dark" });
  // A summary that failed: its banner stays above every screen of the walk, and the sticker notice lands below it.
  const stub = createHomeStub({
    memory: {
      phase: "error",
      retryable: true,
      reason: "generation-failed",
      recordCount: 1,
      message: "This model's maximum context length is 8192 tokens.",
      noConnection: false,
      unsummarized: 1,
    },
  });
  stub.stickerState.unlock = true;
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);

  // The Messages button opens the threads: one per love interest, his with its unread message.
  await root.getByRole("button", { name: /Messages/ }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Messages" })).toBeFocused();
  const threads = root.locator(".of-threads");
  const row = threads.getByRole("button", { name: /Ilvar Thorne/ });
  await expect(row).toContainText("The light was on again.");
  await expect(row).toContainText("1 unread");
  await expect(threads.getByRole("button", { name: /Cassian/ })).toContainText("No messages yet.");
  // #2044: the phone opened with images on starts her stickers once, and his newly painted one is announced.
  await expect.poll(() => posts(stub, `/runs/${RUN}/stickers`).length).toBe(1);
  const notice = root.locator(".of-toasts--app");
  await expect(notice).toHaveAttribute("role", "status");
  await expect(notice).toContainText("You unlocked a new sticker · Ilvar Thorne");
  const banner = root.locator(".of-memory-banner");
  await expect(banner.getByRole("alert")).toContainText("A story summary failed");
  const [noticeBox, bannerBox] = await Promise.all([
    root.locator(".of-toasts--app .of-toast").first().boundingBox(),
    banner.boundingBox(),
  ]);
  expect(noticeBox!.y, "the notice leaves the banner's Retry in view").toBeGreaterThanOrEqual(
    bannerBox!.y + bannerBox!.height,
  );
  await page.screenshot({ path: testInfo.outputPath("03-sticker-unlocked.png") });
  await expect(root.locator(".of-toasts--app .of-toast")).toHaveCount(0, { timeout: 8_000 });
  await row.click();
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();

  // That he remembers the closed conversation and the line he keeps from it, never the summary written for his
  // prompts; then the open one. His new message is marked seen.
  const log = root.getByRole("list", { name: "Messages with Ilvar Thorne" });
  await expect(log).toContainText("Remembered by Ilvar Thorne");
  await expect(log).toContainText("Where else would I be.");
  await expect(log).not.toContainText("She asked where he was; he pretended not to be pleased.");
  await expect.poll(() => posts(stub, "/seen").at(-1)?.body?.last).toBe("m-a3");

  // He types, then his messages arrive one at a time: words, then his face as a sticker. Her own words leave the box
  // with the message, and no reply is suggested to her.
  const box = root.getByRole("textbox", { name: "Message Ilvar Thorne" });
  await box.fill("Did you sleep at all?");
  await root.getByRole("button", { name: "Send" }).click();
  await expect(box).toHaveValue("");
  await expect(root.locator(".of-typing")).toBeVisible();
  await expect(root.locator('.of-bubble-row[data-who="player"]').last()).toContainText("Did you sleep at all?");
  await expect(log.getByText("Barely. The data kept me company.")).toBeVisible();
  await expect(log.getByRole("img", { name: "Sticker: Tender" }).last()).toBeVisible();
  await expect(root.locator(".of-typing")).toHaveCount(0);
  const sent = posts(stub, "/send")[0]!.body!;
  expect(sent).toMatchObject({ text: "Did you sleep at all?" });
  expect(sent.id).toMatch(/^[a-z0-9][a-z0-9-]{7,59}$/u);
  await page.screenshot({ path: testInfo.outputPath("04-thread.png") });

  // She writes her own reply: nothing offers one.
  await expect(root.locator(".of-suggestions")).toHaveCount(0);
  await box.fill("Go to sleep, Ilvar.");
  await root.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log.getByText("Noted.")).toBeVisible();
  expect(posts(stub, "/send")[1]!.body).toMatchObject({ text: "Go to sleep, Ilvar." });
  await box.fill("Half a thought");
  // His own sticker (his bracketed [ilvar_thorne_smug]) shows whole as its cut-out.
  const smug = log.getByRole("img", { name: "Sticker: Smug" });
  await expect(smug).toHaveAttribute("src", HIS_SMUG);
  await expect(smug).toHaveAttribute("data-kind", "chibi");

  // Her sticker: her own five (the laugh painted, the rest the built-in set), then his two.
  await expect(root.locator(".of-typing")).toHaveCount(0);
  await root.getByRole("button", { name: "Stickers" }).click();
  const yours = root.getByRole("group", { name: "Your stickers" });
  const his = root.getByRole("group", { name: "Ilvar Thorne’s stickers" });
  await expect(yours.getByRole("button")).toHaveCount(5);
  await expect(yours.getByRole("button", { name: "Attach the Laughing sticker" }).locator("img")).toHaveAttribute(
    "src",
    HER_LAUGH,
  );
  await expect(yours.getByRole("button", { name: "Attach the Pouting sticker" })).toHaveAttribute(
    "data-kind",
    "builtin",
  );
  await expect(his.getByRole("button")).toHaveCount(2);
  await expect(his.getByRole("button", { name: "Attach the Pensive sticker" })).toBeVisible();
  await expect(root.getByRole("button", { name: "Attach the Flustered sticker" })).toHaveCount(0);
  // 44 px targets (the Stickers button and Send too), and the panel stays on the stage.
  for (const target of [
    yours.getByRole("button").first(),
    root.getByRole("button", { name: "Stickers" }),
    root.getByRole("button", { name: "Send", exact: true }),
  ]) {
    const box = (await target.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // A solid panel: the messages behind it never show through its titles or the cut-outs (glass inside the composer's
  // glass never blurs them).
  const surface = await root.locator(".of-sticker-panel").evaluate((element) => {
    const style = getComputedStyle(element);
    const parts = style.backgroundColor.match(/[\d.]+/gu)!.map(Number);
    return { alpha: parts.length > 3 ? parts[3]! : 1, blur: style.backdropFilter };
  });
  expect(surface.alpha).toBeGreaterThanOrEqual(0.95);
  expect(surface.blur).toBe("none");
  await page.screenshot({ path: testInfo.outputPath("04b-sticker-picker.png") });
  // An iPhone never focuses a pressed button: the press gives focus to the nearest focusable ancestor (the Engine's
  // main), which closed the panel before the tap's click landed, so a tapped sticker never sent. Every press is
  // answered that way here, unless the picker keeps its focus.
  await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("main")!;
    // WebKit focuses it on a press; Chromium only once it is focusable.
    main.tabIndex = -1;
    const press = (event: MouseEvent) => {
      if (!event.defaultPrevented) main.focus();
    };
    document.addEventListener("mousedown", press);
    Object.assign(window, { iosPress: press });
  });
  await yours.getByRole("button", { name: "Attach the Laughing sticker" }).click();
  await page.evaluate(() => {
    document.removeEventListener(
      "mousedown",
      (window as unknown as { iosPress: (event: MouseEvent) => void }).iosPress,
    );
    document.querySelector<HTMLElement>("main")!.removeAttribute("tabindex");
  });
  // The pressed sticker leaves with its panel: focus goes on to the message box, never to the page. It is attached to
  // the message, not sent: nothing goes until Send, and then the words and the sticker go together as one message.
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("Half a thought");
  const attached = root.locator(".of-attached-sticker");
  await expect(attached).toContainText("Sticker attached: Laughing");
  await expect(attached.getByRole("img", { name: "Sticker: Laughing" })).toHaveAttribute("src", HER_LAUGH);
  expect(posts(stub, "/send")).toHaveLength(2);
  // Remove takes it off; picking again puts it back.
  await attached.getByRole("button", { name: "Remove the sticker" }).click();
  await expect(attached).toHaveCount(0);
  await expect(box).toBeFocused();
  await root.getByRole("button", { name: "Stickers" }).click();
  await yours.getByRole("button", { name: "Attach the Laughing sticker" }).click();
  await expect(attached).toContainText("Sticker attached: Laughing");
  await root.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => posts(stub, "/send").length).toBe(3);
  expect(posts(stub, "/send")[2]!.body).toMatchObject({ text: "Half a thought", sticker: "you:laugh" });
  await expect(attached).toHaveCount(0);
  await expect(box).toHaveValue("");
  // One bubble holds both.
  const both = log.getByRole("listitem").filter({ hasText: "Half a thought" }).last();
  await expect(both.getByRole("img", { name: "Sticker: Laughing" })).toHaveAttribute("src", HER_LAUGH);
  await box.fill("Half a thought");
  // By keyboard, once his reply has landed (the picker waits while he writes): it opens on its first sticker, and
  // Escape closes it and gives focus back.
  await expect(root.locator(".of-typing")).toHaveCount(0);
  await expect(root.getByRole("button", { name: "Stickers" })).toHaveAttribute("aria-disabled", "false");
  await root.getByRole("button", { name: "Stickers" }).focus();
  await page.keyboard.press("Enter");
  await expect(yours.getByRole("button", { name: "Attach the Laughing sticker" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(root.getByRole("button", { name: "Stickers" })).toBeFocused();
  await expect(yours).toHaveCount(0);
  // Closing it from its button gives focus back to the button too, never to the page.
  await root.getByRole("button", { name: "Stickers" }).click();
  await expect(yours.getByRole("button", { name: "Attach the Laughing sticker" })).toBeFocused();
  await root.getByRole("button", { name: "Stickers" }).click();
  await expect(yours).toHaveCount(0);
  await expect(root.getByRole("button", { name: "Stickers" })).toBeFocused();

  // Her words fail to send and the server never saved them: they come back to the box, unsent.
  await expect(root.locator(".of-typing")).toHaveCount(0);
  // Enter starts a new line and sends nothing, on a phone and on a computer alike: only Send sends.
  await box.press("End");
  await box.press("Enter");
  await expect(box).toHaveValue("Half a thought\n");
  await box.press("Shift+Enter");
  await expect(box).toHaveValue("Half a thought\n\n");
  expect(posts(stub, "/send")).toHaveLength(3);
  await box.fill("Half a thought");
  stub.state.sendFailures = 1;
  await root.getByRole("button", { name: "Send", exact: true }).click();
  // The thread's own alert, beside the memory banner's.
  await expect(root.locator(".of-screen").getByRole("alert")).toContainText(catalog["ui.otomeForge.errors.unknown"]!);
  await expect(box).toHaveValue("Half a thought");
  expect(posts(stub, "/send")).toHaveLength(4);

  // Close and remember: the conversation becomes his memory, and affection is earned once. A close refused before it
  // starts says so, and the dialog opened again starts clean.
  await expect(root.locator(".of-typing")).toHaveCount(0);
  stub.state.closeFailures = 1;
  await root.getByRole("button", { name: "Close and remember" }).click();
  const dialog = page.getByRole("dialog", { name: "Close and remember?" });
  await expect(dialog).toContainText("Ilvar Thorne");
  await dialog.getByRole("button", { name: "Close and remember" }).click();
  await expect(dialog.getByRole("alert")).toContainText(catalog["ui.otomeForge.errors.busy"]!);
  await dialog.getByRole("button", { name: "Not yet" }).click();
  await expect(dialog).toHaveCount(0);
  await root.getByRole("button", { name: "Close and remember" }).click();
  await expect(dialog).toContainText("Ilvar Thorne");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  // Accepted, the player is back in Messages at once while the memory is written in the background.
  let remember = () => {};
  stub.state.closeHold = new Promise<void>((done) => (remember = done));
  await dialog.getByRole("button", { name: "Close and remember" }).click();
  await expect(dialog).toHaveCount(0);
  const ilvarRow = root.locator(".of-threads").getByRole("button", { name: /Ilvar Thorne/ });
  await expect(ilvarRow).toContainText(catalog["ui.otomeForge.phone.closing"]!);
  await expect(ilvarRow).toBeFocused();
  // Opened meanwhile, his thread says so, and sending waits until it lands; Close does nothing.
  await ilvarRow.click();
  await expect(
    root.getByRole("status").filter({ hasText: "Ilvar Thorne is remembering this conversation." }),
  ).toBeVisible();
  await expect(root.getByRole("button", { name: "Send", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(root.getByRole("button", { name: "Close and remember" })).toHaveAttribute(
    "title",
    "Wait until this conversation is remembered.",
  );
  await root.getByRole("button", { name: "All messages" }).click();
  await expect(ilvarRow).toContainText(catalog["ui.otomeForge.phone.closing"]!);
  remember();
  // The list reads itself again until it lands, then says once what it earned.
  await expect(ilvarRow).toContainText("+5 affection");
  await expect(ilvarRow).not.toContainText(catalog["ui.otomeForge.phone.closing"]!);
  expect(posts(stub, "/close")).toHaveLength(2); // The one refused, then the one that landed.
  await page.screenshot({ path: testInfo.outputPath("05-remembered.png") });
  await ilvarRow.click();
  await expect(log).toContainText("Barely.");
  await expect(log).not.toContainText("She wrote late; he admitted he had not slept.");

  // Back to the threads, focus on his row; the affection was said once.
  await root.getByRole("button", { name: "All messages" }).click();
  await expect(ilvarRow).toBeFocused();
  await expect(ilvarRow).not.toContainText("+5 affection");

  // A thread opened from the list is still open after Settings and back, and its Back still leads to his row.
  await root
    .locator(".of-threads")
    .getByRole("button", { name: /Ilvar Thorne/ })
    .click();
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();
  await root.getByRole("button", { name: "Settings", exact: true }).click();
  await root.getByRole("button", { name: "Back", exact: true }).click();
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();
  // Both closed conversations still show that he remembers them, and only that.
  await expect(log.locator(".of-thread-divider")).toHaveCount(2);
  await expect(log).not.toContainText("She wrote late; he admitted he had not slept.");
  await root.getByRole("button", { name: "All messages" }).click();
  await expect(root.locator(".of-threads").getByRole("button", { name: /Ilvar Thorne/ })).toBeFocused();
  expect(pageErrors).toEqual([]);
});

test("Otome Forge phone: a reply that lands after the player left his thread is there when it opens again; Close says why it waits", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await engineStaleTime(page);
  await root.getByRole("button", { name: /Messages/ }).click();
  const row = root.locator(".of-threads").getByRole("button", { name: /Ilvar Thorne/ });
  await expect(row).toContainText("The light was on again.");
  await row.click();
  const log = root.getByRole("list", { name: "Messages with Ilvar Thorne" });
  await expect(log).toContainText("The light was on again.");

  // She sends, then goes back to the thread list while his reply is still being written.
  let release = () => {};
  stub.state.hold = new Promise<void>((done) => (release = done));
  await root.getByRole("textbox", { name: "Message Ilvar Thorne" }).fill("Still up?");
  await root.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => stub.state.replying).toBe(true);
  // Meanwhile Close waits for his reply, and says so: there is a conversation to remember.
  const close = root.getByRole("button", { name: "Close and remember" });
  await expect(close).toHaveAttribute("aria-disabled", "true");
  await expect(close).toHaveAttribute("title", "Wait until Ilvar Thorne has finished writing.");
  await expect(close).toHaveAccessibleDescription("Wait until Ilvar Thorne has finished writing.");
  await root.getByRole("button", { name: "All messages" }).click();
  await expect(row).toContainText("Ilvar Thorne is typing…");
  const replied = page.waitForResponse((response) => response.url().endsWith(`/phone/${ILVAR}/send`));
  release();
  await replied;
  // The list reads itself again until he is done, and its preview moves to his last message (his sticker).
  await expect(row).toContainText(/Sticker: tender/iu);
  // Opened again inside the Engine's 30 s cache: the server's page, with her message and his reply.
  await row.click();
  await expect(log).toContainText("Still up?");
  await expect(log).toContainText("Barely. The data kept me company.");
  await expect(close).toHaveAttribute("aria-disabled", "false");
  // Only a thread with no open conversation has nothing to remember.
  await root.getByRole("button", { name: "All messages" }).click();
  await root
    .locator(".of-threads")
    .getByRole("button", { name: /Cassian/ })
    .click();
  await expect(root.getByRole("heading", { level: 1, name: "Cassian" })).toBeFocused();
  await expect(close).toHaveAttribute("aria-disabled", "true");
  await expect(close).toHaveAttribute("title", "There is nothing new to remember yet.");
  await expect(close).toHaveAccessibleDescription("There is nothing new to remember yet.");
});

test("Otome Forge phone: a close that fails in the background says why with Try again, focus stays on his row, and Home's affection follows the landing", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  stub.state.backgroundFailures = 2;
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await engineStaleTime(page);
  await root.getByRole("button", { name: /Messages/ }).click();
  const row = root.locator(".of-threads").getByRole("button", { name: /Ilvar Thorne/ });
  await row.click();
  await root.getByRole("button", { name: "Close and remember" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close and remember" }).click();
  // Back in Messages; the summary failed, so the conversation is still open, with why and Try again under his row.
  await expect(row).toBeFocused();
  const failed = "This conversation wasn’t remembered, so it’s still open.";
  const reason = root.locator(".of-threads").getByRole("alert").filter({ hasText: failed });
  await expect(reason).toContainText(catalog["ui.otomeForge.errors.declined"]!);
  // His thread says so too; its Try again goes back to Messages, as Close does, and focus to his row.
  await row.click();
  await expect(root.getByRole("alert").filter({ hasText: failed })).toBeVisible();
  await root.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(row).toBeFocused();
  expect(posts(stub, "/close")).toHaveLength(2);
  // It failed again: Try again in the list, and focus stays on his row while it is remembered.
  await expect(reason).toBeVisible();
  let remember = () => {};
  stub.state.closeHold = new Promise<void>((done) => (remember = done));
  stub.state.landedLevel = 3;
  await reason.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(row).toContainText(catalog["ui.otomeForge.phone.closing"]!);
  await expect(reason).toHaveCount(0);
  await expect(row).toBeFocused();
  // Home before it lands: the affection it earned shows there once it does, with no visit to Messages.
  await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
  remember();
  await root.getByRole("button", { name: "Who’s home" }).click();
  const picker = page.getByRole("dialog", { name: "Who’s home" });
  await expect(picker.getByRole("button", { name: /Ilvar Thorne/ })).toContainText("Affection 3");
  await page.keyboard.press("Escape");
  // Messages still says once what it earned.
  await root.getByRole("button", { name: /Messages/ }).click();
  await expect(row).toContainText("+5 affection");
  expect(posts(stub, "/close")).toHaveLength(3);
});

test("Otome Forge phone: Home's affection follows each close that lands, while another is still remembered", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  // Cassian's thread holds an open conversation, and his close is remembered for the whole test.
  const base = `/api/otome-forge/runs/${RUN}/phone`;
  let cassianClosing = false;
  const answer = stub.answer;
  stub.answer = async (call) => {
    if (call.path === `${base}/${CASSIAN}/close`) {
      stub.calls.push(call);
      cassianClosing = true;
      return { status: 200, json: { remembering: true, start: 0 } };
    }
    if (call.path === `${base}/${CASSIAN}/seen`) return { status: 200, json: {} };
    const response = await answer(call);
    const json = response.json as Json;
    const open = [
      { id: "m-c1", who: "player", text: "Are you at the docks?", at: new Date(Date.now() - 120_000).toISOString() },
      { id: "m-c2", who: "li", text: "Always.", at: new Date(Date.now() - 60_000).toISOString() },
    ];
    const closing = cassianClosing ? { closing: {} } : {};
    if (call.path === base) {
      const row = json.threads.find((thread: Json) => thread.li === CASSIAN);
      Object.assign(row, { last: open.at(-1), ...closing });
    }
    if (call.path === `${base}/${CASSIAN}`) {
      // His page, without what Ilvar's close says.
      const { closing: _ilvars, remembered: _his, ...rest } = json;
      response.json = {
        ...rest,
        messages: open.map((m) => ({ ...m, archived: false })),
        activeCount: 2,
        seenAt: open[1]!.at,
        ...closing,
      };
    }
    return response;
  };
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await engineStaleTime(page);
  await root.getByRole("button", { name: /Messages/ }).click();
  const threads = root.locator(".of-threads");
  const closeFrom = async (name: RegExp) => {
    await threads.getByRole("button", { name }).click();
    await root.getByRole("button", { name: "Close and remember" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close and remember" }).click();
    await expect(threads.getByRole("button", { name })).toContainText(catalog["ui.otomeForge.phone.closing"]!);
  };
  let remember = () => {};
  stub.state.closeHold = new Promise<void>((done) => (remember = done));
  stub.state.landedLevel = 3;
  await closeFrom(/Ilvar Thorne/);
  await closeFrom(/Cassian/);
  expect(posts(stub, "/close")).toHaveLength(2);
  // Home while both are remembered: Ilvar's lands, and his affection shows there while Cassian's is still remembered.
  await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
  remember();
  await root.getByRole("button", { name: "Who’s home" }).click();
  const picker = page.getByRole("dialog", { name: "Who’s home" });
  await expect(picker.getByRole("button", { name: /Ilvar Thorne/ })).toContainText("Affection 3");
  await page.keyboard.press("Escape");
  await root.getByRole("button", { name: /Messages/ }).click();
  await expect(threads.getByRole("button", { name: /Ilvar Thorne/ })).toContainText("+5 affection");
  await expect(threads.getByRole("button", { name: /Cassian/ })).toContainText(catalog["ui.otomeForge.phone.closing"]!);
});

test("Otome Forge phone: a close sent from Home's Reply shows its affection on Home before Messages was ever read", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  // Messages' first read waits until the player is back Home and the close has landed.
  let answerList = () => {};
  const listHeld = new Promise<void>((done) => (answerList = done));
  const answer = stub.answer;
  stub.answer = async (call) => {
    if (call.method === "GET" && call.path === `/api/otome-forge/runs/${RUN}/phone`) await listHeld;
    return answer(call);
  };
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await engineStaleTime(page);
  let remember = () => {};
  stub.state.closeHold = new Promise<void>((done) => (remember = done));
  stub.state.landedLevel = 3;
  try {
    await root
      .getByRole("article", { name: "A note from Ilvar Thorne" })
      .getByRole("button", { name: "Reply" })
      .click();
    await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();
    await root.getByRole("button", { name: "Close and remember" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close and remember" }).click();
    await expect.poll(() => posts(stub, "/close").length).toBe(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Home while nothing has read Messages yet: it lands, then the list answers with it landed.
    await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
    remember();
  } finally {
    answerList();
  }
  await root.getByRole("button", { name: "Who’s home" }).click();
  const picker = page.getByRole("dialog", { name: "Who’s home" });
  await expect(picker.getByRole("button", { name: /Ilvar Thorne/ })).toContainText("Affection 3");
  await page.keyboard.press("Escape");
  // Messages still says once what it earned.
  await root.getByRole("button", { name: /Messages/ }).click();
  await expect(root.locator(".of-threads").getByRole("button", { name: /Ilvar Thorne/ })).toContainText("+5 affection");
});

test("Otome Forge phone: a list read already on its way when a close is accepted never stops Home following it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  // Messages' first read answers with the phone as it was when it was asked, once the close has been accepted.
  const list = `/api/otome-forge/runs/${RUN}/phone`;
  let reads = 0;
  let answerList = () => {};
  const listHeld = new Promise<void>((done) => (answerList = done));
  const answer = stub.answer;
  stub.answer = async (call) => {
    if (call.method !== "GET" || call.path !== list || ++reads > 1) return answer(call);
    const before = await answer(call);
    await listHeld;
    return before;
  };
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await engineStaleTime(page);
  let remember = () => {};
  stub.state.closeHold = new Promise<void>((done) => (remember = done));
  stub.state.landedLevel = 3;
  try {
    // Messages is left before its list answers, then his thread opens from Home's Reply.
    await root.getByRole("button", { name: /Messages/ }).click();
    await expect.poll(() => reads).toBe(1);
    await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
    await root
      .getByRole("article", { name: "A note from Ilvar Thorne" })
      .getByRole("button", { name: "Reply" })
      .click();
    await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeFocused();
    await root.getByRole("button", { name: "Close and remember" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close and remember" }).click();
    await expect.poll(() => posts(stub, "/close").length).toBe(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await root.getByRole("button", { name: "Home with Ilvar Thorne" }).click();
    remember();
  } finally {
    // The read from before the close answers now, with no close in it.
    answerList();
  }
  await root.getByRole("button", { name: "Who’s home" }).click();
  const picker = page.getByRole("dialog", { name: "Who’s home" });
  await expect(picker.getByRole("button", { name: /Ilvar Thorne/ })).toContainText("Affection 3");
});

test("Otome Forge daily messages: the first heartbeat reads nothing again for an old message; a new one reads Home again", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Settings → Connections' daily messages on, and one that landed yesterday, long before Home was read. `events`
  // keeps, in order, each heartbeat with the message it named and each read of Home.
  const stub = createHomeStub();
  const OLD = "2026-11-01T08:00:00.000Z";
  const NEW = "2026-11-02T08:00:00.000Z";
  let latest = OLD;
  const events: string[] = [];
  const answer = stub.answer;
  stub.answer = async (call) => {
    if (call.path === `/api/otome-forge/runs/${RUN}/phone/due`) {
      stub.calls.push(call);
      events.push(`due ${latest}`);
      return { status: 200, json: { status: "waiting", latest: { li: ILVAR, at: latest } } };
    }
    if (call.method === "GET" && call.path.endsWith("/home")) events.push("home");
    const response = await answer(call);
    if (call.path === `/api/otome-forge/runs/${RUN}`) (response.json as Json).view.world.dailyMessages = 3;
    return response;
  };
  await page.clock.install();
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(NOTE);
  /** Moves the page's clock a minute at a time until the heartbeat has named `at`. */
  const heartbeat = (at: string) =>
    expect
      .poll(
        async () => {
          await page.clock.fastForward(60_000);
          return events.includes(`due ${at}`);
        },
        { intervals: [250] },
      )
      .toBe(true);
  // The first heartbeat names the old message: Home already read it, so nothing is read again.
  await heartbeat(OLD);
  // A new one lands: the next heartbeat reads Home again, once.
  latest = NEW;
  await heartbeat(NEW);
  await expect.poll(() => events.lastIndexOf("home")).toBeGreaterThan(events.indexOf(`due ${NEW}`));
  const heard = events.slice(events.indexOf(`due ${OLD}`));
  expect(heard.filter((event) => event === "home")).toHaveLength(1);
});

test("Otome Forge phone: his thread's header keeps Close beside his name on one row, at every width in both looks", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await root.getByRole("button", { name: /Messages/ }).click();
  await root
    .locator(".of-threads")
    .getByRole("button", { name: /Ilvar Thorne/ })
    .click();
  const title = root.getByRole("heading", { level: 1, name: "Ilvar Thorne" });
  await expect(title).toBeFocused();
  // Its label is just "Close"; its accessible name and tooltip still say it remembers the talk.
  const close = root.getByRole("button", { name: "Close and remember" });
  await expect(close).toHaveText("Close");
  await expect(close).toHaveAttribute("title", "Close and remember");
  const back = root.getByRole("button", { name: "All messages" });
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [1280, 800],
  ] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, reducedMotion: colorScheme === "dark" ? "reduce" : "no-preference" });
      const where = `${width} px, ${colorScheme}`;
      await expect(close).toBeInViewport();
      const [head, name, button, backButton] = await Promise.all(
        [root.locator(".of-thread-head"), title, close, back].map(async (item) => (await item.boundingBox())!),
      );
      const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
      // One row: Close, the back button and his name share a line, and the header is no taller than one control.
      expect(Math.abs(middle(button!) - middle(name!)), where).toBeLessThan(8);
      expect(Math.abs(middle(backButton!) - middle(name!)), where).toBeLessThan(8);
      expect(head!.height, where).toBeLessThan(64);
      expect(button!.x, where).toBeGreaterThan(name!.x + name!.width - 1);
      expect(head!.x + head!.width, where).toBeLessThanOrEqual(width);
      // 44 px touch targets.
      for (const target of [button!, backButton!]) {
        expect(target.height, where).toBeGreaterThanOrEqual(44);
        expect(target.width, where).toBeGreaterThanOrEqual(44);
      }
      // His name never wraps: it ends in an ellipsis when it runs out of room.
      const fits = await title.evaluate((element) => ({
        lines: Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)),
        clipped: element.scrollWidth > element.clientWidth,
        ellipsis: getComputedStyle(element).textOverflow,
      }));
      expect(fits.lines, where).toBe(1);
      expect(fits.ellipsis, where).toBe("ellipsis");
      if (width === 320) expect(fits.clipped, where).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`thread-head-${width}-${colorScheme}.png`) });
    }
  }
  // Keyboard: from his name, Tab reaches Close, and Enter opens its dialog.
  await title.focus();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Close and remember?" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // "You unlocked a new sticker" landing once the close is remembered (back in Messages, which reads the run
  // again then) sits below the top bar, so its controls stay in view.
  await page.setViewportSize({ width: 320, height: 640 });
  stub.stickerState.unlock = true;
  await close.click();
  await dialog.getByRole("button", { name: "Close and remember" }).click();
  await expect(root.locator(".of-threads")).toBeVisible();
  const toast = root.locator(".of-toasts--app .of-toast");
  await expect(toast).toContainText("You unlocked a new sticker · Ilvar Thorne");
  const [toastBox, headBox] = await Promise.all([toast.boundingBox(), root.locator(".of-topbar").boundingBox()]);
  expect(toastBox!.y).toBeGreaterThanOrEqual(headBox!.y + headBox!.height);
  await page.screenshot({ path: testInfo.outputPath("thread-head-sticker-notice.png") });
  expect(pageErrors).toEqual([]);
});

test("Otome Forge Home without images, at reduced motion, during a rupture: initials, cold lines, Rough day", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const stub = createHomeStub({ images: false, rupture: true, noteFailures: 1 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await recordSpeech(page);

  // His initials on his accent colour before the gradient alone, with labelled tap buttons; nothing breathes, drifts or
  // follows the pointer.
  await expect(root.locator(".of-home-l0")).toHaveCount(1);
  await expect(root.locator(".of-home-backdrop")).toHaveCount(0);
  // A rupture: before his note, his face is cold (named, as nothing is painted).
  const figure = root.getByRole("img", { name: "Ilvar Thorne, cold", exact: true });
  await expect(figure).toHaveText("IT");
  const breathe = root.locator(".of-figure-breathe");
  expect(await breathe.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  const home = root.locator(".of-home");
  const box = (await home.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2);
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.8);
  expect(await root.locator(".of-figure-parallax").evaluate((element) => getComputedStyle(element).transform)).toBe(
    "none",
  );

  // The note failed once: Home says so and waits for Try again (no second request by itself).
  const note = root.getByRole("article", { name: "A note from Ilvar Thorne" });
  await expect(note).toContainText("Ilvar Thorne’s note could not be written.");
  await page.waitForTimeout(600);
  expect(posts(stub, "/home/note")).toHaveLength(1);
  await note.getByRole("button", { name: "Try again" }).click();
  await expect(note).toContainText(NOTE);
  expect(posts(stub, "/home/note")).toHaveLength(2);

  // A rupture: every tap is one of the cold lines (the catalog's, as his pack doesn't exist yet). No request.
  const requests = apiRequests(page);
  await root.getByRole("group", { name: "Touch Ilvar Thorne" }).getByRole("button", { name: "Hand" }).click();
  const bubble = root.locator(".of-home-bubble");
  await expect(bubble).toHaveAttribute("data-mode", "cold");
  expect(fallback("cold")).toContain(await bubble.textContent());

  // Rough day: one of the catalog's comfort lines, with no model call.
  await root.getByRole("button", { name: "Rough day", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "For a rough day" });
  const comfort = fallback("comfort").map((line) => `“${line}”`);
  expect(comfort).toContain(await sheet.locator(".of-comfort-line").textContent());
  // Played in his voice with no cache key: comfort never lands in the Engine's audio cache.
  const before = (await voiced(page)).length;
  await sheet.getByRole("button", { name: "Hear Ilvar Thorne say it" }).click();
  await expect.poll(async () => (await voiced(page)).length).toBe(before + 1);
  const comfortVoice = (await voiced(page)).at(-1)!;
  expect(comfort).toContain(`“${comfortVoice.text}”`);
  expect(comfortVoice.voice).toBe("Ilvar Voice");
  expect(comfortVoice.cacheKey).toBeUndefined();
  await sheet.getByRole("button", { name: "Another" }).click();
  expect(comfort).toContain(await sheet.locator(".of-comfort-line").textContent());
  await page.screenshot({ path: testInfo.outputPath("06-rough-day.png") });
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(root.getByRole("button", { name: "Rough day", exact: true })).toBeFocused();
  expect(requests).toEqual([]);

  // Who's home: Cassian, saved; his own note is asked for.
  await root.getByRole("button", { name: "Who’s home" }).click();
  await page
    .getByRole("dialog", { name: "Who’s home" })
    .getByRole("button", { name: /Cassian/ })
    .click();
  await expect(root.getByRole("heading", { level: 1, name: "Cassian" })).toBeVisible();
  expect(posts(stub, "/home/set").at(-1)!.body).toMatchObject({ li: CASSIAN });
  await expect(root.getByRole("article", { name: "A note from Cassian" })).toContainText("The canals froze at dawn.");
  await expect(root.getByRole("button", { name: "Home with Cassian" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("07-no-images.png") });
  expect(pageErrors).toEqual([]);
});

test("Otome Hearth Home: Your thoughts… wait for the next chapter, open to change, and Clear lets them go", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const stub = createHomeStub({ images: false });
  stub.state.thoughtsFailures = 1;
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(NOTE);
  const button = root.getByRole("button", { name: "Your thoughts…", exact: true });
  await expect(button).toHaveAttribute("title", "Your thoughts…");
  // It opens only once Home has answered, so waiting thoughts are never replaced unseen.
  await expect(button).toHaveAttribute("aria-disabled", "false");
  await expect(button.locator(".of-tab-dot")).toHaveCount(0);
  // With nothing waiting it says only its own title, never that thoughts wait.
  await expect(button).toHaveAccessibleDescription("Your thoughts…");

  // The window asks about what happened lately; Enter starts a new line and sends nothing.
  await button.click();
  const sheet = page.getByRole("dialog", { name: "Your thoughts…" });
  const field = sheet.getByRole("textbox", { name: "What are your thoughts on what happened lately?" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(sheet).toContainText(
    "The next story chapter takes whatever you write here into account, then lets it go.",
  );
  await expect(sheet.getByRole("button", { name: "Clear" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Send" })).toHaveAttribute("aria-disabled", "true");
  await field.pressSequentially("I want to look into the clock tower.");
  await page.keyboard.press("Enter");
  await field.pressSequentially("And I wish he would hug me.");
  await expect(field).toHaveValue("I want to look into the clock tower.\nAnd I wish he would hug me.");
  await expect(sheet).toContainText("64 / 1000");
  expect(posts(stub, "/home/thoughts")).toHaveLength(0);

  // The first Send fails: the window says so and keeps what was written.
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Your thoughts were not saved.");
  await expect(field).toHaveValue("I want to look into the clock tower.\nAnd I wish he would hug me.");
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(posts(stub, "/home/thoughts").at(-1)!.body).toMatchObject({
    text: "I want to look into the clock tower.\nAnd I wish he would hug me.",
  });
  await expect(root.locator("[aria-live=polite]").filter({ hasText: "Saved for the next story chapter." })).toHaveCount(
    1,
  );
  await expect(button.locator(".of-tab-dot")).toBeVisible();
  await expect(button).toHaveAccessibleDescription("Waiting for the next story chapter");
  await page.screenshot({ path: testInfo.outputPath("thoughts-waiting.png") });

  // Until the next chapter uses them, the window opens with them, and Clear lets them go.
  await button.click();
  await expect(field).toHaveValue("I want to look into the clock tower.\nAnd I wish he would hug me.");
  await sheet.getByRole("button", { name: "Clear" }).click();
  await expect(sheet).toHaveCount(0);
  expect(posts(stub, "/home/thoughts").at(-1)!.body).toMatchObject({ text: "" });
  await expect(button.locator(".of-tab-dot")).toHaveCount(0);
  await expect(button).toHaveAccessibleDescription("Your thoughts…");
  await button.click();
  await expect(field).toHaveValue("");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  expect(posts(stub, "/home/thoughts")).toHaveLength(3);
  expect(pageErrors).toEqual([]);
});

/**
 * Phone sizes from 360 to 430 px wide and 600 to 900 px tall. At 390 × 664 without images the nameplate once covered
 * two of his three tap pills, and the rail covered the edge of a tap zone beside it at common heights.
 */
const PHONE_SIZES = [
  { width: 390, height: 664 },
  { width: 360, height: 600 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 412, height: 900 },
  { width: 430, height: 740 },
];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlaps = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;

/**
 * Every tap zone or pill on Home, and what could cover one: the note, each rail button, the nameplate, the top bar and
 * the dock (its raised Wish too). A target must also take a tap at its centre.
 */
function homeLayout(root: Locator) {
  return root.evaluate((element) => {
    const scope = element.getRootNode() as Document | ShadowRoot;
    const box = (node: Element) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const named = (selector: string, name: (node: Element) => string) =>
      [...element.querySelectorAll(selector)].map((node) => ({ name: name(node), box: box(node) }));
    const label = (node: Element) => (node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 24);
    // #2152: the crotch zone sits over the middle of the hand band, so Hand is probed on its exposed inline end (its
    // start may stop at the cell's edge, beside the rail).
    const crotch = !!element.querySelector('.of-tap-zone[data-zone="crotch"]');
    const targets = [...element.querySelectorAll(".of-tap-zone, .of-tap-pill")].map((node) => {
      const rect = node.getBoundingClientRect();
      const across = crotch && node.matches('.of-tap-zone[data-zone="hand"]') ? 0.9 : 0.5;
      const hit = scope.elementFromPoint(rect.x + rect.width * across, rect.y + rect.height / 2);
      return { name: label(node), box: box(node), hit: !!hit && node.contains(hit) };
    });
    return {
      targets,
      /** How much of the note's own words shows (it scrolls when the stage is short). */
      noteText: element.querySelector(".of-note-text")?.clientHeight ?? 0,
      /** #2087: the taped photo, inside the scrolling text so the words wrap around it. */
      photo: (() => {
        const print = element.querySelector(".of-note-text > .of-note-photo");
        const text = element.querySelector(".of-note-text");
        if (!print || !text) return null;
        const words = text.querySelector("p")!;
        const range = document.createRange();
        range.selectNodeContents(words);
        const first = range.getClientRects()[0];
        const shown = print.getBoundingClientRect();
        const box = text.getBoundingClientRect();
        return {
          left: shown.left,
          right: shown.right,
          top: shown.top,
          lineLeft: first?.left ?? 0,
          lineRight: first?.right ?? 0,
          boxLeft: box.left,
          boxRight: box.right,
        };
      })(),
      // The rail's round buttons share a row at its foot (Remind Me, Your thoughts… of #2127, #2587's Goodnight and the
      // Hearth's door of #2542): each counts as a button of its own.
      rail: named(".of-home-rail > :not(.of-home-rail-row), .of-home-rail-row > *", (node) => `rail: ${label(node)}`),
      covers: [
        ...named(".of-note", () => "note"),
        ...named(".of-home-plate", () => "nameplate"),
        ...named(".of-topbar", () => "top bar"),
        ...named(".of-dock, .of-dock-item", (node) => `dock: ${label(node)}`),
      ],
      /** The line he noticed about her look, on Me. */
      noticed: named(".of-home-noticed .of-noticed", () => "noticed line"),
      /** The figure itself: his art, or the medallion without it. */
      figure: named(".of-figure-img, .of-figure-medallion", () => "figure"),
      body: box(element.querySelector(".of-stage-body")!),
    };
  });
}

/** The same checks on a desktop window, where the stage stands 9:16 in the middle. */
const SIZES = [...PHONE_SIZES, { width: 1280, height: 800 }];

/**
 * #2587: the rail's last four, the round buttons in one row at its foot, on every day alike (the caring message is in
 * the Rough day window, so nothing on the rail comes or goes with the period tracker).
 */
const RAIL_ROW = ["rail: Remind me", "rail: Your thoughts…", "rail: Goodnight", "rail: Hearth"];

// #2087: the same sweep again with a Photo Shoot photo taped into the note. #2152: and under NSFW Heat, with his
// fifth zone (the crotch), over his art, under his initials and under an Engine card's avatar cameo.
for (const [images, photo, nsfw, cameo] of [
  [true, false, false, false],
  [false, false, false, false],
  [true, true, false, false],
  [true, false, true, false],
  [false, false, true, false],
  [true, false, true, true],
] as const) {
  for (const look of nsfw ? (["dark"] as const) : (["dark", "light"] as const)) {
    test(`Otome Forge Home at phone sizes (${cameo ? "card avatar" : images ? "painted" : "no images"}${photo ? ", a photo in the note" : ""}${nsfw ? ", NSFW Heat" : ""}, ${look === "dark" ? "Midnight" : "Pearl"}): nothing covers a tap zone or pill`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: look });
      const stub = createHomeStub({ images, photo, heat: nsfw ? "explicit" : "sfw", cameo });
      // Without images his lines are the catalog's, so the crotch needs a pack of his own.
      if (nsfw && !images) {
        const answer = stub.answer;
        stub.answer = async (call) => {
          const response = await answer(call);
          if (/\/lis\/[^/]+\/lines$/u.test(call.path)) {
            const pool = { morning: HIS_LINES.crotch, day: HIS_LINES.crotch, night: HIS_LINES.crotch };
            (response.json as Json).tap = { crotch: pool };
          }
          return response;
        };
      }
      await stubRoutes(page, stub, []);
      const root = await openHome(page);
      await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(NOTE);
      const count = nsfw ? 5 : 4;
      const pills = !images || cameo;
      await expect(root.locator(pills ? ".of-tap-pill" : ".of-tap-zone")).toHaveCount(count);

      await expect(root.getByRole("button", { name: "Remind me" })).toBeVisible();
      await expect(root.getByRole("button", { name: "Caring message" })).toHaveCount(0);
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const layout = await homeLayout(root);
        const at = `${size.width}x${size.height}`;
        expect(layout.targets, at).toHaveLength(count);
        // Four or five pills wrap to two rows at most (the medallion keeps room for two), never more.
        if (pills) {
          const rows = new Set(layout.targets.map((target) => Math.round(target.box.y))).size;
          expect(rows, `pill rows at ${at}`).toBeLessThanOrEqual(2);
        }
        // #2587: Goodnight stands third in the row, and the Hearth's door (#2542) last.
        expect(layout.rail, at).toHaveLength(8);
        expect(layout.rail.map((button) => button.name).slice(4), at).toEqual(RAIL_ROW);
        // He shows, art or medallion: on the real Engine's 360 x 600 stage his cell once kept 128 px while its
        // cqh read 0, and he shrank to nothing.
        expect(layout.figure, at).toHaveLength(1);
        expect(layout.figure[0].box.width >= 24 && layout.figure[0].box.height >= 24, `his figure shows at ${at}`).toBe(
          true,
        );
        // The note keeps at least a line of its words in view.
        expect(layout.noteText, `the note's words at ${at}`).toBeGreaterThanOrEqual(24);
        if (photo) {
          // The print is inside the note's text, at its end, and its first line of words stops before it.
          expect(layout.photo, `the photo in the note at ${at}`).not.toBeNull();
          expect(layout.photo!.lineRight, `the first line wraps around the photo at ${at}`).toBeLessThanOrEqual(
            layout.photo!.left + 1,
          );
          expect(layout.photo!.right, `the photo stays in the note at ${at}`).toBeLessThanOrEqual(
            layout.photo!.boxRight + 1,
          );
        } else {
          expect(layout.photo, at).toBeNull();
        }
        for (const target of layout.targets) {
          const big = target.box.width >= 24 && target.box.height >= 24;
          expect(big, `${target.name} is at least 24 px square at ${at}`).toBe(true);
          expect(target.hit, `${target.name} takes a tap at ${at}`).toBe(true);
          const inside =
            target.box.x >= layout.body.x - 0.5 &&
            target.box.y >= layout.body.y - 0.5 &&
            target.box.x + target.box.width <= layout.body.x + layout.body.width + 0.5 &&
            target.box.y + target.box.height <= layout.body.y + layout.body.height + 0.5;
          expect(inside, `${target.name} on the stage at ${at}`).toBe(true);
          for (const cover of [...layout.covers, ...layout.rail]) {
            expect(overlaps(target.box, cover.box), `${cover.name} over ${target.name} at ${at}`).toBe(false);
          }
        }
        // Every rail button, the round ones included: clear of the note (its Play and Reply inside it), the nameplate,
        // the top bar and the dock.
        for (const button of layout.rail) {
          for (const cover of layout.covers) {
            expect(overlaps(button.box, cover.box), `${cover.name} and ${button.name} at ${at}`).toBe(false);
          }
        }
      }
    });
  }
}

for (const cleanup of ["pending", "failed"] as const) {
  test(`Otome Hearth phone: an old face sticker in a bubble keeps its original face when cleanup is ${cleanup}`, async ({
    page,
  }, testInfo) => {
    const stub = createHomeStub({ faceCutouts: true });
    stub.notes.set(ILVAR, {
      li: ILVAR,
      dayKey: new Date().toISOString().slice(0, 10),
      text: NOTE,
      face: "tender",
      mood: { word: "fond", reason: "You came back" },
      curt: false,
      at: new Date().toISOString(),
    });
    const answer = stub.answer;
    stub.answer = async (call) => {
      const response = await answer(call);
      if (call.path === `/api/otome-forge/runs/${RUN}`) {
        const view = (response.json as Json).view;
        Object.assign(view.lis[0], { portrait: PORTRAIT_CUT, expressions: { tender: TENDER }, cut: [PORTRAIT_CUT] });
        view.cutoutsPending = cleanup === "pending";
      }
      if (call.path.endsWith("/home")) {
        (response.json as Json).faces = {
          tender: { url: TENDER, cutoutState: cleanup === "pending" ? "pending" : "uncut" },
        };
      }
      if (call.path === `/api/otome-forge/runs/${RUN}/phone/${ILVAR}`) {
        const messages = (response.json as Json).messages;
        Object.assign(messages.at(-1), { text: "", sticker: "tender" });
      }
      return response;
    };
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await stubRoutes(page, stub, []);
    const root = await openHome(page);
    await expect(root.locator(".of-figure-img").last()).toHaveAttribute("src", PORTRAIT_CUT);
    await expect(root.locator(`.of-figure-img[src="${TENDER}"]`)).toHaveCount(0);
    await root.getByRole("button", { name: /Messages/ }).click();
    await root
      .locator(".of-threads")
      .getByRole("button", { name: /Ilvar Thorne/ })
      .click();
    const log = root.getByRole("list", { name: "Messages with Ilvar Thorne" });
    await expect(log.getByRole("img", { name: "Sticker: Tender" })).toHaveAttribute("src", TENDER);
    await expect(log.getByRole("img", { name: "Sticker: Tender" })).toBeVisible();
    // #2044: the picker offers her stickers and his, never his faces.
    await root.getByRole("button", { name: "Stickers" }).click();
    await expect(root.getByRole("button", { name: "Attach the Laughing sticker" })).toBeVisible();
    await expect(root.getByRole("button", { name: "Attach the Tender sticker" })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`phone-original-sticker-${cleanup}.png`) });
    expect(posts(stub, "/send")).toHaveLength(0);
    expect(stub.calls.filter((call) => call.method === "POST" && call.path.includes("/art/"))).toHaveLength(0);
  });
}

test("Otome Hearth phone: his selfie shows in his message as a picture, or Paint until it is painted (#2504)", async ({
  page,
}, testInfo) => {
  const stub = createHomeStub();
  const painted = { state: "ready", at: new Date().toISOString(), url: PHOTO };
  let paints = 0;
  const answer = stub.answer;
  stub.answer = async (call) => {
    if (
      call.method === "POST" &&
      call.path === `/api/otome-forge/runs/${RUN}/phone/${ILVAR}/messages/m-selfie-b/selfie`
    ) {
      stub.calls.push(call);
      paints += 1;
      return { status: 200, json: { art: painted } };
    }
    const response = await answer(call);
    if (call.path === `/api/otome-forge/runs/${RUN}/phone/${ILVAR}`) {
      // His reply carried [selfie: …] twice over: the server keeps the picture on the message, never the brackets.
      const at = new Date().toISOString();
      (response.json as Json).messages.push(
        {
          id: "m-selfie-a",
          who: "li",
          text: "Proof I left the lab.",
          at,
          selfie: { brief: "on the bridge", art: painted },
        },
        { id: "m-selfie-b", who: "li", text: "", at, selfie: { brief: "", ...(paints ? { art: painted } : {}) } },
      );
    }
    return response;
  };
  await page.emulateMedia({ colorScheme: "dark" });
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await root.getByRole("button", { name: /Messages/ }).click();
  await root
    .locator(".of-threads")
    .getByRole("button", { name: /Ilvar Thorne/ })
    .click();
  const log = root.getByRole("list", { name: "Messages with Ilvar Thorne" });
  const pictures = log.getByRole("img", { name: "A selfie Ilvar Thorne sent you" });
  await expect(pictures).toHaveCount(1);
  await expect(pictures.first()).toHaveAttribute("src", PHOTO);
  await expect(log).toContainText("Proof I left the lab.");
  await expect(log).not.toContainText("[selfie");
  // The one not painted yet offers Paint (Ask before painting is off, so the tap paints it), with its cost.
  const paint = log.getByRole("button", { name: "Paint the selfie" });
  await expect(paint).toBeVisible();
  await expect(log).toContainText("1 image");
  await page.screenshot({ path: testInfo.outputPath("phone-selfie.png") });
  await paint.click();
  await expect(pictures).toHaveCount(2);
  await expect(paint).toHaveCount(0);
  expect(posts(stub, "/messages/m-selfie-b/selfie")).toHaveLength(1);
  await expect(log).not.toContainText("[selfie");
});

test("Otome Hearth phone: a selfie painted keeps the thread at its newest line, and one on an earlier page shows painted (#2504)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stub = createHomeStub();
  // A picture as large as a selfie's: its message grows once it loads.
  const painted = { state: "ready", at: new Date().toISOString(), url: png(416, 608, [240, 200, 160]) };
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  // Page 1 overflows the log and ends on his selfie, painting until `newest` turns ready; page 2 holds an older one,
  // and one painting elsewhere (another tab's Paint, say) until `elsewhere` turns ready.
  let newest: Json = { state: "pending", at: at(1) };
  let older: Json | undefined;
  let elsewhere: Json = { state: "pending", at: at(1) };
  const chatter = Array.from({ length: 30 }, (_, n) => ({
    id: `m-chat-${n}`,
    who: n % 2 ? "li" : "player",
    text: `Line ${n} about the clocks.`,
    at: at(60 - n),
  }));
  const pageOf = (number: number, messages: Json[]) => ({
    messages: messages.map((message) => ({ ...message, archived: false })),
    page: number,
    pages: 2,
    from: number === 2 ? 0 : 2,
    past: 0,
    activeCount: 33,
    busy: false,
    retry: false,
    sessions: [],
    seenAt: at(0),
  });
  const answer = stub.answer;
  stub.answer = async (call) => {
    if (call.method === "POST" && call.path.endsWith(`/phone/${ILVAR}/messages/m-old-selfie/selfie`)) {
      stub.calls.push(call);
      older = painted;
      return { status: 200, json: { art: painted } };
    }
    return answer(call);
  };
  await stubRoutes(page, stub, []);
  // The thread's pages by number (the stub reads paths alone).
  await page.route(
    (url) => url.pathname === `/api/otome-forge/runs/${RUN}/phone/${ILVAR}`,
    (route) =>
      route.fulfill({
        json:
          new URL(route.request().url()).searchParams.get("page") === "2"
            ? pageOf(2, [
                {
                  id: "m-old-selfie",
                  who: "li",
                  text: "From last spring.",
                  at: at(90),
                  selfie: { brief: "", ...(older ? { art: older } : {}) },
                },
                {
                  id: "m-far-selfie",
                  who: "li",
                  text: "From the summer.",
                  at: at(80),
                  selfie: { brief: "", art: elsewhere },
                },
              ])
            : pageOf(1, [
                ...chatter,
                { id: "m-new-selfie", who: "li", text: "", at: at(1), selfie: { brief: "", art: newest } },
              ]),
      }),
  );
  const root = await openHome(page);
  await root.getByRole("button", { name: /Messages/ }).click();
  await root
    .locator(".of-threads")
    .getByRole("button", { name: /Ilvar Thorne/ })
    .click();
  const log = root.getByRole("list", { name: "Messages with Ilvar Thorne" });
  const pictures = log.getByRole("img", { name: "A selfie Ilvar Thorne sent you" });
  const fromBottom = () => log.evaluate((list) => list.scrollHeight - list.scrollTop - list.clientHeight);
  await expect(log.getByRole("button", { name: "Painting the selfie…" })).toBeVisible();
  await expect.poll(fromBottom).toBeLessThan(2);
  // Painted, it grows from its button to the picture, and the log keeps to the newest line.
  newest = painted;
  await expect(pictures).toHaveCount(1, { timeout: 10_000 });
  await expect.poll(() => pictures.evaluate((picture: HTMLImageElement) => picture.naturalWidth)).toBe(416);
  await expect.poll(fromBottom).toBeLessThan(2);
  // An earlier page's selfie, painted on a tap, shows as a picture, never Paint again.
  await log.evaluate((list) => (list.scrollTop = 0));
  await log.getByRole("button", { name: "Earlier messages" }).click();
  await expect(log).toContainText("From last spring.");
  // One painting elsewhere shows painted once its paint ends, with no tap: the earlier page is read again meanwhile.
  await expect(log.getByRole("button", { name: "Painting the selfie…" })).toBeVisible();
  elsewhere = painted;
  await expect(pictures).toHaveCount(2, { timeout: 10_000 });
  await expect(log.getByRole("button", { name: "Painting the selfie…" })).toHaveCount(0);
  expect(posts(stub, "/messages/m-far-selfie/selfie")).toHaveLength(0);
  await log.getByRole("button", { name: "Paint the selfie" }).click();
  await expect(pictures).toHaveCount(3);
  await expect(log.getByRole("button", { name: "Paint the selfie" })).toHaveCount(0);
  expect(posts(stub, "/messages/m-old-selfie/selfie")).toHaveLength(1);
});

for (const outcome of ["ready", "uncut", "load-error"] as const) {
  test(`Otome Hearth Home expressions retain a clean neutral when cleanup is ${outcome}`, async ({
    page,
  }, testInfo) => {
    // His earlier neutral cut-out stays available; the offending raw expression is never removed from its descriptor.
    const stub = createHomeStub({ faceCutouts: true });
    stub.notes.set(ILVAR, {
      li: ILVAR,
      dayKey: new Date().toISOString().slice(0, 10),
      text: NOTE,
      face: "tender",
      mood: { word: "fond", reason: "You came back" },
      curt: false,
      at: new Date().toISOString(),
    });
    let phase: "pending" | "ready" | "uncut" = "pending";
    const broken = "/api/avatars/file/missing-clean-expression.png";
    await page.route(`**${broken}`, (route) => route.fulfill({ status: 404, body: "Missing cut-out" }));
    const answer = stub.answer;
    stub.answer = async (call) => {
      const response = await answer(call);
      if (call.path === `/api/otome-forge/runs/${RUN}`) {
        const view = (response.json as Json).view;
        view.lis[0].expressions = { tender: TENDER };
        view.lis[0].cut = [PORTRAIT_CUT];
      }
      if (call.path.endsWith("/home")) {
        (response.json as Json).faces = {
          tender: {
            url: TENDER,
            cutoutState: phase,
            ...(phase === "ready" ? { cutout: outcome === "load-error" ? broken : TENDER_CUT } : {}),
          },
        };
      }
      return response;
    };
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await page.clock.install();
    const spoken: string[] = [];
    await stubRoutes(page, stub, spoken);
    const root = await openHome(page);
    const figure = root.getByRole("img", { name: "Ilvar Thorne, tender" });
    await expect(figure).toHaveAttribute("src", PORTRAIT_CUT);
    await expect(root.locator('.of-figure[data-cut="true"]')).toHaveCount(1);
    await expect(root.locator(`.of-figure-img[src="${TENDER}"]`)).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("home-expression-pending-neutral.png") });
    const reads = () => stub.calls.filter((call) => call.method === "GET" && call.path.endsWith("/home")).length;
    const before = reads();
    const completedResponse = page.waitForResponse(async (response) => {
      if (!new URL(response.url()).pathname.endsWith("/home") || response.status() !== 200) return false;
      return (await response.json()).faces.tender.cutoutState !== "pending";
    });
    // The cut-out finishes before the clock moves on: jumping 60 s fires Home's waiting poll at once, and a poll answered
    // "pending" before the change left the 10.5 s below too short for another, so the wait never ended (#2349 CI).
    phase = outcome === "uncut" ? "uncut" : "ready";
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000));
    await page.clock.runFor(10_500);
    await (await completedResponse).finished();
    let drained = 0;
    await expect
      .poll(
        async () => {
          if (drained++ < 100) await page.clock.runFor(1);
          return figure.getAttribute("src");
        },
        { intervals: [100], timeout: 10_000 },
      )
      .toBe(outcome === "ready" ? TENDER_CUT : PORTRAIT_CUT);
    await expect(root.locator('.of-figure[data-cut="true"]')).toHaveCount(1);
    await expect(root.locator(`.of-figure-img[src="${TENDER}"]`)).toHaveCount(0);
    expect(reads()).toBeGreaterThan(before);
    await page.screenshot({ path: testInfo.outputPath(`home-expression-${outcome}.png`) });
    const completed = reads();
    await page.clock.runFor(20_000);
    expect(reads(), "ready or unavailable cleanup stops Home polling").toBe(completed);
    expect(
      stub.calls.filter(
        (call) =>
          call.method === "POST" &&
          !call.path.endsWith("/index/opened") &&
          // The accent pick saves once (POST …/accent) and is not what this watches.
          !call.path.endsWith("/accent"),
      ),
    ).toHaveLength(0);
    expect(spoken).toEqual([]);
  });
}

test("Otome Forge Home wears what the Wardrobe put on: his look cut out, hers on Me with the line he noticed", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const stub = createHomeStub({ worn: true });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await stubRoutes(page, stub, []);
  const root = await openHome(page);

  // Him: the cut-out of the look he wears, not his base portrait (its faces are not painted yet).
  const him = root.getByRole("img", { name: "Ilvar Thorne, tender" });
  await expect(him).toHaveAttribute("src", HIS_WORN_CUT);
  await expect(root.locator('.of-figure[data-art="look"][data-cut="true"]')).toHaveCount(1);
  await expect(root.locator(".of-home-noticed")).toHaveCount(0);

  // Me: her look, uncut (never her persona's avatar while she wears one); the line he noticed is still being
  // written, so Home asks again until it lands, and says it.
  await root.getByRole("radio", { name: "Ilvar" }).focus();
  await page.keyboard.press("ArrowRight");
  const me = root.getByRole("img", { name: "You, Mira Vale" });
  await expect(me).toHaveAttribute("src", HER_WORN);
  await expect(root.locator('.of-figure[data-art="look"][data-cut="false"]')).toHaveCount(1);
  const noticed = root.locator(".of-home-noticed");
  await expect(noticed).toHaveAttribute("aria-live", "polite");
  await expect(noticed).toContainText("Ilvar Thorne noticed", { timeout: 15_000 });
  await expect(noticed).toContainText(NOTICED_LINE);
  await page.screenshot({ path: testInfo.outputPath("m4-me-noticed.png") });

  // Him again: the line belongs to her side.
  await page.keyboard.press("ArrowLeft");
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();
  await expect(root.locator(".of-home-noticed")).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("Otome Forge Home on a small phone: the longest line he noticed stands beside the rail and never pushes it up", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  // A phone with its browser bars showing, the longest note and the longest noticed line.
  await page.setViewportSize({ width: 390, height: 664 });
  const stub = createHomeStub({ worn: true, firstNote: LONG_NOTE, noticedLine: LONG_NOTICED });
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  const note = root.getByRole("article", { name: "A note from Ilvar Thorne" });
  await expect(note).toContainText(LONG_NOTE);
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const rail = root.locator(".of-home-rail");
  const line = root.locator(".of-home-noticed .of-noticed");

  // Me, while the line is still being written: where the rail stands with nothing beside it.
  await root.getByRole("radio", { name: "Ilvar" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(root.getByRole("heading", { level: 1, name: "Mira Vale" })).toBeVisible();
  await expect(line).toHaveCount(0);
  const railBefore = await box(rail);
  await expect(line).toHaveCount(0);

  // The line lands beside the rail: the rail stays where it stood (the bottom row does not grow and push it up onto
  // the note), and the line touches neither the note, the rail nor her name.
  await expect(line).toContainText(LONG_NOTICED, { timeout: 15_000 });
  await page.screenshot({ path: testInfo.outputPath("m4-me-noticed-390x664.png") });
  const [noteBox, railBox, lineBox, plateBox] = await Promise.all([
    box(note),
    box(rail),
    box(line),
    box(root.locator(".of-home-plate")),
  ]);
  expect(railBox).toEqual(railBefore);
  expect(overlap(lineBox, noteBox)).toBe(false);
  expect(overlap(lineBox, railBox)).toBe(false);
  expect(overlap(lineBox, plateBox)).toBe(false);
});

/** Desktop sizes beside the phone ones: the project's own, and a short laptop screen. */
const DESKTOP_SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
];

for (const images of [true, false]) {
  test(`Otome Forge Home on Me at phone and desktop sizes (${images ? "painted" : "no images"}): the longest line he noticed covers nothing`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const stub = createHomeStub({ images, worn: true, firstNote: LONG_NOTE, noticedLine: LONG_NOTICED });
    await stubRoutes(page, stub, []);
    const root = await openHome(page);
    await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(LONG_NOTE);
    await root.getByRole("radio", { name: "Ilvar" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(root.locator(".of-home-noticed .of-noticed")).toContainText(LONG_NOTICED, { timeout: 15_000 });

    // The rail's row: Remind Me, Your thoughts… (#2127), Goodnight (#2587) and the Hearth's door (#2542), always.
    await expect(root.getByRole("button", { name: "Remind me" })).toBeVisible();
    for (const size of [...PHONE_SIZES, ...DESKTOP_SIZES]) {
      await page.setViewportSize(size);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const layout = await homeLayout(root);
      const at = `${size.width}x${size.height}`;
      expect(layout.noticed, at).toHaveLength(1);
      expect(layout.rail, at).toHaveLength(8);
      expect(layout.rail.map((button) => button.name).slice(4), at).toEqual(RAIL_ROW);
      expect(layout.noteText, `the note's words at ${at}`).toBeGreaterThanOrEqual(24);
      const [line] = layout.noticed;
      const inside =
        line.box.x >= layout.body.x - 0.5 &&
        line.box.y >= layout.body.y - 0.5 &&
        line.box.x + line.box.width <= layout.body.x + layout.body.width + 0.5 &&
        line.box.y + line.box.height <= layout.body.y + layout.body.height + 0.5;
      expect(inside, `the noticed line on the stage at ${at}`).toBe(true);
      // The note holds its Play and Reply, so clear of the note is clear of them.
      for (const cover of [...layout.covers, ...layout.rail]) {
        expect(overlaps(line.box, cover.box), `${cover.name} and the noticed line at ${at}`).toBe(false);
      }
      // The rail stays clear of the note, the top bar and the dock with the line beside it.
      for (const button of layout.rail) {
        for (const cover of layout.covers.filter((item) => item.name !== "nameplate")) {
          expect(overlaps(button.box, cover.box), `${cover.name} and ${button.name} at ${at}`).toBe(false);
        }
      }
    }
  });
}

/** #2592: the guide's steps on Him, in reading order: every control on Home but her look, which only Me shows. */
const GUIDE_STEPS = [
  "home",
  "starlight",
  "guide",
  "fullscreen",
  "settings",
  "note",
  "figure-him",
  "nameplate",
  "him-me",
  "messages",
  "rough-day",
  "who-is-home",
  "remind",
  "thoughts",
  "goodnight",
  "hearth",
  "dock-story",
  "dock-dates",
  "dock-wish",
  "dock-wardrobe",
  "dock-album",
];
/** The steps photographed on the way (the figure, a locked Goodnight, the locked Hearth door, Wish in the dock…). */
const GUIDE_SHOTS = new Set(["starlight", "guide", "figure-him", "messages", "goodnight", "hearth", "dock-wish"]);

test("Otome Hearth Home guide (#2592): the question mark between Starlight and fullscreen walks through Home a step at a time", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const mobile = testInfo.project.name.includes("mobile");
  // Pearl on a phone, Midnight in a desktop window; no motion, so each step is in its place at once.
  await page.emulateMedia({ colorScheme: mobile ? "light" : "dark", reducedMotion: "reduce" });
  if (!mobile) await page.setViewportSize({ width: 1280, height: 800 });
  const stub = createHomeStub();
  await stubRoutes(page, stub, []);
  const root = await openHome(page);
  await expect(root.getByRole("article", { name: "A note from Ilvar Thorne" })).toContainText(NOTE);

  // In the top bar, between Starlight and fullscreen, named for screen readers and in its tooltip.
  const bar = root.locator(".of-topbar");
  expect(
    await bar.evaluate((header) => [...header.children].map((child) => child.getAttribute("data-of-guide"))),
  ).toEqual(["home", null, "starlight", "guide", "fullscreen", "settings"]);
  const open = bar.getByRole("button", { name: "Home guide" });
  await expect(open).toHaveAttribute("title", "Home guide");

  const bubble = root.locator(".of-guide-bubble");
  const spot = root.locator(".of-guide-spot");
  const next = bubble.getByRole("button", { name: "Next" });
  const press = (target: Locator) => (mobile ? target.tap() : target.click());
  const tapAt = (x: number, y: number) => (mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const centre = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  /**
   * Step `step` shows `target`: the spotlight stands 6 px around that control, the count says where the guide is, and
   * the bubble stays 12 px inside the stage, clear of the light (but over a figure taller than the room left).
   */
  const showing = async (target: string, step: number, at: string) => {
    await expect(spot).toHaveAttribute("data-target", target);
    await expect(bubble.locator(".of-guide-count")).toHaveText(`${step} of ${GUIDE_STEPS.length}`);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const [lit, control, box, stage] = await Promise.all([
      spot.boundingBox(),
      root.locator(`[data-of-guide="${target}"]`).boundingBox(),
      bubble.boundingBox(),
      root.locator(".of-stage").boundingBox(),
    ]);
    const where = `${target} at ${at}`;
    expect(Math.abs(lit!.x + 6 - control!.x), `the light around ${where}`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(lit!.y + 6 - control!.y), `the light around ${where}`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(lit!.width - 12 - control!.width), `the light around ${where}`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(lit!.height - 12 - control!.height), `the light around ${where}`).toBeLessThanOrEqual(1.5);
    expect(box!.x, `the bubble's start for ${where}`).toBeGreaterThanOrEqual(stage!.x + 11);
    expect(box!.y, `the bubble's top for ${where}`).toBeGreaterThanOrEqual(stage!.y + 11);
    expect(box!.x + box!.width, `the bubble's end for ${where}`).toBeLessThanOrEqual(stage!.x + stage!.width - 11);
    expect(box!.y + box!.height, `the bubble's foot for ${where}`).toBeLessThanOrEqual(stage!.y + stage!.height - 11);
    if (target !== "figure-him") expect(overlaps(box!, lit!), `the bubble over ${where}`).toBe(false);
  };
  const size = mobile ? "390x844" : "1280x800";

  // It opens on the Home button, as a modal dialog named by its step, with focus on Next and no Back yet.
  await press(open);
  await showing("home", 1, size);
  await expect(bubble).toHaveAttribute("role", "dialog");
  await expect(bubble).toHaveAttribute("aria-modal", "true");
  await expect(bubble).toHaveAccessibleName("Home");
  await expect(bubble).toHaveAccessibleDescription(
    "Its colour shows who is home. Tap it on any other screen to come back here.",
  );
  await expect(next).toBeFocused();
  await expect(bubble.getByRole("button", { name: "Back" })).toHaveCount(0);
  // While the Engine hides Otome Hearth (display: none behind its Bot Browser), the guide waits on its step and comes
  // back with the stage, rather than vanish and leave Home inert.
  const hide = (hidden: boolean) =>
    root.evaluate((element, none) => {
      const home = element.getRootNode();
      ((home instanceof ShadowRoot ? home.host : element) as HTMLElement).style.display = none ? "none" : "";
    }, hidden);
  await hide(true);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))),
  );
  await hide(false);
  await showing("home", 1, size);
  // Next, then Back, each one step, with focus on Next; the next step is said once, politely.
  await press(next);
  await showing("starlight", 2, size);
  await expect(bubble).toHaveAccessibleName("Starlight");
  await expect(bubble.locator('[aria-live="polite"]')).toHaveText(
    "2 of 21. Starlight: You earn it by reading the story and playing Games. Spend it in Wish, on wishes and in the Shop.",
  );
  await expect(next).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath(`guide-${size}-${mobile ? "pearl" : "midnight"}-starlight.png`) });
  await press(bubble.getByRole("button", { name: "Back" }));
  await showing("home", 1, size);
  await expect(next).toBeFocused();
  // A tap on Rough day under the dim is Next, and never opens Rough day.
  await tapAt(...(await centre(root.locator('[data-of-guide="rough-day"]'))));
  await showing("starlight", 2, size);
  await expect(page.getByRole("dialog", { name: "For a rough day" })).toHaveCount(0);
  // On a desktop window, a click on the backdrop beside the stage is Next too.
  if (!mobile) {
    const [frame, stage] = [(await root.boundingBox())!, (await root.locator(".of-stage").boundingBox())!];
    expect(stage.x - frame.x).toBeGreaterThan(40);
    await page.mouse.click(frame.x + 20, frame.y + frame.height / 2);
    await showing("guide", 3, size);
    await page.keyboard.press("ArrowLeft");
    await showing("starlight", 2, size);
  }
  // The arrow keys step, and walk to the end: each control in turn, the locked ones saying what opens them.
  await expect(next).toBeFocused();
  for (let step = 3; step <= GUIDE_STEPS.length; step++) {
    await page.keyboard.press("ArrowRight");
    const target = GUIDE_STEPS[step - 1]!;
    await showing(target, step, size);
    // Fullscreen is titled by its own name, which the Engine gives it.
    if (target === "fullscreen") await expect(bubble).toHaveAccessibleName("Enter fullscreen");
    if (target === "goodnight") {
      await expect(bubble.locator(".of-guide-lock")).toHaveText(
        "Reach affection rank 5 with Ilvar Thorne to hear a goodnight.",
      );
      await expect(bubble).toHaveAccessibleDescription(/talks you to sleep.*Reach affection rank 5/u);
    } else if (target === "hearth") {
      await expect(bubble.locator(".of-guide-lock")).toHaveText(
        "Reach affection rank 10 with someone to unlock your Hearth.",
      );
    } else {
      await expect(bubble.locator(".of-guide-lock")).toHaveCount(0);
    }
    if (GUIDE_SHOTS.has(target)) {
      await page.screenshot({
        path: testInfo.outputPath(`guide-${size}-${mobile ? "pearl" : "midnight"}-${target}.png`),
      });
    }
  }
  // The last step's Next is Done, and the arrows never close the guide.
  await expect(bubble.getByRole("button", { name: "Done" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await showing("dock-album", GUIDE_STEPS.length, size);
  // Tab and Shift+Tab stay in the bubble.
  for (const key of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    await expect(bubble.locator(":focus")).toHaveCount(1);
  }
  // Escape closes, and focus goes back to the question mark; no tap reached Home's controls.
  await page.keyboard.press("Escape");
  await expect(bubble).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(root.getByRole("heading", { level: 1, name: "Ilvar Thorne" })).toBeVisible();

  // On the smallest phone, every step still fits inside the stage; a tap after the last step closes it.
  await page.setViewportSize({ width: 320, height: 568 });
  await press(open);
  await showing("home", 1, "320x568");
  for (let step = 2; step <= GUIDE_STEPS.length; step++) {
    await page.keyboard.press("ArrowRight");
    await showing(GUIDE_STEPS[step - 1]!, step, "320x568");
    if (GUIDE_STEPS[step - 1] === "figure-him") {
      await page.screenshot({ path: testInfo.outputPath("guide-320x568-figure-him.png") });
    }
  }
  const head = (await root.locator(".of-stage").boundingBox())!;
  await tapAt(head.x + head.width / 2, head.y + 30);
  await expect(bubble).toHaveCount(0);
  await expect(open).toBeFocused();

  // Only Home has the guide.
  await press(root.getByRole("navigation", { name: "Game menu" }).getByRole("button", { name: "Story" }));
  await expect(root.getByRole("heading", { name: "Story", exact: true })).toBeVisible();
  await expect(root.getByRole("button", { name: "Home guide" })).toHaveCount(0);
});
