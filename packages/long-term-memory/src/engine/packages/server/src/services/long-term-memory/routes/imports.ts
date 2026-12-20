import {
  ltmLorebookPreviewRequestSchema,
  ltmLorebookPreviewResponseSchema,
  ltmImportSourceNotesRequestSchema,
  ltmImportSourceNotesResponseSchema,
  ltmInteropPreviewRequestSchema,
  ltmInteropPreviewResponseSchema,
  ltmSourceDetailsRequestSchema,
  ltmSourceDetailsResponseSchema,
  ltmSourceVisibilityRequestSchema,
  ltmSourceVisibilityResponseSchema,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  importPackageInterop,
  previewPackageInterop,
  previewPackageLorebooks,
  sourcePackageDetails,
} from "../sources/interop.js";
import { setLtmSourcesHidden } from "../persistence/hidden-sources.js";
import type { LtmRouter } from "./router.js";
import { DRAFT_BODY_LIMIT_BYTES, MAINTENANCE_BODY_LIMIT_BYTES, routeError, type LtmRouteRuntime } from "./shared.js";

export function registerImportRoutes(app: LtmRouter, runtime: LtmRouteRuntime) {
  const { root } = runtime;
  app.post("/import/preview", { bodyLimit: MAINTENANCE_BODY_LIMIT_BYTES }, async (request, reply) => {
    try {
      return ltmInteropPreviewResponseSchema.parse(
        await previewPackageInterop(ltmInteropPreviewRequestSchema.parse(request.body ?? {}), root),
      );
    } catch (error) {
      const result = routeError(error, "Could not load long-term memory source previews.");
      return reply.status(result.statusCode).send(result.body);
    }
  });
  app.post("/import/source-details", { bodyLimit: DRAFT_BODY_LIMIT_BYTES }, async (request, reply) => {
    try {
      return ltmSourceDetailsResponseSchema.parse(
        await sourcePackageDetails(ltmSourceDetailsRequestSchema.parse(request.body ?? {}), root),
      );
    } catch (error) {
      const result = routeError(error, "Could not load long-term memory source details.");
      return reply.status(result.statusCode).send(result.body);
    }
  });
  app.post("/import/source-visibility", { bodyLimit: DRAFT_BODY_LIMIT_BYTES }, async (request, reply) => {
    try {
      const body = ltmSourceVisibilityRequestSchema.parse(request.body ?? {});
      return ltmSourceVisibilityResponseSchema.parse({
        source: body.source,
        hidden: body.hidden,
        changed: await setLtmSourcesHidden(root, body.source, body.sourceIds, body.hidden),
      });
    } catch (error) {
      const result = routeError(error, "Could not change which long-term memory sources are hidden.");
      return reply.status(result.statusCode).send(result.body);
    }
  });
  app.post("/import/lorebooks/preview", { bodyLimit: MAINTENANCE_BODY_LIMIT_BYTES }, async (request, reply) => {
    try {
      return ltmLorebookPreviewResponseSchema.parse(
        await previewPackageLorebooks(ltmLorebookPreviewRequestSchema.parse(request.body ?? {}), root),
      );
    } catch (error) {
      const result = routeError(error, "Could not load long-term memory lorebook previews.");
      return reply.status(result.statusCode).send(result.body);
    }
  });
  app.post("/import/source-notes", { bodyLimit: DRAFT_BODY_LIMIT_BYTES }, async (request, reply) => {
    const body = ltmImportSourceNotesRequestSchema.parse(request.body ?? {});
    try {
      return ltmImportSourceNotesResponseSchema.parse(await importPackageInterop(body, root, request.signal));
    } catch (error) {
      const result = routeError(error, "Failed to import long-term memory sources");
      return reply.status(result.statusCode).send(result.body);
    }
  });
}
