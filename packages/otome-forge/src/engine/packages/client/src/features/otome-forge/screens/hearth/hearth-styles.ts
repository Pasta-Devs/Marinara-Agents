// ──────────────────────────────────────────────
// Otome Hearth: the Hearth's styles (#2542): the room and who stands in it, Decorate's choices, Cook together's track,
// and the letters. theme/styles.ts otomeForgeStyles() adds HEARTH_RULES after HOME_RULES and DATES_RULES, whose
// figure (.of-figure), activity cards, meters and note paper it reuses.
// ──────────────────────────────────────────────
// The page scrolls like Games; nothing in it is wider than the stage. The room is a size container, so the figure's
// own cqw / cqh are the room's. What moves in Cook together (the marker, the pour, the plate, the time bars) is moved by
// the game (an inline style each frame), never by an animation, so the reduced-motion rules leave it to the game, which
// then moves it in steps, or (the plate) not at all (CookTogether.tsx).
import { PALETTE } from "../../theme/tokens";

const R = ".of-root";

export const HEARTH_RULES = `
/* The room: a 4:5 window onto her home, the drawing's own shape at every size, so the whole drawn room shows. It is
   never taller than most of the stage, so what she can do there shows under it: on a short stage it is narrower
   instead (58cqh tall at most, and four fifths of that wide). The painting fills it (cropped, never stretched); he
   stands in front, whole, toward its inline end (his art's own margin may run past the room's edge), without Home's
   glow behind him, which fogs a bright wall. */
${R} .of-hearth-home { gap: 10px; padding: 10px 10px 12px; }
${R} .of-hearth-room {
  --of-px: 0; --of-py: 0;
  position: relative; align-self: center; width: min(100%, 58cqh * 0.8); aspect-ratio: 4 / 5; overflow: clip;
  isolation: isolate; border-radius: 14px; container-type: size; background: #b98d62;
  box-shadow: 0 0 0 1px var(--of-border);
}
${R} .of-hearth-art {
  position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; object-position: 50% 62%;
  user-select: none; -webkit-user-drag: none;
}
${R} .of-hearth-room .of-figure {
  --of-figure-w: min(100cqh * 0.62, 84cqw);
  inset-inline-start: auto; inset-inline-end: -9cqw; top: auto; bottom: 0;
}
${R} .of-hearth-room .of-figure[data-art="look"] .of-figure-aura { display: none; }
/* Without a full-body look his medallion or cameo stands at the room's inline end, small. */
${R} .of-hearth-room .of-figure:is([data-art="none"], [data-art="avatar"]) {
  --of-medallion: min(84px, 27cqw, 44cqh);
  inset: 0; width: auto; aspect-ratio: auto; align-items: flex-end; justify-content: flex-end; padding: 0 7cqw 8cqh;
}
/* Cook together: the room gives its height to the game under it (a strip as wide as the section, cropped), and he
   steps closer (his head and shoulders), so his face shows while she plays. At 26cqh a round's track, status line and
   button show under it without scrolling, in the 306 × 542 frame of a 1280 × 720 window and on a 568 px phone stage. */
${R} .of-hearth-room[data-mode="cook"] { width: 100%; aspect-ratio: 16 / 10; max-height: 26cqh; }
${R} .of-hearth-room[data-mode="cook"] .of-figure {
  --of-figure-w: min(100cqh * 1.02, 60cqw); inset-inline-end: -4cqw; top: 4cqh; bottom: auto;
}
${R} .of-hearth-room[data-mode="cook"] .of-figure:is([data-art="none"], [data-art="avatar"]) { top: 0; bottom: 0; }
/* His line, beside him (aria-hidden: the room's live region says it once). */
${R} .of-hearth-bubble {
  position: absolute; z-index: 2; top: 8px; inset-inline-start: 8px; max-width: min(58%, 240px); margin: 0;
  padding: 9px 13px; border-radius: 18px 18px 6px 18px; pointer-events: none;
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.04rem; line-height: 1.25;
  box-shadow: inset 0 1px 0 var(--of-highlight), var(--of-panel-shadow),
    0 0 0 1px color-mix(in srgb, var(--of-li-accent) 45%, transparent);
  animation: of-rise 480ms var(--of-ease) both;
}
${R}[dir="rtl"] .of-hearth-bubble { border-radius: 18px 18px 18px 6px; }
${R} .of-hearth-who { font-family: var(--of-font-display); font-weight: 600; font-size: 1.18rem; line-height: 1.15; }
${R} .of-hearth-tools { align-items: flex-start; gap: 8px 10px; }
${R} .of-hearth-tools > .of-fieldset { margin-inline-start: auto; }
/* Paint / Repaint with what it paints right under it, so the cost is never read as Painted / Drawn's label. */
${R} .of-hearth-paint { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; }
${R} .of-hearth-paint > .of-cost { padding-inline-start: 4px; }
/* Who is home and Painted / Drawn: as tall as the buttons beside them (36 px), for a finger. */
${R} .of-hearth-home .of-pills--small .of-pill { min-height: 36px; }

/* Decorate and Spend time: what is chosen from scrolls by itself (.of-hearth-choices), so what stands above it (the
   title, Decorate's room) and under it (the cost line, Cancel and the action) stays on show. It reaches the window's
   own sides (across its 18 px padding), so a card's focus ring and the chosen card's glow are not cut beside it. On
   a stage too short for 96 px of choices the window scrolls as a whole, as every dialog does: the body's children
   become the window's own flex items (display: contents), each keeping its least height, so they never spill over the
   buttons under them. */
${R} .of-dialog-body:has(> .of-hearth-choices) { display: contents; }
${R} .of-hearth-choices {
  display: flex; flex-direction: column; gap: 10px; min-height: 96px; overflow-y: auto; overscroll-behavior: contain;
  margin-inline: -18px; padding: 2px 18px 6px; scrollbar-width: thin;
  scrollbar-color: var(--of-border-strong) transparent;
}
/* Decorate: the room drawn small above the choices (a quarter of the stage's height, so the choices still show under
   it), and each group's pieces as cards (native radios inside). */
${R} .of-hearth-preview {
  flex: none; align-self: center; height: clamp(110px, 25cqh, 240px); aspect-ratio: 4 / 5; overflow: clip;
  border-radius: 12px; box-shadow: 0 0 0 1px var(--of-border);
}
${R} .of-hearth-preview svg { display: block; width: 100%; height: 100%; }
${R} .of-hearth-options { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
${R} .of-hearth-option {
  position: relative; min-width: 0; min-height: 44px; display: flex; flex-direction: column; align-items: center;
  gap: 4px; padding: 8px 4px; border-radius: 16px; cursor: pointer; text-align: center;
  border: 1.5px solid transparent; background: var(--of-surface-hover);
  transition: border-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-hearth-option:hover { border-color: var(--of-border-strong); }
${R} .of-hearth-option[data-checked="true"] {
  border-color: rgb(230 201 138 / 0.85);
  background: linear-gradient(135deg, var(--of-tint-strong), rgb(230 201 138 / 0.14)), var(--of-surface);
  box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.5), 0 6px 18px var(--of-glow-soft);
}
${R} .of-hearth-option:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-hearth-option-art {
  display: block; width: 52px; height: 52px; filter: drop-shadow(0 3px 2px rgb(43 34 54 / 0.25));
}
${R} .of-hearth-option-art--empty { border-radius: 12px; border: 1.5px dashed var(--of-border-strong); filter: none; }
/* A name breaks at its spaces; inside a word only when that word alone is wider than the card, which holds a word of
   about fifteen letters in the narrowest window (two cards across the 306 px frame of a 1280 × 720 window). */
${R} .of-hearth-option-name {
  max-width: 100%; font-size: 0.76rem; font-weight: 700; line-height: 1.15; overflow-wrap: break-word;
}
${R} .of-hearth-option-note { font-size: 0.68rem; line-height: 1.15; color: var(--of-text-soft); }

/* Cook together: the steps as chips (a mark and words say how each went, never colour alone), the track with its
   bright zone and the marker the game moves, and one big button. */
${R} .of-cook { gap: 10px; }
${R} .of-cook .of-section-title:focus-visible { outline-offset: 4px; border-radius: 6px; }
${R} .of-cook-round { display: flex; flex-direction: column; gap: 10px; }
/* The chips share one line and keep it through the round: each takes its share of the row, as wide as its word needs
   (a word too long for it is cut short rather than wrap the row), and how a step went is a mark on the chip's corner,
   which takes no room. */
${R} .of-cook-steps { display: flex; gap: 4px; margin: 0; padding: 0; list-style: none; }
${R} .of-cook-step {
  position: relative; flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; justify-content: center;
  min-height: 26px; padding: 2px 6px; border-radius: 999px; font-size: 0.74rem; font-weight: 700;
  color: var(--of-text-soft); border: 1px solid var(--of-border); background: var(--of-surface-hover);
}
${R} .of-cook-step-name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
${R} .of-cook-step-mark {
  position: absolute; top: -6px; inset-inline-end: -3px; display: grid; place-items: center; width: 15px;
  height: 15px; border-radius: 50%; color: var(--of-text); background: var(--of-surface-solid);
  box-shadow: 0 0 0 1px var(--of-border-strong);
}
${R} .of-cook-step[data-state="now"] {
  color: var(--of-text); border-color: var(--of-champagne-text); box-shadow: 0 0 0 1px var(--of-champagne-text);
}
${R} .of-cook-step[data-state="hit"] {
  color: ${PALETTE.ink}; border-color: transparent; background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne});
}
${R} .of-cook-step[data-state="miss"] { text-decoration: line-through; }
${R} .of-cook-track {
  position: relative; height: 34px; margin: 6px 4px; border-radius: 999px;
  background: var(--of-input-bg); border: 1px solid var(--of-border-strong);
  box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.18);
}
${R} .of-cook-zone {
  position: absolute; inset-block: 3px; border-radius: 999px;
  background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne} 40%, ${PALETTE.rose});
  box-shadow: 0 0 12px var(--of-glow-soft);
}
/* The marker: the text colour with a ring of the surface around it, so it shows on the track and over the zone in
   both looks. */
${R} .of-cook-marker {
  position: absolute; inset-block: -6px; inset-inline-start: 0; inline-size: 6px; margin-inline-start: -3px;
  border-radius: 3px; background: var(--of-text);
  box-shadow: 0 0 0 1.5px var(--of-surface-solid), 0 2px 6px rgb(0 0 0 / 0.35);
}
${R} .of-cook-status { min-height: 1.35em; text-align: center; font-weight: 700; font-size: 0.92rem; }
${R} .of-cook-press {
  align-self: stretch; min-height: 56px; font-size: 1.1rem; touch-action: manipulation;
  -webkit-user-select: none; user-select: none;
}
/* Season's button is held down: no callout or selection on a long press. */
${R} .of-cook-hold { -webkit-touch-callout: none; }
${R} .of-cook-hint { text-align: center; }
/* #2722: the dish and the Sound and Vibration toggles share a line while a round plays. */
${R} .of-cook-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
${R} .of-cook-toggles { display: flex; flex: none; gap: 6px; }
/* Each step's picture, one height for all five, so the status line and the control stay put from step to step. Every
   picture is decoration for what the control and the status line say in words; the step moves what moves (inline
   styles), never an animation. */
${R} .of-cook-stage {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 96px;
}
${R} .of-cook-stage > .of-cook-track { align-self: stretch; }
/* The time left once a timed step has begun. */
${R} .of-cook-time {
  align-self: stretch; height: 6px; margin-inline: 4px; overflow: hidden; border-radius: 999px;
  background: var(--of-input-bg); box-shadow: inset 0 0 0 1px var(--of-border);
}
${R} .of-cook-time-left { display: block; height: 100%; inline-size: 100%; background: var(--of-champagne-text); }
/* Chop: a vegetable on the board, cut into a slice a chop. */
${R} .of-cook-board {
  display: flex; align-self: stretch; align-items: center; gap: 1px; height: 56px; padding: 10px 14px;
  border-radius: 14px; cursor: pointer; touch-action: manipulation; -webkit-user-select: none; user-select: none;
  background: linear-gradient(180deg, #d8ab79, #b98d62); box-shadow: inset 0 -3px 0 rgb(0 0 0 / 0.14);
}
${R} .of-cook-slice {
  flex: 1 1 0; height: 26px; border-radius: 8px; background: linear-gradient(180deg, #f6a25c, #e0763b);
  box-shadow: inset 0 -2px 0 rgb(0 0 0 / 0.12);
}
${R} .of-cook-slice[data-cut] { height: 22px; margin-inline: 2px; rotate: -10deg; }
/* Stir: the pot seen from above, its rim filling (a full ring is every turn asked for) and the spoon where it was. */
${R} .of-cook-pot {
  position: relative; width: 96px; aspect-ratio: 1; border-radius: 50%; cursor: grab; touch-action: none;
  -webkit-user-select: none; user-select: none;
  background: conic-gradient(${PALETTE.champagne} calc(var(--of-stir, 0) * 1turn), var(--of-input-bg) 0);
  box-shadow: 0 0 0 1px var(--of-border-strong), 0 4px 10px rgb(0 0 0 / 0.2);
}
${R} .of-cook-soup {
  position: absolute; inset: 8px; border-radius: 50%; background: radial-gradient(circle, #f1c47e, #cf8443);
  box-shadow: inset 0 2px 6px rgb(0 0 0 / 0.25);
}
${R} .of-cook-spoon { position: absolute; inset: 0; pointer-events: none; }
${R} .of-cook-spoon::after {
  content: ""; position: absolute; top: 50%; left: 50%; width: 14px; height: 14px; margin: -7px; border-radius: 50%;
  translate: 28px 0; background: var(--of-text); box-shadow: 0 0 0 2px var(--of-surface-solid);
}
/* Season: the pour fills the meter toward its band; the marker is the level. */
${R} .of-cook-fill {
  position: absolute; inset-block: 3px; inset-inline-start: 0; inline-size: 0; border-radius: 999px;
  background: color-mix(in srgb, var(--of-text) 28%, transparent);
}
/* Plate: the counter, the pan at its left end, the plate sliding along it and the dish (lifted while held). Placed
   from the left in any writing direction, as the arrow keys move the dish. */
${R} .of-cook-counter {
  position: relative; align-self: stretch; height: 80px; border-radius: 14px; overflow: clip; touch-action: none;
  -webkit-user-select: none; user-select: none; background: var(--of-input-bg);
  box-shadow: inset 0 0 0 1px var(--of-border-strong), inset 0 -18px 0 rgb(0 0 0 / 0.08);
}
${R} .of-cook-pan, ${R} .of-cook-plate, ${R} .of-cook-dish { position: absolute; translate: -50% 0; }
${R} .of-cook-pan {
  bottom: 12px; width: 16%; height: 12px; border-radius: 0 0 10px 10px; background: #3d3a44;
}
${R} .of-cook-plate {
  bottom: 8px; width: 24%; height: 14px; border-radius: 50%; background: #fbf7f2;
  box-shadow: inset 0 0 0 3px #e4dccf, 0 2px 4px rgb(0 0 0 / 0.25);
}
${R} .of-cook-dish {
  bottom: 18px; width: 13%; max-width: 64px; aspect-ratio: 2 / 1; border-radius: 50% 50% 40% 40% / 70% 70% 30% 30%;
  cursor: grab; background: linear-gradient(180deg, #f3dcaa, ${PALETTE.champagne});
  box-shadow: 0 0 0 1.5px var(--of-surface-solid), 0 2px 4px rgb(0 0 0 / 0.3);
}
${R} .of-cook-dish[data-held] { bottom: 40px; cursor: grabbing; box-shadow: 0 0 0 1.5px var(--of-text), 0 10px 12px rgb(0 0 0 / 0.3); }

/* Letters: today's, sealed; the one being read, on the note's paper (its own ink in both looks); the kept ones. */
${R} .of-hearth-letter-sealed {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; padding: 12px; border-radius: 16px;
  background: var(--of-tint); border-inline-start: 3px solid var(--of-li-accent, ${PALETTE.rose});
}
${R} .of-hearth-letter-seal { flex: none; color: var(--of-accent-text); }
${R} .of-hearth-letter-sealed-text {
  flex: 1 1 160px; min-width: 0; font-family: var(--of-font-display); font-weight: 600; font-size: 1.16rem;
  line-height: 1.15; overflow-wrap: anywhere;
}
/* What opening it costs: the card's whole width, under the line and its button (it comes before the button in the
   document, so it is read first). */
${R} .of-hearth-letter-sealed > .of-cost { order: 1; flex: 1 1 100%; }
${R} .of-hearth-letter-sealed > .of-button { min-height: 44px; }
${R} .of-hearth-letters .of-button--text { min-height: 36px; }
${R} .of-hearth-letter-paper {
  --of-focus: #8E3F5E; --of-paper-ink: #3a2a42;
  display: flex; flex-direction: column; gap: 10px; padding: 16px 16px 14px; border-radius: 4px 16px 6px 18px;
  color: var(--of-paper-ink);
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / 0.9), transparent 60%),
    linear-gradient(170deg, #fffaf2 0%, #fbf1e6 60%, #f6e6dc 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.8), 0 10px 24px rgb(8 4 24 / 0.26), 0 2px 6px rgb(8 4 24 / 0.16);
}
${R} .of-hearth-letter-paper .of-note-from:focus { outline: none; }
${R} .of-hearth-letter-paper .of-note-from:focus-visible {
  outline: 2px solid var(--of-focus); outline-offset: 4px; border-radius: 4px;
}
${R} .of-hearth-letter-text {
  white-space: pre-line; overflow-wrap: anywhere; font-family: var(--of-font-hand); font-weight: 500;
  font-size: 1.42rem; line-height: 1.2;
}
${R} .of-hearth-letter-paper .of-note-sign { align-self: flex-end; }
${R} .of-hearth-letter-paper .of-note-button { align-self: flex-start; min-height: 36px; }
/* His drawing, a sheet of its own tucked in with the letter. */
${R} .of-hearth-letter-drawing {
  display: block; align-self: center; width: min(100%, 300px); height: auto; padding: 6px; border-radius: 3px;
  background: #fff; box-shadow: 0 3px 10px rgb(8 4 24 / 0.22); rotate: -1.5deg;
}
${R} .of-hearth-letter-drawn { display: flex; flex-direction: column; gap: 8px; }
${R} .of-hearth-letter-list {
  display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none;
}
${R} .of-hearth-letter-row {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 6px 12px; border-radius: 14px;
  cursor: pointer; text-align: start; border-inline-start: 3px solid var(--of-li-accent, ${PALETTE.rose});
}
${R} :is(.of-hearth-letter-row:hover, .of-hearth-letter-row[aria-expanded="true"]) {
  background: var(--of-surface-strong);
}
${R} .of-hearth-letter-row svg { flex: none; color: var(--of-accent-text); }
${R} .of-hearth-letter-row-name { flex: 1; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
${R} .of-hearth-letter-row-day {
  flex: none; font-size: 0.78rem; font-variant-numeric: tabular-nums; color: var(--of-text-soft);
}
`;
