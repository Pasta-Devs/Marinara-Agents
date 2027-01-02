// Otome Hearth: the one stylesheet (frame, panels, controls), scoped under `.of-root`
// client-entry.tsx injects it as one <style> while an Otome Hearth element is on the page. The look comes from
// `.of-root[data-look]` (tokens.ts); the stage sizes itself from the panel the Engine gives it (container queries), not
// from the window, because the Engine may show its sidebar beside the tab. Motion is calm (400–700 ms) and all of it
// stops under prefers-reduced-motion or the Engine's "Reduce Ambient Animations & Effects" (reducedRules).
import { REDUCED_EFFECTS, reducedRules } from "../lib/reduced-motion";
import { DATE_NIGHT_RULES } from "../screens/dates/date-night-styles";
import { KITTY_RULES } from "../screens/dates/KittyCards";
import { PINBALL_RULES } from "../screens/dates/Pinball";
import { READ_HIM_RULES } from "../screens/dates/ReadHim";
import { READ_ME_RULES } from "../screens/dates/ReadMe";
import { TAROT_RULES } from "../screens/dates/TarotNight";
import { HEARTH_RULES } from "../screens/hearth/hearth-styles";
import { SHOP_RULES } from "../screens/wish/ShopPanel";
import { fontFaceCss, FONT_STACKS } from "./fonts";
import { LOOK_TOKENS, PALETTE, RARITY, type Look } from "./tokens";

const R = ".of-root";

function lookRules(look: Look): string {
  const declarations = Object.entries(LOOK_TOKENS[look])
    .map(([name, value]) => `--of-${name}: ${value};`)
    .join(" ");
  return `${R}[data-look="${look}"] { ${declarations} color-scheme: ${look === "midnight" ? "dark" : "light"}; }`;
}

const ROOT_RULES = `
${R} {
  --of-midnight: ${PALETTE.midnight}; --of-pearl: ${PALETTE.pearl}; --of-rose: ${PALETTE.rose};
  --of-champagne: ${PALETTE.champagne}; --of-ink: ${PALETTE.ink};
  --of-rarity-silver: ${RARITY.silver}; --of-rarity-violet: ${RARITY.violet}; --of-rarity-gold: ${RARITY.gold};
  --of-font-display: ${FONT_STACKS.display};
  --of-font-body: ${FONT_STACKS.body};
  --of-font-hand: ${FONT_STACKS.hand};
  --of-ease: cubic-bezier(0.22, 0.8, 0.26, 1);
  --of-fade: 560ms;
  --of-glass-blur: blur(18px) saturate(1.45);
  position: relative; display: block; width: 100%; height: 100%; min-height: 0; overflow: clip; isolation: isolate;
  background: var(--of-backdrop-base); color: var(--of-text);
  font-family: var(--of-font-body); font-size: 1rem; font-weight: 400; line-height: 1.45; text-align: start;
  /* The title font's own digits hang below the line, so a name like "45" sat too low in its tag. */
  font-variant-numeric: lining-nums;
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; -webkit-tap-highlight-color: transparent;
  transition: background-color var(--of-fade) var(--of-ease), color var(--of-fade) var(--of-ease);
}
${R} *, ${R} *::before, ${R} *::after { box-sizing: border-box; }
/* Every scrollbar in Otome Hearth takes its look's colours: the Engine paints every scrollbar, the reader's narration
   and dialogue boxes included, in its own accent through \`*\` and ::-webkit-scrollbar-thumb (Safari). A box that sets
   its own scrollbar colours keeps them. */
${R} * { scrollbar-color: var(--of-border-strong) transparent; }
:root ${R} ::-webkit-scrollbar-track { background: transparent; }
:root ${R} ::-webkit-scrollbar-thumb {
  background: var(--of-border-strong); background-clip: padding-box; border: 2px solid transparent; border-radius: 999px;
}
:root ${R} ::-webkit-scrollbar-thumb:hover { background-color: var(--of-text-faint); }
${R} :is(h1, h2, h3, p) { margin: 0; }
${R} button { font: inherit; color: inherit; letter-spacing: inherit; }
${R} :focus-visible { outline: 2px solid var(--of-focus); outline-offset: 3px; }
${R} .of-visually-hidden {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
  clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}`;

// The frame: a blurred, dimmed copy of the scene fills the panel, and the 9:16 stage sits centred on it. At phone width
// the stage fills the panel instead. Screens with a place or CG set --of-bg on .of-frame.
// The frame, the stage and the scenes clip (overflow: clip), never hide: a hidden box is still a scroll container, and
// the backdrop's blur overhang let a scrollIntoView (a native control's focus, a screen reader, a test's click) shift
// the whole stage out of place.
const FRAME_RULES = `
${R} .of-frame {
  position: absolute; inset: 0; display: grid; place-items: center; overflow: clip;
  container: of-frame / size;
}
${R} .of-frame-blur {
  position: absolute; inset: -60px; background: var(--of-bg); background-size: cover; background-position: center;
  filter: blur(34px) saturate(1.2) brightness(var(--of-backdrop-dim)); transform: scale(1.06);
}
${R} .of-frame-blur::after { content: ""; position: absolute; inset: 0; background: var(--of-backdrop-veil); }
${R} .of-stage {
  position: relative; z-index: 1; display: flex; flex-direction: column; overflow: clip; isolation: isolate;
  height: 100%; max-width: 100%; aspect-ratio: 9 / 16; border-radius: 26px;
  box-shadow: var(--of-stage-shadow); container: of-stage / inline-size;
}
@supports (width: 1cqw) {
  ${R} .of-stage {
    --of-gap: clamp(10px, 3.2cqh, 30px);
    height: auto; max-width: none;
    width: min(calc(100cqw - 2 * var(--of-gap)), calc((100cqh - 2 * var(--of-gap)) * 9 / 16));
  }
}
${R} .of-stage::after {
  content: ""; position: absolute; inset: 0; z-index: 4; border-radius: inherit; pointer-events: none;
  box-shadow: inset 0 0 0 1px var(--of-stage-ring);
}
@container of-frame (max-width: 560px) {
  ${R} .of-stage { width: 100cqw; height: 100cqh; aspect-ratio: auto; border-radius: 0; box-shadow: none; }
  ${R} .of-stage::after { display: none; }
}
/* Settings uses the available host panel. */
${R} .of-stage:has(.of-settings) {
  width: 100%; height: 100%; min-width: 0; min-height: 0; aspect-ratio: auto; border-radius: 0; box-shadow: none;
}
${R} .of-stage:has(.of-settings)::after { display: none; }
/* Keep the ready cast form readable in a short landscape panel. */
@container of-frame (max-height: 500px) {
  ${R} .of-stage:has(.of-cast) { width: min(360px, 100cqw); height: 100cqh; aspect-ratio: auto; }
}
${R} .of-frame[data-fullscreen="true"] .of-stage {
  width: 100%; height: 100%; min-width: 0; min-height: 0; aspect-ratio: auto; border-radius: 0; box-shadow: none;
}
${R} .of-frame[data-fullscreen="true"] .of-stage::after { display: none; }
${R} .of-scene { position: absolute; inset: 0; z-index: 0; overflow: clip; pointer-events: none; }
${R} .of-scene-bg {
  position: absolute; inset: 0; background: var(--of-bg); background-size: cover; background-position: center;
}
/* A faint field of stars (Midnight) or pearl glints (Pearl). */
${R} .of-scene-stars {
  position: absolute; inset: 0; opacity: var(--of-star-opacity);
  background-image:
    radial-gradient(1.4px 1.4px at 8% 12%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 22% 30%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.6px 1.6px at 37% 8%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 52% 22%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 68% 11%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.8px 1.8px at 84% 26%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 93% 6%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 14% 46%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 77% 44%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.4px 1.4px at 46% 52%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 28% 64%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 90% 62%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 6% 78%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.4px 1.4px at 60% 74%, var(--of-star) 50%, transparent 52%);
  animation: of-twinkle 7s ease-in-out infinite alternate;
}
/* Two slow, soft glows drifting behind everything. #2141: each glow's blur is on a still ::before inside it, so it is
   drawn once with the glow and the drift only moves the result; on the drifting glow itself the 46px blur was redone
   every frame. The glow keeps a blur(0px), which draws nothing: with no filter on it at all, Chromium layers the
   Engine's own header another way and its 1-px borders shift by a few shades. */
${R} .of-scene-glow {
  position: absolute; width: 85%; aspect-ratio: 1; opacity: 0.55; filter: blur(0px);
  inset-inline-start: -30%; top: 6%; animation: of-drift 22s ease-in-out infinite alternate;
}
${R} .of-scene-glow::before {
  content: ""; position: absolute; inset: 0; border-radius: 50%; filter: blur(46px);
  background: radial-gradient(circle, var(--of-glow) 0%, transparent 68%);
}
${R} .of-scene-glow + .of-scene-glow {
  inset-inline-start: auto; inset-inline-end: -34%; top: 48%; opacity: 0.4;
  animation-duration: 28s; animation-direction: alternate-reverse;
}
${R} .of-scene-glow + .of-scene-glow::before {
  background: radial-gradient(circle, rgb(230 201 138 / 0.5) 0%, transparent 68%);
}
/* #2141: Home's room and the reader's scene are opaque and fill the stage, so under them the glows and stars hold still
   instead of being drawn again every frame unseen. Paused, not stopped: they go on from where they were. A memory
   banner takes a strip above the reader, where the scene shows, so they keep moving while one is there. */
${R} .of-stage:has(.of-home) :is(.of-scene-glow, .of-scene-stars),
${R} .of-stage:has(.of-reader):not(:has(.of-memory-banner)) :is(.of-scene-glow, .of-scene-stars) {
  animation-play-state: paused;
}
/* At rest (nothing touched for 30 s, OtomeForgeView's useRest) the ambient loops hold still too, so a screen left open
   draws nothing until the next touch, when they go on from where they were. Loops that say something is happening (a
   painting's sheen, typing dots, a pulse while waiting, the claw machine) keep going. Important: a later, more
   specific rule's \`animation\` shorthand (the uncut look's pan, the current path node) resets the play state. */
${R}[data-resting="true"] :is(
    .of-scene-glow, .of-scene-stars, .of-home-stars, .of-home-beam, .of-home-motes, .of-figure-drift,
    .of-figure-breathe, .of-figure-img, .of-wish-halo, .of-reader-motes, .of-face-aura, .of-banner-img,
    .of-takeover-sky, .of-letter-rays, .of-letter-seal, .of-path-node, .of-next svg, .of-date-ending-hearts svg,
    .of-rh-hearts [data-state="current"]
  ),
${R}[data-resting="true"] .of-rh-portrait::before,
${R}[data-resting="true"] .of-wish-orb::after {
  animation-play-state: paused !important;
}
/* Once Home has faded in (--of-fade), the scene under its room is not drawn at all: opacity 0, which leaves the layers
   as they were (hiding them makes Chromium layer the Engine's header another way, shifting its 1-px borders). */
${R} .of-stage:has(.of-home) .of-scene { animation: of-covered 0s calc(var(--of-fade) + 100ms) forwards; }
@keyframes of-covered { to { opacity: 0; } }
${R} .of-scene-veil {
  position: absolute; inset: 0;
  background:
    radial-gradient(130% 85% at 50% 42%, transparent 58%, var(--of-vignette) 100%),
    linear-gradient(to top, var(--of-floor) 0%, transparent 26%);
}
${R} .of-stage-body { position: relative; z-index: 1; flex: 1; min-height: 0; display: flex; flex-direction: column; }
${R} .of-screen {
  flex: 1; min-height: 0; display: flex; flex-direction: column;
  animation: of-fade-in var(--of-fade) var(--of-ease) both;
}`;

const GLASS_RULES = `
${R} .of-glass {
  background: var(--of-surface); border: 1px solid var(--of-border);
  box-shadow: inset 0 1px 0 var(--of-highlight), var(--of-panel-shadow);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
  transition: background-color var(--of-fade) var(--of-ease), border-color var(--of-fade) var(--of-ease),
    color var(--of-fade) var(--of-ease);
}
${R} .of-glass--strong { background: var(--of-surface-strong); }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  ${R} .of-glass { background: var(--of-surface-solid); }
}
/* The Engine's "Reduce Ambient Animations & Effects" drops every backdrop blur, as it does its own (each one is
   repainted over the moving layers behind it), and glass takes the fallback's solid surface. */
${REDUCED_EFFECTS} ${R} { --of-glass-blur: none; }
:where(${REDUCED_EFFECTS}) ${R} .of-glass { background: var(--of-surface-solid); }
${REDUCED_EFFECTS} ${R} .of-reveal-card,
${REDUCED_EFFECTS} ${R} .of-dialog-backdrop { -webkit-backdrop-filter: none; backdrop-filter: none; }
${R} .of-card { border-radius: 22px; padding: 18px 18px 16px; }`;

const TOPBAR_RULES = `
${R} .of-topbar {
  position: relative; z-index: 3; display: flex; align-items: center; gap: 8px;
  padding: max(12px, env(safe-area-inset-top)) 12px 6px;
}
${R} .of-topbar-spacer { flex: 1; }
${R} .of-avatar {
  position: relative; flex: none; display: grid; place-items: center; width: 34px; height: 34px; overflow: hidden;
  border-radius: 50%;
  background:
    radial-gradient(circle at 30% 24%, rgb(255 255 255 / 0.5), transparent 52%),
    var(--of-li-accent, var(--of-rose));
  color: var(--of-on-accent); font-family: var(--of-font-display); font-weight: 600; font-size: 1rem;
  box-shadow: 0 0 0 2px var(--of-wish-ring), 0 0 14px var(--of-glow-soft);
}
/* Out of flow, so a tall look cannot keep its own height and push past the circle: cover then always crops it. */
${R} .of-avatar img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 0;
}
/* A full-body look (Avatar.tsx sets the class only for an image much taller than wide) has its head at the very top,
   so the circle frames it as a portrait: anchored at the top and zoomed to the head and shoulders, never past the
   crown. A square or bust avatar is never zoomed, and a card avatar's own crop (inline) keeps its rectangle. */
${R} .of-avatar img.of-avatar-face {
  right: auto; bottom: auto; left: -50%; top: 0; width: 200%; height: 200%;
  /* The Engine's global img reset clamps max-width to 100%, which would clip the zoom to half the circle (as the
     crop's inline style already guards against). */
  max-width: none; max-height: none;
}
${R} .of-starlight {
  display: inline-flex; align-items: center; gap: 6px; height: 34px; padding-block: 0; padding-inline: 10px 13px;
  border-radius: 999px;
  font-weight: 700; font-size: 0.9rem; font-variant-numeric: tabular-nums; white-space: nowrap;
}
${R} .of-starlight svg { color: var(--of-champagne-text); filter: drop-shadow(0 0 6px var(--of-wish-glow)); }
${R} .of-icon-button {
  flex: none; display: grid; place-items: center; width: 38px; height: 38px; padding: 0; border-radius: 50%;
  cursor: pointer;
}
${R} .of-icon-button:hover { background: var(--of-surface-strong); color: var(--of-accent-text); }
/* The Home button (TopBar.tsx): its house in the colour of the love interest on Home, hovered or not; with nobody home,
   the accent ink on a dashed ring. Every accent is a light pastel, so on Pearl's pale glass the house takes it half and
   half with the ink to clear 3:1 as a mark (lowest 3.6:1 on the plain glass, 3.3:1 over Story's rose glow, at a yellow
   hue; 60% fell to 2.6:1). */
${R} .of-home-button, ${R} .of-home-button:hover { color: var(--of-li-accent, var(--of-accent-text)); }
${R}[data-look="pearl"] .of-home-button:not(.of-home-button--empty),
${R}[data-look="pearl"] .of-home-button:not(.of-home-button--empty):hover {
  color: color-mix(in srgb, var(--of-li-accent) 50%, var(--of-text));
}
${R} .of-home-button--empty { border-style: dashed; border-color: var(--of-border-strong); }
/* A failed summary (components/MemoryBanner.tsx): in the stage's flow below the top bar, or first on a full-stage
   screen (the reader), so it pushes the screen down and covers none of its controls. Its actions go below the text
   when the row is too narrow for both, sharing one row; the provider's words keep to two lines (Settings → Connections
   has them whole). A Retry request that failed itself says so on a row of its own, below both. */
${R} .of-memory-banner {
  position: relative; z-index: 3; flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
  margin: 0 12px 6px; padding: 8px 10px 8px 12px; border-radius: 16px; border-color: var(--of-danger);
  font-size: 0.84rem; line-height: 1.35;
}
${R} .of-memory-banner:first-child { margin-top: max(12px, env(safe-area-inset-top)); }
/* First on a full-stage screen, it has taken the safe area: the reader's header below it does not take it again. */
${R} .of-memory-banner:first-child ~ .of-screen { --of-reader-top: 6px; }
${R} .of-memory-banner-text { flex: 1 1 15rem; min-width: 0; display: flex; align-items: flex-start; gap: 8px; }
${R} .of-memory-banner-text svg { flex: none; margin-top: 1px; color: var(--of-danger); }
${R} .of-memory-banner-said {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  color: var(--of-text-soft); overflow-wrap: anywhere;
}
${R} .of-memory-banner-actions { flex: 1 1 15rem; display: flex; gap: 6px; min-width: 0; }
${R} .of-memory-banner-actions .of-button {
  flex: 1 1 0; min-width: 0; min-height: 36px; padding: 4px 8px; font-size: 0.8rem; white-space: normal; line-height: 1.2;
}
${R} .of-memory-banner-error { flex: 1 0 100%; min-width: 0; color: var(--of-text-soft); overflow-wrap: anywhere; }`;

const DOCK_RULES = `
${R} .of-dock {
  position: relative; z-index: 3; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); align-items: end;
  margin: 0 10px max(10px, env(safe-area-inset-bottom)); padding: 7px 4px 6px; border-radius: 26px;
}
${R} .of-dock-item {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0;
  padding: 6px 2px 3px;
  border: 0; border-radius: 16px; background: transparent; color: var(--of-text-soft); cursor: pointer;
  transition: color 420ms var(--of-ease), background-color 420ms var(--of-ease);
}
${R} .of-dock-item:hover { color: var(--of-text); background: var(--of-surface-hover); }
${R} .of-dock-item[aria-current="page"] { color: var(--of-accent-text); }
${R} .of-dock-icon { position: relative; display: grid; place-items: center; height: 24px; }
${R} .of-dock-item[aria-current="page"] .of-dock-icon::after {
  content: ""; position: absolute; left: 50%; bottom: -5px; width: 4px; height: 4px; margin-left: -2px;
  border-radius: 50%; background: currentColor; box-shadow: 0 0 8px currentColor;
}
${R} .of-dock-label {
  max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-size: 0.7rem; font-weight: 700; letter-spacing: 0.03em;
}
/* Wish: a raised orb that rises out of the dock. */
${R} .of-dock-wish { margin-top: -34px; padding-top: 0; }
${R} .of-dock-wish:hover { background: transparent; }
${R} .of-dock-wish .of-dock-label { color: var(--of-champagne-text); }
${R} .of-wish {
  position: relative; display: grid; place-items: center; width: 62px; height: 62px;
  transition: transform 520ms var(--of-ease);
}
${R} .of-dock-wish:hover .of-wish { transform: translateY(-2px); }
/* The halo turns; its blur is on a still ::before inside it, drawn once and turned with it (on the turning halo itself
   the blur was redone every frame, as the scene glow's was in #2141). */
${R} .of-wish-halo {
  position: absolute; inset: -7px; opacity: 0.9; animation: of-spin 10s linear infinite;
}
${R} .of-wish-halo::before {
  content: ""; position: absolute; inset: 0; border-radius: 50%; filter: blur(3px);
  background: conic-gradient(from 0deg, transparent 0deg, rgb(255 236 200 / 0.75) 40deg, transparent 100deg,
    rgb(231 166 184 / 0.7) 170deg, transparent 230deg, rgb(255 236 200 / 0.6) 290deg, transparent 350deg);
}
${R} .of-wish-orb {
  position: relative; display: grid; place-items: center; width: 100%; height: 100%; overflow: hidden;
  border-radius: 50%; color: ${PALETTE.ink};
  background:
    radial-gradient(circle at 32% 24%, rgb(255 250 240 / 0.95) 0%, transparent 40%),
    linear-gradient(150deg, #f6e2b0 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 72%, #c48ab9 100%);
  box-shadow: 0 0 0 3px var(--of-wish-ring), 0 10px 24px var(--of-wish-shadow), 0 0 30px var(--of-wish-glow);
}
${R} .of-wish-orb::after {
  content: ""; position: absolute; inset: -40%;
  background: linear-gradient(115deg, transparent 40%, rgb(255 255 255 / 0.55) 50%, transparent 60%);
  transform: translateX(-70%); animation: of-sheen 6.5s var(--of-ease) infinite;
}
${R} .of-wish-orb svg { position: relative; z-index: 1; filter: drop-shadow(0 1px 0 rgb(255 255 255 / 0.5)); }
${R} .of-dock-wish[aria-current="page"] .of-wish-orb {
  box-shadow: 0 0 0 3px var(--of-wish-ring), 0 0 0 6px var(--of-glow-soft), 0 10px 24px var(--of-wish-shadow),
    0 0 36px var(--of-wish-glow);
}
/* An item the story keeps locked for now. Greyed out in both looks: its icon and name lose their colour and half
   their weight; the Wish orb stays solid (the page shows behind it), grey and still: dimmed on the night, washed out
   on Pearl. A small lock sits on top. */
${R} .of-dock-item[aria-disabled="true"] { cursor: default; }
${R} .of-dock-item[aria-disabled="true"]:hover { color: var(--of-text-soft); background: transparent; }
${R} .of-dock-item[aria-disabled="true"] :is(.of-dock-icon, .of-dock-label) { opacity: 0.5; filter: grayscale(1); }
${R} .of-dock-wish[aria-disabled="true"] .of-wish { filter: grayscale(1) brightness(0.6); }
${R}[data-look="pearl"] .of-dock-wish[aria-disabled="true"] .of-wish {
  filter: grayscale(1) contrast(0.5) brightness(1.3);
}
${R} .of-dock-wish[aria-disabled="true"]:hover .of-wish { transform: none; }
${R} .of-dock-wish[aria-disabled="true"] .of-wish-halo { opacity: 0.3; animation: none; }
${R} .of-dock-wish[aria-disabled="true"] .of-wish-orb::after { display: none; }
${R} .of-dock-lock {
  position: absolute; top: -6px; left: 50%; z-index: 2; display: grid; place-items: center; width: 16px; height: 16px;
  margin-left: -8px; border-radius: 50%; color: var(--of-text); background: var(--of-surface-solid);
  box-shadow: 0 0 0 1px var(--of-border-strong);
}
/* What to finish first, above the dock and the raised orb. It is taken away by the dock (a timer, Escape, another
   item), never by its own animation, so it also goes when motion is reduced. Empty, it is hidden by .of-live:empty. */
${R} .of-dock-note {
  position: absolute; inset-inline: 8px; bottom: calc(100% + 44px); width: fit-content; max-width: calc(100% - 16px);
  margin-inline: auto; padding: 8px 14px; border-radius: 14px; pointer-events: none;
  font-size: 0.84rem; font-weight: 600; line-height: 1.3; text-align: center; text-wrap: balance;
  color: var(--of-text); background: var(--of-surface-solid); border: 1px solid var(--of-border-strong);
  box-shadow: var(--of-panel-shadow);
}
${R} .of-dock-note:not(:empty) { animation: of-rise 320ms var(--of-ease) both; }`;

const CONTENT_RULES = `
${R} .of-center {
  flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 14px; padding: 20px 26px 28px; text-align: center;
}
${R}[dir="rtl"] .of-back-icon { transform: scaleX(-1); }
${R} .of-emblem {
  position: relative; display: grid; place-items: center; width: 78px; height: 78px; border-radius: 50%;
  color: var(--of-accent-text);
}
${R} .of-emblem::before {
  content: ""; position: absolute; inset: -5px; border-radius: 50%; padding: 1px;
  background: linear-gradient(140deg, var(--of-champagne), transparent 45%, var(--of-rose));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
}
${R} .of-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: clamp(2rem, 10.5cqw, 2.7rem); line-height: 1.04;
  letter-spacing: 0.01em; background: var(--of-title-ink); -webkit-background-clip: text; background-clip: text;
  color: transparent; padding-bottom: 0.06em;
}
${R} .of-title--hero { font-size: clamp(2.6rem, 14cqw, 3.5rem); }
${R} .of-subtitle {
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.22rem; line-height: 1.25;
  color: var(--of-text-soft); max-width: 24ch;
}
${R} .of-ornament {
  display: flex; align-items: center; gap: 10px; width: min(210px, 64%); color: var(--of-champagne-text);
}
${R} .of-ornament::before, ${R} .of-ornament::after { content: ""; flex: 1; height: 1px; }
${R} .of-ornament::before { background: linear-gradient(to right, transparent, currentColor); }
${R} .of-ornament::after { background: linear-gradient(to left, transparent, currentColor); }
${R} .of-body { color: var(--of-text-soft); max-width: 32ch; font-size: 0.97rem; }
${R} .of-hand {
  font-family: var(--of-font-hand); font-weight: 500; font-size: 1.55rem; line-height: 1.1;
  color: var(--of-accent-text); transform: rotate(-2.5deg);
}
${R} .of-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 4px; }
${R} .of-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 22px;
  border: 0; border-radius: 999px; cursor: pointer; font-weight: 700; font-size: 0.95rem; letter-spacing: 0.02em;
  transition: transform 420ms var(--of-ease), box-shadow 420ms var(--of-ease), background-color 420ms var(--of-ease);
}
${R} .of-button:is(:disabled, [aria-disabled="true"]) { cursor: default; opacity: 0.6; }
${R} .of-button--primary {
  color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 28%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.65), 0 8px 22px var(--of-glow-soft), 0 0 0 1px rgb(255 255 255 / 0.2);
}
${R} .of-button--primary:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.65), 0 12px 28px var(--of-glow), 0 0 0 1px rgb(255 255 255 / 0.3);
}
${R} .of-button--quiet:hover:not(:disabled) { background: var(--of-surface-strong); }
${R} .of-panel { width: min(100%, 330px); display: flex; flex-direction: column; gap: 12px; text-align: start; }
${R} .of-panel--center { align-items: center; text-align: center; }
${R} .of-panel-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.3rem; line-height: 1.1;
}
${R} .of-hint { color: var(--of-text-soft); font-size: 0.82rem; }
${R} .of-segmented {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; margin: 0; padding: 4px;
  border-radius: 20px; min-width: 0;
}
${R} .of-memory-filters { grid-template-columns: repeat(4, minmax(0, 1fr)); }
${R} .of-segment {
  position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  min-width: 0; min-height: 56px; padding: 6px 6px; border-radius: 16px; cursor: pointer; color: var(--of-text-soft);
  font-size: 0.8rem; font-weight: 700; line-height: 1.15; text-align: center;
  transition: color 420ms var(--of-ease), background-color 420ms var(--of-ease), box-shadow 420ms var(--of-ease);
}
${R} .of-segment span { max-width: 100%; overflow-wrap: anywhere; }
${R} .of-segment svg { flex: none; }
${R} .of-segment:hover { color: var(--of-text); }
${R} .of-segment[data-checked="true"] {
  color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.6), 0 4px 14px var(--of-glow-soft);
}
${R} .of-segment:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-pulse { color: var(--of-accent-text); animation: of-breathe 2.4s ease-in-out infinite; }
${R} .of-error { color: var(--of-text); max-width: 30ch; }`;

// Pages that scroll (setup, forging, the bible, settings), their sections, and the controls inside them.
const PAGE_RULES = `
${R} .of-page {
  flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 14px;
  padding: 6px 16px 28px; scrollbar-width: thin; scrollbar-color: var(--of-border-strong) transparent;
}
${R} .of-page > .of-actions { margin-top: 0; }
${R} .of-page-head { display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; padding-top: 6px; }
${R} .of-page-head--compact { align-items: flex-start; text-align: start; gap: 2px; padding-top: 0; }
${R} .of-title--page { font-size: clamp(1.55rem, 7.4cqw, 2rem); }
${R} .of-section {
  display: flex; flex-direction: column; gap: 10px; padding: 14px 14px 16px; border-radius: 20px; min-width: 0;
}
${R} .of-section > .of-button { align-self: flex-start; }
${R} .of-section-title { font-family: var(--of-font-display); font-weight: 600; font-size: 1.22rem; line-height: 1.12; }
${R} .of-step-body { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
${R} .of-step-note { align-self: center; text-align: center; max-width: 26ch; margin: 2px 0 4px; font-size: 1.35rem; }
${R} .of-faint { color: var(--of-text-faint); }
/* An empty live region stays in the accessibility tree (a region that appears with its message is often not read),
   hidden visually and out of the flex gap. */
${R} .of-live:empty {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
  clip: rect(0 0 0 0); border: 0;
}
${R} .of-notice {
  display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border-radius: 14px; font-size: 0.86rem;
  background: rgb(230 201 138 / 0.12); border: 1px solid rgb(230 201 138 / 0.32); color: var(--of-text);
}
${R} .of-notice svg { flex: none; margin-top: 2px; color: var(--of-champagne-text); }
${R} .of-notice--error { background: var(--of-tint); border-color: var(--of-danger); }
${R} .of-empty {
  display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 16px 14px; border-radius: 16px;
  text-align: center; color: var(--of-text-soft); font-size: 0.88rem; border: 1px dashed var(--of-border-strong);
}
${R} .of-empty svg { color: var(--of-accent-text); }
${R} .of-badge {
  display: inline-flex; align-items: center; gap: 3px; margin-inline-start: auto; padding: 2px 8px; border-radius: 999px;
  font-size: 0.66rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; white-space: nowrap;
  color: ${PALETTE.ink}; background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne});
}
${R} .of-badge--soft { background: var(--of-tint-strong); color: var(--of-accent-text); }
${R} code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.78rem; overflow-wrap: anywhere;
}
${R} .of-button--small { min-height: 36px; padding: 0 15px; font-size: 0.85rem; gap: 6px; }
${R} .of-button--text {
  min-height: 32px; padding: 0 8px; background: transparent; color: var(--of-accent-text); border-radius: 10px;
}
${R} .of-button--text:hover { background: var(--of-surface-hover); }
${R} .of-button--danger {
  color: #fff; background: linear-gradient(135deg, #b8456a, #8f2f52);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), 0 8px 20px rgb(143 47 82 / 0.32);
}
${R} .of-button--forge { padding: 0 24px; }
${R} .of-inline-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
${R} .of-actions--start { justify-content: flex-start; }
${R} .of-cost {
  display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; font-weight: 700;
  color: var(--of-champagne-text);
}
${R} .of-cost svg { flex: none; }
${R} .of-cost-note { font-weight: 500; color: var(--of-text-soft); }`;

const FORM_RULES = `
${R} .of-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
${R} .of-label { font-size: 0.82rem; font-weight: 700; letter-spacing: 0.02em; color: var(--of-text); }
${R} .of-input {
  width: 100%; min-height: 42px; padding: 10px 14px; border-radius: 14px; border: 1px solid var(--of-border);
  background: var(--of-input-bg); color: var(--of-text); font: inherit; font-size: 0.95rem; line-height: 1.4;
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.08);
  transition: border-color 360ms var(--of-ease), background-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-input::placeholder { color: var(--of-text-faint); }
${R} .of-input:hover { border-color: var(--of-border-strong); }
${R} .of-input:focus { outline: none; }
/* background-color, not the shorthand, which would reset the arrow .of-select draws with background-image. A date
   field's focus moves through its day, month, year and calendar button inside it, where neither :focus-visible nor
   (on the button) :focus matches the field: :focus-within rings it there, as a text field is always ringed. */
${R} :is(.of-input:focus-visible, .of-input[type="date"]:focus-within) {
  border-color: var(--of-focus); background-color: var(--of-input-bg-focus);
  box-shadow: 0 0 0 3px var(--of-glow-soft), inset 0 1px 2px rgb(0 0 0 / 0.08);
}
${R} .of-input:disabled { opacity: 0.6; }
${R} .of-textarea { resize: vertical; min-height: 64px; line-height: 1.5; }
${R} .of-select {
  appearance: none; padding-inline-end: 36px; cursor: pointer;
  background-image:
    linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
  background-position: calc(100% - 19px) 52%, calc(100% - 14px) 52%;
  background-size: 5px 5px, 5px 5px; background-repeat: no-repeat;
}
${R}[dir="rtl"] .of-select { background-position: 14px 52%, 19px 52%; }
${R} .of-select option { background: var(--of-option-bg); color: var(--of-text); }
${R} .of-field-hint {
  display: flex; justify-content: space-between; gap: 10px; font-size: 0.78rem; color: var(--of-text-soft);
}
${R} .of-counter { flex: none; font-variant-numeric: tabular-nums; color: var(--of-text-faint); }
${R} .of-select-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
${R} .of-select-row > .of-input { flex: 1; min-width: 0; }
/* Settings → Connections' memory size (#2571): minus, the size, plus. The buttons are 44px, for a thumb; one that can
   go no further stays focusable and looks switched off. */
${R} .of-memory-size { display: flex; align-items: center; gap: 10px; }
${R} .of-memory-size .of-icon-button { width: 44px; height: 44px; }
${R} .of-memory-size .of-icon-button[aria-disabled="true"] { opacity: 0.5; cursor: default; }
${R} .of-memory-size-value {
  min-width: 8.5em; text-align: center; font-size: 0.95rem; font-weight: 700; font-variant-numeric: tabular-nums;
}
${R} .of-search { margin-bottom: 4px; }
${R} .of-fieldset { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; border: 0; min-width: 0; }
${R} .of-legend {
  padding: 0; margin-bottom: 4px; font-family: var(--of-font-display); font-weight: 600; font-size: 1.18rem;
  line-height: 1.15;
}
${R} .of-legend--small {
  font-family: var(--of-font-body); font-size: 0.82rem; font-weight: 700; letter-spacing: 0.02em; margin-bottom: 2px;
}
/* Choice cards: a radio group of frosted cards; the chosen one glows champagne. */
${R} .of-choices { display: flex; flex-direction: column; gap: 8px; }
${R} .of-choice {
  position: relative; display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border-radius: 16px;
  cursor: pointer; transition: transform 420ms var(--of-ease), box-shadow 420ms var(--of-ease),
    background-color 420ms var(--of-ease), border-color 420ms var(--of-ease);
}
${R} .of-choice:hover { border-color: var(--of-border-strong); transform: translateY(-1px); }
${R} .of-choice[data-checked="true"] {
  border-color: rgb(230 201 138 / 0.75);
  background: linear-gradient(135deg, var(--of-tint-strong), rgb(230 201 138 / 0.14)), var(--of-surface);
  box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.5), 0 8px 24px var(--of-glow-soft);
}
${R} .of-choice:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-choice-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
${R} .of-choice-icon { flex: none; color: var(--of-accent-text); }
${R} .of-choice-title { font-family: var(--of-font-display); font-weight: 600; font-size: 1.14rem; line-height: 1.1; }
${R} .of-choice-text { font-size: 0.83rem; color: var(--of-text-soft); }
${R} .of-choice:has(.of-choice-icon) .of-choice-text { padding-inline-start: 26px; }
/* Pills: a compact radio group. */
${R} .of-pills { display: flex; flex-wrap: wrap; gap: 6px; }
${R} .of-pill {
  position: relative; display: inline-flex; align-items: center; justify-content: center; min-height: 34px;
  padding: 0 14px; border-radius: 999px; border: 1px solid var(--of-border); background: var(--of-surface);
  color: var(--of-text-soft); font-size: 0.84rem; font-weight: 700; cursor: pointer; white-space: nowrap;
  transition: color 360ms var(--of-ease), background-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-pill:hover { color: var(--of-text); border-color: var(--of-border-strong); }
${R} .of-pill[data-checked="true"] {
  color: ${PALETTE.ink}; border-color: transparent;
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.55), 0 3px 12px var(--of-glow-soft);
}
${R} .of-pill:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-pills--small .of-pill { min-height: 30px; padding: 0 11px; font-size: 0.76rem; }
${R} .of-fieldset:disabled .of-pill { cursor: default; opacity: 0.62; }
/* #2570: answers that may run long (the protagonist's quiz) wrap inside their pill. */
${R} .of-pills--wrap .of-pill { white-space: normal; text-align: start; padding-block: 6px; border-radius: 18px; }
${R} .of-pronouns { display: flex; flex-direction: column; gap: 8px; }
${R} .of-pronoun-custom { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
/* Switch: a checkbox drawn as a track and a pearl knob. */
${R} .of-switch-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
${R} .of-switch-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
/* #3169: what Animated scenes still needs, under its hint. */
${R} .of-film-missing { margin: 6px 0 0; font-weight: 700; color: var(--of-text); }
${R} .of-switch {
  appearance: none; position: relative; flex: none; width: 46px; height: 26px; margin: 2px 0 0; border-radius: 999px;
  border: 1px solid var(--of-border-strong); background: var(--of-input-bg); cursor: pointer;
  transition: background-color 360ms var(--of-ease), border-color 360ms var(--of-ease);
}
${R} .of-switch::before {
  content: ""; position: absolute; top: 2px; inset-inline-start: 2px; width: 20px; height: 20px; border-radius: 50%;
  background: var(--of-pearl); box-shadow: 0 1px 4px rgb(0 0 0 / 0.3); transition: transform 360ms var(--of-ease);
}
${R} .of-switch:checked {
  border-color: transparent; background: linear-gradient(135deg, ${PALETTE.champagne}, ${PALETTE.rose});
}
${R} .of-switch:checked::before { transform: translateX(20px); }
${R}[dir="rtl"] .of-switch:checked::before { transform: translateX(-20px); }
${R} .of-switch:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 3px; }
/* Details: a quiet disclosure with a turning chevron. */
${R} .of-details { border-radius: 16px; border: 1px solid var(--of-border); }
${R} .of-summary {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 14px; cursor: pointer;
  list-style: none; font-weight: 700; font-size: 0.88rem; border-radius: 16px;
}
${R} .of-summary::-webkit-details-marker { display: none; }
${R} .of-summary::after {
  content: ""; flex: none; width: 7px; height: 7px; border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor; transform: rotate(45deg) translateY(-2px); opacity: 0.7;
  transition: transform 360ms var(--of-ease);
}
${R} .of-details[open] > .of-summary::after { transform: rotate(-135deg) translateY(-2px); }
${R} .of-details-body { display: flex; flex-direction: column; gap: 12px; padding: 2px 14px 14px; }
${R} .of-details.of-glass > .of-summary { font-family: var(--of-font-display); font-weight: 600; font-size: 1.15rem; }`;

const SETUP_RULES = `
${R} .of-wizard { flex: 1; min-height: 0; display: flex; flex-direction: column; }
${R} .of-wizard-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 16px 8px;
}
${R} .of-wizard-head .of-title--page { font-size: clamp(1.35rem, 6.4cqw, 1.75rem); }
${R} .of-stepper { position: relative; display: flex; align-items: center; gap: 7px; margin: 0; padding: 0; list-style: none; }
${R} .of-stepper-item { position: relative; display: flex; }
${R} .of-stepper-item + .of-stepper-item::before {
  content: ""; position: absolute; top: 50%; inset-inline-end: 100%; width: 7px; height: 1px;
  background: var(--of-border-strong);
}
${R} .of-stepper-dot {
  display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border-radius: 50%; cursor: pointer;
  border: 1px solid var(--of-border-strong); background: var(--of-surface); color: var(--of-text-faint);
  font-size: 0.7rem; font-weight: 800; transition: transform 420ms var(--of-ease), box-shadow 420ms var(--of-ease);
}
${R} .of-stepper-dot[data-state="done"] { color: ${PALETTE.ink}; border-color: transparent; background: ${PALETTE.champagne}; }
${R} .of-stepper-dot[data-state="current"] {
  color: ${PALETTE.ink}; border-color: transparent; transform: scale(1.14);
  background: linear-gradient(135deg, #f3dcaa, ${PALETTE.rose});
  box-shadow: 0 0 0 3px var(--of-glow-soft), 0 0 14px var(--of-glow);
}
${R} .of-stepper-dot[aria-disabled="true"] { cursor: default; opacity: 0.55; }
${R} .of-wizard-body {
  flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding: 8px 16px 20px;
  scrollbar-width: thin; scrollbar-color: var(--of-border-strong) transparent;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 12px); mask-image: linear-gradient(to bottom, transparent 0, #000 12px);
}
${R} .of-step-count {
  font-size: 0.72rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase;
  color: var(--of-champagne-text);
}
${R} .of-step-title {
  margin-top: -8px; font-family: var(--of-font-display); font-weight: 600; font-size: clamp(1.7rem, 8cqw, 2.2rem);
  line-height: 1.05; background: var(--of-title-ink); -webkit-background-clip: text; background-clip: text;
  color: transparent; padding-bottom: 0.06em;
}
${R} .of-step-title:focus { outline: none; }
${R} .of-step-title:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 4px; border-radius: 6px; }
${R} .of-wizard-reset { display: flex; flex-direction: column; align-items: center; gap: 2px; margin-top: 6px; text-align: center; }
${R} .of-wizard-foot {
  display: flex; flex-direction: column; gap: 6px; margin: 0 10px max(10px, env(safe-area-inset-bottom));
  padding: 10px; border-radius: 24px;
}
${R} .of-wizard-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
${R} .of-foot-status { padding: 0 6px; font-size: 0.84rem; color: var(--of-text-soft); text-align: center; }
${R} .of-foot-status--error { color: var(--of-danger); font-weight: 700; }
/* Persona and card tiles. */
${R} .of-tiles {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(86px, 1fr)); gap: 8px; margin: 0; padding: 2px;
  list-style: none;
}
${R} .of-tiles--scroll { max-height: 330px; overflow-y: auto; scrollbar-width: thin; }
${R} .of-tile {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; width: 100%; height: 100%;
  padding: 10px 6px 9px; border-radius: 16px; cursor: pointer; text-align: center; color: var(--of-text);
  transition: transform 420ms var(--of-ease), box-shadow 420ms var(--of-ease), border-color 420ms var(--of-ease);
}
${R} .of-tile:hover { transform: translateY(-1px); border-color: var(--of-border-strong); }
${R} .of-tile[data-checked="true"] {
  border-color: rgb(230 201 138 / 0.8); background: linear-gradient(160deg, var(--of-tint-strong), var(--of-surface));
  box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.5), 0 6px 18px var(--of-glow-soft);
}
${R} .of-tile[aria-disabled="true"] { opacity: 0.5; cursor: default; transform: none; }
${R} .of-tile:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-tile-name {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  font-size: 0.78rem; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere;
}
/* A card's or persona's title / comment under its name, as the Engine's lists show it (#2365). */
${R} .of-tile-title {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; margin-top: -3px;
  font-size: 0.68rem; font-style: italic; line-height: 1.2; overflow-wrap: anywhere; color: var(--of-text-soft);
}
${R} .of-tile-check {
  position: absolute; top: 6px; inset-inline-end: 6px; display: grid; place-items: center; width: 18px; height: 18px;
  border-radius: 50%; background: ${PALETTE.champagne}; color: ${PALETTE.ink};
}
${R} .of-avatar--hero { box-shadow: 0 0 0 3px var(--of-wish-ring), 0 0 0 7px var(--of-li-accent, var(--of-rose)), 0 0 36px var(--of-glow); }
/* The chosen cast. */
${R} .of-members { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-member {
  display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 18px;
  border-inline-start: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-member-head { display: flex; align-items: center; gap: 10px; }
${R} .of-member-title { display: flex; flex-direction: column; flex: 1; min-width: 0; }
${R} .of-member-name {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.2rem; line-height: 1.1;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
${R} .of-member-source { font-size: 0.76rem; color: var(--of-text-soft); }
${R} .of-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
${R} .of-trait {
  display: inline-flex; align-items: center; gap: 2px; padding-block: 3px; padding-inline: 12px 4px;
  border-radius: 999px; background: var(--of-tint); border: 1px solid var(--of-border-strong);
  font-size: 0.82rem; font-weight: 700;
}
${R} .of-trait-remove {
  display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%;
  background: transparent; color: var(--of-text-soft); cursor: pointer;
}
${R} .of-trait-remove:hover { background: var(--of-surface-hover); color: var(--of-text); }
/* Archetype cards. */
${R} .of-archetypes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-archetype {
  position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%;
  height: 100%; padding: 12px 12px 12px; border-radius: 16px; cursor: pointer; text-align: start; color: var(--of-text);
  transition: transform 420ms var(--of-ease), border-color 420ms var(--of-ease), box-shadow 420ms var(--of-ease);
}
${R} .of-archetype:hover { transform: translateY(-1px); border-color: var(--of-border-strong); box-shadow: 0 8px 22px var(--of-glow-soft); }
${R} .of-archetype[aria-disabled="true"] { opacity: 0.5; cursor: default; transform: none; }
${R} .of-archetype-sigil {
  display: grid; place-items: center; width: 36px; height: 36px; margin-bottom: 2px; border-radius: 50%;
  color: var(--of-accent-text); background: radial-gradient(circle at 30% 25%, var(--of-tint-strong), transparent 70%);
  border: 1px solid var(--of-border-strong);
}
${R} .of-archetype-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.06rem; line-height: 1.1; }
${R} .of-archetype-seed { font-size: 0.74rem; line-height: 1.35; color: var(--of-text-soft); }
${R} .of-archetype-add { position: absolute; top: 10px; inset-inline-end: 10px; color: var(--of-champagne-text); }
/* Lines & Veils. */
${R} .of-limits { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
${R} .of-limit {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 9px 0;
  border-bottom: 1px solid var(--of-border);
}
${R} .of-limit:last-child { border-bottom: 0; }
${R} .of-limit-name { display: flex; flex-direction: column; gap: 2px; font-size: 0.88rem; font-weight: 700; min-width: 0; }
${R} .of-limit-fixed {
  display: inline-flex; align-items: center; gap: 4px; font-size: 0.7rem; font-weight: 600; color: var(--of-text-soft);
}
${R} .of-custom-limits { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 4px; }
/* One of your own: the text box takes the room its Allow | Veil | Line pills and small remove button leave. They go
   under it together, at the end of the row, only when one line cannot hold them all (a large text size on a phone). */
${R} .of-custom-limit { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; width: 100%; }
${R} .of-custom-limit > .of-input { flex: 1 1 4.5rem; min-width: 4.5rem; padding-inline: 10px; }
${R} .of-custom-limit-level { display: flex; align-items: center; gap: 6px; min-width: 0; margin-inline-start: auto; }
${R} .of-custom-limit-level .of-icon-button { width: 28px; height: 28px; }
/* Review. */
${R} .of-review { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 20px; }
${R} .of-review-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
${R} .of-review-title { font-family: var(--of-font-display); font-weight: 600; font-style: italic; font-size: 1.3rem; }
${R} .of-review-premise {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; overflow: hidden; white-space: pre-line;
  font-size: 0.9rem;
}
${R} .of-review-person { display: flex; align-items: center; gap: 10px; min-width: 0; }
${R} .of-review-person > div { min-width: 0; }
${R} .of-review-cast { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-review-list {
  display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 5px 14px; margin: 0; align-items: baseline;
}
${R} .of-review-list dt { font-size: 0.78rem; color: var(--of-text-soft); }
${R} .of-review-list dd { margin: 0; font-size: 0.88rem; font-weight: 700; overflow-wrap: anywhere; }
${R} .of-review--cost { border-color: rgb(230 201 138 / 0.55); }
/* Forging. */
${R} .of-forge-steps { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
${R} .of-forge-step {
  display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 8px 2px;
}
${R} .of-forge-step + .of-forge-step { border-top: 1px solid var(--of-border); }
${R} .of-forge-icon {
  display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; color: var(--of-text-faint);
  border: 1px solid var(--of-border-strong);
}
${R} .of-forge-step[data-state="done"] .of-forge-icon { color: ${PALETTE.ink}; background: ${PALETTE.champagne}; border-color: transparent; }
${R} .of-forge-step[data-state="running"] .of-forge-icon {
  color: var(--of-accent-text); border-color: var(--of-accent-text); box-shadow: 0 0 14px var(--of-glow);
  animation: of-breathe 2.4s ease-in-out infinite;
}
${R} .of-forge-step[data-state="failed"] .of-forge-icon { color: var(--of-danger); border-color: var(--of-danger); }
${R} .of-forge-step[data-state="waiting-consent"] .of-forge-icon { color: var(--of-champagne-text); border-style: dashed; }
${R} .of-forge-text { display: flex; flex-direction: column; min-width: 0; }
${R} .of-forge-name { font-size: 0.92rem; font-weight: 700; }
${R} .of-forge-state { font-size: 0.75rem; color: var(--of-text-soft); }
${R} .of-forge-step[data-state="failed"] .of-forge-state { color: var(--of-danger); font-weight: 700; }
${R} .of-forge-why { font-size: 0.78rem; color: var(--of-text-soft); }
${R} .of-forge-error { font-family: ui-monospace, Menlo, monospace; font-size: 0.7rem; color: var(--of-text-faint); overflow-wrap: anywhere; }
${R} .of-forge-retry { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
${R} .of-forge-retry--paints {
  grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: stretch; gap: 10px;
}
${R} .of-forge-retry--paints > .of-forge-retry { min-width: 0; display: grid; grid-template-rows: 1fr auto; align-items: stretch; }
${R} .of-forge-retry--paints .of-button { min-height: 44px; min-width: 0; padding: 8px 10px; white-space: normal; overflow-wrap: anywhere; }
@container of-stage (max-width: 360px) {
  ${R} .of-forge-retry--paints .of-button { flex-direction: column; gap: 4px; padding-inline: 4px; overflow-wrap: normal; }
}
${R} .of-forge-retry--paints .of-cost { min-width: 0; justify-content: center; text-align: center; }
${R} .of-forge-retry--paints .of-cost > span { min-width: 0; overflow-wrap: anywhere; }
${R} .of-paint-offer { align-items: center; text-align: center; }
${R} .of-paint-offer > .of-button { align-self: center; }
${R} .of-cast {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: 8px; margin: 0; padding: 0;
  list-style: none;
}
${R} .of-cast-card {
  display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 14px 8px 8px; border-radius: 18px;
  text-align: center; background: linear-gradient(180deg, color-mix(in srgb, var(--of-li-accent) 22%, transparent), transparent 70%), var(--of-surface);
  border: 1px solid var(--of-border); border-top: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-cast-appearance { width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 8px; margin-top: 8px; text-align: start; }
/* An older bible's "Add intimacy preferences" (#1936): its action, cost and any error, stacked on the card. */
${R} .of-intimacy-fill { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
${R} .of-intimacy-fill .of-hint { margin: 0; font-size: 0.72rem; }
${R} .of-cast-name { margin-top: 4px; font-family: var(--of-font-display); font-weight: 600; font-size: 1.15rem; line-height: 1.1; }
/* The story list. */
${R} .of-runs { display: flex; flex-direction: column; gap: 10px; width: 100%; margin: 0; padding: 0; list-style: none; }
${R} .of-run { display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 20px; }
${R} .of-run[data-current="true"] { border-color: rgb(230 201 138 / 0.6); box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.35), var(--of-panel-shadow); }
${R} .of-run-open {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 10px 10px; border: 0; border-radius: 16px;
  background: transparent; color: var(--of-text); text-align: start; cursor: pointer;
}
${R} .of-run-open:hover { background: var(--of-surface-hover); }
${R} .of-run-icon { flex: none; color: var(--of-accent-text); }
${R} .of-run-text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
${R} .of-run-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.22rem; line-height: 1.1;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
${R} .of-run-delete { background: transparent; border: 0; color: var(--of-text-soft); }
${R} .of-run-delete:hover { color: var(--of-danger); background: var(--of-surface-hover); }
/* The bible. */
${R} .of-spoiler { align-items: center; text-align: center; padding: 22px 18px; color: var(--of-accent-text); }
${R} .of-spoiler .of-body { color: var(--of-text-soft); }
${R} .of-bible-toolbar { display: flex; justify-content: flex-end; gap: 8px; }
${R} .of-bible-fields { display: flex; flex-direction: column; gap: 10px; margin: 0; }
${R} .of-bible-row { display: flex; flex-direction: column; gap: 2px; }
${R} .of-bible-row dt {
  font-size: 0.7rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--of-champagne-text);
}
${R} .of-bible-row dd { margin: 0; font-size: 0.92rem; white-space: pre-wrap; overflow-wrap: anywhere; }
${R} .of-bible-list { margin: 0; padding-inline-start: 18px; }
${R} .of-bible-secret, ${R} .of-bible-stage {
  display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 14px; background: var(--of-surface-hover);
}
/* Settings, and the tab rows Wish and the Album share (BannerTabs.tsx TabList). */
${R} .of-tabs {
  display: flex; gap: 4px; padding: 4px; border-radius: 18px; overflow-x: auto; scrollbar-width: none; flex: none;
}
/* Keep a phone's tabs in one scrolling strip; a wide stage can show them all at once. A mouse shows them all at any
   width: the strip hides its scrollbar, so a cut-off tab (the Album's seven, wider system fonts, a narrow window) had
   no way in. */
@container of-stage (min-width: 960px) {
  ${R} .of-tabs { flex-wrap: wrap; overflow: visible; }
}
@media (pointer: fine) {
  ${R} .of-tabs { flex-wrap: wrap; overflow: visible; }
}
${R} .of-settings .of-tab { min-height: 44px; }
${R} .of-tabs::-webkit-scrollbar { display: none; }
${R} .of-tab {
  flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border: 0; border-radius: 14px;
  background: transparent; color: var(--of-text-soft); font-size: 0.8rem; font-weight: 700; white-space: nowrap;
  cursor: pointer; transition: color 360ms var(--of-ease), background-color 360ms var(--of-ease);
}
${R} .of-tab:hover { color: var(--of-text); }
${R} .of-tab[aria-selected="true"] {
  color: ${PALETTE.ink}; background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
}
${R} .of-tab-panel { display: flex; flex-direction: column; gap: 12px; border-radius: 12px; }
${R} .of-tab-panel:focus { outline: none; }
${R} .of-tab-panel:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 4px; }
${R} .of-settings .of-panel { width: 100%; }
${R} .of-relationships :is(.of-pill, .of-button) { min-height: 44px; }
${R} .of-relationships :is(.of-pill, .of-hint, .of-eyebrow) { white-space: normal; overflow-wrap: anywhere; }
${R} .of-relationships .of-rm-entry-text { white-space: pre-wrap; }
${R} .of-save-bar { display: flex; flex-direction: column; align-items: stretch; gap: 6px; padding-top: 4px; }
${R} .of-statements { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-statements li { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; font-size: 0.86rem; }
${R} .of-statements svg { margin-top: 2px; color: var(--of-champagne-text); }
${R} .of-debug-errors { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-debug-errors li { display: flex; flex-direction: column; gap: 2px; font-size: 0.8rem; }`;

// Wish, the Wardrobe and the Album. A wish arrives over the whole stage, always under the night sky (Midnight's
// tokens, whatever the look), in its rarity's colour: silver 3★, violet 4★, gold 5★.
const midnightTokens = () =>
  Object.entries(LOOK_TOKENS.midnight)
    .map(([name, value]) => `--of-${name}: ${value};`)
    .join(" ");

const COLLECTION_RULES = `
${R} [data-rarity="silver"] {
  --of-rarity: var(--of-rarity-silver); --of-rarity-ink: var(--of-rarity-silver-ink); --of-rarity-glow: rgb(201 207 218 / 0.5);
}
${R} [data-rarity="violet"] {
  --of-rarity: var(--of-rarity-violet); --of-rarity-ink: var(--of-rarity-violet-ink); --of-rarity-glow: rgb(183 156 242 / 0.55);
}
${R} [data-rarity="gold"] {
  --of-rarity: var(--of-rarity-gold); --of-rarity-ink: var(--of-rarity-gold-ink); --of-rarity-glow: rgb(230 201 138 / 0.65);
}
/* Stars and pity rings use the rarity's ink: the colour itself on the night, darker on Pearl. */
${R} .of-stars { display: inline-flex; gap: 1px; color: var(--of-rarity-ink, var(--of-champagne-text)); }
${R} .of-stars svg { filter: drop-shadow(0 0 4px var(--of-rarity-glow, transparent)); }
${R} .of-tab { position: relative; }
${R} .of-tab-dot {
  width: 7px; height: 7px; border-radius: 50%; background: ${PALETTE.rose}; box-shadow: 0 0 8px ${PALETTE.rose};
}
/* An item won from Wish and not looked at yet: by its name (a look) or its kind (a Memory), on the tab that holds it
   and on the dock. It is the only sign, so on Pearl's pale glass it takes the deeper accent ink, as Remind Me's does. */
${R} .of-new-dot { display: inline-block; flex: none; vertical-align: middle; margin-inline-start: 6px; }
${R} .of-dock-dot { position: absolute; top: 5px; inset-inline-end: calc(50% - 17px); margin: 0; }
${R}[data-look="pearl"] :is(.of-new-dot, .of-dock-dot, .of-album-tabs .of-tab-dot) { background: var(--of-accent-text); }
/* An item's picture, or a quiet card in their colour with their initials. */
${R} .of-item-art {
  position: relative; display: grid; place-items: center; flex: none; width: 100%; aspect-ratio: 3 / 4;
  overflow: clip; border-radius: 14px; isolation: isolate;
  background:
    radial-gradient(90% 70% at 30% 20%, rgb(255 255 255 / 0.28), transparent 60%),
    radial-gradient(120% 90% at 80% 110%, color-mix(in srgb, var(--of-rarity, var(--of-champagne)) 55%, transparent), transparent 70%),
    linear-gradient(160deg, color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 70%, #2b2236), #1b1533);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.14);
}
${R} .of-item-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 18%; }
${R} .of-item-art[data-look="true"] img { object-fit: contain; object-position: center; }
${R} .of-item-initials {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.6rem; color: rgb(255 250 244 / 0.92);
  text-shadow: 0 2px 14px rgb(0 0 0 / 0.3);
}
${R} .of-item-art[data-painting="true"]::after, ${R} .of-banner-hero[data-painting="true"]::after,
${R} .of-ward-frame[data-painting="true"]::after {
  content: ""; position: absolute; inset: -40%; z-index: 1;
  background: linear-gradient(115deg, transparent 40%, rgb(255 255 255 / 0.32) 50%, transparent 60%);
  animation: of-sheen 2.6s var(--of-ease) infinite;
}

/* Wish's banners. */
${R} .of-page-head--tight { gap: 2px; padding-top: 0; }
${R} .of-page-head--tight .of-hand { font-size: 1.35rem; }
${R} .of-banner {
  display: flex; flex-direction: column; gap: 12px; padding: 10px 10px 14px; border-radius: 24px; min-width: 0;
  border-color: color-mix(in srgb, var(--of-li-accent, var(--of-champagne)) 45%, var(--of-border));
}
${R} .of-banner[data-kind="my-wardrobe"] { --of-li-accent: var(--of-rarity-violet); }
${R} .of-banner > :not(.of-banner-hero) { margin-inline: 4px; }
${R} .of-banner-back { align-self: flex-start; }
${R} .of-banner-hero {
  /* Square, but never more than about 44% of the panel's height (the frame is a size container), so the pity and the
     wish buttons stay in view on a short desktop panel. */
  position: relative; display: grid; aspect-ratio: 1; max-height: 44cqh; overflow: clip; border-radius: 18px;
  isolation: isolate;
  background:
    radial-gradient(80% 60% at 20% 10%, rgb(255 236 210 / 0.4), transparent 60%),
    radial-gradient(90% 70% at 90% 90%, color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 60%, transparent), transparent 70%),
    linear-gradient(170deg, #3a2a5f, #15122b);
  box-shadow: 0 16px 36px var(--of-wish-shadow), inset 0 0 0 1px rgb(255 255 255 / 0.16);
}
${R} .of-banner-img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 22%;
  animation: of-banner-drift 24s ease-in-out infinite alternate;
}
${R} .of-banner-img[data-look="true"] { object-fit: contain; object-position: center; animation: none; }
${R} .of-banner-art { position: absolute; inset: 0; padding: 0; border: 0; background: none; cursor: zoom-in; }
${R} .of-banner-art:focus-visible { outline-offset: -4px; border-radius: inherit; }
${R} .of-banner-art:disabled { cursor: default; }
${R} .of-banner-quiet { position: absolute; inset: 0; display: grid; place-items: center; padding-bottom: 30%; }
${R} .of-banner-quiet .of-item-initials { font-size: 4.2rem; opacity: 0.85; }
${R} .of-banner-shade {
  position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(to top, rgb(12 8 26 / 0.92) 0%, rgb(12 8 26 / 0.55) 34%, transparent 62%);
}
${R} .of-banner-caption {
  pointer-events: none;
  position: absolute; inset-inline: 0; bottom: 0; z-index: 2; display: flex; flex-direction: column; gap: 4px;
  padding: 16px 16px 14px; color: #fff8f1; text-shadow: 0 1px 10px rgb(0 0 0 / 0.45);
}
${R} .of-banner-eyebrow {
  font-size: 0.68rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: ${PALETTE.champagne};
}
/* A seasonal banner's badge, on the caption and in Echoes: at the start of its column, wrapping rather than overflowing. */
${R} .of-banner-season { align-self: flex-start; max-width: 100%; margin-inline-start: 0; white-space: normal; text-shadow: none; }
${R} .of-banner-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: clamp(1.6rem, 8cqw, 2.1rem); line-height: 1.04;
}
${R} .of-banner-featured {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-weight: 700; font-size: 0.9rem;
  --of-rarity: var(--of-rarity-gold); --of-rarity-glow: rgb(230 201 138 / 0.65);
}
/* On the banner art's dark shade in either look, so the bright gold, not Pearl's ink. */
${R} .of-banner-featured .of-stars { color: var(--of-rarity-gold); }
${R} .of-banner-featured .of-badge { margin-inline-start: 0; }
${R} .of-banner-who { font-family: var(--of-font-display); font-style: italic; font-size: 1.05rem; opacity: 0.9; }
${R} .of-banner-premise { max-width: none; font-family: var(--of-font-display); font-size: 1.08rem; line-height: 1.35; }
${R} .of-banner-pulls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
${R} .of-banner-pull { display: flex; flex-direction: column; align-items: stretch; gap: 4px; min-width: 0; }
/* On a narrow stage the price moves under the label, and a long label wraps; the icon never shrinks. */
${R} .of-banner-wish {
  width: 100%; min-height: 52px; padding: 6px 10px; flex-wrap: wrap; gap: 2px 6px; font-size: 0.9rem; line-height: 1.15;
  text-align: center;
}
${R} .of-banner-wish svg { flex: none; }
${R} .of-banner-price {
  display: inline-flex; flex: none; align-items: center; gap: 3px; padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  font-variant-numeric: tabular-nums; font-size: 0.8rem; background: rgb(255 255 255 / 0.32);
}
${R} .of-button--quiet .of-banner-price { background: var(--of-surface-hover); color: var(--of-champagne-text); }
${R} .of-banner-short { font-size: 0.74rem; text-align: center; color: var(--of-text-soft); }
${R} .of-banner-contents .of-details-body { gap: 10px; }
${R} .of-banner-row { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 8px; align-items: start; }
${R} .of-banner-row > .of-stars { padding-top: 4px; }
${R} .of-banner-items {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 8px; margin: 0; padding: 0;
  list-style: none;
}
${R} .of-banner-item { position: relative; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
${R} .of-banner-item .of-item-art { border-radius: 10px; }
${R} .of-banner-item .of-item-initials { font-size: 0.95rem; }
${R} .of-banner-item-name {
  font-size: 0.7rem; line-height: 1.2; color: var(--of-text-soft); overflow: hidden; display: -webkit-box;
  -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
${R} .of-banner-item-owned {
  position: absolute; top: 4px; inset-inline-end: 4px; display: grid; place-items: center; width: 18px; height: 18px;
  border-radius: 50%; color: ${PALETTE.ink}; background: ${PALETTE.champagne};
}
${R} .of-banner-new .of-planning { align-items: flex-start; text-align: start; }
${R} .of-item-cost { display: flex; flex-direction: column; gap: 4px; }
/* The exact pity: "5★ in 23", with two rings that fill as the guarantee nears. */
${R} .of-pity {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px;
  border-radius: 16px; background: var(--of-surface-hover);
}
${R} .of-pity-text { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-weight: 700; font-size: 0.9rem; }
${R} .of-pity-five { color: var(--of-champagne-text); font-size: 1.02rem; }
${R} .of-pity-dot { color: var(--of-text-faint); }
${R} .of-pity-rings { display: flex; gap: 6px; flex: none; }
${R} .of-pity-ring {
  --of-pity: 0; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center;
  width: 44px; height: 44px; border-radius: 50%;
  background: conic-gradient(var(--of-rarity-ink) calc(var(--of-pity) * 360deg), var(--of-border) 0);
}
${R} .of-pity-ring::before { content: ""; position: absolute; inset: 3px; border-radius: 50%; background: var(--of-surface-solid); }
${R} .of-pity-value, ${R} .of-pity-label { position: relative; line-height: 1; }
${R} .of-pity-value { font-weight: 800; font-size: 0.84rem; font-variant-numeric: tabular-nums; }
${R} .of-pity-label { margin-top: 1px; font-size: 0.5rem; font-weight: 800; color: var(--of-rarity-ink); }
/* Echoes: every past banner, still there. */
${R} .of-echoes { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-echo {
  display: grid; grid-template-columns: 52px minmax(0, 1fr) auto; align-items: center; gap: 12px; width: 100%;
  padding: 8px 12px 8px 8px; border-radius: 18px; cursor: pointer; text-align: start; color: var(--of-text);
  border-inline-start: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-echo:hover { background: var(--of-surface-strong); }
${R} .of-echo .of-item-art { border-radius: 12px; }
${R} .of-echo .of-item-initials { font-size: 1rem; }
${R} .of-echo-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
${R} .of-echo-kind { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--of-accent-text); }
${R} .of-echo-title { font-family: var(--of-font-display); font-weight: 600; font-size: 1.16rem; line-height: 1.1; }
${R} .of-echo-dates { font-size: 0.76rem; color: var(--of-text-soft); }
${R} .of-selector-list { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-wishes-foot { text-align: center; }

/* A wish arriving: the whole stage, under the night sky. */
${R} .of-takeover {
  ${midnightTokens()} color-scheme: dark;
  position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; overflow: clip;
  pointer-events: auto; color: var(--of-text); background: #0b0818;
  animation: of-fade-in 420ms var(--of-ease) both;
}
${R} .of-takeover:focus { outline: none; }
${R} .of-takeover-sky {
  position: absolute; inset: 0;
  background:
    radial-gradient(70% 45% at 50% 46%, var(--of-rarity-glow, rgb(230 201 138 / 0.4)), transparent 70%),
    radial-gradient(1.4px 1.4px at 12% 16%, #fff 50%, transparent 52%),
    radial-gradient(1px 1px at 30% 8%, #fff 50%, transparent 52%),
    radial-gradient(1.6px 1.6px at 72% 12%, #fff 50%, transparent 52%),
    radial-gradient(1px 1px at 88% 30%, #fff 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 8% 64%, #fff 50%, transparent 52%),
    radial-gradient(1px 1px at 92% 74%, #fff 50%, transparent 52%),
    radial-gradient(1.4px 1.4px at 58% 90%, #fff 50%, transparent 52%),
    linear-gradient(180deg, #1d1640 0%, #0f0b24 60%, #08061a 100%);
  animation: of-twinkle 6s ease-in-out infinite alternate;
}
${R} .of-takeover-top {
  position: absolute; top: max(12px, env(safe-area-inset-top)); inset-inline-end: 12px; z-index: 5;
}
${R} .of-takeover-body { position: relative; z-index: 1; flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* The sealed letter: drag the seal up to draw it out. */
${R} .of-letter {
  --of-letter-open: 0; position: relative; flex: 1; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 22px; padding: 64px 20px 32px;
}
${R} .of-letter-rays {
  position: absolute; left: 50%; top: 44%; width: 160%; aspect-ratio: 1; translate: -50% -50%; pointer-events: none;
  opacity: calc(0.25 + var(--of-letter-open) * 0.75); scale: calc(0.6 + var(--of-letter-open) * 0.6);
  background: conic-gradient(from 0deg, transparent 0deg, var(--of-rarity-glow) 12deg, transparent 26deg,
    transparent 52deg, var(--of-rarity-glow) 64deg, transparent 80deg, transparent 112deg,
    var(--of-rarity-glow) 124deg, transparent 140deg, transparent 172deg, var(--of-rarity-glow) 184deg,
    transparent 200deg, transparent 232deg, var(--of-rarity-glow) 244deg, transparent 260deg,
    transparent 292deg, var(--of-rarity-glow) 304deg, transparent 320deg);
  -webkit-mask: radial-gradient(circle, #000 18%, transparent 62%); mask: radial-gradient(circle, #000 18%, transparent 62%);
  animation: of-spin 40s linear infinite;
}
${R} .of-letter-envelope {
  position: relative; width: min(78%, 300px); aspect-ratio: 4 / 3; perspective: 900px;
  filter: drop-shadow(0 22px 40px rgb(0 0 0 / 0.5));
}
${R} .of-letter-back, ${R} .of-letter-pocket, ${R} .of-letter-flap { position: absolute; inset: 0; border-radius: 10px; }
${R} .of-letter-back { background: linear-gradient(160deg, #efe2d2, #d9c6b3); }
${R} .of-letter-sheet {
  position: absolute; inset: 8% 7% 6%; display: flex; flex-direction: column; gap: 10px; padding: 14px 16px;
  border-radius: 6px; background: linear-gradient(180deg, #fffaf3, #f6ecdf); color: ${PALETTE.ink};
  box-shadow: 0 2px 10px rgb(60 30 40 / 0.2);
  translate: 0 calc(var(--of-letter-open) * -58%); transition: translate 380ms var(--of-ease);
}
${R} .of-letter-to {
  position: absolute; inset-inline: 0; bottom: 12%; z-index: 1; text-align: center; pointer-events: none;
  font-family: var(--of-font-hand); font-size: 1.6rem; line-height: 1; color: #a04d6b;
}
${R} .of-letter-lines {
  flex: 1; background: repeating-linear-gradient(to bottom, transparent 0 13px, rgb(160 77 107 / 0.2) 13px 14px);
}
${R} .of-letter-pocket {
  background: linear-gradient(200deg, #f6ebde, #e4d2bf);
  clip-path: polygon(0 34%, 50% 70%, 100% 34%, 100% 100%, 0 100%);
}
${R} .of-letter-flap {
  background: linear-gradient(180deg, #e8d8c6, #d8c3ae); transform-origin: top center;
  clip-path: polygon(0 0, 100% 0, 50% 62%);
  rotate: x calc(var(--of-letter-open) * 180deg); opacity: calc(1 - var(--of-letter-open) * 1.3);
  transition: rotate 380ms var(--of-ease), opacity 380ms var(--of-ease);
}
${R} .of-letter-seal {
  position: absolute; left: 50%; top: calc(44% - 22px); z-index: 2; display: grid; place-items: center;
  width: 72px; height: 72px; margin-left: -36px; padding: 0; border: 0; border-radius: 50%; cursor: grab;
  touch-action: none; -webkit-user-select: none; user-select: none;
  background: radial-gradient(circle at 34% 28%, rgb(255 255 255 / 0.65), transparent 38%),
    radial-gradient(circle, var(--of-rarity) 0%, color-mix(in srgb, var(--of-rarity) 70%, #3b1f2e) 100%);
  color: color-mix(in srgb, var(--of-rarity) 40%, #3b1f2e);
  box-shadow: 0 0 0 4px rgb(255 255 255 / 0.18), 0 0 calc(24px + var(--of-letter-open) * 50px) var(--of-rarity-glow),
    inset 0 -4px 10px rgb(0 0 0 / 0.25);
  translate: 0 calc(var(--of-letter-open) * -150px); transition: translate 380ms var(--of-ease);
  animation: of-seal-glow 2.4s ease-in-out infinite;
}
${R} .of-letter-seal:active { cursor: grabbing; transition: none; }
${R} .of-letter-seal:focus-visible { outline: 3px solid var(--of-focus); outline-offset: 5px; }
${R} .of-letter-wax { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 50%;
  box-shadow: inset 0 0 0 2px rgb(255 255 255 / 0.3), inset 0 2px 6px rgb(0 0 0 / 0.2); }
${R} .of-letter-hint { position: relative; max-width: 26ch; text-align: center; font-size: 0.92rem; color: var(--of-text-soft); }
${R} .of-letter[data-opening="true"] .of-letter-seal { opacity: 0; scale: 1.6; transition: opacity 600ms var(--of-ease), scale 600ms var(--of-ease); }
${R} .of-letter[data-opening="true"] .of-letter-rays { opacity: 1; scale: 1.3; transition: opacity 700ms, scale 900ms var(--of-ease); }
/* A 5★: the stage dims and gathers gold, then the art pans and the title rises. */
${R} .of-reveal { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; }
${R} .of-reveal-art {
  position: absolute; inset: 0; overflow: clip; background: #07050f; opacity: 0;
  transition: opacity 900ms var(--of-ease);
}
${R} .of-reveal-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 28%; }
${R} .of-reveal-art[data-look="true"] img { object-fit: contain; object-position: center; }
${R} .of-reveal-quiet {
  position: absolute; inset: 0; display: grid; place-items: center; padding-bottom: 36%;
  background: radial-gradient(70% 50% at 50% 34%, color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 70%, transparent), transparent 72%),
    linear-gradient(180deg, #2a1f4a, #0c0920);
}
${R} .of-reveal-quiet .of-item-initials { font-size: 5rem; }
${R} .of-reveal[data-shown="true"] .of-reveal-art { opacity: 1; }
${R} .of-reveal[data-shown="true"][data-motion="true"] .of-reveal-art:not([data-look="true"]) img {
  animation: of-cg-pan 6s cubic-bezier(0.32, 0.06, 0.3, 1) both;
}
${R} .of-reveal-glow {
  position: absolute; left: 50%; top: 40%; width: 140%; aspect-ratio: 1; translate: -50% -50%; pointer-events: none;
  background: radial-gradient(circle, rgb(255 240 200 / 0.95) 0%, rgb(230 201 138 / 0.6) 18%, transparent 52%);
  animation: of-gather 600ms var(--of-ease) both;
}
${R} .of-reveal[data-shown="true"] .of-reveal-glow { animation: of-flash 900ms var(--of-ease) both; }
${R} .of-reveal-card {
  position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; gap: 6px;
  margin: 0 14px max(16px, env(safe-area-inset-bottom)); padding: 18px 16px 16px; border-radius: 24px;
  text-align: center; background: linear-gradient(180deg, rgb(20 14 40 / 0.55), rgb(14 10 30 / 0.88));
  border: 1px solid rgb(230 201 138 / 0.4); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
  box-shadow: 0 0 40px rgb(230 201 138 / 0.25);
  opacity: 0; translate: 0 18px; transition: opacity 700ms var(--of-ease) 300ms, translate 700ms var(--of-ease) 300ms;
  /* Never taller than the stage below Skip's row: a long premise scrolls inside it, title first (#1944). */
  max-height: calc(100% - 64px - max(16px, env(safe-area-inset-bottom)));
  overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
}
${R} .of-reveal[data-shown="true"] .of-reveal-card { opacity: 1; translate: 0 0; }
${R} .of-reveal-count { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.1em; color: var(--of-text-faint); }
${R} .of-reveal-kind {
  display: inline-flex; align-items: center; gap: 8px; font-size: 0.74rem; font-weight: 800; letter-spacing: 0.1em;
  text-transform: uppercase; color: ${PALETTE.champagne};
  --of-rarity: var(--of-rarity-gold); --of-rarity-glow: rgb(230 201 138 / 0.65);
}
${R} .of-reveal-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: clamp(2rem, 10cqw, 2.6rem); line-height: 1.02;
  background: linear-gradient(100deg, #f6e2b0 0%, #fff6ea 50%, ${PALETTE.champagne} 100%);
  -webkit-background-clip: text; background-clip: text; color: transparent; padding-bottom: 0.06em;
}
${R} .of-reveal-title:focus { outline: none; }
${R} .of-reveal-who { font-family: var(--of-font-display); font-style: italic; font-size: 1.15rem; color: var(--of-text-soft); }
${R} .of-reveal-line, ${R} .of-reveal-premise {
  max-width: 30ch; font-family: var(--of-font-display); font-size: 1.12rem; line-height: 1.35; color: var(--of-text);
}
${R} .of-reveal-line { font-style: italic; color: color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 55%, #fff); }
${R} .of-reveal-actions { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px; margin-top: 6px; }
${R} .of-reveal-open { display: flex; flex-direction: column; align-items: center; gap: 4px; }
/* The results: one card, or ten. */
${R} .of-pulls {
  flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px;
  padding: 58px 16px max(18px, env(safe-area-inset-bottom));
}
${R} .of-pulls-title {
  text-align: center; font-family: var(--of-font-display); font-weight: 600; font-size: 2rem; line-height: 1.05;
  background: var(--of-title-ink); -webkit-background-clip: text; background-clip: text; color: transparent;
}
${R} .of-pulls-title:focus { outline: none; }
${R} .of-pulls-summary { text-align: center; font-size: 0.86rem; color: var(--of-text-soft); }
${R} .of-pulls-refund { color: var(--of-champagne-text); font-weight: 700; }
${R} .of-pulls-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none;
}
${R} .of-pulls-grid > li { animation: of-rise 520ms var(--of-ease) both; animation-delay: calc(var(--of-i) * 90ms); }
${R} .of-pulls[data-count="1"] .of-pulls-grid { grid-template-columns: minmax(0, 220px); justify-content: center; }
${R} .of-pull-tile {
  position: relative; display: grid; grid-template-columns: 52px minmax(0, 1fr); align-items: center; gap: 10px;
  width: 100%; height: 100%; padding: 6px 8px 6px 6px; border-radius: 16px; cursor: pointer; text-align: start;
  color: var(--of-text); background: var(--of-surface); border: 1px solid color-mix(in srgb, var(--of-rarity) 55%, transparent);
  box-shadow: inset 0 1px 0 var(--of-highlight), 0 0 18px color-mix(in srgb, var(--of-rarity-glow) 40%, transparent);
  transition: transform 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-pull-tile:hover { transform: translateY(-1px); background: var(--of-surface-strong); }
${R} .of-pull-tile[data-rarity="gold"] {
  background: linear-gradient(135deg, rgb(230 201 138 / 0.22), transparent 60%), var(--of-surface);
  box-shadow: inset 0 1px 0 var(--of-highlight), 0 0 26px rgb(230 201 138 / 0.45);
}
${R} .of-pull-tile .of-item-art { border-radius: 11px; }
${R} .of-pull-tile .of-item-initials { font-size: 1rem; }
${R} .of-pull-tile-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
${R} .of-pull-tile-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.02rem; line-height: 1.1; overflow: hidden;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
${R} .of-pull-tile-kind { font-size: 0.68rem; color: var(--of-text-soft); }
${R} .of-pulls[data-count="1"] .of-pull-tile { grid-template-columns: 1fr; padding: 8px; text-align: center; }
${R} .of-pulls[data-count="1"] .of-pull-tile-text { align-items: center; padding-bottom: 4px; }
${R} .of-pulls[data-count="1"] .of-pull-tile .of-item-initials { font-size: 2.4rem; }
@container of-stage (min-width: 460px) {
  ${R} .of-pulls:not([data-count="1"]) .of-pulls-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  ${R} .of-pulls:not([data-count="1"]) .of-pull-tile { grid-template-columns: 1fr; padding: 6px; text-align: center; }
  ${R} .of-pulls:not([data-count="1"]) .of-pull-tile-text { align-items: center; }
  ${R} .of-pulls:not([data-count="1"]) .of-pull-tile-title { font-size: 0.86rem; }
}
${R} .of-ribbon {
  position: absolute; top: 4px; inset-inline-start: -4px; z-index: 2; padding: 2px 8px 2px 7px; border-radius: 4px 999px 999px 4px;
  font-size: 0.6rem; font-weight: 900; letter-spacing: 0.12em; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa, ${PALETTE.rose}); box-shadow: 0 2px 8px rgb(0 0 0 / 0.3);
}
${R}[dir="rtl"] .of-ribbon { border-radius: 999px 4px 4px 999px; }
${R} .of-ribbon--inline { position: static; border-radius: 999px; }
/* Over the art's corner (where a first copy's ribbon goes), never over the stars beside it. */
${R} .of-pull-refund {
  position: absolute; top: 4px; inset-inline-start: 2px; z-index: 2; display: inline-flex; align-items: center; gap: 2px;
  padding: 1px 6px; border-radius: 999px; font-size: 0.62rem; font-weight: 800; color: var(--of-champagne-text);
  background: rgb(12 9 28 / 0.75);
}
${R} .of-pulls-actions { display: flex; justify-content: center; padding-top: 4px; }
${R} .of-pulls--detail { gap: 10px; }
${R} .of-pulls-back { align-self: flex-start; }
/* An item's page (Wish's results, the Album). */
${R} .of-item-detail { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
${R} .of-item-detail > .of-item-art { width: min(72%, 230px); align-self: center; border-radius: 18px; }
${R} .of-item-detail > .of-item-art .of-item-initials { font-size: 3rem; }
${R} .of-item-detail[data-rarity="gold"] > .of-item-art { box-shadow: 0 0 30px rgb(230 201 138 / 0.4), inset 0 0 0 1px rgb(230 201 138 / 0.5); }
${R} .of-item-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
${R} .of-item-kind {
  display: inline-flex; align-items: center; gap: 8px; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--of-accent-text);
}
${R} .of-item-title { font-family: var(--of-font-display); font-weight: 600; font-size: 1.6rem; line-height: 1.06; }
${R} .of-item-title:focus { outline: none; }
${R} .of-item-title:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 3px; }
${R} .of-item-who { font-family: var(--of-font-display); font-style: italic; font-size: 1.05rem; color: var(--of-text-soft); }
${R} .of-item-text { font-size: 0.94rem; line-height: 1.5; color: var(--of-text-soft); }
${R} .of-item-text--snapshot {
  padding: 10px 14px; border-radius: 4px 16px 16px 4px; border-inline-start: 3px solid var(--of-li-accent, var(--of-rose));
  background: var(--of-tint); font-family: var(--of-font-display); font-size: 1.08rem; color: var(--of-text);
}
${R} .of-item-line {
  margin: 2px 0; padding: 10px 14px; border-radius: 16px; background: var(--of-surface-hover);
  font-family: var(--of-font-display); font-style: italic; font-size: 1.12rem; line-height: 1.35;
}
${R} .of-item-line .of-button { margin-top: 4px; font-style: normal; font-family: var(--of-font-body); }
${R} .of-item-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; }

/* The Wardrobe. */
${R} .of-ward-owners {
  display: flex; gap: 6px; margin: 0; padding: 5px; border-radius: 20px; overflow-x: auto; scrollbar-width: none;
  flex: none; min-width: 0;
}
${R} .of-ward-owners::-webkit-scrollbar { display: none; }
${R} .of-ward-owner {
  flex: none; display: inline-flex; align-items: center; gap: 7px; min-height: 40px; padding: 4px 14px 4px 5px;
  border-radius: 999px; cursor: pointer; font-weight: 700; font-size: 0.86rem; color: var(--of-text-soft);
  transition: color 360ms var(--of-ease), background-color 360ms var(--of-ease);
}
${R} .of-ward-owner:hover { color: var(--of-text); }
${R} .of-ward-owner[data-checked="true"] {
  color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.55), 0 3px 12px var(--of-glow-soft);
}
${R} .of-ward-owner:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-ward-owner-dot {
  display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; font-family: var(--of-font-display);
  font-size: 0.86rem; font-weight: 600; color: ${PALETTE.ink};
  background: var(--of-li-accent, linear-gradient(135deg, ${PALETTE.champagne}, var(--of-rarity-violet)));
  box-shadow: 0 0 0 2px rgb(255 255 255 / 0.6);
}
${R} .of-ward-owner-name { max-width: 14ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${R} .of-ward-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none;
}
${R} .of-ward-look {
  display: flex; flex-direction: column; gap: 8px; height: 100%; padding: 6px 6px 10px; border-radius: 18px;
  background: var(--of-surface-hover); border: 1px solid var(--of-border);
}
${R} .of-ward-look[data-worn="true"] {
  border-color: rgb(230 201 138 / 0.7); box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.45), 0 8px 22px var(--of-glow-soft);
}
${R} .of-ward-frame {
  position: relative; display: grid; place-items: center; width: 100%; aspect-ratio: 832 / 1216; overflow: clip;
  border-radius: 14px; isolation: isolate;
  background: radial-gradient(80% 60% at 50% 30%, color-mix(in srgb, var(--of-li-accent, var(--of-rarity-violet)) 55%, transparent), transparent 72%),
    linear-gradient(180deg, #8a8494, #5e5869);
}
${R} .of-ward-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; object-position: center; }
${R} .of-ward-frame--small { width: 64px; border-radius: 10px; }
${R} .of-ward-frame--small .of-item-initials { font-size: 1rem; }
${R} .of-ward-frame--spoiler {
  background: radial-gradient(75% 65% at 50% 40%, color-mix(in srgb, var(--of-li-accent, var(--of-rarity-violet)) 35%, transparent), transparent 72%),
    linear-gradient(180deg, #4b4557, #2d2936);
}
${R} .of-ward-spoiler-icon { color: rgb(255 255 255 / 0.72); }
${R} .of-ward-alt-badge { margin: 0; font-size: 0.72rem; font-weight: 700; color: var(--of-text-soft); letter-spacing: 0.02em; }
${R} .of-ward-worn {
  position: absolute; top: 6px; inset-inline-end: 6px; z-index: 2; display: grid; place-items: center; width: 24px;
  height: 24px; border-radius: 50%; color: ${PALETTE.ink}; background: ${PALETTE.champagne};
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.3);
}
${R} .of-ward-look-body { display: flex; flex-direction: column; gap: 4px; padding-inline: 4px; min-width: 0; flex: 1; }
${R} .of-ward-look-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.1rem; line-height: 1.1; overflow-wrap: anywhere; }
${R} .of-ward-look-state { font-size: 0.74rem; font-weight: 800; color: var(--of-champagne-text); }
${R} .of-ward-expressions { display: flex; align-items: center; gap: 4px; margin: 0; font-size: 0.74rem; font-weight: 700; }
${R} .of-ward-expressions svg { color: var(--of-li-accent, var(--of-rose)); flex: none; }
${R} .of-ward-actions { display: flex; flex-direction: column; align-items: stretch; gap: 6px; margin-top: auto; padding-top: 4px; }
${R} .of-ward-actions .of-button { width: 100%; padding: 4px 10px; line-height: 1.15; text-align: center; }
${R} .of-ward-actions .of-cost { justify-content: center; font-size: 0.72rem; }
${R} .of-couples { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-couple {
  display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 18px;
  background: var(--of-surface-hover); border: 1px solid var(--of-border);
}
${R} .of-couple[data-complete="true"] { border-color: rgb(230 201 138 / 0.6); }
${R} .of-couple-title {
  display: flex; align-items: center; gap: 8px; font-family: var(--of-font-display); font-weight: 600; font-size: 1.12rem;
}
/* Both halves start at the top, so a look name that wraps to two lines never lifts its picture above the other's; the
   heart sits level with the middle of the 64px pictures (832 x 1216). */
${R} .of-couple-pair { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: start; gap: 8px; }
${R} .of-couple-half { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; text-align: center; }
${R} .of-couple-half[data-owned="false"] .of-ward-frame { opacity: 0.45; filter: grayscale(0.6); }
${R} .of-couple-name { font-size: 0.82rem; font-weight: 700; overflow-wrap: anywhere; }
${R} .of-couple-state { display: inline-flex; align-items: center; gap: 3px; font-size: 0.7rem; color: var(--of-text-soft); }
${R} .of-couple-heart { margin-top: calc(64px * 1216 / 832 / 2 - 8px); color: var(--of-li-accent, var(--of-rose)); filter: drop-shadow(0 0 6px var(--of-glow)); }
${R} .of-couple-portrait { width: 100%; border-radius: 14px; aspect-ratio: 9 / 16; max-height: 320px; object-fit: cover; }
/* "{name} noticed: …", in their colour and her handwriting. */
${R} .of-noticed {
  margin: 0; padding: 10px 14px; border-radius: 16px; border-inline-start: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-noticed-who { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--of-accent-text); }
${R} .of-noticed-line {
  margin: 2px 0 0; font-family: var(--of-font-hand); font-size: 1.45rem; line-height: 1.12;
  color: color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 45%, var(--of-text));
}
${R} .of-show-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-show-list .of-candidate { flex-direction: row; justify-content: flex-start; padding: 10px 14px; text-align: start; }
${R} .of-show-list .of-candidate .of-avatar { margin-bottom: 0; }
${R} .of-show-line { display: flex; flex-direction: column; align-items: center; gap: 6px; margin: 0; text-align: center; }
${R} .of-show-line .of-avatar--hero { width: 84px; height: 84px; font-size: 2rem; }
${R} .of-show-who { font-family: var(--of-font-display); font-weight: 600; font-size: 1.2rem; }
${R} .of-show-text { font-family: var(--of-font-display); font-style: italic; font-size: 1.22rem; line-height: 1.35; }
${R} .of-show-text:focus { outline: none; }
/* The quote takes focus after the player's own press (Wardrobe, Who said what?): a keyboard player still sees where. */
${R} .of-show-text:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 3px; border-radius: 6px; }
${R} .of-show-controls { display: flex; flex-direction: column; align-items: center; gap: 10px; margin-top: 14px; }
${R} .of-show-cast { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 0; padding: 0; list-style: none; }
${R} .of-show-pill {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 5px; border-radius: 999px;
  border: 1px solid var(--of-border); background: var(--of-surface-soft); color: var(--of-text);
  font-size: 0.85rem; cursor: pointer; transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
}
${R} .of-show-pill .of-avatar { width: 22px; height: 22px; font-size: 0.68rem; }
${R} .of-show-pill[aria-pressed="true"] {
  border-color: var(--of-li-accent, var(--of-rose));
  background: color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 16%, var(--of-surface-soft));
  box-shadow: 0 0 0 1px var(--of-li-accent, var(--of-rose));
}
${R} .of-show-nav { display: flex; align-items: center; gap: 10px; }
${R} .of-show-count { font-size: 0.82rem; color: var(--of-text-soft); font-variant-numeric: tabular-nums; }
${R} .of-show-retry { display: flex; justify-content: center; margin-top: 10px; }

/* The Album. */
${R} .of-album-cgs {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none;
}
${R} .of-album-cg {
  position: relative; display: block; width: 100%; aspect-ratio: 3 / 4; padding: 0; overflow: clip; border: 0;
  border-radius: 16px; cursor: zoom-in; background: #0c0920; box-shadow: inset 0 0 0 1px var(--of-border);
}
${R} .of-album-cg img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 26%;
  transition: transform 700ms var(--of-ease);
}
${R} .of-album-cg:hover img { transform: scale(1.04); }
${R} .of-album-cg-caption {
  position: absolute; inset-inline: 0; bottom: 0; display: flex; flex-direction: column; gap: 1px; padding: 22px 10px 8px;
  text-align: start; color: #fff8f1; background: linear-gradient(to top, rgb(10 6 22 / 0.85), transparent);
}
/* #3169: a key image with a film. */
${R} .of-album-cg-film {
  position: absolute; top: 8px; inset-inline-end: 8px; display: grid; place-items: center; width: 34px; height: 34px;
  border-radius: 50%; color: #fff8f1; background: rgb(10 6 22 / 0.62); box-shadow: inset 0 0 0 1px rgb(255 248 241 / 0.4);
}
${R} .of-album-cg-title { font-family: var(--of-font-display); font-weight: 600; font-size: 0.98rem; line-height: 1.1; }
${R} .of-album-cg-date { font-size: 0.68rem; opacity: 0.8; }
/* #2044: stickers, square and whole (they are cut-outs) on a soft surface. */
${R} .of-album-stickers { display: flex; flex-direction: column; gap: 12px; }
${R} .of-album-stickers-title { margin: 0; font-family: var(--of-font-display); font-weight: 600; font-size: 1.15rem; }
/* #2477: Album → Hangouts: Plan a hangout stands apart from the hangouts under it (they touched). */
${R} .of-hangouts { display: flex; flex-direction: column; gap: 12px; }
${R} .of-hangouts > .of-button { align-self: flex-start; }
/* #2502: a hangout is an Album → Dates card (.of-album-date), each part a whole row, its memento as wide as the card. */
${R} .of-hangout > * { grid-column: 1 / -1; }
${R} .of-hangout-memento { width: 100%; height: auto; border-radius: 12px; }
/* #2087: Photo Shoot photos are square prints. */
${R} .of-album-cgs--photo .of-album-cg { aspect-ratio: 1; }
${R} .of-album-cgs--sticker { grid-template-columns: repeat(auto-fill, minmax(min(132px, 42%), 1fr)); }
${R} .of-album-cgs--sticker .of-album-cg {
  aspect-ratio: 1; background: var(--of-tint); box-shadow: inset 0 0 0 1px var(--of-border);
}
${R} .of-album-cgs--sticker .of-album-cg img { inset: 8px 8px 30px; width: calc(100% - 16px); height: calc(100% - 38px); object-fit: contain; }
${R} .of-album-sticker--quiet {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 10px;
  text-align: center; cursor: default; color: var(--of-text);
}
${R} .of-album-sticker--quiet svg { color: var(--of-accent-text); }
${R} .of-album-sticker--quiet .of-button { min-height: 44px; }
${R} .of-album-sticker--quiet .of-cost { justify-content: center; }
/* #2299: a painted sticker's Repaint, its status and its cost sit under it, centred as a card's do. */
${R} .of-album-cgs--sticker > li { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; text-align: center; }
${R} .of-album-cgs--sticker > li > .of-button { min-height: 44px; }
${R} .of-album-cgs--sticker > li > .of-cost { justify-content: center; }
/* #2151: Tarot night's cards, each its whole card face (TAROT_RULES), labelled under it; three across on a phone. */
${R} .of-album-cgs--card { grid-template-columns: repeat(auto-fill, minmax(min(112px, 30%), 1fr)); gap: 14px 10px; }
${R} .of-album-card { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; text-align: center; }
${R} .of-album-card-view {
  display: flex; flex-direction: column; align-items: center; gap: 6px; width: 100%; padding: 0; border: 0;
  border-radius: 8px; color: inherit; background: transparent; cursor: zoom-in; transition: transform 300ms var(--of-ease);
}
@media (hover: hover) and (pointer: fine) {
  ${R} .of-album-card-view:hover { transform: translateY(-3px); }
}
${R} .of-album-card .of-album-cg-title { font-size: 0.86rem; overflow-wrap: anywhere; }
${R} .of-album-card .of-button { min-height: 44px; }
${R} .of-album-card .of-cost { justify-content: center; }
${R} .of-viewer { display: flex; flex-direction: column; gap: 10px; }
${R} .of-viewer-figure { display: flex; flex-direction: column; gap: 6px; margin: 0; }
${R} .of-viewer-img {
  width: 100%; max-height: min(58vh, 560px); object-fit: contain; border-radius: 14px; background: #07050f;
}
/* #3169: Video or Picture. Its row comes off the height above it. */
${R} .of-viewer:has(.of-viewer-pick) .of-viewer-img { max-height: calc(min(58vh, 560px) - 50px); }
${R} .of-viewer-pick { align-self: center; width: min(100%, 260px); grid-template-columns: repeat(2, minmax(0, 1fr)); }
${R} .of-viewer-pick .of-segment { flex-direction: row; gap: 7px; min-height: 40px; }
${R} .of-viewer-caption { font-size: 0.78rem; color: var(--of-text-soft); text-align: center; }
${R} .of-viewer-steps { display: flex; align-items: center; justify-content: center; gap: 14px; }
${R} .of-viewer-count { font-size: 0.8rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--of-text-soft); }
${R} .of-keepsakes { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-keepsake {
  display: grid; grid-template-columns: 58px minmax(0, 1fr) auto; align-items: center; gap: 12px; width: 100%;
  padding: 8px 12px 8px 8px; border-radius: 18px; cursor: pointer; text-align: start; color: var(--of-text);
  border-inline-start: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-keepsake:hover { background: var(--of-surface-strong); }
${R} .of-keepsake .of-item-art { border-radius: 12px; }
${R} .of-keepsake .of-item-initials { font-size: 1.05rem; }
${R} .of-keepsake-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
${R} .of-keepsake-kind {
  display: inline-flex; align-items: center; gap: 6px; font-size: 0.66rem; font-weight: 800; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--of-accent-text);
}
${R} .of-keepsake-title { font-family: var(--of-font-display); font-weight: 600; font-size: 1.14rem; line-height: 1.1; }
${R} .of-keepsake-who { font-size: 0.78rem; color: var(--of-text-soft); }
${R} .of-keepsake-snapshot {
  font-size: 0.82rem; color: var(--of-text-soft); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
${R} .of-keepsake-state {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  font-size: 0.66rem; font-weight: 800; color: var(--of-accent-text); background: var(--of-tint-strong);
}
${R} .of-album-timeline { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 20px; }
${R} .of-love-line { position: relative; display: flex; flex-direction: column; gap: 14px; margin: 6px 0 0; padding: 0 0 0 22px; list-style: none; }
${R}[dir="rtl"] .of-love-line { padding: 0 22px 0 0; }
${R} .of-love-line::before {
  content: ""; position: absolute; top: 6px; bottom: 6px; inset-inline-start: 6px; width: 2px; border-radius: 2px;
  background: linear-gradient(to bottom, ${PALETTE.champagne}, ${PALETTE.rose}, transparent);
}
${R} .of-love-entry { position: relative; display: flex; flex-direction: column; gap: 3px; }
${R} .of-love-dot {
  position: absolute; top: 4px; inset-inline-start: -21px; width: 12px; height: 12px; border-radius: 50%;
  background: var(--of-li-accent, var(--of-rose)); box-shadow: 0 0 0 3px var(--of-surface-solid), 0 0 10px var(--of-glow);
}
${R} .of-love-when { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.04em; color: var(--of-champagne-text); }
${R} .of-love-who { color: var(--of-accent-text); }
${R} .of-love-text { font-family: var(--of-font-display); font-size: 1.08rem; line-height: 1.35; }
${R} .of-love-kind {
  display: inline-flex; align-items: center; gap: 6px; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--of-text-soft);
}
${R} .of-love-open {
  display: block; padding: 0; border: 0; background: none; color: inherit; text-align: start; cursor: pointer;
  text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--of-li-accent, currentColor) 45%, transparent);
  text-underline-offset: 3px;
}
${R} .of-love-open:hover { text-decoration-color: var(--of-li-accent, currentColor); }
${R} .of-favorites { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-favorite {
  display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 18px;
  border-inline-start: 3px solid var(--of-li-accent, var(--of-champagne));
}
${R} .of-favorite-text { margin: 0; font-family: var(--of-font-display); font-style: italic; font-size: 1.16rem; line-height: 1.35; }
${R} .of-favorite-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 0.74rem; color: var(--of-text-soft); }
${R} .of-favorite-who { font-weight: 800; color: var(--of-accent-text); }
${R} .of-favorite-play { width: 32px; height: 32px; margin-inline-start: auto; }
${R} .of-songs-wrap { display: flex; flex-direction: column; gap: 10px; }
${R} .of-songs { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-song {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 8px 14px 8px 8px;
  border-radius: 999px;
}
${R} .of-song[data-playing="true"] { border-color: rgb(230 201 138 / 0.6); background: var(--of-surface-strong); }
${R} .of-song-play {
  width: 42px; height: 42px; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
}
${R} .of-song-play:hover { color: ${PALETTE.ink}; background: linear-gradient(135deg, #f8e6bd, ${PALETTE.rose}); }
${R} .of-song-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
${R} .of-song-end { display: flex; align-items: center; gap: 10px; }
${R} .of-song-home { width: 36px; height: 36px; color: var(--of-text-soft); }
${R} .of-song-home[aria-pressed="true"] {
  color: ${PALETTE.ink}; background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
}
${R} .of-song-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.14rem; line-height: 1.1; }
${R} .of-song-source { font-size: 0.74rem; color: var(--of-text-soft); }
${R} .of-song-bars {
  width: 22px; height: 16px;
  background: linear-gradient(var(--of-champagne-text), var(--of-champagne-text)) 0 100% / 4px 60% no-repeat,
    linear-gradient(var(--of-champagne-text), var(--of-champagne-text)) 9px 100% / 4px 100% no-repeat,
    linear-gradient(var(--of-champagne-text), var(--of-champagne-text)) 18px 100% / 4px 40% no-repeat;
  animation: of-bars 1.1s ease-in-out infinite alternate;
}
${R} .of-tells { display: flex; flex-direction: column; gap: 10px; }
${R} .of-tells-page {
  display: flex; flex-direction: column; gap: 8px; padding: 12px 14px 14px; border-radius: 18px;
  border-top: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-tells-head { display: flex; align-items: center; gap: 10px; }
${R} .of-tells-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.24rem; }
${R} .of-tells-list { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
${R} .of-tells-item {
  position: relative; padding-inline-start: 20px; font-family: var(--of-font-hand); font-size: 1.4rem; line-height: 1.15;
  color: color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 45%, var(--of-text));
}
${R} .of-tells-item::before {
  content: "♥"; position: absolute; inset-inline-start: 0; top: 0.32em; font-family: var(--of-font-body); font-size: 0.7rem;
  color: var(--of-li-accent, var(--of-rose));
}
@keyframes of-banner-drift { from { transform: scale(1.02); } to { transform: scale(1.08) translate3d(0, -1.5%, 0); } }
@keyframes of-seal-glow { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.12); } }
@keyframes of-gather { from { opacity: 0; scale: 1.6; } to { opacity: 0.9; scale: 0.4; } }
@keyframes of-flash { 0% { opacity: 0.95; scale: 0.4; } 40% { opacity: 1; scale: 1.1; } 100% { opacity: 0; scale: 1.5; } }
@keyframes of-bars { from { background-size: 4px 30%, 4px 90%, 4px 60%; } to { background-size: 4px 90%, 4px 40%, 4px 100%; } }
${reducedRules(
  (root) => `
  ${root} .of-reveal-card { opacity: 1; translate: none; }
  ${root} .of-reveal-art { opacity: 1; }
  ${root} .of-reveal-glow { display: none; }`,
)}`;

// The Story screen: the next chapter, each love interest's affection, and every chapter as a path of its scenes.
const STORY_RULES = `
${R} .of-eyebrow {
  font-size: 0.7rem; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--of-champagne-text);
}
/* The arc line sits under the centred page head, so it is centred too (its chapter count never splits). */
${R} .of-story-arc { text-align: center; }
${R} .of-story-next {
  border-color: rgb(230 201 138 / 0.55);
  background: linear-gradient(150deg, var(--of-tint-strong), transparent 62%), var(--of-surface);
}
${R} .of-story-next .of-section-title { font-size: 1.45rem; }
${R} .of-story-continue { border-inline-start: 3px solid var(--of-li-accent, var(--of-rose)); }
${R} :is(.of-story-next, .of-story-continue) > .of-button { align-self: flex-start; }
${R} .of-chapter-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
${R} .of-chapter-heading { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
${R} .of-chapter-eyebrow { font-size: 0.75rem; font-weight: 700; color: var(--of-text-soft); }
${R} .of-chapter-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.32rem; line-height: 1.08; overflow-wrap: anywhere;
}
${R} h3.of-chapter-title { font-size: 1.14rem; }
${R} .of-chapters { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-chapter {
  display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 18px;
  background: var(--of-surface-hover); border: 1px solid var(--of-border);
}
${R} .of-chapter[data-state="in-progress"] {
  border-color: rgb(230 201 138 / 0.55); box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.22);
}
${R} .of-chapter > .of-button { align-self: flex-start; }
/* A chapter's scenes: stars on a thread. Read ones glow champagne; the one being read breathes in rose. */
${R} .of-path { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 6px 2px; }
${R} .of-path::before {
  content: ""; position: absolute; inset-inline: 10px; top: 50%; height: 1px; opacity: 0.7;
  background: linear-gradient(to right, var(--of-champagne), var(--of-border-strong));
}
${R}[dir="rtl"] .of-path::before { background: linear-gradient(to left, var(--of-champagne), var(--of-border-strong)); }
${R} .of-path-node {
  position: relative; z-index: 1; flex: none; display: grid; place-items: center; width: 14px; height: 14px;
  border-radius: 50%; border: 1.5px solid var(--of-border-strong); background: var(--of-surface-solid);
  color: var(--of-text-soft);
}
${R} .of-path-node:has(svg) { width: 24px; height: 24px; }
${R} .of-path-node[data-state="read"] {
  border-color: transparent; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f6e2b0, ${PALETTE.champagne}); box-shadow: 0 0 9px var(--of-wish-glow);
}
${R} .of-path-node[data-state="current"] {
  border-color: var(--of-accent-text); color: var(--of-accent-text);
  box-shadow: 0 0 0 3px var(--of-glow-soft), 0 0 14px var(--of-glow); animation: of-breathe 2.4s ease-in-out infinite;
}
${R} .of-path-node[data-kind="confrontation"]:not([data-state="read"]) { border-color: var(--of-danger); color: var(--of-danger); }
/* Affection: ten hearts in his colour. */
${R} .of-affection-list { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-affection {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "avatar name name" "avatar hearts hearts";
  align-items: center; column-gap: 10px; row-gap: 3px;
}
${R} .of-affection:has(.of-affection-progress) { grid-template-areas: "avatar name name" "avatar hearts progress"; }
${R} .of-affection > .of-avatar { grid-area: avatar; }
/* The name and the level on one line across both columns: the level sizes only its own line, so a long one ("Level 10
   · named") no longer widens the counter's column and wraps the hearts under it. */
${R} .of-affection-head { grid-area: name; display: flex; align-items: center; gap: 8px; min-width: 0; }
${R} .of-affection-name {
  flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.12rem; line-height: 1.1;
}
${R} .of-affection-level {
  flex: none; margin-inline-start: auto; white-space: nowrap; font-size: 0.74rem; font-weight: 800;
  color: var(--of-accent-text);
}
${R} .of-affection-progress {
  grid-area: progress; justify-self: end; font-size: 0.7rem; line-height: 1.2; font-weight: 600;
  font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--of-text-soft);
}
/* Ten hearts on one line, always: the line shrinks its hearts to fit a narrow column (a phone with large text, a long
   counter) rather than wrapping the last one under the others, and never grows them past 16px. */
${R} .of-hearts {
  grid-area: hearts; display: flex; flex-wrap: nowrap; gap: 3px; min-width: 0;
  color: var(--of-li-accent, var(--of-rose));
}
${R} .of-hearts > .of-heart { flex: 0 1 16px; min-width: 0; }
${R} .of-hearts > .of-heart > svg:not(.of-heart-inner) { width: 100%; height: auto; max-width: 16px; }
/* Ten outer hearts (levels 1-10) with a bond rank's inner heart inside each; the wrapper owns the "off" colour so it
   reaches both hearts, and the inner one sits a little high, in the outer heart's hollow. */
${R} .of-heart { position: relative; display: inline-flex; color: var(--of-border-strong); }
${R} .of-heart[data-on="true"] { color: var(--of-li-accent, var(--of-rose)); }
/* Both inner states sit on the accent fill of a reached outer heart (a bond rank opens only at level 11, so all ten
   outer hearts are filled), so they take --of-on-accent, the ink for text and marks on an accent, rather than
   --of-surface: the surface is translucent over that fill (2.5:1 on Midnight) and on Pearl lighter than the accent
   (1.4:1), and --of-border-strong (1.2:1) was a smudge. Every accent is a light pastel, so only a dark ink clears
   3:1 on all of them. A reached rank is an outline with the accent showing through, so it reads as filled with colour;
   one still to come is solid ink, so it reads as empty, and is drawn at 0.85 against a reached one's full-strength
   outline (the opposite of the earlier look). Lowest across 368 accents: 4.3:1 Midnight, 3.4:1 Pearl filtered. */
${R} .of-heart-inner { position: absolute; inset-inline-start: 50%; top: 50%; translate: -50% -54%; color: var(--of-on-accent); opacity: 0.85; }
${R} .of-heart-inner[data-inner-on="true"] { opacity: 1; }
${R}[data-look="pearl"] .of-hearts { filter: brightness(0.8) saturate(1.35); }
/* A bond rank's "Open {{rank}}" button takes a row of its own under the hearts. With no place in the row's grid it fell
   into the avatar column, which grew to the button's width and squeezed the name and hearts. */
${R} .of-bond-open { grid-column: 2 / -1; justify-self: start; margin-top: 4px; }
/* #2458: a friend's actions take a row of their own under the stars, as a bond rank's button does, so they never fall
   into the avatar column and squeeze the name and stars. */
${R} .of-friend-actions {
  grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 4px; min-width: 0;
}
${R} .of-friend-actions > .of-hint, ${R} .of-friend-actions > .of-error, ${R} .of-friend-actions > .of-route-upset {
  flex-basis: 100%;
}
/* Prestige past level 10 (#2025): three pips, and the extra story they unlock. */
${R} .of-affection:has(.of-prestige) {
  grid-template-areas: "avatar name name" "avatar hearts progress" "avatar prestige prestige";
}
${R} .of-prestige {
  grid-area: prestige; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding-top: 2px;
}
${R} .of-prestige-pips {
  display: inline-flex; align-items: center; gap: 3px; font-size: 0.74rem; font-weight: 800;
  color: var(--of-li-accent, var(--of-rose));
}
${R} .of-prestige-pips > span { margin-right: 3px; color: var(--of-accent-text); }
${R} .of-prestige-pips svg[data-on="false"] { color: var(--of-border-strong); }
/* "Who walks with you this chapter?" */
${R} .of-candidates {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 10px; margin: 0; padding: 0;
  list-style: none;
}
${R} .of-candidate {
  display: flex; flex-direction: column; align-items: center; gap: 6px; width: 100%; height: 100%;
  padding: 18px 10px 14px; border-radius: 20px; cursor: pointer; text-align: center; color: var(--of-text);
  background: linear-gradient(180deg, color-mix(in srgb, var(--of-li-accent) 26%, transparent), transparent 72%), var(--of-surface);
  border-top: 3px solid var(--of-li-accent, var(--of-rose));
  transition: transform 420ms var(--of-ease), box-shadow 420ms var(--of-ease);
}
${R} .of-candidate:hover { transform: translateY(-2px); box-shadow: 0 12px 28px var(--of-glow-soft); }
${R} .of-candidate .of-avatar { margin-bottom: 6px; }
${R} .of-candidate-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.28rem; line-height: 1.05; }
${R} .of-candidate-level {
  display: inline-flex; align-items: center; gap: 4px; font-size: 0.74rem; font-weight: 800; color: var(--of-accent-text);
}
${R} .of-candidate-reason { font-size: 0.82rem; line-height: 1.35; font-style: italic; color: var(--of-text-soft); }
${R} .of-planning { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 10px 0; text-align: center; }
/* "What happened so far…" while a chapter is planned (#2040): it scrolls on its own, and on a short screen it gives up
   its height first (down to about three lines), so the status and Cancel stay on screen. */
${R} .of-dialog-body:has(> .of-so-far) { min-height: 0; }
${R} .of-so-far { display: flex; flex-direction: column; gap: 6px; min-height: 0; text-align: start; }
${R} .of-so-far-text {
  min-height: 6.6em; max-height: 16rem; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
  scrollbar-color: var(--of-border-strong) transparent; padding: 10px 12px; border-radius: 14px;
  border: 1px solid var(--of-border); background: var(--of-surface-hover); color: var(--of-text);
  font-size: 0.92rem; line-height: 1.55; overflow-wrap: anywhere;
}
${R} .of-so-far-text > p + p { margin-top: 0.7em; }
/* The personality quiz while a chapter that opens no arc is planned (#2174): it scrolls on its own, like the story so
   far, so the status and Cancel stay on screen; the scale is five equal points with its two ends named under it. */
${R} .of-dialog-body:has(> .of-quiz) { min-height: 0; }
${R} .of-quiz {
  display: flex; flex-direction: column; align-items: stretch; gap: 10px; min-height: 0; overflow-y: auto;
  overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--of-border-strong) transparent;
  text-align: center;
}
${R} .of-quiz-play { align-self: center; }
/* Under a date's wait (WaitQuiz): its own column below the status, scrolling on its own like Who said what? does. */
${R} .of-wait-quiz {
  flex: none; display: flex; flex-direction: column; align-self: center; width: min(100%, 560px); min-height: 0;
  max-height: 58cqh; padding: 0 16px 18px;
}
${R} .of-quiz-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 4px 10px; }
${R} .of-quiz-statement { margin: 0; font-size: 1.05rem; font-weight: 700; overflow-wrap: anywhere; }
${R} .of-quiz-scale { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
${R} .of-quiz-point {
  min-width: 0; min-height: 44px; border-radius: 14px; border: 1px solid var(--of-border-strong);
  background: var(--of-surface-strong); color: var(--of-text); font: inherit; font-weight: 800; cursor: pointer;
  transition: border-color 240ms var(--of-ease), background-color 240ms var(--of-ease);
}
${R} .of-quiz-point:hover:not([aria-disabled="true"]) { border-color: rgb(230 201 138 / 0.85); }
${R} .of-quiz-point:is([aria-pressed="true"], [data-checked="true"]) { border-color: rgb(230 201 138 / 0.85); background: var(--of-tint-strong); color: var(--of-accent-text); }
/* #2570: the protagonist's quiz asks on the same scale with radio groups: each point is one radio's label, and the
   statement is the group's legend. */
${R} label.of-quiz-point { position: relative; display: grid; place-items: center; }
${R} .of-quiz-point:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} legend.of-quiz-statement { padding: 0; }
${R} .of-quiz-point[aria-disabled="true"] { cursor: default; }
${R} .of-quiz-point[aria-disabled="true"]:not([aria-pressed="true"]) { opacity: 0.6; }
${R} .of-quiz-ends { display: flex; justify-content: space-between; gap: 8px; margin-top: -4px; font-size: 0.75rem; color: var(--of-text-soft); }
${R} .of-quiz-you { margin: 0; font-weight: 700; }
${R} .of-quiz-answers {
  display: flex; flex-direction: column; gap: 6px; margin: 6px 0 0; padding-inline: 3px; list-style: none; text-align: start;
}
${R} .of-quiz-answer { display: flex; align-items: center; gap: 10px; }
${R} .of-quiz-answer-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
${R} .of-quiz-alike { flex: none; font-size: 0.78rem; font-weight: 700; color: var(--of-text-soft); }`;

// Moods: each music cue's scene, until places are painted. Midnight's are deep; Pearl's are light.
const MOODS: Record<Look, Record<string, string>> = {
  midnight: {
    home: "radial-gradient(90% 60% at 18% 8%, rgb(230 201 138 / 0.42), transparent 62%), radial-gradient(80% 60% at 92% 72%, rgb(231 166 184 / 0.3), transparent 66%), linear-gradient(180deg, #3a2a4f 0%, #1d1633 58%, #120d24 100%)",
    date: "radial-gradient(85% 55% at 74% 12%, rgb(255 188 210 / 0.5), transparent 62%), radial-gradient(80% 60% at 8% 82%, rgb(183 156 242 / 0.36), transparent 66%), linear-gradient(180deg, #4a2a55 0%, #26183d 56%, #140e26 100%)",
    tender:
      "radial-gradient(90% 58% at 50% 16%, rgb(231 166 184 / 0.5), transparent 64%), radial-gradient(70% 50% at 16% 92%, rgb(230 201 138 / 0.24), transparent 66%), linear-gradient(180deg, #3d2850 0%, #221a3d 56%, #15102a 100%)",
    tense:
      "radial-gradient(80% 52% at 84% 8%, rgb(140 170 230 / 0.34), transparent 62%), radial-gradient(80% 60% at 8% 70%, rgb(90 80 160 / 0.36), transparent 66%), linear-gradient(180deg, #1d2340 0%, #141832 56%, #0b0d1f 100%)",
    angst:
      "radial-gradient(80% 52% at 14% 12%, rgb(170 60 92 / 0.42), transparent 62%), radial-gradient(80% 60% at 88% 88%, rgb(80 40 122 / 0.46), transparent 66%), linear-gradient(180deg, #1f1430 0%, #150d24 56%, #0a0716 100%)",
    confession:
      "radial-gradient(70% 46% at 50% 26%, rgb(255 214 170 / 0.55), transparent 64%), radial-gradient(100% 70% at 50% 30%, rgb(231 166 184 / 0.3), transparent 72%), linear-gradient(180deg, #4b2f4a 0%, #2a1c3c 56%, #171026 100%)",
  },
  pearl: {
    home: "radial-gradient(90% 60% at 18% 8%, rgb(230 201 138 / 0.5), transparent 62%), radial-gradient(80% 60% at 92% 72%, rgb(231 166 184 / 0.4), transparent 66%), linear-gradient(180deg, #fbefe6 0%, #f3e3ea 56%, #ead8e6 100%)",
    date: "radial-gradient(85% 55% at 74% 12%, rgb(255 178 204 / 0.55), transparent 62%), radial-gradient(80% 60% at 8% 82%, rgb(183 156 242 / 0.4), transparent 66%), linear-gradient(180deg, #fde8ef 0%, #f3dff0 56%, #e9d9f2 100%)",
    tender:
      "radial-gradient(90% 58% at 50% 16%, rgb(231 166 184 / 0.5), transparent 64%), radial-gradient(70% 50% at 16% 92%, rgb(230 201 138 / 0.34), transparent 66%), linear-gradient(180deg, #fbeaf0 0%, #f2e3ef 56%, #eadcef 100%)",
    tense:
      "radial-gradient(80% 52% at 84% 8%, rgb(140 170 230 / 0.42), transparent 62%), radial-gradient(80% 60% at 8% 70%, rgb(120 110 190 / 0.3), transparent 66%), linear-gradient(180deg, #e8ecf6 0%, #dfe2f0 56%, #d6d8ea 100%)",
    angst:
      "radial-gradient(80% 52% at 14% 12%, rgb(176 70 100 / 0.3), transparent 62%), radial-gradient(80% 60% at 88% 88%, rgb(110 70 150 / 0.32), transparent 66%), linear-gradient(180deg, #ece0ea 0%, #e0d2e2 56%, #d4c5da 100%)",
    confession:
      "radial-gradient(70% 46% at 50% 26%, rgb(255 206 150 / 0.6), transparent 64%), radial-gradient(100% 70% at 50% 30%, rgb(231 166 184 / 0.36), transparent 72%), linear-gradient(180deg, #fff1e2 0%, #fbe6ea 56%, #f1dcea 100%)",
  },
};

const moodRules = (look: Look) =>
  Object.entries(MOODS[look])
    .map(
      ([mood, background]) => `${R}[data-look="${look}"] .of-mood[data-mood="${mood}"] { background: ${background}; }`,
    )
    .join("\n");

// The reader: the scene, the face on stage, the dialogue box in the bottom third, choices, panels and the backlog.
const MOBILE_READER_RULES = `
${R} .of-reader-mobile { display: inline-grid; }
${R} .of-reader-desktop { display: none; }
${R} .of-reader-tool { width: 44px; height: 44px; }
${R} .of-reader-secondary[data-expanded="true"] {
  /* Keep the focus padding outside the More button's column. */
  position: absolute; top: calc(100% + 6px); inset-inline-end: -4px;
  display: flex; flex-direction: column; gap: 6px; padding: 4px;
  /* --of-memory-banner-h: a memory banner above the reader (components/MemoryBanner.tsx) takes that much more. */
  max-height: max(44px, calc(100cqh - 120px - var(--of-memory-banner-h, 0px) - var(--of-reader-top, max(12px, env(safe-area-inset-top))) - max(10px, env(safe-area-inset-bottom))));
  overflow-y: auto; overscroll-behavior: contain;
  scrollbar-width: none;
}
${R} .of-reader-secondary > button { flex: none; }
${R} .of-reader-secondary .of-reader-pill { width: 44px; height: 44px; padding: 0; justify-content: center; }
${R} .of-reader-secondary .of-reader-pill > span { display: none; }
${R} .of-reader-bottom { margin-top: auto; }
/* The cut-out continues behind the dialogue, rather than fitting its whole body above the panel. */
${R} .of-reader-stage:has(.of-face-art) {
  position: absolute; inset: clamp(100px, 18cqh, 150px) 0 0;
}
${R} .of-face-art { width: min(100%, 64cqh, 420px); }
${R} .of-face-img[data-cut="true"] { object-fit: cover; object-position: 50% 0; }
`;
const READER_RULES = `
${R} .of-reader {
  position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: clip; isolation: isolate;
}
${R} .of-reader-scene { position: absolute; inset: 0; z-index: 0; overflow: clip; pointer-events: none; }
${R} .of-mood { position: absolute; inset: 0; opacity: 0; transition: opacity 900ms var(--of-ease); }
${R} .of-mood[data-on="true"] { opacity: 1; }
${moodRules("midnight")}
${moodRules("pearl")}
/* The motes drift; their dots (and Pearl's glow on them) are on a still ::before inside, drawn once and moved. */
${R} .of-reader-motes {
  position: absolute; inset: -12%; opacity: 0.55; animation: of-motes 28s ease-in-out infinite alternate;
}
${R} .of-reader-motes::before {
  content: ""; position: absolute; inset: 0;
  background-image:
    radial-gradient(2px 2px at 12% 22%, rgb(255 236 200 / 0.9) 50%, transparent 52%),
    radial-gradient(1.5px 1.5px at 34% 64%, rgb(255 214 228 / 0.8) 50%, transparent 52%),
    radial-gradient(2.4px 2.4px at 58% 18%, rgb(255 246 230 / 0.85) 50%, transparent 52%),
    radial-gradient(1.6px 1.6px at 76% 48%, rgb(255 214 228 / 0.8) 50%, transparent 52%),
    radial-gradient(2px 2px at 88% 82%, rgb(255 236 200 / 0.8) 50%, transparent 52%),
    radial-gradient(1.4px 1.4px at 22% 88%, rgb(255 246 230 / 0.75) 50%, transparent 52%),
    radial-gradient(1.8px 1.8px at 48% 40%, rgb(255 236 200 / 0.7) 50%, transparent 52%);
}
${R}[data-look="pearl"] .of-reader-motes { opacity: 0.9; }
${R}[data-look="pearl"] .of-reader-motes::before { filter: drop-shadow(0 0 2px rgb(231 166 184 / 0.6)); }
${R} .of-reader-vignette {
  position: absolute; inset: 0;
  background: radial-gradient(125% 85% at 50% 38%, transparent 56%, rgb(6 4 18 / 0.48) 100%),
    linear-gradient(to top, rgb(6 4 18 / 0.5) 0%, transparent 40%);
}
${R}[data-look="pearl"] .of-reader-vignette {
  background: radial-gradient(125% 85% at 50% 38%, transparent 58%, rgb(120 70 100 / 0.16) 100%),
    linear-gradient(to top, rgb(120 70 100 / 0.12) 0%, transparent 40%);
}
/* The header: the way out, the chapter's title, and the tools. */
${R} .of-reader-head {
  position: relative; z-index: 3; display: flex; flex-direction: column; gap: 6px;
  padding: var(--of-reader-top, max(12px, env(safe-area-inset-top))) 12px 4px;
}
${R} .of-reader-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
${R} .of-reader-row--sub { align-items: flex-start; }
/* Its buttons wrap to a second line rather than run off a narrow screen. */
${R} .of-reader-row--sub .of-reader-tools { flex: 0 1 auto; flex-wrap: wrap; justify-content: flex-end; min-width: 0; }
${R} .of-reader-title { flex: 1; min-width: 0; display: flex; flex-direction: column; text-shadow: 0 1px 12px rgb(0 0 0 / 0.3); }
${R}[data-look="pearl"] .of-reader-title { text-shadow: 0 1px 10px rgb(255 255 255 / 0.7); }
${R} .of-reader:focus, ${R} .of-reader-title:focus { outline: none; }
${R} .of-reader-title:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 3px; border-radius: 6px; }
${R} .of-reader-eyebrow {
  font-size: 0.68rem; font-weight: 800; line-height: 1.3; letter-spacing: 0.12em; text-transform: uppercase;
  color: var(--of-champagne-text);
}
/* The count moves to its own line whole when the kind and count do not fit together (its leading space collapses). */
${R} .of-reader-scene-count {
  display: inline-block; padding-inline-start: 0.3em; white-space: nowrap; letter-spacing: 0.06em;
  color: var(--of-text-soft);
}
${R} .of-reader-name {
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.24rem; line-height: 1.12;
}
${R} .of-reader-tools { flex: none; display: flex; align-items: center; gap: 6px; }
${R} .of-reader-primary { position: relative; z-index: 1; }
${R} .of-reader-mobile, ${R} .of-reader-secondary { display: none; }
${R} .of-reader-tool { width: 36px; height: 36px; }
${R} .of-reader-tool[aria-pressed="true"] {
  color: ${PALETTE.ink}; border-color: transparent;
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
}
${R} .of-reader-tool[aria-disabled="true"] { opacity: 0.45; cursor: default; }
${R} .of-reader-tool[aria-disabled="true"]:hover { background: var(--of-surface); color: inherit; }
/* The scene's chips stay on one line and scroll sideways, fading at the end. */
/* #2147: its 10px of padding (taken back by the margin, so the row keeps its place) holds the action chips' 44px taps. */
${R} .of-reader-chips {
  flex: 1; min-width: 0; display: flex; gap: 5px; margin: -6px 0; padding: 10px 0; overflow-x: auto; list-style: none;
  scrollbar-width: none; -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent);
  mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent);
}
${R}[dir="rtl"] .of-reader-chips {
  -webkit-mask-image: linear-gradient(to left, #000 calc(100% - 20px), transparent);
  mask-image: linear-gradient(to left, #000 calc(100% - 20px), transparent);
}
${R} .of-reader-chips::-webkit-scrollbar { display: none; }
${R} .of-reader-chip {
  flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; white-space: nowrap;
  font-size: 0.68rem; font-weight: 800; letter-spacing: 0.04em; color: var(--of-text);
  background: var(--of-surface); border: 1px solid var(--of-border);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
}
${R} .of-reader-chip--tag { color: var(--of-accent-text); background: var(--of-tint-strong); border-color: var(--of-border-strong); }
${R} .of-reader-chip--frame { color: var(--of-champagne-text); border-color: rgb(230 201 138 / 0.5); }
${R} .of-reader-chip--replay { color: var(--of-text-soft); }
${R} .of-reader-chip--place { animation: of-place-in 900ms var(--of-ease) both; }
${R} .of-reader-chip--place svg { color: var(--of-champagne-text); }
${R} .of-reader-pill {
  display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 999px;
  font-size: 0.78rem; font-weight: 800; white-space: nowrap; cursor: pointer;
}
${R} .of-reader-pill:not([aria-disabled="true"]):hover { background: var(--of-surface-strong); }
${R} .of-reader-pill--ease { color: var(--of-accent-text); }
${R} .of-reader-pill[aria-disabled="true"] { opacity: 0.55; cursor: not-allowed; }
/* The middle: the place, the face on stage (or a quiet card for a key image), and toasts. */
/* A size container: the face and the quiet card fit whatever height the choices or a panel leave them. */
${R} .of-reader-stage {
  position: relative; z-index: 1; flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: flex-end; overflow: clip; cursor: pointer; container-type: size;
}
${R} .of-face {
  position: relative; flex: 1; min-height: 0; width: 100%; margin: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: flex-end; gap: 10px; padding-bottom: 8px;
  transition: filter 560ms var(--of-ease), transform 560ms var(--of-ease);
}
${R} .of-face[data-speaking="false"] { filter: saturate(0.82) brightness(0.86); transform: scale(0.985); }
${R}[data-look="pearl"] .of-face[data-speaking="false"] { filter: saturate(0.8) brightness(0.97); }
/* The glow behind his art is his own colour, and his face only warms or cools it: a blush is not a different person. */
${R} .of-face[data-face="tender"] { --of-face-aura: color-mix(in srgb, rgb(255 182 202) 45%, var(--of-li-accent)); }
${R} .of-face[data-face="flustered"] { --of-face-aura: color-mix(in srgb, rgb(255 128 166) 45%, var(--of-li-accent)); }
${R} .of-face[data-face="cold"] { --of-face-aura: color-mix(in srgb, rgb(150 192 244) 45%, var(--of-li-accent)); }
${R} .of-face[data-face="hurt"] { --of-face-aura: color-mix(in srgb, rgb(164 142 222) 45%, var(--of-li-accent)); }
${R} .of-face[data-face="angry"] { --of-face-aura: color-mix(in srgb, rgb(244 92 92) 45%, var(--of-li-accent)); }
${R} .of-face-art { position: relative; flex: 1; min-height: 0; width: min(82%, 380px); }
${R} .of-face-art::before {
  content: ""; position: absolute; inset: 10% 6% 0; border-radius: 50%; filter: blur(30px); opacity: 0.55;
  background: radial-gradient(circle, var(--of-face-aura, var(--of-li-accent)), transparent 68%);
}
${R} .of-face-img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 6%; opacity: 0;
  transition: opacity 520ms var(--of-ease);
  -webkit-mask-image: radial-gradient(70% 82% at 50% 40%, #000 62%, transparent 100%);
  mask-image: radial-gradient(70% 82% at 50% 40%, #000 62%, transparent 100%);
}
${R} .of-face-img[data-front="true"] { opacity: 1; }
/* A cut-out has no backdrop to hide: he stands whole on the stage's floor, unmasked. */
${R} .of-face-img[data-cut="true"] {
  object-fit: contain; object-position: 50% 100%; -webkit-mask-image: none; mask-image: none;
}
${R} .of-face-medallion {
  --of-medallion: clamp(48px, min(210px, 54cqw, calc(100cqh - 66px)), 210px);
  position: relative; flex: none; display: grid; place-items: center; width: var(--of-medallion); aspect-ratio: 1;
  margin: 0 0 4px;
}
${R} .of-face-medallion::before {
  content: ""; position: absolute; inset: 0; border-radius: 50%;
  background:
    radial-gradient(circle at 32% 24%, rgb(255 255 255 / 0.55), transparent 50%),
    linear-gradient(150deg, color-mix(in srgb, var(--of-li-accent) 80%, white), var(--of-li-accent) 55%,
      color-mix(in srgb, var(--of-li-accent) 72%, ${PALETTE.ink}));
  box-shadow: 0 0 0 3px var(--of-wish-ring), 0 18px 40px rgb(0 0 0 / 0.3), 0 0 46px var(--of-glow-soft);
}
/* The aura breathes; its blur is on a still ::before inside it, drawn once and scaled with it. */
${R} .of-face-aura {
  position: absolute; inset: -26%; opacity: 0.6; animation: of-breathe 5s ease-in-out infinite;
}
${R} .of-face-aura::before {
  content: ""; position: absolute; inset: 0; border-radius: 50%; filter: blur(10px);
  background: radial-gradient(circle, var(--of-face-aura, var(--of-li-accent)) 0%, transparent 66%);
}
${R} .of-face-ring {
  position: absolute; inset: -9px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--of-li-accent) 55%, white);
  box-shadow: 0 0 0 7px color-mix(in srgb, var(--of-li-accent) 16%, transparent);
}
${R} .of-face-initials {
  position: relative; font-family: var(--of-font-display); font-weight: 600; font-size: calc(var(--of-medallion) * 0.34);
  letter-spacing: 0.02em; color: ${PALETTE.ink}; text-shadow: 0 1px 0 rgb(255 255 255 / 0.45);
}
${R} .of-face-chip {
  display: inline-flex; align-items: center; gap: 5px; padding: 4px 12px; border-radius: 999px;
  font-size: 0.74rem; font-weight: 800; letter-spacing: 0.04em; color: var(--of-text);
  background: var(--of-surface-strong); border: 1px solid var(--of-border);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
  animation: of-fade-in 420ms var(--of-ease) both;
}
${R} .of-face-chip svg { color: var(--of-accent-text); }
${R} .of-cg-quiet {
  position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
  width: clamp(120px, min(78cqw, 330px, calc((100cqh - 28px) * 0.8)), 330px); aspect-ratio: 4 / 5; margin: 0 0 14px;
  padding: 18px; border-radius: 28px; text-align: center;
  border-color: rgb(230 201 138 / 0.5); animation: of-rise 700ms var(--of-ease) both;
}
${R} .of-cg-frame {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; width: 68%;
  aspect-ratio: 1; border-radius: 50%; color: var(--of-champagne-text);
  background: radial-gradient(circle, var(--of-tint-strong), transparent 70%);
  border: 1px solid rgb(230 201 138 / 0.5); box-shadow: inset 0 0 34px rgb(230 201 138 / 0.18);
}
${R} .of-cg-names { font-family: var(--of-font-display); font-weight: 600; font-size: 1.45rem; color: var(--of-text); }
${R} .of-toasts {
  position: absolute; top: 10px; inset-inline: 12px; z-index: 3; display: flex; flex-direction: column;
  align-items: center; gap: 8px; pointer-events: none;
}
${R} .of-toast {
  display: inline-flex; align-items: center; gap: 8px; margin: 0; padding: 8px 16px; border-radius: 999px;
  background: var(--of-surface-strong); border: 1px solid var(--of-border-strong); box-shadow: var(--of-panel-shadow);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
  animation: of-toast 3.2s var(--of-ease) both;
}
${R} .of-toast--remember {
  padding: 8px 20px; font-family: var(--of-font-hand); font-weight: 500; font-size: 1.45rem; line-height: 1.1;
  color: var(--of-text);
}
${R} .of-toast--remember svg { color: var(--of-accent-text); }
${R} .of-toast--starlight { font-weight: 800; font-size: 0.86rem; color: var(--of-champagne-text); }
/* #2044's "You unlocked a new sticker", over any screen, below the top bar; StickerNotice moves it below a taller
   header (his thread's, the reader's) so his name, Close and the reader's tools stay in view. */
${R} .of-toasts--app { top: 64px; z-index: 8; }
/* #2046: what a side-with pick moved with one love interest, in his colour. */
${R} .of-toast--affection {
  font-weight: 800; font-size: 0.86rem; color: var(--of-text);
  border-color: color-mix(in srgb, var(--of-li-accent, var(--of-rose)) 55%, var(--of-border-strong));
}
${R} .of-toast--affection svg { flex: none; color: var(--of-li-accent, var(--of-rose)); }
/* The bottom third: the dialogue box and its choices, or the panel that stands in for them. */
${R} .of-reader-bottom {
  position: relative; z-index: 2; min-height: 30%; display: flex; flex-direction: column; justify-content: flex-end;
  gap: 10px; padding: 18px 10px max(10px, env(safe-area-inset-bottom));
}
${R} .of-dialogue-wrap { cursor: pointer; }
${R} .of-dialogue {
  position: relative; display: flex; flex-direction: column; gap: 6px; min-height: 128px; padding: 22px 18px 16px;
  border-radius: 22px;
}
${R} .of-dialogue::before {
  content: ""; position: absolute; inset: 5px; border-radius: 17px; pointer-events: none;
  border: 1px solid rgb(230 201 138 / 0.26);
}
${R} .of-nameplate {
  position: absolute; top: -15px; inset-inline-start: 16px; display: inline-flex; align-items: center; gap: 8px;
  max-width: calc(100% - 32px); margin: 0; padding: 6px 16px; border-radius: 999px; overflow: hidden;
  white-space: nowrap; text-overflow: ellipsis; font-family: var(--of-font-display); font-weight: 600; font-size: 1.14rem;
  line-height: 1; color: ${PALETTE.ink};
  background: linear-gradient(135deg, color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 62%, white), var(--of-li-accent, ${PALETTE.rose}));
  box-shadow: 0 6px 16px rgb(0 0 0 / 0.2), inset 0 1px 0 rgb(255 255 255 / 0.6);
}
${R} .of-nameplate[data-voice="protagonist"] { background: linear-gradient(135deg, #f3dcaa, ${PALETTE.rose}); }
${R} .of-nameplate[data-voice="other"] { background: linear-gradient(135deg, #f6ecd6, ${PALETTE.champagne}); }
${R} .of-nameplate-tag {
  display: inline-flex; align-items: center; gap: 3px; font-family: var(--of-font-body); font-size: 0.6rem; font-weight: 800;
  letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.78;
}
${R} .of-line {
  max-height: 9.8em; margin: 0; padding-inline-end: 34px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: 1.02rem; line-height: 1.62; color: var(--of-text); scrollbar-gutter: stable;
}
/* While the box follows a line it clips, and DialogueBox lifts the text instead of scrolling (iOS undid the scrolls).
   The gutter stays, so the text keeps its width when the box scrolls again. */
${R} .of-line[data-lifting="true"] { overflow-y: hidden; }
${R} .of-line > [aria-hidden="true"] { display: block; }
${R} .of-line-rest { visibility: hidden; }
${R} .of-line--thought { font-style: italic; color: var(--of-text-soft); }
${R} .of-line--thought > [aria-hidden="true"]::before { content: "("; }
${R} .of-line--thought > [aria-hidden="true"]::after { content: ")"; }
${R} .of-line--thought > [aria-hidden="true"][data-done="false"]::after { visibility: hidden; }
${R} .of-line--his-thought {
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.2rem; line-height: 1.45;
  color: color-mix(in srgb, var(--of-li-accent) 45%, var(--of-text));
  text-shadow: 0 0 16px color-mix(in srgb, var(--of-li-accent) 40%, transparent);
}
${R} .of-line--aftermath { padding-inline: 18px; font-style: italic; text-align: center; color: var(--of-text-soft); }
${R} .of-next {
  position: absolute; bottom: 6px; inset-inline-end: 6px; display: grid; place-items: center; width: 44px; height: 44px;
  padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--of-accent-text); cursor: pointer;
}
${R} .of-next:hover { background: var(--of-surface-hover); }
${R} .of-next[data-done="true"] svg { animation: of-nudge 1.6s ease-in-out infinite; }
${R} .of-next[data-done="false"] { color: var(--of-text-faint); }
${R} .of-choices-panel { display: flex; flex-direction: column; gap: 8px; padding: 0 4px; animation: of-rise 480ms var(--of-ease) both; }
${R} .of-choices-heading {
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.2rem; text-align: center;
  text-shadow: 0 1px 10px rgb(0 0 0 / 0.3);
}
${R}[data-look="pearl"] .of-choices-heading { text-shadow: 0 1px 10px rgb(255 255 255 / 0.8); }
${R} .of-choices-note {
  display: flex; align-items: center; justify-content: center; gap: 6px; margin: -4px 0 0; font-size: 0.78rem;
  font-weight: 700; text-align: center; color: var(--of-champagne-text);
}
${R} .of-choice-pills { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-choice-pill {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 10px 18px; border-radius: 999px;
  border: 1px solid var(--of-border-strong); background: var(--of-surface-strong); color: var(--of-text);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
  box-shadow: inset 0 1px 0 var(--of-highlight), var(--of-panel-shadow);
  font-weight: 700; font-size: 0.95rem; line-height: 1.3; text-align: start; cursor: pointer;
  transition: transform 360ms var(--of-ease), border-color 360ms var(--of-ease), background-color 360ms var(--of-ease);
}
${R} .of-choice-pill:hover {
  transform: translateY(-1px); border-color: rgb(230 201 138 / 0.85);
  background: linear-gradient(135deg, var(--of-tint-strong), rgb(230 201 138 / 0.16)), var(--of-surface-strong);
}
${R} .of-choice-pill[aria-disabled="true"] { opacity: 0.65; cursor: progress; transform: none; }
${R} .of-choice-pill-mark { flex: none; color: var(--of-accent-text); }
${R} .of-choice-pill-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
${R} .of-choice-pill[data-first="true"] { border-color: rgb(230 201 138 / 0.7); }
${R} .of-choice-first {
  flex: none; padding: 2px 8px; border-radius: 999px; font-size: 0.62rem; font-weight: 800; letter-spacing: 0.06em;
  text-transform: uppercase; color: var(--of-accent-text); background: var(--of-tint-strong);
}
/* #2046: whom a side-with option backs. On a replay "Your first choice" sits beside it; where the two would squeeze the
   label (a phone, the desktop frame), the label keeps room for a few words and the badge that does not fit wraps under
   it, at the end. A one-line pill keeps its capsule (24px is half its 48px); a taller one rounds its corners only, so
   a capsule's curve never cuts into that badge. */
${R} .of-choice-backs {
  flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 8px;
  border-radius: 999px; font-size: 0.7rem; font-weight: 800; color: var(--of-accent-text); background: var(--of-tint-strong);
}
${R} .of-choices-panel[data-side="true"] .of-choice-pill { flex-wrap: wrap; row-gap: 4px; border-radius: 24px; }
${R} .of-choices-panel[data-side="true"] .of-choice-pill-text { flex-basis: 10ch; }
${R} .of-choices-panel[data-side="true"] .of-choice-first { margin-inline-start: auto; }
${R} .of-choices-panel[data-kind="big"] .of-choice-pill {
  border-color: rgb(230 201 138 / 0.85); box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.35), 0 0 20px rgb(230 201 138 / 0.22);
}
/* #2146: a closing decision's four options and Write your own… sit a little closer, so on a 375 × 667 phone the
   heading stays clear of the header (the pills keep a 44px tap target). */
${R} .of-choices-panel[data-kind="big"] .of-choice-pills:has(> li:nth-child(5)) { gap: 6px; }
${R} .of-choices-panel[data-kind="big"] .of-choice-pills:has(> li:nth-child(5)) .of-choice-pill { min-height: 44px; padding-block: 8px; }
/* On a short phone the line above the decision keeps only its own height and the panel tightens, so the five pills fit
   under the header whatever the system font (CI's taller Linux fonts overlapped it by 18px). */
@container of-frame (max-height: 760px) {
  ${R} .of-reader-bottom:has(.of-choices-panel[data-kind="big"] .of-choice-pills > li:nth-child(5)) { gap: 6px; padding-top: 6px; }
  ${R} .of-reader-bottom:has(.of-choices-panel[data-kind="big"] .of-choice-pills > li:nth-child(5)) .of-dialogue { min-height: 0; }
  ${R} .of-choices-panel[data-kind="big"]:has(.of-choice-pills > li:nth-child(5)) { gap: 4px; }
}
${R} .of-choices-status { min-height: 1.2em; margin: 0; font-size: 0.8rem; text-align: center; color: var(--of-text-soft); }
${R} .of-choices-status:empty { min-height: 0; }
${R} .of-reader-panel {
  display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 18px 16px; border-radius: 22px;
  text-align: center;
}
${R} .of-reader-panel .of-body { max-width: 36ch; }
/* Who said what? (#2041) under the writing panel: it scrolls on its own when the bottom third runs out of room, and
   while it plays the panel keeps only its title and buttons. */
${R} .of-wsw {
  gap: 8px; min-height: 0; max-height: 62cqh; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
  scrollbar-color: var(--of-border-strong) transparent;
}
${R} .of-wsw-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 4px 10px; }
${R} .of-wsw-line { margin: 0; font-size: 1.1rem; overflow-wrap: anywhere; }
${R} .of-wsw-choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
${R} .of-wsw-choices > li { display: flex; min-width: 0; }
${R} .of-wsw-play { align-self: center; }
${R} .of-reader-bottom:has(.of-wsw) .of-writing :is(.of-quill, .of-hint) { display: none; }
${R} .of-quill {
  display: grid; place-items: center; width: 46px; height: 46px; border-radius: 50%; color: var(--of-accent-text);
  background: var(--of-tint); animation: of-write 1.8s ease-in-out infinite;
}
${R} .of-declined { display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: 22px; border-color: rgb(240 138 164 / 0.55); }
${R} .of-declined-head { display: flex; align-items: center; gap: 8px; color: var(--of-accent-text); }
${R} .of-declined-head .of-section-title { color: var(--of-text); }
${R} .of-declined .of-select-row { flex-wrap: wrap; }
${R} .of-declined .of-select-row > .of-input { min-width: 160px; }
${R} .of-tags-card {
  display: flex; flex-direction: column; gap: 10px; padding: 18px 16px; border-radius: 22px;
  border-color: rgb(230 201 138 / 0.55);
}
${R} .of-tags-card .of-hint { display: block; }
${R} .of-tags-card .of-hint > svg { display: inline-block; width: 13px; height: 13px; margin-inline-start: 6px; vertical-align: middle; }
${R} .of-tag-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
${R} .of-tag {
  padding: 4px 11px; border-radius: 999px; font-size: 0.8rem; font-weight: 800; color: var(--of-accent-text);
  background: var(--of-tint-strong); border: 1px solid var(--of-border-strong);
}
${R} .of-chapter-end { gap: 8px; }
/* #3164: with up to five love interests and her friends paid, the list at a chapter's end scrolls when the reader runs out
   of room (always one row or more of it), and its title and buttons stay in view. The games' results, which use the same
   panel, scroll as pages. */
${R} .of-reader-bottom .of-chapter-end {
  min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--of-border-strong) transparent;
}
${R} .of-reader-bottom .of-chapter-end > :not(.of-grants) { flex: none; }
${R} .of-reader-bottom .of-chapter-end > .of-grants {
  flex: 0 1 auto; min-height: 46px; overflow-y: auto; scrollbar-width: thin; border-radius: 14px;
}
${R} .of-reader-bottom .of-chapter-end > .of-grants:focus-visible { outline: 2px solid var(--of-focus); outline-offset: -2px; }
${R} .of-reader-bottom .of-chapter-end .of-grant { flex: none; }
${R} .of-chapter-end-mark {
  display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; color: var(--of-champagne-text);
  background: radial-gradient(circle, rgb(230 201 138 / 0.3), transparent 70%); box-shadow: 0 0 30px var(--of-wish-glow);
}
@container of-frame (max-height: 640px) { ${R} .of-reader-bottom .of-chapter-end-mark { display: none; } }
/* A phone turned sideways: the header above names the chapter already. */
@container of-frame (max-height: 420px) {
  ${R} .of-reader-bottom .of-chapter-end { gap: 4px; padding-block: 10px; }
  ${R} .of-reader-bottom .of-chapter-end > .of-subtitle { display: none; }
  ${R} .of-reader-bottom .of-chapter-end > .of-grants { margin: 0; }
}
${R} .of-chapter-end-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.85rem; line-height: 1.05; padding-bottom: 0.06em;
  background: var(--of-title-ink); -webkit-background-clip: text; background-clip: text; color: transparent;
}
${R} .of-chapter-end-title:focus { outline: none; }
${R} .of-chapter-end-title:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 4px; border-radius: 6px; }
${R} .of-grants { display: flex; flex-direction: column; gap: 6px; width: 100%; margin: 4px 0; padding: 0; list-style: none; }
${R} .of-grant {
  display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 14px; text-align: start;
  background: var(--of-surface-hover); font-weight: 700; font-size: 0.9rem;
}
${R} .of-grant > span:not(.of-avatar):not(.of-badge) { flex: 1; min-width: 0; }
${R} .of-grant--starlight { color: var(--of-champagne-text); }
${R} .of-grant[data-rose="true"] .of-badge { color: ${PALETTE.ink}; background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne}); }
${R} .of-reader-notice { align-items: center; justify-content: space-between; flex-wrap: wrap; }
/* Its action stays on one line, and goes to its own line (at its end) when the text needs the room. */
${R} .of-reader-notice > span { flex: 1 1 16rem; }
${R} .of-reader-notice .of-button { margin-inline-start: auto; white-space: nowrap; }
${R} .of-reader-show { position: absolute; bottom: max(14px, env(safe-area-inset-bottom)); inset-inline-end: 14px; }
/* A frame wider than a phone (the 9:16 stage in a desktop window, or fullscreen) stands the figure as a phone does: it
   runs on behind the choices and the text box, its head in the scene's upper part, instead of fitting its whole body
   above them, mid-scene. Its width follows the stage's height (the phone's 420px cap would crop a tall stage's cut-out
   at its sides). */
@container of-frame (width > 560px) {
  ${R} .of-reader-bottom { margin-top: auto; }
  ${R} .of-reader-stage:has(.of-face-art) { position: absolute; inset: clamp(100px, 18cqh, 150px) 0 0; }
  ${R} .of-reader-stage .of-face-art { width: min(100%, 64cqh); }
  ${R} .of-reader-stage .of-face-img[data-cut="true"] { object-fit: cover; object-position: 50% 0; }
}
@container of-frame (max-width: 560px) { ${MOBILE_READER_RULES} }
/* A phone turned sideways still uses the mobile controls, even with a wide viewport. */
@media (pointer: coarse) and (max-height: 560px) {
  ${R} .of-stage:has(.of-reader) { width: 100cqw; height: 100cqh; aspect-ratio: auto; border-radius: 0; box-shadow: none; }
  ${R} .of-stage:has(.of-reader)::after { display: none; }
  ${MOBILE_READER_RULES}
}
/* The backlog. */
${R} .of-log {
  display: flex; flex-direction: column; gap: 10px; max-height: 52vh; margin: 0; padding: 0 4px 0 0; overflow-y: auto;
  list-style: none; scrollbar-width: thin; border-radius: 8px;
}
${R} .of-log-line { display: flex; align-items: flex-start; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--of-border); }
${R} .of-log-line:last-child { border-bottom: 0; }
${R} .of-log-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
${R} .of-log-who {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.02rem;
  color: color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 45%, var(--of-text));
}
${R} .of-log-said { font-size: 0.92rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
${R} .of-log-line[data-thought="true"] .of-log-said { font-style: italic; color: var(--of-text-soft); }
${R} .of-log-line[data-voice="narration"] .of-log-said { color: var(--of-text-soft); }
${R} .of-log-star { width: 34px; height: 34px; border: 0; background: transparent; color: var(--of-text-soft); }
${R} .of-log-star[aria-pressed="true"] { color: var(--of-champagne-text); }
${R} .of-log-edit { width: 34px; height: 34px; border: 0; background: transparent; color: var(--of-text-soft); }
/* Edit lines (#2924): each line a fieldset of who says it and its words. The list scrolls on its own, as the backlog
   does, so Save stays on screen; its padding keeps a field's focus ring inside it. */
${R} .of-line-edit-intro { display: flex; flex-direction: column; gap: 6px; }
${R} .of-line-edits {
  display: flex; flex-direction: column; gap: 12px; max-height: 52vh; margin: 0; padding: 4px; overflow-y: auto;
  overscroll-behavior: contain; list-style: none; scrollbar-width: thin;
}
${R} .of-line-edit {
  display: flex; flex-direction: column; gap: 6px; min-width: 0; margin: 0; padding: 0 0 12px; border: 0;
  border-bottom: 1px solid var(--of-border);
}
${R} .of-line-edits > li:last-child .of-line-edit { padding-bottom: 0; border-bottom: 0; }`;

// Home. The layers fill the whole stage, behind the top bar and the dock: .of-home is not positioned, so they
// anchor to the stage body. Its grid keeps everything that takes a tap apart: the note across the top, the rail at the
// inline start, and beside it the figure's cell with his nameplate under it. The figure stands in its cell (its art may
// run on behind the rail, the nameplate and the dock), and his tap zones and pills never leave it, so nothing covers
// them at any size. The pointer sets --of-px and --of-py (−1..1); L0 moves 6 px, the figure 14 px (plus a 5 px drift),
// the light 20 px.
const SKIES = {
  dawn: {
    tint: "linear-gradient(180deg, rgb(255 170 140 / 0.24) 0%, rgb(255 210 170 / 0.1) 42%, transparent 72%)",
    light: "rgb(255 214 170 / 0.55)",
    top: "rgb(255 196 168 / 0.92)",
    bottom: "rgb(255 230 196 / 0.7)",
    glow: "rgb(255 200 160 / 0.4)",
    stars: "0",
  },
  day: {
    tint: "linear-gradient(180deg, rgb(255 248 230 / 0.16) 0%, transparent 60%)",
    light: "rgb(255 248 228 / 0.46)",
    top: "rgb(214 232 255 / 0.9)",
    bottom: "rgb(255 246 230 / 0.72)",
    glow: "rgb(255 250 230 / 0.34)",
    stars: "0",
  },
  dusk: {
    tint: "linear-gradient(180deg, rgb(236 120 150 / 0.26) 0%, rgb(140 90 200 / 0.16) 52%, transparent 86%)",
    light: "rgb(255 170 190 / 0.42)",
    top: "rgb(240 150 180 / 0.88)",
    bottom: "rgb(150 110 200 / 0.72)",
    glow: "rgb(231 166 184 / 0.38)",
    stars: "0.4",
  },
  night: {
    tint: "linear-gradient(180deg, rgb(16 18 64 / 0.44) 0%, rgb(10 8 30 / 0.22) 62%, rgb(10 8 30 / 0.12) 100%)",
    light: "rgb(170 180 255 / 0.24)",
    top: "rgb(40 46 116 / 0.92)",
    bottom: "rgb(24 22 72 / 0.92)",
    glow: "rgb(140 150 255 / 0.26)",
    stars: "0.95",
  },
} as const;

const skyRules = () =>
  Object.entries(SKIES)
    .map(
      ([sky, value]) =>
        `${R} .of-home[data-sky="${sky}"] { --of-home-tint: ${value.tint}; --of-home-light: ${value.light}; ` +
        `--of-home-window-top: ${value.top}; --of-home-window-bottom: ${value.bottom}; ` +
        `--of-home-window-glow: ${value.glow}; --of-home-stars: ${value.stars}; }`,
    )
    .join("\n");

const HOME_RULES = `
/* The note's row gives way first (its text scrolls), so the rail and the figure's cell always have their room: the
   second row is at least as tall as the rail, and as the cell's minimum plus the nameplate. */
${R} .of-home {
  --of-px: 0; --of-py: 0;
  flex: 1; min-height: 0; display: grid; gap: 8px; padding: 2px 12px 10px;
  grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, auto) minmax(auto, 1fr);
  grid-template-areas: "top top" "rail main";
}
${R} :is(.of-home-layers, .of-home-front) { position: absolute; inset: 0; overflow: clip; pointer-events: none; }
${R} .of-home-layers { z-index: 0; }
/* After the figure's cell, at its z-index: the light and the shade fall over him, under the note, rail and plate. */
${R} .of-home-front { z-index: 1; }
${skyRules()}
${R} .of-home-l0 {
  position: absolute; inset: -24px; background: ${MOODS.midnight.home};
  transform: translate3d(calc(var(--of-px) * -6px), calc(var(--of-py) * -4px), 0);
  transition: transform 900ms var(--of-ease);
}
${R}[data-look="pearl"] .of-home-l0 { background: ${MOODS.pearl.home}; }
${R} .of-home-stars {
  position: absolute; inset: 0 0 40%; opacity: var(--of-home-stars, 0); transition: opacity 1.2s var(--of-ease);
  background-image:
    radial-gradient(1.4px 1.4px at 10% 14%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 24% 34%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.6px 1.6px at 41% 9%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 58% 27%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 71% 6%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.8px 1.8px at 88% 22%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1px 1px at 16% 52%, var(--of-star) 50%, transparent 52%),
    radial-gradient(1.2px 1.2px at 47% 44%, var(--of-star) 50%, transparent 52%);
  animation: of-home-twinkle 7s ease-in-out infinite alternate;
}
/* #2141: at dawn and by day the stars are hidden (opacity 0), so their twinkle holds still until dusk. */
${R} .of-home:is([data-sky="dawn"], [data-sky="day"]) .of-home-stars { animation-play-state: paused; }
/* An arched window onto the sky: the room's only light, in the colour of the hour. */
${R} .of-home-window {
  position: absolute; top: 12%; inset-inline-end: 9%; width: 36%; aspect-ratio: 3 / 4.6; opacity: 0.5;
  border-radius: 999px 999px 14px 14px;
  background:
    linear-gradient(90deg, transparent calc(50% - 1px), rgb(255 255 255 / 0.16) calc(50% - 1px) calc(50% + 1px),
      transparent calc(50% + 1px)),
    linear-gradient(180deg, transparent 46%, rgb(255 255 255 / 0.14) 46% calc(46% + 2px), transparent calc(46% + 2px)),
    linear-gradient(180deg, var(--of-home-window-top), var(--of-home-window-bottom));
  box-shadow: 0 0 70px 10px var(--of-home-window-glow), inset 0 0 0 2px rgb(255 255 255 / 0.08);
  -webkit-mask-image: linear-gradient(to bottom, #000 70%, transparent);
  mask-image: linear-gradient(to bottom, #000 70%, transparent);
}
${R}[data-look="pearl"] .of-home-window { opacity: 0.62; }
/* His CG or a painted place, dimmed a little so he stands out in front of it. */
${R} .of-home-backdrop {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: brightness(0.78) saturate(0.92);
}
${R}[data-look="pearl"] .of-home-backdrop { filter: brightness(0.96) saturate(0.9); }
/* #2128: the figurines bought in the Shop, on a small wall ledge of their own at the room's inline end, under the
   window and over a painted backdrop alike: low enough to clear the note, high enough to clear the nameplate and the
   dock, and behind him. */
${R} .of-home-figurines {
  position: absolute; inset-inline-end: calc(24px + 4%); bottom: calc(24px + 30%); max-width: 44%;
  display: flex; align-items: flex-end; justify-content: flex-end; gap: 2px; padding: 0 8px 1px;
  border-bottom: 6px solid color-mix(in srgb, ${PALETTE.champagne} 62%, #8a5a3c); border-radius: 0 0 3px 3px;
  box-shadow: 0 8px 10px -7px rgb(10 8 26 / 0.55);
}
${R} .of-home-figurine {
  display: block; flex: 0 1 auto; min-width: 0; width: clamp(30px, 9cqw, 52px); aspect-ratio: 2 / 3; height: auto;
  object-fit: contain; filter: drop-shadow(0 3px 2px rgb(43 34 54 / 0.35));
}
/* #2138: a figurine that is still being painted holds its place as a faint, breathing stand-in. */
${R} .of-home-figurine--painting {
  border-radius: 40% 40% 12% 12%; background: color-mix(in srgb, ${PALETTE.champagne} 35%, transparent);
  filter: none; animation: of-breathe 2.4s ease-in-out infinite;
}
${R} .of-home-l1 { position: absolute; inset: 0; background: var(--of-home-tint); }
${R}[data-look="pearl"] .of-home[data-sky="night"] {
  --of-home-tint: linear-gradient(180deg, rgb(110 110 190 / 0.24) 0%, rgb(140 120 200 / 0.1) 62%, transparent 100%);
}
${R} .of-home-l3 {
  position: absolute; inset: -30px;
  transform: translate3d(calc(var(--of-px) * 20px), calc(var(--of-py) * 12px), 0);
  transition: transform 900ms var(--of-ease);
}
${R}[data-look="pearl"] .of-home-l3 { opacity: 0.8; }
/* #2141: Midnight's light layer screen-blended, but it is the first thing drawn in the front's own group (a stacking
   context), over nothing, where screen draws the same as normal; the blend cost a compositing pass every frame. The
   front keeps the no-op filter that stands in for the group the blend gave it, so its edges are drawn as before. */
${R}[data-look="midnight"] .of-home-front { filter: blur(0px); }
/* The beam fades in and out; its blur is on a still ::before inside it, drawn once (on the fading beam itself the
   22 px blur was redone every frame). */
${R} .of-home-beam {
  position: absolute; top: -6%; inset-inline-end: 2%; width: 66%; height: 92%; transform: skewX(-12deg);
  animation: of-home-beam 14s ease-in-out infinite alternate;
}
${R} .of-home-beam::before {
  content: ""; position: absolute; inset: 0; filter: blur(22px);
  background: linear-gradient(196deg, var(--of-home-light) 0%, transparent 58%);
}
${R} .of-home-motes {
  position: absolute; inset: 0; opacity: 0.6;
  background-image:
    radial-gradient(2px 2px at 14% 26%, rgb(255 236 200 / 0.9) 50%, transparent 52%),
    radial-gradient(1.5px 1.5px at 32% 62%, rgb(255 214 228 / 0.8) 50%, transparent 52%),
    radial-gradient(2.2px 2.2px at 61% 20%, rgb(255 246 230 / 0.85) 50%, transparent 52%),
    radial-gradient(1.6px 1.6px at 78% 46%, rgb(255 214 228 / 0.8) 50%, transparent 52%),
    radial-gradient(1.8px 1.8px at 86% 78%, rgb(255 236 200 / 0.75) 50%, transparent 52%),
    radial-gradient(1.4px 1.4px at 24% 84%, rgb(255 246 230 / 0.7) 50%, transparent 52%);
  animation: of-motes 30s ease-in-out infinite alternate;
}
/* Keeps the note and the nameplate readable, and lets his figure fade into the floor. */
${R} .of-home-shade {
  position: absolute; inset: 0;
  background: linear-gradient(to bottom, rgb(10 8 26 / 0.42) 0%, transparent 20%, transparent 60%, rgb(10 8 26 / 0.74) 100%);
}
${R}[data-look="pearl"] .of-home-shade {
  background: linear-gradient(to bottom, rgb(247 241 236 / 0.46) 0%, transparent 20%, transparent 62%, rgb(247 236 240 / 0.8) 100%);
}
${R} .of-home[data-rupture="true"] .of-home-l1 { background: var(--of-home-tint), linear-gradient(rgb(90 110 160 / 0.16), rgb(90 110 160 / 0.16)); }

/* L2: the figure's cell (a size container: cqw and cqh below are its own) and his nameplate under it. */
/* Its first row is the cell: at least 128 px, and as tall as the line he noticed (on Me), which stands in it. The
   128 px floor is the row's, not a min-height on the cell: when a short stage left the row at that min-height, Chrome
   kept the cell 128 px tall but read its cqh as 0, and his figure and medallion shrank to nothing. */
${R} .of-home-main {
  grid-area: main; min-width: 0; display: grid; grid-template: minmax(128px, 1fr) auto / minmax(0, 1fr); gap: 8px;
  pointer-events: none;
}
${R} .of-home-stage { grid-area: 1 / 1; position: relative; z-index: 1; container-type: size; }
${R} .of-home-main > .of-home-foot { grid-area: 2 / 1; }
/* Me: what a love interest noticed about her look (P19), at the cell's inline end above her name, over the cell (her
   art may run on behind it) and under nothing that takes a tap. */
${R} .of-home-noticed {
  grid-area: 1 / 1; align-self: end; justify-self: end; position: relative; z-index: 3; min-width: 0;
  max-width: min(100%, 300px);
}
${R} .of-home-noticed .of-noticed { padding: 8px 12px; }
${R} .of-home-noticed .of-noticed-line { font-size: clamp(1rem, 5cqw, 1.3rem); }
/* A cut-out or a look (832 × 1216) stands in the cell: as wide as keeps his head and heart zones inside it (its end
   may reach the stage's edge, 12 px past the cell), and no taller than 1 / 0.62 of the cell, so his hand zone (down to
   56 % of the art) stays in it. His head sits as high as keeps his feet behind the dock (96 px under the cell) and
   8 px under the note, but never lower than puts the art's 58 % line on the cell's floor. Initials or an avatar stand
   in its middle, as a medallion or cameo. */
${R} .of-figure {
  --of-figure-w: min((100cqw + 12px) / 0.67, 100cqh * 1.1036);
  position: absolute; width: var(--of-figure-w); aspect-ratio: 832 / 1216;
  inset-inline-start: min((100cqw - var(--of-figure-w)) / 2, 100cqw + 12px - var(--of-figure-w));
  top: min(100cqh - var(--of-figure-w) * 0.848, max(8px, 100cqh + 96px - var(--of-figure-w) * 1.4615));
  pointer-events: none; animation: of-fade-in 700ms var(--of-ease) both;
}
${R} :is(.of-figure-parallax, .of-figure-drift, .of-figure-breathe) { position: absolute; inset: 0; }
${R} .of-figure-parallax {
  transform: translate3d(calc(var(--of-px) * 14px), calc(var(--of-py) * 8px), 0); transition: transform 700ms var(--of-ease);
}
${R} .of-figure-drift { animation: of-figure-drift 19s ease-in-out infinite alternate; }
${R} .of-figure-breathe {
  transform-origin: 50% 100%; animation: of-figure-breathe 4.5s ease-in-out infinite;
  transition: filter 700ms var(--of-ease);
}
${R} .of-figure[data-face="tender"] { --of-face-aura: rgb(255 182 202 / 0.95); }
${R} .of-figure[data-face="flustered"] { --of-face-aura: rgb(255 128 166 / 0.95); }
${R} .of-figure[data-face="cold"] { --of-face-aura: rgb(150 192 244 / 0.95); }
${R} .of-figure[data-face="hurt"] { --of-face-aura: rgb(164 142 222 / 0.95); }
${R} .of-figure[data-face="angry"] { --of-face-aura: rgb(244 92 92 / 0.95); }
${R} .of-figure-aura {
  position: absolute; inset: 12% 6% 34%; border-radius: 50%; filter: blur(42px); opacity: 0.5;
  background: radial-gradient(circle, var(--of-face-aura, var(--of-li-accent)), transparent 68%);
}
${R} .of-figure-img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; object-position: 50% 100%;
  user-select: none; -webkit-user-drag: none;
}
${R} .of-figure[data-cut="true"] .of-figure-img {
  filter: drop-shadow(0 0 1px rgb(255 255 255 / 0.45)) drop-shadow(0 22px 34px rgb(0 0 0 / 0.32))
    drop-shadow(0 0 26px color-mix(in srgb, var(--of-li-accent) 40%, transparent));
}
/* No cut-out yet (or it failed): the look's flat grey melts away under a soft mask and a slow pan. */
${R} .of-figure[data-art="look"][data-cut="false"] .of-figure-img {
  object-fit: cover; animation: of-figure-pan 28s ease-in-out infinite alternate;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 8%),
    radial-gradient(58% 70% at 50% 42%, #000 56%, transparent 100%);
  -webkit-mask-composite: source-in;
  mask-image: linear-gradient(to bottom, transparent, #000 8%), radial-gradient(58% 70% at 50% 42%, #000 56%, transparent 100%);
  mask-composite: intersect;
}
${R} .of-figure[data-mood="cold"] .of-figure-breathe { filter: saturate(0.7) brightness(0.93); }
${R} .of-figure[data-mood="annoyed"] .of-figure-drift { animation: of-pout 420ms ease-in-out 2; }
/* Without a full-body look the medallion or cameo and its pills fill the cell's middle: the medallion leaves room for
   its ring above (12 px), the 18 px gap its ring reaches into and up to two rows of pills (#2152: four or five of
   them, 30 px a row, 6 px apart), 96 px in all. */
${R} .of-figure:is([data-art="none"], [data-art="avatar"]) {
  --of-medallion: min(220px, 100cqw - 32px, 100cqh - 96px);
  inset: 0; width: auto; aspect-ratio: auto;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;
}
${R} .of-figure:is([data-art="none"], [data-art="avatar"]) :is(.of-figure-parallax, .of-figure-drift, .of-figure-breathe) {
  position: relative; inset: auto; width: 100%;
}
${R} .of-figure[data-art="avatar"] { --of-medallion: min(220px, 100cqw - 32px, (100cqh - 96px) * 0.8); }
${R} .of-figure:is([data-art="none"], [data-art="avatar"]) .of-figure-parallax { flex: none; width: var(--of-medallion); }
${R} .of-figure[data-art="none"] .of-figure-breathe { aspect-ratio: 1; }
${R} .of-figure[data-art="avatar"] .of-figure-breathe { aspect-ratio: 4 / 5; }
${R} .of-figure:is([data-art="none"], [data-art="avatar"]) .of-figure-aura { inset: -28%; filter: blur(24px); opacity: 0.6; }
${R} .of-figure-medallion {
  position: absolute; inset: 0; display: grid; place-items: center; border-radius: 50%;
  background:
    radial-gradient(circle at 32% 24%, rgb(255 255 255 / 0.55), transparent 50%),
    linear-gradient(150deg, color-mix(in srgb, var(--of-li-accent) 78%, white), var(--of-li-accent) 55%,
      color-mix(in srgb, var(--of-li-accent) 70%, ${PALETTE.ink}));
  box-shadow: 0 0 0 3px var(--of-wish-ring), 0 22px 50px rgb(0 0 0 / 0.3), 0 0 60px var(--of-glow-soft);
}
${R} .of-figure[data-who="me"] .of-figure-medallion {
  background:
    radial-gradient(circle at 32% 24%, rgb(255 255 255 / 0.6), transparent 50%),
    linear-gradient(150deg, #f6e2b0 0%, ${PALETTE.champagne} 34%, ${PALETTE.rose} 78%, #c48ab9 100%);
}
${R} .of-figure-ring {
  position: absolute; inset: -12px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--of-li-accent) 55%, white);
  box-shadow: 0 0 0 8px color-mix(in srgb, var(--of-li-accent) 14%, transparent);
}
${R} .of-figure-initials {
  position: relative; font-family: var(--of-font-display); font-weight: 600;
  font-size: min(5.4rem, var(--of-medallion) * 0.37);
  letter-spacing: 0.02em; color: ${PALETTE.ink}; text-shadow: 0 1px 0 rgb(255 255 255 / 0.45);
}
${R} .of-figure[data-art="avatar"] .of-figure-img {
  object-fit: cover; object-position: 50% 18%; border-radius: 999px 999px 40% 40% / 999px 999px 30% 30%;
  box-shadow: 0 0 0 3px var(--of-wish-ring), 0 0 0 9px rgb(230 201 138 / 0.22), 0 24px 50px rgb(0 0 0 / 0.3);
}
/* His tap zones: invisible over the art (a soft glow on hover, a dashed ring on focus), labelled pills without it.
   A zone stops at the cell's inline start (--of-cell-start, in the art's own box), so the rail never covers one.
   #2152: head and cheek split the head down to the chest, each tall enough for a 24 px target on the smallest stage
   (11 % of a 230 px figure); the crotch (NSFW Heat only) sits over the middle of the hand band and
   takes the taps there, so Hand takes its two sides (and every keyboard or assistive press). All stay above the art's
   58 % line. ponytail: fixed regions of the 832 × 1216 art, right for Otome's looks (always painted standing, LOOK_POSE)
   and not for a look painted another way; the upgrade is per-look hotspots, or measuring the plain look's cut-out
   alpha box (never a face's, which changes under the finger on each tap). */
${R} .of-tap-zones {
  position: absolute; inset: 0;
  --of-cell-start: max((100% - 100cqw) / 2, 100% - 100cqw - 12px);
}
${R} .of-tap-zone {
  position: absolute; padding: 0; border: 0; border-radius: 46%; background: transparent; cursor: pointer;
  pointer-events: auto;
}
${R} .of-tap-zone[data-zone="head"] { inset-inline: max(33%, var(--of-cell-start)) 33%; top: 1%; height: 11%; }
${R} .of-tap-zone[data-zone="cheek"] { inset-inline: max(33%, var(--of-cell-start)) 33%; top: 12%; height: 11%; }
${R} .of-tap-zone[data-zone="heart"] { inset-inline: max(34%, var(--of-cell-start)) 34%; top: 23%; height: 15%; }
${R} .of-tap-zone[data-zone="hand"] { inset-inline: max(14%, var(--of-cell-start)) 14%; top: 42%; height: 14%; }
${R} .of-tap-zone[data-zone="crotch"] {
  inset-inline: max(37%, var(--of-cell-start)) 37%; top: 45%; height: 11%; z-index: 1;
}
${R} .of-tap-zone:hover { background: radial-gradient(closest-side, rgb(255 255 255 / 0.14), transparent); }
${R} .of-tap-zone:focus-visible {
  outline: 2px dashed var(--of-focus); outline-offset: 0;
  background: radial-gradient(closest-side, var(--of-glow-soft), transparent);
}
/* #2152: labelled chips, so four or five fit the narrowest cell (about 150 px, on a desktop) in at most two rows: three
   to a row even with Linux's wider fonts, where "Head", "Cheek" and "Chest" at 6 px padding needed 155 px. */
${R} .of-tap-pills {
  position: relative; display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 3px; max-width: 100%;
  pointer-events: auto;
}
${R} .of-tap-pill {
  display: inline-flex; align-items: center; justify-content: center; min-width: 42px; min-height: 30px;
  padding: 4px; border-radius: 999px; font-weight: 700; font-size: 0.72rem; cursor: pointer;
}
${R} .of-tap-pill:hover { background: var(--of-surface-strong); }
/* Hidden at rest (opacity 0): the animation shows it, so with motion reduced it never stays over him. */
${R} .of-tap-burst {
  position: absolute; left: 50%; top: 10%; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%;
  pointer-events: none; opacity: 0; border: 2px solid rgb(255 214 228 / 0.9);
  box-shadow: 0 0 18px rgb(255 182 202 / 0.8), inset 0 0 12px rgb(255 214 228 / 0.6);
  animation: of-tap-burst 900ms var(--of-ease) both;
}
${R} .of-tap-burst[data-zone="head"] { top: 6%; }
${R} .of-tap-burst[data-zone="cheek"] { top: 17%; }
${R} .of-tap-burst[data-zone="heart"] { top: 30%; }
${R} .of-tap-burst[data-zone="hand"] { top: 49%; }
${R} .of-tap-burst[data-zone="crotch"] { top: 50%; }
${R} .of-tap-pills .of-tap-burst { top: -60%; }

/* The note, the rail and the nameplate sit over the art; only what they hold takes the pointer. */
${R} :is(.of-home-top, .of-home-rail, .of-home-foot) { pointer-events: none; }
${R} :is(.of-home-top, .of-home-rail, .of-home-foot) > * { pointer-events: auto; }
${R} .of-home-top {
  grid-area: top; position: relative; z-index: 2; min-height: 0; display: flex; justify-content: center;
  padding-top: 4px;
}
/* The rail stands at the inline start, as wide as its widest button up to 11rem (less on a narrow stage): a longer
   label is cut short (the Him option) or wraps. It ends 16 px over the dock, clear of the Wish orb rising out of it. */
${R} .of-home-rail {
  grid-area: rail; align-self: end; position: relative; z-index: 2; max-width: min(11rem, 46cqw); margin-bottom: 16px;
  display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
}
${R} .of-home-rail > * { max-width: 100%; }
/* Remind Me, Your thoughts… (#2127), Goodnight (#2587) and the Hearth's door (#2542): round, side by side at the rail's
   foot; only the buttons take the pointer. The row always holds the four. They stand 4 px apart, and each is a quarter
   of the rail's own widest (its max-width, less the three gaps and a pixel for rounding), at most the usual 38 px: 38
   on a 360 px stage, 33 on a 320 px one, 32 in the 305 px frame a 1280 × 720 window gives. So the four keep one row on
   every stage. */
${R} .of-home-rail-row { display: flex; flex-wrap: wrap; gap: 8px 4px; pointer-events: none; }
${R} .of-home-rail-row > * { pointer-events: auto; }
${R} .of-home-rail-row .of-icon-button {
  --of-rail-quarter: calc((min(11rem, 46cqw) - 13px) / 4);
  width: min(38px, var(--of-rail-quarter)); height: min(38px, var(--of-rail-quarter));
}
/* Your thoughts… (#2127): Wish's new-tab dot at its top end corner while thoughts wait for the next chapter. */
${R} :is(.of-home-thoughts, .of-home-remind, .of-home-goodnight, .of-home-hearth) { position: relative; }
/* #2542: the Hearth's door while it is locked, and #2587's Goodnight as it is: greyed, with a small lock at its lower
   end corner (a champagne chip in both looks). It keeps the button's size and takes focus; only its hover stays
   quiet. */
${R} :is(.of-home-hearth, .of-home-goodnight)[aria-disabled="true"] { cursor: default; color: var(--of-text-faint); }
${R} :is(.of-home-hearth, .of-home-goodnight)[aria-disabled="true"]:hover { color: var(--of-text-faint); }
${R} :is(.of-home-hearth, .of-home-goodnight)[aria-disabled="true"] > svg { opacity: 0.6; }
/* A locked button's words when it is pressed: a bubble over his nameplate, at the foot and inline end of the figure's
   column. The nameplate only tells (his name and mood), so no button is hidden while the words show: the rail, the
   door and the tap zones stay clear. It lies in the main cell without sizing it (no minimum width, no wider than the
   cell), so Home is the same with and without it, and it lets taps through. */
${R} .of-home-locked-note:not(:empty) {
  grid-area: main; align-self: end; justify-self: end; position: relative; z-index: 3; min-width: 0; max-width: 100%;
  pointer-events: none;
}
${R} .of-home-locked { background: var(--of-surface-solid); border-color: var(--of-border-strong); text-wrap: balance; }
${R} .of-home-lock {
  position: absolute; bottom: -3px; inset-inline-end: -3px; display: grid; place-items: center; width: 17px;
  height: 17px; border-radius: 50%; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne}); box-shadow: 0 1px 4px rgb(10 8 26 / 0.4);
}
${R} :is(.of-home-thoughts, .of-home-remind) .of-tab-dot { position: absolute; top: 3px; inset-inline-end: 3px; }
/* #2153: Remind Me's dot is its only visible sign of a birthday: on Pearl's pale glass it takes the deeper accent ink,
   for 3:1 or more (tests/package-otome-forge-birthday.e2e.ts). */
${R}[data-look="pearl"] .of-home-remind .of-tab-dot { background: var(--of-accent-text); }
/* A short stage (a 360 × 600 phone under the Engine's own bars leaves about 500 px): the rail tightens by 30 px, every
   button still at least 30 px tall, so the note keeps a line of its words above the round buttons. */
@container of-frame (max-height: 540px) {
  ${R} .of-home-rail { gap: 5px; }
  ${R} .of-home-rail .of-home-action { min-height: 36px; }
  ${R} .of-home-rail .of-himme-option { min-height: 30px; }
  ${R} .of-home-rail-row .of-icon-button {
    width: min(36px, var(--of-rail-quarter)); height: min(36px, var(--of-rail-quarter));
  }
}
${R} .of-home-action {
  display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding-block: 0; padding-inline: 11px 15px;
  border-radius: 999px; cursor: pointer; font-weight: 700; font-size: 0.82rem; letter-spacing: 0.02em;
}
${R} .of-home-action:hover { background: var(--of-surface-strong); }
${R} .of-home-action svg { flex: none; color: var(--of-accent-text); }
${R} .of-home-badge {
  display: inline-grid; place-items: center; min-width: 19px; height: 19px; padding: 0 5px; border-radius: 999px;
  font-size: 0.68rem; font-weight: 800; font-variant-numeric: tabular-nums; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa, ${PALETTE.rose}); box-shadow: 0 0 10px var(--of-glow-soft);
}
${R} .of-himme { display: inline-flex; gap: 3px; margin: 0; padding: 3px; border-radius: 999px; min-width: 0; }
${R} .of-himme-option + .of-himme-option { flex: none; }
/* His side gives way to the rail's width (min-width 0), so a long name is cut short inside the rail rather than push
   Me out over his cell. */
${R} .of-himme-option {
  position: relative; display: inline-flex; align-items: center; min-width: 0; min-height: 34px; max-width: 8.5rem;
  padding: 0 13px;
  border-radius: 999px; cursor: pointer; font-weight: 700; font-size: 0.82rem; color: var(--of-text-soft);
  transition: color 360ms var(--of-ease), background-color 360ms var(--of-ease);
}
${R} .of-himme-option span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
${R} .of-himme-option:hover { color: var(--of-text); }
${R} .of-himme-option[data-checked="true"] {
  color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.55), 0 3px 12px var(--of-glow-soft);
}
${R} .of-himme-option:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
/* His line, at the top of the figure's cell (aria-hidden, and it lets taps through). */
${R} .of-home-bubble {
  grid-area: main; align-self: start; justify-self: end; position: relative; z-index: 3; max-width: min(100%, 270px);
  margin: 4px 0 0; padding: 11px 16px;
  border-radius: 20px 20px 20px 6px; pointer-events: none;
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.14rem; line-height: 1.3;
  box-shadow: inset 0 1px 0 var(--of-highlight), var(--of-panel-shadow),
    0 0 0 1px color-mix(in srgb, var(--of-li-accent) 45%, transparent);
  animation: of-bubble 4.6s var(--of-ease) both;
}
${R}[dir="rtl"] .of-home-bubble { border-radius: 20px 20px 6px 20px; }
/* Beside a medallion (no full-body look) the bubble takes the cell's inline start. */
${R} .of-home[data-figure="medallion"] .of-home-bubble { justify-self: start; border-radius: 20px 20px 6px 20px; }
${R}[dir="rtl"] .of-home[data-figure="medallion"] .of-home-bubble { border-radius: 20px 20px 20px 6px; }
${R} .of-home-bubble[data-mode="cold"] { font-style: normal; color: var(--of-text-soft); }
${R} .of-home-bubble[data-mode="annoyed"] { box-shadow: var(--of-panel-shadow), 0 0 0 1px rgb(240 138 164 / 0.7); }
${R} .of-home-foot { position: relative; z-index: 2; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
${R} .of-home-plate {
  display: flex; flex-direction: column; align-items: flex-end; gap: 3px; max-width: 100%; padding: 8px 16px 9px;
  border-radius: 20px 20px 6px 20px; text-align: end; border-inline-end: 3px solid var(--of-li-accent);
}
${R}[dir="rtl"] .of-home-plate { border-radius: 20px 20px 20px 6px; }
/* Sized to keep a name of two short words on one line beside the rail on a narrow stage (a longer one wraps). */
${R} .of-home-name {
  font-family: var(--of-font-display); font-weight: 600; font-size: clamp(1.3rem, 6.2cqw, 2.05rem); line-height: 1.02;
  overflow-wrap: anywhere; padding-bottom: 0.04em;
}
${R} .of-home-name:focus { outline: none; }
${R} .of-home-name:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 4px; border-radius: 6px; }
${R} .of-mood-chip {
  display: inline-flex; align-items: center; gap: 6px; font-family: var(--of-font-hand); font-weight: 500;
  font-size: 1.22rem; line-height: 1.05; color: var(--of-accent-text);
}
${R} .of-mood-chip svg { flex: none; color: var(--of-champagne-text); }

/* The message of the day: a slip of paper taped over the scene, in his handwriting. Paper and ink in both looks. On a
   short stage its row gives way to the rail and his cell, and the text scrolls inside it (Play and Reply stay). */
${R} .of-note {
  --of-focus: #8E3F5E; --of-paper-ink: #3a2a42;
  position: relative; display: flex; flex-direction: column; width: min(100%, 340px); max-height: 100%;
  padding: 14px 16px 10px; border-radius: 4px 16px 6px 18px;
  color: var(--of-paper-ink);
  background:
    repeating-linear-gradient(180deg, transparent 0 27px, rgb(160 77 107 / 0.1) 27px 28px) 0 40px / 100% calc(100% - 52px) no-repeat,
    radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / 0.9), transparent 60%),
    linear-gradient(170deg, #fffaf2 0%, #fbf1e6 60%, #f6e6dc 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.8), 0 16px 34px rgb(8 4 24 / 0.34), 0 2px 6px rgb(8 4 24 / 0.18);
  transform: rotate(-1.2deg); transform-origin: 50% 0; animation: of-note-in 700ms var(--of-ease) both;
}
${R}[data-look="pearl"] .of-note {
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.8), 0 14px 30px rgb(120 70 100 / 0.22), 0 2px 6px rgb(120 70 100 / 0.14);
}
${R} .of-note::before {
  content: ""; position: absolute; top: -10px; left: 50%; width: 86px; height: 22px; translate: -50% 0; rotate: 2.5deg;
  background: linear-gradient(90deg, color-mix(in srgb, var(--of-li-accent) 62%, transparent),
    color-mix(in srgb, var(--of-li-accent) 44%, transparent));
  clip-path: polygon(3% 0, 97% 5%, 100% 100%, 0 95%); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
}
${R} .of-note-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
${R} .of-note-from {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0; font-family: var(--of-font-body); font-size: 0.68rem;
  font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #8e3f5e;
}
${R} .of-note-fold {
  flex: none; display: grid; place-items: center; width: 32px; height: 32px; margin-block: -6px; margin-inline-end: -8px;
  padding: 0; border: 0; border-radius: 50%; background: transparent; color: #8e3f5e; cursor: pointer;
}
${R} .of-note-fold:hover { background: rgb(160 77 107 / 0.1); }
${R} .of-note-body { display: flex; flex-direction: column; gap: 8px; min-height: 0; margin-top: 6px; }
${R} .of-note-body[hidden] { display: none; }
${R} .of-note-text {
  min-height: 0; overflow-x: hidden; overflow-y: auto; font-family: var(--of-font-hand); font-weight: 500;
  font-size: 1.5rem; line-height: 1.14; overflow-wrap: anywhere;
}
${R} .of-note-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
${R} .of-note-sign {
  font-family: var(--of-font-hand); font-size: 1.32rem; color: color-mix(in srgb, var(--of-li-accent) 45%, #3a2a42);
}
${R} .of-note-button {
  display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 0 12px; border-radius: 999px;
  border: 1px solid rgb(160 77 107 / 0.3); background: rgb(255 255 255 / 0.62); color: #6b2f4a; cursor: pointer;
  font-weight: 800; font-size: 0.78rem;
}
${R} .of-note-button:hover { background: #fff; }
${R} .of-note-button[aria-pressed="true"] { background: #fbe3ea; }
${R} .of-note-quiet {
  display: flex; align-items: center; gap: 8px; font-family: var(--of-font-hand); font-size: 1.3rem; line-height: 1.15;
  color: #5a4060;
}
${R} .of-note-quill { flex: none; color: #a04d6b; animation: of-write 1.8s ease-in-out infinite; }
${R} .of-note .of-hint { color: #5a4060; }
${R} .of-note-failed, ${R} .of-note--alert { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
${R} .of-note-voice-error { font-size: 0.76rem; font-weight: 700; color: #8e3f5e; }
/* #2087: the newest Photo Shoot photo, a small print taped into the note. It floats inside the scrolling text (as a
   flex child it would not float, and beside the scroll box it would narrow the box), so the words wrap around it and
   it scrolls with them; its top margin keeps the tape inside the box. inline-end mirrors it in RTL. */
${R} .of-note-text p { margin: 0; }
${R} .of-note-photo {
  position: relative; float: inline-end; width: clamp(64px, 30%, 96px); margin: 10px 6px 6px;
  margin-inline-start: 10px; padding: 4px 4px 10px; background: #fbf7f1; rotate: 3deg;
  box-shadow: 0 3px 8px rgb(8 4 24 / 0.22);
}
${R} .of-note-photo img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; }
${R} .of-note-photo::before {
  content: ""; position: absolute; top: -7px; left: 50%; width: 40px; height: 12px; translate: -50% 0; rotate: -5deg;
  background: linear-gradient(90deg, color-mix(in srgb, var(--of-li-accent) 62%, transparent),
    color-mix(in srgb, var(--of-li-accent) 44%, transparent));
  clip-path: polygon(3% 0, 97% 5%, 100% 100%, 0 95%);
}
@container of-frame (max-height: 640px) {
  ${R} .of-note-photo { width: 56px; padding-bottom: 6px; }
}

/* Rough day and Who's home? */
${R} .of-comfort { display: flex; flex-direction: column; align-items: center; gap: 10px; margin: 0; text-align: center; }
${R} .of-comfort-line {
  margin: 0; font-family: var(--of-font-hand); font-weight: 500; font-size: 1.62rem; line-height: 1.16;
  color: var(--of-text); overflow-wrap: anywhere;
}
${R} .of-comfort-by { font-family: var(--of-font-display); font-style: italic; font-weight: 600; color: var(--of-text-soft); }
/* #2587: the caring message's part of the Rough day window, under a hairline: its heading, what a press sends and
   the button, then the note in their place. Focus waits on the part as a button of its own leaves. */
${R} .of-rough-care {
  display: flex; flex-direction: column; align-items: center; gap: 8px; margin-top: 4px; padding-top: 14px;
  border-top: 1px solid var(--of-border); text-align: center;
}
${R} .of-rough-care:focus-visible { outline-offset: 4px; border-radius: 6px; }
/* Goodnight (#2587): his avatar beside the night's title (or what the window says while it waits), over the night's
   text, which scrolls on its own as the story so far does (.of-so-far-text) in a taller box. The line being played
   wears his accent down its inline start. */
${R} .of-goodnight { gap: 12px; }
${R} .of-goodnight-head { display: flex; align-items: center; gap: 12px; }
${R} .of-goodnight-status { flex: 1; min-width: 0; }
${R} .of-goodnight-title {
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.24rem; line-height: 1.2;
  overflow-wrap: anywhere;
}
${R} .of-goodnight-text { max-height: min(24rem, 46cqh); }
${R} .of-goodnight-text > p { padding-inline-start: 10px; border-inline-start: 2px solid transparent; }
${R} .of-goodnight-text > .of-goodnight-now {
  border-inline-start-color: var(--of-li-accent);
  background: color-mix(in srgb, var(--of-li-accent) 14%, transparent);
}
${R} .of-home-picks { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-home-pick {
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 12px; border-radius: 18px; cursor: pointer;
  text-align: start; transition: border-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-home-pick:hover { border-color: var(--of-border-strong); }
${R} .of-home-pick[aria-current="true"] {
  border-color: rgb(230 201 138 / 0.75);
  box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.5), 0 8px 24px var(--of-glow-soft);
}
${R} .of-home-pick-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
${R} .of-home-pick-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.16rem; line-height: 1.1; }
${R} .of-home-pick-mark { flex: none; color: var(--of-champagne-text); }
@keyframes of-figure-drift { from { transform: translate3d(-3px, 1px, 0); } to { transform: translate3d(5px, -3px, 0); } }
@keyframes of-figure-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.006); } }
@keyframes of-figure-pan {
  from { transform: scale(1.03) translate3d(-1.2%, 0.6%, 0); } to { transform: scale(1.07) translate3d(1.2%, -0.8%, 0); }
}
@keyframes of-home-beam { from { opacity: 0.62; } to { opacity: 0.92; } }
@keyframes of-tap-burst { from { opacity: 0.95; transform: scale(0.3); } to { opacity: 0; transform: scale(1.7); } }
@keyframes of-pout { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
@keyframes of-bubble {
  0% { opacity: 0; transform: translateY(6px) scale(0.96); } 10% { opacity: 1; transform: none; }
  86% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-4px); }
}
@keyframes of-note-in {
  from { opacity: 0; transform: translateY(-10px) rotate(-3deg); } to { opacity: 1; transform: rotate(-1.2deg); }
}
${reducedRules(
  (root) => `
  ${root} :is(.of-home-l0, .of-home-l3, .of-figure-parallax) { transform: none !important; }`,
)}`;

// The phone: the thread list, and one thread with bubbles in his accent colour, stickers and the composer.
const PHONE_RULES = `
${R} .of-threads { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-thread-row {
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; border-radius: 20px; cursor: pointer;
  text-align: start; border-inline-start: 3px solid var(--of-li-accent);
}
${R} .of-thread-row:hover { background: var(--of-surface-strong); }
${R} .of-thread-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
${R} .of-thread-name { font-family: var(--of-font-display); font-weight: 600; font-size: 1.2rem; line-height: 1.1; }
${R} .of-thread-last {
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 0.86rem; color: var(--of-text-soft);
}
${R} .of-thread-row[data-unread="true"] .of-thread-last { color: var(--of-text); font-weight: 700; }
${R} .of-thread-meta { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
${R} .of-thread-time { font-size: 0.72rem; color: var(--of-text-faint); font-variant-numeric: tabular-nums; }
/* A close that failed in the background, under its row. */
${R} .of-threads > li > .of-notice { margin-top: 4px; }
${R} .of-thread {
  flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px;
  padding: 0 10px max(10px, env(safe-area-inset-bottom));
}
/* One row at every width: Close stays beside his name, and a long name ends in an ellipsis instead of wrapping. */
${R} .of-thread-head {
  display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 22px;
  border-bottom: 2px solid color-mix(in srgb, var(--of-li-accent) 55%, transparent);
}
${R} .of-thread-title {
  flex: 1 1 0; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.3rem; line-height: 1.1;
}
${R} .of-thread-title:focus { outline: none; }
${R} .of-thread-title:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 3px; border-radius: 6px; }
${R} .of-thread-head .of-icon-button { width: 44px; height: 44px; }
${R} .of-thread-close { flex: none; margin-inline-start: auto; padding: 0 12px; min-height: 44px; }
${R} .of-thread-close[aria-disabled="true"] { opacity: 0.55; cursor: default; }
${R} .of-thread-log {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 4px;
  margin: 0; padding: 6px 2px 4px; list-style: none; scrollbar-width: thin;
  scrollbar-color: var(--of-border-strong) transparent;
}
${R} .of-thread-empty {
  margin: auto; display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-radius: 16px;
  font-size: 0.9rem; text-align: center; color: var(--of-text-soft);
}
${R} .of-thread-older { align-self: center; }
/* The end of a closed conversation: what he remembers of it. */
${R} .of-thread-divider {
  display: flex; flex-direction: column; align-items: center; gap: 5px; margin: 10px 6px; padding: 9px 14px 11px;
  border-radius: 16px; text-align: center; background: rgb(230 201 138 / 0.08); border: 1px dashed rgb(230 201 138 / 0.42);
}
${R} .of-thread-divider-title {
  display: inline-flex; align-items: center; gap: 6px; font-size: 0.7rem; font-weight: 800; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--of-champagne-text);
}
${R} .of-thread-divider .of-badge { margin-inline-start: 0; }
${R} .of-bubble-row { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
${R} .of-bubble-row[data-who="player"] { align-items: flex-end; }
${R} .of-bubble-row[data-archived="true"] { opacity: 0.66; }
${R} .of-bubble-row[data-pending="true"] { opacity: 0.78; }
${R} .of-bubble {
  position: relative; display: flex; flex-direction: column; gap: 4px; max-width: 80%; padding: 9px 14px;
  border-radius: 20px; font-size: 0.95rem; line-height: 1.42; white-space: pre-wrap; overflow-wrap: anywhere;
  animation: of-bubble-in 360ms var(--of-ease) both;
}
${R} .of-bubble-row[data-who="li"] .of-bubble {
  border-end-start-radius: 6px; color: var(--of-text);
  background: color-mix(in srgb, var(--of-li-accent) 30%, var(--of-surface-solid));
  border: 1px solid color-mix(in srgb, var(--of-li-accent) 52%, transparent); box-shadow: 0 6px 16px rgb(0 0 0 / 0.14);
}
${R} .of-bubble-row[data-who="player"] .of-bubble {
  border-end-end-radius: 6px; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f6e4bd 0%, #f0cfae 40%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.6), 0 6px 16px rgb(0 0 0 / 0.12);
}
${R} .of-bubble-row .of-bubble[data-sticker="true"] { padding: 4px; background: transparent; border-color: transparent; box-shadow: none; }
${R} .of-bubble-quote {
  display: block; padding: 3px 10px; border-inline-start: 3px solid currentColor; border-radius: 4px 10px 10px 4px;
  background: rgb(255 255 255 / 0.22); font-family: var(--of-font-hand); font-size: 1.1rem; line-height: 1.12; opacity: 0.9;
}
${R} .of-bubble-time { padding: 0 6px; font-size: 0.68rem; color: var(--of-text-faint); font-variant-numeric: tabular-nums; }
/* #2504: his selfie, a portrait inside his message; until it is painted, Paint (or Painting…) in its place. */
${R} .of-bubble-selfie { display: block; width: min(220px, 100%); border-radius: 14px; white-space: normal; }
${R} img.of-bubble-selfie { aspect-ratio: 832 / 1216; object-fit: cover; box-shadow: 0 6px 16px rgb(0 0 0 / 0.18); }
${R} .of-bubble-selfie--waiting { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
/* #2154: the group chat. Its portraits overlap in one slot; each member's bubble sits beside a 24 px portrait gap, the
   portrait on the last of their run, their name over the first, in the column of the time under it (gap + 6 px). */
${R} .of-avatar-cluster { position: relative; flex: none; display: block; }
${R} .of-avatar-cluster-item { position: absolute; display: block; }
${R} .of-avatar-cluster-more {
  position: absolute; inset-inline-end: -4px; bottom: -4px; min-width: 20px; height: 20px; padding: 0 5px;
  display: grid; place-items: center; border-radius: 999px; font-size: 0.66rem; font-weight: 800;
  color: var(--of-text); background: var(--of-surface-solid); box-shadow: 0 0 0 2px var(--of-wish-ring);
}
${R} .of-thread-titles { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
${R} .of-thread-titles .of-thread-title { flex: none; }
${R} .of-thread-subtitle {
  margin: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 0.78rem;
  color: var(--of-text-soft);
}
${R} .of-bubble-name {
  padding-inline-start: 38px; font-size: 0.74rem; font-weight: 700; color: var(--of-text-soft);
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 88%;
}
${R} .of-bubble-line { display: flex; align-items: flex-end; gap: 8px; max-width: 88%; min-width: 0; }
${R} .of-bubble-line .of-bubble { max-width: calc(100% - 32px); }
${R} .of-bubble-line > .of-avatar, ${R} .of-bubble-gap { flex: none; width: 24px; }
${R} .of-bubble-row[data-group="true"] { margin-top: 2px; }
${R} .of-bubble-row[data-group="true"] .of-bubble-time { padding-inline-start: 38px; }
${R} .of-sticker {
  display: block; width: 112px; height: 112px; object-fit: cover; object-position: 50% 12%; border-radius: 22px;
  box-shadow: 0 0 0 3px var(--of-wish-ring), 0 8px 18px rgb(0 0 0 / 0.2);
}
/* #2044: a chibi sticker is a cut-out, shown whole on both looks with a soft shadow instead of a frame. */
${R} .of-sticker[data-kind="chibi"] {
  object-fit: contain; border-radius: 0; box-shadow: none; filter: drop-shadow(0 4px 10px rgb(0 0 0 / 0.22));
}
${R} .of-sticker--quiet {
  display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 96px;
  height: 96px; font-weight: 800; font-size: 0.74rem; color: ${PALETTE.ink};
  background:
    radial-gradient(circle at 32% 24%, rgb(255 255 255 / 0.55), transparent 52%),
    linear-gradient(150deg, color-mix(in srgb, var(--of-li-accent) 78%, white), var(--of-li-accent));
}
${R} .of-typing { flex-direction: row; align-items: center; gap: 5px; padding: 13px 15px; }
${R} .of-typing-dot {
  width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: 0.5;
  animation: of-typing 1.2s ease-in-out infinite;
}
${R} .of-typing-dot:nth-child(2) { animation-delay: 0.15s; }
${R} .of-typing-dot:nth-child(3) { animation-delay: 0.3s; }
${R} .of-memory-quote { font-family: var(--of-font-hand); font-size: 1.22rem; line-height: 1.12; color: var(--of-accent-text); }
${R} .of-composer { position: relative; display: flex; flex-direction: column; gap: 6px; padding: 6px; border-radius: 24px; }
${R} .of-composer-row { display: flex; align-items: flex-end; gap: 6px; }
${R} .of-composer-input {
  flex: 1; min-width: 0; min-height: 44px; max-height: 7.6em; resize: none; padding: 11px 14px; border-radius: 18px;
  field-sizing: content;
}
${R} .of-send {
  border: 0; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.6), 0 6px 16px var(--of-glow-soft);
}
${R} .of-send:hover { color: ${PALETTE.ink}; background: linear-gradient(135deg, #f6e2b8 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%); }
${R} .of-send[aria-disabled="true"] { opacity: 0.5; cursor: default; }
${R} .of-composer-counter { position: absolute; top: -18px; inset-inline-end: 14px; font-size: 0.7rem; }
${R} .of-quote-chip {
  display: flex; align-items: center; gap: 8px; padding-block: 5px; padding-inline: 12px 5px; border-radius: 16px;
  background: var(--of-tint); border-inline-start: 3px solid var(--of-li-accent);
}
${R} .of-quote-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
${R} .of-quote-label {
  font-size: 0.66rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--of-accent-text);
}
${R} .of-quote-chip q { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: var(--of-font-hand); font-size: 1.15rem; }
${R} .of-quote-chip .of-icon-button { width: 32px; height: 32px; }
/* A sticker attached to the message box, shown small above it until Send (or Remove). */
${R} .of-attached-sticker .of-sticker { width: 48px; height: 48px; flex: none; border-radius: 12px; }
${R} .of-attached-sticker .of-sticker--quiet { font-size: 0.6rem; gap: 2px; }
${R} .of-attached-sticker .of-sticker--quiet svg { width: 18px; height: 18px; }
${R} .of-stickers { position: relative; flex: none; }
/* 44px touch targets: the Stickers button, and Send and the box beside it so the row stays even. */
${R} .of-stickers > .of-icon-button, ${R} .of-composer-row > .of-send { width: 44px; height: 44px; }
${R} .of-stickers .of-icon-button[aria-disabled="true"] { opacity: 0.5; cursor: default; }
/* #2044: her stickers, then his, four 56px choices a row (fits a 320px phone), scrolling when there are many. Solid,
   not glass: inside the composer's own backdrop filter its blur never reaches the messages, which would show through
   its titles and the cut-outs. */
${R} .of-sticker-panel {
  position: absolute; bottom: calc(100% + 8px); inset-inline-start: 0; z-index: 5; display: flex;
  flex-direction: column; gap: 8px; max-height: min(300px, 52vh); overflow-y: auto; overscroll-behavior: contain;
  padding: 8px; border-radius: 18px; animation: of-rise 300ms var(--of-ease) both;
  background: var(--of-surface-solid); -webkit-backdrop-filter: none; backdrop-filter: none;
}
${R} .of-sticker-group { display: flex; flex-direction: column; gap: 4px; }
${R} .of-sticker-group-title {
  margin: 0; padding-inline: 2px; font-size: 0.66rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--of-text-soft);
}
${R} .of-sticker-grid { display: grid; grid-template-columns: repeat(4, 56px); gap: 6px; }
${R} .of-sticker-choice {
  display: grid; place-items: center; width: 56px; height: 56px; padding: 0; border: 0; border-radius: 16px;
  overflow: hidden; cursor: pointer; color: var(--of-accent-text); background: transparent;
  transition: transform 300ms var(--of-ease);
}
${R} .of-sticker-choice[data-kind="builtin"] { background: var(--of-tint); box-shadow: inset 0 0 0 1px var(--of-border); }
${R} .of-sticker-choice img { width: 100%; height: 100%; object-fit: contain; }
${R} .of-sticker-choice:hover { transform: scale(1.05); }
@keyframes of-bubble-in { from { opacity: 0; transform: translateY(6px) scale(0.97); } to { opacity: 1; transform: none; } }
@keyframes of-typing { 0%, 60%, 100% { transform: translateY(0); opacity: 0.4; } 30% { transform: translateY(-4px); opacity: 1; } }`;
// Painted places and story CGs, the Confrontation's stances and ending, voices in the backlog, routes and
// ruptures on the Story screen, and Settings → Audio.
const PRESENTATION_RULES = `
/* A painted place behind the scene, crossfading; the mood's colour still tints it through the vignette. */
${R} .of-place {
  position: absolute; inset: 0; background-size: cover; background-position: center; opacity: 0;
  transform: scale(1.03); transition: opacity 900ms var(--of-ease);
}
${R} .of-place[data-on="true"] { opacity: 1; }
${R} .of-place::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(to bottom, rgb(10 8 24 / 0.18), transparent 34%, rgb(10 8 24 / 0.42) 100%);
}
${R}[data-look="pearl"] .of-place::after {
  background: linear-gradient(to bottom, rgb(255 250 246 / 0.2), transparent 34%, rgb(90 50 80 / 0.22) 100%);
}
/* Over a picture (a place or a CG) the header keeps its contrast: a scrim in the look's own surface colour. */
${R}[data-look="midnight"] { --of-picture-scrim: rgb(12 9 28 / 0.72); }
${R}[data-look="pearl"] { --of-picture-scrim: rgb(255 250 246 / 0.86); }
${R} .of-reader[data-picture="true"] .of-reader-head::before {
  content: ""; position: absolute; inset: 0 0 -48px; z-index: -1; pointer-events: none;
  background: linear-gradient(to bottom, var(--of-picture-scrim) 0%, var(--of-picture-scrim) 55%, transparent 100%);
}
${R} .of-reader[data-picture="true"] .of-choices-heading,
${R} .of-reader[data-picture="true"] .of-stances-round { text-shadow: none; }
${R} .of-reader[data-picture="true"] .of-choices-heading {
  align-self: center; padding: 2px 14px; border-radius: 999px; background: var(--of-picture-scrim);
}
/* A story CG takes the stage: letterbox bars close in, the image pans for about 6 s, then the box returns at 80%. */
${R} .of-cg {
  position: absolute; inset: 0; z-index: 1; margin: 0; overflow: clip; background: #07050f;
  animation: of-fade-in 900ms var(--of-ease) both; container: of-cg / size;
}
${R} .of-cg-img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%;
  transform: scale(1.04); transition: transform 1200ms var(--of-ease);
}
/* The pan plays from the moment the picture has loaded, together with the 6 s timer it matches (CgTakeover). */
${R} .of-cg[data-intro="true"][data-loaded="true"] .of-cg-img {
  animation: of-cg-pan 6s cubic-bezier(0.32, 0.06, 0.3, 1) both;
}
/* A CG is painted portrait (9:16, S/prompts.ts SCENE_SIZE). In a box wider than 2:3, such as the stage in fullscreen
   on a PC, cover would keep only a thin band of it and cut heads off (#2000), so the CG is shown whole there, over a
   blurred copy of itself so the sides are not bare. The windowed 9:16 stage and a phone keep the full-bleed cover. The
   query is the CG's own box: the frame around a windowed stage is wide while the stage itself is not. */
${R} .of-cg-backdrop { display: none; }
@container of-cg (min-aspect-ratio: 2 / 3) {
  ${R} .of-cg-img { object-fit: contain; object-position: center; }
  ${R} .of-cg-backdrop {
    display: block; position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
    filter: blur(32px) brightness(0.5) saturate(1.1); transform: scale(1.2);
  }
}
${R} .of-cg-bar {
  position: absolute; inset-inline: 0; height: 11%; background: #050309; transform: scaleY(0);
  transition: transform 700ms var(--of-ease);
}
${R} .of-cg-bar--top { top: 0; transform-origin: top; }
${R} .of-cg-bar--bottom { bottom: 0; transform-origin: bottom; }
${R} .of-cg[data-intro="true"] .of-cg-bar { transform: scaleY(1); }
/* While it pans the picture holds focus (the faded UI is inert) and a tap anywhere ends it. */
${R} .of-cg[data-intro="true"] { cursor: pointer; }
${R} .of-cg:focus-visible { outline-offset: -6px; }
${R} .of-reader[data-cg="intro"] :is(.of-reader-head, .of-reader-bottom) {
  opacity: 0; pointer-events: none; transition: opacity 600ms var(--of-ease);
}
${R} .of-reader[data-cg] :is(.of-reader-head, .of-reader-bottom) { transition: opacity 700ms var(--of-ease); }
${R} .of-reader[data-cg="shown"] .of-dialogue { opacity: 0.8; transition: opacity 420ms var(--of-ease); }
${R} .of-reader[data-cg="shown"] .of-dialogue:is(:hover, :focus-within) { opacity: 1; }
${R} .of-reader[data-cg] .of-reader-vignette { opacity: 0.6; }
${R} .of-cg-caption { display: flex; flex-direction: column; align-items: center; gap: 8px; }
${R} .of-cg-quiet .of-cost { justify-content: center; }
/* #3169: an animated scene. Its film covers the reader and is laid out as the picture under it, so it starts and ends
   on it; Skip (and Play, when the browser held it) stays in reach at the bottom. */
${R} .of-film { position: absolute; inset: 0; z-index: 4; overflow: clip; container: of-cg / size; }
${R} .of-film:focus { outline: none; }
${R} .of-film-video {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%;
  transform: scale(1.04); opacity: 0; transition: opacity 500ms var(--of-ease);
}
${R} .of-film-video[data-on="true"] { opacity: 1; }
@container of-cg (min-aspect-ratio: 2 / 3) {
  ${R} .of-film-video { object-fit: contain; object-position: center; }
}
${R} .of-film-actions {
  position: absolute; inset-inline: 14px; bottom: max(16px, env(safe-area-inset-bottom)); display: flex;
  justify-content: flex-end; gap: 10px;
}
${R} .of-film-actions .of-button { min-width: 104px; min-height: 44px; }
/* What is said about a film over its picture (FilmNotice.tsx): the text, its one button beside it and a retry's cost
   under it. On a narrow screen a failure's longer text has the whole width, with the button under it. */
${R} .of-film-notice {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 10px;
  margin-bottom: 10px; padding: 8px 8px 8px 14px; border-radius: 18px;
}
${R}[dir="rtl"] .of-film-notice { padding: 8px 14px 8px 8px; }
${R} .of-film-notice-icon { color: var(--of-champagne-text); }
${R} .of-film-notice-text { margin: 0; font-size: 0.86rem; line-height: 1.35; overflow-wrap: anywhere; }
${R} .of-film-notice .of-button { min-width: 104px; min-height: 40px; }
${R} .of-film-notice[data-offer="again"] .of-button { grid-area: 1 / 3 / span 2; }
${R} .of-film-notice .of-cost { grid-area: 2 / 2; }
@container of-stage (max-width: 480px) {
  ${R} .of-film-notice[data-offer="again"] .of-film-notice-text { grid-column: 2 / -1; padding-inline-end: 6px; }
  ${R} .of-film-notice[data-offer="again"] .of-button { grid-area: 2 / 3; }
}
/* A phone turned sideways has room for two lines, over the end of the header's scrim. */
@container of-frame (max-height: 420px) {
  ${R} .of-reader-bottom:has(> .of-film-notice) { z-index: 3; }
  ${R} .of-film-notice { padding-block: 4px; }
  ${R} .of-film-notice-text { max-height: 2.7em; overflow-y: auto; }
}
/* Toasts for an unlocked CG and for audio that could not play. */
${R} .of-toast--cg { font-weight: 800; font-size: 0.88rem; color: var(--of-champagne-text); }
${R} .of-toast--cg svg { filter: drop-shadow(0 0 6px var(--of-wish-glow)); }
${R} .of-toast-note { font-weight: 600; color: var(--of-text-soft); }
${R} .of-toast--audio { font-weight: 700; font-size: 0.8rem; color: var(--of-text-soft); }
/* Music that could not be generated offers Try again: that toast stays, without the fade out, until Try again or
   Dismiss is tapped. */
${R} .of-toast--held { pointer-events: auto; padding-inline-end: 6px; animation: of-rise 0.4s var(--of-ease) both; }
${R} .of-toast--held .of-icon-button { width: 32px; height: 32px; }
${R} .of-reader-chip-slot { flex: none; display: flex; }
${R} .of-reader-chip--paint {
  cursor: pointer; color: var(--of-champagne-text); border-color: rgb(230 201 138 / 0.55); font-family: inherit;
}
${R} .of-reader-chip--paint:hover { background: var(--of-surface-strong); }
${R} .of-reader-chip--paint[aria-disabled="true"] { opacity: 0.6; cursor: progress; }
${R} .of-reader-chip--background { cursor: pointer; font-family: inherit; }
${R} .of-reader-chip--background:hover { background: var(--of-surface-strong); }
${R} :is(.of-reader-chip--paint, .of-reader-chip--background) { position: relative; min-height: 24px; }
${R} :is(.of-reader-chip--paint, .of-reader-chip--background)::before { content: ""; position: absolute; inset: -11px 0; }
/* #2147: the Engine's backgrounds for a place, two across in a phone-sized stage and four in a wide one (the stage, not
   the window: a desktop's stage can be phone-sized). The picker keeps its width while loading, empty or unmatched.
   16px keeps iOS from zooming into the search field. */
${R} .of-dialog:has(.of-bg-note) { width: min(100%, 640px); }
${R} .of-dialog-body:has(> .of-bg-grid) { container-type: inline-size; }
${R} .of-bg-search.of-input { font-size: 16px; }
${R} .of-bg-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none;
}
@container (min-width: 520px) { ${R} .of-bg-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
${R} .of-bg-tile {
  display: flex; flex-direction: column; gap: 4px; width: 100%; min-height: 44px; padding: 4px; border-radius: 12px;
  border: 1px solid var(--of-border); background: var(--of-surface); color: var(--of-text); font: inherit;
  text-align: start; cursor: pointer;
}
${R} .of-bg-tile:hover { border-color: var(--of-border-strong); }
${R} .of-bg-tile[aria-disabled="true"] { opacity: 0.6; cursor: progress; }
${R} .of-bg-tile img {
  display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; background: var(--of-tint);
}
${R} .of-bg-name { overflow: hidden; padding: 0 2px; font-size: 0.75rem; font-weight: 700; white-space: nowrap; text-overflow: ellipsis; }
/* The Confrontation: four stances in his colour, a round marker, and the ending's card. */
${R} .of-stances { display: flex; flex-direction: column; gap: 8px; padding: 0 4px; animation: of-rise 480ms var(--of-ease) both; }
${R} .of-stances-round {
  align-self: center; display: inline-flex; align-items: center; gap: 6px; padding: 3px 12px; border-radius: 999px;
  font-size: 0.66rem; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--of-champagne-text);
  background: var(--of-surface-strong); border: 1px solid rgb(230 201 138 / 0.45);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
}
${R} .of-stance-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} .of-stance-list > li { display: flex; min-width: 0; }
${R} .of-stance {
  --of-stance: var(--of-li-accent, ${PALETTE.rose});
  position: relative; display: flex; align-items: flex-start; gap: 9px; width: 100%; min-height: 64px; padding: 10px 12px;
  border-radius: 18px; border: 1px solid color-mix(in srgb, var(--of-stance) 45%, var(--of-border-strong));
  background: linear-gradient(150deg, color-mix(in srgb, var(--of-stance) 20%, transparent), transparent 70%), var(--of-surface-strong);
  -webkit-backdrop-filter: var(--of-glass-blur); backdrop-filter: var(--of-glass-blur);
  box-shadow: inset 0 1px 0 var(--of-highlight), var(--of-panel-shadow); color: var(--of-text); text-align: start; cursor: pointer;
  transition: transform 360ms var(--of-ease), border-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-stance[data-stance="press"] { --of-stance: #F08AA4; }
${R} .of-stance[data-stance="hold"] { --of-stance: #9DB8F0; }
${R} .of-stance[data-stance="yield"] { --of-stance: ${PALETTE.champagne}; }
${R} .of-stance[data-stance="reveal"] { --of-stance: #B79CF2; }
${R} .of-stance[data-stance="reassure"] { --of-stance: #F5B6C8; }
${R} .of-stance[data-stance="tease"] { --of-stance: ${PALETTE.champagne}; }
${R} .of-stance[data-stance="mirror"] { --of-stance: #B79CF2; }
${R} .of-stance[data-stance="ask"] { --of-stance: #9DB8F0; }
${R} .of-stance:hover {
  transform: translateY(-1px); border-color: var(--of-stance);
  box-shadow: inset 0 1px 0 var(--of-highlight), 0 10px 26px color-mix(in srgb, var(--of-stance) 30%, transparent);
}
${R} .of-stance[aria-disabled="true"] { opacity: 0.65; cursor: progress; transform: none; }
${R} .of-stance-mark {
  flex: none; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; color: ${PALETTE.ink};
  background: linear-gradient(140deg, color-mix(in srgb, var(--of-stance) 55%, white), var(--of-stance));
  box-shadow: 0 0 12px color-mix(in srgb, var(--of-stance) 45%, transparent);
}
${R} .of-stance-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
${R} .of-stance-name {
  font-size: 0.66rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase;
  color: color-mix(in srgb, var(--of-stance) 55%, var(--of-text));
}
${R}[data-look="pearl"] .of-stance-name { color: color-mix(in srgb, var(--of-stance) 40%, ${PALETTE.ink}); }
${R} .of-stance-line { font-size: 0.86rem; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
@container of-stage (max-width: 330px) { ${R} .of-stance-list { grid-template-columns: minmax(0, 1fr); } }
${R} .of-outcome { gap: 8px; border-color: color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 55%, transparent); }
${R} .of-outcome-mark {
  display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; color: var(--of-accent-text);
  background: radial-gradient(circle, color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 38%, transparent), transparent 70%);
  box-shadow: 0 0 30px color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 40%, transparent);
}
${R} .of-outcome[data-outcome="walkout"] .of-outcome-mark { color: var(--of-danger); }
${R} .of-outcome[data-outcome="standoff"] .of-outcome-mark { color: var(--of-champagne-text); }
${R} .of-outcome[data-outcome="almost"] .of-outcome-mark { color: var(--of-champagne-text); }
${R} .of-outcome[data-outcome="shut"] .of-outcome-mark { color: var(--of-danger); }
${R} .of-outcome-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.65rem; line-height: 1.08; padding-bottom: 0.06em;
  background: var(--of-title-ink); -webkit-background-clip: text; background-clip: text; color: transparent;
}
${R} .of-outcome-title:focus { outline: none; }
${R} .of-outcome-title:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 4px; border-radius: 6px; }
/* The chapter's end: a stage a gate opened, a rupture a repair closed. */
${R} .of-arc-news {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 12px; border-radius: 14px; text-align: start;
  font-weight: 800; font-size: 0.9rem; color: var(--of-text);
  background: linear-gradient(120deg, color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 30%, transparent), transparent 75%), var(--of-surface-hover);
  border: 1px solid color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 50%, transparent);
}
${R} .of-arc-news svg { flex: none; color: var(--of-champagne-text); }
/* The backlog's voice replay. */
${R} .of-log-voice { width: 34px; height: 34px; border: 0; background: transparent; color: var(--of-text-soft); }
${R} .of-log-voice[aria-pressed="true"] { color: var(--of-accent-text); background: var(--of-tint); }
/* The Story screen: a rupture's banner, and each love interest's route. */
${R} .of-rupture {
  border-color: color-mix(in srgb, var(--of-danger) 55%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 22%, transparent), transparent 64%), var(--of-surface);
}
${R} .of-rupture > .of-button { align-self: flex-start; }
${R} .of-rupture-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
${R} .of-rupture-mark { position: relative; flex: none; display: grid; }
${R} .of-rupture-mark .of-avatar { filter: saturate(0.7); }
${R} .of-rupture-crack {
  position: absolute; inset-inline-end: -4px; bottom: -4px; display: grid; place-items: center; width: 22px; height: 22px;
  border-radius: 50%; color: #fff; background: linear-gradient(135deg, #d0587d, #8f2f52); box-shadow: 0 0 0 2px var(--of-wish-ring);
}
${R} .of-routes { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-route {
  display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 18px;
  border: 1px solid var(--of-border); border-inline-start: 3px solid var(--of-li-accent, ${PALETTE.rose});
  background: linear-gradient(120deg, color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 16%, transparent), transparent 60%), var(--of-surface-hover);
}
${R} .of-route[data-state="open"], ${R} .of-route[data-state="reading"] {
  border-color: rgb(230 201 138 / 0.55); box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.2), 0 8px 22px var(--of-glow-soft);
}
${R} .of-route[data-state="locked"] .of-avatar, ${R} .of-route[data-state="rupture"] .of-avatar { filter: saturate(0.55); }
${R} .of-route-line {
  display: inline-flex; align-items: center; gap: 6px; font-size: 0.84rem; font-weight: 700;
  color: color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 45%, var(--of-text));
}
${R}[data-look="pearl"] .of-route-line { color: color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 35%, ${PALETTE.ink}); }
${R} .of-route-lock {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.8rem; color: var(--of-text-soft);
}
${R} .of-route-lock svg { flex: none; }
${R} .of-route[data-state="rupture"] .of-route-lock svg { color: var(--of-danger); }
/* #2156: "I'm upset with them" under each route, the space his grievance still needs, and his invitation in Messages. */
${R} .of-route-upset { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
${R} .of-upset-toggle { min-height: 44px; }
${R} .of-upset-toggle svg { color: var(--of-text-soft); }
${R} .of-upset-toggle[aria-pressed="true"] {
  color: var(--of-text); border-color: var(--of-danger); background: color-mix(in srgb, var(--of-danger) 18%, var(--of-surface));
}
${R} .of-upset-toggle[aria-pressed="true"] svg { color: var(--of-danger); }
${R} .of-space .of-route-lock svg, ${R} .of-lead-held svg { color: var(--of-danger); }
${R} .of-lead-held { display: flex; align-items: flex-start; gap: 6px; }
${R} .of-lead-held svg { flex: none; margin-top: 3px; }
${R} .of-affection-paused { grid-column: 2 / -1; font-size: 0.72rem; font-weight: 700; color: var(--of-text-soft); }
${R} .of-invite-row { display: flex; justify-content: flex-start; }
${R} .of-invite {
  display: flex; flex-direction: column; gap: 8px; max-width: min(100%, 320px); padding: 10px 12px; border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--of-li-accent) 52%, transparent);
}
${R} .of-invite-text { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-size: 0.88rem; font-weight: 700; }
${R} .of-invite-text svg { flex: none; margin-top: 2px; color: var(--of-champagne-text); }
${R} .of-invite-actions { display: flex; flex-wrap: wrap; gap: 8px; }
${R} .of-invite-actions .of-button { min-height: 44px; }
/* #2155: his side of a big moment, waiting under his route; never greyed with a locked or broken route. */
${R} .of-route-side {
  display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 14px;
  border: 1px dashed color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 50%, var(--of-border));
  background: color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 9%, transparent);
}
${R} .of-route-side-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-weight: 800; }
${R} .of-route-side-head svg { flex: none; color: color-mix(in srgb, var(--of-li-accent, ${PALETTE.rose}) 60%, var(--of-text)); }
${R} .of-route-side-line { margin: 0; font-size: 0.84rem; color: var(--of-text-soft); overflow-wrap: anywhere; }
/* Settings → Audio: volume sliders with a filled track. */
${R} .of-volume-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
${R} .of-volume-value { font-size: 0.8rem; font-weight: 800; font-variant-numeric: tabular-nums; color: var(--of-accent-text); }
${R} .of-range {
  --of-range-fill: 50%;
  -webkit-appearance: none; appearance: none; width: 100%; height: 24px; margin: 0; background: transparent; cursor: pointer;
}
${R} .of-range::-webkit-slider-runnable-track {
  height: 6px; border-radius: 999px; border: 1px solid var(--of-border-strong);
  background: linear-gradient(to right, ${PALETTE.champagne}, ${PALETTE.rose}) 0 / var(--of-range-fill) 100% no-repeat, var(--of-input-bg);
}
${R}[dir="rtl"] .of-range::-webkit-slider-runnable-track {
  background: linear-gradient(to left, ${PALETTE.champagne}, ${PALETTE.rose}) 100% 0 / var(--of-range-fill) 100% no-repeat, var(--of-input-bg);
}
${R} .of-range::-moz-range-track { height: 6px; border-radius: 999px; border: 1px solid var(--of-border-strong); background: var(--of-input-bg); }
${R} .of-range::-moz-range-progress { height: 6px; border-radius: 999px; background: linear-gradient(to right, ${PALETTE.champagne}, ${PALETTE.rose}); }
${R} .of-range::-webkit-slider-thumb {
  -webkit-appearance: none; width: 20px; height: 20px; margin-top: -8px; border-radius: 50%; border: 0;
  background: var(--of-pearl); box-shadow: 0 1px 6px rgb(0 0 0 / 0.35), 0 0 0 3px var(--of-glow-soft);
}
${R} .of-range::-moz-range-thumb {
  width: 20px; height: 20px; border-radius: 50%; border: 0; background: var(--of-pearl);
  box-shadow: 0 1px 6px rgb(0 0 0 / 0.35), 0 0 0 3px var(--of-glow-soft);
}
${R} .of-range:focus { outline: none; }
${R} .of-range:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-range:focus-visible::-moz-range-thumb { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-range:disabled { opacity: 0.5; cursor: default; }`;

// Remind Me: the month and its hearts, the chosen day, what is coming up, the cycle and the player's birthday;
// the period tracker's settings; and the caring message in Home's Rough day window (#2587). A logged period day is a
// filled heart on a rose wash, a predicted one an outlined heart on a dashed cell, so neither depends on colour.
const REMIND_RULES = `
${R} .of-month { display: flex; flex-direction: column; gap: 10px; padding: 12px 10px 14px; border-radius: 22px; }
${R} .of-month-head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; }
${R} .of-month-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: clamp(1.3rem, 6.2cqw, 1.62rem); line-height: 1.1;
  text-align: center; overflow-wrap: anywhere;
}
${R}[dir="rtl"] .of-month-step svg { transform: scaleX(-1); }
${R} .of-month-today { align-self: center; margin-top: -6px; }
${R} .of-month-grid { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 3px; margin: -3px 0; }
${R} .of-month-grid th {
  padding: 2px 0 4px; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;
  text-align: center; color: var(--of-champagne-text);
}
${R} .of-day {
  height: 50px; padding: 4px 1px 3px; border-radius: 14px; border: 1px solid transparent; text-align: center;
  vertical-align: top; cursor: pointer; background: var(--of-surface-hover);
  transition: border-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease), background-color 360ms var(--of-ease);
}
${R} .of-day--blank { background: transparent; cursor: default; }
${R} .of-day:not(.of-day--blank):hover { border-color: var(--of-border-strong); }
${R} .of-day:focus { outline: none; }
${R} .of-day:focus-visible { outline: 2px solid var(--of-focus); outline-offset: 1px; }
${R} .of-day[data-cycle="logged"] { background: linear-gradient(180deg, var(--of-tint-strong), var(--of-tint)); }
${R} .of-day[data-cycle="predicted"] { border: 1px dashed var(--of-border-strong); }
${R} .of-day[aria-selected="true"] {
  border: 1px solid rgb(230 201 138 / 0.85);
  box-shadow: inset 0 0 0 1px rgb(230 201 138 / 0.45), 0 4px 14px var(--of-glow-soft);
}
/* Pale gold vanishes on Pearl's near-white cells: its deeper champagne (about 5:1) marks the selection there, 2 px
   wide, with the padding trimmed so the cell keeps its size. */
${R}[data-look="pearl"] .of-day[aria-selected="true"] { border: 2px solid var(--of-champagne-text); padding: 3px 0 2px; }
${R} .of-day-number {
  display: inline-grid; place-items: center; min-width: 24px; height: 24px; padding: 0 4px; border-radius: 999px;
  font-size: 0.86rem; font-weight: 700; font-variant-numeric: tabular-nums;
}
${R} .of-day[aria-current="date"] .of-day-number {
  color: ${PALETTE.ink}; background: linear-gradient(135deg, #f3dcaa, ${PALETTE.rose}); box-shadow: 0 0 10px var(--of-glow);
}
${R} .of-day-marks { display: flex; justify-content: center; align-items: center; gap: 2px; min-height: 13px; margin-top: 2px; }
${R} .of-cycle-heart { flex: none; color: var(--of-accent-text); }
${R} .of-event-icon { flex: none; color: var(--of-event); }
${R}[data-look="pearl"] .of-event-icon { filter: brightness(0.7) saturate(1.4); }
${R} .of-cycle-legend {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 16px;
  font-size: 0.8rem; font-weight: 700; color: var(--of-text-soft);
}
${R} .of-cycle-key { display: inline-flex; align-items: center; gap: 6px; }
${R} .of-month > .of-notice { align-items: center; justify-content: space-between; flex-wrap: wrap; }
${R} .of-day-detail .of-section-title { font-size: 1.12rem; }
${R} .of-day-detail > .of-button { align-self: flex-start; }
${R} :is(.of-day-events, .of-upcoming) { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
${R} :is(.of-day-events, .of-upcoming) li {
  display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: center; gap: 10px; font-size: 0.9rem;
}
${R} .of-day-events li > span, ${R} .of-upcoming-what { overflow-wrap: anywhere; font-weight: 600; }
${R} .of-upcoming-when { font-size: 0.78rem; font-weight: 800; white-space: nowrap; color: var(--of-champagne-text); }
/* #2153: Celebrate, a birthday to a row: his cake, the words, and its button beside them, or under them full width
   (44 px, a touch target) on a phone. */
${R} .of-celebrate { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-celebrate li {
  display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: center; gap: 10px; font-size: 0.92rem;
}
${R} .of-celebrate-text { overflow-wrap: anywhere; font-weight: 600; }
@container of-stage (max-width: 420px) {
  ${R} .of-celebrate li { grid-template-columns: 18px minmax(0, 1fr); }
  ${R} .of-celebrate li > .of-button { grid-column: 1 / -1; width: 100%; min-height: 44px; }
}
${R} .of-cycle-card .of-section-title { display: flex; align-items: center; gap: 8px; }
${R} .of-cycle-card .of-section-title svg, ${R} .of-cycle-today svg { flex: none; color: var(--of-accent-text); }
${R} .of-cycle-card > .of-button { align-self: flex-start; }
${R} .of-cycle-today {
  display: flex; align-items: center; gap: 8px; font-family: var(--of-font-hand); font-weight: 500; font-size: 1.42rem;
  line-height: 1.15; color: var(--of-text);
}
${R} .of-player-birthday { min-height: 44px; max-width: 100%; overflow-wrap: anywhere; }
${R} .of-birthday-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
${R} .of-birthday-form > .of-inline-actions { grid-column: 1 / -1; }
${R} .of-birthday-shown {
  display: inline-flex; align-items: center; gap: 7px; margin-inline-end: 4px;
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.22rem;
}
${R} .of-birthday-shown svg { color: var(--of-accent-text); }
${R} .of-tracker .of-section > .of-button { align-self: flex-start; }
${R} .of-tracker-line { display: block; }
${R} .of-tracker-line + .of-tracker-line { margin-top: 4px; }
${R} .of-tracker-lengths { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
${R} .of-starts { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
${R} .of-starts li {
  display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; gap: 10px;
  padding-block: 2px; padding-inline: 12px 2px; border-radius: 12px; background: var(--of-surface-hover);
  font-size: 0.88rem; font-weight: 600;
}
${R} .of-starts li > svg { color: var(--of-accent-text); }
${R} .of-starts-remove { width: 34px; height: 34px; border: 0; background: transparent; color: var(--of-text-soft); }
${R} .of-file-button { position: relative; }
${R} .of-file-button:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 3px; }
${R} .of-file-button:has(input[aria-disabled="true"]) { cursor: default; opacity: 0.6; }
${R} .of-delete-cycle { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
/* The caring message, in the Rough day window (#2587): the note, or what stands in for it while it is written or
   after it failed, then its Play and Try again, then where it came from. */
${R} .of-care { display: flex; flex-direction: column; align-items: center; gap: 8px; }
${R} .of-care-body { display: flex; align-items: center; justify-content: center; min-height: 3.4em; }
${R} .of-care-body > .of-notice { text-align: start; }
${R} .of-care-writing {
  display: flex; align-items: center; gap: 8px; font-family: var(--of-font-hand); font-size: 1.36rem; line-height: 1.15;
  color: var(--of-text-soft);
}
${R} .of-care-source { text-align: center; }`;

// Dialogs render into the stage's own layer (Stage.tsx), over the top bar and the dock.
const DIALOG_RULES = `
${R} .of-stage-layer { position: absolute; inset: 0; z-index: 6; pointer-events: none; }
${R} .of-stage-layer:empty { display: none; }
/* Stop the toys, over every screen while they play (components/HapticsStop.tsx). */
${R} .of-haptics-stop {
  position: absolute; z-index: 3; left: 50%; bottom: max(14px, env(safe-area-inset-bottom)); transform: translateX(-50%);
  display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 10px 18px; border-radius: 999px;
  pointer-events: auto; font: inherit; font-weight: 800; font-size: 0.92rem; cursor: pointer;
  color: var(--of-text); background: color-mix(in srgb, var(--of-rose) 30%, var(--of-surface-strong, var(--of-surface)));
  border: 1px solid color-mix(in srgb, var(--of-rose) 60%, var(--of-border-strong));
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.28);
}
${R} .of-haptics-stop:focus-visible { outline: 2px solid var(--of-rose); outline-offset: 3px; }
/* Settings → Audio → Haptics (screens/settings/Haptics.tsx). */
${R} .of-haptics-actions { display: flex; flex-wrap: wrap; gap: 8px; }
${R} .of-haptics-devices { display: flex; flex-direction: column; gap: 4px; }
${R} .of-haptics-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
${R} .of-haptics-name { font-weight: 700; overflow-wrap: anywhere; }
/* Hand him the remote, in his thread's header (screens/phone/RemoteControl.tsx). */
${R} .of-remote { position: relative; display: flex; align-items: center; gap: 4px; flex: none; }
${R} .of-remote-held { font-size: 0.8rem; font-weight: 700; color: var(--of-accent-text); max-width: 16ch; }
${R} .of-remote-menu {
  position: absolute; top: calc(100% + 6px); right: 0; z-index: 4; display: flex; flex-direction: column; gap: 4px;
  padding: 8px; border-radius: 16px;
}
/* Above a takeover (z-index 1) in the same layer, so a dialog opened from a wish's results is the one on top. */
${R} .of-dialog-backdrop {
  position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; padding: 16px; pointer-events: auto;
  background: var(--of-scrim); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  animation: of-fade-in 360ms var(--of-ease) both;
}
${R} .of-dialog {
  display: flex; flex-direction: column; gap: 12px; width: min(100%, 360px); max-height: 100%; overflow-y: auto;
  padding: 20px 18px 16px; border-radius: 24px; animation: of-rise 480ms var(--of-ease) both;
}
${R} .of-dialog--wide { width: min(100%, 440px); }
${R} .of-dialog:focus { outline: none; }
${R} .of-dialog-title { font-family: var(--of-font-display); font-weight: 600; font-size: 1.5rem; line-height: 1.1; }
${R} .of-dialog-body { display: flex; flex-direction: column; gap: 10px; }
${R} .of-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 4px; }
${R} .of-gate-statement {
  margin: 2px 0; padding: 12px 14px; border-inline-start: 3px solid ${PALETTE.champagne};
  border-radius: 4px 14px 14px 4px; background: var(--of-tint);
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.22rem; line-height: 1.25;
}
${R}[dir="rtl"] .of-gate-statement { border-radius: 14px 4px 4px 14px; }
/* #2592: Home's guide (components/HomeGuide.tsx), in this layer as a dialog is, under Stop the toys. The catch covers
   the stage and takes each tap as Next. The spotlight is a padded hole in the dim (its own shadow, as wide as any
   stage), ringed and lit in the accent; the bubble stands beside it. Both glide from one step to the next; the bubble
   jumps to its first place (data-settled comes after it), and reduced motion stops both (MOTION_RULES). Neither is
   among the loops that rest pauses, so the guide works the same at rest. */
${R} .of-guide {
  position: absolute; inset: 0; z-index: 2; pointer-events: auto; cursor: pointer;
  animation: of-fade-in 360ms var(--of-ease) both;
}
/* Its outline shows only under forced colours, which drop every shadow: there it is the ring that says which control. */
${R} .of-guide-spot {
  position: absolute; pointer-events: none; outline: 2px solid transparent;
  box-shadow: 0 0 0 2px var(--of-accent-text), 0 0 22px 4px var(--of-glow), 0 0 0 100vmax var(--of-scrim);
  transition: left 420ms var(--of-ease), top 420ms var(--of-ease), width 420ms var(--of-ease),
    height 420ms var(--of-ease), border-radius 420ms var(--of-ease);
}
${R} .of-guide-bubble {
  position: absolute; display: flex; flex-direction: column; gap: 8px;
  width: min(300px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow-y: auto;
  padding: 12px 16px 14px; border-radius: 22px; cursor: auto; text-align: start;
  transition: opacity 360ms var(--of-ease), background-color var(--of-fade) var(--of-ease);
}
${R} .of-guide-bubble[data-settled] {
  transition: opacity 360ms var(--of-ease), left 420ms var(--of-ease), top 420ms var(--of-ease),
    background-color var(--of-fade) var(--of-ease);
}
${R} .of-guide-bubble:focus { outline: none; }
/* The title beside the close button, then the words, then the count beside Back and Next. */
${R} .of-guide-head { display: flex; align-items: flex-start; gap: 8px; }
${R} .of-guide-title {
  flex: 1; min-width: 0; padding-top: 5px;
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.32rem; line-height: 1.1; overflow-wrap: anywhere;
}
${R} .of-guide-close {
  width: 34px; height: 34px; margin-block-start: -2px; margin-inline-end: -8px; border: 0; background: transparent;
}
${R} .of-guide-text { color: var(--of-text-soft); font-size: 0.92rem; line-height: 1.4; }
${R} .of-guide-lock {
  display: flex; align-items: flex-start; gap: 6px; font-size: 0.84rem; font-weight: 700; line-height: 1.35;
  color: var(--of-accent-text);
}
${R} .of-guide-lock svg { flex: none; margin-top: 2px; }
${R} .of-guide-actions { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
${R} .of-guide-count {
  margin-inline-end: auto; font-size: 0.74rem; font-weight: 800; letter-spacing: 0.06em; white-space: nowrap;
  font-variant-numeric: tabular-nums; color: var(--of-champagne-text);
}
/* A short stage (a 320 x 568 phone under the Engine's header) gets a tighter bubble, so it still fits above or below a
   control halfway down. */
@container of-frame (max-height: 640px) {
  ${R} .of-guide-bubble { gap: 6px; padding: 10px 14px 12px; }
  ${R} .of-guide-title { font-size: 1.16rem; padding-top: 6px; }
  ${R} .of-guide-text { font-size: 0.88rem; line-height: 1.35; }
}`;

// Dates: pick who to spend time with, the activities, today's capped rewards, and the plush shelf.
const DATES_RULES = `
/* Every love interest in rows that wrap, so the screen only ever scrolls down (a row that scrolled sideways also
   widened the whole page on a phone). */
${R} .of-partner-list {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(86px, 1fr)); gap: 8px; padding: 2px 2px 6px;
}
${R} .of-partner {
  min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 10px 8px 8px; border-radius: 18px; cursor: pointer; border: 1.5px solid transparent;
  background: var(--of-surface-hover);
  transition: border-color 360ms var(--of-ease), background-color 360ms var(--of-ease), box-shadow 360ms var(--of-ease);
}
${R} .of-partner:hover { border-color: var(--of-border-strong); }
${R} .of-partner[data-checked="true"] {
  border-color: var(--of-li-accent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--of-li-accent) 30%, transparent), transparent 82%), var(--of-surface);
  box-shadow: 0 6px 18px var(--of-glow-soft);
}
${R} .of-partner:has(input:focus-visible) { outline: 2px solid var(--of-focus); outline-offset: 2px; }
${R} .of-partner-name {
  max-width: 9ch; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.06rem; line-height: 1.1;
}
${R} .of-partner-level {
  display: inline-flex; align-items: center; gap: 3px; font-size: 0.68rem; font-weight: 800; color: var(--of-accent-text);
}
${R} .of-meter { display: flex; flex-direction: column; gap: 5px; }
${R} .of-meter-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.84rem; font-weight: 700; }
${R} .of-meter-value { flex: none; font-variant-numeric: tabular-nums; color: var(--of-champagne-text); }
${R} .of-meter-bar {
  height: 8px; overflow: hidden; border-radius: 999px; background: var(--of-surface-hover); border: 1px solid var(--of-border);
}
${R} .of-meter-bar > span {
  display: block; height: 100%; border-radius: inherit;
  background: linear-gradient(90deg, ${PALETTE.champagne}, ${PALETTE.rose});
  transition: inline-size 700ms var(--of-ease);
}
${R} .of-activities { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
${R} .of-activity {
  display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-areas: "icon body" "icon play";
  column-gap: 12px; row-gap: 10px; padding: 14px; border-radius: 20px;
  border-inline-start: 3px solid var(--of-li-accent, var(--of-rose));
}
${R} .of-activity[data-repair] { border-inline-start-color: var(--of-danger); }
${R} .of-activity-icon {
  grid-area: icon; display: grid; place-items: center; width: 46px; height: 46px; border-radius: 15px; color: ${PALETTE.ink};
  background: linear-gradient(135deg, color-mix(in srgb, var(--of-li-accent) 40%, #fff), var(--of-li-accent));
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.6), 0 6px 14px var(--of-glow-soft);
}
${R} .of-activity-body { grid-area: body; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
${R} .of-activity-title {
  font-family: var(--of-font-display); font-weight: 600; font-size: 1.3rem; line-height: 1.08; overflow-wrap: anywhere;
}
${R} .of-activity-text { font-size: 0.88rem; color: var(--of-text-soft); }
${R} .of-activity-reward {
  display: flex; align-items: flex-start; gap: 6px; font-size: 0.8rem; font-weight: 700; color: var(--of-champagne-text);
}
${R} .of-activity-reward svg { flex: none; margin-top: 2px; }
${R} .of-activity-play { grid-area: play; justify-self: start; }
${R} .of-shelf-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
${R} .of-shelf-head .of-badge { margin: 0; }
/* The shelf: plushies stand on planks, one plank per row. */
${R} .of-shelf {
  --of-row: 90px; --of-plank: color-mix(in srgb, ${PALETTE.champagne} 62%, #8a5a3c);
  display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); grid-auto-rows: var(--of-row);
  gap: 0 6px; margin: 0; padding: 0 4px; list-style: none; border-radius: 12px;
  /* One plank per row, tiled (a repeating gradient would draw a seam at the top edge). */
  background: linear-gradient(to bottom, transparent calc(100% - 10px), var(--of-plank) calc(100% - 10px) calc(100% - 4px),
    color-mix(in srgb, var(--of-plank) 70%, #2b2236) calc(100% - 4px)) 0 0 / 100% var(--of-row) repeat-y;
}
${R} .of-shelf-slot { position: relative; display: grid; place-items: end center; padding-bottom: 10px; min-width: 0; }
${R} .of-plush { display: block; overflow: visible; }
${R} .of-shelf-plush { width: 62px; height: 62px; filter: drop-shadow(0 4px 3px rgb(43 34 54 / 0.25)); }
${R} .of-shelf-slot[data-owned="false"] .of-shelf-plush { filter: grayscale(1) brightness(0.4) opacity(0.3); }
${R} .of-shelf-slot[data-owned="false"]::after {
  content: "?"; position: absolute; left: 50%; bottom: 28px; translate: -50% 0;
  font-family: var(--of-font-display); font-weight: 700; font-size: 1.3rem; color: var(--of-text-faint);
}
${R} .of-shelf-count {
  position: absolute; top: 6px; inset-inline-end: 4px; padding: 1px 6px; border-radius: 999px;
  font-size: 0.68rem; font-weight: 800; font-variant-numeric: tabular-nums;
  background: var(--of-surface-strong); border: 1px solid var(--of-border);
}
${R} .of-shelf-new {
  position: absolute; bottom: 58px; inset-inline-start: 50%; translate: -50% 0; rotate: -6deg; z-index: 1; padding: 1px 6px; border-radius: 999px;
  font-size: 0.6rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: ${PALETTE.ink};
  background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne}); box-shadow: 0 0 10px var(--of-wish-glow);
}
${R} .of-shelf-slot[data-new] .of-shelf-plush { animation: of-claw-land 760ms var(--of-ease) both; }`;

// The Claw Machine: the cabinet, the claw on its cable (driven by custom properties the game writes each frame:
// --cx claw x, --cc cable 0–1, --co open 0–1, --ca swing angle, --gx landing guide; --px/--py a prize's place, and
// --ax/--ay/--ar/--ao while it is carried), the turn pips, the cheer meter and the big buttons.
const CLAW_RULES = `
${R} .of-claw { gap: 10px; padding-top: 0; }
${R} .of-claw-title { flex-direction: row; flex-wrap: wrap; justify-content: center; align-items: baseline; gap: 4px 10px; padding-top: 0; }
${R} .of-claw-title .of-subtitle { font-size: 1.06rem; max-width: none; }
${R} .of-claw-game { display: flex; flex-direction: column; align-items: center; gap: 9px; }
${R} :is(.of-claw-hud, .of-claw-partner, .of-claw-meter, .of-claw-controls) { width: min(100%, 360px); }
${R} .of-claw-hud { display: flex; align-items: center; gap: 8px; }
${R} .of-claw-pips { flex: 1; display: flex; flex-wrap: wrap; gap: 5px; margin: 0; padding: 0; list-style: none; }
${R} .of-claw-pip {
  display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%;
  font-size: 0.68rem; font-weight: 800; color: var(--of-text-soft); background: var(--of-surface);
  border: 1.5px solid var(--of-border-strong);
}
${R} .of-claw-pip[data-who="partner"] { border-color: color-mix(in srgb, var(--of-li-accent) 75%, transparent); }
${R} .of-claw-pip[data-bonus] { border-style: dashed; }
${R} .of-claw-pip[data-state="current"] {
  color: var(--of-text); border-color: ${PALETTE.champagne}; box-shadow: 0 0 0 3px var(--of-glow-soft);
  animation: of-breathe 1.8s ease-in-out infinite;
}
${R} .of-claw-pip[data-state="caught"] {
  color: ${PALETTE.ink}; border-color: transparent; background: linear-gradient(135deg, #f6e2b0, ${PALETTE.champagne});
}
${R} .of-claw-pip[data-state="missed"] { opacity: 0.45; }
${R} .of-claw-toggles { display: flex; gap: 6px; }
${R} .of-claw-toggles .of-icon-button { width: 34px; height: 34px; }
${R} .of-claw-toggles .of-icon-button[aria-pressed="false"] { color: var(--of-text-faint); }
/* One height whatever the row shows (the status, a one- or two-line line, or the swap between them), so a line never
   pushes the machine down: room for two lines of the bubble with its padding and border; a longer line is cut. */
${R} .of-claw-partner {
  display: flex; flex: none; align-items: center; gap: 10px; height: max(54px, calc(2 * 1.22 * 1.04rem + 18px));
}
${R} .of-claw-bubble {
  flex: 1; min-width: 0; padding: 8px 13px; border-radius: 16px 16px 16px 4px;
  border-color: color-mix(in srgb, var(--of-li-accent) 55%, transparent);
  font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.04rem; line-height: 1.22;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
}
${R}[dir="rtl"] .of-claw-bubble { border-radius: 16px 16px 4px 16px; }
${R} .of-claw-status {
  flex: 1; font-size: 0.76rem; font-weight: 800; letter-spacing: 0.13em; text-transform: uppercase;
  color: var(--of-champagne-text);
}
/* The cabinet, in his colour, with a marquee of bulbs. */
${R} .of-claw-cabinet {
  position: relative; width: min(100%, 360px, 50svh); padding: 10px 10px 14px; border-radius: 30px 30px 22px 22px;
  background: linear-gradient(165deg, color-mix(in srgb, var(--of-li-accent) 52%, #fff6f8) 0%, var(--of-li-accent) 44%,
    color-mix(in srgb, var(--of-li-accent) 55%, #2b2236) 100%);
  box-shadow: inset 0 2px 0 rgb(255 255 255 / 0.55), inset 0 -6px 14px rgb(43 34 54 / 0.25), 0 18px 40px rgb(10 6 28 / 0.32),
    0 0 34px var(--of-glow-soft);
}
${R} .of-claw-cabinet--preview { align-self: center; width: min(100%, 300px, 38svh); }
${R} .of-claw-cabinet[data-shake] { animation: of-claw-shake 520ms ease-in-out; }
${R} .of-claw-marquee {
  display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0 6px 8px; padding: 5px 12px;
  border-radius: 999px; background: rgb(43 34 54 / 0.55); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.2);
}
${R} .of-claw-marquee-title {
  min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-family: var(--of-font-display); font-weight: 700; font-size: 1.06rem; letter-spacing: 0.08em; color: #fff4e6;
  text-shadow: 0 0 10px rgb(255 214 170 / 0.85);
}
${R} .of-claw-bulbs {
  flex: 1; max-width: 72px; height: 8px;
  background: radial-gradient(circle, #ffe9b8 0 2.4px, transparent 3px) 0 50% / 12px 8px repeat-x;
  filter: drop-shadow(0 0 4px #ffd48a); animation: of-claw-bulbs 1.1s steps(2, jump-none) infinite;
}
${R} .of-claw-bulbs + .of-claw-marquee-title + .of-claw-bulbs { animation-delay: -0.55s; }
/* The glass: back wall, floor, chute, rail, claw and prizes. Everything inside sizes from the glass (cqw, cqh). */
${R} .of-claw-glass {
  position: relative; aspect-ratio: 0.95; container-type: size; overflow: clip; border-radius: 20px;
  touch-action: none; user-select: none; -webkit-user-select: none;
  background:
    radial-gradient(70% 45% at 50% 0%, rgb(255 255 255 / 0.7), transparent 70%),
    radial-gradient(2px 2px at 22% 30%, #fff 50%, transparent 52%), radial-gradient(1.5px 1.5px at 72% 22%, #fff 50%, transparent 52%),
    radial-gradient(2px 2px at 84% 48%, #fff 50%, transparent 52%), radial-gradient(1.5px 1.5px at 40% 44%, #fff 50%, transparent 52%),
    linear-gradient(180deg, #fdf1f6 0%, #f3e2f1 58%, #e8d6ef 100%);
  box-shadow: inset 0 0 0 3px rgb(255 255 255 / 0.55), inset 0 10px 30px rgb(80 40 90 / 0.18);
}
${R}[data-look="midnight"] .of-claw-glass {
  --of-claw-dot: rgb(255 255 255 / 0.13);
  background:
    radial-gradient(70% 45% at 50% 0%, rgb(255 210 230 / 0.32), transparent 70%),
    radial-gradient(2px 2px at 22% 30%, #fff 50%, transparent 52%), radial-gradient(1.5px 1.5px at 72% 22%, #fff 50%, transparent 52%),
    radial-gradient(2px 2px at 84% 48%, #fff 50%, transparent 52%), radial-gradient(1.5px 1.5px at 40% 44%, #fff 50%, transparent 52%),
    linear-gradient(180deg, #3b2d5e 0%, #2c2249 60%, #231b3c 100%);
  box-shadow: inset 0 0 0 3px rgb(255 255 255 / 0.18), inset 0 10px 30px rgb(0 0 0 / 0.3);
}
/* The back wall's soft polka dots, and the floor the pile lies on. */
${R} .of-claw-wall {
  position: absolute; inset: 0;
  background: radial-gradient(circle, var(--of-claw-dot, rgb(255 255 255 / 0.42)) 0 1.6px, transparent 2.2px) 0 0 / 7cqw 7cqw;
  -webkit-mask: linear-gradient(to bottom, #000 10%, transparent 80%); mask: linear-gradient(to bottom, #000 10%, transparent 80%);
}
${R} .of-claw-glass::before {
  content: ""; position: absolute; inset: auto 0 0; height: 15cqh; border-top: 1px solid rgb(255 255 255 / 0.35);
  background: linear-gradient(to top, rgb(120 70 120 / 0.28), rgb(255 255 255 / 0.06));
}
${R} .of-claw-chute {
  position: absolute; left: 2%; bottom: 0; z-index: 6; width: 18%; height: 27cqh; display: grid; place-items: end center;
  padding-bottom: 7cqh; border: 2px solid rgb(255 255 255 / 0.75); border-bottom: 0; border-radius: 10px 10px 0 0;
  color: var(--of-li-accent);
  background: linear-gradient(180deg, rgb(255 255 255 / 0.62), rgb(255 255 255 / 0.28));
  box-shadow: inset 0 -10px 16px rgb(43 34 54 / 0.12);
}
${R} .of-claw-chute::before {
  content: ""; position: absolute; top: -5px; left: 8%; right: 8%; height: 10px; border-radius: 50%;
  background: rgb(43 34 54 / 0.45);
}
${R} .of-claw-chute svg { filter: drop-shadow(0 0 4px var(--of-li-accent)); }
${R} .of-claw-rail {
  position: absolute; top: 4cqh; left: 3%; right: 3%; z-index: 7; height: 2.2cqh; border-radius: 999px;
  background: linear-gradient(180deg, #fff, #d9c6d8); box-shadow: 0 2px 4px rgb(43 34 54 / 0.25);
}
${R} .of-claw-rig { position: absolute; top: 5cqh; left: calc(var(--cx) * 100%); z-index: 8; width: 0; height: 0; }
${R} .of-claw-carriage {
  position: absolute; left: -7cqw; top: -3cqh; width: 14cqw; height: 5cqh; border-radius: 8px;
  background: linear-gradient(180deg, #fff6fa, #e2cde0);
  box-shadow: 0 3px 6px rgb(43 34 54 / 0.25), inset 0 -2px 0 rgb(43 34 54 / 0.12);
}
${R} .of-claw-arm { position: absolute; left: 0; top: 0; transform-origin: 0 0; rotate: var(--ca); }
${R} .of-claw-cable {
  position: absolute; left: -1.5px; top: 0; width: 3px; height: calc((0.1 + var(--cc) * 0.6) * 100cqh);
  background: linear-gradient(90deg, #b9a5bd, #fff, #b9a5bd);
}
${R} .of-claw-head {
  position: absolute; left: -12cqw; top: calc((0.1 + var(--cc) * 0.6) * 100cqh); width: 24cqw; height: 13cqh;
  filter: drop-shadow(0 3px 2px rgb(43 34 54 / 0.3));
}
${R} .of-claw-svg { display: block; width: 100%; height: 100%; overflow: visible; }
${R} .of-claw-prong path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
${R} .of-claw-prong-edge { stroke: #8d7896; stroke-width: 6.4; }
${R} .of-claw-prong-face { stroke: #f7eef5; stroke-width: 3.4; }
${R} .of-claw-collar { fill: #d6c2d8; stroke: #8d7896; stroke-width: 1.2; }
${R} .of-claw-prong { transform-box: view-box; }
${R} .of-claw-prong--left { transform-origin: 20px 12px; transform: rotate(calc((var(--co) - 0.35) * 30deg)); }
${R} .of-claw-prong--right { transform-origin: 28px 12px; transform: rotate(calc((var(--co) - 0.35) * -30deg)); }
${R} .of-claw-hub { fill: #fff3f8; stroke: #8d7896; stroke-width: 1.4; }
${R} .of-claw-light { fill: var(--of-li-accent); filter: drop-shadow(0 0 3px var(--of-li-accent)); }
${R} .of-claw-glass[data-steady] .of-claw-head { filter: drop-shadow(0 0 7px #ffe29a) drop-shadow(0 0 14px var(--of-li-accent)); }
${R} .of-claw-prize {
  position: absolute; left: calc(var(--px) * 100%); bottom: calc(var(--py) * 100cqh); width: 18cqw; aspect-ratio: 1;
  translate: -50% 0; rotate: var(--tilt); filter: drop-shadow(0 4px 3px rgb(43 34 54 / 0.22));
  transition: left 420ms var(--of-ease);
}
${R} .of-claw-prize .of-plush { width: 100%; height: 100%; }
${R} .of-claw-prize[data-anim] {
  z-index: 5 !important; left: calc(var(--ax) * 100%); bottom: calc(var(--ay) * 100cqh); rotate: var(--ar);
  opacity: var(--ao); transition: none;
}
${R} .of-claw-prize[data-leaving] { z-index: 5 !important; animation: of-claw-tumble 860ms cubic-bezier(0.5, 0, 0.7, 0.4) forwards; }
${R} .of-claw-guide {
  position: absolute; top: 20cqh; bottom: 3cqh; left: calc(var(--gx) * 100%); z-index: 4; width: 0;
  border-left: 2px dashed var(--of-li-accent); filter: drop-shadow(0 0 4px var(--of-li-accent));
}
${R} .of-claw-guide::after {
  content: ""; position: absolute; left: -9cqw; bottom: 0; width: 18cqw; height: 4cqh; border-radius: 50%;
  border: 2px solid var(--of-li-accent); background: color-mix(in srgb, var(--of-li-accent) 25%, transparent);
}
${R} .of-claw-glass[data-frost]::after {
  content: ""; position: absolute; inset: 0; z-index: 9; pointer-events: none;
  background: radial-gradient(circle at 50% 35%, transparent 40%, rgb(200 228 255 / 0.4));
  box-shadow: inset 0 0 26px rgb(205 232 255 / 0.9);
}
${R} .of-claw-shine {
  position: absolute; inset: 0; z-index: 10; pointer-events: none;
  background: linear-gradient(115deg, transparent 30%, rgb(255 255 255 / 0.22) 36%, transparent 42%),
    linear-gradient(115deg, transparent 52%, rgb(255 255 255 / 0.12) 55%, transparent 58%);
}
${R} :is(.of-claw-banner, .of-claw-pop, .of-claw-countdown) {
  position: absolute; left: 50%; translate: -50% -50%; z-index: 11; white-space: nowrap; pointer-events: none;
}
${R} .of-claw-banner {
  top: 40%; padding: 8px 20px; border-radius: 16px; color: ${PALETTE.ink};
  font-family: var(--of-font-display); font-weight: 700; font-size: 1.55rem; line-height: 1.1;
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 30%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.65), 0 10px 26px rgb(43 34 54 / 0.3);
}
${R} .of-claw-banner[data-who="partner"] {
  background: linear-gradient(135deg, color-mix(in srgb, var(--of-li-accent) 45%, #fff), var(--of-li-accent));
}
${R} .of-claw-cheat {
  position: absolute; left: 6%; right: 6%; top: 22cqh; z-index: 11; display: flex; align-items: center; gap: 10px;
  padding: 10px 13px; border-radius: 16px; color: ${PALETTE.ink}; background: rgb(255 250 245 / 0.95);
  box-shadow: 0 10px 26px rgb(43 34 54 / 0.3), 0 0 0 2px var(--of-li-accent); pointer-events: none;
}
${R} .of-claw-cheat svg { flex: none; color: color-mix(in srgb, var(--of-li-accent) 70%, #2b2236); }
${R} .of-claw-cheat strong { display: block; font-family: var(--of-font-display); font-size: 1.12rem; line-height: 1.1; }
${R} .of-claw-cheat small { display: block; font-size: 0.78rem; color: rgb(43 34 54 / 0.78); }
${R} .of-claw-pop {
  top: 50%; display: inline-flex; align-items: center; gap: 6px; padding: 6px 15px; border-radius: 999px;
  font-weight: 800; font-size: 0.95rem; color: ${PALETTE.ink}; background: rgb(255 255 255 / 0.92);
  box-shadow: 0 8px 20px rgb(43 34 54 / 0.25);
}
${R} .of-claw-pop[data-caught="true"] { background: linear-gradient(135deg, #f6e2b0, ${PALETTE.champagne}); }
${R} .of-claw-countdown {
  top: 64%; padding: 4px 12px; border-radius: 999px; font-weight: 700; font-size: 0.85rem; color: #fff;
  background: rgb(43 34 54 / 0.72);
}
/* The cheer meter: eight hearts in his colour. */
${R} .of-claw-meter {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  font-size: 0.8rem; font-weight: 700; color: var(--of-text-soft);
}
${R} .of-claw-meter-label { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
${R} .of-claw-hearts { flex: none; display: flex; gap: 3px; color: var(--of-li-accent); }
${R}[data-look="pearl"] .of-claw-hearts { filter: brightness(0.8) saturate(1.35); }
${R} .of-claw-hearts svg[data-on="false"] { color: var(--of-border-strong); }
${R} .of-claw-meter[data-live] .of-claw-hearts { animation: of-claw-throb 0.9s ease-in-out infinite; }
${R} .of-claw-meter[data-full] .of-claw-hearts { filter: drop-shadow(0 0 6px var(--of-li-accent)); }
/* Big, pressable controls: hold the arrows, tap the middle. */
${R} .of-claw-controls { display: grid; grid-template-columns: 64px minmax(0, 1fr) 64px; gap: 10px; }
${R} :is(.of-claw-move, .of-claw-action) {
  min-height: 64px; border-radius: 22px; cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none;
  transition: transform 110ms ease-out, box-shadow 110ms ease-out, background-color 300ms var(--of-ease), opacity 300ms;
}
${R} .of-claw-move { display: grid; place-items: center; padding: 0; color: var(--of-text); }
${R} .of-claw-move:active:not([aria-disabled="true"]) { transform: translateY(2px) scale(0.95); background: var(--of-surface-strong); }
${R} :is(.of-claw-move, .of-claw-action)[aria-disabled="true"] { cursor: default; opacity: 0.5; }
${R} .of-claw-action {
  position: relative; display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 0;
  padding: 0 46px 0 16px; border: 0; color: ${PALETTE.ink}; font-weight: 800; font-size: 1rem; letter-spacing: 0.02em;
  background: linear-gradient(135deg, #f3dcaa 0%, ${PALETTE.champagne} 28%, ${PALETTE.rose} 100%);
  box-shadow: inset 0 2px 0 rgb(255 255 255 / 0.6), 0 6px 0 #b9748c, 0 12px 24px var(--of-glow-soft);
}
${R} .of-claw-action:not([data-mode="drop"]) { padding-inline-end: 16px; }
${R} .of-claw-action:active:not([aria-disabled="true"]) {
  transform: translateY(4px); box-shadow: inset 0 2px 0 rgb(255 255 255 / 0.6), 0 2px 0 #b9748c, 0 6px 14px var(--of-glow-soft);
}
${R} .of-claw-action[data-mode="cheer"] {
  background: linear-gradient(135deg, color-mix(in srgb, var(--of-li-accent) 42%, #fff), var(--of-li-accent));
  box-shadow: inset 0 2px 0 rgb(255 255 255 / 0.6), 0 6px 0 color-mix(in srgb, var(--of-li-accent) 55%, #2b2236),
    0 12px 24px var(--of-glow-soft);
}
${R} .of-claw-action[data-mode="cheer"]:active { transform: translateY(4px) scale(0.98); }
${R} .of-claw-action-text { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
${R} .of-claw-timer {
  position: absolute; inset-inline-end: 9px; top: 50%; translate: 0 -50%; display: grid; place-items: center;
  width: 34px; height: 34px; border-radius: 50%; font-size: 0.84rem; font-weight: 800; font-variant-numeric: tabular-nums;
  background: conic-gradient(rgb(43 34 54 / 0.78) calc(var(--tl, 1) * 1turn), rgb(43 34 54 / 0.14) 0);
}
${R} .of-claw-timer::before { content: ""; position: absolute; inset: 3px; border-radius: 50%; background: #f7e4c6; }
${R} .of-claw-timer { isolation: isolate; }
${R} .of-claw-timer::before { z-index: -1; }
${R} .of-claw-keys { max-width: 36ch; text-align: center; font-size: 0.76rem; }
/* Touch screens have no keys: the intro's rules say how to play there (the hint still describes the buttons). */
@media (pointer: coarse) { ${R} .of-claw-keys { display: none; } }
/* Before and after a round. */
${R} .of-claw-intro, ${R} .of-claw-result { align-items: stretch; }
${R} .of-claw-result .of-section-title:focus-visible { outline-offset: 4px; border-radius: 6px; }
${R} .of-claw-style { display: flex; flex-direction: column; gap: 3px; }
${R} .of-claw-style-text { font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.12rem; line-height: 1.25; }
${R} .of-claw-first { display: flex; flex-wrap: wrap; gap: 8px; }
${R} .of-claw-first .of-button { flex: 1 1 140px; }
${R} .of-claw-rules { display: flex; flex-direction: column; gap: 4px; margin: 0; padding-inline-start: 18px; font-size: 0.86rem; color: var(--of-text-soft); }
${R} .of-claw-haul {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(86px, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none;
}
${R} .of-claw-haul-item {
  display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 4px; border-radius: 16px;
  text-align: center; background: var(--of-surface-hover);
}
${R} .of-claw-haul-item .of-plush { width: 56px; height: 56px; filter: drop-shadow(0 4px 3px rgb(43 34 54 / 0.25)); }
${R} .of-claw-haul-name { font-size: 0.8rem; font-weight: 700; line-height: 1.2; }
${R} .of-claw-haul-by { font-size: 0.72rem; color: var(--of-text-soft); }
${R} .of-claw-quote {
  display: flex; align-items: flex-start; gap: 10px; margin: 0; padding: 10px 12px; border-radius: 16px;
  background: var(--of-tint); border-inline-start: 3px solid var(--of-li-accent);
}
${R} .of-claw-quote p { font-family: var(--of-font-display); font-style: italic; font-weight: 600; font-size: 1.1rem; line-height: 1.25; }
${R} .of-claw-pay { display: flex; flex-direction: column; gap: 4px; }
${R} .of-claw-pay-line { display: flex; align-items: center; gap: 6px; font-weight: 800; color: var(--of-champagne-text); }
${R} .of-claw-result .of-actions { justify-content: flex-start; }`;

const MOTION_RULES = `
@keyframes of-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes of-rise { from { opacity: 0; transform: translateY(12px) scale(0.98); } to { opacity: 1; transform: none; } }
@keyframes of-twinkle { from { opacity: calc(var(--of-star-opacity) * 0.55); } to { opacity: var(--of-star-opacity); } }
/* Home's stars twinkle within the sky's own opacity (none at dawn or by day). */
@keyframes of-home-twinkle { from { opacity: calc(var(--of-home-stars, 0) * 0.55); } to { opacity: var(--of-home-stars, 0); } }
@keyframes of-drift { from { transform: translate3d(0, 0, 0) scale(1); } to { transform: translate3d(14%, 8%, 0) scale(1.12); } }
@keyframes of-spin { to { transform: rotate(360deg); } }
@keyframes of-sheen { 0%, 62% { transform: translateX(-70%); } 100% { transform: translateX(70%); } }
@keyframes of-breathe { 0%, 100% { transform: scale(1); opacity: 0.75; } 50% { transform: scale(1.1); opacity: 1; } }
@keyframes of-motes { from { transform: translate3d(0, 3%, 0); } to { transform: translate3d(-3%, -5%, 0); } }
@keyframes of-place-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
@keyframes of-nudge { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(3px); } }
@keyframes of-write { 0%, 100% { transform: rotate(-8deg) translateX(-3px); } 50% { transform: rotate(6deg) translateX(3px); } }
@keyframes of-cg-pan {
  from { transform: scale(1.16) translate3d(0, 4%, 0); } to { transform: scale(1.04) translate3d(0, -2%, 0); }
}
@keyframes of-claw-shake {
  0%, 100% { transform: none; } 20% { transform: translateX(-6px) rotate(-1.2deg); }
  40% { transform: translateX(5px) rotate(1deg); } 60% { transform: translateX(-4px) rotate(-0.6deg); } 80% { transform: translateX(2px); }
}
@keyframes of-claw-bulbs { 50% { opacity: 0.4; } }
@keyframes of-claw-throb { 50% { transform: scale(1.07); } }
@keyframes of-claw-land { 0% { transform: translateY(-36px) scale(0.9); } 60% { transform: translateY(0) scale(1.1, 0.88); } 100% { transform: none; } }
@keyframes of-claw-tumble {
  30% { translate: -50% -14cqh; rotate: -30deg; } 100% { left: 11%; bottom: -30cqh; translate: -50% 0; rotate: 260deg; opacity: 0.4; }
}
@keyframes of-toast {
  0% { opacity: 0; transform: translateY(8px) scale(0.97); } 12% { opacity: 1; transform: none; }
  82% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-6px); }
}
${reducedRules((root, engine) =>
  engine
    ? // The Engine's ambient setting stops decoration, not play: the claw machine keeps its game feedback (a shake,
      // a prize tumbling out, a plush landing) and loses only its idle loops.
      `
  ${root}, ${root} *:not(.of-claw, .of-claw *), ${root} *:not(.of-claw, .of-claw *)::before,
  ${root} *:not(.of-claw, .of-claw *)::after {
    animation: none !important; transition: none !important; scroll-behavior: auto !important;
  }
  ${root} .of-claw-bulbs, ${root} .of-claw-hearts, ${root} .of-claw-pip[data-state="current"] {
    animation: none !important;
  }`
    : `
  ${root}, ${root} *, ${root} *::before, ${root} *::after {
    animation: none !important; transition: none !important; scroll-behavior: auto !important;
  }`,
)}`;

/** The whole stylesheet, fonts first. */
export function otomeForgeStyles(): string {
  return [
    fontFaceCss(),
    ROOT_RULES,
    lookRules("midnight"),
    lookRules("pearl"),
    FRAME_RULES,
    GLASS_RULES,
    TOPBAR_RULES,
    DOCK_RULES,
    CONTENT_RULES,
    PAGE_RULES,
    FORM_RULES,
    SETUP_RULES,
    COLLECTION_RULES,
    SHOP_RULES,
    STORY_RULES,
    READER_RULES,
    PRESENTATION_RULES,
    HOME_RULES,
    PHONE_RULES,
    REMIND_RULES,
    DATES_RULES,
    DATE_NIGHT_RULES,
    READ_HIM_RULES,
    READ_ME_RULES,
    TAROT_RULES,
    CLAW_RULES,
    KITTY_RULES,
    PINBALL_RULES,
    HEARTH_RULES,
    DIALOG_RULES,
    MOTION_RULES,
  ].join("\n");
}
