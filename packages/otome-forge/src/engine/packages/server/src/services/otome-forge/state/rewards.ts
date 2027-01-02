// Otome Hearth: Starlight and affection grants
// grant() is the one place Starlight and affection are added, but for a side-with pick's gain (#2046), which lands with
// its pick (S/state/relationship.ts), and a repair's clearing (#2156, payClearing below). Story earnings (a beat, a chapter, and the chapter's love interests) are never
// capped. Activity earnings are capped per local day: Starlight at 300 in all, affection at 150 per
// love interest. #2608: the affection a date pays a love interest is never capped and never counts toward that 150;
// its Starlight is capped, and a hangout's friendship keeps the cap. The day is forgeDayKey(Date.now()) in the
// request's time zone (every route runs inside forgeTimeZoneRoutes), so it ends at the player's own midnight. Choice losses are separate from earnings and never
// refund those caps; the affection level already reached is their floor. #2156: while his grievance with her stands
// (SH/dates.ts heldAgainst) he earns no affection from anything; Starlight is paid as ever.
//
// readBeatToEnd() pays +30 the first time (+50 in a solo main chapter). The last node also pays the chapter's
// Starlight, saves the ledger and, with a Lead, pays the Lead and records `lastLead`. In a main chapter every other love
// interest on the page shares AFFECTION_EARNINGS.others evenly, but for one whose grievance keeps them from earning.
// The Lead earns by how the chapter's climax ended (LEAD_AFFECTION: 150 won, 100 tied or none, 50 lost; the
// caller reads the climax beat's ending). A birthday scene's gift (#2153) pays its affection then too, never capped, as a date's gift does.
// `chapters[key]` records the beat and the completion in the same write, so each lands once. Everything here is pure;
// the read route applies it inside one revision-checked write of `${R}:state`.
// #2156: a main chapter read to its end counts toward the space each grievance he holds waits for, and the repair of a
// grievance he holds pays no Lead affection: its clearing (payClearing) pays GRIEVANCE_CLEARED_AFFECTION once the
// repair has closed the grievance, in the same write. The repair of one she holds pays its Lead as before.
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import type {
  Chapter,
  ChapterKind,
  Grant,
  LiId,
  RunState,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  GRIEVANCE_SPACE_CHAPTERS,
  isSoloMain,
  type ClimaxEnding,
} from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { clearAirOfKey, heldAgainst } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import {
  ACTIVITY_STARLIGHT_DAILY_CAP,
  AFFECTION_EARNINGS,
  GRIEVANCE_CLEARED_AFFECTION,
  LEAD_AFFECTION,
  OUTSIDE_AFFECTION_DAILY_CAP,
  STARLIGHT_EARNINGS,
  isStoryReward,
  splitEvenly,
  type RewardSource,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  FRIEND_CHAPTER_AFFECTION,
  FRIEND_RANK_STARLIGHT,
  friendHeld,
} from "../../../../../client/src/features/otome-forge/shared/friends.js";
import { GIFT_AFFECTION } from "../../../../../client/src/features/otome-forge/shared/shop.js";
import { mainChapterNumber } from "../ids.js";
import { STATE_LIMITS, keepNewest } from "../schemas/state.js";
import { clearFriendGrievance, settleAtFinale, withFriendSpace } from "./friends.js";

export interface GrantRequest {
  source: RewardSource;
  starlight?: number;
  /** The love interest the affection goes to; affection for one the run does not have is not granted. */
  li?: LiId;
  affection?: number;
}

/** What a grant actually added, after the daily caps. */
export interface Granted {
  starlight: number;
  affection: number;
}

const whole = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;

/**
 * Adds Starlight to the wallet and affection points to `li`, within the day's caps for an activity (a date's affection
 * for a love interest has none, #2608). `dayKey` defaults to today in the request's time zone. This earning-only path
 * ignores negative amounts.
 */
export function grant(
  state: RunState,
  request: GrantRequest,
  dayKey: string = forgeDayKey(Date.now()),
): { state: RunState; granted: Granted } {
  const story = isStoryReward(request.source);
  const daily = state.daily.dayKey === dayKey ? state.daily : { dayKey, starlight: 0, affection: {} };
  const li = request.li && state.lis[request.li] ? request.li : null;
  // #2458: one of her friends earns as a love interest does, within the same daily cap, kept in `state.friends`.
  const friend = !li && request.li && state.friends[request.li] ? request.li : null;
  const who = li ?? friend;
  // #2608: a date always pays a love interest's affection, whatever the games have earned today. A
  // hangout pays her friends through the same source and keeps the cap, the only limit on what hangouts pay.
  const uncapped = story || (!!li && request.source === "date");
  const starlight = story
    ? whole(request.starlight)
    : Math.min(whole(request.starlight), Math.max(0, ACTIVITY_STARLIGHT_DAILY_CAP - daily.starlight));
  const earned = who ? (daily.affection[who] ?? 0) : 0;
  const affection =
    !who || (li && heldAgainst(state.lis[li])) || (friend && friendHeld(state.friends[friend]))
      ? 0
      : uncapped
        ? whole(request.affection)
        : Math.min(whole(request.affection), Math.max(0, OUTSIDE_AFFECTION_DAILY_CAP - earned));
  if (!starlight && !affection) return { state, granted: { starlight: 0, affection: 0 } };
  return {
    state: {
      ...state,
      wallet: { ...state.wallet, starlight: state.wallet.starlight + starlight },
      lis:
        li && affection
          ? { ...state.lis, [li]: { ...state.lis[li]!, points: state.lis[li]!.points + affection } }
          : state.lis,
      friends:
        friend && affection
          ? {
              ...state.friends,
              [friend]: { ...state.friends[friend]!, points: state.friends[friend]!.points + affection },
            }
          : state.friends,
      daily: story
        ? state.daily
        : {
            dayKey,
            starlight: daily.starlight + starlight,
            affection:
              who && affection && !uncapped ? { ...daily.affection, [who]: earned + affection } : daily.affection,
          },
    },
    granted: { starlight, affection },
  };
}

/** The chapter fields reading a beat needs. */
export type ReadChapter = Pick<
  Chapter,
  "key" | "kind" | "number" | "lead" | "foil" | "nodes" | "ledger" | "gift" | "grievance" | "friendStory" | "ending"
>;

export interface ReadOutcome {
  state: RunState;
  /** What this read earned (the wire's grants); empty when the beat was read before. */
  grants: Grant[];
  /** True once the chapter's last node has been read (now or before). */
  chapterDone: boolean;
}

/**
 * Completion pay per chapter kind. A repair chapter pays a main one's Starlight (proposal: the plan names no number for
 * it), and the repair of a grievance he holds its clearing in place of the Lead's affection (#2156, payClearing). A
 * Character Story pays only for its beats, and a date pays as an activity from its own route, so neither is
 * here.
 */
const COMPLETION: Partial<Record<ChapterKind, { source: RewardSource; starlight: number }>> = {
  main: { source: "chapter", starlight: STARLIGHT_EARNINGS.chapter },
  repair: { source: "chapter", starlight: STARLIGHT_EARNINGS.chapter },
  route: { source: "route-chapter", starlight: STARLIGHT_EARNINGS.routeChapter },
};
/** The Lead's affection by the chapter's climax ending: a win, a tie or a loss (LEAD_AFFECTION); none pays the tie. */
const LEAD_BY_ENDING: Readonly<Record<ClimaxEnding, number>> = {
  truth: LEAD_AFFECTION.won,
  opened: LEAD_AFFECTION.won,
  standoff: LEAD_AFFECTION.tie,
  almost: LEAD_AFFECTION.tie,
  walkout: LEAD_AFFECTION.lost,
  shut: LEAD_AFFECTION.lost,
};

/**
 * The love interests on the page in main chapter `chapter` beside its Lead who can earn affection, the Foil first. One
 * whose grievance with her stands earns nothing (grant), so the others share without them.
 */
const othersIn = (state: RunState, chapter: ReadChapter): LiId[] =>
  chapter.kind !== "main"
    ? []
    : [...new Set([chapter.foil, ...chapter.nodes.flatMap((node) => node.cast)])].filter(
        (id): id is LiId => !!id && id !== chapter.lead && !!state.lis[id] && !heldAgainst(state.lis[id]),
      );

/** A date's beats are part of the date, which is paid as an activity. The prologue pays its beat, and no affection. */
const PAYS_BEATS: ReadonlySet<ChapterKind> = new Set<ChapterKind>(["prologue", "main", "route", "repair", "story"]);

/**
 * The newest main chapter number the state has finished, or 0 (a conflict planted outside a main chapter); #2673 with
 * `by`, the newest finished by then (a promise's chapter, S/memory/memory.ts, whose summary may run later).
 */
export function latestMain(state: Pick<RunState, "chapters">, by?: string): number {
  let latest = 0;
  for (const [key, progress] of Object.entries(state.chapters)) {
    const number = progress.completed && (!by || progress.completed <= by) ? mainChapterNumber(key) : null;
    if (number && number > latest) latest = number;
  }
  return latest;
}

/** The planner's ledger saved to the state: its lines, its conflicts, and each newly planted kind of angst. */
function saveLedger(state: RunState, chapter: ReadChapter): RunState {
  const { key, ledger } = chapter;
  const number = chapter.number ?? latestMain(state);
  const lis = { ...state.lis };
  const conflicts = [...state.ledgers.conflicts];
  for (const row of ledger.conflict) {
    const index = conflicts.findIndex((entry) => entry.id === row.id);
    const li = lis[row.li];
    if (row.action === "plant" && index < 0 && li) {
      conflicts.push({ id: row.id, li: row.li, type: row.type, status: "open", chapter: number, key });
      lis[row.li] = { ...li, angst: keepNewest([...li.angst, row.type], STATE_LIMITS.list) };
    } else if (row.action === "resolve" && index >= 0) {
      conflicts[index] = { ...conflicts[index]!, status: "resolved" };
    }
  }
  const lines = (rows: ReadonlyArray<{ li: LiId; line: string }>) => rows.map(({ li, line }) => ({ key, li, line }));
  return {
    ...state,
    lis,
    ledgers: {
      ...state.ledgers,
      relationship: keepNewest([...state.ledgers.relationship, ...lines(ledger.relationship)], STATE_LIMITS.ledger),
      conflicts: keepNewest(conflicts, STATE_LIMITS.ledger),
      offscreen: keepNewest([...state.ledgers.offscreen, ...lines(ledger.offscreen)], STATE_LIMITS.ledger),
    },
  };
}

/**
 * #2156: main chapter `key` was read to its end: one more chapter of space for each grievance he holds that still
 * waits for it, but the one that opened in this chapter.
 */
function withSpace(state: RunState, key: string): RunState {
  let lis = state.lis;
  for (const [id, li] of Object.entries(state.lis)) {
    const space = li.rupture?.space;
    if (space === undefined || space >= GRIEVANCE_SPACE_CHAPTERS || !heldAgainst(li)) continue;
    const opened = li.grievances.find((grievance) => grievance.id === li.rupture!.grievanceId)?.opened ?? "";
    if (opened.startsWith(`${key}/`)) continue;
    lis = { ...lis, [id]: { ...li, rupture: { ...li.rupture!, space: space + 1 } } };
  }
  return lis === state.lis ? state : { ...state, lis };
}

/** #2156: the grievance a repair chapter mends when it is his with her (`by: "li"`); one she holds pays as before. */
const hisToClear = (state: RunState, chapter: Pick<Chapter, "kind" | "lead" | "grievance">) =>
  chapter.kind === "repair"
    ? state.lis[chapter.lead]?.grievances.find((item) => item.id === chapter.grievance && item.by === "li")
    : undefined;

/**
 * #2156: what the repair of his grievance with her, completed by this read, pays once that grievance is closed:
 * GRIEVANCE_CLEARED_AFFECTION to him, a story earning, in place of its Lead's affection, and the one earning his
 * grievance never freezes (a save from before #2156 may still owe him another). Run after healRupture in the read's
 * write (S/story/beats.ts finishBeat); a repair whose grievance still stands, or one she holds, pays nothing more.
 */
export function payClearing(
  state: RunState,
  chapter: Pick<Chapter, "key" | "kind" | "lead" | "grievance">,
): { state: RunState; grants: Grant[] } {
  const li = state.lis[chapter.lead];
  const grievance = hisToClear(state, chapter);
  if (!grievance || grievance.status === "open" || grievance.status === "festering") return { state, grants: [] };
  // Only the repair that closed it pays: one closed elsewhere since it was planned (a main chapter's resolve, a date)
  // leaves it closed, and paid nothing here.
  if (grievance.closedBy && grievance.closedBy !== chapter.key) {
    return { state, grants: [] };
  }
  return {
    state: {
      ...state,
      lis: { ...state.lis, [chapter.lead]: { ...li!, points: li!.points + GRIEVANCE_CLEARED_AFFECTION } },
    },
    grants: [{ source: "lead", li: chapter.lead, affection: GRIEVANCE_CLEARED_AFFECTION }],
  };
}

/**
 * The state after beat `i` of `chapter` is read to its end. Only the next unread beat counts (`i ===
 * chapters[key].beatsRead`); any other read changes nothing. `at` stamps the completion; `dayKey` defaults to today in
 * the request's time zone; `climax` is how the chapter's climax node ended, if it has one and it reached an ending.
 */
export function readBeatToEnd(
  state: RunState,
  chapter: ReadChapter,
  i: number,
  {
    at = new Date().toISOString(),
    dayKey = forgeDayKey(Date.now()),
    climax,
  }: { at?: string; dayKey?: string; climax?: ClimaxEnding } = {},
): ReadOutcome {
  const progress = state.chapters[chapter.key] ?? { beatsRead: 0, completed: null, applied: [] };
  if (i !== progress.beatsRead || i >= chapter.nodes.length) {
    return { state, grants: [], chapterDone: progress.completed !== null };
  }
  // A chapter already marked done (a state from an older build) is never paid twice.
  const finishing = i === chapter.nodes.length - 1 && !progress.completed;
  let next: RunState = {
    ...state,
    chapters: {
      ...state.chapters,
      [chapter.key]: { ...progress, beatsRead: i + 1, completed: finishing ? at : progress.completed },
    },
  };
  const grants: Grant[] = [];
  const pay = (wire: Grant["source"], request: GrantRequest) => {
    const result = grant(next, request, dayKey);
    next = result.state;
    if (result.granted.starlight) grants.push({ source: wire, starlight: result.granted.starlight });
    if (result.granted.affection) grants.push({ source: wire, li: request.li, affection: result.granted.affection });
  };

  const solo = isSoloMain(chapter);
  // #2458: a hangout pays as a date does, at its end only.
  if (PAYS_BEATS.has(chapter.kind) && chapter.friendStory?.kind !== "hangout")
    pay("beat", { source: "beat", starlight: solo ? STARLIGHT_EARNINGS.soloBeat : STARLIGHT_EARNINGS.beat });
  if (!finishing) return { state: next, grants, chapterDone: progress.completed !== null };

  // #2153: a birthday scene's gift, paid for in Starlight, so as a story earning it is never capped (as on a date).
  if (chapter.gift) pay("gift", { source: "chapter", li: chapter.lead, affection: GIFT_AFFECTION[chapter.gift] });
  const completion = COMPLETION[chapter.kind];
  if (completion) {
    pay("chapter", { source: completion.source, starlight: completion.starlight });
    // #2156: the repair of his grievance pays its clearing instead (payClearing), after it has closed the grievance.
    if (!solo && !hisToClear(next, chapter)) {
      pay("lead", {
        source: completion.source,
        li: chapter.lead,
        affection: climax ? LEAD_BY_ENDING[climax] : LEAD_AFFECTION.tie,
      });
    }
    const others = solo ? [] : othersIn(next, chapter);
    const shares = splitEvenly(AFFECTION_EARNINGS.others, others.length);
    others.forEach((li, index) => pay("foil", { source: completion.source, li, affection: shares[index] }));
  }
  next = saveLedger(next, chapter);
  if (chapter.kind === "main") next = withSpace(next, chapter.key);
  // #2458: a main chapter counts toward each friend's make-up space; a friend's own story pays as its kind does.
  if (chapter.kind === "main") next = withFriendSpace(next);
  const friendly = chapter.friendStory;
  if (friendly) {
    const [id] = friendly.friends;
    const friend = id ? next.friends[id] : undefined;
    if (friendly.kind === "rank") {
      pay("chapter", { source: "route-chapter", starlight: FRIEND_RANK_STARLIGHT });
    } else if (friendly.kind === "mend" && id) {
      const cleared = clearFriendGrievance(next, id);
      if (cleared) {
        next = cleared.state;
        grants.push({ source: "friend", li: id, affection: cleared.affection });
      }
    } else if (friendly.kind === "clear-air" && id && friend?.asked) {
      next = { ...next, friends: { ...next.friends, [id]: { ...friend, asked: null } } };
    } else if (friendly.kind === "hangout") {
      // A hangout pays a date's Starlight and affection within the day's caps: Starlight once, affection split among
      // those who came (its friendship stays capped where a date's affection is not, #2608).
      pay("chapter", { source: "date", starlight: STARLIGHT_EARNINGS.date });
      const shares = splitEvenly(AFFECTION_EARNINGS.date, friendly.friends.length);
      friendly.friends.forEach((friendId, index) =>
        pay("friend", { source: "date", li: friendId, affection: shares[index] }),
      );
    }
  }
  // #2459: the finale read to its end settles every grievance; the epilogue's ends the story.
  if (chapter.ending === "finale" && !next.finale) next = settleAtFinale(next, chapter.key, at);
  if (chapter.ending === "epilogue" && !next.ended) next = { ...next, ended: { at } };
  // #2303: her accepted invitation to clear the air waits no longer once its scene is read to its end, so he may ask
  // again the next time she is upset with him.
  const clearing = clearAirOfKey(chapter.key);
  const asking = clearing ? next.lis[clearing.li] : undefined;
  if (clearing && asking?.asked) next = { ...next, lis: { ...next.lis, [clearing.li]: { ...asking, asked: null } } };
  const lead = next.lis[chapter.lead];
  if (chapter.kind === "main" && chapter.number && lead) {
    next = { ...next, lis: { ...next.lis, [chapter.lead]: { ...lead, lastLead: chapter.number } } };
  }
  return { state: next, grants, chapterDone: true };
}

/**
 * #2458: her friends who spoke in a main chapter just finished each earn FRIEND_CHAPTER_AFFECTION, as a story earning
 * (never capped). A friend no longer in `state.friends` earns nothing.
 */
export function payFriends(state: RunState, heard: readonly LiId[]): { state: RunState; grants: Grant[] } {
  const friends = { ...state.friends };
  const grants: Grant[] = [];
  for (const id of new Set(heard)) {
    const friend = friends[id];
    // While their grievance with her stands they earn nothing (#2458), as a love interest's grievance holds his.
    if (!friend || friendHeld(friend)) continue;
    friends[id] = { ...friend, points: friend.points + FRIEND_CHAPTER_AFFECTION };
    grants.push({ source: "friend", li: id, affection: FRIEND_CHAPTER_AFFECTION });
  }
  return grants.length ? { state: { ...state, friends }, grants } : { state, grants };
}
