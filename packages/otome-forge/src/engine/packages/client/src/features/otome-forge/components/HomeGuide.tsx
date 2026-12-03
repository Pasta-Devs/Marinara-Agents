// ──────────────────────────────────────────────
// Otome Hearth: Home's guide (#2592). The question mark in Home's top bar opens it, and nothing else does: a short walk
// through every button and option on Home, one at a time, in reading order: the top bar, his note, the figure, the
// nameplate, the rail, then the dock. Each control carries `data-of-guide`, and a step whose control is not on the page
// or not laid out (no note today, Wish gone from an ended story) is left out, so "n of N" counts only what shows. A
// locked control (Goodnight, the Hearth's door, Wish, Games) adds the words it already says for itself, read from its
// own description, so the guide always says what opens it in this story. Fullscreen is titled by its own name, which
// the Engine gives it and which says whether it enters or leaves.
// It renders in the stage's layer (Stage.tsx), over the top bar, Home and the dock, as a dialog does, and makes the
// stage body inert the same way; Stop the toys (HapticsStop.tsx) stays above it. The spotlight is a padded hole in the
// dim, ringed in the accent; the bubble goes below the control when it fits, else above, else beside it, and always 12
// px inside the stage. Both are measured again on resize, on scroll and when the control, the bubble or the stage
// changes size, and glide between steps (not under reduced motion, whose rule stops every transition in styles.ts).
// While the Engine hides Otome Hearth (display: none behind its Bot Browser), nothing is laid out: the guide waits on its
// step and is measured again as the stage comes back. A guide left with no step closes, so the stage is never inert
// with no guide on it.
// A tap or click anywhere outside the bubble is Next, on the stage or on the backdrop around it; Escape closes; the
// arrow keys step; Tab stays in the bubble; focus sits on Next and goes back to the question mark on close.
// ──────────────────────────────────────────────
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Lock, X } from "lucide-react";
import { trapTab } from "./Dialog";
import { useStageLayer } from "./Stage";

interface GuideStep {
  /** The control's `data-of-guide`. */
  target: string;
  /** The title's key; none where the control's own name is the title. */
  title?: string;
  text: string;
}

/** Every step, in reading order; the figure's is his or hers, whichever stands on Home. */
const STEPS: readonly GuideStep[] = [
  { target: "home", title: "ui.otomeForge.common.screenHome", text: "ui.otomeForge.homeGuide.homeText" },
  { target: "starlight", title: "ui.otomeForge.common.starlight", text: "ui.otomeForge.homeGuide.starlightText" },
  { target: "guide", title: "ui.otomeForge.homeGuide.open", text: "ui.otomeForge.homeGuide.guideText" },
  { target: "fullscreen", text: "ui.otomeForge.homeGuide.fullscreenText" },
  { target: "settings", title: "ui.otomeForge.common.screenSettings", text: "ui.otomeForge.homeGuide.settingsText" },
  { target: "note", title: "ui.otomeForge.home.noteFrom", text: "ui.otomeForge.homeGuide.noteText" },
  { target: "figure-him", title: "ui.otomeForge.home.tapGroup", text: "ui.otomeForge.homeGuide.figureHimText" },
  { target: "figure-me", title: "ui.otomeForge.homeGuide.figureMeTitle", text: "ui.otomeForge.homeGuide.figureMeText" },
  {
    target: "nameplate",
    title: "ui.otomeForge.homeGuide.nameplateTitle",
    text: "ui.otomeForge.homeGuide.nameplateText",
  },
  { target: "him-me", title: "ui.otomeForge.homeGuide.himMeTitle", text: "ui.otomeForge.homeGuide.himMeText" },
  { target: "messages", title: "ui.otomeForge.common.screenPhone", text: "ui.otomeForge.homeGuide.messagesText" },
  { target: "rough-day", title: "ui.otomeForge.home.roughDay", text: "ui.otomeForge.homeGuide.roughDayText" },
  { target: "who-is-home", title: "ui.otomeForge.home.whoIsHome", text: "ui.otomeForge.homeGuide.whoIsHomeText" },
  { target: "remind", title: "ui.otomeForge.common.screenRemind", text: "ui.otomeForge.homeGuide.remindText" },
  { target: "thoughts", title: "ui.otomeForge.home.thoughts", text: "ui.otomeForge.homeGuide.thoughtsText" },
  { target: "goodnight", title: "ui.otomeForge.home.goodnight", text: "ui.otomeForge.homeGuide.goodnightText" },
  { target: "hearth", title: "ui.otomeForge.common.screenHearth", text: "ui.otomeForge.homeGuide.hearthText" },
  { target: "dock-story", title: "ui.otomeForge.common.screenStory", text: "ui.otomeForge.homeGuide.storyText" },
  { target: "dock-dates", title: "ui.otomeForge.common.screenDates", text: "ui.otomeForge.homeGuide.gamesText" },
  { target: "dock-wish", title: "ui.otomeForge.common.screenWish", text: "ui.otomeForge.homeGuide.wishText" },
  {
    target: "dock-wardrobe",
    title: "ui.otomeForge.common.screenWardrobe",
    text: "ui.otomeForge.homeGuide.wardrobeText",
  },
  { target: "dock-album", title: "ui.otomeForge.common.screenAlbum", text: "ui.otomeForge.homeGuide.albumText" },
];

/** Room around the control inside the spotlight, the bubble's distance from it, and its least margin to the stage. */
const PAD = 6;
const GAP = 10;
const MARGIN = 12;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Layout {
  spot: Box;
  radius: string;
  bubble: { left: number; top: number };
  /** False for the first place it takes, which it jumps to: it glides only from one step to the next. */
  settled: boolean;
}

/** A step's control on the stage, when it shows. */
function find(body: HTMLElement, target: string): HTMLElement | null {
  const element = body.querySelector<HTMLElement>(`[data-of-guide="${target}"]`);
  return element && element.getClientRects().length > 0 ? element : null;
}

/** What a locked control says opens it (its own description), or null while it is not locked. */
function lockOf(element: HTMLElement | null): string | null {
  if (element?.getAttribute("aria-disabled") !== "true") return null;
  const id = element.getAttribute("aria-describedby");
  const words = id ? (element.getRootNode() as Document | ShadowRoot).getElementById(id)?.textContent : null;
  return words?.trim() || null;
}

/** Where the bubble goes beside the spotlight in an area of `area`: below, above, beside it, else over it, inside. */
function place(spot: Box, size: { width: number; height: number }, area: DOMRect, rtl: boolean) {
  const clampX = (x: number) => Math.max(MARGIN, Math.min(x, area.width - MARGIN - size.width));
  const clampY = (y: number) => Math.max(MARGIN, Math.min(y, area.height - MARGIN - size.height));
  const centred = clampX(spot.left + spot.width / 2 - size.width / 2);
  const below = spot.top + spot.height + GAP;
  if (below + size.height <= area.height - MARGIN) return { left: centred, top: below };
  const above = spot.top - GAP - size.height;
  if (above >= MARGIN) return { left: centred, top: above };
  const middle = clampY(spot.top + spot.height / 2 - size.height / 2);
  const after = spot.left + spot.width + GAP;
  const before = spot.left - GAP - size.width;
  const fitsAfter = after + size.width <= area.width - MARGIN;
  const fitsBefore = before >= MARGIN;
  // Beside it, at the inline end first (the left in right-to-left).
  if (rtl ? fitsBefore : fitsAfter) return { left: rtl ? before : after, top: middle };
  if (rtl ? fitsAfter : fitsBefore) return { left: rtl ? after : before, top: middle };
  // Nowhere clear of it (a tall figure on a small phone): over its edge on the roomier side, still inside the stage.
  const roomBelow = area.height - spot.top - spot.height;
  return { left: centred, top: roomBelow >= spot.top ? clampY(area.height) : MARGIN };
}

const sameBox = (a: Box, b: Box) =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

interface HomeGuideProps {
  /** The love interest on Home, whom several steps name. */
  name: string;
  onClose: () => void;
}

export function HomeGuide({ name, onClose }: HomeGuideProps) {
  const { t } = useTranslation();
  const stage = useStageLayer();
  const bubbleRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();
  const lockId = useId();
  // The steps whose control shows as the guide opens (the stage body is inert while it is open, so they stay).
  const [steps, setSteps] = useState<readonly GuideStep[]>(() =>
    stage ? STEPS.filter((step) => find(stage.body, step.target)) : [],
  );
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  // A polite live region says each step after the first, which the dialog's own name and description say as it opens.
  const [said, setSaid] = useState("");
  const step = steps[index];

  const measure = useCallback(() => {
    if (!stage || !step) return;
    const area = stage.layer.getBoundingClientRect();
    // Hidden by the Engine, no control has a box: the step stays, and the layer's observer brings it back.
    if (!area.width || !area.height) return;
    let target = find(stage.body, step.target);
    if (!target) {
      // Its control went while the guide was open (Home read again): the next step still here takes its place.
      const left = STEPS.filter((entry) => find(stage.body, entry.target));
      const at = left.findIndex((entry) => STEPS.indexOf(entry) > STEPS.indexOf(step));
      setSteps(left);
      setIndex(at < 0 ? left.length - 1 : at);
      return;
    }
    let rect = target.getBoundingClientRect();
    // A control scrolled out of view (Home's rail on a short phone) comes into view first.
    if (rect.top < area.top || rect.bottom > area.bottom || rect.left < area.left || rect.right > area.right) {
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
      target = find(stage.body, step.target) ?? target;
      rect = target.getBoundingClientRect();
    }
    const spot: Box = {
      left: Math.round(rect.left - area.left - PAD),
      top: Math.round(rect.top - area.top - PAD),
      width: Math.round(rect.width + 2 * PAD),
      height: Math.round(rect.height + 2 * PAD),
    };
    const corner = getComputedStyle(target).borderTopLeftRadius;
    const radius = corner.endsWith("%") ? "999px" : `${Math.max(parseFloat(corner) || 0, 10) + PAD}px`;
    const bubble = bubbleRef.current;
    const size = { width: bubble?.offsetWidth ?? 0, height: bubble?.offsetHeight ?? 0 };
    const at = place(spot, size, area, getComputedStyle(stage.layer).direction === "rtl");
    const placed = { left: Math.round(at.left), top: Math.round(at.top) };
    setLayout((previous) =>
      previous &&
      sameBox(previous.spot, spot) &&
      previous.radius === radius &&
      previous.bubble.left === placed.left &&
      previous.bubble.top === placed.top
        ? previous
        : { spot, radius, bubble: placed, settled: previous !== null },
    );
  }, [stage, step]);

  useLayoutEffect(() => measure(), [measure]);
  // Focus starts on Next and comes back to it on each step.
  useLayoutEffect(() => nextRef.current?.focus({ preventScroll: true }), [index]);

  // Measured again as the stage, the control or the bubble changes size, the window resizes or anything scrolls.
  useEffect(() => {
    if (!stage || !step) return;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(later);
    for (const element of [stage.layer, find(stage.body, step.target), bubbleRef.current]) {
      if (element) observer.observe(element);
    }
    const root = stage.layer.closest(".of-root") ?? stage.layer;
    window.addEventListener("resize", later);
    root.addEventListener("scroll", later, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", later);
      root.removeEventListener("scroll", later, true);
    };
  }, [stage, step, measure]);

  // Everything under it is inert while it is open; focus then goes back to the question mark that opened it (found
  // again: Safari never focuses a button it presses).
  useEffect(() => {
    if (!stage) return;
    stage.body.inert = true;
    // A click on the backdrop around the stage (a wide window) is Next too.
    const root = stage.layer.closest(".of-root");
    const area = stage.layer.parentElement;
    const outside = (event: Event) => {
      if (area && !area.contains(event.target as Node)) nextRef.current?.click();
    };
    root?.addEventListener("click", outside);
    return () => {
      root?.removeEventListener("click", outside);
      stage.body.inert = false;
      stage.body.querySelector<HTMLElement>('[data-of-guide="guide"]')?.focus({ preventScroll: true });
    };
  }, [stage]);

  // No step left (every control on Home gone while it was open): it closes, rather than keep the stage inert.
  useEffect(() => {
    if (stage && !step) onClose();
  }, [stage, step, onClose]);

  if (!stage || !step) return null;

  const wordsOf = (entry: GuideStep) => {
    const control = find(stage.body, entry.target);
    return {
      title: entry.title ? t(entry.title, { name }) : (control?.getAttribute("aria-label") ?? ""),
      text: t(entry.text, { name }),
      lock: lockOf(control),
    };
  };
  const words = wordsOf(step);
  const count = (at: number) => t("ui.otomeForge.homeGuide.count", { step: at + 1, total: steps.length });
  const last = index === steps.length - 1;

  const go = (to: number) => {
    if (to >= steps.length) return onClose();
    const next = steps[to];
    if (!next || to === index) return;
    // Focus is on Next before Back can leave with the first step, so it never drops out of the dialog and back in,
    // which would read the step a second time.
    nextRef.current?.focus({ preventScroll: true });
    setIndex(to);
    const { title, text, lock } = wordsOf(next);
    setSaid(t("ui.otomeForge.homeGuide.announce", { count: count(to), title, text: lock ? `${text} ${lock}` : text }));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      // Stopped here, so nothing else on the page (the dock's lock note, the Engine) closes with it.
      event.stopPropagation();
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const forward = getComputedStyle(stage.layer).direction === "rtl" ? "ArrowLeft" : "ArrowRight";
      // The arrows step within the guide; only Done and Escape close it.
      go(Math.min(index + (event.key === forward ? 1 : -1), steps.length - 1));
      return;
    }
    if (bubbleRef.current) trapTab(event, bubbleRef.current);
  };

  const closeLabel = t("ui.otomeForge.homeGuide.close");
  return createPortal(
    // The catch over the whole stage: a tap anywhere on it is Next, and never reaches the control beneath. It keeps
    // focus on Next (no mousedown focus), so the keys go on working after a tap.
    <div className="of-guide" onClick={() => go(index + 1)} onMouseDown={(event) => event.preventDefault()}>
      {layout ? (
        <div
          className="of-guide-spot"
          aria-hidden="true"
          style={{ ...layout.spot, borderRadius: layout.radius }}
          data-target={step.target}
        />
      ) : null}
      <div
        ref={bubbleRef}
        className="of-guide-bubble of-glass of-glass--strong"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={words.lock ? `${textId} ${lockId}` : textId}
        tabIndex={-1}
        data-settled={layout?.settled ? "true" : undefined}
        style={layout ? layout.bubble : { left: MARGIN, top: MARGIN, opacity: 0 }}
        onKeyDown={onKeyDown}
        // Its own presses act once: none of them is also the catch's Next.
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* Three rows at most beside the words, so it fits clear of a control halfway down a 320 x 568 phone. */}
        <div className="of-guide-head">
          <h2 id={titleId} className="of-guide-title">
            {words.title}
          </h2>
          <button
            type="button"
            className="of-icon-button of-guide-close"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <X size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
        <p id={textId} className="of-guide-text">
          {words.text}
        </p>
        {words.lock ? (
          <p id={lockId} className="of-guide-lock">
            <Lock size={13} strokeWidth={2.4} aria-hidden="true" />
            <span>{words.lock}</span>
          </p>
        ) : null}
        <div className="of-guide-actions">
          <p className="of-guide-count">{count(index)}</p>
          {index > 0 ? (
            <button
              type="button"
              className="of-button of-button--quiet of-button--small of-glass"
              onClick={() => go(index - 1)}
            >
              {t("ui.otomeForge.common.back")}
            </button>
          ) : null}
          <button
            ref={nextRef}
            type="button"
            className="of-button of-button--primary of-button--small"
            onClick={() => go(index + 1)}
          >
            {last ? t("ui.otomeForge.homeGuide.done") : t("ui.otomeForge.homeGuide.next")}
          </button>
        </div>
        <p className="of-visually-hidden" aria-live="polite">
          {said}
        </p>
      </div>
    </div>,
    stage.layer,
  );
}
