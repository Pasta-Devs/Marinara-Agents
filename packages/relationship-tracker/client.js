"use strict";

(() => {
// ===== sources/helper-kit/host-controls.js =====
// The Engine's controls for plain-DOM package clients. A builder that joins a package's source files into one client.js
// with no bundler puts this file first, so the package renders the Engine's own components with the Engine's own React
// from `globalThis.__MARINARA_HOST__`, which the Engine sets before it loads any package client (Engine 2.5.1 and
// later, with the Modal component; the Select, Checkbox, Switch, Spinner and Popover components since 2.5.3). Each
// function says when the Engine lacks a member, so the package keeps its own control there and needs no newer Engine.
/* exported mountHostControl, hostControlFor, openHostModal, hostConfirm */

const hostControlRoots = new WeakMap();

function marinaraHostNamespace() {
  const host = globalThis.__MARINARA_HOST__;
  return host?.version === 1 ? host : null;
}

/**
 * Renders the Engine's component `name` (`__MARINARA_HOST__.components[name]`, such as "Select") with `props` into
 * `element`, as a React root of its own. Calling it again for the same element renders the new props there. Returns a
 * function that unmounts it, or null when the Engine has no such component (or no React), so the caller keeps its own.
 */
function mountHostControl(element, name, props) {
  const host = marinaraHostNamespace();
  const react = host?.modules?.react;
  const reactDom = host?.modules?.["react-dom/client"];
  const component = host?.components?.[name];
  if (!react?.createElement || !reactDom?.createRoot || !component) return null;
  let root = hostControlRoots.get(element);
  if (!root) {
    root = reactDom.createRoot(element);
    hostControlRoots.set(element, root);
  }
  root.render(react.createElement(component, props));
  return () => {
    if (hostControlRoots.get(element) !== root) return;
    hostControlRoots.delete(element);
    root.unmount();
  };
}

// Every package that ships this file defines the tag with the class of whichever loads first, so the hostRender and
// hostUnmount properties it calls must not change.
const HOST_CONTROL_TAG = "marinara-host-control";

/**
 * Shows the Engine's Select or Checkbox (mountHostControl) in place of `native`, a <select> or a checkbox. The native
 * control stays in the page, hidden, and keeps the value: code goes on reading and setting its value, checked state,
 * options and disabled state and hearing its change event, and the Engine's control follows it. A pick sets the native
 * value and dispatches change on it. `label` names a select and titles its picker; `className` is a select's field
 * look. Returns the element that holds both, which takes the native control's place if that is in the page, or
 * `native` itself when the Engine has no such control (before 2.5.3).
 */
function hostControlFor(native, label, className) {
  if (!customElements.get(HOST_CONTROL_TAG)) {
    // Unmounts the control when its form is rebuilt or removed, and renders it again if the element comes back.
    customElements.define(
      HOST_CONTROL_TAG,
      class extends HTMLElement {
        connectedCallback() {
          this.hostUnmount ??= this.hostRender?.() ?? null;
        }

        disconnectedCallback() {
          this.hostUnmount?.();
          this.hostUnmount = null;
        }
      },
    );
  }
  const checkbox = native.type === "checkbox";
  const key = checkbox ? "checked" : "value";
  const holder = document.createElement(HOST_CONTROL_TAG);
  // React owns everything inside its root, so the native control sits beside it.
  const island = document.createElement("span");
  island.style.display = "contents";
  const pick = (next) => {
    native[key] = next;
    native.dispatchEvent(new Event("change", { bubbles: true }));
  };
  holder.hostRender = () =>
    mountHostControl(
      island,
      checkbox ? "Checkbox" : "Select",
      checkbox
        ? { checked: native.checked, disabled: native.disabled, onChange: (event) => pick(event.target.checked) }
        : {
            label,
            className,
            value: native.value,
            disabled: native.disabled,
            options: Array.from(native.options, (option) => ({ value: option.value, label: option.textContent })),
            onChange: pick,
          },
    );
  holder.hostUnmount = holder.hostRender();
  if (!holder.hostUnmount) return native;

  // Code setting the value, options arriving or the field turning disabled render the Engine's control again.
  const refresh = () => holder.hostUnmount && holder.hostRender();
  const property = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(native), key);
  Object.defineProperty(native, key, {
    configurable: true,
    get: () => property.get.call(native),
    set: (next) => {
      property.set.call(native, next);
      refresh();
    },
  });
  native.hidden = true;
  new MutationObserver(refresh).observe(native, { attributes: true, childList: true, subtree: true });
  if (checkbox) {
    holder.style.display = "contents";
  } else {
    // The field takes the room the native select had.
    holder.style.display = "block";
    for (const name of ["flex", "minWidth", "marginTop"]) holder.style[name] = native.style[name];
  }
  native.replaceWith(holder);
  holder.append(island, native);
  return holder;
}

/**
 * Opens the Engine's Modal with `props` (its `title`, `onClose`, `width` and so on) around `content`, a DOM node that
 * stays the caller's: React renders an empty box in the Modal's body and `content` moves into it. The Modal's close
 * button, Escape and a press outside it call `props.onClose`. Returns a function that closes it, or null when the Engine
 * has no Modal (or no React), so the caller draws its own dialog.
 */
function openHostModal(props, content) {
  const react = marinaraHostNamespace()?.modules?.react;
  if (!react?.createElement) return null;
  const body = react.createElement("div", {
    ref(box) {
      // Moving a node out and back in would drop its focus.
      if (box && box.firstChild !== content) box.replaceChildren(content);
    },
  });
  // The Modal portals itself to the page body, so its root needs no place in the page.
  const unmount = mountHostControl(document.createElement("div"), "Modal", { ...props, open: true, children: body });
  if (!unmount) return null;
  return () => {
    // Out of the page first: host controls inside `content` unmount as it leaves, not while React removes the Modal.
    content.remove();
    unmount();
  };
}

/**
 * Asks `options.message` in the Engine's confirm dialog (`services.dialogs.showConfirmDialog`, with its `title`,
 * `confirmLabel`, `cancelLabel` and `tone` options), or in the browser's on an Engine without it. Resolves true when
 * the user confirms.
 */
async function hostConfirm(options) {
  const showConfirmDialog = marinaraHostNamespace()?.services?.dialogs?.showConfirmDialog;
  if (typeof showConfirmDialog !== "function") return window.confirm(options.message);
  return (await showConfirmDialog(options)) === true;
}

  const TAG_NAME = "marinara-capability-relationship-tracker";
  const TRACKER_CONTROL_TAG = "relationship-tracker-host-control";
  const STYLE_ID = "marinara-capability-relationship-tracker-styles";
  const DEFAULT_LOOKBACK = 15;
  const MIN_HISTORY_MESSAGES = 1;
  const MAX_HISTORY_MESSAGES = 100;
  const DEFAULT_HISTORY_MESSAGES = 20;
  const GRAPH_WIDTH = 640;
  const GRAPH_HEIGHT = 440;
  const ACTIVE_STATUS_POLL_MS = 500;
  const IDLE_STATUS_POLL_MS = 1_500;
  const CATEGORY_COLORS = Object.freeze({
    positive: "#34d399",
    neutral: "#94a3b8",
    negative: "#fb7185",
    complicated: "#c084fc",
  });
  const SECTION_TITLE = "Relationship Tracker";
  const UI_TEXT = {"ui.relationshipTracker.open":"Relationship Tracker","ui.relationshipTracker.close":"Close Relationship Tracker","ui.relationshipTracker.web.relationshipLine":"{characterA} and {characterB}: {label}","ui.relationshipTracker.web.perceptionLine":"{character}'s perception of {persona}: {label}","ui.relationshipTracker.web.unnamedRelationship":"Relationship","ui.relationshipTracker.web.unnamedPerception":"Perception","ui.relationshipTracker.web.unsavedSwitch":"You have unsaved changes here. Save them first, or select that line again to discard them."};
  const uiText = (key, values = {}) => UI_TEXT[key].replace(/\{(\w+)\}/gu, (slot, name) => values[name] ?? slot);
  const SECTION_COLLAPSED_STORAGE_KEY = "marinara.relationship-tracker.trackerPanelCollapsed";
  // 24px stroke icons drawn like the Lucide icons on the Engine's built-in tracker sections.
  const svgIcon = (paths, size) => `<svg viewBox="0 0 24 24" width="24" height="24" style="width:${size};height:${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
  const WEB_ICON_PATHS = '<circle cx="12" cy="5" r="3"></circle><circle cx="5" cy="18" r="3"></circle><circle cx="19" cy="18" r="3"></circle><path d="M10.6 7.6 6.4 15.4M13.4 7.6l4.2 7.8M8 18h8"></path>';
  const CHEVRON_ICON_PATHS = '<path d="m6 9 6 6 6-6"></path>';

  // Remembered across reloads like the built-in sections' collapsed state; blocked storage keeps it for this page.
  let sectionCollapsedFallback = false;
  let nextInstanceId = 0;

  function isSectionCollapsed() {
    try {
      const stored = globalThis.localStorage?.getItem(SECTION_COLLAPSED_STORAGE_KEY);
      if (stored === "true" || stored === "false") return stored === "true";
    } catch {
      // Storage can be blocked; use this page's choice.
    }
    return sectionCollapsedFallback;
  }

  function rememberSectionCollapsed(collapsed) {
    sectionCollapsedFallback = collapsed;
    try {
      globalThis.localStorage?.setItem(SECTION_COLLAPSED_STORAGE_KEY, String(collapsed));
    } catch {
      // The choice still lasts for this page.
    }
  }

  const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

  const truncate = (value, limit) => {
    const text = String(value ?? "").trim();
    return text.length <= limit ? text : `${text.slice(0, Math.max(1, limit - 1)).trimEnd()}…`;
  };

  const initials = (name) => {
    const words = String(name ?? "").trim().split(/\s+/u).filter(Boolean);
    if (words.length === 0) return "?";
    return words.slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();
  };

  const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

  // ponytail: package routes are privileged, so LAN/remote sessions need the admin secret the engine
  // client keeps under this localStorage key. Replace with a host-provided fetch if the engine adds one.
  function storedAdminSecret() {
    try {
      return globalThis.localStorage?.getItem("marinara_admin_secret")?.trim() || "";
    } catch {
      return ""; // Storage can be blocked; loopback access still works without the header.
    }
  }

  // Turn the engine's privileged-route refusals into a step the user can take on this device.
  // Wording matches Noodle and Slurp (Pasta-Devs/Marinara-Agents#1136).
  function responseError(response, body, fallback) {
    const message = typeof body?.error === "string" ? body.error : "";
    if (response.status === 403 && /admin.secret/iu.test(message)) {
      return /X-Admin-Secret/u.test(message) && storedAdminSecret()
        ? "The Admin Secret saved on this device does not match the Engine's ADMIN_SECRET. Enter the same value in Settings → Advanced → Admin Access."
        : "Marinara Engine blocked Relationship Tracker because this device has no Admin Secret. Set ADMIN_SECRET in the Engine's .env file if it is not set yet, then enter the same value in Settings → Advanced → Admin Access.";
    }
    return message || `${fallback} (${response.status}).`;
  }

  function apiFetch(url, { method = "GET", body } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    // Engine CSRF presence marker; sent explicitly instead of relying on the engine's global fetch shim.
    if (UNSAFE_METHODS.has(method)) headers["x-marinara-csrf"] = "1";
    const secret = storedAdminSecret();
    if (secret) headers["X-Admin-Secret"] = secret;
    return fetch(url, {
      method,
      credentials: "same-origin",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  function nodeRadius(characterCount) {
    if (characterCount > 12) return 22;
    if (characterCount > 8) return 27;
    return 34;
  }

  function circularPositions(characters, { reserveCenter = false } = {}) {
    const count = characters.length;
    if (count === 0) return [];
    if (count === 1 && !reserveCenter) return [{ ...characters[0], x: GRAPH_WIDTH / 2, y: GRAPH_HEIGHT / 2 }];
    // With the persona at the centre, use an odd number of slots (leaving the spare one at the bottom)
    // so no character sits on the persona and no relationship line crosses it.
    const slots = reserveCenter && count % 2 === 0 ? count + 1 : count;
    const startAngle = slots > count ? Math.PI / 2 + (Math.PI * 2) / slots : count === 2 ? 0 : -Math.PI / 2;
    const radiusX = count > 12 ? 270 : 248;
    const radiusY = count > 12 ? 168 : 150;
    return characters.map((character, index) => {
      const angle = startAngle + (Math.PI * 2 * index) / slots;
      return {
        ...character,
        x: Math.round((GRAPH_WIDTH / 2 + Math.cos(angle) * radiusX) * 100) / 100,
        y: Math.round((GRAPH_HEIGHT / 2 + Math.sin(angle) * radiusY) * 100) / 100,
      };
    });
  }

  function definedEdges(value, positions) {
    const nodesById = new Map(positions.map((node) => [node.characterId, node]));
    return (Array.isArray(value?.relationships) ? value.relationships : [])
      .filter((edge) => edge?.state === "defined" && nodesById.has(edge.characterAId) && nodesById.has(edge.characterBId))
      .map((edge) => ({ ...edge, nodeA: nodesById.get(edge.characterAId), nodeB: nodesById.get(edge.characterBId) }));
  }

  function canonicalPair(characterAId, characterBId) {
    return characterAId < characterBId
      ? { characterAId, characterBId }
      : { characterAId: characterBId, characterBId: characterAId };
  }

  function pairKey(characterAId, characterBId) {
    const pair = canonicalPair(characterAId, characterBId);
    return `${encodeURIComponent(pair.characterAId)}::${encodeURIComponent(pair.characterBId)}`;
  }

  function parsePairKey(value) {
    const parts = String(value ?? "").split("::");
    if (parts.length !== 2) return null;
    try {
      const pair = canonicalPair(decodeURIComponent(parts[0]), decodeURIComponent(parts[1]));
      return pair.characterAId && pair.characterBId && pair.characterAId !== pair.characterBId ? pair : null;
    } catch {
      return null;
    }
  }

  function selectedRelationship(value, characterAId, characterBId) {
    const key = pairKey(characterAId, characterBId);
    return (Array.isArray(value?.relationships) ? value.relationships : [])
      .find((edge) => pairKey(edge.characterAId, edge.characterBId) === key) ?? null;
  }

  const COLOR_CATEGORY_NAMES = ["positive", "neutral", "negative", "complicated"];
  const reviewString = (value) => typeof value === "string" ? value : "";

  function normalizeReviewChange(change) {
    const common = {
      state: change?.state === "undefined" ? "undefined" : "defined",
      label: reviewString(change?.label),
      colorCategory: reviewString(change?.colorCategory),
      issue: reviewString(change?.issue),
      note: reviewString(change?.note),
    };
    if (change?.kind === "card") {
      return {
        kind: "card",
        aliasA: reviewString(change.aliasA),
        aliasB: reviewString(change.aliasB),
        perspectiveA: reviewString(change.perspectiveA),
        perspectiveB: reviewString(change.perspectiveB),
        ...common,
      };
    }
    if (change?.kind === "persona") return { kind: "persona", alias: reviewString(change.alias), perception: reviewString(change.perception), ...common };
    return null;
  }

  // The server's editable copy of a History answer it rejected; malformed parts are left out.
  function normalizeHistoryReview(value, reason) {
    if (!value || typeof value !== "object" || typeof value.id !== "string" || !value.id) return null;
    const changes = (Array.isArray(value.changes) ? value.changes : []).map(normalizeReviewChange).filter(Boolean);
    return {
      id: value.id,
      reason: reviewString(reason),
      modelResponse: reviewString(value.modelResponse),
      characters: (Array.isArray(value.characters) ? value.characters : [])
        .filter((character) => typeof character?.alias === "string" && typeof character?.name === "string")
        .map(({ alias, name }) => ({ alias, name })),
      persona: typeof value.persona?.name === "string" ? { name: value.persona.name } : null,
      changes,
      initialCount: changes.length,
      saving: null,
      error: "",
      savedAny: false,
      detailsOpen: false,
    };
  }

  function reviewRequestChange(change) {
    const defined = change.state === "defined";
    const prose = (value) => defined ? value.trim() : "";
    const colorCategory = defined && change.colorCategory ? change.colorCategory : null;
    return change.kind === "card"
      ? {
        kind: "card",
        aliasA: change.aliasA,
        aliasB: change.aliasB,
        state: change.state,
        label: prose(change.label),
        perspectiveA: prose(change.perspectiveA),
        perspectiveB: prose(change.perspectiveB),
        colorCategory,
      }
      : { kind: "persona", alias: change.alias, state: change.state, label: prose(change.label), perception: prose(change.perception), colorCategory };
  }

  const countOf = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

  // The views render in the page, so the Engine's controls and their styles work inside them. Every rule names the
  // package's own element or an rt- class, so none reaches the Engine's UI, and the Engine's class rules never match.
  const STYLESHEET = `
    ${TAG_NAME}[view="tracker"] { display: block; min-width: 0; color: var(--foreground, #f5f5f5); container-type: inline-size; }
    ${TAG_NAME}[view="toolbar"] { display: contents; }
    .rt-root, .rt-root * { box-sizing: border-box; }
    /* No card of its own: the host's section shell supplies the background, veil and divider, as for built-in trackers. */
    .rt-root { display: block; min-width: 0; font: inherit; }
    .rt-root .rt-section-body { display: grid; min-width: 0; gap: 0.7rem; padding: clamp(0.45rem, 2.5cqw, 0.8rem); overflow: hidden; }
    .rt-root .rt-section-body[hidden] { display: none; }
    /* Mirrors the Engine's SectionHeader (SectionControls.tsx) and its constrained-width title scale. */
    .rt-root .rt-section-header { position: relative; display: flex; min-height: 1.75rem; align-items: center; gap: 0.25rem; border-bottom: 1px solid color-mix(in oklab, var(--border, #3f3f46) 42%, transparent); padding: 0.125rem 0.25rem; }
    .rt-root .rt-section-toggle { display: flex; flex: 1 1 0%; min-width: 0; align-items: center; align-self: stretch; gap: 0.25rem; margin: 0; padding: 0; border: 0; border-radius: var(--radius-sm, 0.25rem); color: inherit; background: transparent; font: inherit; text-align: left; cursor: pointer; user-select: none; overflow-wrap: normal; transition: background-color .15s cubic-bezier(.4, 0, .2, 1); }
    .rt-root .rt-section-toggle:hover { background: color-mix(in oklab, var(--accent, #27272a) 18%, transparent); }
    .rt-root .rt-section-toggle:focus-visible { outline: none; box-shadow: inset 0 0 0 1px var(--border, #3f3f46); }
    .rt-root .rt-section-chevron, .rt-root .rt-section-icon { display: flex; flex-shrink: 0; align-items: center; justify-content: center; height: 0.875rem; color: var(--tracker-profile-icon, var(--muted-foreground, #a1a1aa)); }
    .rt-root .rt-section-chevron { width: 0.75rem; opacity: .6; }
    .rt-root .rt-section-chevron svg { transition: transform .15s cubic-bezier(.16, 1, .3, 1); }
    .rt-root .rt-section-toggle[aria-expanded="false"] .rt-section-chevron svg { transform: rotate(-90deg); }
    .rt-root .rt-section-icon { width: 0.875rem; opacity: .75; }
    .rt-root .rt-section-title { min-width: 0; flex: 1 1 0%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: color-mix(in oklab, var(--foreground, #f4f4f5) 62%, transparent); font-size: calc(0.625rem * var(--tracker-panel-font-scale, 1)); font-weight: 600; line-height: calc(0.75rem * var(--tracker-panel-font-scale, 1)); letter-spacing: 0.08em; text-transform: uppercase; }
    .rt-root .rt-section-actions { display: flex; min-height: 1.5rem; flex-shrink: 0; align-items: center; gap: 0.125rem; margin-left: 0.125rem; }
    .rt-root .rt-section-actions:empty { display: none; }
    .rt-root .rt-section-spinner { margin: 0.3125rem; color: color-mix(in oklab, var(--muted-foreground, #a1a1aa) 62%, transparent); --rt-spinner-size: 0.75rem; }
    .rt-root h4, .rt-root p, .rt-root fieldset { margin: 0; }
    .rt-root h4 { font-size: 0.84rem; font-weight: 700; line-height: 1.3; }
    .rt-root p { color: var(--muted-foreground, #a3a3a3); font-size: 0.78rem; line-height: 1.4; }
    .rt-root .rt-error { color: color-mix(in srgb, #ef4444 65%, var(--foreground, #f5f5f5)); }
    .rt-root .rt-processing-slot { display: contents; }
    .rt-root .rt-processing-slot:empty { display: none; }
    .rt-root .rt-processing-status { display: flex; align-items: center; gap: 0.5rem; min-width: 0; border: 1px solid color-mix(in srgb, var(--primary, #67e8f9) 45%, transparent); border-radius: 0.55rem; padding: 0.42rem 0.55rem; color: var(--foreground, #f5f5f5); background: color-mix(in srgb, var(--primary, #67e8f9) 10%, transparent); font-size: 0.75rem; font-weight: 650; }
    .rt-root .rt-processing-spinner { color: var(--primary, #67e8f9); --rt-spinner-size: 0.85rem; }
    .rt-root .rt-status-warning { color: color-mix(in srgb, #f59e0b 65%, var(--foreground, #f5f5f5)); }
    .rt-root .rt-loading, .rt-root .rt-empty-web { display: grid; place-items: center; gap: 0.45rem; min-height: 9rem; text-align: center; }
    .rt-root .rt-loading-spinner { color: var(--primary, #67e8f9); --rt-spinner-size: 1.25rem; }
    .rt-root .rt-empty-web span { font-size: 2.25rem; color: var(--muted-foreground, #a3a3a3); opacity: .65; }
    /* The Engine's control draws in the box; the native control or own ring after it shows until it does, or without it. */
    .rt-host-control, .rt-host-box { display: contents; }
    .rt-host-control:has(> .rt-host-box:not(:empty)) > :not(.rt-host-box) { display: none; }
    .rt-host-control.rt-spinner { display: inline-flex; flex: 0 0 auto; }
    .rt-own-spinner { display: block; width: var(--rt-spinner-size, 1rem); height: var(--rt-spinner-size, 1rem); border: 2px solid color-mix(in srgb, currentColor 28%, transparent); border-top-color: currentColor; border-radius: 999px; animation: rt-spin .8s linear infinite; }
    @keyframes rt-spin { to { transform: rotate(360deg); } }
    .rt-root .rt-web-frame { position: relative; min-width: 0; min-height: 14rem; border: 1px solid color-mix(in srgb, var(--border, #64748b) 72%, transparent); border-radius: 0.7rem; overflow: hidden; background: radial-gradient(circle at 50% 48%, color-mix(in srgb, var(--primary, #67e8f9) 7%, transparent), transparent 62%); }
    .rt-root .rt-relationship-web { display: block; width: 100%; min-height: 14rem; max-height: min(31rem, 72vh); aspect-ratio: ${GRAPH_WIDTH} / ${GRAPH_HEIGHT}; overflow: visible; }
    .rt-root .rt-edge-visible { stroke: var(--edge-color); stroke-width: 4; stroke-linecap: round; opacity: .82; vector-effect: non-scaling-stroke; }
    .rt-root .rt-persona-spoke-visible { stroke: var(--edge-color); stroke-width: 3; stroke-dasharray: 7 5; opacity: .88; vector-effect: non-scaling-stroke; }
    .rt-root .rt-persona-arrow path { fill: var(--muted-foreground, #a3a3a3); }
    .rt-root .rt-persona-halo { fill: color-mix(in srgb, var(--primary, #67e8f9) 12%, transparent); stroke: var(--primary, #67e8f9); stroke-width: 2; stroke-dasharray: 5 4; }
    .rt-root .rt-persona-core { fill: color-mix(in srgb, var(--primary, #67e8f9) 32%, var(--background, #111827)); stroke: var(--primary, #67e8f9); stroke-width: 3; }
    .rt-root .rt-edge-hit { stroke: transparent; stroke-width: 18; stroke-linecap: round; pointer-events: stroke; cursor: pointer; vector-effect: non-scaling-stroke; }
    .rt-root .rt-edge:focus-within .rt-edge-visible, .rt-root .rt-edge:hover .rt-edge-visible, .rt-root .rt-edge.rt-line-label-active .rt-edge-visible, .rt-root .rt-edge.rt-line-selected .rt-edge-visible { opacity: 1; stroke-width: 6; }
    .rt-root .rt-persona-spoke:focus-within .rt-persona-spoke-visible, .rt-root .rt-persona-spoke:hover .rt-persona-spoke-visible, .rt-root .rt-persona-spoke.rt-line-label-active .rt-persona-spoke-visible, .rt-root .rt-persona-spoke.rt-line-selected .rt-persona-spoke-visible { opacity: 1; stroke-width: 5; }
    /* The wide hit line doubles as the selected line's halo. */
    .rt-root .rt-line-selected .rt-edge-hit { stroke: color-mix(in srgb, var(--edge-color) 30%, transparent); }
    .rt-root .rt-edge-label { fill: var(--foreground, #fff); stroke: color-mix(in srgb, var(--background, #111827) 92%, transparent); stroke-width: 5px; paint-order: stroke; stroke-linejoin: round; font-size: 14px; font-weight: 700; opacity: 0; pointer-events: none; transition: opacity .12s ease; }
    .rt-root .rt-edge:focus-within .rt-edge-label, .rt-root .rt-edge:hover .rt-edge-label, .rt-root .rt-edge.rt-line-label-active .rt-edge-label, .rt-root .rt-persona-spoke:focus-within .rt-edge-label, .rt-root .rt-persona-spoke:hover .rt-edge-label, .rt-root .rt-persona-spoke.rt-line-label-active .rt-edge-label, .rt-root .rt-line-selected .rt-edge-label { opacity: 1; }
    .rt-root .rt-portrait-fallback { fill: color-mix(in srgb, var(--primary, #67e8f9) 22%, var(--background, #111827)); }
    .rt-root .rt-portrait-initials { fill: var(--foreground, #fff); font-size: 19px; font-weight: 750; }
    .rt-root .rt-portrait-outline { fill: none; stroke: color-mix(in srgb, var(--primary, #67e8f9) 70%, var(--border, #64748b)); stroke-width: 3; vector-effect: non-scaling-stroke; }
    .rt-root .rt-character-name { fill: var(--foreground, #fff); stroke: color-mix(in srgb, var(--background, #111827) 92%, transparent); stroke-width: 4px; paint-order: stroke; stroke-linejoin: round; font-size: 14px; font-weight: 700; }
    .rt-root .rt-dense-web .rt-character-name { font-size: 11px; }
    .rt-root .rt-dense-web .rt-portrait-initials { font-size: 15px; }
    .rt-root .rt-web-note { position: absolute; inset-inline: 0; bottom: 0.4rem; text-align: center; pointer-events: none; }
    .rt-root .rt-history-update, .rt-root .rt-editor, .rt-root .rt-settings { border-top: 1px solid var(--border, rgba(127,127,127,.35)); padding-top: 0.6rem; }
    .rt-root .rt-history-update, .rt-root .rt-editor { display: grid; gap: 0.55rem; }
    .rt-root .rt-history-form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(8rem, auto); align-items: end; gap: 0.5rem; }
    .rt-root .rt-history-form label { display: grid; gap: 0.3rem; }
    .rt-root .rt-history-form input { width: 6rem; }
    .rt-root .rt-history-success { color: color-mix(in srgb, #10b981 65%, var(--foreground, #f5f5f5)); }
    .rt-root .rt-history-review { display: grid; gap: 0.55rem; }
    .rt-root .rt-review-change { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.5rem; margin: 0; border: 1px solid color-mix(in srgb, var(--border, #64748b) 72%, transparent); border-radius: 0.55rem; padding: 0.55rem; }
    .rt-root .rt-review-change.rt-needs-fix { border-color: color-mix(in srgb, #ef4444 60%, var(--border, #64748b)); }
    .rt-root .rt-review-change legend { padding: 0 0.25rem; color: var(--foreground, #f5f5f5); font-size: 0.78rem; font-weight: 650; }
    .rt-root .rt-review-change label { display: grid; align-content: start; gap: 0.3rem; }
    .rt-root .rt-review-note { color: color-mix(in srgb, #f59e0b 65%, var(--foreground, #f5f5f5)); }
    /* Hidden, not display:none, so the empty status region stays in the accessibility tree and its note is announced. */
    .rt-root [data-unsaved-notice]:empty { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .rt-root .rt-review-change .rt-editor-actions { justify-content: flex-end; }
    .rt-root .rt-review-change .rt-editor-actions button { flex: 0 0 auto; padding: 0.3rem 0.55rem; font-size: 0.75rem; }
    .rt-root .rt-review-details pre { max-height: 14rem; margin: 0.4rem 0 0; padding: 0.45rem; overflow: auto; border-radius: 0.45rem; background: color-mix(in srgb, var(--border, #64748b) 18%, transparent); font-size: 0.72rem; white-space: pre-wrap; overflow-wrap: anywhere; }
    .rt-root .rt-section-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; }
    .rt-root .rt-lock-status, .rt-root .rt-automatic-status { border-radius: 999px; padding: 0.16rem 0.45rem; font-size: 0.68rem; font-weight: 700; }
    .rt-root .rt-lock-status { color: color-mix(in srgb, #f59e0b 65%, var(--foreground, #f5f5f5)); background: rgba(245, 158, 11, .16); }
    .rt-root .rt-automatic-status { color: color-mix(in srgb, #10b981 65%, var(--foreground, #f5f5f5)); background: rgba(16, 185, 129, .14); }
    .rt-root .rt-editor fieldset { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.55rem; padding: 0; border: 0; }
    .rt-root .rt-wide-field { grid-column: 1 / -1; }
    .rt-root .rt-editor label { display: grid; align-content: start; gap: 0.3rem; }
    .rt-root .rt-editor .rt-lock-choice { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: flex-start; justify-content: flex-start; }
    .rt-root .rt-lock-choice input { flex: 0 0 auto; margin-top: 0.15em; }
    .rt-root .rt-editor-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; }
    .rt-root .rt-editor-actions button { flex: 1 1 9rem; }
    .rt-root .rt-secondary { color: var(--muted-foreground, #a3a3a3); }
    .rt-root summary { cursor: pointer; color: var(--muted-foreground, #a3a3a3); font-size: 0.78rem; font-weight: 650; }
    .rt-root .rt-panel-help { border-bottom: 1px solid var(--border, rgba(127,127,127,.35)); padding-bottom: 0.55rem; }
    .rt-root .rt-panel-help p { padding-top: 0.4rem; }
    .rt-root .rt-settings-body { display: grid; gap: 0.6rem; padding-top: 0.65rem; }
    .rt-root .rt-settings fieldset { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.4rem; padding: 0; border: 0; }
    .rt-root legend { grid-column: 1 / -1; margin-bottom: 0.3rem; font-size: 0.75rem; color: var(--muted-foreground, #a3a3a3); }
    /* Checkboxes keep their own look: the Engine's Checkbox, or the browser's. */
    .rt-root button, .rt-root input:where(:not([type="checkbox"])), .rt-root select, .rt-root textarea { min-width: 0; border: 1px solid var(--border, rgba(127,127,127,.4)); border-radius: 0.45rem; color: inherit; background: var(--background, rgba(127,127,127,.08)); font: inherit; }
    .rt-root button { padding: 0.45rem 0.55rem; cursor: pointer; overflow-wrap: anywhere; }
    .rt-root button[aria-pressed="true"] { border-color: var(--primary, #67e8f9); background: color-mix(in srgb, var(--primary, #67e8f9) 18%, transparent); }
    .rt-root button:disabled, .rt-root input:disabled, .rt-root select:disabled, .rt-root textarea:disabled { cursor: default; opacity: 0.55; }
    .rt-root label { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; font-size: 0.78rem; }
    .rt-root input:where(:not([type="checkbox"])), .rt-root select, .rt-root textarea { width: 100%; padding: 0.38rem 0.45rem; }
    /* The Engine's Select field, in the look the native select had. */
    .rt-root .rt-select { width: 100%; padding: 0.38rem 0.45rem; overflow-wrap: normal; }
    .rt-root .rt-settings input { width: 4.5rem; }
    .rt-root textarea { resize: vertical; line-height: 1.35; }
    @container (max-width: 320px) {
      .rt-root .rt-section-body { padding: 0.45rem; }
      .rt-root .rt-history-form, .rt-root .rt-editor fieldset, .rt-root .rt-settings fieldset { grid-template-columns: 1fr; }
      .rt-root .rt-editor label, .rt-root .rt-wide-field { grid-column: 1; }
      .rt-root .rt-review-change { grid-template-columns: 1fr; }
      .rt-root .rt-relationship-web { min-height: 12rem; }
      .rt-root .rt-edge-label, .rt-root .rt-character-name { font-size: 13px; }
    }
    /* The phone sheet on Engines without the Modal. */
    .rt-mobile-dialog { box-sizing: border-box; width: min(40rem, calc(100vw - 1rem)); max-height: calc(100dvh - 1rem); margin: auto auto 0.5rem; padding: 0; border: 1px solid var(--border, #52525b); border-radius: 1rem; background: var(--card, #27272a); color: var(--foreground, #f5f5f5); font: inherit; }
    .rt-mobile-dialog::backdrop { background: rgb(15 12 24 / 65%); }
    .rt-mobile-header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.75rem 1rem; border-bottom: 1px solid var(--border, #52525b); }
    .rt-mobile-title { margin: 0; font-size: 1rem; font-weight: 700; }
    .rt-mobile-close { min-width: 44px; min-height: 44px; border: 0; border-radius: 0.5rem; background: var(--muted, #3f3f46); color: inherit; font: inherit; }
    .rt-mobile-body { max-height: calc(100dvh - 6rem); overflow: auto; overscroll-behavior: contain; }
    .rt-modal-body .rt-root .rt-section-body { padding: 0; }
    .rt-toolbar-button { display: inline-flex; align-items: center; justify-content: center; min-width: 2rem; min-height: 2rem; padding: 0.4rem; border: 0; border-radius: 0.5rem; color: inherit; background: transparent; font: inherit; opacity: 0.7; }
    @media (prefers-reduced-motion: reduce) { .rt-own-spinner { animation: none; } .rt-root .rt-edge-label, .rt-root .rt-section-toggle, .rt-root .rt-section-chevron svg { transition: none; } }
  `;

  function ensureStyles() {
    const existing = document.getElementById(STYLE_ID);
    if (existing?.textContent === STYLESHEET) return;
    const style = existing ?? document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLESHEET;
    if (!existing) document.head.append(style);
  }

  // A host control's React root lives in this element's first child. It unmounts when a render drops the element
  // from the page, and renders again if the element comes back. A spinner gives its size in data-spinner; a select
  // or checkbox gets rtControl from hostControl().
  class HostControlElement extends HTMLElement {
    connectedCallback() {
      this.rtRender();
    }

    disconnectedCallback() {
      this.rtUnmount?.();
      this.rtUnmount = null;
    }

    rtRender() {
      if (!this.isConnected || !this.firstElementChild) return;
      const [name, props] = this.rtControl?.() ?? ["Spinner", { size: this.dataset.spinner }];
      this.rtUnmount = mountHostControl(this.firstElementChild, name, props);
    }
  }

  // The Engine's loading ring (Engine 2.5.3 and later), with the package's own ring before it draws or without it.
  const spinnerHtml = (className, size, title = "") => `<${TRACKER_CONTROL_TAG} class="rt-host-control rt-spinner ${className}" data-spinner="${size}" aria-hidden="true"${title ? ` title="${escapeHtml(title)}"` : ""}><span class="rt-host-box"></span><span class="rt-own-spinner"></span></${TRACKER_CONTROL_TAG}>`;

  // The text of the <label> around a control: it names the Engine's Select and titles its picker.
  const labelText = (control) => Array.from(control.closest("label")?.childNodes ?? [])
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent.trim())
    .filter(Boolean)
    .join(" ");

  // Shows the Engine's Select or Checkbox (Engine 2.5.3 and later) in place of a rendered native one. The native
  // control stays after it, hidden once the Engine's has drawn, and keeps the value, so the code that reads it,
  // submits it and listens for its events works as before. Without the Engine's component the native one stays.
  function hostControl(native) {
    const checkbox = native.type === "checkbox";
    const label = checkbox ? "" : labelText(native);
    const holder = document.createElement(TRACKER_CONTROL_TAG);
    holder.className = "rt-host-control";
    const box = document.createElement("span");
    box.className = "rt-host-box";
    holder.append(box);
    const pick = (next) => {
      native[checkbox ? "checked" : "value"] = next;
      holder.rtRender();
      // As a native pick does: the editors mark unsaved changes on input, and choices act on change.
      native.dispatchEvent(new Event("input", { bubbles: true }));
      native.dispatchEvent(new Event("change", { bubbles: true }));
    };
    holder.rtControl = () => {
      if (checkbox) {
        return ["Checkbox", { checked: native.checked, disabled: native.disabled, onChange: (event) => pick(event.target.checked) }];
      }
      const options = Array.from(native.options);
      // A disabled empty option is the "Choose…" prompt, shown as the field's placeholder.
      const prompt = options.find((option) => option.disabled && option.value === "");
      return ["Select", {
        label,
        className: "rt-select",
        value: native.value || null,
        placeholder: prompt?.textContent.trim(),
        disabled: native.disabled,
        options: options.filter((option) => option !== prompt).map((option) => ({
          value: option.value,
          label: option.textContent.trim(),
          ...(option.disabled ? { disabledReason: option.dataset.disabledReason } : {}),
        })),
        onChange: pick,
      }];
    };
    if (!mountHostControl(box, ...holder.rtControl())) return;
    native.replaceWith(holder);
    holder.append(native);
    // The State choice turns the color field on and off.
    new MutationObserver(() => holder.rtRender()).observe(native, { attributes: true, attributeFilter: ["disabled"] });
  }

  class RelationshipTrackerElement extends HTMLElement {
    static get observedAttributes() {
      return ["view"];
    }

    constructor() {
      super();
      // Ids inside the view are per element, since the Tracker Panel and the phone sheet can show it at once.
      this._uid = `rt-${++nextInstanceId}`;
      this._props = null;
      this._panel = { chatId: null, status: "idle", value: null, portraits: {}, error: "" };
      this._processing = this.emptyProcessingStatus(null);
      this._history = this.emptyHistoryState(null);
      this._editorPairKey = null;
      this._editorPersonaCharacterId = null;
      this._activeLineLabel = null;
      this._selectedLineKey = null;
      this._pendingLineSwitch = null;
      this._pendingRefresh = false;
      this._settingsOpen = null;
      this._helpOpen = false;
      this._requestToken = 0;
      this._historyRequestToken = 0;
      this._statusGeneration = 0;
      this._statusTimer = null;
      this._mobileSheet = null;
      this.onCapabilityProps = () => {
        // Only the chat ID affects the tracker view. Rebuilding it when the keyboard opens
        // would detach the focused field and discard any draft.
        if (this.getAttribute("view") === "tracker" && this._panel.chatId === this.currentChatId()) return;
        this.syncProps();
      };
    }

    set capabilityProps(value) {
      this._props = value;
      if (this.isConnected) this.onCapabilityProps();
    }

    get capabilityProps() {
      return this._props;
    }

    connectedCallback() {
      this.addEventListener("marinara-capability-props", this.onCapabilityProps);
      this.syncProps();
    }

    disconnectedCallback() {
      this.closeMobileTracker(false);
      this.removeEventListener("marinara-capability-props", this.onCapabilityProps);
      this._requestToken += 1;
      this._historyRequestToken += 1;
      this.stopStatusPolling();
    }

    attributeChangedCallback() {
      if (this.isConnected) this.syncProps();
    }

    currentChatId() {
      return typeof this._props?.chatId === "string" && this._props.chatId ? this._props.chatId : null;
    }

    syncProps() {
      const chatId = this.currentChatId();
      if (this._panel.chatId !== chatId) {
        this.closeMobileTracker(false);
        this._panel = { chatId, status: chatId ? "loading" : "idle", value: null, portraits: {}, error: "" };
        this._historyRequestToken += 1;
        this._history = this.emptyHistoryState(chatId);
        this._activeLineLabel = null;
        this._selectedLineKey = null;
        this._pendingLineSwitch = null;
        this._pendingRefresh = false;
        this._settingsOpen = null;
        this._editorPairKey = null;
        this._editorPersonaCharacterId = null;
        if (chatId) void this.loadPanel(chatId);
      }
      this.syncStatusPolling(chatId);
      this.render();
    }

    emptyProcessingStatus(chatId) {
      return {
        chatId,
        initialized: false,
        processing: false,
        source: null,
        startedAt: null,
        expiresAt: null,
        completedRevision: 0,
        error: "",
      };
    }

    emptyHistoryState(chatId) {
      return {
        chatId,
        messageCount: DEFAULT_HISTORY_MESSAGES,
        status: "idle",
        error: "",
        result: null,
        review: null,
      };
    }

    stopStatusPolling({ reset = true } = {}) {
      this._statusGeneration += 1;
      if (this._statusTimer !== null) clearTimeout(this._statusTimer);
      this._statusTimer = null;
      if (reset) this._processing = this.emptyProcessingStatus(null);
    }

    syncStatusPolling(chatId) {
      const shouldPoll = this.isConnected && this.getAttribute("view") === "tracker" && Boolean(chatId);
      if (!shouldPoll) {
        if (this._statusTimer !== null || this._processing.chatId !== null) this.stopStatusPolling();
        return;
      }
      if (this._processing.chatId === chatId) return;
      this.stopStatusPolling({ reset: false });
      this._processing = this.emptyProcessingStatus(chatId);
      const generation = this._statusGeneration;
      void this.pollProcessingStatus(chatId, generation);
    }

    scheduleStatusPoll(chatId, generation, delay) {
      if (!this.isConnected || this.getAttribute("view") !== "tracker" ||
          chatId !== this.currentChatId() || generation !== this._statusGeneration) return;
      this._statusTimer = setTimeout(() => {
        this._statusTimer = null;
        void this.pollProcessingStatus(chatId, generation);
      }, delay);
    }

    async pollProcessingStatus(chatId, generation = this._statusGeneration) {
      let delay = IDLE_STATUS_POLL_MS;
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/status`);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(responseError(response, body, "Processing status read failed"));
        if (generation !== this._statusGeneration || chatId !== this.currentChatId()) return;
        const previous = this._processing.chatId === chatId ? this._processing : this.emptyProcessingStatus(chatId);
        const completedRevision = Number.isInteger(body?.completedRevision) && body.completedRevision >= 0
          ? body.completedRevision
          : previous.completedRevision;
        if (completedRevision > previous.completedRevision) this._pendingRefresh = true;
        const processing = body?.processing === true;
        this._processing = {
          chatId,
          initialized: true,
          processing,
          source: processing && (body?.source === "automatic" || body?.source === "history") ? body.source : null,
          startedAt: processing && typeof body?.startedAt === "string" ? body.startedAt : null,
          expiresAt: processing && typeof body?.expiresAt === "string" ? body.expiresAt : null,
          completedRevision,
          error: "",
        };
        delay = processing ? ACTIVE_STATUS_POLL_MS : IDLE_STATUS_POLL_MS;
        this.updateProcessingStatusView();
        // Defer (not drop) the refresh while saving or editing, so a re-render never wipes unsaved input.
        if (this._pendingRefresh && this._panel.status !== "saving" && !this.isEditing()) {
          this._pendingRefresh = false;
          await this.loadPanel(chatId, { fromPoll: true });
        }
      } catch {
        if (generation !== this._statusGeneration || chatId !== this.currentChatId()) return;
        const previous = this._processing.chatId === chatId ? this._processing : this.emptyProcessingStatus(chatId);
        const expiresAt = Date.parse(previous.expiresAt ?? "");
        const expired = previous.processing && Number.isFinite(expiresAt) && expiresAt <= Date.now();
        this._processing = {
          ...previous,
          processing: expired ? false : previous.processing,
          source: expired ? null : previous.source,
          startedAt: expired ? null : previous.startedAt,
          expiresAt: expired ? null : previous.expiresAt,
          error: "Processing status unavailable; retrying.",
        };
        this.updateProcessingStatusView();
      } finally {
        this.scheduleStatusPoll(chatId, generation, delay);
      }
    }

    isEditing() {
      // Unsaved changes count too: selecting a line in the web moves focus out of the editor.
      if (this.querySelector("form[data-unsaved]")) return true;
      // An open Engine picker has focus outside the view; a render would close it under the user.
      if (this.querySelector('[role="combobox"][aria-expanded="true"]')) return true;
      const active = document.activeElement;
      return this.contains(active) && active.matches('input, textarea, select, [role="combobox"]');
    }

    setActiveLineLabel(key) {
      this._activeLineLabel = key;
      for (const group of this.querySelectorAll("[data-line-group]")) {
        group.classList.toggle("rt-line-label-active", group.dataset.lineGroup === key);
      }
    }

    // The selected line stays marked while its editor still shows it.
    markSelectedLine() {
      for (const line of this.querySelectorAll("[data-line-key]")) {
        const open = line.dataset.selectPair
          ? line.dataset.selectPair === this._editorPairKey
          : line.dataset.selectPersona === this._editorPersonaCharacterId;
        const selected = open && line.dataset.lineKey === this._selectedLineKey;
        line.setAttribute("aria-pressed", String(selected));
        line.closest("[data-line-group]")?.classList.toggle("rt-line-selected", selected);
      }
    }

    // Opens a line from the web in its editor. Unsaved changes in either editor are kept until the same line is selected again.
    selectLine(line) {
      const key = line.dataset.lineKey;
      const pair = line.dataset.selectPair;
      const target = pair ?? line.dataset.selectPersona;
      const switching = target !== (pair ? this._editorPairKey : this._editorPersonaCharacterId);
      // The render below redraws both editors, so a draft in either one blocks the switch.
      const notices = this.querySelectorAll("form[data-unsaved] [data-unsaved-notice]");
      if (switching && notices.length && this._pendingLineSwitch !== key) {
        this._pendingLineSwitch = key;
        for (const notice of notices) notice.textContent = uiText("ui.relationshipTracker.web.unsavedSwitch");
        // The note sits below the web; on a phone it would be off screen and the tap would look ignored.
        notices[0].scrollIntoView?.({ block: "nearest" });
        return;
      }
      this._selectedLineKey = key;
      if (!switching) {
        this.markSelectedLine(); // In place, so nothing typed is lost.
        return;
      }
      if (pair) this._editorPairKey = pair;
      else this._editorPersonaCharacterId = target;
      this.render();
      // The render replaced the web, so put focus back on the line.
      for (const next of this.querySelectorAll("[data-line-key]")) {
        if (next.dataset.lineKey === key) next.focus();
      }
    }

    // Collapse in place: a full render() would wipe unsaved editor input.
    setSectionCollapsed(collapsed) {
      rememberSectionCollapsed(collapsed);
      const toggle = this.querySelector("[data-section-toggle]");
      toggle?.setAttribute("aria-expanded", String(!collapsed));
      toggle?.setAttribute("title", `${collapsed ? "Expand" : "Collapse"} ${SECTION_TITLE}`);
      const body = this.querySelector("[data-section-body]");
      if (body) body.hidden = collapsed;
    }

    // The desktop Trackers window wraps each tracker in a drawer that already shows its title and
    // collapse arrow, as it does for built-in trackers; only the Tracker Panel needs this header.
    hostProvidesHeader() {
      return Boolean(this.closest?.(".mari-drawer__body, [data-relationship-sheet-body]"));
    }

    async loadPortrait(characterId) {
      try {
        const response = await apiFetch(`/api/characters/${encodeURIComponent(characterId)}`);
        if (!response.ok) return null;
        const body = await response.json().catch(() => ({}));
        return typeof body?.avatarPath === "string" && body.avatarPath.trim() ? body.avatarPath : null;
      } catch {
        return null;
      }
    }

    async loadPanel(chatId, { fromPoll = false } = {}) {
      const token = ++this._requestToken;
      let panel;
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/panel`);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(responseError(response, body, "Relationship web read failed"));
        const characters = Array.isArray(body?.characters) ? body.characters : [];
        const portraits = Object.fromEntries(await Promise.all(characters.map(async (character) => [
          character.characterId,
          await this.loadPortrait(character.characterId),
        ])));
        panel = { chatId, status: "ready", value: body, portraits, error: "" };
      } catch (error) {
        panel = {
          chatId,
          status: "error",
          value: null,
          portraits: {},
          error: error instanceof Error ? error.message : String(error),
        };
      }
      if (token !== this._requestToken || chatId !== this.currentChatId()) return;
      // Editing may have started while the panel or its portraits were loading.
      if (fromPoll && this.isEditing()) {
        this._pendingRefresh = true;
        return;
      }
      this._panel = panel;
      this.render();
    }

    async saveSettings(injectionMode, presenceLookbackMessages) {
      const chatId = this.currentChatId();
      if (!chatId || this._panel.status === "saving" || this._history.status === "updating") return;
      const token = ++this._requestToken;
      this._panel = { ...this._panel, status: "saving", error: "" };
      this.render();
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/settings`, {
          method: "PATCH",
          body: { injectionMode, presenceLookbackMessages },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(responseError(response, body, "Settings update failed"));
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = {
          ...this._panel,
          status: "ready",
          value: {
            ...this._panel.value,
            configured: true,
            settings: {
              injectionMode: body.injectionMode,
              presenceLookbackMessages: body.presenceLookbackMessages,
            },
          },
          error: "",
        };
      } catch (error) {
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        // Keep the web visible and show the error inline, like the other actions.
        this._panel = { ...this._panel, status: "ready", error: error instanceof Error ? error.message : String(error) };
      }
      this.render();
    }

    async postRelationshipAction(path, body, failureLabel) {
      const chatId = this.currentChatId();
      if (!chatId || this._panel.status === "saving" || this._history.status === "updating") return;
      const token = ++this._requestToken;
      this._panel = { ...this._panel, status: "saving", error: "" };
      this.render();
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/${path}`, {
          method: "POST",
          body,
        });
        const responseBody = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(responseError(response, responseBody, failureLabel));
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = { ...this._panel, status: "ready", value: responseBody, error: "" };
      } catch (error) {
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = {
          ...this._panel,
          status: "ready",
          error: error instanceof Error ? error.message : String(error),
        };
      }
      this.render();
    }

    async saveManualRelationship(relationship) {
      return this.postRelationshipAction("relationships/manual", relationship, "Manual relationship update failed");
    }

    async resumeAutomaticRelationship(pair) {
      return this.postRelationshipAction("relationships/resume", pair, "Resume automatic updates failed");
    }

    async saveManualPersonaPerception(perception) {
      return this.postRelationshipAction("persona/manual", perception, "Manual persona perception update failed");
    }

    async resumeAutomaticPersonaPerception(identity) {
      return this.postRelationshipAction("persona/resume", identity, "Resume automatic persona perception failed");
    }

    async setPersonaVisibility(showPersona) {
      const chatId = this.currentChatId();
      if (!chatId || this._panel.status === "saving" || this._history.status === "updating") return;
      const token = ++this._requestToken;
      this._panel = { ...this._panel, status: "saving", error: "" };
      this.render();
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/persona/visibility`, {
          method: "PATCH",
          body: { showPersona },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(responseError(response, body, "Persona visibility update failed"));
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = { ...this._panel, status: "ready", value: body, error: "" };
      } catch (error) {
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = { ...this._panel, status: "ready", error: error instanceof Error ? error.message : String(error) };
      }
      this.render();
    }

    async updateFromHistory(messageCount) {
      const chatId = this.currentChatId();
      if (!chatId || this._panel.status === "saving" || this._history.status === "updating") return;
      if (!Number.isInteger(messageCount) || messageCount < MIN_HISTORY_MESSAGES || messageCount > MAX_HISTORY_MESSAGES) {
        this._history = {
          ...this._history,
          chatId,
          status: "error",
          error: `Choose an integer from ${MIN_HISTORY_MESSAGES} through ${MAX_HISTORY_MESSAGES}.`,
          result: null,
          review: null,
        };
        this.render();
        return;
      }
      const token = ++this._historyRequestToken;
      this._history = { chatId, messageCount, status: "updating", error: "", result: null, review: null };
      this.render();
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/history-update`, {
          method: "POST",
          body: { messageCount },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw Object.assign(new Error(responseError(response, body, "History update failed")), {
            review: normalizeHistoryReview(body?.review, body?.error),
          });
        }
        if (token !== this._historyRequestToken || chatId !== this.currentChatId()) return;
        this._history = { chatId, messageCount, status: "success", error: "", result: body, review: null };
        await this.loadPanel(chatId);
      } catch (error) {
        if (token !== this._historyRequestToken || chatId !== this.currentChatId()) return;
        this._history = {
          chatId,
          messageCount,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
          result: null,
          review: error?.review ?? null,
        };
        this.render();
      }
    }

    // Saves one kind of reviewed change; the server checks it against the rejected run's messages and state.
    async saveReviewedChanges(kind) {
      const chatId = this.currentChatId();
      const review = this._history.review;
      if (!chatId || !review || review.saving || this._history.chatId !== chatId ||
          this._panel.status === "saving" || this._history.status === "updating") return;
      const sent = review.changes.filter((change) => change.kind === kind);
      if (sent.length === 0) return;
      const token = ++this._historyRequestToken;
      this._history = { ...this._history, review: { ...review, saving: kind, error: "" } };
      this.render();
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/history-update/review`, {
          method: "POST",
          body: { reviewId: review.id, changes: sent.map(reviewRequestChange) },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw Object.assign(new Error(responseError(response, body, "Saving the reviewed changes failed")), {
            code: typeof body?.code === "string" ? body.code : "",
            review: normalizeHistoryReview(body?.review, body?.error),
          });
        }
        if (token !== this._historyRequestToken || chatId !== this.currentChatId()) return;
        const remaining = review.changes.filter((change) => change.kind !== kind);
        this._history = {
          ...this._history,
          status: "success",
          error: "",
          result: body,
          review: remaining.length > 0 ? { ...review, changes: remaining, saving: null, error: "", savedAny: true } : null,
        };
        await this.loadPanel(chatId);
      } catch (error) {
        if (token !== this._historyRequestToken || chatId !== this.currentChatId()) return;
        const message = error instanceof Error ? error.message : String(error);
        if (error?.review) {
          // Show the server's check of what was sent in place, keeping the notes and the other kind's changes.
          let position = 0;
          const changes = review.changes.map((change) => {
            if (change.kind !== kind) return change;
            const checked = error.review.changes[position++];
            return checked ? { ...checked, note: change.note } : change;
          });
          this._history = { ...this._history, review: { ...review, changes, saving: null, error: message } };
        } else if (["history_review_expired", "history_review_stale", "history_state_changed"].includes(error?.code)) {
          this._history = { ...this._history, status: "error", error: message, result: null, review: null };
        } else {
          this._history = { ...this._history, review: { ...review, saving: null, error: message } };
        }
        this.render();
      }
    }

    // Edits are kept on the review itself so a re-render never loses them.
    updateReviewChange(index, field, value, rerender) {
      const review = this._history.review;
      const change = review?.changes?.[index];
      if (!change || review.saving || !Object.hasOwn(change, field) || field === "kind" || field === "issue" || field === "note") return;
      change[field] = value;
      change.issue = "";
      if (rerender) this.render();
    }

    removeReviewChange(index) {
      const review = this._history.review;
      if (!review || review.saving) return;
      review.changes = review.changes.filter((_, position) => position !== index);
      this.render();
    }

    dismissReview() {
      if (!this._history.review || this._history.review.saving) return;
      this._history = {
        ...this._history,
        review: null,
        ...(this._history.status === "error" ? { status: "idle", error: "" } : {}),
      };
      this.render();
    }

    bindControls() {
      const settings = this._panel.value?.settings;
      const lookback = Number.isInteger(settings?.presenceLookbackMessages)
        ? settings.presenceLookbackMessages
        : DEFAULT_LOOKBACK;
      for (const button of this.querySelectorAll("[data-mode]")) {
        button.addEventListener("click", () => void this.saveSettings(button.dataset.mode, lookback));
      }
      const input = this.querySelector("[data-lookback]");
      input?.addEventListener("change", () => {
        const next = Number.parseInt(input.value, 10);
        if (settings?.injectionMode && Number.isInteger(next) && next > 0) {
          void this.saveSettings(settings.injectionMode, next);
        } else {
          this.render();
        }
      });
      const characterASelect = this.querySelector("[data-editor-character-a]");
      const characterBSelect = this.querySelector("[data-editor-character-b]");
      const selectPair = () => {
        const characterAId = characterASelect?.value;
        const characterBId = characterBSelect?.value;
        if (!characterAId || !characterBId || characterAId === characterBId) return;
        this._editorPairKey = pairKey(characterAId, characterBId);
        this.render();
      };
      characterASelect?.addEventListener("change", selectPair);
      characterBSelect?.addEventListener("change", selectPair);
      const stateSelect = this.querySelector("[data-editor-state]");
      stateSelect?.addEventListener("change", () => {
        const defined = stateSelect.value === "defined";
        for (const control of this.querySelectorAll("[data-defined-field]")) {
          control.disabled = !defined;
        }
        for (const control of this.querySelectorAll("[data-editor-label], [data-editor-description]")) {
          control.required = defined;
        }
      });
      const editorForm = this.querySelector("[data-relationship-editor]");
      editorForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        const pair = parsePairKey(this._editorPairKey);
        if (!pair) return;
        const state = stateSelect?.value === "defined" ? "defined" : "undefined";
        const label = this.querySelector("[data-editor-label]")?.value?.trim() ?? "";
        const description = this.querySelector("[data-editor-description]")?.value?.trim() ?? "";
        const category = this.querySelector("[data-editor-category]")?.value ?? "neutral";
        void this.saveManualRelationship({
          ...pair,
          state,
          label: state === "defined" ? label : "",
          description: state === "defined" ? description : "",
          colorCategory: state === "defined" ? category : null,
          manuallyLocked: this.querySelector("[data-editor-lock]")?.checked === true,
        });
      });
      const resume = this.querySelector("[data-resume-automatic]");
      resume?.addEventListener("click", () => {
        const pair = parsePairKey(this._editorPairKey);
        if (pair) void this.resumeAutomaticRelationship(pair);
      });
      this.querySelector("[data-persona-visibility]")?.addEventListener("click", () => {
        void this.setPersonaVisibility(this._panel.value?.showPersona !== true);
      });
      const personaCharacter = this.querySelector("[data-persona-character]");
      personaCharacter?.addEventListener("change", () => {
        this._editorPersonaCharacterId = personaCharacter.value;
        this.render();
      });
      const personaState = this.querySelector("[data-persona-state]");
      personaState?.addEventListener("change", () => {
        const defined = personaState.value === "defined";
        for (const control of this.querySelectorAll("[data-persona-defined-field]")) control.disabled = !defined;
        for (const control of this.querySelectorAll("[data-persona-label], [data-persona-description]")) {
          control.required = defined;
        }
      });
      this.querySelector("[data-persona-editor]")?.addEventListener("submit", (event) => {
        event.preventDefault();
        const persona = this._panel.value?.persona;
        const characterId = personaCharacter?.value;
        if (!persona?.id || !characterId) return;
        const state = personaState?.value === "defined" ? "defined" : "undefined";
        void this.saveManualPersonaPerception({
          characterId,
          personaId: persona.id,
          state,
          label: state === "defined" ? this.querySelector("[data-persona-label]")?.value?.trim() ?? "" : "",
          description: state === "defined" ? this.querySelector("[data-persona-description]")?.value?.trim() ?? "" : "",
          colorCategory: state === "defined" ? this.querySelector("[data-persona-category]")?.value ?? "neutral" : null,
          manuallyLocked: this.querySelector("[data-persona-lock]")?.checked === true,
        });
      });
      this.querySelector("[data-persona-resume]")?.addEventListener("click", () => {
        const persona = this._panel.value?.persona;
        const characterId = personaCharacter?.value;
        if (persona?.id && characterId) void this.resumeAutomaticPersonaPerception({ characterId, personaId: persona.id });
      });
      const historyForm = this.querySelector("[data-history-update]");
      const historyCount = this.querySelector("[data-history-count]");
      historyForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        const messageCount = Number(historyCount?.value ?? "");
        void this.updateFromHistory(messageCount);
      });
      historyCount?.addEventListener("change", () => {
        const messageCount = Number(historyCount.value);
        if (Number.isInteger(messageCount) && messageCount >= MIN_HISTORY_MESSAGES && messageCount <= MAX_HISTORY_MESSAGES) {
          this._history.messageCount = messageCount;
        }
      });
      for (const row of this.querySelectorAll("[data-review-change]")) {
        const index = Number(row.dataset.reviewChange);
        for (const control of row.querySelectorAll("[data-review-field]")) {
          // Choices change the row's wording and fields, so they re-render; typing only updates the draft.
          const choice = control.tagName === "SELECT";
          control.addEventListener(choice ? "change" : "input", () => {
            this.updateReviewChange(index, control.dataset.reviewField, control.value, choice);
          });
        }
        row.querySelector("[data-review-remove]")?.addEventListener("click", () => this.removeReviewChange(index));
      }
      for (const button of this.querySelectorAll("[data-review-save]")) {
        button.addEventListener("click", () => void this.saveReviewedChanges(button.dataset.reviewSave));
      }
      this.querySelector("[data-review-dismiss]")?.addEventListener("click", () => this.dismissReview());
      const reviewDetails = this.querySelector("[data-review-details]");
      reviewDetails?.addEventListener("toggle", () => {
        if (this._history.review) this._history.review.detailsOpen = reviewDetails.open;
      });
      for (const hitTarget of this.querySelectorAll("[data-line-key]")) {
        hitTarget.addEventListener("pointerup", (event) => {
          if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
          event.preventDefault();
          // Toggle in place: a full render() would wipe unsaved editor input and collapse open sections.
          this.setActiveLineLabel(hitTarget.dataset.lineKey);
        });
        hitTarget.addEventListener("click", () => this.selectLine(hitTarget));
        hitTarget.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          this.selectLine(hitTarget);
        });
      }
      for (const form of this.querySelectorAll("[data-relationship-editor], [data-persona-editor]")) {
        form.addEventListener("input", () => { form.dataset.unsaved = "true"; });
      }
      this.markSelectedLine();
      const graph = this.querySelector("[data-relationship-web]");
      graph?.addEventListener("pointerup", (event) => {
        const packageLine = event.target?.closest?.("[data-line-key]");
        if ((event.pointerType === "touch" || event.pointerType === "pen") && !packageLine && this._activeLineLabel !== null) {
          this.setActiveLineLabel(null);
        }
      });
      this.querySelector("[data-section-toggle]")?.addEventListener("click", () => {
        this.setSectionCollapsed(!isSectionCollapsed());
      });
      const settingsDetails = this.querySelector("[data-settings-details]");
      settingsDetails?.addEventListener("toggle", () => { this._settingsOpen = settingsDetails.open; });
      const helpDetails = this.querySelector("[data-help-details]");
      helpDetails?.addEventListener("toggle", () => { this._helpOpen = helpDetails.open; });
      const retry = this.querySelector("[data-retry]");
      retry?.addEventListener("click", () => {
        const chatId = this.currentChatId();
        if (!chatId) return;
        this._panel = { ...this._panel, status: "loading", error: "" };
        this.render();
        void this.loadPanel(chatId);
      });
    }

    renderEdges(edges) {
      return edges.map((edge) => {
        const color = CATEGORY_COLORS[edge.colorCategory] ?? CATEGORY_COLORS.neutral;
        const midpointX = (edge.nodeA.x + edge.nodeB.x) / 2;
        const midpointY = (edge.nodeA.y + edge.nodeB.y) / 2;
        const label = edge.label || uiText("ui.relationshipTracker.web.unnamedRelationship");
        const accessible = uiText("ui.relationshipTracker.web.relationshipLine", { characterA: edge.nodeA.name, characterB: edge.nodeB.name, label });
        const edgeId = `${edge.characterAId}--${edge.characterBId}`;
        return `
          <g class="rt-edge${this._activeLineLabel === edgeId ? " rt-line-label-active" : ""}" data-edge="${escapeHtml(edgeId)}" style="--edge-color:${color}" data-line-group="${escapeHtml(edgeId)}">
            <line class="rt-edge-visible" x1="${edge.nodeA.x}" y1="${edge.nodeA.y}" x2="${edge.nodeB.x}" y2="${edge.nodeB.y}"></line>
            <line class="rt-edge-hit" data-line-key="${escapeHtml(edgeId)}" data-select-pair="${escapeHtml(pairKey(edge.characterAId, edge.characterBId))}" x1="${edge.nodeA.x}" y1="${edge.nodeA.y}" x2="${edge.nodeB.x}" y2="${edge.nodeB.y}" tabindex="0" role="button" aria-pressed="false" aria-label="${escapeHtml(accessible)}">
              <title>${escapeHtml(accessible)}</title>
            </line>
            <text class="rt-edge-label" aria-hidden="true" x="${midpointX}" y="${midpointY - 8}" text-anchor="middle">${escapeHtml(truncate(label, 44))}</text>
          </g>
        `;
      }).join("");
    }

    renderNodes(positions) {
      const radius = nodeRadius(positions.length);
      return positions.map((node, index) => {
        const portrait = this._panel.portraits?.[node.characterId];
        const name = truncate(node.name || node.characterId, positions.length > 10 ? 16 : 22);
        const portraitImage = portrait ? `
          <image href="${escapeHtml(portrait)}" x="${-radius}" y="${-radius}" width="${radius * 2}" height="${radius * 2}"
            preserveAspectRatio="xMidYMid slice" clip-path="url(#${this._uid}-portrait-clip-${index})"></image>
        ` : "";
        return `
          <g class="rt-character-node" data-character-id="${escapeHtml(node.characterId)}" transform="translate(${node.x} ${node.y})" role="img" aria-label="${escapeHtml(node.name)}">
            <title>${escapeHtml(node.name)}</title>
            <defs><clipPath id="${this._uid}-portrait-clip-${index}"><circle r="${radius}"></circle></clipPath></defs>
            <circle class="rt-portrait-fallback" r="${radius}"></circle>
            <text class="rt-portrait-initials" text-anchor="middle" dominant-baseline="central">${escapeHtml(initials(node.name))}</text>
            ${portraitImage}
            <circle class="rt-portrait-outline" r="${radius}"></circle>
            <text class="rt-character-name" y="${radius + 18}" text-anchor="middle">${escapeHtml(name)}</text>
          </g>
        `;
      }).join("");
    }

    renderPersonaSpokes(value, positions) {
      if (value?.showPersona !== true || !value?.persona) return "";
      const nodes = new Map(positions.map((node) => [node.characterId, node]));
      return (Array.isArray(value.personaPerceptions) ? value.personaPerceptions : [])
        .filter((entry) => entry?.state === "defined" && nodes.has(entry.characterId))
        .map((entry) => {
          const node = nodes.get(entry.characterId);
          const color = CATEGORY_COLORS[entry.colorCategory] ?? CATEGORY_COLORS.neutral;
          const label = entry.label || uiText("ui.relationshipTracker.web.unnamedPerception");
          const accessible = uiText("ui.relationshipTracker.web.perceptionLine", { character: node.name, persona: value.persona.name, label });
          const spokeId = `persona--${entry.characterId}--${value.persona.id}`;
          const centerX = GRAPH_WIDTH / 2;
          const centerY = GRAPH_HEIGHT / 2;
          // Stop just outside the persona halo (r=48) so the arrowhead is visible.
          const length = Math.hypot(node.x - centerX, node.y - centerY) || 1;
          const endX = Math.round((centerX + ((node.x - centerX) / length) * 52) * 100) / 100;
          const endY = Math.round((centerY + ((node.y - centerY) / length) * 52) * 100) / 100;
          const midpointX = (node.x + endX) / 2;
          const midpointY = (node.y + endY) / 2;
          return `<g class="rt-persona-spoke${this._activeLineLabel === spokeId ? " rt-line-label-active" : ""}" data-line-group="${escapeHtml(spokeId)}" style="--edge-color:${color}">
            <line class="rt-persona-spoke-visible" x1="${node.x}" y1="${node.y}" x2="${endX}" y2="${endY}" marker-end="url(#${this._uid}-persona-arrow)"></line>
            <line class="rt-edge-hit" data-line-key="${escapeHtml(spokeId)}" data-select-persona="${escapeHtml(entry.characterId)}" x1="${node.x}" y1="${node.y}" x2="${endX}" y2="${endY}" tabindex="0" role="button" aria-pressed="false" aria-label="${escapeHtml(accessible)}"><title>${escapeHtml(accessible)}</title></line>
            <text class="rt-edge-label" aria-hidden="true" x="${midpointX}" y="${midpointY - 8}" text-anchor="middle">${escapeHtml(truncate(label, 44))}</text>
          </g>`;
        }).join("");
    }

    renderPersonaNode(value) {
      if (value?.showPersona !== true || !value?.persona) return "";
      return `<g class="rt-persona-node" transform="translate(${GRAPH_WIDTH / 2} ${GRAPH_HEIGHT / 2})" role="img" aria-label="Active persona ${escapeHtml(value.persona.name)}">
        <circle class="rt-persona-halo" r="48"></circle><circle class="rt-persona-core" r="36"></circle>
        <text class="rt-portrait-initials" text-anchor="middle" dominant-baseline="central">${escapeHtml(initials(value.persona.name))}</text>
        <text class="rt-character-name" y="58" text-anchor="middle">${escapeHtml(truncate(value.persona.name, 22))}</text>
      </g>`;
    }

    renderGraph(value) {
      const characters = Array.isArray(value?.characters) ? value.characters : [];
      if (characters.length === 0) {
        return `<div class="rt-empty-web"><span aria-hidden="true">◎</span><p>No character cards are assigned to this Roleplay chat.</p></div>`;
      }
      const positions = circularPositions(characters, { reserveCenter: value?.showPersona === true && Boolean(value?.persona) });
      const edges = definedEdges(value, positions);
      const personaSpokes = this.renderPersonaSpokes(value, positions);
      return `
        <div class="rt-web-frame${characters.length > 12 ? " rt-dense-web" : ""}" data-character-count="${characters.length}">
          <svg class="rt-relationship-web" data-relationship-web viewBox="0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}" role="group" aria-label="Relationship web with ${characters.length} characters and ${edges.length} defined relationships">
            <defs><marker class="rt-persona-arrow" id="${this._uid}-persona-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z"></path></marker></defs>
            <g class="rt-edges">${this.renderEdges(edges)}${personaSpokes}</g>
            <g class="rt-nodes">${this.renderNodes(positions)}${this.renderPersonaNode(value)}</g>
          </svg>
          ${edges.length === 0 && !personaSpokes ? `<p class="rt-web-note">No defined relationships yet.</p>` : ""}
        </div>
      `;
    }

    renderEditor(value, busy) {
      const saving = this._panel.status === "saving";
      const characters = Array.isArray(value?.characters) ? value.characters : [];
      if (characters.length < 2) {
        return `<section class="rt-editor" aria-label="Relationship editor"><h4>Relationship editor</h4><p>Assign at least two character cards to edit a relationship.</p></section>`;
      }
      const requestedPair = parsePairKey(this._editorPairKey);
      const selectedCharacterA = characters.find((character) => character.characterId === requestedPair?.characterAId) ?? characters[0];
      const selectedCharacterB = characters.find((character) =>
        character.characterId === requestedPair?.characterBId && character.characterId !== selectedCharacterA.characterId
      ) ?? characters.find((character) => character.characterId !== selectedCharacterA.characterId);
      this._editorPairKey = pairKey(selectedCharacterA.characterId, selectedCharacterB.characterId);
      const relationship = selectedRelationship(value, selectedCharacterA.characterId, selectedCharacterB.characterId) ?? {
        state: "undefined",
        label: "",
        description: "",
        colorCategory: "neutral",
        manuallyLocked: false,
      };
      const defined = relationship.state === "defined";
      const unavailable = busy || value?.configured !== true;
      // The other side's character is greyed out, with that field's name as the reason in the Engine's picker.
      const characterOptions = (selectedId, disabledId, otherField) => characters.map((character) => `
        <option value="${escapeHtml(character.characterId)}" ${character.characterId === selectedId ? "selected" : ""} ${character.characterId === disabledId ? `disabled data-disabled-reason="${otherField}"` : ""}>
          ${escapeHtml(character.name)}
        </option>
      `).join("");
      return `
        <section class="rt-editor" aria-label="Relationship editor">
          <div class="rt-section-heading">
            <h4>Relationship editor</h4>
            ${relationship.manuallyLocked ? `<span class="rt-lock-status">Manually locked</span>` : `<span class="rt-automatic-status">Automatic</span>`}
          </div>
          <form data-relationship-editor>
            <fieldset ${unavailable ? "disabled" : ""}>
              <label>
                Character A
                <select data-editor-character-a>${characterOptions(selectedCharacterA.characterId, selectedCharacterB.characterId, "Character B")}</select>
              </label>
              <label>
                Character B
                <select data-editor-character-b>${characterOptions(selectedCharacterB.characterId, selectedCharacterA.characterId, "Character A")}</select>
              </label>
              <label>
                State
                <select data-editor-state>
                  <option value="defined" ${defined ? "selected" : ""}>Defined</option>
                  <option value="undefined" ${defined ? "" : "selected"}>Undefined</option>
                </select>
              </label>
              <label>
                Color category
                <select data-editor-category data-defined-field ${defined ? "" : "disabled"}>
                  ${["positive", "neutral", "negative", "complicated"].map((category) => `
                    <option value="${category}" ${relationship.colorCategory === category ? "selected" : ""}>${category[0].toUpperCase()}${category.slice(1)}</option>
                  `).join("")}
                </select>
              </label>
              <label class="rt-wide-field">
                Label
                <input data-editor-label data-defined-field type="text" maxlength="80" value="${escapeHtml(relationship.label)}" ${defined ? "required" : "disabled"}>
              </label>
              <label class="rt-wide-field">
                Description
                <textarea data-editor-description data-defined-field maxlength="240" rows="3" aria-describedby="${this._uid}-description-help" ${defined ? "required" : "disabled"}>${escapeHtml(relationship.description)}</textarea>
                <small id="${this._uid}-description-help">Write any brief single-line summary of this pair's dynamic. Character-card IDs are not allowed.</small>
              </label>
              <label class="rt-wide-field rt-lock-choice">
                <input data-editor-lock type="checkbox" ${relationship.manuallyLocked ? "checked" : ""}>
                Lock this relationship against automatic updates
              </label>
              <p class="rt-review-note rt-wide-field" data-unsaved-notice role="status"></p>
              <div class="rt-editor-actions rt-wide-field">
                <button type="submit">${saving ? "Saving…" : "Save relationship"}</button>
                ${relationship.manuallyLocked ? `<button type="button" class="rt-secondary" data-resume-automatic>Resume automatic updates</button>` : ""}
              </div>
            </fieldset>
          </form>
          <p>${value?.configured === true
            ? "Setting a relationship to \"Undefined\" and saving will remove it from the web"
            : "Select an injection mode below to initialize this chat before editing relationships."}</p>
        </section>
      `;
    }

    renderPersonaEditor(value, busy) {
      const persona = value?.persona;
      const characters = Array.isArray(value?.characters) ? value.characters : [];
      if (!persona) return `<section class="rt-editor rt-persona-editor"><div class="rt-section-heading"><h4>Active persona</h4></div><p>This chat has no active persona.</p></section>`;
      const selected = characters.find((entry) => entry.characterId === this._editorPersonaCharacterId) ?? characters[0];
      if (!selected) return "";
      this._editorPersonaCharacterId = selected.characterId;
      const perception = (Array.isArray(value.personaPerceptions) ? value.personaPerceptions : []).find((entry) => entry.characterId === selected.characterId) ?? {
        state: "undefined", label: "", description: "", colorCategory: "neutral", manuallyLocked: false,
      };
      const defined = perception.state === "defined";
      return `<section class="rt-editor rt-persona-editor" aria-label="Persona perception editor">
        <div class="rt-section-heading"><h4>Character perception of ${escapeHtml(persona.name)}</h4><button type="button" class="rt-secondary" data-persona-visibility ${busy ? "disabled" : ""}>${value.showPersona === true ? "Hide persona from graphic" : "Show persona in graphic"}</button></div>
        <p>Graphics visibility does not disable tracking or prompt injection.</p>
        <form data-persona-editor><fieldset ${busy || value?.configured !== true ? "disabled" : ""}>
          <label>Character<select data-persona-character>${characters.map((entry) => `<option value="${escapeHtml(entry.characterId)}" ${entry.characterId === selected.characterId ? "selected" : ""}>${escapeHtml(entry.name)}</option>`).join("")}</select></label>
          <label>State<select data-persona-state><option value="defined" ${defined ? "selected" : ""}>Defined</option><option value="undefined" ${defined ? "" : "selected"}>Undefined</option></select></label>
          <label>Color category<select data-persona-category data-persona-defined-field ${defined ? "" : "disabled"}>${["positive", "neutral", "negative", "complicated"].map((category) => `<option value="${category}" ${perception.colorCategory === category ? "selected" : ""}>${category[0].toUpperCase()}${category.slice(1)}</option>`).join("")}</select></label>
          <label class="rt-wide-field">Label<input data-persona-label data-persona-defined-field maxlength="80" value="${escapeHtml(perception.label)}" ${defined ? "required" : "disabled"}></label>
          <label class="rt-wide-field">Character's Perception<textarea data-persona-description data-persona-defined-field maxlength="240" rows="3" ${defined ? "required" : "disabled"}>${escapeHtml(perception.description)}</textarea></label>
          <label class="rt-wide-field rt-lock-choice"><input data-persona-lock type="checkbox" ${perception.manuallyLocked ? "checked" : ""}>Lock this perception against automatic updates</label>
          <p class="rt-review-note rt-wide-field" data-unsaved-notice role="status"></p>
          <div class="rt-editor-actions rt-wide-field"><button type="submit">Save perception</button>${perception.manuallyLocked ? `<button type="button" class="rt-secondary" data-persona-resume>Resume automatic updates</button>` : ""}</div>
        </fieldset></form>
      </section>`;
    }

    renderHistory(value, busy) {
      const history = this._history.chatId === this.currentChatId()
        ? this._history
        : this.emptyHistoryState(this.currentChatId());
      const messageCount = Number.isInteger(history.messageCount) ? history.messageCount : DEFAULT_HISTORY_MESSAGES;
      const updating = history.status === "updating";
      const unavailable = busy || value?.configured !== true;
      const review = history.review ?? null;
      let feedback = "";
      if (history.status === "success" && history.result) {
        const processed = Number.isInteger(history.result.processedMessageCount) ? history.result.processedMessageCount : messageCount;
        const saved = Number.isInteger(history.result.diagnostics?.savedUpdates) ? history.result.diagnostics.savedUpdates : 0;
        const perceptions = Number.isInteger(history.result.diagnostics?.personaUpdates) ? history.result.diagnostics.personaUpdates : 0;
        const ignored = Number.isInteger(history.result.diagnostics?.ignoredLockedUpdates)
          ? history.result.diagnostics.ignoredLockedUpdates
          : 0;
        const savedParts = [
          ...(saved > 0 || perceptions === 0 ? [countOf(saved, "relationship change")] : []),
          ...(perceptions > 0 ? [countOf(perceptions, "persona perception")] : []),
        ];
        feedback = `<p class="rt-history-success" role="status">Processed ${processed} recent message${processed === 1 ? "" : "s"}; saved ${savedParts.join(" and ")}${ignored > 0 ? `; preserved ${ignored} manually locked update${ignored === 1 ? "" : "s"}` : ""}.</p>`;
      } else if (history.status === "error" && review) {
        feedback = "";
      } else if (history.status === "error") {
        feedback = `<p class="rt-error" role="alert">${escapeHtml(history.error)}</p>`;
      } else if (updating) {
        feedback = `<p role="status" aria-live="polite">Starting the bounded history update…</p>`;
      }
      return `
        <section class="rt-history-update" aria-label="Update relationships from history">
          <div class="rt-section-heading"><h4>Update from History</h4><span>1–100 messages</span></div>
          <form class="rt-history-form" data-history-update>
            <label>
              Recent messages
              <input data-history-count type="number" min="${MIN_HISTORY_MESSAGES}" max="${MAX_HISTORY_MESSAGES}" step="1" value="${messageCount}" ${unavailable ? "disabled" : ""} required>
            </label>
            <button type="submit" ${unavailable ? "disabled" : ""}>${updating ? "Updating…" : "Update relationship web"}</button>
          </form>
          <p>${value?.configured === true
            ? "Check the latest recent messages and updates all lines in the web that aren't locked."
            : "Select an injection mode below to initialize this chat before updating from history."}</p>
          ${feedback}
          ${review ? this.renderHistoryReview(review, busy) : ""}
        </section>
      `;
    }

    renderReviewChange(change, index, review, names, disabled) {
      const characterOptions = (selected) => `${names.has(selected) ? "" : `<option value="" selected disabled>Choose a character…</option>`}${review.characters.map((character) => `<option value="${escapeHtml(character.alias)}" ${character.alias === selected ? "selected" : ""}>${escapeHtml(character.name)}</option>`).join("")}`;
      const defined = change.state === "defined";
      const off = defined ? "" : "disabled";
      const stateField = `<label>State<select data-review-field="state"><option value="defined" ${defined ? "selected" : ""}>Defined</option><option value="undefined" ${defined ? "" : "selected"}>Undefined</option></select></label>`;
      const colorField = `<label>Color category<select data-review-field="colorCategory" ${off}>${COLOR_CATEGORY_NAMES.includes(change.colorCategory) ? "" : `<option value="" selected disabled>Choose a color…</option>`}${COLOR_CATEGORY_NAMES.map((category) => `<option value="${category}" ${change.colorCategory === category ? "selected" : ""}>${category[0].toUpperCase()}${category.slice(1)}</option>`).join("")}</select></label>`;
      const footer = `${defined ? "" : `<p class="rt-wide-field">Undefined removes this line from the web.</p>`}${change.note ? `<p class="rt-review-note rt-wide-field">${escapeHtml(change.note)}</p>` : ""}${change.issue ? `<p class="rt-error rt-wide-field">${escapeHtml(change.issue)}</p>` : ""}<div class="rt-editor-actions rt-wide-field"><button type="button" class="rt-secondary" data-review-remove>Remove this change</button></div>`;
      const open = `<fieldset class="rt-review-change${change.issue ? " rt-needs-fix" : ""}" data-review-change="${index}" ${disabled ? "disabled" : ""}>`;
      if (change.kind === "card") {
        const nameA = escapeHtml(names.get(change.aliasA) ?? "Character A");
        const nameB = escapeHtml(names.get(change.aliasB) ?? "Character B");
        return `${open}
          <legend>${nameA} and ${nameB}</legend>
          <label>Character A<select data-review-field="aliasA">${characterOptions(change.aliasA)}</select></label>
          <label>Character B<select data-review-field="aliasB">${characterOptions(change.aliasB)}</select></label>
          ${stateField}${colorField}
          <label class="rt-wide-field">Label<input data-review-field="label" type="text" maxlength="48" value="${escapeHtml(change.label)}" ${off}></label>
          <label class="rt-wide-field">How ${nameA} sees ${nameB}<input data-review-field="perspectiveA" type="text" maxlength="80" placeholder="For example: trusts ${nameB}" value="${escapeHtml(change.perspectiveA)}" ${off}></label>
          <label class="rt-wide-field">How ${nameB} sees ${nameA}<input data-review-field="perspectiveB" type="text" maxlength="80" placeholder="For example: trusts ${nameA}" value="${escapeHtml(change.perspectiveB)}" ${off}></label>
          ${footer}
        </fieldset>`;
      }
      const name = escapeHtml(names.get(change.alias) ?? "This character");
      const persona = escapeHtml(review.persona?.name ?? "the persona");
      return `${open}
        <legend>${name}'s view of ${persona}</legend>
        <label>Character<select data-review-field="alias">${characterOptions(change.alias)}</select></label>
        ${stateField}${colorField}
        <label class="rt-wide-field">Label<input data-review-field="label" type="text" maxlength="80" value="${escapeHtml(change.label)}" ${off}></label>
        <label class="rt-wide-field">Character's Perception<textarea data-review-field="perception" maxlength="240" rows="2" placeholder="For example: ${name} sees ${persona} as a trusted friend" ${off}>${escapeHtml(change.perception)}</textarea></label>
        ${footer}
      </fieldset>`;
    }

    // A rejected History answer shown as plain editable changes, so nobody has to read the model's JSON.
    renderHistoryReview(review, busy) {
      const names = new Map(review.characters.map((character) => [character.alias, character.name]));
      const persona = escapeHtml(review.persona?.name ?? "the persona");
      const cardCount = review.changes.filter((change) => change.kind === "card").length;
      const personaCount = review.changes.length - cardCount;
      const disabled = busy || review.saving !== null;
      let headline;
      let guidance = "";
      if (review.initialCount === 0) {
        headline = "The model's answer couldn't be used, so nothing was saved.";
        guidance = "Run the update again; choosing fewer messages or a different model connection often helps. You can also set relationships yourself in the editors below.";
      } else if (review.changes.length === 0) {
        headline = "No suggested changes are left to save.";
      } else if (review.savedAny) {
        headline = "The model also suggested these changes.";
      } else {
        headline = "Update from History couldn't save the model's suggestions on its own. Nothing has been saved yet.";
        guidance = "Check the changes below, fix anything marked, then save them. You can also run the update again; choosing fewer messages or a different model connection often helps.";
      }
      const saveButton = (kind, count, text) => count > 0
        ? `<button type="button" data-review-save="${kind}" ${disabled ? "disabled" : ""}>${review.saving === kind ? "Saving…" : text}</button>`
        : "";
      return `
        <div class="rt-history-review" data-history-review>
          <p class="${review.savedAny ? "" : "rt-error"}" role="${review.savedAny ? "status" : "alert"}">${headline}</p>
          ${guidance ? `<p>${guidance}</p>` : ""}
          ${review.changes.map((change, index) => this.renderReviewChange(change, index, review, names, disabled)).join("")}
          ${cardCount > 0 && personaCount > 0 ? `<p>Relationship changes and perceptions of ${persona} are saved separately.</p>` : ""}
          ${review.error ? `<p class="rt-error" role="alert">${escapeHtml(review.error)}</p>` : ""}
          <div class="rt-editor-actions">
            ${saveButton("card", cardCount, `Save ${countOf(cardCount, "relationship change")}`)}
            ${saveButton("persona", personaCount, `Save ${countOf(personaCount, "perception")} of ${persona}`)}
            <button type="button" class="rt-secondary" data-review-dismiss ${review.saving ? "disabled" : ""}>Dismiss</button>
          </div>
          <details class="rt-review-details" data-review-details ${review.detailsOpen ? "open" : ""}>
            <summary>Details for bug reports</summary>
            ${review.reason ? `<p>${escapeHtml(review.reason)}</p>` : ""}
            <pre>${escapeHtml(review.modelResponse || "(The model's answer was empty.)")}</pre>
          </details>
        </div>
      `;
    }

    renderSettings(value, busy) {
      const saving = this._panel.status === "saving";
      const settings = value?.settings;
      const mode = settings?.injectionMode ?? null;
      const lookback = Number.isInteger(settings?.presenceLookbackMessages)
        ? settings.presenceLookbackMessages
        : DEFAULT_LOOKBACK;
      return `
        <details class="rt-settings" data-settings-details ${(this._settingsOpen ?? !mode) ? "open" : ""}>
          <summary>Tracker settings</summary>
          <div class="rt-settings-body">
            <fieldset ${busy ? "disabled" : ""}>
              <legend>Prompt injection</legend>
              <button type="button" data-mode="all" aria-pressed="${mode === "all"}">All relationships</button>
              <button type="button" data-mode="sceneOnly" aria-pressed="${mode === "sceneOnly"}">Scene-only relationships</button>
            </fieldset>
            <label>
              Presence lookback
              <input data-lookback type="number" min="1" step="1" value="${lookback}" ${mode && !busy ? "" : "disabled"}>
              <span>messages</span>
            </label>
            <p>${mode
              ? "Presence lookback only determines who qualifies for Scene-only prompt injection. It does not control automatic model context or update relationships."
              : "Select an injection mode to initialize this chat. Presence lookback defaults to 15 messages and is separate from the agent’s automatic Context Size and Update from History count."}</p>
            ${saving ? "<p>Saving…</p>" : ""}
          </div>
        </details>
      `;
    }

    updateProcessingStatusView() {
      // Only on a change, so a poll doesn't start the spinners over or swap the Engine's for the package's own.
      const show = (slot, html) => {
        if (!slot || slot.rtHtml === html) return;
        slot.innerHTML = html;
        slot.rtHtml = html;
      };
      show(this.querySelector("[data-processing-status-slot]"), this.renderProcessingStatus());
      show(this.querySelector("[data-processing-header-slot]"), this.renderHeaderActivity());
    }

    processingLabel() {
      return this._processing.source === "history"
        ? "Relationship Tracker is updating from history…"
        : "Relationship Tracker is processing this turn…";
    }

    // Built-in section headers spin their re-run icon while trackers run, so a collapsed section still shows activity.
    renderHeaderActivity() {
      const status = this._processing;
      if (status.chatId !== this.currentChatId() || !status.processing) return "";
      return spinnerHtml("rt-section-spinner", "sm", this.processingLabel());
    }

    renderSectionHeader(collapsed) {
      return `
        <div class="rt-section-header">
          <button type="button" class="rt-section-toggle" data-section-toggle aria-expanded="${!collapsed}" aria-controls="${this._uid}-body" title="${collapsed ? "Expand" : "Collapse"} ${SECTION_TITLE}">
            <span class="rt-section-chevron" aria-hidden="true">${svgIcon(CHEVRON_ICON_PATHS, "0.6875rem")}</span>
            <span class="rt-section-icon" aria-hidden="true">${svgIcon(WEB_ICON_PATHS, "0.6875rem")}</span>
            <span class="rt-section-title">${SECTION_TITLE}</span>
          </button>
          <span class="rt-section-actions" data-processing-header-slot>${this.renderHeaderActivity()}</span>
        </div>
      `;
    }

    renderProcessingStatus() {
      const status = this._processing;
      if (status.chatId !== this.currentChatId()) return "";
      if (status.processing) {
        const history = status.source === "history";
        const label = this.processingLabel();
        return `
          <div class="rt-processing-status" role="status" aria-live="polite" data-processing-source="${history ? "history" : "automatic"}">
            ${spinnerHtml("rt-processing-spinner", "sm")}
            <span>${label}</span>
          </div>
        `;
      }
      return status.error ? `<p class="rt-status-warning" role="status">${escapeHtml(status.error)}</p>` : "";
    }

    renderTracker() {
      this._pendingLineSwitch = null; // The editors are drawn again without unsaved changes.
      const chatId = this.currentChatId();
      const state = this._panel;
      let content;
      if (!chatId) {
        content = "<p>Open a Roleplay group chat to view its relationship web.</p>";
      } else if (state.status === "loading" || (state.status === "idle" && !state.value)) {
        content = `<div class="rt-loading">${spinnerHtml("rt-loading-spinner", "lg")}<p>Loading relationship web…</p></div>`;
      } else if (state.status === "error") {
        content = `<p class="rt-error">${escapeHtml(state.error)}</p><button type="button" data-retry>Retry</button>`;
      } else {
        const saving = state.status === "saving";
        const busy = saving || this._history.status === "updating" || Boolean(this._history.review?.saving);
        // One error slot for every action (settings, relationship, persona), visible even with fewer than two cards.
        const actionError = state.error ? `<p class="rt-error" role="alert">${escapeHtml(state.error)}</p>` : "";
        content = `${actionError}${this.renderGraph(state.value)}${this.renderHistory(state.value, busy)}${this.renderEditor(state.value, busy)}${this.renderPersonaEditor(state.value, busy)}${this.renderSettings(state.value, busy)}`;
      }
      const ownHeader = !this.hostProvidesHeader();
      const collapsed = ownHeader && isSectionCollapsed();
      this.innerHTML = `
        <section class="rt-root" aria-label="${SECTION_TITLE}">
          ${ownHeader ? this.renderSectionHeader(collapsed) : ""}
          <div class="rt-section-body" id="${this._uid}-body" data-section-body ${collapsed ? "hidden" : ""}>
            <details class="rt-panel-help" data-help-details ${this._helpOpen ? "open" : ""}>
              <summary>Panel size & layout</summary>
              <p>Choose Compact, Standard, or Expanded under Settings → Appearance → Tracker Panel → Desktop size. Use the Tracker Panel header controls to dock or detach the whole panel.</p>
            </details>
            <div class="rt-processing-slot" data-processing-status-slot>${this.renderProcessingStatus()}</div>
            ${content}
          </div>
        </section>
      `;
      this.bindControls();
      for (const control of this.querySelectorAll('select, input[type="checkbox"]')) hostControl(control);
    }

    renderToolbar() {
      const hostClass = typeof this._props?.toolbarButtonClass === "string" ? this._props.toolbarButtonClass.trim() : "";
      if (this._props?.mobileCompact) {
        // Keep the launcher and open sheet mounted across asynchronous panel/status renders.
        if (!this.querySelector("[data-mobile-tracker]")) {
          this.innerHTML = `<button type="button" class="${escapeHtml(hostClass)}" data-mobile-tracker aria-label="${escapeHtml(UI_TEXT["ui.relationshipTracker.open"])}" aria-haspopup="dialog" aria-expanded="false" style="min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center">${svgIcon(WEB_ICON_PATHS, "0.875rem")}</button>`;
          this.querySelector("[data-mobile-tracker]").addEventListener("click", () => this.openMobileTracker());
        }
        if (this._mobileSheet) this._mobileSheet.tracker.capabilityProps = this._props;
        return;
      }
      this.closeMobileTracker(false);
      if (hostClass) {
        // Wear the host's chat-widget button class like other packages' controls. It has no action of its own:
        // presses pass through, so in the Trackers window they open the drawer, as a built-in tracker's preview does.
        this.innerHTML = `<span class="${escapeHtml(hostClass)}" role="img" aria-label="${SECTION_TITLE}" style="pointer-events: none;">${svgIcon(WEB_ICON_PATHS, "0.875rem")}</span>`;
        return;
      }
      this.innerHTML = `<button type="button" class="rt-toolbar-button" disabled aria-label="${SECTION_TITLE}" title="Relationship Tracker web loaded">${svgIcon(WEB_ICON_PATHS, "0.875rem")}</button>`;
    }

    openMobileTracker() {
      if (this._mobileSheet || !this.isConnected || !this._props?.mobileCompact) return;
      const tracker = document.createElement(TAG_NAME);
      tracker.setAttribute("view", "tracker");
      tracker.capabilityProps = this._props;
      const body = document.createElement("div");
      body.dataset.relationshipSheetBody = "";
      body.append(tracker);
      // In the Engine's Modal (Engine 2.5.1 and later) the Engine's pickers work, which a native modal dialog blocks.
      // The tracker view connects, and starts polling, when the Modal or the dialog shows it.
      const closeModal = openHostModal(
        { title: SECTION_TITLE, width: "max-w-2xl", onClose: () => this.closeMobileTracker() },
        body,
      );
      if (closeModal) body.className = "rt-modal-body"; // The Modal pads its own body.
      const close = closeModal ?? this.openMobileDialog(body);
      if (!close) return;
      this._mobileSheet = { close, tracker };
      this.querySelector("[data-mobile-tracker]").setAttribute("aria-expanded", "true");
    }

    // The native modal dialog on Engines without the Modal. Returns the function that closes it, or null.
    openMobileDialog(content) {
      const dialog = document.createElement("dialog");
      if (typeof dialog.showModal !== "function") return null;
      const titleId = `${this._uid}-mobile-title`;
      dialog.className = "rt-mobile-dialog";
      dialog.setAttribute("aria-labelledby", titleId);
      dialog.innerHTML = `<div class="rt-mobile-header"><h2 class="rt-mobile-title" id="${titleId}">${SECTION_TITLE}</h2><button type="button" class="rt-mobile-close" aria-label="${escapeHtml(UI_TEXT["ui.relationshipTracker.close"])}" autofocus>×</button></div><div class="rt-mobile-body"></div>`;
      const close = () => {
        try {
          if (typeof dialog.close === "function") dialog.close();
        } catch {
          // A platform failure must not leave the child view or its polling connected.
        }
        dialog.remove();
      };
      dialog.querySelector(".rt-mobile-close").addEventListener("click", () => this.closeMobileTracker());
      dialog.addEventListener("close", () => {
        if (this._mobileSheet?.close === close) this.closeMobileTracker();
      });
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.closeMobileTracker();
      });
      this.append(dialog);
      try {
        dialog.showModal();
      } catch {
        dialog.remove();
        return null;
      }
      if (!dialog.isConnected || !dialog.open) {
        dialog.remove();
        return null;
      }
      // Do not connect a polling tracker until presentation succeeds.
      dialog.querySelector(".rt-mobile-body").append(content);
      return close;
    }

    closeMobileTracker(restoreFocus = true) {
      const sheet = this._mobileSheet;
      if (!sheet) return;
      this._mobileSheet = null;
      sheet.close(); // Takes the tracker view out of the page, which stops its status polling.
      const launcher = this.querySelector("[data-mobile-tracker]");
      launcher?.setAttribute("aria-expanded", "false");
      if (restoreFocus && this.isConnected) launcher?.focus();
    }

    render() {
      ensureStyles();
      const view = this.getAttribute("view");
      if (view !== "toolbar") this.closeMobileTracker(false);
      if (view === "toolbar") {
        this.renderToolbar();
        return;
      }
      if (view === "tracker") {
        this.renderTracker();
        return;
      }
      this.replaceChildren();
    }
  }

  RelationshipTrackerElement.contract = Object.freeze({
    packageId: "relationship-tracker",
    stateSchemaVersion: 1,
    readApiVersion: 1,
  });

  if (!customElements.get(TRACKER_CONTROL_TAG)) customElements.define(TRACKER_CONTROL_TAG, HostControlElement);
  if (!customElements.get(TAG_NAME)) customElements.define(TAG_NAME, RelationshipTrackerElement);
})();
