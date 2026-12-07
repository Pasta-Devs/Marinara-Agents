// ──────────────────────────────────────────────
// Otome Hearth: Pinball (0.65.0), played on a date with the love interest picked in Games, taking turns: her ball,
// then his, three each, and the higher total wins. A game makes no model call: the table is C/lib/pinball-physics.ts,
// and his balls are played by its partnerInput from the game's seed. The table is drawn in Otome Hearth's own look;
// with an image connection the player may paint a backdrop in the story's look (POST .../pinball/table, one image, a
// tap only: Paint the table, Try again, Repaint), which the table is drawn over.
// ──────────────────────────────────────────────
// Play: the flippers answer the left and right halves of the table, the buttons below it and the keys (Left: ←, Z,
// A; Right: →, M, L, /); Launch is held and let go (or Space, ↓, Enter), and the longer the pull the harder the shot.
// During his ball Speed up runs his turn at three times the pace. Reduced motion changes nothing here: the table only
// moves as the ball does.
//
// Sound (0.66.0): every launch, flip, bounce, hit and drain plays one of the Engine's own sounds (SOUNDS, through
// hooks/use-game-feedback.ts, as the Claw Machine's do), his balls' too, each at most once every SOUND_GAP_MS; the
// game's end plays its own. His lines: his own pack's Pinball lines, else the catalog's (LINES), in a bubble over the top
// of the table (out of the flow, so showing one moves nothing) and in his voice, gated as the Claw Machine's are; his
// win, lose or draw line on the end screen. The
// Sound toggle silences both; Vibration buzzes her ball's hits.
//
// POST /runs/:run/pinball/finish {li, round, me, partner} pays the game once: the round id is made when the game
// starts, so Try again after a lost answer sends the same game and is never paid twice. Her score decides the
// Starlight (SH/pinball.ts pinballStarlight); the best scores are everyone's (GET /play `pinball.best`), shown here as
// High scores and known to every love interest in Messages.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  FastForward,
  Paintbrush,
  RotateCcw,
  Sparkles,
  Star,
  Trophy,
  Vibrate,
  VibrateOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useOtomeApi } from "../../api";
import { Avatar } from "../../components/Avatar";
import { canVibrate, useGameFeedback, type GameFeedback } from "../../hooks/use-game-feedback";
import { imagesOn, useItemActions, type PaintTarget } from "../../hooks/use-items";
import { runPath } from "../../hooks/use-reader";
import { patchRun, runQueryKey } from "../../hooks/use-run";
import { accentOf } from "../../lib/accent";
import { tapLineRef } from "../../lib/audio";
import {
  BALL_RADIUS,
  LAYOUT,
  PULL_SECONDS,
  STEP,
  TABLE,
  ballStream,
  flipperTip,
  launch,
  newBall,
  newHands,
  partnerInput,
  stepTable,
  type PartnerHands,
  type TableEvent,
  type TableInput,
  type TableState,
  type Wall,
} from "../../lib/pinball-physics";
import { pickLine } from "../../lib/tap-mood";
import type { LinesView, Paint, PinballLines, RunLiView, RunView } from "../../shared/api-types";
import { AFFECTION_EARNINGS, STARLIGHT_EARNINGS } from "../../shared/economy";
import type { PinballLineKind } from "../../shared/home";
import {
  PINBALL_BALLS,
  PINBALL_SCORE_BONUS_MAX,
  PINBALL_SCORE_STEP,
  pinballPlayed,
  pinballResult,
  type PinballBest,
  type PinballFinishInput,
  type PinballFinishResult,
} from "../../shared/pinball";
import { PALETTE } from "../../theme/tokens";
import { PaintReviewDialog } from "../wish/TenPullGrid";
import { useLineVoice } from "../home/NoteCard";
import { coldPool, finishOnce, newRoundId, newSeed, usable } from "./ClawMachine";
import { playQueryKey, usePlay, type ActivityScreenProps } from "./DatesHub";

type Who = "me" | "partner";
/** The balls in play order: hers, then his, PINBALL_BALLS each. */
const TURNS: ReadonlyArray<{ who: Who; ball: number }> = Array.from({ length: PINBALL_BALLS * 2 }, (_, index) => ({
  who: index % 2 ? "partner" : "me",
  ball: Math.floor(index / 2) + 1,
}));
/** The pause between balls, with whose turn it is on the table. */
const TURN_PAUSE_S = 1.1;
/** A frame's time is capped, so a page left in the background does not run the table on. */
const FRAME_MAX_S = 0.05;
const FAST = 3;
const TABLE_ID = "pinball-table";

const LEFT_KEYS = new Set(["ArrowLeft", "KeyZ", "KeyA", "ShiftLeft"]);
const RIGHT_KEYS = new Set(["ArrowRight", "KeyM", "KeyL", "Slash", "ShiftRight"]);
const LAUNCH_KEYS = new Set(["Space", "ArrowDown", "Enter", "NumpadEnter"]);
/** The keys a focused Sound or Vibration toggle keeps, to press it with. */
const PRESS_KEYS = new Set(["Space", "Enter", "NumpadEnter"]);
const CONTROLS =
  "button, a[href], input, select, textarea, summary, [role='button'], [contenteditable]:not([contenteditable='false'])";

const formatScore = (score: number, locale: string) => score.toLocaleString(locale);

// ── Sound, buzz and his lines ──

/** Each sound's Engine tag (`sfx:<folder>:<file>`): the Engine's library has no pinball set, so these are its nearest. */
const SOUNDS = {
  /** The plunger let go; a pull of SHOT_PULL or more adds `shot`, the rush of the ball. */
  launch: "sfx:ui:latch",
  shot: "sfx:combat:sword-swing-2",
  flip: "sfx:exploration:footstep-3",
  bounce: "sfx:ui:book-close",
  bumper: "sfx:combat:metal-ring",
  sling: "sfx:exploration:chop",
  /** A drop target or the star. */
  target: "sfx:ui:menu-select",
  lane: "sfx:ui:menu-confirm",
  /** All three lanes lit (the multiplier goes up) or the bank of drop targets down. */
  award: "sfx:ui:notification",
  drain: "sfx:ui:menu-cancel",
  win: "sfx:ui:coin-pickup",
  lose: "sfx:exploration:door-close",
  draw: "sfx:ui:page-turn",
} as const;
type Sound = keyof typeof SOUNDS;
const SHOT_PULL = 0.6;
const SCORE_SOUNDS: Record<Extract<TableEvent, { kind: "score" }>["what"], Sound> = {
  bumper: "bumper",
  sling: "sling",
  lane: "lane",
  lanes: "award",
  drop: "target",
  bank: "award",
  star: "target",
};
/** Her ball's buzz (his never buzzes); the frequent sounds, flips and bounces, have none. */
const BUZZ: Partial<Record<Sound, number | number[]>> = {
  launch: 14,
  bumper: 12,
  sling: 10,
  award: [20, 40, 30],
  drain: 40,
  win: [30, 50, 60],
};
/** Each sound plays at most this often (ms): a ball rattling round the arch, or his ball sped up, never drones. */
const SOUND_GAP_MS = 70;

function soundsOf(event: TableEvent): Sound[] {
  switch (event.kind) {
    case "launch":
      return event.pull >= SHOT_PULL ? ["launch", "shot"] : ["launch"];
    case "flip":
      return ["flip"];
    case "bounce":
      return ["bounce"];
    case "drained":
      return ["drain"];
    case "score":
      return [SCORE_SOUNDS[event.what]];
    case "multiplier":
      // Its lanes' award sounds for it.
      return [];
  }
}

// His lines: start as the game begins; after her ball, good (GOOD_BALL or more) or turn (his ball next); after his,
// proud (GOOD_BALL or more) or oops (under POOR_BALL), and nothing between; cheer once a ball of hers, as her multiplier
// goes up or her bank of targets goes down; win, lose or draw on the end screen. During a rupture, one of Home's cold
// lines as the game begins and nothing else. His own pack's Pinball lines (GET /play `lines.pinball`, written ahead with
// his fixed pack, or for an older pack in the background as Kitty Cards' are) when he has them; until then these, the
// catalog's, written for anyone (no pronouns, no question that waits for an answer). Literal keys, so the locale
// validator sees them.
const LINES: Record<PinballLineKind, readonly string[]> = {
  start: ["ui.otomeForge.fallback.pinballStart1", "ui.otomeForge.fallback.pinballStart2"],
  turn: ["ui.otomeForge.fallback.pinballTurn1", "ui.otomeForge.fallback.pinballTurn2"],
  cheer: ["ui.otomeForge.fallback.pinballCheer1", "ui.otomeForge.fallback.pinballCheer2"],
  good: [
    "ui.otomeForge.fallback.pinballGood1",
    "ui.otomeForge.fallback.pinballGood2",
    "ui.otomeForge.fallback.pinballGood3",
  ],
  proud: ["ui.otomeForge.fallback.pinballProud1", "ui.otomeForge.fallback.pinballProud2"],
  oops: ["ui.otomeForge.fallback.pinballOops1", "ui.otomeForge.fallback.pinballOops2"],
  win: [
    "ui.otomeForge.fallback.pinballWin1",
    "ui.otomeForge.fallback.pinballWin2",
    "ui.otomeForge.fallback.pinballWin3",
  ],
  lose: [
    "ui.otomeForge.fallback.pinballLose1",
    "ui.otomeForge.fallback.pinballLose2",
    "ui.otomeForge.fallback.pinballLose3",
  ],
  draw: ["ui.otomeForge.fallback.pinballDraw1", "ui.otomeForge.fallback.pinballDraw2"],
};
type LineKind = PinballLineKind;

/** His pool for `kind`: his own pack's Pinball lines, else the catalog's. */
function linePool(t: (key: string) => string, own: PinballLines | undefined, kind: LineKind): string[] {
  const mine = usable(own?.[kind]);
  return mine.length ? mine : LINES[kind].map((key) => t(key));
}
/** About his best three balls in ten, and his worst one in six (partnerInput's play over many seeds). */
const GOOD_BALL = 6000;
const POOR_BALL = 1000;
const BUBBLE_MS = 3000;

// ── Drawing ──

type Ctx = CanvasRenderingContext2D;

function heart(ctx: Ctx, x: number, y: number, size: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.35);
  ctx.bezierCurveTo(x - size, y - size * 0.35, x - size * 0.45, y - size, x, y - size * 0.45);
  ctx.bezierCurveTo(x + size * 0.45, y - size, x + size, y - size * 0.35, x, y + size * 0.35);
  ctx.closePath();
}

function star(ctx: Ctx, x: number, y: number, outer: number) {
  ctx.beginPath();
  for (let index = 0; index < 10; index += 1) {
    const radius = index % 2 ? outer * 0.45 : outer;
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    ctx.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
  }
  ctx.closePath();
}

function segment(ctx: Ctx, w: Wall, width = w.r * 2) {
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(w.a.x, w.a.y);
  ctx.lineTo(w.b.x, w.b.y);
  ctx.stroke();
}

/** How bright a part is from how long ago it was hit (1 right after, 0 after a fifth of a second). */
const glow = (table: TableState, key: string) => Math.max(0, 1 - (table.flash[key] ?? Infinity) / 0.2);

interface DrawOptions {
  /** The flippers' colour: hers (the look's rose) or his accent. */
  flipper: string;
  backdrop: HTMLImageElement | null;
  /** How far the plunger is pulled, 0 to 1. */
  pull: number;
}

function drawTable(ctx: Ctx, table: TableState, { flipper, backdrop, pull }: DrawOptions) {
  const { width, height } = TABLE;
  // The playfield: the painted backdrop under a veil, or the night of the look.
  if (backdrop?.complete && backdrop.naturalWidth) {
    const scale = Math.max(width / backdrop.naturalWidth, height / backdrop.naturalHeight);
    const w = backdrop.naturalWidth * scale;
    const h = backdrop.naturalHeight * scale;
    ctx.drawImage(backdrop, (width - w) / 2, (height - h) / 2, w, h);
    ctx.fillStyle = "rgb(21 18 43 / 0.42)";
    ctx.fillRect(0, 0, width, height);
  } else {
    const night = ctx.createLinearGradient(0, 0, 0, height);
    night.addColorStop(0, "#2a2152");
    night.addColorStop(0.55, PALETTE.midnight);
    night.addColorStop(1, "#0f0c22");
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, width, height);
    const rose = ctx.createRadialGradient(166, 60, 10, 166, 60, 260);
    rose.addColorStop(0, "rgb(231 166 184 / 0.32)");
    rose.addColorStop(1, "rgb(231 166 184 / 0)");
    ctx.fillStyle = rose;
    ctx.fillRect(0, 0, width, height);
    const gold = ctx.createRadialGradient(166, 600, 10, 166, 600, 240);
    gold.addColorStop(0, "rgb(230 201 138 / 0.16)");
    gold.addColorStop(1, "rgb(230 201 138 / 0)");
    ctx.fillStyle = gold;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Walls, the lane posts and (once the ball is in play) the gate.
  ctx.shadowColor = "rgb(230 201 138 / 0.55)";
  ctx.shadowBlur = 8;
  ctx.strokeStyle = "rgb(247 241 236 / 0.88)";
  for (const w of LAYOUT.walls) segment(ctx, w, 4);
  if (table.mode === "play") segment(ctx, LAYOUT.gate, 4);
  ctx.strokeStyle = PALETTE.champagne;
  for (const post of LAYOUT.lanePosts) segment(ctx, post, 5);
  ctx.shadowBlur = 0;

  // The top lanes' lights.
  LAYOUT.lanes.forEach((x, index) => {
    const lit = table.lit[index];
    ctx.beginPath();
    ctx.arc(x, LAYOUT.laneY, 6, 0, Math.PI * 2);
    ctx.fillStyle = lit ? PALETTE.champagne : "rgb(247 241 236 / 0.12)";
    ctx.shadowColor = PALETTE.champagne;
    ctx.shadowBlur = lit ? 12 : 0;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgb(247 241 236 / 0.6)";
    ctx.stroke();
  });

  // The heart bumpers.
  LAYOUT.bumpers.forEach((bumper, index) => {
    const lit = glow(table, `bumper${index}`);
    const r = bumper.r * (1 + 0.1 * lit);
    const fill = ctx.createRadialGradient(bumper.c.x - 5, bumper.c.y - 6, 2, bumper.c.x, bumper.c.y, r);
    fill.addColorStop(0, lit ? "#fff3f6" : "#f6cbd7");
    fill.addColorStop(1, PALETTE.rose);
    ctx.shadowColor = PALETTE.rose;
    ctx.shadowBlur = 10 + 14 * lit;
    ctx.beginPath();
    ctx.arc(bumper.c.x, bumper.c.y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.champagne;
    ctx.stroke();
    heart(ctx, bumper.c.x, bumper.c.y + 1, r * 0.5);
    ctx.fillStyle = PALETTE.pearl;
    ctx.fill();
  });

  // The slingshots: a rose triangle with a gold kicking edge.
  LAYOUT.slings.forEach((sling, index) => {
    const lit = glow(table, `sling${index}`);
    ctx.beginPath();
    ctx.moveTo(sling.kick.a.x, sling.kick.a.y);
    ctx.lineTo(sling.edges[0]!.b.x, sling.edges[0]!.b.y);
    ctx.lineTo(sling.kick.b.x, sling.kick.b.y);
    ctx.closePath();
    ctx.fillStyle = `rgb(231 166 184 / ${0.3 + 0.4 * lit})`;
    ctx.fill();
    ctx.strokeStyle = "rgb(247 241 236 / 0.7)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = PALETTE.champagne;
    ctx.shadowColor = PALETTE.champagne;
    ctx.shadowBlur = 6 + 12 * lit;
    segment(ctx, sling.kick, 5);
    ctx.shadowBlur = 0;
  });

  // The drop targets (faint once down) and the star target.
  LAYOUT.drops.forEach((target, index) => {
    ctx.strokeStyle = table.down[index] ? "rgb(247 241 236 / 0.18)" : PALETTE.champagne;
    ctx.shadowColor = PALETTE.champagne;
    ctx.shadowBlur = table.down[index] ? 0 : 6 + 10 * glow(table, `drop${index}`);
    segment(ctx, target, 8);
    ctx.shadowBlur = 0;
  });
  const starLit = glow(table, "star");
  ctx.strokeStyle = PALETTE.rose;
  ctx.shadowColor = PALETTE.rose;
  ctx.shadowBlur = 6 + 12 * starLit;
  segment(ctx, LAYOUT.star, 8);
  ctx.shadowBlur = 0;
  star(ctx, LAYOUT.star.a.x - 16, (LAYOUT.star.a.y + LAYOUT.star.b.y) / 2, 9 + 3 * starLit);
  ctx.fillStyle = PALETTE.champagne;
  ctx.fill();

  // The multiplier, under the bumpers.
  if (table.multiplier > 1) {
    ctx.font = "800 26px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgb(230 201 138 / 0.85)";
    ctx.fillText(`×${table.multiplier}`, 166, 350);
  }

  // The plunger, pulled down as it is held.
  const plungerTop = 618 + pull * 16;
  ctx.fillStyle = "rgb(247 241 236 / 0.85)";
  ctx.fillRect(331, plungerTop, 16, 6);
  ctx.strokeStyle = PALETTE.champagne;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let y = plungerTop + 8; y < 638; y += 4) {
    ctx.moveTo(332, y);
    ctx.lineTo(346, y + 2);
  }
  ctx.stroke();

  // The flippers: pearl, edged in whose turn it is.
  LAYOUT.flippers.forEach((each, index) => {
    const tip = flipperTip(each, table.angles[index]!);
    ctx.beginPath();
    ctx.moveTo(each.pivot.x, each.pivot.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.strokeStyle = flipper;
    ctx.shadowColor = flipper;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = PALETTE.pearl;
    ctx.lineWidth = 8;
    ctx.stroke();
  });

  // The ball.
  const { p } = table.ball;
  const ball = ctx.createRadialGradient(p.x - 3, p.y - 3, 1, p.x, p.y, BALL_RADIUS);
  ball.addColorStop(0, "#ffffff");
  ball.addColorStop(1, "#c9c0d8");
  ctx.shadowColor = "rgb(0 0 0 / 0.45)";
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.arc(p.x, p.y, BALL_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = ball;
  ctx.fill();
  ctx.shadowBlur = 0;
}

// ── The table in play ──

interface TableProps {
  li: RunLiView;
  accent: string;
  seed: number;
  /** The painted backdrop's url, or null for the look's own. */
  backdrop: string | null;
  /** His cold lines, said during a rupture, and his own Pinball lines when he has them (GET /play's). */
  lines: (Pick<LinesView, "cold"> & { pinball?: PinballLines }) | null;
  rupture: boolean;
  sound: boolean;
  vibrate: boolean;
  onSound: (on: boolean) => void;
  onVibrate: (on: boolean) => void;
  feedback: GameFeedback;
  onDone: (me: number, partner: number) => void;
}

/** Everything the frame loop changes, kept out of React state so a frame never re-renders the page. */
interface Game {
  turn: number;
  table: TableState;
  next: () => number;
  hands: PartnerHands;
  totals: Record<Who, number>;
  /** Seconds left of the pause before the next ball; 0 while one is in play. */
  pause: number;
  /** Her buttons, held now. */
  input: TableInput;
  /** When she began to pull the plunger (performance.now()), or null. */
  pullFrom: number | null;
  fast: boolean;
  over: boolean;
  /** He has cheered this ball of hers. */
  cheered: boolean;
}

/** What the page shows around the table, taken from the game once a frame and set only when it changed. */
interface Hud {
  turn: number;
  me: number;
  partner: number;
  multiplier: number;
  /** The ball waits in the lane: hers to launch, or his. */
  inLane: boolean;
  paused: boolean;
}

function newGame(seed: number): Game {
  const next = ballStream(seed, 0);
  return {
    turn: 0,
    table: newBall(),
    next,
    hands: newHands(next),
    totals: { me: 0, partner: 0 },
    pause: TURN_PAUSE_S,
    input: { left: false, right: false },
    pullFrom: null,
    fast: false,
    over: false,
    cheered: false,
  };
}

const hudOf = (game: Game): Hud => {
  const who = TURNS[Math.min(game.turn, TURNS.length - 1)]!.who;
  const live = game.over ? 0 : game.table.score;
  return {
    turn: game.turn,
    me: game.totals.me + (who === "me" ? live : 0),
    partner: game.totals.partner + (who === "partner" ? live : 0),
    multiplier: game.table.multiplier,
    inLane: game.table.mode === "lane",
    paused: game.pause > 0,
  };
};

/** The game while it is her ball on the table, else null: her hands move nothing else. */
const herGame = (game: Game) => (!game.over && game.pause === 0 && TURNS[game.turn]!.who === "me" ? game : null);

const sameHud = (a: Hud, b: Hud) =>
  a.turn === b.turn &&
  a.me === b.me &&
  a.partner === b.partner &&
  a.multiplier === b.multiplier &&
  a.inLane === b.inLane &&
  a.paused === b.paused;

function PinballTable({
  li,
  accent,
  seed,
  backdrop,
  lines,
  rupture,
  sound,
  vibrate,
  onSound,
  onVibrate,
  feedback,
  onDone,
}: TableProps) {
  const { t, i18n } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(newGame(seed));
  const [hud, setHud] = useState<Hud>(() => hudOf(game.current));
  const [fast, setFast] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [bubble, setBubble] = useState<{ id: number; text: string } | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  // His lines in his voice while Sound is on and Settings → Audio voices him; the next line cuts one short.
  const voice = useLineVoice();
  const voiceRef = useRef({ voice, sound });
  voiceRef.current = { voice, sound };
  useEffect(() => {
    if (!sound) voiceRef.current.voice.stop();
  }, [sound]);
  const lineId = useRef(0);
  const lastLine = useRef<string | null>(null);
  /** Shows `line` in his bubble and voices it under `ref`; returns it as the live region says it. */
  const show = (line: string, ref: string) => {
    lastLine.current = line;
    lineId.current += 1;
    setBubble({ id: lineId.current, text: line });
    const spoken = { speaker: li.name, text: line };
    const { voice: lineVoice, sound: audible } = voiceRef.current;
    if (audible && lineVoice.can(spoken)) lineVoice.play(ref, spoken);
    return t("ui.otomeForge.claw.said", { name: li.name, line });
  };
  /** His line of `kind` ("" with none, and during a rupture). */
  const say = (kind: LineKind) => {
    if (rupture) return "";
    const line = pickLine(linePool(t, lines?.pinball, kind), lastLine.current);
    return line ? show(line, tapLineRef(li.id, line, "pinball")) : "";
  };
  /** The game's first line: his start line, or during a rupture one of Home's cold lines, under Home's own clip. */
  const opening = () => {
    if (!rupture) return say("start");
    const cold = pickLine(coldPool(t, lines), null);
    return cold ? show(cold, tapLineRef(li.id, cold, "tap")) : "";
  };
  const heard = useRef(new Map<Sound, number>());
  /** Plays `name`, at most once every SOUND_GAP_MS, with its buzz on her ball. */
  const cue = (name: Sound, hers: boolean) => {
    const now = performance.now();
    if (now - (heard.current.get(name) ?? -Infinity) < SOUND_GAP_MS) return;
    heard.current.set(name, now);
    feedback.play(SOUNDS[name]);
    const buzz = BUZZ[name];
    if (hers && buzz) feedback.buzz(buzz);
  };
  // The frame loop is made once per game, so it reaches these through a ref.
  const act = useRef({ say, opening, cue });
  act.current = { say, opening, cue };
  const opened = useRef(false);

  // His line fades on its own.
  useEffect(() => {
    if (!bubble) return;
    const id = bubble.id;
    const timer = setTimeout(() => setBubble((shown) => (shown?.id === id ? null : shown)), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [bubble]);
  const image = useMemo(() => {
    if (!backdrop) return null;
    const picture = new Image();
    picture.decoding = "async";
    picture.src = backdrop;
    return picture;
  }, [backdrop]);

  const current = TURNS[Math.min(hud.turn, TURNS.length - 1)]!;
  const herTurn = current.who === "me" && !hud.paused;

  // The frame loop: fixed steps for the time that passed, then a draw.
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let carry = 0;
    let shown = hudOf(game.current);
    const turnText = (turn: number) =>
      TURNS[turn]?.who === "me"
        ? t("ui.otomeForge.pinball.yourTurn")
        : TURNS[turn]
          ? t("ui.otomeForge.pinball.theirTurn", { name: li.name })
          : "";
    if (!opened.current) {
      opened.current = true;
      setAnnounce([act.current.opening(), turnText(0)].filter(Boolean).join(" "));
    }
    const endBall = (g: Game) => {
      const who = TURNS[g.turn]!.who;
      const points = g.table.score;
      g.totals[who] += points;
      const scored =
        who === "me"
          ? t("ui.otomeForge.pinball.announceYours", { points: formatScore(points, i18n.language) })
          : t("ui.otomeForge.pinball.announceTheirs", { name: li.name, points: formatScore(points, i18n.language) });
      // His word on the ball just played, unless it ended the game (the end screen has his last word).
      const kind: LineKind | null =
        g.turn + 1 >= TURNS.length
          ? null
          : who === "me"
            ? points >= GOOD_BALL
              ? "good"
              : "turn"
            : points >= GOOD_BALL
              ? "proud"
              : points < POOR_BALL
                ? "oops"
                : null;
      const said = kind ? act.current.say(kind) : "";
      setAnnounce([scored, said, turnText(g.turn + 1)].filter(Boolean).join(" "));
      g.turn += 1;
      g.cheered = false;
      g.input = { left: false, right: false };
      g.pullFrom = null;
      if (g.turn >= TURNS.length) {
        g.over = true;
        done.current(g.totals.me, g.totals.partner);
        return;
      }
      g.table = newBall();
      g.next = ballStream(seed, g.turn);
      g.hands = newHands(g.next);
      g.pause = TURN_PAUSE_S;
    };
    const tick = (now: number) => {
      const g = game.current;
      const elapsed = Math.min(FRAME_MAX_S, (now - last) / 1000);
      last = now;
      if (!g.over) {
        if (g.pause > 0) {
          g.pause = Math.max(0, g.pause - elapsed);
        } else {
          const his = TURNS[g.turn]!.who === "partner";
          carry += elapsed * (his && g.fast ? FAST : 1);
          while (carry >= STEP && !g.over) {
            carry -= STEP;
            const input = his ? partnerInput(g.table, g.hands, g.next) : g.input;
            const events = stepTable(g.table, input, g.next);
            for (const event of events) {
              for (const name of soundsOf(event)) act.current.cue(name, !his);
              const big = event.kind === "multiplier" || (event.kind === "score" && event.what === "bank");
              if (big && !his && !g.cheered) {
                g.cheered = true;
                const said = act.current.say("cheer");
                if (said) setAnnounce(said);
              }
            }
            if (events.some((event) => event.kind === "drained")) {
              carry = 0;
              endBall(g);
            }
          }
        }
      }
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const box = canvas.getBoundingClientRect();
        const ratio = window.devicePixelRatio || 1;
        const width = Math.round(box.width * ratio);
        const height = Math.round(box.height * ratio);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        ctx.setTransform(width / TABLE.width, 0, 0, height / TABLE.height, 0, 0);
        const his = TURNS[Math.min(g.turn, TURNS.length - 1)]!.who === "partner";
        const pull = g.pullFrom === null ? 0 : Math.min(1, (now - g.pullFrom) / 1000 / PULL_SECONDS);
        drawTable(ctx, g.table, { flipper: his ? accent : PALETTE.rose, backdrop: image, pull });
      }
      const next = hudOf(g);
      if (!sameHud(next, shown)) {
        shown = next;
        setHud(next);
      }
      if (!g.over) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // One loop per game (the component is keyed by its round).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Her hands: only on her ball, once it is on the table.
  const press = useCallback((side: "left" | "right", down: boolean) => {
    const g = herGame(game.current);
    if (g) g.input = { ...g.input, [side]: down };
    else game.current.input = { left: false, right: false };
  }, []);
  const pull = useCallback((down: boolean) => {
    const g = herGame(game.current);
    if (!g || g.table.mode !== "lane") {
      game.current.pullFrom = null;
      return;
    }
    if (down) {
      if (g.pullFrom === null) g.pullFrom = performance.now();
      return;
    }
    if (g.pullFrom === null) return;
    launch(g.table, (performance.now() - g.pullFrom) / 1000 / PULL_SECONDS);
    g.pullFrom = null;
  }, []);

  // The keys, while it is her ball.
  useEffect(() => {
    /** The keys the game took on their way down: each one's key-up is the game's, wherever focus has gone since. */
    const taken = new Set<string>();
    const handle = (event: KeyboardEvent, down: boolean) => {
      const side = LEFT_KEYS.has(event.code) ? "left" : RIGHT_KEYS.has(event.code) ? "right" : null;
      const launching = LAUNCH_KEYS.has(event.code);
      if (!side && !launching) return;
      if (down || !taken.delete(event.code)) {
        if (!herGame(game.current) || event.altKey || event.ctrlKey || event.metaKey) return;
        // A focused control outside the game (Back, a menu, a text field) keeps its own keys, and a focused Sound or
        // Vibration toggle the keys that press it (the arrows and letters still flip).
        const target = event.composedPath()[0];
        const control = target instanceof Element ? target.closest(CONTROLS) : null;
        if (control && !control.closest(".of-pinball-game")) return;
        if (control?.closest(".of-pinball-toggles") && PRESS_KEYS.has(event.code)) return;
      }
      event.preventDefault();
      if (event.repeat) return;
      if (down) taken.add(event.code);
      if (side) press(side, down);
      else pull(down);
    };
    const down = (event: KeyboardEvent) => handle(event, true);
    const up = (event: KeyboardEvent) => handle(event, false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [press, pull]);

  // Pointers on the table: in the lane a press pulls the plunger; otherwise each half is a flipper.
  const pointers = useRef(new Map<number, "left" | "right" | "pull">());
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const g = herGame(game.current);
    if (!g) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = event.currentTarget.getBoundingClientRect();
    const role = g.table.mode === "lane" ? "pull" : event.clientX - box.left < box.width / 2 ? "left" : "right";
    pointers.current.set(event.pointerId, role);
    if (role === "pull") pull(true);
    else press(role, true);
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const role = pointers.current.get(event.pointerId);
    pointers.current.delete(event.pointerId);
    if (role === "pull") pull(false);
    else if (role) press(role, [...pointers.current.values()].includes(role));
  };
  const hold = (start: () => void, end: () => void) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      start();
    },
    onPointerUp: end,
    onPointerCancel: end,
    onContextMenu: (event: ReactMouseEvent) => event.preventDefault(),
  });

  const locale = i18n.language;
  return (
    <div className="of-pinball-game" style={{ "--of-li-accent": accent } as CSSProperties}>
      <div className="of-pinball-hud">
        <p className="of-pinball-player" data-active={current.who === "me" || undefined}>
          <span>{t("ui.otomeForge.pinball.you")}</span>
          <strong>{formatScore(hud.me, locale)}</strong>
        </p>
        <div className="of-pinball-ball">
          <span>{t("ui.otomeForge.pinball.ball", { ball: current.ball, balls: PINBALL_BALLS })}</span>
          <div className="of-pinball-toggles">
            {hud.multiplier > 1 ? (
              <span className="of-badge of-badge--soft">
                {t("ui.otomeForge.pinball.multiplier", { multiplier: hud.multiplier })}
              </span>
            ) : null}
            <button
              type="button"
              className="of-icon-button of-glass"
              aria-pressed={sound}
              aria-label={t("ui.otomeForge.claw.sound")}
              title={t("ui.otomeForge.claw.sound")}
              onClick={() => onSound(!sound)}
            >
              {sound ? (
                <Volume2 size={14} strokeWidth={2} aria-hidden="true" />
              ) : (
                <VolumeX size={14} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
            {canVibrate() ? (
              <button
                type="button"
                className="of-icon-button of-glass"
                aria-pressed={vibrate}
                aria-label={t("ui.otomeForge.claw.vibrate")}
                title={t("ui.otomeForge.claw.vibrate")}
                onClick={() => onVibrate(!vibrate)}
              >
                {vibrate ? (
                  <Vibrate size={14} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <VibrateOff size={14} strokeWidth={2} aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>
        </div>
        <p className="of-pinball-player" data-who="partner" data-active={current.who === "partner" || undefined}>
          <Avatar name={li.name} url={li.portrait} accent={accent} size={28} />
          <span>{li.name}</span>
          <strong>{formatScore(hud.partner, locale)}</strong>
        </p>
      </div>
      <div className="of-pinball-stage">
        <div className="of-pinball-frame">
          <canvas
            ref={canvasRef}
            id={TABLE_ID}
            className="of-pinball-canvas"
            role="img"
            aria-label={t("ui.otomeForge.pinball.tableLabel")}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(event) => event.preventDefault()}
          />
          {hud.paused ? (
            <p className="of-pinball-banner" aria-hidden="true">
              {current.who === "me"
                ? t("ui.otomeForge.pinball.yourTurn")
                : t("ui.otomeForge.pinball.theirTurn", { name: li.name })}
            </p>
          ) : null}
        </div>
        {bubble ? (
          <p key={bubble.id} className="of-pinball-line of-glass of-glass--strong" aria-hidden="true">
            <Avatar name={li.name} url={li.portrait} accent={accent} size={26} />
            <span className="of-pinball-line-text">{bubble.text}</span>
          </p>
        ) : null}
      </div>
      <p className="of-hint of-pinball-status">
        {herTurn
          ? hud.inLane
            ? t("ui.otomeForge.pinball.launchHint")
            : t("ui.otomeForge.pinball.flipHint")
          : current.who === "partner" && !hud.paused
            ? t("ui.otomeForge.pinball.theirTurn", { name: li.name })
            : " "}
      </p>
      {current.who === "partner" ? (
        <div className="of-actions of-pinball-controls">
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-button--small"
            aria-pressed={fast}
            onClick={() => {
              game.current.fast = !fast;
              setFast(!fast);
            }}
          >
            <FastForward size={14} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.pinball.speedUp")}
          </button>
        </div>
      ) : (
        <div className="of-pinball-controls" aria-controls={TABLE_ID}>
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-pinball-flip"
            aria-disabled={!herTurn || hud.inLane}
            {...hold(
              () => press("left", true),
              () => press("left", false),
            )}
          >
            {t("ui.otomeForge.pinball.leftFlipper")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary of-pinball-launch"
            aria-disabled={!herTurn || !hud.inLane}
            {...hold(
              () => pull(true),
              () => pull(false),
            )}
          >
            {t("ui.otomeForge.pinball.launch")}
          </button>
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-pinball-flip"
            aria-disabled={!herTurn || hud.inLane}
            {...hold(
              () => press("right", true),
              () => press("right", false),
            )}
          >
            {t("ui.otomeForge.pinball.rightFlipper")}
          </button>
        </div>
      )}
      <p className="of-visually-hidden" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}

// ── High scores ──

interface ScoreRow {
  key: string;
  name: string;
  portrait?: string | null;
  accent?: string;
  score: number;
  you?: boolean;
}

function HighScores({ best, view, id }: { best: PinballBest | null; view: RunView; id: string }) {
  const { t, i18n } = useTranslation();
  const rows: ScoreRow[] = [
    ...(best && pinballPlayed(best)
      ? [{ key: "player", name: view.player.name, portrait: view.player.portrait, score: best.me, you: true }]
      : []),
    ...view.lis
      .filter((li) => best?.lis[li.id] !== undefined)
      .map((li) => ({
        key: li.id,
        name: li.name,
        portrait: li.portrait,
        accent: accentOf(li),
        score: best!.lis[li.id]!,
      })),
  ].sort((a, b) => b.score - a.score);
  return (
    <section className="of-section of-glass of-pinball-scores" aria-labelledby={id}>
      <h2 id={id} className="of-section-title">
        <Trophy size={16} strokeWidth={2} aria-hidden="true" />
        {t("ui.otomeForge.pinball.highScores")}
      </h2>
      {rows.length ? (
        <ol className="of-pinball-score-list">
          {rows.map((row) => (
            <li key={row.key} data-you={row.you || undefined}>
              <Avatar name={row.name} url={row.portrait} accent={row.accent} size={30} />
              <span className="of-pinball-score-name">
                {row.you ? t("ui.otomeForge.pinball.youNamed", { name: row.name }) : row.name}
              </span>
              <strong>{formatScore(row.score, i18n.language)}</strong>
            </li>
          ))}
        </ol>
      ) : (
        <p className="of-hint">{t("ui.otomeForge.pinball.noScores")}</p>
      )}
      <p className="of-hint">{t("ui.otomeForge.pinball.highScoresNote")}</p>
    </section>
  );
}

// ── The screen ──

type Phase =
  | { kind: "intro" }
  | { kind: "play"; seed: number; round: string }
  | { kind: "result"; me: number; partner: number; round: string };

const paintBusy = (art: Paint | null) => art?.state === "pending";

export function Pinball({ runKey, view, li, onExit }: ActivityScreenProps) {
  const { t, i18n } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const actions = useItemActions(runKey);
  const play = usePlay(runKey, { table: true });
  const accent = accentOf(li);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [finish, setFinish] = useState<{ id: string; result?: PinballFinishResult; error?: unknown } | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const focusResult = useRef(false);
  const table = play.data?.pinball?.table ?? null;
  const backdrop = table?.url ?? null;
  const info = play.data?.lis[li.id] ?? null;
  const rupture = !!info?.rupture;
  // Sound and Vibration hold from game to game while the screen is open.
  const [sound, setSound] = useState(true);
  const [vibrate, setVibrate] = useState(true);
  const feedback = useGameFeedback(sound, vibrate);

  // The table's paint has answered: the play view says what it left.
  const painting = actions.busy.has(TABLE_ID);
  const wasPainting = useRef(false);
  useEffect(() => {
    if (wasPainting.current && !painting) void queryClient.invalidateQueries({ queryKey: playQueryKey(runKey) });
    wasPainting.current = painting;
  }, [painting, queryClient, runKey]);

  const send = useCallback(
    (me: number, partner: number, id: string) => {
      const body: PinballFinishInput = { li: li.id, round: id, me, partner };
      setFinish({ id });
      finishOnce(id, () => otome.post<PinballFinishResult>(`${runPath(runKey)}/pinball/finish`, { ...body })).then(
        (result) => {
          setFinish((current) => (current?.id === id ? { id, result } : current));
          patchRun(queryClient, runKey, (current) => ({ ...current, starlight: result.starlight }));
          void queryClient.invalidateQueries({ queryKey: playQueryKey(runKey) });
          void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
        },
        (error: unknown) => setFinish((current) => (current?.id === id ? { id, error } : current)),
      );
    },
    [li.id, otome, queryClient, runKey],
  );

  const start = () => {
    setFinish(null);
    setPhase({ kind: "play", seed: newSeed(), round: newRoundId("p") });
  };

  const onDone = useCallback(
    (me: number, partner: number) => {
      const current = phaseRef.current;
      if (current.kind !== "play") return;
      send(me, partner, current.round);
      const result = pinballResult(me, partner);
      feedback.play(SOUNDS[result]);
      if (result === "win") feedback.buzz(BUZZ.win!);
      focusResult.current = true;
      setPhase({ kind: "result", me, partner, round: current.round });
    },
    [feedback, send],
  );

  // His win, lose or draw line on the end screen (none during a rupture, even one that opens while it shows), voiced
  // once as it shows while Sound is on.
  const resultRound = phase.kind === "result" ? phase.round : null;
  const endLine = useMemo(() => {
    if (phase.kind !== "result" || rupture) return null;
    return pickLine(linePool(t, info?.lines.pinball, pinballResult(phase.me, phase.partner)), null);
    // Once per game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultRound]);
  const voice = useLineVoice();
  useEffect(() => {
    const spoken = endLine ? { speaker: li.name, text: endLine } : null;
    if (spoken && sound && voice.can(spoken)) voice.play(tapLineRef(li.id, spoken.text, "pinball"), spoken);
    // Once per line, as it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endLine]);

  useEffect(() => {
    if (phase.kind !== "result" || !focusResult.current) return;
    focusResult.current = false;
    resultHeading.current?.focus({ preventScroll: true });
  }, [phase]);

  const locale = i18n.language;
  const payRule = t("ui.otomeForge.pinball.reward", {
    starlight: STARLIGHT_EARNINGS.pinballGame,
    step: STARLIGHT_EARNINGS.pinballScore,
    points: PINBALL_SCORE_STEP,
    max: PINBALL_SCORE_BONUS_MAX,
    affection: AFFECTION_EARNINGS.pinballGame,
  });
  const page = (children: ReactNode) => (
    <>
      <div className="of-page of-claw of-pinball" style={{ "--of-li-accent": accent } as CSSProperties}>
        <div className="of-page-head of-claw-title">
          <h1 className="of-title of-title--page" tabIndex={-1}>
            {t("ui.otomeForge.pinball.title")}
          </h1>
          <p className="of-subtitle">{t("ui.otomeForge.claw.with", { name: li.name })}</p>
        </div>
        {children}
      </div>
      <PaintReviewDialog actions={actions} />
    </>
  );

  if (phase.kind === "play") {
    return page(
      <PinballTable
        key={phase.round}
        li={li}
        accent={accent}
        seed={phase.seed}
        backdrop={backdrop}
        lines={info?.lines ?? null}
        rupture={rupture}
        sound={sound}
        vibrate={vibrate}
        onSound={setSound}
        onVibrate={setVibrate}
        feedback={feedback}
        onDone={onDone}
      />,
    );
  }

  if (phase.kind === "result") {
    const result = pinballResult(phase.me, phase.partner);
    const mine = finish?.id === phase.round ? finish : null;
    const paid = mine?.result;
    const failed = mine?.error;
    const starlight = paid?.grants.reduce((sum, grant) => sum + (grant.starlight ?? 0), 0) ?? 0;
    const affection = paid?.grants.reduce((sum, grant) => sum + (grant.affection ?? 0), 0) ?? 0;
    const settled = !!paid || failed !== undefined;
    return page(
      <>
        <section className="of-section of-glass of-claw-result" aria-labelledby="of-pinball-result-title">
          <h2 id="of-pinball-result-title" ref={resultHeading} className="of-section-title" tabIndex={-1}>
            {result === "win"
              ? t("ui.otomeForge.pinball.resultWin")
              : result === "lose"
                ? t("ui.otomeForge.pinball.resultLose", { name: li.name })
                : t("ui.otomeForge.pinball.resultDraw")}
          </h2>
          <p className="of-pinball-final">
            {t("ui.otomeForge.pinball.finalScore", {
              me: formatScore(phase.me, locale),
              partner: formatScore(phase.partner, locale),
              name: li.name,
            })}
          </p>
          {endLine && !rupture ? (
            <blockquote className="of-claw-quote">
              <Avatar name={li.name} url={li.portrait} accent={accent} size={34} />
              <p>
                <span className="of-visually-hidden">{t("ui.otomeForge.claw.saidPrefix", { name: li.name })}</span>
                {endLine}
              </p>
            </blockquote>
          ) : null}
          <div className="of-claw-pay" role="status">
            {paid ? (
              <>
                {starlight || affection ? (
                  <p className="of-claw-pay-line">
                    <Star size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                    {[
                      starlight ? t("ui.otomeForge.claw.paidStarlight", { starlight }) : "",
                      affection ? t("ui.otomeForge.claw.paidAffection", { affection, name: li.name }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
                {paid.capped ? <p className="of-hint">{t("ui.otomeForge.pinball.capped")}</p> : null}
              </>
            ) : failed === undefined ? (
              <p className="of-hint">{t("ui.otomeForge.pinball.saving")}</p>
            ) : null}
          </div>
          {failed !== undefined ? (
            <div className="of-notice of-notice--error" role="alert">
              <span>{otome.errorMessage(failed, "ui.otomeForge.pinball.saveFailed")}</span>
              <button
                type="button"
                className="of-button of-button--quiet of-glass of-button--small"
                onClick={() => send(phase.me, phase.partner, phase.round)}
              >
                <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.common.retry")}
              </button>
            </div>
          ) : null}
          <div className="of-actions">
            <button
              type="button"
              className="of-button of-button--primary"
              aria-disabled={!settled}
              onClick={() => {
                if (settled) start();
              }}
            >
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.claw.again")}
            </button>
            <button type="button" className="of-button of-button--quiet of-glass" onClick={onExit}>
              {t("ui.otomeForge.claw.backToDates")}
            </button>
          </div>
        </section>
        <HighScores best={play.data?.pinball?.best ?? null} view={view} id="of-pinball-scores-result" />
      </>,
    );
  }

  // The intro: the table's art (with images on), the high scores, how it plays and what it pays.
  const ready = !!play.data;
  const target: PaintTarget = {
    id: TABLE_ID,
    subject: t("ui.otomeForge.pinball.tableSubject"),
    paintPath: `${runPath(runKey)}/pinball/table`,
    promptPath: `${runPath(runKey)}/pinball/table/prompt`,
  };
  const failedPaint = table?.state === "failed" || table?.state === "stopped";
  const busy = painting || paintBusy(table);
  const error = actions.errors[TABLE_ID] ?? (failedPaint ? table?.error : undefined);
  return page(
    <>
      {imagesOn(view) ? (
        <section className="of-section of-glass of-pinball-art" aria-labelledby="of-pinball-art-title">
          <h2 id="of-pinball-art-title" className="of-section-title">
            {t("ui.otomeForge.pinball.tableTitle")}
          </h2>
          {backdrop ? (
            <img className="of-pinball-thumb" src={backdrop} alt={t("ui.otomeForge.pinball.tableAlt")} />
          ) : null}
          <p className="of-hint">
            {backdrop ? t("ui.otomeForge.pinball.tablePainted") : t("ui.otomeForge.pinball.tablePlain")}
          </p>
          <div className="of-inline-actions">
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              aria-disabled={busy || !ready}
              onClick={() => {
                if (!busy && ready) void actions.paint(target);
              }}
            >
              {failedPaint ? (
                <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
              )}
              {failedPaint
                ? t("ui.otomeForge.pinball.paintRetry")
                : backdrop
                  ? t("ui.otomeForge.pinball.repaintTable")
                  : t("ui.otomeForge.pinball.paintTable")}
            </button>
            <span className="of-cost">
              <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
              <span>{t("ui.otomeForge.pinball.tableCost")}</span>
            </span>
          </div>
          {busy ? (
            <p className="of-hint" role="status">
              {t("ui.otomeForge.pinball.painting")}
            </p>
          ) : null}
          {error ? (
            <p className="of-notice of-notice--error" role="alert">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}
      <HighScores best={play.data?.pinball?.best ?? null} view={view} id="of-pinball-scores" />
      <section className="of-section of-glass of-claw-intro" aria-labelledby="of-pinball-how">
        <h2 id="of-pinball-how" className="of-section-title">
          {t("ui.otomeForge.pinball.howTitle")}
        </h2>
        {play.isError && !play.data ? (
          <div className="of-inline-actions" role="alert">
            <p className="of-hint">{otome.errorMessage(play.error, "ui.otomeForge.dates.loadFailed")}</p>
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              onClick={() => void play.refetch()}
            >
              <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        ) : null}
        <ul className="of-claw-rules">
          <li>{t("ui.otomeForge.pinball.ruleTurns", { name: li.name, balls: PINBALL_BALLS })}</li>
          <li>{t("ui.otomeForge.pinball.ruleControls")}</li>
          <li>{t("ui.otomeForge.pinball.ruleScore")}</li>
        </ul>
        <p className="of-activity-reward">
          <Star size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          <span>{payRule}</span>
        </p>
        <p className="of-cost">
          <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
          <span>{t("ui.otomeForge.pinball.cost")}</span>
        </p>
        <div className="of-claw-first">
          <button
            type="button"
            className="of-button of-button--primary"
            aria-disabled={!ready}
            onClick={() => {
              if (ready) start();
            }}
          >
            {t("ui.otomeForge.pinball.play")}
          </button>
        </div>
      </section>
    </>,
  );
}

// ── Styles: theme/styles.ts otomeForgeStyles() adds PINBALL_RULES after CLAW_RULES, whose classes this reuses (the
// intro, the end screen). The page is also `.of-claw`, so it plays under the Engine's ambient setting as the Claw does.

const R = ".of-root";

export const PINBALL_RULES = `
${R} .of-pinball-game { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; }
${R} .of-pinball-hud {
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px;
  width: min(100%, 420px); font-size: 0.82rem; font-weight: 700; color: var(--of-text-soft);
}
${R} .of-pinball-player { display: flex; align-items: center; gap: 6px; min-width: 0; margin: 0; padding: 4px 8px; border-radius: 999px; }
${R} .of-pinball-player[data-who="partner"] { justify-content: flex-end; }
${R} .of-pinball-player > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${R} .of-pinball-player[data-active] { background: color-mix(in srgb, var(--of-li-accent) 22%, transparent); color: var(--of-text); }
${R} .of-pinball-player[data-active]:not([data-who]) { background: rgb(231 166 184 / 0.22); }
/* Numbers in the body face: the display face's old-style figures read a 1 as an I. */
${R} .of-pinball-player strong {
  font-size: 1.15rem; font-weight: 800; font-variant-numeric: lining-nums tabular-nums; color: var(--of-champagne-text);
}
${R} .of-pinball-player[data-who="partner"] strong { color: color-mix(in srgb, var(--of-li-accent) 75%, var(--of-text)); }
${R} .of-pinball-ball { display: flex; flex-direction: column; align-items: center; gap: 2px; margin: 0; white-space: nowrap; }
${R} .of-pinball-toggles { display: flex; align-items: center; gap: 4px; }
${R} .of-pinball-toggles .of-icon-button { width: 28px; height: 28px; }
${R} .of-pinball-toggles .of-icon-button[aria-pressed="false"] { color: var(--of-text-faint); }
/* The table fits under the header, the scores and its buttons: sized from the Otome frame's height (cqh is of-frame's;
   the framed stage leaves --of-gap above and below it), not the browser's, which on a desktop includes the Engine. The
   floor keeps the table, its scores and its buttons on one screen down to a frame about 430px tall. */
${R} .of-pinball-frame {
  --of-pinball-room: calc(100cqh - 2 * var(--of-gap, 0px));
  position: relative; width: min(100%, 380px, calc((var(--of-pinball-room) - 252px) * 0.5625)); min-width: 100px; aspect-ratio: 360 / 640;
  border-radius: 28px 28px 14px 14px; overflow: hidden;
  box-shadow: 0 0 0 3px ${PALETTE.champagne}, 0 0 0 7px rgb(231 166 184 / 0.35), 0 18px 40px rgb(10 8 24 / 0.55);
}
@container of-frame (max-width: 560px) { ${R} .of-pinball-frame { --of-pinball-room: 100cqh; } }
/* The table and his line: the line sits over the top of the table, out of the flow, so showing it moves nothing. */
${R} .of-pinball-stage { position: relative; display: grid; justify-items: center; width: 100%; }
${R} .of-pinball-line {
  position: absolute; top: 10px; left: 50%; z-index: 1; display: flex; align-items: center; gap: 8px;
  width: max-content; max-width: min(calc(100% - 16px), 360px); margin: 0; padding: 6px 14px 6px 6px; border-radius: 18px;
  border-color: color-mix(in srgb, var(--of-li-accent) 55%, transparent); transform: translateX(-50%);
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 0.98rem; line-height: 1.22;
  box-shadow: 0 6px 20px rgb(10 8 24 / 0.4); pointer-events: none; animation: of-fade-in 0.2s ease-out both;
}
${R} .of-pinball-line-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
${R} .of-frame[data-fullscreen="true"] .of-pinball-frame { --of-pinball-room: 100cqh; }
${R} .of-pinball-canvas { display: block; width: 100%; height: 100%; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
${R} .of-pinball-banner {
  position: absolute; inset: 40% 10% auto; margin: 0; padding: 10px 14px; border-radius: 999px; text-align: center;
  font-weight: 800; color: ${PALETTE.ink}; background: rgb(247 241 236 / 0.92); box-shadow: 0 6px 20px rgb(10 8 24 / 0.4);
  pointer-events: none;
}
${R} .of-pinball-status { min-height: 1.4em; margin: 0; text-align: center; }
${R} .of-pinball-controls { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; width: min(100%, 420px); }
${R} .of-actions.of-pinball-controls { display: flex; justify-content: center; }
${R} .of-pinball-controls .of-button { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; min-height: 52px; }
${R} .of-pinball-controls .of-button[aria-disabled="true"] { opacity: 0.55; }
${R} .of-pinball-final { margin: 0; font-weight: 800; font-variant-numeric: lining-nums tabular-nums; color: var(--of-champagne-text); }
${R} .of-pinball-scores .of-section-title { display: flex; align-items: center; gap: 8px; }
${R} .of-pinball-score-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; counter-reset: of-pinball; }
${R} .of-pinball-score-list li {
  display: flex; align-items: center; gap: 10px; padding: 6px 10px; border-radius: 14px; counter-increment: of-pinball;
  background: rgb(247 241 236 / 0.06);
}
${R} .of-pinball-score-list li::before { content: counter(of-pinball); min-width: 1.2em; font-weight: 800; color: var(--of-text-faint); }
${R} .of-pinball-score-list li[data-you] { background: rgb(231 166 184 / 0.16); }
${R} .of-pinball-score-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${R} .of-pinball-score-list strong { font-variant-numeric: lining-nums tabular-nums; color: var(--of-champagne-text); }
${R} .of-pinball-art .of-inline-actions { align-items: center; }
${R} .of-pinball-thumb {
  display: block; width: 96px; aspect-ratio: 360 / 640; object-fit: cover; border-radius: 12px;
  box-shadow: 0 0 0 2px ${PALETTE.champagne};
}`;
