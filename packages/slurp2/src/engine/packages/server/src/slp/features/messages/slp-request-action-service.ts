import type { DB } from "../../../db/connection.js";
import { and, eq } from "../../../db/file-query.js";
import { slurpContinuityEvents } from "../../../db/schema/slurp.js";
import { createSlurpStorage } from "../../data/slp-storage.js";
import { recordSlurpContinuityEvent, recordSlurpContinuityLink } from "../../data/continuity/slp-continuity-storage.js";
import { planSlurpOpportunity } from "../../data/feed/slp-opportunity-storage.js";
import { bumpSlurpDemandTrend } from "../../data/feed/slp-demand-storage.js";
import { slurpContinuityIdentityOf } from "../../modules/continuity/slp-continuity-rules.js";
import { slurpRequestActionEffect, type SlurpRequestAction } from "../../modules/messages/slp-request-actions.js";
import { normalizeSlurpDemandTopic } from "../../modules/feed/slp-demand.js";

import { parseNestedRecord } from "../../modules/creators/slp-public-support.js";
import { slurpWorldNow } from "../../../../../shared/src/slp/slp-world-clock.js";
export type SlurpThreadRequest = {
  id: string;
  text: string;
  occurredAt: string;
  action: SlurpRequestAction | null;
};

/** The requests in one thread, each with the action already taken on it. Newest first. */
export async function listSlurpThreadRequests(db: DB, threadId: string): Promise<SlurpThreadRequest[]> {
  const rows = await db.select().from(slurpContinuityEvents).where(eq(slurpContinuityEvents.threadId, threadId));
  const actions = new Map<string, SlurpRequestAction>();
  for (const row of rows) {
    if (row.eventType !== "request_action") continue;
    const payload = parseNestedRecord(row.payload) as { requestId?: string; action?: SlurpRequestAction };
    if (payload.requestId && payload.action) actions.set(payload.requestId, payload.action);
  }
  return rows
    .filter((row) => row.eventType === "request_received" && row.status !== "retracted")
    .map((row) => ({
      id: String(row.id),
      text: String((parseNestedRecord(row.payload) as { text?: string }).text ?? ""),
      occurredAt: String(row.occurredAt),
      action: actions.get(String(row.id)) ?? null,
    }))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
}

/**
 * Apply one action to one request. Each request takes one action: the answer is recorded once,
 * so a double click cannot promise the same content twice.
 */
type SlurpRequestActionInput = {
  threadId: string;
  creatorAccountId: string;
  requestId: string;
  action: SlurpRequestAction;
  topic?: string;
  dueInHours?: number;
};
type SlurpRequestActionResult = "applied" | "in_progress" | "not_found" | "already_answered" | "topic_required";

// The "already answered" check reads before it writes, so two clicks both passed it and planned two
// opportunities. One action per request at a time closes that gap in this process.
const requestsInFlight = new Set<string>();

export async function applySlurpRequestAction(
  db: DB,
  input: SlurpRequestActionInput,
  at = slurpWorldNow(),
): Promise<SlurpRequestActionResult> {
  if (requestsInFlight.has(input.requestId)) return "in_progress";
  requestsInFlight.add(input.requestId);
  try {
    return await applyRequestActionOnce(db, input, at);
  } finally {
    requestsInFlight.delete(input.requestId);
  }
}

async function applyRequestActionOnce(
  db: DB,
  input: SlurpRequestActionInput,
  at: Date,
): Promise<SlurpRequestActionResult> {
  const [request] = await db
    .select()
    .from(slurpContinuityEvents)
    .where(and(eq(slurpContinuityEvents.id, input.requestId), eq(slurpContinuityEvents.threadId, input.threadId)));
  if (!request || request.eventType !== "request_received" || request.creatorAccountId !== input.creatorAccountId) {
    return "not_found";
  }
  // The fingerprint survives damaged payload JSON and identifies exactly the request already answered.
  const answers = await db
    .select({ payload: slurpContinuityEvents.payload, fingerprint: slurpContinuityEvents.fingerprint })
    .from(slurpContinuityEvents)
    .where(
      and(eq(slurpContinuityEvents.threadId, input.threadId), eq(slurpContinuityEvents.eventType, "request_action")),
    );
  if (
    answers.some(
      (row) =>
        row.fingerprint === `request-action:${input.requestId}` ||
        parseNestedRecord(row.payload).requestId === input.requestId,
    )
  )
    return "already_answered";
  if (input.action === "aggregate" && !input.topic?.trim()) return "topic_required";
  const creator = await createSlurpStorage(db).getNoodlerAccountById(input.creatorAccountId);
  const identity = creator ? slurpContinuityIdentityOf(creator) : null;
  if (!identity) return "not_found";

  const effect = slurpRequestActionEffect(input.action, { dueInHours: input.dueInHours });
  const thread = {
    ...identity,
    source: "slurp_message" as const,
    realityScope: "slurp" as const,
    threadId: input.threadId,
  };
  const promise = effect.promise
    ? await planSlurpOpportunity(db, {
        creatorAccountId: input.creatorAccountId,
        sequence: 0,
        workflow: "planned",
        intent: effect.promise.intent,
        sourceEventId: input.requestId,
        topic: input.topic ? normalizeSlurpDemandTopic(input.topic) || null : null,
        at,
        dueAt: new Date(at.getTime() + effect.promise.dueInHours * 60 * 60_000),
      })
    : null;
  if (effect.promiseEvent && promise) {
    await recordSlurpContinuityEvent(
      db,
      {
        ...thread,
        eventType: "promise_made",
        audienceScope: "thread_private",
        payload: { requestId: input.requestId, action: input.action, dueAt: promise.dueAt },
        relatedIds: [input.requestId, promise.id],
        fingerprint: `promise:${input.requestId}`,
        contribution: "manual",
        occurredAt: at,
      },
      at,
    );
  }
  if (effect.boundary) {
    await recordSlurpContinuityEvent(
      db,
      {
        ...thread,
        eventType: "boundary_stated",
        audienceScope: "thread_private",
        payload: { requestId: input.requestId },
        relatedIds: [input.requestId],
        fingerprint: `decline:${input.requestId}`,
        contribution: "manual",
        occurredAt: at,
      },
      at,
    );
  }
  // The count goes up under a topic the Creator typed. The request text and the fan never do.
  if (effect.aggregate && input.topic) await bumpSlurpDemandTrend(db, input.creatorAccountId, input.topic, at);
  const actionEvent = await recordSlurpContinuityEvent(
    db,
    {
      ...thread,
      eventType: "request_action",
      audienceScope: "thread_private",
      payload: { requestId: input.requestId, action: input.action, ...(promise ? { opportunityId: promise.id } : {}) },
      relatedIds: [input.requestId, ...(promise ? [promise.id] : [])],
      fingerprint: `request-action:${input.requestId}`,
      contribution: "manual",
      occurredAt: at,
    },
    at,
  );
  await recordSlurpContinuityLink(db, {
    creatorAccountId: input.creatorAccountId,
    fromType: "request",
    fromId: input.requestId,
    toType: promise ? "opportunity" : "outcome",
    toId: promise?.id ?? actionEvent.id,
    relation: input.action,
  });
  return "applied";
}
