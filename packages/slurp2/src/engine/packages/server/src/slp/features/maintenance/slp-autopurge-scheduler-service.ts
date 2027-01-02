import type { DB } from "../../../db/connection.js";
import { logger } from "../../../lib/logger.js";
import { createSlurpStorage } from "../../data/slp-storage.js";
import { runSlurpAutopurge } from "./slp-autopurge.js";
import { nextSlurpAutopurgeRunAt } from "../../../../../shared/src/slp/slp-autopurge-time.js";
import { slurpPollBackoffMs } from "../../base/model/slp-poll-backoff.js";
import { sweepSlurpCampaigns } from "../../data/feed/slp-campaign-storage.js";
import { listSlurpPostMedia } from "../../data/feed/slp-post-media-storage.js";
import { readCreatorMediaPath, unlinkCreatorMedia } from "../../base/media/slp-media.js";

const POLL_MS = 60_000;

/** Run an overdue purge on startup, then keep checking while the Engine stays online. */
export function startSlurpAutopurgeScheduler(app: { db: DB }, registerStop: (stop: () => Promise<void>) => void) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active: Promise<void> | null = null;
  let consecutiveFailures = 0;
  let startupPoll = true;

  const schedule = (delay = slurpPollBackoffMs(POLL_MS, consecutiveFailures)) => {
    if (stopped) return;
    timer = setTimeout(() => void pollNow(), delay);
    timer.unref?.();
  };
  const pollNow = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (active) return active;
    active = (async () => {
      const storage = createSlurpStorage(app.db);
      // Runs with autopurge off too. Not at startup, and its failure must not stop the purge.
      if (!startupPoll)
        await sweepSlurpCampaigns(app.db).catch((error: unknown) =>
          logger.warn(error, "[slurp-campaign] Sweep failed"),
        );
      startupPoll = false;
      for (const postId of await storage.listExpiredDeletedNoodlerPostIds()) {
        const post = await storage.getNoodlerPostById(postId, true);
        const attachments = await listSlurpPostMedia(app.db, postId);
        await storage.deleteNoodlerPost(postId);
        await unlinkCreatorMedia(post ? readCreatorMediaPath(post) : null);
        for (const attachment of attachments) await unlinkCreatorMedia(attachment.mediaPath);
      }
      const settings = await storage.getSettings();
      if (!settings.autopurgeEnabled) return;
      if (!settings.autopurgeNextRunAt) {
        await storage.updateSettings({ autopurgeNextRunAt: nextSlurpAutopurgeRunAt(settings) });
        return;
      }
      if (Date.parse(settings.autopurgeNextRunAt) > Date.now()) return;
      const outcome = await runSlurpAutopurge(app.db);
      if (outcome.status === "completed") {
        logger.info(
          "[slurp-autopurge] Removed %d posts, %d post media items, and %d message media items",
          outcome.result.deletedPosts,
          outcome.result.removedPostMedia,
          outcome.result.removedMessageMedia,
        );
      }
    })();
    return active
      .then(() => {
        consecutiveFailures = 0;
      })
      .catch((error: unknown) => {
        consecutiveFailures += 1;
        logger.warn(error, "[slurp-autopurge] Scheduled purge failed");
      })
      .finally(() => {
        active = null;
        schedule();
      });
  };
  const stop = async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
    await active?.catch(() => undefined);
  };

  registerStop(stop);
  void pollNow();
  return { pollNow, stop };
}
