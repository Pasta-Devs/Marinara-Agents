// Otome Hearth: friends (#2458) routes
// GET  /runs/:run/friends/met                                   → {met: [{key, name, cardId?}], block}: the people she
//      has met who could become her friend, newest first, and why none may join now (SH/friends.ts friendBlock)
// POST /runs/:run/friends {source: "met"|"card"|"new", …}        → {friend: {id, name}}: writes one friend (S/story/
//      friends.ts addFriend), in the run's foreground queue so two taps write one. 409 `conflict` when none may join.
//      Someone she has met takes `cardId` (one of the player's cards), null for none, or by default the card their
//      name matches. #3150: `age` is optional; under 18 they join as a child friend.
// GET  /runs/:run/friends/:li/bible?spoilers=1                   → {bible}: a friend's bible (`unit.friend`), asked for
//      only behind Your cast's "Show spoilers" gate, as a love interest's is
// POST /runs/:run/friends/:li/bible {bible}                      → {bible}: the player's edit, checked whole
//      (FriendBibleSchema); stances on anyone not a love interest are dropped, and a changed look steers the next paint.
//      #3150: 400 for an age that crosses 18
import { z } from "zod";
import { isIntimateCostume } from "../../../../../client/src/features/otome-forge/shared/costumes.js";
import { DATE_PLACE_IDS } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import {
  FRIEND_AGE_MAX,
  HANGOUT_TOPIC_MAX,
  friendAgeFits,
  friendBlock,
  friendHeld,
  isChildAge,
} from "../../../../../client/src/features/otome-forge/shared/friends.js";
import { cancellableSave } from "../story/beats.js";
import { runForeground } from "../generation.js";
import {
  debugModeOf,
  liParam,
  param,
  parseBody,
  reviewModeOf,
  runParam,
  type RegisterRoutes,
  runNotFound,
  notFound,
  badRequest,
  conflict,
  locked,
} from "../http.js";
import { chapterId, isChapterKey, runDocTarget, sideCastId, unitId } from "../ids.js";
import { readThread } from "../phone/chat.js";
import { settleInvites } from "../phone/upset.js";
import { normalizeSideCast } from "../schemas/side-cast.js";
import { readRun, type RunDocuments } from "../schemas/state.js";
import { field } from "../schemas/common.js";
import { FriendBibleSchema, normalizeUnit } from "../schemas/unit.js";
import { normalizeChapter, toChapterView } from "../schemas/story.js";
import { nextEndingStep } from "../story/ending.js";
import { askWingman } from "../story/friend-rewards.js";
import {
  hangoutCompany,
  hangoutPlanLane,
  openMendStory,
  openRankStory,
  startHangout,
} from "../story/friend-stories.js";
import { addFriend, currentArc, friendAgeProblem, metPeople, withCast } from "../story/friends.js";
import { mementoPromptFor, mementoView, paintMemento } from "../story/hangout-memento.js";
import { readChapter } from "../story/canon.js";
import { mainChapters } from "../story/chapters.js";
import { herLookFor } from "./wardrobe.js";
import { registerBackgroundPlans, sideStoryPlanner } from "./background-plans.js";
import { CG_PEOPLE_MAX, childNames } from "../prompts.js";

const Pronouns = z.object({
  subject: z.string().trim().min(1).max(20),
  object: z.string().trim().min(1).max(20),
  possessive: z.string().trim().min(1).max(20),
});
const FriendAge = z.number().int().min(1).max(FRIEND_AGE_MAX).optional();
const FriendBody = z.union([
  z.object({
    source: z.literal("met"),
    key: z.string().min(1).max(200),
    pronouns: Pronouns,
    cardId: z.string().min(1).max(200).nullable().optional(),
    age: FriendAge,
  }),
  z.object({ source: z.literal("card"), cardId: z.string().min(1).max(200), pronouns: Pronouns, age: FriendAge }),
  z.object({
    source: z.literal("new"),
    name: z.string().trim().min(1).max(80),
    pronouns: Pronouns,
    notes: z.string().max(500).optional(),
    age: FriendAge,
  }),
]);

const FriendBibleBody = z.object({ bible: FriendBibleSchema });
const WingmanBody = z.object({ li: z.string().min(1).max(80) });
/** A place: one of Date Night's, a story place by name (`story:<name>`), or "partner-choice" (they choose). */
const HangoutBody = z.object({
  friends: z.array(z.string().min(1).max(80)).min(1).max(5),
  place: z.string().min(1).max(220),
  herLook: z.string().min(1).max(80),
  /** Accepting a friend's invitation to hang out: their message in their thread. */
  invite: z.object({ message: z.string().min(1).max(60) }).optional(),
  /** #2502: what she wants to talk about with them, in the player's words (the planner gives it a place). */
  topic: z.string().trim().max(HANGOUT_TOPIC_MAX).optional(),
  background: z.boolean().optional(),
});
// #2719: a reviewed prompt carries each person's NovelAI caption as a paragraph of its own (S/prompts.ts
// withCaptionLines).
const MementoBody = z.object({
  prompt: z
    .string()
    .max(4000 * (1 + CG_PEOPLE_MAX))
    .optional(),
  negativePrompt: z.string().max(4000).optional(),
});

/** The hangout's place as the planner reads it (see HangoutBody). */
function placeText(place: string, firstFriend: string): string {
  if (place === "partner-choice") return `somewhere ${firstFriend} chooses`;
  if (place.startsWith("story:")) return `at ${place.slice("story:".length).trim()}`;
  if ((DATE_PLACE_IDS as readonly string[]).includes(place))
    return `at a ${place.replace(/-/g, " ")}, as this world has one`;
  throw badRequest("That place is not one you can choose.");
}

export const registerFriendRoutes: RegisterRoutes = (router, deps) => {
  const { store, handle } = deps;
  /**
   * A friend's invitation to hang out, in their thread: still waiting (null), or the hangout it opened already, which a
   * repeated Accept returns rather than plan another. 404 for no such invitation, 409 `conflict` for one answered.
   */
  const invitedHangout = async (runId: string, friend: string, message: string) => {
    const asked = (await readThread(store, runId, friend))?.messages.find(
      (entry) => entry.id === message && entry.who === "li" && entry.invite?.kind === "hangout",
    )?.invite;
    if (!asked) throw notFound("invitation");
    if (asked.status === "accepted" && asked.scene) {
      const open = await readChapter(store, runId, asked.scene);
      if (open?.friendStory?.kind === "hangout") return open;
    }
    if (asked.status !== "pending") throw conflict("That invitation was answered already.");
    return null;
  };
  const mode = (request: Parameters<typeof debugModeOf>[0]) => ({
    debugMode: debugModeOf(request),
    review: reviewModeOf(request),
  });

  const planSideStory = sideStoryPlanner(deps);
  // Their rank story, and their make-up story (S/story/friend-stories.ts): planned once, then read in the reader.
  router.post(
    "/runs/:run/friends/:li/rank",
    handle((request) => {
      const id = liParam(request);
      return planSideStory(request, "rank", id, (runId, options) => openRankStory(deps, runId, id, options));
    }),
  );

  router.post(
    "/runs/:run/friends/:li/mend",
    handle((request) => {
      const id = liParam(request);
      return planSideStory(request, "mend", id, (runId, options) => openMendStory(deps, runId, id, options));
    }),
  );

  // The rank-5 Wingman (S/story/friend-rewards.ts).
  router.post(
    "/runs/:run/friends/:li/wingman",
    handle(async (request) => {
      const { li } = parseBody(WingmanBody, request.body);
      const { runId } = runParam(request);
      return askWingman(deps, runId, liParam(request), li);
    }),
  );

  // Hangout numbers come from the saved list. A legacy synchronous client and a new one must never claim the same key.
  const synchronous = new Set<string>();
  const plans = (deps.hangoutPlans ??= new Map());
  const begin = registerBackgroundPlans(router, deps, "/runs/:run/hangouts/cancel", plans, hangoutPlanLane);
  router.get(
    "/runs/:run/hangouts",
    handle(async (request) => {
      const { runId } = runParam(request);
      // Capture before the reads so a plan completing during them earns one last poll.
      const current = plans.get(runId);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      const hangouts = (await store.listRun("chapter", runId))
        .map((record) => record.data as { key?: unknown })
        .flatMap((data) => (typeof data.key === "string" && data.key.startsWith("story-hangout-") ? [data.key] : []));
      const chapters = (
        await Promise.all(hangouts.map((key) => readChapter(store, runId, key, { listing: true })))
      ).flatMap((chapter) => (chapter ? [chapter] : []));
      // Retry needs the current answer even if the player answered elsewhere or the message left the cached page.
      // Keep the private message id on the server. An already committed Hangout replaces the failure notice.
      const planningStatus = async () => {
        if (!current) return {};
        const { inviteMessage, ...plan } = current;
        if (!inviteMessage) return { plan };
        const friend = current.cast[0]!;
        const thread = await readThread(store, runId, friend).catch(() => undefined);
        if (thread === undefined) return { plan, invitation: "unavailable" };
        const answer = thread?.messages.find((entry) => entry.id === inviteMessage)?.invite;
        if (answer?.status !== "accepted" || !answer.scene)
          return { plan, invitation: answer?.status === "pending" ? "pending" : "closed" };
        const saved = chapters.some(
          (chapter) => chapter.key === answer.scene && chapter.friendStory?.friends[0] === friend,
        );
        if (!saved) return { plan, invitation: "unavailable" };
        if (plans.get(runId) === current) plans.delete(runId);
        return {};
      };
      return {
        ...(await planningStatus()),
        hangouts: chapters
          .sort((a, b) => b.plannedAt.localeCompare(a.plannedAt))
          .map((chapter) => {
            const view = toChapterView(chapter);
            const art = mementoView(runId, chapter.key, chapter.friendStory?.memento?.art);
            return {
              ...view,
              ...(view.friendStory?.memento && art
                ? { friendStory: { ...view.friendStory, memento: { ...view.friendStory.memento, art } } }
                : {}),
              state: run.state.chapters[chapter.key]?.completed ? "done" : "in-progress",
              memento: !!chapter.friendStory?.memento,
            };
          }),
        // Who may come now: her friends whose grievance does not stand.
        free: Object.entries(run.state.friends).flatMap(([id, friend]) => (friendHeld(friend) ? [] : [id])),
      };
    }),
  );

  router.post(
    "/runs/:run/hangouts",
    handle(async (request) => {
      const body = parseBody(HangoutBody, request.body);
      const { runId } = runParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      const previous = plans.get(runId);
      const clearFailure = () => {
        if (previous?.state === "failed" && plans.get(runId) === previous) plans.delete(runId);
      };
      // After a confirmed acceptance, further reads do not depend on retaining the phone message.
      const confirm = async (key: string) => {
        await store
          .updateDoc(runDocTarget("chapter", chapterId(runId, key)), normalizeChapter, (current) => {
            if (!current?.friendStory) throw notFound("hangout");
            const { pendingInvite: _message, ...friendStory } = current.friendStory;
            return { ...current, friendStory };
          })
          // This is cleanup only. If it fails, readChapter still verifies the saved acceptance.
          .catch(() => undefined);
      };
      if (body.invite) {
        if (!run.friends?.some((friend) => friend.id === body.friends[0])) throw notFound("friend");
        const open = await invitedHangout(runId, body.friends[0]!, body.invite.message);
        if (open) {
          if (open.friendStory?.pendingInvite) await confirm(open.key);
          if (previous?.cast[0] === body.friends[0] && previous.inviteMessage === body.invite.message) clearFailure();
          return { chapter: toChapterView(open) };
        }
      }
      // Eligibility gates a new plan. It cannot revoke a Hangout saved before a friend needed space.
      const { company, coming } = hangoutCompany(run, body.friends);
      // #3150
      if (isIntimateCostume(body.herLook) && childNames(coming.map((card) => card.unit)).length) {
        throw badRequest("Pick another look: a child is coming along.");
      }
      const first = run.friends?.find((unit) => unit.id === body.friends[0])?.name ?? "";
      const place = placeText(body.place, first);
      const { debugMode } = mode(request);
      // Her look first, as a date does: a look she cannot wear refuses the hangout before anything is planned. #2509: it
      // dresses her for the hangout only, never at home.
      await herLookFor(deps, runId, body.herLook);
      // #2939: a Cancel before the write that saves it keeps nothing and leaves the invitation waiting; one while it
      // lands answers with the hangout it saved, and accepts the invitation with it.
      const beforeBackgroundSave = async (planned: RunDocuments) => {
        const latest = await readRun(store, runId);
        if (!latest) throw runNotFound();
        if (latest.state.ended) throw locked("This story has ended.");
        if (JSON.stringify(latest.world.content) !== JSON.stringify(planned.world.content))
          throw locked("Content settings changed while the hangout was being planned.");
        hangoutCompany(latest, company);
        if (body.invite && (await invitedHangout(runId, company[0]!, body.invite.message)))
          throw conflict("That invitation was answered already.");
      };
      const start = async (signal?: AbortSignal) => {
        const chapter = await startHangout(
          deps,
          runId,
          {
            friends: company,
            place,
            topic: body.topic,
            herLook: body.herLook,
            pendingInvite: body.background ? body.invite?.message : undefined,
          },
          { debugMode, signal, ...(body.background ? { beforeBackgroundSave } : {}) },
        );
        // A delete clears the slot before sweeping the chapters, even if a create is already landing.
        if (body.background && !plans.has(runId)) {
          await store.removeDoc(chapterId(runId, chapter.key));
          throw runNotFound();
        }
        if (body.invite) {
          const message = body.invite.message;
          const friend = company[0]!;
          let failure: unknown;
          const thread = await settleInvites(deps, runId, friend, "accepted", message, chapter.key).catch(
            (error: unknown) => {
              if (!body.background) throw error;
              // A write can fail after it landed. Keep the chapter if the invitation already points to it.
              failure = error;
              return readThread(store, runId, friend);
            },
          );
          const invite = thread?.messages.find((entry) => entry.id === message)?.invite;
          if (body.background && (invite?.status !== "accepted" || invite.scene !== chapter.key)) {
            // A failed write or a competing decline must leave no extra chapter for a retry.
            await store.removeDoc(chapterId(runId, chapter.key));
            throw failure ?? conflict("That invitation was answered already.");
          }
          if (body.background) await confirm(chapter.key);
        }
        return chapter;
      };
      if (synchronous.has(runId) || plans.get(runId)?.state === "planning")
        throw conflict("A hangout is already being planned.");
      if (body.background) return begin(runId, company, start, { inviteMessage: body.invite?.message });
      synchronous.add(runId);
      try {
        const chapter = await cancellableSave(deps, runId, start);
        clearFailure();
        return { chapter: toChapterView(chapter) };
      } finally {
        synchronous.delete(runId);
      }
    }),
  );

  router.post(
    "/runs/:run/hangouts/:key/memento/prompt",
    handle(async (request) => {
      const edited = parseBody(MementoBody, request.body);
      const key = param(request, "key");
      if (!isChapterKey(key)) throw notFound("hangout");
      return mementoPromptFor(deps, runParam(request).runId, key, edited, debugModeOf(request));
    }),
  );

  router.post(
    "/runs/:run/hangouts/:key/memento",
    handle(async (request) => {
      const edited = parseBody(MementoBody, request.body);
      const key = param(request, "key");
      if (!isChapterKey(key)) throw notFound("hangout");
      return {
        art: await paintMemento(deps, runParam(request).runId, key, { ...edited, debugMode: debugModeOf(request) }),
      };
    }),
  );

  // #2459: End the Story: the finale, then the epilogue (S/story/ending.ts).
  router.post(
    "/runs/:run/ending",
    handle((request) => planSideStory(request, "ending", "", (runId, options) => nextEndingStep(deps, runId, options))),
  );

  // Your cast: a friend's bible, behind the spoiler gate, and the player's edit of it.
  router.get(
    "/runs/:run/friends/:li/bible",
    handle(async (request) => {
      const { runId } = runParam(request);
      const id = liParam(request);
      const spoilers = field(request.query, "spoilers");
      if (spoilers !== "1" && spoilers !== "true") {
        throw badRequest("A bible is a spoiler: ask for it with spoilers=1.");
      }
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      const unit = run.friends?.find((friend) => friend.id === id);
      if (!unit?.friend) throw notFound("friend");
      return { bible: unit.friend };
    }),
  );

  router.post(
    "/runs/:run/friends/:li/bible",
    handle(async (request) => {
      const body = parseBody(FriendBibleBody, request.body);
      const { runId } = runParam(request);
      const id = liParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      if (!run.friends?.some((friend) => friend.id === id)) throw notFound("friend");
      const bible = withCast(body.bible, run.units);
      const unit = await store.updateDoc(runDocTarget("unit", unitId(runId, id)), normalizeUnit, (current) => {
        if (!current.friend) throw notFound("friend");
        // #3150: checked here, against the age as saved: a child friend stays one, and so does an adult.
        if (!friendAgeFits(current.friend.age, bible.age)) {
          throw badRequest(
            isChildAge(current.friend.age)
              ? "A child friend's age stays under 18."
              : "This friend's age stays 18 or older.",
          );
        }
        const problem = friendAgeProblem(bible);
        if (problem) throw badRequest("A child friend's card cannot be The Lovers.");
        // Their look lives on the unit too (the next paint reads it there): a line the edit changed steers it, and one
        // left as it was keeps what the unit has (a look she met them in, an appearance edited in Your cast).
        const { identityLine, outfitLine } = current.friend.look;
        return {
          ...current,
          friend: bible,
          identityLine: bible.look.identityLine === identityLine ? current.identityLine : bible.look.identityLine,
          outfitLine: bible.look.outfitLine === outfitLine ? current.outfitLine : bible.look.outfitLine,
        };
      });
      if (!unit?.friend) throw notFound("friend");
      return { bible: unit.friend };
    }),
  );

  router.get(
    "/runs/:run/friends/met",
    handle(async (request) => {
      const { runId } = runParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      const sides = await store.readDoc(sideCastId(runId), normalizeSideCast);
      const taken = { player: run.player, units: [...run.units, ...(run.friends ?? [])] };
      return {
        met: metPeople(sides?.people ?? {}, taken).map((person) => ({
          key: person.key,
          name: person.name,
          ...(person.cardId ? { cardId: person.cardId } : {}),
        })),
        block: (await mainChapters(store, runId)).some((chapter) => chapter.ending === "finale")
          ? "ending"
          : friendBlock(run.units.length, Object.values(run.state.friends), await currentArc(store, runId)),
      };
    }),
  );

  router.post(
    "/runs/:run/friends",
    handle(async (request) => {
      const body = parseBody(FriendBody, request.body);
      const { runId } = runParam(request);
      const debugMode = debugModeOf(request);
      const friend = await runForeground(runId, () => addFriend(deps, runId, body, { debugMode }));
      return { friend };
    }),
  );
};
