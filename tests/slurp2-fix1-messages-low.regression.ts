import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A review's findings: messages, low. There is no fixed wait between Creator pictures.
const pkg = join(import.meta.dirname, "..", "packages/slurp2/src/engine/packages");
const read = (path: string) => readFileSync(join(pkg, path), "utf8");
const en = JSON.parse(read("client/src/slp/locales/en.json")) as Record<string, string>;
const operation = read("server/src/slp/features/messages/slp-message-operation.ts");

// Requests shows requests only.
assert.match(
  read("client/src/slp/features/messages/SlpMessages.tsx"),
  /inbound\.filter\(\(thread\) => thread\.state === "request"\)/u,
);
// Prompt details only where the route answers.
assert.match(
  read("client/src/slp/features/messages/SlpThreadDrawer.tsx"),
  /onOpenPrompt=\{threadId && ownsCreator \? \(\) => setDrawerMode\("prompt"\) : null\}/u,
);
// AI off has its own status and copy.
assert.match(operation, /return \{ status: "ai_off" \};/u);
assert.ok(en["ui.slurp.messages.replyStatus.ai_off"]);
// Away replies off → owed, not a promised later reply.
assert.match(
  operation,
  /if \(!input\.background && !settingsForDelays\.messagesAwayRepliesEnabled\) return \{ status: "owed" \};/u,
);
// The whole thread counts for the picture wait, and one draw at a time per thread.
const media = read("server/src/slp/features/messages/slp-messages-media-routes.ts");
assert.match(media, /listMessages\(thread\.id, 100_000\)/u);
assert.match(media, /drawingViewerPhotos\.has\(thread\.id\)/u);
// No fixed gap between Creator pictures.
assert.doesNotMatch(operation, /recentGeneratedImage|3 \* 60 \* 60_000/u);
// A PPV unlock short of coins says so.
assert.match(
  read("server/src/slp/features/messages/slp-messages-send-routes.ts"),
  /code\(402\)\.send\(\{ error: "Not enough coins\.", required: target\.price \}\)/u,
);
assert.match(read("client/src/slp/features/messages/SlpMessageBubble.tsx"), /slpErrorText\(\s*unlock\.error,/u);
// Spent with them includes paid commissions.
assert.match(
  read("server/src/slp/data/messages/slp-messages-storage-actions.ts"),
  /facts\.tippedCoins \+ facts\.unlockedCoins \+ commissionCoins/u,
);
// The photo tool speaks to the player.
const tools = read("client/src/slp/features/messages/SlpMessageTools.tsx");
assert.doesNotMatch(tools, /viewer persona/u);
assert.equal(en["ui.slurp.messages.photoDescribe"], "Describe the photo you took");

console.log("slurp2 fix1 messages low regression passed");
