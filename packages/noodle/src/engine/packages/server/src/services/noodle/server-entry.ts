import type { FastifyInstance } from "fastify";
import type { HostPackageFileApi } from "../../lib/host-runtime.js";
import { noodleRoutes } from "../../routes/noodle.routes.js";
import { buildRecentSocialMediaActivityBlock } from "./noodle-context.js";
import { startNoodleRefreshScheduler } from "./noodle-refresh-scheduler.service.js";
import { bindNoodleMedia } from "./noodle-vision.js";

let active = false;

export async function activate({
  app,
  api,
}: {
  app: FastifyInstance;
  // The manifest declares Capability API 1.867, so registerRoutes (1.866) and media (1.867) are there.
  api: Required<Pick<HostPackageFileApi, "registerRoutes" | "media">> & {
    registerService<T>(key: string, service: T): () => void | Promise<void>;
  };
}) {
  const routes = noodleRoutes(app.db);
  const refresh = routes.find((route) => route.method === "POST" && route.path === "/refresh");
  if (!refresh) throw new Error("Noodle's refresh route is missing");
  // Noodle exposes only the public timeline capability. Creator routes run in Slurp.
  const cleanups = [
    bindNoodleMedia(api.media),
    await api.registerRoutes(routes, { prefix: "/api/noodle" }),
    api.registerService("noodle:backup", { pause: async <T>(run: () => Promise<T>) => run() }),
    api.registerService("noodle:prompt-context", { build: buildRecentSocialMediaActivityBlock }),
  ];
  const schedulers = [startNoodleRefreshScheduler(app, (request) => refresh.handler(request, { params: {} }))];
  active = true;
  return async () => {
    active = false;
    for (const scheduler of schedulers.reverse()) await scheduler.stop();
    for (const cleanup of cleanups.reverse()) await cleanup();
  };
}

export async function selfCheck() {
  if (!active) throw new Error("Noodle routes and schedulers did not activate");
}
