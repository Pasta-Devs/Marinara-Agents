import {
  resolveCreatorAvatarStorePath,
  resolveCreatorBannerStorePath,
  stageCreatorAvatar,
  unlinkCreatorAvatar,
  stageCreatorBanner,
  unlinkCreatorBanner,
} from "../../base/identity/slp-avatar.js";
import { basename } from "path";
import { z } from "zod";
import { creatorMediaExists, resolveCreatorMediaVariant, sendSlurpImageFile } from "../../base/media/slp-media.js";
import { resolveEngineAvatarVariant } from "../../base/media/slp-engine-avatar.js";
import { tryCreatorAccountOperation } from "../../base/locking/slp-account-operation-lock.js";
import { generateCreatorArtwork } from "../creators/slp-creators-contract.js";
import type { SlpRouter } from "../../base/host/slp-web-routes.js";
import {
  readCreatorMultipart,
  sendCreatorMediaError,
  SLP_MEDIA_UPLOAD_BODY_LIMIT,
} from "../../base/host/slp-multipart.js";
import type { SlpRouteDeps } from "../viewer/slp-viewer-contract.js";

export async function slpMediaRoutes(app: SlpRouter, deps: SlpRouteDeps) {
  const { noodle } = deps;
  app.get("/noodler/accounts/:id/avatar/:fileName", async (req, reply) => {
    const { id, fileName } = req.params as { id: string; fileName: string };
    const account = await noodle.getNoodlerAccountById(id);
    const candidates = account
      ? [
          resolveCreatorAvatarStorePath(id, account.avatarUrl),
          // Banners generated before the banner route existed were stored under this prefix.
          resolveCreatorBannerStorePath(id, account.settings.profile.bannerUrl ?? null),
        ]
      : [];
    let path: string | null = null;
    for (const candidate of candidates) {
      if (candidate && basename(candidate) === fileName && (await creatorMediaExists(candidate))) {
        path = candidate;
        break;
      }
    }
    if (!path) {
      return reply.code(404).send({ error: "Not Found" });
    }
    const width = z.coerce
      .number()
      .int()
      .optional()
      .safeParse((req.query as { width?: string }).width);
    const served = await resolveCreatorMediaVariant(path, width.success ? width.data : undefined);
    return sendSlurpImageFile(reply.header("Cache-Control", "private, max-age=31536000, immutable"), served);
  });

  // Small copies of Engine avatars: the feed shows them at 44 px, the Engine serves only the original.
  app.get("/engine-avatars/:fileName", async (req, reply) => {
    const { fileName } = req.params as { fileName: string };
    const width = z.coerce
      .number()
      .int()
      .optional()
      .safeParse((req.query as { width?: string }).width);
    const served = await resolveEngineAvatarVariant(fileName, width.success ? width.data : undefined);
    if (!served) return reply.code(404).send({ error: "Not Found" });
    // No small copy: the Engine's own route sends its file, as it would without Slurp.
    if (served === "original") return reply.redirect(`/api/avatars/file/${encodeURIComponent(fileName)}`);
    return sendSlurpImageFile(reply.header("Cache-Control", "private, max-age=31536000, immutable"), served);
  });

  app.get("/noodler/accounts/:id/banner/:fileName", async (req, reply) => {
    const { id, fileName } = req.params as { id: string; fileName: string };
    const account = await noodle.getNoodlerAccountById(id);
    const path = account ? resolveCreatorBannerStorePath(id, account.settings.profile.bannerUrl ?? null) : null;
    if (!path || basename(path) !== fileName || !(await creatorMediaExists(path))) {
      return reply.code(404).send({ error: "Not Found" });
    }
    const width = z.coerce
      .number()
      .int()
      .optional()
      .safeParse((req.query as { width?: string }).width);
    const served = await resolveCreatorMediaVariant(path, width.success ? width.data : undefined);
    return sendSlurpImageFile(reply.header("Cache-Control", "private, max-age=31536000, immutable"), served);
  });

  app.post("/slurp/accounts/:id/avatar", { bodyLimit: SLP_MEDIA_UPLOAD_BODY_LIMIT }, async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      const { media } = await readCreatorMultipart(req);
      const locked = await tryCreatorAccountOperation(id, async () => {
        const account = await noodle.getNoodlerAccountById(id);
        if (!account) return null;
        const staged = stageCreatorAvatar(id, media);
        try {
          await staged.promote();
          const updated = await noodle.updateNoodlerAvatar(id, staged.avatarUrl);
          if (!updated) {
            await staged.compensate();
            return null;
          }
          await unlinkCreatorAvatar(id, account.avatarUrl);
          return (await noodle.listNoodlerStageProfiles()).find((profile) => profile.id === id) ?? null;
        } catch (error) {
          await staged.compensate();
          throw error;
        }
      });
      if (!locked.acquired)
        return reply.code(409).send({ error: "Another operation for this Slurp account is already running." });
      if (!locked.value) return reply.code(404).send({ error: "Slurp stage profile not found" });
      return locked.value;
    } catch (error) {
      return sendCreatorMediaError(reply, error);
    }
  });

  app.patch("/slurp/accounts/:id/avatar/source", async (req, reply) => {
    const { id } = req.params as { id: string };
    const locked = await tryCreatorAccountOperation(id, async () => {
      const account = await noodle.getNoodlerAccountById(id);
      if (!account || (account.settings.privacy.identityDisclosure ?? "open") !== "open") return null;
      const source = await noodle.resolveAccountSource(account);
      if (!source?.avatarUrl) return false;
      const oldAvatarUrl = account.avatarUrl;
      const updated = await noodle.updateNoodlerAvatar(id, source.avatarUrl);
      if (updated) await unlinkCreatorAvatar(id, oldAvatarUrl);
      return (await noodle.listNoodlerStageProfiles()).find((profile) => profile.id === id) ?? null;
    });
    if (!locked.acquired)
      return reply.code(409).send({ error: "Another operation for this Slurp account is already running." });
    if (locked.value === false) return reply.code(409).send({ error: "The linked source does not have an avatar." });
    if (!locked.value) return reply.code(404).send({ error: "An Open Slurp stage profile was not found." });
    return locked.value;
  });

  app.delete("/slurp/accounts/:id/avatar", async (req, reply) => {
    const { id } = req.params as { id: string };
    const locked = await tryCreatorAccountOperation(id, async () => {
      const account = await noodle.getNoodlerAccountById(id);
      if (!account) return null;
      const updated = await noodle.updateNoodlerAvatar(id, null);
      if (updated) await unlinkCreatorAvatar(id, account.avatarUrl);
      return (await noodle.listNoodlerStageProfiles()).find((profile) => profile.id === id) ?? null;
    });
    if (!locked.acquired)
      return reply.code(409).send({ error: "Another operation for this Slurp account is already running." });
    if (!locked.value) return reply.code(404).send({ error: "Slurp stage profile not found" });
    return locked.value;
  });

  app.post("/slurp/accounts/:id/banner", { bodyLimit: SLP_MEDIA_UPLOAD_BODY_LIMIT }, async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      const { media } = await readCreatorMultipart(req);
      const locked = await tryCreatorAccountOperation(id, async () => {
        const account = await noodle.getNoodlerAccountById(id);
        if (!account) return null;
        const staged = stageCreatorBanner(id, media);
        try {
          await staged.promote();
          const updated = await noodle.updateNoodlerBanner(id, staged.bannerUrl);
          if (!updated) {
            await staged.compensate();
            return null;
          }
          await unlinkCreatorBanner(id, account.settings.profile.bannerUrl ?? null);
          return (await noodle.listNoodlerStageProfiles()).find((profile) => profile.id === id) ?? null;
        } catch (error) {
          await staged.compensate();
          throw error;
        }
      });
      if (!locked.acquired)
        return reply.code(409).send({ error: "Another operation for this creator is already running." });
      if (!locked.value) return reply.code(404).send({ error: "Creator profile not found" });
      return locked.value;
    } catch (error) {
      return sendCreatorMediaError(reply, error);
    }
  });

  app.post("/slurp/accounts/:id/artwork/generate", async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = z
      .object({
        kind: z.enum(["avatar", "banner"]),
        // No length: the sign-up's photo shoot sends the page's whole wardrobe and places here.
        guidance: z.string().optional(),
        options: z
          .object({
            creatorDetails: z.boolean(),
            appearance: z.boolean(),
            sourceReferences: z.boolean(),
            composition: z.boolean(),
          })
          .strict()
          .optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const result = await generateCreatorArtwork(app.db, {
      accountId: id,
      ...parsed.data,
    });
    if (result === "missing") return reply.code(404).send({ error: "Creator profile not found" });
    if (result === "busy") return reply.code(409).send({ error: "Another creator operation is running." });
    if (result === "unavailable")
      return reply.code(400).send({ error: "No image generation connection is available." });
    return (await noodle.listNoodlerStageProfiles()).find((profile) => profile.id === id);
  });
}
