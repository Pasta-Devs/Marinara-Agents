import type { FastifyInstance, InjectOptions } from "fastify";
import type { HostPackageFileApi } from "../../lib/host-runtime.js";
import { noodleRoutes } from "../../routes/noodle.routes.js";
import { buildRecentSocialMediaActivityBlock } from "./noodle-context.js";
import { startNoodleRefreshScheduler } from "./noodle-refresh-scheduler.service.js";

let active = false;

export async function activate({
  app,
  api,
}: {
  app: FastifyInstance;
  // The manifest declares Capability API 1.866, so registerRoutes is there.
  api: Required<Pick<HostPackageFileApi, "registerRoutes">> & {
    registerService<T>(key: string, service: T): () => void | Promise<void>;
    runInternalRoute?: (options: InjectOptions | string) => ReturnType<FastifyInstance["inject"]>;
  };
}) {
  // Noodle exposes only the public timeline capability. Creator routes run in Slurp.
  const cleanups = [
    await api.registerRoutes(noodleRoutes(app.db), { prefix: "/api/noodle" }),
    api.registerService("noodle:backup", { pause: async <T>(run: () => Promise<T>) => run() }),
    api.registerService("noodle:prompt-context", { build: buildRecentSocialMediaActivityBlock }),
  ];
  const schedulers = [startNoodleRefreshScheduler(app, api.runInternalRoute)];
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
