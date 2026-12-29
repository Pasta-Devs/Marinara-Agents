import { createHash as forgeAnimationHash } from "node:crypto";

const forgeAnimationDigest = (value) => forgeAnimationHash("sha256").update(value).digest("hex");
const forgeAnimationBanners = new Set(["char-standard", "wpn-standard", "char-featured", "wpn-featured"]);
const forgeAnimationPrompt =
  "Animate this gacha banner illustration as a seamless short loop. Preserve the exact composition, faces, outfits and artwork style. Fixed camera, subtle breathing, gently moving hair and fabric, small ambient particles or light. Return smoothly to the starting pose and lighting in the last frame. No cuts, zooms, new subjects, text or logos.";
const forgeAnimationReasons = new Set([
  "seedance-reference-setup",
  "source-image",
  "connection",
  "provider",
  "invalid-response",
  "storage",
  "timeout",
  "unknown",
]);
const forgeAnimationSavedFailure = (value) => {
  if (!forgeAnimationReasons.has(value?.reason)) return { reason: "unknown" };
  return {
    reason: value.reason,
    ...(value.reason === "provider" &&
    Number.isInteger(value.providerStatus) &&
    value.providerStatus >= 400 &&
    value.providerStatus <= 599
      ? { providerStatus: value.providerStatus }
      : {}),
  };
};
const forgeAnimationFailure = (error) => {
  // The package never receives API keys, so only classified failures and HTTP numbers may leave the server.
  const message = typeof error?.message === "string" ? error.message : "";
  const code = String(error?.code || error?.cause?.code || "");
  if (
    /Seedance image-to-video references require a publicly reachable HTTPS image URL|Seedance (?:first|last) frame reference (?:URL must be public HTTPS|has no public HTTPS URL)|Temporary Seedance reference upload/u.test(
      message,
    )
  )
    return { reason: "seedance-reference-setup" };
  if (
    /Global Gallery image not found|The selected gallery image (?:cannot be read|is too large)|This picture (?:needs converting|can't be read)/iu.test(
      message,
    )
  )
    return { reason: "source-image" };
  if (
    /Video generation connection not found|not a video generation connection|requires an? .+ API key|ToAPIs adapter|Unsupported video generation service/iu.test(
      message,
    )
  )
    return { reason: "connection" };
  // Engine prefixes provider HTTP failures as "returned 4xx", "failed (4xx)" or "download … video (4xx)".
  const status = /(?:\breturned|\bfailed|\bvideo)\s*\(?([45]\d{2})\b/iu.exec(message);
  if (status) return { reason: "provider", providerStatus: Number(status[1]) };
  if (/generation (?:failed|cancelled|canceled|expired|error)\b|workflow failed|completed without/iu.test(message))
    return { reason: "provider" };
  if (
    error?.code === "ERR_INVALID_URL" ||
    /Invalid banner animation video|OpenRouter video .*(?:polling|content) URL|non-JSON|non-MP4|response did not include/u.test(
      message,
    )
  )
    return { reason: "invalid-response" };
  if (
    /timed out|queue is saturated/iu.test(message) ||
    /TIMEOUT|TIMEDOUT/u.test(code) ||
    error?.name === "TimeoutError"
  )
    return { reason: "timeout" };
  if (
    /^fetch failed$|did not resolve to any address/u.test(message) ||
    /^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH)$/u.test(code)
  )
    return { reason: "connection" };
  // The Engine server log keeps the raw message under "[gacha-forge] Banner animation failed".
  return { reason: "unknown" };
};

// Clips and their status markers live in the package's own folder (api.files, Capability API 1.866), one folder per
// world: banner-animations/<world digest>/<key>.json and <media key>.mp4. The Engine keeps every path inside that
// folder and refuses links, and its writes replace a file in one step.
export function createForgeBannerAnimations({ files, runtime, readBanner }) {
  const jobs = new Map();
  // Keys whose last status could not be written: their leftover "pending" marker is a storage failure, not a restart.
  const storageFailed = new Set();
  const epochs = new Map(),
    mutations = new Map();
  const epochFor = (runId) => epochs.get(runId) || 0;
  const mutate = async (runId, operation) => {
    const queued = (mutations.get(runId) || Promise.resolve()).catch(() => {}).then(operation);
    mutations.set(runId, queued);
    try {
      return await queued;
    } finally {
      if (mutations.get(runId) === queued) mutations.delete(runId);
    }
  };
  const urlFor = (runId, key) => `/api/gacha-forge/banner-animation/file/${forgeAnimationDigest(runId)}/${key}.mp4`;
  const folderFor = (world) => `banner-animations/${world}`;
  const exists = async (path) => {
    const stat = await files.stat(path).catch(() => null);
    return stat?.kind === "file" && stat.size > 0;
  };
  const storedMediaKey = async (folder, legacyKey, saved) => {
    const named = String(saved?.mediaKey || "");
    if (/^[a-f0-9]{64}$/u.test(named) && (await exists(`${folder}/${named}.mp4`))) return named;
    return (await exists(`${folder}/${legacyKey}.mp4`)) ? legacyKey : null;
  };
  const retireUnreferenced = async (folder, candidateKey, retainedKey) => {
    if (!candidateKey || candidateKey === retainedKey) return;
    try {
      const entries = await files.list(`${folder}/`);
      // ponytail: retain media above 512 entries; explicit cache compaction can handle larger worlds.
      if (entries.length > 512) return;
      for (const entry of entries) {
        const name = entry.path.slice(folder.length + 1);
        if (!/^[a-f0-9]{64}\.json$/u.test(name)) continue;
        if (entry.size > 4096) return;
        const text = await files.readText(entry.path);
        if (text === null) return;
        let saved;
        try {
          saved = JSON.parse(text);
        } catch {
          // Pre-upgrade and malformed markers use their own input-key filename.
        }
        // Use the same effective filename as generate, including missing named-file fallback.
        if ((await storedMediaKey(folder, name.slice(0, -5), saved)) === candidateKey) return;
      }
      await files.remove(`${folder}/${candidateKey}.mp4`);
    } catch (error) {
      runtime.logger?.warn(error, "[gacha-forge] Could not retire a banner animation");
    }
  };
  const remove = (runId) => files.remove(folderFor(forgeAnimationDigest(runId)));

  return {
    async generate(body = {}) {
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).some((key) => !["runId", "banner", "retry", "debugMode", "timeZone"].includes(key))
      )
        return { ok: false, error: "bad-request" };
      const runId = typeof body.runId === "string" ? body.runId.trim() : "";
      if (
        !runId ||
        runId.length > 200 ||
        (!forgeAnimationBanners.has(body.banner) && !/^story-event-[1-9]\d{0,8}$/u.test(body.banner || ""))
      )
        return { ok: false, error: "bad-request" };
      const epoch = epochFor(runId),
        superseded = () => epoch !== epochFor(runId);
      const banner = await readBanner(runId, body.banner);
      if (superseded()) return { ok: false, error: "not-found" };
      if (!banner?.connectionId) return { ok: false, error: "animations-off" };
      if (!banner.galleryImageId || !banner.art) return { ok: false, error: "banner-image-missing" };
      const animate = runtime?.integrations?.videos?.animateGalleryImage;
      if (typeof animate !== "function") return { ok: false, error: "animation-unavailable" };
      const key = forgeAnimationDigest(
        JSON.stringify([
          runId,
          body.banner,
          banner.identity,
          banner.connectionId,
          banner.galleryImageId,
          forgeAnimationPrompt,
        ]),
      );
      const folder = folderFor(forgeAnimationDigest(runId)),
        status = `${folder}/${key}.json`;
      let previousKey;
      const result = (cached, mediaKey = key) => ({
        ok: true,
        animation: { key, url: urlFor(runId, mediaKey), poster: banner.art },
        cached,
      });
      const writeStatus = (value) => files.write(status, JSON.stringify(value));
      if (jobs.has(key)) return jobs.get(key).promise;
      const job = { controller: new AbortController(), runId };
      job.promise = (async () => {
        const prepared = await mutate(runId, async () => {
          if (superseded() || job.controller.signal.aborted) return { ok: false, error: "not-found" };
          const prior = await files.readText(status).catch(() => null);
          let saved;
          try {
            saved = JSON.parse(prior);
          } catch {
            // Older pending markers remain explicit-retry only.
          }
          previousKey = await storedMediaKey(folder, key, saved);
          if (previousKey && body.retry !== true) return result(true, previousKey);
          if (banner.generateAllowed === false) return { ok: false, error: "animations-off" };
          if (prior !== null && body.retry !== true) {
            // This process has no job for the key (checked above), so a pending attempt was cut short by an
            // Engine restart or package update; dispose() aborts it without writing a failed marker.
            const failure =
              saved?.state === "failed"
                ? forgeAnimationSavedFailure(saved)
                : saved?.state === "pending"
                  ? { reason: storageFailed.has(key) ? "storage" : "interrupted" }
                  : {};
            return { ok: false, error: "animation-failed", ...failure, retry: true };
          }
          // A persisted attempt also survives a restart during a paid request. Only an explicit retry starts another.
          storageFailed.delete(key);
          const pending = { state: "pending", ...(previousKey ? { mediaKey: previousKey } : {}) };
          await writeStatus(pending);
          return null;
        });
        if (superseded() || job.controller.signal.aborted) return { ok: false, error: "not-found" };
        if (prepared) return prepared;
        let storingClip = false;
        try {
          const video = await animate({
            connectionId: banner.connectionId,
            galleryImageId: banner.galleryImageId,
            prompt: forgeAnimationPrompt,
            durationSeconds: 5,
            aspectRatio: "16:9",
            loop: true,
            debugMode: body.debugMode === true,
            signal: job.controller.signal,
          });
          if (superseded() || job.controller.signal.aborted) return { ok: false, error: "not-found" };
          const bytes = typeof video?.base64 === "string" ? Buffer.from(video.base64, "base64") : null;
          if (
            video?.mimeType !== "video/mp4" ||
            !bytes ||
            bytes.length < 12 ||
            bytes.length > 128 * 1024 * 1024 ||
            bytes.toString("ascii", 4, 8) !== "ftyp"
          )
            throw new Error("Invalid banner animation video");
          storingClip = true;
          return await mutate(runId, async () => {
            if (superseded() || job.controller.signal.aborted) return { ok: false, error: "not-found" };
            // Each successful replacement has its own immutable URL. Keep the previous file and pointer
            // until both the new clip and its ready marker have been committed successfully.
            const mediaKey = forgeAnimationDigest(bytes);
            await files.write(`${folder}/${mediaKey}.mp4`, bytes);
            try {
              await writeStatus({ state: "ready", mediaKey });
            } catch (error) {
              await retireUnreferenced(folder, mediaKey, previousKey);
              throw error;
            }
            await retireUnreferenced(folder, previousKey, mediaKey);
            return result(false, mediaKey);
          });
        } catch (error) {
          if (superseded() || job.controller.signal.aborted) return { ok: false, error: "not-found" };
          runtime.logger?.warn(error, "[gacha-forge] Banner animation failed");
          const failure = storingClip ? { reason: "storage" } : forgeAnimationFailure(error);
          await mutate(runId, async () => {
            if (superseded() || job.controller.signal.aborted) return;
            await writeStatus({ state: "failed", ...failure, ...(previousKey ? { mediaKey: previousKey } : {}) });
          });
          if (superseded() || job.controller.signal.aborted) return { ok: false, error: "not-found" };
          return {
            ok: false,
            error: "animation-failed",
            ...failure,
            retry: true,
          };
        }
      })()
        .catch((error) => {
          storageFailed.add(key);
          runtime.logger?.warn(error, "[gacha-forge] Banner animation storage failed");
          return { ok: false, error: "animation-failed", reason: "storage", retry: true };
        })
        .finally(() => {
          if (jobs.get(key) === job) jobs.delete(key);
        });
      jobs.set(key, job);
      return job.promise;
    },

    // The route on standard Request and Response: the Engine's api.files.serve answers ranges, HEAD and 304.
    async serve(request, { world, filename } = {}) {
      if (!/^[a-f0-9]{64}$/u.test(world || "") || !/^[a-f0-9]{64}\.mp4$/u.test(filename || ""))
        return new Response(null, { status: 404 });
      const path = `${folderFor(world)}/${filename}`;
      const stat = await files.stat(path).catch(() => null);
      if (stat?.kind !== "file" || stat.size < 12) return new Response(null, { status: 404 });
      return files.serve(path, request, {
        contentType: "video/mp4",
        cacheControl: "private, max-age=31536000, immutable",
      });
    },

    async removeWorld(runId) {
      epochs.set(runId, epochFor(runId) + 1);
      for (const [key, job] of jobs)
        if (job.runId === runId) {
          job.controller.abort();
          jobs.delete(key);
        }
      await mutate(runId, () => remove(runId));
    },

    dispose() {
      for (const job of jobs.values()) job.controller.abort();
    },
  };
}
