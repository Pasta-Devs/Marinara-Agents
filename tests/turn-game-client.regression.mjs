// The turn games' shared client hooks and store (sources/engine/.../hooks/turn-game-hooks.ts, stores/turn-game.store.ts)
// keep each game's own rules: 8-Ball's shot counter, the announcement rule of the table games, and the state query that
// clears a table on a 404 or another game's view. The game files are bundled the way a feature build stacks them
// (Blackjack's over sources/engine), with stand-ins for React Query, the API client and zustand.
// Run: node tests/turn-game-client.regression.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engine = join(repoRoot, "sources/engine");
const blackjack = join(repoRoot, "packages/blackjack/src/engine");
const client = "packages/client/src";
const esbuild = createRequire(join(repoRoot, "package.json"))("esbuild");

const standIns = {
  "@tanstack/react-query": `export const useQuery = (options) => options;
export const useMutation = (options) => options;
export const useQueryClient = () => ({ invalidateQueries: (filter) => globalThis.__invalidated.push(filter.queryKey) });`,
  sonner: `export const toast = { error: (message) => globalThis.__toasts.push(message) };`,
  "../lib/api-client": `export class ApiError extends Error {
  constructor(status, payload) { super("request failed"); this.status = status; this.payload = payload; }
}
export const api = { get: (path) => globalThis.__get(path), post: () => Promise.resolve({}) };`,
  "../lib/capability-turn-game-events": `export const requestTurnGameBotGeneration = (chatId) => globalThis.__fired.push(chatId);`,
  zustand: `export function create(init) {
  let state;
  const setState = (partial) => { state = { ...state, ...(typeof partial === "function" ? partial(state) : partial) }; };
  const getState = () => state;
  state = init(setState, getState, { getState, setState });
  return Object.assign((selector) => selector(state), { getState, setState });
}`,
};

const built = await esbuild.build({
  stdin: {
    contents: [
      ["chess", engine, "hooks/use-chess.ts"],
      ["chessStore", engine, "stores/chess-game.store.ts"],
      ["uno", engine, "hooks/use-uno.ts"],
      ["poker", engine, "hooks/use-poker.ts"],
      ["eightBall", engine, "hooks/use-eightball.ts"],
      ["eightBallStore", engine, "stores/eightball-game.store.ts"],
      ["blackjack", blackjack, "hooks/use-blackjack.ts"],
      ["blackjackStore", blackjack, "stores/blackjack-game.store.ts"],
    ]
      .map(([name, root, path]) => `export * as ${name} from ${JSON.stringify(join(root, client, path))};`)
      .concat('export { ApiError } from "../lib/api-client";')
      .join("\n"),
    resolveDir: repoRoot,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stand-ins",
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          if (standIns[args.path]) return { path: args.path, namespace: "stand-in" };
          if (args.path === "@helper-kit/readers") return { path: join(repoRoot, "sources/helper-kit/readers.ts") };
          if (!args.path.startsWith(".")) return undefined;
          // A package file wins over the sources/engine file at the same path, as in the feature build.
          const root = args.importer.startsWith(blackjack) ? blackjack : engine;
          const target = relative(root, resolve(args.resolveDir, args.path));
          for (const base of [blackjack, engine]) {
            for (const extension of [".ts", ".tsx"]) {
              if (existsSync(join(base, target + extension))) return { path: join(base, target + extension) };
            }
          }
          return undefined;
        });
        build.onLoad({ filter: /.*/, namespace: "stand-in" }, (args) => ({
          contents: standIns[args.path],
          loader: "js",
        }));
      },
    },
  ],
});
const games = await import(`data:text/javascript,${encodeURIComponent(built.outputFiles[0].text)}`);
const { ApiError } = games;

const reset = () => {
  globalThis.__fired = [];
  globalThis.__toasts = [];
  globalThis.__invalidated = [];
};
reset();

// ── 8-Ball: a shot animates once, never on a chat switch or a snapshot without a shot ────────────────────────────────
{
  const store = games.eightBallStore.useEightBallGameStore;
  const view = (shotCounter, lastShot = { cue: "struck" }) => ({ gameType: "eightball", shotCounter, lastShot });
  store.getState().setView(view(5), "chat-1");
  assert.equal(store.getState().lastAnimatedShotCounter, 5, "opening another chat's table marks its last shot as seen");
  store.getState().markShotAnimated(5);
  store.getState().setView(view(6), "chat-1");
  assert.equal(
    store.getState().lastAnimatedShotCounter,
    5,
    "a new shot in the same chat is left for the board to animate",
  );
  assert.equal(store.getState().current.shotCounter, 6);
  store.getState().setView(view(7, null), "chat-1");
  assert.equal(store.getState().lastAnimatedShotCounter, 7, "a snapshot without a shot (new rack) skips ahead");
  store.getState().setView(view(9), "chat-2");
  assert.equal(store.getState().lastAnimatedShotCounter, 9);
  store.getState().clearView("chat-1");
  assert.equal(store.getState().current.chatId, "chat-2", "clearing another chat leaves the table");
  store.getState().reset();
  assert.deepEqual(
    [store.getState().current, store.getState().setupChatId, store.getState().lastAnimatedShotCounter],
    [null, null, 0],
  );
}

// ── The bot loop: a bot's turn everywhere, queued narration only where a game asks for it ────────────────────────────
{
  const fires = (useMove, gameType, res) => {
    reset();
    useMove("chat-1").onSuccess({ ok: true, ...res, view: { gameType, yourSeatId: "me", ...res.view } });
    return globalThis.__fired.length === 1;
  };
  const cases = [
    // [response, chess, poker, blackjack, eightball]
    [{ currentSeatId: "bot", finished: false, view: {} }, true, true, true, true],
    [{ currentSeatId: "me", finished: false, view: { hasPendingAnnouncements: true } }, false, true, true, true],
    [{ currentSeatId: "me", finished: true, view: { hasPendingAnnouncements: true } }, false, false, false, true],
    [{ currentSeatId: "bot", finished: true, view: {} }, false, false, false, false],
    [{ currentSeatId: "me", finished: false, view: {} }, false, false, false, false],
  ];
  for (const [res, ...expected] of cases) {
    assert.deepEqual(
      [
        fires(games.chess.useChessMove, "chess", res),
        fires(games.poker.usePokerMove, "poker", res),
        fires(games.blackjack.useBlackjackMove, "blackjack", res),
        fires(games.eightBall.useEightBallMove, "eightball", res),
      ],
      expected,
      JSON.stringify(res),
    );
  }
}

// ── The state query: this game's view fills the table, another game's view or a 404 clears it ─────────────────────
{
  const chessState = games.chess.useChessState("chat-1");
  assert.deepEqual(chessState.queryKey, ["turn-games", "state", "chat-1", "chess"]);
  assert.deepEqual(
    games.uno.useUnoState("chat-1").queryKey,
    ["turn-games", "state", "chat-1"],
    "UNO keeps the bare key",
  );
  assert.deepEqual(games.chess.useChessState(null).queryKey, ["turn-games", "state", "none", "chess"]);

  const chessStore = games.chessStore.useChessGameStore;
  globalThis.__get = async (path) => {
    assert.equal(path, "/turn-games/chat-1/state");
    return { view: { gameType: "chess", yourSeatId: "me", status: "playing" } };
  };
  await chessState.queryFn();
  assert.equal(chessStore.getState().current.chatId, "chat-1");
  globalThis.__get = async () => ({ view: { gameType: "uno" } });
  await chessState.queryFn();
  assert.equal(chessStore.getState().current, null, "another game's view clears the chess board");

  const blackjackStore = games.blackjackStore.useBlackjackGameStore;
  const blackjackState = games.blackjack.useBlackjackState("chat-1");
  blackjackStore.setState({ byChat: {} });
  blackjackStore.getState().setView({ gameType: "blackjack" }, "chat-2");
  globalThis.__get = async () => ({ view: { gameType: "blackjack", yourSeatId: "me" } });
  await blackjackState.queryFn();
  assert.deepEqual(Object.keys(blackjackStore.getState().byChat), ["chat-2", "chat-1"]);
  globalThis.__get = async () => {
    throw new ApiError(404);
  };
  assert.equal(await blackjackState.queryFn(), null, "a 404 means no game");
  assert.deepEqual(Object.keys(blackjackStore.getState().byChat), ["chat-2"], "and clears only this chat's table");
  globalThis.__get = async () => {
    throw new ApiError(500);
  };
  await assert.rejects(blackjackState.queryFn(), /request failed/, "other failures still reach React Query");
}

console.log("turn-game client regression ok");
