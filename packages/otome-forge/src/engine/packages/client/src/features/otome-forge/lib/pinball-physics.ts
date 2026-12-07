// ──────────────────────────────────────────────
// Otome Hearth: Pinball's table and physics (0.65.0). Pure, stepped at a fixed rate; no model call, nothing painted.
// ──────────────────────────────────────────────
// The table is TABLE.width × TABLE.height units, y down. The plunger lane is on the right; the ball is launched up it,
// rolls round the top arch into the playfield, and the lane's gate closes behind it until the next ball. A ball is
// lost below the flippers.
//
// What scores, times the ball's multiplier (1×, and one more for each set of the three top lanes lit, up to 5×):
//   a heart bumper  100       a slingshot  10       a top lane  300 (all three: the multiplier goes up, and 1,000)
//   a drop target   250 (the bank of three down: 2,500)          a star target  500
//
// stepTable advances one fixed step (STEP seconds): the flippers move toward where their buttons hold them, gravity
// pulls, and the ball bounces off walls, posts, bumpers, slingshots, targets and flippers (a moving flipper hits the
// ball with its own speed). The love interest's balls are played by partnerInput: he flips when the ball comes down
// to a flipper, after a short reaction, and now and then misses, from the game's seed, so his scores vary.
import { mulberry32 } from "./claw-physics";

export const TABLE = { width: 360, height: 640 } as const;
/** One fixed physics step, in seconds. */
export const STEP = 1 / 240;
export const BALL_RADIUS = 8;

const GRAVITY = 700;
const MAX_SPEED = 1400;
const WALL_BOUNCE = 0.45;
const FLIPPER_BOUNCE = 0.3;
const BUMPER_KICK = 260;
const SLING_KICK = 340;
const FLIPPER_LENGTH = 54;
const FLIPPER_RADIUS = 6;
/** Radians: the flipper's rest and raised angles (down-right and up-right for the left one; mirrored on the right). */
const FLIPPER_REST = 0.52;
const FLIPPER_UP = -0.45;
const FLIP_SPEED = 22;
const DROP_SPEED = 14;
/** The plunger's launch speed, from a light pull to a full one. */
export const LAUNCH = { min: 900, max: 1500 } as const;
/** Seconds the plunger takes to pull all the way. */
export const PULL_SECONDS = 1;
const LANE_X = 339;
const LANE_FLOOR = 616;
const DRAIN_Y = TABLE.height + 20;
const MULTIPLIER_MAX = 5;

export const POINTS = {
  bumper: 100,
  sling: 10,
  lane: 300,
  lanes: 1000,
  drop: 250,
  bank: 2500,
  star: 500,
} as const;

export interface Vec {
  x: number;
  y: number;
}

/** A wall, a post or a target edge: a segment with a thickness (a capsule). */
export interface Wall {
  a: Vec;
  b: Vec;
  r: number;
}

export interface Bumper {
  c: Vec;
  r: number;
}

export interface Sling {
  /** The kicking edge, facing the playfield; the other two edges are walls. */
  kick: Wall;
  edges: Wall[];
}

export interface Flipper {
  pivot: Vec;
  /** −1 for the right flipper: its angle is mirrored. */
  side: 1 | -1;
}

const v = (x: number, y: number): Vec => ({ x, y });
const wall = (ax: number, ay: number, bx: number, by: number, r = 2): Wall => ({ a: v(ax, ay), b: v(bx, by), r });
const mirrorX = (x: number) => 332 - x;

/** The top arch, from the left wall round to the right one, as segments of half an ellipse. */
function arch(): Wall[] {
  const walls: Wall[] = [];
  const parts = 18;
  const cx = 180;
  const cy = 120;
  const rx = 172;
  const ry = 108;
  for (let index = 0; index < parts; index += 1) {
    const t0 = Math.PI + (Math.PI * index) / parts;
    const t1 = Math.PI + (Math.PI * (index + 1)) / parts;
    walls.push(wall(cx + rx * Math.cos(t0), cy + ry * Math.sin(t0), cx + rx * Math.cos(t1), cy + ry * Math.sin(t1), 3));
  }
  return walls;
}

function sling(points: [Vec, Vec, Vec]): Sling {
  const [top, bottom, foot] = points;
  return {
    kick: { a: top, b: foot, r: 3 },
    edges: [
      { a: top, b: bottom, r: 3 },
      { a: bottom, b: foot, r: 3 },
    ],
  };
}

/** Everything on the table that never moves. */
export const LAYOUT = {
  walls: [
    ...arch(),
    // The outer walls, down to the flipper guides.
    wall(8, 120, 8, 480, 3),
    wall(352, 120, 352, 640, 3),
    // The plunger lane's inner wall and floor.
    wall(324, 170, 324, 640, 3),
    wall(324, LANE_FLOOR, 352, LANE_FLOOR, 3),
    // The guides that lead down to each flipper.
    wall(8, 480, 96, 548, 3),
    wall(324, 480, mirrorX(96), 548, 3),
  ],
  /** Closes the lane once the ball is in play. */
  gate: wall(324, 170, 352, 140, 3),
  /** The top lanes: their centres, at y LANE_Y, between posts. */
  lanes: [112, 166, 220],
  laneY: 108,
  lanePosts: [85, 139, 193, 247].map((x) => wall(x, 90, x, 126, 3)),
  bumpers: [
    { c: v(118, 205), r: 18 },
    { c: v(214, 205), r: 18 },
    { c: v(166, 268), r: 18 },
  ] satisfies Bumper[],
  slings: [
    // Their bottom edges run beside the flipper guides, so the inlane below them stays open.
    sling([v(50, 400), v(50, 462), v(88, 490)]),
    sling([v(mirrorX(50), 400), v(mirrorX(50), 462), v(mirrorX(88), 490)]),
  ],
  /** The drop targets on the left, top to bottom. */
  drops: [262, 292, 322].map((y) => wall(22, y - 11, 22, y + 11, 4)),
  /** The star target on the right. */
  star: wall(306, 250, 306, 290, 4),
  flippers: [
    { pivot: v(100, 560), side: 1 },
    { pivot: v(232, 560), side: -1 },
  ] satisfies Flipper[],
} as const;

export interface Ball {
  p: Vec;
  v: Vec;
}

export interface TableState {
  ball: Ball;
  /** "lane": waiting in the plunger lane; "play": in the playfield; "drained": lost. */
  mode: "lane" | "play" | "drained";
  /** Each flipper's angle (radians), left then right. */
  angles: [number, number];
  /** Whether each flipper was held last step, so a flip sounds as its stroke up starts. The physics never reads it. */
  held: [boolean, boolean];
  /** The top lanes lit this ball. */
  lit: [boolean, boolean, boolean];
  /** The top lane the ball is passing through now (-1 for none): a passage scores once, on the way in. */
  inLane: number;
  /** The drop targets down. */
  down: [boolean, boolean, boolean];
  /** Seconds until the dropped bank rises again, once all three are down. */
  bankReset: number;
  multiplier: number;
  /** Points this ball. */
  score: number;
  /** Seconds since anything moved the ball much: a ball stuck in play is nudged loose. */
  still: number;
  /** How long ago each bumper, slingshot and target was hit (seconds), for the flash and the hit cool-down. */
  flash: Record<string, number>;
  /** The pull of a launch not yet stepped (0 to 1), for its sound; null otherwise. Nothing in the physics reads it. */
  shot: number | null;
}

export const restBall = (): Ball => ({ p: v(LANE_X, LANE_FLOOR - BALL_RADIUS - 3), v: v(0, 0) });

export function newBall(): TableState {
  return {
    ball: restBall(),
    mode: "lane",
    angles: [FLIPPER_REST, FLIPPER_REST],
    held: [false, false],
    lit: [false, false, false],
    inLane: -1,
    down: [false, false, false],
    bankReset: 0,
    multiplier: 1,
    score: 0,
    still: 0,
    flash: {},
    shot: null,
  };
}

/** What the buttons hold this step. */
export interface TableInput {
  left: boolean;
  right: boolean;
}

/** Something that happened this step, for the sound, the flash and the voice. */
export type TableEvent =
  | { kind: "score"; points: number; what: keyof typeof POINTS }
  | { kind: "multiplier"; multiplier: number }
  | { kind: "drained" }
  /** The plunger let go (hers or his), `pull` from 0 to 1. */
  | { kind: "launch"; pull: number }
  /** A flipper started up: from rest, or turning back up as it fell. A flipper held up makes no more. */
  | { kind: "flip" }
  /** The ball hit a wall, a post, a slingshot's side or a flipper at least BOUNCE_HEARD hard. */
  | { kind: "bounce" };

// ── Geometry ──

function closestOnSegment(p: Vec, a: Vec, b: Vec): { q: Vec; t: number } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const length = abx * abx + aby * aby;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / length)) : 0;
  return { q: v(a.x + abx * t, a.y + aby * t), t };
}

/** The flipper's tip at `angle`. */
export function flipperTip(flipper: Flipper, angle: number): Vec {
  return v(
    flipper.pivot.x + flipper.side * FLIPPER_LENGTH * Math.cos(angle),
    flipper.pivot.y + FLIPPER_LENGTH * Math.sin(angle),
  );
}

/**
 * Pushes the ball out of a capsule it overlaps and bounces it off; `surface` is the obstacle's own speed at the contact
 * (a moving flipper's). Returns the contact's normal and how hard the ball came in, or null when they did not touch.
 */
function collide(
  ball: Ball,
  q: Vec,
  r: number,
  bounce: number,
  surface: Vec = v(0, 0),
): { n: Vec; impact: number } | null {
  const dx = ball.p.x - q.x;
  const dy = ball.p.y - q.y;
  const distance = Math.hypot(dx, dy);
  const reach = BALL_RADIUS + r;
  if (distance >= reach) return null;
  const n = distance > 1e-6 ? v(dx / distance, dy / distance) : v(0, -1);
  ball.p.x = q.x + n.x * reach;
  ball.p.y = q.y + n.y * reach;
  const rx = ball.v.x - surface.x;
  const ry = ball.v.y - surface.y;
  const along = rx * n.x + ry * n.y;
  if (along >= 0) return { n, impact: 0 };
  ball.v.x -= (1 + bounce) * along * n.x;
  ball.v.y -= (1 + bounce) * along * n.y;
  return { n, impact: -along };
}

const collideWall = (ball: Ball, w: Wall, bounce = WALL_BOUNCE) =>
  collide(ball, closestOnSegment(ball.p, w.a, w.b).q, w.r, bounce);

const COOL_DOWN = 0.08;
/** The slowest hit (units a second into the surface) that makes a bounce event: a rolling ball makes none. */
const BOUNCE_HEARD = 260;

/** One fixed step of the table. `next` draws the seeded stream (nudges). */
export function stepTable(table: TableState, input: TableInput, next: () => number): TableEvent[] {
  const events: TableEvent[] = [];
  const ball = table.ball;
  const score = (what: keyof typeof POINTS) => {
    const points = POINTS[what] * table.multiplier;
    table.score += points;
    events.push({ kind: "score", points, what });
  };
  for (const key of Object.keys(table.flash)) table.flash[key]! += STEP;
  const fresh = (key: string) => (table.flash[key] ?? Infinity) > COOL_DOWN;
  const hit = (key: string) => {
    table.flash[key] = 0;
  };
  if (table.shot !== null) {
    events.push({ kind: "launch", pull: table.shot });
    table.shot = null;
  }
  // The hardest plain hit this step (bumpers, slingshots' kicks and targets make their own events).
  let thud = 0;
  const bump = (contact: { impact: number } | null) => {
    if (contact) thud = Math.max(thud, contact.impact);
  };

  // The flippers, and how fast each tip moves (for the hit it gives the ball).
  const tipsBefore = LAYOUT.flippers.map((flipper, index) => flipperTip(flipper, table.angles[index]!));
  [input.left, input.right].forEach((held, index) => {
    const angle = table.angles[index]!;
    if (held && !table.held[index]) events.push({ kind: "flip" });
    table.held[index] = held;
    table.angles[index] = held
      ? Math.max(FLIPPER_UP, angle - FLIP_SPEED * STEP)
      : Math.min(FLIPPER_REST, angle + DROP_SPEED * STEP);
  });

  if (table.bankReset > 0) {
    table.bankReset -= STEP;
    if (table.bankReset <= 0) table.down = [false, false, false];
  }

  if (table.mode !== "play" && table.mode !== "lane") return events;

  ball.v.y += GRAVITY * STEP;
  const speed = Math.hypot(ball.v.x, ball.v.y);
  if (speed > MAX_SPEED) {
    ball.v.x *= MAX_SPEED / speed;
    ball.v.y *= MAX_SPEED / speed;
  }
  ball.p.x += ball.v.x * STEP;
  ball.p.y += ball.v.y * STEP;

  // Out of the lane: the gate closes behind the ball.
  if (table.mode === "lane" && ball.p.x < 318 && ball.p.y < 220) table.mode = "play";

  for (const w of LAYOUT.walls) bump(collideWall(ball, w));
  if (table.mode === "play") bump(collideWall(ball, LAYOUT.gate));
  for (const post of LAYOUT.lanePosts) bump(collideWall(ball, post));

  LAYOUT.bumpers.forEach((bumper, index) => {
    const contact = collide(ball, bumper.c, bumper.r, WALL_BOUNCE);
    if (!contact) return;
    ball.v.x += contact.n.x * BUMPER_KICK;
    ball.v.y += contact.n.y * BUMPER_KICK;
    const key = `bumper${index}`;
    if (fresh(key)) score("bumper");
    hit(key);
  });

  LAYOUT.slings.forEach((sling, index) => {
    for (const edge of sling.edges) bump(collideWall(ball, edge));
    const contact = collideWall(ball, sling.kick);
    if (!contact || contact.impact < 60) return;
    ball.v.x += contact.n.x * SLING_KICK;
    ball.v.y += contact.n.y * SLING_KICK;
    const key = `sling${index}`;
    if (fresh(key)) score("sling");
    hit(key);
  });

  LAYOUT.drops.forEach((target, index) => {
    if (table.down[index]) return;
    if (!collideWall(ball, target)) return;
    table.down[index] = true;
    hit(`drop${index}`);
    score("drop");
    if (table.down.every(Boolean)) {
      score("bank");
      table.bankReset = 1.2;
    }
  });

  if (collideWall(ball, LAYOUT.star)) {
    if (fresh("star")) score("star");
    hit("star");
  }

  // The top lanes: lit as the ball rolls in. A passage scores once, however many steps it takes: the third lane's
  // passage, which resets the set, does not light that lane again on its way out.
  const lane = LAYOUT.lanes.findIndex((x) => Math.abs(ball.p.x - x) <= 14 && Math.abs(ball.p.y - LAYOUT.laneY) <= 6);
  if (lane !== table.inLane) {
    table.inLane = lane;
    if (lane >= 0 && !table.lit[lane]) {
      table.lit[lane] = true;
      hit(`lane${lane}`);
      score("lane");
      if (table.lit.every(Boolean)) {
        score("lanes");
        table.lit = [false, false, false];
        if (table.multiplier < MULTIPLIER_MAX) {
          table.multiplier += 1;
          events.push({ kind: "multiplier", multiplier: table.multiplier });
        }
      }
    }
  }

  LAYOUT.flippers.forEach((flipper, index) => {
    const tip = flipperTip(flipper, table.angles[index]!);
    const { q, t } = closestOnSegment(ball.p, flipper.pivot, tip);
    const before = tipsBefore[index]!;
    // A point t along the flipper moves t times as fast as its tip.
    const surface = v(((tip.x - before.x) / STEP) * t, ((tip.y - before.y) / STEP) * t);
    bump(collide(ball, q, FLIPPER_RADIUS, FLIPPER_BOUNCE, surface));
  });
  if (thud >= BOUNCE_HEARD) events.push({ kind: "bounce" });

  // A ball resting where nothing moves it (not in the lane, not on a raised flipper) is nudged loose.
  const held = (input.left || input.right) && ball.p.y > 500;
  table.still = Math.hypot(ball.v.x, ball.v.y) < 12 && table.mode === "play" && !held ? table.still + STEP : 0;
  if (table.still > 3) {
    table.still = 0;
    ball.v.x += (next() - 0.5) * 240;
    ball.v.y -= 200 + next() * 150;
  }

  if (ball.p.y > DRAIN_Y) {
    table.mode = "drained";
    events.push({ kind: "drained" });
  }
  return events;
}

/** Launches the ball waiting in the lane, `pull` from 0 (a light pull) to 1 (all the way). */
export function launch(table: TableState, pull: number): void {
  if (table.mode !== "lane" || table.ball.p.y < LANE_FLOOR - 40) return;
  const strength = Math.max(0, Math.min(1, pull));
  table.ball.v = v(0, -(LAUNCH.min + (LAUNCH.max - LAUNCH.min) * strength));
  table.shot = strength;
}

// ── His play ──

/** His hands for one ball: when he reacts, how long he holds, and which approaches he misses. */
export interface PartnerHands {
  /** Per flipper: seconds until he flips, while the ball is in reach; null when not reaching yet. */
  wait: [number | null, number | null];
  /** Per flipper: seconds left of the flip he is holding. */
  hold: [number, number];
  /** Per flipper: this approach he lets go by. */
  miss: [boolean, boolean];
  /** Seconds until he pulls the plunger, then how far. */
  launchIn: number;
  pull: number;
}

/** How often he lets a ball go by a flipper (from the seed: he is good, not perfect). */
const MISS_CHANCE = 0.1;

export function newHands(next: () => number): PartnerHands {
  return {
    wait: [null, null],
    hold: [0, 0],
    miss: [false, false],
    launchIn: 0.6 + next() * 0.6,
    pull: 0.55 + next() * 0.45,
  };
}

/** Whether the ball is in reach of flipper `index`: coming down near it. */
function inReach(table: TableState, index: number): boolean {
  const flipper = LAYOUT.flippers[index]!;
  const { p, v: speed } = table.ball;
  const tip = flipperTip(flipper, FLIPPER_REST);
  const [from, to] = flipper.side === 1 ? [flipper.pivot.x - 12, tip.x + 14] : [tip.x - 14, flipper.pivot.x + 12];
  return p.x >= from && p.x <= to && p.y > flipper.pivot.y - 46 && p.y < tip.y + 8 && speed.y > -120;
}

/** His buttons for this step (and his launch), from the ball's place and his hands; `next` draws from the seed. */
export function partnerInput(table: TableState, hands: PartnerHands, next: () => number): TableInput {
  if (table.mode === "lane") {
    hands.launchIn -= STEP;
    if (hands.launchIn <= 0) {
      launch(table, hands.pull);
      hands.launchIn = 1.5;
    }
    return { left: false, right: false };
  }
  const held: boolean[] = [false, false];
  for (const index of [0, 1] as const) {
    if (hands.hold[index] > 0) {
      hands.hold[index] -= STEP;
      held[index] = true;
      continue;
    }
    if (!inReach(table, index)) {
      hands.wait[index] = null;
      continue;
    }
    if (hands.wait[index] === null) {
      // A new approach: his reaction, and whether he lets this one by.
      hands.wait[index] = 0.02 + next() * 0.07;
      hands.miss[index] = next() < MISS_CHANCE;
      continue;
    }
    hands.wait[index]! -= STEP;
    if (hands.wait[index]! <= 0 && !hands.miss[index]) {
      hands.hold[index] = 0.16 + next() * 0.1;
      hands.wait[index] = null;
      held[index] = true;
    }
  }
  return { left: held[0]!, right: held[1]! };
}

/** The seeded stream of one ball (hers or his), so a game's nudges and his play come from its seed. */
export const ballStream = (seed: number, ball: number) => mulberry32((seed ^ Math.imul(ball + 1, 0x85ebca6b)) >>> 0);
