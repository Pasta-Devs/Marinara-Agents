import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  emptySlurpWallet,
  renewSubscriptions,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/economy/slp-wallet";

// A review's findings: the economy, low and polish.
const pkg = join(import.meta.dirname, "..", "packages/slurp2/src/engine/packages");
const read = (path: string) => readFileSync(join(pkg, path), "utf8");
const wallet = read("client/src/slp/app/screens/SlpScreenWallet.tsx");

// A renewal line names its Creator, so the Wallet can offer Resubscribe.
const at = new Date(Date.UTC(2026, 8, 27, 12));
const due = {
  ...emptySlurpWallet(),
  coins: 100,
  subscriptions: { c1: { price: 20, paidThroughAt: new Date(at.getTime() - 1).toISOString(), cancelled: false } },
} as never;
const renewed = renewSubscriptions(due, at, new Set(), "v1");
assert.deepEqual(renewed.wallet.ledger[0]?.binding, { viewerAccountId: "v1", creatorAccountId: "c1" });
assert.equal(
  (
    read("server/src/slp/data/economy/slp-economy-storage-1.ts").match(
      /"subscribe",\s*(?:basePrice|price),\s*at,\s*creatorAccountId,\s*undefined,\s*\{\s*viewerAccountId,\s*creatorAccountId,?\s*\}/gu,
    ) ?? []
  ).length,
  2,
);

// The Collect day is the Slurp day; nothing earned is not "all collected".
assert.match(read("server/src/slp/modules/economy/slp-earnings.ts"), /payoutOn === slurpDayKey\(at\)/u);
assert.match(read("client/src/slp/app/screens/SlpCollectCard.tsx"), /ui\.slurp\.wallet\.nothingToCollect/u);
// Refunds and ended subscriptions have their own words.
assert.match(wallet, /entry\.kind === "income" && entry\.note\?\.startsWith\("refund:"\)/u);
assert.match(wallet, /ui\.slurp\.wallet\.entry\.subscriptionEnded/u);
// No next refill when there is none.
assert.match(
  read("server/src/slp/features/economy/slp-wallet-routes.ts"),
  /settings\.walletEnabled && settings\.walletStipendFloor > 0 \? nextRefillAt\.toISOString\(\) : null/u,
);
// A failed ad sync backs off per revision.
assert.match(
  read("server/src/slp/features/ads/slp-garnish-sync-service.ts"),
  /failed\?\.revision === context\.revision && Date\.now\(\) < failed\.retryAt/u,
);
// A renewal says "renewed".
assert.match(read("server/src/slp/data/economy/slp-economy-storage-3.ts"), /reason === "renew" \? "renewed"/u);
// No coin rain on a persona switch.
assert.match(wallet, /shownCoins\.current\.personaId === personaId/u);

console.log("slurp2 fix1 economy low regression passed");
