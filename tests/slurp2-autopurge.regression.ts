import assert from "node:assert/strict";
import { join } from "node:path";
import {
  moveSlurpAutopurgeDate,
  nextSlurpAutopurgeRunAt,
} from "../packages/slurp2/src/engine/packages/shared/src/slp/slp-autopurge-time.ts";
import { slurp2BackstageSource } from "./slurp2-backstage-source";
import { slurp2Source } from "./slurp2-source";

const root = join(import.meta.dirname, "..");
const read = (path: string) => slurp2Source(join(root, path));

assert.equal(
  moveSlurpAutopurgeDate(new Date("2026-03-31T18:30:00.000Z"), 1, "months", -1).toISOString(),
  "2026-02-28T18:30:00.000Z",
  "calendar months must clamp at the end of shorter months",
);
assert.equal(
  moveSlurpAutopurgeDate(new Date("2026-09-14T08:15:00.000Z"), 4, "weeks", -1).toISOString(),
  "2026-08-17T08:15:00.000Z",
);
assert.equal(
  nextSlurpAutopurgeRunAt(
    { autopurgeRetentionValue: 4, autopurgeRetentionUnit: "weeks" },
    new Date("2026-09-14T08:15:00.000Z"),
  ),
  "2026-10-12T08:15:00.000Z",
);

const operation = read("packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-autopurge.ts");
const scheduler = read(
  "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-autopurge-scheduler.service.ts",
);
const serverEntry = read("packages/slurp2/src/engine/packages/server/src/services/slurp/server-entry.ts");
const settings = read("packages/slurp2/src/engine/packages/server/src/services/storage/slurp.storage.ts");
const client = slurp2BackstageSource();
const media = read("packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-media.ts");

assert.match(
  settings,
  /autopurgeEnabled: false,[\s\S]*autopurgeRetentionValue: 4,[\s\S]*autopurgeRetentionUnit: "weeks"/u,
);
assert.match(settings, /autopurgeKeepPosts: true,[\s\S]*autopurgeIncludeMessageMedia: false/u);
assert.match(operation, /postsToStrip[\s\S]*imageUrl: null[\s\S]*metadata: JSON\.stringify/u);
const postsLoopStart = operation.indexOf("for (const post of postsToStrip)");
const messagesLoopStart = operation.indexOf("for (const message of messagesToStrip)");
const deletedPostsBoundary = operation.indexOf("if (deletedPostIds");
assert.notEqual(postsLoopStart, -1);
assert.notEqual(messagesLoopStart, -1);
assert.notEqual(deletedPostsBoundary, -1);
assert.doesNotMatch(
  operation.slice(postsLoopStart, messagesLoopStart),
  /imagePrompt:/u,
  "media-only purges must preserve the post prompt",
);
assert.doesNotMatch(
  operation.slice(messagesLoopStart, deletedPostsBoundary),
  /content:/u,
  "message-media purges must preserve message text",
);
assert.match(media, /function unlinkCreatorMedia\([\s\S]*\): Promise<boolean>/u);
assert.match(
  operation,
  /if \(await unlinkCreatorMedia\(path\)\) removedMediaPaths\.add\(path\)[\s\S]*Retain a failed path's database reference/u,
  "failed filesystem cleanup must remain referenced for a later retry",
);
assert.match(operation, /removedPostMedia: new Set\([\s\S]*attachments\.map[\s\S]*removedMessageMedia: new Set/u);
assert.match(operation, /trySlurpDataDeletion/u, "manual and scheduled purges must use the destructive-work lock");
assert.match(scheduler, /if \(Date\.parse\(settings\.autopurgeNextRunAt\) > Date\.now\(\)\) return;/u);
assert.match(scheduler, /void pollNow\(\);/u, "the scheduler must check for overdue work during startup");
assert.match(serverEntry, /startSlurpAutopurgeScheduler\(app, addTeardown\)/u);
assert.match(client, /type="datetime-local"/u);
assert.match(client, /ui\.slurp\.settings\.autopurge\.runConfirmPosts/u);
assert.match(client, /ui\.slurp\.settings\.autopurge\.runConfirmPostsWithMessages/u);

console.log("slurp2 autopurge regression passed");
