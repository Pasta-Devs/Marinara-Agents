import { slpAutomaticGenerationAllowed, withSlpAutomaticGeneration } from "../../base/model/slp-generation-hours.js";
import { parseRecord } from "../../modules/creators/slp-public-support.js";
import type { FastifyInstance } from "fastify";
import { logger } from "../../../lib/logger.js";
import { createSlurpMessagesStorage } from "../../data/slp-storage.js";
import { createSlurpStorage } from "../../data/slp-storage.js";
import {
  isFollowUpDue,
  isFollowUpLate,
  isFollowUpPastAwayLimit,
  formatFollowUpContext,
  slurpAllowsUnsolicitedText,
  type ScheduledFollowUp,
} from "../../modules/messages/slp-follow-up.js";
import { generateSlurpMessageReply } from "./slp-message-generation-service.js";
import { SlurpMessageBudgetUnavailableError } from "./slp-message-budget-error.js";
import { resolveSlurpTextConnection } from "../../base/identity/slp-connection.js";
import { describeSlurpDayVibe } from "../world/slp-world-contract.js";
import { createConnectionsStorage } from "../../../services/storage/connections.storage.js";
import { newId, now } from "../../../utils/id-generator.js";
import { slurpPollBackoffMs } from "../../base/model/slp-poll-backoff.js";
import { activeSlurpStrikes, type SlurpStanceLatitude } from "../../modules/world/slp-stance.js";
import { resolveSlurpCreatorAvailability } from "../../modules/creators/slp-creator-schedule-context.js";
import { createCharactersStorage } from "../../../lib/host-characters-storage.js";
import { isCreatorNightQuietTime } from "../feed/slp-feed-contract.js";
import { trySlpOperation } from "../../base/locking/slp-operation-lock.js";
import { tryCreatorAccountOperation } from "../../base/locking/slp-account-operation-lock.js";
import { incrementFollowUpCount } from "../../modules/messages/slp-thread-notes.js";
import { slurpInEngineRoleplay } from "../../data/messages/slp-engine-roleplay-storage.js";
import { slurpCreatorInScene } from "./scenes/slp-roleplay-scene-lock.js";
import { slurpSextingPhase } from "../../modules/messages/slp-sexting.js";
import { slurpRapportDoorTier } from "../../modules/messages/slp-rapport.js";
import { saveSlurpMessageDeepDetails } from "../../data/messages/slp-message-deep-details-storage.js";

import { slurpWorldNowMs, slurpWorldNow } from "../../../../../shared/src/slp/slp-world-clock.js";
const INITIAL_DELAY_MS = 60_000; // Start after 1 minute
const POLL_MS = 120_000; // Check every 2 minutes

/**
 * Poll for threads with pending Creator-initiated follow-ups.
 *
 * Processes reminders, task updates, promise deliveries, and proactive check-ins.
 */
export function startSlurpFollowUpScheduler(app: FastifyInstance, registerStop?: (stop: () => Promise<void>) => void) {
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let active: Promise<void> | null = null;
  let consecutiveFailures = 0;
  let warnedNoConnection = false;

  const schedule = (delayMs: number) => {
    if (stopped) return;
    timer = setTimeout(() => withSlpAutomaticGeneration(poll), delayMs);
  };

  const poll = async () => {
    if (stopped || active) return;
    active = (async () => {
      const operation = await trySlpOperation("slurp-follow-up-scheduler", async () => {
        const messages = createSlurpMessagesStorage(app.db);
        const slurp = createSlurpStorage(app.db);
        const settings = await slurp.getSettings();
        // "Pause all": no follow-ups while Slurp is paused.
        if (settings.paused || !slpAutomaticGenerationAllowed()) return;
        const dueThreads = await messages.getThreadsWithDueFollowUps();
        // Nothing due and no earlier warning: skip the connection lookup.
        if (!dueThreads.length && !warnedNoConnection) return;
        const connection = await resolveSlurpTextConnection(
          createConnectionsStorage(app.db),
          settings.modelBudget.connectionId ?? settings.generationConnectionId,
        );
        // Nothing due: only watch for recovery so the next outage warns again.
        if (!dueThreads.length) {
          if (connection) warnedNoConnection = false;
          return;
        }
        if (!connection) {
          // Warn once per outage, not on every poll.
          if (!warnedNoConnection) {
            warnedNoConnection = true;
            logger.warn("[slurp-follow-up] No text connection configured, skipping follow-up generation");
          }
          return;
        }
        warnedNoConnection = false;

        let failed = false;

        for (const threadRow of dueThreads) {
          if (stopped) break;

          try {
            const followUp: ScheduledFollowUp = threadRow.dueFollowUp;
            if (!isFollowUpDue(followUp)) continue;

            if (!slpAutomaticGenerationAllowed()) return;
            if (!(await messages.claimScheduledFollowUp(followUp.id))) continue;

            logger.info(
              "[slurp-follow-up] Generating follow-up for thread %s: %s (%s)",
              threadRow.id,
              followUp.reason,
              followUp.type,
            );

            const thread = await messages.getThreadById(threadRow.id);
            if (!thread || thread.state !== "active") {
              await messages.cancelScheduledFollowUp(threadRow.id, followUp.id);
              continue;
            }

            const creator = await slurp.getNoodlerAccountById(threadRow.creatorAccountId);
            const viewer = await slurp.getViewer(threadRow.viewerAccountId);
            // A persona-backed Creator is operated by hand and never speaks on its own. A draft
            // reply the operator asked for once could still schedule a follow-up for it.
            if (!creator || !viewer || (creator.kind === "persona" && creator.sourceKind === "persona")) {
              await messages.cancelScheduledFollowUp(threadRow.id, followUp.id);
              continue;
            }
            // The fan is waiting for an answer. The reply goes first; a follow-up sent now answered
            // the fan's question too, and then the reply answered it a second time.
            if (thread.needsReply) {
              await messages.postponeScheduledFollowUp(
                threadRow.id,
                followUp.id,
                new Date(slurpWorldNowMs() + 10 * 60_000).toISOString(),
              );
              continue;
            }

            // A scheduled follow-up is still the Creator speaking, so it obeys the same silences the
            // reply path obeys: a cool-off she started, night quiet, and her own offline schedule.
            const coolingOff = Boolean(
              thread.coolUntil && thread.coolUntil > new Date(slurpWorldNowMs()).toISOString(),
            );
            // Settings › Messaging "Pause Creator DMs": nothing that was never asked for piles up for
            // later, so an opener, check-in or recurring update is cancelled; an owed promise, reminder
            // or task update waits a quarter hour at a time and arrives once the pause is off.
            if (settings.messagesCreatorDmsPaused || slurpInEngineRoleplay(threadRow.creatorAccountId)) {
              if (followUp.type === "opener" || followUp.type === "check_in" || followUp.type === "recurring") {
                await messages.cancelScheduledFollowUp(threadRow.id, followUp.id);
              } else {
                await messages.postponeScheduledFollowUp(
                  threadRow.id,
                  followUp.id,
                  new Date(slurpWorldNowMs() + 15 * 60_000).toISOString(),
                );
              }
              continue;
            }
            // In a roleplay scene: the follow-up waits a quarter hour at a time until it ends.
            // A paid sexting session waits the same way: nothing else interrupts it.
            if (slurpSextingPhase(thread.sexting) || (await slurpCreatorInScene(app.db, creator.id))) {
              await messages.postponeScheduledFollowUp(
                threadRow.id,
                followUp.id,
                new Date(slurpWorldNowMs() + 15 * 60_000).toISOString(),
              );
              continue;
            }
            const source = await slurp.resolveAccountSource(creator);
            const latestPost = await slurp.getNoodlerLatestPublishedPost(creator.id);
            const details = await messages.getDetailsOverrides(thread.id);
            const naturalAvailability = source
              ? await resolveSlurpCreatorAvailability(
                  createCharactersStorage(app.db),
                  source,
                  undefined,
                  slurpWorldNow(),
                  latestPost?.createdAt ?? null,
                  settings,
                )
              : { online: true, activity: null, minutesUntilOnline: 0 };
            const availability = {
              ...naturalAvailability,
              ...details.availability,
              // Twelve hours past its first due time it no longer waits for the Creator to be free.
              ...(isFollowUpPastAwayLimit(followUp.firstDueAt ?? followUp.scheduledAt) ? { online: true } : {}),
            };
            const quiet = settings.nightQuiet && isCreatorNightQuietTime(slurpWorldNow());
            if (coolingOff || quiet || (!availability.online && availability.minutesUntilOnline !== null)) {
              const delayMinutes = coolingOff
                ? Math.max(1, Math.ceil((Date.parse(thread.coolUntil as string) - slurpWorldNowMs()) / 60_000))
                : Math.max(15, availability.minutesUntilOnline || 60);
              await messages.postponeScheduledFollowUp(
                threadRow.id,
                followUp.id,
                new Date(slurpWorldNowMs() + delayMinutes * 60_000).toISOString(),
              );
              logger.info(
                "[slurp-follow-up] Postponed follow-up %s for %d minute(s) (%s)",
                followUp.id,
                delayMinutes,
                coolingOff ? "cooling off" : quiet ? "night quiet" : "offline",
              );
              continue;
            }

            const history = await messages.listMessages(threadRow.id, 60);
            const messaging = await messages.getCreatorMessaging(threadRow.creatorAccountId);
            // The operator turned this Creator's unprompted messages off: a queued opener (nobody
            // asked for it) is dropped, never postponed. A promise was made in a reply and still goes
            // out (Pulse + E decision: follow-ups are promises; the switch stops new first messages).
            if (!messaging.proactiveMessages && followUp.type === "opener") {
              await messages.cancelScheduledFollowUp(threadRow.id, followUp.id);
              continue;
            }
            // Nobody asked for this one either (an opener, a check-in, or a recurring update); a
            // promise, reminder, or task update is owed and is never checked here. Cancelled, not
            // postponed, same as the switch above: `appendMessage` re-checks this at write time
            // (against a fresh settings read, not this poll's), so this is only the early exit that
            // saves the model call — a toggle flipped mid-poll never causes a wrong cancellation.
            const unsolicited =
              followUp.type === "opener" || followUp.type === "check_in" || followUp.type === "recurring";
            if (
              unsolicited &&
              (await slurp.getSettings()).messagesPauseFollowUpsUntilReply &&
              !slurpAllowsUnsolicitedText(history)
            ) {
              await messages.cancelScheduledFollowUp(threadRow.id, followUp.id);
              continue;
            }
            const subscriptions = await slurp.listSubscriptionsForViewer(threadRow.viewerAccountId);
            const subscribed = subscriptions.some((entry) => entry.creatorAccountId === threadRow.creatorAccountId);

            const promise = followUp.relatedNoteId
              ? thread.notes.find((note) => note.id === followUp.relatedNoteId)
              : undefined;
            // Same lock as a normal reply, so the two can never write to this Creator at once.
            const locked = await tryCreatorAccountOperation(threadRow.creatorAccountId, async () => {
              // Add the scheduled reason to the normal guidance so the model knows why it is writing.
              const reply = await generateSlurpMessageReply({
                db: app.db,
                creator,
                viewer,
                history,
                rapport: thread.rapport,
                subscribed,
                dmPolicy: messaging.dmPolicy,
                isRequest: false,
                mood: thread.mood,
                moodUpdatedAt: thread.moodUpdatedAt,
                notes: thread.notes,
                threadId: threadRow.id,
                threadState: thread.threadState,
                creatorState: await slurp.getCreatorState(threadRow.creatorAccountId),
                dayVibe: await describeSlurpDayVibe(app.db, threadRow.creatorAccountId),
                coolingOff,
                strikes: activeSlurpStrikes(thread.strikes, thread.lastStrikeAt),
                connection,
                generationGuidance: formatFollowUpContext(
                  followUp,
                  promise?.text,
                  isFollowUpLate(followUp.firstDueAt ?? followUp.scheduledAt),
                ),
                // A follow-up is a promise the Creator already made in a reply, like an away reply that
                // `slp-message-operation` also sends as "present". As "background" it needed the global
                // background mode, so with default settings every follow-up postponed itself forever.
                workerContext: "present",
              });

              // Store the follow-up message
              const timestamp = now();
              const message = {
                id: newId(),
                threadId: threadRow.id,
                role: "creator" as const,
                kind: "text" as const,
                content: reply.content,
                price: 0,
                imageUrl: null,
                imageClaimToken: null,
                imageLeaseUntil: null,
                imageMetadata: null,
                unlockedAt: null,
                metadata: JSON.stringify({
                  followUp: true,
                  followUpType: followUp.type,
                  followUpSequence: followUp.sequenceNumber,
                }),
                createdAt: timestamp,
              };

              const stored = await messages.appendMessage(threadRow.id, {
                id: message.id,
                senderAccountId: threadRow.creatorAccountId,
                role: "creator",
                content: message.content,
                createdAt: message.createdAt,
                preserveReplyObligation: true,
                scheduledFollowUpId: followUp.id,
                metadata: parseRecord(message.metadata),
              });
              // The thread closed or the follow-up was cancelled while the model wrote. Nothing failed.
              if (!stored) {
                await messages.cancelScheduledFollowUp(threadRow.id, followUp.id);
                return false;
              }
              // Its prompt carried any step-up line, as a normal reply's does.
              if (slurpRapportDoorTier(thread.rapport) !== thread.rapport.said) {
                await messages.markRapportSaid(threadRow.id, slurpRapportDoorTier(thread.rapport));
              }
              if (reply.deepDetails)
                await saveSlurpMessageDeepDetails(app.db, {
                  messageId: stored.id,
                  threadId: threadRow.id,
                  creatorAccountId: threadRow.creatorAccountId,
                  record: reply.deepDetails,
                });
              await messages.recordReplyOutcome(threadRow.id, {
                moodShift: reply.moodShift,
                remember: reply.remember,
                stateSignals: reply.stateSignals,
              });
              if (promise) {
                // The promise was kept once more. The count shows in Memories and caps later nags.
                const refreshed = await messages.getThreadById(threadRow.id);
                const notes = refreshed?.notes ?? [];
                await messages.setThreadNotes(
                  threadRow.id,
                  notes.map((note) => (note.id === promise.id ? incrementFollowUpCount(note) : note)),
                );
              }
              // A follow-up reply changes the Creator and the thread exactly like a normal reply does.
              await slurp
                .recordCreatorStateSignals(threadRow.creatorAccountId, reply.stateSignals)
                .catch((error: unknown) =>
                  logger.warn(error, "[slurp-follow-up] Could not record creator state signals"),
                );
              await applyFollowUpBoundary(
                messages,
                threadRow.id,
                reply.latitude,
                settings.messagesCoolOffMinutes,
              ).catch((error: unknown) =>
                logger.warn(error, "[slurp-follow-up] Could not apply the conversation boundary"),
              );

              return true;
            });
            if (!locked.acquired) {
              // A reply or another job holds this Creator. Try again shortly.
              await messages.postponeScheduledFollowUp(
                threadRow.id,
                followUp.id,
                new Date(slurpWorldNowMs() + 2 * 60_000).toISOString(),
              );
              continue;
            }
            if (!locked.value) continue;

            logger.info(
              "[slurp-follow-up] Sent %s follow-up for thread %s%s",
              followUp.type,
              threadRow.id,
              followUp.sequenceNumber ? ` (${followUp.sequenceNumber}/${followUp.totalInSequence})` : "",
            );
          } catch (error) {
            if (!slpAutomaticGenerationAllowed()) {
              await messages.postponeScheduledFollowUp(
                threadRow.id,
                threadRow.dueFollowUp.id,
                new Date(slurpWorldNowMs()).toISOString(),
              );
              return;
            }
            if (error instanceof SlurpMessageBudgetUnavailableError) {
              await messages
                .postponeScheduledFollowUp(
                  threadRow.id,
                  threadRow.dueFollowUp.id,
                  error.retryAt ?? new Date(slurpWorldNowMs() + 60 * 60_000).toISOString(),
                )
                .catch(() => {});
              continue;
            }
            await messages.failScheduledFollowUp(threadRow.id, threadRow.dueFollowUp.id).catch(() => {});
            logger.error(error, "[slurp-follow-up] Failed to generate follow-up for thread %s", threadRow.id);
            failed = true;
          }
        }

        if (failed) throw new Error("Follow-up generation failed for one or more threads");
      });
      if (!operation.acquired) return;
    })();

    try {
      await active;
      consecutiveFailures = 0;
    } catch (error) {
      consecutiveFailures += 1;
      logger.warn(error, "[slurp-follow-up] Follow-up poll failed");
    } finally {
      active = null;
      schedule(slurpPollBackoffMs(POLL_MS, consecutiveFailures));
    }
  };

  const stop = async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    await active?.catch(() => {});
  };

  schedule(INITIAL_DELAY_MS);
  if (registerStop) registerStop(stop);
  logger.info("[slurp-follow-up] Follow-up scheduler started");
  return stop;
}

/** Same boundary rules as the reply path: cool-off pauses the thread, close ends it. */
async function applyFollowUpBoundary(
  messages: ReturnType<typeof createSlurpMessagesStorage>,
  threadId: string,
  latitude: SlurpStanceLatitude,
  coolOffMinutes: number,
): Promise<void> {
  if (latitude === "cool_off") {
    await messages.beginCoolOff(threadId, coolOffMinutes / 60);
    return;
  }
  if (latitude === "close") await messages.closeThreadByCreator(threadId);
}
