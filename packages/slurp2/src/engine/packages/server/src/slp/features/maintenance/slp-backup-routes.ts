import { slpFiles } from "../../base/host/slp-package-files.js";
import { getErrorMessage } from "../../modules/creators/slp-public-support.js";
import { isRestoreInspectionExpired, restoreImportSettingsRequested } from "../../modules/maintenance/slp-backup.js";
import type { SlpRequest, SlpRouter } from "../../base/host/slp-web-routes.js";
import type { SlpRouteDeps } from "../viewer/slp-viewer-contract.js";
import { slpTimelineRoutes } from "./slp-timeline-routes.js";
import { createSlpBackupJobs, type SlpBackupJobs } from "./slp-backup-jobs.js";

type RestoreInspection = Parameters<SlpBackupJobs["restoreInspections"]["set"]>[1];

export async function slpBackupRoutes(app: SlpRouter, deps: SlpRouteDeps) {
  const jobs = createSlpBackupJobs(app, deps);
  const {
    createBackupJob,
    backupJobs,
    inspectRestoreArchive,
    RESTORE_INSPECTION_PREFIX,
    RESTORE_INSPECTION_RETENTION_MS,
    restoreInspections,
    createRestoreJob,
  } = jobs;
  slpTimelineRoutes(app, deps, jobs);
  app.post("/backup/jobs", async (_req, reply) => reply.code(202).send(await createBackupJob()));
  app.get("/backup/jobs/:id", async (req, reply) => {
    const job = backupJobs.get((req.params as { id: string }).id);
    if (!job) return reply.code(404).send({ error: "Backup job not found." });
    const { filePath: _filePath, terminalAt: _terminalAt, ...publicJob } = job;
    return publicJob;
  });
  app.get("/backup/jobs/:id/download", async (req, reply) => {
    const job = backupJobs.get((req.params as { id: string }).id);
    if (!job) return reply.code(404).send({ error: "Backup job not found." });
    if (job.state !== "completed" || !job.filePath) return reply.code(409).send({ error: job.detail });
    const filePath = job.filePath;
    const archive = await slpFiles().serve(filePath, new Request("http://slurp.invalid/"), {
      contentType: "application/zip",
      cacheControl: "no-store",
    });
    if (!archive.ok || !archive.body) return reply.code(404).send({ error: "Backup job not found." });
    // The archive is a one-shot download: it is removed as soon as it has been handed over (or the download stops),
    // so a full copy of every creator and image does not sit in Slurp's folder indefinitely.
    const handedOver = () => {
      if (job.filePath !== filePath) return;
      job.filePath = null;
      void slpFiles()
        .remove(filePath)
        .catch(() => false);
    };
    const source = archive.body.getReader();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const chunk = await source.read().catch((error: unknown) => {
          handedOver();
          throw error;
        });
        if (chunk.done) {
          controller.close();
          handedOver();
        } else controller.enqueue(chunk.value);
      },
      cancel(reason) {
        handedOver();
        return source.cancel(reason);
      },
    });
    return reply
      .header("content-disposition", `attachment; filename="slurp2-backup.zip"`)
      .send(new Response(body, { status: archive.status, headers: archive.headers }));
  });

  // An upload of every creator plus every generated image is far past the host's default body limit. The Engine hands
  // the archive over unread (Capability API 1.868), held to this limit.
  const MAX_RESTORE_BYTES = 2 * 1024 * 1024 * 1024;
  /** The uploaded archive's bytes; null for a body of another type. */
  const uploadedArchive = async (req: SlpRequest) =>
    /^application\/zip\b/iu.test(req.headers["content-type"] ?? "") ? Buffer.from(await req.web.arrayBuffer()) : null;

  app.post("/restore/inspections", { bodyLimit: MAX_RESTORE_BYTES }, async (req, reply) => {
    const body = await uploadedArchive(req);
    if (!body?.length) {
      return reply.code(400).send({ error: "Upload a Slurp backup archive." });
    }
    try {
      const parsed = inspectRestoreArchive(body);
      const id = globalThis.crypto.randomUUID();
      const filePath = `${RESTORE_INSPECTION_PREFIX}${id}.zip`;
      await slpFiles().write(filePath, body, { private: true });
      const inspection: RestoreInspection = {
        id,
        filePath,
        expiresAt: Date.now() + RESTORE_INSPECTION_RETENTION_MS,
        summary: parsed.summary,
      };
      restoreInspections.set(id, inspection);
      return reply.code(201).send({
        id,
        expiresAt: new Date(inspection.expiresAt).toISOString(),
        ...inspection.summary,
      });
    } catch (error) {
      return reply.code(400).send({ error: getErrorMessage(error) });
    }
  });

  app.delete("/restore/inspections/:id", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const inspection = restoreInspections.get(id);
    if (!inspection) return reply.code(204).send();
    restoreInspections.delete(id);
    await slpFiles()
      .remove(inspection.filePath)
      .catch(() => false);
    return reply.code(204).send();
  });

  app.post("/restore/inspections/:id/apply", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const inspection = restoreInspections.get(id);
    if (!inspection || isRestoreInspectionExpired(inspection.expiresAt)) {
      if (inspection) {
        restoreInspections.delete(id);
        await slpFiles()
          .remove(inspection.filePath)
          .catch(() => false);
      }
      return reply.code(410).send({ error: "This restore preview expired. Upload the archive again." });
    }
    const stored = await slpFiles().read(inspection.filePath);
    restoreInspections.delete(id);
    await slpFiles()
      .remove(inspection.filePath)
      .catch(() => false);
    if (!stored) return reply.code(410).send({ error: "This restore preview expired. Upload the archive again." });
    const archive = Buffer.from(stored.buffer, stored.byteOffset, stored.byteLength);
    const importSettings = restoreImportSettingsRequested(req.query);
    return reply.code(202).send(createRestoreJob(archive, importSettings));
  });

  app.post("/restore/jobs", { bodyLimit: MAX_RESTORE_BYTES }, async (req, reply) => {
    const body = await uploadedArchive(req);
    if (!body?.length) {
      return reply.code(400).send({ error: "Upload a Slurp backup archive." });
    }
    // Settings stay untouched unless the user ticked "also import settings" in the restore dialog.
    const importSettings = restoreImportSettingsRequested(req.query);
    return reply.code(202).send(createRestoreJob(body, importSettings));
  });
}
