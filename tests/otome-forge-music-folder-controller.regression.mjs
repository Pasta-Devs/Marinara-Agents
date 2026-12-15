// Run the production controller against an in-memory Engine audio service; no browser or provider is used.
// Run: node --test tests/otome-forge-music-folder-controller.regression.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const client = join(repo, "packages/otome-forge/src/engine/packages/client/src/features/otome-forge");
const controllerFile = join(client, "hooks/use-otome-audio.ts");
const esbuild = createRequire(join(repo, "package.json"))("esbuild");
const standIns = {
  react: `export const createContext = () => ({});
export const Fragment = null, createElement = () => null, useContext = () => null,
useEffect = () => {}, useMemo = () => {}, useRef = () => {}, useState = () => {}, useSyncExternalStore = () => {};`,
  "@tanstack/react-query": "export const useQueryClient = () => {};",
  "marinara:host": "export const host = globalThis.fixture.host;",
  "../../../lib/api-client": "export const api = globalThis.fixture.api;",
  "../../../lib/tts-service": `export const ttsUnavailableReason = null;
export const ttsService = { getActiveId: () => null, speakSequence: (...args) => globalThis.fixture.speak(...args) };`,
  "../api": "export const useOtomeApi = () => {};",
  "../props": "export const useOtomeProps = () => {};",
  "./use-run": "export const patchRun = () => {};",
};
const built = await esbuild.build({
  stdin: {
    contents: await readFile(controllerFile, "utf8"),
    resolveDir: dirname(controllerFile),
    sourcefile: controllerFile,
    loader: "ts",
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "mock-host",
      setup(build) {
        build.onResolve({ filter: /.*/ }, ({ path }) => {
          if (Object.hasOwn(standIns, path)) return { path, namespace: "mock-host" };
          if (path.startsWith("@forge-kit/")) return { path: join(repo, "sources/forge-kit", path.slice(11)) };
          if (path.startsWith("@helper-kit/"))
            return { path: join(repo, "sources/helper-kit", `${path.slice(12)}.ts`) };
        });
        build.onLoad({ filter: /.*/, namespace: "mock-host" }, ({ path }) => ({ contents: standIns[path] }));
      },
    },
  ],
});
const source = built.outputFiles[0].text;
const stockTag = "music:dialogue:slice_of_life:calm:stock";
const stock = { [stockTag]: { path: "music/dialogue/slice_of_life/calm/stock.mp3" } };
const custom = {
  "music:custom:a": { path: "music/custom/a.mp3" },
  "music:custom:b": { path: "music/custom/b.mp3" },
};
const manifest = { assets: { ...stock, ...custom } };
const settle = () => new Promise(setImmediate);
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
};

/**
 * `engine` (#2585) answers the Engine's audio routes in place of the defaults: `get(url)`, `post(url, body, options)`,
 * and (#2636) picks its stock music: `selectDefaultMusic(cue, manifest, options)`. `now` is the controller's clock.
 */
function fixture(readManifest = () => manifest, brief, engine = {}) {
  const calls = { manifest: 0, play: [], sfx: [], stop: 0, api: [], brief: [], speak: [] };
  const player = {
    playMusic: (tag, assets) => calls.play.push({ tag, assets }),
    stopMusic: () => (calls.stop += 1),
    setMuted() {},
    setVolumes() {},
    unlock() {},
    playSfx: (tag, assets) => calls.sfx.push({ tag, path: assets?.[tag]?.path }),
    dispose() {},
  };
  const module = { exports: {} };
  runInNewContext(source, {
    module,
    exports: module.exports,
    AbortController,
    TextEncoder,
    console,
    // Looked up as each is called, so a test's mock timers stand in.
    setTimeout: (...args) => setTimeout(...args),
    ...(engine.now ? { Date: { now: engine.now } } : {}),
    clearTimeout: (id) => clearTimeout(id),
    fetch: () => assert.fail("The controller must not make real network requests"),
    fixture: {
      host: {
        services: {
          audio: {
            createPlayer: () => player,
            getAssetManifest: () => {
              calls.manifest += 1;
              return Promise.resolve().then(() => readManifest(calls.manifest));
            },
            selectDefaultMusic:
              engine.selectDefaultMusic ??
              ((_cue, listed) => Object.keys(listed.assets).find((tag) => tag === stockTag) ?? null),
          },
        },
      },
      api: {
        get: async (url) => {
          calls.api.push({ method: "GET", url });
          if (engine.get) return engine.get(url);
          return { configured: true, music: true, connectionId: "connection-1", voices: ["voice-a"] };
        },
        post: async (url, body, options) => {
          calls.api.push({ method: "POST", url });
          if (engine.post) return engine.post(url, body, options);
          assert.fail("No paid audio generation is expected");
        },
      },
      speak: async (requests) => {
        calls.speak.push(...requests);
      },
    },
  });
  const controller = new module.exports.OtomeAudioController("r-foldertest-aaaaaa");
  controller.setDeps({
    post: (url, body, options) => {
      calls.brief.push({ url, body, options });
      return brief ? brief(options) : Promise.resolve({ prompt: "Instrumental music." });
    },
    debugMode: false,
    lis: [],
    player: { name: "", personaId: "" },
    onTracks() {},
  });
  return { controller, calls, settings: (change = {}) => ({ ...controller.audioSettings, ...change }) };
}

test("saved folder playback ignores unsaved generation and preserves retained generated tracks", async (t) => {
  const retained = {
    cue: "home",
    connectionId: "old",
    tag: "music:contexts:retained",
    path: "music/contexts/retained.mp3",
  };
  const f = fixture(() => ({ assets: { ...manifest.assets, [retained.tag]: { path: retained.path } } }));
  t.after(() => f.controller.dispose());
  const saved = f.settings({ generate: false, musicFolder: "music/custom" });
  f.controller.configure(saved);
  f.controller.setTracks([retained]);
  f.controller.setBaseCue("home");
  await settle();
  assert.match(f.calls.play.at(-1).tag, /^music:custom:/u);
  f.controller.configure(
    { ...saved, generate: true, musicFolder: "music/unsaved", audioConnectionId: "unsaved" },
    saved,
  );
  await settle();
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
  f.controller.configure({ ...saved, musicFolder: "" });
  await settle();
  assert.equal(f.calls.play.at(-1).tag, retained.tag, "folder playback never removes an existing generated track");
});

test("a late old-folder manifest never replaces the newer folder", async (t) => {
  const a = deferred();
  const b = deferred();
  const f = fixture((read) => (read === 1 ? manifest : read === 2 ? a.promise : b.promise));
  t.after(() => f.controller.dispose());
  f.controller.setBaseCue("home");
  f.controller.configure(f.settings({ musicFolder: "music/a" }));
  f.controller.configure(f.settings({ musicFolder: "music/b" }));
  b.resolve({ assets: { "music:b:only": { path: "music/b/only.mp3" } } });
  await settle();
  a.resolve({ assets: { "music:a:only": { path: "music/a/only.mp3" } } });
  await settle();
  assert.deepEqual(
    f.calls.play.map(({ tag }) => tag),
    ["music:b:only"],
  );
});

test("deleting a selected folder between cue changes falls back without generating or polling per render", async (t) => {
  let live = manifest;
  const f = fixture(() => live);
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ generate: false, musicFolder: "music/custom" }));
  f.controller.setBaseCue("home");
  await settle();
  assert.match(f.calls.play.at(-1).tag, /^music:custom:/u);
  const reads = f.calls.manifest;
  live = { assets: stock };
  f.controller.setBaseCue("tense");
  await settle();
  assert.equal(f.calls.play.at(-1).tag, stockTag);
  assert.equal(f.calls.manifest, reads + 1, "a changed cue refreshes the selected folder");
  assert.equal(f.controller.getSnapshot().notice.kind, "musicFolderUnavailable");
  f.controller.setBaseCue("tense");
  await settle();
  assert.equal(f.calls.manifest, reads + 1, "an unchanged cue never polls the manifest");
  live = { assets: {} };
  f.controller.setBaseCue("date");
  await settle();
  assert.equal(f.calls.stop, 1, "without a stock fallback the old track is stopped");
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

test("a transient manifest failure retains the last usable folder without paid requests", async (t) => {
  let offline = false;
  const f = fixture(() => {
    if (offline) throw new Error("Offline manifest read");
    return manifest;
  });
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ musicFolder: "music/custom" }));
  f.controller.setBaseCue("home");
  await settle();
  offline = true;
  f.controller.setBaseCue("tense");
  await settle();
  assert.match(f.calls.play.at(-1).tag, /^music:custom:/u);
  assert.equal(f.controller.getSnapshot().notice, null);
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

test("an unreadable first manifest is not reported as a missing music folder", async (t) => {
  const f = fixture(() => Promise.reject(new Error("Controlled manifest read failure")));
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ musicFolder: "music/custom" }));
  f.controller.setBaseCue("home");
  await settle();
  assert.equal(f.controller.getSnapshot().notice, null);
  assert.deepEqual(f.calls.play, []);
  assert.equal(f.calls.stop, 0);
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

test("switching to a folder while a music brief is pending prevents the paid generation", async (t) => {
  const brief = deferred();
  const f = fixture(undefined, () => brief.promise);
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ generate: true, audioConnectionId: "connection-1" }));
  f.controller.setBaseCue("home");
  await settle();
  assert.equal(f.calls.brief.length, 1);
  f.controller.configure(f.settings({ generate: false, musicFolder: "music/custom" }));
  brief.resolve({ prompt: "Instrumental music." });
  await settle();
  assert.equal(f.calls.brief[0].options.signal.aborted, true);
  assert.match(f.calls.play.at(-1).tag, /^music:custom:/u);
  assert.equal(f.calls.api.filter(({ method }) => method === "POST").length, 0);
});

test("a manifest arriving after disposal cannot start folder playback", async () => {
  const pending = deferred();
  const f = fixture(() => pending.promise);
  f.controller.configure(f.settings({ musicFolder: "music/custom" }));
  f.controller.setBaseCue("home");
  f.controller.dispose();
  pending.resolve(manifest);
  await settle();
  assert.equal(f.calls.play.length, 0);
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

test("a saved chapter theme held from the Album plays its own track with chapter themes off, and nothing is made", async (t) => {
  const theme = {
    cue: "chapter-main-1",
    connectionId: "connection-1",
    tag: "music:contexts:otome-forge:theme",
    path: "music/contexts/otome-forge/theme.mp3",
  };
  const f = fixture(() => ({ assets: { ...manifest.assets, [theme.tag]: { path: theme.path } } }));
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ generate: false, chapterThemes: false }));
  f.controller.setBaseCue("home");
  await settle();
  assert.equal(f.calls.play.at(-1).tag, stockTag);
  const held = f.controller.claim({ chapterKey: "main-1", mood: "home", track: theme });
  await settle();
  assert.equal(f.calls.play.at(-1).tag, theme.tag, "the chapter's saved theme, not Home's mood");
  held.release();
  await settle();
  assert.equal(f.calls.play.at(-1).tag, stockTag, "Stop lets the music beneath play on");
  f.controller.configure(f.settings({ musicFolder: "music/custom" }));
  await settle();
  assert.match(f.calls.play.at(-1).tag, /^music:custom:/u);
  f.controller.claim({ chapterKey: "main-1", mood: "home", track: theme });
  await settle();
  assert.equal(f.calls.play.at(-1).tag, theme.tag, "a chosen music folder never stands in for the theme");
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

test("0.44.0: Home plays the Soundtrack row chosen for it, a screen's own music still wins, and nothing is made", async (t) => {
  const theme = {
    cue: "chapter-main-1",
    connectionId: "connection-1",
    tag: "music:contexts:otome-forge:theme",
    path: "music/contexts/otome-forge/theme.mp3",
  };
  const f = fixture(() => ({ assets: { ...manifest.assets, [theme.tag]: { path: theme.path } } }));
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ generate: false }));
  f.controller.setBaseCue("home");
  await settle();
  assert.equal(f.calls.play.at(-1).tag, stockTag);
  f.controller.configure(f.settings({ homeCue: theme.cue, homeTrack: theme }));
  await settle();
  assert.equal(f.calls.play.at(-1).tag, theme.tag, "the chosen theme plays on Home as soon as it is saved");
  const held = f.controller.claim("tense");
  await settle();
  assert.equal(f.calls.play.at(-1).tag, stockTag, "a screen holding its own music still plays it");
  held.release();
  await settle();
  assert.equal(f.calls.play.at(-1).tag, theme.tag);
  f.controller.setBaseCue(null);
  await settle();
  assert.equal(f.calls.stop > 0, true, "silence is still silence");
  f.controller.setBaseCue("home");
  f.controller.configure(f.settings({ homeCue: "", homeTrack: null }));
  await settle();
  assert.equal(f.calls.play.at(-1).tag, stockTag, "pressed again, Home plays its own music");
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

// ── #2636: stock music, and music that failed to generate ──

/** The Engine's own library (default-game-assets/music), a calm horror track, and two tags that are no stock. */
const library = Object.fromEntries(
  [
    "combat/fantasy/intense/battle-epic",
    "dialogue/slice_of_life/calm/town-peaceful",
    "exploration/fantasy/calm/field-of-dreams",
    "exploration/horror/tense/dark-forest",
    "travel_rest/fantasy/calm/old-tower-inn",
    "exploration/horror/calm/music-box",
    "area/harbour/quay",
    "contexts/otome-forge/made",
  ].map((path) => [`music:${path.replaceAll("/", ":")}`, { path: `music/${path}.mp3` }]),
);
const named = (tag) => tag.split(":").at(-1);
/** The Engine's selectDefaultMusic in short: one state's folder for each cue, and a fitting track playing stays. */
function engineStock(cue, { assets }, { currentTag } = {}) {
  const folder = cue === "tense" ? "music:exploration:horror:tense:" : "music:dialogue:";
  const tags = Object.keys(assets).filter((tag) => tag.startsWith(folder));
  return tags.includes(currentTag) ? currentTag : (tags[0] ?? null);
}

test("#2636: each mood goes through every fitting stock track, and never repeats the one playing while another fits", async (t) => {
  const f = fixture(() => ({ assets: library }), undefined, { selectDefaultMusic: engineStock });
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ generate: false }));
  const heard = async (cues) => {
    const names = [];
    for (const cue of cues) {
      f.controller.setBaseCue(cue);
      await settle();
      names.push(named(f.calls.play.at(-1).tag));
    }
    return names;
  };
  const calm = await heard(["home", "date", "tender", "angst", "confession", "home"]);
  assert.deepEqual(
    [...new Set(calm.slice(0, 3))].sort(),
    ["field-of-dreams", "old-tower-inn", "town-peaceful"],
    "every calm track before one comes back, and never the calm horror one",
  );
  calm.slice(1).forEach((name, index) => assert.notEqual(name, calm[index], "a new cue, a new track"));
  const tense = await heard(["tense", "home", "tense"]);
  assert.deepEqual([tense[0], tense[2]].sort(), ["battle-epic", "dark-forest"]);
  // The same cue played again (a track landing) keeps the track playing.
  const plays = f.calls.play.length;
  f.controller.setTracks([{ cue: "date", connectionId: "c1", tag: "music:contexts:otome-forge:made", path: "x.mp3" }]);
  await settle();
  assert.equal(f.calls.play.length, plays);
  // A chosen folder of the library draws on its tracks the same way.
  f.controller.configure(f.settings({ musicFolder: "music" }));
  const folder = await heard(["home", "date", "tender"]);
  assert.equal(new Set(folder).size, 3);
  assert.equal(f.calls.api.length + f.calls.brief.length, 0);
});

test("#2636: a music folder with the library's layout inside it takes turns through the calm tracks the same way", async (t) => {
  const nested = Object.fromEntries(
    [
      "exploration/fantasy/calm/meadow",
      "dialogue/slice_of_life/calm/cafe",
      "exploration/horror/calm/music-box",
      "exploration/horror/tense/cellar",
    ].map((path) => [`music:custom:${path.replaceAll("/", ":")}`, { path: `music/custom/${path}.mp3` }]),
  );
  const f = fixture(() => ({ assets: nested }), undefined, { selectDefaultMusic: () => null });
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ generate: false, musicFolder: "music/custom" }));
  const heard = [];
  for (const cue of ["home", "date", "tender", "angst"]) {
    f.controller.setBaseCue(cue);
    await settle();
    heard.push(named(f.calls.play.at(-1).tag));
  }
  assert.deepEqual(
    [...new Set(heard.slice(0, 2))].sort(),
    ["cafe", "meadow"],
    "both calm tracks before one comes back",
  );
  assert.ok(
    heard.every((name) => name === "cafe" || name === "meadow"),
    "never the calm horror one or the tense one",
  );
});

/**
 * An Engine whose music generation answers from `results` (true made, false failed) and lists what was asked; the
 * clock is the test's. `readable()` says (or promises) whether its readiness check answers.
 */
function failingMusic(t, results, readable = () => true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const made = [];
  let now = 0;
  const f = fixture(undefined, undefined, {
    now: () => now,
    get: async () => {
      if (!(await readable())) throw new Error("The Engine is restarting");
      return { configured: true, music: true, connectionId: "connection-1", voices: ["voice-a"] };
    },
    post: async (url, body) => {
      assert.equal(url, "/audio/generate");
      made.push(body.context.key);
      if (!results.shift()) throw new Error("502 from the music provider");
      const key = body.context.key;
      return { tag: `music:contexts:otome-forge:${key}:take`, path: `music/contexts/otome-forge/${key}/take.mp3` };
    },
  });
  t.after(() => f.controller.dispose());
  const notices = [];
  f.controller.subscribe(() => notices.push(f.controller.getSnapshot().notice?.kind));
  const tick = async (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
    await settle();
  };
  return { ...f, made, notices, tick };
}

for (const [what, hold, notice] of [
  ["a mood", (controller) => controller.setBaseCue("home"), "musicFailed"],
  ["a chapter theme", (controller) => controller.claim({ chapterKey: "main-1", mood: "tender" }), "chapterMusicFailed"],
]) {
  test(`music that failed is tried again by itself after 30 seconds and 2 minutes, silently; then the notice, and Try again starts over (${what})`, async (t) => {
    const results = [false, false, false, false, false, false, true];
    const f = failingMusic(t, results);
    await warnings(async () => {
      f.controller.configure(f.settings({ generate: true, chapterThemes: true, audioConnectionId: "connection-1" }));
      hold(f.controller);
      await settle();
      assert.equal(f.made.length, 1);
      await f.tick(29_999);
      assert.equal(f.made.length, 1);
      await f.tick(1);
      assert.equal(f.made.length, 2, "asked again at once: its cue is still held");
      await f.tick(119_999);
      assert.equal(f.made.length, 2);
      assert.deepEqual(f.notices.filter(Boolean), [], "the tries are silent");
      await f.tick(1);
      assert.equal(f.made.length, 3);
      assert.deepEqual(f.notices.filter(Boolean), [notice], "only the third failure is said");
      await f.tick(3_600_000);
      assert.equal(f.made.length, 3, "and then it waits for Try again");
      assert.deepEqual(
        f.calls.play.map(({ tag }) => tag),
        [stockTag],
        "the stock track plays on through the tries, never restarted",
      );
      f.controller.retryMusic();
      await settle();
      assert.equal(f.made.length, 4, "Try again asks at once");
      await f.tick(30_000);
      await f.tick(120_000);
      assert.equal(f.made.length, 6, "a fresh round of three tries");
      assert.deepEqual(f.notices.filter(Boolean), [notice, notice], "whose failure is said again");
      f.controller.retryMusic();
      await settle();
    });
    assert.equal(f.made.length, 7);
    assert.match(f.calls.play.at(-1).tag, /:take$/u, "the track made plays");
    assert.equal(new Set(f.made).size, 1, "always the same track");
  });
}

test("a retry waits for its cue to play again, never asks while muted, and a new music source or leaving the story ends it", async (t) => {
  // Home fails, date is made, and every call after that fails.
  const f = failingMusic(t, [false, true]);
  const count = (cue) => f.made.filter((key) => key.endsWith(`-${cue}`)).length;
  const saved = f.settings({ generate: true, audioConnectionId: "connection-1" });
  await warnings(async () => {
    f.controller.configure(saved);
    f.controller.setBaseCue("home");
    await settle();
    f.controller.setBaseCue("date");
    await settle();
    assert.deepEqual([count("home"), count("date")], [1, 1]);
    await f.tick(30_000);
    assert.equal(count("home"), 1, "not asked while another cue plays");
    f.controller.setBaseCue("home");
    await settle();
    assert.equal(count("home"), 2, "asked the next time its cue plays");
    f.controller.configure({ ...saved, muted: true });
    await f.tick(120_000);
    assert.equal(count("home"), 2, "nothing is asked while muted as saved");
    f.controller.configure(saved);
    await settle();
    assert.equal(count("home"), 3, "unmuted, its cue asks again");
    assert.deepEqual(f.notices.filter(Boolean), ["musicFailed"], "the third failure of its round");
    f.controller.retryMusic();
    await settle();
    assert.equal(count("home"), 4, "Try again");
    f.controller.configure({ ...saved, generate: false });
    f.controller.configure(saved);
    await settle();
    assert.equal(count("home"), 5, "a new source asks again at once");
    await f.tick(30_000);
    assert.equal(count("home"), 6, "with a full round of tries: the next one is 30 seconds away, not 2 minutes");
    f.controller.dispose();
    await f.tick(3_600_000);
  });
  assert.equal(count("home"), 6, "no retry outlives the story's audio");
  assert.deepEqual(f.notices.filter(Boolean), ["musicFailed"]);
});

test("a due retry whose readiness check cannot be read counts as that try failing, so the round still ends in the notice", async (t) => {
  let readable = true;
  const f = failingMusic(t, [false, false, true], () => readable);
  await warnings(async () => {
    f.controller.configure(f.settings({ generate: true, audioConnectionId: "connection-1" }));
    f.controller.setBaseCue("home");
    await settle();
    readable = false;
    await f.tick(30_000);
    assert.equal(f.made.length, 2, "the first retry still reads the readiness kept from a minute before");
    await f.tick(120_000);
    assert.equal(f.made.length, 2, "the kept readiness has expired and the Engine cannot be read: nothing is asked");
    assert.deepEqual(f.notices.filter(Boolean), ["musicFailed"], "and the round ends with the notice");
    f.controller.retryMusic();
    await settle();
    assert.equal(f.made.length, 2, "Try again while the Engine still cannot be read asks for nothing");
    assert.deepEqual(f.notices.filter(Boolean), ["musicFailed"], "and is the first try of a new round, not its end");
    readable = true;
    await f.tick(30_000);
  });
  assert.equal(f.made.length, 3, "30 seconds later the round's next try asks, as the Engine answers again");
  assert.match(f.calls.play.at(-1).tag, /:take$/u);
});

test("a readiness check begun before Try again never counts against Try again's round", async (t) => {
  const probes = [];
  let held = false;
  const f = failingMusic(t, [false, false, false, true], () => {
    if (!held) return true;
    const probe = deferred();
    probes.push(probe);
    return probe.promise;
  });
  await warnings(async () => {
    f.controller.configure(f.settings({ generate: true, audioConnectionId: "connection-1" }));
    f.controller.setBaseCue("home");
    await settle();
    await f.tick(30_000);
    await f.tick(120_000);
    assert.deepEqual(f.notices.filter(Boolean), ["musicFailed"]);
    await f.tick(60_000);
    held = true;
    // Away and back: the cue's ask reads the expired readiness again before it sees its failure.
    f.controller.setBaseCue("date");
    f.controller.setBaseCue("home");
    await settle();
    f.controller.retryMusic();
    await settle();
    assert.equal(probes.length, 2, "the cue's own check, then Try again's");
    probes[0].resolve(false);
    await settle();
    probes[1].resolve(true);
    await settle();
  });
  assert.equal(f.made.length, 4, "Try again asks at once");
  assert.match(f.calls.play.at(-1).tag, /:take$/u);
});

test("0.34.0: with Emotion cues on, a line's cues are what the voice reads, under a clip key of their own", async (t) => {
  const f = fixture();
  t.after(() => f.controller.dispose());
  f.controller.setDeps({
    post: () => assert.fail("Voicing a line asks for no brief"),
    debugMode: false,
    lis: [{ id: "li-kai-ab12", name: "Kai", cardId: "", voiceGender: "male", pronouns: null }],
    player: { name: "Ines", personaId: "" },
    onTracks() {},
  });
  const line = { speaker: "Kai", text: "I love you.", voiced: "[hushed whisper] I love you. [gasps]" };
  const said = async (settings, segment, options) => {
    f.controller.configure(f.settings({ tts: true, dialogueVolume: 1, muted: false, ...settings }));
    assert.equal(await f.controller.speak(segment, "main-1/0r0/1", options), "spoken");
    const { text, cacheKey } = f.calls.speak.at(-1);
    return { text, cacheKey };
  };
  const key = "otome-forge:r-foldertest-aaaaaa:main-1/0r0/1";
  assert.deepEqual(await said({ emotionCues: true }, line), { text: line.voiced, cacheKey: `${key}~cues` });
  assert.deepEqual(await said({ emotionCues: false }, line), { text: "I love you.", cacheKey: key });
  assert.deepEqual(await said({ emotionCues: true }, { speaker: "Kai", text: "Hm." }), { text: "Hm.", cacheKey: key });
  assert.deepEqual(await said({ emotionCues: true }, line, { cache: false }), {
    text: line.voiced,
    cacheKey: undefined,
  });
});

// ── #2585: sound cues ──

const canSound = { configured: true, music: true, soundEffects: true };
/** An Engine whose sound-effect calls wait for the test: `posts` lists each paid call as it was sent. */
function soundEngine(config = () => ({ ...canSound, connectionId: "connection-1" })) {
  const posts = [];
  const post = (url, body, { signal }) =>
    new Promise((resolve, reject) => {
      posts.push({ url, body: { ...body }, signal, resolve, reject });
      signal.addEventListener("abort", () => reject(Object.assign(new Error("stopped"), { name: "AbortError" })));
    });
  return { posts, engine: { get: (url) => config(url), post } };
}
const soundLine = (sound, index) => ({
  segment: { speaker: "", text: `Line ${index}.`, ...(sound ? { sound } : {}) },
  ref: `main-1/0r0/${index}`,
});
const gets = (f) => f.calls.api.filter(({ method }) => method === "GET").map(({ url }) => url);
/** Runs with the console's warnings collected instead of printed. */
async function warnings(run) {
  const warn = console.warn;
  const said = [];
  console.warn = (message) => said.push(String(message));
  try {
    await run();
  } finally {
    console.warn = warn;
  }
  return said;
}

test("#2585: a sound cue is one paid call on the story's connection, made ahead in order, and plays as its line appears", async (t) => {
  const { posts, engine } = soundEngine();
  const f = fixture(undefined, undefined, engine);
  t.after(() => f.controller.dispose());
  f.controller.setDeps({
    post: () => assert.fail("A sound needs no brief"),
    debugMode: true,
    lis: [],
    player: { name: "Ines", personaId: "" },
    onTracks() {},
  });
  // Voices are off: Sound cues do not need them.
  f.controller.configure(f.settings({ soundCues: true, audioConnectionId: "connection-1" }));
  const lines = ["Rain against the window", "", "a door slams", "rain against the  window"].map(soundLine);
  assert.deepEqual(
    lines.map((line) => f.controller.wouldSound(line.segment)),
    [true, false, true, true],
  );
  const leave = f.controller.playSound(lines[0].segment);
  f.controller.prepare(lines);
  await settle();
  assert.deepEqual(gets(f), ["/audio/config?audioConnectionId=connection-1"]);
  assert.equal(posts.length, 1, "the line and the look-ahead share one request");
  assert.equal(posts[0].url, "/audio/generate");
  assert.deepEqual(
    posts[0].body,
    { kind: "sfx", prompt: "Rain against the window", audioConnectionId: "connection-1", debugMode: true },
    "the cue's words as written, and no music context",
  );
  assert.deepEqual(f.calls.sfx, [], "nothing plays before its clip is ready");
  posts[0].resolve({ tag: "sfx:generated:rain", path: "sfx/generated/rain.mp3", cached: false });
  await settle();
  assert.deepEqual(f.calls.sfx, [{ tag: "sfx:generated:rain", path: "sfx/generated/rain.mp3" }]);
  assert.deepEqual(
    posts.map((call) => call.body.prompt),
    ["Rain against the window", "a door slams"],
    "then the next sound, one at a time",
  );
  leave();
  // The reader goes on before the door's clip is ready, and leaves that line too: it never plays.
  f.controller.playSound(lines[2].segment)();
  posts[1].resolve({ tag: "sfx:generated:door", path: "sfx/generated/door.mp3", cached: false });
  await settle();
  f.controller.playSound(lines[3].segment);
  await settle();
  assert.deepEqual(
    f.calls.sfx.map(({ tag }) => tag),
    ["sfx:generated:rain", "sfx:generated:rain"],
    "the same words again play the clip already made",
  );
  assert.equal(posts.length, 2);
  assert.equal(f.calls.brief.length, 0);
});

test("#2585: the Engine's default makes the sounds when the story's connection cannot; with neither, one notice and no call", async (t) => {
  // An older Engine leaves soundEffects out for the story's connection: anything but true cannot.
  const own = soundEngine((url) =>
    url.includes("audioConnectionId=")
      ? { configured: true, music: true, connectionId: "c1" }
      : { ...canSound, connectionId: "def" },
  );
  const a = fixture(undefined, undefined, own.engine);
  t.after(() => a.controller.dispose());
  a.controller.configure(a.settings({ soundCues: true, audioConnectionId: "c1" }));
  a.controller.prepare([soundLine("rain", 0)]);
  await settle();
  assert.deepEqual(gets(a), ["/audio/config?audioConnectionId=c1", "/audio/config"]);
  assert.equal(own.posts[0].body.audioConnectionId, "def");

  const none = soundEngine((url) => {
    if (url.includes("audioConnectionId=")) throw new Error("409: the connection is gone");
    return { connectionId: null, configured: false, music: false, soundEffects: false };
  });
  const b = fixture(undefined, undefined, none.engine);
  t.after(() => b.controller.dispose());
  const notices = [];
  b.controller.subscribe(() => notices.push(b.controller.getSnapshot().notice?.kind));
  b.controller.configure(b.settings({ soundCues: true, audioConnectionId: "gone" }));
  const lines = ["rain", "a door", "thunder", "a bell", "steps"].map(soundLine);
  b.controller.prepare(lines);
  for (const line of lines) b.controller.playSound(line.segment);
  await settle();
  assert.equal(none.posts.length, 0);
  assert.deepEqual(notices.filter(Boolean), ["soundUnavailable"], "once, for five cues");
  assert.equal(gets(b).length, 2, "and the Engine is not asked again for every line");
});

test("#2585: a sound that failed is said once and not asked for again until Sound cues change; a refusal lets the rest wait", async (t) => {
  const { posts, engine } = soundEngine();
  const f = fixture(undefined, undefined, engine);
  t.after(() => f.controller.dispose());
  const notices = [];
  f.controller.subscribe(() => notices.push(f.controller.getSnapshot().notice?.kind));
  const saved = f.settings({ soundCues: true });
  f.controller.configure(saved);
  const lines = ["rain", "a door", "thunder"].map(soundLine);
  const asked = () => posts.map((call) => call.body.prompt);
  const said = await warnings(async () => {
    f.controller.prepare(lines);
    await settle();
    posts[0].reject(new Error("502"));
    await settle();
    assert.deepEqual(asked(), ["rain"], "the sounds still waiting are let go");
    f.controller.prepare(lines.slice(1));
    await settle();
    assert.deepEqual(asked(), ["rain", "a door"], "until the next line hands them over");
    posts[1].reject(new Error("502"));
    await settle();
    f.controller.playSound(lines[0].segment);
    f.controller.prepare(lines);
    await settle();
    assert.deepEqual(asked(), ["rain", "a door", "thunder"], "a failed sound is not asked for again");
  });
  assert.deepEqual(said, Array(2).fill("Otome Hearth could not make a sound effect"));
  assert.deepEqual(notices.filter(Boolean), ["soundFailed"], "one notice for two failures");
  assert.deepEqual(f.calls.sfx, []);
  f.controller.configure({ ...saved, soundCues: false });
  assert.equal(posts[2].signal.aborted, true, "turning Sound cues off stops the request still pending");
  f.controller.configure(saved);
  f.controller.prepare(lines.slice(0, 1));
  await settle();
  assert.deepEqual(asked().slice(3), ["rain"], "asked again once the setting changed");
});

test("#2585: only the saved settings pay for a sound; a preview and the quick mute ask for nothing, and a saved silence stops a request", async (t) => {
  const { posts, engine } = soundEngine();
  const f = fixture(undefined, undefined, engine);
  const saved = f.settings({ soundCues: true });
  f.controller.configure(saved);
  const lines = ["rain", "a door"].map(soundLine);
  const read = async () => {
    f.controller.playSound(lines[0].segment);
    f.controller.prepare(lines);
    await settle();
  };
  // The reader's quick mute changes only what is heard: nothing would be, so nothing new is asked for.
  f.controller.setMuted(true);
  assert.equal(f.controller.wouldSound(lines[0].segment), false);
  await read();
  f.controller.setMuted(false);
  // Settings → Audio previews Mute off over a saved Mute: the line would be heard, but nothing is paid for.
  f.controller.configure(saved, { ...saved, muted: true });
  assert.equal(f.controller.wouldSound(lines[0].segment), true);
  await read();
  assert.equal(f.calls.api.length, 0);
  f.controller.configure(saved);
  await read();
  assert.equal(posts.length, 1);
  // A saved Sound effects level of 0 stops the pending request, and that is no failure.
  const said = await warnings(async () => {
    f.controller.configure({ ...saved, sfxVolume: 0 });
    await settle();
  });
  assert.equal(posts[0].signal.aborted, true);
  assert.deepEqual(said, []);
  assert.equal(f.controller.getSnapshot().notice, null);
  f.controller.configure(saved);
  await read();
  assert.deepEqual(
    posts.map((call) => call.body.prompt),
    ["rain", "rain"],
    "so it is asked for again",
  );
  // A clip that arrives once the line is muted plays nothing, and leaving the story stops what is pending.
  f.controller.setMuted(true);
  posts[1].resolve({ tag: "sfx:generated:rain", path: "sfx/generated/rain.mp3", cached: false });
  await settle();
  assert.deepEqual(f.calls.sfx, []);
  f.controller.setMuted(false);
  f.controller.prepare(lines);
  await settle();
  assert.equal(posts[2].body.prompt, "a door");
  f.controller.dispose();
  assert.equal(posts[2].signal.aborted, true);
  assert.equal(f.controller.wouldSound(lines[0].segment), false);
});

test("#2585: a line asks for its sound once: a quick mute and unmute neither loses a clip still being made nor plays one again", async (t) => {
  const { posts, engine } = soundEngine();
  const f = fixture(undefined, undefined, engine);
  t.after(() => f.controller.dispose());
  f.controller.configure(f.settings({ soundCues: true }));
  const lines = ["rain"].map(soundLine);
  /** The reader's quick mute and unmute on a line: it asks for the sound again only when Sound cues change. */
  const flick = async () => {
    for (const muted of [true, false]) {
      f.controller.setMuted(muted);
      assert.equal(f.controller.audioSettings.soundCues, true);
      f.controller.prepare(lines);
      await settle();
    }
  };
  f.controller.playSound(lines[0].segment);
  f.controller.prepare(lines);
  await settle();
  await flick();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].signal.aborted, false, "the mute stops nothing being made");
  posts[0].resolve({ tag: "sfx:generated:rain", path: "sfx/generated/rain.mp3", cached: false });
  await settle();
  assert.equal(f.calls.sfx.length, 1, "the sound asked for before the mute plays once it is ready");
  await flick();
  assert.equal(f.calls.sfx.length, 1, "and nothing plays it again");
  assert.equal(posts.length, 1);
});
