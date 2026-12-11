// ──────────────────────────────────────────────
// Otome Hearth: Cook together (#2542), a mini-game at her home with the guest who is there. Pick a dish, then five
// steps, each a little game of its own (#2722): chop (tap the board), stir (circle the pot), season (hold to pour),
// cook (the first game's timed press on a sweeping marker) and plate (carry the dish onto a sliding plate). Each step
// is one hit or miss; two make a fine dish, four a delicious one. A round makes no model call and paints nothing: its
// targets and every step's judging are SH/hearth.ts (pure, seeded per round), and his reactions are his own pack's
// lines (written ahead, GET /hearth's `cookLines`), else the catalog's in the player's language, with one of his
// faces, shown on him in the room above (the Hearth's own figure). During a rupture he says one of Home's cold lines
// once, and nothing else: whether one stands, and his lines, come with the Hearth's view (GET /hearth), never from the
// Games view, whose read queues drawings, other lines and kitten paints.
// ──────────────────────────────────────────────
// Play: every step has a pointer path, a keyboard path and a click with no pointer or key behind it (a screen reader),
// its control takes focus as the step shows, and how it goes is said in words (the status line and the step list,
// never colour alone). A step not begun within COOK_PRESS_SECONDS (plate: not finished within COOK_PLATE_SECONDS) is
// a miss, and the round moves on.
// - Chop: each pointer down on the board or the button, Space or Enter going down, or a keyless click is one chop.
// - Stir: the pointer held down on the pot adds up its angle round the pot's centre (SH/hearth.ts stirDelta); the
//   arrow keys pressed in turn round the circle, or a keyless click, each turn it a quarter.
// - Season: the button held down (pointer, Space or Enter) pours; a keyless click starts the pour, the next stops it.
// - Cook: one press as the first game's: on pointer down, Space or Enter going down, or a keyless click.
// - Plate: drag the dish from the pan; or tap it, then tap the counter where it goes; or Enter (or the button) picks
//   it up, the arrow keys move it and Enter puts it down. "Over the plate" is said when it is.
// What moves by itself is play, not decoration, so only the system's reduced motion changes it, as the Claw Machine's:
// the cook marker, the pour and the time bars move in steps (the marker and the pour are judged by the place shown),
// and the plate stands still.
// Sound (#2722): chops, each step's outcome and the dish play Marinara Engine's own sounds (the Pinball's, through
// hooks/use-game-feedback.ts), and his lines are voiced, both while the game's Sound is on and Settings → Audio allows
// (Pinball's rule). His lines are made ahead as the game opens (the reader's make-ahead, audio.prepare), so each plays
// as it shows. Vibration buzzes chops and outcomes.
//
// POST /runs/:run/hearth/cook {gameId, li, dish, hits} → CookFinishResult pays the round once (S/minigames/cook.ts):
// the round id is made when the round starts, so Try again after a lost answer sends the same round and is never paid
// twice. It pays Starlight and affection within today's activity caps, which limit rewards, never play.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, Sparkles, Star, Vibrate, VibrateOff, Volume2, VolumeX, X } from "lucide-react";
import { useOtomeApi } from "../../api";
import { canVibrate, useGameFeedback, type GameFeedback } from "../../hooks/use-game-feedback";
import { hearthQueryKey } from "../../hooks/use-hearth";
import { useOtomeAudio } from "../../hooks/use-otome-audio";
import { runPath, useReducedMotion } from "../../hooks/use-reader";
import { patchRun, runQueryKey } from "../../hooks/use-run";
import { tapLineRef } from "../../lib/audio";
import { pickLine } from "../../lib/tap-mood";
import type { CookLines, RunLiView } from "../../shared/api-types";
import { AFFECTION_EARNINGS, STARLIGHT_EARNINGS } from "../../shared/economy";
import type { Face } from "../../shared/faces";
import {
  COOK_CHOP_SECONDS,
  COOK_DISHES,
  COOK_HITS,
  COOK_PAN_AT,
  COOK_PLATE_SECONDS,
  COOK_PRESS_SECONDS,
  COOK_STEPS,
  COOK_STIR_SECONDS,
  chopHit,
  cookHit,
  cookMarker,
  cookPlan,
  cookResult,
  platePlace,
  plateHit,
  pourLevel,
  pourVerdict,
  stirDelta,
  stirHit,
  stirKeyAngle,
  stirKeyTurn,
  stirTurns,
  type CookDish,
  type CookFinishInput,
  type CookFinishResult,
  type CookPlan,
  type CookResult,
  type CookStep,
  type HearthView,
} from "../../shared/hearth";
import type { CookLineKind } from "../../shared/home";
import { coldPool, finishOnce, newRoundId, newSeed, usable } from "../dates/ClawMachine";
import { Meter, playQueryKey } from "../dates/DatesHub";
import { useLineVoice } from "../home/NoteCard";
import { Pills } from "../setup/parts";

/** A judged step stays on show this long before the next step (or the result). */
const PAUSE_MS = 1100;
/** Under the system's reduced motion the marker and the pour stand in one of this many places (see the header). */
const REDUCED_PLACES = 12;
/** Under reduced motion a time bar empties in this many steps. */
const REDUCED_TIME_STEPS = 8;
/** Plate: how far along the counter the dish may be grabbed from its middle, and how far an arrow key moves it. */
const DISH_GRAB = 0.1;
const DISH_STEP = 0.05;
/** Plate: a drag moves the dish once the pointer has gone this far (px); less is a tap, which picks it up. */
const DRAG_PX = 6;
/** Stir: the pointer counts from this share of the pot's width out from its middle, where the angle stops jumping. */
const STIR_DEAD = 0.1;

// ── Names, his lines and the sounds (literal keys, so the locale validator sees each one) ──

const DISH_KEYS: Record<CookDish, string> = {
  omelette: "ui.otomeForge.hearth.cookDishOmelette",
  soup: "ui.otomeForge.hearth.cookDishSoup",
  pancakes: "ui.otomeForge.hearth.cookDishPancakes",
  dumplings: "ui.otomeForge.hearth.cookDishDumplings",
};
const STEP_KEYS: Record<CookStep, string> = {
  chop: "ui.otomeForge.hearth.cookStepChop",
  stir: "ui.otomeForge.hearth.cookStepStir",
  season: "ui.otomeForge.hearth.cookStepSeason",
  cook: "ui.otomeForge.hearth.cookStepCook",
  plate: "ui.otomeForge.hearth.cookStepPlate",
};
/** What each step asks, under its control (cook's is the first game's hint). */
const HOW_KEYS: Record<CookStep, string> = {
  chop: "ui.otomeForge.hearth.cookHowChop",
  stir: "ui.otomeForge.hearth.cookHowStir",
  season: "ui.otomeForge.hearth.cookHowSeason",
  cook: "ui.otomeForge.hearth.cookHint",
  plate: "ui.otomeForge.hearth.cookHowPlate",
};
type StepState = "hit" | "miss" | "now" | "next";
const STATE_KEYS: Record<StepState, string> = {
  hit: "ui.otomeForge.hearth.cookStateHit",
  miss: "ui.otomeForge.hearth.cookStateMiss",
  now: "ui.otomeForge.hearth.cookStateNow",
  next: "ui.otomeForge.hearth.cookStateNext",
};
const RESULT_KEYS: Record<CookResult, string> = {
  burnt: "ui.otomeForge.hearth.cookResultBurnt",
  fine: "ui.otomeForge.hearth.cookResultFine",
  delicious: "ui.otomeForge.hearth.cookResultDelicious",
};
/** How a step went: right, wrong, not in time, or a pour stopped short of the band or past it. */
type Verdict = "hit" | "miss" | "late" | "little" | "much";
const VERDICT_KEYS: Record<Verdict, string> = {
  hit: "ui.otomeForge.hearth.cookHit",
  miss: "ui.otomeForge.hearth.cookMiss",
  late: "ui.otomeForge.hearth.cookLate",
  little: "ui.otomeForge.hearth.cookLittle",
  much: "ui.otomeForge.hearth.cookMuch",
};

/** What he reacts to: the round starting, a step, and how the dish came out (his pack's cook kinds). */
type Moment = CookLineKind;
// The catalog's lines, his until his own pack has them: no pronouns and no questions, as the catalog's lines for the
// other games.
const LINES: Record<Moment, readonly string[]> = {
  start: ["ui.otomeForge.hearth.cookSaidStart1", "ui.otomeForge.hearth.cookSaidStart2"],
  hit: ["ui.otomeForge.hearth.cookSaidHit1", "ui.otomeForge.hearth.cookSaidHit2", "ui.otomeForge.hearth.cookSaidHit3"],
  miss: [
    "ui.otomeForge.hearth.cookSaidMiss1",
    "ui.otomeForge.hearth.cookSaidMiss2",
    "ui.otomeForge.hearth.cookSaidMiss3",
  ],
  burnt: ["ui.otomeForge.hearth.cookSaidBurnt1", "ui.otomeForge.hearth.cookSaidBurnt2"],
  fine: ["ui.otomeForge.hearth.cookSaidFine1", "ui.otomeForge.hearth.cookSaidFine2"],
  delicious: ["ui.otomeForge.hearth.cookSaidDelicious1", "ui.otomeForge.hearth.cookSaidDelicious2"],
};
const MOMENT_FACES: Record<Moment, Face | ""> = {
  start: "",
  hit: "tender",
  miss: "flustered",
  burnt: "flustered",
  fine: "tender",
  delicious: "tender",
};
/** The order his lines are made ahead in: the first said first. */
const MOMENT_ORDER: readonly Moment[] = ["start", "hit", "miss", "fine", "delicious", "burnt"];

/** His pool for `kind`: his own pack's Cook together lines, else the catalog's. */
function linePool(t: (key: string) => string, own: CookLines | undefined, kind: Moment): string[] {
  const mine = usable(own?.[kind]);
  return mine.length ? mine : LINES[kind].map((key) => t(key));
}

/** Each sound's Engine tag (`sfx:<folder>:<file>`), the ones Pinball plays for the nearest moments. */
const SOUNDS = {
  chop: "sfx:exploration:chop",
  hit: "sfx:ui:menu-confirm",
  miss: "sfx:ui:menu-cancel",
  delicious: "sfx:ui:coin-pickup",
  fine: "sfx:ui:page-turn",
  burnt: "sfx:exploration:door-close",
} as const;
type CookSound = keyof typeof SOUNDS;
const BUZZ: Partial<Record<CookSound, number | number[]>> = {
  chop: 10,
  hit: [20, 40, 30],
  miss: 40,
  delicious: [30, 50, 60],
};

/** How he reacts: the face he makes and the line he says (null for none), shown on him in the room. */
export interface CookReaction {
  face: Face | "";
  line: string | null;
}

// ── What the steps share ──

interface StepProps {
  plan: CookPlan;
  /** The system asks for reduced motion (see the header). */
  reduced: boolean;
  /** The step was judged: it stops where it ended and takes no more input. */
  done: boolean;
  /** Judges the step; the round keeps only the first call. */
  judge: (verdict: Verdict) => void;
  /** Says how the step is going on the status line ("" clears it). */
  say: (text: string) => void;
  cue: (sound: CookSound) => void;
  /** The step's instruction, which describes its control. */
  hintId: string;
  /** The status line, shown between the step's picture and its control. */
  children: ReactNode;
}

/** Calls the newest `tick` with the time (performance.now) on every animation frame while `on`. */
function useFrames(on: boolean, tick: (now: number) => void) {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const loop = () => {
      latest.current(performance.now());
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [on]);
}

/** The step's control, focused as the step shows, so the keyboard plays at once. */
function useControl() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return ref;
}

/** Seconds since `from` (a performance.now time). */
const since = (from: number, now = performance.now()) => (now - from) / 1000;

/** True for the keys that press a button. */
const isPressKey = (event: ReactKeyboardEvent) => event.key === " " || event.key === "Enter";

/** Draws a time bar's share left (in REDUCED_TIME_STEPS under reduced motion). */
function drawTimeLeft(bar: HTMLElement | null, left: number, reduced: boolean) {
  if (!bar) return;
  const share = Math.max(0, Math.min(1, left));
  bar.style.inlineSize = `${(reduced ? Math.ceil(share * REDUCED_TIME_STEPS) / REDUCED_TIME_STEPS : share) * 100}%`;
}

function TimeBar({ barRef }: { barRef: RefObject<HTMLSpanElement | null> }) {
  return (
    <span className="of-cook-time" aria-hidden="true">
      <span ref={barRef} className="of-cook-time-left" />
    </span>
  );
}

/**
 * A step whose clock starts with her first move (chop, stir): a late miss when she has not begun within
 * COOK_PRESS_SECONDS, or has not finished within `seconds` of beginning; the time bar shows what is left of the latter.
 */
function useStartedClock(done: boolean, reduced: boolean, seconds: number, judge: (verdict: Verdict) => void) {
  const shownAt = useRef(performance.now());
  const firstAt = useRef<number | null>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  useFrames(!done, (now) => {
    const first = firstAt.current;
    if (first === null) {
      if (since(shownAt.current, now) >= COOK_PRESS_SECONDS) judge("late");
      return;
    }
    drawTimeLeft(barRef.current, 1 - since(first, now) / seconds, reduced);
    if (since(first, now) > seconds) judge("late");
  });
  /**
   * Seconds since her first move, starting the clock now when this is it; Infinity for a first move made once the
   * time to begin was up, before a frame saw it (the late miss the frames would call).
   */
  const begin = () => {
    const now = performance.now();
    if (firstAt.current === null && since(shownAt.current, now) >= COOK_PRESS_SECONDS) return Infinity;
    firstAt.current ??= now;
    return since(firstAt.current, now);
  };
  return { barRef, begin };
}

// ── Chop: tap the board ──

function ChopStep({ plan, reduced, done, judge, say, cue, hintId, children }: StepProps) {
  const { t } = useTranslation();
  const [chops, setChops] = useState(0);
  const count = useRef(0);
  const control = useControl();
  const { barRef, begin } = useStartedClock(done, reduced, COOK_CHOP_SECONDS, judge);

  const chop = () => {
    if (done) return;
    const seconds = begin();
    if (seconds > COOK_CHOP_SECONDS) {
      judge("late");
      return;
    }
    count.current += 1;
    setChops(count.current);
    cue("chop");
    if (chopHit(plan, count.current, seconds)) judge("hit");
    else say(t("ui.otomeForge.hearth.cookChopped", { done: count.current, target: plan.chops }));
  };
  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button === 0) chop();
  };

  return (
    <>
      <div className="of-cook-stage">
        <div className="of-cook-board" aria-hidden="true" onPointerDown={onPointerDown}>
          {Array.from({ length: plan.chops }, (_, index) => (
            <span key={index} className="of-cook-slice" data-cut={index < chops || undefined} />
          ))}
        </div>
        <TimeBar barRef={barRef} />
      </div>
      {children}
      <button
        ref={control}
        type="button"
        className="of-button of-button--primary of-cook-press"
        aria-describedby={hintId}
        aria-disabled={done}
        onPointerDown={onPointerDown}
        onKeyDown={(event) => {
          if (!isPressKey(event)) return;
          // The key going down is the chop: no click follows it, and a held key chops once.
          event.preventDefault();
          if (!event.repeat) chop();
        }}
        onKeyUp={(event) => {
          if (isPressKey(event)) event.preventDefault();
        }}
        onClick={(event) => {
          // A click with no pointer behind it (a screen reader's): the pointer and the keys chopped already.
          if (event.detail === 0) chop();
        }}
      >
        {t(STEP_KEYS.chop)}
      </button>
    </>
  );
}

// ── Stir: circle the pot ──

function StirStep({ plan, reduced, done, judge, say, hintId, children }: StepProps) {
  const { t } = useTranslation();
  const [total, setTotal] = useState(0);
  const [spoon, setSpoon] = useState(0);
  const turned = useRef(0);
  const said = useRef(0);
  const held = useRef(false);
  const lastAngle = useRef<number | null>(null);
  const lastKey = useRef<string | null>(null);
  const potRef = useRef<HTMLDivElement>(null);
  const control = useControl();
  const { barRef, begin } = useStartedClock(done, reduced, COOK_STIR_SECONDS, judge);

  /** Adds `delta` radians to the stir (either way: back takes turns away), and judges a finished stir. */
  const stir = (delta: number) => {
    if (done || !delta) return;
    const seconds = begin();
    if (seconds > COOK_STIR_SECONDS) {
      judge("late");
      return;
    }
    turned.current += delta;
    setTotal(turned.current);
    if (stirHit(plan, turned.current, seconds)) {
      judge("hit");
      return;
    }
    const whole = Math.floor(stirTurns(turned.current) + 1e-9);
    if (whole !== said.current) {
      said.current = whole;
      say(t("ui.otomeForge.hearth.cookStirred", { done: whole, target: plan.turns }));
    }
  };
  /** The pointer's angle round the pot's middle, or null near the middle, where it jumps about. */
  const angleAt = (event: ReactPointerEvent) => {
    const box = potRef.current?.getBoundingClientRect();
    if (!box) return null;
    const x = event.clientX - (box.left + box.width / 2);
    const y = event.clientY - (box.top + box.height / 2);
    return Math.hypot(x, y) < box.width * STIR_DEAD ? null : Math.atan2(y, x);
  };
  const release = () => {
    held.current = false;
    lastAngle.current = null;
  };

  const share = Math.min(1, stirTurns(total) / plan.turns);
  return (
    <>
      <div className="of-cook-stage">
        <div
          ref={potRef}
          className="of-cook-pot"
          aria-hidden="true"
          style={{ "--of-stir": share } as CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0 || done) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            held.current = true;
            lastAngle.current = angleAt(event);
          }}
          onPointerMove={(event) => {
            if (!held.current) return;
            const angle = angleAt(event);
            const last = lastAngle.current;
            lastAngle.current = angle;
            if (angle === null) return;
            setSpoon(angle);
            if (last !== null) stir(stirDelta(last, angle));
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
        >
          <span className="of-cook-soup" />
          <span className="of-cook-spoon" style={{ rotate: `${spoon}rad` }} />
        </div>
        <TimeBar barRef={barRef} />
      </div>
      {children}
      <button
        ref={control}
        type="button"
        className="of-button of-button--primary of-cook-press"
        aria-describedby={hintId}
        aria-disabled={done}
        onKeyDown={(event) => {
          // Space and Enter do nothing here (no click either): the arrow keys stir.
          if (isPressKey(event)) {
            event.preventDefault();
            return;
          }
          const angle = stirKeyAngle(event.key);
          if (angle === null) return;
          event.preventDefault();
          if (event.repeat) return;
          const turn = stirKeyTurn(lastKey.current, event.key);
          lastKey.current = event.key;
          setSpoon(angle);
          stir(turn);
        }}
        onKeyUp={(event) => {
          if (isPressKey(event)) event.preventDefault();
        }}
        onClick={(event) => {
          // A click with no pointer or key behind it (a screen reader's) turns the spoon a quarter, clockwise.
          if (event.detail !== 0 || done) return;
          setSpoon((angle) => angle + Math.PI / 2);
          stir(Math.PI / 2);
        }}
      >
        {t(STEP_KEYS.stir)}
      </button>
    </>
  );
}

// ── Season: hold to pour ──

function SeasonStep({ plan, reduced, done, judge, say, hintId, children }: StepProps) {
  const { t } = useTranslation();
  const [pouring, setPouring] = useState(false);
  const shownAt = useRef(performance.now());
  const pourFrom = useRef<number | null>(null);
  /** The level the meter shows, which is the level a stop is judged by under reduced motion. */
  const shown = useRef(0);
  const inBand = useRef(false);
  const fillRef = useRef<HTMLSpanElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const control = useControl();

  const levelAt = (now: number) => {
    const level = pourLevel(since(pourFrom.current ?? now, now));
    return reduced ? Math.floor(level * REDUCED_PLACES) / REDUCED_PLACES : level;
  };
  const draw = (level: number) => {
    shown.current = level;
    if (fillRef.current) fillRef.current.style.inlineSize = `${level * 100}%`;
    if (markerRef.current) markerRef.current.style.insetInlineStart = `${level * 100}%`;
  };
  const stop = (now = performance.now()) => {
    if (pourFrom.current === null || done) return;
    const level = reduced ? shown.current : levelAt(now);
    pourFrom.current = null;
    setPouring(false);
    draw(level);
    judge(pourVerdict(plan.band, level));
  };
  const start = () => {
    if (done || pourFrom.current !== null) return;
    if (since(shownAt.current) >= COOK_PRESS_SECONDS) {
      judge("late");
      return;
    }
    pourFrom.current = performance.now();
    setPouring(true);
    say(t("ui.otomeForge.hearth.cookPouring"));
  };

  useFrames(!done, (now) => {
    if (pourFrom.current === null) {
      if (since(shownAt.current, now) >= COOK_PRESS_SECONDS) judge("late");
      return;
    }
    const level = levelAt(now);
    draw(level);
    const band = pourVerdict(plan.band, level) === "hit";
    if (band && !inBand.current) say(t("ui.otomeForge.hearth.cookPourNow"));
    inBand.current = band;
    // Full: it has run over, whether or not she lets go.
    if (level >= 1) stop(now);
  });

  return (
    <>
      <div className="of-cook-stage">
        <div className="of-cook-track of-cook-meter" aria-hidden="true">
          <span
            className="of-cook-zone"
            style={{ insetInlineStart: `${plan.band.start * 100}%`, inlineSize: `${plan.band.width * 100}%` }}
          />
          <span ref={fillRef} className="of-cook-fill" />
          <span ref={markerRef} className="of-cook-marker" />
        </div>
      </div>
      {children}
      <button
        ref={control}
        type="button"
        className="of-button of-button--primary of-cook-press of-cook-hold"
        aria-describedby={hintId}
        aria-disabled={done}
        aria-pressed={pouring}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          start();
        }}
        onPointerUp={() => stop()}
        onPointerCancel={() => stop()}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (!isPressKey(event)) return;
          event.preventDefault();
          if (!event.repeat) start();
        }}
        onKeyUp={(event) => {
          if (!isPressKey(event)) return;
          event.preventDefault();
          stop();
        }}
        // A key held as focus leaves never comes up here.
        onBlur={() => stop()}
        onClick={(event) => {
          // A click with no pointer or key behind it (a screen reader's): the first starts the pour, the next stops it.
          if (event.detail !== 0) return;
          if (pourFrom.current === null) start();
          else stop();
        }}
      >
        {t("ui.otomeForge.hearth.cookPour")}
      </button>
    </>
  );
}

// ── Cook: the first game's timed press ──

function PressStep({ plan, reduced, done, judge, hintId, children }: StepProps) {
  const { t } = useTranslation();
  const markerRef = useRef<HTMLSpanElement>(null);
  const shownAt = useRef(performance.now());
  /** Where the marker was last drawn. */
  const shownPlace = useRef(0);
  const control = useControl();

  /** Where the marker is shown `seconds` into the step, which is also where a press is judged. */
  const placeAt = (seconds: number) => {
    const place = cookMarker(seconds);
    return reduced ? Math.round(place * REDUCED_PLACES) / REDUCED_PLACES : place;
  };
  const draw = (place: number) => {
    shownPlace.current = place;
    if (markerRef.current) markerRef.current.style.insetInlineStart = `${place * 100}%`;
  };

  useFrames(!done, (now) => {
    const seconds = since(shownAt.current, now);
    draw(placeAt(seconds));
    if (seconds >= COOK_PRESS_SECONDS) judge("late");
  });

  const press = () => {
    if (done) return;
    const seconds = since(shownAt.current);
    // The step's time can be up before a frame has seen it: a press made then is the late miss the frames would call,
    // never a hit.
    if (seconds >= COOK_PRESS_SECONDS) {
      judge("late");
      return;
    }
    // In steps (reduced motion) the press is judged where the marker shows, not at a step it has not been drawn at yet.
    const at = reduced ? shownPlace.current : placeAt(seconds);
    draw(at);
    judge(cookHit(plan.zone, at) ? "hit" : "miss");
  };

  return (
    <>
      <div className="of-cook-stage">
        <div className="of-cook-track" aria-hidden="true">
          <span
            className="of-cook-zone"
            style={{ insetInlineStart: `${plan.zone.start * 100}%`, inlineSize: `${plan.zone.width * 100}%` }}
          />
          <span ref={markerRef} className="of-cook-marker" />
        </div>
      </div>
      {children}
      <button
        ref={control}
        type="button"
        className="of-button of-button--primary of-cook-press"
        aria-describedby={hintId}
        aria-disabled={done}
        onPointerDown={(event) => {
          if (event.button === 0) press();
        }}
        onKeyDown={(event) => {
          if (!isPressKey(event)) return;
          // The key press is the press: no click follows it, and a held key presses once.
          event.preventDefault();
          if (!event.repeat) press();
        }}
        onKeyUp={(event) => {
          if (isPressKey(event)) event.preventDefault();
        }}
        onClick={(event) => {
          // A click with no pointer behind it (a screen reader's): the pointer and the keys pressed already.
          if (event.detail === 0) press();
        }}
      >
        {t(STEP_KEYS.cook)}
      </button>
    </>
  );
}

// ── Plate: carry the dish onto the sliding plate ──

function PlateStep({ plan, reduced, done, judge, say, hintId, children }: StepProps) {
  const { t } = useTranslation();
  const [held, setHeld] = useState(false);
  const holding = useRef(false);
  const shownAt = useRef(performance.now());
  const counterRef = useRef<HTMLDivElement>(null);
  const plateRef = useRef<HTMLSpanElement>(null);
  const dishRef = useRef<HTMLSpanElement>(null);
  /** Where the dish is along the counter (0–1, from the left, whatever the writing direction: the pan is there). */
  const dishAt = useRef(COOK_PAN_AT);
  const overPlate = useRef(false);
  const drag = useRef<{ id: number; x: number; moved: boolean } | null>(null);
  const control = useControl();

  const placeAt = (now: number) => platePlace(plan.plate, since(shownAt.current, now), reduced);
  const moveDish = (at: number) => {
    dishAt.current = Math.max(0, Math.min(1, at));
    if (dishRef.current) dishRef.current.style.left = `${dishAt.current * 100}%`;
  };
  const pickUp = () => {
    if (done || holding.current) return;
    holding.current = true;
    setHeld(true);
    say(t("ui.otomeForge.hearth.cookPlateHeld"));
  };
  const putDown = (at: number) => {
    if (done || !holding.current) return;
    const now = performance.now();
    moveDish(at);
    holding.current = false;
    setHeld(false);
    if (since(shownAt.current, now) >= COOK_PLATE_SECONDS) judge("late");
    else judge(plateHit(placeAt(now), dishAt.current) ? "hit" : "miss");
  };

  useFrames(!done, (now) => {
    const place = placeAt(now);
    if (plateRef.current) plateRef.current.style.left = `${place * 100}%`;
    const over = holding.current && plateHit(place, dishAt.current);
    // Said as the dish comes over the plate, and cleared as it leaves while still held (never once it is put down,
    // when the line says how the step went).
    if (over !== overPlate.current && holding.current) say(over ? t("ui.otomeForge.hearth.cookPlateOver") : "");
    overPlate.current = over;
    if (since(shownAt.current, now) >= COOK_PLATE_SECONDS) judge("late");
  });

  /** Where along the counter the pointer is (0–1, from the left). */
  const xAt = (event: ReactPointerEvent) => {
    const box = counterRef.current?.getBoundingClientRect();
    return box && box.width ? (event.clientX - box.left) / box.width : dishAt.current;
  };

  return (
    <>
      <div className="of-cook-stage">
        <div
          ref={counterRef}
          className="of-cook-counter"
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button !== 0 || done) return;
            const x = xAt(event);
            const onDish = Math.abs(x - dishAt.current) <= DISH_GRAB;
            // Held after a tap: a tap anywhere but the dish puts it down there.
            if (holding.current && !onDish) {
              putDown(x);
              return;
            }
            if (!onDish) return;
            pickUp();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            drag.current = { id: event.pointerId, x: event.clientX, moved: false };
          }}
          onPointerMove={(event) => {
            const dragging = drag.current;
            if (!dragging || dragging.id !== event.pointerId) return;
            if (Math.abs(event.clientX - dragging.x) > DRAG_PX) dragging.moved = true;
            if (dragging.moved) moveDish(xAt(event));
          }}
          onPointerUp={(event) => {
            const dragging = drag.current;
            if (!dragging || dragging.id !== event.pointerId) return;
            drag.current = null;
            // A drag puts it down where it was let go; a tap leaves it picked up, for the next tap to put down.
            if (dragging.moved) putDown(dishAt.current);
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <span className="of-cook-pan" style={{ left: `${COOK_PAN_AT * 100}%` }} />
          <span
            ref={plateRef}
            className="of-cook-plate"
            style={{ left: `${platePlace(plan.plate, 0, reduced) * 100}%` }}
          />
          <span
            ref={dishRef}
            className="of-cook-dish"
            data-held={held || undefined}
            style={{ left: `${COOK_PAN_AT * 100}%` }}
          />
        </div>
      </div>
      {children}
      <button
        ref={control}
        type="button"
        className="of-button of-button--primary of-cook-press"
        aria-describedby={hintId}
        aria-disabled={done}
        onKeyDown={(event) => {
          if (isPressKey(event)) {
            // The key going down picks it up or puts it down: no click follows it.
            event.preventDefault();
            if (!event.repeat) {
              if (holding.current) putDown(dishAt.current);
              else pickUp();
            }
            return;
          }
          const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          if (holding.current && !done) moveDish(dishAt.current + step * DISH_STEP);
        }}
        onKeyUp={(event) => {
          if (isPressKey(event)) event.preventDefault();
        }}
        onClick={() => {
          // A pointer's or a screen reader's click: pick it up, or put it down where it is.
          if (holding.current) putDown(dishAt.current);
          else pickUp();
        }}
      >
        {t(held ? "ui.otomeForge.hearth.cookPlateDrop" : "ui.otomeForge.hearth.cookPlatePick")}
      </button>
    </>
  );
}

const STEP_GAMES: Record<CookStep, ComponentType<StepProps>> = {
  chop: ChopStep,
  stir: StirStep,
  season: SeasonStep,
  cook: PressStep,
  plate: PlateStep,
};

// ── A round's five steps ──

interface CookRoundProps {
  seed: number;
  /** The system asks for reduced motion (see the header). */
  reduced: boolean;
  cue: (sound: CookSound) => void;
  onMoment: (moment: Moment) => void;
  onDone: (hits: boolean[]) => void;
}

function CookRound({ seed, reduced, cue, onMoment, onDone }: CookRoundProps) {
  const { t } = useTranslation();
  const plan = useMemo(() => cookPlan(seed), [seed]);
  const [hits, setHits] = useState<boolean[]>([]);
  /** The step just judged, while it stays on show: whether it went right. */
  const [judged, setJudged] = useState<boolean | null>(null);
  const [status, setStatus] = useState("");
  /** The last step judged: a step is judged once. */
  const judgedStep = useRef(-1);
  const hintId = useId();
  // The step on show: the one just judged while it pauses, else the next one to play.
  const step = judged === null ? hits.length : hits.length - 1;
  const name = COOK_STEPS[step] ?? "plate";
  const stepName = t(STEP_KEYS[name]);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const judge = (verdict: Verdict) => {
    if (judgedStep.current >= step) return;
    judgedStep.current = step;
    const hit = verdict === "hit";
    setHits((current) => [...current, hit]);
    setJudged(hit);
    setStatus(t(VERDICT_KEYS[verdict], { step: stepName }));
    cue(hit ? "hit" : "miss");
    onMoment(hit ? "hit" : "miss");
  };

  // A judged step stays on show, then the next step begins, or the round ends.
  useEffect(() => {
    if (judged === null) return;
    const timer = setTimeout(() => {
      if (hits.length >= COOK_STEPS.length) onDoneRef.current(hits);
      else {
        setJudged(null);
        setStatus("");
      }
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [hits, judged]);

  const Game = STEP_GAMES[name];
  return (
    <div className="of-cook-round" data-step={name}>
      <ol className="of-cook-steps" aria-label={t("ui.otomeForge.hearth.cookStepsLabel")}>
        {COOK_STEPS.map((each, index) => {
          const state: StepState =
            index < hits.length ? (hits[index] ? "hit" : "miss") : index === step ? "now" : "next";
          return (
            <li
              key={each}
              className="of-cook-step"
              data-state={state}
              aria-current={state === "now" ? "step" : undefined}
            >
              <span className="of-cook-step-name">{t(STEP_KEYS[each])}</span>
              {/* The mark stands on the chip's corner, so a judged chip is as wide as before and the row never wraps. */}
              {state === "hit" || state === "miss" ? (
                <span className="of-cook-step-mark" aria-hidden="true">
                  {state === "hit" ? <Check size={10} strokeWidth={3.2} /> : <X size={10} strokeWidth={3.2} />}
                </span>
              ) : null}
              <span className="of-visually-hidden">{t(STATE_KEYS[state])}</span>
            </li>
          );
        })}
      </ol>
      {/* A new game for each step, so its clock starts as it shows. */}
      <Game
        key={step}
        plan={plan}
        reduced={reduced}
        done={judged !== null}
        judge={judge}
        say={setStatus}
        cue={cue}
        hintId={hintId}
      >
        <p className="of-cook-status" role="status">
          {status}
        </p>
      </Game>
      <p id={hintId} className="of-hint of-cook-hint">
        {t(HOW_KEYS[name], {
          target: name === "chop" ? plan.chops : plan.turns,
          seconds: name === "chop" ? COOK_CHOP_SECONDS : COOK_STIR_SECONDS,
        })}
      </p>
    </div>
  );
}

// ── The game: its intro, a round, and what the round paid ──

type Phase =
  | { kind: "intro" }
  | { kind: "play"; id: string; seed: number; dish: CookDish }
  | { kind: "result"; id: string; dish: CookDish; hits: boolean[] };

interface CookTogetherProps {
  runKey: string;
  /** The guest at home, who cooks with her. */
  li: RunLiView;
  /** Today's capped earnings (GET /hearth). */
  caps: HearthView["cook"];
  /** Whether a rupture stands between them, and his cold lines for it (GET /hearth). */
  rupture: boolean;
  cold: string[];
  /** #2722: his own Cook together lines (GET /hearth `cookLines`), absent until written and during a rupture. */
  lines?: CookLines;
  /** His reaction, for the figure in the room; null as the game leaves. */
  onReact: (reaction: CookReaction | null) => void;
  /** The intro, a round or its result has just come on show: the Hearth brings the room above it into view. */
  onShow: () => void;
  onExit: () => void;
}

/** The game's Sound and Vibration toggles (Pinball's). */
function Toggles({
  sound,
  vibrate,
  onSound,
  onVibrate,
}: {
  sound: boolean;
  vibrate: boolean;
  onSound: (on: boolean) => void;
  onVibrate: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="of-cook-toggles">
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
  );
}

export function CookTogether({ runKey, li, caps, rupture, cold, lines, onReact, onShow, onExit }: CookTogetherProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const audio = useOtomeAudio();
  // What moves by itself is play, not decoration: only the system's reduced motion changes how it moves.
  const reduced = useReducedMotion({ ambient: false });
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [dish, setDish] = useState<CookDish>(COOK_DISHES[0]);
  const [finish, setFinish] = useState<{ id: string; result?: CookFinishResult; error?: unknown } | null>(null);
  // Sound and Vibration hold from round to round while the game is open, as Pinball's do.
  const [sound, setSound] = useState(true);
  const [vibrate, setVibrate] = useState(true);
  const feedback: GameFeedback = useGameFeedback(sound, vibrate);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const lastLine = useRef<string | null>(null);
  const onReactRef = useRef(onReact);
  onReactRef.current = onReact;
  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;

  // His lines in his voice while Sound is on and Settings → Audio voices him; the next line cuts one short.
  const voice = useLineVoice();
  const voiceRef = useRef({ voice, sound });
  voiceRef.current = { voice, sound };
  useEffect(() => {
    if (!sound) voiceRef.current.voice.stop();
  }, [sound]);
  // Every line he may say is made ahead while the game is open, in the order they come, so each plays as it shows
  // (an Engine without the make-ahead voices each as it shows). None during a rupture: his one cold line is Home's.
  const ahead = useMemo(
    () =>
      rupture
        ? []
        : MOMENT_ORDER.flatMap((kind) =>
            linePool(t, lines, kind).map((text) => ({
              segment: { speaker: li.name, text },
              ref: tapLineRef(li.id, text, "cook"),
            })),
          ),
    [li.id, li.name, lines, rupture, t],
  );
  useEffect(() => {
    if (!audio || !sound) return;
    audio.prepare(ahead);
    return () => audio.prepare([]);
  }, [ahead, audio, sound]);

  // The panel replaced the room's activities: its heading takes focus, and again when a round's result shows (a
  // round's step controls take it while it plays). Each time, the room comes into view above it, so he shows.
  const shown = phase.kind;
  useEffect(() => {
    if (shown !== "play") titleRef.current?.focus({ preventScroll: true });
    onShowRef.current();
  }, [shown]);
  // His reaction leaves the room with the game.
  useEffect(() => () => onReactRef.current(null), []);

  const cue = useCallback(
    (name: CookSound) => {
      feedback.play(SOUNDS[name]);
      const buzz = BUZZ[name];
      if (buzz) feedback.buzz(buzz);
    },
    [feedback],
  );

  /** Shows `line` on him with `face`, and voices it under `ref`. */
  const say = (face: Face | "", line: string | null, ref: string) => {
    onReact({ face, line });
    const spoken = line ? { speaker: li.name, text: line } : null;
    const { voice: lineVoice, sound: audible } = voiceRef.current;
    if (spoken && audible && lineVoice.can(spoken)) lineVoice.play(ref, spoken);
  };
  const moment = (kind: Moment) => {
    if (rupture) {
      // One of Home's cold lines as the round starts, under Home's own clip, and nothing after it.
      const said =
        kind === "start"
          ? pickLine(
              coldPool((key) => t(key), { cold }),
              null,
            )
          : null;
      say("cold", said, said ? tapLineRef(li.id, said, "tap") : "");
      return;
    }
    const line = pickLine(linePool(t, lines, kind), lastLine.current);
    lastLine.current = line;
    say(MOMENT_FACES[kind], line, line ? tapLineRef(li.id, line, "cook") : "");
  };

  const send = useCallback(
    (id: string, cooked: CookDish, hits: boolean[]) => {
      const body: CookFinishInput = { gameId: id, li: li.id, dish: cooked, hits };
      setFinish({ id });
      finishOnce(id, () => otome.post<CookFinishResult>(`${runPath(runKey)}/hearth/cook`, { ...body })).then(
        (result) => {
          setFinish((current) => (current?.id === id ? { id, result } : current));
          patchRun(queryClient, runKey, (current) => ({ ...current, starlight: result.starlight }));
          // Today's capped earnings, and his level in the run view.
          void queryClient.invalidateQueries({ queryKey: hearthQueryKey(runKey) });
          void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
          // The Games view counts the same caps: stale for its next visit, never read from here (see the header).
          void queryClient.invalidateQueries({ queryKey: playQueryKey(runKey) });
        },
        (error: unknown) => setFinish((current) => (current?.id === id ? { id, error } : current)),
      );
    },
    [li.id, otome, queryClient, runKey],
  );

  const start = () => {
    setFinish(null);
    setPhase({ kind: "play", id: newRoundId(), seed: newSeed(), dish });
    moment("start");
  };

  // While a round runs the heading names the panel for a screen reader only: the room above shows who cooks, and its
  // lines go to the step's picture, the status line and its control, which then show without scrolling on the
  // shortest stages.
  const head = (
    <h2
      id={titleId}
      ref={titleRef}
      className={phase.kind === "play" ? "of-visually-hidden" : "of-section-title"}
      tabIndex={-1}
    >
      {t("ui.otomeForge.hearth.cookWith", { name: li.name })}
    </h2>
  );

  if (phase.kind === "play") {
    return (
      <section className="of-section of-glass of-cook" aria-labelledby={titleId}>
        {head}
        <div className="of-cook-bar">
          <p className="of-hint">{t("ui.otomeForge.hearth.cookMaking", { dish: t(DISH_KEYS[phase.dish]) })}</p>
          <Toggles sound={sound} vibrate={vibrate} onSound={setSound} onVibrate={setVibrate} />
        </div>
        <CookRound
          key={phase.id}
          seed={phase.seed}
          reduced={reduced}
          cue={cue}
          onMoment={moment}
          onDone={(hits) => {
            send(phase.id, phase.dish, hits);
            setPhase({ kind: "result", id: phase.id, dish: phase.dish, hits });
            const result = cookResult(hits);
            cue(result);
            moment(result);
          }}
        />
      </section>
    );
  }

  if (phase.kind === "result") {
    const result = cookResult(phase.hits);
    const mine = finish?.id === phase.id ? finish : null;
    const paid = mine?.result;
    const failed = mine?.error;
    const starlight = paid?.grants.reduce((sum, grant) => sum + (grant.starlight ?? 0), 0) ?? 0;
    const affection = paid?.grants.reduce((sum, grant) => sum + (grant.affection ?? 0), 0) ?? 0;
    const settled = !!paid || failed !== undefined;
    return (
      <section className="of-section of-glass of-cook of-claw-result" aria-labelledby={titleId}>
        <h2 id={titleId} ref={titleRef} className="of-section-title" tabIndex={-1}>
          {t(RESULT_KEYS[result])}
        </h2>
        <p className="of-body">
          {t("ui.otomeForge.hearth.cookResultLine", {
            dish: t(DISH_KEYS[phase.dish]),
            hits: phase.hits.filter(Boolean).length,
            total: COOK_STEPS.length,
          })}
        </p>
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
              {paid.capped ? <p className="of-hint">{t("ui.otomeForge.hearth.cookCapped")}</p> : null}
            </>
          ) : failed === undefined ? (
            <p className="of-hint">{t("ui.otomeForge.hearth.cookSaving")}</p>
          ) : null}
        </div>
        {failed !== undefined ? (
          <div className="of-notice of-notice--error" role="alert">
            <span>{otome.errorMessage(failed, "ui.otomeForge.hearth.cookSaveFailed")}</span>
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              onClick={() => send(phase.id, phase.dish, phase.hits)}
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
              if (!settled) return;
              setFinish(null);
              setPhase({ kind: "intro" });
              onReact(null);
            }}
          >
            <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.hearth.cookAgain")}
          </button>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onExit}>
            {t("ui.otomeForge.hearth.cookBack")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="of-section of-glass of-cook" aria-labelledby={titleId}>
      {head}
      <Pills
        legend={t("ui.otomeForge.hearth.cookDishLabel")}
        value={dish}
        options={COOK_DISHES.map((value) => ({ value, label: t(DISH_KEYS[value]) }))}
        onChange={setDish}
      />
      <ul className="of-claw-rules">
        <li>{t("ui.otomeForge.hearth.cookRuleSteps")}</li>
        <li>{t("ui.otomeForge.hearth.cookRulePress")}</li>
        <li>{t("ui.otomeForge.hearth.cookRuleResult", { fine: COOK_HITS.fine, delicious: COOK_HITS.delicious })}</li>
      </ul>
      <Meter label={t("ui.otomeForge.dates.todayStarlight")} value={caps.starlight.earned} max={caps.starlight.cap} />
      <Meter
        label={t("ui.otomeForge.dates.todayAffection", { name: li.name })}
        value={caps.affection.earned[li.id] ?? 0}
        max={caps.affection.cap}
      />
      <p className="of-activity-reward">
        <Star size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
        <span>
          {t("ui.otomeForge.hearth.cookPayRule", {
            starlight: STARLIGHT_EARNINGS.cookRound,
            delicious: STARLIGHT_EARNINGS.cookDelicious,
            affection: AFFECTION_EARNINGS.cookRound,
          })}
        </span>
      </p>
      <p className="of-cost">
        <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
        <span>{t("ui.otomeForge.hearth.cookCost")}</span>
      </p>
      <div className="of-actions of-actions--start">
        <button type="button" className="of-button of-button--primary" onClick={start}>
          {t("ui.otomeForge.hearth.cookStart")}
        </button>
        <button type="button" className="of-button of-button--quiet of-glass" onClick={onExit}>
          {t("ui.otomeForge.hearth.cookBack")}
        </button>
      </div>
    </section>
  );
}
