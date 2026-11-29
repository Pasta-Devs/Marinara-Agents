// ──────────────────────────────────────────────
// Otome Hearth: the Hearth's styles (#2542): the room and who stands in it, Decorate's choices, Cook together's track,
// and the letters. theme/styles.ts otomeForgeStyles() adds HEARTH_RULES after HOME_RULES and DATES_RULES, whose
// figure (.of-figure), activity cards, meters and note paper it reuses.
// ──────────────────────────────────────────────
// The page scrolls like Games; nothing in it is wider than the stage. The room is a size container, so the figure's
// own cqw / cqh are the room's. Cook together's marker is moved by the game (an inline style each frame), never by an
// animation, so the reduced-motion rules leave it to the game, which then moves it in steps (CookTogether.tsx).
import { PALETTE } from "../../theme/tokens";

const R = ".of-root";

export const HEARTH_RULES = `
/* The room: a 4:5 window onto her home, never taller than most of the stage, so what she can do there shows under it.
   The painting or the drawing fills it (cropped, never stretched); he stands in front, whole, toward its inline end
   (his art's own margin may run past the room's edge), without Home's glow behind him, which fogs a bright wall. */
${R} .of-hearth-home { gap: 10px; padding: 10px 10px 12px; }
${R} .of-hearth-room {
  --of-px: 0; --of-py: 0;
  position: relative; width: 100%; aspect-ratio: 4 / 5; max-height: 58cqh; overflow: clip; isolation: isolate;
  border-radius: 14px; container-type: size; background: #b98d62; box-shadow: 0 0 0 1px var(--of-border);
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
/* Cook together: the room gives its height to the game under it, and he steps closer (his head and shoulders), so his
   face shows while she plays. */
${R} .of-hearth-room[data-mode="cook"] { aspect-ratio: 16 / 10; max-height: 34cqh; }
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
${R} .of-hearth-tools { gap: 8px 10px; }
${R} .of-hearth-tools > .of-fieldset { margin-inline-start: auto; }

/* Decorate: the room drawn small above the choices, and each group's pieces as cards (native radios inside). */
${R} .of-hearth-preview {
  align-self: center; width: min(100%, 200px); aspect-ratio: 4 / 5; overflow: clip; border-radius: 12px;
  box-shadow: 0 0 0 1px var(--of-border);
}
${R} .of-hearth-preview svg { display: block; width: 100%; height: 100%; }
${R} .of-hearth-options { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
${R} .of-hearth-option {
  position: relative; min-width: 0; min-height: 44px; display: flex; flex-direction: column; align-items: center;
  gap: 4px; padding: 8px 6px; border-radius: 16px; cursor: pointer; text-align: center;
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
${R} .of-hearth-option-name {
  max-width: 100%; font-size: 0.78rem; font-weight: 700; line-height: 1.15; overflow-wrap: anywhere;
}
${R} .of-hearth-option-note { font-size: 0.68rem; line-height: 1.15; color: var(--of-text-soft); }

/* Cook together: the steps as chips (a mark and words say how each went, never colour alone), the track with its
   bright zone and the marker the game moves, and one big button. */
${R} .of-cook { gap: 10px; }
${R} .of-cook .of-section-title:focus-visible { outline-offset: 4px; border-radius: 6px; }
${R} .of-cook-round { display: flex; flex-direction: column; gap: 10px; }
${R} .of-cook-steps { display: flex; flex-wrap: wrap; gap: 5px; margin: 0; padding: 0; list-style: none; }
${R} .of-cook-step {
  display: inline-flex; align-items: center; gap: 4px; min-height: 26px; padding: 2px 9px; border-radius: 999px;
  font-size: 0.74rem; font-weight: 700; color: var(--of-text-soft);
  border: 1px solid var(--of-border); background: var(--of-surface-hover);
}
${R} .of-cook-step svg { flex: none; }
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
${R} .of-cook-hint { text-align: center; }

/* Letters: today's, sealed; the one being read, on the note's paper (its own ink in both looks); the kept ones. */
${R} .of-hearth-letter-sealed {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; padding: 12px; border-radius: 16px;
  background: var(--of-tint); border-inline-start: 3px solid var(--of-li-accent, ${PALETTE.rose});
}
${R} .of-hearth-letter-seal { flex: none; color: var(--of-accent-text); }
${R} .of-hearth-letter-sealed-body { flex: 1 1 160px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
${R} .of-hearth-letter-sealed-text {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.16rem; line-height: 1.15; overflow-wrap: anywhere;
}
${R} .of-hearth-letter-sealed > .of-button { min-height: 44px; }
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
