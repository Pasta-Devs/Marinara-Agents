// Package clients use the Engine's stores, services and components through sources/host-client-overlay
// (Pasta-Devs/Marinara-Agents#1478, #1487). With `globalThis.__MARINARA_HOST__` (version 1) every adapter hands package
// code the Engine's live object. Without a member, the ui and chat stores are read-only copies that never write, the
// other stores are inert, dialogs resolve as cancelled with a notice, voice playback reports it is unavailable, Select
// and Popover are a native select and a plain panel, and the API client, emoji catalog and Modal fail the package load:
// never a bundled copy.
//
// Each adapter is bundled by esbuild exactly as the feature build resolves it, with small stand-ins for react, zustand
// and sonner, then evaluated against a host namespace (or none). Plain-DOM packages, whose builders join their files
// with no bundler, render the Engine's controls through sources/helper-kit/host-controls.js instead; it is evaluated as
// the first part of such a bundle.
// Run: node tests/host-client-adapters.regression.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const overlay = join(repoRoot, "sources/host-client-overlay/packages/client/src");
// esbuild arrives with tsx (a locked dev dependency).
const esbuild = createRequire(join(repoRoot, "package.json"))("esbuild");

const standIns = {
  react: `
const values = new Map();
export function createContext(defaultValue) {
  const context = { defaultValue };
  context.Provider = { context };
  contexts.push(context);
  return context;
}
export function createElement(type, props, ...children) {
  return { type, props: { ...props, children: children.length > 1 ? children : children[0] } };
}
export function useContext(context) { return values.has(context) ? values.get(context) : context.defaultValue; }
export const useState = (initial) => [typeof initial === "function" ? initial() : initial, () => undefined];
export const useLayoutEffect = () => undefined;
export const useMemo = (factory) => factory();
export const useCallback = (callback) => callback;
export const useId = () => ":r1:";
export const useRef = (initial) => ({ current: initial });
export const useEffect = (effect) => globalThis.__standInReact.effects.push(effect);
export const useSyncExternalStore = (_subscribe, snapshot) => snapshot();
const contexts = [];
const createContextImpl = createContext;
globalThis.__standInReact = {
  /** useEffect callbacks in render order; a test runs them itself. */
  effects: [],
  inside(element, read) {
    values.set(element.type.context, element.props.value);
    try { return read(); } finally { values.delete(element.type.context); }
  },
  /** Runs read() with the react-i18next context (the one created with an undefined default) set to value. */
  insideContext(value, read) {
    const context = contexts.find((candidate) => candidate.defaultValue === undefined);
    values.set(context, value);
    try { return read(); } finally { values.delete(context); }
  },
  /** Runs read() with every context created with this default value set to value. */
  insideDefault(defaultValue, value, read) {
    const chosen = contexts.filter((candidate) => candidate.defaultValue === defaultValue);
    for (const context of chosen) values.set(context, value);
    try { return read(); } finally { for (const context of chosen) values.delete(context); }
  },
};`,
  "react-i18next": `
import { createContext } from "react";
export const I18nContext = createContext(undefined);
export const I18nextProvider = function I18nextProvider() {};
export const getI18n = () => globalThis.__engineI18n;`,
  "react-dom": `export const createPortal = (children, container) => ({ portal: children, container });`,
  "react/jsx-runtime": `
export const jsx = (type, props) => ({ type, props });
export const jsxs = jsx;
export const Fragment = Symbol.for("fragment");`,
  zustand: `
function createStoreImpl(createState) {
  let state;
  const listeners = new Set();
  const setState = (partial, replace) => {
    const next = typeof partial === "function" ? partial(state) : partial;
    if (Object.is(next, state)) return;
    const previous = state;
    state = replace ?? (typeof next !== "object" || next === null) ? next : Object.assign({}, state, next);
    listeners.forEach((listener) => listener(state, previous));
  };
  const getState = () => state;
  const subscribe = (listener) => (listeners.add(listener), () => listeners.delete(listener));
  const api = { setState, getState, getInitialState: () => initial, subscribe };
  const initial = (state = createState(setState, getState, api));
  return api;
}
const createImpl = (createState) => {
  const api = createStoreImpl(createState);
  return Object.assign((selector = (state) => state) => selector(api.getState()), api);
};
export const createStore = (createState) => (createState ? createStoreImpl(createState) : createStoreImpl);
export const create = (createState) => (createState ? createImpl(createState) : createImpl);`,
  clsx: `export const clsx = (...values) => values.flat().filter(Boolean).join(" ");`,
  "tailwind-merge": `export const twMerge = (value) => value;`,
  sonner: `
export const toast = Object.assign((message) => globalThis.__toasts.push(["toast", message]), {
  error: (message) => globalThis.__toasts.push(["error", message]),
});`,
};

const temporary = await mkdtemp(join(tmpdir(), "host-client-adapters-"));
let builds = 0;
/** One adapter, bundled the way a package build bundles it. */
async function bundle(relativePath, sourceRoot = overlay) {
  const outfile = join(temporary, `${++builds}.mjs`);
  await esbuild.build({
    entryPoints: [join(sourceRoot, relativePath)],
    bundle: true,
    format: "esm",
    platform: "neutral",
    jsx: "automatic",
    logLevel: "silent",
    outfile,
    plugins: [
      {
        name: "stand-ins",
        setup(build) {
          build.onResolve(
            { filter: /^(react|react-dom|react\/jsx-runtime|react-i18next|zustand|sonner|clsx|tailwind-merge)$/ },
            (args) => ({
              path: args.path,
              namespace: "stand-in",
            }),
          );
          build.onResolve({ filter: /^@marinara-engine\/shared$/ }, () => ({ path: "shared", namespace: "stand-in" }));
          build.onLoad({ filter: /.*/, namespace: "stand-in" }, (args) => ({
            contents: standIns[args.path] ?? "export {};",
            loader: "js",
          }));
        },
      },
    ],
  });
  return outfile;
}

const bundles = {};
for (const path of [
  "stores/ui.store.ts",
  "stores/chat.store.ts",
  "stores/agent.store.ts",
  "stores/sidecar.store.ts",
  "stores/dialog.store.ts",
  "stores/gallery.store.ts",
  "stores/encounter.store.ts",
  "stores/game-state.store.ts",
  "stores/backfill.store.ts",
  "lib/app-dialogs.ts",
  "lib/tts-service.ts",
  "lib/api-client.ts",
  "lib/emoji-catalog.generated.ts",
  "components/ui/Modal.tsx",
  "components/ui/Switch.tsx",
  "components/ui/Checkbox.tsx",
  "components/ui/Spinner.tsx",
  "components/ui/Tabs.tsx",
  "components/ui/SearchInput.tsx",
  "components/ui/Select.tsx",
  "components/ui/Popover.tsx",
]) {
  bundles[path] = await bundle(path);
}
// World Maps reads and changes pending moves through the Engine's chat store (package-owned, not an overlay).
const mapsTransitions = "features/spatial-context/pending-spatial-transitions.ts";
bundles[mapsTransitions] = await bundle(
  mapsTransitions,
  join(repoRoot, "packages/hierarchical-maps/src/engine/packages/client/src"),
);

let loads = 0;
/** Evaluates one adapter as a package client does, after the Engine set (or did not set) the namespace. */
async function load(path, { host, storage = {} } = {}) {
  const touched = [];
  globalThis.__toasts = [];
  globalThis.localStorage = {
    getItem(key) {
      touched.push(["getItem", key]);
      if (typeof storage === "function") return storage(key);
      return storage[key] ?? null;
    },
    setItem: (key) => touched.push(["setItem", key]),
    removeItem: (key) => touched.push(["removeItem", key]),
  };
  if (host === undefined) delete globalThis.__MARINARA_HOST__;
  else globalThis.__MARINARA_HOST__ = host;
  const module = await import(`${pathToFileURL(bundles[path]).href}?load=${++loads}`);
  return { module, touched, toasts: globalThis.__toasts };
}

const { create } = await import(`data:text/javascript,${encodeURIComponent(standIns.zustand)}`);
const hostWith = (members) => ({ version: 1, ...members });
const writes = (touched) => touched.filter(([method]) => method !== "getItem");

// ── Every store: the Engine's live hook itself ───────────────────────────────────────────────────────────────────
const storeExports = {
  ui: ["stores/ui.store.ts", "useUIStore"],
  chat: ["stores/chat.store.ts", "useChatStore"],
  agent: ["stores/agent.store.ts", "useAgentStore"],
  sidecar: ["stores/sidecar.store.ts", "useSidecarStore"],
  dialog: ["stores/dialog.store.ts", "useDialogStore"],
  gallery: ["stores/gallery.store.ts", "useGalleryStore"],
  encounter: ["stores/encounter.store.ts", "useEncounterStore"],
  gameState: ["stores/game-state.store.ts", "useGameStateStore"],
  backfill: ["stores/backfill.store.ts", "useRollingBackfillStore"],
};
for (const [name, [path, exportName]] of Object.entries(storeExports)) {
  const live = create(() => ({ activeChatId: "engine-chat", marker: name }));
  const { module, touched } = await load(path, {
    host: hostWith({ stores: { [name]: live } }),
    storage: () => assert.fail(`${name}: the adapter read browser storage although the Engine shares its store`),
  });
  if (name === "chat") {
    // The chat adapter wraps the hook for PackageChatScope; the store underneath is the Engine's.
    assert.equal(module.useChatStore.getState(), live.getState());
    assert.equal(module.useChatStore.subscribe, live.subscribe);
    module.useChatStore.setState({ marker: "changed by the package" });
    assert.equal(live.getState().marker, "changed by the package", "a package change reaches the Engine's store");
  } else {
    assert.equal(module[exportName], live, `${name}: the package uses the Engine's own hook`);
  }
  assert.deepEqual(touched, [], `${name}: nothing read or written in browser storage`);
}

// ── ui: without the namespace, a copy seeded from the saved settings that never writes ─────────────────────────────
{
  const stored = JSON.stringify({
    state: { debugMode: true, conversationCallVoiceVolume: 40, enterToSendConvo: false, closeModal: "not an action" },
    version: 103,
  });
  const { module, touched } = await load("stores/ui.store.ts", { storage: { "marinara-engine-ui": stored } });
  const state = module.useUIStore.getState();
  assert.equal(state.debugMode, true);
  assert.equal(state.conversationCallVoiceVolume, 40);
  assert.equal(state.enterToSendConvo, false);
  assert.equal(state.enableStreaming, true, "a setting the Engine has not saved keeps the Engine's default");
  assert.equal(typeof state.closeModal, "function", "a saved value never replaces an action");
  state.setConversationCallVoiceVolume(250);
  state.closeAllDetails();
  assert.equal(
    module.useUIStore((current) => current.conversationCallVoiceVolume),
    100,
  );
  assert.deepEqual(touched, [["getItem", "marinara-engine-ui"]], "the copy read the key once and never wrote it");
}
for (const [label, options] of [
  ["a newer namespace", { host: { version: 2, stores: { ui: create(() => ({ debugMode: true })) } } }],
  ["blocked storage", { storage: () => assert.fail("unreachable") && null }],
  ["settings that are not JSON", { storage: { "marinara-engine-ui": "{" } }],
]) {
  const blocked =
    label === "blocked storage"
      ? () => {
          throw new Error("SecurityError");
        }
      : options.storage;
  const { module, touched } = await load("stores/ui.store.ts", { ...options, storage: blocked });
  assert.equal(module.useUIStore.getState().debugMode, false, `${label}: the Engine's defaults stand`);
  assert.deepEqual(writes(touched), [], `${label}: nothing was written`);
}

// ── chat: PackageChatScope shows a call's chat to the Engine components inside it ─────────────────────────────────
{
  const live = create(() => ({ activeChatId: "chat-b", isStreaming: true, streamingChatId: "chat-b" }));
  const { module } = await load("stores/chat.store.ts", { host: hostWith({ stores: { chat: live } }) });
  const { PackageChatScope, useChatStore } = module;
  assert.equal(
    useChatStore((state) => state.activeChatId),
    "chat-b",
  );
  const scope = PackageChatScope({ chatId: "call-chat-a", children: null });
  const scoped = globalThis.__standInReact.inside(scope, () => ({
    activeChatId: useChatStore((state) => state.activeChatId),
    streamingChatId: useChatStore((state) => state.streamingChatId),
    whole: useChatStore(),
    again: useChatStore(),
  }));
  assert.equal(scoped.activeChatId, "call-chat-a", "inside the scope the call's chat is the open chat");
  assert.equal(scoped.streamingChatId, "chat-b", "only the open chat is scoped");
  assert.equal(scoped.whole, scoped.again, "a whole-state selector stays referentially stable");
  assert.equal(useChatStore.getState().activeChatId, "chat-b", "getState() is never scoped");
}

// ── chat: without the namespace, nothing open or streaming; saved map moves read-only; no writer writes ──────────
{
  const move = {
    transition: { commandId: "command-1", destinationId: "kitchen" },
    destinationName: "Kitchen",
    relation: "child",
    status: "ready",
  };
  const { module, touched } = await load("stores/chat.store.ts", {
    storage: {
      "marinara-pending-spatial-transitions": JSON.stringify([
        ["chat-1", move],
        ["bad", null],
      ]),
    },
  });
  const state = module.useChatStore.getState();
  assert.equal(state.activeChatId, null);
  assert.equal(state.isStreaming, false);
  assert.equal(state.streamingChatId, null);
  assert.deepEqual([...state.pendingSpatialTransitions.keys()], ["chat-1"]);
  state.setPendingSpatialTransition("chat-2", move);
  state.clearPendingSpatialTransition("chat-1");
  state.setActiveChat({ id: "chat-9" });
  state.reset();
  module.useChatStore.setState({ activeChatId: "chat-9" });
  assert.equal(module.useChatStore.getState().activeChatId, null, "setState is a no-op");
  assert.deepEqual([...module.useChatStore.getState().pendingSpatialTransitions.keys()], ["chat-1"]);
  assert.deepEqual(writes(touched), [], "never writes the active chat, drafts or map moves");
}

// ── the other stores without the namespace: inert, and the [youtube] gate knows ────────────────────────────────────
{
  const { module: agent, touched } = await load("stores/agent.store.ts");
  assert.equal(agent.hostAgentStoreAvailable, false);
  agent.useAgentStore.getState().setYoutubePlay({ searchQuery: "song", mood: "call" });
  const { module: liveAgent } = await load("stores/agent.store.ts", {
    host: hostWith({ stores: { agent: create(() => ({})) } }),
  });
  assert.equal(liveAgent.hostAgentStoreAvailable, true);
  const { module: sidecar } = await load("stores/sidecar.store.ts");
  assert.equal(sidecar.useSidecarStore.getState().modelDownloaded, false, "Local Model is not offered");
  await sidecar.useSidecarStore.getState().fetchStatus();
  const { module: gameState } = await load("stores/game-state.store.ts");
  gameState.useGameStateStore.getState().setGameState({ id: "state" });
  assert.equal(gameState.useGameStateStore.getState().current, null);
  assert.deepEqual(writes(touched), []);
}

// ── dialogs: the Engine's module, or an at-once cancel with a notice ─────────────────────────────────────────────
{
  const calls = [];
  const dialogs = {
    showAlertDialog: async (options) => calls.push(["alert", options]),
    showConfirmDialog: async (options) => (calls.push(["confirm", options]), true),
    showPromptDialog: async () => "typed",
    showChoiceDialog: async () => "picked",
  };
  const { module } = await load("lib/app-dialogs.ts", { host: hostWith({ services: { dialogs } }) });
  assert.equal(module.showConfirmDialog, dialogs.showConfirmDialog);
  assert.equal(await module.showConfirmDialog({ message: "Delete?" }), true);
  assert.equal(await module.showPromptDialog({ message: "Name?" }), "typed");

  const missing = await load("lib/app-dialogs.ts");
  assert.equal(await missing.module.showConfirmDialog({ message: "Delete?" }), false);
  assert.equal(await missing.module.showPromptDialog({ message: "Name?" }), null);
  assert.equal(await missing.module.showChoiceDialog({ message: "Pick", choices: [] }), null);
  assert.equal(await missing.module.showAlertDialog({ message: "Hi" }), undefined);
  assert.deepEqual(missing.toasts[0], ["error", "This dialog needs a newer Marinara Engine."]);
}

// ── voice playback: the Engine's service, or a clear refusal ────────────────────────────────────────────────────
{
  const ttsService = { speak: async () => undefined, speakSequence: async () => undefined, stop() {} };
  const { module } = await load("lib/tts-service.ts", { host: hostWith({ services: { tts: { ttsService } } }) });
  assert.equal(module.ttsService, ttsService);
  assert.equal(module.ttsUnavailableReason, null);
  const missing = await load("lib/tts-service.ts");
  await assert.rejects(missing.module.ttsService.speakSequence([]), /Voice playback needs a newer Marinara Engine/u);
  assert.equal(missing.module.ttsService.getState(), "error");
  missing.module.ttsService.stop();
  assert.match(missing.module.ttsUnavailableReason, /capability API 1\.341/u);
}

// ── API client, emoji catalog and Modal: the Engine's, or the package does not load ───────────────────────────────
{
  class ApiError extends Error {}
  const apiModule = { api: { get: async () => "data" }, ApiError, getApiErrorMessage: () => "m", isJsonRepairApiError };
  function isJsonRepairApiError() {
    return false;
  }
  const { module: api } = await load("lib/api-client.ts", { host: hostWith({ api: apiModule }) });
  assert.equal(api.api, apiModule.api);
  assert.equal(api.ApiError, ApiError, "one ApiError class on both sides of instanceof");
  assert.equal(api.isJsonRepairApiError, isJsonRepairApiError);
  await assert.rejects(load("lib/api-client.ts"), /does not provide the API client; .*capability API 1\.341/u);

  const emojiCatalog = { EMOJI_CATEGORIES: [{ label: "Smileys", icon: "😀", emojis: ["😀"] }], EMOJI_SEARCH_NAMES: {} };
  const { module: emoji } = await load("lib/emoji-catalog.generated.ts", {
    host: hostWith({ data: { emojiCatalog } }),
  });
  assert.equal(emoji.EMOJI_CATEGORIES, emojiCatalog.EMOJI_CATEGORIES);
  await assert.rejects(load("lib/emoji-catalog.generated.ts"), /does not provide the emoji catalog/u);
  await assert.rejects(
    load("lib/emoji-catalog.generated.ts", { host: hostWith({ data: {} }) }),
    /does not provide the emoji catalog/u,
  );

  function HostModal() {}
  globalThis.CSS = { escape: (value) => value.replace(/[\\:]/gu, "\\$&") };
  const { module: modal } = await load("components/ui/Modal.tsx", {
    host: hostWith({ components: { Modal: HostModal } }),
  });
  const plain = modal.Modal({ open: true, onClose() {}, title: "Setup", children: "board", width: "max-w-lg" });
  assert.equal(plain.type, HostModal, "a game's dialog is the Engine's Modal");
  assert.equal(plain.props.width, "max-w-lg");
  assert.equal(plain.props.children, "board");

  // Inside Slurp's portal the content keeps Slurp's scope and the variables the dialog panel does not set itself.
  const portal = {
    tagName: "DIV",
    getAttribute: (name) =>
      ({ "data-marinara-capability-scope": "slurp2", class: "mari-chrome-token-scope" })[name] ?? null,
    style: Object.assign(["--noodle-accent", "--background"], {
      item(index) {
        return this[index];
      },
      getPropertyValue: (name) => ({ "--noodle-accent": "#ff7ec1", "--background": "#17121b" })[name],
    }),
  };
  const portalScope = modal.ModalPortalContext.Provider;
  const scoped = globalThis.__standInReact.inside({ type: portalScope, props: { value: portal } }, () =>
    modal.Modal({ open: true, onClose() {}, title: "Share", children: "post" }),
  );
  assert.equal(scoped.type, HostModal);
  assert.equal(scoped.props.focusScopePortalSelector, '[data-marinara-package-modal-layer="\\:r1\\:"]');
  const wrapper = scoped.props.children;
  assert.equal(wrapper.props["data-marinara-capability-scope"], "slurp2");
  assert.deepEqual(wrapper.props.style, { "--noodle-accent": "#ff7ec1", display: "contents" });
  assert.equal(wrapper.props.children.props.value, portal, "until the dialog's layer exists, portals use Slurp's");
  // Inside a package's own i18n instance, the Engine's Modal translates with the Engine's and the content with the package's.
  globalThis.__engineI18n = { name: "engine" };
  const { module: translated } = await load("components/ui/Modal.tsx", {
    host: hostWith({ components: { Modal: HostModal } }),
  });
  const packageTranslation = { i18n: { name: "noodle" } };
  const modalWithI18n = globalThis.__standInReact.insideContext(packageTranslation, () =>
    translated.Modal({ open: true, onClose() {}, title: "Intro", children: "hello" }),
  );
  assert.match(modalWithI18n.type.name, /^I18nextProvider/u, "the Engine's Modal renders with the Engine's i18n");
  assert.equal(modalWithI18n.props.i18n, globalThis.__engineI18n);

  // Switch, Checkbox and Spinner (capability API 1.830): the Engine's, or the package does not load.
  for (const name of ["Switch", "Checkbox", "Spinner"]) {
    function HostComponent() {}
    const file = `components/ui/${name}.tsx`;
    const { module } = await load(file, { host: hostWith({ components: { [name]: HostComponent } }) });
    assert.equal(module[name], HostComponent, `the package's ${name} is the Engine's`);
    await assert.rejects(
      load(file, { host: hostWith({ components: {} }) }),
      new RegExp(`does not provide the ${name} component.*capability API 1\\.830`, "u"),
    );
  }
  // Tabs and SearchInput (capability API 1.832). The search field renders under the Engine's i18n.
  for (const name of ["Tabs", "SearchInput"]) {
    function HostComponent() {}
    const file = `components/ui/${name}.tsx`;
    const { module } = await load(file, { host: hostWith({ components: { [name]: HostComponent } }) });
    const rendered = name === "Tabs" ? null : module.SearchInput({ value: "", onChange() {}, label: "Search" });
    if (name === "Tabs") assert.equal(module.Tabs, HostComponent, "the package's Tabs is the Engine's");
    else {
      assert.match(rendered.type.name, /^I18nextProvider/u);
      assert.equal(rendered.props.i18n, globalThis.__engineI18n);
      assert.equal(rendered.props.children.type, HostComponent, "the package's SearchInput is the Engine's");
      assert.equal(rendered.props.children.props.label, "Search");
    }
    await assert.rejects(
      load(file, { host: hostWith({ components: {} }) }),
      new RegExp(`does not provide the ${name} component.*capability API 1\\.832`, "u"),
    );
  }
  assert.equal(modalWithI18n.props.children.type, HostModal);
  const packageProvider = modalWithI18n.props.children.props.children;
  assert.equal(packageProvider.props.value, packageTranslation, "its content keeps the package's own i18n");
  assert.equal(packageProvider.props.children, "hello");
  delete globalThis.__engineI18n;
  await assert.rejects(load("components/ui/Modal.tsx"), /does not provide the Modal component/u);
}

// ── Select and Popover (capability API 1.831 and 1.836): the Engine's, or a native select and a plain panel ──────
{
  function HostSelect() {}
  function HostPopover() {}
  const { module: hostSelect } = await load("components/ui/Select.tsx", {
    host: hostWith({ components: { Select: HostSelect } }),
  });
  assert.equal(hostSelect.Select, HostSelect, "the package's Select is the Engine's");
  const { module: hostPopover } = await load("components/ui/Popover.tsx", {
    host: hostWith({ components: { Popover: HostPopover, Modal: () => null } }),
  });
  assert.equal(hostPopover.Popover, HostPopover, "the package's Popover is the Engine's");

  const options = [
    { value: "calm", label: "Calm", description: "Slow and quiet" },
    { value: "loud", label: "Loud", disabledReason: "Needs a voice" },
  ];
  const rows = (field) => [field.props.children].flat(Infinity).filter(Boolean);
  for (const host of [hostWith({ components: {} }), undefined]) {
    const { module } = await load("components/ui/Select.tsx", { host });
    const picks = [];
    const empty = module.Select({
      value: null,
      options,
      onChange: (value) => picks.push(value),
      label: "Mood",
      placeholder: "Pick a mood",
      className: "field",
      id: "mood",
    });
    assert.equal(empty.type, "select", "an older Engine gets a native select");
    assert.equal(empty.props["aria-label"], "Mood");
    assert.equal(empty.props.className, "field");
    assert.equal(empty.props.value, "", "nothing picked shows the placeholder");
    assert.deepEqual(
      rows(empty).map((row) => [row.props.value, row.props.children, Boolean(row.props.disabled), row.props.title]),
      [
        ["", "Pick a mood", true, undefined],
        ["calm", "Calm", false, "Slow and quiet"],
        ["loud", "Loud", true, "Needs a voice"],
      ],
    );
    empty.props.onChange({ target: { value: "calm" } });
    assert.deepEqual(picks, ["calm"]);
    const picked = module.Select({ value: "calm", options, onChange() {}, label: "Mood" });
    assert.equal(picked.props.value, "calm");
    assert.deepEqual(
      rows(picked).map((row) => row.props.value),
      ["calm", "loud"],
      "no placeholder row once a value is picked",
    );
  }

  // The Modal is in every Engine with the host namespace; the fallback reads its portal layer.
  const { module: plain } = await load("components/ui/Popover.tsx", {
    host: hostWith({ components: { Modal: () => null } }),
  });
  const listeners = new Map();
  const view = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => listeners.get(type) === listener && listeners.delete(type),
  };
  const body = { tagName: "BODY" };
  const anchor = {
    ownerDocument: { defaultView: view, body },
    getBoundingClientRect: () => ({ top: 100, bottom: 130, left: 40, right: 140, width: 100 }),
    contains: (node) => node === anchor,
  };
  let closes = 0;
  const props = { open: true, onClose: () => (closes += 1), anchorRef: { current: anchor }, children: "menu" };
  globalThis.__standInReact.effects = [];
  const below = plain.Popover({
    ...props,
    matchAnchorWidth: true,
    role: "menu",
    panelAttributes: { "data-test": "x" },
  });
  assert.equal(below.container, body, "the panel renders into the anchor's page");
  const layer = { tagName: "DIV" };
  const inDialog = globalThis.__standInReact.insideDefault(null, layer, () => plain.Popover(props));
  assert.equal(
    inDialog.container,
    layer,
    "inside a package dialog the panel renders into its layer and keeps its styles",
  );
  assert.equal(inDialog.portal.props.style.pointerEvents, "auto", "presses on the panel reach it through the layer");
  const panel = below.portal;
  assert.equal(panel.props.role, "menu");
  assert.equal(panel.props["data-test"], "x");
  assert.equal(panel.props.children, "menu");
  const { top, left, minWidth, maxHeight, position, zIndex } = panel.props.style;
  assert.deepEqual(
    { top, left, minWidth, maxHeight, position, zIndex },
    { top: 136, left: 40, minWidth: 100, maxHeight: 456, position: "fixed", zIndex: 10001 },
    "below the anchor, lined up with its start, as wide, above a dialog",
  );
  const above = plain.Popover({ ...props, side: "top", align: "end" }).portal.props.style;
  assert.deepEqual([above.bottom, above.right, above.top, above.left], [506, 660, undefined, undefined]);
  assert.equal(plain.Popover({ ...props, open: false }), null);

  // Escape and a press outside close it; a press inside it or on its anchor does not.
  panel.props.ref.current = { contains: (node) => node === "row" };
  const cleanup = globalThis.__standInReact.effects[0]();
  for (const target of ["row", anchor]) listeners.get("pointerdown")({ target });
  assert.equal(closes, 0);
  listeners.get("pointerdown")({ target: "page" });
  let stopped = false;
  listeners.get("keydown")({ key: "Escape", stopPropagation: () => (stopped = true) });
  assert.equal(closes, 2);
  assert.equal(stopped, true, "the dialog under it does not also close");
  cleanup();
  assert.equal(listeners.size, 0, "closing removes both listeners");

  globalThis.__standInReact.effects = [];
  plain.Popover({ ...props, dismiss: { outsideClick: false, escape: false } });
  globalThis.__standInReact.effects[0]();
  listeners.get("pointerdown")({ target: "page" });
  listeners.get("keydown")({ key: "Escape", stopPropagation() {} });
  assert.equal(closes, 2, "dismiss options turn both off");
}

// ── World Maps: pending moves live in the Engine's chat store; the package never writes their key ─────────────────
{
  const draft = {
    transition: { commandId: "command-1", destinationId: "kitchen", travelMode: "direct" },
    destinationName: "Kitchen",
    relation: "child",
    status: "ready",
  };
  const calls = [];
  // The Engine's spatial slice, as chat.store.ts implements it (the status setter has no review note).
  const chat = create((set) => ({
    pendingSpatialTransitions: new Map(),
    setPendingSpatialTransition: (chatId, next) => {
      calls.push(["set", chatId, next]);
      set((state) => ({ pendingSpatialTransitions: new Map(state.pendingSpatialTransitions).set(chatId, next) }));
    },
    clearPendingSpatialTransition: (chatId, commandId) => {
      calls.push(["clear", chatId, commandId]);
      set((state) => {
        const map = new Map(state.pendingSpatialTransitions);
        if (!commandId || map.get(chatId)?.transition.commandId === commandId) map.delete(chatId);
        return { pendingSpatialTransitions: map };
      });
    },
  }));
  const { module: maps, touched } = await load(mapsTransitions, { host: hostWith({ stores: { chat } }) });
  maps.setPendingSpatialTransition("chat-1", draft);
  assert.equal(chat.getState().pendingSpatialTransitions.get("chat-1"), draft, "the move lands in the Engine's store");
  maps.setPendingSpatialTransition("chat-1", draft);
  assert.equal(calls.length, 1, "the Engine's own draft handed back as a prop is not saved again");
  assert.equal(maps.getPendingSpatialTransition("chat-1"), draft);
  assert.equal(maps.usePendingSpatialTransition("chat-1"), draft);
  maps.setPendingSpatialTransitionStatus("chat-1", "needs_review", " The route changed. ");
  assert.deepEqual(calls.at(-1)[2], { ...draft, status: "needs_review", reviewMessage: "The route changed." });
  maps.setPendingSpatialTransitionStatus("chat-1", "ready");
  assert.equal("reviewMessage" in maps.getPendingSpatialTransition("chat-1"), false, "ready clears the review note");
  maps.clearPendingSpatialTransition("chat-1", "another-command");
  assert.ok(maps.getPendingSpatialTransition("chat-1"), "a different command keeps the move");
  maps.clearPendingSpatialTransition("chat-1", "command-1");
  assert.equal(maps.getPendingSpatialTransition("chat-1"), null, "a cleared move stays cleared");
  assert.deepEqual(touched, [], "World Maps never reads or writes the Engine's key itself");

  const saved = JSON.stringify([["chat-2", draft]]);
  const missing = await load(mapsTransitions, { storage: { "marinara-pending-spatial-transitions": saved } });
  assert.deepEqual(missing.module.getPendingSpatialTransition("chat-2"), draft, "an older Engine's saved moves show");
  missing.module.setPendingSpatialTransition("chat-3", draft);
  missing.module.clearPendingSpatialTransition("chat-2");
  assert.deepEqual(missing.module.getPendingSpatialTransition("chat-2"), draft);
  assert.deepEqual(writes(missing.touched), [], "and nothing is written");
}

// ── Plain-DOM packages: a host component as a React island of its own, or null so the package keeps its control ───
{
  const source = await readFile(join(repoRoot, "sources/helper-kit/host-controls.js"), "utf8");
  const calls = [];
  const react = { createElement: (type, props) => ({ type, props }) };
  const reactDom = {
    createRoot(element) {
      calls.push(["createRoot", element]);
      return {
        render: (node) => calls.push(["render", element, node]),
        unmount: () => calls.push(["unmount", element]),
      };
    },
  };
  const Select = function Select() {};
  const modules = { react, "react-dom/client": reactDom };
  const asked = [];
  const window = { confirm: (message) => (asked.push(message), true) };
  /** A DOM element just big enough for the Modal's body box. */
  const element = () => ({
    children: [],
    parentNode: null,
    get firstChild() {
      return this.children[0] ?? null;
    },
    replaceChildren(...nodes) {
      for (const node of this.children) node.parentNode = null;
      for (const node of nodes) node.remove?.();
      for (const node of nodes) node.parentNode = this;
      this.children = nodes;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((node) => node !== this);
      this.parentNode = null;
    },
  });
  const document = { createElement: element };
  /** The helper as a package bundle runs it, after the Engine set (or did not set) the namespace. */
  const helper = (host) =>
    vm.runInNewContext(`${source}\n({ mountHostControl, openHostModal, hostConfirm })`, {
      __MARINARA_HOST__: host,
      window,
      document,
    });

  const { mountHostControl } = helper(hostWith({ modules, components: { Select } }));
  const field = { id: "field" };
  const props = { label: "Feed appearance", value: "off", options: [], onChange() {} };
  const unmount = mountHostControl(field, "Select", props);
  assert.equal(typeof unmount, "function");
  assert.deepEqual(calls, [
    ["createRoot", field],
    ["render", field, { type: Select, props }],
  ]);
  assert.equal(calls[1][2].props, props, "the component gets the caller's props as they are");
  const next = { ...props, value: "item" };
  mountHostControl(field, "Select", next);
  assert.deepEqual(calls.slice(2), [["render", field, { type: Select, props: next }]], "a second call renders again");
  unmount();
  unmount();
  assert.deepEqual(calls.slice(3), [["unmount", field]], "unmounts its root once");
  mountHostControl(field, "Select", props);
  assert.deepEqual(calls[4], ["createRoot", field], "after an unmount the element gets a new root");

  calls.length = 0;
  for (const [why, host] of [
    ["no namespace (an Engine before 2.5.1)", undefined],
    ["another namespace version", { version: 2, modules, components: { Select } }],
    ["no Select (an Engine before 2.5.3)", hostWith({ modules, components: {} })],
    ["no React", hostWith({ modules: { "react-dom/client": reactDom }, components: { Select } })],
    ["no React DOM", hostWith({ modules: { react }, components: { Select } })],
  ]) {
    assert.equal(helper(host).mountHostControl(field, "Select", props), null, why);
  }
  assert.equal(helper(hostWith({ modules, components: { Select } })).mountHostControl(field, "Checkbox", {}), null);
  assert.deepEqual(calls, [], "without the component nothing renders");

  // A package's own dialog content inside the Engine's Modal, which portals itself, so its root is a box of its own.
  calls.length = 0;
  const Modal = function Modal() {};
  const modal = helper(hostWith({ modules, components: { Select, Modal } }));
  const content = element();
  const onClose = () => {};
  const close = modal.openHostModal({ title: "Edit Item", onClose, width: "max-w-xs" }, content);
  assert.equal(typeof close, "function");
  const [[, rootElement], [, , rendered]] = calls;
  assert.deepEqual(rootElement.children, [], "the root is a fresh element of its own");
  assert.equal(rendered.type, Modal);
  const { children: body, ...modalProps } = rendered.props;
  assert.deepEqual(modalProps, { title: "Edit Item", onClose, width: "max-w-xs", open: true });
  assert.equal(body.type, "div");
  const box = element();
  body.props.ref(box);
  assert.deepEqual(box.children, [content], "the content moves into the Modal's body");
  const placed = box.children;
  body.props.ref(box);
  assert.equal(box.children, placed, "and stays there, focus and all, when React calls the ref again");
  body.props.ref(null);
  close();
  assert.deepEqual(box.children, [], "closing takes the content out of the page first");
  assert.deepEqual(calls.slice(2), [["unmount", rootElement]], "then unmounts the Modal's root");
  for (const [why, host] of [
    ["no namespace (an Engine before 2.5.1)", undefined],
    ["no Modal", hostWith({ modules, components: { Select } })],
    ["no React", hostWith({ modules: { "react-dom/client": reactDom }, components: { Modal } })],
  ]) {
    assert.equal(helper(host).openHostModal({ title: "Edit Item", onClose }, element()), null, why);
  }

  const dialogs = [];
  const answers = [false, true];
  const showConfirmDialog = async (options) => (dialogs.push(options), answers.shift());
  const confirming = helper(hostWith({ services: { dialogs: { showConfirmDialog } } }));
  const options = { message: "Delete it?", tone: "destructive" };
  assert.equal(await confirming.hostConfirm(options), false);
  assert.equal(await confirming.hostConfirm(options), true);
  assert.deepEqual(dialogs, [options, options], "the Engine's confirm dialog gets the options");
  assert.equal(await helper(undefined).hostConfirm(options), true);
  assert.deepEqual(asked, ["Delete it?"], "an Engine before 2.5.1 asks with the browser's confirm");
}

// ── hostControlFor: the Engine's Select or Checkbox in place of a native one, which stays, hidden, as the value ─────
{
  const source = await readFile(join(repoRoot, "sources/helper-kit/host-controls.js"), "utf8");
  // The helper's objects come from its own realm, so compare them as plain data.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const renders = [];
  const roots = [];
  const react = { createElement: (type, props) => ({ type, props }) };
  const reactDom = {
    createRoot(element) {
      const root = {
        element,
        unmounted: false,
        render: (node) => renders.push(node),
        unmount: () => (root.unmounted = true),
      };
      roots.push(root);
      return root;
    },
  };
  const modules = { react, "react-dom/client": reactDom };
  const Select = function Select() {};
  const Checkbox = function Checkbox() {};
  const last = () => renders.at(-1);

  /** Just enough of a page: elements that move, a custom element registry, observers to trigger by hand. */
  class Node {
    parentNode = null;
    children = [];
    style = {};
    hidden = false;
    append(...nodes) {
      for (const node of nodes) {
        node.remove();
        node.parentNode = this;
        this.children.push(node);
      }
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = null;
    }
    replaceWith(node) {
      if (!this.parentNode) return;
      node.remove();
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1, node);
      node.parentNode = this.parentNode;
      this.parentNode = null;
    }
  }
  class NativeControl extends Node {
    disabled = false;
    changes = [];
    dispatchEvent(event) {
      this.changes.push({ type: event.type, bubbles: event.bubbles });
    }
  }
  class NativeSelect extends NativeControl {
    type = "select-one";
    #value;
    constructor(value, values) {
      super();
      this.#value = value;
      this.options = values.map((option) => ({ value: option, textContent: option || "— color —" }));
    }
    get value() {
      return this.#value;
    }
    set value(next) {
      this.#value = next;
    }
  }
  class NativeCheckbox extends NativeControl {
    type = "checkbox";
    #checked = false;
    get checked() {
      return this.#checked;
    }
    set checked(next) {
      this.#checked = next;
    }
  }
  const registry = new Map();
  const observers = [];
  const page = {
    customElements: { get: (name) => registry.get(name), define: (name, element) => registry.set(name, element) },
    HTMLElement: Node,
    document: {
      createElement(name) {
        const Element = registry.get(name) ?? Node;
        return Object.assign(new Element(), { localName: name });
      },
    },
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target, options) {
        Object.assign(this, { target, options });
      }
    },
    Event: class {
      constructor(type, init) {
        Object.assign(this, { type, bubbles: init?.bubbles });
      }
    },
  };
  const helperOn = (host) =>
    vm.runInNewContext(`${source}\n({ hostControlFor })`, { __MARINARA_HOST__: host, ...page }).hostControlFor;

  // A select in a form row: the Engine's Select takes its place, and the select stays inside it.
  const hostControlFor = helperOn(hostWith({ modules, components: { Select, Checkbox } }));
  const row = new Node();
  const select = new NativeSelect("pristine", ["pristine", "damaged", "broken"]);
  row.append(select);
  const holder = hostControlFor(select, "Damage", "bh-select");
  assert.equal(holder.localName, "marinara-host-control");
  assert.deepEqual(row.children, [holder], "the holder takes the select's place");
  const [island] = holder.children;
  assert.deepEqual(holder.children, [island, select], "the Engine's control comes first, so a label names it");
  assert.equal(roots[0].element, island, "it renders into a root of its own");
  assert.equal(select.hidden, true);
  assert.equal(holder.style.display, "block");
  assert.equal(last().type, Select);
  const { onChange: pick, ...selectProps } = last().props;
  assert.deepEqual(plain(selectProps), {
    label: "Damage",
    className: "bh-select",
    value: "pristine",
    disabled: false,
    options: ["pristine", "damaged", "broken"].map((value) => ({ value, label: value })),
  });

  pick("broken");
  assert.equal(select.value, "broken", "a pick sets the native value");
  assert.deepEqual(select.changes, [{ type: "change", bubbles: true }], "and tells its listeners once");
  assert.equal(last().props.value, "broken", "and the field shows it");
  select.value = "damaged";
  assert.equal(last().props.value, "damaged", "code setting the value renders the field again");
  select.disabled = true;
  const observer = observers.at(-1);
  assert.equal(observer.target, select);
  assert.deepEqual(plain(observer.options), { attributes: true, childList: true, subtree: true });
  observer.callback();
  assert.equal(last().props.disabled, true, "so do new options and the disabled state");

  holder.disconnectedCallback();
  assert.equal(roots[0].unmounted, true, "leaving the page unmounts the field");
  const rendered = renders.length;
  select.value = "pristine";
  assert.equal(renders.length, rendered, "and a field off the page does not render");
  holder.connectedCallback();
  assert.equal(roots.length, 2, "coming back renders it in a new root");
  assert.equal(last().props.value, "pristine");

  // A checkbox inside its label: the Engine's Checkbox, with no box of its own around it.
  const box = new NativeCheckbox();
  const boxHolder = hostControlFor(box, "", "bh-select");
  assert.equal(boxHolder.style.display, "contents");
  assert.equal(last().type, Checkbox);
  const { onChange: toggle, ...boxProps } = last().props;
  assert.deepEqual(plain(boxProps), { checked: false, disabled: false });
  toggle({ target: { checked: true } });
  assert.equal(box.checked, true);
  assert.deepEqual(box.changes, [{ type: "change", bubbles: true }]);
  assert.equal(last().props.checked, true);

  // Without the Engine's control the native one stays where it was, as it was.
  const before = renders.length;
  for (const [why, host] of [
    ["no namespace (an Engine before 2.5.1)", undefined],
    ["no Select (an Engine before 2.5.3)", hostWith({ modules, components: { Checkbox } })],
  ]) {
    const form = new Node();
    const kept = new NativeSelect("", [""]);
    form.append(kept);
    assert.equal(helperOn(host)(kept, "Color", "bh-select"), kept, why);
    assert.deepEqual(form.children, [kept], why);
    assert.equal(kept.hidden, false, why);
  }
  assert.equal(renders.length, before, "and nothing renders");
}

delete globalThis.localStorage;
delete globalThis.__MARINARA_HOST__;
delete globalThis.__standInReact;
delete globalThis.__toasts;
delete globalThis.CSS;
await rm(temporary, { recursive: true, force: true });
console.log("host client adapters: ok");
