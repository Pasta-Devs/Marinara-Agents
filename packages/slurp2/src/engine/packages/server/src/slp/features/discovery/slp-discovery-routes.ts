import { z } from "zod";
import type { SlpRouter } from "../../base/host/slp-web-routes.js";
import { slurpDiscoveryTagNameSchema } from "../../modules/requests/slp-request-schemas.js";
import { isSlurpViewerActorAccount } from "../../modules/settings/slp-settings.js";
import type { SlpRouteDeps } from "../viewer/slp-viewer-contract.js";
import { listSlurpTrendViews } from "./slp-trends-service.js";

export async function slpDiscoveryRoutes(app: SlpRouter, deps: SlpRouteDeps) {
  const { noodle } = deps;
  // What is trending on Slurp right now, for Discover (docs/TRENDS.md).
  app.get("/slurp/trends", async () => ({ items: await listSlurpTrendViews(app.db) }));
  app.get("/discovery-tags/usage", async () => noodle.countDiscoveryTagUsage());
  app.post("/discovery-tags/rename", async (req, reply) => {
    const body = z.object({ from: slurpDiscoveryTagNameSchema, to: slurpDiscoveryTagNameSchema }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.flatten() });
    return noodle.replaceDiscoveryTag(body.data.from, body.data.to);
  });
  app.post("/discovery-tags/delete", async (req, reply) => {
    const body = z.object({ tag: slurpDiscoveryTagNameSchema }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.flatten() });
    return noodle.replaceDiscoveryTag(body.data.tag, null);
  });

  app.get("/slurp/eligible-accounts", async (req) => {
    const query = req.query as {
      limit?: string;
      offset?: string;
      search?: string;
      kind?: string;
      includeAccountId?: string;
    };
    const [publicAccounts, noodlerAccounts] = await Promise.all([
      noodle.listEligibleSources(),
      noodle.listNoodlerAccounts(),
    ]);
    // A persona's fan account is not a page: a persona that only likes and comments can still become a creator.
    const linkedIds = new Set(
      noodlerAccounts
        .filter((account) => !isSlurpViewerActorAccount(account))
        .map((account) => `${account.sourceKind}:${account.sourceEntityId}`),
    );
    const search = (query.search ?? "").trim().toLocaleLowerCase();
    const kind = query.kind === "character" || query.kind === "persona" ? query.kind : null;
    const eligibleAccounts = publicAccounts.filter(
      (account) =>
        (account.kind === "persona" || account.kind === "character") &&
        (!kind || account.kind === kind) &&
        (!linkedIds.has(`${account.kind}:${account.entityId}`) || account.id === query.includeAccountId),
    );
    const filteredAccounts = search
      ? eligibleAccounts.filter((account) =>
          `${account.displayName} ${account.handle} ${account.bio}`.toLocaleLowerCase().includes(search),
        )
      : eligibleAccounts;
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const offset = Math.max(0, Number(query.offset) || 0);
    return {
      items: filteredAccounts.slice(offset, offset + limit),
      limit,
      offset,
      hasMore: offset + limit < filteredAccounts.length,
    };
  });
}
