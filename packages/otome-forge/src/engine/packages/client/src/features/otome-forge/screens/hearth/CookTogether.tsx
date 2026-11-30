// ──────────────────────────────────────────────
// Otome Hearth: Cook together (#2542), a mini-game at her home with the guest who is there. Pick a dish, then five
// timed presses (chop, stir, season, flip, plate): a marker crosses a track, faster each time, and each press lands
// when the marker is inside the bright zone, which shrinks. Two good presses make a fine dish, four a delicious one.
// A round makes no model call and paints nothing: the rules are SH/hearth.ts (pure, seeded per round), and his
// reactions are built-in lines in the player's language with one of his faces, shown on him in the room above (the
// Hearth's own figure). During a rupture he says one of Home's cold lines once, and nothing else: whether one stands,
// and those lines, come with the Hearth's view (GET /hearth), never from the Games view, whose read queues drawings,
// lines and kitten paints.
// ──────────────────────────────────────────────
// Play: one button, named for the step. It presses on pointer down, on Space or Enter as the key goes down, and on a
// click with no pointer or key behind it (a screen reader), so the press is judged the moment it is made. A press not
// made within COOK_PRESS_SECONDS is a miss, and the round moves on. Every press says in words how it went (a status
// line and the step list, never colour alone). The marker is play, not decoration, so only the system's reduced motion
// changes it, as the Claw Machine's: it then moves in steps (REDUCED_PLACES across the track, fewer than the smallest
// zone is wide, so every zone can still be hit) and the press is judged by the place shown: the one the last frame
// drew, never a step the marker has not been drawn at yet.
//
// POST /runs/:run/hearth/cook {gameId, li, dish, hits} → CookFinishResult pays the round once (S/minigames/cook.ts):
// the round id is made when the round starts, so Try again after a lost answer sends the same round and is never paid
// twice. It pays Starlight and affection within today's activity caps, which limit rewards, never play.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, Sparkles, Star, X } from "lucide-react";
import { useOtomeApi } from "../../api";
import { hearthQueryKey } from "../../hooks/use-hearth";
import { runPath, useReducedMotion } from "../../hooks/use-reader";
import { patchRun, runQueryKey } from "../../hooks/use-run";
import { pickLine } from "../../lib/tap-mood";
import type { RunLiView } from "../../shared/api-types";
import { AFFECTION_EARNINGS, STARLIGHT_EARNINGS } from "../../shared/economy";
import type { Face } from "../../shared/faces";
import {
  COOK_DISHES,
  COOK_HITS,
  COOK_PRESS_SECONDS,
  COOK_STEPS,
  cookHit,
  cookMarker,
  cookResult,
  cookZones,
  type CookDish,
  type CookFinishInput,
  type CookFinishResult,
  type CookResult,
  type CookStep,
  type HearthView,
} from "../../shared/hearth";
import { coldPool, finishOnce, newRoundId, newSeed } from "../dates/ClawMachine";
import { Meter, playQueryKey } from "../dates/DatesHub";
import { Pills } from "../setup/parts";

/** A judged press stays on show this long before the next step (or the result). */
const PAUSE_MS = 1100;
/** Under the system's reduced motion the marker stands in one of this many places across the track (see the header). */
const REDUCED_PLACES = 12;

// ── Names and his lines (literal keys, so the locale validator sees each one) ──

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
  flip: "ui.otomeForge.hearth.cookStepFlip",
  plate: "ui.otomeForge.hearth.cookStepPlate",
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

/** What he reacts to: the round starting, a press, and how the dish came out. */
type Moment = "start" | "hit" | "miss" | CookResult;
// His built-in lines: no pronouns and no questions, as the catalog's lines for the other games.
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

/** How he reacts: the face he makes and the line he says (null for none), shown on him in the room. */
export interface CookReaction {
  face: Face | "";
  line: string | null;
}

// ── A round's five presses ──

interface CookRoundProps {
  seed: number;
  /** The system asks for reduced motion: the marker moves in steps. */
  reduced: boolean;
  onMoment: (moment: Moment) => void;
  onDone: (hits: boolean[]) => void;
}

function CookRound({ seed, reduced, onMoment, onDone }: CookRoundProps) {
  const { t } = useTranslation();
  const zones = useMemo(() => cookZones(seed), [seed]);
  const [hits, setHits] = useState<boolean[]>([]);
  /** The press just made, while it stays on show: how it went and where the marker stood. */
  const [judged, setJudged] = useState<{ hit: boolean; at: number } | null>(null);
  const [status, setStatus] = useState("");
  const markerRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const startedAt = useRef(0);
  /** Where the marker was last drawn in the step on show. */
  const shownAt = useRef(0);
  /** True only while a press can still be made in the step on show. */
  const aiming = useRef(false);
  const hintId = useId();
  const listId = useId();
  // The step on show: the one just judged while it pauses, else the next one to press.
  const step = judged ? hits.length - 1 : hits.length;
  const stepName = t(STEP_KEYS[COOK_STEPS[step] ?? "plate"]);

  /** Where the marker is shown `seconds` into the step, which is also where a press is judged. */
  const placeAt = useCallback(
    (seconds: number) => {
      const place = cookMarker(step, seconds);
      return reduced ? Math.round(place * REDUCED_PLACES) / REDUCED_PLACES : place;
    },
    [reduced, step],
  );

  const judge = (hit: boolean, late: boolean, at: number) => {
    if (!aiming.current) return;
    aiming.current = false;
    if (markerRef.current) markerRef.current.style.insetInlineStart = `${at * 100}%`;
    setHits((current) => [...current, hit]);
    setJudged({ hit, at });
    setStatus(
      t(
        hit ? "ui.otomeForge.hearth.cookHit" : late ? "ui.otomeForge.hearth.cookLate" : "ui.otomeForge.hearth.cookMiss",
        { step: stepName },
      ),
    );
    onMoment(hit ? "hit" : "miss");
  };
  // The frame loop and the timers call the newest of these.
  const judgeRef = useRef(judge);
  judgeRef.current = judge;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // The step's marker: it runs from the moment the step shows until a press or the step's time is up.
  const waiting = judged !== null;
  useEffect(() => {
    if (waiting || step >= COOK_STEPS.length) return;
    startedAt.current = performance.now();
    shownAt.current = placeAt(0);
    aiming.current = true;
    let frame = 0;
    const tick = () => {
      const seconds = (performance.now() - startedAt.current) / 1000;
      const place = placeAt(seconds);
      if (seconds >= COOK_PRESS_SECONDS) {
        judgeRef.current(false, true, place);
        return;
      }
      if (markerRef.current) markerRef.current.style.insetInlineStart = `${place * 100}%`;
      shownAt.current = place;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      aiming.current = false;
    };
  }, [placeAt, step, waiting]);

  // A judged press stays on show, then the next step begins, or the round ends.
  useEffect(() => {
    if (!judged) return;
    const timer = setTimeout(() => {
      if (hits.length >= COOK_STEPS.length) onDoneRef.current(hits);
      else setJudged(null);
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [hits, judged]);

  // Start cooking left with the intro: the press button takes focus, so the keyboard plays at once.
  useEffect(() => buttonRef.current?.focus({ preventScroll: true }), []);

  const press = () => {
    if (!aiming.current) return;
    const seconds = (performance.now() - startedAt.current) / 1000;
    // The step's time can be up before a frame has seen it: a press made then is the late miss the frame loop would
    // call, never a hit. The loop keeps its own check, for a step nobody presses.
    if (seconds >= COOK_PRESS_SECONDS) {
      judge(false, true, placeAt(seconds));
      return;
    }
    // In steps (reduced motion) the press is judged where the marker shows, not at a step it has not been drawn at yet.
    const at = reduced ? shownAt.current : placeAt(seconds);
    const zone = zones[step];
    judge(!!zone && cookHit(zone, at), false, at);
  };

  const zone = zones[step];
  return (
    <div className="of-cook-round">
      <ol id={listId} className="of-cook-steps" aria-label={t("ui.otomeForge.hearth.cookStepsLabel")}>
        {COOK_STEPS.map((name, index) => {
          const state: StepState =
            index < hits.length ? (hits[index] ? "hit" : "miss") : index === step ? "now" : "next";
          return (
            <li
              key={name}
              className="of-cook-step"
              data-state={state}
              aria-current={state === "now" ? "step" : undefined}
            >
              <span className="of-cook-step-name">{t(STEP_KEYS[name])}</span>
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
      {/* A new track for each step, so its marker starts from the track's start. */}
      <div
        key={step}
        className="of-cook-track"
        data-judged={judged ? (judged.hit ? "hit" : "miss") : undefined}
        aria-hidden="true"
      >
        {zone ? (
          <span
            className="of-cook-zone"
            style={{ insetInlineStart: `${zone.start * 100}%`, inlineSize: `${zone.width * 100}%` }}
          />
        ) : null}
        <span
          ref={markerRef}
          className="of-cook-marker"
          style={judged ? { insetInlineStart: `${judged.at * 100}%` } : undefined}
        />
      </div>
      <p className="of-cook-status" role="status">
        {status}
      </p>
      <button
        ref={buttonRef}
        type="button"
        className="of-button of-button--primary of-cook-press"
        aria-describedby={hintId}
        aria-disabled={waiting}
        onPointerDown={(event) => {
          if (event.button === 0) press();
        }}
        onKeyDown={(event) => {
          if (event.key !== " " && event.key !== "Enter") return;
          // The key press is the press: no click follows it, and a held key presses once.
          event.preventDefault();
          if (!event.repeat) press();
        }}
        onKeyUp={(event) => {
          if (event.key === " " || event.key === "Enter") event.preventDefault();
        }}
        onClick={(event) => {
          // A click with no pointer behind it (a screen reader's): the pointer and the keys pressed already.
          if (event.detail === 0) press();
        }}
      >
        {stepName}
      </button>
      <p id={hintId} className="of-hint of-cook-hint">
        {t("ui.otomeForge.hearth.cookHint")}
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
  /** His reaction, for the figure in the room; null as the game leaves. */
  onReact: (reaction: CookReaction | null) => void;
  /** The intro, a round or its result has just come on show: the Hearth brings the room above it into view. */
  onShow: () => void;
  onExit: () => void;
}

export function CookTogether({ runKey, li, caps, rupture, cold, onReact, onShow, onExit }: CookTogetherProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  // The marker is play, not decoration: only the system's reduced motion changes how it moves.
  const reduced = useReducedMotion({ ambient: false });
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [dish, setDish] = useState<CookDish>(COOK_DISHES[0]);
  const [finish, setFinish] = useState<{ id: string; result?: CookFinishResult; error?: unknown } | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const lastLine = useRef<string | null>(null);
  const onReactRef = useRef(onReact);
  onReactRef.current = onReact;
  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;

  // The panel replaced the room's activities: its heading takes focus, and again when a round's result shows (a
  // round's own button takes it while it plays). Each time, the room comes into view above it, so he shows.
  const shown = phase.kind;
  useEffect(() => {
    if (shown !== "play") titleRef.current?.focus({ preventScroll: true });
    onShowRef.current();
  }, [shown]);
  // His reaction leaves the room with the game.
  useEffect(() => () => onReactRef.current(null), []);

  const moment = (kind: Moment) => {
    if (rupture) {
      const said =
        kind === "start"
          ? pickLine(
              coldPool((key) => t(key), { cold }),
              null,
            )
          : null;
      onReact({ face: "cold", line: said });
      return;
    }
    const line = pickLine(
      LINES[kind].map((key) => t(key)),
      lastLine.current,
    );
    lastLine.current = line;
    onReact({ face: MOMENT_FACES[kind], line });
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
  // lines go to the track, the status line and the button, which then show without scrolling on the shortest stages.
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
        <p className="of-hint">{t("ui.otomeForge.hearth.cookMaking", { dish: t(DISH_KEYS[phase.dish]) })}</p>
        <CookRound
          key={phase.id}
          seed={phase.seed}
          reduced={reduced}
          onMoment={moment}
          onDone={(hits) => {
            send(phase.id, phase.dish, hits);
            setPhase({ kind: "result", id: phase.id, dish: phase.dish, hits });
            moment(cookResult(hits));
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
