import { registerDraftRoutes } from "./routes/drafts.js";
import { registerImportRoutes } from "./routes/imports.js";
import { registerMaintenanceRoutes } from "./routes/maintenance.js";
import { registerNotesRoutes } from "./routes/notes.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { createLtmRouter } from "./routes/router.js";
import type { LtmRouteRuntime } from "./routes/shared.js";

/** Long-Term Memory's routes for api.registerRoutes, which the server entry registers under /api/long-term-memory. */
export function createLongTermMemoryRoutes(runtime: LtmRouteRuntime) {
  const app = createLtmRouter();
  registerMaintenanceRoutes(app, runtime);
  registerSettingsRoutes(app, runtime);
  registerNotesRoutes(app, runtime);
  registerImportRoutes(app, runtime);
  registerDraftRoutes(app, runtime);
  return app.routes;
}
