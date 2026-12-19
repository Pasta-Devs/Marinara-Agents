// Otome Hearth: arcs. Each love interest's six stages, what opens the next one, and the
// Confrontation's numbers
// Pure TypeScript shared by both bundles. A love interest starts at stage 1 (Mask). Each later stage is opened by a free
// route chapter, which unlocks at an affection level; the stage itself moves only when that chapter's gate node is
// first read to its end (S/state/stages.ts). An open rupture keeps his route chapters locked until a repair chapter
// is read. Nothing unlocked is ever taken back. A regression pins every number here
// (tests/otome-forge-stages.regression.ts), so a change is always on purpose. `name` is an id: the client labels a
// stage through its own literal map of ui.otomeForge.* keys; `balance` is English prompt text, never localized.
import type { Chapter, LiId } from "./api-types";
import { bondRankOf, levelOf } from "./economy";

/** A pending plan needs a nonempty target. The saved chapter uses an empty lead, as the prologue does. */
export const SOLO_PLAN_TARGET = "solo";
export const isSoloMain = (chapter: Pick<Chapter, "kind" | "lead">) => chapter.kind === "main" && chapter.lead === "";

export const FIRST_STAGE = 1;
export const LAST_STAGE = 6;

export const STAGE_NAMES = ["mask", "crack", "pull", "wound", "reckoning", "bond"] as const;

/** #2155: his side opens once he reaches Wound (stage 4): a moment counts, and Routes offers its side, from then on. */
export const HIS_SIDE_MIN_STAGE = 4;
export type StageName = (typeof STAGE_NAMES)[number];

/** What a route chapter's gate must hold before it may move him to that stage. */
export type GateKind = "gate" | "reveal" | "confrontation" | "finale";

export interface StageRow {
  stage: number;
  name: StageName;
  /** Mask : self, as the scene card tells the narrator. */
  balance: string;
  /** The affection level his route chapter for this stage unlocks at; null for stage 1, where every story starts. */
  unlockLevel: number | null;
  gate: GateKind | null;
}

export const STAGES: readonly StageRow[] = [
  { stage: 1, name: "mask", balance: "Mask 90 / self 10", unlockLevel: null, gate: null },
  { stage: 2, name: "crack", balance: "Mask 75 / self 25", unlockLevel: 3, gate: "gate" },
  { stage: 3, name: "pull", balance: "Mask 60 / self 40", unlockLevel: 5, gate: "gate" },
  // The gate node reveals his stage-4 secret.
  { stage: 4, name: "wound", balance: "The mask breaks", unlockLevel: 7, gate: "reveal" },
  // A Confrontation node, then a big choice before the gate completes.
  { stage: 5, name: "reckoning", balance: "Mask 40 / self 60", unlockLevel: 8, gate: "confrontation" },
  { stage: 6, name: "bond", balance: "Earned, character-consistent change", unlockLevel: 10, gate: "finale" },
];

/** The row for `stage`, clamped into 1–6 (a damaged value reads as the nearest stage). */
export function stageRow(stage: number): StageRow {
  const index = Math.min(LAST_STAGE, Math.max(FIRST_STAGE, Math.trunc(stage) || FIRST_STAGE)) - 1;
  return STAGES[index]!;
}

/** His next route chapter holds him at its unlock level until its last scene. No route remains after the finale. */
export function routeLevelCap(stage: number): number | null {
  const current = stageRow(stage).stage;
  return current < LAST_STAGE ? stageRow(current + 1).unlockLevel : null;
}

/** All earned points count again as soon as the stage advances, up to the next route chapter or bond story. */
export function affectionLevel({ stage, points }: { stage: number; points: number }, played = 0): number {
  const cap = routeLevelCap(stage);
  return cap === null ? bondRankOf(points, true, played) : Math.min(levelOf(points), cap);
}

/** How many nodes a route chapter has (its gate is the last), and a repair chapter (its last resolves the rupture). */
export const ROUTE_NODES_MIN = 4;
export const ROUTE_NODES_MAX = 6;
export const REPAIR_NODES_MIN = 2;
export const REPAIR_NODES_MAX = 3;

/** What blocks his next route chapter besides affection. */
export type RouteBlock = "rupture";

/** His next route chapter: the stage it opens, its key, whether it may start now, and what it still needs. */
export interface RouteNext {
  stage: number;
  key: string;
  unlocked: boolean;
  requires: { level: number };
  blockedBy: RouteBlock | null;
}

/** One love interest's arc on the Story screen (GET /runs/:run/story `routes`); `next` is null at stage 6. */
export interface RouteEntry {
  li: LiId;
  stage: number;
  next: RouteNext | null;
  /** #2156: the protagonist has told him she is upset with him (LiState.upset), at any stage. */
  upset: boolean;
}

/** `route-<li>-<stage>`: the route chapter that opens `stage` for him. */
export const routeChapterKey = (li: LiId, stage: number) => `route-${li}-${stage}`;
/** `repair-<li>-<n>`: his n-th repair chapter. */
export const repairChapterKey = (li: LiId, n: number) => `repair-${li}-${n}`;

/**
 * Where his arc stands: his stage, and the route chapter for the next one, unlocked once his
 * affection level reaches the stage's level and no rupture stands.
 */
export function routeStatus(
  li: LiId,
  liState: { stage: number; points: number; rupture: unknown | null; upset?: unknown | null },
): RouteEntry {
  const stage = stageRow(liState.stage).stage;
  const upset = !!liState.upset;
  if (stage >= LAST_STAGE) return { li, stage, next: null, upset };
  const row = stageRow(stage + 1);
  const level = row.unlockLevel ?? 1;
  const blockedBy: RouteBlock | null = liState.rupture ? "rupture" : null;
  return {
    li,
    stage,
    next: {
      stage: row.stage,
      key: routeChapterKey(li, row.stage),
      unlocked: !blockedBy && levelOf(liState.points) >= level,
      requires: { level },
      blockedBy,
    },
    upset,
  };
}

// His side (#2155): one big moment retold from the love interest's point of view, once per story arc each

/**
 * The big moments a love interest's side may retell (S/story/his-side.ts): a route gate that moved his stage, a climax
 * ending in the truth, a walkout, Opened up or Shut out, and a rift a repair chapter mended.
 */
export const HIS_SIDE_MOMENTS = ["stage", "truth", "walkout", "opened", "shut", "repair"] as const;
export type HisSideMoment = (typeof HIS_SIDE_MOMENTS)[number];

/** `side-<li>-<arc>`: his side for story arc `arc` (0 before the story's first arc). Its chapter spends the arc. */
export const hisSideKey = (li: LiId, arc: number) => `side-${li}-${arc}`;
/** The love interest whose side a chapter key is, or null for any other chapter. */
export const hisSideLiOf = (key: string): LiId | null => /^side-(li-[a-z0-9-]+)-\d+$/u.exec(key)?.[1] ?? null;

/** His side on offer in Routes (GET /runs/:run/story `hisSides`): waiting to be read, or being read. */
export interface HisSideEntry {
  li: LiId;
  arc: number;
  key: string;
  moment: HisSideMoment;
  /** His stage at the moment. */
  stage: number;
  /** The title of the chapter the moment happened in. */
  title: string;
  /** True once its chapter is written and not finished. */
  reading: boolean;
}

// The Confrontation (a story node): three rounds of Press, Hold, Yield or Reveal

export const STANCES = ["press", "hold", "yield", "reveal"] as const;
export type Stance = (typeof STANCES)[number];

export const CONFRONTATION_ENDINGS = ["truth", "walkout", "standoff"] as const;
export type ConfrontationEnding = (typeof CONFRONTATION_ENDINGS)[number];

export const CONFRONTATION_ROUNDS = 3;
/**
 * His composure (never shown): it starts at 2, each picked option moves it by its own −1, 0 or +1, and it stays within
 * 0–4. After the last round, 0 is the truth (his guard is down), 4 is a walkout, and anything between is a standoff.
 */
export const COMPOSURE_START = 2;
export const COMPOSURE_MIN = 0;
export const COMPOSURE_MAX = 4;

/** His composure after these moves, clamped at every step. */
export function composureAfter(moves: readonly number[]): number {
  return moves.reduce(
    (composure, move) => Math.min(COMPOSURE_MAX, Math.max(COMPOSURE_MIN, composure + Math.sign(Number(move) || 0))),
    COMPOSURE_START,
  );
}

export function endingFor(composure: number): ConfrontationEnding {
  return composure <= COMPOSURE_MIN ? "truth" : composure >= COMPOSURE_MAX ? "walkout" : "standoff";
}

/**
 * A walkout opens a rupture instead of a major grievance when trust is at or below this. #2156: so does a scene's
 * rupture only when his trust after that pick is at or below it (S/state/relationship.ts), at most once a story arc.
 */
export const WALKOUT_RUPTURE_TRUST = -2;
/** #2156: the main chapters read to the end, after his grievance began, before his repair opens. */
export const GRIEVANCE_SPACE_CHAPTERS = 2;

// The Closer (#1938, a story node): the warm climax, three rounds of Reassure, Tease, Mirror or Ask

export const CLOSER_MOVES = ["reassure", "tease", "mirror", "ask"] as const;
export type CloserMove = (typeof CLOSER_MOVES)[number];

export const CLOSER_ENDINGS = ["opened", "almost", "shut"] as const;
export type CloserEnding = (typeof CLOSER_ENDINGS)[number];

/**
 * Their guard (never shown) runs on the composure line above: from 2, each picked answer's −1, 0 or +1, within 0–4.
 * After the last round, 0 is Opened up, 4 is Shut out (the bad ending), and anything between is Almost.
 */
export function closerEndingFor(guard: number): CloserEnding {
  return guard <= COMPOSURE_MIN ? "opened" : guard >= COMPOSURE_MAX ? "shut" : "almost";
}

/** A main chapter's one climax node: a Confrontation or a Closer. Route chapters keep Confrontations. */
export const CLIMAX_KINDS = ["confrontation", "closer"] as const;
export type ClimaxKind = (typeof CLIMAX_KINDS)[number];
export type ClimaxMove = Stance | CloserMove;
export type ClimaxEnding = ConfrontationEnding | CloserEnding;

/** Each climax's moves in the order the reader offers them, and its endings. */
export const CLIMAX_MOVES: Readonly<Record<ClimaxKind, readonly ClimaxMove[]>> = {
  confrontation: STANCES,
  closer: CLOSER_MOVES,
};
export const CLIMAX_ENDINGS: Readonly<Record<ClimaxKind, readonly ClimaxEnding[]>> = {
  confrontation: CONFRONTATION_ENDINGS,
  closer: CLOSER_ENDINGS,
};
/** Every move of either climax (the stance route's body). */
export const ALL_CLIMAX_MOVES = [...STANCES, ...CLOSER_MOVES] as const;

/** A stored game's climax: a game stored before the Closer has no `kind` and is a Confrontation. */
export const climaxOf = (game: { kind?: "closer" }): ClimaxKind => game.kind ?? "confrontation";

/**
 * #2146: the option a chapter's closing decision (its one big choice, after which nothing is written) saves when the
 * player answers it in their own words instead (S/story/beats.ts chooseOption), and how long those words may be (the
 * kit's cap on a selection).
 */
export const OWN_OPTION = "own";
export const OWN_ANSWER_MAX = 280;

/**
 * The arc's riddle (S/story/chapters.ts riddleChapter): a big choice with no offered options, answered in one word
 * through Write your own…, its id, and how long that word and the question may be.
 */
export const RIDDLE_CHOICE = "riddle";
export const RIDDLE_ANSWER_MAX = 40;

/** #2924: how long a line of a scene may be, as the scene writer's are (S/story/beats.ts) and Edit lines saves one. */
export const LINE_TEXT_MAX = 4000;
export const RIDDLE_QUESTION_MAX = 200;

/**
 * #2503: a main chapter's plan may ask the player this many questions about the protagonist (Chapter.questions), each
 * this long at most, answered in at most QUESTION_ANSWER_MAX characters before its first scene is written.
 */
export const QUESTIONS_MAX = 2;
export const QUESTION_MAX = 300;
export const QUESTION_ANSWER_MAX = 1000;
