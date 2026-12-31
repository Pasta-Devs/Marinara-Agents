// Otome Hearth: server activation and the REST routes under /api/otome-forge
// The server bundle may not import Engine storage, db or logger modules; everything goes through api.runtime.
import { createForgeStoryCancellation } from "@forge-kit/story-cancel-server.mjs";
import { forgeTimeZoneRoutes } from "@forge-kit/time-zone-server.mjs";
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import { createOtomeArt } from "./art/expressions.js";
import { FILM_ROUTES_PREFIX, filmRoutes, type FilmFiles } from "./art/film.js";
import { createBackgroundQueue } from "./background-queue.js";
import { createOtomeHaptics } from "./haptics.js";
import { createHandle, type OtomeRouter, type RouteDeps } from "./http.js";
import { INDEX_ID } from "./ids.js";
import { createOtomeMemory, keptSources } from "./memory/memory.js";
import { createRecallIndex } from "./memory/recall-index.js";
import { registerAlbumRoutes } from "./routes/album.js";
import { registerArcRoutes } from "./routes/arcs.js";
import { registerArtRoutes } from "./routes/art.js";
import { registerAudioRoutes } from "./routes/audio.js";
import { registerCareRoutes } from "./routes/care.js";
import { registerClawRoutes } from "./routes/claw.js";
import { registerDateRoutes } from "./routes/dates.js";
import { registerHapticsRoutes } from "./routes/haptics.js";
import { registerHearthRoutes } from "./routes/hearth.js";
import { registerHomeRoutes } from "./routes/home.js";
import { registerIndexRoutes } from "./routes/index.js";
import { registerItemRoutes } from "./routes/items.js";
import { registerKittyRoutes } from "./routes/kitty.js";
import { registerPinballRoutes } from "./routes/pinball.js";
import { registerMemoryRoutes } from "./routes/memory.js";
import { registerPhoneRoutes } from "./routes/phone.js";
import { registerPlayerRoutes } from "./routes/player.js";
import { registerQuizRoutes } from "./routes/quiz.js";
import { endedGuard } from "./routes/ended.js";
import { registerFriendRoutes } from "./routes/friends.js";
import { registerReadHimRoutes } from "./routes/read-him.js";
import { registerReadMeRoutes } from "./routes/read-me.js";
import { registerRunRoutes } from "./routes/runs.js";
import { registerSetupRoutes } from "./routes/setup.js";
import { registerShopRoutes } from "./routes/shop.js";
import { registerStoryRoutes } from "./routes/story.js";
import { registerTarotRoutes } from "./routes/tarot.js";
import { registerWardrobeRoutes } from "./routes/wardrobe.js";
import { registerWishRoutes } from "./routes/wish.js";
import { normalizeIndex } from "./schemas/index.js";
import { createOtomeStore, type OtomeStore } from "./store.js";

type ActivationContext = {
  api: {
    runtime: CapabilityRuntimeHost;
    registerPrivilegedRoutes(
      routes: (router: OtomeRouter) => Promise<void>,
      options: { prefix: string },
    ): Promise<() => void | Promise<void>>;
    /** #3169: the package's own folder and its web routes (Capability API 1.866 and 1.869): the films' alone. */
    files: FilmFiles;
    registerRoutes(
      routes: ReturnType<typeof filmRoutes>,
      options: { prefix: string },
    ): Promise<() => void | Promise<void>>;
  };
};

let activeStore: OtomeStore | null = null;

export async function activate({ api }: ActivationContext) {
  const { runtime, files } = api;
  const store = createOtomeStore(runtime.persistence.documents);
  const handle = createHandle(runtime.logger);
  // One background lane (memory summaries and line packs), one story memory with its long-term recall index, one Cancel
  // and one art service (faces, places, CGs) per activation.
  const background = createBackgroundQueue(runtime);
  // #2430: the index reads the story's small memories through the memory's own kept sources.
  const readSources = keptSources(store);
  const recall = createRecallIndex({ runtime, store, background, readSources });
  // What each memory upkeep job summarized is indexed for long-term recall after it, in the background.
  const afterUpkeep = (runId: string) =>
    void recall
      .ensure(runId)
      .catch((error: unknown) =>
        runtime.logger.warn("[otome-forge] Recall index: %s", error instanceof Error ? error.message : String(error)),
      );
  const memory = createOtomeMemory({ runtime, store, background, afterUpkeep, recall, readSources });
  const cancellation = createForgeStoryCancellation();
  const art = createOtomeArt({ runtime, store, files });
  const haptics = createOtomeHaptics(runtime);
  const deps: RouteDeps = { runtime, store, files, handle, memory, recall, cancellation, art, background, haptics };
  // Wish's banner art paints in the background; after teardown nothing more is paid for.
  let disposed = false;
  const active = () => !disposed;
  // The Engine accepts only a prefix under /api/<package id> (capability-route-registration.service.ts). Every handler
  // runs in the request's time zone (forgeTimeZoneRoutes wraps get and post, the only methods Otome uses).
  const releaseRoutes = await api.registerPrivilegedRoutes(
    async (fastify) => {
      // #2459: an ended story only opens to look at (S/routes/ended.ts).
      const router = endedGuard(forgeTimeZoneRoutes(fastify), store);
      registerIndexRoutes(router, deps);
      registerRunRoutes(router, deps);
      registerPlayerRoutes(router, deps);
      registerSetupRoutes(router, deps);
      registerStoryRoutes(router, deps);
      registerFriendRoutes(router, deps);
      registerArcRoutes(router, deps);
      registerArtRoutes(router, deps);
      registerAudioRoutes(router, deps);
      registerMemoryRoutes(router, { store, handle, memory, recall });
      registerHomeRoutes(router, deps);
      registerPhoneRoutes(router, deps);
      registerWishRoutes(router, deps, { active });
      registerShopRoutes(router, deps);
      registerHearthRoutes(router, deps);
      registerItemRoutes(router, deps);
      registerWardrobeRoutes(router, deps);
      registerAlbumRoutes(router, deps);
      registerCareRoutes(router, deps);
      registerClawRoutes(router, deps);
      registerKittyRoutes(router, deps);
      registerPinballRoutes(router, deps);
      registerReadHimRoutes(router, deps);
      registerReadMeRoutes(router, deps);
      registerTarotRoutes(router, deps);
      registerQuizRoutes(router, deps);
      registerDateRoutes(router, deps);
      registerHapticsRoutes(router, deps);
    },
    { prefix: "/api/otome-forge" },
  );
  const releaseFilms = await api.registerRoutes(filmRoutes(files), { prefix: FILM_ROUTES_PREFIX });
  activeStore = store;
  return async () => {
    if (activeStore === store) activeStore = null;
    // Nothing more is paid for after teardown: queued faces, scene paints and banner art stop before their paid call.
    disposed = true;
    haptics.dispose();
    art.dispose();
    cancellation.dispose();
    memory.dispose();
    recall.dispose();
    background.dispose();
    await releaseFilms();
    await releaseRoutes();
  };
}

export async function selfCheck() {
  if (!activeStore) throw new Error("Otome Hearth routes did not activate");
  // Reads the index, so broken storage fails here instead of on the first request.
  await activeStore.readDoc(INDEX_ID, normalizeIndex);
}
