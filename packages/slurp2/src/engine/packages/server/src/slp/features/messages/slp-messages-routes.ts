import { slpMessageDetailsRoutes } from "./slp-message-details-routes.js";
import { slpMessageDeepDetailsRoutes } from "./slp-message-deep-details-routes.js";
import type { SlpRouter } from "../../base/host/slp-web-routes.js";
import { slpCommissionsRoutes } from "./commissions/slp-commissions-routes.js";
import { createSlpMessagesContext } from "./slp-messages-context.js";
import { slpMessagesCreatorRoutes } from "./slp-messages-creator-routes.js";
import { slpMessagesMediaRoutes } from "./slp-messages-media-routes.js";
import { slpMessagesSendRoutes } from "./slp-messages-send-routes.js";
import { slpMessagesThreadRoutes } from "./slp-messages-thread-routes.js";
import { slpMessageEditRoutes } from "./slp-message-edit-routes.js";
import { slpThreadExportRoutes } from "./slp-thread-export-routes.js";
import { slpMessagesRequestRoutes } from "./slp-messages-request-routes.js";
import { slpDeskRoutes } from "./desk/slp-desk-routes.js";
import { slpRoleplaySceneRoutes } from "./scenes/slp-roleplay-scene-routes.js";
import { withSlpSceneLock } from "./scenes/slp-roleplay-scene-lock.js";

/** Mounts every direct-message route against one shared messages context. */
export async function slpMessagesRoutes(
  app: SlpRouter,
  dependencies: Parameters<typeof createSlpMessagesContext>[1],
  messages: Parameters<typeof createSlpMessagesContext>[2],
) {
  // Every thread write named in the scene lock refuses while its thread is in a scene (docs/SCENES.md).
  app = withSlpSceneLock(app);
  const messaging = createSlpMessagesContext(app, dependencies, messages);
  await slpMessagesThreadRoutes(app, messaging);
  await slpMessageEditRoutes(app, messaging);
  await slpThreadExportRoutes(app, messaging);
  await slpRoleplaySceneRoutes(app, messaging);
  await slpMessageDetailsRoutes(app, messaging);
  await slpMessageDeepDetailsRoutes(app, messaging);
  await slpMessagesSendRoutes(app, messaging);
  await slpMessagesCreatorRoutes(app, messaging);
  await slpCommissionsRoutes(app, messaging);
  await slpMessagesMediaRoutes(app, messaging);
  await slpMessagesRequestRoutes(app, messaging);
  await slpDeskRoutes(app, messaging);
}
